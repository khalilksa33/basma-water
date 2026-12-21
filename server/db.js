import mongoose from 'mongoose';
import { ensureSettings, User, Customer, Product, Order, Payment, StockMovement, Purchase, Expense, Setting } from './models.js';

let txnSupported = false;

export async function connect(url = process.env.MONGO_URL || 'mongodb://127.0.0.1:27017/basma') {
  mongoose.set('strictQuery', true);
  await mongoose.connect(url, { serverSelectionTimeoutMS: 15000 });
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  // Multi-document transactions need a replica set (docker-compose runs a single-node one).
  txnSupported = Boolean(hello.setName);
  await Promise.all([User, Customer, Product, Order, Payment, StockMovement, Purchase, Expense, Setting].map((m) => m.init()));
  await ensureSettings();
  await backfillCustomerTypes();
  return mongoose.connection;
}

/** Customers created before the home/company type existed get one guessed from their name (once). */
async function backfillCustomerTypes() {
  const { guessCustomerType } = await import('./services.js');
  const missing = await Customer.find({ type: { $exists: false } }, { name: 1 }).lean();
  if (!missing.length) return;
  await Customer.bulkWrite(missing.map((c) => ({
    updateOne: { filter: { _id: c._id, type: { $exists: false } }, update: { $set: { type: guessCustomerType(c.name) } } },
  })));
  console.log(`Set home/company type on ${missing.length} customers`);
}

export const disconnect = () => mongoose.disconnect();

/**
 * Run fn(session) in a transaction when the server supports it; otherwise run it directly
 * (session = null). Pass `{ session }` to every query inside fn.
 */
export async function withTxn(fn) {
  if (!txnSupported) return fn(null);
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => { result = await fn(session); });
    return result;
  } finally {
    await session.endSession();
  }
}

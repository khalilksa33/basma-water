import mongoose from 'mongoose';

const { Schema, model } = mongoose;
const ObjectId = Schema.Types.ObjectId;
const money = { type: Number, default: 0 };

const UserSchema = new Schema({
  name: { type: String, required: true, trim: true },
  phone: { type: String, required: true, unique: true },
  password_hash: { type: String, required: true },
  role: { type: String, enum: ['admin', 'driver'], default: 'driver' },
  active: { type: Boolean, default: true },
  created_at: String,
});

const CustomerSchema = new Schema({
  code: { type: String, required: true, unique: true },
  name: { type: String, required: true, trim: true },
  phone: { type: String, index: true },
  // home (منزل) or company (شركة / منشأة); pre-filled from the name, editable
  type: { type: String, enum: ['home', 'company'], default: 'home', index: true },
  district: String,
  address: String,
  map_url: String,
  empties_held: { type: Number, default: 0 },
  notes: String,
  created_at: String,
});

const ProductSchema = new Schema({
  sku: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  unit_price: money,
  unit_cost: money,
  returnable: { type: Boolean, default: false },
  active: { type: Boolean, default: true },
});

const OrderItemSchema = new Schema({
  product: { type: ObjectId, ref: 'Product', required: true },
  name: String,
  qty: { type: Number, required: true },
  unit_price: money,
  unit_cost: money,
  line_total: money,
  returnable: { type: Boolean, default: false },
});

const OrderSchema = new Schema({
  number: { type: String, required: true, unique: true },
  customer: { type: ObjectId, ref: 'Customer', required: true, index: true },
  source: { type: String, enum: ['phone', 'whatsapp', 'web', 'walkin', 'excel'], default: 'phone' },
  status: { type: String, enum: ['new', 'assigned', 'delivered', 'cancelled'], default: 'new', index: true },
  driver: { type: ObjectId, ref: 'User', index: true },
  scheduled_for: String,
  delivered_on: { type: String, index: true },
  delivered_at: String,
  total: money,
  empties_collected: { type: Number, default: 0 },
  notes: String,
  items: [OrderItemSchema],
  created_by: { type: ObjectId, ref: 'User' },
  created_at: String,
});

const PaymentSchema = new Schema({
  customer: { type: ObjectId, ref: 'Customer', required: true, index: true },
  order: { type: ObjectId, ref: 'Order', index: true },
  amount: money,
  method: { type: String, enum: ['cash', 'transfer'], required: true },
  reference: String,
  received_by: { type: ObjectId, ref: 'User' },
  paid_on: { type: String, index: true },
  settled_at: String,
  created_at: String,
});

const StockMovementSchema = new Schema({
  product: { type: ObjectId, ref: 'Product', required: true, index: true },
  qty: { type: Number, required: true },
  type: { type: String, enum: ['opening', 'purchase', 'sale', 'adjust'], required: true },
  ref: { type: ObjectId, index: true },
  note: String,
  created_at: String,
});

const PurchaseSchema = new Schema({
  supplier: String,
  date: { type: String, required: true },
  total: money,
  note: String,
  items: [{ product: { type: ObjectId, ref: 'Product' }, name: String, qty: Number, unit_cost: Number }],
  created_by: { type: ObjectId, ref: 'User' },
  created_at: String,
});

const ExpenseSchema = new Schema({
  date: { type: String, required: true, index: true },
  category: { type: String, required: true },
  amount: money,
  note: String,
  created_by: { type: ObjectId, ref: 'User' },
  created_at: String,
});

const SettingSchema = new Schema({ key: { type: String, unique: true }, value: String });
const CounterSchema = new Schema({ _id: String, seq: { type: Number, default: 0 } });

export const User = model('User', UserSchema);
export const Customer = model('Customer', CustomerSchema);
export const Product = model('Product', ProductSchema);
export const Order = model('Order', OrderSchema);
export const Payment = model('Payment', PaymentSchema);
export const StockMovement = model('StockMovement', StockMovementSchema);
export const Purchase = model('Purchase', PurchaseSchema);
export const Expense = model('Expense', ExpenseSchema);
export const Setting = model('Setting', SettingSchema);
export const Counter = model('Counter', CounterSchema);

export const DEFAULT_SETTINGS = {
  credit_yellow_days: '7', credit_orange_days: '14', credit_red_days: '30', low_stock: '5',
};

export async function ensureSettings() {
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    await Setting.updateOne({ key }, { $setOnInsert: { key, value } }, { upsert: true });
  }
}

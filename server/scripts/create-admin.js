// Usage: npm run create-admin -- "Name" 05XXXXXXXX "password"
//   or set ADMIN_NAME / ADMIN_PHONE / ADMIN_PASSWORD (keeps the password out of shell history).
import 'dotenv/config';
import { connect, disconnect } from '../db.js';
import { User } from '../models.js';
import { hashPassword } from '../auth.js';
import { normPhone, now } from '../util.js';

const [a1, a2, a3] = process.argv.slice(2);
const name = a1 || process.env.ADMIN_NAME;
const phone = normPhone(a2 || process.env.ADMIN_PHONE);
const password = a3 || process.env.ADMIN_PASSWORD;
if (!name || !phone || !password || password.length < 8) {
  console.error('Usage: npm run create-admin -- "Name" 05XXXXXXXX "password (8+ chars)"');
  process.exit(1);
}
await connect();
const password_hash = await hashPassword(password);
const r = await User.updateOne(
  { phone },
  { $set: { name, password_hash, role: 'admin', active: true }, $setOnInsert: { phone, created_at: now() } },
  { upsert: true },
);
console.log(r.upsertedCount ? `Created admin ${phone}` : `Updated admin ${phone}`);
await disconnect();

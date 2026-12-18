// Usage: npm run create-admin -- "Name" 05XXXXXXXX "password"
import 'dotenv/config';
import { db } from '../db.js';
import { migrateLatest } from '../schema.js';
import { hashPassword } from '../auth.js';
import { normPhone, now } from '../util.js';

const [name, phoneArg, password] = process.argv.slice(2);
const phone = normPhone(phoneArg);
if (!name || !phone || !password || password.length < 8) {
  console.error('Usage: npm run create-admin -- "Name" 05XXXXXXXX "password (8+ chars)"');
  process.exit(1);
}
await migrateLatest(db);
const hash = await hashPassword(password);
const existing = await db('users').where({ phone }).first();
if (existing) {
  await db('users').where({ id: existing.id }).update({ name, password_hash: hash, role: 'admin', active: true });
  console.log(`Updated admin ${phone}`);
} else {
  await db('users').insert({ name, phone, password_hash: hash, role: 'admin', active: true, created_at: now() });
  console.log(`Created admin ${phone}`);
}
await db.destroy();

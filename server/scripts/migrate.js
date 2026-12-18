import 'dotenv/config';
import { db } from '../db.js';
import { migrateLatest } from '../schema.js';

const [, applied] = await migrateLatest(db);
console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Database is up to date');
await db.destroy();

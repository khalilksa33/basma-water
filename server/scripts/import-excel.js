// Imports the JSON extracted from the Excel workbook (see tools/extract_excel.py).
// Usage: npm run import -- private/import.json   (safe to re-run)
// The same import is available to admins in the app: المستخدمون ← استيراد من إكسل.
import 'dotenv/config';
import fs from 'node:fs';
import { connect, disconnect } from '../db.js';
import { importData } from '../services.js';

const file = process.argv[2];
if (!file || !fs.existsSync(file)) {
  console.error('Usage: npm run import -- path/to/import.json');
  process.exit(1);
}
await connect();
console.log('Imported', await importData(JSON.parse(fs.readFileSync(file, 'utf8'))));
await disconnect();

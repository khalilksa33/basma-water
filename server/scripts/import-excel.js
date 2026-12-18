// Imports the JSON extracted from the Excel workbook (see tools/extract_excel.py).
// Usage: npm run import -- private/import.json
// Safe to re-run: customers and products are matched by code/sku, sales by their XL- number.
import 'dotenv/config';
import fs from 'node:fs';
import { db } from '../db.js';
import { migrateLatest } from '../schema.js';
import { normPhone, now, round2 } from '../util.js';

const file = process.argv[2];
if (!file || !fs.existsSync(file)) {
  console.error('Usage: npm run import -- path/to/import.json');
  process.exit(1);
}
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
await migrateLatest(db);

const stats = { customers: 0, products: 0, sales: 0, skipped: 0 };
await db.transaction(async (trx) => {
  for (const c of data.customers) {
    const row = { name: c.name || c.code, phone: normPhone(c.phone), district: c.district || null };
    const ex = await trx('customers').where({ code: c.code }).first();
    if (ex) await trx('customers').where({ id: ex.id }).update(row);
    else { await trx('customers').insert({ ...row, code: c.code, created_at: now() }); stats.customers++; }
  }
  for (const p of data.products) {
    const row = {
      name: p.name, unit_price: round2(p.unit_price || 0), unit_cost: round2(p.unit_cost || 0),
      returnable: /مياه|water|جالون/i.test(p.name),
    };
    let ex = await trx('products').where({ sku: p.sku }).first();
    if (ex) await trx('products').where({ id: ex.id }).update(row);
    else { await trx('products').insert({ ...row, sku: p.sku, active: true }); stats.products++; ex = await trx('products').where({ sku: p.sku }).first(); }
    if (p.opening_stock && !(await trx('stock_movements').where({ product_id: ex.id, type: 'opening' }).first())) {
      await trx('stock_movements').insert({ product_id: ex.id, qty: p.opening_stock, type: 'opening', note: 'Excel', created_at: now() });
    }
  }
  const sorted = [...data.sales].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  let n = 0;
  for (const s of sorted) {
    n++;
    const number = s.invoice ? `XL-${s.invoice}` : `XL-${n}`;
    if (await trx('orders').where({ number }).first()) { stats.skipped++; continue; }
    const customer = await trx('customers').where({ code: s.customer_code }).first();
    const product = await trx('products').where({ sku: s.sku }).first();
    if (!customer || !product) { console.warn('Skipping sale with unknown customer/product', s); stats.skipped++; continue; }
    const ts = `${s.date} 12:00:00`;
    const total = round2(s.total ?? s.qty * s.unit_price);
    const [rid] = await trx('orders').insert({
      number, customer_id: customer.id, source: 'excel', status: 'delivered',
      scheduled_for: s.date, delivered_on: s.date, delivered_at: ts, total, created_at: ts,
    });
    const orderId = typeof rid === 'object' ? rid.id : rid;
    await trx('order_items').insert({
      order_id: orderId, product_id: product.id, qty: s.qty, unit_price: s.unit_price,
      unit_cost: product.unit_cost, line_total: total,
    });
    await trx('stock_movements').insert({ product_id: product.id, qty: -s.qty, type: 'sale', ref_id: orderId, created_at: ts });
    if (s.paid > 0) {
      await trx('payments').insert({
        customer_id: customer.id, order_id: orderId, amount: s.paid,
        method: /حوال|transfer/i.test(s.method || '') ? 'transfer' : 'cash',
        paid_on: s.date, settled_at: ts, created_at: ts,
      });
    }
    stats.sales++;
  }
});
console.log('Imported', stats);
await db.destroy();

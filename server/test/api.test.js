// Integration tests against a real MongoDB.
// Run with: TEST_MONGO_URL=mongodb://127.0.0.1:27017/basma_test npm test
// The database named in TEST_MONGO_URL is DROPPED before and after the run — never point it at live data.
// Tests sign users in: give them a throwaway secret if none is set (the image runs with NODE_ENV=production).
process.env.JWT_SECRET ||= 'test-only-secret';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { connect, disconnect } from '../db.js';
import { createApp } from '../app.js';
import { hashPassword } from '../auth.js';
import { now } from '../util.js';
import { User, Product, StockMovement, Customer, ensureSettings } from '../models.js';

const url = process.env.TEST_MONGO_URL;
const skip = !url ? 'set TEST_MONGO_URL to run the integration tests' : false;
if (url && !/test/i.test(new URL(url.replace(/^mongodb(\+srv)?:/, 'http:')).pathname)) {
  throw new Error('TEST_MONGO_URL must name a database containing "test" — it is dropped by the tests');
}

let server; let base; const ids = {};

function client() {
  let cookie = '';
  return async (method, path, body) => {
    const res = await fetch(base + path, {
      method, headers: { 'content-type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const data = await res.json().catch(() => null);
    return { status: res.status, data };
  };
}

before(async () => {
  if (skip) return;
  await connect(url);
  await mongoose.connection.dropDatabase();
  // dropping removes indexes: rebuild them (unique codes/phones matter for the tests) and the default settings
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
  await ensureSettings();
  const [admin, driver] = await User.create([
    { name: 'Admin', phone: '0500000001', role: 'admin', password_hash: await hashPassword('admin-pass'), created_at: now() },
    { name: 'Driver', phone: '0500000002', role: 'driver', password_hash: await hashPassword('driver-pass'), created_at: now() },
  ]);
  ids.driver = String(driver._id); ids.admin = String(admin._id);
  const [water, carton] = await Product.create([
    { sku: 'P-001', name: 'مياه بسمة', unit_price: 6, unit_cost: 1.5, returnable: true },
    { sku: 'P-003', name: 'كرتون', unit_price: 3.5, unit_cost: 2, returnable: false },
  ]);
  ids.water = String(water._id); ids.carton = String(carton._id);
  await StockMovement.create({ product: water._id, qty: 100, type: 'opening', created_at: now() });
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (skip) return;
  server?.close();
  await mongoose.connection.dropDatabase();
  await disconnect();
});

const round = (n) => Math.round(n * 100) / 100;
const stockOf = async (a, pid) => (await a('GET', '/api/products')).data.find((p) => p.id === pid).stock;

test('auth is required and drivers cannot reach admin routes', { skip }, async () => {
  const anon = client();
  assert.equal((await anon('GET', '/api/customers')).status, 401);
  const d = client();
  assert.equal((await d('POST', '/api/auth/login', { phone: '0500000002', password: 'wrong' })).status, 401);
  assert.equal((await d('POST', '/api/auth/login', { phone: '+966500000002', password: 'driver-pass' })).status, 200);
  assert.equal((await d('GET', '/api/customers')).status, 403);
  assert.equal((await d('GET', '/api/dashboard')).status, 403);
  assert.equal((await d('GET', '/api/orders/not-an-id')).status, 400);
});

test('order lifecycle: create, assign, deliver with cash, settle, balances and stock', { skip }, async () => {
  const a = client();
  await a('POST', '/api/auth/login', { phone: '0500000001', password: 'admin-pass' });
  const c = await a('POST', '/api/customers', { name: 'بيت', phone: '0551234567', district: 'علياء' });
  assert.equal(c.status, 201);
  assert.equal(c.data.code, 's1');

  const o = await a('POST', '/api/orders', { customer_id: c.data.id, items: [{ product_id: ids.water, qty: 10 }, { product_id: ids.carton, qty: 2 }], driver_id: ids.driver });
  assert.equal(o.status, 201, JSON.stringify(o.data));
  const detail = await a('GET', `/api/orders/${o.data.id}`);
  assert.equal(detail.data.total, 67);
  assert.equal(detail.data.status, 'assigned');
  assert.match(detail.data.number, /^B-\d{6}$/);

  const d = client();
  await d('POST', '/api/auth/login', { phone: '0500000002', password: 'driver-pass' });
  const mine = await d('GET', '/api/orders?status=open');
  assert.equal(mine.data.length, 1);

  // driver delivers 8 gallons instead of 10, collects 3 empties, customer pays 40 cash
  const it = detail.data.items.find((i) => i.product_id === ids.water);
  const del = await d('POST', `/api/orders/${o.data.id}/deliver`, { qtys: { [it.id]: 8 }, empties_collected: 3, payment: { method: 'cash', amount: 40 } });
  assert.equal(del.status, 200, JSON.stringify(del.data));
  assert.equal(del.data.total, 55);
  assert.equal((await d('POST', `/api/orders/${o.data.id}/deliver`, {})).status, 409);

  const cust = await a('GET', `/api/customers/${c.data.id}`);
  assert.equal(cust.data.balance, 15);
  assert.equal(cust.data.empties_held, 5);

  assert.equal((await d('GET', '/api/cash')).data.length, 1);
  const dash = await a('GET', '/api/dashboard');
  assert.equal(dash.data.cash_with_drivers, 40);
  assert.equal(dash.data.total_debt, 15);
  assert.equal(dash.data.month.gross_profit, round(55 - (8 * 1.5 + 2 * 2)));
  assert.equal(dash.data.products.find((p) => p.id === ids.water).stock, 92);

  await a('POST', '/api/cash/settle', { driver_id: ids.driver });
  assert.equal((await a('GET', '/api/dashboard')).data.cash_with_drivers, 0);

  await a('POST', '/api/payments', { customer_id: c.data.id, amount: 15, method: 'transfer' });
  assert.equal((await a('GET', `/api/customers/${c.data.id}`)).data.balance, 0);

  const report = await a('GET', '/api/reports/daily');
  assert.equal(report.data.rows.reduce((s, r) => s + r.sales, 0), 55);
});

test('drivers cannot deliver other drivers\' orders; cancelling reverses stock', { skip }, async () => {
  const a = client();
  await a('POST', '/api/auth/login', { phone: '0500000001', password: 'admin-pass' });
  const o = await a('POST', '/api/orders', { new_customer: { name: 'جديد', phone: '0559999999' }, items: [{ product_id: ids.water, qty: 4 }] });
  assert.equal(o.status, 201, JSON.stringify(o.data));
  const d = client();
  await d('POST', '/api/auth/login', { phone: '0500000002', password: 'driver-pass' });
  assert.equal((await d('POST', `/api/orders/${o.data.id}/deliver`, {})).status, 403);
  assert.equal((await a('POST', `/api/orders/${o.data.id}/deliver`, {})).status, 200);
  const before = await stockOf(a, ids.water);
  assert.equal((await a('POST', `/api/orders/${o.data.id}/cancel`)).status, 200);
  assert.equal(await stockOf(a, ids.water), before + 4);
});

test('public order form creates a web order and reuses customers by phone', { skip }, async () => {
  const p = client();
  const r1 = await p('POST', '/api/public/order', { name: 'زائر', phone: '+966 55 123 4567', district: 'ملز', product_id: ids.water, qty: 3 });
  assert.equal(r1.status, 201, JSON.stringify(r1.data));
  assert.equal(r1.data.total, 18);
  assert.equal(await Customer.countDocuments({ phone: '0551234567' }), 1);
  assert.equal((await p('POST', '/api/public/order', { name: 'x', phone: '123', district: 'y', product_id: ids.water, qty: 1 })).status, 400);
});

test('Excel import is idempotent and continues customer codes', { skip }, async () => {
  const a = client();
  await a('POST', '/api/auth/login', { phone: '0500000001', password: 'admin-pass' });
  const data = {
    customers: [{ code: 's50', name: 'بيت', phone: '0500203007', district: 'علياء' }],
    products: [{ sku: 'P-002', name: 'مياه المنهل', unit_price: 8.5, unit_cost: 5.5, opening_stock: 0 }],
    sales: [{ invoice: null, date: '2026-11-11', customer_code: 's50', sku: 'P-002', qty: 99, unit_price: 8.5, total: 841.5, paid: 0, method: null }],
  };
  const r1 = await a('POST', '/api/admin/import', data);
  assert.deepEqual(r1.data, { customers: 1, products: 1, sales: 1, skipped: 0 });
  const r2 = await a('POST', '/api/admin/import', data);
  assert.deepEqual(r2.data, { customers: 0, products: 0, sales: 0, skipped: 1 });
  const c = await a('POST', '/api/customers', { name: 'بعد الاستيراد' });
  assert.equal(c.data.code, 's51');
  const debts = await a('GET', '/api/customers?debt=1');
  assert.ok(debts.data.some((x) => x.code === 's50' && x.balance === 841.5));
});

test('customers by product: cards, type filter, per-product figures and Excel status', { skip }, async () => {
  const a = client();
  await a('POST', '/api/auth/login', { phone: '0500000001', password: 'admin-pass' });
  const co = await a('POST', '/api/customers', { name: 'شركة النخبة', phone: '0577777777' });
  assert.equal(co.data.type, 'company');
  const home = await a('POST', '/api/customers', { name: 'بيت الاختبار', phone: '0588888888', type: 'home' });
  assert.equal(home.data.type, 'home');
  const o = await a('POST', '/api/orders', { customer_id: co.data.id, items: [{ product_id: ids.carton, qty: 10 }] });
  await a('POST', `/api/orders/${o.data.id}/deliver`, { delivered_on: '2026-01-01' });

  const cards = await a('GET', '/api/customers/by-product');
  assert.equal(cards.status, 200);
  const carton = cards.data.products.find((p) => p.id === ids.carton);
  assert.ok(carton.customers >= 1 && carton.company >= 1);
  assert.ok(carton.red >= 1, 'old unpaid order counts as red');
  assert.ok(cards.data.all.customers >= carton.customers);

  const list = await a('GET', `/api/customers?product=${ids.carton}&type=company`);
  const row = list.data.find((c) => c.id === co.data.id);
  assert.equal(row.product_qty, 10);
  assert.equal(row.product_billed, 35);
  assert.equal(row.status, 'red');
  assert.ok(list.data.every((c) => c.type === 'company'));
  assert.ok(!(await a('GET', `/api/customers?product=${ids.carton}&type=home`)).data.some((c) => c.id === co.data.id));
  assert.equal((await a('GET', `/api/customers?type=home`)).data.find((c) => c.id === home.data.id).status, 'none');

  const moved = await a('PUT', `/api/customers/${co.data.id}`, { name: 'شركة النخبة', phone: '0577777777', type: 'home' });
  assert.equal(moved.data.type, 'home');
});

test('coupon booklets: sell, deliver with coupons, bundle on delivery, cancel restores', { skip }, async () => {
  const a = client();
  await a('POST', '/api/auth/login', { phone: '0500000001', password: 'admin-pass' });
  const b = await a('POST', '/api/bundles', { name: 'دفتر 10 كوبونات + 2 مجانًا', coupons: 10, free_bottles: 2, price: 50 });
  assert.equal(b.status, 201, JSON.stringify(b.data));
  const c = await a('POST', '/api/customers', { name: 'بيت الكوبونات', phone: '0557000001' });

  // over the counter: 12 coupons credited, 50 billed, 30 paid in cash
  const sold = await a('POST', `/api/customers/${c.data.id}/coupons/sell`, { bundle_id: b.data.id, payment: { method: 'cash', amount: 30 } });
  assert.equal(sold.status, 201, JSON.stringify(sold.data));
  let cust = (await a('GET', `/api/customers/${c.data.id}`)).data;
  assert.equal(cust.coupons, 12);
  assert.equal(cust.balance, 20);

  // 5 gallons + 1 carton: gallons come off the coupons, carton is billed
  const o = await a('POST', '/api/orders', { customer_id: c.data.id, items: [{ product_id: ids.water, qty: 5 }, { product_id: ids.carton, qty: 1 }] });
  const del = await a('POST', `/api/orders/${o.data.id}/deliver`, { use_coupons: true, payment: { method: 'credit' } });
  assert.equal(del.status, 200, JSON.stringify(del.data));
  assert.equal(del.data.coupons_used, 5);
  assert.equal(del.data.total, 3.5);
  cust = (await a('GET', `/api/customers/${c.data.id}`)).data;
  assert.equal(cust.coupons, 7);
  assert.equal(cust.balance, 23.5);
  assert.equal(cust.coupon_entries.length, 2);

  // cancelling gives the coupons back
  assert.equal((await a('POST', `/api/orders/${o.data.id}/cancel`)).status, 200);
  assert.equal((await a('GET', `/api/customers/${c.data.id}`)).data.coupons, 12);

  // adjust cannot go below zero
  assert.equal((await a('POST', `/api/customers/${c.data.id}/coupons/adjust`, { qty: -20, note: 'x' })).status, 400);
  assert.equal((await a('POST', `/api/customers/${c.data.id}/coupons/adjust`, { qty: -2, note: 'تصحيح' })).status, 200);

  // public: cart + booklet + weekly subscription in one go, then tracking
  const p = client();
  const cat = await p('GET', '/api/public/catalog');
  assert.equal(cat.data.bundles.length, 1);
  const web = await p('POST', '/api/public/order', {
    name: 'عميل الموقع', phone: '0557000002', district: 'النرجس', items: [{ product_id: ids.water, qty: 4 }],
    bundle_id: b.data.id, every_days: 7,
  });
  assert.equal(web.status, 201, JSON.stringify(web.data));
  assert.equal(web.data.due, 74);
  const tr = await p('GET', `/api/public/track?number=${web.data.number}&phone=0557000002`);
  assert.equal(tr.data.status, 'new');
  assert.equal((await p('GET', `/api/public/track?number=${web.data.number}&phone=0557000009`)).status, 404);

  // deliver selling the requested booklet: the 4 gallons come off the new coupons, 50 is due
  const order = (await a('GET', '/api/orders?status=open')).data.find((x) => x.number === web.data.number);
  assert.equal(order.bundle_request.id, b.data.id);
  const d2 = await a('POST', `/api/orders/${order.id}/deliver`, { sell_bundle: true, payment: { method: 'transfer' } });
  assert.equal(d2.status, 200, JSON.stringify(d2.data));
  assert.equal(d2.data.coupons_used, 4);
  assert.equal(d2.data.due, 50);
  const wc = (await a('GET', `/api/customers/${order.customer_id}`)).data;
  assert.equal(wc.coupons, 8);
  assert.equal(wc.balance, 0);
  assert.equal(wc.subscriptions[0].status, 'pending');
});

test('subscriptions create due orders once and move the next date on', { skip }, async () => {
  const a = client();
  await a('POST', '/api/auth/login', { phone: '0500000001', password: 'admin-pass' });
  const c = await a('POST', '/api/customers', { name: 'مكتب الاشتراك', phone: '0557000003' });
  const s = await a('POST', '/api/subscriptions', { customer_id: c.data.id, product_id: ids.water, qty: 6, every_days: 7, next_date: '2020-01-01', driver_id: ids.driver });
  assert.equal(s.status, 201, JSON.stringify(s.data));
  const r1 = await a('POST', '/api/subscriptions/run');
  assert.ok(r1.data.created >= 1);
  const r2 = await a('POST', '/api/subscriptions/run');
  assert.equal(r2.data.created, 0);
  const orders = (await a('GET', '/api/orders?status=open')).data.filter((o) => o.customer_id === c.data.id);
  assert.equal(orders.length, 1);
  assert.equal(orders[0].source, 'subscription');
  assert.equal(orders[0].status, 'assigned');
  const sub = (await a('GET', '/api/subscriptions')).data.find((x) => x.id === s.data.id);
  assert.ok(sub.next_date > '2020-01-01');
  assert.equal((await a('PUT', `/api/subscriptions/${s.data.id}`, { status: 'paused' })).status, 200);
  const dash = await a('GET', '/api/dashboard');
  assert.ok(dash.data.subscriptions.pending >= 1);
});


test('product photos and edits; driver profiles track sales', { skip }, async () => {
  const a = client();
  await a('POST', '/api/auth/login', { phone: '0500000001', password: 'admin-pass' });
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  assert.equal((await a('PUT', `/api/products/${ids.water}/image`, { data: `data:image/png;base64,${png.replace('iVBO', 'AAAA')}` })).status, 400);
  const up = await a('PUT', `/api/products/${ids.water}/image`, { data: `data:image/png;base64,${png}` });
  assert.equal(up.status, 200, JSON.stringify(up.data));
  const img = await fetch(base + up.data.image_url);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');
  const ed = await a('PUT', `/api/products/${ids.water}`, { name: 'مياه بسمة', unit_price: 6, unit_cost: 1.5, returnable: true, size: '18.9 لتر', description: 'جالون' });
  assert.equal(ed.status, 200);
  const cat = (await client()('GET', '/api/public/catalog')).data.products.find((p) => p.id === ids.water);
  assert.equal(cat.size, '18.9 لتر');
  assert.equal(cat.image_url, up.data.image_url);
  assert.equal((await a('DELETE', `/api/products/${ids.water}/image`)).status, 200);

  // driver profile: the lifecycle test delivered with cash as this driver
  assert.equal((await a('PUT', `/api/users/${ids.driver}`, { vehicle: 'هايلكس 1234', area: 'النرجس' })).status, 200);
  const sum = (await a('GET', '/api/drivers/summary')).data;
  const row = sum.drivers.find((d) => d.id === ids.driver);
  assert.ok(row.orders >= 1 && row.sales > 0, JSON.stringify(row));
  const d = client();
  await d('POST', '/api/auth/login', { phone: '0500000002', password: 'driver-pass' });
  const me = await d('GET', '/api/drivers/me/profile');
  assert.equal(me.status, 200, JSON.stringify(me.data));
  assert.equal(me.data.driver.vehicle, 'هايلكس 1234');
  assert.equal(me.data.totals.orders, row.orders);
  assert.ok(me.data.days.length >= 1);
  assert.equal((await d('GET', `/api/drivers/${ids.admin}/profile`)).status, 403);
  assert.equal((await d('GET', '/api/drivers/summary')).status, 403);
});

test('delivery time, mosque delivery, on-the-way tracking and ratings', { skip }, async () => {
  const a = client();
  await a('POST', '/api/auth/login', { phone: '0500000001', password: 'admin-pass' });
  const p = client();
  const bad = await p('POST', '/api/public/order', { name: 'x', phone: '0558000001', district: 'النرجس', items: [{ product_id: ids.water, qty: 1 }], slot: 'asap', scheduled_for: '2099-01-01' });
  assert.equal(bad.status, 400);
  const web = await p('POST', '/api/public/order', {
    name: 'متبرع', phone: '0558000001', items: [{ product_id: ids.water, qty: 10 }], slot: 'evening', pay_with: 'transfer',
    deliver_to: { kind: 'mosque', name: 'جامع الراجحي', district: 'الملقا', map_url: 'https://maps.app.goo.gl/x' },
  });
  assert.equal(web.status, 201, JSON.stringify(web.data));
  const order = (await a('GET', '/api/orders?status=open')).data.find((x) => x.number === web.data.number);
  assert.equal(order.deliver_to.name, 'جامع الراجحي');
  assert.equal(order.slot, 'evening');
  assert.equal(order.pay_with, 'transfer');

  // assign → driver taps "on my way" → tracking shows it
  assert.equal((await a('PUT', `/api/orders/${order.id}`, { driver_id: ids.driver })).status, 200);
  const d = client();
  await d('POST', '/api/auth/login', { phone: '0500000002', password: 'driver-pass' });
  assert.equal((await d('POST', `/api/orders/${order.id}/depart`)).status, 200);
  let tr = (await p('GET', `/api/public/track?number=${web.data.number}&phone=0558000001`)).data;
  assert.ok(tr.timeline.assigned && tr.timeline.departed);
  assert.equal(tr.driver, 'Driver');
  assert.equal(tr.can_rate, false);
  assert.equal((await p('POST', '/api/public/rate', { number: web.data.number, phone: '0558000001', stars: 5 })).status, 409);

  assert.equal((await d('POST', `/api/orders/${order.id}/deliver`, { payment: { method: 'transfer' } })).status, 200);
  tr = (await p('GET', `/api/public/track?number=${web.data.number}&phone=0558000001`)).data;
  assert.equal(tr.can_rate, true);
  assert.equal((await p('POST', '/api/public/rate', { number: web.data.number, phone: '0558000009', stars: 5 })).status, 404);
  assert.equal((await p('POST', '/api/public/rate', { number: web.data.number, phone: '0558000001', stars: 4, comment: 'ممتاز' })).status, 200);
  assert.equal((await p('POST', '/api/public/rate', { number: web.data.number, phone: '0558000001', stars: 1 })).status, 409);
  const prof = (await a('GET', `/api/drivers/${ids.driver}/profile`)).data;
  assert.ok(prof.totals.ratings >= 1 && prof.reviews.some((r) => r.comment === 'ممتاز'));
  assert.ok((await a('GET', '/api/dashboard')).data.rating.n >= 1);
});

test('many products, drivers and customers: special prices, usual driver, bulk/auto assign, quick sale, repeat, van', { skip }, async () => {
  const a = client();
  await a('POST', '/api/auth/login', { phone: '0500000001', password: 'admin-pass' });
  const d2 = await a('POST', '/api/users', { name: 'Second Driver', phone: '0500000077', password: 'driver2-pass', role: 'driver' });
  assert.equal(d2.status, 201, JSON.stringify(d2.data));
  assert.equal((await a('PUT', `/api/users/${d2.data.id}`, { area: 'الياسمين، حي العارض' })).status, 200);

  // company with a special price and a usual driver
  const c = await a('POST', '/api/customers', { name: 'شركة الأمل', phone: '0559000001', district: 'النرجس', driver_id: ids.driver });
  assert.equal(c.status, 201, JSON.stringify(c.data));
  assert.equal(c.data.driver_id, ids.driver);
  const pr = await a('PUT', `/api/customers/${c.data.id}/prices`, { prices: [{ product_id: ids.water, price: 5 }, { product_id: ids.carton, price: '' }] });
  assert.equal(pr.status, 200, JSON.stringify(pr.data));
  assert.equal(pr.data.prices.length, 1);
  const o = await a('POST', '/api/orders', { customer_id: c.data.id, items: [{ product_id: ids.water, qty: 10 }, { product_id: ids.carton, qty: 2 }] });
  let od = (await a('GET', `/api/orders/${o.data.id}`)).data;
  assert.equal(od.total, 57); // 10×5 special + 2×3.5
  assert.equal(od.driver_id, ids.driver); // went to the usual driver
  assert.equal(od.status, 'assigned');

  // repeat last order
  const rep = await a('POST', `/api/customers/${c.data.id}/repeat`, {});
  assert.equal(rep.status, 201, JSON.stringify(rep.data));
  assert.equal((await a('GET', `/api/orders/${rep.data.id}`)).data.total, 57);

  // bulk assign both to the second driver, then unassign one
  const bulk = await a('POST', '/api/orders/assign', { ids: [o.data.id, rep.data.id], driver_id: d2.data.id });
  assert.equal(bulk.data.updated, 2);
  assert.equal((await a('POST', '/api/orders/assign', { ids: [rep.data.id], driver_id: null })).data.updated, 1);

  // auto-assign by district: a customer in العارض goes to the second driver (his area), the unassigned repeat goes back to the usual driver
  const c2 = await a('POST', '/api/customers', { name: 'بيت العارض', phone: '0559000002', district: 'حي العارض' });
  const o2 = await a('POST', '/api/orders', { customer_id: c2.data.id, items: [{ product_id: ids.water, qty: 3 }] });
  const auto = await a('POST', '/api/orders/auto-assign');
  assert.ok(auto.data.assigned >= 2, JSON.stringify(auto.data));
  assert.equal((await a('GET', `/api/orders/${o2.data.id}`)).data.driver_id, d2.data.id);
  assert.equal((await a('GET', `/api/orders/${rep.data.id}`)).data.driver_id, ids.driver);

  // driver quick sale to a new walk-in customer + van sheet
  const d = client();
  await d('POST', '/api/auth/login', { phone: '0500000002', password: 'driver-pass' });
  assert.equal((await d('GET', '/api/customers/lookup?phone=0559000001')).data.name, 'شركة الأمل');
  const q = await d('POST', '/api/orders/quick', { new_customer: { phone: '0559000003', name: 'محل الطريق' }, items: [{ product_id: ids.water, qty: 4 }], payment: { method: 'cash' } });
  assert.equal(q.status, 201, JSON.stringify(q.data));
  assert.equal(q.data.total, 24);
  const van = await a('PUT', '/api/van', { driver_id: ids.driver, items: [{ product_id: ids.water, loaded: 50, returned: 10 }] });
  assert.equal(van.status, 200, JSON.stringify(van.data));
  const mine = (await d('GET', '/api/van')).data;
  const w = mine.rows.find((x) => x.product_id === ids.water);
  assert.equal(w.loaded, 50);
  assert.ok(w.delivered >= 4);
  assert.equal(w.left, 50 - w.delivered - 10);
  assert.equal((await d('PUT', '/api/van', { driver_id: ids.driver, items: [] })).status, 403);
});

test('sample data fills every section and clears without touching real records', { skip }, async () => {
  const a = client();
  await a('POST', '/api/auth/login', { phone: '0500000001', password: 'admin-pass' });
  const before = { customers: (await a('GET', '/api/customers')).data.length, products: (await a('GET', '/api/products')).data.length };
  const load = await a('POST', '/api/admin/sample');
  assert.equal(load.status, 201, JSON.stringify(load.data));
  assert.ok(load.data.counts.Customer >= 10 && load.data.counts.Order >= 20 && load.data.counts.User === 2, JSON.stringify(load.data.counts));
  assert.equal((await a('POST', '/api/admin/sample')).status, 409);
  const custs = (await a('GET', '/api/customers')).data;
  assert.ok(custs.length >= before.customers + 10);
  const open = (await a('GET', '/api/orders?status=open')).data;
  assert.ok(open.some((o) => o.sample && o.deliver_to));
  assert.ok((await a('GET', '/api/van')).data.length >= 2);
  assert.ok((await a('GET', '/api/dashboard')).data.month.sales > 0);
  const clr = await a('DELETE', '/api/admin/sample');
  assert.equal(clr.status, 200, JSON.stringify(clr.data));
  const after = await a('GET', '/api/admin/sample');
  assert.equal(after.data.loaded, false, JSON.stringify(after.data));
  assert.equal((await a('GET', '/api/customers')).data.length, before.customers);
  assert.equal((await a('GET', '/api/products')).data.length, before.products);
  assert.ok(!(await a('GET', '/api/orders?status=')).data.some((o) => o.sample));
});

test('first-run setup: needs the code, creates up to 5 users with an admin first, then locks', { skip }, async () => {
  const code = 'TEST-SETUP-CODE';
  process.env.SETUP_CODE_SHA256 = (await import('node:crypto')).createHash('sha256').update(code).digest('hex');
  const p = client();
  // an admin already exists from before(): setup is locked
  assert.equal((await p('GET', '/api/setup/status')).data.needed, false);
  assert.equal((await p('POST', '/api/setup', { code, users: [{ name: 'X', phone: '0511111111', password: '12345678' }] })).status, 409);

  await User.deleteMany({});
  assert.equal((await p('GET', '/api/setup/status')).data.needed, true);
  assert.equal((await p('POST', '/api/setup', { code: 'wrong', users: [{ name: 'X', phone: '0511111111', password: '12345678' }] })).status, 403);
  const six = Array.from({ length: 6 }, (_, i) => ({ name: `U${i}`, phone: `051111111${i}`, password: '12345678' }));
  assert.equal((await p('POST', '/api/setup', { code, users: six })).status, 400);
  assert.equal((await p('POST', '/api/setup', { code, users: [{ name: 'A', phone: '0511111111', password: 'short' }] })).status, 400);

  const ok = await p('POST', '/api/setup', {
    code,
    users: [
      { name: 'المدير', phone: '0511111111', password: 'admin-pass-1', role: 'driver' }, // first is always admin
      { name: 'سائق', phone: '0522222222', password: 'driver-pass-1' },
      { name: 'مشرف', phone: '0533333333', password: 'admin-pass-2', role: 'admin' },
      { name: '', phone: '', password: '' }, // empty rows are ignored
    ],
  });
  assert.equal(ok.status, 201, JSON.stringify(ok.data));
  assert.deepEqual(ok.data.created.map((u) => u.role), ['admin', 'driver', 'admin']);
  assert.equal((await p('POST', '/api/setup', { code, users: [{ name: 'B', phone: '0544444444', password: '12345678' }] })).status, 409);
  assert.equal((await p('GET', '/api/setup/status')).data.needed, false);
  assert.equal((await p('POST', '/api/auth/login', { phone: '0511111111', password: 'admin-pass-1' })).data.role, 'admin');
  delete process.env.SETUP_CODE_SHA256;
});

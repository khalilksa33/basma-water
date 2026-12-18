import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import knexLib from 'knex';
import { makeConfig } from '../db.js';
import { migrateLatest } from '../schema.js';
import { createApp } from '../app.js';
import { hashPassword } from '../auth.js';
import { now } from '../util.js';

let db; let server; let base;

function client() {
  let cookie = '';
  return async (method, url, body) => {
    const res = await fetch(base + url, {
      method, headers: { 'content-type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const data = await res.json().catch(() => null);
    return { status: res.status, data };
  };
}

before(async () => {
  db = knexLib(makeConfig({ SQLITE_FILE: ':memory:' }));
  await migrateLatest(db);
  await db('users').insert([
    { name: 'Admin', phone: '0500000001', role: 'admin', password_hash: await hashPassword('admin-pass'), active: true, created_at: now() },
    { name: 'Driver', phone: '0500000002', role: 'driver', password_hash: await hashPassword('driver-pass'), active: true, created_at: now() },
  ]);
  await db('products').insert([
    { sku: 'P-001', name: 'مياه بسمة', unit_price: 6, unit_cost: 1.5, returnable: true, active: true },
    { sku: 'P-003', name: 'كرتون', unit_price: 3.5, unit_cost: 2, returnable: false, active: true },
  ]);
  await db('stock_movements').insert({ product_id: 1, qty: 100, type: 'opening', created_at: now() });
  server = createApp(db).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => { server.close(); await db.destroy(); });

test('auth is required and drivers cannot reach admin routes', async () => {
  const anon = client();
  assert.equal((await anon('GET', '/api/customers')).status, 401);
  const d = client();
  assert.equal((await d('POST', '/api/auth/login', { phone: '0500000002', password: 'wrong' })).status, 401);
  assert.equal((await d('POST', '/api/auth/login', { phone: '+966500000002', password: 'driver-pass' })).status, 200);
  assert.equal((await d('GET', '/api/customers')).status, 403);
  assert.equal((await d('GET', '/api/dashboard')).status, 403);
});

test('order lifecycle: create, assign, deliver with cash, settle, balances and stock', async () => {
  const a = client();
  await a('POST', '/api/auth/login', { phone: '0500000001', password: 'admin-pass' });
  const c = await a('POST', '/api/customers', { name: 'بيت', phone: '0551234567', district: 'علياء' });
  assert.equal(c.status, 201);
  assert.equal(c.data.code, 's1');

  const o = await a('POST', '/api/orders', { customer_id: c.data.id, items: [{ product_id: 1, qty: 10 }, { product_id: 2, qty: 2 }], driver_id: 2 });
  assert.equal(o.status, 201);
  const detail = await a('GET', `/api/orders/${o.data.id}`);
  assert.equal(detail.data.total, 67);
  assert.equal(detail.data.status, 'assigned');
  assert.match(detail.data.number, /^B-\d{6}$/);

  const d = client();
  await d('POST', '/api/auth/login', { phone: '0500000002', password: 'driver-pass' });
  const mine = await d('GET', '/api/orders?status=open');
  assert.equal(mine.data.length, 1);

  // driver delivers 8 gallons instead of 10, collects 3 empties, customer pays 40 cash
  const it = detail.data.items.find((i) => i.product_id === 1);
  const del = await d('POST', `/api/orders/${o.data.id}/deliver`, { qtys: { [it.id]: 8 }, empties_collected: 3, payment: { method: 'cash', amount: 40 } });
  assert.equal(del.status, 200);
  assert.equal(del.data.total, 55);
  assert.equal((await d('POST', `/api/orders/${o.data.id}/deliver`, {})).status, 409);

  const cust = await a('GET', `/api/customers/${c.data.id}`);
  assert.equal(cust.data.balance, 15);
  assert.equal(cust.data.empties_held, 5);

  const cash = await d('GET', '/api/cash');
  assert.equal(cash.data.length, 1);
  const dash = await a('GET', '/api/dashboard');
  assert.equal(dash.data.cash_with_drivers, 40);
  assert.equal(dash.data.total_debt, 15);
  assert.equal(dash.data.month.gross_profit, round(55 - (8 * 1.5 + 2 * 2)));
  assert.equal(dash.data.products.find((p) => p.id === 1).stock, 92);

  await a('POST', '/api/cash/settle', { driver_id: 2 });
  assert.equal((await a('GET', '/api/dashboard')).data.cash_with_drivers, 0);

  // later payment clears the debt
  await a('POST', '/api/payments', { customer_id: c.data.id, amount: 15, method: 'transfer' });
  assert.equal((await a('GET', `/api/customers/${c.data.id}`)).data.balance, 0);
});

test('drivers cannot deliver other drivers\' orders; cancelling reverses stock', async () => {
  const a = client();
  await a('POST', '/api/auth/login', { phone: '0500000001', password: 'admin-pass' });
  const o = await a('POST', '/api/orders', { new_customer: { name: 'جديد', phone: '0559999999' }, items: [{ product_id: 1, qty: 4 }] });
  const d = client();
  await d('POST', '/api/auth/login', { phone: '0500000002', password: 'driver-pass' });
  assert.equal((await d('POST', `/api/orders/${o.data.id}/deliver`, {})).status, 403);
  await a('POST', `/api/orders/${o.data.id}/deliver`, {});
  const before = (await a('GET', '/api/products')).data.find((p) => p.id === 1).stock;
  assert.equal((await a('POST', `/api/orders/${o.data.id}/cancel`)).status, 200);
  const afterStock = (await a('GET', '/api/products')).data.find((p) => p.id === 1).stock;
  assert.equal(afterStock, before + 4);
});

test('public order form creates a web order and reuses customers by phone', async () => {
  const p = client();
  const r1 = await p('POST', '/api/public/order', { name: 'زائر', phone: '+966 55 123 4567', district: 'ملز', product_id: 1, qty: 3 });
  assert.equal(r1.status, 201);
  assert.equal(r1.data.total, 18);
  const count = await db('customers').where({ phone: '0551234567' }).count({ n: 'id' }).first();
  assert.equal(Number(count.n), 1);
  assert.equal((await p('POST', '/api/public/order', { name: 'x', phone: '123', district: 'y', product_id: 1, qty: 1 })).status, 400);
});

function round(n) { return Math.round(n * 100) / 100; }

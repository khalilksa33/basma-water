// Sample (demo) data across every section, marked sample: true so it can be cleared without touching real records.
import crypto from 'node:crypto';
import {
  Bundle, CouponEntry, Customer, Expense, Order, Payment, Product, Purchase, StockMovement, Subscription, User, VanLoad,
} from './models.js';
import { createOrder, deliverOrder, sellBundle, cancelOrder, addDays, nextCustomerCode } from './services.js';
import { hashPassword } from './auth.js';
import { today, now, HttpError } from './util.js';

const MODELS = { Order, Payment, CouponEntry, StockMovement, Subscription, Purchase, Expense, Bundle, VanLoad, Customer, User, Product };

export async function sampleStatus() {
  const counts = {};
  let total = 0;
  for (const [k, M] of Object.entries(MODELS)) { counts[k] = await M.countDocuments({ sample: true }); total += counts[k]; }
  return { loaded: total > 0, total, counts };
}

// small deterministic random, so the sample looks the same each time
function rng(seed) { let x = seed; return () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; }; }

async function freePhone(base) {
  for (let i = 0; i < 200; i++) {
    const p = `05${String(base + i).padStart(8, '0')}`;
    if (!(await Customer.exists({ phone: p })) && !(await User.exists({ phone: p }))) return p;
  }
  throw new HttpError(409, 'تعذّر إيجاد أرقام جوال تجريبية');
}

export async function loadSample(admin) {
  if ((await sampleStatus()).loaded) throw new HttpError(409, 'البيانات التجريبية محمّلة مسبقًا — امسحها أولًا');
  const rand = rng(42);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const t = today();
  const ts = now();

  // products: two sample ones next to the real ones
  const sp = await Product.insertMany([
    { sku: `S-${Date.now() % 100000}-1`, name: 'مياه بسمة صغير 330 مل × 40', unit_price: 12, unit_cost: 7, returnable: false, active: true, size: 'كرتون', description: 'عبوات صغيرة للمكاتب والمناسبات', sample: true },
    { sku: `S-${Date.now() % 100000}-2`, name: 'مياه بسمة 5 لتر × 4', unit_price: 10, unit_cost: 6, returnable: false, active: true, size: '4 عبوات', description: 'للرحلات والاستراحات', sample: true },
  ]);
  let products = await Product.find({ active: true }).lean();
  if (!products.some((p) => p.returnable)) {
    const [g] = await Product.insertMany([{ sku: `S-${Date.now() % 100000}-3`, name: 'جالون مياه 18.9 لتر', unit_price: 6, unit_cost: 1.5, returnable: true, active: true, sample: true }]);
    products = [...products, g.toObject()];
  }
  const gallon = products.filter((p) => p.returnable);
  const other = products.filter((p) => !p.returnable);

  // stock in
  for (const [days, supplier] of [[25, 'مصنع المياه الصحية'], [8, 'مستودع الشمال']]) {
    const items = products.map((p) => ({ product: p._id, name: p.name, qty: p.returnable ? 400 : 120, unit_cost: p.unit_cost || 1 }));
    const [pu] = await Purchase.insertMany([{ supplier, date: addDays(t, -days), total: items.reduce((a, i) => a + i.qty * i.unit_cost, 0), note: 'فاتورة تجريبية', items, created_by: admin.id, created_at: ts, sample: true }]);
    await StockMovement.insertMany(items.map((i) => ({ product: i.product, qty: i.qty, type: 'purchase', ref: pu._id, created_at: ts, sample: true })));
  }

  // drivers
  const pw = await hashPassword(crypto.randomBytes(18).toString('hex')); // sample drivers cannot sign in
  const drivers = [];
  for (const [name, vehicle, area] of [
    ['فهد (تجريبي)', 'هايلكس — أ ب ج 1234', 'النرجس، الملقا، الياسمين، القيروان'],
    ['سالم (تجريبي)', 'دينا — د هـ و 5678', 'العارض، حطين، الربيع، الصحافة'],
  ]) {
    drivers.push(await User.create({ name, phone: await freePhone(90000001), password_hash: pw, role: 'driver', active: true, vehicle, area, joined_on: addDays(t, -60), created_at: ts, sample: true }));
  }

  // offers
  const [b1, b2] = await Bundle.insertMany([
    { name: 'دفتر 25 كوبون + 2 جالون مجانًا', name_en: '25 coupons + 2 free gallons', coupons: 25, free_bottles: 2, price: 150, public: true, active: true, created_at: ts, sample: true },
    { name: 'دفتر 60 كوبون + 5 مجانًا', name_en: '60 coupons + 5 free', coupons: 60, free_bottles: 5, price: 330, public: true, active: true, created_at: ts, sample: true },
  ]);

  // customers
  const names = [
    ['بيت أبو خالد', 'home', 'النرجس'], ['شركة الريادة للتقنية', 'company', 'الملقا'], ['جامع الإحسان', 'company', 'الياسمين'],
    ['بيت أم سارة', 'home', 'العارض'], ['مؤسسة النخبة للمقاولات', 'company', 'حطين'], ['بيت عبدالله الشهري', 'home', 'القيروان'],
    ['مدرسة الفجر الأهلية', 'company', 'الربيع'], ['استراحة الوادي', 'company', 'الصحافة'], ['بيت محمد القحطاني', 'home', 'النرجس'],
    ['مكتب الأفق العقاري', 'company', 'الملقا'],
  ];
  const custs = [];
  for (const [i, [name, type, district]] of names.entries()) {
    const driver = drivers[i % 2]._id;
    const c = await Customer.create({
      code: await nextCustomerCode(), name, type, district, phone: await freePhone(90001001 + i * 3),
      address: `شارع ${10 + i}، بجوار ${pick(['المسجد', 'الصيدلية', 'المدرسة', 'البقالة'])}`, map_url: 'https://maps.google.com/?q=Riyadh',
      driver: i % 3 === 2 ? undefined : driver, created_at: ts, sample: true,
      prices: type === 'company' && gallon[0] ? [{ product: gallon[0]._id, price: Math.max(1, gallon[0].unit_price - 1) }] : [],
    });
    custs.push(c);
  }

  const asAdmin = { id: admin.id, role: 'admin' };
  const items = () => {
    const out = [{ product_id: String(pick(gallon)._id), qty: 2 + Math.floor(rand() * 10) }];
    if (other.length && rand() < 0.4) out.push({ product_id: String(pick(other)._id), qty: 1 + Math.floor(rand() * 4) });
    return out;
  };

  // coupon booklets for two customers
  await sellBundle(String(custs[0]._id), { bundle_id: String(b1._id), payment: { method: 'cash' }, user: asAdmin, date: addDays(t, -12) });
  await sellBundle(String(custs[5]._id), { bundle_id: String(b2._id), payment: { method: 'transfer', reference: 'تحويل تجريبي' }, user: asAdmin, date: addDays(t, -5) });

  // delivered history over the last 3 weeks (some paid, some on credit so debts age)
  const orderIds = [];
  for (const [ci, c] of custs.entries()) {
    const n = 2 + (ci % 3);
    for (let k = 0; k < n; k++) {
      const back = Math.min(21, 1 + Math.floor(rand() * 20) + (ci === 3 || ci === 7 ? 15 : 0));
      const day = addDays(t, -back);
      const driver = drivers[(ci + k) % 2];
      const oid = await createOrder({ customer_id: String(c._id), items: items(), source: pick(['phone', 'whatsapp', 'web']), driver_id: String(driver._id), scheduled_for: day, created_by: admin.id, slot: pick(['morning', 'afternoon', 'evening']) });
      orderIds.push(oid);
      const pay = ci === 3 || ci === 7 ? { method: 'credit' } : pick([{ method: 'cash' }, { method: 'cash' }, { method: 'transfer', reference: 'الراجحي' }, { method: 'credit' }]);
      await deliverOrder(oid, { user: { id: String(driver._id), role: 'driver' }, payment: pay, delivered_on: day, empties_collected: 2, use_coupons: true });
      await Order.updateOne({ _id: oid }, { $set: { created_at: `${day}T08:${String(10 + k).padStart(2, '0')}:00`, delivered_at: `${day}T${11 + k}:30:00` } });
      if (rand() < 0.5) {
        await Order.updateOne({ _id: oid }, { $set: { rating: { stars: pick([5, 5, 4, 4, 3]), comment: pick(['ممتاز وسريع', 'السائق محترم', 'وصل في الوقت', null]), at: ts } } });
      }
    }
  }
  // cash from earlier days already handed to the office; today's stays with the drivers
  await Payment.updateMany({ customer: { $in: custs.map((c) => c._id) }, paid_on: { $lt: t } }, { $set: { settled_at: ts } });

  // today's open orders: unassigned, assigned, on the way, a mosque donation, and one cancelled
  const open = [
    { c: 1, driver: null, slot: 'asap' }, { c: 4, driver: null, slot: 'morning' }, { c: 6, driver: 0, slot: 'afternoon' },
    { c: 8, driver: 1, slot: 'evening', departed: true }, { c: 2, driver: 0, slot: 'asap', mosque: true },
  ];
  for (const o of open) {
    const oid = await createOrder({
      customer_id: String(custs[o.c]._id), items: items(), source: 'web', driver_id: o.driver == null ? null : String(drivers[o.driver]._id),
      scheduled_for: t, slot: o.slot, pay_with: pick(['cash', 'transfer']), created_by: admin.id,
      deliver_to: o.mosque ? { kind: 'mosque', name: 'جامع الملك فهد', district: 'الياسمين' } : null,
      notes: o.mosque ? 'صدقة — أرجو التوصيل قبل صلاة العصر' : undefined,
    });
    if (o.driver == null) await Order.updateOne({ _id: oid }, { $set: { status: 'new' }, $unset: { driver: 1, assigned_at: 1 } });
    if (o.departed) await Order.updateOne({ _id: oid }, { $set: { departed_at: ts } });
    orderIds.push(oid);
  }
  const cancelled = await createOrder({ customer_id: String(custs[9]._id), items: items(), source: 'phone', created_by: admin.id });
  await cancelOrder(cancelled);
  orderIds.push(cancelled);

  // subscriptions
  await Subscription.insertMany([
    { customer: custs[0]._id, product: gallon[0]._id, qty: 4, every_days: 7, next_date: addDays(t, 2), status: 'active', source: 'admin', driver: drivers[0]._id, created_at: ts, sample: true },
    { customer: custs[4]._id, product: gallon[0]._id, qty: 20, every_days: 14, next_date: addDays(t, 5), status: 'active', source: 'admin', created_at: ts, sample: true },
    { customer: custs[8]._id, product: gallon[0]._id, qty: 3, every_days: 30, next_date: addDays(t, 30), status: 'pending', source: 'web', created_at: ts, sample: true },
  ]);

  // expenses this month
  await Expense.insertMany([
    ['وقود', 180, 'سيارة فهد'], ['وقود', 150, 'سيارة سالم'], ['صيانة', 320, 'تغيير زيت وفلتر'], ['رواتب', 2500, 'دفعة جزئية'],
  ].map(([category, amount, note], i) => ({ date: addDays(t, -(i * 3)), category, amount, note, created_by: admin.id, created_at: ts, sample: true })));

  // van loads today
  for (const d of drivers) {
    await VanLoad.create({ driver: d._id, date: t, items: products.slice(0, 3).map((p) => ({ product: p._id, loaded: p.returnable ? 60 : 15, returned: 0 })), updated_by: admin.id, updated_at: ts, sample: true });
  }

  // mark everything these steps created
  const cids = custs.map((c) => c._id);
  await Order.updateMany({ _id: { $in: orderIds } }, { $set: { sample: true } });
  await Payment.updateMany({ customer: { $in: cids } }, { $set: { sample: true } });
  await CouponEntry.updateMany({ customer: { $in: cids } }, { $set: { sample: true } });
  await StockMovement.updateMany({ ref: { $in: orderIds } }, { $set: { sample: true } });
  return sampleStatus();
}

export async function clearSample() {
  const [drivers, products, customers] = await Promise.all([
    User.find({ sample: true }, '_id').lean(), Product.find({ sample: true }, '_id').lean(), Customer.find({ sample: true }, '_id').lean(),
  ]);
  const dids = drivers.map((d) => d._id); const pids = products.map((p) => p._id); const cids = customers.map((c) => c._id);
  const sampleOrders = (await Order.find({ $or: [{ sample: true }, { customer: { $in: cids } }] }, '_id').lean()).map((o) => o._id);
  const out = {};
  out.orders = (await Order.deleteMany({ _id: { $in: sampleOrders } })).deletedCount;
  out.payments = (await Payment.deleteMany({ $or: [{ sample: true }, { customer: { $in: cids } }, { order: { $in: sampleOrders } }] })).deletedCount;
  await CouponEntry.deleteMany({ $or: [{ sample: true }, { customer: { $in: cids } }] });
  await StockMovement.deleteMany({ $or: [{ sample: true }, { ref: { $in: sampleOrders } }] });
  await Subscription.deleteMany({ $or: [{ sample: true }, { customer: { $in: cids } }] });
  for (const M of [Purchase, Expense, Bundle, VanLoad]) await M.deleteMany({ sample: true });
  await VanLoad.deleteMany({ driver: { $in: dids } });
  out.customers = (await Customer.deleteMany({ _id: { $in: cids } })).deletedCount;

  // real records that point at sample drivers or products are kept, just unlinked
  await Customer.updateMany({ driver: { $in: dids } }, { $unset: { driver: 1 } });
  await Customer.updateMany({ 'prices.product': { $in: pids } }, { $pull: { prices: { product: { $in: pids } } } });
  await Order.updateMany({ driver: { $in: dids }, status: { $in: ['new', 'assigned'] } }, { $set: { status: 'new' }, $unset: { driver: 1, assigned_at: 1, departed_at: 1 } });
  await Subscription.updateMany({ driver: { $in: dids } }, { $unset: { driver: 1 } });
  const usedDrivers = new Set((await Order.distinct('driver', { driver: { $in: dids } })).map(String));
  out.drivers = (await User.deleteMany({ _id: { $in: dids.filter((d) => !usedDrivers.has(String(d))) } })).deletedCount;
  await User.updateMany({ _id: { $in: dids } }, { $set: { active: false }, $unset: { sample: 1 } }); // drivers used by real orders stay, switched off
  const usedProducts = new Set([
    ...(await Order.distinct('items.product', { 'items.product': { $in: pids } })).map(String),
    ...(await StockMovement.distinct('product', { product: { $in: pids } })).map(String),
  ]);
  out.products = (await Product.deleteMany({ _id: { $in: pids.filter((p) => !usedProducts.has(String(p))) } })).deletedCount;
  await Product.updateMany({ _id: { $in: pids } }, { $set: { active: false }, $unset: { sample: 1 } });
  return out;
}

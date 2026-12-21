import crypto from 'node:crypto';
import express from 'express';
import rateLimit from 'express-rate-limit';
import mongoose from 'mongoose';
import { ah, HttpError, int, num, str, ymd, now, today, round2, normPhone } from './util.js';
import { requireUser, requireAdmin, setSession, clearSession, hashPassword, checkPassword } from './auth.js';
import {
  Customer, Expense, Order, Payment, Product, Purchase, StockMovement, User,
} from './models.js';
import {
  settings, customerBalances, agingLevel, createOrder, deliverOrder, cancelOrder,
  findOrCreateCustomer, nextCustomerCode, stockLevels, importData, EMPTY_BALANCE, productStats, guessCustomerType,
} from './services.js';
import { withTxn } from './db.js';

/** Validate a MongoDB id from the request */
function id(v, name = 'id') {
  if (!mongoose.isValidObjectId(v) || String(v).length !== 24) throw new HttpError(400, `${name} غير صالح`);
  return String(v);
}
const optId = (v, name) => (v ? id(v, name) : null);
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const pub = (doc) => {
  if (!doc) return doc;
  const { _id, __v, password_hash, ...rest } = doc;
  return { id: String(_id), ...rest };
};

const customerOut = (c) => ({
  id: String(c._id), code: c.code, name: c.name, type: c.type || 'home', phone: c.phone || null, district: c.district || null,
  address: c.address || null, map_url: c.map_url || null, empties_held: c.empties_held || 0,
  notes: c.notes || null, created_at: c.created_at,
});

function orderOut(o) {
  const c = o.customer && typeof o.customer === 'object' && o.customer._id ? o.customer : null;
  const d = o.driver && typeof o.driver === 'object' && o.driver._id ? o.driver : null;
  return {
    id: String(o._id), number: o.number, status: o.status, source: o.source, total: o.total,
    scheduled_for: o.scheduled_for || null, delivered_on: o.delivered_on || null, delivered_at: o.delivered_at || null,
    empties_collected: o.empties_collected || 0, notes: o.notes || null, created_at: o.created_at,
    customer_id: String(c ? c._id : o.customer),
    customer_name: c?.name, customer_phone: c?.phone || null, district: c?.district || null,
    address: c?.address || null, map_url: c?.map_url || null, empties_held: c?.empties_held ?? null,
    driver_id: d ? String(d._id) : (o.driver ? String(o.driver) : null), driver_name: d?.name || null,
    items: (o.items || []).map((i) => ({
      id: String(i._id), product_id: String(i.product), name: i.name, qty: i.qty,
      unit_price: i.unit_price, line_total: i.line_total, returnable: !!i.returnable,
    })),
  };
}

const CUSTOMER_FIELDS = 'name phone district address map_url empties_held';

export function apiRouter() {
  const r = express.Router();

  // ---------- auth ----------
  const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });
  r.post('/auth/login', loginLimiter, ah(async (req, res) => {
    const phone = normPhone(req.body.phone);
    const user = phone && await User.findOne({ phone, active: true }).lean();
    if (!user || !(await checkPassword(String(req.body.password || ''), user.password_hash))) {
      throw new HttpError(401, 'رقم الجوال أو كلمة المرور غير صحيحة');
    }
    setSession(res, { id: String(user._id), role: user.role });
    res.json({ id: String(user._id), name: user.name, phone: user.phone, role: user.role });
  }));
  r.post('/auth/logout', (req, res) => { clearSession(res); res.json({ ok: true }); });
  r.get('/auth/me', (req, res) => res.json(req.user || null));

  // ---------- public ----------
  r.get('/public/products', ah(async (_req, res) => {
    const rows = await Product.find({ active: true }, 'name unit_price').sort({ sku: 1 }).lean();
    res.json(rows.map((p) => ({ id: String(p._id), name: p.name, unit_price: p.unit_price })));
  }));
  const publicLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false });
  r.post('/public/order', publicLimiter, ah(async (req, res) => {
    if (req.body.website) return res.json({ ok: true }); // honeypot
    const name = str(req.body.name, 'الاسم', { max: 120, required: true });
    const phone = normPhone(req.body.phone);
    if (!phone || !/^05\d{8}$/.test(phone)) throw new HttpError(400, 'رقم الجوال غير صالح (05XXXXXXXX)');
    const district = str(req.body.district, 'الحي', { max: 120, required: true });
    const address = str(req.body.address, 'العنوان', { max: 255 });
    const product_id = id(req.body.product_id, 'الصنف');
    const qty = int(req.body.qty, 'الكمية', { min: 1 });
    if (qty > 500) throw new HttpError(400, 'للكميات الكبيرة تواصل معنا عبر الواتساب');
    const customer_id = await withTxn((session) => findOrCreateCustomer({ name, phone, district, address }, session));
    const oid = await createOrder({
      customer_id, items: [{ product_id, qty }], source: 'web',
      notes: str(req.body.notes, 'الملاحظات', { max: 500 }),
    });
    const order = await Order.findById(oid, 'number total').lean();
    res.status(201).json({ number: order.number, total: order.total });
  }));

  // ---------- first-run setup: create up to 5 users (the first is the admin) ----------
  // Works only while no admin exists, and only with the setup code whose SHA-256 is in
  // SETUP_CODE_SHA256 (the code itself is never stored). Without that setting it is disabled.
  r.get('/setup/status', ah(async (_req, res) => {
    const enabled = Boolean(process.env.SETUP_CODE_SHA256);
    res.json({ needed: enabled && !(await User.exists({ role: 'admin' })) });
  }));
  const setupLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });
  r.post('/setup', setupLimiter, ah(async (req, res) => {
    const expected = String(process.env.SETUP_CODE_SHA256 || '').toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(expected)) throw new HttpError(403, 'الإعداد غير مفعّل');
    const given = crypto.createHash('sha256').update(String(req.body.code || '').trim()).digest();
    if (!crypto.timingSafeEqual(given, Buffer.from(expected, 'hex'))) throw new HttpError(403, 'رمز الإعداد غير صحيح');
    if (await User.exists({ role: 'admin' })) throw new HttpError(409, 'تم الإعداد مسبقًا — سجّل الدخول');

    const raw = (Array.isArray(req.body.users) ? req.body.users : [])
      .filter((u) => u && (String(u.name || '').trim() || String(u.phone || '').trim()));
    if (raw.length < 1 || raw.length > 5) throw new HttpError(400, 'أدخل من مستخدم واحد إلى 5 مستخدمين');
    const seen = new Set();
    const users = [];
    for (const [i, u] of raw.entries()) {
      const n = i + 1;
      const name = str(u.name, `اسم المستخدم ${n}`, { max: 100, required: true });
      const phone = normPhone(u.phone);
      if (!phone || !/^05\d{8}$/.test(phone)) throw new HttpError(400, `جوال المستخدم ${n} غير صالح (05XXXXXXXX)`);
      if (seen.has(phone)) throw new HttpError(400, `جوال المستخدم ${n} مكرر`);
      seen.add(phone);
      const password = String(u.password || '');
      if (password.length < 8) throw new HttpError(400, `كلمة مرور المستخدم ${n}: 8 أحرف على الأقل`);
      const role = i === 0 ? 'admin' : (u.role === 'admin' ? 'admin' : 'driver');
      users.push({ name, phone, role, password_hash: await hashPassword(password), active: true, created_at: now() });
    }
    await withTxn(async (session) => {
      const opt = session ? { session } : {};
      if (await User.exists({ role: 'admin' }).session(session)) throw new HttpError(409, 'تم الإعداد مسبقًا — سجّل الدخول');
      if (await User.exists({ phone: { $in: [...seen] } }).session(session)) throw new HttpError(409, 'أحد أرقام الجوال مستخدم مسبقًا');
      await User.create(users, { ordered: true, ...opt });
    });
    res.status(201).json({ created: users.map((u) => ({ name: u.name, phone: u.phone, role: u.role })) });
  }));

  // everything below needs a signed-in user
  r.use(requireUser);

  // ---------- dashboard ----------
  r.get('/dashboard', requireAdmin, ah(async (_req, res) => {
    const t = today();
    const monthStart = `${t.slice(0, 8)}01`;
    const s = await settings();
    const range = (from, to) => ({ status: 'delivered', delivered_on: { $gte: from, $lte: to } });
    const salesAgg = async (from, to) => (await Order.aggregate([
      { $match: range(from, to) }, { $group: { _id: null, v: { $sum: '$total' }, n: { $sum: 1 } } },
    ]))[0] || { v: 0, n: 0 };
    const [day, month, cogsRow, expRow, cashRow, payToday, payMonth] = await Promise.all([
      salesAgg(t, t), salesAgg(monthStart, t),
      Order.aggregate([{ $match: range(monthStart, t) }, { $unwind: '$items' },
        { $group: { _id: null, cost: { $sum: { $multiply: ['$items.qty', '$items.unit_cost'] } } } }]),
      Expense.aggregate([{ $match: { date: { $gte: monthStart, $lte: t } } }, { $group: { _id: null, v: { $sum: '$amount' } } }]),
      Payment.aggregate([{ $match: { method: 'cash', settled_at: null } }, { $group: { _id: null, v: { $sum: '$amount' } } }]),
      Payment.aggregate([{ $match: { paid_on: t } }, { $group: { _id: '$method', v: { $sum: '$amount' } } }]),
      Payment.aggregate([{ $match: { paid_on: { $gte: monthStart, $lte: t } } }, { $group: { _id: '$method', v: { $sum: '$amount' } } }]),
    ]);
    const pick = (rows, m) => round2(rows.find((x) => x._id === m)?.v || 0);

    const [balances, customers, stock, products, open] = await Promise.all([
      customerBalances(), Customer.find({}, 'code name phone district').lean(), stockLevels(),
      Product.find({ active: true }, 'sku name').sort({ sku: 1 }).lean(),
      Order.aggregate([{ $match: { status: { $in: ['new', 'assigned'] } } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    ]);
    const withBal = customers.map((c) => ({ ...customerOut(c), ...(balances.get(String(c._id)) || EMPTY_BALANCE) }));
    const debtors = withBal.filter((c) => c.balance > 0)
      .map((c) => ({ ...c, level: agingLevel(c.days_since, s) }))
      .sort((a, b) => (b.days_since ?? 0) - (a.days_since ?? 0));
    const top = withBal.filter((c) => c.billed > 0).sort((a, b) => b.billed - a.billed).slice(0, 5);

    const monthSales = round2(month.v);
    const gross = round2(monthSales - (cogsRow[0]?.cost || 0));
    const expenses = round2(expRow[0]?.v || 0);
    res.json({
      today: { sales: round2(day.v), orders: day.n, cash: pick(payToday, 'cash'), transfer: pick(payToday, 'transfer') },
      month: {
        sales: monthSales, orders: month.n, gross_profit: gross, expenses, net_profit: round2(gross - expenses),
        cash: pick(payMonth, 'cash'), transfer: pick(payMonth, 'transfer'),
      },
      cash_with_drivers: round2(cashRow[0]?.v || 0),
      total_debt: round2(debtors.reduce((a, d) => a + d.balance, 0)),
      debtors: debtors.slice(0, 10),
      top_customers: top,
      products: products.map((p) => ({ id: String(p._id), sku: p.sku, name: p.name, stock: stock.get(String(p._id)) || 0 })),
      low_stock: s.low_stock,
      open_orders: Object.fromEntries(open.map((o) => [o._id, o.n])),
      customers_count: customers.length,
    });
  }));

  // ---------- customers ----------
  /** Excel's "حالة الآجل": paid up, no orders yet, or the aging level */
  const creditStatus = (b, s) => (b.balance <= 0 ? (b.orders ? 'paid' : 'none') : agingLevel(b.days_since, s));

  r.get('/customers', requireAdmin, ah(async (req, res) => {
    const q = str(req.query.q, 'q', { max: 60 });
    const filter = {};
    if (q) {
      const re = new RegExp(escapeRe(q), 'i');
      const or = [{ name: re }, { district: re }, { code: q }];
      const p = normPhone(q);
      if (p && /^\d{3,}$/.test(p.replace(/^0/, ''))) or.push({ phone: new RegExp(escapeRe(p.replace(/^0/, ''))) });
      filter.$or = or;
    }
    if (req.query.type === 'home' || req.query.type === 'company') filter.type = req.query.type;
    const productId = req.query.product ? id(req.query.product, 'الصنف') : null;
    const [rows, balances, s, pstats] = await Promise.all([
      Customer.find(filter).limit(1000).lean(), customerBalances(), settings(), productId ? productStats(productId) : null,
    ]);
    const byCustomer = pstats ? new Map(pstats.map((x) => [String(x._id.customer), x])) : null;
    rows.sort((a, b) => (Number(a.code.slice(1)) || 0) - (Number(b.code.slice(1)) || 0));
    let out = rows
      .filter((c) => !byCustomer || byCustomer.has(String(c._id)))
      .map((c) => {
        const b = balances.get(String(c._id)) || EMPTY_BALANCE;
        const ps = byCustomer?.get(String(c._id));
        return {
          ...customerOut(c), ...b,
          level: b.balance > 0 ? agingLevel(b.days_since, s) : 'ok',
          status: creditStatus(b, s),
          ...(ps ? { product_qty: ps.qty, product_billed: ps.billed, product_last_order: ps.last, product_orders: ps.orders } : {}),
        };
      });
    if (req.query.debt === '1') {
      out = out.filter((c) => c.balance > 0).sort((a, b) => (b.days_since ?? 0) - (a.days_since ?? 0));
    }
    res.json(out);
  }));

  /** Cards for the customers section: one per product, with home/company counts and totals */
  r.get('/customers/by-product', requireAdmin, ah(async (_req, res) => {
    const [products, customers, stats, balances, s] = await Promise.all([
      Product.find({}, 'sku name active').sort({ sku: 1 }).lean(),
      Customer.find({}, 'type').lean(), productStats(), customerBalances(), settings(),
    ]);
    const typeOf = new Map(customers.map((c) => [String(c._id), c.type || 'home']));
    const summarize = (ids) => {
      const out = { customers: ids.length, home: 0, company: 0, debt: 0, yellow: 0, orange: 0, red: 0 };
      for (const cid of ids) {
        out[typeOf.get(cid) || 'home']++;
        const b = balances.get(cid);
        if (b && b.balance > 0) { out.debt += b.balance; out[agingLevel(b.days_since, s)] = (out[agingLevel(b.days_since, s)] || 0) + 1; }
      }
      out.debt = round2(out.debt);
      delete out.ok;
      return out;
    };
    const cards = products.map((p) => {
      const rows = stats.filter((x) => String(x._id.product) === String(p._id));
      return {
        id: String(p._id), sku: p.sku, name: p.name, active: p.active,
        qty: rows.reduce((a, x) => a + x.qty, 0), billed: round2(rows.reduce((a, x) => a + x.billed, 0)),
        ...summarize(rows.map((x) => String(x._id.customer))),
      };
    });
    res.json({ all: summarize([...typeOf.keys()]), products: cards });
  }));

  r.get('/customers/:id', requireAdmin, ah(async (req, res) => {
    const cid = id(req.params.id);
    const c = await Customer.findById(cid).lean();
    if (!c) throw new HttpError(404, 'العميل غير موجود');
    const [orders, payments, balances, s] = await Promise.all([
      Order.find({ customer: cid }, 'number status source total scheduled_for delivered_on created_at').sort({ _id: -1 }).limit(200).lean(),
      Payment.find({ customer: cid }).populate('received_by', 'name').sort({ _id: -1 }).limit(200).lean(),
      customerBalances(cid), settings(),
    ]);
    const b = balances.get(cid) || EMPTY_BALANCE;
    res.json({
      ...customerOut(c), ...b, level: b.balance > 0 ? agingLevel(b.days_since, s) : 'ok',
      orders: orders.map((o) => ({ id: String(o._id), number: o.number, status: o.status, source: o.source, total: o.total,
        scheduled_for: o.scheduled_for || null, delivered_on: o.delivered_on || null, created_at: o.created_at })),
      payments: payments.map((p) => ({
        id: String(p._id), amount: p.amount, method: p.method, reference: p.reference || null, paid_on: p.paid_on,
        order_id: p.order ? String(p.order) : null, received_by_name: p.received_by?.name || null,
      })),
    });
  }));

  const customerFields = (body) => ({
    name: str(body.name, 'الاسم', { max: 120, required: true }),
    phone: normPhone(str(body.phone, 'الجوال', { max: 20 })) || undefined,
    district: str(body.district, 'الحي', { max: 120 }) || undefined,
    address: str(body.address, 'العنوان', { max: 255 }) || undefined,
    map_url: str(body.map_url, 'رابط الموقع', { max: 500 }) || undefined,
    notes: str(body.notes, 'الملاحظات', { max: 2000 }) || undefined,
    ...(body.type === 'home' || body.type === 'company' ? { type: body.type } : {}),
  });

  r.post('/customers', requireAdmin, ah(async (req, res) => {
    const f = customerFields(req.body);
    if (f.phone && await Customer.exists({ phone: f.phone })) throw new HttpError(409, 'يوجد عميل بنفس رقم الجوال');
    const c = await withTxn(async (session) => {
      const [doc] = await Customer.create([{ type: guessCustomerType(f.name), ...f, code: await nextCustomerCode(session), created_at: now() }], session ? { session } : {});
      return doc.toObject();
    });
    res.status(201).json(customerOut(c));
  }));

  r.put('/customers/:id', requireAdmin, ah(async (req, res) => {
    const cid = id(req.params.id);
    const f = customerFields(req.body);
    if (f.phone && await Customer.exists({ phone: f.phone, _id: { $ne: cid } })) throw new HttpError(409, 'يوجد عميل آخر بنفس رقم الجوال');
    const unset = {};
    for (const k of ['phone', 'district', 'address', 'map_url', 'notes']) if (f[k] === undefined) { delete f[k]; unset[k] = 1; }
    if (req.body.empties_held != null && req.body.empties_held !== '') f.empties_held = int(req.body.empties_held, 'الفوارغ');
    const c = await Customer.findByIdAndUpdate(cid, { $set: f, $unset: unset }, { new: true }).lean();
    if (!c) throw new HttpError(404, 'العميل غير موجود');
    res.json(customerOut(c));
  }));

  // ---------- orders ----------
  r.get('/orders', ah(async (req, res) => {
    const filter = {};
    if (req.user.role === 'driver') filter.driver = req.user.id;
    if (req.query.status === 'open') filter.status = { $in: ['new', 'assigned'] };
    else if (['new', 'assigned', 'delivered', 'cancelled'].includes(req.query.status)) filter.status = req.query.status;
    const date = ymd(req.query.date, 'التاريخ');
    if (date) filter.$or = [{ scheduled_for: date }, { delivered_on: date }];
    if (req.query.driver_id && req.user.role === 'admin') filter.driver = id(req.query.driver_id, 'السائق');
    const rows = await Order.find(filter).sort({ _id: -1 }).limit(300)
      .populate('customer', CUSTOMER_FIELDS).populate('driver', 'name').lean();
    res.json(rows.map(orderOut));
  }));

  r.get('/orders/:id', ah(async (req, res) => {
    const o = await Order.findById(id(req.params.id)).populate('customer', CUSTOMER_FIELDS).populate('driver', 'name').lean();
    if (!o) throw new HttpError(404, 'الطلب غير موجود');
    const out = orderOut(o);
    if (req.user.role === 'driver' && out.driver_id !== req.user.id) throw new HttpError(403, 'هذا الطلب ليس لك');
    const [payments, balances] = await Promise.all([
      Payment.find({ order: o._id }, 'amount method reference paid_on').lean(),
      customerBalances(out.customer_id),
    ]);
    out.payments = payments.map(pub);
    out.customer_balance = balances.get(out.customer_id)?.balance || 0;
    res.json(out);
  }));

  r.post('/orders', requireAdmin, ah(async (req, res) => {
    let customer_id = optId(req.body.customer_id, 'العميل');
    if (!customer_id && req.body.new_customer) {
      const nc = req.body.new_customer;
      const name = str(nc.name, 'اسم العميل', { max: 120, required: true });
      const district = str(nc.district, 'الحي', { max: 120 });
      const address = str(nc.address, 'العنوان', { max: 255 });
      customer_id = await withTxn((session) => findOrCreateCustomer({ name, phone: nc.phone, district, address }, session));
    }
    if (!customer_id) throw new HttpError(400, 'اختر العميل');
    const source = ['phone', 'whatsapp', 'web', 'walkin'].includes(req.body.source) ? req.body.source : 'phone';
    const oid = await createOrder({
      customer_id, items: req.body.items, source,
      driver_id: optId(req.body.driver_id, 'السائق'),
      scheduled_for: ymd(req.body.scheduled_for, 'التاريخ'),
      notes: str(req.body.notes, 'الملاحظات', { max: 1000 }), created_by: req.user.id,
    });
    res.status(201).json({ id: oid });
  }));

  r.put('/orders/:id', requireAdmin, ah(async (req, res) => {
    const oid = id(req.params.id);
    const o = await Order.findById(oid, 'status').lean();
    if (!o) throw new HttpError(404, 'الطلب غير موجود');
    if (o.status === 'delivered' || o.status === 'cancelled') throw new HttpError(409, 'لا يمكن تعديل طلب مُسلَّم أو ملغي');
    const set = {}; const unset = {};
    if ('driver_id' in req.body) {
      const d = optId(req.body.driver_id, 'السائق');
      if (d && !(await User.exists({ _id: d, active: true }))) throw new HttpError(400, 'السائق غير موجود');
      if (d) set.driver = d; else unset.driver = 1;
      set.status = d ? 'assigned' : 'new';
    }
    if ('scheduled_for' in req.body) set.scheduled_for = ymd(req.body.scheduled_for, 'التاريخ');
    if ('notes' in req.body) set.notes = str(req.body.notes, 'الملاحظات', { max: 1000 });
    const n = await Order.updateOne({ _id: oid, status: { $in: ['new', 'assigned'] } }, { $set: set, $unset: unset });
    if (!n.matchedCount) throw new HttpError(409, 'تغيّرت حالة الطلب — حدّث الصفحة');
    res.json({ ok: true });
  }));

  r.post('/orders/:id/deliver', ah(async (req, res) => {
    const result = await deliverOrder(id(req.params.id), {
      user: req.user, qtys: req.body.qtys, empties_collected: req.body.empties_collected,
      payment: req.body.payment,
      delivered_on: req.user.role === 'admin' ? ymd(req.body.delivered_on, 'التاريخ') : null,
    });
    res.json(result);
  }));

  r.post('/orders/:id/cancel', requireAdmin, ah(async (req, res) => {
    await cancelOrder(id(req.params.id));
    res.json({ ok: true });
  }));

  // ---------- payments ----------
  r.post('/payments', requireAdmin, ah(async (req, res) => {
    const customer_id = id(req.body.customer_id, 'العميل');
    if (!(await Customer.exists({ _id: customer_id }))) throw new HttpError(404, 'العميل غير موجود');
    const method = req.body.method === 'transfer' ? 'transfer' : 'cash';
    const amount = num(req.body.amount, 'المبلغ');
    if (amount <= 0) throw new HttpError(400, 'المبلغ غير صالح');
    const ts = now();
    const p = await Payment.create({
      customer: customer_id, amount, method, reference: str(req.body.reference, 'المرجع', { max: 100 }) || undefined,
      received_by: req.user.id, paid_on: ymd(req.body.paid_on, 'التاريخ') || today(), settled_at: ts, created_at: ts,
    });
    res.status(201).json({ id: String(p._id) });
  }));

  r.delete('/payments/:id', requireAdmin, ah(async (req, res) => {
    const d = await Payment.deleteOne({ _id: id(req.params.id) });
    if (!d.deletedCount) throw new HttpError(404, 'الدفعة غير موجودة');
    res.json({ ok: true });
  }));

  r.get('/cash', ah(async (req, res) => {
    const filter = { method: 'cash', settled_at: null };
    if (req.user.role === 'driver') filter.received_by = req.user.id;
    const rows = await Payment.find(filter).populate('received_by', 'name').populate('customer', 'name').sort({ _id: 1 }).lean();
    res.json(rows.map((p) => ({
      id: String(p._id), amount: p.amount, paid_on: p.paid_on,
      received_by: p.received_by ? String(p.received_by._id) : null, driver_name: p.received_by?.name || '—',
      customer_name: p.customer?.name || '—',
    })));
  }));

  r.post('/cash/settle', requireAdmin, ah(async (req, res) => {
    const driver = id(req.body.driver_id, 'السائق');
    const r0 = await Payment.updateMany({ method: 'cash', received_by: driver, settled_at: null }, { $set: { settled_at: now() } });
    res.json({ settled: r0.modifiedCount });
  }));

  // ---------- products & stock ----------
  r.get('/products', ah(async (req, res) => {
    const [rows, stock] = await Promise.all([Product.find().sort({ sku: 1 }).lean(), stockLevels()]);
    res.json(rows.map((p) => {
      const o = { ...pub(p), stock: stock.get(String(p._id)) || 0 };
      if (req.user.role !== 'admin') delete o.unit_cost;
      return o;
    }));
  }));

  const productFields = (b) => ({
    name: str(b.name, 'اسم الصنف', { max: 120, required: true }),
    unit_price: num(b.unit_price, 'سعر البيع'),
    unit_cost: num(b.unit_cost === '' || b.unit_cost == null ? 0 : b.unit_cost, 'التكلفة'),
    returnable: !!b.returnable,
    active: b.active !== false,
  });

  r.post('/products', requireAdmin, ah(async (req, res) => {
    const f = productFields(req.body);
    const sku = str(req.body.sku, 'الكود', { max: 20, required: true });
    if (await Product.exists({ sku })) throw new HttpError(409, 'الكود مستخدم');
    const p = await Product.create({ ...f, sku });
    res.status(201).json({ id: String(p._id) });
  }));

  r.put('/products/:id', requireAdmin, ah(async (req, res) => {
    const p = await Product.findByIdAndUpdate(id(req.params.id), { $set: productFields(req.body) });
    if (!p) throw new HttpError(404, 'الصنف غير موجود');
    res.json({ ok: true });
  }));

  r.post('/products/:id/adjust', requireAdmin, ah(async (req, res) => {
    const pid = id(req.params.id);
    if (!(await Product.exists({ _id: pid }))) throw new HttpError(404, 'الصنف غير موجود');
    const qty = Number(req.body.qty);
    if (!Number.isInteger(qty) || qty === 0) throw new HttpError(400, 'الكمية غير صالحة');
    await StockMovement.create({ product: pid, qty, type: 'adjust', note: str(req.body.note, 'السبب', { max: 255 }) || undefined, created_at: now() });
    res.json({ ok: true });
  }));

  // ---------- purchases ----------
  r.get('/purchases', requireAdmin, ah(async (_req, res) => {
    const rows = await Purchase.find().sort({ _id: -1 }).limit(200).lean();
    res.json(rows.map((p) => ({
      ...pub(p), items: (p.items || []).map((i) => ({ id: String(i._id), product_id: String(i.product), name: i.name, qty: i.qty, unit_cost: i.unit_cost })),
    })));
  }));

  r.post('/purchases', requireAdmin, ah(async (req, res) => {
    const raw = Array.isArray(req.body.items) ? req.body.items : [];
    const lines = raw.map((i) => ({ product: id(i.product_id, 'الصنف'), qty: int(i.qty, 'الكمية', { min: 1 }), unit_cost: num(i.unit_cost, 'سعر الوحدة') }));
    if (!lines.length) throw new HttpError(400, 'أضف صنفًا واحدًا على الأقل');
    const products = await Product.find({ _id: { $in: lines.map((l) => l.product) } }, 'name').lean();
    const names = new Map(products.map((p) => [String(p._id), p.name]));
    if (lines.some((l) => !names.has(l.product))) throw new HttpError(400, 'صنف غير موجود');
    const date = ymd(req.body.date, 'التاريخ') || today();
    const pid = await withTxn(async (session) => {
      const opt = session ? { session } : {};
      const ts = now();
      const [p] = await Purchase.create([{
        supplier: str(req.body.supplier, 'المورد', { max: 120 }) || undefined, date,
        total: round2(lines.reduce((s, l) => s + l.qty * l.unit_cost, 0)),
        note: str(req.body.note, 'ملاحظة', { max: 255 }) || undefined,
        items: lines.map((l) => ({ ...l, name: names.get(l.product) })),
        created_by: req.user.id, created_at: ts,
      }], opt);
      await StockMovement.insertMany(lines.map((l) => ({ product: l.product, qty: l.qty, type: 'purchase', ref: p._id, created_at: ts })), opt);
      return String(p._id);
    });
    res.status(201).json({ id: pid });
  }));

  // ---------- expenses ----------
  r.get('/expenses', requireAdmin, ah(async (req, res) => {
    const filter = /^\d{4}-\d{2}$/.test(req.query.month || '') ? { date: { $regex: `^${req.query.month}-` } } : {};
    const rows = await Expense.find(filter).sort({ date: -1, _id: -1 }).limit(300).lean();
    res.json(rows.map(pub));
  }));

  r.post('/expenses', requireAdmin, ah(async (req, res) => {
    const amount = num(req.body.amount, 'المبلغ');
    if (amount <= 0) throw new HttpError(400, 'المبلغ غير صالح');
    const e = await Expense.create({
      date: ymd(req.body.date, 'التاريخ') || today(),
      category: str(req.body.category, 'التصنيف', { max: 60, required: true }),
      amount, note: str(req.body.note, 'ملاحظة', { max: 255 }) || undefined,
      created_by: req.user.id, created_at: now(),
    });
    res.status(201).json({ id: String(e._id) });
  }));

  r.delete('/expenses/:id', requireAdmin, ah(async (req, res) => {
    await Expense.deleteOne({ _id: id(req.params.id) });
    res.json({ ok: true });
  }));

  // ---------- users ----------
  r.get('/users', requireAdmin, ah(async (_req, res) => {
    res.json((await User.find({}, 'name phone role active').sort({ _id: 1 }).lean()).map(pub));
  }));

  r.get('/drivers', requireAdmin, ah(async (_req, res) => {
    res.json((await User.find({ role: 'driver', active: true }, 'name phone').sort({ name: 1 }).lean()).map(pub));
  }));

  r.post('/users', requireAdmin, ah(async (req, res) => {
    const phone = normPhone(req.body.phone);
    if (!phone) throw new HttpError(400, 'رقم الجوال مطلوب');
    const password = String(req.body.password || '');
    if (password.length < 8) throw new HttpError(400, 'كلمة المرور 8 أحرف على الأقل');
    if (await User.exists({ phone })) throw new HttpError(409, 'الرقم مستخدم');
    const u = await User.create({
      name: str(req.body.name, 'الاسم', { max: 100, required: true }), phone,
      role: req.body.role === 'admin' ? 'admin' : 'driver',
      password_hash: await hashPassword(password), active: true, created_at: now(),
    });
    res.status(201).json({ id: String(u._id) });
  }));

  r.put('/users/:id', requireAdmin, ah(async (req, res) => {
    const uid = id(req.params.id);
    const set = {};
    if (req.body.name != null) set.name = str(req.body.name, 'الاسم', { max: 100, required: true });
    if (req.body.active != null) {
      if (uid === req.user.id && !req.body.active) throw new HttpError(400, 'لا يمكنك إيقاف حسابك');
      set.active = !!req.body.active;
    }
    if (req.body.password) {
      if (String(req.body.password).length < 8) throw new HttpError(400, 'كلمة المرور 8 أحرف على الأقل');
      set.password_hash = await hashPassword(String(req.body.password));
    }
    const u = await User.findByIdAndUpdate(uid, { $set: set });
    if (!u) throw new HttpError(404, 'المستخدم غير موجود');
    res.json({ ok: true });
  }));

  r.get('/settings', requireAdmin, ah(async (_req, res) => res.json(await settings())));

  r.get('/reports/daily', requireAdmin, ah(async (req, res) => {
    const month = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : today().slice(0, 7);
    const re = { $regex: `^${month}-` };
    const [sales, cogs, exp] = await Promise.all([
      Order.aggregate([{ $match: { status: 'delivered', delivered_on: re } },
        { $group: { _id: '$delivered_on', sales: { $sum: '$total' }, orders: { $sum: 1 } } }]),
      Order.aggregate([{ $match: { status: 'delivered', delivered_on: re } }, { $unwind: '$items' },
        { $group: { _id: '$delivered_on', cost: { $sum: { $multiply: ['$items.qty', '$items.unit_cost'] } } } }]),
      Expense.aggregate([{ $match: { date: re } }, { $group: { _id: '$date', v: { $sum: '$amount' } } }]),
    ]);
    const days = new Map();
    const get = (d) => days.get(d) || days.set(d, { date: d, sales: 0, orders: 0, cost: 0, expenses: 0 }).get(d);
    for (const s of sales) Object.assign(get(s._id), { sales: round2(s.sales), orders: s.orders });
    for (const c of cogs) get(c._id).cost = round2(c.cost);
    for (const e of exp) get(e._id).expenses = round2(e.v);
    const rows = [...days.values()].sort((a, b) => a.date.localeCompare(b.date))
      .map((x) => ({ ...x, gross: round2(x.sales - x.cost), net: round2(x.sales - x.cost - x.expenses) }));
    res.json({ month, rows });
  }));

  // ---------- Excel import (JSON from tools/extract_excel.py) ----------
  r.post('/admin/import', requireAdmin, express.json({ limit: '5mb' }), ah(async (req, res) => {
    res.json(await importData(req.body));
  }));

  return r;
}

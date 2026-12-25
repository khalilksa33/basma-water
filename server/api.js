import crypto from 'node:crypto';
import express from 'express';
import rateLimit from 'express-rate-limit';
import mongoose from 'mongoose';
import { loadSample, clearSample, sampleStatus } from './sample.js';
import { ah, HttpError, int, num, str, ymd, now, today, round2, normPhone } from './util.js';
import { requireUser, requireAdmin, setSession, clearSession, hashPassword, checkPassword } from './auth.js';
import {
  Bundle, CouponEntry, Customer, Expense, Order, Payment, Product, Purchase, StockMovement, Subscription, User, VanLoad,
} from './models.js';
import {
  settings, customerBalances, agingLevel, createOrder, deliverOrder, cancelOrder,
  findOrCreateCustomer, nextCustomerCode, stockLevels, importData, EMPTY_BALANCE, productStats, guessCustomerType,
  sellBundle, runSubscriptions, SUB_DAYS, addDays,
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
  coupons: c.coupons || 0, notes: c.notes || null, created_at: c.created_at,
  driver_id: c.driver ? String(c.driver._id || c.driver) : null, driver_name: c.driver?.name || null, sample: !!c.sample,
  prices: (c.prices || []).filter((x) => x.product).map((x) => ({ product_id: String(x.product), price: x.price })),
});

const bundleOut = (b) => ({
  id: String(b._id), name: b.name, name_en: b.name_en || null, coupons: b.coupons, free_bottles: b.free_bottles || 0,
  price: b.price, public: b.public !== false, active: b.active !== false,
  per_gallon: b.coupons + (b.free_bottles || 0) ? round2(b.price / (b.coupons + (b.free_bottles || 0))) : null,
});

const imageUrl = (p) => (p.image_v ? `/api/public/products/${p._id}/image?v=${p.image_v}` : null);

function subOut(x) {
  const c = x.customer && typeof x.customer === 'object' && x.customer._id ? x.customer : null;
  const p = x.product && typeof x.product === 'object' && x.product._id ? x.product : null;
  return {
    id: String(x._id), status: x.status, source: x.source, qty: x.qty, every_days: x.every_days,
    next_date: x.next_date || null, last_order_on: x.last_order_on || null, notes: x.notes || null,
    customer_id: String(c ? c._id : x.customer), customer_name: c?.name, customer_code: c?.code, customer_phone: c?.phone || null,
    district: c?.district || null, customer_coupons: c?.coupons ?? null,
    product_id: String(p ? p._id : x.product), product_name: p?.name, unit_price: p?.unit_price ?? null,
    driver_id: x.driver ? String(x.driver._id || x.driver) : null, driver_name: x.driver?.name || null,
  };
}

function orderOut(o) {
  const c = o.customer && typeof o.customer === 'object' && o.customer._id ? o.customer : null;
  const d = o.driver && typeof o.driver === 'object' && o.driver._id ? o.driver : null;
  return {
    id: String(o._id), number: o.number, status: o.status, source: o.source, total: o.total,
    scheduled_for: o.scheduled_for || null, delivered_on: o.delivered_on || null, delivered_at: o.delivered_at || null,
    empties_collected: o.empties_collected || 0, notes: o.notes || null, created_at: o.created_at,
    coupons_used: o.coupons_used || 0, subscription_id: o.subscription ? String(o.subscription) : null,
    bundle_request: o.bundle_request && o.bundle_request._id ? bundleOut(o.bundle_request) : null,
    customer_coupons: c?.coupons ?? null,
    slot: o.slot || null, pay_with: o.pay_with || null, sample: !!o.sample,
    deliver_to: o.deliver_to?.kind ? { kind: o.deliver_to.kind, name: o.deliver_to.name, district: o.deliver_to.district || null, map_url: o.deliver_to.map_url || null } : null,
    assigned_at: o.assigned_at || null, departed_at: o.departed_at || null,
    rating: o.rating?.stars ? { stars: o.rating.stars, comment: o.rating.comment || null, at: o.rating.at } : null,
    customer_id: String(c ? c._id : o.customer),
    customer_name: c?.name, customer_phone: c?.phone || null, district: c?.district || null,
    address: c?.address || null, map_url: c?.map_url || null, empties_held: c?.empties_held ?? null,
    driver_id: d ? String(d._id) : (o.driver ? String(o.driver) : null), driver_name: d?.name || null,
    items: (o.items || []).map((i) => ({
      id: String(i._id), product_id: String(i.product), name: i.name, qty: i.qty,
      unit_price: i.unit_price, line_total: i.line_total, returnable: !!i.returnable, coupon_qty: i.coupon_qty || 0,
    })),
  };
}

const CUSTOMER_FIELDS = 'name phone district address map_url empties_held coupons';
const SLOTS = ['asap', 'morning', 'afternoon', 'evening'];
const optSlot = (v) => {
  if (v == null || v === '') return null;
  if (!SLOTS.includes(v)) throw new HttpError(400, 'وقت التوصيل غير صالح');
  return v;
};
const optPay = (v) => (v === 'cash' || v === 'transfer' ? v : null);
const httpsUrl = (v, label) => {
  const u = str(v, label, { max: 500 });
  if (u && !/^https:\/\/\S+$/i.test(u)) throw new HttpError(400, `${label}: يجب أن يبدأ بـ https://`);
  return u || undefined;
};
const BUNDLE_FIELDS = 'name name_en coupons free_bottles price public active';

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
  r.get('/public/products/:id/image', ah(async (req, res) => {
    const p = await Product.findById(id(req.params.id), '+image image_type').lean();
    if (!p?.image) throw new HttpError(404, 'غير موجود');
    res.set('Content-Type', p.image_type || 'image/webp');
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(Buffer.from(p.image.buffer || p.image));
  }));

  r.get('/public/catalog', ah(async (_req, res) => {
    const [products, bundles] = await Promise.all([
      Product.find({ active: true }, 'name unit_price returnable size description image_v').sort({ sku: 1 }).lean(),
      Bundle.find({ active: true, public: true }).sort({ price: 1 }).lean(),
    ]);
    res.json({
      products: products.map((p) => ({
        id: String(p._id), name: p.name, unit_price: p.unit_price, returnable: !!p.returnable,
        size: p.size || null, description: p.description || null, image_url: imageUrl(p),
      })),
      bundles: bundles.map(bundleOut),
      frequencies: SUB_DAYS,
      districts: (await Customer.distinct('district')).filter(Boolean).sort().slice(0, 300),
    });
  }));

  const publicLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false });
  r.post('/public/order', publicLimiter, ah(async (req, res) => {
    if (req.body.website) return res.json({ ok: true }); // honeypot
    const name = str(req.body.name, 'الاسم', { max: 120, required: true });
    const phone = normPhone(req.body.phone);
    if (!phone || !/^05\d{8}$/.test(phone)) throw new HttpError(400, 'رقم الجوال غير صالح (05XXXXXXXX)');
    let deliver_to = null;
    if (req.body.deliver_to?.kind === 'mosque') {
      deliver_to = {
        kind: 'mosque',
        name: str(req.body.deliver_to.name, 'اسم المسجد', { max: 120, required: true }),
        district: str(req.body.deliver_to.district, 'حي المسجد', { max: 120, required: true }),
        map_url: httpsUrl(req.body.deliver_to.map_url, 'رابط موقع المسجد'),
      };
    }
    const district = deliver_to
      ? (str(req.body.district, 'الحي', { max: 120 }) || deliver_to.district)
      : str(req.body.district, 'الحي', { max: 120, required: true });
    const slot = optSlot(req.body.slot) || 'asap';
    const day = ymd(req.body.scheduled_for, 'يوم التوصيل') || today();
    if (day < today() || day > addDays(today(), 7)) throw new HttpError(400, 'اختر يوم توصيل خلال الأسبوع القادم');
    if (slot === 'asap' && day !== today()) throw new HttpError(400, 'التوصيل الفوري لليوم فقط');
    const address = str(req.body.address, 'العنوان', { max: 255 });
    // cart: items[] (older form: product_id + qty)
    const raw = Array.isArray(req.body.items) ? req.body.items : (req.body.product_id ? [{ product_id: req.body.product_id, qty: req.body.qty }] : []);
    const items = raw.filter((i) => Number(i?.qty) > 0).slice(0, 20)
      .map((i) => ({ product_id: id(i.product_id, 'الصنف'), qty: int(i.qty, 'الكمية', { min: 1 }) }));
    if (items.reduce((a, i) => a + i.qty, 0) > 500) throw new HttpError(400, 'للكميات الكبيرة تواصل معنا عبر الواتساب');
    let bundle = null;
    if (req.body.bundle_id) {
      bundle = await Bundle.findOne({ _id: id(req.body.bundle_id, 'العرض'), active: true, public: true }).lean();
      if (!bundle) throw new HttpError(400, 'العرض غير موجود');
    }
    const every = req.body.every_days ? Number(req.body.every_days) : 0;
    if (every && !SUB_DAYS.includes(every)) throw new HttpError(400, 'مدة التكرار غير صالحة');
    // a booklet alone still needs a delivery: send its gallons (the coupons cover them)
    if (!items.length && bundle) {
      const gallon = await Product.findOne({ active: true, returnable: true }).sort({ sku: 1 }).lean();
      if (gallon) items.push({ product_id: String(gallon._id), qty: Math.min(2, bundle.coupons + (bundle.free_bottles || 0)) });
    }
    if (!items.length) throw new HttpError(400, 'أضف صنفًا واحدًا على الأقل');
    if (every && items.length !== 1) throw new HttpError(400, 'الاشتراك الدوري لصنف واحد فقط');

    const customer_id = await withTxn((session) => findOrCreateCustomer({ name, phone, district, address }, session));
    const oid = await createOrder({
      customer_id, items, source: 'web', notes: str(req.body.notes, 'الملاحظات', { max: 500 }),
      scheduled_for: day, slot, pay_with: optPay(req.body.pay_with), deliver_to,
    });
    if (bundle) await Order.updateOne({ _id: oid }, { $set: { bundle_request: bundle._id } });
    if (every) {
      // starts after this first order; the office confirms it (pending → active)
      await Subscription.create({
        customer: customer_id, product: items[0].product_id, qty: items[0].qty, every_days: every,
        next_date: addDays(today(), every), status: 'pending', source: 'web', created_at: now(),
      });
    }
    const order = await Order.findById(oid, 'number total').lean();
    res.status(201).json({
      number: order.number, total: order.total, bundle_price: bundle?.price || 0,
      due: round2(order.total + (bundle?.price || 0)), every_days: every || null,
    });
  }));

  // Track an order with its number and the phone it was placed with
  const trackLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });
  r.get('/public/track', trackLimiter, ah(async (req, res) => {
    const number = String(req.query.number || '').trim().toUpperCase();
    const phone = normPhone(req.query.phone);
    if (!/^B-\d{1,8}$/.test(number) || !phone) throw new HttpError(400, 'أدخل رقم الطلب ورقم الجوال');
    const o = await Order.findOne({ number }).populate('customer', 'phone coupons').lean();
    if (!o || o.customer?.phone !== phone) throw new HttpError(404, 'لم نجد طلبًا بهذا الرقم والجوال');
    let driver = null;
    if (o.driver) driver = (await User.findById(o.driver, 'name').lean())?.name?.split(/\s+/)[0] || null;
    res.json({
      number: o.number, status: o.status, scheduled_for: o.scheduled_for || null, delivered_on: o.delivered_on || null,
      slot: o.slot || null, total: o.total, items: o.items.map((i) => ({ name: i.name, qty: i.qty })), coupons: o.customer?.coupons || 0,
      deliver_to: o.deliver_to?.kind ? { kind: o.deliver_to.kind, name: o.deliver_to.name } : null,
      driver, timeline: {
        created: o.created_at || null, assigned: o.assigned_at || (o.driver ? o.created_at : null),
        departed: o.departed_at || null, delivered: o.delivered_at || null,
      },
      rating: o.rating?.stars ? { stars: o.rating.stars, comment: o.rating.comment || null } : null,
      can_rate: o.status === 'delivered' && !o.rating?.stars,
    });
  }));

  // the customer rates a delivered order once (from the tracking page)
  const rateLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });
  r.post('/public/rate', rateLimiter, ah(async (req, res) => {
    const number = String(req.body.number || '').trim().toUpperCase();
    const phone = normPhone(req.body.phone);
    if (!/^B-\d{1,8}$/.test(number) || !phone) throw new HttpError(400, 'أدخل رقم الطلب ورقم الجوال');
    const stars = Number(req.body.stars);
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new HttpError(400, 'اختر من 1 إلى 5 نجوم');
    const comment = str(req.body.comment, 'التعليق', { max: 500 });
    const o = await Order.findOne({ number }).populate('customer', 'phone').lean();
    if (!o || o.customer?.phone !== phone) throw new HttpError(404, 'لم نجد طلبًا بهذا الرقم والجوال');
    const n = await Order.updateOne(
      { _id: o._id, status: 'delivered', 'rating.stars': { $exists: false } },
      { $set: { rating: { stars, comment: comment || undefined, at: now() } } },
    );
    if (!n.modifiedCount) throw new HttpError(409, 'تم تقييم هذا الطلب مسبقًا أو لم يُسلَّم بعد');
    res.json({ ok: true });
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
    const couponAgg = async (from, to) => (await CouponEntry.aggregate([
      { $match: { type: 'sale', date: { $gte: from, $lte: to } } }, { $group: { _id: null, v: { $sum: '$amount' }, n: { $sum: 1 } } },
    ]))[0] || { v: 0, n: 0 };
    const [cpDay, cpMonth, cpOut, subsDue, subsPending, subsActive] = await Promise.all([
      couponAgg(t, t), couponAgg(monthStart, t),
      Customer.aggregate([{ $match: { coupons: { $gt: 0 } } }, { $group: { _id: null, v: { $sum: '$coupons' }, n: { $sum: 1 } } }]),
      Subscription.countDocuments({ status: 'active', next_date: { $lte: t } }),
      Subscription.countDocuments({ status: 'pending' }),
      Subscription.countDocuments({ status: 'active' }),
    ]);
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

    const monthSales = round2(month.v + cpMonth.v);
    const gross = round2(monthSales - (cogsRow[0]?.cost || 0));
    const expenses = round2(expRow[0]?.v || 0);
    res.json({
      coupons: {
        outstanding: cpOut[0]?.v || 0, customers: cpOut[0]?.n || 0,
        sold_today: round2(cpDay.v), sold_month: round2(cpMonth.v), booklets_month: cpMonth.n,
      },
      subscriptions: { active: subsActive, due: subsDue, pending: subsPending },
      rating: await (async () => {
        const [r] = await Order.aggregate([
          { $match: { 'rating.stars': { $gte: 1 }, delivered_on: { $gte: monthStart, $lte: t } } },
          { $group: { _id: null, avg: { $avg: '$rating.stars' }, n: { $sum: 1 }, low: { $sum: { $cond: [{ $lte: ['$rating.stars', 2] }, 1, 0] } } } },
        ]);
        return r ? { avg: round2(r.avg), n: r.n, low: r.low } : { avg: null, n: 0, low: 0 };
      })(),
      today: { sales: round2(day.v + cpDay.v), orders: day.n, cash: pick(payToday, 'cash'), transfer: pick(payToday, 'transfer') },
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

  // drivers look a customer up by phone (for quick sales)
  r.get('/customers/lookup', ah(async (req, res) => {
    const phone = normPhone(req.query.phone);
    if (!phone || phone.length < 9) return res.json(null);
    const c = await Customer.findOne({ phone }, 'name district code coupons').lean();
    res.json(c ? { id: String(c._id), name: c.name, district: c.district || null, code: c.code, coupons: c.coupons || 0 } : null);
  }));

  r.get('/customers/:id', requireAdmin, ah(async (req, res) => {
    const cid = id(req.params.id);
    const c = await Customer.findById(cid).populate('driver', 'name').lean();
    if (!c) throw new HttpError(404, 'العميل غير موجود');
    const [orders, payments, balances, s, coupons, subs] = await Promise.all([
      Order.find({ customer: cid }, 'number status source total scheduled_for delivered_on created_at coupons_used').sort({ _id: -1 }).limit(200).lean(),
      Payment.find({ customer: cid }).populate('received_by', 'name').sort({ _id: -1 }).limit(200).lean(),
      customerBalances(cid), settings(),
      CouponEntry.find({ customer: cid }).populate('order', 'number').sort({ _id: -1 }).limit(200).lean(),
      Subscription.find({ customer: cid, status: { $ne: 'cancelled' } }).populate('product', 'name unit_price').sort({ _id: -1 }).lean(),
    ]);
    const b = balances.get(cid) || EMPTY_BALANCE;
    res.json({
      ...customerOut(c), ...b, level: b.balance > 0 ? agingLevel(b.days_since, s) : 'ok',
      orders: orders.map((o) => ({ id: String(o._id), number: o.number, status: o.status, source: o.source, total: o.total,
        scheduled_for: o.scheduled_for || null, delivered_on: o.delivered_on || null, created_at: o.created_at, coupons_used: o.coupons_used || 0 })),
      coupon_entries: coupons.map((e) => ({
        id: String(e._id), qty: e.qty, type: e.type, amount: e.amount || 0, date: e.date, note: e.note || null,
        order_id: e.order ? String(e.order._id || e.order) : null, order_number: e.order?.number || null,
      })),
      subscriptions: subs.map(subOut),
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
  const usualDriver = async (v) => {
    const d = optId(v, 'السائق');
    if (d && !(await User.exists({ _id: d, role: 'driver' }))) throw new HttpError(400, 'السائق غير موجود');
    return d;
  };

  r.post('/customers', requireAdmin, ah(async (req, res) => {
    const f = customerFields(req.body);
    const drv = await usualDriver(req.body.driver_id);
    if (drv) f.driver = drv;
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
    if ('driver_id' in req.body) {
      const drv = await usualDriver(req.body.driver_id);
      if (drv) f.driver = drv; else unset.driver = 1;
    }
    if (req.body.empties_held != null && req.body.empties_held !== '') f.empties_held = int(req.body.empties_held, 'الفوارغ');
    const c = await Customer.findByIdAndUpdate(cid, { $set: f, $unset: unset }, { new: true }).lean();
    if (!c) throw new HttpError(404, 'العميل غير موجود');
    res.json(customerOut(c));
  }));

  // special prices: [{ product_id, price }] — an empty price goes back to the normal price
  r.put('/customers/:id/prices', requireAdmin, ah(async (req, res) => {
    const cid = id(req.params.id);
    if (!Array.isArray(req.body.prices)) throw new HttpError(400, 'الأسعار غير صالحة');
    const prices = [];
    for (const x of req.body.prices.slice(0, 200)) {
      if (x.price == null || x.price === '') continue;
      const pid = id(x.product_id, 'الصنف');
      const price = num(x.price, 'السعر');
      if (price < 0) throw new HttpError(400, 'السعر غير صالح');
      prices.push({ product: pid, price });
    }
    const ids = [...new Set(prices.map((x) => String(x.product)))];
    if (ids.length !== prices.length) throw new HttpError(400, 'صنف مكرر');
    if ((await Product.countDocuments({ _id: { $in: ids } })) !== ids.length) throw new HttpError(400, 'صنف غير موجود');
    const c = await Customer.findByIdAndUpdate(cid, { $set: { prices } }, { new: true }).lean();
    if (!c) throw new HttpError(404, 'العميل غير موجود');
    res.json(customerOut(c));
  }));

  // repeat the customer's last order (same products and quantities, today's prices)
  r.post('/customers/:id/repeat', requireAdmin, ah(async (req, res) => {
    const cid = id(req.params.id);
    const last = await Order.findOne({ customer: cid, status: { $ne: 'cancelled' } }, 'items').sort({ _id: -1 }).lean();
    if (!last) throw new HttpError(404, 'لا يوجد طلب سابق لهذا العميل');
    const active = new Set((await Product.find({ active: true }, '_id').lean()).map((p) => String(p._id)));
    const items = last.items.filter((i) => active.has(String(i.product))).map((i) => ({ product_id: String(i.product), qty: i.qty }));
    if (!items.length) throw new HttpError(400, 'أصناف الطلب السابق غير متاحة');
    const oid = await createOrder({ customer_id: cid, items, source: 'phone', created_by: req.user.id, scheduled_for: ymd(req.body.scheduled_for, 'التاريخ') });
    res.status(201).json({ id: oid });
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
      .populate('customer', CUSTOMER_FIELDS).populate('driver', 'name').populate('bundle_request', BUNDLE_FIELDS).lean();
    res.json(rows.map(orderOut));
  }));

  r.get('/orders/:id', ah(async (req, res) => {
    const o = await Order.findById(id(req.params.id)).populate('customer', CUSTOMER_FIELDS).populate('driver', 'name').populate('bundle_request', BUNDLE_FIELDS).lean();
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
      slot: optSlot(req.body.slot), pay_with: optPay(req.body.pay_with),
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
      if (d) { set.driver = d; set.assigned_at = now(); } else { unset.driver = 1; unset.assigned_at = 1; }
      unset.departed_at = 1; // a new driver has not left yet
      set.status = d ? 'assigned' : 'new';
    }
    if ('scheduled_for' in req.body) set.scheduled_for = ymd(req.body.scheduled_for, 'التاريخ');
    if ('slot' in req.body) { const v = optSlot(req.body.slot); if (v) set.slot = v; else unset.slot = 1; }
    if ('notes' in req.body) set.notes = str(req.body.notes, 'الملاحظات', { max: 1000 });
    const n = await Order.updateOne({ _id: oid, status: { $in: ['new', 'assigned'] } }, { $set: set, $unset: unset });
    if (!n.matchedCount) throw new HttpError(409, 'تغيّرت حالة الطلب — حدّث الصفحة');
    res.json({ ok: true });
  }));

  // assign many open orders to one driver (or unassign with driver_id null)
  r.post('/orders/assign', requireAdmin, ah(async (req, res) => {
    const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).slice(0, 500).map((x) => id(x, 'الطلب'));
    if (!ids.length) throw new HttpError(400, 'اختر طلبًا واحدًا على الأقل');
    const d = optId(req.body.driver_id, 'السائق');
    if (d && !(await User.exists({ _id: d, active: true }))) throw new HttpError(400, 'السائق غير موجود');
    const upd = d ? { $set: { driver: d, status: 'assigned', assigned_at: now() }, $unset: { departed_at: 1 } }
      : { $set: { status: 'new' }, $unset: { driver: 1, assigned_at: 1, departed_at: 1 } };
    const r0 = await Order.updateMany({ _id: { $in: ids }, status: { $in: ['new', 'assigned'] } }, upd);
    res.json({ updated: r0.modifiedCount });
  }));

  // give every unassigned open order a driver: the customer's usual driver, else the driver whose area lists the district
  r.post('/orders/auto-assign', requireAdmin, ah(async (_req, res) => {
    const [open, drivers] = await Promise.all([
      Order.find({ status: 'new', driver: null }, 'customer deliver_to').populate('customer', 'driver district').lean(),
      User.find({ role: 'driver', active: true }, 'area').lean(),
    ]);
    const active = new Set(drivers.map((d) => String(d._id)));
    const norm = (x) => String(x || '').replace(/^حي\s+/, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').trim();
    const byArea = (district) => {
      const n = norm(district);
      if (!n) return null;
      const hit = drivers.filter((d) => (d.area || '').split(/[,،\n]+/).some((a) => { const m = norm(a); return m && (m === n || n.includes(m) || m.includes(n)); }));
      return hit.length === 1 ? String(hit[0]._id) : null; // only when one driver clearly covers it
    };
    let assigned = 0;
    for (const o of open) {
      const usual = o.customer?.driver && active.has(String(o.customer.driver)) ? String(o.customer.driver) : null;
      const d = usual || byArea(o.deliver_to?.district || o.customer?.district);
      if (!d) continue;
      const r0 = await Order.updateOne({ _id: o._id, status: 'new' }, { $set: { driver: d, status: 'assigned', assigned_at: now() } });
      assigned += r0.modifiedCount;
    }
    res.json({ assigned, left: open.length - assigned });
  }));

  // quick sale: create and deliver in one step (a driver selling on the road, or the office at the counter)
  r.post('/orders/quick', ah(async (req, res) => {
    let customer_id = optId(req.body.customer_id, 'العميل');
    if (!customer_id) {
      const nc = req.body.new_customer || {};
      const phone = normPhone(nc.phone);
      if (phone && !/^05\d{8}$/.test(phone)) throw new HttpError(400, 'رقم الجوال غير صالح (05XXXXXXXX)');
      const name = str(nc.name, 'اسم العميل', { max: 120, required: !phone });
      customer_id = await withTxn((session) => findOrCreateCustomer({
        name: name || phone, phone, district: str(nc.district, 'الحي', { max: 120 }), address: str(nc.address, 'العنوان', { max: 255 }),
      }, session));
    }
    const driver_id = req.user.role === 'driver' ? req.user.id : optId(req.body.driver_id, 'السائق');
    const oid = await createOrder({
      customer_id, items: req.body.items, source: req.user.role === 'driver' ? 'walkin' : 'walkin',
      driver_id, notes: str(req.body.notes, 'الملاحظات', { max: 500 }), created_by: req.user.id,
    });
    try {
      const out = await deliverOrder(oid, {
        user: req.user, empties_collected: req.body.empties_collected, payment: req.body.payment, use_coupons: !!req.body.use_coupons,
      });
      res.status(201).json({ id: oid, ...out });
    } catch (e) {
      await Order.updateOne({ _id: oid, status: { $in: ['new', 'assigned'] } }, { $set: { status: 'cancelled' } });
      throw e;
    }
  }));

  r.post('/orders/:id/deliver', ah(async (req, res) => {
    const result = await deliverOrder(id(req.params.id), {
      user: req.user, qtys: req.body.qtys, empties_collected: req.body.empties_collected,
      payment: req.body.payment, use_coupons: !!req.body.use_coupons, sell_bundle: !!req.body.sell_bundle,
      delivered_on: req.user.role === 'admin' ? ymd(req.body.delivered_on, 'التاريخ') : null,
    });
    res.json(result);
  }));

  // driver: "I'm on my way" — shows on the customer's tracking page
  r.post('/orders/:id/depart', ah(async (req, res) => {
    const filter = { _id: id(req.params.id), status: 'assigned' };
    if (req.user.role === 'driver') filter.driver = req.user.id;
    const n = await Order.updateOne(filter, { $set: { departed_at: now() } });
    if (!n.matchedCount) throw new HttpError(409, 'الطلب غير مسند لك أو تغيّرت حالته');
    res.json({ ok: true });
  }));

  r.post('/orders/:id/cancel', requireAdmin, ah(async (req, res) => {
    await cancelOrder(id(req.params.id));
    res.json({ ok: true });
  }));

  // ---------- offers / coupon booklets ----------
  r.get('/bundles', ah(async (req, res) => {
    const filter = req.user.role === 'admin' ? {} : { active: true };
    res.json((await Bundle.find(filter).sort({ active: -1, price: 1 }).lean()).map(bundleOut));
  }));

  const bundleFields = (b) => {
    const f = {
      name: str(b.name, 'اسم العرض', { max: 120, required: true }),
      name_en: str(b.name_en, 'الاسم بالإنجليزية', { max: 120 }) || undefined,
      coupons: int(b.coupons, 'عدد الكوبونات', { min: 1 }),
      free_bottles: int(b.free_bottles === '' || b.free_bottles == null ? 0 : b.free_bottles, 'العبوات المجانية'),
      price: num(b.price, 'سعر العرض'),
      public: b.public !== false, active: b.active !== false,
    };
    if (f.coupons > 1000) throw new HttpError(400, 'عدد الكوبونات غير صالح');
    return f;
  };
  r.post('/bundles', requireAdmin, ah(async (req, res) => {
    const b = await Bundle.create({ ...bundleFields(req.body), created_at: now() });
    res.status(201).json({ id: String(b._id) });
  }));
  r.put('/bundles/:id', requireAdmin, ah(async (req, res) => {
    const b = await Bundle.findByIdAndUpdate(id(req.params.id), { $set: bundleFields(req.body) });
    if (!b) throw new HttpError(404, 'العرض غير موجود');
    res.json({ ok: true });
  }));

  r.post('/customers/:id/coupons/sell', requireAdmin, ah(async (req, res) => {
    const out = await sellBundle(id(req.params.id), {
      bundle_id: id(req.body.bundle_id, 'العرض'), payment: req.body.payment, user: req.user,
      date: ymd(req.body.date, 'التاريخ'),
    });
    res.status(201).json(out);
  }));

  r.post('/customers/:id/coupons/adjust', requireAdmin, ah(async (req, res) => {
    const cid = id(req.params.id);
    const qty = Number(req.body.qty);
    if (!Number.isInteger(qty) || qty === 0 || Math.abs(qty) > 1000) throw new HttpError(400, 'الكمية غير صالحة');
    const note = str(req.body.note, 'السبب', { max: 255, required: true });
    await withTxn(async (session) => {
      const opt = session ? { session } : {};
      const cond = qty < 0 ? { _id: cid, coupons: { $gte: -qty } } : { _id: cid };
      const r0 = await Customer.updateOne(cond, { $inc: { coupons: qty } }, opt);
      if (!r0.matchedCount) throw new HttpError(400, 'رصيد الكوبونات لا يكفي');
      await CouponEntry.create([{ customer: cid, qty, type: 'adjust', date: today(), note, created_by: req.user.id, created_at: now() }], opt);
    });
    res.json({ ok: true });
  }));

  // ---------- subscriptions (regular deliveries) ----------
  r.get('/subscriptions', requireAdmin, ah(async (req, res) => {
    const filter = ['pending', 'active', 'paused', 'cancelled'].includes(req.query.status) ? { status: req.query.status } : { status: { $ne: 'cancelled' } };
    const rows = await Subscription.find(filter).populate('customer', 'code name phone district coupons')
      .populate('product', 'name unit_price').populate('driver', 'name').sort({ next_date: 1 }).lean();
    res.json(rows.map(subOut));
  }));

  const subFields = async (b, partial = false) => {
    const f = {};
    if (!partial || 'product_id' in b) {
      f.product = id(b.product_id, 'الصنف');
      if (!(await Product.exists({ _id: f.product }))) throw new HttpError(400, 'صنف غير موجود');
    }
    if (!partial || 'qty' in b) { f.qty = int(b.qty, 'الكمية', { min: 1 }); if (f.qty > 500) throw new HttpError(400, 'الكمية غير صالحة'); }
    if (!partial || 'every_days' in b) {
      f.every_days = Number(b.every_days);
      if (!Number.isInteger(f.every_days) || f.every_days < 1 || f.every_days > 90) throw new HttpError(400, 'مدة التكرار غير صالحة');
    }
    if (!partial || 'next_date' in b) f.next_date = ymd(b.next_date, 'تاريخ التوصيل القادم') || today();
    if ('driver_id' in b) f.driver = optId(b.driver_id, 'السائق');
    if ('notes' in b) f.notes = str(b.notes, 'الملاحظات', { max: 500 });
    if ('status' in b) {
      if (!['pending', 'active', 'paused', 'cancelled'].includes(b.status)) throw new HttpError(400, 'الحالة غير صالحة');
      f.status = b.status;
    }
    return f;
  };

  r.post('/subscriptions', requireAdmin, ah(async (req, res) => {
    const customer = id(req.body.customer_id, 'العميل');
    if (!(await Customer.exists({ _id: customer }))) throw new HttpError(404, 'العميل غير موجود');
    const f = await subFields(req.body);
    const sub = await Subscription.create({ status: 'active', ...f, customer, source: 'admin', created_at: now() });
    res.status(201).json({ id: String(sub._id) });
  }));

  r.put('/subscriptions/:id', requireAdmin, ah(async (req, res) => {
    const f = await subFields(req.body, true);
    const unset = {};
    if ('driver' in f && !f.driver) { delete f.driver; unset.driver = 1; }
    const sub = await Subscription.findByIdAndUpdate(id(req.params.id), { $set: f, $unset: unset });
    if (!sub) throw new HttpError(404, 'الاشتراك غير موجود');
    res.json({ ok: true });
  }));

  r.post('/subscriptions/run', requireAdmin, ah(async (_req, res) => res.json(await runSubscriptions())));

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
      const o = { ...pub(p), image_url: imageUrl(p), stock: stock.get(String(p._id)) || 0 };
      delete o.image_type; delete o.image_v;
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
    size: str(b.size, 'الحجم', { max: 40 }) || '',
    description: str(b.description, 'الوصف', { max: 300 }) || '',
  });

  // body: { data: "data:image/webp;base64,..." } — resized in the browser to ≤ 800px
  r.put('/products/:pid/image', requireAdmin, ah(async (req, res) => {
    const m = /^data:(image\/(?:webp|png|jpeg));base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body.data || ''));
    if (!m) throw new HttpError(400, 'الصورة غير صالحة (WebP أو PNG أو JPEG)');
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > 600 * 1024) throw new HttpError(400, 'حجم الصورة كبير — الحد 600 كيلوبايت');
    const ok = { 'image/png': [0x89, 0x50], 'image/jpeg': [0xff, 0xd8], 'image/webp': [0x52, 0x49] }[m[1]];
    if (buf[0] !== ok[0] || buf[1] !== ok[1]) throw new HttpError(400, 'الصورة غير صالحة (WebP أو PNG أو JPEG)');
    const v = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 10);
    const p = await Product.findByIdAndUpdate(id(req.params.pid), { $set: { image: buf, image_type: m[1], image_v: v } });
    if (!p) throw new HttpError(404, 'الصنف غير موجود');
    res.json({ image_url: imageUrl({ _id: p._id, image_v: v }) });
  }));

  r.delete('/products/:pid/image', requireAdmin, ah(async (req, res) => {
    await Product.updateOne({ _id: id(req.params.pid) }, { $unset: { image: 1, image_type: 1, image_v: 1 } });
    res.json({ ok: true });
  }));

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
    res.json((await User.find({}, 'name phone role active vehicle area joined_on notes').sort({ _id: 1 }).lean()).map(pub));
  }));

  r.get('/drivers', requireAdmin, ah(async (_req, res) => {
    res.json((await User.find({ role: 'driver', active: true }, 'name phone').sort({ name: 1 }).lean()).map(pub));
  }));

  // ---------- van loads: loaded − delivered − returned = what should still be in the van ----------
  async function vanSheet(driverIds, date) {
    const did = driverIds.map((x) => new mongoose.Types.ObjectId(x));
    const [loads, sold, products] = await Promise.all([
      VanLoad.find({ driver: { $in: did }, date }).lean(),
      Order.aggregate([
        { $match: { driver: { $in: did }, status: 'delivered', delivered_on: date } }, { $unwind: '$items' },
        { $group: { _id: { d: '$driver', p: '$items.product' }, qty: { $sum: '$items.qty' } } },
      ]),
      Product.find({}, 'name active returnable sku').sort({ sku: 1 }).lean(),
    ]);
    return driverIds.map((d) => {
      const load = loads.find((l) => String(l.driver) === d);
      const rows = products.map((p) => {
        const li = load?.items?.find((i) => String(i.product) === String(p._id));
        const s0 = sold.find((x) => String(x._id.d) === d && String(x._id.p) === String(p._id));
        const loaded = li?.loaded || 0; const returned = li?.returned || 0; const delivered = s0?.qty || 0;
        return { product_id: String(p._id), name: p.name, active: p.active, loaded, delivered, returned, left: loaded - delivered - returned };
      }).filter((x) => x.active || x.loaded || x.delivered || x.returned);
      return { driver_id: d, date, saved: !!load, note: load?.note || null, updated_at: load?.updated_at || null, rows };
    });
  }

  r.get('/van', ah(async (req, res) => {
    const date = ymd(req.query.date, 'التاريخ') || today();
    if (req.user.role === 'driver') return res.json((await vanSheet([req.user.id], date))[0]);
    const drivers = await User.find({ role: 'driver', active: true }, 'name').sort({ name: 1 }).lean();
    const sheets = await vanSheet(drivers.map((d) => String(d._id)), date);
    res.json(sheets.map((x, i) => ({ ...x, driver_name: drivers[i].name })));
  }));

  r.put('/van', requireAdmin, ah(async (req, res) => {
    const driver = id(req.body.driver_id, 'السائق');
    if (!(await User.exists({ _id: driver, role: 'driver' }))) throw new HttpError(400, 'السائق غير موجود');
    const date = ymd(req.body.date, 'التاريخ') || today();
    const items = (Array.isArray(req.body.items) ? req.body.items : []).slice(0, 100).map((x) => ({
      product: id(x.product_id, 'الصنف'),
      loaded: int(x.loaded === '' || x.loaded == null ? 0 : x.loaded, 'المحمّل'),
      returned: int(x.returned === '' || x.returned == null ? 0 : x.returned, 'المرتجع'),
    })).filter((x) => x.loaded || x.returned);
    await VanLoad.updateOne({ driver, date }, {
      $set: { items, note: str(req.body.note, 'ملاحظات', { max: 300 }) || undefined, updated_by: req.user.id, updated_at: now() },
    }, { upsert: true });
    res.json((await vanSheet([String(driver)], date))[0]);
  }));

  // ---------- driver profiles (sales tracking) ----------
  const monthOf = (q) => (/^\d{4}-\d{2}$/.test(q || '') ? q : today().slice(0, 7));

  r.get('/drivers/summary', requireAdmin, ah(async (req, res) => {
    const month = monthOf(req.query.month);
    const re = { $regex: `^${month}-` };
    const [drivers, sales, pays, held, rates] = await Promise.all([
      User.find({ role: 'driver' }, 'name phone active vehicle').sort({ active: -1, name: 1 }).lean(),
      Order.aggregate([
        { $match: { status: 'delivered', delivered_on: re, driver: { $ne: null } } },
        { $project: { driver: 1, total: 1, units: { $sum: '$items.qty' } } },
        { $group: { _id: '$driver', orders: { $sum: 1 }, sales: { $sum: '$total' }, units: { $sum: '$units' } } },
      ]),
      Payment.aggregate([
        { $match: { paid_on: re } },
        { $group: { _id: { u: '$received_by', m: '$method' }, v: { $sum: '$amount' } } },
      ]),
      Payment.aggregate([
        { $match: { method: 'cash', settled_at: null } },
        { $group: { _id: '$received_by', v: { $sum: '$amount' } } },
      ]),
      Order.aggregate([
        { $match: { 'rating.stars': { $gte: 1 }, delivered_on: re, driver: { $ne: null } } },
        { $group: { _id: '$driver', avg: { $avg: '$rating.stars' }, n: { $sum: 1 } } },
      ]),
    ]);
    const by = (rows) => new Map(rows.map((x) => [String(x._id), x]));
    const s = by(sales); const h = by(held); const rt = by(rates);
    const pay = new Map();
    for (const p of pays) {
      const k = String(p._id.u); const e = pay.get(k) || { cash: 0, transfer: 0 };
      e[p._id.m] = round2((e[p._id.m] || 0) + p.v); pay.set(k, e);
    }
    res.json({
      month,
      drivers: drivers.map((d) => {
        const k = String(d._id); const x = s.get(k) || {};
        return {
          id: k, name: d.name, phone: d.phone, active: d.active, vehicle: d.vehicle || null,
          orders: x.orders || 0, units: x.units || 0, sales: round2(x.sales || 0),
          cash: pay.get(k)?.cash || 0, transfer: pay.get(k)?.transfer || 0, cash_held: round2(h.get(k)?.v || 0),
          rating: rt.get(k) ? round2(rt.get(k).avg) : null, ratings: rt.get(k)?.n || 0,
        };
      }),
    });
  }));

  // admin: any driver; driver: only their own profile
  r.get('/drivers/:uid/profile', ah(async (req, res) => {
    const uid = req.params.uid === 'me' ? req.user.id : id(req.params.uid);
    if (req.user.role !== 'admin' && uid !== req.user.id) throw new HttpError(403, 'غير مسموح');
    const d = await User.findById(uid, 'name phone role active vehicle area joined_on notes created_at').lean();
    if (!d) throw new HttpError(404, 'المستخدم غير موجود');
    const month = monthOf(req.query.month);
    const re = { $regex: `^${month}-` };
    const driver = new mongoose.Types.ObjectId(uid);
    const [orders, days, pays, held, life, products] = await Promise.all([
      Order.find({ driver, status: 'delivered', delivered_on: re }, 'number customer total delivered_on items coupons_used empties_collected rating')
        .populate('customer', 'name code district').sort({ delivered_on: -1, _id: -1 }).lean(),
      Payment.aggregate([
        { $match: { received_by: driver, paid_on: re } },
        { $group: { _id: { d: '$paid_on', m: '$method' }, v: { $sum: '$amount' } } },
      ]),
      Payment.aggregate([{ $match: { received_by: driver, paid_on: re } }, { $group: { _id: '$method', v: { $sum: '$amount' } } }]),
      Payment.aggregate([{ $match: { received_by: driver, method: 'cash', settled_at: null } }, { $group: { _id: null, v: { $sum: '$amount' } } }]),
      Order.aggregate([
        { $match: { driver, status: 'delivered' } },
        { $group: { _id: null, orders: { $sum: 1 }, sales: { $sum: '$total' }, first: { $min: '$delivered_on' } } },
      ]),
      Order.aggregate([
        { $match: { driver, status: 'delivered', delivered_on: re } }, { $unwind: '$items' },
        { $group: { _id: '$items.name', qty: { $sum: '$items.qty' }, value: { $sum: '$items.line_total' } } }, { $sort: { qty: -1 } },
      ]),
    ]);
    const daily = new Map();
    const day = (k) => { if (!daily.has(k)) daily.set(k, { date: k, orders: 0, units: 0, sales: 0, cash: 0, transfer: 0 }); return daily.get(k); };
    for (const o of orders) {
      const x = day(o.delivered_on);
      x.orders++; x.units += o.items.reduce((a, i) => a + i.qty, 0); x.sales = round2(x.sales + o.total);
    }
    for (const p of days) { const x = day(p._id.d); x[p._id.m] = round2((x[p._id.m] || 0) + p.v); }
    const payBy = Object.fromEntries(pays.map((p) => [p._id, round2(p.v)]));
    const sales = round2(orders.reduce((a, o) => a + o.total, 0));
    const collected = round2((payBy.cash || 0) + (payBy.transfer || 0));
    res.json({
      driver: {
        id: String(d._id), name: d.name, phone: d.phone, role: d.role, active: d.active, vehicle: d.vehicle || null,
        area: d.area || null, joined_on: d.joined_on || (d.created_at || '').slice(0, 10) || null, notes: d.notes || null,
      },
      month,
      totals: {
        orders: orders.length, sales, collected, cash: payBy.cash || 0, transfer: payBy.transfer || 0,
        credit: round2(Math.max(0, sales - collected)),
        units: orders.reduce((a, o) => a + o.items.reduce((b, i) => b + i.qty, 0), 0),
        gallons: orders.reduce((a, o) => a + o.items.filter((i) => i.returnable).reduce((b, i) => b + i.qty, 0), 0),
        empties: orders.reduce((a, o) => a + (o.empties_collected || 0), 0),
        coupons_used: orders.reduce((a, o) => a + (o.coupons_used || 0), 0),
        customers: new Set(orders.map((o) => String(o.customer?._id || o.customer))).size,
        days_worked: new Set(orders.map((o) => o.delivered_on)).size,
        cash_held: round2(held[0]?.v || 0),
        rating: (() => { const r = orders.filter((o) => o.rating?.stars); return r.length ? round2(r.reduce((a, o) => a + o.rating.stars, 0) / r.length) : null; })(),
        ratings: orders.filter((o) => o.rating?.stars).length,
      },
      reviews: orders.filter((o) => o.rating?.stars).slice(0, 20).map((o) => ({
        number: o.number, stars: o.rating.stars, comment: o.rating.comment || null, customer_name: o.customer?.name || null, date: o.delivered_on,
      })),
      lifetime: { orders: life[0]?.orders || 0, sales: round2(life[0]?.sales || 0), first: life[0]?.first || null },
      products: products.map((p) => ({ name: p._id, qty: p.qty, value: round2(p.value) })),
      days: [...daily.values()].sort((a, b) => (a.date < b.date ? 1 : -1)),
      orders: orders.slice(0, 100).map((o) => ({
        id: String(o._id), number: o.number, total: o.total, delivered_on: o.delivered_on,
        customer_id: o.customer?._id ? String(o.customer._id) : null, customer_name: o.customer?.name || null,
        district: o.customer?.district || null, units: o.items.reduce((a, i) => a + i.qty, 0),
        stars: o.rating?.stars || null,
      })),
    });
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
      vehicle: str(req.body.vehicle, 'المركبة', { max: 80 }) || undefined,
      joined_on: ymd(req.body.joined_on, 'تاريخ الالتحاق') || today(),
      password_hash: await hashPassword(password), active: true, created_at: now(),
    });
    res.status(201).json({ id: String(u._id) });
  }));

  r.put('/users/:id', requireAdmin, ah(async (req, res) => {
    const uid = id(req.params.id);
    const set = {};
    if (req.body.name != null) set.name = str(req.body.name, 'الاسم', { max: 100, required: true });
    if (req.body.phone != null) {
      const phone = normPhone(req.body.phone);
      if (!phone) throw new HttpError(400, 'رقم الجوال مطلوب');
      if (await User.exists({ phone, _id: { $ne: uid } })) throw new HttpError(409, 'الرقم مستخدم');
      set.phone = phone;
    }
    for (const [k, label, max] of [['vehicle', 'المركبة', 80], ['area', 'منطقة التوصيل', 120], ['notes', 'ملاحظات', 500]]) {
      if (req.body[k] != null) set[k] = str(req.body[k], label, { max }) || '';
    }
    if (req.body.joined_on != null) set.joined_on = ymd(req.body.joined_on, 'تاريخ الالتحاق') || '';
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
    const [sales, cogs, exp, cps] = await Promise.all([
      Order.aggregate([{ $match: { status: 'delivered', delivered_on: re } },
        { $group: { _id: '$delivered_on', sales: { $sum: '$total' }, orders: { $sum: 1 } } }]),
      Order.aggregate([{ $match: { status: 'delivered', delivered_on: re } }, { $unwind: '$items' },
        { $group: { _id: '$delivered_on', cost: { $sum: { $multiply: ['$items.qty', '$items.unit_cost'] } } } }]),
      Expense.aggregate([{ $match: { date: re } }, { $group: { _id: '$date', v: { $sum: '$amount' } } }]),
      CouponEntry.aggregate([{ $match: { type: 'sale', date: re } }, { $group: { _id: '$date', v: { $sum: '$amount' } } }]),
    ]);
    const days = new Map();
    const get = (d) => days.get(d) || days.set(d, { date: d, sales: 0, orders: 0, cost: 0, expenses: 0 }).get(d);
    for (const s of sales) Object.assign(get(s._id), { sales: round2(s.sales), orders: s.orders });
    for (const c of cogs) get(c._id).cost = round2(c.cost);
    for (const e of exp) get(e._id).expenses = round2(e.v);
    for (const c of cps) { const d = get(c._id); d.coupons = round2(c.v); d.sales = round2(d.sales + c.v); }
    const rows = [...days.values()].sort((a, b) => a.date.localeCompare(b.date))
      .map((x) => ({ ...x, gross: round2(x.sales - x.cost), net: round2(x.sales - x.cost - x.expenses) }));
    res.json({ month, rows });
  }));

  // ---------- sample (demo) data ----------
  r.get('/admin/sample', requireAdmin, ah(async (_req, res) => res.json(await sampleStatus())));
  r.post('/admin/sample', requireAdmin, ah(async (req, res) => res.status(201).json(await loadSample(req.user))));
  r.delete('/admin/sample', requireAdmin, ah(async (_req, res) => res.json(await clearSample())));

  // ---------- Excel import (JSON from tools/extract_excel.py) ----------
  r.post('/admin/import', requireAdmin, express.json({ limit: '5mb' }), ah(async (req, res) => {
    res.json(await importData(req.body));
  }));

  return r;
}

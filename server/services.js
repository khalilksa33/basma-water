import mongoose from 'mongoose';
import { HttpError, now, today, round2, daysBetween, normPhone } from './util.js';
import {
  Bundle, Counter, CouponEntry, Customer, Order, Payment, Product, Setting, StockMovement, Subscription, User,
} from './models.js';
import { withTxn } from './db.js';

const oid = (v) => new mongoose.Types.ObjectId(String(v));
const so = (session) => (session ? { session } : {});

export async function settings() {
  const rows = await Setting.find().lean();
  return Object.fromEntries(rows.map((r) => [r.key, Number.isNaN(Number(r.value)) ? r.value : Number(r.value)]));
}

async function nextSeq(name, session, floor = 0) {
  // Make sure the counter never falls below `floor` (e.g. after importing s1…s92).
  if (floor) await Counter.updateOne({ _id: name }, { $max: { seq: floor } }, { upsert: true, ...so(session) });
  const c = await Counter.findOneAndUpdate({ _id: name }, { $inc: { seq: 1 } }, { upsert: true, new: true, ...so(session) });
  return c.seq;
}

async function maxCustomerCode(session) {
  const codes = await Customer.find({ code: /^s\d+$/ }, { code: 1 }, so(session)).lean();
  return codes.reduce((m, c) => Math.max(m, Number(c.code.slice(1)) || 0), 0);
}

export async function nextCustomerCode(session) {
  return `s${await nextSeq('customer', session, await maxCustomerCode(session))}`;
}

export async function nextOrderNumber(session) {
  return `B-${String(await nextSeq('order', session)).padStart(6, '0')}`;
}

/** Map of customerId(string) → { billed, paid, balance, last_order, days_since, orders } */
export async function customerBalances(customerId) {
  const match = customerId ? { customer: oid(customerId) } : {};
  const [billed, paid, coupons] = await Promise.all([
    Order.aggregate([
      { $match: { status: 'delivered', ...match } },
      { $group: { _id: '$customer', billed: { $sum: '$total' }, last_order: { $max: '$delivered_on' }, orders: { $sum: 1 } } },
    ]),
    Payment.aggregate([{ $match: match }, { $group: { _id: '$customer', paid: { $sum: '$amount' } } }]),
    // coupon booklets are billed when sold
    CouponEntry.aggregate([
      { $match: { type: 'sale', amount: { $gt: 0 }, ...match } },
      { $group: { _id: '$customer', billed: { $sum: '$amount' }, last: { $max: '$date' } } },
    ]),
  ]);
  const map = new Map();
  for (const b of billed) map.set(String(b._id), { billed: b.billed, last_order: b.last_order, orders: b.orders, paid: 0 });
  for (const c of coupons) {
    const e = map.get(String(c._id)) || { billed: 0, last_order: null, orders: 0, paid: 0 };
    e.billed += c.billed;
    if (!e.last_order || c.last > e.last_order) e.last_order = c.last;
    map.set(String(c._id), e);
  }
  for (const p of paid) {
    const e = map.get(String(p._id)) || { billed: 0, last_order: null, orders: 0, paid: 0 };
    e.paid = p.paid;
    map.set(String(p._id), e);
  }
  for (const e of map.values()) {
    e.billed = round2(e.billed); e.paid = round2(e.paid);
    e.balance = round2(e.billed - e.paid);
    e.days_since = daysBetween(e.last_order);
  }
  return map;
}

// Business words in a name mean a company/establishment; anything else (بيت, a person's name) is a home.
const COMPANY_WORDS = /(شركة|شركه|مؤسسة|مؤسسه|مشغل|محل|محطة|محطه|صيدلية|صيدليه|مركز|مطعم|مسجد|جامع|مطار|مكتب|مستشفى|مدرسة|مدرسه|فندق|ورشة|ورشه|بقالة|بقاله|سوبر|ماركت|مخبز|كافيه|استراحة|استراحه|company|est\.)/i;
export const guessCustomerType = (name) => (COMPANY_WORDS.test(String(name || '')) ? 'company' : 'home');

/** Per customer and product: qty, amount billed and last order date (delivered orders only). */
export async function productStats(productId) {
  const pipeline = [
    { $match: { status: 'delivered' } },
    { $unwind: '$items' },
  ];
  if (productId) pipeline.push({ $match: { 'items.product': new mongoose.Types.ObjectId(String(productId)) } });
  pipeline.push({
    $group: {
      _id: { customer: '$customer', product: '$items.product' },
      qty: { $sum: '$items.qty' }, billed: { $sum: '$items.line_total' }, last: { $max: '$delivered_on' }, orders: { $sum: 1 },
    },
  });
  return Order.aggregate(pipeline);
}

export const EMPTY_BALANCE = { billed: 0, paid: 0, balance: 0, last_order: null, days_since: null, orders: 0 };

export function agingLevel(days, s) {
  if (days == null) return 'ok';
  if (days >= s.credit_red_days) return 'red';
  if (days >= s.credit_orange_days) return 'orange';
  if (days > s.credit_yellow_days) return 'yellow';
  return 'ok';
}

export async function stockLevels() {
  const rows = await StockMovement.aggregate([{ $group: { _id: '$product', stock: { $sum: '$qty' } } }]);
  return new Map(rows.map((r) => [String(r._id), r.stock]));
}

async function priceItems(items, session, customerPrices = null) {
  if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'أضف صنفًا واحدًا على الأقل');
  const ids = [...new Set(items.map((i) => String(i.product_id)))];
  if (!ids.every((id) => mongoose.isValidObjectId(id))) throw new HttpError(400, 'صنف غير موجود');
  const products = await Product.find({ _id: { $in: ids }, active: true }, null, so(session)).lean();
  const byId = new Map(products.map((p) => [String(p._id), p]));
  return items.map((i) => {
    const p = byId.get(String(i.product_id));
    if (!p) throw new HttpError(400, 'صنف غير موجود');
    const qty = Number(i.qty);
    if (!Number.isInteger(qty) || qty <= 0 || qty > 100000) throw new HttpError(400, 'الكمية غير صالحة');
    const special = customerPrices?.get(String(p._id));
    const unit_price = i.unit_price != null && i.unit_price !== '' ? round2(Number(i.unit_price)) : (special ?? p.unit_price);
    if (!Number.isFinite(unit_price) || unit_price < 0) throw new HttpError(400, 'السعر غير صالح');
    return {
      product: p._id, name: p.name, qty, unit_price, unit_cost: p.unit_cost,
      line_total: round2(qty * unit_price), returnable: !!p.returnable,
    };
  });
}

export async function createOrder({
  customer_id, items, source = 'phone', driver_id = null, scheduled_for = null, notes = null, created_by = null,
  slot = null, pay_with = null, deliver_to = null,
}) {
  return withTxn(async (session) => {
    const cust = mongoose.isValidObjectId(customer_id) ? await Customer.findById(customer_id, 'driver prices', so(session)).lean() : null;
    if (!cust) throw new HttpError(400, 'العميل غير موجود');
    if (driver_id && !(await User.exists({ _id: driver_id, active: true }).session(session))) throw new HttpError(400, 'السائق غير موجود');
    // no driver chosen: the customer's usual driver takes it (if still active)
    if (!driver_id && cust.driver && (await User.exists({ _id: cust.driver, active: true, role: 'driver' }).session(session))) {
      driver_id = String(cust.driver);
    }
    const lines = await priceItems(items, session, customerPriceMap(cust));
    const total = round2(lines.reduce((s, l) => s + l.line_total, 0));
    const [order] = await Order.create([{
      number: await nextOrderNumber(session), customer: customer_id, source,
      status: driver_id ? 'assigned' : 'new', driver: driver_id || undefined,
      scheduled_for: scheduled_for || today(), total, notes, items: lines,
      slot: slot || undefined, pay_with: pay_with || undefined, deliver_to: deliver_to || undefined,
      assigned_at: driver_id ? now() : undefined,
      created_by: created_by || undefined, created_at: now(),
    }], so(session));
    return String(order._id);
  });
}

export function customerPriceMap(c) {
  return new Map((c?.prices || []).filter((x) => x.product && x.price != null).map((x) => [String(x.product), round2(x.price)]));
}

/** Credit a coupon booklet to a customer (inside the caller's transaction). Returns { credit, price }. */
async function creditBundle({ customer, bundle_id, order = null, user = null, day, session }) {
  if (!mongoose.isValidObjectId(bundle_id)) throw new HttpError(400, 'العرض غير موجود');
  const bundle = await Bundle.findOne({ _id: bundle_id, active: true }, null, so(session)).lean();
  if (!bundle) throw new HttpError(400, 'العرض غير موجود');
  const credit = bundle.coupons + (bundle.free_bottles || 0);
  await CouponEntry.create([{
    customer, qty: credit, type: 'sale', amount: bundle.price, bundle: bundle._id, order: order || undefined,
    date: day, note: bundle.name, created_by: user?.id || undefined, created_at: now(),
  }], so(session));
  await Customer.updateOne({ _id: customer }, { $inc: { coupons: credit } }, so(session));
  return { credit, price: round2(bundle.price), name: bundle.name };
}

function recordPayment({ customer, order, payment, due, user, day, session }) {
  const method = payment?.method || 'credit';
  if (method === 'credit') return null;
  if (!['cash', 'transfer'].includes(method)) throw new HttpError(400, 'طريقة الدفع غير صالحة');
  const amount = payment.amount == null || payment.amount === '' ? due : round2(Number(payment.amount));
  if (!Number.isFinite(amount) || amount < 0) throw new HttpError(400, 'المبلغ غير صالح');
  if (amount <= 0) return null;
  const ts = now();
  return Payment.create([{
    customer, order: order || undefined, amount, method,
    reference: payment.reference || undefined, received_by: user.id, paid_on: day,
    settled_at: method === 'transfer' || user.role === 'admin' ? ts : undefined, created_at: ts,
  }], so(session));
}

/** Sell a coupon booklet over the counter (admin), with optional payment. */
export async function sellBundle(customerId, { bundle_id, payment, user, date }) {
  return withTxn(async (session) => {
    if (!mongoose.isValidObjectId(customerId) || !(await Customer.exists({ _id: customerId }).session(session))) {
      throw new HttpError(404, 'العميل غير موجود');
    }
    const day = date || today();
    const r = await creditBundle({ customer: customerId, bundle_id, user, day, session });
    await recordPayment({ customer: customerId, payment, due: r.price, user, day, session });
    return r;
  });
}

/**
 * Mark an order delivered: stock out, empties, coupons, optional payment.
 * payment: { method: 'cash'|'transfer'|'credit', amount, reference }
 * use_coupons: pay returnable items from the customer's prepaid coupons
 * sell_bundle: sell the offer the customer asked for (order.bundle_request) with this delivery
 */
export async function deliverOrder(orderId, {
  user, qtys = null, empties_collected = 0, payment = { method: 'credit' }, delivered_on = null,
  use_coupons = false, sell_bundle = false,
}) {
  return withTxn(async (session) => {
    const order = await Order.findById(orderId, null, so(session));
    if (!order) throw new HttpError(404, 'الطلب غير موجود');
    if (user.role === 'driver' && String(order.driver) !== String(user.id)) throw new HttpError(403, 'هذا الطلب ليس لك');
    if (order.status === 'delivered') throw new HttpError(409, 'الطلب مُسلَّم مسبقًا');
    if (order.status === 'cancelled') throw new HttpError(409, 'الطلب ملغي');

    let items = order.items.map((i) => ({ ...i.toObject(), coupon_qty: 0 }));
    if (qtys && typeof qtys === 'object') {
      for (const it of items) {
        const v = qtys[String(it._id)];
        if (v == null || v === '') continue;
        const q = Number(v);
        if (!Number.isInteger(q) || q < 0) throw new HttpError(400, 'الكمية غير صالحة');
        it.qty = q;
      }
      items = items.filter((i) => i.qty > 0);
      if (!items.length) throw new HttpError(400, 'لا يمكن تسليم طلب بدون كميات — ألغِ الطلب بدلًا من ذلك');
    }
    const empties = Number(empties_collected) || 0;
    if (!Number.isInteger(empties) || empties < 0) throw new HttpError(400, 'عدد الفوارغ غير صالح');

    const ts = now();
    const day = delivered_on || today();
    let bundle = null;
    if (sell_bundle) {
      if (!order.bundle_request) throw new HttpError(400, 'لا يوجد عرض مطلوب في هذا الطلب');
      bundle = await creditBundle({ customer: order.customer, bundle_id: order.bundle_request, order: order._id, user, day, session });
    }

    let coupons_used = 0;
    if (use_coupons || bundle) {
      const cust = await Customer.findById(order.customer, 'coupons', so(session)).lean();
      let left = Math.max(0, cust?.coupons || 0);
      for (const it of items) {
        if (!it.returnable || left <= 0) continue;
        it.coupon_qty = Math.min(it.qty, left);
        left -= it.coupon_qty;
        coupons_used += it.coupon_qty;
      }
      if (coupons_used) {
        const ok = await Customer.updateOne({ _id: order.customer, coupons: { $gte: coupons_used } }, { $inc: { coupons: -coupons_used } }, so(session));
        if (!ok.modifiedCount) throw new HttpError(409, 'رصيد الكوبونات تغيّر — حدّث الصفحة');
        await CouponEntry.create([{
          customer: order.customer, qty: -coupons_used, type: 'use', order: order._id, date: day,
          created_by: user.id, created_at: ts,
        }], so(session));
      }
    }
    for (const it of items) it.line_total = round2((it.qty - it.coupon_qty) * it.unit_price);
    const total = round2(items.reduce((s, i) => s + i.line_total, 0));

    // Status guard makes a double submit (two taps, two drivers) fail instead of delivering twice.
    const set = { status: 'delivered', items, total, delivered_on: day, delivered_at: ts, empties_collected: empties, coupons_used };
    if (!order.driver && user.role === 'driver') set.driver = user.id;
    const updated = await Order.findOneAndUpdate(
      { _id: order._id, status: { $in: ['new', 'assigned'] } },
      { $set: set },
      { new: true, ...so(session) },
    );
    if (!updated) throw new HttpError(409, 'الطلب مُسلَّم مسبقًا');

    await StockMovement.insertMany(items.map((i) => ({ product: i.product, qty: -i.qty, type: 'sale', ref: order._id, created_at: ts })), so(session));
    const returnableQty = items.filter((i) => i.returnable).reduce((s, i) => s + i.qty, 0);
    if (returnableQty || empties) {
      await Customer.updateOne({ _id: order.customer }, { $inc: { empties_held: returnableQty - empties } }, so(session));
    }
    const due = round2(total + (bundle?.price || 0));
    await recordPayment({ customer: order.customer, order: order._id, payment, due, user, day, session });
    return { total, coupons_used, bundle_price: bundle?.price || 0, due };
  });
}

export async function cancelOrder(orderId) {
  return withTxn(async (session) => {
    const order = await Order.findById(orderId, null, so(session));
    if (!order) throw new HttpError(404, 'الطلب غير موجود');
    if (order.status === 'cancelled') return;
    if (order.status === 'delivered') {
      if (await Payment.exists({ order: order._id }).session(session)) {
        throw new HttpError(409, 'على هذا الطلب دفعة مسجّلة — احذف الدفعة أولًا');
      }
      await StockMovement.deleteMany({ type: 'sale', ref: order._id }, so(session));
      const returnableQty = order.items.filter((i) => i.returnable).reduce((s, i) => s + i.qty, 0);
      const delta = returnableQty - order.empties_collected;
      if (delta) await Customer.updateOne({ _id: order.customer }, { $inc: { empties_held: -delta } }, so(session));
      // undo coupons used and any booklet sold with this order
      const entries = await CouponEntry.find({ order: order._id }, 'qty', so(session)).lean();
      const net = entries.reduce((a, e) => a + e.qty, 0);
      if (entries.length) {
        if (net > 0) {
          const ok = await Customer.updateOne({ _id: order.customer, coupons: { $gte: net } }, { $inc: { coupons: -net } }, so(session));
          if (!ok.modifiedCount) throw new HttpError(409, 'كوبونات هذا العرض استُخدمت في طلبات أخرى');
        } else if (net < 0) {
          await Customer.updateOne({ _id: order.customer }, { $inc: { coupons: -net } }, so(session));
        }
        await CouponEntry.deleteMany({ order: order._id }, so(session));
      }
    }
    order.status = 'cancelled';
    await order.save(so(session));
  });
}

export async function findOrCreateCustomer({ name, phone, district, address }, session = null) {
  const p = normPhone(phone);
  if (p) {
    const existing = await Customer.findOne({ phone: p }, { _id: 1 }, so(session)).lean();
    if (existing) return String(existing._id);
  }
  const [c] = await Customer.create([{
    code: await nextCustomerCode(session), name, phone: p || undefined, district, address, created_at: now(), type: guessCustomerType(name),
  }], so(session));
  return String(c._id);
}

/** Import the JSON produced from the Excel workbook. Safe to re-run. */
export async function importData(data) {
  if (!data || !Array.isArray(data.customers) || !Array.isArray(data.products) || !Array.isArray(data.sales)) {
    throw new HttpError(400, 'ملف الاستيراد غير صالح');
  }
  const stats = { customers: 0, products: 0, sales: 0, skipped: 0 };
  return withTxn(async (session) => {
    const s = so(session);
    for (const c of data.customers) {
      if (!c.code) continue;
      const set = { name: c.name || c.code, phone: normPhone(c.phone) || undefined, district: c.district || undefined };
      const onInsert = { code: c.code, created_at: now(), type: ['home', 'company'].includes(c.type) ? c.type : guessCustomerType(c.name) };
      const r = await Customer.updateOne({ code: c.code }, { $set: set, $setOnInsert: onInsert }, { upsert: true, ...s });
      if (r.upsertedCount) stats.customers++;
    }
    for (const p of data.products) {
      if (!p.sku) continue;
      const set = {
        name: p.name, unit_price: round2(p.unit_price || 0), unit_cost: round2(p.unit_cost || 0),
        returnable: /مياه|water|جالون/i.test(p.name || ''),
      };
      const r = await Product.updateOne({ sku: p.sku }, { $set: set, $setOnInsert: { sku: p.sku, active: true } }, { upsert: true, ...s });
      if (r.upsertedCount) stats.products++;
      const prod = await Product.findOne({ sku: p.sku }, null, s);
      if (p.opening_stock && !(await StockMovement.exists({ product: prod._id, type: 'opening' }).session(session))) {
        await StockMovement.create([{ product: prod._id, qty: p.opening_stock, type: 'opening', note: 'Excel', created_at: now() }], s);
      }
    }
    const sorted = [...data.sales].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    let n = 0;
    for (const sale of sorted) {
      n++;
      const number = sale.invoice ? `XL-${sale.invoice}` : `XL-${n}`;
      if (await Order.exists({ number }).session(session)) { stats.skipped++; continue; }
      const customer = await Customer.findOne({ code: sale.customer_code }, null, s);
      const product = await Product.findOne({ sku: sale.sku }, null, s);
      if (!customer || !product || !/^\d{4}-\d{2}-\d{2}$/.test(String(sale.date))) { stats.skipped++; continue; }
      const ts = `${sale.date} 12:00:00`;
      const qty = Number(sale.qty);
      const unit_price = Number(sale.unit_price);
      const total = round2(sale.total ?? qty * unit_price);
      const [order] = await Order.create([{
        number, customer: customer._id, source: 'excel', status: 'delivered',
        scheduled_for: sale.date, delivered_on: sale.date, delivered_at: ts, total, created_at: ts,
        items: [{ product: product._id, name: product.name, qty, unit_price, unit_cost: product.unit_cost, line_total: total, returnable: product.returnable }],
      }], s);
      await StockMovement.create([{ product: product._id, qty: -qty, type: 'sale', ref: order._id, created_at: ts }], s);
      if (Number(sale.paid) > 0) {
        await Payment.create([{
          customer: customer._id, order: order._id, amount: round2(sale.paid),
          method: /حوال|transfer/i.test(sale.method || '') ? 'transfer' : 'cash',
          paid_on: sale.date, settled_at: ts, created_at: ts,
        }], s);
      }
      stats.sales++;
    }
    return stats;
  });
}

export const SUB_DAYS = [7, 14, 30];

export function addDays(ymdStr, n) {
  const d = new Date(`${ymdStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Create orders for active subscriptions that are due (next_date ≤ date) and move next_date on.
 * Safe to run often and from several places: each subscription is claimed by its next_date.
 */
export async function runSubscriptions(date = today()) {
  const due = await Subscription.find({ status: 'active', next_date: { $lte: date } }).lean();
  const out = { created: 0, skipped: 0 };
  for (const sub of due) {
    let next = sub.next_date;
    while (next <= date) next = addDays(next, sub.every_days);
    const created = await withTxn(async (session) => {
      const claimed = await Subscription.findOneAndUpdate(
        { _id: sub._id, status: 'active', next_date: sub.next_date },
        { $set: { next_date: next, last_order_on: date } }, { new: true, ...so(session) },
      );
      if (!claimed) return false;
      // one open order per subscription is enough
      if (await Order.exists({ subscription: sub._id, status: { $in: ['new', 'assigned'] } }).session(session)) return false;
      const product = await Product.findOne({ _id: sub.product, active: true }, null, so(session)).lean();
      if (!product) return false;
      const qty = sub.qty;
      const cust = await Customer.findById(sub.customer, 'driver prices', so(session)).lean();
      const price = customerPriceMap(cust).get(String(product._id)) ?? product.unit_price;
      const driver = sub.driver || cust?.driver || null;
      await Order.create([{
        number: await nextOrderNumber(session), customer: sub.customer, source: 'subscription', subscription: sub._id,
        status: driver ? 'assigned' : 'new', driver: driver || undefined, assigned_at: driver ? now() : undefined,
        scheduled_for: sub.next_date < date ? date : sub.next_date,
        total: round2(qty * price), notes: sub.notes || undefined, created_at: now(),
        items: [{ product: product._id, name: product.name, qty, unit_price: price, unit_cost: product.unit_cost,
          line_total: round2(qty * price), returnable: !!product.returnable }],
      }], so(session));
      return true;
    });
    out[created ? 'created' : 'skipped']++;
  }
  return out;
}

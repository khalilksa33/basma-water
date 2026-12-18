import { HttpError, now, today, round2, daysBetween, normPhone } from './util.js';

export async function settings(db) {
  const rows = await db('settings').select();
  return Object.fromEntries(rows.map((r) => [r.key, Number.isNaN(Number(r.value)) ? r.value : Number(r.value)]));
}

export async function nextCustomerCode(trx) {
  const codes = await trx('customers').where('code', 'like', 's%').pluck('code');
  const max = codes.reduce((m, c) => Math.max(m, Number(c.slice(1)) || 0), 0);
  return `s${max + 1}`;
}

/** Balances and last-order info for all customers (or one). */
export async function customerBalances(db, customerId) {
  const billedQ = db('orders').where({ status: 'delivered' })
    .select('customer_id').sum({ billed: 'total' }).max({ last_order: 'delivered_on' }).count({ orders: 'id' })
    .groupBy('customer_id');
  const paidQ = db('payments').select('customer_id').sum({ paid: 'amount' }).groupBy('customer_id');
  if (customerId) { billedQ.where({ customer_id: customerId }); paidQ.where({ customer_id: customerId }); }
  const [billed, paid] = await Promise.all([billedQ, paidQ]);
  const map = new Map();
  for (const b of billed) map.set(b.customer_id, { billed: Number(b.billed) || 0, last_order: b.last_order, orders: Number(b.orders), paid: 0 });
  for (const p of paid) {
    const e = map.get(p.customer_id) || { billed: 0, last_order: null, orders: 0, paid: 0 };
    e.paid = Number(p.paid) || 0;
    map.set(p.customer_id, e);
  }
  for (const e of map.values()) {
    e.billed = round2(e.billed); e.paid = round2(e.paid);
    e.balance = round2(e.billed - e.paid);
    e.days_since = daysBetween(e.last_order);
  }
  return map;
}

export function agingLevel(days, s) {
  if (days == null) return 'ok';
  if (days >= s.credit_red_days) return 'red';
  if (days >= s.credit_orange_days) return 'orange';
  if (days > s.credit_yellow_days) return 'yellow';
  return 'ok';
}

async function priceItems(trx, items) {
  if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'أضف صنفًا واحدًا على الأقل');
  const ids = [...new Set(items.map((i) => Number(i.product_id)))];
  const products = await trx('products').whereIn('id', ids).where({ active: true });
  const byId = new Map(products.map((p) => [p.id, p]));
  return items.map((i) => {
    const p = byId.get(Number(i.product_id));
    if (!p) throw new HttpError(400, 'صنف غير موجود');
    const qty = Number(i.qty);
    if (!Number.isInteger(qty) || qty <= 0 || qty > 100000) throw new HttpError(400, 'الكمية غير صالحة');
    const unit_price = i.unit_price != null && i.unit_price !== '' ? round2(Number(i.unit_price)) : Number(p.unit_price);
    if (!Number.isFinite(unit_price) || unit_price < 0) throw new HttpError(400, 'السعر غير صالح');
    return { product_id: p.id, qty, unit_price, unit_cost: Number(p.unit_cost), line_total: round2(qty * unit_price), returnable: !!p.returnable };
  });
}

export async function createOrder(db, { customer_id, items, source = 'phone', driver_id = null, scheduled_for = null, notes = null, created_by = null, number = null }) {
  return db.transaction(async (trx) => {
    const customer = await trx('customers').where({ id: customer_id }).first();
    if (!customer) throw new HttpError(400, 'العميل غير موجود');
    if (driver_id) {
      const d = await trx('users').where({ id: driver_id, active: true }).first();
      if (!d) throw new HttpError(400, 'السائق غير موجود');
    }
    const lines = await priceItems(trx, items);
    const total = round2(lines.reduce((s, l) => s + l.line_total, 0));
    const tmp = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const [id] = await trx('orders').insert({
      number: number || tmp, customer_id, source, status: driver_id ? 'assigned' : 'new', driver_id,
      scheduled_for: scheduled_for || today(), total, notes, created_by, created_at: now(),
    });
    const orderId = typeof id === 'object' ? id.id : id;
    if (!number) await trx('orders').where({ id: orderId }).update({ number: `B-${String(orderId).padStart(6, '0')}` });
    await trx('order_items').insert(lines.map(({ returnable, ...l }) => ({ ...l, order_id: orderId })));
    return orderId;
  });
}

/**
 * Mark an order delivered: stock out, empties, optional payment.
 * payment: { method: 'cash'|'transfer'|'credit', amount, reference }
 */
export async function deliverOrder(db, orderId, { user, qtys = null, empties_collected = 0, payment = { method: 'credit' }, delivered_on = null }) {
  return db.transaction(async (trx) => {
    const order = await trx('orders').where({ id: orderId }).first();
    if (!order) throw new HttpError(404, 'الطلب غير موجود');
    if (user.role === 'driver' && order.driver_id !== user.id) throw new HttpError(403, 'هذا الطلب ليس لك');
    if (order.status === 'delivered') throw new HttpError(409, 'الطلب مُسلَّم مسبقًا');
    if (order.status === 'cancelled') throw new HttpError(409, 'الطلب ملغي');

    let items = await trx('order_items as i').join('products as p', 'p.id', 'i.product_id')
      .where('i.order_id', orderId).select('i.*', 'p.returnable');
    if (qtys && typeof qtys === 'object') {
      for (const it of items) {
        if (qtys[it.id] == null) continue;
        const q = Number(qtys[it.id]);
        if (!Number.isInteger(q) || q < 0) throw new HttpError(400, 'الكمية غير صالحة');
        it.qty = q;
        it.line_total = round2(q * Number(it.unit_price));
        if (q === 0) await trx('order_items').where({ id: it.id }).del();
        else await trx('order_items').where({ id: it.id }).update({ qty: q, line_total: it.line_total });
      }
      items = items.filter((i) => i.qty > 0);
      if (!items.length) throw new HttpError(400, 'لا يمكن تسليم طلب بدون كميات — ألغِ الطلب بدلًا من ذلك');
    }
    const total = round2(items.reduce((s, i) => s + Number(i.line_total), 0));
    const empties = Number(empties_collected) || 0;
    if (!Number.isInteger(empties) || empties < 0) throw new HttpError(400, 'عدد الفوارغ غير صالح');

    const ts = now();
    const day = delivered_on || today();
    await trx('orders').where({ id: orderId }).update({
      status: 'delivered', total, delivered_on: day, delivered_at: ts, empties_collected: empties,
      driver_id: order.driver_id || (user.role === 'driver' ? user.id : null),
    });
    await trx('stock_movements').insert(items.map((i) => ({ product_id: i.product_id, qty: -i.qty, type: 'sale', ref_id: orderId, created_at: ts })));
    const returnableQty = items.filter((i) => i.returnable).reduce((s, i) => s + i.qty, 0);
    if (returnableQty || empties) {
      await trx('customers').where({ id: order.customer_id }).increment('empties_held', returnableQty - empties);
    }
    const method = payment?.method || 'credit';
    if (method !== 'credit') {
      if (!['cash', 'transfer'].includes(method)) throw new HttpError(400, 'طريقة الدفع غير صالحة');
      const amount = payment.amount == null || payment.amount === '' ? total : round2(Number(payment.amount));
      if (!Number.isFinite(amount) || amount < 0) throw new HttpError(400, 'المبلغ غير صالح');
      if (amount > 0) {
        await trx('payments').insert({
          customer_id: order.customer_id, order_id: orderId, amount, method,
          reference: payment.reference || null, received_by: user.id, paid_on: day,
          settled_at: method === 'transfer' || user.role === 'admin' ? ts : null, created_at: ts,
        });
      }
    }
    return { total };
  });
}

export async function cancelOrder(db, orderId) {
  return db.transaction(async (trx) => {
    const order = await trx('orders').where({ id: orderId }).first();
    if (!order) throw new HttpError(404, 'الطلب غير موجود');
    if (order.status === 'cancelled') return;
    if (order.status === 'delivered') {
      const paid = await trx('payments').where({ order_id: orderId }).first();
      if (paid) throw new HttpError(409, 'على هذا الطلب دفعة مسجّلة — احذف الدفعة أولًا');
      const items = await trx('order_items as i').join('products as p', 'p.id', 'i.product_id')
        .where('i.order_id', orderId).select('i.*', 'p.returnable');
      await trx('stock_movements').where({ type: 'sale', ref_id: orderId }).del();
      const returnableQty = items.filter((i) => i.returnable).reduce((s, i) => s + i.qty, 0);
      await trx('customers').where({ id: order.customer_id }).decrement('empties_held', returnableQty - order.empties_collected);
    }
    await trx('orders').where({ id: orderId }).update({ status: 'cancelled' });
  });
}

export async function findOrCreateCustomer(trx, { name, phone, district, address }) {
  const p = normPhone(phone);
  if (p) {
    const existing = await trx('customers').where({ phone: p }).first();
    if (existing) return existing.id;
  }
  const code = await nextCustomerCode(trx);
  const [id] = await trx('customers').insert({ code, name, phone: p, district, address, created_at: now() });
  return typeof id === 'object' ? id.id : id;
}

export async function stockLevels(db) {
  const rows = await db('products as p').leftJoin('stock_movements as m', 'm.product_id', 'p.id')
    .groupBy('p.id').select('p.id').sum({ stock: 'm.qty' });
  return new Map(rows.map((r) => [r.id, Number(r.stock) || 0]));
}

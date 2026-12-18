import express from 'express';
import rateLimit from 'express-rate-limit';
import {
  ah, HttpError, int, num, str, ymd, now, today, round2, normPhone,
} from './util.js';
import { requireUser, requireAdmin, setSession, clearSession, hashPassword, checkPassword } from './auth.js';
import {
  settings, customerBalances, agingLevel, createOrder, deliverOrder, cancelOrder,
  findOrCreateCustomer, nextCustomerCode, stockLevels,
} from './services.js';

const insertedId = (r) => (typeof r[0] === 'object' ? r[0].id : r[0]);

export function apiRouter(db) {
  const r = express.Router();

  // ---------- auth ----------
  const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });
  r.post('/auth/login', loginLimiter, ah(async (req, res) => {
    const phone = normPhone(req.body.phone);
    const user = phone && await db('users').where({ phone, active: true }).first();
    if (!user || !(await checkPassword(String(req.body.password || ''), user.password_hash))) {
      throw new HttpError(401, 'رقم الجوال أو كلمة المرور غير صحيحة');
    }
    setSession(res, user);
    res.json({ id: user.id, name: user.name, phone: user.phone, role: user.role });
  }));
  r.post('/auth/logout', (req, res) => { clearSession(res); res.json({ ok: true }); });
  r.get('/auth/me', (req, res) => res.json(req.user || null));

  // ---------- public ----------
  r.get('/public/products', ah(async (_req, res) => {
    res.json(await db('products').where({ active: true }).select('id', 'name', 'unit_price').orderBy('id'));
  }));
  const publicLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false });
  r.post('/public/order', publicLimiter, ah(async (req, res) => {
    if (req.body.website) return res.json({ ok: true }); // honeypot
    const name = str(req.body.name, 'الاسم', { max: 120, required: true });
    const phone = normPhone(req.body.phone);
    if (!phone || !/^05\d{8}$/.test(phone)) throw new HttpError(400, 'رقم الجوال غير صالح (05XXXXXXXX)');
    const district = str(req.body.district, 'الحي', { max: 120, required: true });
    const address = str(req.body.address, 'العنوان', { max: 255 });
    const product_id = int(req.body.product_id, 'الصنف', { min: 1 });
    const qty = int(req.body.qty, 'الكمية', { min: 1 });
    if (qty > 500) throw new HttpError(400, 'للكميات الكبيرة تواصل معنا عبر الواتساب');
    const customer_id = await db.transaction((trx) => findOrCreateCustomer(trx, { name, phone, district, address }));
    const id = await createOrder(db, {
      customer_id, items: [{ product_id, qty }], source: 'web',
      notes: str(req.body.notes, 'الملاحظات', { max: 500 }),
    });
    const order = await db('orders').where({ id }).first('number', 'total');
    res.status(201).json(order);
  }));

  // everything below needs a signed-in user
  r.use(requireUser);

  // ---------- dashboard ----------
  r.get('/dashboard', requireAdmin, ah(async (_req, res) => {
    const t = today();
    const monthStart = `${t.slice(0, 8)}01`;
    const s = await settings(db);
    const salesSum = (from, to) => db('orders').where({ status: 'delivered' }).whereBetween('delivered_on', [from, to]).sum({ v: 'total' }).count({ n: 'id' }).first();
    const [day, month] = await Promise.all([salesSum(t, t), salesSum(monthStart, t)]);
    const cogs = await db('order_items as i').join('orders as o', 'o.id', 'i.order_id')
      .where('o.status', 'delivered').whereBetween('o.delivered_on', [monthStart, t])
      .select(db.raw('SUM(i.qty * i.unit_cost) as cost')).first();
    const expenses = await db('expenses').whereBetween('date', [monthStart, t]).sum({ v: 'amount' }).first();
    const cashWithDrivers = await db('payments').where({ method: 'cash' }).whereNull('settled_at').sum({ v: 'amount' }).first();
    const payToday = await db('payments').where({ paid_on: t }).select('method').sum({ v: 'amount' }).groupBy('method');
    const payMonth = await db('payments').whereBetween('paid_on', [monthStart, t]).select('method').sum({ v: 'amount' }).groupBy('method');
    const pick = (rows, m) => round2(rows.find((x) => x.method === m)?.v || 0);

    const balances = await customerBalances(db);
    const customers = await db('customers').select('id', 'code', 'name', 'phone', 'district');
    const debtors = customers.map((c) => ({ ...c, ...(balances.get(c.id) || { balance: 0 }) }))
      .filter((c) => c.balance > 0)
      .map((c) => ({ ...c, level: agingLevel(c.days_since, s) }))
      .sort((a, b) => (b.days_since ?? 0) - (a.days_since ?? 0));
    const top = customers.map((c) => ({ ...c, ...(balances.get(c.id) || { billed: 0 }) }))
      .filter((c) => c.billed > 0).sort((a, b) => b.billed - a.billed).slice(0, 5);

    const stock = await stockLevels(db);
    const products = (await db('products').where({ active: true }).select('id', 'sku', 'name'))
      .map((p) => ({ ...p, stock: stock.get(p.id) || 0 }));
    const open = await db('orders').whereIn('status', ['new', 'assigned']).select('status').count({ n: 'id' }).groupBy('status');

    const monthSales = round2(month?.v || 0);
    const gross = round2(monthSales - Number(cogs?.cost || 0));
    res.json({
      today: { sales: round2(day?.v || 0), orders: Number(day?.n || 0), cash: pick(payToday, 'cash'), transfer: pick(payToday, 'transfer') },
      month: {
        sales: monthSales, orders: Number(month?.n || 0), gross_profit: gross,
        expenses: round2(expenses?.v || 0), net_profit: round2(gross - Number(expenses?.v || 0)),
        cash: pick(payMonth, 'cash'), transfer: pick(payMonth, 'transfer'),
      },
      cash_with_drivers: round2(cashWithDrivers?.v || 0),
      total_debt: round2(debtors.reduce((a, d) => a + d.balance, 0)),
      debtors: debtors.slice(0, 10),
      top_customers: top,
      products,
      low_stock: s.low_stock,
      open_orders: Object.fromEntries(open.map((o) => [o.status, Number(o.n)])),
      customers_count: customers.length,
    });
  }));

  // ---------- customers ----------
  r.get('/customers', requireAdmin, ah(async (req, res) => {
    const q = str(req.query.q, 'q', { max: 60 });
    const query = db('customers').select('id', 'code', 'name', 'phone', 'district', 'empties_held').orderBy('id');
    if (q) {
      const p = normPhone(q);
      query.where((w) => {
        w.where('name', 'like', `%${q}%`).orWhere('district', 'like', `%${q}%`).orWhere('code', q);
        if (p) w.orWhere('phone', 'like', `%${p.replace(/^0/, '')}%`);
      });
    }
    const [rows, balances, s] = await Promise.all([query.limit(500), customerBalances(db), settings(db)]);
    let out = rows.map((c) => {
      const b = balances.get(c.id) || { billed: 0, paid: 0, balance: 0, last_order: null, days_since: null, orders: 0 };
      return { ...c, ...b, level: b.balance > 0 ? agingLevel(b.days_since, s) : 'ok' };
    });
    if (req.query.debt === '1') {
      out = out.filter((c) => c.balance > 0).sort((a, b) => (b.days_since ?? 0) - (a.days_since ?? 0));
    }
    res.json(out);
  }));

  r.get('/customers/:id', requireAdmin, ah(async (req, res) => {
    const id = int(req.params.id, 'id', { min: 1 });
    const c = await db('customers').where({ id }).first();
    if (!c) throw new HttpError(404, 'العميل غير موجود');
    const [orders, payments, balances, s] = await Promise.all([
      db('orders').where({ customer_id: id }).orderBy('id', 'desc').limit(200)
        .select('id', 'number', 'status', 'source', 'total', 'scheduled_for', 'delivered_on', 'created_at'),
      db('payments as p').leftJoin('users as u', 'u.id', 'p.received_by').where('p.customer_id', id)
        .orderBy('p.id', 'desc').limit(200).select('p.*', 'u.name as received_by_name'),
      customerBalances(db, id), settings(db),
    ]);
    const b = balances.get(id) || { billed: 0, paid: 0, balance: 0, last_order: null, days_since: null, orders: 0 };
    res.json({ ...c, ...b, level: b.balance > 0 ? agingLevel(b.days_since, s) : 'ok', orders, payments });
  }));

  const customerFields = (body) => ({
    name: str(body.name, 'الاسم', { max: 120, required: true }),
    phone: normPhone(str(body.phone, 'الجوال', { max: 20 })),
    district: str(body.district, 'الحي', { max: 120 }),
    address: str(body.address, 'العنوان', { max: 255 }),
    map_url: str(body.map_url, 'رابط الموقع', { max: 500 }),
    notes: str(body.notes, 'الملاحظات', { max: 2000 }),
  });

  r.post('/customers', requireAdmin, ah(async (req, res) => {
    const f = customerFields(req.body);
    if (f.phone && await db('customers').where({ phone: f.phone }).first()) throw new HttpError(409, 'يوجد عميل بنفس رقم الجوال');
    const id = await db.transaction(async (trx) => insertedId(await trx('customers').insert({ ...f, code: await nextCustomerCode(trx), created_at: now() })));
    res.status(201).json(await db('customers').where({ id }).first());
  }));

  r.put('/customers/:id', requireAdmin, ah(async (req, res) => {
    const id = int(req.params.id, 'id', { min: 1 });
    const f = customerFields(req.body);
    if (f.phone && await db('customers').where({ phone: f.phone }).whereNot({ id }).first()) throw new HttpError(409, 'يوجد عميل آخر بنفس رقم الجوال');
    if (req.body.empties_held != null) f.empties_held = int(req.body.empties_held, 'الفوارغ');
    const n = await db('customers').where({ id }).update(f);
    if (!n) throw new HttpError(404, 'العميل غير موجود');
    res.json(await db('customers').where({ id }).first());
  }));

  // ---------- orders ----------
  r.get('/orders', ah(async (req, res) => {
    const q = db('orders as o').join('customers as c', 'c.id', 'o.customer_id').leftJoin('users as d', 'd.id', 'o.driver_id')
      .select('o.id', 'o.number', 'o.status', 'o.source', 'o.total', 'o.scheduled_for', 'o.delivered_on', 'o.driver_id', 'o.notes',
        'c.id as customer_id', 'c.name as customer_name', 'c.phone as customer_phone', 'c.district', 'c.address', 'c.map_url',
        'd.name as driver_name')
      .orderBy('o.id', 'desc').limit(300);
    if (req.user.role === 'driver') q.where('o.driver_id', req.user.id);
    if (req.query.status === 'open') q.whereIn('o.status', ['new', 'assigned']);
    else if (req.query.status) q.where('o.status', String(req.query.status));
    if (req.query.date) q.where((w) => w.where('o.scheduled_for', String(req.query.date)).orWhere('o.delivered_on', String(req.query.date)));
    if (req.query.driver_id) q.where('o.driver_id', Number(req.query.driver_id));
    const orders = await q;
    const items = orders.length ? await db('order_items as i').join('products as p', 'p.id', 'i.product_id')
      .whereIn('i.order_id', orders.map((o) => o.id)).select('i.order_id', 'i.qty', 'p.name') : [];
    for (const o of orders) o.items = items.filter((i) => i.order_id === o.id).map(({ qty, name }) => ({ qty, name }));
    res.json(orders);
  }));

  r.get('/orders/:id', ah(async (req, res) => {
    const id = int(req.params.id, 'id', { min: 1 });
    const o = await db('orders as o').join('customers as c', 'c.id', 'o.customer_id').leftJoin('users as d', 'd.id', 'o.driver_id')
      .where('o.id', id).first('o.*', 'c.name as customer_name', 'c.phone as customer_phone', 'c.district', 'c.address', 'c.map_url',
        'c.empties_held', 'd.name as driver_name');
    if (!o) throw new HttpError(404, 'الطلب غير موجود');
    if (req.user.role === 'driver' && o.driver_id !== req.user.id) throw new HttpError(403, 'هذا الطلب ليس لك');
    o.items = await db('order_items as i').join('products as p', 'p.id', 'i.product_id').where('i.order_id', id)
      .select('i.id', 'i.product_id', 'i.qty', 'i.unit_price', 'i.line_total', 'p.name', 'p.returnable');
    o.payments = await db('payments').where({ order_id: id }).select('id', 'amount', 'method', 'reference', 'paid_on');
    const b = (await customerBalances(db, o.customer_id)).get(o.customer_id);
    o.customer_balance = b?.balance || 0;
    res.json(o);
  }));

  r.post('/orders', requireAdmin, ah(async (req, res) => {
    let customer_id = req.body.customer_id ? int(req.body.customer_id, 'العميل', { min: 1 }) : null;
    if (!customer_id && req.body.new_customer) {
      const nc = req.body.new_customer;
      customer_id = await db.transaction((trx) => findOrCreateCustomer(trx, {
        name: str(nc.name, 'اسم العميل', { max: 120, required: true }), phone: nc.phone,
        district: str(nc.district, 'الحي', { max: 120 }), address: str(nc.address, 'العنوان', { max: 255 }),
      }));
    }
    if (!customer_id) throw new HttpError(400, 'اختر العميل');
    const source = ['phone', 'whatsapp', 'web', 'walkin'].includes(req.body.source) ? req.body.source : 'phone';
    const id = await createOrder(db, {
      customer_id, items: req.body.items, source,
      driver_id: req.body.driver_id ? int(req.body.driver_id, 'السائق', { min: 1 }) : null,
      scheduled_for: ymd(req.body.scheduled_for, 'التاريخ'),
      notes: str(req.body.notes, 'الملاحظات', { max: 1000 }), created_by: req.user.id,
    });
    res.status(201).json({ id });
  }));

  r.put('/orders/:id', requireAdmin, ah(async (req, res) => {
    const id = int(req.params.id, 'id', { min: 1 });
    const o = await db('orders').where({ id }).first();
    if (!o) throw new HttpError(404, 'الطلب غير موجود');
    if (o.status === 'delivered' || o.status === 'cancelled') throw new HttpError(409, 'لا يمكن تعديل طلب مُسلَّم أو ملغي');
    const patch = {};
    if ('driver_id' in req.body) {
      patch.driver_id = req.body.driver_id ? int(req.body.driver_id, 'السائق', { min: 1 }) : null;
      if (patch.driver_id && !(await db('users').where({ id: patch.driver_id, active: true }).first())) throw new HttpError(400, 'السائق غير موجود');
      patch.status = patch.driver_id ? 'assigned' : 'new';
    }
    if ('scheduled_for' in req.body) patch.scheduled_for = ymd(req.body.scheduled_for, 'التاريخ');
    if ('notes' in req.body) patch.notes = str(req.body.notes, 'الملاحظات', { max: 1000 });
    await db('orders').where({ id }).update(patch);
    res.json({ ok: true });
  }));

  r.post('/orders/:id/deliver', ah(async (req, res) => {
    const id = int(req.params.id, 'id', { min: 1 });
    const result = await deliverOrder(db, id, {
      user: req.user, qtys: req.body.qtys, empties_collected: req.body.empties_collected,
      payment: req.body.payment,
      delivered_on: req.user.role === 'admin' ? ymd(req.body.delivered_on, 'التاريخ') : null,
    });
    res.json(result);
  }));

  r.post('/orders/:id/cancel', requireAdmin, ah(async (req, res) => {
    await cancelOrder(db, int(req.params.id, 'id', { min: 1 }));
    res.json({ ok: true });
  }));

  // ---------- payments ----------
  r.post('/payments', requireAdmin, ah(async (req, res) => {
    const customer_id = int(req.body.customer_id, 'العميل', { min: 1 });
    if (!(await db('customers').where({ id: customer_id }).first())) throw new HttpError(404, 'العميل غير موجود');
    const method = req.body.method === 'transfer' ? 'transfer' : 'cash';
    const amount = num(req.body.amount, 'المبلغ');
    if (amount <= 0) throw new HttpError(400, 'المبلغ غير صالح');
    const ts = now();
    const id = insertedId(await db('payments').insert({
      customer_id, amount, method, reference: str(req.body.reference, 'المرجع', { max: 100 }),
      received_by: req.user.id, paid_on: ymd(req.body.paid_on, 'التاريخ') || today(), settled_at: ts, created_at: ts,
    }));
    res.status(201).json({ id });
  }));

  r.delete('/payments/:id', requireAdmin, ah(async (req, res) => {
    const n = await db('payments').where({ id: int(req.params.id, 'id', { min: 1 }) }).del();
    if (!n) throw new HttpError(404, 'الدفعة غير موجودة');
    res.json({ ok: true });
  }));

  r.get('/cash', ah(async (req, res) => {
    const q = db('payments as p').join('users as u', 'u.id', 'p.received_by').join('customers as c', 'c.id', 'p.customer_id')
      .where('p.method', 'cash').whereNull('p.settled_at')
      .select('p.id', 'p.amount', 'p.paid_on', 'p.received_by', 'u.name as driver_name', 'c.name as customer_name')
      .orderBy('p.id');
    if (req.user.role === 'driver') q.where('p.received_by', req.user.id);
    res.json(await q);
  }));

  r.post('/cash/settle', requireAdmin, ah(async (req, res) => {
    const driver = int(req.body.driver_id, 'السائق', { min: 1 });
    const n = await db('payments').where({ method: 'cash', received_by: driver }).whereNull('settled_at').update({ settled_at: now() });
    res.json({ settled: n });
  }));

  // ---------- products & stock ----------
  r.get('/products', ah(async (req, res) => {
    const rows = await db('products').orderBy('id');
    const stock = await stockLevels(db);
    res.json(rows.map((p) => ({
      ...p, active: !!p.active, returnable: !!p.returnable,
      stock: stock.get(p.id) || 0,
      ...(req.user.role === 'admin' ? {} : { unit_cost: undefined }),
    })));
  }));

  const productFields = (b) => ({
    name: str(b.name, 'اسم الصنف', { max: 120, required: true }),
    unit_price: num(b.unit_price, 'سعر البيع'),
    unit_cost: num(b.unit_cost ?? 0, 'التكلفة'),
    returnable: !!b.returnable,
    active: b.active !== false,
  });

  r.post('/products', requireAdmin, ah(async (req, res) => {
    const f = productFields(req.body);
    const sku = str(req.body.sku, 'الكود', { max: 20, required: true });
    if (await db('products').where({ sku }).first()) throw new HttpError(409, 'الكود مستخدم');
    const id = insertedId(await db('products').insert({ ...f, sku }));
    res.status(201).json({ id });
  }));

  r.put('/products/:id', requireAdmin, ah(async (req, res) => {
    const n = await db('products').where({ id: int(req.params.id, 'id', { min: 1 }) }).update(productFields(req.body));
    if (!n) throw new HttpError(404, 'الصنف غير موجود');
    res.json({ ok: true });
  }));

  r.post('/products/:id/adjust', requireAdmin, ah(async (req, res) => {
    const id = int(req.params.id, 'id', { min: 1 });
    if (!(await db('products').where({ id }).first())) throw new HttpError(404, 'الصنف غير موجود');
    const qty = Number(req.body.qty);
    if (!Number.isInteger(qty) || qty === 0) throw new HttpError(400, 'الكمية غير صالحة');
    await db('stock_movements').insert({ product_id: id, qty, type: 'adjust', note: str(req.body.note, 'السبب', { max: 255 }), created_at: now() });
    res.json({ ok: true });
  }));

  // ---------- purchases ----------
  r.get('/purchases', requireAdmin, ah(async (_req, res) => {
    const rows = await db('purchases').orderBy('id', 'desc').limit(200);
    const items = rows.length ? await db('purchase_items as i').join('products as p', 'p.id', 'i.product_id')
      .whereIn('i.purchase_id', rows.map((r0) => r0.id)).select('i.*', 'p.name') : [];
    res.json(rows.map((p) => ({ ...p, items: items.filter((i) => i.purchase_id === p.id) })));
  }));

  r.post('/purchases', requireAdmin, ah(async (req, res) => {
    const lines = (req.body.items || []).map((i) => ({
      product_id: int(i.product_id, 'الصنف', { min: 1 }), qty: int(i.qty, 'الكمية', { min: 1 }), unit_cost: num(i.unit_cost, 'سعر الوحدة'),
    }));
    if (!lines.length) throw new HttpError(400, 'أضف صنفًا واحدًا على الأقل');
    const date = ymd(req.body.date, 'التاريخ') || today();
    const id = await db.transaction(async (trx) => {
      const ts = now();
      const pid = insertedId(await trx('purchases').insert({
        supplier: str(req.body.supplier, 'المورد', { max: 120 }), date,
        total: round2(lines.reduce((s, l) => s + l.qty * l.unit_cost, 0)),
        note: str(req.body.note, 'ملاحظة', { max: 255 }), created_by: req.user.id, created_at: ts,
      }));
      await trx('purchase_items').insert(lines.map((l) => ({ ...l, purchase_id: pid })));
      await trx('stock_movements').insert(lines.map((l) => ({ product_id: l.product_id, qty: l.qty, type: 'purchase', ref_id: pid, created_at: ts })));
      return pid;
    });
    res.status(201).json({ id });
  }));

  // ---------- expenses ----------
  r.get('/expenses', requireAdmin, ah(async (req, res) => {
    const q = db('expenses').orderBy('date', 'desc').orderBy('id', 'desc').limit(300);
    if (req.query.month && /^\d{4}-\d{2}$/.test(req.query.month)) q.where('date', 'like', `${req.query.month}-%`);
    res.json(await q);
  }));

  r.post('/expenses', requireAdmin, ah(async (req, res) => {
    const id = insertedId(await db('expenses').insert({
      date: ymd(req.body.date, 'التاريخ') || today(),
      category: str(req.body.category, 'التصنيف', { max: 60, required: true }),
      amount: num(req.body.amount, 'المبلغ'),
      note: str(req.body.note, 'ملاحظة', { max: 255 }),
      created_by: req.user.id, created_at: now(),
    }));
    res.status(201).json({ id });
  }));

  r.delete('/expenses/:id', requireAdmin, ah(async (req, res) => {
    await db('expenses').where({ id: int(req.params.id, 'id', { min: 1 }) }).del();
    res.json({ ok: true });
  }));

  // ---------- users ----------
  r.get('/users', requireAdmin, ah(async (_req, res) => {
    res.json(await db('users').select('id', 'name', 'phone', 'role', 'active').orderBy('id'));
  }));

  r.get('/drivers', requireAdmin, ah(async (_req, res) => {
    res.json(await db('users').where({ role: 'driver', active: true }).select('id', 'name', 'phone').orderBy('name'));
  }));

  r.post('/users', requireAdmin, ah(async (req, res) => {
    const phone = normPhone(req.body.phone);
    if (!phone) throw new HttpError(400, 'رقم الجوال مطلوب');
    const password = String(req.body.password || '');
    if (password.length < 8) throw new HttpError(400, 'كلمة المرور 8 أحرف على الأقل');
    if (await db('users').where({ phone }).first()) throw new HttpError(409, 'الرقم مستخدم');
    const id = insertedId(await db('users').insert({
      name: str(req.body.name, 'الاسم', { max: 100, required: true }), phone,
      role: req.body.role === 'admin' ? 'admin' : 'driver',
      password_hash: await hashPassword(password), active: true, created_at: now(),
    }));
    res.status(201).json({ id });
  }));

  r.put('/users/:id', requireAdmin, ah(async (req, res) => {
    const id = int(req.params.id, 'id', { min: 1 });
    const patch = {};
    if (req.body.name != null) patch.name = str(req.body.name, 'الاسم', { max: 100, required: true });
    if (req.body.active != null) {
      if (id === req.user.id && !req.body.active) throw new HttpError(400, 'لا يمكنك إيقاف حسابك');
      patch.active = !!req.body.active;
    }
    if (req.body.password) {
      if (String(req.body.password).length < 8) throw new HttpError(400, 'كلمة المرور 8 أحرف على الأقل');
      patch.password_hash = await hashPassword(String(req.body.password));
    }
    await db('users').where({ id }).update(patch);
    res.json({ ok: true });
  }));

  r.get('/settings', requireAdmin, ah(async (_req, res) => res.json(await settings(db))));

  r.get('/reports/daily', requireAdmin, ah(async (req, res) => {
    const month = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : today().slice(0, 7);
    const sales = await db('orders').where({ status: 'delivered' }).where('delivered_on', 'like', `${month}-%`)
      .select('delivered_on as d').sum({ sales: 'total' }).count({ orders: 'id' }).groupBy('delivered_on');
    const cogs = await db('order_items as i').join('orders as o', 'o.id', 'i.order_id').where('o.status', 'delivered')
      .where('o.delivered_on', 'like', `${month}-%`).select('o.delivered_on as d', db.raw('SUM(i.qty * i.unit_cost) as cost')).groupBy('o.delivered_on');
    const exp = await db('expenses').where('date', 'like', `${month}-%`).select('date as d').sum({ v: 'amount' }).groupBy('date');
    const days = new Map();
    const get = (d) => days.get(d) || days.set(d, { date: d, sales: 0, orders: 0, cost: 0, expenses: 0 }).get(d);
    for (const s of sales) Object.assign(get(s.d), { sales: round2(s.sales), orders: Number(s.orders) });
    for (const c of cogs) get(c.d).cost = round2(c.cost);
    for (const e of exp) get(e.d).expenses = round2(e.v);
    const rows = [...days.values()].sort((a, b) => a.date.localeCompare(b.date))
      .map((x) => ({ ...x, gross: round2(x.sales - x.cost), net: round2(x.sales - x.cost - x.expenses) }));
    res.json({ month, rows, days_in_report: rows.length });
  }));

  return r;
}

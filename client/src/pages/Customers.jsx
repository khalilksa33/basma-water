import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  api, useApi, useSubmit, sar, fmt, Loading, ErrorBox, Badge, levelTone, levelLabel, statusLabel, statusTone, telLink, waLink, todayRiyadh,
} from '../lib.jsx';
import { translate as t } from '../i18n.jsx';
import { CustomerCoupons, CustomerSubscriptions } from './Plans.jsx';
import { ProductImg } from '../art.jsx';

const STATUS_LABEL = { paid: 'مسدّد', none: '—', ok: 'ضمن المهلة', yellow: 'أكثر من أسبوع', orange: 'أسبوعان فأكثر', red: '30 يوم فأكثر' };
const TYPE_LABEL = { home: 'منزل', company: 'شركة' };

/** Customers section: one card per product (plus all customers); a card opens the Excel-style table */
export function CustomersList() {
  const [params] = useSearchParams();
  return params.get('product') ? <CustomerTable /> : <CustomerCards />;
}

function CardCounts({ c }) {
  return (
    <div className="pcard-counts">
      <span>🏠 {t('منزل')} {c.home}</span>
      <span>🏢 {t('شركة')} {c.company}</span>
      {(c.yellow || c.orange || c.red) ? (
        <span className="xl-dots">
          {c.yellow ? <i className="xl-dot xl-yellow" title={t('أكثر من أسبوع')}>{c.yellow}</i> : null}
          {c.orange ? <i className="xl-dot xl-orange" title={t('أسبوعان فأكثر')}>{c.orange}</i> : null}
          {c.red ? <i className="xl-dot xl-red" title={t('30 يوم فأكثر')}>{c.red}</i> : null}
        </span>
      ) : null}
    </div>
  );
}

function CustomerCards() {
  const [d, , error] = useApi('/customers/by-product');
  const [adding, setAdding] = useState(false);
  const nav = useNavigate();
  if (error) return <ErrorBox error={error} />;
  if (!d) return <Loading />;
  return (
    <div className="stack">
      <div className="actions">
        <button type="button" className="btn primary" onClick={() => setAdding(!adding)}>{t('+ عميل')}</button>
      </div>
      {adding && <CustomerForm onSaved={(c) => { setAdding(false); if (c?.id) nav(`/admin/customers/${c.id}`); }} />}
      <div className="pcards">
        {d.products.map((p, i) => (
          <Link key={p.id} to={`/admin/customers?product=${p.id}`} className={`pcard pcard-${i % 4}`}>
            <div className="pcard-head"><strong>{p.name}</strong><span className="muted small">{p.sku}</span></div>
            <div className="pcard-big">{t('{n} عميل', { n: p.customers })}</div>
            <CardCounts c={p} />
            <div className="pcard-foot">
              <span>{t('الكمية')}: {fmt(p.qty)}</span>
              <span>{t('المبيعات')}: {sar(p.billed)}</span>
              {p.debt > 0 && <span className="neg">{t('آجل')}: {sar(p.debt)}</span>}
            </div>
          </Link>
        ))}
        <Link to="/admin/customers?product=all" className="pcard pcard-all">
          <div className="pcard-head"><strong>{t('كل العملاء')}</strong></div>
          <div className="pcard-big">{t('{n} عميل', { n: d.all.customers })}</div>
          <CardCounts c={d.all} />
          <div className="pcard-foot">{d.all.debt > 0 && <span className="neg">{t('آجل')}: {sar(d.all.debt)}</span>}</div>
        </Link>
      </div>
      <p className="muted small">{t('ألوان الصفوف كما في ملف الإكسل: أصفر أكثر من 7 أيام، برتقالي 14 يومًا فأكثر، أحمر 30 يومًا فأكثر — للعملاء الذين عليهم مبالغ.')}</p>
    </div>
  );
}

function CustomerTable() {
  const [params, setParams] = useSearchParams();
  const product = params.get('product');
  const type = params.get('type') || '';
  const [q, setQ] = useState(params.get('q') || '');
  const qs = new URLSearchParams({ ...(product !== 'all' && { product }), ...(type && { type }), ...(params.get('q') && { q: params.get('q') }) });
  const [rows, reload, error] = useApi(`/customers?${qs}`);
  const [cards] = useApi('/customers/by-product');
  const [editing, setEditing] = useState(null);
  const nav = useNavigate();
  const isProduct = product !== 'all';
  const title = isProduct ? (cards?.products.find((p) => p.id === product)?.name || '…') : t('كل العملاء');
  const setP = (k, v) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); setParams(p); };
  const counts = rows ? { home: rows.filter((r) => r.type === 'home').length, company: rows.filter((r) => r.type === 'company').length } : null;
  return (
    <div className="stack">
      <div className="actions">
        <Link className="btn" to="/admin/customers">{t('← كل الأصناف')}</Link>
        <h2 style={{ margin: 0 }}>{title}</h2>
      </div>
      <div className="seg">
        {[['', t('الكل')], ['home', `🏠 ${t('منزل')}`], ['company', `🏢 ${t('شركة')}`]].map(([v, l]) => (
          <button key={v} type="button" className={type === v ? 'on' : ''} onClick={() => setP('type', v)}>{l}</button>
        ))}
      </div>
      <form className="actions" onSubmit={(e) => { e.preventDefault(); setP('q', q.trim()); }}>
        <input placeholder={t('بحث بالاسم أو الجوال أو الحي')} value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn">{t('بحث')}</button>
      </form>
      {editing && (
        <div className="stack" id="edit-customer">
          <div className="item-head"><h3>{t('تعديل العميل {code}', { code: editing.code })}</h3>
            <button type="button" className="link" onClick={() => setEditing(null)}>{t('إغلاق')}</button></div>
          <CustomerForm key={editing.id} initial={editing} onSaved={() => { setEditing(null); reload(); }} />
        </div>
      )}
      <ErrorBox error={error} />
      {!rows ? <Loading /> : (
        <>
          <p className="muted small">
            {t('{n} عميل', { n: rows.length })}
            {!type && counts ? ` · 🏠 ${counts.home} · 🏢 ${counts.company}` : ''}
          </p>
          <div className="scroll">
            <table className="xl-table">
              <thead>
                <tr>
                  <th>{t('كود العميل')}</th><th>{t('اسم العميل')}</th><th>{t('النوع')}</th><th>{t('رقم الجوال')}</th><th>{t('الموقع')}</th>
                  {isProduct && <><th>{t('الكمية')}</th><th>{t('مشتريات الصنف')}</th></>}
                  <th>{t('إجمالي المشتريات')}</th><th>{t('إجمالي المدفوع')}</th><th>{t('المتبقي (المديونية)')}</th>
                  <th>{t('آخر سحب')}</th><th>{t('أيام منذ آخر سحب')}</th><th>{t('حالة الآجل')}</th><th />
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id} className={`xl-row xl-${c.balance > 0 ? c.level : 'none'}`} onClick={() => nav(`/admin/customers/${c.id}`)}>
                    <td className="xl-in">{c.code}</td>
                    <td className="xl-in"><strong>{c.name}</strong>{c.sample && <span className="sample-tag">{t('تجريبي')}</span>}</td>
                    <td className="xl-in">{c.type === 'company' ? '🏢' : '🏠'} {t(TYPE_LABEL[c.type])}</td>
                    <td className="xl-in" dir="ltr">{c.phone || ''}</td>
                    <td className="xl-in">{c.district || ''}</td>
                    {isProduct && <><td>{fmt(c.product_qty)}</td><td>{sar(c.product_billed)}</td></>}
                    <td>{sar(c.billed)}</td>
                    <td>{sar(c.paid)}</td>
                    <td><strong>{sar(c.balance)}</strong></td>
                    <td>{c.last_order || ''}</td>
                    <td>{c.days_since ?? ''}</td>
                    <td>{t(STATUS_LABEL[c.status] || '—')}</td>
                    <td>
                      <button type="button" className="xl-edit" title={t('تعديل')} aria-label={t('تعديل')}
                        onClick={(e) => { e.stopPropagation(); setEditing(c); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>✏️ {t('تعديل')}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function CustomerForm({ initial, onSaved }) {
  const [drivers] = useApi('/drivers');
  const [f, setF] = useState(initial || { name: '', type: '', phone: '', district: '', address: '', map_url: '', notes: '', driver_id: '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const [submit, busy, error] = useSubmit(async (e) => {
    e.preventDefault();
    const saved = initial ? await api('PUT', `/customers/${initial.id}`, f) : await api('POST', '/customers', f);
    onSaved?.(saved);
  });
  return (
    <form className="card form" onSubmit={submit}>
      <label>{t('الاسم')}<input required value={f.name || ''} onChange={set('name')} /></label>
      <div className="seg">
        {[['home', `🏠 ${t('منزل')}`], ['company', `🏢 ${t('شركة')}`]].map(([v, l]) => (
          <button type="button" key={v} className={(f.type || (initial ? 'home' : '')) === v ? 'on' : ''} onClick={() => setF({ ...f, type: v })}>{l}</button>
        ))}
      </div>
      <label>{t('الجوال')}<input inputMode="tel" value={f.phone || ''} onChange={set('phone')} /></label>
      <label>{t('الحي')}<input value={f.district || ''} onChange={set('district')} /></label>
      <label>{t('العنوان')}<input value={f.address || ''} onChange={set('address')} /></label>
      <label>{t('رابط الموقع (قوقل ماب)')}<input dir="ltr" value={f.map_url || ''} onChange={set('map_url')} /></label>
      <label>{t('السائق المعتاد')}
        <select value={f.driver_id || ''} onChange={set('driver_id')}>
          <option value="">{t('— بدون —')}</option>
          {(drivers || []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <span className="muted small">{t('طلبات هذا العميل تذهب له تلقائيًا')}</span>
      </label>
      {initial && <label>{t('الفوارغ عند العميل')}<input type="number" value={f.empties_held ?? 0} onChange={set('empties_held')} /></label>}
      <label>{t('ملاحظات')}<textarea rows="2" value={f.notes || ''} onChange={set('notes')} /></label>
      <ErrorBox error={error} />
      <button className="btn primary" disabled={busy}>{t('حفظ')}</button>
    </form>
  );
}

function PaymentForm({ customer, onSaved }) {
  const [f, setF] = useState({ amount: customer.balance > 0 ? customer.balance : '', method: 'cash', reference: '', paid_on: todayRiyadh() });
  const [submit, busy, error] = useSubmit(async (e) => {
    e.preventDefault();
    await api('POST', '/payments', { ...f, customer_id: customer.id });
    onSaved?.();
  });
  return (
    <form className="card form" onSubmit={submit}>
      <h3>{t('تسجيل دفعة')}</h3>
      <div className="seg">
        {[['cash', t('كاش')], ['transfer', t('تحويل')]].map(([v, l]) => (
          <button type="button" key={v} className={f.method === v ? 'on' : ''} onClick={() => setF({ ...f, method: v })}>{l}</button>
        ))}
      </div>
      <label>{t('المبلغ')}<input type="number" step="0.01" min="0.01" required value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></label>
      {f.method === 'transfer' && <label>{t('رقم الحوالة / البنك')}<input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></label>}
      <label>{t('التاريخ')}<input type="date" value={f.paid_on} onChange={(e) => setF({ ...f, paid_on: e.target.value })} /></label>
      <ErrorBox error={error} />
      <button className="btn primary" disabled={busy}>{t('حفظ الدفعة')}</button>
    </form>
  );
}

function CustomerPrices({ c, onSaved }) {
  const [products] = useApi('/products');
  const [open, setOpen] = useState(false);
  const [vals, setVals] = useState(() => Object.fromEntries((c.prices || []).map((x) => [x.product_id, x.price])));
  const [save, busy, error] = useSubmit(async () => {
    await api('PUT', `/customers/${c.id}/prices`, { prices: Object.entries(vals).filter(([, v]) => v != null).map(([product_id, price]) => ({ product_id, price })) });
    setOpen(false); onSaved();
  });
  const list = (products || []).filter((p) => p.active || vals[p.id] != null);
  const n = (c.prices || []).length;
  return (
    <div className="card stack">
      <div className="item-head">
        <h3>{t('💲 أسعار خاصة')}</h3>
        <button className="btn" onClick={() => setOpen(!open)}>{open ? t('إغلاق') : n ? t('تعديل ({n})', { n }) : t('إضافة')}</button>
      </div>
      {!open && (n === 0 ? <p className="muted small">{t('يدفع الأسعار العادية. أضف سعرًا خاصًا لشركة أو مسجد أو عميل جملة.')}</p> : (
        <div className="chips">
          {c.prices.map((x) => { const p = (products || []).find((q) => q.id === x.product_id); return p && <span key={x.product_id} className="chip-l">{p.name}: <b>{sar(x.price)}</b> <s className="muted">{sar(p.unit_price)}</s></span>; })}
        </div>
      ))}
      {open && (
        <div className="stack">
          {list.map((p) => (
            <label key={p.id} className="price-row">
              <ProductImg p={p} className="thumb" />
              <span className="grow">{p.name}<span className="muted small"> · {t('العادي {v}', { v: sar(p.unit_price) })}</span></span>
              <input type="number" min="0" step="0.01" inputMode="decimal" placeholder={String(p.unit_price)} value={vals[p.id] ?? ''}
                onChange={(e) => setVals({ ...vals, [p.id]: e.target.value === '' ? undefined : e.target.value })} />
            </label>
          ))}
          <ErrorBox error={error} />
          <button className="btn primary" disabled={busy} onClick={() => save()}>{t('حفظ الأسعار')}</button>
        </div>
      )}
    </div>
  );
}

export function CustomerDetail() {
  const { id } = useParams();
  const [c, reload, error] = useApi(`/customers/${id}`);
  const [mode, setMode] = useState(null);
  const [delPay, , delErr] = useSubmit(async (pid) => {
    if (!window.confirm(t('حذف الدفعة؟'))) return;
    await api('DELETE', `/payments/${pid}`); reload();
  });
  const nav = useNavigate();
  const [repeat, busyRep, repErr] = useSubmit(async () => {
    const r = await api('POST', `/customers/${id}/repeat`, {});
    nav(`/admin/orders/${r.id}`);
  });
  if (error) return <ErrorBox error={error} />;
  if (!c) return <Loading />;
  const reminder = `السلام عليكم ${c.name}، نذكّركم بالمبلغ المستحق لمياه بسمة: ${c.balance} ريال. شاكرين لكم.`; // customers get Arabic
  const statement = [
    ...c.orders.filter((o) => o.status === 'delivered').map((o) => ({ key: `o${o.id}`, date: o.delivered_on, label: t('طلب {n}', { n: o.number }), debit: o.total, to: `/admin/orders/${o.id}` })),
    ...(c.coupon_entries || []).filter((e) => e.type === 'sale' && e.amount > 0).map((e) => ({ key: `c${e.id}`, date: e.date, label: t('دفتر كوبونات: {n}', { n: e.note || '' }), debit: e.amount })),
    ...c.payments.map((p) => ({ key: `p${p.id}`, date: p.paid_on, label: `${t('دفعة {m}', { m: p.method === 'cash' ? t('كاش') : t('تحويل') })}${p.reference ? ` (${p.reference})` : ''}`, credit: p.amount, pid: p.id })),
  ].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  let running = 0;
  return (
    <div className="stack">
      <div className="card">
        <div className="item-head"><h2>{c.name}{c.sample && <span className="sample-tag">{t('تجريبي')}</span>}</h2><span className="muted">{c.code} · {c.type === 'company' ? '🏢' : '🏠'} {t(TYPE_LABEL[c.type] || 'منزل')}</span></div>
        <p>{c.district || '—'} {c.address && `· ${c.address}`} · {c.phone || t('بدون جوال')}</p>
        {c.driver_name && <p className="small">🚚 {t('السائق المعتاد: {n}', { n: c.driver_name })}</p>}
        <div className="stats">
          <div className="stat"><div className="stat-label">{t('المسحوبات')}</div><div className="stat-value">{sar(c.billed)}</div></div>
          <div className="stat"><div className="stat-label">{t('المدفوع')}</div><div className="stat-value">{sar(c.paid)}</div></div>
          <div className="stat"><div className="stat-label">{t('المتبقي')}</div><div className={`stat-value ${c.balance > 0 ? 'neg' : ''}`}>{sar(c.balance)}</div></div>
          <div className="stat"><div className="stat-label">{t('فوارغ عنده')}</div><div className="stat-value">{c.empties_held}</div></div>
          <div className="stat"><div className="stat-label">{t('كوبونات متبقية')}</div><div className="stat-value pos">{c.coupons}</div></div>
        </div>
        {c.balance > 0 && <p><Badge tone={levelTone[c.level]}>{t('آخر سحب قبل {n} يوم · {level}', { n: c.days_since, level: levelLabel[c.level] })}</Badge></p>}
        <div className="actions">
          {c.phone && <a className="btn" href={telLink(c.phone)}>{t('📞 اتصال')}</a>}
          {c.phone && <a className="btn" href={waLink(c.phone, c.balance > 0 ? reminder : '')} target="_blank" rel="noreferrer">{c.balance > 0 ? t('تذكير واتساب') : t('واتساب')}</a>}
          {c.map_url && <a className="btn" href={c.map_url} target="_blank" rel="noreferrer">{t('📍 الموقع')}</a>}
        </div>
        <div className="actions">
          <Link className="btn primary" to={`/admin/orders/new?customer=${c.id}`}>{t('+ طلب')}</Link>
          {c.orders.length > 0 && <button className="btn" disabled={busyRep} onClick={() => repeat()}>{t('🔁 كرر آخر طلب')}</button>}
          <button className="btn" onClick={() => setMode(mode === 'pay' ? null : 'pay')}>{t('تسجيل دفعة')}</button>
          <button className="btn" onClick={() => setMode(mode === 'edit' ? null : 'edit')}>{t('تعديل')}</button>
        </div>
      </div>
      {mode === 'pay' && <PaymentForm customer={c} onSaved={() => { setMode(null); reload(); }} />}
      {mode === 'edit' && <CustomerForm initial={c} onSaved={() => { setMode(null); reload(); }} />}
      <ErrorBox error={repErr} />
      <CustomerPrices c={c} onSaved={reload} />
      <CustomerCoupons c={c} onChanged={reload} />
      <CustomerSubscriptions c={c} onChanged={reload} />
      <h3>{t('كشف الحساب')}</h3>
      <ErrorBox error={delErr} />
      {statement.length === 0 ? <p className="muted">{t('لا توجد حركات')}</p> : (
        <table className="tbl">
          <thead><tr><th>{t('التاريخ')}</th><th>{t('البيان')}</th><th>{t('مدين')}</th><th>{t('دائن')}</th><th>{t('الرصيد')}</th></tr></thead>
          <tbody>
            {statement.map((s) => {
              running += (s.debit || 0) - (s.credit || 0);
              return (
                <tr key={s.key}>
                  <td>{s.date}</td>
                  <td>{s.to ? <Link to={s.to}>{s.label}</Link> : s.label}{s.pid && <button className="link small" onClick={() => delPay(s.pid)}> {t('حذف')}</button>}</td>
                  <td>{s.debit ? sar(s.debit) : ''}</td><td>{s.credit ? sar(s.credit) : ''}</td><td>{sar(running)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <h3>{t('الطلبات')}</h3>
      <div className="list">
        {c.orders.map((o) => (
          <Link key={o.id} to={`/admin/orders/${o.id}`} className="item">
            <div>{o.number} <span className="muted small">{o.delivered_on || o.scheduled_for}</span></div>
            <div className="item-end"><strong>{sar(o.total)}</strong><Badge tone={statusTone[o.status]}>{statusLabel[o.status]}</Badge></div>
          </Link>
        ))}
      </div>
    </div>
  );
}

export function Debts() {
  const [rows, , error] = useApi('/customers?debt=1');
  if (error) return <ErrorBox error={error} />;
  if (!rows) return <Loading />;
  const total = rows.reduce((s, r) => s + r.balance, 0);
  return (
    <div className="stack">
      <div className="stats">
        <div className="stat"><div className="stat-label">{t('إجمالي الآجل')}</div><div className="stat-value neg">{sar(total)}</div></div>
        <div className="stat"><div className="stat-label">{t('عدد العملاء')}</div><div className="stat-value">{rows.length}</div></div>
      </div>
      <p className="muted small">{t('الأقدم سحبًا أولًا. أصفر أكثر من 7 أيام، برتقالي 14، أحمر 30.')}</p>
      <div className="list">
        {rows.map((c) => (
          <div key={c.id} className={`item lvl-${c.level}`}>
            <Link to={`/admin/customers/${c.id}`}>
              <strong>{c.name}</strong> <span className="muted small">{c.code} · {c.district}</span>
              <div className="small">{t('آخر سحب {d} ({n} يوم)', { d: c.last_order, n: c.days_since })}</div>
            </Link>
            <div className="item-end">
              <strong>{sar(c.balance)}</strong>
              {c.phone && (
                <a className="small" target="_blank" rel="noreferrer"
                  href={waLink(c.phone, `السلام عليكم ${c.name}، نذكّركم بالمبلغ المستحق لمياه بسمة: ${c.balance} ريال. شاكرين لكم.`)}>
                  {t('تذكير واتساب')}
                </a>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

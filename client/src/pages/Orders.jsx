import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  api, useApi, useSubmit, sar, Loading, ErrorBox, Badge, statusLabel, statusTone, sourceLabel, todayRiyadh, telLink, waLink, slotLabel, Stars,
} from '../lib.jsx';
import { OrderTags } from './Driver.jsx';
import { translate as t } from '../i18n.jsx';
import DeliverForm from './DeliverForm.jsx';

export function OrderRow({ o, to }) {
  return (
    <Link to={to} className="item">
      <div>
        <strong>{o.customer_name}</strong> <span className="muted small">{o.district}</span>
        <div className="muted small">{o.number} · {o.items?.map((i) => `${i.qty} ${i.name}`).join('، ')}</div>
        <OrderTags o={o} />
      </div>
      <div className="item-end">
        <strong>{sar(o.total)}</strong>
        <Badge tone={statusTone[o.status]}>{statusLabel[o.status]}{o.driver_name ? ` · ${o.driver_name}` : ''}</Badge>
        {o.rating && <Stars n={o.rating.stars} />}
      </div>
    </Link>
  );
}

export function OrdersList() {
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? 'open';
  const date = params.get('date') || '';
  const qs = new URLSearchParams({ ...(status && { status }), ...(date && { date }) }).toString();
  const [orders, , error] = useApi(`/orders?${qs}`);
  const setP = (k, v) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); if (k === 'status' && !v) p.set('status', ''); setParams(p); };
  return (
    <div className="stack">
      <div className="actions">
        <Link className="btn primary" to="/admin/orders/new">{t('+ طلب جديد')}</Link>
      </div>
      <div className="seg">
        {[['open', t('مفتوحة')], ['delivered', t('مُسلَّمة')], ['cancelled', t('ملغاة')], ['', t('الكل')]].map(([v, l]) => (
          <button key={v} className={status === v ? 'on' : ''} onClick={() => setP('status', v)}>{l}</button>
        ))}
      </div>
      <label className="inline"><span>{t('التاريخ')}</span><input type="date" value={date} onChange={(e) => setP('date', e.target.value)} /></label>
      <ErrorBox error={error} />
      {!orders ? <Loading /> : orders.length === 0 ? <p className="muted">{t('لا توجد طلبات')}</p> : (
        <div className="list">{orders.map((o) => <OrderRow key={o.id} o={o} to={`/admin/orders/${o.id}`} />)}</div>
      )}
    </div>
  );
}

export function CustomerPicker({ value, onChange }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  useEffect(() => {
    if (q.trim().length < 2) { setResults([]); return undefined; }
    const t = setTimeout(() => api('GET', `/customers?q=${encodeURIComponent(q.trim())}`).then(setResults).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [q]);
  if (value) {
    return (
      <div className="picked">
        <div><strong>{value.name}</strong> <span className="muted small">{value.code} · {value.phone || t('بدون جوال')} · {value.district}</span></div>
        {value.balance > 0 && <Badge tone="red">{t('عليه {v}', { v: sar(value.balance) })}</Badge>}
        <button type="button" className="link" onClick={() => onChange(null)}>{t('تغيير')}</button>
      </div>
    );
  }
  return (
    <div>
      <input placeholder={t('ابحث بالجوال أو الاسم أو الحي')} value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      {results.length > 0 && (
        <div className="list dropdown">
          {results.slice(0, 8).map((c) => (
            <button type="button" key={c.id} className="item" onClick={() => onChange(c)}>
              <div><strong>{c.name}</strong> <span className="muted small">{c.code} · {c.phone} · {c.district}</span></div>
              {c.balance > 0 && <span className="small neg">{sar(c.balance)}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function NewOrder() {
  const nav = useNavigate();
  const [products] = useApi('/products');
  const [drivers] = useApi('/drivers');
  const [customer, setCustomer] = useState(null);
  const [isNew, setIsNew] = useState(false);
  const [nc, setNc] = useState({ name: '', phone: '', district: '', address: '' });
  const [lines, setLines] = useState({});
  const [f, setF] = useState({ source: 'phone', driver_id: '', scheduled_for: todayRiyadh(), slot: '', notes: '' });
  const active = products?.filter((p) => p.active) || [];
  const total = active.reduce((s, p) => s + (Number(lines[p.id]) || 0) * Number(p.unit_price), 0);

  const [submit, busy, error] = useSubmit(async (e) => {
    e.preventDefault();
    const items = Object.entries(lines).filter(([, q]) => Number(q) > 0).map(([product_id, qty]) => ({ product_id, qty: Number(qty) }));
    const r = await api('POST', '/orders', {
      ...(isNew ? { new_customer: nc } : { customer_id: customer?.id }), items, ...f, driver_id: f.driver_id || null,
    });
    nav(`/admin/orders/${r.id}`);
  });

  return (
    <form className="stack" onSubmit={submit}>
      <h2>{t('طلب جديد')}</h2>
      <div className="card form">
        <div className="seg">
          <button type="button" className={!isNew ? 'on' : ''} onClick={() => setIsNew(false)}>{t('عميل حالي')}</button>
          <button type="button" className={isNew ? 'on' : ''} onClick={() => setIsNew(true)}>{t('عميل جديد')}</button>
        </div>
        {isNew ? (
          <>
            <label>{t('الاسم')}<input required value={nc.name} onChange={(e) => setNc({ ...nc, name: e.target.value })} /></label>
            <label>{t('الجوال')}<input inputMode="tel" value={nc.phone} onChange={(e) => setNc({ ...nc, phone: e.target.value })} /></label>
            <label>{t('الحي')}<input value={nc.district} onChange={(e) => setNc({ ...nc, district: e.target.value })} /></label>
            <label>{t('العنوان')}<input value={nc.address} onChange={(e) => setNc({ ...nc, address: e.target.value })} /></label>
          </>
        ) : <CustomerPicker value={customer} onChange={setCustomer} />}
      </div>
      <div className="card form">
        {active.map((p) => (
          <label key={p.id} className="inline">
            <span>{p.name} <span className="muted small">{sar(p.unit_price)}</span></span>
            <input type="number" min="0" placeholder="0" value={lines[p.id] || ''} onChange={(e) => setLines({ ...lines, [p.id]: e.target.value })} />
          </label>
        ))}
        <p className="total">{t('الإجمالي: {v}', { v: sar(total) })}</p>
      </div>
      <div className="card form">
        <label>{t('مصدر الطلب')}
          <select value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })}>
            {['phone', 'whatsapp', 'walkin', 'web'].map((s) => <option key={s} value={s}>{sourceLabel[s]}</option>)}
          </select>
        </label>
        <label>{t('السائق')}
          <select value={f.driver_id} onChange={(e) => setF({ ...f, driver_id: e.target.value })}>
            <option value="">{t('— لاحقًا —')}</option>
            {drivers?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
        <div className="row2">
          <label>{t('موعد التوصيل')}<input type="date" value={f.scheduled_for} onChange={(e) => setF({ ...f, scheduled_for: e.target.value })} /></label>
          <label>{t('الوقت')}
            <select value={f.slot} onChange={(e) => setF({ ...f, slot: e.target.value })}>
              <option value="">{t('— بدون —')}</option>
              {['asap', 'morning', 'afternoon', 'evening'].map((k) => <option key={k} value={k}>{slotLabel[k]}</option>)}
            </select>
          </label>
        </div>
        <label>{t('ملاحظات')}<textarea rows="2" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></label>
      </div>
      <ErrorBox error={error} />
      <button className="btn primary" disabled={busy || (!isNew && !customer) || total <= 0}>{t('حفظ الطلب')}</button>
    </form>
  );
}

export function OrderDetail() {
  const { id } = useParams();
  const [o, reload, error] = useApi(`/orders/${id}`);
  const [drivers] = useApi('/drivers');
  const [assign, , assignErr] = useSubmit(async (driver_id) => { await api('PUT', `/orders/${id}`, { driver_id: driver_id || null }); reload(); });
  const [cancel, cancelling, cancelErr] = useSubmit(async () => {
    if (!window.confirm(t('إلغاء الطلب؟'))) return;
    await api('POST', `/orders/${id}/cancel`); reload();
  });
  if (error) return <ErrorBox error={error} />;
  if (!o) return <Loading />;
  const open = o.status === 'new' || o.status === 'assigned';
  return (
    <div className="stack">
      <div className="card">
        <div className="item-head">
          <h2>{o.number}</h2>
          <Badge tone={statusTone[o.status]}>{statusLabel[o.status]}</Badge>
        </div>
        <p><Link to={`/admin/customers/${o.customer_id}`}><strong>{o.customer_name}</strong></Link> · {o.district} {o.address && `· ${o.address}`}</p>
        <div className="actions">
          {o.customer_phone && <a className="btn" href={telLink(o.customer_phone)}>{t('📞 اتصال')}</a>}
          {o.customer_phone && <a className="btn" href={waLink(o.customer_phone)} target="_blank" rel="noreferrer">{t('واتساب')}</a>}
          {o.map_url && <a className="btn" href={o.map_url} target="_blank" rel="noreferrer">{t('📍 الموقع')}</a>}
        </div>
        <table className="tbl">
          <tbody>
            {o.items.map((i) => <tr key={i.id}><td>{i.name}{i.coupon_qty > 0 && <div className="muted small">{t('🎟️ {n} بالكوبونات', { n: i.coupon_qty })}</div>}</td><td>{i.qty} × {sar(i.unit_price)}</td><td>{sar(i.line_total)}</td></tr>)}
            <tr className="sum"><td>{t('الإجمالي')}</td><td /><td>{sar(o.total)}</td></tr>
          </tbody>
        </table>
        <p className="muted small">
          {t('المصدر: {v}', { v: sourceLabel[o.source] })} · {t('الموعد: {v}', { v: o.scheduled_for || '—' })}
          {o.delivered_on && ` · ${t('سُلِّم: {v}', { v: o.delivered_on })}`} · {t('فوارغ مستلمة: {n}', { n: o.empties_collected })} · {t('فوارغ عند العميل: {n}', { n: o.empties_held })}
        </p>
        <OrderTags o={o} />
        {o.deliver_to?.map_url && <p><a href={o.deliver_to.map_url} target="_blank" rel="noreferrer">📍 {t('موقع المسجد')}</a></p>}
        {o.rating && <p><Stars n={o.rating.stars} /> {o.rating.comment && <span className="muted">«{o.rating.comment}»</span>}</p>}
        {o.bundle_request && <p>🎁 {t('طلب العميل العرض: {n} ({v})', { n: o.bundle_request.name, v: sar(o.bundle_request.price) })}</p>}
        {o.source === 'subscription' && <p>🔁 {t('طلب من اشتراك دوري')}</p>}
        {o.notes && <p>📝 {o.notes}</p>}
        {o.payments.length > 0 && <p>{t('المدفوع: {v}', { v: o.payments.map((p) => `${sar(p.amount)} ${p.method === 'cash' ? t('كاش') : t('تحويل')}`).join('، ') })}</p>}
        {o.customer_balance > 0 && <p className="neg">{t('رصيد العميل المستحق: {v}', { v: sar(o.customer_balance) })}</p>}
      </div>
      {open && (
        <div className="card form">
          <label>{t('السائق')}
            <select value={o.driver_id || ''} onChange={(e) => assign(e.target.value)}>
              <option value="">{t('— بدون —')}</option>
              {drivers?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </label>
          <ErrorBox error={assignErr} />
        </div>
      )}
      {open && <DeliverForm order={o} onDone={reload} allowDate />}
      {o.status !== 'cancelled' && (
        <>
          <ErrorBox error={cancelErr} />
          <button className="btn danger" disabled={cancelling} onClick={() => cancel()}>{t('إلغاء الطلب')}</button>
        </>
      )}
    </div>
  );
}

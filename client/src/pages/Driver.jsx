import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, useApi, useSubmit, sar, Loading, ErrorBox, telLink, waLink, todayRiyadh, slotLabel, payLabel } from '../lib.jsx';
import { translate as t } from '../i18n.jsx';
import DeliverForm from './DeliverForm.jsx';
import { MyVan } from './Quick.jsx';

const SLOT_ORDER = { asap: 0, morning: 1, afternoon: 2, evening: 3 };
const byTime = (a, b) => (a.scheduled_for || '').localeCompare(b.scheduled_for || '')
  || (SLOT_ORDER[a.slot] ?? 4) - (SLOT_ORDER[b.slot] ?? 4) || a.number.localeCompare(b.number);

/** delivery time, mosque and payment, as small tags */
export function OrderTags({ o }) {
  const today = todayRiyadh();
  return (
    <div className="tags">
      {o.scheduled_for && o.scheduled_for !== today && <span className="tag">📅 {o.scheduled_for}</span>}
      {o.slot && <span className={`tag ${o.slot === 'asap' ? 'hot' : ''}`}>{o.slot === 'asap' ? '⚡ ' : '🕒 '}{slotLabel[o.slot]}</span>}
      {o.deliver_to && <span className="tag mosque">🕌 {o.deliver_to.name}{o.deliver_to.district ? ` · ${o.deliver_to.district}` : ''}</span>}
      {o.pay_with && <span className="tag">{o.pay_with === 'cash' ? '💵' : '🏦'} {payLabel[o.pay_with]}</span>}
      {o.departed_at && o.status === 'assigned' && <span className="tag go">🚚 {t('في الطريق')}</span>}
    </div>
  );
}

function OnMyWay({ o, onDone }) {
  const [go, busy, error] = useSubmit(async () => {
    await api('POST', `/orders/${o.id}/depart`);
    onDone();
  });
  if (o.departed_at) {
    const msg = t('السلام عليكم، مندوب مياه بسمة في الطريق إليك بطلبك {n}', { n: o.number });
    return o.customer_phone ? <a className="btn" href={waLink(o.customer_phone, msg)} target="_blank" rel="noreferrer">{t('أبلغ العميل')}</a> : null;
  }
  return <>
    <button className="btn" disabled={busy} onClick={() => go()}>🚚 {t('في الطريق')}</button>
    <ErrorBox error={error} />
  </>;
}

export function DriverHome() {
  const [orders, reload, error] = useApi('/orders?status=open');
  const [done] = useApi(`/orders?status=delivered&date=${todayRiyadh()}`);
  if (error) return <ErrorBox error={error} />;
  if (!orders) return <Loading />;
  return (
    <div className="stack">
      <div className="item-head"><h2>{t('توصيلات اليوم ({n})', { n: orders.length })}</h2><button className="btn" onClick={reload}>{t('تحديث')}</button></div>
      <div className="actions"><Link className="btn" to="/driver/quick">⚡ {t('بيع سريع')}</Link></div>
      {orders.length === 0 && <p className="muted">{t('لا توجد توصيلات مسندة لك الآن')}</p>}
      {[...orders].sort(byTime).map((o) => (
        <div key={o.id} className={`card ${o.slot === 'asap' ? 'urgent' : ''}`}>
          <Link to={`/driver/orders/${o.id}`} className="block">
            <div className="item-head"><strong>{o.customer_name}</strong><strong>{sar(o.total)}</strong></div>
            <OrderTags o={o} />
            <div>{o.deliver_to ? `🕌 ${o.deliver_to.name} · ${o.deliver_to.district || ''}` : <>{o.district} {o.address && `· ${o.address}`}</>}</div>
            <div className="muted small">{o.items.map((i) => `${i.qty} ${i.name}`).join('، ')} {o.notes && `· 📝 ${o.notes}`}</div>
          </Link>
          <div className="actions">
            {o.customer_phone && <a className="btn" href={telLink(o.customer_phone)}>📞</a>}
            {o.customer_phone && <a className="btn" href={waLink(o.customer_phone)} target="_blank" rel="noreferrer">{t('واتساب')}</a>}
            {(o.deliver_to?.map_url || o.map_url) && <a className="btn" href={o.deliver_to?.map_url || o.map_url} target="_blank" rel="noreferrer">{t('📍 خريطة')}</a>}
            <OnMyWay o={o} onDone={reload} />
            <Link className="btn primary" to={`/driver/orders/${o.id}`}>{t('تسليم')}</Link>
          </div>
        </div>
      ))}
      <MyVan />
      {done?.length > 0 && <p className="muted small">{t('سلّمت اليوم {n} طلب بقيمة {v}', { n: done.length, v: sar(done.reduce((s, o) => s + Number(o.total), 0)) })}</p>}
    </div>
  );
}

export function DriverDelivery() {
  const { id } = useParams();
  const nav = useNavigate();
  const [o, , error] = useApi(`/orders/${id}`);
  if (error) return <ErrorBox error={error} />;
  if (!o) return <Loading />;
  return (
    <div className="stack">
      <div className="card">
        <h2>{o.customer_name}</h2>
        <OrderTags o={o} />
        <p>{o.deliver_to ? `🕌 ${o.deliver_to.name} · ${o.deliver_to.district || ''}` : <>{o.district} {o.address && `· ${o.address}`}</>}</p>
        {o.deliver_to && <p className="muted small">{t('صدقة من {n}', { n: o.customer_name })}</p>}
        <p className="muted small">{o.number} · {t('فوارغ عند العميل: {n}', { n: o.empties_held })}{o.customer_balance > 0 && ` · ${t('عليه سابقًا: {v}', { v: sar(o.customer_balance) })}`}</p>
        {o.notes && <p>📝 {o.notes}</p>}
        <div className="actions">
          {o.customer_phone && <a className="btn" href={telLink(o.customer_phone)}>{t('📞 اتصال')}</a>}
          {(o.deliver_to?.map_url || o.map_url) && <a className="btn" href={o.deliver_to?.map_url || o.map_url} target="_blank" rel="noreferrer">{t('📍 خريطة')}</a>}
        </div>
      </div>
      {o.status === 'delivered' ? <p className="alert ok">{t('تم التسليم ✅')}</p> : <DeliverForm order={o} onDone={() => nav('/driver')} />}
    </div>
  );
}

export function DriverCash() {
  const [rows, , error] = useApi('/cash');
  if (error) return <ErrorBox error={error} />;
  if (!rows) return <Loading />;
  const total = rows.reduce((s, r) => s + Number(r.amount), 0);
  return (
    <div className="stack">
      <div className="stat"><div className="stat-label">{t('كاش معك لم يُسلَّم للمكتب')}</div><div className="stat-value">{sar(total)}</div></div>
      <div className="list">
        {rows.map((r) => <div key={r.id} className="item"><div>{r.customer_name} <span className="muted small">{r.paid_on}</span></div><strong>{sar(r.amount)}</strong></div>)}
      </div>
    </div>
  );
}

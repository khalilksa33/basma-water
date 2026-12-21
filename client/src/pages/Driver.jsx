import { Link, useNavigate, useParams } from 'react-router-dom';
import { useApi, sar, Loading, ErrorBox, telLink, waLink, todayRiyadh } from '../lib.jsx';
import { translate as t } from '../i18n.jsx';
import DeliverForm from './DeliverForm.jsx';

export function DriverHome() {
  const [orders, reload, error] = useApi('/orders?status=open');
  const [done] = useApi(`/orders?status=delivered&date=${todayRiyadh()}`);
  if (error) return <ErrorBox error={error} />;
  if (!orders) return <Loading />;
  return (
    <div className="stack">
      <div className="item-head"><h2>{t('توصيلات اليوم ({n})', { n: orders.length })}</h2><button className="btn" onClick={reload}>{t('تحديث')}</button></div>
      {orders.length === 0 && <p className="muted">{t('لا توجد توصيلات مسندة لك الآن')}</p>}
      {orders.map((o) => (
        <div key={o.id} className="card">
          <Link to={`/driver/orders/${o.id}`} className="block">
            <div className="item-head"><strong>{o.customer_name}</strong><strong>{sar(o.total)}</strong></div>
            <div>{o.district} {o.address && `· ${o.address}`}</div>
            <div className="muted small">{o.items.map((i) => `${i.qty} ${i.name}`).join('، ')} {o.notes && `· 📝 ${o.notes}`}</div>
          </Link>
          <div className="actions">
            {o.customer_phone && <a className="btn" href={telLink(o.customer_phone)}>📞</a>}
            {o.customer_phone && <a className="btn" href={waLink(o.customer_phone)} target="_blank" rel="noreferrer">{t('واتساب')}</a>}
            {o.map_url && <a className="btn" href={o.map_url} target="_blank" rel="noreferrer">{t('📍 خريطة')}</a>}
            <Link className="btn primary" to={`/driver/orders/${o.id}`}>{t('تسليم')}</Link>
          </div>
        </div>
      ))}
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
        <p>{o.district} {o.address && `· ${o.address}`}</p>
        <p className="muted small">{o.number} · {t('فوارغ عند العميل: {n}', { n: o.empties_held })}{o.customer_balance > 0 && ` · ${t('عليه سابقًا: {v}', { v: sar(o.customer_balance) })}`}</p>
        {o.notes && <p>📝 {o.notes}</p>}
        <div className="actions">
          {o.customer_phone && <a className="btn" href={telLink(o.customer_phone)}>{t('📞 اتصال')}</a>}
          {o.map_url && <a className="btn" href={o.map_url} target="_blank" rel="noreferrer">{t('📍 خريطة')}</a>}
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

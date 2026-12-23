import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, useApi, useSubmit, sar, fmt, Loading, ErrorBox, Badge, todayRiyadh, telLink, Stars } from '../lib.jsx';
import { translate as t } from '../i18n.jsx';
import { Icons } from '../art.jsx';

const Stat = ({ label, value, tone = '' }) => (
  <div className="stat"><div className="stat-label">{label}</div><div className={`stat-value ${tone}`}>{value}</div></div>
);

function MonthPick({ month, setMonth }) {
  return <label className="inline"><span>{t('الشهر')}</span><input type="month" value={month} max={todayRiyadh().slice(0, 7)} onChange={(e) => setMonth(e.target.value || todayRiyadh().slice(0, 7))} /></label>;
}

const initials = (n) => (n || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('');

/** Admin: all drivers with this month's figures */
export function DriversList() {
  const [month, setMonth] = useState(todayRiyadh().slice(0, 7));
  const [r, , error] = useApi(`/drivers/summary?month=${month}`);
  if (error) return <ErrorBox error={error} />;
  const rows = r?.drivers || [];
  const total = (k) => rows.reduce((a, d) => a + d[k], 0);
  return (
    <div className="stack">
      <MonthPick month={month} setMonth={setMonth} />
      {!r ? <Loading /> : (
        <>
          <div className="stats">
            <Stat label={t('طلبات مسلّمة')} value={fmt(total('orders'))} />
            <Stat label={t('المبيعات')} value={sar(total('sales'))} />
            <Stat label={t('المحصّل كاش')} value={sar(total('cash'))} />
            <Stat label={t('كاش لم يُسلَّم')} value={sar(total('cash_held'))} tone={total('cash_held') ? 'neg' : ''} />
          </div>
          {rows.length === 0 ? <p className="muted">{t('لا يوجد سائقون — أضفهم من صفحة المستخدمين.')}</p> : (
            <div className="dcards">
              {rows.map((d) => (
                <Link key={d.id} to={`/admin/drivers/${d.id}`} className={`dcard ${d.active ? '' : 'off'}`}>
                  <div className="dhead">
                    <span className="avatar">{initials(d.name)}</span>
                    <div><strong>{d.name}</strong><div className="muted small">{d.phone}{d.vehicle ? ` · ${d.vehicle}` : ''}</div></div>
                    {!d.active && <Badge>{t('موقوف')}</Badge>}
                  </div>
                  <div className="dgrid">
                    <div><span>{t('طلبات')}</span><b>{fmt(d.orders)}</b></div>
                    <div><span>{t('وحدات')}</span><b>{fmt(d.units)}</b></div>
                    <div><span>{t('المبيعات')}</span><b>{sar(d.sales)}</b></div>
                    <div><span>{t('كاش معه')}</span><b className={d.cash_held ? 'neg' : ''}>{sar(d.cash_held)}</b></div>
                    <div><span>{t('التقييم')}</span><b>{d.rating ? `⭐ ${d.rating} (${d.ratings})` : '—'}</b></div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function ProfileForm({ d, onDone }) {
  const [f, setF] = useState({ name: d.name, phone: d.phone, vehicle: d.vehicle || '', area: d.area || '', joined_on: d.joined_on || '', notes: d.notes || '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const [submit, busy, error] = useSubmit(async (e) => { e.preventDefault(); await api('PUT', `/users/${d.id}`, f); onDone(); });
  return (
    <form className="card form" onSubmit={submit}>
      <h3>{t('تعديل الملف')}</h3>
      <div className="row2">
        <label>{t('الاسم')}<input required value={f.name} onChange={set('name')} /></label>
        <label>{t('الجوال (اسم الدخول)')}<input required inputMode="tel" value={f.phone} onChange={set('phone')} /></label>
      </div>
      <div className="row2">
        <label>{t('المركبة')}<input value={f.vehicle} onChange={set('vehicle')} placeholder={t('مثال: هايلكس — أ ب ج 1234')} /></label>
        <label>{t('تاريخ الالتحاق')}<input type="date" value={f.joined_on} onChange={set('joined_on')} /></label>
      </div>
      <label>{t('منطقة التوصيل')}<input value={f.area} onChange={set('area')} placeholder={t('الأحياء التي يغطيها')} /></label>
      <label>{t('ملاحظات')}<textarea rows="2" value={f.notes} onChange={set('notes')} /></label>
      <ErrorBox error={error} />
      <div className="actions"><button className="btn primary" disabled={busy}>{t('حفظ')}</button><button type="button" className="btn" onClick={onDone}>{t('إلغاء')}</button></div>
    </form>
  );
}

/** Admin (/admin/drivers/:id) or the driver themself (/driver/profile) */
export function DriverProfile({ self = false }) {
  const { id } = useParams();
  const who = self ? 'me' : id;
  const [month, setMonth] = useState(todayRiyadh().slice(0, 7));
  const [p, reload, error] = useApi(`/drivers/${who}/profile?month=${month}`);
  const [editing, setEditing] = useState(false);
  if (error) return <ErrorBox error={error} />;
  if (!p) return <Loading />;
  const { driver: d, totals: x } = p;
  const orderLink = (o) => (self ? `/driver/orders/${o.id}` : `/admin/orders/${o.id}`);
  const maxSales = Math.max(1, ...p.days.map((r) => r.sales));
  return (
    <div className="stack">
      <div className="card profile-head">
        <span className="avatar big">{initials(d.name)}</span>
        <div className="grow">
          <h2>{d.name} {!d.active && <Badge>{t('موقوف')}</Badge>}</h2>
          <div className="muted small profile-meta">
            <span><Icons.phone /> <a href={telLink(d.phone)}>{d.phone}</a></span>
            {d.vehicle && <span><Icons.truck /> {d.vehicle}</span>}
            {d.area && <span><Icons.pin /> {d.area}</span>}
            {d.joined_on && <span>{t('منذ {d}', { d: d.joined_on })}</span>}
          </div>
          {d.notes && <p className="small">{d.notes}</p>}
        </div>
        {!self && <button className="btn" onClick={() => setEditing(!editing)}>{t('تعديل')}</button>}
      </div>
      {editing && <ProfileForm d={d} onDone={() => { setEditing(false); reload(); }} />}

      <MonthPick month={month} setMonth={setMonth} />
      <div className="stats">
        <Stat label={t('طلبات مسلّمة')} value={fmt(x.orders)} />
        <Stat label={t('المبيعات')} value={sar(x.sales)} />
        <Stat label={t('المحصّل')} value={sar(x.collected)} />
        <Stat label={t('آجل على العملاء')} value={sar(x.credit)} tone={x.credit ? 'neg' : ''} />
        <Stat label={t('كاش')} value={sar(x.cash)} />
        <Stat label={t('تحويل')} value={sar(x.transfer)} />
        <Stat label={t('جوالين')} value={fmt(x.gallons)} />
        <Stat label={t('فوارغ مستلمة')} value={fmt(x.empties)} />
        <Stat label={t('عملاء خدمهم')} value={fmt(x.customers)} />
        <Stat label={t('أيام عمل')} value={fmt(x.days_worked)} />
        <Stat label={t('كوبونات مستخدمة')} value={fmt(x.coupons_used)} />
        <Stat label={t('كاش لم يُسلَّم (الكل)')} value={sar(x.cash_held)} tone={x.cash_held ? 'neg' : ''} />
        <Stat label={t('تقييم العملاء')} value={x.rating ? `⭐ ${x.rating} (${x.ratings})` : '—'} />
      </div>
      <p className="muted small">{t('منذ البداية: {n} طلب · {v}', { n: fmt(p.lifetime.orders), v: sar(p.lifetime.sales) })}</p>

      {p.products.length > 0 && (
        <>
          <h3>{t('الأصناف هذا الشهر')}</h3>
          <table className="tbl">
            <thead><tr><th>{t('الصنف')}</th><th>{t('الكمية')}</th><th>{t('القيمة')}</th></tr></thead>
            <tbody>{p.products.map((r) => <tr key={r.name}><td>{r.name}</td><td>{fmt(r.qty)}</td><td>{sar(r.value)}</td></tr>)}</tbody>
          </table>
        </>
      )}

      {p.reviews?.length > 0 && (
        <>
          <h3>{t('آراء العملاء')}</h3>
          <div className="list">
            {p.reviews.map((r) => (
              <div key={r.number} className="item">
                <div><Stars n={r.stars} /> {r.comment && <span>«{r.comment}»</span>}</div>
                <div className="item-end"><span className="muted small">{r.customer_name} · {r.number}</span><span className="muted small">{r.date}</span></div>
              </div>
            ))}
          </div>
        </>
      )}

      <h3>{t('يومًا بيوم')}</h3>
      {p.days.length === 0 ? <p className="muted">{t('لا توجد توصيلات في هذا الشهر')}</p> : (
        <div className="scroll">
          <table className="tbl">
            <thead><tr><th>{t('اليوم')}</th><th>{t('طلبات')}</th><th>{t('وحدات')}</th><th>{t('المبيعات')}</th><th>{t('كاش')}</th><th>{t('تحويل')}</th><th /></tr></thead>
            <tbody>
              {p.days.map((r) => (
                <tr key={r.date}>
                  <td>{r.date}</td><td>{r.orders}</td><td>{r.units}</td><td>{sar(r.sales)}</td><td>{sar(r.cash)}</td><td>{sar(r.transfer)}</td>
                  <td className="barcell"><span className="bar" style={{ width: `${Math.round((r.sales / maxSales) * 100)}%` }} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {p.orders.length > 0 && (
        <>
          <h3>{t('التوصيلات')}</h3>
          <div className="list">
            {p.orders.map((o) => (
              <Link key={o.id} to={orderLink(o)} className="item">
                <div><strong>{o.customer_name || '—'}</strong> <span className="muted small">{o.number} · {o.district || ''}</span></div>
                <div className="item-end"><span>{sar(o.total)} {o.stars && <Stars n={o.stars} />}</span><span className="muted small">{o.delivered_on} · {t('{n} وحدة', { n: o.units })}</span></div>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// Quick sale (create + deliver in one go) and van loading — for many products, drivers and customers.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useApi, useSubmit, sar, Loading, ErrorBox, todayRiyadh, useAuth } from '../lib.jsx';
import { translate as t } from '../i18n.jsx';
import { ProductTiles } from '../tiles.jsx';

export function QuickSale() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [products] = useApi(isAdmin ? '/products' : '/public/catalog');
  const [drivers] = useApi(isAdmin ? '/drivers' : null);
  const list = (Array.isArray(products) ? products : products?.products || []).filter((p) => p.active !== false);
  const [c, setC] = useState({ phone: '', name: '', district: '' });
  const [found, setFound] = useState(null);
  const [lines, setLines] = useState({});
  const [method, setMethod] = useState('cash');
  const [amount, setAmount] = useState('');
  const [useCoupons, setUseCoupons] = useState(true);
  const [driverId, setDriverId] = useState('');
  const [done, setDone] = useState(null);

  useEffect(() => {
    const p = c.phone.replace(/\D/g, '');
    if (p.length < 10) { setFound(null); return undefined; }
    const h = setTimeout(() => api('GET', `/customers/lookup?phone=${p}`).then(setFound).catch(() => setFound(null)), 300);
    return () => clearTimeout(h);
  }, [c.phone]);

  const items = Object.entries(lines).filter(([, q]) => q > 0).map(([product_id, qty]) => ({ product_id, qty }));
  const total = list.reduce((s, p) => s + (lines[p.id] || 0) * p.unit_price, 0);
  const [submit, busy, error] = useSubmit(async (e) => {
    e.preventDefault();
    if (!items.length) throw new Error('أضف صنفًا واحدًا على الأقل');
    const r = await api('POST', '/orders/quick', {
      ...(found ? { customer_id: found.id } : { new_customer: c }),
      items, use_coupons: useCoupons, driver_id: driverId || null,
      payment: { method, amount: amount === '' ? null : Number(amount) },
    });
    setDone({ ...r, name: found?.name || c.name || c.phone });
  });
  const reset = () => { setDone(null); setLines({}); setC({ phone: '', name: '', district: '' }); setFound(null); setAmount(''); };

  if (done) {
    return (
      <div className="card center stack">
        <div className="big-ok">✓</div>
        <h2>{t('تم البيع والتسليم')}</h2>
        <p>{done.name} · <b>{sar(done.due ?? done.total)}</b></p>
        {done.coupons_used > 0 && <p className="small pos">{t('{n} جالون تُخصم من الكوبونات', { n: done.coupons_used })}</p>}
        <div className="actions center-row">
          <button className="btn primary" onClick={reset}>{t('بيع جديد')}</button>
          {isAdmin && <Link className="btn" to={`/admin/orders/${done.id}`}>{t('عرض الطلب')}</Link>}
        </div>
      </div>
    );
  }
  return (
    <form className="stack" onSubmit={submit}>
      <h2>⚡ {t('بيع سريع')}</h2>
      <p className="muted small">{t('للبيع المباشر: يُنشأ الطلب ويُسلَّم في خطوة واحدة.')}</p>
      <div className="card form">
        <label>{t('جوال العميل')}<input inputMode="tel" placeholder="05XXXXXXXX" value={c.phone} onChange={(e) => setC({ ...c, phone: e.target.value })} /></label>
        {found ? (
          <p className="found">✓ {found.name} <span className="muted small">{found.code} · {found.district || ''}{found.coupons ? ` · 🎟️ ${found.coupons}` : ''}</span></p>
        ) : (
          <div className="row2">
            <label>{t('الاسم')}<input value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} placeholder={t('اختياري إذا أدخلت الجوال')} /></label>
            <label>{t('الحي')}<input value={c.district} onChange={(e) => setC({ ...c, district: e.target.value })} /></label>
          </div>
        )}
      </div>
      {!products ? <Loading /> : <ProductTiles products={list} lines={lines} setLines={setLines} />}
      <div className="card form">
        <p className="total">{t('الإجمالي: {v}', { v: sar(total) })}</p>
        <p className="muted small">{t('الأسعار الخاصة للعميل والكوبونات تُطبّق تلقائيًا.')}</p>
        {found?.coupons > 0 && <label className="check"><input type="checkbox" checked={useCoupons} onChange={(e) => setUseCoupons(e.target.checked)} /> 🎟️ {t('اخصم من كوبونات العميل ({n} متاح)', { n: found.coupons })}</label>}
        <div className="seg">
          {[['cash', t('كاش')], ['transfer', t('تحويل')], ['credit', t('آجل')]].map(([v, l]) => (
            <button type="button" key={v} className={method === v ? 'on' : ''} onClick={() => setMethod(v)}>{l}</button>
          ))}
        </div>
        {method !== 'credit' && <label>{t('المبلغ المستلم')}<input type="number" min="0" step="0.01" inputMode="decimal" placeholder={t('الكامل')} value={amount} onChange={(e) => setAmount(e.target.value)} /></label>}
        {isAdmin && (
          <label>{t('السائق')}
            <select value={driverId} onChange={(e) => setDriverId(e.target.value)}>
              <option value="">{t('— المكتب —')}</option>
              {(drivers || []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </label>
        )}
        <ErrorBox error={error} />
        <button className="btn primary big" disabled={busy || !items.length || (!found && !c.phone && !c.name)}>{t('تم البيع والتسليم ✓')}</button>
      </div>
    </form>
  );
}

function VanRows({ sheet, editable, vals, setVals }) {
  const rows = editable ? sheet.rows : sheet.rows.filter((r) => r.loaded || r.delivered || r.returned);
  if (!rows.length) return <p className="muted small">{t('لم تُسجَّل حمولة بعد')}</p>;
  return (
    <div className="van">
      <div className="van-head"><span>{t('الصنف')}</span><span>{t('محمّل')}</span><span>{t('سُلِّم')}</span><span>{t('مرتجع')}</span><span>{t('الفرق')}</span></div>
      {rows.map((r) => {
        const v = vals?.[r.product_id] || {};
        const loaded = editable ? Number(v.loaded ?? r.loaded) || 0 : r.loaded;
        const returned = editable ? Number(v.returned ?? r.returned) || 0 : r.returned;
        const left = loaded - r.delivered - returned;
        const set = (k) => (e) => setVals({ ...vals, [r.product_id]: { ...v, [k]: e.target.value } });
        return (
          <div key={r.product_id} className="van-row">
            <span className="van-name">{r.name}</span>
            {editable ? <input inputMode="numeric" value={v.loaded ?? (r.loaded || '')} placeholder="0" onChange={set('loaded')} aria-label={t('محمّل')} /> : <b>{r.loaded}</b>}
            <span>{r.delivered}</span>
            {editable ? <input inputMode="numeric" value={v.returned ?? (r.returned || '')} placeholder="0" onChange={set('returned')} aria-label={t('مرتجع')} /> : <span>{r.returned}</span>}
            <b className={left < 0 ? 'neg' : left > 0 ? 'warn-t' : 'pos'}>{left}</b>
          </div>
        );
      })}
    </div>
  );
}

function VanCardAdmin({ sheet, date, onSaved }) {
  const [vals, setVals] = useState({});
  const [save, busy, error] = useSubmit(async () => {
    await api('PUT', '/van', {
      driver_id: sheet.driver_id, date,
      items: sheet.rows.map((r) => ({ product_id: r.product_id, loaded: vals[r.product_id]?.loaded ?? r.loaded, returned: vals[r.product_id]?.returned ?? r.returned })),
    });
    setVals({}); onSaved();
  });
  const changed = Object.keys(vals).length > 0;
  return (
    <div className="card stack">
      <div className="item-head">
        <h3>🚚 <Link to={`/admin/drivers/${sheet.driver_id}`}>{sheet.driver_name}</Link></h3>
        {sheet.saved ? <span className="muted small">{t('آخر تحديث {d}', { d: (sheet.updated_at || '').slice(11, 16) })}</span> : <span className="muted small">{t('لم يُحمَّل بعد')}</span>}
      </div>
      <VanRows sheet={sheet} editable vals={vals} setVals={setVals} />
      <ErrorBox error={error} />
      <button className="btn primary" disabled={busy || !changed} onClick={() => save()}>{t('حفظ الحمولة')}</button>
    </div>
  );
}

export function VanLoads() {
  const [date, setDate] = useState(todayRiyadh());
  const [sheets, reload, error] = useApi(`/van?date=${date}`);
  if (error) return <ErrorBox error={error} />;
  return (
    <div className="stack">
      <p className="muted small">{t('سجّل ما حمّله كل سائق صباحًا وما رجّعه مساءً. التسليم يُحسب من طلباته المُسلَّمة، والفرق يكشف أي نقص.')}</p>
      <label className="inline"><span>{t('اليوم')}</span><input type="date" value={date} max={todayRiyadh()} onChange={(e) => setDate(e.target.value || todayRiyadh())} /></label>
      {!sheets ? <Loading /> : sheets.length === 0 ? <p className="muted">{t('لا يوجد سائقون — أضفهم من صفحة المستخدمين.')}</p>
        : sheets.map((s) => <VanCardAdmin key={`${s.driver_id}-${date}`} sheet={s} date={date} onSaved={reload} />)}
    </div>
  );
}

/** driver's own van today, on his home page */
export function MyVan() {
  const [sheet] = useApi('/van');
  if (!sheet || !sheet.saved) return null;
  return (
    <div className="card stack">
      <h3>🚚 {t('حمولة اليوم')}</h3>
      <VanRows sheet={sheet} />
    </div>
  );
}

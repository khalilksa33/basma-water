import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, sar, useApi, useSubmit, ErrorBox, statusLabel, Badge, statusTone } from '../lib.jsx';
import { translate as t } from '../i18n.jsx';
import { LangToggle } from '../i18n.jsx';
import { bundleName, freqLabel } from './Plans.jsx';

function Qty({ value, onChange }) {
  return (
    <div className="qty">
      <button type="button" onClick={() => onChange(Math.max(0, value - 1))} aria-label="-">−</button>
      <span>{value}</span>
      <button type="button" onClick={() => onChange(Math.min(500, value + 1))} aria-label="+">+</button>
    </div>
  );
}

function Track() {
  const [f, setF] = useState({ number: '', phone: '' });
  const [r, setR] = useState(null);
  const [go, busy, error] = useSubmit(async (e) => {
    e.preventDefault();
    setR(await api('GET', `/public/track?number=${encodeURIComponent(f.number.trim())}&phone=${encodeURIComponent(f.phone.trim())}`));
  });
  return (
    <form className="card narrow form track" onSubmit={go}>
      <h3>{t('تتبّع طلبك')}</h3>
      <div className="row2">
        <label>{t('رقم الطلب')}<input required placeholder="B-000123" dir="ltr" value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} /></label>
        <label>{t('رقم الجوال')}<input required inputMode="tel" placeholder="05XXXXXXXX" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
      </div>
      <ErrorBox error={error} />
      <button className="btn" disabled={busy}>{t('تتبّع')}</button>
      {r && (
        <div className="stack">
          <div className="item-head"><strong>{r.number}</strong><Badge tone={statusTone[r.status]}>{statusLabel[r.status]}</Badge></div>
          <div className="muted small">{r.items.map((i) => `${i.qty} × ${i.name}`).join('، ')}</div>
          <div className="small">{r.delivered_on ? t('سُلِّم في {d}', { d: r.delivered_on }) : t('موعد التوصيل: {d}', { d: r.scheduled_for || '—' })}</div>
          {r.coupons > 0 && <div className="small pos">{t('🎟️ رصيدك: {n} جالون مدفوع مسبقًا', { n: r.coupons })}</div>}
        </div>
      )}
    </form>
  );
}

export default function PublicOrder() {
  const [cat] = useApi('/public/catalog');
  const [cart, setCart] = useState({});
  const [bundleId, setBundleId] = useState('');
  const [every, setEvery] = useState(0);
  const [f, setF] = useState({ name: '', phone: '', district: '', address: '', notes: '', website: '' });
  const [done, setDone] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const products = cat?.products || [];
  const bundles = cat?.bundles || [];
  const bundle = bundles.find((b) => b.id === bundleId);
  const lines = products.filter((p) => cart[p.id] > 0).map((p) => ({ ...p, qty: cart[p.id] }));
  // the booklet pays for the gallons in this order
  let credit = bundle ? bundle.coupons + bundle.free_bottles : 0;
  const goods = lines.reduce((s, l) => {
    const c = l.returnable ? Math.min(l.qty, credit) : 0;
    credit -= c;
    return s + (l.qty - c) * l.unit_price;
  }, 0);
  const due = goods + (bundle?.price || 0);
  const canRepeat = lines.length === 1;

  const [submit, busy, error] = useSubmit(async (e) => {
    e.preventDefault();
    if (!lines.length && !bundle) throw new Error('أضف صنفًا واحدًا على الأقل');
    const r = await api('POST', '/public/order', {
      ...f, items: lines.map((l) => ({ product_id: l.id, qty: l.qty })),
      bundle_id: bundle?.id, every_days: canRepeat && every ? every : undefined,
    });
    setDone(r);
  });

  return (
    <div className="public">
      <header className="hero"><div className="hero-lang"><LangToggle /></div>
        <h1>{t('💧 مياه بسمة')}</h1>
        <p>{t('اطلب مياهك ونوصلها لباب بيتك في الرياض')}</p>
      </header>
      <main className="card narrow">
        {done ? (
          <div className="center stack">
            <h2>{t('تم استلام طلبك ✅')}</h2>
            <p>{t('رقم الطلب')} <strong dir="ltr">{done.number}</strong> — {t('المطلوب: {v}', { v: sar(done.due ?? done.total) })}</p>
            {done.every_days && <p>{t('🔁 طلبت توصيلًا {f} — بنأكده معك.', { f: freqLabel(done.every_days) })}</p>}
            <p className="muted">{t('بنتواصل معك لتأكيد موعد التوصيل. الدفع عند الاستلام كاش أو تحويل.')}</p>
            <p className="muted small">{t('احتفظ برقم الطلب لتتبّعه من أسفل الصفحة.')}</p>
            <button className="btn" onClick={() => { setDone(null); setCart({}); setBundleId(''); setEvery(0); }}>{t('طلب جديد')}</button>
          </div>
        ) : (
          <form onSubmit={submit} className="form">
            <h3>{t('1. اختر منتجاتك')}</h3>
            <div className="shop">
              {products.map((p) => (
                <div key={p.id} className={`shop-item ${cart[p.id] ? 'on' : ''}`}>
                  <div className="shop-icon">{p.returnable ? '💧' : '📦'}</div>
                  <div className="shop-name">{p.name}</div>
                  <div className="shop-price">{sar(p.unit_price)}</div>
                  <Qty value={cart[p.id] || 0} onChange={(v) => setCart({ ...cart, [p.id]: v })} />
                </div>
              ))}
            </div>

            {bundles.length > 0 && (
              <>
                <h3>{t('2. وفّر مع دفاتر الكوبونات')}</h3>
                <p className="muted small">{t('ادفع مرة واحدة ونخصم جالونًا من رصيدك مع كل توصيلة.')}</p>
                <div className="shop">
                  {bundles.map((b) => (
                    <button type="button" key={b.id} className={`shop-item offer ${bundleId === b.id ? 'on' : ''}`} onClick={() => setBundleId(bundleId === b.id ? '' : b.id)}>
                      <div className="shop-icon">🎟️</div>
                      <div className="shop-name">{bundleName(b)}</div>
                      <div className="shop-price">{sar(b.price)}</div>
                      <div className="muted small">
                        {t('{c} كوبون', { c: b.coupons })}{b.free_bottles ? ` + ${t('{n} مجانًا', { n: b.free_bottles })}` : ''}
                        {b.per_gallon != null && <> · {t('{v} للجالون', { v: sar(b.per_gallon) })}</>}
                      </div>
                      <span className="pick">{bundleId === b.id ? t('✓ مختار') : t('اختر')}</span>
                    </button>
                  ))}
                </div>
              </>
            )}

            <h3>{t('{n}. كم مرة نوصل لك؟', { n: bundles.length ? 3 : 2 })}</h3>
            <div className="seg">
              {[0, ...(cat?.frequencies || [7, 14, 30])].map((d) => (
                <button type="button" key={d} disabled={d && !canRepeat} className={every === d ? 'on' : ''} onClick={() => setEvery(d)}>
                  {d ? freqLabel(d) : t('مرة واحدة')}
                </button>
              ))}
            </div>
            {!canRepeat && <p className="muted small">{t('التوصيل الدوري لصنف واحد — اختر صنفًا واحدًا لتفعيله.')}</p>}

            <h3>{t('{n}. بياناتك', { n: bundles.length ? 4 : 3 })}</h3>
            <label>{t('الاسم')}<input required value={f.name} onChange={set('name')} autoComplete="name" /></label>
            <label>{t('رقم الجوال')}<input required inputMode="tel" placeholder="05XXXXXXXX" value={f.phone} onChange={set('phone')} autoComplete="tel" /></label>
            <label>{t('الحي')}<input required list="districts" value={f.district} onChange={set('district')} /></label>
            <datalist id="districts">{(cat?.districts || []).map((d) => <option key={d} value={d} />)}</datalist>
            <label>{t('العنوان أو وصف الموقع')}<input value={f.address} onChange={set('address')} /></label>
            <label>{t('ملاحظات')}<textarea rows="2" value={f.notes} onChange={set('notes')} /></label>
            <input className="hp" tabIndex="-1" autoComplete="off" value={f.website} onChange={set('website')} aria-hidden="true" />

            <div className="summary">
              {lines.map((l) => <div key={l.id} className="sum-row"><span>{l.qty} × {l.name}</span><span>{sar(l.qty * l.unit_price)}</span></div>)}
              {bundle && <div className="sum-row"><span>🎟️ {bundleName(bundle)}</span><span>{sar(bundle.price)}</span></div>}
              {bundle && goods < lines.reduce((s, l) => s + l.qty * l.unit_price, 0) && (
                <div className="sum-row pos"><span>{t('الجوالين من الكوبونات')}</span><span>−{sar(lines.reduce((s, l) => s + l.qty * l.unit_price, 0) - goods)}</span></div>
              )}
              <div className="sum-row total"><span>{t('المطلوب عند الاستلام')}</span><span>{sar(due)}</span></div>
              {every > 0 && canRepeat && <div className="muted small">{t('🔁 ثم {f}: {v} لكل توصيلة', { f: freqLabel(every), v: sar(lines[0].qty * lines[0].unit_price) })}</div>}
            </div>
            <ErrorBox error={error} />
            <button className="btn primary" disabled={busy || (!lines.length && !bundle)}>{busy ? t('جارٍ الإرسال…') : t('أرسل الطلب')}</button>
            <p className="muted small center">{t('الدفع عند الاستلام — كاش أو تحويل بنكي')}</p>
          </form>
        )}
      </main>
      <Track />
      <footer className="center small muted pad"><Link to="/login">{t('دخول الموظفين')}</Link></footer>
    </div>
  );
}

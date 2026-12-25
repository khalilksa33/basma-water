import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth, api, sar, useApi, useSubmit, ErrorBox, statusLabel, Badge, statusTone, slotLabel, payLabel, Stars, todayRiyadh } from '../lib.jsx';
import { translate as t, LangToggle, currentLang } from '../i18n.jsx';
import { bundleName, freqLabel } from './Plans.jsx';
import { ProductImg, Gallon, Bottle, Carton, Icons } from '../art.jsx';

// Basma's public contact number (same as basma-co.com)
const PHONE = '0548992838';
const WA = `https://wa.me/966${PHONE.slice(1)}`;
const waText = (s) => `${WA}?text=${encodeURIComponent(s)}`;

const FEATURES = [
  ['truck', 'توصيل سريع', 'توصيل في نفس اليوم لجميع أحياء الرياض'],
  ['drop', 'مياه نقية ومضمونة', 'مياه معالجة بأعلى معايير الجودة والنقاء'],
  ['tag', 'أسعار منافسة', 'أسعار خاصة للأفراد والجملة'],
  ['repeat', 'اشتراكات مريحة', 'نوصل لك بانتظام بدون ما تطلب كل مرة'],
  ['gift', 'الجالون الفاضي مجانًا', 'لا حاجة لشراء الجالون — نوفره لك'],
  ['cash', 'الدفع عند الاستلام', 'كاش أو تحويل بنكي — بالطريقة اللي تناسبك'],
];

const SEGMENTS = [
  ['home', 'المنازل والأفراد', 'اطلب عدد الجوالين اللي تحتاجه وقت ما تحب.'],
  ['building', 'الشركات والمساجد والمدارس', 'أسعار خاصة للكميات الكبيرة والتوريد المنتظم.'],
  ['ticket', 'دفاتر الكوبونات', 'ادفع مرة واحدة ونخصم جالونًا مع كل توصيلة.'],
  ['gift', 'سقيا المساجد', 'أرسل الماء لأي مسجد في الرياض صدقة باسمك.'],
];

const FAQ = [
  ['متى يوصل طلبي؟', 'تختار التوصيل بأسرع وقت اليوم، أو يومًا خلال الأسبوع القادم وفترة صباحية أو بعد الظهر أو مسائية.'],
  ['هل يوجد رسوم توصيل؟', 'الأسعار المعروضة شاملة التوصيل داخل الرياض، والجالون الفاضي مجاني.'],
  ['كيف أدفع؟', 'عند الاستلام كاش أو تحويل بنكي. اختر الطريقة المناسبة عند الطلب.'],
  ['هل أقدر أرسل مياه لمسجد؟', 'نعم، اختر «لمسجد (صدقة)» واكتب اسم المسجد وحيّه، ونوصلها باسمك.'],
  ['كيف أعرف وين وصل طلبي؟', 'من «تتبّع الطلب» برقم الطلب وجوالك: تشوف متى استلمه السائق ومتى طلع لك ومتى سُلِّم.'],
  ['عندي شركة أو كمية كبيرة؟', 'تواصل معنا بالواتساب ونرسل لك عرض سعر خاص وتوريد منتظم.'],
];

/** the next 7 days as yyyy-mm-dd with a short label */
function nextDays() {
  const base = new Date(`${todayRiyadh()}T12:00:00Z`);
  const wd = new Intl.DateTimeFormat(currentLang() === 'en' ? 'en' : 'ar', { weekday: 'short', timeZone: 'UTC' });
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(base); d.setUTCDate(d.getUTCDate() + i);
    const v = d.toISOString().slice(0, 10);
    return { v, label: i === 0 ? t('اليوم') : i === 1 ? t('بكرة') : wd.format(d), sub: v.slice(8) + '/' + v.slice(5, 7) };
  });
}

function Qty({ value, onChange }) {
  return (
    <div className="qty">
      <button type="button" onClick={() => onChange(Math.max(0, value - 1))} aria-label={t('أقل')}>−</button>
      <span>{value}</span>
      <button type="button" onClick={() => onChange(Math.min(500, value + 1))} aria-label={t('أكثر')}>+</button>
    </div>
  );
}

function Rate({ r, f, onDone }) {
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  const [send, busy, error] = useSubmit(async () => {
    await api('POST', '/public/rate', { number: f.number.trim(), phone: f.phone.trim(), stars, comment });
    onDone({ stars, comment });
  });
  if (r.rating) return <div className="rated"><Stars n={r.rating.stars} /> {t('شكرًا على تقييمك!')}</div>;
  if (!r.can_rate) return null;
  return (
    <div className="rate">
      <b>{t('كيف كانت التوصيلة؟')}</b>
      <div className="star-pick" role="radiogroup" aria-label={t('التقييم')}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button type="button" key={n} role="radio" aria-checked={stars === n} className={n <= stars ? 'on' : ''} onClick={() => setStars(n)} aria-label={`${n}`}>★</button>
        ))}
      </div>
      {stars > 0 && (
        <>
          <textarea rows="2" placeholder={t('ملاحظة (اختياري)')} value={comment} onChange={(e) => setComment(e.target.value)} maxLength="500" />
          <ErrorBox error={error} />
          <button type="button" className="btn primary" disabled={busy} onClick={() => send()}>{t('أرسل التقييم')}</button>
        </>
      )}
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
  const tm = (v) => (v ? v.slice(11, 16) : '');
  const steps = r ? [
    ['created', t('استلمنا طلبك'), r.timeline.created],
    ['assigned', r.driver ? t('مع السائق {n}', { n: r.driver }) : t('تجهيز الطلب'), r.timeline.assigned],
    ['departed', t('في الطريق إليك'), r.timeline.departed || (r.status === 'delivered' ? r.timeline.delivered : null)],
    ['delivered', t('تم التسليم'), r.timeline.delivered],
  ] : [];
  return (
    <form className="card form" onSubmit={go}>
      <h3><Icons.search /> {t('تتبّع طلبك')}</h3>
      <div className="row2">
        <label>{t('رقم الطلب')}<input required placeholder="B-000123" dir="ltr" value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} /></label>
        <label>{t('رقم الجوال')}<input required inputMode="tel" placeholder="05XXXXXXXX" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
      </div>
      <ErrorBox error={error} />
      <button className="btn" disabled={busy}>{t('تتبّع')}</button>
      {r && (
        <div className="stack">
          <div className="item-head"><strong>{r.number}</strong><Badge tone={statusTone[r.status]}>{statusLabel[r.status]}</Badge></div>
          <div className="muted small">
            {r.items.map((i) => `${i.qty} × ${i.name}`).join('، ')}
            {r.deliver_to && ` · 🕌 ${r.deliver_to.name}`}
          </div>
          {r.status === 'cancelled' ? <p className="alert">{t('هذا الطلب ملغي — تواصل معنا إن احتجت مساعدة.')}</p> : (
            <ol className="timeline">
              {steps.map(([k, label, at]) => (
                <li key={k} className={at ? 'done' : ''}><span className="dot" /><span>{label}</span><span className="muted small">{tm(at)}</span></li>
              ))}
            </ol>
          )}
          {r.status !== 'delivered' && r.status !== 'cancelled' && (
            <div className="small">{t('موعد التوصيل: {d}', { d: r.scheduled_for || '—' })}{r.slot && ` · ${slotLabel[r.slot]}`}</div>
          )}
          {r.coupons > 0 && <div className="small pos">{t('🎟️ رصيدك: {n} جالون مدفوع مسبقًا', { n: r.coupons })}</div>}
          <Rate r={r} f={f} onDone={(x) => setR({ ...r, rating: x, can_rate: false })} />
        </div>
      )}
    </form>
  );
}

function SiteNav({ offers }) {
  const { user } = useAuth() || {};
  const [open, setOpen] = useState(false);
  const links = [['#products', 'المنتجات', 'drop'], ...(offers ? [['#offers', 'العروض', 'ticket']] : []), ['#how', 'كيف نخدمك', 'info'], ['#track', 'تتبّع الطلب', 'search'], ['#faq', 'الأسئلة', 'help'], ['#contact', 'تواصل معنا', 'phone']];
  useEffect(() => {
    const close = () => setOpen(false);
    window.addEventListener('hashchange', close);
    return () => window.removeEventListener('hashchange', close);
  }, []);
  return (
    <header className={`site-nav ${open ? 'open' : ''}`}>
      <div className="site-nav-in">
        <a href="#top" className="logo"><span className="logo-drop"><Icons.drop /></span><span>{t('بسمة')}<small>{t('للمياه')}</small></span></a>
        <nav className="site-links" onClick={() => setOpen(false)}>
          {links.map(([h, l, ic]) => { const Ic = Icons[ic]; return <a key={h} href={h}><Ic /><span>{t(l)}</span></a>; })}
          {user ? <Link to={user.role === 'admin' ? '/admin' : '/driver'} className="staff"><Icons.dashboard /><span>{t('لوحة التحكم')}</span></Link>
            : <Link to="/login" className="staff"><Icons.login /><span>{t('دخول الموظفين')}</span></Link>}
        </nav>
        <div className="site-nav-end">
          <LangToggle />
          <a href="#order" className="btn primary small">{t('اطلب الآن')}</a>
          <button className="burger dark" aria-label={t('القائمة')} aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? <Icons.close /> : <Icons.menu />}
          </button>
        </div>
      </div>
    </header>
  );
}

function StaffLink() {
  const { user } = useAuth() || {};
  return user ? <Link to={user.role === 'admin' ? '/admin' : '/driver'}>{t('لوحة التحكم')}</Link> : <Link to="/login">{t('دخول الموظفين')}</Link>;
}

export default function PublicOrder() {
  const [cat] = useApi('/public/catalog');
  const [cart, setCart] = useState({});
  const [bundleId, setBundleId] = useState('');
  const [every, setEvery] = useState(0);
  const [f, setF] = useState({ name: '', phone: '', district: '', address: '', notes: '', website: '' });
  const [dest, setDest] = useState('home');
  const [mosque, setMosque] = useState({ name: '', district: '', map_url: '' });
  const days = nextDays();
  const [day, setDay] = useState(days[0].v);
  const [slot, setSlot] = useState('asap');
  const [pay, setPay] = useState('cash');
  const pickDay = (v) => { setDay(v); if (v !== days[0].v && slot === 'asap') setSlot('morning'); };
  const [done, setDone] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const products = cat?.products || [];
  const bundles = cat?.bundles || [];
  const bundle = bundles.find((b) => b.id === bundleId);
  const lines = products.filter((p) => cart[p.id] > 0).map((p) => ({ ...p, qty: cart[p.id] }));
  const gross = lines.reduce((s, l) => s + l.qty * l.unit_price, 0);
  // the booklet pays for the gallons in this order
  let credit = bundle ? bundle.coupons + bundle.free_bottles : 0;
  const goods = lines.reduce((s, l) => {
    const c = l.returnable ? Math.min(l.qty, credit) : 0;
    credit -= c;
    return s + (l.qty - c) * l.unit_price;
  }, 0);
  const due = goods + (bundle?.price || 0);
  const count = lines.reduce((s, l) => s + l.qty, 0);
  const canRepeat = lines.length === 1;
  const cheapest = products.filter((p) => p.returnable).sort((a, b) => a.unit_price - b.unit_price)[0];

  const [submit, busy, error] = useSubmit(async (e) => {
    e.preventDefault();
    if (!lines.length && !bundle) throw new Error('أضف صنفًا واحدًا على الأقل');
    const r = await api('POST', '/public/order', {
      ...f, items: lines.map((l) => ({ product_id: l.id, qty: l.qty })),
      bundle_id: bundle?.id, every_days: canRepeat && every ? every : undefined,
      scheduled_for: day, slot, pay_with: pay,
      deliver_to: dest === 'mosque' ? { kind: 'mosque', ...mosque } : undefined,
    });
    setDone(r);
    document.getElementById('order')?.scrollIntoView({ behavior: 'smooth' });
  });

  const addOne = (p) => setCart({ ...cart, [p.id]: (cart[p.id] || 0) + 1 });

  // links like basmawater.net/#order: jump there once the page has drawn
  useEffect(() => {
    if (!cat || !window.location.hash) return;
    const el = document.getElementById(window.location.hash.slice(1));
    if (el) el.scrollIntoView();
  }, [cat]);

  return (
    <div className="site" id="top">
      <SiteNav offers={bundles.length > 0} />

      <section className="site-hero">
        <div className="wrap hero-grid">
          <div>
            <span className="chip"><Icons.truck /> {t('توصيل سريع لجميع أنحاء الرياض')}</span>
            <h1>{t('راحة بيتك تبدأ من قطرة…')} <span className="accent">{t('بسمة للمياه')}</span></h1>
            <p className="lead">{t('مياه نقية – توصيل سريع – اشتراك يوفر عليك الوقت والجهد')}</p>
            <p className="audience">{t('للمنازل · للمساجد · للشركات')}</p>
            <div className="hero-chips">
              <span><Icons.gift /> {t('الجالون الفاضي مجانًا')}</span>
              <span><Icons.cash /> {t('الدفع عند الاستلام')}</span>
              <span><Icons.repeat /> {t('توصيل دوري')}</span>
            </div>
            <div className="hero-cta">
              <a href="#products" className="btn primary big">{t('اطلب الآن')}</a>
              <a href={waText('السلام عليكم، أبغى أطلب مياه من بسمة')} target="_blank" rel="noreferrer" className="btn ghost big"><Icons.chat /> {t('واتساب')}</a>
            </div>
            {cheapest && <p className="hero-note">{t('الجالون من {v} فقط', { v: sar(cheapest.unit_price) })}</p>}
          </div>
          <div className="hero-art" aria-hidden="true">
            <span className="bubble b1" /><span className="bubble b2" /><span className="bubble b3" />
            <div className="hero-bottles">
              <div className="hb small"><Bottle /></div>
              <div className="hb main"><Gallon /></div>
              <div className="hb carton"><Carton /></div>
            </div>
          </div>
        </div>
        <svg className="wave" viewBox="0 0 1440 80" preserveAspectRatio="none" aria-hidden="true"><path d="M0 40c240 40 480 40 720 0s480-40 720 0v40H0z" fill="currentColor" /></svg>
      </section>

      <section className="wrap section">
        <div className="features">
          {FEATURES.map(([ic, h, p]) => {
            const Ic = Icons[ic];
            return <div key={h} className="feature"><span className="fico"><Ic /></span><h3>{t(h)}</h3><p>{t(p)}</p></div>;
          })}
        </div>
      </section>

      <section id="products" className="section alt">
        <div className="wrap">
          <div className="sec-head"><span className="kicker">{t('منتجاتنا')}</span><h2>{t('اختر منتجاتك')}</h2><p>{t('الأسعار شاملة التوصيل — الجالون الفاضي مجانًا')}</p></div>
          {!cat ? <p className="muted center">{t('جارٍ التحميل…')}</p> : (
            <div className="shop">
              {products.map((p) => (
                <div key={p.id} className={`shop-item ${cart[p.id] ? 'on' : ''}`}>
                  <ProductImg p={p} className="shop-img" />
                  <div className="shop-name">{p.name}</div>
                  {(p.size || p.description) && <div className="muted small">{[p.size, p.description].filter(Boolean).join(' · ')}</div>}
                  <div className="shop-price">{sar(p.unit_price)}</div>
                  {cart[p.id] ? <Qty value={cart[p.id]} onChange={(v) => setCart({ ...cart, [p.id]: v })} />
                    : <button type="button" className="btn primary small" onClick={() => addOne(p)}><Icons.cart /> {t('أضف للسلة')}</button>}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {bundles.length > 0 && (
        <section id="offers" className="section">
          <div className="wrap">
            <div className="sec-head"><span className="kicker">{t('العروض')}</span><h2>{t('وفّر مع دفاتر الكوبونات')}</h2><p>{t('ادفع مرة واحدة ونخصم جالونًا من رصيدك مع كل توصيلة.')}</p></div>
            <div className="shop">
              {bundles.map((b) => (
                <button type="button" key={b.id} className={`shop-item offer ${bundleId === b.id ? 'on' : ''}`} onClick={() => setBundleId(bundleId === b.id ? '' : b.id)}>
                  <span className="fico"><Icons.ticket /></span>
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
          </div>
        </section>
      )}

      <section id="how" className="section">
        <div className="wrap">
          <div className="sec-head"><span className="kicker">{t('كيف نخدمك')}</span><h2>{t('خدمات تناسب احتياجك')}</h2></div>
          <div className="features three">
            {SEGMENTS.map(([ic, h, p]) => { const Ic = Icons[ic]; return <div key={h} className="feature"><span className="fico"><Ic /></span><h3>{t(h)}</h3><p>{t(p)}</p></div>; })}
          </div>
          <ol className="steps">
            <li><b>1</b><span>{t('اختر منتجاتك أو عرضًا')}</span></li>
            <li><b>2</b><span>{t('أرسل بياناتك وحدد كم مرة نوصل')}</span></li>
            <li><b>3</b><span>{t('نوصل لبابك وتدفع عند الاستلام')}</span></li>
          </ol>
        </div>
      </section>

      <section id="order" className="section alt">
        <div className="wrap">
          <div className="sec-head"><span className="kicker">{t('الطلب')}</span><h2>{t('أكمل طلبك')}</h2></div>
          {done ? (
            <div className="card narrow center stack">
              <h2>{t('تم استلام طلبك ✅')}</h2>
              <p>{t('رقم الطلب')} <strong dir="ltr">{done.number}</strong> — {t('المطلوب: {v}', { v: sar(done.due ?? done.total) })}</p>
              {done.every_days && <p>{t('🔁 طلبت توصيلًا {f} — بنأكده معك.', { f: freqLabel(done.every_days) })}</p>}
              <p className="muted">{t('بنتواصل معك لتأكيد موعد التوصيل. الدفع عند الاستلام كاش أو تحويل.')}</p>
              <p className="muted small">{t('احتفظ برقم الطلب لتتبّعه من أسفل الصفحة.')}</p>
              <button className="btn" onClick={() => { setDone(null); setCart({}); setBundleId(''); setEvery(0); }}>{t('طلب جديد')}</button>
              <a className="btn ghost-blue" href="#track">{t('تتبّع الطلب')}</a>
            </div>
          ) : (
            <form onSubmit={submit} className="order-grid">
              <div className="card form">
                <h3>{t('وين نوصل؟')}</h3>
                <div className="seg">
                  <button type="button" className={dest === 'home' ? 'on' : ''} onClick={() => setDest('home')}>🏠 {t('لبيتي أو مكتبي')}</button>
                  <button type="button" className={dest === 'mosque' ? 'on' : ''} onClick={() => setDest('mosque')}>🕌 {t('لمسجد (صدقة)')}</button>
                </div>
                {dest === 'mosque' && (
                  <div className="mosque-box">
                    <p className="small">{t('سقيا الماء من أفضل الصدقات — نوصلها للمسجد باسمك ونرسل لك رقم الطلب.')}</p>
                    <div className="row2">
                      <label>{t('اسم المسجد')}<input required value={mosque.name} onChange={(e) => setMosque({ ...mosque, name: e.target.value })} /></label>
                      <label>{t('حي المسجد')}<input required list="districts" value={mosque.district} onChange={(e) => setMosque({ ...mosque, district: e.target.value })} /></label>
                    </div>
                    <label>{t('رابط موقع المسجد (اختياري)')}<input dir="ltr" inputMode="url" placeholder="https://maps.app.goo.gl/…" value={mosque.map_url} onChange={(e) => setMosque({ ...mosque, map_url: e.target.value })} /></label>
                  </div>
                )}

                <h3>{t('متى نوصل؟')}</h3>
                <div className="days">
                  {days.map((d) => (
                    <button type="button" key={d.v} className={day === d.v ? 'on' : ''} onClick={() => pickDay(d.v)}><b>{d.label}</b><small>{d.sub}</small></button>
                  ))}
                </div>
                <div className="seg wrap">
                  {['asap', 'morning', 'afternoon', 'evening'].map((k) => (
                    <button type="button" key={k} disabled={k === 'asap' && day !== days[0].v} className={slot === k ? 'on' : ''} onClick={() => setSlot(k)}>
                      {k === 'asap' ? '⚡ ' : ''}{slotLabel[k]}
                    </button>
                  ))}
                </div>

                <h3>{t('كم مرة نوصل لك؟')}</h3>
                <div className="seg">
                  {[0, ...(cat?.frequencies || [7, 14, 30])].map((d) => (
                    <button type="button" key={d} disabled={d && !canRepeat} className={every === d ? 'on' : ''} onClick={() => setEvery(d)}>
                      {d ? freqLabel(d) : t('مرة واحدة')}
                    </button>
                  ))}
                </div>
                {!canRepeat && lines.length > 1 && <p className="muted small">{t('التوصيل الدوري لصنف واحد — اختر صنفًا واحدًا لتفعيله.')}</p>}
                <h3>{t('بياناتك')}</h3>
                <label>{t('الاسم')}<input required value={f.name} onChange={set('name')} autoComplete="name" /></label>
                <label>{t('رقم الجوال')}<input required inputMode="tel" placeholder="05XXXXXXXX" value={f.phone} onChange={set('phone')} autoComplete="tel" /></label>
                <datalist id="districts">{(cat?.districts || []).map((d) => <option key={d} value={d} />)}</datalist>
                {dest === 'home' && (
                  <>
                    <label>{t('الحي')}<input required list="districts" value={f.district} onChange={set('district')} /></label>
                    <label>{t('العنوان أو وصف الموقع')}<input value={f.address} onChange={set('address')} /></label>
                  </>
                )}
                <h3>{t('طريقة الدفع عند الاستلام')}</h3>
                <div className="seg">
                  {['cash', 'transfer'].map((k) => <button type="button" key={k} className={pay === k ? 'on' : ''} onClick={() => setPay(k)}>{k === 'cash' ? '💵 ' : '🏦 '}{payLabel[k]}</button>)}
                </div>
                <label>{t('ملاحظات')}<textarea rows="2" value={f.notes} onChange={set('notes')} /></label>
                <input className="hp" tabIndex="-1" autoComplete="off" value={f.website} onChange={set('website')} aria-hidden="true" />
              </div>
              <div className="card summary-card">
                <h3><Icons.cart /> {t('سلتك')}</h3>
                {!lines.length && !bundle ? (
                  <p className="muted">{t('السلة فارغة — ')}<a href="#products">{t('اختر منتجاتك')}</a></p>
                ) : (
                  <div className="summary">
                    {lines.map((l) => (
                      <div key={l.id} className="sum-row">
                        <span>{l.name}</span>
                        <Qty value={l.qty} onChange={(v) => setCart({ ...cart, [l.id]: v })} />
                        <span>{sar(l.qty * l.unit_price)}</span>
                      </div>
                    ))}
                    {bundle && <div className="sum-row"><span>🎟️ {bundleName(bundle)}</span><span>{sar(bundle.price)}</span></div>}
                    {bundle && goods < gross && <div className="sum-row pos"><span>{t('الجوالين من الكوبونات')}</span><span>−{sar(gross - goods)}</span></div>}
                    <div className="sum-row total"><span>{t('المطلوب عند الاستلام')}</span><span>{sar(due)}</span></div>
                    <div className="muted small">
                      🚚 {days.find((d) => d.v === day)?.label} · {slotLabel[slot]} · {payLabel[pay]}
                      {dest === 'mosque' && mosque.name && <> · 🕌 {mosque.name}</>}
                    </div>
                    {every > 0 && canRepeat && <div className="muted small">{t('🔁 ثم {f}: {v} لكل توصيلة', { f: freqLabel(every), v: sar(lines[0].qty * lines[0].unit_price) })}</div>}
                  </div>
                )}
                <ErrorBox error={error} />
                <button className="btn primary big" disabled={busy || (!lines.length && !bundle)}>{busy ? t('جارٍ الإرسال…') : t('أرسل الطلب')}</button>
                <p className="muted small center">{t('الدفع عند الاستلام — كاش أو تحويل بنكي')}</p>
              </div>
            </form>
          )}
        </div>
      </section>

      <section id="track" className="section">
        <div className="wrap narrow"><Track /></div>
      </section>

      <section id="faq" className="section">
        <div className="wrap narrow">
          <div className="sec-head"><span className="kicker">{t('الأسئلة')}</span><h2>{t('أسئلة شائعة')}</h2></div>
          <div className="faq">
            {FAQ.map(([q, a]) => <details key={q}><summary>{t(q)}</summary><p>{t(a)}</p></details>)}
          </div>
        </div>
      </section>

      <section className="wrap">
        <div className="biz">
          <span className="fico"><Icons.building /></span>
          <div><h3>{t('طلبات الشركات والكميات الكبيرة')}</h3><p>{t('أسعار خاصة وتوريد منتظم للشركات والمساجد والمدارس والاستراحات.')}</p></div>
          <a className="btn primary" href={waText('السلام عليكم، أبغى عرض سعر لكمية كبيرة من مياه بسمة')} target="_blank" rel="noreferrer">{t('اطلب عرض سعر')}</a>
        </div>
      </section>

      <section id="contact" className="section alt">
        <div className="wrap">
          <div className="sec-head"><span className="kicker">{t('تواصل معنا')}</span><h2>{t('نسعد بخدمتك')}</h2></div>
          <div className="contact">
            <a className="contact-card wa" href={waText('السلام عليكم، أبغى أطلب مياه من بسمة')} target="_blank" rel="noreferrer">
              <span className="fico"><Icons.chat /></span><b>{t('واتساب مباشر')}</b><span dir="ltr">{PHONE}</span>
            </a>
            <a className="contact-card" href={`tel:+966${PHONE.slice(1)}`}>
              <span className="fico"><Icons.phone /></span><b>{t('اتصال مباشر')}</b><span dir="ltr">{PHONE}</span>
            </a>
            <div className="contact-card">
              <span className="fico"><Icons.pin /></span><b>{t('نخدم جميع أنحاء الرياض')}</b><span>{t('المنازل · الشركات · المساجد · المدارس · الاستراحات')}</span>
            </div>
          </div>
        </div>
      </section>

      <footer className="site-foot">
        <div className="wrap foot-in">
          <div><b>💧 {t('مياه بسمة')}</b><p>{t('مياه نقية بتوصيل سريع واشتراكات مريحة لجميع أنحاء الرياض.')}</p></div>
          <div className="foot-links"><a href="#products">{t('المنتجات')}</a><a href="#track">{t('تتبّع الطلب')}</a><a href="#faq">{t('أسئلة شائعة')}</a><StaffLink /></div>
        </div>
        <p className="center small">© {new Date().getFullYear()} {t('مياه بسمة')}</p>
      </footer>

      {count > 0 && !done && (
        <a href="#order" className="cartbar">
          <span><Icons.cart /> {t('{n} في السلة', { n: count })}</span><b>{sar(due)}</b><span>{t('أكمل الطلب ←')}</span>
        </a>
      )}
      <a className="wa-float" href={waText('السلام عليكم، أبغى أطلب مياه من بسمة')} target="_blank" rel="noreferrer" aria-label={t('واتساب')}><Icons.chat /></a>
    </div>
  );
}

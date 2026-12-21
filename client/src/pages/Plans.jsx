// Ideas taken from Al Manhal's online store: prepaid coupon booklets (offers) and regular-delivery subscriptions.
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, useApi, useSubmit, sar, fmt, Loading, ErrorBox, Badge, todayRiyadh } from '../lib.jsx';
import { translate as t, currentLang } from '../i18n.jsx';

export const bundleName = (b) => (currentLang() === 'en' && b.name_en ? b.name_en : b.name);
export const FREQ = { 7: 'كل أسبوع', 14: 'كل أسبوعين', 30: 'كل شهر' };
export const freqLabel = (d) => t(FREQ[d] || 'كل {n} يوم', { n: d });
const SUB_STATUS = { pending: ['بانتظار التأكيد', 'blue'], active: ['فعّال', 'green'], paused: ['موقوف مؤقتًا', 'yellow'], cancelled: ['ملغي', 'gray'] };
export const SubBadge = ({ s }) => <Badge tone={SUB_STATUS[s]?.[1]}>{t(SUB_STATUS[s]?.[0] || s)}</Badge>;

// ---------- Offers (coupon booklets) ----------
export function Bundles() {
  const [rows, reload, error] = useApi('/bundles');
  const [edit, setEdit] = useState(null);
  if (error) return <ErrorBox error={error} />;
  if (!rows) return <Loading />;
  return (
    <div className="stack">
      <p className="muted">{t('دفاتر كوبونات مسبقة الدفع مثل عروض المنهل: العميل يدفع مرة ويُخصم جالون من رصيده مع كل توصيلة.')}</p>
      <div className="actions">
        <button className="btn primary" onClick={() => setEdit({ name: '', name_en: '', coupons: 25, free_bottles: 2, price: '', public: true, active: true })}>{t('+ عرض')}</button>
      </div>
      {edit && <BundleForm b={edit} onDone={() => { setEdit(null); reload(); }} />}
      {rows.length === 0 ? <p className="muted">{t('لا توجد عروض بعد')}</p> : (
        <div className="pcards">
          {rows.map((b) => (
            <div key={b.id} className={`pcard offer ${b.active ? '' : 'off'}`}>
              <div className="pcard-title">{bundleName(b)}</div>
              <div className="offer-price">{sar(b.price)}</div>
              <div className="muted small">
                {t('{c} كوبون', { c: b.coupons })}{b.free_bottles ? ` + ${t('{n} مجانًا', { n: b.free_bottles })}` : ''}
                {b.per_gallon != null && ` · ${t('{v} للجالون', { v: sar(b.per_gallon) })}`}
              </div>
              <div className="actions">
                {!b.active ? <Badge>{t('موقوف')}</Badge> : b.public ? <Badge tone="green">{t('ظاهر في الموقع')}</Badge> : <Badge>{t('للمكتب فقط')}</Badge>}
                <button className="link" onClick={() => setEdit(b)}>{t('تعديل')}</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function BundleForm({ b, onDone }) {
  const [f, setF] = useState(b);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const [submit, busy, error] = useSubmit(async (e) => {
    e.preventDefault();
    if (b.id) await api('PUT', `/bundles/${b.id}`, f); else await api('POST', '/bundles', f);
    onDone();
  });
  const credit = (Number(f.coupons) || 0) + (Number(f.free_bottles) || 0);
  return (
    <form className="card form" onSubmit={submit}>
      <h3>{b.id ? t('تعديل العرض') : t('عرض جديد')}</h3>
      <label>{t('اسم العرض')}<input required value={f.name} onChange={set('name')} placeholder={t('دفتر 25 كوبون + 2 جالون مجانًا')} /></label>
      <label>{t('الاسم بالإنجليزية')}<input value={f.name_en || ''} onChange={set('name_en')} dir="ltr" /></label>
      <div className="row2">
        <label>{t('عدد الكوبونات')}<input type="number" min="1" required value={f.coupons} onChange={set('coupons')} /></label>
        <label>{t('جوالين مجانية')}<input type="number" min="0" value={f.free_bottles} onChange={set('free_bottles')} /></label>
      </div>
      <label>{t('سعر العرض')}<input type="number" min="0" step="0.01" required value={f.price} onChange={set('price')} /></label>
      {credit > 0 && Number(f.price) > 0 && <p className="muted small">{t('يحصل العميل على {n} جالون — {v} للجالون', { n: credit, v: sar(Number(f.price) / credit) })}</p>}
      <label className="check"><input type="checkbox" checked={f.public} onChange={set('public')} /> {t('يظهر في صفحة الطلب للعملاء')}</label>
      <label className="check"><input type="checkbox" checked={f.active} onChange={set('active')} /> {t('العرض متاح')}</label>
      <ErrorBox error={error} />
      <div className="actions">
        <button className="btn primary" disabled={busy}>{t('حفظ')}</button>
        <button type="button" className="btn" onClick={onDone}>{t('إلغاء')}</button>
      </div>
    </form>
  );
}

// ---------- coupons on the customer page ----------
export function CustomerCoupons({ c, onChanged }) {
  const [bundles] = useApi('/bundles');
  const [mode, setMode] = useState(null);
  const [f, setF] = useState({ bundle_id: '', method: 'cash', amount: '', reference: '', qty: '', note: '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const active = (bundles || []).filter((b) => b.active);
  const chosen = active.find((b) => b.id === f.bundle_id) || active[0];
  const [sell, busy, error] = useSubmit(async (e) => {
    e.preventDefault();
    await api('POST', `/customers/${c.id}/coupons/sell`, {
      bundle_id: chosen.id,
      payment: { method: f.method, amount: f.amount === '' ? null : Number(f.amount), reference: f.reference },
    });
    setMode(null); onChanged();
  });
  const [adjust, busy2, error2] = useSubmit(async (e) => {
    e.preventDefault();
    await api('POST', `/customers/${c.id}/coupons/adjust`, { qty: Number(f.qty), note: f.note });
    setMode(null); onChanged();
  });
  const typeLabel = { sale: t('شراء دفتر'), use: t('توصيلة'), adjust: t('تعديل') };

  return (
    <div className="card stack">
      <div className="item-head">
        <h3>{t('🎟️ الكوبونات')}</h3>
        <strong className={c.coupons > 0 ? 'pos' : 'muted'}>{t('{n} جالون مدفوع مسبقًا', { n: fmt(c.coupons) })}</strong>
      </div>
      <div className="actions">
        <button className="btn" disabled={!active.length} onClick={() => setMode(mode === 'sell' ? null : 'sell')}>{t('بيع دفتر كوبونات')}</button>
        <button className="btn" onClick={() => setMode(mode === 'adjust' ? null : 'adjust')}>{t('تعديل الرصيد')}</button>
        {!active.length && <Link className="small" to="/admin/offers">{t('أضف عرضًا أولًا')}</Link>}
      </div>
      {mode === 'sell' && chosen && (
        <form className="form" onSubmit={sell}>
          <label>{t('العرض')}
            <select value={chosen.id} onChange={set('bundle_id')}>
              {active.map((b) => <option key={b.id} value={b.id}>{bundleName(b)} — {sar(b.price)}</option>)}
            </select>
          </label>
          <div className="seg">
            {[['cash', t('كاش')], ['transfer', t('تحويل')], ['credit', t('آجل')]].map(([v, l]) => (
              <button type="button" key={v} className={f.method === v ? 'on' : ''} onClick={() => setF({ ...f, method: v })}>{l}</button>
            ))}
          </div>
          {f.method !== 'credit' && <label>{t('المبلغ المستلم')}<input type="number" min="0" step="0.01" placeholder={String(chosen.price)} value={f.amount} onChange={set('amount')} /></label>}
          {f.method === 'transfer' && <label>{t('رقم الحوالة / البنك')}<input value={f.reference} onChange={set('reference')} /></label>}
          <p className="muted small">{t('يُضاف {n} جالون لرصيد العميل ويُسجَّل {v} في حسابه', { n: chosen.coupons + chosen.free_bottles, v: sar(chosen.price) })}</p>
          <ErrorBox error={error} />
          <button className="btn primary" disabled={busy}>{t('تأكيد البيع')}</button>
        </form>
      )}
      {mode === 'adjust' && (
        <form className="form" onSubmit={adjust}>
          <div className="row2">
            <label>{t('الكمية (+ أو −)')}<input type="number" required value={f.qty} onChange={set('qty')} placeholder="-2" /></label>
            <label>{t('السبب')}<input required value={f.note} onChange={set('note')} /></label>
          </div>
          <ErrorBox error={error2} />
          <button className="btn primary" disabled={busy2}>{t('حفظ')}</button>
        </form>
      )}
      {c.coupon_entries?.length > 0 && (
        <table className="tbl">
          <thead><tr><th>{t('التاريخ')}</th><th>{t('البيان')}</th><th>{t('جوالين')}</th><th>{t('المبلغ')}</th></tr></thead>
          <tbody>
            {c.coupon_entries.map((e) => (
              <tr key={e.id}>
                <td>{e.date}</td>
                <td>{typeLabel[e.type]}{e.order_number && <> · <Link to={`/admin/orders/${e.order_id}`}>{e.order_number}</Link></>}{e.note && <span className="muted small"> · {e.note}</span>}</td>
                <td className={e.qty < 0 ? 'neg' : 'pos'}>{e.qty > 0 ? `+${e.qty}` : e.qty}</td>
                <td>{e.amount ? sar(e.amount) : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ---------- subscriptions ----------
function SubForm({ customerId, sub, onDone }) {
  const [products] = useApi('/products');
  const [drivers] = useApi('/drivers');
  const [f, setF] = useState(sub || { product_id: '', qty: 2, every_days: 7, next_date: todayRiyadh(), driver_id: '', notes: '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const list = (products || []).filter((p) => p.active);
  const [submit, busy, error] = useSubmit(async (e) => {
    e.preventDefault();
    const body = { product_id: f.product_id || list[0]?.id, qty: Number(f.qty), every_days: Number(f.every_days), next_date: f.next_date, driver_id: f.driver_id || null, notes: f.notes };
    if (sub?.id) await api('PUT', `/subscriptions/${sub.id}`, body);
    else await api('POST', '/subscriptions', { ...body, customer_id: customerId });
    onDone();
  });
  return (
    <form className="form" onSubmit={submit}>
      <div className="row2">
        <label>{t('الصنف')}
          <select value={f.product_id || list[0]?.id || ''} onChange={set('product_id')}>
            {list.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label>{t('الكمية')}<input type="number" min="1" max="500" required value={f.qty} onChange={set('qty')} /></label>
      </div>
      <div className="row2">
        <label>{t('التكرار')}
          <select value={f.every_days} onChange={set('every_days')}>
            {[7, 14, 30].map((d) => <option key={d} value={d}>{freqLabel(d)}</option>)}
          </select>
        </label>
        <label>{t('التوصيل القادم')}<input type="date" required value={f.next_date || ''} onChange={set('next_date')} /></label>
      </div>
      <label>{t('السائق')}
        <select value={f.driver_id || ''} onChange={set('driver_id')}>
          <option value="">{t('— بدون —')}</option>
          {(drivers || []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </label>
      <label>{t('ملاحظات')}<input value={f.notes || ''} onChange={set('notes')} /></label>
      <ErrorBox error={error} />
      <div className="actions">
        <button className="btn primary" disabled={busy}>{t('حفظ')}</button>
        <button type="button" className="btn" onClick={onDone}>{t('إلغاء')}</button>
      </div>
    </form>
  );
}

function SubActions({ s, onChanged }) {
  const [go, busy, error] = useSubmit(async (status) => {
    if (status === 'cancelled' && !window.confirm(t('إلغاء الاشتراك؟'))) return;
    await api('PUT', `/subscriptions/${s.id}`, { status }); onChanged();
  });
  return (
    <span className="actions">
      {s.status === 'pending' && <button className="btn small primary" disabled={busy} onClick={() => go('active')}>{t('تأكيد')}</button>}
      {s.status === 'active' && <button className="link" disabled={busy} onClick={() => go('paused')}>{t('إيقاف مؤقت')}</button>}
      {s.status === 'paused' && <button className="link" disabled={busy} onClick={() => go('active')}>{t('استئناف')}</button>}
      <button className="link" disabled={busy} onClick={() => go('cancelled')}>{t('إلغاء الاشتراك')}</button>
      <ErrorBox error={error} />
    </span>
  );
}

export function CustomerSubscriptions({ c, onChanged }) {
  const [edit, setEdit] = useState(null);
  return (
    <div className="card stack">
      <div className="item-head">
        <h3>{t('🔁 الاشتراكات')}</h3>
        <button className="btn" onClick={() => setEdit(edit ? null : {})}>{t('+ اشتراك')}</button>
      </div>
      {edit && <SubForm customerId={c.id} sub={edit.id ? edit : null} onDone={() => { setEdit(null); onChanged(); }} />}
      {c.subscriptions?.length === 0 && !edit && <p className="muted small">{t('توصيل تلقائي كل أسبوع أو أسبوعين أو شهر — يُنشئ النظام الطلب في موعده.')}</p>}
      {c.subscriptions?.map((s) => (
        <div key={s.id} className="item">
          <div>
            <strong>{s.qty} × {s.product_name}</strong> · {freqLabel(s.every_days)}
            <div className="muted small">{t('التوصيل القادم: {d}', { d: s.next_date || '—' })}{s.driver_name ? ` · ${s.driver_name}` : ''}</div>
          </div>
          <div className="item-end">
            <SubBadge s={s.status} />
            <span><button className="link" onClick={() => setEdit(s)}>{t('تعديل')}</button> <SubActions s={s} onChanged={onChanged} /></span>
          </div>
        </div>
      ))}
    </div>
  );
}

export function Subscriptions() {
  const [params] = useSearchParams();
  const [status, setStatus] = useState(params.get('status') || '');
  const [rows, reload, error] = useApi(`/subscriptions${status ? `?status=${status}` : ''}`);
  const [run, busy, runErr] = useSubmit(async () => {
    const r = await api('POST', '/subscriptions/run');
    window.alert(t('أُنشئ {n} طلب', { n: r.created }));
    reload();
  });
  if (error) return <ErrorBox error={error} />;
  if (!rows) return <Loading />;
  const today = todayRiyadh();
  const due = rows.filter((s) => s.status === 'active' && s.next_date <= today).length;
  const pending = rows.filter((s) => s.status === 'pending').length;
  const weekly = rows.filter((s) => s.status === 'active').reduce((a, s) => a + (s.qty * 7) / s.every_days, 0);
  return (
    <div className="stack">
      <div className="stats">
        <div className="stat"><div className="stat-label">{t('اشتراكات فعّالة')}</div><div className="stat-value">{rows.filter((s) => s.status === 'active').length}</div></div>
        <div className="stat"><div className="stat-label">{t('بانتظار التأكيد')}</div><div className={`stat-value ${pending ? 'neg' : ''}`}>{pending}</div></div>
        <div className="stat"><div className="stat-label">{t('مستحقة اليوم')}</div><div className="stat-value">{due}</div></div>
        <div className="stat"><div className="stat-label">{t('جوالين أسبوعيًا (تقريبًا)')}</div><div className="stat-value">{fmt(Math.round(weekly))}</div></div>
      </div>
      <div className="actions">
        <button className="btn primary" disabled={busy} onClick={() => run()}>{t('أنشئ طلبات اليوم الآن')}</button>
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">{t('الكل (عدا الملغي)')}</option>
          {Object.entries(SUB_STATUS).map(([k, [l]]) => <option key={k} value={k}>{t(l)}</option>)}
        </select>
      </div>
      <ErrorBox error={runErr} />
      <p className="muted small">{t('يُنشئ النظام طلبات الاشتراكات المستحقة تلقائيًا كل ساعة. لإضافة اشتراك افتح صفحة العميل.')}</p>
      {rows.length === 0 ? <p className="muted">{t('لا توجد اشتراكات')}</p> : (
        <div className="list">
          {rows.map((s) => (
            <div key={s.id} className="item">
              <div>
                <Link to={`/admin/customers/${s.customer_id}`}><strong>{s.customer_name}</strong></Link>
                <span className="muted small"> {s.customer_code} · {s.district || '—'}{s.source === 'web' ? ` · ${t('من الموقع')}` : ''}</span>
                <div>{s.qty} × {s.product_name} · {freqLabel(s.every_days)}{s.unit_price != null && <span className="muted small"> · {sar(s.qty * s.unit_price)}</span>}</div>
                <div className="muted small">
                  {t('التوصيل القادم: {d}', { d: s.next_date || '—' })}
                  {s.customer_coupons > 0 && ` · ${t('🎟️ {n} كوبون', { n: s.customer_coupons })}`}
                  {s.driver_name && ` · ${s.driver_name}`}
                </div>
              </div>
              <div className="item-end"><SubBadge s={s.status} /><SubActions s={s} onChanged={reload} /></div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

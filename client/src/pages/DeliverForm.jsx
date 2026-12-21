import { useState } from 'react';
import { api, sar, useSubmit, ErrorBox } from '../lib.jsx';
import { translate as t } from '../i18n.jsx';

/** Shared by admin and driver: confirm quantities, empties, coupons, payment → delivered */
export default function DeliverForm({ order, onDone, allowDate = false }) {
  const [qtys, setQtys] = useState(Object.fromEntries(order.items.map((i) => [i.id, i.qty])));
  const [empties, setEmpties] = useState(order.items.filter((i) => i.returnable).reduce((s, i) => s + i.qty, 0));
  const have = order.customer_coupons || 0;
  const [sellBundle, setSellBundle] = useState(!!order.bundle_request);
  const [useCoupons, setUseCoupons] = useState(have > 0);
  const [method, setMethod] = useState('cash');
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [date, setDate] = useState('');

  // same rule as the server: returnable items come off the coupons first
  const bundle = sellBundle ? order.bundle_request : null;
  let left = (useCoupons || bundle) ? have + (bundle ? bundle.coupons + bundle.free_bottles : 0) : 0;
  let covered = 0;
  const goods = order.items.reduce((s, i) => {
    const q = Number(qtys[i.id]) || 0;
    const c = i.returnable ? Math.min(q, Math.max(left, 0)) : 0;
    left -= c; covered += c;
    return s + (q - c) * Number(i.unit_price);
  }, 0);
  const due = goods + (bundle ? bundle.price : 0);

  const [submit, busy, error] = useSubmit(async (e) => {
    e.preventDefault();
    await api('POST', `/orders/${order.id}/deliver`, {
      qtys, empties_collected: Number(empties) || 0,
      use_coupons: useCoupons, sell_bundle: !!bundle,
      payment: { method, amount: amount === '' ? null : Number(amount), reference },
      delivered_on: date || undefined,
    });
    onDone?.();
  });

  return (
    <form className="card form" onSubmit={submit}>
      <h3>{t('تسليم الطلب')}</h3>
      {order.items.map((i) => (
        <label key={i.id} className="inline">
          <span>{i.name} <span className="muted small">({sar(i.unit_price)})</span></span>
          <input type="number" min="0" value={qtys[i.id]} onChange={(e) => setQtys({ ...qtys, [i.id]: e.target.value })} />
        </label>
      ))}
      <label className="inline"><span>{t('الفوارغ المستلمة')}</span>
        <input type="number" min="0" value={empties} onChange={(e) => setEmpties(e.target.value)} />
      </label>
      {order.bundle_request && (
        <label className="check"><input type="checkbox" checked={sellBundle} onChange={(e) => setSellBundle(e.target.checked)} />
          🎁 {t('بيع العرض المطلوب: {n} ({v})', { n: order.bundle_request.name, v: sar(order.bundle_request.price) })}
        </label>
      )}
      {have > 0 && (
        <label className="check"><input type="checkbox" checked={useCoupons} onChange={(e) => setUseCoupons(e.target.checked)} />
          🎟️ {t('اخصم من كوبونات العميل ({n} متاح)', { n: have })}
        </label>
      )}
      {covered > 0 && <p className="muted small">{t('{n} جالون تُخصم من الكوبونات', { n: covered })}</p>}
      <p className="total">{t('المطلوب: {v}', { v: sar(due) })}</p>
      <div className="seg">
        {[['cash', t('كاش')], ['transfer', t('تحويل')], ['credit', t('آجل')]].map(([v, l]) => (
          <button type="button" key={v} className={method === v ? 'on' : ''} onClick={() => setMethod(v)}>{l}</button>
        ))}
      </div>
      {method !== 'credit' && due > 0 && (
        <>
          <label>{t('المبلغ المستلم')}<input type="number" min="0" step="0.01" placeholder={String(Math.round(due * 100) / 100)} value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
          {method === 'transfer' && <label>{t('رقم الحوالة / البنك')}<input value={reference} onChange={(e) => setReference(e.target.value)} /></label>}
          {amount !== '' && Number(amount) < due && <p className="muted small">{t('الباقي {v} يُسجَّل آجلًا على العميل', { v: sar(due - Number(amount)) })}</p>}
        </>
      )}
      {allowDate && <label>{t('تاريخ التسليم (اتركه فارغًا لليوم)')}<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>}
      <ErrorBox error={error} />
      <button className="btn primary" disabled={busy}>{t('تم التسليم ✓')}</button>
    </form>
  );
}

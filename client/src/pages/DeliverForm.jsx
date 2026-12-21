import { useState } from 'react';
import { api, sar, useSubmit, ErrorBox } from '../lib.jsx';
import { translate as t } from '../i18n.jsx';

/** Shared by admin and driver: confirm quantities, empties, payment → delivered */
export default function DeliverForm({ order, onDone, allowDate = false }) {
  const [qtys, setQtys] = useState(Object.fromEntries(order.items.map((i) => [i.id, i.qty])));
  const [empties, setEmpties] = useState(order.items.filter((i) => i.returnable).reduce((s, i) => s + i.qty, 0));
  const [method, setMethod] = useState('cash');
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [date, setDate] = useState('');
  const total = order.items.reduce((s, i) => s + (Number(qtys[i.id]) || 0) * Number(i.unit_price), 0);

  const [submit, busy, error] = useSubmit(async (e) => {
    e.preventDefault();
    await api('POST', `/orders/${order.id}/deliver`, {
      qtys, empties_collected: Number(empties) || 0,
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
      <p className="total">{t('الإجمالي: {v}', { v: sar(total) })}</p>
      <div className="seg">
        {[['cash', t('كاش')], ['transfer', t('تحويل')], ['credit', t('آجل')]].map(([v, l]) => (
          <button type="button" key={v} className={method === v ? 'on' : ''} onClick={() => setMethod(v)}>{l}</button>
        ))}
      </div>
      {method !== 'credit' && (
        <>
          <label>{t('المبلغ المستلم')}<input type="number" min="0" step="0.01" placeholder={String(total)} value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
          {method === 'transfer' && <label>{t('رقم الحوالة / البنك')}<input value={reference} onChange={(e) => setReference(e.target.value)} /></label>}
          {amount !== '' && Number(amount) < total && <p className="muted small">{t('الباقي {v} يُسجَّل آجلًا على العميل', { v: sar(total - Number(amount)) })}</p>}
        </>
      )}
      {allowDate && <label>{t('تاريخ التسليم (اتركه فارغًا لليوم)')}<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>}
      <ErrorBox error={error} />
      <button className="btn primary" disabled={busy}>{t('تم التسليم ✓')}</button>
    </form>
  );
}

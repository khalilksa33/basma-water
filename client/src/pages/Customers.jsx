import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  api, useApi, useSubmit, sar, Loading, ErrorBox, Badge, levelTone, levelLabel, statusLabel, statusTone, telLink, waLink, todayRiyadh,
} from '../lib.jsx';

export function CustomersList() {
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [rows, reload, error] = useApi(`/customers${query ? `?q=${encodeURIComponent(query)}` : ''}`);
  const [adding, setAdding] = useState(false);
  return (
    <div className="stack">
      <form className="actions" onSubmit={(e) => { e.preventDefault(); setQuery(q.trim()); }}>
        <input placeholder="بحث بالاسم أو الجوال أو الحي" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn">بحث</button>
        <button type="button" className="btn primary" onClick={() => setAdding(!adding)}>+ عميل</button>
      </form>
      {adding && <CustomerForm onSaved={() => { setAdding(false); reload(); }} />}
      <ErrorBox error={error} />
      {!rows ? <Loading /> : (
        <>
          <p className="muted small">{rows.length} عميل</p>
          <div className="list">
            {rows.map((c) => (
              <Link key={c.id} to={`/admin/customers/${c.id}`} className="item">
                <div><strong>{c.name}</strong> <span className="muted small">{c.code} · {c.district || '—'} · {c.phone || 'بدون جوال'}</span></div>
                <div className="item-end">
                  {c.balance > 0 ? <strong className="neg">{sar(c.balance)}</strong> : <span className="muted small">{c.orders ? `${c.orders} طلب` : ''}</span>}
                </div>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function CustomerForm({ initial, onSaved }) {
  const [f, setF] = useState(initial || { name: '', phone: '', district: '', address: '', map_url: '', notes: '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const [submit, busy, error] = useSubmit(async (e) => {
    e.preventDefault();
    if (initial) await api('PUT', `/customers/${initial.id}`, f);
    else await api('POST', '/customers', f);
    onSaved?.();
  });
  return (
    <form className="card form" onSubmit={submit}>
      <label>الاسم<input required value={f.name || ''} onChange={set('name')} /></label>
      <label>الجوال<input inputMode="tel" value={f.phone || ''} onChange={set('phone')} /></label>
      <label>الحي<input value={f.district || ''} onChange={set('district')} /></label>
      <label>العنوان<input value={f.address || ''} onChange={set('address')} /></label>
      <label>رابط الموقع (قوقل ماب)<input dir="ltr" value={f.map_url || ''} onChange={set('map_url')} /></label>
      {initial && <label>الفوارغ عند العميل<input type="number" value={f.empties_held ?? 0} onChange={set('empties_held')} /></label>}
      <label>ملاحظات<textarea rows="2" value={f.notes || ''} onChange={set('notes')} /></label>
      <ErrorBox error={error} />
      <button className="btn primary" disabled={busy}>حفظ</button>
    </form>
  );
}

function PaymentForm({ customer, onSaved }) {
  const [f, setF] = useState({ amount: customer.balance > 0 ? customer.balance : '', method: 'cash', reference: '', paid_on: todayRiyadh() });
  const [submit, busy, error] = useSubmit(async (e) => {
    e.preventDefault();
    await api('POST', '/payments', { ...f, customer_id: customer.id });
    onSaved?.();
  });
  return (
    <form className="card form" onSubmit={submit}>
      <h3>تسجيل دفعة</h3>
      <div className="seg">
        {[['cash', 'كاش'], ['transfer', 'تحويل']].map(([v, l]) => (
          <button type="button" key={v} className={f.method === v ? 'on' : ''} onClick={() => setF({ ...f, method: v })}>{l}</button>
        ))}
      </div>
      <label>المبلغ<input type="number" step="0.01" min="0.01" required value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></label>
      {f.method === 'transfer' && <label>رقم الحوالة / البنك<input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></label>}
      <label>التاريخ<input type="date" value={f.paid_on} onChange={(e) => setF({ ...f, paid_on: e.target.value })} /></label>
      <ErrorBox error={error} />
      <button className="btn primary" disabled={busy}>حفظ الدفعة</button>
    </form>
  );
}

export function CustomerDetail() {
  const { id } = useParams();
  const [c, reload, error] = useApi(`/customers/${id}`);
  const [mode, setMode] = useState(null);
  const [delPay, , delErr] = useSubmit(async (pid) => {
    if (!window.confirm('حذف الدفعة؟')) return;
    await api('DELETE', `/payments/${pid}`); reload();
  });
  if (error) return <ErrorBox error={error} />;
  if (!c) return <Loading />;
  const reminder = `السلام عليكم ${c.name}، نذكّركم بالمبلغ المستحق لمياه بسمة: ${c.balance} ريال. شاكرين لكم.`;
  const statement = [
    ...c.orders.filter((o) => o.status === 'delivered').map((o) => ({ key: `o${o.id}`, date: o.delivered_on, label: `طلب ${o.number}`, debit: o.total, to: `/admin/orders/${o.id}` })),
    ...c.payments.map((p) => ({ key: `p${p.id}`, date: p.paid_on, label: `دفعة ${p.method === 'cash' ? 'كاش' : 'تحويل'}${p.reference ? ` (${p.reference})` : ''}`, credit: p.amount, pid: p.id })),
  ].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  let running = 0;
  return (
    <div className="stack">
      <div className="card">
        <div className="item-head"><h2>{c.name}</h2><span className="muted">{c.code}</span></div>
        <p>{c.district || '—'} {c.address && `· ${c.address}`} · {c.phone || 'بدون جوال'}</p>
        <div className="stats">
          <div className="stat"><div className="stat-label">المسحوبات</div><div className="stat-value">{sar(c.billed)}</div></div>
          <div className="stat"><div className="stat-label">المدفوع</div><div className="stat-value">{sar(c.paid)}</div></div>
          <div className="stat"><div className="stat-label">المتبقي</div><div className={`stat-value ${c.balance > 0 ? 'neg' : ''}`}>{sar(c.balance)}</div></div>
          <div className="stat"><div className="stat-label">فوارغ عنده</div><div className="stat-value">{c.empties_held}</div></div>
        </div>
        {c.balance > 0 && <p><Badge tone={levelTone[c.level]}>آخر سحب قبل {c.days_since} يوم · {levelLabel[c.level]}</Badge></p>}
        <div className="actions">
          {c.phone && <a className="btn" href={telLink(c.phone)}>📞 اتصال</a>}
          {c.phone && <a className="btn" href={waLink(c.phone, c.balance > 0 ? reminder : '')} target="_blank" rel="noreferrer">{c.balance > 0 ? 'تذكير واتساب' : 'واتساب'}</a>}
          {c.map_url && <a className="btn" href={c.map_url} target="_blank" rel="noreferrer">📍 الموقع</a>}
        </div>
        <div className="actions">
          <Link className="btn primary" to="/admin/orders/new">+ طلب</Link>
          <button className="btn" onClick={() => setMode(mode === 'pay' ? null : 'pay')}>تسجيل دفعة</button>
          <button className="btn" onClick={() => setMode(mode === 'edit' ? null : 'edit')}>تعديل</button>
        </div>
      </div>
      {mode === 'pay' && <PaymentForm customer={c} onSaved={() => { setMode(null); reload(); }} />}
      {mode === 'edit' && <CustomerForm initial={c} onSaved={() => { setMode(null); reload(); }} />}
      <h3>كشف الحساب</h3>
      <ErrorBox error={delErr} />
      {statement.length === 0 ? <p className="muted">لا توجد حركات</p> : (
        <table className="tbl">
          <thead><tr><th>التاريخ</th><th>البيان</th><th>مدين</th><th>دائن</th><th>الرصيد</th></tr></thead>
          <tbody>
            {statement.map((s) => {
              running += (s.debit || 0) - (s.credit || 0);
              return (
                <tr key={s.key}>
                  <td>{s.date}</td>
                  <td>{s.to ? <Link to={s.to}>{s.label}</Link> : s.label}{s.pid && <button className="link small" onClick={() => delPay(s.pid)}> حذف</button>}</td>
                  <td>{s.debit ? sar(s.debit) : ''}</td><td>{s.credit ? sar(s.credit) : ''}</td><td>{sar(running)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <h3>الطلبات</h3>
      <div className="list">
        {c.orders.map((o) => (
          <Link key={o.id} to={`/admin/orders/${o.id}`} className="item">
            <div>{o.number} <span className="muted small">{o.delivered_on || o.scheduled_for}</span></div>
            <div className="item-end"><strong>{sar(o.total)}</strong><Badge tone={statusTone[o.status]}>{statusLabel[o.status]}</Badge></div>
          </Link>
        ))}
      </div>
    </div>
  );
}

export function Debts() {
  const [rows, , error] = useApi('/customers?debt=1');
  if (error) return <ErrorBox error={error} />;
  if (!rows) return <Loading />;
  const total = rows.reduce((s, r) => s + r.balance, 0);
  return (
    <div className="stack">
      <div className="stats">
        <div className="stat"><div className="stat-label">إجمالي الآجل</div><div className="stat-value neg">{sar(total)}</div></div>
        <div className="stat"><div className="stat-label">عدد العملاء</div><div className="stat-value">{rows.length}</div></div>
      </div>
      <p className="muted small">الأقدم سحبًا أولًا. أصفر أكثر من 7 أيام، برتقالي 14، أحمر 30.</p>
      <div className="list">
        {rows.map((c) => (
          <div key={c.id} className={`item lvl-${c.level}`}>
            <Link to={`/admin/customers/${c.id}`}>
              <strong>{c.name}</strong> <span className="muted small">{c.code} · {c.district}</span>
              <div className="small">آخر سحب {c.last_order} ({c.days_since} يوم)</div>
            </Link>
            <div className="item-end">
              <strong>{sar(c.balance)}</strong>
              {c.phone && (
                <a className="small" target="_blank" rel="noreferrer"
                  href={waLink(c.phone, `السلام عليكم ${c.name}، نذكّركم بالمبلغ المستحق لمياه بسمة: ${c.balance} ريال. شاكرين لكم.`)}>
                  تذكير واتساب
                </a>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

import { useState } from 'react';
import { api, useApi, useSubmit, sar, fmt, Loading, ErrorBox, Badge, todayRiyadh } from '../lib.jsx';

export function Products() {
  const [rows, reload, error] = useApi('/products');
  const [edit, setEdit] = useState(null);
  const [adjust, setAdjust] = useState(null);
  if (error) return <ErrorBox error={error} />;
  if (!rows) return <Loading />;
  return (
    <div className="stack">
      <div className="actions"><button className="btn primary" onClick={() => setEdit({ sku: '', name: '', unit_price: '', unit_cost: '', returnable: false, active: true })}>+ صنف</button></div>
      {edit && <ProductForm p={edit} onDone={() => { setEdit(null); reload(); }} />}
      {adjust && <AdjustForm p={adjust} onDone={() => { setAdjust(null); reload(); }} />}
      <table className="tbl">
        <thead><tr><th>الصنف</th><th>البيع</th><th>التكلفة</th><th>الهامش</th><th>المخزون</th><th /></tr></thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id} className={p.active ? '' : 'muted'}>
              <td>{p.name}<div className="muted small">{p.sku}{p.returnable ? ' · مسترجع' : ''}</div></td>
              <td>{sar(p.unit_price)}</td><td>{sar(p.unit_cost)}</td>
              <td>{p.unit_price > 0 ? `${Math.round(((p.unit_price - p.unit_cost) / p.unit_price) * 100)}%` : '—'}</td>
              <td className={p.stock < 0 ? 'neg' : ''}>{fmt(p.stock)}</td>
              <td><button className="link" onClick={() => setEdit(p)}>تعديل</button> <button className="link" onClick={() => setAdjust(p)}>جرد</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small">التكلفة = سعر الشراء + التعبئة + النقل + العمالة للوحدة. تُستخدم لحساب الربح.</p>
    </div>
  );
}

function ProductForm({ p, onDone }) {
  const [f, setF] = useState(p);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const [submit, busy, error] = useSubmit(async (e) => {
    e.preventDefault();
    if (p.id) await api('PUT', `/products/${p.id}`, f); else await api('POST', '/products', f);
    onDone();
  });
  return (
    <form className="card form" onSubmit={submit}>
      {!p.id && <label>الكود<input required value={f.sku} onChange={set('sku')} placeholder="P-004" /></label>}
      <label>الاسم<input required value={f.name} onChange={set('name')} /></label>
      <div className="row2">
        <label>سعر البيع<input type="number" step="0.01" required value={f.unit_price} onChange={set('unit_price')} /></label>
        <label>تكلفة الوحدة<input type="number" step="0.01" value={f.unit_cost} onChange={set('unit_cost')} /></label>
      </div>
      <label className="check"><input type="checkbox" checked={!!f.returnable} onChange={set('returnable')} /> جالون مسترجع (تتبع الفوارغ)</label>
      <label className="check"><input type="checkbox" checked={!!f.active} onChange={set('active')} /> نشط</label>
      <ErrorBox error={error} />
      <div className="actions"><button className="btn primary" disabled={busy}>حفظ</button><button type="button" className="btn" onClick={onDone}>إلغاء</button></div>
    </form>
  );
}

function AdjustForm({ p, onDone }) {
  const [counted, setCounted] = useState('');
  const [note, setNote] = useState('جرد');
  const diff = counted === '' ? 0 : Number(counted) - p.stock;
  const [submit, busy, error] = useSubmit(async (e) => {
    e.preventDefault();
    await api('POST', `/products/${p.id}/adjust`, { qty: diff, note });
    onDone();
  });
  return (
    <form className="card form" onSubmit={submit}>
      <h3>جرد {p.name}</h3>
      <p className="muted">الرصيد في النظام: {fmt(p.stock)}</p>
      <label>الكمية الفعلية بعد العد<input type="number" required value={counted} onChange={(e) => setCounted(e.target.value)} /></label>
      {counted !== '' && <p>التسوية: {diff > 0 ? '+' : ''}{diff}</p>}
      <label>السبب<input value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <ErrorBox error={error} />
      <div className="actions"><button className="btn primary" disabled={busy || diff === 0}>حفظ</button><button type="button" className="btn" onClick={onDone}>إلغاء</button></div>
    </form>
  );
}

export function Purchases() {
  const [rows, reload, error] = useApi('/purchases');
  const [products] = useApi('/products');
  const [f, setF] = useState({ supplier: '', date: todayRiyadh(), note: '' });
  const [lines, setLines] = useState({});
  const items = Object.entries(lines).filter(([, l]) => Number(l.qty) > 0).map(([product_id, l]) => ({ product_id, qty: Number(l.qty), unit_cost: Number(l.unit_cost || 0) }));
  const [submit, busy, err] = useSubmit(async (e) => {
    e.preventDefault();
    await api('POST', '/purchases', { ...f, items });
    setLines({}); reload();
  });
  return (
    <div className="stack">
      <form className="card form" onSubmit={submit}>
        <h3>تسجيل مشتريات</h3>
        <div className="row2">
          <label>المورد<input value={f.supplier} onChange={(e) => setF({ ...f, supplier: e.target.value })} /></label>
          <label>التاريخ<input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
        </div>
        {products?.filter((p) => p.active).map((p) => (
          <div key={p.id} className="row3">
            <span>{p.name}</span>
            <input type="number" min="0" placeholder="الكمية" value={lines[p.id]?.qty || ''} onChange={(e) => setLines({ ...lines, [p.id]: { ...lines[p.id], qty: e.target.value } })} />
            <input type="number" min="0" step="0.01" placeholder="سعر الوحدة" value={lines[p.id]?.unit_cost || ''} onChange={(e) => setLines({ ...lines, [p.id]: { ...lines[p.id], unit_cost: e.target.value } })} />
          </div>
        ))}
        <p className="total">الإجمالي: {sar(items.reduce((s, i) => s + i.qty * i.unit_cost, 0))}</p>
        <ErrorBox error={err} />
        <button className="btn primary" disabled={busy || !items.length}>حفظ (يضيف للمخزون)</button>
      </form>
      <ErrorBox error={error} />
      {!rows ? <Loading /> : rows.length === 0 ? <p className="muted">لا توجد مشتريات بعد</p> : (
        <div className="list">
          {rows.map((p) => (
            <div key={p.id} className="item">
              <div><strong>{p.supplier || 'بدون مورد'}</strong> <span className="muted small">{p.date}</span>
                <div className="small muted">{p.items.map((i) => `${i.qty} ${i.name}`).join('، ')}</div></div>
              <strong>{sar(p.total)}</strong>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const expenseCats = ['وقود', 'رواتب', 'صيانة', 'إيجار', 'كهرباء ومياه', 'تغليف', 'أخرى'];

export function Expenses() {
  const [month, setMonth] = useState(todayRiyadh().slice(0, 7));
  const [rows, reload, error] = useApi(`/expenses?month=${month}`);
  const [f, setF] = useState({ date: todayRiyadh(), category: expenseCats[0], amount: '', note: '' });
  const [submit, busy, err] = useSubmit(async (e) => {
    e.preventDefault();
    await api('POST', '/expenses', f);
    setF({ ...f, amount: '', note: '' }); reload();
  });
  const [del] = useSubmit(async (id) => { if (window.confirm('حذف المصروف؟')) { await api('DELETE', `/expenses/${id}`); reload(); } });
  return (
    <div className="stack">
      <form className="card form" onSubmit={submit}>
        <h3>مصروف جديد</h3>
        <div className="row2">
          <label>التاريخ<input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
          <label>التصنيف<select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{expenseCats.map((c) => <option key={c}>{c}</option>)}</select></label>
        </div>
        <label>المبلغ<input type="number" step="0.01" min="0.01" required value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></label>
        <label>البيان<input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
        <ErrorBox error={err} />
        <button className="btn primary" disabled={busy}>حفظ</button>
      </form>
      <label className="inline"><span>الشهر</span><input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></label>
      <ErrorBox error={error} />
      {!rows ? <Loading /> : (
        <>
          <p><strong>الإجمالي: {sar(rows.reduce((s, r) => s + Number(r.amount), 0))}</strong></p>
          <div className="list">
            {rows.map((r) => (
              <div key={r.id} className="item">
                <div>{r.category} <span className="muted small">{r.date} {r.note && `· ${r.note}`}</span></div>
                <div className="item-end"><strong>{sar(r.amount)}</strong><button className="link small" onClick={() => del(r.id)}>حذف</button></div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export function Cash() {
  const [rows, reload, error] = useApi('/cash');
  const [settle, busy, err] = useSubmit(async (driverId, name, total) => {
    if (!window.confirm(`استلام ${sar(total)} من ${name}؟`)) return;
    await api('POST', '/cash/settle', { driver_id: driverId }); reload();
  });
  if (error) return <ErrorBox error={error} />;
  if (!rows) return <Loading />;
  const byDriver = Object.values(rows.reduce((m, p) => {
    m[p.received_by] ||= { id: p.received_by, name: p.driver_name, total: 0, items: [] };
    m[p.received_by].total += Number(p.amount); m[p.received_by].items.push(p);
    return m;
  }, {}));
  return (
    <div className="stack">
      <p className="muted">الكاش الذي استلمه السائقون من العملاء ولم يُسلَّم للمكتب بعد.</p>
      <ErrorBox error={err} />
      {byDriver.length === 0 ? <p className="muted">لا يوجد كاش معلّق ✅</p> : byDriver.map((d) => (
        <div key={d.id} className="card">
          <div className="item-head"><h3>{d.name}</h3><strong>{sar(d.total)}</strong></div>
          <div className="small muted">{d.items.map((i) => `${i.customer_name} ${sar(i.amount)} (${i.paid_on})`).join(' · ')}</div>
          <button className="btn primary" disabled={busy} onClick={() => settle(d.id, d.name, d.total)}>استلمت المبلغ</button>
        </div>
      ))}
    </div>
  );
}

export function Users() {
  return <div className="stack"><UsersPanel /><ImportExcel /></div>;
}

function UsersPanel() {
  const [rows, reload, error] = useApi('/users');
  const [f, setF] = useState({ name: '', phone: '', password: '', role: 'driver' });
  const [submit, busy, err] = useSubmit(async (e) => {
    e.preventDefault();
    await api('POST', '/users', f); setF({ name: '', phone: '', password: '', role: 'driver' }); reload();
  });
  const [toggle, , tErr] = useSubmit(async (u) => { await api('PUT', `/users/${u.id}`, { active: !u.active }); reload(); });
  const [reset, , rErr] = useSubmit(async (u) => {
    const pw = window.prompt(`كلمة مرور جديدة لـ ${u.name} (8 أحرف على الأقل)`);
    if (pw) { await api('PUT', `/users/${u.id}`, { password: pw }); window.alert('تم التغيير'); }
  });
  return (
    <div className="stack">
      <form className="card form" onSubmit={submit}>
        <h3>مستخدم جديد</h3>
        <label>الاسم<input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <label>الجوال (اسم الدخول)<input required inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
        <label>كلمة المرور<input required minLength="8" type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></label>
        <div className="seg">
          {[['driver', 'سائق'], ['admin', 'إدارة']].map(([v, l]) => <button type="button" key={v} className={f.role === v ? 'on' : ''} onClick={() => setF({ ...f, role: v })}>{l}</button>)}
        </div>
        <ErrorBox error={err} />
        <button className="btn primary" disabled={busy}>إضافة</button>
      </form>
      <ErrorBox error={error || tErr || rErr} />
      {!rows ? <Loading /> : (
        <div className="list">
          {rows.map((u) => (
            <div key={u.id} className={`item ${u.active ? '' : 'muted'}`}>
              <div><strong>{u.name}</strong> <span className="muted small">{u.phone}</span> <Badge tone={u.role === 'admin' ? 'blue' : 'gray'}>{u.role === 'admin' ? 'إدارة' : 'سائق'}</Badge></div>
              <div className="item-end">
                <button className="link small" onClick={() => reset(u)}>كلمة المرور</button>
                <button className="link small" onClick={() => toggle(u)}>{u.active ? 'إيقاف' : 'تفعيل'}</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function Reports() {
  const [month, setMonth] = useState(todayRiyadh().slice(0, 7));
  const [r, , error] = useApi(`/reports/daily?month=${month}`);
  const sum = (k) => r?.rows.reduce((s, x) => s + x[k], 0) || 0;
  return (
    <div className="stack">
      <label className="inline"><span>الشهر</span><input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></label>
      <ErrorBox error={error} />
      {!r ? <Loading /> : r.rows.length === 0 ? <p className="muted">لا توجد حركات في هذا الشهر</p> : (
        <div className="scroll">
          <table className="tbl">
            <thead><tr><th>اليوم</th><th>طلبات</th><th>المبيعات</th><th>تكلفة المنتج</th><th>مجمل الربح</th><th>المصروفات</th><th>الصافي</th></tr></thead>
            <tbody>
              {r.rows.map((x) => (
                <tr key={x.date}><td>{x.date}</td><td>{x.orders}</td><td>{fmt(x.sales)}</td><td>{fmt(x.cost)}</td><td>{fmt(x.gross)}</td><td>{fmt(x.expenses)}</td><td className={x.net < 0 ? 'neg' : ''}>{fmt(x.net)}</td></tr>
              ))}
              <tr className="sum"><td>الإجمالي</td><td>{sum('orders')}</td><td>{fmt(sum('sales'))}</td><td>{fmt(sum('cost'))}</td><td>{fmt(sum('gross'))}</td><td>{fmt(sum('expenses'))}</td><td>{fmt(sum('net'))}</td></tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function ImportExcel() {
  const [result, setResult] = useState(null);
  const [text, setText] = useState('');
  const [runText, busyText, errorText] = useSubmit(async () => {
    let data;
    try { data = JSON.parse(text); } catch { throw new Error('النص ليس JSON صالحًا'); }
    setResult(await api('POST', '/admin/import', data));
    setText('');
  });
  const [run, busy, error] = useSubmit(async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const data = JSON.parse(await file.text());
    setResult(await api('POST', '/admin/import', data));
    e.target.value = '';
  });
  return (
    <div className="card form">
      <h3>استيراد بيانات الإكسل</h3>
      <p className="muted small">
        اختر ملف import.json المستخرج من ملف الإكسل (العملاء، الأصناف، المبيعات). يمكن تكرار الاستيراد بأمان — لا تتكرر البيانات.
      </p>
      <input type="file" accept="application/json,.json" disabled={busy} onChange={run} />
      <ErrorBox error={error} />
      <label>أو الصق محتوى الملف هنا
        <textarea rows="4" dir="ltr" aria-label="بيانات الاستيراد" value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <button type="button" className="btn" disabled={busyText || !text.trim()} onClick={() => runText()}>استيراد النص</button>
      <ErrorBox error={errorText} />
      {result && (
        <p className="alert ok">
          تم: {result.customers} عميل جديد، {result.products} صنف جديد، {result.sales} عملية بيع
          {result.skipped ? ` (تخطّي ${result.skipped} موجودة مسبقًا)` : ''}
        </p>
      )}
    </div>
  );
}

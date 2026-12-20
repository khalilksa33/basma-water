import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useApi, useSubmit, ErrorBox, Loading } from '../lib.jsx';

const emptyRow = (role) => ({ name: '', phone: '', password: '', role });

/** First-run setup: up to 5 users, the first one is the admin. Disabled once an admin exists. */
export default function Setup() {
  const [status] = useApi('/setup/status');
  const [code, setCode] = useState('');
  const [rows, setRows] = useState([emptyRow('admin'), emptyRow('driver'), emptyRow('driver'), emptyRow('driver'), emptyRow('driver')]);
  const [done, setDone] = useState(null);
  const set = (i, k) => (e) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: e.target.value } : r)));
  const [submit, busy, error] = useSubmit(async (e) => {
    e.preventDefault();
    const users = rows.filter((r, i) => i === 0 || r.name.trim() || r.phone.trim());
    setDone(await api('POST', '/setup', { code, users }));
  });

  if (!status) return <Loading />;
  return (
    <div className="public">
      <header className="hero"><h1>💧 بسمة</h1><p>الإعداد الأول — إنشاء المستخدمين</p></header>
      <main className="card narrow">
        {done ? (
          <div className="stack">
            <p className="alert ok">تم إنشاء {done.created.length} مستخدم ✅</p>
            <ul>{done.created.map((u) => <li key={u.phone}>{u.name} — {u.phone} — {u.role === 'admin' ? 'إدارة' : 'سائق'}</li>)}</ul>
            <Link className="btn primary" to="/login">تسجيل الدخول</Link>
          </div>
        ) : !status.needed ? (
          <div className="stack center">
            <p>تم الإعداد مسبقًا. أضف مستخدمين جددًا من صفحة «المستخدمون» بعد تسجيل الدخول.</p>
            <Link className="btn primary" to="/login">تسجيل الدخول</Link>
          </div>
        ) : (
          <form className="form" onSubmit={submit}>
            <label>رمز الإعداد<input required dir="ltr" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} /></label>
            {rows.map((r, i) => (
              <fieldset key={i} className="card form">
                <legend>{i === 0 ? 'المستخدم 1 — مدير النظام (مطلوب)' : `المستخدم ${i + 1} (اختياري)`}</legend>
                <label>الاسم<input required={i === 0} value={r.name} onChange={set(i, 'name')} /></label>
                <label>الجوال (اسم الدخول)<input required={i === 0} inputMode="tel" placeholder="05XXXXXXXX" value={r.phone} onChange={set(i, 'phone')} /></label>
                <label>كلمة المرور (8 أحرف على الأقل)
                  <input type="password" required={i === 0 || Boolean(r.name || r.phone)} minLength="8" autoComplete="new-password" value={r.password} onChange={set(i, 'password')} />
                </label>
                {i > 0 && (
                  <div className="seg">
                    {[['driver', 'سائق'], ['admin', 'إدارة']].map(([v, l]) => (
                      <button type="button" key={v} className={r.role === v ? 'on' : ''} onClick={() => setRows(rows.map((x, j) => (j === i ? { ...x, role: v } : x)))}>{l}</button>
                    ))}
                  </div>
                )}
              </fieldset>
            ))}
            <ErrorBox error={error} />
            <button className="btn primary" disabled={busy}>إنشاء المستخدمين</button>
          </form>
        )}
      </main>
    </div>
  );
}

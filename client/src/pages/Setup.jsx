import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useApi, useSubmit, ErrorBox, Loading } from '../lib.jsx';
import { translate as t, LangToggle } from '../i18n.jsx';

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
      <header className="hero"><div className="hero-lang"><LangToggle /></div><h1>{t('💧 بسمة')}</h1><p>{t('الإعداد الأول — إنشاء المستخدمين')}</p></header>
      <main className="card narrow">
        {done ? (
          <div className="stack">
            <p className="alert ok">{t('تم إنشاء {n} مستخدم ✅', { n: done.created.length })}</p>
            <ul>{done.created.map((u) => <li key={u.phone}>{u.name} — {u.phone} — {u.role === 'admin' ? t('إدارة') : t('سائق')}</li>)}</ul>
            <Link className="btn primary" to="/login">{t('تسجيل الدخول')}</Link>
          </div>
        ) : !status.needed ? (
          <div className="stack center">
            <p>{t('تم الإعداد مسبقًا. أضف مستخدمين جددًا من صفحة «المستخدمون» بعد تسجيل الدخول.')}</p>
            <Link className="btn primary" to="/login">{t('تسجيل الدخول')}</Link>
          </div>
        ) : (
          <form className="form" onSubmit={submit}>
            <label>{t('رمز الإعداد')}<input required dir="ltr" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} /></label>
            {rows.map((r, i) => (
              <fieldset key={i} className="card form">
                <legend>{i === 0 ? t('المستخدم 1 — مدير النظام (مطلوب)') : t('المستخدم {n} (اختياري)', { n: i + 1 })}</legend>
                <label>{t('الاسم')}<input required={i === 0} value={r.name} onChange={set(i, 'name')} /></label>
                <label>{t('الجوال (اسم الدخول)')}<input required={i === 0} inputMode="tel" placeholder="05XXXXXXXX" value={r.phone} onChange={set(i, 'phone')} /></label>
                <label>{t('كلمة المرور (8 أحرف على الأقل)')}
                  <input type="password" required={i === 0 || Boolean(r.name || r.phone)} minLength="8" autoComplete="new-password" value={r.password} onChange={set(i, 'password')} />
                </label>
                {i > 0 && (
                  <div className="seg">
                    {[['driver', t('سائق')], ['admin', t('إدارة')]].map(([v, l]) => (
                      <button type="button" key={v} className={r.role === v ? 'on' : ''} onClick={() => setRows(rows.map((x, j) => (j === i ? { ...x, role: v } : x)))}>{l}</button>
                    ))}
                  </div>
                )}
              </fieldset>
            ))}
            <ErrorBox error={error} />
            <button className="btn primary" disabled={busy}>{t('إنشاء المستخدمين')}</button>
          </form>
        )}
      </main>
    </div>
  );
}

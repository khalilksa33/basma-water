import { useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { api, useApi, useAuth, useSubmit, ErrorBox } from '../lib.jsx';
import { translate as t, LangToggle } from '../i18n.jsx';

export default function Login() {
  const { user, setUser } = useAuth();
  const loc = useLocation();
  const [setup] = useApi('/setup/status');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [submit, busy, error] = useSubmit(async (e) => {
    e.preventDefault();
    setUser(await api('POST', '/auth/login', { phone, password }));
  });
  if (user) {
    // back to the page they were opening, if it is one their role may see
    const from = loc.state?.from || '';
    const home = user.role === 'admin' ? '/admin' : '/driver';
    return <Navigate to={from.startsWith(home) ? from : home} replace />;
  }
  return (
    <div className="public">
      <header className="hero"><div className="hero-lang"><LangToggle /></div><h1>{t('💧 بسمة')}</h1><p>{t('دخول الإدارة والسائقين')}</p></header>
      <form className="card narrow form" onSubmit={submit}>
        <label>{t('رقم الجوال')}<input inputMode="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="username" /></label>
        <label>{t('كلمة المرور')}<input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></label>
        <ErrorBox error={error} />
        <button className="btn primary" disabled={busy}>{t('دخول')}</button>
        <p className="center small"><Link to="/">{t('← الصفحة الرئيسية')}</Link></p>
        {setup?.needed && <p className="center small"><Link to="/setup">{t('الإعداد الأول: إنشاء حساب المدير والمستخدمين')}</Link></p>}
      </form>
    </div>
  );
}

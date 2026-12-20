import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { api, useApi, useAuth, useSubmit, ErrorBox } from '../lib.jsx';

export default function Login() {
  const { user, setUser } = useAuth();
  const [setup] = useApi('/setup/status');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [submit, busy, error] = useSubmit(async (e) => {
    e.preventDefault();
    setUser(await api('POST', '/auth/login', { phone, password }));
  });
  if (user) return <Navigate to={user.role === 'admin' ? '/admin' : '/driver'} replace />;
  return (
    <div className="public">
      <header className="hero"><h1>💧 بسمة</h1><p>دخول الإدارة والسائقين</p></header>
      <form className="card narrow form" onSubmit={submit}>
        <label>رقم الجوال<input inputMode="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="username" /></label>
        <label>كلمة المرور<input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></label>
        <ErrorBox error={error} />
        <button className="btn primary" disabled={busy}>دخول</button>
        {setup?.needed && <p className="center small"><Link to="/setup">الإعداد الأول: إنشاء حساب المدير والمستخدمين</Link></p>}
      </form>
    </div>
  );
}

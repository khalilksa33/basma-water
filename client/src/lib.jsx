import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { translate, currentLang, useT } from './i18n.jsx';

export { useT };

export async function api(method, url, body) {
  const res = await fetch(`/api${url}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(data?.error || 'حدث خطأ');
    err.status = res.status;
    throw err;
  }
  return data;
}

/** Load data from a GET endpoint; returns [data, reload, error] */
export function useApi(url) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(() => {
    if (!url) return;
    api('GET', url).then((d) => { setData(d); setError(null); }).catch(setError);
  }, [url]);
  useEffect(load, [load]);
  return [data, load, error];
}

const AuthCtx = createContext(null);
export function AuthProvider({ children }) {
  const [user, setUser] = useState(undefined);
  useEffect(() => { api('GET', '/auth/me').then(setUser).catch(() => setUser(null)); }, []);
  return <AuthCtx.Provider value={{ user, setUser }}>{children}</AuthCtx.Provider>;
}
export const useAuth = () => useContext(AuthCtx);

const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
export const sar = (n) => (currentLang() === 'en' ? `SAR ${nf.format(Number(n) || 0)}` : `${nf.format(Number(n) || 0)} ر.س`);
export const fmt = (n) => nf.format(Number(n) || 0);

export function todayRiyadh() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(new Date());
}

const labels = (map) => new Proxy(map, { get: (m, k) => translate(m[k]) });
export const statusLabel = labels({ new: 'جديد', assigned: 'مع السائق', delivered: 'مُسلَّم', cancelled: 'ملغي' });
export const slotLabel = labels({ asap: 'بأسرع وقت', morning: 'صباحًا (8–12)', afternoon: 'بعد الظهر (12–5)', evening: 'مساءً (5–10)' });
export const payLabel = labels({ cash: 'كاش', transfer: 'تحويل' });
export const Stars = ({ n }) => <span className="stars" aria-label={`${n}/5`}>{'★'.repeat(n)}<span className="off">{'★'.repeat(5 - n)}</span></span>;
export const sourceLabel = labels({ phone: 'اتصال', whatsapp: 'واتساب', web: 'الموقع الإلكتروني', walkin: 'مباشر', excel: 'إكسل', subscription: 'اشتراك' });
export const levelLabel = labels({ ok: 'ضمن المهلة', yellow: 'أكثر من أسبوع', orange: 'أسبوعان فأكثر', red: '30 يوم فأكثر' });

export const waLink = (phone, text = '') =>
  phone ? `https://wa.me/966${String(phone).replace(/^0/, '')}${text ? `?text=${encodeURIComponent(text)}` : ''}` : null;
export const telLink = (phone) => (phone ? `tel:${phone}` : null);

export function ErrorBox({ error }) {
  if (!error) return null;
  return <div className="alert">{translate(error.message || String(error))}</div>;
}

export function Loading() {
  return <div className="muted pad">{translate('جارٍ التحميل…')}</div>;
}

export function Badge({ children, tone = 'gray' }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

export const statusTone = { new: 'blue', assigned: 'yellow', delivered: 'green', cancelled: 'gray' };
export const levelTone = { ok: 'green', yellow: 'yellow', orange: 'orange', red: 'red' };

/** Submit helper: disables while busy, shows errors */
export function useSubmit(fn) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const run = async (...args) => {
    setBusy(true); setError(null);
    try { return await fn(...args); } catch (e) { setError(e); return undefined; } finally { setBusy(false); }
  };
  return [run, busy, error];
}

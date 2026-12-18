const TZ = 'Asia/Riyadh';

/** 'YYYY-MM-DD' in Riyadh time */
export function today(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** 'YYYY-MM-DD HH:MM:SS' in Riyadh time */
export function now(d = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).formatToParts(d).map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}

export function daysBetween(fromYmd, toYmd = today()) {
  if (!fromYmd) return null;
  const a = Date.UTC(...fromYmd.slice(0, 10).split('-').map((n, i) => Number(n) - (i === 1 ? 1 : 0)));
  const b = Date.UTC(...toYmd.slice(0, 10).split('-').map((n, i) => Number(n) - (i === 1 ? 1 : 0)));
  return Math.round((b - a) / 86400000);
}

export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/** Normalise Saudi mobile numbers to 05XXXXXXXX where possible */
export function normPhone(p) {
  if (!p) return null;
  let s = String(p).replace(/[^\d+]/g, '');
  if (s.startsWith('+966')) s = '0' + s.slice(4);
  else if (s.startsWith('00966')) s = '0' + s.slice(5);
  else if (s.startsWith('966') && s.length === 12) s = '0' + s.slice(3);
  else if (s.startsWith('5') && s.length === 9) s = '0' + s;
  return s || null;
}

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function int(v, name, { min = 0 } = {}) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min) throw new HttpError(400, `${name} غير صالح`);
  return n;
}

export function num(v, name, { min = 0 } = {}) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min) throw new HttpError(400, `${name} غير صالح`);
  return round2(n);
}

export function str(v, name, { max = 255, required = false } = {}) {
  const s = v == null ? '' : String(v).trim();
  if (required && !s) throw new HttpError(400, `${name} مطلوب`);
  if (s.length > max) throw new HttpError(400, `${name} طويل جدًا`);
  return s || null;
}

export function ymd(v, name) {
  if (v == null || v === '') return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v))) throw new HttpError(400, `${name} غير صالح`);
  return String(v);
}

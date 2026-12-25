// Drawn product pictures and icons, used when a product has no photo yet.
import { useId } from 'react';

export function Gallon({ tint = '#2a8bd6', label = '' }) {
  const g = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 120 150" role="img" aria-label={label || 'gallon'} className="art">
      <defs>
        <linearGradient id={`w${g}`} x1="0" x2="1">
          <stop offset="0" stopColor={tint} stopOpacity=".95" />
          <stop offset=".55" stopColor="#8fd0ff" stopOpacity=".9" />
          <stop offset="1" stopColor={tint} stopOpacity=".95" />
        </linearGradient>
      </defs>
      <ellipse cx="60" cy="143" rx="40" ry="5" fill="#0b5cab" opacity=".12" />
      <rect x="49" y="4" width="22" height="12" rx="3" fill="#0b5cab" />
      <path d="M52 16h16v10c0 4 10 8 18 12 8 4 12 10 12 18v70c0 9-7 15-16 15H38c-9 0-16-6-16-15V56c0-8 4-14 12-18 8-4 18-8 18-12z" fill={`url(#w${g})`} stroke="#0b5cab" strokeWidth="2.5" />
      <path d="M24 66h72M24 96h72M24 124h72" stroke="#ffffff" strokeOpacity=".55" strokeWidth="3" />
      <rect x="34" y="72" width="52" height="20" rx="5" fill="#ffffff" opacity=".92" />
      <path d="M60 76c-3 4-5 7-5 9a5 5 0 0 0 10 0c0-2-2-5-5-9z" fill={tint} />
      <path d="M33 46c4-3 8-5 12-6" stroke="#fff" strokeOpacity=".8" strokeWidth="4" strokeLinecap="round" fill="none" />
    </svg>
  );
}

export function Carton({ label = '' }) {
  return (
    <svg viewBox="0 0 140 150" role="img" aria-label={label || 'carton'} className="art">
      <ellipse cx="70" cy="143" rx="54" ry="5" fill="#0b5cab" opacity=".12" />
      {[30, 52, 74, 96].map((x, i) => (
        <g key={x} transform={`translate(${x} ${i % 2 ? 12 : 8})`}>
          <rect x="4" y="0" width="8" height="6" rx="1.5" fill="#0b5cab" />
          <path d="M4 6h8v6c4 3 6 6 6 10v34H-2V22c0-4 2-7 6-10z" fill="#bfe6ff" stroke="#0b5cab" strokeWidth="1.5" />
        </g>
      ))}
      <path d="M14 60l56-14 56 14v76H14z" fill="#d8a96b" stroke="#8a5a24" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M14 60l56 14 56-14M70 74v62" stroke="#8a5a24" strokeWidth="2.5" fill="none" />
      <rect x="28" y="90" width="30" height="22" rx="3" fill="#fff" opacity=".85" />
      <path d="M43 94c-3 4-5 7-5 9a5 5 0 0 0 10 0c0-2-2-5-5-9z" fill="#2a8bd6" />
    </svg>
  );
}

export function Bottle({ label = '' }) {
  return (
    <svg viewBox="0 0 80 150" role="img" aria-label={label || 'bottle'} className="art">
      <ellipse cx="40" cy="143" rx="22" ry="4" fill="#0b5cab" opacity=".12" />
      <rect x="31" y="6" width="18" height="12" rx="3" fill="#0b5cab" />
      <path d="M33 18h14v12c8 5 13 11 13 20v80c0 6-5 10-11 10H31c-6 0-11-4-11-10V50c0-9 5-15 13-20z" fill="#cdeeff" stroke="#0b5cab" strokeWidth="2.5" />
      <rect x="22" y="70" width="36" height="30" fill="#2a8bd6" />
      <path d="M40 77c-3 4-5 7-5 9a5 5 0 0 0 10 0c0-2-2-5-5-9z" fill="#fff" />
    </svg>
  );
}

export function productKind(p) {
  if (p.returnable) return 'gallon';
  if (/كرتون|carton|box|pack/i.test(p.name || '')) return 'carton';
  return 'bottle';
}

/** Photo when uploaded, otherwise a drawn picture that fits the product */
export function ProductImg({ p, className = '' }) {
  if (p.image_url) return <img className={`pimg ${className}`} src={p.image_url} alt={p.name} loading="lazy" />;
  const k = productKind(p);
  const tint = /منهل|manhal/i.test(p.name || '') ? '#0D9488' : '#2a8bd6';
  return (
    <span className={`pimg ${className}`}>
      {k === 'gallon' ? <Gallon tint={tint} label={p.name} /> : k === 'carton' ? <Carton label={p.name} /> : <Bottle label={p.name} />}
    </span>
  );
}

/** Resize a picked photo in the browser so uploads stay small (≤ max px, WebP, JPEG fallback). */
export function resizeImage(file, max = 800) {
  return new Promise((resolve, reject) => {
    if (!/^image\//.test(file.type)) { reject(new Error('اختر ملف صورة')); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      let data = c.toDataURL('image/webp', 0.85);
      if (!data.startsWith('data:image/webp')) data = c.toDataURL('image/jpeg', 0.85);
      resolve(data);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('تعذّر قراءة الصورة')); };
    img.src = url;
  });
}

// small line icons for the landing page
const I = (d, extra = null) => (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="ico" aria-hidden="true" {...props}>
    {d.map((x) => <path key={x} d={x} />)}{extra}
  </svg>
);
export const Icons = {
  truck: I(['M3 6h11v9H3z', 'M14 9h4l3 3v3h-7', 'M6.5 18.5a1.5 1.5 0 1 0 0-.01', 'M17.5 18.5a1.5 1.5 0 1 0 0-.01']),
  drop: I(['M12 3c-4 5-6 8.5-6 11a6 6 0 0 0 12 0c0-2.5-2-6-6-11z', 'M9.5 14.5a2.5 2.5 0 0 0 2.5 2.5']),
  tag: I(['M3 12V4h8l9 9-8 8z', 'M7.5 7.5h.01']),
  repeat: I(['M17 2l3 3-3 3', 'M4 11V9a4 4 0 0 1 4-4h12', 'M7 22l-3-3 3-3', 'M20 13v2a4 4 0 0 1-4 4H4']),
  gift: I(['M4 11h16v10H4z', 'M3 7h18v4H3z', 'M12 7v14', 'M12 7c-2-4-6-4-6-1.5S9 7 12 7c3 0 6 .5 6-1.5S14 3 12 7']),
  ticket: I(['M3 8a2 2 0 0 0 0 4v4h18v-4a2 2 0 0 1 0-4V4H3z', 'M14 4v12']),
  phone: I(['M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2']),
  cash: I(['M2 6h20v12H2z', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6', 'M6 12h.01M18 12h.01']),
  pin: I(['M12 21s-7-6.5-7-12a7 7 0 0 1 14 0c0 5.5-7 12-7 12z', 'M12 11.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5']),
  cart: I(['M3 4h2l2.5 11h11L21 8H6.5', 'M9 20h.01M18 20h.01']),
  search: I(['M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14', 'M21 21l-5-5']),
  chat: I(['M4 5h16v11H9l-5 4z']),
  home: I(['M3 11l9-7 9 7', 'M5 10v10h14V10']),
  building: I(['M4 21V4h10v17', 'M14 9h6v12', 'M8 8h2M8 12h2M8 16h2M17 13h.01M17 17h.01']),
  user: I(['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8', 'M4 21a8 8 0 0 1 16 0']),
  menu: I(['M4 6h16M4 12h16M4 18h16']),
  dashboard: I(['M3 3h8v8H3z', 'M13 3h8v5h-8z', 'M13 10h8v11h-8z', 'M3 13h8v8H3z']),
  orders: I(['M6 3h12v18H6z', 'M9 7h6M9 11h6M9 15h4']),
  users: I(['M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8', 'M2 21a7 7 0 0 1 14 0', 'M16 3.5a4 4 0 0 1 0 7.5', 'M18 14a6 6 0 0 1 4 7']),
  clock: I(['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18', 'M12 7v5l3 2']),
  box: I(['M3 7l9-4 9 4v10l-9 4-9-4z', 'M3 7l9 4 9-4', 'M12 11v10']),
  receipt: I(['M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z', 'M9 8h6M9 12h6M9 16h3']),
  chart: I(['M4 20V10', 'M10 20V4', 'M16 20v-7', 'M22 20H2']),
  shield: I(['M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', 'M9 12l2 2 4-4']),
  info: I(['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18', 'M12 11v6', 'M12 7.5h.01']),
  help: I(['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18', 'M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.7', 'M12 17h.01']),
  login: I(['M14 4h5v16h-5', 'M10 8l4 4-4 4', 'M14 12H3']),
  bolt: I(['M13 2L4 14h7l-1 8 9-12h-7z']),
  van: I(['M2 7h12v9H2z', 'M14 10h4l4 3v3h-8', 'M6 19a2 2 0 1 0 0-.01', 'M18 19a2 2 0 1 0 0-.01', 'M5 10h6']),
  close: I(['M6 6l12 12M18 6L6 18']),
};

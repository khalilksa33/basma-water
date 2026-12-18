import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, sar, useApi, useSubmit, ErrorBox } from '../lib.jsx';

export default function PublicOrder() {
  const [products] = useApi('/public/products');
  const [f, setF] = useState({ name: '', phone: '', district: '', address: '', product_id: '', qty: 2, notes: '', website: '' });
  const [done, setDone] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const [submit, busy, error] = useSubmit(async (e) => {
    e.preventDefault();
    const r = await api('POST', '/public/order', { ...f, product_id: f.product_id || products?.[0]?.id });
    setDone(r);
  });
  const product = products?.find((p) => String(p.id) === String(f.product_id)) || products?.[0];

  return (
    <div className="public">
      <header className="hero">
        <h1>💧 مياه بسمة</h1>
        <p>اطلب مياهك ونوصلها لباب بيتك في الرياض</p>
      </header>
      <main className="card narrow">
        {done ? (
          <div className="center">
            <h2>تم استلام طلبك ✅</h2>
            <p>رقم الطلب <strong>{done.number}</strong> — الإجمالي {sar(done.total)}</p>
            <p className="muted">بنتواصل معك لتأكيد موعد التوصيل. الدفع عند الاستلام كاش أو تحويل.</p>
            <button className="btn" onClick={() => { setDone(null); }}>طلب جديد</button>
          </div>
        ) : (
          <form onSubmit={submit} className="form">
            <label>الاسم<input required value={f.name} onChange={set('name')} autoComplete="name" /></label>
            <label>رقم الجوال<input required inputMode="tel" placeholder="05XXXXXXXX" value={f.phone} onChange={set('phone')} autoComplete="tel" /></label>
            <label>الحي<input required value={f.district} onChange={set('district')} /></label>
            <label>العنوان أو وصف الموقع<input value={f.address} onChange={set('address')} /></label>
            <div className="row2">
              <label>الصنف
                <select value={f.product_id || product?.id || ''} onChange={set('product_id')}>
                  {products?.map((p) => <option key={p.id} value={p.id}>{p.name} — {sar(p.unit_price)}</option>)}
                </select>
              </label>
              <label>الكمية<input type="number" min="1" max="500" required value={f.qty} onChange={set('qty')} /></label>
            </div>
            <label>ملاحظات<textarea rows="2" value={f.notes} onChange={set('notes')} /></label>
            <input className="hp" tabIndex="-1" autoComplete="off" value={f.website} onChange={set('website')} aria-hidden="true" />
            {product && <p className="total">الإجمالي: {sar(product.unit_price * (Number(f.qty) || 0))}</p>}
            <ErrorBox error={error} />
            <button className="btn primary" disabled={busy}>{busy ? 'جارٍ الإرسال…' : 'أرسل الطلب'}</button>
            <p className="muted small center">الدفع عند الاستلام — كاش أو تحويل بنكي</p>
          </form>
        )}
      </main>
      <footer className="center small muted pad"><Link to="/login">دخول الموظفين</Link></footer>
    </div>
  );
}

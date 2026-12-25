import { Link } from 'react-router-dom';
import { api, useApi, useSubmit, sar, fmt, Loading, ErrorBox, Badge, levelTone, levelLabel } from '../lib.jsx';
import { translate as t } from '../i18n.jsx';

function Stat({ label, value, to, tone }) {
  const body = <><div className="stat-label">{label}</div><div className={`stat-value ${tone || ''}`}>{value}</div></>;
  return to ? <Link to={to} className="stat">{body}</Link> : <div className="stat">{body}</div>;
}

function SampleData({ onChanged }) {
  const [st, reload] = useApi('/admin/sample');
  const [load, busy, error] = useSubmit(async () => {
    await api('POST', '/admin/sample'); reload(); onChanged();
  });
  const [clear, busy2, error2] = useSubmit(async () => {
    if (!window.confirm(t('مسح كل البيانات التجريبية؟ بياناتك الحقيقية لن تتأثر.'))) return;
    await api('DELETE', '/admin/sample'); reload(); onChanged();
  });
  if (!st) return null;
  return st.loaded ? (
    <div className="sample-bar on">
      <span>🧪 {t('البيانات التجريبية ظاهرة ({n} سجل) — مُعلّمة بكلمة «تجريبي».', { n: st.total })}</span>
      <button className="btn small" disabled={busy2} onClick={() => clear()}>{busy2 ? t('جارٍ المسح…') : t('مسح البيانات التجريبية')}</button>
      <ErrorBox error={error2} />
    </div>
  ) : (
    <div className="sample-bar">
      <span>🧪 {t('جرّب كل الأقسام ببيانات تجريبية: عملاء وسائقون وطلبات وكوبونات واشتراكات وحمولات. تُمسح بضغطة.')}</span>
      <button className="btn small" disabled={busy} onClick={() => load()}>{busy ? t('جارٍ التحميل…') : t('تحميل بيانات تجريبية')}</button>
      <ErrorBox error={error} />
    </div>
  );
}

export default function Dashboard() {
  const [d, reloadD, error] = useApi('/dashboard');
  if (error) return <ErrorBox error={error} />;
  if (!d) return <Loading />;
  const open = (d.open_orders.new || 0) + (d.open_orders.assigned || 0);
  return (
    <div className="stack">
      <SampleData onChanged={reloadD} />
      <div className="actions">
        <Link className="btn primary" to="/admin/orders/new">{t('+ طلب جديد')}</Link>
        <Link className="btn" to="/admin/orders?status=open">{t('طلبات مفتوحة ({n})', { n: open })}</Link>
      </div>
      <h3>{t('اليوم')}</h3>
      <div className="stats">
        <Stat label={t('المبيعات')} value={sar(d.today.sales)} />
        <Stat label={t('طلبات مُسلَّمة')} value={fmt(d.today.orders)} />
        <Stat label={t('كاش')} value={sar(d.today.cash)} />
        <Stat label={t('حوالات')} value={sar(d.today.transfer)} />
      </div>
      <h3>{t('هذا الشهر')}</h3>
      <div className="stats">
        <Stat label={t('المبيعات')} value={sar(d.month.sales)} />
        <Stat label={t('الربح الإجمالي')} value={sar(d.month.gross_profit)} />
        <Stat label={t('المصروفات')} value={sar(d.month.expenses)} to="/admin/expenses" />
        <Stat label={t('صافي الربح')} value={sar(d.month.net_profit)} tone={d.month.net_profit < 0 ? 'neg' : 'pos'} />
        <Stat label={t('الكاش مع السائقين')} value={sar(d.cash_with_drivers)} to="/admin/cash" />
        <Stat label={t('مديونية العملاء')} value={sar(d.total_debt)} to="/admin/debts" tone={d.total_debt > 0 ? 'neg' : ''} />
      </div>

      <h3>{t('الكوبونات والاشتراكات')}</h3>
      <div className="stats">
        <Stat label={t('كوبونات لدى العملاء')} value={fmt(d.coupons.outstanding)} />
        <Stat label={t('دفاتر مباعة هذا الشهر')} value={`${fmt(d.coupons.booklets_month)} · ${sar(d.coupons.sold_month)}`} to="/admin/offers" />
        <Stat label={t('اشتراكات فعّالة')} value={fmt(d.subscriptions.active)} to="/admin/subscriptions" />
        <Stat label={t('بانتظار التأكيد')} value={fmt(d.subscriptions.pending)} to="/admin/subscriptions?status=pending" tone={d.subscriptions.pending ? 'neg' : ''} />
        <Stat label={t('تقييم العملاء هذا الشهر')} value={d.rating?.avg ? `⭐ ${d.rating.avg} (${d.rating.n})` : '—'} to="/admin/drivers" tone={d.rating?.low ? 'neg' : ''} />
      </div>

      <h3>{t('المخزون')}</h3>
      <div className="stats">
        {d.products.map((p) => (
          <Stat key={p.id} label={p.name} value={fmt(p.stock)} to="/admin/products" tone={p.stock <= d.low_stock ? 'neg' : ''} />
        ))}
      </div>
      {d.products.some((p) => p.stock < 0) && (
        <div className="alert warn">{t('رصيد سالب: لم يُسجَّل رصيد أول المدة أو المشتريات. سجّل جردًا من صفحة المخزون.')}</div>
      )}

      <h3>{t('أقدم المديونيات')}</h3>
      {d.debtors.length === 0 ? <p className="muted">{t('لا توجد مديونيات 🎉')}</p> : (
        <div className="list">
          {d.debtors.map((c) => (
            <Link key={c.id} to={`/admin/customers/${c.id}`} className="item">
              <div><strong>{c.name}</strong> <span className="muted small">{c.code} · {c.district}</span></div>
              <div className="item-end">
                <strong>{sar(c.balance)}</strong>
                <Badge tone={levelTone[c.level]}>{t('{n} يوم · {level}', { n: c.days_since, level: levelLabel[c.level] })}</Badge>
              </div>
            </Link>
          ))}
        </div>
      )}

      <h3>{t('أعلى العملاء سحبًا')}</h3>
      <div className="list">
        {d.top_customers.map((c) => (
          <Link key={c.id} to={`/admin/customers/${c.id}`} className="item">
            <div><strong>{c.name}</strong> <span className="muted small">{c.district}</span></div>
            <strong>{sar(c.billed)}</strong>
          </Link>
        ))}
      </div>
    </div>
  );
}

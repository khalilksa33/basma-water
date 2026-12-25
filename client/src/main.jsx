import { Component, StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AuthProvider, Loading, api, useAuth } from './lib.jsx';
import { LangProvider, LangToggle, translate as t } from './i18n.jsx';
import './styles.css';
import PublicOrder from './pages/PublicOrder.jsx';
import Login from './pages/Login.jsx';
import Setup from './pages/Setup.jsx';
import Dashboard from './pages/Dashboard.jsx';
import { OrdersList, NewOrder, OrderDetail } from './pages/Orders.jsx';
import { CustomersList, CustomerDetail, Debts } from './pages/Customers.jsx';
import { Products, Purchases, Expenses, Cash, Users, Reports } from './pages/Admin.jsx';
import { DriverHome, DriverDelivery, DriverCash } from './pages/Driver.jsx';
import { Bundles, Subscriptions } from './pages/Plans.jsx';
import { DriversList, DriverProfile } from './pages/Drivers.jsx';
import { QuickSale, VanLoads } from './pages/Quick.jsx';
import { Icons } from './art.jsx';

function RequireRole({ role }) {
  const { user } = useAuth();
  const loc = useLocation();
  if (user === undefined) return <Loading />;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />;
  if (role === 'admin' && user.role !== 'admin') return <Navigate to="/driver" replace />;
  return <Outlet />;
}

/** On phones, tables with more than 3 columns become stacked cards: label each cell with its column title. */
function useResponsiveTables() {
  useEffect(() => {
    let raf = 0;
    const label = () => {
      raf = 0;
      for (const tbl of document.querySelectorAll('table.tbl, table.xl-table')) {
        const heads = [...tbl.querySelectorAll('thead th')].map((th) => th.textContent.trim());
        if (heads.length > 3) tbl.classList.add('rtbl'); else tbl.classList.remove('rtbl');
        for (const tr of tbl.querySelectorAll('tbody tr, tfoot tr')) {
          [...tr.children].forEach((td, i) => { if (heads[i] != null && td.getAttribute('data-label') !== heads[i]) td.setAttribute('data-label', heads[i]); });
        }
      }
    };
    const mo = new MutationObserver(() => { if (!raf) raf = requestAnimationFrame(label); });
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    label();
    return () => { mo.disconnect(); if (raf) cancelAnimationFrame(raf); };
  }, []);
}

function Shell({ links }) {
  useResponsiveTables();
  const { user, setUser } = useAuth();
  const nav = useNavigate();
  // signing out goes to the public home page
  const logout = async () => { try { await api('POST', '/auth/logout'); } finally { setUser(null); nav('/', { replace: true }); } };
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => { setOpen(false); }, [loc.pathname]);
  useEffect(() => {
    if (!open) return undefined;
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open]);
  return (
    <div className={`shell ${open ? 'menu-open' : ''}`}>
      <header className="topbar">
        <button className="burger" aria-label={t('القائمة')} aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? <Icons.close /> : <Icons.menu />}
        </button>
        <strong className="brand">💧 {t('بسمة')}</strong>
        <span className="muted small hide-xs">{user?.name}</span>
        <LangToggle />
        <button className="link" onClick={logout}>{t('خروج')}</button>
      </header>
      <div className="backdrop" onClick={() => setOpen(false)} />
      <nav className="tabs">
        <div className="drawer-user">{user?.name}</div>
        {links.map(([to, label, icon]) => {
          const Ic = Icons[icon];
          return <NavLink key={to} to={to} end={to.split('/').length <= 2}>{Ic && <Ic />}<span>{t(label)}</span></NavLink>;
        })}
      </nav>
      <main className="content"><Outlet /></main>
    </div>
  );
}

const adminLinks = [
  ['/admin', 'الرئيسية', 'dashboard'], ['/admin/orders', 'الطلبات', 'orders'], ['/admin/quick', 'بيع سريع', 'bolt'],
  ['/admin/customers', 'العملاء', 'users'], ['/admin/van', 'حمولة السيارات', 'van'],
  ['/admin/subscriptions', 'الاشتراكات', 'repeat'], ['/admin/offers', 'العروض والكوبونات', 'ticket'], ['/admin/drivers', 'السائقون', 'truck'],
  ['/admin/debts', 'الآجل', 'clock'], ['/admin/cash', 'الكاش', 'cash'], ['/admin/products', 'المخزون', 'box'],
  ['/admin/purchases', 'المشتريات', 'cart'], ['/admin/expenses', 'المصروفات', 'receipt'], ['/admin/reports', 'التقارير', 'chart'],
  ['/admin/users', 'المستخدمون', 'shield'],
];
const driverLinks = [['/driver', 'توصيلاتي', 'truck'], ['/driver/quick', 'بيع سريع', 'bolt'], ['/driver/cash', 'الكاش معي', 'cash'], ['/driver/profile', 'ملفي ومبيعاتي', 'user']];

function App() {
  return (
    <Routes>
      <Route path="/" element={<PublicOrder />} />
      <Route path="/login" element={<Login />} />
      <Route path="/setup" element={<Setup />} />
      <Route element={<RequireRole role="admin" />}>
        <Route path="/admin" element={<Shell links={adminLinks} />}>
          <Route index element={<Dashboard />} />
          <Route path="orders" element={<OrdersList />} />
          <Route path="orders/new" element={<NewOrder />} />
          <Route path="orders/:id" element={<OrderDetail />} />
          <Route path="customers" element={<CustomersList />} />
          <Route path="customers/:id" element={<CustomerDetail />} />
          <Route path="debts" element={<Debts />} />
          <Route path="subscriptions" element={<Subscriptions />} />
          <Route path="offers" element={<Bundles />} />
          <Route path="drivers" element={<DriversList />} />
          <Route path="quick" element={<QuickSale />} />
          <Route path="van" element={<VanLoads />} />
          <Route path="drivers/:id" element={<DriverProfile />} />
          <Route path="cash" element={<Cash />} />
          <Route path="products" element={<Products />} />
          <Route path="purchases" element={<Purchases />} />
          <Route path="expenses" element={<Expenses />} />
          <Route path="reports" element={<Reports />} />
          <Route path="users" element={<Users />} />
        </Route>
      </Route>
      <Route element={<RequireRole role="driver" />}>
        <Route path="/driver" element={<Shell links={driverLinks} />}>
          <Route index element={<DriverHome />} />
          <Route path="orders/:id" element={<DriverDelivery />} />
          <Route path="cash" element={<DriverCash />} />
          <Route path="profile" element={<DriverProfile self />} />
          <Route path="quick" element={<QuickSale />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

/** Shows a message with a reload button instead of a blank page if anything crashes */
class ErrorBoundary extends Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error) { console.error(error); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="public"><main className="card narrow center stack" style={{ marginTop: '2rem' }}>
        <h2>{t('حدث خطأ في الصفحة')}</h2>
        <p className="muted">{t('إذا كانت ترجمة Google في المتصفح مفعّلة لهذا الموقع فأوقفها — للتطبيق زر لغة خاص به.')}</p>
        <button className="btn primary" onClick={() => window.location.reload()}>{t('إعادة التحميل')}</button>
      </main></div>
    );
  }
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <LangProvider><AuthProvider><App /></AuthProvider></LangProvider>
      </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>,
);

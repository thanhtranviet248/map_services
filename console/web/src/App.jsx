import { useEffect, useState } from 'react';
import { api, usePath, go, Link } from './api.js';
import Login from './pages/Login.jsx';
import Account from './pages/Account.jsx';
import Docs from './pages/Docs.jsx';
import AdminDashboard from './pages/AdminDashboard.jsx';
import Customers from './pages/Customers.jsx';
import CustomerDetail from './pages/CustomerDetail.jsx';
import Audit from './pages/Audit.jsx';
import Overview from './pages/Overview.jsx';
import MyKeys from './pages/MyKeys.jsx';
import MyUsage from './pages/MyUsage.jsx';

const ADMIN_NAV = [['/', 'Dashboard'], ['/customers', 'Khách hàng'], ['/audit', 'Nhật ký'], ['/docs', 'Tài liệu API']];
const CUSTOMER_NAV = [['/', 'Tổng quan'], ['/keys', 'API keys'], ['/usage', 'Thống kê'], ['/docs', 'Tài liệu API']];

export default function App() {
  const path = usePath();
  const [config, setConfig] = useState(null);
  const [me, setMe] = useState(undefined); // undefined = đang tải, null = chưa đăng nhập

  const loadMe = () => api('/api/auth/me').then(setMe, () => setMe(null));
  useEffect(() => {
    api('/api/config').then(setConfig, () => setConfig({ gateway: 'http://localhost:8000', tiers: {}, tierLabels: {}, services: [] }));
    loadMe();
    const f = () => setMe(null);
    addEventListener('session-expired', f);
    return () => removeEventListener('session-expired', f);
  }, []);

  if (!config || me === undefined) return <div className="boot">Đang tải…</div>;

  const logout = async () => { await api('/api/auth/logout', { method: 'POST' }); setMe(null); go('/'); };

  if (path.startsWith('/docs')) {
    return <Shell me={me} logout={logout} path={path}><Docs config={config} /></Shell>;
  }
  if (!me) return <Login onLogin={loadMe} />;
  if (me.must_change_password) {
    return <Shell me={me} logout={logout} path={path} noNav><Account forced onDone={loadMe} /></Shell>;
  }

  const isAdmin = me.role === 'admin';
  let page;
  if (path === '/account') page = <Account onDone={loadMe} />;
  else if (isAdmin) {
    const m = path.match(/^\/customers\/(\d+)/);
    if (m) page = <CustomerDetail id={+m[1]} config={config} />;
    else if (path === '/customers') page = <Customers config={config} />;
    else if (path === '/audit') page = <Audit />;
    else page = <AdminDashboard />;
  } else {
    if (path === '/keys') page = <MyKeys config={config} />;
    else if (path === '/usage') page = <MyUsage />;
    else page = <Overview config={config} me={me} />;
  }
  return <Shell me={me} logout={logout} path={path}>{page}</Shell>;
}

function Shell({ me, logout, path, children, noNav }) {
  const nav = !me || noNav ? [] : me.role === 'admin' ? ADMIN_NAV : CUSTOMER_NAV;
  const active = (to) => (to === '/' ? path === '/' : path.startsWith(to));
  return (
    <div className="shell">
      <header className="top">
        <Link to="/" className="brand"><span className="logo">◆</span> Map API Console</Link>
        <nav>{nav.map(([to, l]) => <Link key={to} to={to} className={active(to) ? 'on' : ''}>{l}</Link>)}</nav>
        <div className="who">
          {me ? (
            <>
              <span className="muted small">{me.role === 'admin' ? 'Quản trị' : me.customer?.name}</span>
              <Link to="/account" className="small">{me.email}</Link>
              <button className="btn sm ghost" onClick={logout}>Đăng xuất</button>
            </>
          ) : <Link to="/" className="btn sm">Đăng nhập</Link>}
        </div>
      </header>
      <main>{children}</main>
    </div>
  );
}

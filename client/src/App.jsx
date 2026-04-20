import { useCallback, useEffect, useMemo, useState } from 'react';
import { Sidebar } from './sidebar.jsx';
import { Topbar } from './topbar.jsx';
import { CommandPalette } from './palette.jsx';
import { TweaksPanel } from './tweaks.jsx';
import { useAuth } from './auth.jsx';
import { api } from './api.js';
import { Icon } from './icons.jsx';

import { DashboardPage } from './pages/Dashboard.jsx';
import { OrdersPage }    from './pages/Orders.jsx';
import { NewOrderPage }  from './pages/NewOrder.jsx';
import { ScanPage }      from './pages/Scan.jsx';
import { LabelPrintPage } from './pages/Label.jsx';
import { TrackPage }     from './pages/Track.jsx';
import { ApprovePage }   from './pages/Approve.jsx';
import { LoginPage }     from './pages/Login.jsx';
import { OrderDetail }   from './pages/Detail.jsx';
import { BranchesPage }  from './pages/Branches.jsx';
import { UsersPage }     from './pages/Users.jsx';
import { MonitorPage }   from './pages/Monitor.jsx';
import { ControlTowerPage } from './pages/ControlTower.jsx';
import { WorkflowMapPage } from './pages/WorkflowMap.jsx';
import { ChangePasswordPage } from './pages/ChangePassword.jsx';

const DEFAULT_TWEAKS = {
  accent: 'indigo',
  accentColor: 'oklch(0.55 0.19 270)',
  rowH: 36,
  sidebarW: 224,
};

// Match /track and /track/<number> so the page can be shared publicly.
function parseTrackPath() {
  if (typeof window === 'undefined') return null;
  const m = window.location.pathname.match(/^\/track(?:\/([A-Za-z0-9-]+))?\/?$/);
  if (!m) return null;
  return { number: m[1] || null };
}

// Match /approve/<32-hex-token>. Same pattern as /track — the token is
// the capability, so the route renders outside the auth gate.
function parseApprovePath() {
  if (typeof window === 'undefined') return null;
  const m = window.location.pathname.match(/^\/approve\/([a-f0-9]{32})\/?$/i);
  if (!m) return null;
  return { token: m[1] };
}

export default function App() {
  const { user, loading } = useAuth();
  const [trackRoute, setTrackRoute] = useState(parseTrackPath());
  const [approveRoute, setApproveRoute] = useState(parseApprovePath());
  const [lang, setLang] = useState(() => localStorage.getItem('wb:lang') || 'en');

  // Track + approve pages are public — render before any auth gate.
  useEffect(() => {
    const onPop = () => {
      setTrackRoute(parseTrackPath());
      setApproveRoute(parseApprovePath());
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-dir', lang === 'ar' ? 'rtl' : 'ltr');
    document.documentElement.setAttribute('lang', lang);
    localStorage.setItem('wb:lang', lang);
  }, [lang]);

  if (approveRoute) {
    return (
      <div>
        <ApprovePage lang={lang} token={approveRoute.token}/>
        <button className="btn btn-sm"
                style={{ position: 'fixed', top: 16, right: 16, zIndex: 50 }}
                onClick={() => setLang(lang === 'en' ? 'ar' : 'en')}>
          <Icon.Globe size={12}/> {lang === 'en' ? 'عربي' : 'EN'}
        </button>
      </div>
    );
  }

  if (trackRoute) {
    return (
      <div>
        <TrackPage lang={lang} initialNumber={trackRoute.number}/>
        <button className="btn btn-sm"
                style={{ position: 'fixed', top: 16, right: 16, zIndex: 50 }}
                onClick={() => setLang(lang === 'en' ? 'ar' : 'en')}>
          <Icon.Globe size={12}/> {lang === 'en' ? 'عربي' : 'EN'}
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
        Loading…
      </div>
    );
  }

  if (!user) return <LoginPage lang={lang} setLang={setLang}/>;
  // Admin-forced password rotation blocks all other UI until resolved.
  if (user.mustChangePassword) return <ChangePasswordPage lang={lang} setLang={setLang}/>;
  return <Shell lang={lang} setLang={setLang}/>;
}

function Shell({ lang, setLang }) {
  const [page, setPage] = useState(() => localStorage.getItem('wb:page') || 'dashboard');
  const [filter, setFilter] = useState('all');
  const [openOrder, setOpenOrder] = useState(null);
  const [selected, setSelected] = useState([]);
  // Seeded whenever someone jumps to the Label page from an order row / drawer /
  // bulk bar, so that page opens with the right orders already ticked.
  const [labelSelection, setLabelSelection] = useState([]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [tweaksOpen, setTweaksOpen] = useState(false);
  const [tweaks, setTweaks] = useState(DEFAULT_TWEAKS);
  const [orders, setOrders] = useState([]);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [toasts, setToasts] = useState([]);
  const { user } = useAuth();

  useEffect(() => { localStorage.setItem('wb:page', page); }, [page]);

  useEffect(() => {
    const root = document.documentElement.style;
    root.setProperty('--primary', tweaks.accentColor);
    root.setProperty('--primary-soft', `color-mix(in oklch, ${tweaks.accentColor} 10%, white)`);
    root.setProperty('--primary-ring', `color-mix(in oklch, ${tweaks.accentColor} 25%, transparent)`);
    root.setProperty('--row-h', tweaks.rowH + 'px');
    root.setProperty('--sidebar-w', tweaks.sidebarW + 'px');
  }, [tweaks]);

  const reload = useCallback(async () => {
    setLoadingOrders(true);
    try {
      const res = await api.listOrders({ limit: 200 });
      setOrders(res.items || []);
    } catch {
      // non-fatal — show empty state and let child pages surface their own errors
    } finally {
      setLoadingOrders(false);
    }
  }, []);

  useEffect(() => { reload(); }, [reload]);

  useEffect(() => {
    function onKey(e) {
      const tag = e.target.tagName;
      const inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target.isContentEditable;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPaletteOpen(true); return; }
      if (inField) return;
      if (e.key === '/') { e.preventDefault(); setPaletteOpen(true); }
      if (e.key === 'n') { e.preventDefault(); setPage('new'); }
      if (e.key === 'g') {
        const handler = (e2) => {
          const map = { d: 'dashboard', o: 'orders', s: 'scan', l: 'label', t: 'track', i: 'inbox' };
          if (map[e2.key]) setPage(map[e2.key]);
          document.removeEventListener('keydown', handler);
        };
        document.addEventListener('keydown', handler, { once: true });
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const counts = useMemo(() => ({
    active: orders.filter(o => !['DELIVERED', 'CLOSED'].includes(o.status)).length,
    mine: user?.id ? orders.filter(o => o.technicianId && o.technicianId === user.technicianId).length : 0,
  }), [orders, user]);

  function handleUpdate(updated) {
    setOrders(list => list.map(o => o.id === updated.id ? updated : o));
    setOpenOrder(updated);
  }

  function handleCreated(created) {
    setOrders(list => [created, ...list]);
    setPage('orders');
    setToasts([{ id: Date.now(), text: `${created.orderNumber} ${lang === 'ar' ? 'تم الحفظ' : 'saved'}` }]);
    setTimeout(() => setToasts([]), 3000);
  }

  async function openOrderFromSummary(summary) {
    try {
      const full = await api.getOrder(summary.id);
      setOpenOrder(full);
    } catch {
      setOpenOrder(summary);
    }
  }

  function openLabelFor(ids) {
    setLabelSelection(Array.isArray(ids) ? ids : [ids]);
    setOpenOrder(null);
    setPage('label');
  }

  const isTrack = page === 'track';

  return (
    <div>
      {isTrack ? (
        <div style={{ minHeight: '100vh', background: 'var(--bg)' }}>
          <TrackPage lang={lang}/>
          <button className="btn btn-sm" style={{ position: 'fixed', top: 16, right: 16, zIndex: 50 }} onClick={() => setPage('dashboard')}>
            <Icon.Arrow size={12} className="flip-rtl"/> Back to app
          </button>
          <button className="btn btn-sm" style={{ position: 'fixed', top: 16, right: 140, zIndex: 50 }} onClick={() => setLang(lang === 'en' ? 'ar' : 'en')}>
            <Icon.Globe size={12}/> {lang === 'en' ? 'عربي' : 'EN'}
          </button>
        </div>
      ) : (
        <div className="app-shell">
          <Sidebar page={page} setPage={setPage} lang={lang} counts={counts}/>
          <div className="main-col">
            <Topbar page={page} lang={lang} setLang={setLang}
                    onOpenPalette={() => setPaletteOpen(true)}
                    onNewOrder={() => setPage('new')}/>
            <div className="page">
              {loadingOrders && orders.length === 0 && page !== 'new' && (
                <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>Loading…</div>
              )}
              {page === 'dashboard' && (
                <DashboardPage lang={lang} orders={orders}
                               onOpenOrder={openOrderFromSummary}
                               onOpenOrders={(f) => { setFilter(f); setPage('orders'); }}
                               reload={reload}/>
              )}
              {page === 'orders' && (
                <OrdersPage lang={lang} orders={orders}
                            filter={filter} setFilter={setFilter}
                            selected={selected} setSelected={setSelected}
                            onOpenOrder={openOrderFromSummary}
                            onOpenLabel={openLabelFor}
                            reload={reload}/>
              )}
              {page === 'inbox' && (
                <OrdersPage lang={lang}
                            orders={orders.filter(o => o.technicianId && o.technicianId === user?.technicianId)}
                            filter={filter} setFilter={setFilter}
                            selected={selected} setSelected={setSelected}
                            onOpenOrder={openOrderFromSummary}
                            onOpenLabel={openLabelFor}
                            reload={reload}/>
              )}
              {page === 'new' && (
                <NewOrderPage lang={lang}
                              onCancel={() => setPage('orders')}
                              onSaved={handleCreated}/>
              )}
              {page === 'scan'  && <ScanPage       lang={lang} onOpenOrder={setOpenOrder}/>}
              {page === 'label' && <LabelPrintPage lang={lang} initialOrderIds={labelSelection}/>}
              {page === 'branches'    && <BranchesPage    lang={lang}/>}
              {page === 'users'       && <UsersPage       lang={lang}/>}
              {page === 'monitor'     && <MonitorPage     lang={lang}/>}
              {page === 'controlTower' && <ControlTowerPage lang={lang}/>}
              {page === 'workflowMap' && <WorkflowMapPage lang={lang}/>}
              {['inventory', 'reports'].includes(page) && <ComingSoon page={page} lang={lang}/>}
            </div>
          </div>
        </div>
      )}

      {openOrder && (
        <OrderDetail order={openOrder} onClose={() => setOpenOrder(null)}
                     lang={lang} onUpdate={handleUpdate}
                     onOpenLabel={openLabelFor}
                     onDeleted={(id) => {
                       setOrders(list => list.filter(o => o.id !== id));
                       setOpenOrder(null);
                     }}/>
      )}
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)}
                      lang={lang} setPage={setPage} orders={orders}
                      onOpenOrder={openOrderFromSummary}/>
      <TweaksPanel open={tweaksOpen} onClose={() => setTweaksOpen(false)}
                   tweaks={tweaks} setTweaks={setTweaks}/>

      <div className="toast-layer">
        {toasts.map(t => (
          <div key={t.id} className="toast">
            <span className="dot"/> {t.text}
          </div>
        ))}
      </div>
    </div>
  );
}

function ComingSoon({ page, lang }) {
  const label = { inventory: { en: 'Inventory', ar: 'المخزون' }, reports: { en: 'Reports', ar: 'التقارير' } }[page];
  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">{label[lang]}</h1>
          <div className="page-sub">
            {lang === 'ar'
              ? 'قريبًا — تركيز هذا الإصدار على الطلبات والاستلام والمسح والتتبع'
              : 'Coming up next — this release focuses on orders, intake, scan, label & tracking'}
          </div>
        </div>
      </div>
      <div style={{ padding: '0 24px 24px' }}>
        <div className="card" style={{ padding: 48, textAlign: 'center', color: 'var(--text-faint)' }}>
          <div style={{ fontSize: 48, marginBottom: 12, opacity: 0.4 }}>
            {page === 'inventory' ? <Icon.Box size={48}/> : <Icon.Chart size={48}/>}
          </div>
          <div style={{ fontSize: 13 }}>
            {lang === 'ar' ? `صفحة ${label.ar} — خارج نطاق هذا الإصدار` : `The ${label.en} page is outside this release's scope.`}
          </div>
        </div>
      </div>
    </div>
  );
}

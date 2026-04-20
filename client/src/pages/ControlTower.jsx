import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, API_ORIGIN, getToken } from '../api.js';
import { I18N } from '../data.js';
import { useAuth } from '../auth.jsx';

// Workshop Control Tower — cinematic live ops surface.
//
// Wired against two existing backend channels:
//   • GET  /monitor/snapshot — full stage + per-puck state
//   • GET  /monitor/stream   — SSE of `order` events as transitions fire
//
// The prototype under /tmp/design_ct simulated a fake pipeline in the browser.
// Here the simulation loop is gone — pucks come from `snap.stages[].orders`,
// the KPI strip is computed from that same snapshot, and each inbound SSE
// event both refreshes the snapshot (debounced) and flows into the right-rail
// event log. Theme + pause are persisted in localStorage.
//
// Visual DNA (layout, colors, animations, type scale) is preserved byte-close
// to the source design; styles are scoped to `.ct` to avoid bleeding into the
// rest of the app (which uses a totally different visual system).

const STAGE_ORDER = [
  'RECEIVED', 'INSPECTION', 'WAITING_APPROVAL', 'IN_REPAIR',
  'QUALITY_CHECK', 'READY_FOR_RETURN', 'RETURNED_TO_SHOP',
];

const STAGE_LABEL = {
  en: {
    RECEIVED: 'Received', INSPECTION: 'Inspection', WAITING_APPROVAL: 'Approval',
    IN_REPAIR: 'In repair', QUALITY_CHECK: 'QC', READY_FOR_RETURN: 'Ready',
    RETURNED_TO_SHOP: 'Returned',
  },
  ar: {
    RECEIVED: 'مستلمة', INSPECTION: 'فحص', WAITING_APPROVAL: 'موافقة',
    IN_REPAIR: 'إصلاح', QUALITY_CHECK: 'جودة', READY_FOR_RETURN: 'جاهزة',
    RETURNED_TO_SHOP: 'بالفرع',
  },
};

function priorityClass(p) {
  if (p === 'URGENT') return 'urg';
  if (p === 'HIGH' || p === 'RUSH') return 'high';
  if (p === 'LOW') return 'low';
  return 'normal';
}

function fmtAge(h) {
  if (h == null) return '—';
  if (h < 1) return Math.round(h * 60) + 'm';
  if (h < 24) return h.toFixed(1) + 'h';
  return Math.floor(h / 24) + 'd ' + Math.floor(h % 24) + 'h';
}

function fmtClock(d) {
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function ControlTowerPage({ lang }) {
  const t = I18N[lang];
  const { user } = useAuth();
  const ar = lang === 'ar';

  const [snap, setSnap] = useState(null);
  const [events, setEvents] = useState([]);
  const [evTab, setEvTab] = useState('all');
  const [paused, setPaused] = useState(false);
  const [selected, setSelected] = useState(null);
  const [clock, setClock] = useState(() => new Date());
  const [theme, setTheme] = useState(() => localStorage.getItem('ct-theme') || 'dark');
  const [tweaksOpen, setTweaksOpen] = useState(false);

  const refreshTimer = useRef(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const esRef = useRef(null);

  // --- data plumbing ----------------------------------------------------

  const load = useCallback(async () => {
    try { setSnap(await api.monitorSnapshot()); } catch {}
  }, []);

  // Debounce snapshot refetches so a burst of SSE events doesn't hammer the DB.
  const scheduleRefresh = useCallback(() => {
    if (pausedRef.current) return;
    if (refreshTimer.current) return;
    refreshTimer.current = setTimeout(() => {
      refreshTimer.current = null;
      load();
    }, 400);
  }, [load]);

  useEffect(() => { load(); }, [load]);

  // Safety-net: refetch every 30s even if SSE is quiet.
  useEffect(() => {
    const iv = setInterval(() => { if (!pausedRef.current) load(); }, 30_000);
    return () => clearInterval(iv);
  }, [load]);

  useEffect(() => {
    const iv = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(iv);
  }, []);

  useEffect(() => {
    if (!['ADMIN', 'WORKSHOP'].includes(user?.role)) return;
    const token = getToken();
    if (!token) return;
    const url = `${API_ORIGIN}/monitor/stream?token=${encodeURIComponent(token)}`;
    const es = new EventSource(url);
    esRef.current = es;
    es.addEventListener('order', (ev) => {
      if (pausedRef.current) return;
      try {
        const data = JSON.parse(ev.data);
        setEvents(list => [{ ...data, recvAt: Date.now() }, ...list].slice(0, 80));
        scheduleRefresh();
      } catch {}
    });
    es.onerror = () => { /* EventSource auto-reconnects */ };
    return () => { es.close(); esRef.current = null; };
  }, [user?.role, scheduleRefresh]);

  // --- theme -----------------------------------------------------------

  useEffect(() => {
    localStorage.setItem('ct-theme', theme);
  }, [theme]);

  // --- keyboard --------------------------------------------------------

  useEffect(() => {
    const onKey = (e) => {
      if (e.target?.tagName === 'INPUT' || e.target?.tagName === 'TEXTAREA') return;
      if (e.key === 'p' || e.key === 'P') { e.preventDefault(); setPaused(p => !p); }
      if (e.key === 't' || e.key === 'T') { e.preventDefault(); setTweaksOpen(o => !o); }
      if (e.key === 'Escape') { setSelected(null); setTweaksOpen(false); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // --- derived view data -----------------------------------------------

  const stages = useMemo(() => {
    if (!snap) return [];
    const byId = new Map((snap.stages || []).map(s => [s.status, s]));
    return STAGE_ORDER.map(id => byId.get(id) || {
      status: id, count: 0, delayed: 0, avgHoursInStage: 0, load: 'low', orders: [],
    });
  }, [snap]);

  const allPucks = useMemo(() => {
    const out = [];
    for (const s of stages) for (const o of (s.orders || [])) out.push({ ...o, status: s.status });
    return out;
  }, [stages]);

  const kpis = useMemo(() => {
    const totalActive = snap?.totalActive ?? allPucks.length;
    const urgent = allPucks.filter(o => o.priority === 'URGENT').length;
    const delayed = stages.reduce((a, s) => a + (s.delayed || 0), 0);
    const totalHours = stages.reduce((a, s) => a + (s.avgHoursInStage || 0) * (s.count || 0), 0);
    const avgCycle = totalActive > 0 ? totalHours / totalActive : 0;
    const slaOk = totalActive > 0 ? Math.round(((totalActive - delayed) / totalActive) * 100) : 100;
    return { totalActive, urgent, delayed, avgCycle, slaOk };
  }, [snap, stages, allPucks]);

  const priorityBuckets = snap?.priorityBuckets || { URGENT: 0, HIGH: 0, NORMAL: 0, LOW: 0 };

  const techLoad = snap?.technicianLoad || [];

  const branchLoad = useMemo(() => {
    const map = new Map();
    for (const o of allPucks) {
      if (!o.branchId) continue;
      const cur = map.get(o.branchId) || {
        id: o.branchId,
        nameEn: o.branchNameEn || '—',
        nameAr: o.branchNameAr || '—',
        count: 0,
        urgent: 0,
      };
      cur.count++;
      if (o.priority === 'URGENT') cur.urgent++;
      map.set(o.branchId, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [allPucks]);

  const alerts = useMemo(() => {
    const out = [];
    for (const s of stages) {
      if (s.load === 'high') {
        out.push({
          kind: 'urg',
          title: ar ? `${STAGE_LABEL.ar[s.status]} مُحمَّلة زائدًا` : `${STAGE_LABEL.en[s.status]} overloaded`,
          sub: ar ? `${s.count} طلبات في الطابور` : `${s.count} orders queued`,
          tag: s.status,
        });
      }
    }
    for (const s of stages) {
      for (const o of (s.orders || [])) {
        if (o.delayed && o.priority === 'URGENT') {
          out.push({
            kind: 'urg',
            title: ar ? 'تجاوز مهلة الخدمة · عاجل' : 'SLA breach · urgent',
            sub: `${o.customerName || '—'} · ${fmtAge(o.hoursInStage)} ${ar ? 'في' : 'in'} ${STAGE_LABEL[lang][s.status]}`,
            tag: o.orderNumber.slice(-7),
          });
        }
      }
      if (out.length >= 4) break;
    }
    if (out.length === 0) {
      out.push({
        kind: 'warn',
        title: ar ? 'كل الأنظمة طبيعية' : 'All systems nominal',
        sub: ar ? 'لا توجد اختناقات' : 'No bottlenecks detected',
        tag: '—',
      });
    }
    return out.slice(0, 4);
  }, [stages, ar, lang]);

  const filteredEvents = useMemo(() => {
    const pucksById = new Map(allPucks.map(o => [o.orderId, o]));
    return events
      .map(e => {
        const match = pucksById.get(e.orderId);
        return { ...e, priority: match?.priority, customerName: match?.customerName, technicianName: match?.technician };
      })
      .filter(e => {
        if (evTab === 'urg') return e.priority === 'URGENT';
        if (evTab === 'trans') return !!e.from && !!e.to;
        return true;
      });
  }, [events, allPucks, evTab]);

  // --- role gate -------------------------------------------------------

  if (!['ADMIN', 'WORKSHOP'].includes(user?.role)) {
    return (
      <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-muted)' }}>
        Admin / workshop only.
      </div>
    );
  }

  // --- render ----------------------------------------------------------

  return (
    <div className="ct" data-theme={theme} data-dir={ar ? 'rtl' : 'ltr'}>
      <style>{CT_CSS}</style>

      <div className="ct-shell">
        <header className="ct-cmdbar">
          <div className="ct-brand">
            <div className="ct-brand-mark">M</div>
            <div>
              <div className="ct-brand-name">
                {ar ? 'ورشة · ' : 'Workbench · '}
                <span style={{ color: 'var(--ct-text-mute)', fontWeight: 500 }}>
                  {ar ? 'برج التحكم' : 'Control Tower'}
                </span>
              </div>
              <div className="ct-brand-sub">{ar ? 'عمليات الورشة · مباشر' : 'Workshop Ops · Live'}</div>
            </div>
          </div>

          <div className="ct-cmd-divider"/>
          <div className={`ct-live-chip ${paused ? 'paused' : ''}`}>
            <span className="ct-live-dot"/>
            {paused ? (ar ? 'موقوف' : 'Paused') : (ar ? 'مباشر' : 'Live')} · {fmtClock(clock)}
          </div>
          <div className="ct-cmd-divider"/>

          <div className="ct-kpi-strip">
            <Kpi label={ar ? 'نشط' : 'Active'} value={kpis.totalActive}/>
            <Kpi label={ar ? 'عاجل' : 'Urgent'} value={kpis.urgent} tone={kpis.urgent > 0 ? 'urg' : null}/>
            <Kpi label={ar ? 'متأخر' : 'Delayed'} value={kpis.delayed} tone={kpis.delayed > 0 ? 'urg' : null}/>
            <Kpi label={ar ? 'متوسط المرحلة' : 'Avg cycle'} value={kpis.avgCycle.toFixed(0)} unit="h"/>
            <Kpi label="SLA" value={`${kpis.slaOk}%`} tone={kpis.slaOk >= 90 ? 'ok' : kpis.slaOk >= 75 ? null : 'urg'}/>
          </div>

          <div className="ct-cmd-actions">
            <button
              className={`ct-btn ${paused ? 'primary' : ''}`}
              onClick={() => setPaused(p => !p)}
              title="P"
            >
              {paused
                ? <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"><path d="M5 3l14 9-14 9V3z"/></svg>
                : <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"><rect x="6" y="5" width="4" height="14"/><rect x="14" y="5" width="4" height="14"/></svg>
              }
              {paused ? (ar ? 'استئناف' : 'Resume') : (ar ? 'إيقاف' : 'Pause')}
              <span className="ct-kbd">P</span>
            </button>
            <button className="ct-btn" onClick={() => load()}>
              <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>
              </svg>
              {ar ? 'تحديث' : 'Refresh'}
            </button>
          </div>
        </header>

        <div className="ct-stage">
          <aside className="ct-rail">
            <Panel title={ar ? 'رادار الأولوية' : 'Priority radar'} count={`${kpis.totalActive} ${ar ? 'طلب' : 'orders'}`}>
              {['URGENT', 'HIGH', 'NORMAL', 'LOW'].map(lvl => {
                const n = priorityBuckets[lvl] || 0;
                const pct = kpis.totalActive ? n / kpis.totalActive : 0;
                return (
                  <div key={lvl} className={`ct-radar-bar ${lvl.toLowerCase()}`}>
                    <span className="ct-lbl">{lvl}</span>
                    <span className="ct-track">
                      <span className="ct-fill" style={{ transform: `scaleX(${pct.toFixed(2)})` }}/>
                    </span>
                    <span className="ct-num">{n}</span>
                  </div>
                );
              })}
            </Panel>

            <Panel title={ar ? 'حمل الفنيين' : 'Technician load'} count={`${techLoad.length} ${ar ? 'نشط' : 'active'}`}>
              {techLoad.length === 0 && (
                <div className="ct-empty">{ar ? 'لا يوجد فنيون معيّنون' : 'No technicians assigned'}</div>
              )}
              {techLoad.map(tt => {
                const cap = 6;
                const pips = Array.from({ length: cap }).map((_, i) => {
                  if (i >= tt.count) return <i key={i}/>;
                  if (i >= 5) return <i key={i} className="hi"/>;
                  if (i >= 3) return <i key={i} className="med"/>;
                  return <i key={i} className="on"/>;
                });
                const initial = (tt.name || '?').trim().charAt(0).toUpperCase();
                return (
                  <div className="ct-tech-row" key={tt.id}>
                    <div className="ct-av" style={{ background: avatarColor(tt.id) }}>{initial}</div>
                    <div>
                      <div className="ct-name">{tt.name}</div>
                      <div className="ct-sub">
                        {tt.count} {ar ? 'نشط' : 'active'}
                        {tt.urgent ? ` · ${tt.urgent} ${ar ? 'عاجل' : 'urgent'}` : ''}
                      </div>
                    </div>
                    <div className="ct-load-pip">{pips}</div>
                  </div>
                );
              })}
            </Panel>

            <Panel title={ar ? 'تنبيهات الاختناق' : 'Bottleneck alerts'} count={alerts.length}>
              {alerts.map((a, i) => (
                <div key={i} className={`ct-alert ${a.kind === 'warn' ? 'warn' : ''}`}>
                  <span className="ct-pip"/>
                  <div>
                    <div style={{ fontWeight: 500 }}>{a.title}</div>
                    <div className="ct-meta">{a.sub}</div>
                  </div>
                  <span className="ct-order">{a.tag}</span>
                </div>
              ))}
            </Panel>

            <Panel title={ar ? 'تدفق الفروع' : 'Branch flow'}>
              {branchLoad.length === 0 && (
                <div className="ct-empty">{ar ? 'لا بيانات' : 'No data'}</div>
              )}
              {branchLoad.map(b => (
                <div className="ct-tech-row" key={b.id}>
                  <div className="ct-av" style={{ background: 'oklch(0.32 0.02 260)', color: 'var(--ct-text-mute)', fontSize: 9 }}>
                    {b.id.slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <div className="ct-name">{ar ? b.nameAr : b.nameEn}</div>
                    <div className="ct-sub">{b.count} {ar ? 'طلب' : 'order' + (b.count !== 1 ? 's' : '')}</div>
                  </div>
                  {b.urgent > 0 ? (
                    <span className="ct-urg-pill">{b.urgent} URG</span>
                  ) : (
                    <span style={{ font: '500 10.5px var(--ct-font-mono)', color: 'var(--ct-text-faint)' }}>{b.count}</span>
                  )}
                </div>
              ))}
            </Panel>
          </aside>

          <main className="ct-canvas-wrap">
            <div className="ct-canvas-head">
              <div>
                <div className="ct-canvas-title">{ar ? 'خط الإنتاج · ' : 'Pipeline · '}{STAGE_ORDER.length} {ar ? 'مراحل' : 'stages'}</div>
                <div className="ct-canvas-sub">{ar ? 'الطلبات تتحرك مباشرةً' : 'Orders animate live as states change'}</div>
              </div>
              <div className="ct-legend">
                <span className="ct-sw"><span className="d" style={{ background: 'var(--ct-urgent)', boxShadow: '0 0 8px var(--ct-urgent)' }}/>{ar ? 'عاجل' : 'Urgent'}</span>
                <span className="ct-sw"><span className="d" style={{ background: 'var(--ct-high)' }}/>{ar ? 'مرتفع' : 'High'}</span>
                <span className="ct-sw"><span className="d" style={{ background: 'var(--ct-normal)' }}/>{ar ? 'عادي' : 'Normal'}</span>
                <span className="ct-sw"><span className="d" style={{ background: 'var(--ct-low)' }}/>{ar ? 'منخفض' : 'Low'}</span>
              </div>
            </div>

            <div className="ct-pipeline">
              <div className="ct-stages">
                {stages.map((s, i) => (
                  <div key={s.status} className="ct-stage-col" data-load={s.load || 'low'}>
                    <div className="ct-s-head">
                      <span className="ct-s-name">{i + 1}. {STAGE_LABEL[lang][s.status]}</span>
                      <span className="ct-s-count">{s.count}</span>
                    </div>
                    <div className="ct-s-bar">
                      <i style={{ transform: `scaleX(${Math.min(1, (s.count || 0) / 6)})` }}/>
                    </div>
                    <div className="ct-s-meta">
                      <span className="ct-avg">{(s.avgHoursInStage || 0).toFixed(1)}h avg</span>
                      <span className="ct-delayed">{s.delayed ? `${s.delayed} delayed` : ''}</span>
                    </div>
                    <div className="ct-bay">
                      {(s.orders || []).slice(0, 8).map((o, idx) => (
                        <div
                          key={o.orderId}
                          className={`ct-puck ${priorityClass(o.priority)} ${o.delayed ? 'delayed' : ''}`}
                          style={{ top: (idx * 48 + 6) + 'px' }}
                          onClick={() => setSelected({ ...o, status: s.status })}
                        >
                          <span className="ct-num">{o.orderNumber.slice(-7)}</span>
                          <span className="ct-age">{fmtAge(o.hoursInStage)}</span>
                          <span className="ct-who">
                            {(o.customerName || '—').split(' ')[0]}
                            {o.itemType ? ` · ${o.itemType.toLowerCase()}` : ''}
                          </span>
                        </div>
                      ))}
                      {(s.orders?.length || 0) > 8 && (
                        <div className="ct-more">+{s.orders.length - 8} {ar ? 'إضافي' : 'more'}</div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {selected && (
              <Flyout
                lang={lang}
                order={selected}
                onClose={() => setSelected(null)}
              />
            )}
          </main>

          <aside className="ct-right">
            <div className="ct-right-head">
              <span className="ct-title">{ar ? 'تدفق الأحداث' : 'Live event stream'}</span>
              <span className="ct-count">
                <span style={{ color: paused ? 'var(--ct-warn)' : 'var(--ct-ok)' }}>●</span>
                {' '}SSE
              </span>
            </div>
            <div className="ct-tabs">
              {[
                ['all', ar ? 'الكل' : 'All'],
                ['urg', ar ? 'عاجل' : 'Urgent'],
                ['trans', ar ? 'انتقالات' : 'Transitions'],
              ].map(([key, label]) => (
                <div
                  key={key}
                  className={`ct-tab ${evTab === key ? 'active' : ''}`}
                  onClick={() => setEvTab(key)}
                >{label}</div>
              ))}
            </div>
            <div className="ct-event-list">
              {filteredEvents.length === 0 && (
                <div className="ct-empty" style={{ padding: 24 }}>
                  {ar ? 'لا أحداث' : 'No events yet'}
                </div>
              )}
              {filteredEvents.map((e, idx) => {
                const ts = fmtClock(new Date(e.timestamp || e.recvAt));
                const badges = [];
                if (e.priority === 'URGENT') badges.push(<span key="u" className="ct-badge urg">URGENT</span>);
                if (e.role === 'SHOP') badges.push(<span key="r" className="ct-badge shop">SHOP</span>);
                if (e.role === 'WORKSHOP') badges.push(<span key="r" className="ct-badge tech">TECH</span>);
                if (e.role === 'ADMIN') badges.push(<span key="r" className="ct-badge">ADMIN</span>);
                return (
                  <div className="ct-evt" key={idx}>
                    <div className="ct-ts">{ts}</div>
                    <div className="ct-body">
                      <div className="ct-line1">
                        <span className="ct-order">{e.orderNumber || e.orderId?.slice(-7) || '—'}</span>
                        {e.from && <><span className="ct-from">{STAGE_LABEL[lang][e.from] || e.from}</span><span className="ct-arrow">→</span></>}
                        <span className="ct-to">{STAGE_LABEL[lang][e.to] || e.to}</span>
                        {badges}
                      </div>
                      <div className="ct-line2">
                        {e.customerName ? e.customerName + ' · ' : ''}
                        {e.technicianName ? (ar ? 'الفني ' : 'tech ') + e.technicianName : ''}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </aside>
        </div>

        <div className="ct-statusbar">
          <div className="ct-sec"><span style={{ color: 'var(--ct-ok)' }}>●</span> SSE {esRef.current ? 'connected' : '—'}</div>
          <div className="ct-sec">{ar ? 'تحديث' : 'Snapshot'} <span className="v">{snap?.generatedAt ? fmtClock(new Date(snap.generatedAt)) : '—'}</span></div>
          <div className="ct-sec">{ar ? 'محرك' : 'Engine'} <span className="v">priority-v2</span></div>
          <div className="ct-right-side">
            <div className="ct-sec">P {ar ? 'إيقاف' : 'pause'} · T {ar ? 'إعدادات' : 'tweaks'}</div>
          </div>
        </div>
      </div>

      <button
        className="ct-btn ct-tweaks-fab"
        onClick={() => setTweaksOpen(o => !o)}
        title="Tweaks (T)"
      >
        <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="3"/>
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09A1.65 1.65 0 0 0 9 4.6V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
        </svg>
      </button>

      {tweaksOpen && (
        <div className="ct-tweaks open">
          <div className="ct-tweaks-head">
            <span className="t">{ar ? 'الإعدادات' : 'Tweaks'}</span>
            <button className="x" onClick={() => setTweaksOpen(false)}>✕</button>
          </div>
          <div className="ct-tweaks-body">
            <div className="ct-tweak-row">
              <label>{ar ? 'السمة' : 'Theme'}</label>
              <div className="ct-seg">
                <button className={theme === 'dark' ? 'on' : ''} onClick={() => setTheme('dark')}>Dark</button>
                <button className={theme === 'light' ? 'on' : ''} onClick={() => setTheme('light')}>Light</button>
              </div>
            </div>
            <div className="ct-tweak-row">
              <label>{ar ? 'التحديث' : 'Stream'}</label>
              <div className="ct-seg">
                <button className={!paused ? 'on' : ''} onClick={() => setPaused(false)}>{ar ? 'مباشر' : 'Live'}</button>
                <button className={paused ? 'on' : ''} onClick={() => setPaused(true)}>{ar ? 'موقوف' : 'Paused'}</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Kpi({ label, value, unit, tone }) {
  return (
    <div className="ct-kpi">
      <div className="ct-kpi-label">{label}</div>
      <div className={`ct-kpi-val ${tone || ''}`}>
        {value}
        {unit && <span style={{ fontSize: 11, color: 'var(--ct-text-faint)', marginInlineStart: 2 }}>{unit}</span>}
      </div>
    </div>
  );
}

function Panel({ title, count, children }) {
  return (
    <div className="ct-panel">
      <div className="ct-panel-head">
        {title}
        {count != null && <span className="ct-count">{count}</span>}
      </div>
      <div className="ct-panel-body">{children}</div>
    </div>
  );
}

function Flyout({ lang, order, onClose }) {
  const ar = lang === 'ar';
  const curIdx = STAGE_ORDER.indexOf(order.status);
  return (
    <div className="ct-flyout">
      <div className="ct-fly-head">
        <span className="ct-fly-ord">{order.orderNumber}</span>
        <span className={`ct-badge ${priorityClass(order.priority)}`}>
          {order.priority} · {order.priorityScore}
        </span>
        <button className="x" onClick={onClose}>✕</button>
      </div>
      <div className="ct-fly-body">
        <Row k={ar ? 'العميل' : 'Customer'} v={ar ? (order.customerNameAr || order.customerName) : order.customerName}/>
        <Row k={ar ? 'القطعة' : 'Piece'} v={order.itemType || '—'}/>
        <Row k={ar ? 'الفرع' : 'Branch'} v={ar ? order.branchNameAr : order.branchNameEn}/>
        <Row k={ar ? 'الفني' : 'Tech'} v={(ar ? order.technicianNameAr : order.technician) || (ar ? 'غير معيّن' : 'unassigned')}/>
        <Row
          k={ar ? 'في المرحلة' : 'In stage'}
          v={<span style={{ color: order.delayed ? 'var(--ct-urgent)' : 'var(--ct-ok)' }}>
            {fmtAge(order.hoursInStage)} · {order.delayed ? (ar ? 'تجاوز الحد' : 'over SLA') : (ar ? 'ضمن الحد' : 'within SLA')}
          </span>}
        />
        <Row
          k={ar ? 'الدورة' : 'Lifecycle'}
          v={
            <div className="ct-fly-mini-tl">
              {STAGE_ORDER.map((id, i) => {
                const cls = i < curIdx ? 'done' : i === curIdx ? 'cur' : '';
                return (
                  <span key={id} style={{ display: 'contents' }}>
                    <span className={`ct-step ${cls}`}/>
                    {i < STAGE_ORDER.length - 1 && <span className={`ct-seg ${i < curIdx ? 'done' : ''}`}/>}
                  </span>
                );
              })}
            </div>
          }
        />
      </div>
    </div>
  );
}

function Row({ k, v }) {
  return (
    <div className="ct-fly-row">
      <span className="k">{k}</span>
      <span className="v">{v}</span>
    </div>
  );
}

// Deterministic avatar hue so the same tech always gets the same color.
function avatarColor(id) {
  let h = 0;
  for (let i = 0; i < (id || '').length; i++) h = (h * 31 + id.charCodeAt(i)) % 360;
  return `oklch(0.70 0.18 ${h})`;
}

// ─────────────────────────────────────────────────────────────────────────
// Scoped stylesheet — all selectors are nested under `.ct` so we don't
// collide with the host app's design system (which uses its own `.puck`,
// `.kpi`, `.shell` etc). OKLCH colors + animations lifted from the design
// source at /tmp/design_ct/mud-v2/project/Control Tower.html.
const CT_CSS = `
.ct {
  --ct-bg:        oklch(0.16 0.012 260);
  --ct-bg-2:      oklch(0.20 0.014 260);
  --ct-bg-raised: oklch(0.22 0.013 260);
  --ct-bg-soft:   oklch(0.25 0.013 260);
  --ct-bg-hover:  oklch(0.28 0.014 260);
  --ct-line:      oklch(0.32 0.013 260);
  --ct-line-2:    oklch(0.38 0.014 260);
  --ct-grid:      oklch(0.24 0.012 260 / .65);
  --ct-text:      oklch(0.96 0.005 260);
  --ct-text-mute: oklch(0.72 0.012 260);
  --ct-text-faint:oklch(0.55 0.013 260);
  --ct-primary:   oklch(0.72 0.18 270);
  --ct-primary-2: oklch(0.62 0.22 270);
  --ct-primary-soft: oklch(0.72 0.18 270 / .15);
  --ct-urgent:    oklch(0.70 0.22 25);
  --ct-high:      oklch(0.78 0.17 60);
  --ct-normal:    oklch(0.72 0.14 220);
  --ct-low:       oklch(0.65 0.01 260);
  --ct-ok:        oklch(0.78 0.16 150);
  --ct-warn:      oklch(0.78 0.17 75);
  --ct-danger:    oklch(0.70 0.22 25);
  --ct-font-ui: 'Inter','Noto Sans Arabic',-apple-system,BlinkMacSystemFont,sans-serif;
  --ct-font-mono: 'JetBrains Mono',ui-monospace,'SF Mono',Menlo,monospace;
  --ct-shadow-puck: 0 4px 12px oklch(0 0 0 / .35), 0 0 0 1px oklch(1 0 0 / .03) inset;

  position: relative;
  height: 100%;
  width: 100%;
  overflow: hidden;
  background:
    radial-gradient(1200px 500px at 80% -10%, oklch(0.32 0.08 270 / .35), transparent 60%),
    radial-gradient(900px 400px at -5% 110%, oklch(0.30 0.07 200 / .25), transparent 60%),
    var(--ct-bg);
  color: var(--ct-text);
  font: 13px/1.45 var(--ct-font-ui);
  -webkit-font-smoothing: antialiased;
  overflow: hidden;
}
.ct[data-theme="light"] {
  --ct-bg:        oklch(0.985 0.002 250);
  --ct-bg-2:      oklch(0.97 0.003 250);
  --ct-bg-raised: #ffffff;
  --ct-bg-soft:   oklch(0.965 0.004 250);
  --ct-bg-hover:  oklch(0.945 0.005 250);
  --ct-line:      oklch(0.91 0.004 250);
  --ct-line-2:    oklch(0.85 0.005 250);
  --ct-grid:      oklch(0.88 0.004 250 / .6);
  --ct-text:      oklch(0.22 0.01 260);
  --ct-text-mute: oklch(0.50 0.01 260);
  --ct-text-faint:oklch(0.62 0.008 260);
  --ct-primary:   oklch(0.55 0.19 270);
  --ct-primary-2: oklch(0.48 0.19 270);
  --ct-primary-soft: oklch(0.55 0.19 270 / .09);
  --ct-urgent:    oklch(0.58 0.21 25);
  --ct-high:      oklch(0.65 0.17 60);
  --ct-normal:    oklch(0.55 0.16 240);
  --ct-ok:        oklch(0.58 0.15 150);
  --ct-shadow-puck: 0 1px 2px oklch(0 0 0 / .06), 0 1px 0 oklch(0 0 0 / .03);
  background:
    radial-gradient(1200px 500px at 80% -10%, oklch(0.78 0.08 270 / .18), transparent 60%),
    radial-gradient(900px 400px at -5% 110%, oklch(0.80 0.06 200 / .14), transparent 60%),
    var(--ct-bg);
}
.ct * { box-sizing: border-box; }
.ct .i { width: 14px; height: 14px; display: inline-block; vertical-align: middle; }

.ct-shell { display: grid; grid-template-rows: 56px 1fr 30px; height: 100%; min-height: 0; }
.ct-stage { min-height: 0; }
.ct-rail { min-height: 0; }
.ct-canvas-wrap { min-height: 0; }

/* Command bar */
.ct-cmdbar {
  display: flex; align-items: center; gap: 14px; padding: 0 18px;
  border-bottom: 1px solid var(--ct-line);
  background: linear-gradient(180deg, var(--ct-bg-2), var(--ct-bg));
  position: relative; z-index: 5;
}
.ct-brand { display: flex; align-items: center; gap: 10px; }
.ct-brand-mark {
  width: 30px; height: 30px; border-radius: 8px;
  background: linear-gradient(140deg, var(--ct-primary), var(--ct-primary-2));
  display: grid; place-items: center; color: #fff;
  font: 700 12px var(--ct-font-mono);
  box-shadow: 0 0 0 1px oklch(1 0 0 / .15) inset, 0 4px 14px oklch(0.55 0.2 270 / .35);
}
.ct-brand-name { font-weight: 600; letter-spacing: -.01em; }
.ct-brand-sub { font-size: 10.5px; color: var(--ct-text-faint); margin-top: 1px; font-family: var(--ct-font-mono); letter-spacing: .04em; text-transform: uppercase; }
.ct-cmd-divider { width: 1px; height: 26px; background: var(--ct-line); }
.ct-live-chip {
  display: inline-flex; align-items: center; gap: 8px;
  padding: 5px 10px 5px 8px; border-radius: 999px;
  background: oklch(0.78 0.16 150 / .12);
  border: 1px solid oklch(0.78 0.16 150 / .25);
  color: var(--ct-ok); font: 500 11.5px var(--ct-font-mono);
  letter-spacing: .06em; text-transform: uppercase;
}
.ct-live-chip.paused { background: oklch(0.78 0.17 75 / .12); border-color: oklch(0.78 0.17 75 / .25); color: var(--ct-warn); }
.ct-live-chip.paused .ct-live-dot { background: var(--ct-warn); animation: none; }
.ct-live-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--ct-ok); animation: ctPulse 1.6s infinite; }
@keyframes ctPulse {
  0% { box-shadow: 0 0 0 0 oklch(0.78 0.16 150 / .55); }
  70% { box-shadow: 0 0 0 8px oklch(0.78 0.16 150 / 0); }
  100% { box-shadow: 0 0 0 0 oklch(0.78 0.16 150 / 0); }
}
.ct-kpi-strip { display: flex; gap: 0; flex: 1; overflow: hidden; }
.ct-kpi { display: flex; flex-direction: column; gap: 1px; padding: 0 16px; border-left: 1px solid var(--ct-line); min-width: 90px; }
.ct-kpi:first-child { border-left: none; }
.ct-kpi-label { font: 500 10.5px var(--ct-font-mono); color: var(--ct-text-faint); text-transform: uppercase; letter-spacing: .08em; }
.ct-kpi-val { font: 600 18px var(--ct-font-mono); font-feature-settings: 'tnum'; letter-spacing: -.02em; }
.ct-kpi-val.urg { color: var(--ct-urgent); }
.ct-kpi-val.ok { color: var(--ct-ok); }

.ct-cmd-actions { display: flex; align-items: center; gap: 8px; margin-left: auto; }
.ct-btn {
  display: inline-flex; align-items: center; gap: 6px;
  height: 30px; padding: 0 11px; border-radius: 6px;
  background: var(--ct-bg-soft); border: 1px solid var(--ct-line);
  color: var(--ct-text); font: 500 12px var(--ct-font-ui); cursor: pointer;
  transition: .12s;
}
.ct-btn:hover { background: var(--ct-bg-hover); border-color: var(--ct-line-2); }
.ct-btn.primary { background: linear-gradient(180deg, var(--ct-primary), var(--ct-primary-2)); border-color: var(--ct-primary-2); color: #fff; box-shadow: 0 4px 12px oklch(0.55 0.2 270 / .3); }
.ct-kbd { display: inline-flex; align-items: center; justify-content: center; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 4px; background: oklch(1 0 0 / .06); border: 1px solid var(--ct-line); color: var(--ct-text-mute); font: 500 10.5px var(--ct-font-mono); margin-inline-start: 4px; }

/* Stage grid */
.ct-stage { display: grid; grid-template-columns: 280px 1fr 320px; gap: 0; min-height: 0; }

/* Rail */
.ct-rail {
  border-right: 1px solid var(--ct-line);
  background: linear-gradient(180deg, var(--ct-bg-2), var(--ct-bg));
  padding: 16px; display: flex; flex-direction: column; gap: 16px; overflow: auto;
}
.ct-panel { background: var(--ct-bg-raised); border: 1px solid var(--ct-line); border-radius: 10px; overflow: hidden; }
.ct-panel-head { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--ct-line); font: 600 11px var(--ct-font-mono); color: var(--ct-text-mute); text-transform: uppercase; letter-spacing: .08em; }
.ct-panel-head .ct-count { margin-left: auto; color: var(--ct-text-faint); font-weight: 500; }
.ct-panel-body { padding: 10px 12px; display: flex; flex-direction: column; gap: 10px; }
.ct-empty { color: var(--ct-text-faint); font-size: 11.5px; }

/* Priority radar */
.ct-radar-bar { display: grid; grid-template-columns: 60px 1fr 36px; align-items: center; gap: 8px; font: 500 11.5px var(--ct-font-mono); }
.ct-radar-bar .ct-lbl { letter-spacing: .06em; text-transform: uppercase; }
.ct-radar-bar .ct-track { height: 6px; border-radius: 999px; background: oklch(1 0 0 / .05); overflow: hidden; position: relative; }
.ct-radar-bar .ct-fill { position: absolute; inset: 0; border-radius: 999px; transform-origin: left center; transition: transform .6s cubic-bezier(.2,.7,.2,1); }
.ct-radar-bar.urgent .ct-fill { background: linear-gradient(90deg, var(--ct-urgent), oklch(0.78 0.18 35)); }
.ct-radar-bar.high .ct-fill { background: linear-gradient(90deg, var(--ct-high), oklch(0.82 0.15 75)); }
.ct-radar-bar.normal .ct-fill { background: linear-gradient(90deg, var(--ct-normal), oklch(0.78 0.12 240)); }
.ct-radar-bar.low .ct-fill { background: oklch(0.6 0.01 260); }
.ct-radar-bar .ct-num { text-align: right; color: var(--ct-text); }
.ct-radar-bar.urgent .ct-lbl { color: var(--ct-urgent); }
.ct-radar-bar.high .ct-lbl { color: var(--ct-high); }
.ct-radar-bar.normal .ct-lbl { color: var(--ct-normal); }
.ct-radar-bar.low .ct-lbl { color: var(--ct-text-faint); }

/* Tech / branch rows */
.ct-tech-row { display: grid; grid-template-columns: 24px 1fr auto; gap: 8px; align-items: center; padding: 6px 0; border-top: 1px solid var(--ct-line); }
.ct-tech-row:first-child { border-top: none; padding-top: 0; }
.ct-tech-row .ct-av { width: 24px; height: 24px; border-radius: 50%; display: grid; place-items: center; font: 600 10px var(--ct-font-mono); color: #fff; }
.ct-tech-row .ct-name { font-size: 12.5px; font-weight: 500; }
.ct-tech-row .ct-sub { font-size: 10.5px; color: var(--ct-text-faint); font-family: var(--ct-font-mono); letter-spacing: .04em; text-transform: uppercase; }
.ct-load-pip { display: flex; gap: 2px; }
.ct-load-pip i { display: block; width: 5px; height: 14px; border-radius: 1.5px; background: oklch(1 0 0 / .08); }
.ct-load-pip i.on { background: var(--ct-ok); }
.ct-load-pip i.med { background: var(--ct-warn); }
.ct-load-pip i.hi { background: var(--ct-urgent); box-shadow: 0 0 6px oklch(0.7 0.22 25 / .6); }
.ct-urg-pill { font: 600 10px var(--ct-font-mono); color: var(--ct-urgent); background: oklch(0.70 0.22 25 / .15); padding: 2px 6px; border-radius: 4px; border: 1px solid oklch(0.70 0.22 25 / .3); }

/* Alerts */
.ct-alert { display: grid; grid-template-columns: 14px 1fr auto; gap: 8px; align-items: start; padding: 8px 10px; border-radius: 6px; background: oklch(0.70 0.22 25 / .08); border: 1px solid oklch(0.70 0.22 25 / .25); font-size: 12px; }
.ct-alert .ct-pip { width: 8px; height: 8px; border-radius: 50%; background: var(--ct-urgent); margin-top: 5px; animation: ctPulse 1.6s infinite; }
.ct-alert.warn { background: oklch(0.78 0.17 75 / .08); border-color: oklch(0.78 0.17 75 / .25); }
.ct-alert.warn .ct-pip { background: var(--ct-warn); animation: none; }
.ct-alert .ct-meta { font-size: 10.5px; color: var(--ct-text-faint); font-family: var(--ct-font-mono); margin-top: 2px; }
.ct-alert .ct-order { color: var(--ct-text); font-family: var(--ct-font-mono); font-size: 11px; }

/* Canvas */
.ct-canvas-wrap {
  position: relative; overflow: hidden;
  background: linear-gradient(180deg, var(--ct-bg-2), var(--ct-bg));
}
.ct-canvas-wrap::before {
  content: ""; position: absolute; inset: 0; pointer-events: none;
  background-image:
    linear-gradient(var(--ct-grid) 1px, transparent 1px),
    linear-gradient(90deg, var(--ct-grid) 1px, transparent 1px);
  background-size: 40px 40px;
  mask-image: radial-gradient(ellipse 90% 70% at 50% 50%, #000 30%, transparent 100%);
  opacity: .4;
}
.ct-canvas-head { display: flex; align-items: center; gap: 12px; padding: 14px 22px 0; position: relative; z-index: 2; }
.ct-canvas-title { font: 600 14px var(--ct-font-ui); letter-spacing: -.01em; }
.ct-canvas-sub { font: 500 11px var(--ct-font-mono); color: var(--ct-text-faint); text-transform: uppercase; letter-spacing: .08em; }
.ct-legend { display: flex; gap: 14px; margin-left: auto; align-items: center; font: 500 10.5px var(--ct-font-mono); color: var(--ct-text-faint); text-transform: uppercase; letter-spacing: .06em; }
.ct-legend .ct-sw { display: inline-flex; align-items: center; gap: 6px; }
.ct-legend .ct-sw .d { width: 8px; height: 8px; border-radius: 50%; }

.ct-pipeline { position: absolute; inset: 54px 0 0 0; }
.ct-stages {
  position: absolute; left: 0; right: 0; top: 30px; bottom: 0;
  display: grid; grid-template-columns: repeat(7, 1fr); padding: 0 22px 22px;
}
.ct-stage-col { position: relative; display: flex; flex-direction: column; border-left: 1px dashed oklch(1 0 0 / .07); padding: 0 8px 8px; }
.ct-stage-col:first-child { border-left: none; }
.ct-s-head { padding: 10px 4px 8px; display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.ct-s-name { font: 600 10px var(--ct-font-mono); color: var(--ct-text-mute); text-transform: uppercase; letter-spacing: .1em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ct-s-count { font: 600 11px var(--ct-font-mono); padding: 2px 7px; border-radius: 999px; background: oklch(1 0 0 / .06); color: var(--ct-text-mute); border: 1px solid var(--ct-line); }
.ct-stage-col[data-load="med"] .ct-s-count { background: oklch(0.78 0.17 75 / .15); color: var(--ct-warn); border-color: oklch(0.78 0.17 75 / .3); }
.ct-stage-col[data-load="high"] .ct-s-count { background: oklch(0.70 0.22 25 / .15); color: var(--ct-urgent); border-color: oklch(0.70 0.22 25 / .3); }
.ct-s-bar { height: 3px; border-radius: 2px; background: oklch(1 0 0 / .06); margin: 0 4px 8px; overflow: hidden; position: relative; }
.ct-s-bar i { position: absolute; inset: 0; border-radius: 2px; background: linear-gradient(90deg, var(--ct-ok), oklch(0.78 0.16 150)); transform-origin: left; transform: scaleX(0); transition: transform .6s cubic-bezier(.2,.7,.2,1); display: block; }
.ct-stage-col[data-load="med"] .ct-s-bar i { background: linear-gradient(90deg, var(--ct-warn), oklch(0.85 0.15 75)); }
.ct-stage-col[data-load="high"] .ct-s-bar i { background: linear-gradient(90deg, var(--ct-urgent), oklch(0.78 0.18 40)); }
.ct-s-meta { display: flex; justify-content: space-between; padding: 0 4px 6px; font: 500 10px var(--ct-font-mono); color: var(--ct-text-faint); text-transform: uppercase; letter-spacing: .06em; }
.ct-s-meta .ct-delayed { color: var(--ct-urgent); }

.ct-bay {
  flex: 1; position: relative; border-radius: 10px;
  background: linear-gradient(180deg, oklch(0.20 0.012 260 / .6), oklch(0.18 0.012 260 / .4));
  border: 1px solid var(--ct-line); overflow: hidden;
}
.ct[data-theme="light"] .ct-bay { background: linear-gradient(180deg, oklch(0.985 0.003 250 / .9), oklch(0.96 0.004 250 / .7)); }
.ct-bay::before { content: ""; position: absolute; left: 0; right: 0; top: 0; height: 1px; background: linear-gradient(90deg, transparent, oklch(0.78 0.16 150 / .5), transparent); }
.ct-more { position: absolute; bottom: 6px; left: 0; right: 0; text-align: center; font: 500 10px var(--ct-font-mono); color: var(--ct-text-faint); text-transform: uppercase; letter-spacing: .06em; }

.ct-puck {
  position: absolute; width: calc(100% - 12px); left: 6px; height: 42px;
  border-radius: 8px; background: linear-gradient(180deg, oklch(0.28 0.014 260), oklch(0.24 0.013 260));
  border: 1px solid var(--ct-line-2); padding: 6px 8px; cursor: pointer;
  transition: top .9s cubic-bezier(.4,.1,.2,1), transform .3s, box-shadow .3s, border-color .3s;
  display: grid; grid-template-columns: 1fr auto; grid-template-rows: auto auto; column-gap: 6px;
  box-shadow: var(--ct-shadow-puck); overflow: hidden;
  animation: ctEnter .5s ease-out;
}
.ct[data-theme="light"] .ct-puck { background: linear-gradient(180deg, #ffffff, oklch(0.98 0.003 250)); }
@keyframes ctEnter { from { transform: translateY(-12px) scale(.9); opacity: 0; } to { transform: translateY(0) scale(1); opacity: 1; } }
.ct-puck:hover { transform: translateY(-1px); box-shadow: 0 8px 20px oklch(0 0 0 / .4), 0 0 0 1px var(--ct-primary) inset; }
.ct-puck .ct-num { font: 600 10.5px var(--ct-font-mono); letter-spacing: -.02em; color: var(--ct-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ct-puck .ct-who { grid-column: 1; font: 500 10px var(--ct-font-ui); color: var(--ct-text-mute); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ct-puck .ct-age { grid-row: 1 / 3; grid-column: 2; align-self: center; font: 600 10px var(--ct-font-mono); color: var(--ct-text-faint); text-align: right; letter-spacing: -.02em; }
.ct-puck.urg {
  border-color: oklch(0.70 0.22 25 / .65);
  background: linear-gradient(180deg, oklch(0.32 0.10 25 / .8), oklch(0.24 0.06 25 / .6));
  box-shadow: 0 0 18px oklch(0.70 0.22 25 / .35), 0 4px 12px oklch(0 0 0 / .4);
  animation: ctUrgentPulse 2s infinite;
}
.ct-puck.urg .ct-age { color: #fff; }
@keyframes ctUrgentPulse {
  0%, 100% { box-shadow: 0 0 12px oklch(0.70 0.22 25 / .25), 0 4px 12px oklch(0 0 0 / .4); }
  50% { box-shadow: 0 0 24px oklch(0.70 0.22 25 / .6), 0 4px 12px oklch(0 0 0 / .4); }
}
.ct-puck.high { border-color: oklch(0.78 0.17 60 / .55); background: linear-gradient(180deg, oklch(0.30 0.08 65 / .55), oklch(0.22 0.04 65 / .35)); }
.ct-puck.low { opacity: .7; }
.ct-puck.delayed::after { content: "⚠"; position: absolute; top: 3px; right: 3px; font-size: 9px; color: var(--ct-urgent); }

/* Flyout */
.ct-flyout {
  position: absolute; bottom: 18px; left: 18px; width: 340px;
  background: var(--ct-bg-raised); border: 1px solid var(--ct-line-2); border-radius: 10px;
  box-shadow: 0 24px 60px oklch(0 0 0 / .6); z-index: 50; overflow: hidden;
  animation: ctFly .2s ease-out;
}
@keyframes ctFly { from { transform: translateY(8px); opacity: 0; } to { transform: translateY(0); opacity: 1; } }
.ct-fly-head { padding: 12px 14px; border-bottom: 1px solid var(--ct-line); display: flex; align-items: center; gap: 10px; }
.ct-fly-head .ct-fly-ord { font: 600 12px var(--ct-font-mono); letter-spacing: -.02em; }
.ct-fly-head .x { margin-left: auto; cursor: pointer; color: var(--ct-text-faint); background: none; border: none; font-size: 14px; }
.ct-fly-body { padding: 12px 14px; display: flex; flex-direction: column; gap: 10px; font-size: 12px; }
.ct-fly-row { display: grid; grid-template-columns: 80px 1fr; gap: 10px; align-items: center; }
.ct-fly-row .k { font: 500 10.5px var(--ct-font-mono); color: var(--ct-text-faint); text-transform: uppercase; letter-spacing: .06em; }
.ct-fly-row .v { color: var(--ct-text); }
.ct-fly-mini-tl { display: flex; align-items: center; gap: 0; margin-top: 4px; }
.ct-fly-mini-tl .ct-step { width: 14px; height: 14px; border-radius: 50%; border: 2px solid var(--ct-line); background: var(--ct-bg-soft); flex-shrink: 0; }
.ct-fly-mini-tl .ct-step.done { background: var(--ct-ok); border-color: var(--ct-ok); }
.ct-fly-mini-tl .ct-step.cur { background: var(--ct-primary); border-color: var(--ct-primary); box-shadow: 0 0 0 3px var(--ct-primary-soft); }
.ct-fly-mini-tl .ct-seg { flex: 1; height: 2px; background: var(--ct-line); }
.ct-fly-mini-tl .ct-seg.done { background: var(--ct-ok); }

/* Flyout badges */
.ct-badge { display: inline-flex; align-items: center; gap: 4px; padding: 2px 6px; border-radius: 4px; font: 500 9.5px var(--ct-font-mono); text-transform: uppercase; letter-spacing: .06em; }
.ct-badge.urg { background: oklch(0.70 0.22 25 / .15); color: var(--ct-urgent); border: 1px solid oklch(0.70 0.22 25 / .3); }
.ct-badge.high { background: oklch(0.78 0.17 60 / .15); color: var(--ct-high); border: 1px solid oklch(0.78 0.17 60 / .3); }
.ct-badge.normal { background: oklch(0.72 0.14 220 / .15); color: var(--ct-normal); border: 1px solid oklch(0.72 0.14 220 / .3); }
.ct-badge.low { background: oklch(1 0 0 / .05); color: var(--ct-text-faint); border: 1px solid var(--ct-line); }
.ct-badge.shop { background: oklch(0.72 0.14 220 / .15); color: var(--ct-normal); border: 1px solid oklch(0.72 0.14 220 / .3); }
.ct-badge.tech { background: oklch(0.78 0.16 150 / .15); color: var(--ct-ok); border: 1px solid oklch(0.78 0.16 150 / .3); }

/* Right rail */
.ct-right {
  border-left: 1px solid var(--ct-line);
  background: linear-gradient(180deg, var(--ct-bg-2), var(--ct-bg));
  display: flex; flex-direction: column; min-height: 0;
}
.ct-right-head { padding: 12px 16px; border-bottom: 1px solid var(--ct-line); display: flex; align-items: center; gap: 8px; }
.ct-right-head .ct-title { font: 600 11px var(--ct-font-mono); text-transform: uppercase; letter-spacing: .1em; color: var(--ct-text-mute); }
.ct-right-head .ct-count { margin-left: auto; font: 500 10.5px var(--ct-font-mono); color: var(--ct-text-faint); }
.ct-tabs { display: flex; border-bottom: 1px solid var(--ct-line); }
.ct-tab { flex: 1; text-align: center; padding: 8px 10px; font: 500 11px var(--ct-font-mono); color: var(--ct-text-faint); text-transform: uppercase; letter-spacing: .08em; cursor: pointer; border-bottom: 2px solid transparent; }
.ct-tab.active { color: var(--ct-text); border-bottom-color: var(--ct-primary); background: oklch(1 0 0 / .02); }

.ct-event-list { flex: 1; overflow: auto; padding: 6px 0; }
.ct-evt { display: grid; grid-template-columns: 54px 1fr; gap: 10px; padding: 8px 16px; font-size: 12px; border-bottom: 1px solid oklch(1 0 0 / .03); animation: ctEvtIn .25s ease-out; }
.ct[data-theme="light"] .ct-evt { border-bottom-color: oklch(0.91 0.004 250); }
@keyframes ctEvtIn { from { transform: translateX(8px); opacity: 0; background: oklch(0.72 0.18 270 / .15); } to { transform: translateX(0); opacity: 1; background: transparent; } }
.ct-evt .ct-ts { font: 500 10.5px var(--ct-font-mono); color: var(--ct-text-faint); letter-spacing: -.02em; }
.ct-evt .ct-body { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.ct-evt .ct-line1 { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.ct-evt .ct-order { font: 600 11px var(--ct-font-mono); color: var(--ct-text); }
.ct-evt .ct-arrow { color: var(--ct-text-faint); }
.ct-evt .ct-from { font: 500 10px var(--ct-font-mono); color: var(--ct-text-faint); text-transform: uppercase; letter-spacing: .06em; }
.ct-evt .ct-to { font: 600 10px var(--ct-font-mono); text-transform: uppercase; letter-spacing: .06em; color: var(--ct-primary); }
.ct-evt .ct-line2 { font-size: 10.5px; color: var(--ct-text-mute); }

/* Status bar */
.ct-statusbar { background: oklch(0.13 0.012 260); border-top: 1px solid var(--ct-line); display: flex; align-items: center; gap: 18px; padding: 0 18px; font: 500 10.5px var(--ct-font-mono); color: var(--ct-text-faint); text-transform: uppercase; letter-spacing: .08em; }
.ct[data-theme="light"] .ct-statusbar { background: oklch(0.97 0.003 250); }
.ct-statusbar .ct-sec { display: flex; align-items: center; gap: 6px; }
.ct-statusbar .ct-sec .v { color: var(--ct-text); }
.ct-statusbar .ct-right-side { margin-left: auto; display: flex; gap: 18px; }

/* Tweaks */
.ct-tweaks-fab { position: fixed; bottom: 48px; inset-inline-end: 18px; width: 40px; height: 40px; padding: 0; border-radius: 50%; background: var(--ct-bg-raised); border: 1px solid var(--ct-line-2); box-shadow: 0 8px 20px oklch(0 0 0 / .4); z-index: 150; justify-content: center; }
.ct-tweaks { position: fixed; bottom: 96px; inset-inline-end: 18px; width: 300px; background: var(--ct-bg-raised); border: 1px solid var(--ct-line-2); border-radius: 10px; box-shadow: 0 20px 60px oklch(0 0 0 / .55); z-index: 200; overflow: hidden; animation: ctFly .15s ease; }
.ct-tweaks-head { padding: 10px 14px; border-bottom: 1px solid var(--ct-line); display: flex; align-items: center; gap: 8px; }
.ct-tweaks-head .t { font: 600 11px var(--ct-font-mono); text-transform: uppercase; letter-spacing: .1em; color: var(--ct-text-mute); }
.ct-tweaks-head .x { margin-left: auto; cursor: pointer; background: none; border: none; color: var(--ct-text-faint); font-size: 13px; }
.ct-tweaks-body { padding: 14px; display: flex; flex-direction: column; gap: 14px; }
.ct-tweak-row { display: flex; flex-direction: column; gap: 6px; }
.ct-tweak-row label { font: 500 10.5px var(--ct-font-mono); color: var(--ct-text-faint); text-transform: uppercase; letter-spacing: .06em; }
.ct-seg { display: flex; background: oklch(1 0 0 / .04); border: 1px solid var(--ct-line); border-radius: 6px; padding: 2px; }
.ct[data-theme="light"] .ct-seg { background: oklch(0 0 0 / .03); }
.ct-seg button { flex: 1; background: transparent; border: none; color: var(--ct-text-mute); padding: 5px 8px; font: 500 11px var(--ct-font-mono); cursor: pointer; border-radius: 4px; }
.ct-seg button.on { background: var(--ct-primary); color: #fff; }
`;

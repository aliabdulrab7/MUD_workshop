import { Fragment, useEffect, useRef, useState } from 'react';
import { api, API_ORIGIN, getToken } from '../api.js';
import { I18N } from '../data.js';
import { StatusPill } from '../primitives.jsx';
import { useAuth } from '../auth.jsx';

// Live Workflow Execution Monitor (Docs/LIVE_WORKFLOW_EXECUTION_MONITOR.md).
// Auto-refreshes from /monitor/snapshot; SSE channel pushes transition events
// so the grid refreshes within ~1s of any order state change in the system.

export function MonitorPage({ lang }) {
  const t = I18N[lang];
  const { user } = useAuth();
  const [snap, setSnap] = useState(null);
  const [events, setEvents] = useState([]);
  const [err, setErr] = useState(null);
  const esRef = useRef(null);

  async function load() {
    try { setSnap(await api.monitorSnapshot()); setErr(null); }
    catch (e) { setErr(e.message); }
  }

  useEffect(() => { load(); }, []);

  // SSE stream — reloads the snapshot on each event (cheap; <19 orders).
  useEffect(() => {
    if (!['ADMIN', 'WORKSHOP'].includes(user?.role)) return;
    const token = getToken();
    if (!token) return;
    const url = `${API_ORIGIN}/monitor/stream?token=${encodeURIComponent(token)}`;
    const es = new EventSource(url);
    esRef.current = es;
    es.addEventListener('order', (ev) => {
      try {
        const data = JSON.parse(ev.data);
        setEvents(list => [{ ...data, recvAt: Date.now() }, ...list].slice(0, 25));
        load();
      } catch {}
    });
    es.onerror = () => { /* EventSource auto-reconnects */ };
    return () => { es.close(); esRef.current = null; };
  }, [user?.role]);

  if (!['ADMIN', 'WORKSHOP'].includes(user?.role)) {
    return <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-muted)' }}>Admin / workshop only.</div>;
  }

  return (
    <div style={{ padding: 20, display: 'grid', gap: 20 }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>
          {lang === 'ar' ? 'المراقبة الحية لسير العمل' : 'Live Workflow Monitor'}
        </h1>
        <span className="pill" style={{ background: 'var(--bg-raised)' }}>
          {snap?.totalActive ?? 0} {lang === 'ar' ? 'طلب نشط' : 'active orders'}
        </span>
        <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--text-faint)' }}>
          {snap?.generatedAt ? new Date(snap.generatedAt).toLocaleTimeString() : '—'}
          {esRef.current && <span style={{ marginLeft: 8, color: '#22c55e' }}>● live</span>}
        </span>
      </header>

      {err && <div className="toast" style={{ borderColor: 'var(--danger)' }}>{err}</div>}

      {/* Timeline strip */}
      <section>
        <div style={{ fontSize: 12, color: 'var(--text-faint)', marginBottom: 8 }}>
          {lang === 'ar' ? 'المسار — الحمل الحالي لكل مرحلة' : 'Pipeline · current load per stage'}
        </div>
        <div style={{ display: 'flex', alignItems: 'stretch', gap: 0, flexWrap: 'wrap' }}>
          {(snap?.stages || []).map((s, i) => (
            <Fragment key={s.status}>
              <div className={`mon-stage mon-stage--${s.load}`} style={{
                padding: '10px 14px', borderRadius: 8, minWidth: 130,
              }}>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: 0.3 }}>
                  {t.status[s.status] || s.status}
                </div>
                <div style={{ fontSize: 22, fontWeight: 600, marginTop: 2 }}>{s.count}</div>
                <div style={{ fontSize: 11, color: s.delayed ? 'var(--danger)' : 'var(--text-faint)' }}>
                  {s.delayed > 0
                    ? `${s.delayed} ${lang === 'ar' ? 'متأخر' : 'delayed'}`
                    : `${s.avgHoursInStage}h ${lang === 'ar' ? 'متوسط' : 'avg'}`}
                </div>
              </div>
              {i < (snap?.stages.length || 0) - 1 && <span className="mon-arrow" style={{ padding: '0 4px' }}>→</span>}
            </Fragment>
          ))}
        </div>
      </section>

      {/* Priority buckets + technician load */}
      <section style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        <div className="card" style={{ padding: 14 }}>
          <div style={{ fontSize: 12, color: 'var(--text-faint)', marginBottom: 10 }}>
            {lang === 'ar' ? 'توزيع الأولوية' : 'Priority distribution'}
          </div>
          <div style={{ display: 'flex', gap: 16 }}>
            {['URGENT', 'HIGH', 'NORMAL', 'LOW'].map(level => (
              <div key={level} style={{ flex: 1 }}>
                <div style={{
                  fontSize: 11, color: {
                    URGENT: 'var(--danger)', HIGH: '#f59e0b', NORMAL: '#6b8cff', LOW: 'var(--text-faint)',
                  }[level],
                }}>{level}</div>
                <div style={{ fontSize: 20, fontWeight: 600 }}>{snap?.priorityBuckets?.[level] ?? 0}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="card" style={{ padding: 14 }}>
          <div style={{ fontSize: 12, color: 'var(--text-faint)', marginBottom: 10 }}>
            {lang === 'ar' ? 'حمل الفنيين' : 'Technician load'}
          </div>
          {(snap?.technicianLoad || []).slice(0, 6).map(tc => (
            <div key={tc.id} style={{
              display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0', fontSize: 13,
            }}>
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{tc.name}</span>
              {tc.urgent > 0 && <span className="pill" style={{ background: 'var(--danger)', color: '#fff', fontSize: 10 }}>{tc.urgent} URG</span>}
              <span className="pill" style={{ background: 'var(--bg-raised)' }}>{tc.count}</span>
            </div>
          ))}
          {!(snap?.technicianLoad || []).length && (
            <div style={{ color: 'var(--text-faint)', fontSize: 12 }}>
              {lang === 'ar' ? 'لا يوجد فنيون نشطون' : 'No active technicians'}
            </div>
          )}
        </div>
      </section>

      {/* Per-stage samples */}
      <section>
        <div style={{ fontSize: 12, color: 'var(--text-faint)', marginBottom: 8 }}>
          {lang === 'ar' ? 'طلبات مختارة من كل مرحلة' : 'Sample orders per stage'}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(260px,1fr))', gap: 10 }}>
          {(snap?.stages || []).filter(s => s.count > 0).map(s => (
            <div key={s.status} className="card" style={{ padding: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <StatusPill status={s.status} lang={lang}/>
                <span style={{ fontSize: 11, color: 'var(--text-faint)', marginLeft: 'auto' }}>
                  {s.count} · {s.avgHoursInStage}h {lang === 'ar' ? 'متوسط' : 'avg'}
                </span>
              </div>
              {s.sample.map(o => (
                <div key={o.orderId} style={{
                  display: 'flex', alignItems: 'center', gap: 6, fontSize: 12,
                  padding: '3px 0', color: o.delayed ? 'var(--danger)' : 'inherit',
                }}>
                  <span className="mono" style={{ flex: 1 }}>{o.orderNumber}</span>
                  <span style={{ fontSize: 10, color: 'var(--text-faint)' }}>{o.hoursInStage}h</span>
                  <span className="pill" style={{ background: 'var(--bg-raised)', fontSize: 10 }}>{o.priorityScore}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </section>

      {/* Event log */}
      {events.length > 0 && (
        <section>
          <div style={{ fontSize: 12, color: 'var(--text-faint)', marginBottom: 8 }}>
            {lang === 'ar' ? 'تحديثات مباشرة' : 'Recent live events'}
          </div>
          <div className="card" style={{ padding: 10, maxHeight: 220, overflowY: 'auto' }}>
            {events.map((e, i) => (
              <div key={i} style={{
                display: 'flex', gap: 8, fontSize: 12, padding: '3px 0',
                borderTop: i === 0 ? 'none' : '1px solid var(--border)',
              }}>
                <span style={{ color: 'var(--text-faint)', minWidth: 64 }}>
                  {new Date(e.timestamp).toLocaleTimeString()}
                </span>
                <span className="mono">{e.orderNumber}</span>
                <span style={{ color: 'var(--text-muted)' }}>
                  {e.from ? `${e.from} → ${e.to}` : e.to}
                </span>
                {e.role && <span className="pill" style={{ fontSize: 10 }}>{e.role}</span>}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

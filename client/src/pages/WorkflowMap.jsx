import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { I18N } from '../data.js';
import { StatusPill } from '../primitives.jsx';
import { useAuth } from '../auth.jsx';

// Visual Workflow Builder — read-only viewer (Docs/VISUAL_WORKFLOW_BUILDER.md).
// Pulls the live engine config from GET /workflow and renders the graph
// horizontally. Full drag-and-drop editing with versioning + simulation is
// called out in the doc but is a separate workstream; this page keeps the
// visual contract visible so admins can verify role gating without reading
// code.

const ROW_LAYOUT = [
  ['RECEIVED'],
  ['INSPECTION'],
  ['WAITING_APPROVAL'],
  ['IN_REPAIR', 'QUALITY_CHECK'],
  ['READY_FOR_RETURN'],
  ['RETURNED_TO_SHOP'],
  ['DELIVERED'],
  ['CLOSED'],
];

export function WorkflowMapPage({ lang }) {
  const t = I18N[lang];
  const { user } = useAuth();
  const [cfg, setCfg] = useState(null);
  const [err, setErr] = useState(null);

  useEffect(() => {
    api.getWorkflow().then(setCfg).catch(e => setErr(e.message));
  }, []);

  if (user?.role !== 'ADMIN') {
    return <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-muted)' }}>Admin only.</div>;
  }
  if (err)  return <div style={{ padding: 32, color: 'var(--danger)' }}>{err}</div>;
  if (!cfg) return <div style={{ padding: 32, color: 'var(--text-muted)' }}>Loading workflow…</div>;

  const stateById = Object.fromEntries(cfg.states.map(s => [s.id, s]));
  const transitions = cfg.transitions;

  return (
    <div style={{ padding: 20, display: 'grid', gap: 16 }}>
      <header>
        <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>
          {lang === 'ar' ? 'خريطة سير العمل' : 'Workflow map'}
        </h1>
        <div style={{ fontSize: 12, color: 'var(--text-faint)', marginTop: 4 }}>
          {lang === 'ar'
            ? 'عرض حي لمحرك الحالات — الأدوار المسموح بها لكل انتقال'
            : 'Live view of the state-machine engine — showing allowed roles per transition.'}
        </div>
      </header>

      <div style={{
        background: 'var(--bg-raised)', border: '1px solid var(--border)',
        borderRadius: 12, padding: 24,
      }}>
        <div style={{ display: 'grid', gap: 18 }}>
          {ROW_LAYOUT.map((row, rowIdx) => (
            <div key={rowIdx}>
              <div style={{ display: 'flex', gap: 16, justifyContent: 'center', flexWrap: 'wrap' }}>
                {row.map(id => {
                  const st = stateById[id];
                  if (!st) return null;
                  return (
                    <div key={id} style={{
                      minWidth: 210, padding: 12,
                      borderRadius: 10,
                      background: 'var(--bg)',
                      border: st.terminal ? '1.5px dashed var(--text-faint)' : '1px solid var(--border)',
                    }}>
                      <StatusPill status={id} lang={lang}/>
                      <div style={{ fontSize: 11, color: 'var(--text-faint)', marginTop: 8 }}>
                        {lang === 'ar' ? 'أدوار مسموح بها' : 'Allowed roles'}
                      </div>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 4 }}>
                        {st.allowedRoles.map(r => (
                          <span key={r} className="pill" style={{
                            fontSize: 10, background: 'var(--bg-raised)',
                          }}>{r}</span>
                        ))}
                      </div>
                      {!!st.next.length && (
                        <div style={{ marginTop: 8, fontSize: 11, color: 'var(--text-faint)' }}>
                          → {st.next.map(n => t.status[n] || n).join(' · ')}
                        </div>
                      )}
                      {st.terminal && (
                        <div style={{ marginTop: 8, fontSize: 11, color: 'var(--text-faint)' }}>
                          {lang === 'ar' ? 'حالة نهائية' : 'Terminal state'}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              {rowIdx < ROW_LAYOUT.length - 1 && (
                <div style={{ textAlign: 'center', color: 'var(--text-faint)', fontSize: 20, marginTop: 6 }}>↓</div>
              )}
            </div>
          ))}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        <div className="card" style={{ padding: 14 }}>
          <div style={{ fontSize: 12, color: 'var(--text-faint)', marginBottom: 8 }}>
            {lang === 'ar' ? 'انتقالات' : 'Transitions'}
          </div>
          <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ color: 'var(--text-faint)', textAlign: 'left' }}>
                <th style={{ padding: '4px 6px' }}>From</th>
                <th style={{ padding: '4px 6px' }}>To</th>
                <th style={{ padding: '4px 6px' }}>Roles</th>
              </tr>
            </thead>
            <tbody>
              {transitions.map((e, i) => (
                <tr key={i} style={{ borderTop: '1px solid var(--border)' }}>
                  <td style={{ padding: '4px 6px' }}>{t.status[e.from] || e.from}</td>
                  <td style={{ padding: '4px 6px' }}>{t.status[e.to] || e.to}</td>
                  <td style={{ padding: '4px 6px', color: 'var(--text-muted)' }}>
                    {e.allowedRoles.join(' · ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="card" style={{ padding: 14 }}>
          <div style={{ fontSize: 12, color: 'var(--text-faint)', marginBottom: 8 }}>
            {lang === 'ar' ? 'بوابات' : 'Gates'}
          </div>
          {cfg.gates.map((g, i) => (
            <div key={i} style={{ fontSize: 12, padding: '4px 0' }}>
              <span className="pill" style={{ background: 'var(--bg-raised)', marginRight: 6 }}>{g.on}</span>
              {lang === 'ar' ? 'يتطلب' : 'requires'} <code style={{ fontSize: 11 }}>{g.requires}</code>
              {g.except && <span style={{ color: 'var(--text-faint)' }}>{' '}({lang === 'ar' ? 'إلا من' : 'except from'} {g.except.from})</span>}
            </div>
          ))}
          <div style={{ fontSize: 11, color: 'var(--text-faint)', marginTop: 14, lineHeight: 1.6 }}>
            {lang === 'ar'
              ? 'تم تفعيل البوابات في server/src/workflow.js#assertTransition ولا يمكن تجاوزها من العميل.'
              : 'Gates are enforced in server/src/workflow.js#assertTransition and cannot be bypassed from the client.'}
          </div>
        </div>
      </div>
    </div>
  );
}

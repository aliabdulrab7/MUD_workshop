import { useEffect, useState } from 'react';
import {
  I18N, STATUS_ORDER, customerPresent, piecePresent, branchPresent, issuePresent,
  formatDate, formatMoney,
} from '../data.js';
import { Icon } from '../icons.jsx';
import { StatusPill } from '../primitives.jsx';
import { api } from '../api.js';

// Stages displayed to the public (skip internal WAITING_APPROVAL / CLOSED).
const PUBLIC_STAGES = [
  'RECEIVED', 'INSPECTION', 'IN_REPAIR', 'QUALITY_CHECK', 'READY_FOR_RETURN', 'DELIVERED',
];

export function TrackPage({ lang, initialNumber }) {
  const t = I18N[lang];
  const dir = lang === 'ar' ? 'rtl' : 'ltr';

  const [input, setInput] = useState(initialNumber || '');
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  async function lookup(number) {
    if (!number.trim()) return;
    setLoading(true); setError(null);
    try {
      const data = await api.trackOrder(number.trim());
      setOrder(data);
    } catch (e) {
      setOrder(null);
      setError(e.message || (lang === 'ar' ? 'لم يتم العثور على الطلب' : 'Order not found'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (initialNumber) lookup(initialNumber);
  }, [initialNumber]);

  return (
    <div style={{ background: 'var(--bg)', minHeight: '100vh', padding: '0 24px 48px' }}>
      <div className="track-shell">
        <div style={{ textAlign: 'center', marginBottom: 24, paddingTop: 32 }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, marginBottom: 20 }}>
            <div className="brand-mark" style={{ width: 28, height: 28, fontSize: 13 }}>W</div>
            <div style={{ fontWeight: 600, fontSize: 14 }}>Workbench</div>
          </div>
          <h1 style={{ fontSize: 22, fontWeight: 600, margin: 0, letterSpacing: '-0.01em' }}>
            {lang === 'ar' ? 'تتبّع طلبك' : 'Track your order'}
          </h1>
          <div style={{ color: 'var(--text-muted)', fontSize: 13, marginTop: 6 }}>
            {order
              ? (lang === 'ar'
                  ? `مرحبًا ${customerPresent(order).ar} — إليك حالة طلبك الآن`
                  : `Hi ${customerPresent(order).en.split(' ')[0]} — here's the status right now`)
              : (lang === 'ar' ? 'أدخل رقم الطلب المُرسل إليك' : 'Enter the order number sent to you')}
          </div>
        </div>

        {!order && (
          <form onSubmit={(e) => { e.preventDefault(); lookup(input); }}
                style={{ display: 'flex', gap: 8, maxWidth: 420, margin: '0 auto 24px' }}>
            <input className="input mono" style={{ flex: 1, fontSize: 14 }}
                   placeholder="WB-20260418-0042"
                   value={input}
                   onChange={e => setInput(e.target.value)}/>
            <button type="submit" className="btn btn-primary" disabled={loading || !input.trim()}>
              {loading ? '…' : (lang === 'ar' ? 'تتبّع' : 'Track')}
            </button>
          </form>
        )}

        {error && !order && (
          <div style={{
            maxWidth: 420, margin: '0 auto 20px',
            padding: '10px 14px', background: 'var(--danger-soft)', color: 'var(--danger)',
            borderRadius: 6, fontSize: 12.5, textAlign: 'center',
          }}>
            {error}
          </div>
        )}

        {order && (
          <TrackCard order={order} lang={lang} dir={dir} t={t}
                     onReset={() => { setOrder(null); setInput(''); }}
                     onRefresh={() => lookup(order.orderNumber)}/>
        )}
      </div>
    </div>
  );
}

function TrackCard({ order, lang, dir, t, onReset, onRefresh }) {
  const cust = customerPresent(order);
  const piece = piecePresent(order);
  const branch = branchPresent(order);
  const issue = issuePresent(order);
  const stages = PUBLIC_STAGES;

  // Customer cost-approval (Docs approval flow). Show an inline decision
  // card when the order is waiting for approval and we have a cost to show.
  const pendingApproval =
    order.approvalStatus === 'PENDING' &&
    order.approvalToken &&
    order.diagnosis?.estimatedCost > 0;
  const alreadyDecided = order.approvalStatus === 'APPROVED' || order.approvalStatus === 'REJECTED';

  // Find the farthest stage the order has actually reached (via history)
  // so that e.g. an order currently in WAITING_APPROVAL shows "Inspection" done.
  const reachedAll = new Set(
    (order.history || []).map(h => h.status)
      .concat([order.status])
      // collapse server-only statuses onto the public stage they imply
      .map(s => ({
        RECEIVED: 'RECEIVED',
        INSPECTION: 'INSPECTION',
        WAITING_APPROVAL: 'INSPECTION',
        IN_REPAIR: 'IN_REPAIR',
        QUALITY_CHECK: 'QUALITY_CHECK',
        READY_FOR_RETURN: 'READY_FOR_RETURN',
        RETURNED_TO_SHOP: 'READY_FOR_RETURN',
        DELIVERED: 'DELIVERED',
        CLOSED: 'DELIVERED',
      }[s] || s))
  );

  const currentIdx = Math.max(0, stages.findLastIndex(s => reachedAll.has(s)));
  const serviceTotal = (order.services || []).reduce((s, x) => s + (x.price || 0), 0);

  return (
    <div className="track-card">
      <div className="track-hero">
        <div className="track-mark">{order.orderNumber.slice(-3)}</div>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 600, fontSize: 15 }}>{order.orderNumber}</div>
          <div style={{ color: 'var(--text-muted)', fontSize: 12.5, marginTop: 2 }}>
            {piece[lang]} · {issue[lang] || '—'}
          </div>
        </div>
        <StatusPill status={order.status} dir={dir}/>
      </div>

      <div style={{ padding: '20px 4px', background: 'var(--bg-soft)', borderRadius: 8, marginTop: 16 }}>
        <div dir={dir} style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '0 14px 8px', fontSize: 11, color: 'var(--text-muted)',
          textTransform: 'uppercase', letterSpacing: '0.04em',
        }}>
          <span>{lang === 'ar' ? 'بدأ' : 'Started'}</span>
          <span>
            {lang === 'ar' ? 'متوقّع الوصول للفرع' : 'Ready for pickup'}:{' '}
            <span className="mono" style={{ color: 'var(--text)' }}>{formatDate(order.etaAt, dir)}</span>
          </span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${stages.length}, 1fr)`, gap: 0, padding: '8px 14px', position: 'relative' }}>
          {stages.map((s, i) => {
            const done = i < currentIdx;
            const cur = i === currentIdx;
            return (
              <div key={s} style={{ position: 'relative', textAlign: 'center' }}>
                {i < stages.length - 1 && (
                  <div style={{
                    position: 'absolute', top: 9, left: '50%', right: '-50%',
                    height: 2, background: done ? 'var(--primary)' : 'var(--border)',
                  }}/>
                )}
                <div style={{
                  width: 20, height: 20, borderRadius: '50%', margin: '0 auto 8px',
                  background: done ? 'var(--primary)' : 'var(--bg-raised)',
                  border: `2px solid ${done || cur ? 'var(--primary)' : 'var(--border-strong)'}`,
                  boxShadow: cur ? '0 0 0 4px var(--primary-ring)' : 'none',
                  position: 'relative', zIndex: 1,
                  display: 'grid', placeItems: 'center',
                  color: '#fff', fontSize: 10,
                }}>
                  {done ? '✓' : ''}
                  {cur && <span style={{ width: 8, height: 8, borderRadius: 50, background: 'var(--primary)' }}/>}
                </div>
                <div style={{
                  fontSize: 10.5,
                  color: cur ? 'var(--text)' : 'var(--text-muted)',
                  fontWeight: cur ? 600 : 400, lineHeight: 1.2,
                }}>
                  {I18N[lang].status[s]}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {pendingApproval && (
        <ApprovalBlock order={order} lang={lang} dir={dir} onDecided={onRefresh}/>
      )}

      {alreadyDecided && (
        <div style={{
          marginTop: 16, padding: 12,
          background: order.approvalStatus === 'APPROVED' ? 'var(--primary-soft)' : 'var(--danger-soft)',
          color: order.approvalStatus === 'APPROVED' ? 'var(--primary)' : 'var(--danger)',
          borderRadius: 8, fontSize: 12.5, textAlign: 'center',
        }}>
          {order.approvalStatus === 'APPROVED'
            ? (lang === 'ar' ? '✓ تمت الموافقة على التسعير' : '✓ You approved this quote')
            : (lang === 'ar' ? '✕ تم رفض التسعير' : '✕ You declined this quote')}
        </div>
      )}

      <div style={{ marginTop: 20, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div style={{ padding: 14, background: 'var(--bg-soft)', borderRadius: 8 }}>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 4 }}>
            {lang === 'ar' ? 'استلام في' : 'Dropped off at'}
          </div>
          <div style={{ fontSize: 13, fontWeight: 500 }}>{branch[lang]}</div>
          <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
            {new Date(order.createdAt).toLocaleDateString(lang === 'ar' ? 'ar' : 'en', { day: 'numeric', month: 'short' })}
          </div>
        </div>
        <div style={{ padding: 14, background: 'var(--bg-soft)', borderRadius: 8 }}>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 4 }}>
            {lang === 'ar' ? 'القيمة المُقدّرة' : 'Estimated total'}
          </div>
          <div className="mono" style={{ fontSize: 14, fontWeight: 600 }}>
            {serviceTotal ? formatMoney(serviceTotal, dir)
              : (order.diagnosis?.estimatedCost
                  ? formatMoney(order.diagnosis.estimatedCost, dir)
                  : '—')}
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
            {order.services?.length
              ? `${order.services.length} ${lang === 'ar' ? 'خدمة' : 'services'}`
              : (lang === 'ar' ? 'بانتظار التسعير' : 'pending quote')}
          </div>
        </div>
      </div>

      <div style={{ marginTop: 20, display: 'flex', gap: 8 }}>
        {order.branch?.phone ? (
          <a className="btn btn-lg btn-primary" style={{ flex: 1, justifyContent: 'center' }}
             href={`tel:+${String(order.branch.phone).replace(/[^0-9]/g, '')}`}>
            <Icon.Phone size={13}/> {lang === 'ar' ? 'تواصل مع الفرع' : 'Contact branch'}
          </a>
        ) : (
          <button className="btn btn-lg btn-primary" style={{ flex: 1, justifyContent: 'center' }} disabled>
            <Icon.Phone size={13}/> {lang === 'ar' ? 'تواصل مع الفرع' : 'Contact branch'}
          </button>
        )}
        <button className="btn btn-lg" style={{ flex: 1, justifyContent: 'center' }}
                onClick={onReset}>
          <Icon.Refresh size={13}/> {lang === 'ar' ? 'تتبّع طلب آخر' : 'Track another'}
        </button>
      </div>

      <div style={{ marginTop: 16, fontSize: 11, color: 'var(--text-faint)', textAlign: 'center' }}>
        {lang === 'ar' ? 'يُحدَّث تلقائيًا · لا يتطلب إنشاء حساب' : 'Auto-updates · no account required'}
      </div>
    </div>
  );
}

// Inline cost-approval block for /track — reuses the existing submitApproval
// endpoint used by /approve/:token. Presented as a highlighted card above
// the branch/value tiles so it's the primary CTA when a quote is pending.
function ApprovalBlock({ order, lang, dir, onDecided }) {
  const [note, setNote]         = useState('');
  const [submitting, setSubmit] = useState(false);
  const [err, setErr]           = useState(null);
  const d = order.diagnosis || {};

  async function submit(decision) {
    if (submitting) return;
    setSubmit(true); setErr(null);
    try {
      await api.submitApproval(order.approvalToken, decision, note.trim() || undefined);
      onDecided?.();
    } catch (e) {
      setErr(e.message || (lang === 'ar' ? 'تعذّر تسجيل القرار' : 'Could not record decision'));
      setSubmit(false);
    }
  }

  return (
    <div style={{
      marginTop: 20, padding: 16, borderRadius: 10,
      background: 'var(--bg-soft)',
      border: '1px solid var(--primary-soft, var(--border))',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <Icon.Sparkle size={14}/>
        <div style={{ fontWeight: 600, fontSize: 14 }}>
          {lang === 'ar' ? 'مراجعة تقدير التصليح' : 'Review your repair quote'}
        </div>
      </div>

      {d.problem && (
        <div style={{ fontSize: 12.5, marginBottom: 8 }}>
          <span style={{ color: 'var(--text-muted)' }}>{lang === 'ar' ? 'المشكلة' : 'Problem'}: </span>
          {d.problem}
        </div>
      )}
      {d.solution && (
        <div style={{ fontSize: 12.5, marginBottom: 8 }}>
          <span style={{ color: 'var(--text-muted)' }}>{lang === 'ar' ? 'الحل' : 'Solution'}: </span>
          {d.solution}
        </div>
      )}
      {d.materialsRequired && (
        <div style={{ fontSize: 12.5, marginBottom: 8 }}>
          <span style={{ color: 'var(--text-muted)' }}>{lang === 'ar' ? 'المواد' : 'Materials'}: </span>
          {d.materialsRequired}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 10 }}>
        <div style={{ padding: 10, background: 'var(--bg-raised)', borderRadius: 6 }}>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            {lang === 'ar' ? 'التكلفة' : 'Cost'}
          </div>
          <div className="mono" style={{ fontSize: 16, fontWeight: 600 }}>
            {formatMoney(d.estimatedCost, dir)}
          </div>
        </div>
        <div style={{ padding: 10, background: 'var(--bg-raised)', borderRadius: 6 }}>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            {lang === 'ar' ? 'المدة' : 'Time'}
          </div>
          <div className="mono" style={{ fontSize: 16, fontWeight: 600 }}>
            {d.estimatedTimeHours != null ? `${d.estimatedTimeHours}h` : '—'}
          </div>
        </div>
      </div>

      <textarea className="input" rows={2} value={note} onChange={e => setNote(e.target.value)}
                placeholder={lang === 'ar' ? 'ملاحظات (اختياري)' : 'Notes (optional)'}
                style={{ width: '100%', fontSize: 13, marginTop: 10, resize: 'vertical' }}/>

      {err && (
        <div style={{
          marginTop: 10, padding: '8px 12px',
          background: 'var(--danger-soft)', color: 'var(--danger)',
          borderRadius: 6, fontSize: 12.5,
        }}>{err}</div>
      )}

      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <button className="btn btn-primary" style={{ flex: 1, justifyContent: 'center' }}
                disabled={submitting} onClick={() => submit('APPROVED')}>
          <Icon.Check size={13}/>
          {submitting
            ? (lang === 'ar' ? '…جاري' : '…working')
            : (lang === 'ar' ? 'موافق — ابدأ التصليح' : 'Approve — start repair')}
        </button>
        <button className="btn" style={{ flex: 1, justifyContent: 'center' }}
                disabled={submitting} onClick={() => submit('REJECTED')}>
          <Icon.X size={13}/>
          {lang === 'ar' ? 'إلغاء الطلب' : 'Decline'}
        </button>
      </div>
    </div>
  );
}

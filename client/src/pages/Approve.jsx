// Customer cost-approval page.
//
// Rendered for /approve/:token — public, no auth. The token is the capability;
// the server validates it and invalidates on first decision. A single page
// handles four UI states: loading, invalid/expired link, pending (decision
// form), and final (already-decided confirmation).

import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Icon } from '../icons.jsx';
import { formatMoney } from '../data.js';

export function ApprovePage({ lang, token }) {
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const [loading, setLoading]   = useState(true);
  const [data, setData]         = useState(null);
  const [loadErr, setLoadErr]   = useState(null);
  const [note, setNote]         = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitErr, setSubmitErr]   = useState(null);
  const [decided, setDecided]   = useState(null); // 'APPROVED' | 'REJECTED' after submit

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const d = await api.getApproval(token);
        if (!alive) return;
        setData(d);
        if (d.approvalStatus && d.approvalStatus !== 'PENDING') {
          setDecided(d.approvalStatus);
        }
      } catch (e) {
        if (!alive) return;
        setLoadErr(e.message || (lang === 'ar' ? 'الرابط غير صالح' : 'Link is invalid'));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [token, lang]);

  async function submit(decision) {
    if (submitting) return;
    setSubmitting(true); setSubmitErr(null);
    try {
      await api.submitApproval(token, decision, note.trim() || undefined);
      setDecided(decision);
    } catch (e) {
      setSubmitErr(e.message || (lang === 'ar' ? 'تعذّر تسجيل القرار' : 'Could not record decision'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div style={{ background: 'var(--bg)', minHeight: '100vh', padding: '0 24px 48px' }} dir={dir}>
      <div className="track-shell">
        <div style={{ textAlign: 'center', marginBottom: 24, paddingTop: 32 }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, marginBottom: 20 }}>
            <div className="brand-mark" style={{ width: 28, height: 28, fontSize: 13 }}>W</div>
            <div style={{ fontWeight: 600, fontSize: 14 }}>Workbench</div>
          </div>
          <h1 style={{ fontSize: 22, fontWeight: 600, margin: 0, letterSpacing: '-0.01em' }}>
            {lang === 'ar' ? 'مراجعة تقدير التصليح' : 'Review your repair quote'}
          </h1>
          <div style={{ color: 'var(--text-muted)', fontSize: 13, marginTop: 6 }}>
            {lang === 'ar'
              ? 'يرجى الموافقة أو الرفض لمتابعة الطلب'
              : 'Please approve or decline to proceed with your order'}
          </div>
        </div>

        {loading && (
          <div style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: 13, padding: 24 }}>
            {lang === 'ar' ? '…جاري التحميل' : 'Loading…'}
          </div>
        )}

        {!loading && loadErr && (
          <div className="track-card" style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 32, marginBottom: 8, opacity: 0.5 }}>
              <Icon.Warn size={32}/>
            </div>
            <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 4 }}>
              {lang === 'ar' ? 'الرابط غير صالح' : 'Link no longer valid'}
            </div>
            <div style={{ color: 'var(--text-muted)', fontSize: 12.5 }}>
              {lang === 'ar'
                ? 'ربما تم استخدام هذا الرابط من قبل، أو انتهت صلاحيته. تواصل مع الفرع إذا كنت تحتاج إلى رابط جديد.'
                : 'This link may have already been used or expired. Contact the branch if you need a new one.'}
            </div>
          </div>
        )}

        {!loading && !loadErr && data && (
          decided
            ? <DecidedCard data={data} decision={decided} lang={lang} dir={dir}/>
            : (
              <QuoteCard data={data} lang={lang} dir={dir}
                         note={note} setNote={setNote}
                         submit={submit} submitting={submitting} submitErr={submitErr}/>
            )
        )}

        <div style={{ marginTop: 16, fontSize: 11, color: 'var(--text-faint)', textAlign: 'center' }}>
          {lang === 'ar' ? 'رابط آمن لمرة واحدة · لا يتطلب إنشاء حساب' : 'Secure single-use link · no account required'}
        </div>
      </div>
    </div>
  );
}

function QuoteCard({ data, lang, dir, note, setNote, submit, submitting, submitErr }) {
  const d = data.diagnosis;
  const item = data.items?.[0];
  const pieceEn = [item?.material, item?.itemType].filter(Boolean).join(' ').toLowerCase() || 'item';
  const hours = d?.estimatedTimeHours;

  return (
    <div className="track-card">
      <div className="track-hero">
        <div className="track-mark">{data.orderNumber?.slice(-3)}</div>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 600, fontSize: 15 }}>{data.orderNumber}</div>
          <div style={{ color: 'var(--text-muted)', fontSize: 12.5, marginTop: 2 }}>
            {lang === 'ar'
              ? (data.customer?.nameAr || data.customer?.name || '')
              : (data.customer?.name || '')}
            {' · '}
            {pieceEn}
          </div>
        </div>
      </div>

      <div style={{ marginTop: 16, padding: 14, background: 'var(--bg-soft)', borderRadius: 8 }}>
        <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 6 }}>
          {lang === 'ar' ? 'المشكلة' : 'Problem found'}
        </div>
        <div style={{ fontSize: 13.5, lineHeight: 1.5 }}>{d?.problem || '—'}</div>

        {d?.solution && (
          <>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginTop: 14, marginBottom: 6 }}>
              {lang === 'ar' ? 'الحل المقترح' : 'Proposed solution'}
            </div>
            <div style={{ fontSize: 13.5, lineHeight: 1.5 }}>{d.solution}</div>
          </>
        )}

        {d?.materialsRequired && (
          <>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginTop: 14, marginBottom: 6 }}>
              {lang === 'ar' ? 'المواد المطلوبة' : 'Materials required'}
            </div>
            <div style={{ fontSize: 13.5, lineHeight: 1.5 }}>{d.materialsRequired}</div>
          </>
        )}
      </div>

      <div style={{ marginTop: 12, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div style={{ padding: 14, background: 'var(--bg-soft)', borderRadius: 8 }}>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 4 }}>
            {lang === 'ar' ? 'التكلفة المُقدّرة' : 'Estimated cost'}
          </div>
          <div className="mono" style={{ fontSize: 18, fontWeight: 600 }}>
            {d?.estimatedCost != null ? formatMoney(d.estimatedCost, dir) : '—'}
          </div>
        </div>
        <div style={{ padding: 14, background: 'var(--bg-soft)', borderRadius: 8 }}>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 4 }}>
            {lang === 'ar' ? 'المدة المتوقعة' : 'Estimated time'}
          </div>
          <div className="mono" style={{ fontSize: 18, fontWeight: 600 }}>
            {hours != null
              ? `${hours} ${lang === 'ar' ? 'ساعة' : hours === 1 ? 'hour' : 'hours'}`
              : '—'}
          </div>
        </div>
      </div>

      <div style={{ marginTop: 16 }}>
        <label style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block', marginBottom: 6 }}>
          {lang === 'ar' ? 'ملاحظات (اختياري)' : 'Notes (optional)'}
        </label>
        <textarea className="input" rows={2}
                  value={note}
                  onChange={e => setNote(e.target.value)}
                  placeholder={lang === 'ar' ? 'أي ملاحظات قبل البدء…' : 'Anything we should know before starting…'}
                  style={{ width: '100%', resize: 'vertical', fontSize: 13 }}/>
      </div>

      {submitErr && (
        <div style={{
          marginTop: 12, padding: '10px 14px',
          background: 'var(--danger-soft)', color: 'var(--danger)',
          borderRadius: 6, fontSize: 12.5,
        }}>
          {submitErr}
        </div>
      )}

      <div style={{ marginTop: 16, display: 'flex', gap: 8 }}>
        <button className="btn btn-lg btn-primary" style={{ flex: 1, justifyContent: 'center' }}
                disabled={submitting}
                onClick={() => submit('APPROVED')}>
          <Icon.Check size={13}/>
          {submitting
            ? (lang === 'ar' ? '…جاري' : '…working')
            : (lang === 'ar' ? 'موافق — ابدأ التصليح' : 'Approve — start repair')}
        </button>
        <button className="btn btn-lg" style={{ flex: 1, justifyContent: 'center' }}
                disabled={submitting}
                onClick={() => submit('REJECTED')}>
          <Icon.X size={13}/>
          {lang === 'ar' ? 'إلغاء الطلب' : 'Decline'}
        </button>
      </div>
    </div>
  );
}

function DecidedCard({ data, decision, lang }) {
  const approved = decision === 'APPROVED';
  return (
    <div className="track-card" style={{ textAlign: 'center' }}>
      <div style={{
        width: 44, height: 44, borderRadius: 22, margin: '4px auto 12px',
        background: approved ? 'var(--primary-soft)' : 'var(--danger-soft)',
        color: approved ? 'var(--primary)' : 'var(--danger)',
        display: 'grid', placeItems: 'center',
      }}>
        {approved ? <Icon.Check size={22}/> : <Icon.X size={22}/>}
      </div>
      <div style={{ fontWeight: 600, fontSize: 16, marginBottom: 4 }}>
        {approved
          ? (lang === 'ar' ? 'تم تأكيد الموافقة' : 'Approval confirmed')
          : (lang === 'ar' ? 'تم تسجيل رفض التصليح' : 'Repair declined')}
      </div>
      <div style={{ color: 'var(--text-muted)', fontSize: 13, lineHeight: 1.5, maxWidth: 320, margin: '0 auto' }}>
        {approved
          ? (lang === 'ar'
              ? `سنبدأ العمل على طلبك ${data.orderNumber} مباشرة، وسنُعلمك عند اكتماله.`
              : `We'll start work on ${data.orderNumber} right away and notify you when it's done.`)
          : (lang === 'ar'
              ? `تم إلغاء طلب التصليح ${data.orderNumber}. تواصل مع الفرع لترتيب استلام القطعة.`
              : `Repair for ${data.orderNumber} has been cancelled. Contact the branch to arrange pickup.`)}
      </div>
    </div>
  );
}

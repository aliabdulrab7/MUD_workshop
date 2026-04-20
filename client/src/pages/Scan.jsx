import { useEffect, useMemo, useRef, useState } from 'react';
import {
  I18N, customerPresent, piecePresent, branchPresent, techPresent, formatDate,
} from '../data.js';
import { Icon } from '../icons.jsx';
import { Kbd, StatusPill } from '../primitives.jsx';
import { api } from '../api.js';

// Five operating modes:
//   lookup  — read-only: fetch the order for preview, no status change
//   arrival — bulk workshop intake: RECEIVED → INSPECTION
//   return  — bulk outbound: READY_FOR_RETURN → RETURNED_TO_SHOP
//   start   — technician pickup: WAITING_APPROVAL → IN_REPAIR (claims the order)
//   finish  — technician hands to QC: IN_REPAIR → QUALITY_CHECK (requires a
//             short `workDone` note, which becomes the RepairReport text)
//
// In bulk modes each successful scan is appended to a feed with a counter;
// errors (not-found, wrong status) surface as red rows without breaking the
// flow so the technician can keep scanning.

const MODES = ['lookup', 'arrival', 'return', 'start', 'finish'];

export function ScanPage({ lang, onOpenOrder }) {
  const t = I18N[lang];
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const ar = lang === 'ar';

  const [mode, setMode] = useState('lookup');
  const [result, setResult] = useState(null);
  const [buffer, setBuffer] = useState('');
  const [listening, setListening] = useState(true);
  const [lastScanAt, setLastScanAt] = useState(null);
  const [feed, setFeed] = useState([]);
  const [error, setError] = useState(null);
  // When `finish` mode scans an order, we pause and show a modal asking the
  // tech for a short workDone note before POSTing — the note becomes the
  // RepairReport on the server. { code, workDone, busy }.
  const [pendingFinish, setPendingFinish] = useState(null);
  const inputRef = useRef(null);
  const finishNoteRef = useRef(null);
  const lastKeyTs = useRef(0);

  useEffect(() => {
    // Stop hijacking keyboard focus while the finish-note modal is open —
    // otherwise the hidden scanner input swallows the note keystrokes.
    if (!listening || pendingFinish) return;
    const el = inputRef.current;
    if (!el) return;
    const focus = () => { if (document.activeElement !== el) el.focus(); };
    focus();
    const iv = setInterval(focus, 500);
    const onClick = (e) => {
      const tag = e.target.tagName;
      if (tag !== 'BUTTON' && tag !== 'INPUT' && tag !== 'TEXTAREA') focus();
    };
    document.addEventListener('click', onClick);
    return () => { clearInterval(iv); document.removeEventListener('click', onClick); };
  }, [listening, pendingFinish]);

  useEffect(() => {
    if (pendingFinish && finishNoteRef.current) finishNoteRef.current.focus();
  }, [pendingFinish]);

  function handleKeyDown(e) {
    const now = Date.now();
    const delta = now - lastKeyTs.current;
    lastKeyTs.current = now;

    if (e.key === 'Enter') {
      e.preventDefault();
      const value = buffer.trim();
      if (value.length >= 3) processScan(value);
      setBuffer('');
      return;
    }
    if (e.key === 'Escape') { setBuffer(''); return; }

    if (delta > 300 && buffer.length > 0) {
      setBuffer(e.key.length === 1 ? e.key : '');
      return;
    }
    if (e.key.length === 1) setBuffer(b => b + e.key);
  }

  async function processScan(value) {
    setError(null);
    const normalised = value.trim().toUpperCase();

    if (mode === 'lookup') {
      try {
        const res = await api.scan(normalised, 'lookup');
        const full = res.order;
        setResult(full);
        setLastScanAt(Date.now());
        setFeed(prev => [
          { kind: 'ok', id: full.id, order: full, ts: Date.now(), code: normalised, mode },
          ...prev.filter(r => r.id !== full.id),
        ].slice(0, 20));
      } catch (e) {
        setError(e.message || (ar ? 'تعذر البحث' : 'Lookup failed'));
        setFeed(prev => [
          { kind: 'err', id: `err-${Date.now()}`, code: normalised, ts: Date.now(), mode, reason: e.message },
          ...prev,
        ].slice(0, 20));
      }
      return;
    }

    // Finish mode doesn't POST yet — we need a workDone note first. Open the
    // modal pre-seeded with the scanned code; the modal submit calls submitScan().
    if (mode === 'finish') {
      setPendingFinish({ code: normalised, workDone: '', busy: false });
      return;
    }

    // arrival / return / start — POST immediately.
    await submitScan(normalised, mode);
  }

  async function submitScan(code, m, workDone) {
    try {
      const res = await api.scan(code, m, undefined, workDone);
      const order = res.order;
      setLastScanAt(Date.now());
      setFeed(prev => [
        {
          kind: 'ok', id: `${order.id}-${Date.now()}`, order,
          ts: Date.now(), code: order.orderNumber, mode: m,
          skipped: !!res.skipped,
        },
        ...prev,
      ].slice(0, 40));
    } catch (e) {
      setError(e.message || (ar ? 'تعذر المسح' : 'Scan failed'));
      setFeed(prev => [
        { kind: 'err', id: `err-${Date.now()}`, code, ts: Date.now(), mode: m, reason: e.message },
        ...prev,
      ].slice(0, 40));
      throw e;
    }
  }

  async function confirmFinish() {
    if (!pendingFinish) return;
    const workDone = pendingFinish.workDone.trim();
    if (!workDone) {
      setError(ar ? 'يرجى كتابة وصف موجز للعمل المُنجز.' : 'Please enter a short note of the work done.');
      return;
    }
    setPendingFinish(p => ({ ...p, busy: true }));
    try {
      await submitScan(pendingFinish.code, 'finish', workDone);
      setPendingFinish(null);
    } catch {
      setPendingFinish(p => p ? { ...p, busy: false } : null);
    }
  }

  async function manualSubmit(e) {
    e.preventDefault();
    const val = buffer.trim();
    if (val) { await processScan(val); setBuffer(''); }
  }

  const counters = useMemo(() => {
    let ok = 0, err = 0;
    for (const row of feed) { if (row.kind === 'ok' && !row.skipped) ok++; else if (row.kind === 'err') err++; }
    return { ok, err };
  }, [feed]);

  const scannerIdle = !lastScanAt || (Date.now() - lastScanAt > 2000);

  const modeCopy = {
    lookup:  { en: 'Lookup',        ar: 'بحث',          sub: { en: 'Look up an order by scanning its label.',                 ar: 'ابحث عن طلب بمسح ملصقه.' } },
    arrival: { en: 'Bulk receive',  ar: 'استلام جماعي', sub: { en: 'Mark orders as arrived at the workshop (RECEIVED → INSPECTION).', ar: 'تسجيل الطلبات كواصلة إلى الورشة (مستلم → فحص).' } },
    return:  { en: 'Bulk return',   ar: 'إرجاع جماعي',  sub: { en: 'Mark finished repairs ready for the shop (READY → RETURNED).',   ar: 'تسجيل الإصلاحات الجاهزة للمتجر (جاهز → مُعاد).' } },
    start:   { en: 'Start work',    ar: 'بدء العمل',    sub: { en: 'Pick up an approved job — scan to claim it (WAITING → IN_REPAIR).', ar: 'اختر عملاً معتمدًا — امسح لتبدأ (بانتظار الموافقة → قيد الإصلاح).' } },
    finish:  { en: 'Finish work',   ar: 'إنهاء العمل',  sub: { en: 'Hand a repair over to QC — scan, then record what you did.',      ar: 'سلّم الإصلاح للجودة — امسح ثم سجّل ما قمت به.' } },
  };

  return (
    <div>
      <input
        ref={inputRef} value={buffer} onChange={() => {}}
        onKeyDown={handleKeyDown}
        style={{ position: 'fixed', top: -100, left: -100, width: 1, height: 1, opacity: 0, pointerEvents: 'none' }}
        aria-hidden="true"
      />

      {pendingFinish && (
        <div
          style={{
            position: 'fixed', inset: 0, background: 'rgba(10, 11, 14, 0.55)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            zIndex: 1000, padding: 24,
          }}
          onClick={(e) => { if (e.target === e.currentTarget && !pendingFinish.busy) setPendingFinish(null); }}
        >
          <div className="card" style={{ width: 'min(520px, 100%)', padding: 20 }} dir={dir}>
            <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-muted)', marginBottom: 6 }}>
              {ar ? 'إنهاء الإصلاح' : 'Finish repair'}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
              <span className="stamp" style={{ fontSize: 13 }}>{pendingFinish.code}</span>
              <span className="text-xs text-mute">
                {ar ? 'قيد الإصلاح → فحص الجودة' : 'IN_REPAIR → QUALITY_CHECK'}
              </span>
            </div>
            <label style={{ fontSize: 12, color: 'var(--text-muted)', display: 'block', marginBottom: 6 }}>
              {ar ? 'وصف موجز للعمل المُنجز' : 'Short note — what did you do?'}
            </label>
            <textarea
              ref={finishNoteRef}
              className="input"
              rows={4}
              maxLength={2000}
              placeholder={ar ? 'مثال: لحام الوصلة، تلميع، استبدال الفص' : 'e.g. resoldered clasp, polished, reset stone'}
              value={pendingFinish.workDone}
              disabled={pendingFinish.busy}
              onChange={e => setPendingFinish(p => ({ ...p, workDone: e.target.value }))}
              onKeyDown={e => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); confirmFinish(); }
                if (e.key === 'Escape' && !pendingFinish.busy) { e.preventDefault(); setPendingFinish(null); }
              }}
              style={{ width: '100%', resize: 'vertical', fontFamily: 'inherit' }}
            />
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
              <button
                className="btn btn-sm"
                onClick={() => setPendingFinish(null)}
                disabled={pendingFinish.busy}
              >
                {ar ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                className="btn btn-sm btn-primary"
                onClick={confirmFinish}
                disabled={pendingFinish.busy || !pendingFinish.workDone.trim()}
              >
                {pendingFinish.busy
                  ? (ar ? 'جارٍ الحفظ…' : 'Saving…')
                  : (ar ? 'إنهاء الإصلاح' : 'Finish repair')}
              </button>
            </div>
            <div className="text-xs text-mute" style={{ marginTop: 10 }}>
              <Kbd>⌘</Kbd>+<Kbd>↵</Kbd> {ar ? 'لتأكيد' : 'to confirm'} · <Kbd>esc</Kbd> {ar ? 'للإلغاء' : 'to cancel'}
            </div>
          </div>
        </div>
      )}

      <div className="page-head">
        <div>
          <h1 className="page-title">{t.sidebar.scan}</h1>
          <div className="page-sub">{modeCopy[mode].sub[lang]}</div>
        </div>
        <div className="page-actions">
          <button
            className="btn btn-sm" onClick={() => setListening(l => !l)}
            style={listening ? {} : { background: 'var(--danger-soft)', color: 'var(--danger)' }}
          >
            <span className="dot" style={{
              background: listening ? 'var(--status-ready)' : 'var(--text-faint)',
              boxShadow: listening ? '0 0 8px var(--status-ready)' : 'none',
            }}/>
            {listening ? (ar ? 'يستمع…' : 'Listening…') : (ar ? 'متوقف' : 'Paused')}
          </button>
          <button className="btn btn-sm btn-primary" onClick={() => { setResult(null); setBuffer(''); setError(null); setFeed([]); }}>
            <Icon.Refresh size={12}/> {ar ? 'مسح جديد' : 'Reset'}
          </button>
        </div>
      </div>

      <div style={{ padding: '0 24px 16px' }}>
        <div className="card" style={{ padding: 8, display: 'flex', gap: 4 }}>
          {MODES.map(m => (
            <button
              key={m}
              className={`btn btn-sm ${mode === m ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => { setMode(m); setResult(null); setError(null); }}
              style={{ flex: 1 }}
            >
              {modeCopy[m][lang]}
            </button>
          ))}
        </div>
      </div>

      <div style={{ padding: '0 24px 24px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
        <div className="card" style={{ padding: 24 }}>
          <div style={{
            padding: '32px 20px', borderRadius: 'var(--radius-lg)',
            background: 'var(--bg-raised)', border: '1px dashed var(--border)',
            textAlign: 'center', position: 'relative', overflow: 'hidden',
          }}>
            {listening && scannerIdle && (
              <div style={{
                position: 'absolute', inset: 0,
                background: 'radial-gradient(circle at center, var(--primary-soft) 0%, transparent 60%)',
                opacity: 0.4, animation: 'scanPulse 2.4s ease-in-out infinite',
              }}/>
            )}
            <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
              <div style={{
                width: 56, height: 56, borderRadius: '50%',
                background: listening ? 'var(--primary-soft)' : 'var(--bg-surface)',
                border: `2px solid ${listening ? 'var(--primary)' : 'var(--border)'}`,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                color: listening ? 'var(--primary)' : 'var(--text-faint)',
              }}>
                <Icon.QR size={26}/>
              </div>
              <div>
                <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text)' }}>
                  {listening
                    ? (lastScanAt && !scannerIdle
                        ? (ar ? 'تم الالتقاط' : 'Captured')
                        : (ar ? 'بانتظار المسح' : 'Waiting for scan'))
                    : (ar ? 'الماسح متوقف' : 'Scanner paused')}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                  {ar
                    ? 'الماسح الضوئي متصل عبر USB — كل مسح يُكتب تلقائيًا'
                    : 'USB barcode scanner connected — each scan is captured automatically'}
                </div>
              </div>
              {buffer && (
                <div className="mono" style={{
                  fontSize: 13, padding: '6px 10px',
                  background: 'var(--bg-ink)', color: 'var(--primary)',
                  borderRadius: 'var(--radius-sm)', letterSpacing: '0.08em',
                }}>
                  {buffer}<span style={{ opacity: 0.5 }}>▌</span>
                </div>
              )}
            </div>
          </div>

          <form onSubmit={manualSubmit} style={{ marginTop: 16 }}>
            <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-muted)', marginBottom: 8 }}>
              {ar ? 'إدخال يدوي' : 'Manual entry'}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                className="input mono" placeholder="WB-20260418-0042"
                value={buffer} onChange={e => setBuffer(e.target.value)}
                style={{ direction: 'ltr', textAlign: 'left', flex: 1 }}
              />
              <button type="submit" className="btn btn-primary btn-sm" disabled={!buffer.trim()}>
                {ar ? (mode === 'lookup' ? 'بحث' : 'تسجيل') : (mode === 'lookup' ? 'Lookup' : 'Submit')}
              </button>
            </div>
          </form>

          {error && (
            <div style={{
              marginTop: 12, padding: '8px 12px',
              background: 'var(--danger-soft)', color: 'var(--danger)',
              borderRadius: 6, fontSize: 12,
            }}>
              {error}
            </div>
          )}

          <div style={{ marginTop: 14, display: 'flex', gap: 14, fontSize: 11.5, color: 'var(--text-faint)', alignItems: 'center' }}>
            <span><Kbd>↵</Kbd> {ar ? 'إرسال' : 'submit'}</span>
            <span><Kbd>esc</Kbd> {ar ? 'مسح' : 'clear'}</span>
            <span style={{ marginLeft: 'auto' }} className="mono">
              {counters.ok} ✔ · {counters.err} ✖
            </span>
          </div>
        </div>

        <div className="card">
          <div className="sec-head">
            <span className="sec-title">
              {mode === 'lookup'
                ? (ar ? 'نتيجة المسح' : 'Scan result')
                : (ar ? 'آخر طلب ممسوح' : 'Last scanned')}
            </span>
            {result && mode === 'lookup' && (
              <button className="btn btn-sm btn-primary" onClick={() => onOpenOrder(result)}>
                <Icon.Arrow size={12}/> {ar ? 'فتح الطلب' : 'Open order'}
              </button>
            )}
          </div>
          {(() => {
            const preview = mode === 'lookup' ? result : feed.find(r => r.kind === 'ok')?.order;
            if (!preview) {
              return (
                <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-faint)', fontSize: 12.5 }}>
                  {ar ? 'امسح ملصقًا لعرض تفاصيل الطلب هنا' : 'Scan a label to see order details here'}
                </div>
              );
            }
            return (
              <div style={{ padding: 20 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
                  <span className="stamp" style={{ fontSize: 13 }}>{preview.orderNumber}</span>
                  <StatusPill status={preview.status} dir={dir}/>
                </div>
                <div className="kv-grid">
                  <div className="kv-key">{t.detail.customer}</div>
                  <div className="kv-val">{customerPresent(preview)[lang]}</div>
                  <div className="kv-key">{t.detail.piece}</div>
                  <div className="kv-val">{piecePresent(preview)[lang]}</div>
                  <div className="kv-key">{t.detail.branch}</div>
                  <div className="kv-val">{branchPresent(preview)[lang]}</div>
                  <div className="kv-key">{t.detail.technician}</div>
                  <div className="kv-val">{techPresent(preview)?.[lang] || t.table.unassigned}</div>
                  <div className="kv-key">{t.detail.eta}</div>
                  <div className="kv-val mono">{formatDate(preview.etaAt, dir)}</div>
                </div>
              </div>
            );
          })()}
        </div>
      </div>

      <div style={{ padding: '0 24px 24px' }}>
        <div className="card">
          <div className="sec-head">
            <span className="sec-title">{ar ? 'سجل المسح' : 'Scan feed'}</span>
            <span className="sec-sub mono">
              {counters.ok} {ar ? 'ناجح' : 'ok'} · {counters.err} {ar ? 'خطأ' : 'error'}
            </span>
          </div>
          {feed.length === 0 ? (
            <div style={{ padding: 32, textAlign: 'center', color: 'var(--text-faint)', fontSize: 12 }}>
              {ar ? 'لا توجد عمليات مسح بعد' : 'No scans yet'}
            </div>
          ) : (
            feed.map((r) => {
              const secAgo = Math.floor((Date.now() - r.ts) / 1000);
              const ago = secAgo < 60 ? `${secAgo}s` : `${Math.floor(secAgo / 60)}m`;
              if (r.kind === 'err') {
                return (
                  <div key={r.id} className="mini-row" style={{ background: 'var(--danger-soft)' }}>
                    <span className="mono text-xs" style={{ width: 48, color: 'var(--danger)' }}>{ago}</span>
                    <span className="stamp" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}>{r.code}</span>
                    <span className="name" style={{ color: 'var(--danger)' }}>{r.reason || (ar ? 'خطأ' : 'error')}</span>
                    <span className="meta mono">{r.mode}</span>
                  </div>
                );
              }
              return (
                <div key={r.id} className="mini-row" onClick={() => onOpenOrder(r.order)}>
                  <span className="mono text-xs text-mute" style={{ width: 48 }}>{ago}</span>
                  <span className="stamp">{r.order.orderNumber}</span>
                  <span className="name">{customerPresent(r.order)[lang]}</span>
                  <StatusPill status={r.order.status} dir={dir}/>
                  {r.skipped && (
                    <span className="meta" style={{ color: 'var(--text-faint)' }}>
                      {ar ? 'مكرر' : 'already'}
                    </span>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

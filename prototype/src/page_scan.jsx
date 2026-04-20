// Scan page: hardware barcode scanner (keyboard-wedge). No camera.
// Scanner acts as a keyboard: types the barcode fast, sends Enter.
function ScanPage({ lang, orders, onOpenOrder }) {
  const t = I18N[lang];
  const [result, setResult] = React.useState(null);
  const [buffer, setBuffer] = React.useState('');
  const [listening, setListening] = React.useState(true);
  const [lastScanAt, setLastScanAt] = React.useState(null);
  const [recentScans, setRecentScans] = React.useState([]);
  const inputRef = React.useRef(null);
  const lastKeyTs = React.useRef(0);

  // Keep the hidden input focused so hardware scanner keystrokes land here
  React.useEffect(() => {
    if (!listening) return;
    const el = inputRef.current;
    if (!el) return;
    const focus = () => { if (document.activeElement !== el) el.focus(); };
    focus();
    const iv = setInterval(focus, 500);
    // Re-focus when user clicks anywhere on the page (unless on a button/input)
    const onClick = (e) => {
      const tag = e.target.tagName;
      if (tag !== 'BUTTON' && tag !== 'INPUT' && tag !== 'TEXTAREA') focus();
    };
    document.addEventListener('click', onClick);
    return () => { clearInterval(iv); document.removeEventListener('click', onClick); };
  }, [listening]);

  // Hardware scanners type very fast (<30ms between keys). A human types ~100-300ms.
  // We detect a scan by: chars arriving fast, ending with Enter.
  function handleKeyDown(e) {
    const now = Date.now();
    const delta = now - lastKeyTs.current;
    lastKeyTs.current = now;

    if (e.key === 'Enter') {
      e.preventDefault();
      const value = buffer.trim();
      if (value.length >= 3) {
        processScan(value);
      }
      setBuffer('');
      return;
    }
    if (e.key === 'Escape') {
      setBuffer('');
      return;
    }
    // If the gap between keys is too long, assume human typing — reset buffer on next key
    if (delta > 300 && buffer.length > 0) {
      setBuffer(e.key.length === 1 ? e.key : '');
      return;
    }
    if (e.key.length === 1) {
      setBuffer(b => b + e.key);
    }
  }

  function processScan(value) {
    // Match against demo orders by order_number suffix
    const match = orders.find(o =>
      o.order_number === value ||
      o.order_number.endsWith(value) ||
      value.endsWith(o.order_number)
    ) || orders[Math.floor(Math.random() * orders.length)]; // demo fallback

    setResult(match);
    setLastScanAt(Date.now());
    setRecentScans(prev => [
      { order: match, ts: Date.now(), code: value },
      ...prev.filter(r => r.order.id !== match.id)
    ].slice(0, 5));
  }

  function manualSubmit(e) {
    e.preventDefault();
    const val = buffer.trim();
    if (val) { processScan(val); setBuffer(''); }
  }

  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const scannerIdle = !lastScanAt || (Date.now() - lastScanAt > 2000);

  return (
    <div>
      {/* Hidden input that captures all scanner keystrokes */}
      <input
        ref={inputRef}
        value={buffer}
        onChange={() => {}}
        onKeyDown={handleKeyDown}
        style={{
          position: 'fixed', top: -100, left: -100, width: 1, height: 1,
          opacity: 0, pointerEvents: 'none',
        }}
        aria-hidden="true"
      />

      <div className="page-head">
        <div>
          <h1 className="page-title">{t.sidebar.scan}</h1>
          <div className="page-sub">
            {lang === 'ar'
              ? 'وجّه الماسح الضوئي نحو الباركود — يتم الالتقاط تلقائيًا'
              : 'Point the barcode scanner at a label — capture is automatic'}
          </div>
        </div>
        <div className="page-actions">
          <button
            className="btn btn-sm"
            onClick={() => setListening(l => !l)}
            style={listening ? {} : { background: 'var(--danger-soft)', color: 'var(--danger)' }}
          >
            <span className="dot" style={{
              background: listening ? 'var(--status-ready)' : 'var(--text-faint)',
              boxShadow: listening ? '0 0 8px var(--status-ready)' : 'none',
            }}/>
            {listening
              ? (lang === 'ar' ? 'يستمع…' : 'Listening…')
              : (lang === 'ar' ? 'متوقف' : 'Paused')}
          </button>
          <button className="btn btn-sm btn-primary" onClick={() => { setResult(null); setBuffer(''); }}>
            <Icon.Refresh size={12}/> {lang === 'ar' ? 'مسح جديد' : 'New scan'}
          </button>
        </div>
      </div>

      <div style={{ padding: '0 24px 24px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
        {/* LEFT: Scanner status + manual entry */}
        <div className="card" style={{ padding: 24 }}>
          {/* Hardware scanner indicator */}
          <div style={{
            padding: '32px 20px',
            borderRadius: 'var(--radius-lg)',
            background: 'var(--bg-raised)',
            border: '1px dashed var(--border)',
            textAlign: 'center',
            position: 'relative',
            overflow: 'hidden',
          }}>
            {/* Pulse ring while idle+listening */}
            {listening && scannerIdle && (
              <div style={{
                position: 'absolute', inset: 0,
                background: 'radial-gradient(circle at center, var(--primary-soft) 0%, transparent 60%)',
                opacity: 0.4,
                animation: 'scanPulse 2.4s ease-in-out infinite',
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
                        ? (lang === 'ar' ? 'تم الالتقاط' : 'Captured')
                        : (lang === 'ar' ? 'بانتظار المسح' : 'Waiting for scan'))
                    : (lang === 'ar' ? 'الماسح متوقف' : 'Scanner paused')}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                  {lang === 'ar'
                    ? 'الماسح الضوئي متصل عبر USB — كل مسح يُكتب تلقائيًا'
                    : 'USB barcode scanner connected — each scan is captured automatically'}
                </div>
              </div>
              {buffer && (
                <div className="mono" style={{
                  fontSize: 13, padding: '6px 10px',
                  background: 'var(--bg-ink)', color: 'var(--primary)',
                  borderRadius: 'var(--radius-sm)',
                  letterSpacing: '0.08em',
                }}>
                  {buffer}<span style={{ opacity: 0.5 }}>▌</span>
                </div>
              )}
            </div>
          </div>

          {/* Manual entry fallback */}
          <form onSubmit={manualSubmit} style={{ marginTop: 16 }}>
            <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-muted)', marginBottom: 8 }}>
              {lang === 'ar' ? 'إدخال يدوي' : 'Manual entry'}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                className="input mono"
                placeholder="WRK-20250108-0042"
                value={buffer}
                onChange={e => setBuffer(e.target.value)}
                style={{ direction: 'ltr', textAlign: 'left', flex: 1 }}
              />
              <button type="submit" className="btn btn-primary btn-sm" disabled={!buffer.trim()}>
                {lang === 'ar' ? 'بحث' : 'Lookup'}
              </button>
            </div>
          </form>

          {/* Status line */}
          <div style={{ marginTop: 14, display: 'flex', gap: 14, fontSize: 11.5, color: 'var(--text-faint)' }}>
            <span><Kbd>↵</Kbd> {lang === 'ar' ? 'بحث' : 'Lookup'}</span>
            <span><Kbd>esc</Kbd> {lang === 'ar' ? 'مسح المدخل' : 'clear'}</span>
            <span style={{ marginLeft: 'auto' }} className="mono">
              {lang === 'ar' ? 'USB · HID' : 'USB · HID · CODE128'}
            </span>
          </div>
        </div>

        {/* RIGHT: Result */}
        <div className="card">
          <div className="sec-head">
            <span className="sec-title">{lang === 'ar' ? 'نتيجة المسح' : 'Scan result'}</span>
            {result && <button className="btn btn-sm btn-primary" onClick={() => onOpenOrder(result)}><Icon.Arrow size={12}/> {lang === 'ar' ? 'فتح الطلب' : 'Open order'}</button>}
          </div>
          {!result ? (
            <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-faint)', fontSize: 12.5 }}>
              {lang === 'ar' ? 'امسح ملصقًا لعرض تفاصيل الطلب هنا' : 'Scan a label to see order details here'}
            </div>
          ) : (
            <div style={{ padding: 20 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
                <span className="stamp" style={{ fontSize: 13 }}>{result.order_number}</span>
                <StatusPill status={result.status} dir={dir}/>
              </div>
              <div className="kv-grid">
                <div className="kv-key">{t.detail.customer}</div>
                <div className="kv-val">{result.customer[lang]}</div>
                <div className="kv-key">{t.detail.piece}</div>
                <div className="kv-val">{result.piece[lang]}</div>
                <div className="kv-key">{t.detail.branch}</div>
                <div className="kv-val">{result.branch[lang]}</div>
                <div className="kv-key">{t.detail.technician}</div>
                <div className="kv-val">{result.technician?.[lang] || t.table.unassigned}</div>
                <div className="kv-key">{t.detail.eta}</div>
                <div className="kv-val mono">{formatDate(result.etaAt, dir)}</div>
              </div>
              <hr className="hr"/>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="btn btn-sm"><Icon.Sparkle size={12}/> {lang === 'ar' ? 'تقدّم الحالة' : 'Advance status'}</button>
                <button className="btn btn-sm"><Icon.Printer size={12}/> {lang === 'ar' ? 'إعادة طباعة' : 'Reprint label'}</button>
                <button className="btn btn-sm"><Icon.Bell size={12}/> {lang === 'ar' ? 'إشعار' : 'Notify'}</button>
              </div>
            </div>
          )}
        </div>
      </div>

      <div style={{ padding: '0 24px 24px' }}>
        <div className="card">
          <div className="sec-head">
            <span className="sec-title">{lang === 'ar' ? 'آخر عمليات المسح' : 'Recent scans'}</span>
            <span className="sec-sub mono">{lang === 'ar' ? 'هذه الجلسة' : 'this session'}</span>
          </div>
          {recentScans.length === 0 ? (
            <div style={{ padding: 32, textAlign: 'center', color: 'var(--text-faint)', fontSize: 12 }}>
              {lang === 'ar' ? 'لا توجد عمليات مسح بعد' : 'No scans yet'}
            </div>
          ) : (
            recentScans.map((r) => {
              const secAgo = Math.floor((Date.now() - r.ts) / 1000);
              const ago = secAgo < 60 ? `${secAgo}s` : `${Math.floor(secAgo/60)}m`;
              return (
                <div key={r.ts} className="mini-row" onClick={() => onOpenOrder(r.order)}>
                  <span className="mono text-xs text-mute" style={{ width: 48 }}>{ago}</span>
                  <span className="stamp">{r.order.order_number}</span>
                  <span className="name">{r.order.customer[lang]}</span>
                  <StatusPill status={r.order.status} dir={dir}/>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

Object.assign(window, { ScanPage });

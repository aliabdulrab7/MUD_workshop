import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  I18N, customerPresent, piecePresent, branchPresent, issuePresent, formatDate,
} from '../data.js';
import { Icon } from '../icons.jsx';
import { Kbd } from '../primitives.jsx';
import { api } from '../api.js';

// Label sizes the workshop's thermal printers understand. Dimensions are in
// millimetres. At 203 dpi (the Niimbot default) 1mm ≈ 8 dots; the preview
// below is rendered at ~4x that so it's legible on screen but prints true-size
// via CSS `@page`.

const LABEL_SIZES = {
  '40x30':  { w: 40,  h: 30,  label: 'Small tag 40×30' },
  '50x25':  { w: 50,  h: 25,  label: 'Jewelry tag 50×25' },
  '60x40':  { w: 60,  h: 40,  label: 'Standard 60×40' },
  '100x50': { w: 100, h: 50,  label: 'Logistics 100×50' },
};

export function LabelPrintPage({ lang, initialOrderIds }) {
  const t = I18N[lang];
  const ar = lang === 'ar';

  const [orders, setOrders] = useState([]);
  const [selectedIds, setSelectedIds] = useState(() => initialOrderIds || []);
  const [copies, setCopies] = useState(1);
  const [sizeKey, setSizeKey] = useState('60x40');
  const size = LABEL_SIZES[sizeKey];

  useEffect(() => {
    let alive = true;
    api.listOrders({ limit: 200 })
      .then(r => {
        if (!alive) return;
        setOrders(r.items || []);
        // Only auto-select the first order when the page opens with no preset.
        if (!initialOrderIds?.length && r.items?.[0]) setSelectedIds([r.items[0].id]);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  // When the caller hands us a fresh selection (e.g. bulk "Print label"), pick it up.
  useEffect(() => {
    if (initialOrderIds?.length) setSelectedIds(initialOrderIds);
  }, [initialOrderIds]);

  const selectedOrders = useMemo(
    () => selectedIds.map(id => orders.find(o => o.id === id)).filter(Boolean),
    [orders, selectedIds],
  );

  function toggle(id, exclusive) {
    if (exclusive) { setSelectedIds([id]); return; }
    setSelectedIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  }

  function handlePrint() { window.print(); }

  useEffect(() => {
    function onKey(e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault(); handlePrint();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const toPrint = [];
  for (const o of selectedOrders) {
    for (let i = 0; i < copies; i++) toPrint.push(o);
  }

  return (
    <div>
      <div className="page-head no-print">
        <div>
          <h1 className="page-title">{t.sidebar.label}</h1>
          <div className="page-sub">
            {ar
              ? 'طباعة ملصقات التتبّع — متوافق مع طابعات Niimbot و Zebra'
              : 'Print tracking stickers — works with Niimbot & Zebra thermal printers'}
          </div>
        </div>
        <div className="page-actions">
          <button className="btn btn-sm btn-primary" onClick={handlePrint} disabled={toPrint.length === 0}>
            <Icon.Printer size={13}/> {ar ? `طباعة ${toPrint.length}` : `Print ${toPrint.length}`} <Kbd>⌘</Kbd><Kbd>P</Kbd>
          </button>
        </div>
      </div>

      <div className="no-print" style={{ padding: '0 24px 24px', display: 'grid', gridTemplateColumns: '320px 1fr', gap: 20 }}>
        <div className="card">
          <div className="sec-head">
            <span className="sec-title">{ar ? 'اختر الطلبات' : 'Pick orders'}</span>
            <span className="sec-sub mono">{selectedIds.length}</span>
          </div>
          <div style={{ padding: 8, borderBottom: '1px solid var(--border)', display: 'flex', gap: 6 }}>
            <button className="btn btn-sm" onClick={() => setSelectedIds(orders.map(o => o.id))}>
              {ar ? 'تحديد الكل' : 'Select all'}
            </button>
            <button className="btn btn-sm btn-ghost" onClick={() => setSelectedIds([])}>
              {ar ? 'إفراغ' : 'Clear'}
            </button>
          </div>
          <div style={{ maxHeight: 520, overflow: 'auto' }}>
            {orders.length === 0 && (
              <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-faint)', fontSize: 12 }}>
                {ar ? 'لا توجد طلبات' : 'No orders yet'}
              </div>
            )}
            {orders.map(o => {
              const selected = selectedIds.includes(o.id);
              return (
                <div key={o.id} className="mini-row"
                     onClick={(e) => toggle(o.id, !(e.metaKey || e.ctrlKey || e.shiftKey))}
                     style={selected ? { background: 'var(--primary-soft)' } : {}}>
                  <input type="checkbox" checked={selected} readOnly
                         style={{ marginRight: 8 }}/>
                  <span className="stamp">{o.orderNumber}</span>
                  <span className="name">{customerPresent(o)[lang]}</span>
                  <span className="meta">{piecePresent(o)[lang]}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="card">
          <div className="sec-head">
            <span className="sec-title">
              {ar ? 'معاينة الملصق' : 'Label preview'} · {size.label}
            </span>
            <div style={{ display: 'flex', gap: 4 }}>
              {Object.entries(LABEL_SIZES).map(([k, v]) => (
                <button key={k}
                        className={`btn btn-sm ${sizeKey === k ? 'btn-primary' : 'btn-ghost'}`}
                        onClick={() => setSizeKey(k)}>
                  {v.w}×{v.h}
                </button>
              ))}
            </div>
          </div>

          <div style={{ padding: 32, display: 'flex', flexWrap: 'wrap', gap: 16, justifyContent: 'center', background: 'var(--bg-soft)' }}>
            {selectedOrders.length === 0 ? (
              <div style={{ padding: 32, color: 'var(--text-faint)', fontSize: 13 }}>
                {ar ? 'اختر طلبًا لعرض المعاينة' : 'Select an order to preview'}
              </div>
            ) : (
              selectedOrders.slice(0, 8).map(o => (
                <LabelPreview key={o.id} order={o} lang={lang} size={size}/>
              ))
            )}
            {selectedOrders.length > 8 && (
              <div style={{ alignSelf: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
                {ar
                  ? `+${selectedOrders.length - 8} ملصق آخر عند الطباعة`
                  : `+${selectedOrders.length - 8} more at print time`}
              </div>
            )}
          </div>

          <div style={{ padding: 14, borderTop: '1px solid var(--border)', display: 'flex', gap: 12, alignItems: 'center', fontSize: 12 }}>
            <span className="text-mute">{ar ? 'عدد النسخ' : 'Copies'}:</span>
            <div style={{ display: 'flex', gap: 4 }}>
              {[1, 2, 3, 5].map(n => (
                <button key={n}
                        className={`btn btn-sm ${copies === n ? 'btn-primary' : ''}`}
                        onClick={() => setCopies(n)}>
                  {n}×
                </button>
              ))}
            </div>
            <span className="text-mute">
              · {ar ? `إجمالي ${toPrint.length}` : `total ${toPrint.length}`}
            </span>
            <span style={{ flex: 1 }}/>
            <span className="mono text-xs text-mute">{sizeKey}mm · thermal</span>
            <span className="dot" style={{ width: 6, height: 6, borderRadius: 50, background: 'var(--status-ready)', display: 'inline-block' }}/>
          </div>
        </div>
      </div>

      {/* Print-only surface — one label per page at the selected size. */}
      <div className="print-surface" style={{ display: 'none' }}>
        <style>{`
          @media print {
            @page { size: ${size.w}mm ${size.h}mm; margin: 0; }
            body { background: white !important; }
            .app-shell, .page-head, .no-print, .sidebar { display: none !important; }
            .print-surface { display: block !important; }
            .print-label {
              width: ${size.w}mm; height: ${size.h}mm;
              page-break-after: always; page-break-inside: avoid;
              box-shadow: none !important; border: 0 !important;
              margin: 0 !important;
            }
            .print-label:last-child { page-break-after: auto; }
          }
        `}</style>
        {toPrint.map((o, i) => (
          <LabelPreview key={`${o.id}-${i}`} order={o} lang={lang} size={size} printMode/>
        ))}
      </div>
    </div>
  );
}

function useQrDataUrl(text, px) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let alive = true;
    if (!text) return;
    QRCode.toDataURL(text, { width: px, margin: 0, errorCorrectionLevel: 'M' })
      .then(u => { if (alive) setUrl(u); })
      .catch(() => {});
    return () => { alive = false; };
  }, [text, px]);
  return url;
}

function LabelPreview({ order, lang, size, printMode = false }) {
  const cust = customerPresent(order);
  const piece = piecePresent(order);
  const branch = branchPresent(order);
  const issue = issuePresent(order);

  // Screen preview scales up so the label is readable; print uses mm directly.
  const scale = printMode ? 1 : 3.5;
  const W = printMode ? `${size.w}mm` : `${size.w * scale}px`;
  const H = printMode ? `${size.h}mm` : `${size.h * scale}px`;
  const qrPx = Math.round(Math.min(size.w, size.h) * (printMode ? 3.8 : scale * 0.55));
  const trackUrl = `${location.origin}/track/${order.orderNumber}`;
  const qr = useQrDataUrl(trackUrl, Math.max(80, qrPx));

  return (
    <div
      className={`label-preview ${printMode ? 'print-label' : ''}`}
      style={{
        width: W, height: H,
        background: 'white', color: 'black',
        boxShadow: printMode ? 'none' : '0 1px 3px rgba(0,0,0,0.15)',
        padding: `${size.h * 0.05}${printMode ? 'mm' : 'px'}`,
        boxSizing: 'border-box',
        display: 'grid',
        gridTemplateColumns: '1fr auto',
        gap: printMode ? '1.5mm' : '6px',
        fontFamily: 'Inter, system-ui, sans-serif',
        alignItems: 'stretch',
        border: printMode ? 'none' : '1px solid rgba(0,0,0,0.15)',
        borderRadius: printMode ? 0 : 4,
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <div style={{ fontSize: printMode ? '2.4mm' : 9, letterSpacing: '0.1em', opacity: 0.7, fontWeight: 600, textTransform: 'uppercase' }}>
          Mudhiyan · {branch.en}
        </div>
        <div style={{
          fontSize: printMode ? '3.6mm' : 15, fontWeight: 800, letterSpacing: '0.03em',
          marginTop: printMode ? '0.8mm' : 2,
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          {order.orderNumber}
        </div>
        <div style={{
          fontSize: printMode ? '2.4mm' : 10, marginTop: printMode ? '0.8mm' : 3,
          lineHeight: 1.25,
        }}>
          {cust.en}<br/>
          {piece.en} · {issue.en || '—'}
        </div>
        <div style={{ flex: 1 }}/>
        <div style={{
          fontSize: printMode ? '2mm' : 8.5, opacity: 0.7,
          display: 'flex', justifyContent: 'space-between',
        }}>
          <span>ETA {formatDate(order.etaAt)}</span>
          <span>+{(cust.phone || '').slice(-4)}</span>
        </div>
      </div>

      <div style={{
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        justifyContent: 'center',
        width: printMode ? `${size.h * 0.75}mm` : `${size.h * scale * 0.6}px`,
      }}>
        {qr && (
          <img src={qr} alt={order.orderNumber}
               style={{ width: '100%', height: 'auto', imageRendering: 'pixelated' }}/>
        )}
        <div className="mono" style={{
          fontSize: printMode ? '1.6mm' : 7, marginTop: printMode ? '0.6mm' : 2,
          letterSpacing: '0.08em', textAlign: 'center', width: '100%',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          {order.orderNumber}
        </div>
      </div>
    </div>
  );
}

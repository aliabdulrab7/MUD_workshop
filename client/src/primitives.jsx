// Shared presentational primitives — StatusPill, Checkbox, Avatar, Kbd…
// Copied from the prototype with light edits (ESM, reads I18N/STATUS_META from data.js).

import { useEffect, useRef } from 'react';
import { I18N, STATUS_META } from './data.js';

export function StatusPill({ status, dir = 'ltr' }) {
  const meta = STATUS_META[status] || STATUS_META.RECEIVED;
  const label = I18N[dir === 'rtl' ? 'ar' : 'en'].status[status] || status;
  return (
    <span className="pill" style={{
      color: meta.color,
      borderColor: `color-mix(in oklch, ${meta.color} 30%, var(--border))`,
      background: `color-mix(in oklch, ${meta.color} 9%, var(--bg-raised))`,
    }}>
      <span className="dot" style={{ background: meta.color }} />
      {label}
    </span>
  );
}

export function Checkbox({ checked, indeterminate, onChange, onClick }) {
  return (
    <span
      role="checkbox"
      aria-checked={checked}
      className={`cb ${checked ? 'checked' : ''} ${indeterminate ? 'indeterminate' : ''}`}
      onClick={(e) => { e.stopPropagation(); onChange && onChange(!checked); onClick && onClick(e); }}
    >
      {checked && !indeterminate && <svg viewBox="0 0 12 12"><polyline points="2.5,6.5 5,9 9.5,3.5"/></svg>}
      {indeterminate && <svg viewBox="0 0 12 12"><line x1="3" y1="6" x2="9" y2="6" stroke="#fff" strokeWidth="2" strokeLinecap="round"/></svg>}
    </span>
  );
}

export function Avatar({ name = '', size = 20, color }) {
  const initials = name.split(' ').slice(0, 2).map(p => p[0]).join('').toUpperCase();
  const hue = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  return (
    <span style={{
      width: size, height: size, borderRadius: '50%',
      display: 'inline-grid', placeItems: 'center',
      background: color || `oklch(0.92 0.04 ${hue})`,
      color: color ? '#fff' : `oklch(0.35 0.1 ${hue})`,
      fontSize: size * 0.42, fontWeight: 600,
      fontFamily: 'var(--font-ui)',
      flexShrink: 0,
    }}>{initials || '?'}</span>
  );
}

export function Kbd({ children }) { return <span className="kbd">{children}</span>; }

// Docs/AUTO_PRIORITY_ENGINE.md §7: URGENT glows red, HIGH orange, NORMAL blue, LOW grey.
export function PriorityDot({ priority }) {
  const p = (priority || '').toUpperCase();
  if (p === 'URGENT') return (
    <span title="Urgent" style={{
      color: 'var(--danger)', fontSize: 11,
      textShadow: '0 0 6px var(--danger)',
      animation: 'wb-pulse 1.4s ease-in-out infinite',
    }}>●</span>
  );
  if (p === 'HIGH' || p === 'RUSH') return <span title="High"   style={{ color: '#f59e0b', fontSize: 11 }}>●</span>;
  if (p === 'LOW')                  return <span title="Low"    style={{ color: 'var(--text-faint)', fontSize: 10 }}>○</span>;
  return                                     <span title="Normal" style={{ color: '#6b8cff',               fontSize: 10 }}>●</span>;
}

// Floating popover that closes on outside-click / Escape. Anchors to its
// parent (which should be `position: relative`).
export function Popover({ onClose, children, align = 'right', width = 200, style }) {
  const ref = useRef(null);
  useEffect(() => {
    function onDoc(e) {
      if (ref.current && !ref.current.contains(e.target)) onClose?.();
    }
    function onKey(e) { if (e.key === 'Escape') onClose?.(); }
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  return (
    <div ref={ref} style={{
      position: 'absolute', top: 'calc(100% + 4px)',
      [align]: 0, minWidth: width, zIndex: 120,
      background: 'var(--bg-raised)', border: '1px solid var(--border)',
      borderRadius: 'var(--radius, 6px)', boxShadow: 'var(--shadow, 0 4px 12px rgba(0,0,0,0.1))',
      padding: 4, fontSize: 12.5,
      ...(style || {}),
    }}>
      {children}
    </div>
  );
}

// Shared row/detail ⋯ menu. Items take care of their own close via onClose
// after firing the action.
export function RowMenu({ lang, user, onClose, onOpen, onPrintLabel, onSendMessage, onSendWhatsApp, onDelete, align = 'right' }) {
  const ar = lang === 'ar';
  const isAdmin = user?.role === 'ADMIN';
  const items = [
    onOpen         && { label: ar ? 'فتح' : 'Open',                    onClick: onOpen },
    onPrintLabel   && { label: ar ? 'طباعة ملصق' : 'Print label',       onClick: onPrintLabel },
    onSendMessage  && { label: ar ? 'إرسال رسالة' : 'Send message',     onClick: onSendMessage },
    onSendWhatsApp && { label: ar ? 'فتح واتساب' : 'Open in WhatsApp',  onClick: onSendWhatsApp },
    onDelete && isAdmin && { label: ar ? 'حذف' : 'Delete', onClick: onDelete, danger: true },
  ].filter(Boolean);
  return (
    <Popover onClose={onClose} align={align} width={180}>
      {items.map((it, i) => (
        <button key={i} type="button"
                className="btn btn-ghost btn-sm"
                style={{ display: 'flex', width: '100%', justifyContent: 'flex-start',
                         color: it.danger ? 'var(--danger)' : undefined }}
                onClick={(e) => { e.stopPropagation(); it.onClick?.(); }}>
          {it.label}
        </button>
      ))}
    </Popover>
  );
}

export function Sparkline({ data, color = 'var(--primary)', height = 28 }) {
  const max = Math.max(...data), min = Math.min(...data);
  const range = max - min || 1;
  const w = 100;
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * w},${height - ((v - min) / range) * (height - 4) - 2}`).join(' ');
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none">
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke"/>
      <polyline points={`0,${height} ${pts} ${w},${height}`} fill={color} opacity="0.08"/>
    </svg>
  );
}

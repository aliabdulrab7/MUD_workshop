// Shared helpers for CSV export and wa.me deep-links. Kept framework-free so
// they can be called from any page without pulling in React state.

import { customerPresent, piecePresent, branchPresent, techPresent, formatDate } from './data.js';

// ── CSV ────────────────────────────────────────────────────────────────────

function csvCell(v) {
  if (v == null) return '';
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function ordersToCsv(orders, lang = 'en') {
  const pick = (v) => (v ? v[lang] || v.en || '' : '');
  const header = ['Order', 'Status', 'Priority', 'Customer', 'Phone', 'Piece', 'Branch', 'Technician', 'ETA', 'Created'];
  const rows = orders.map((o) => [
    o.orderNumber,
    o.status,
    o.priority,
    pick(customerPresent(o, lang)),
    o.customer?.phone || '',
    pick(piecePresent(o, lang)),
    pick(branchPresent(o)),
    pick(techPresent(o)),
    o.etaAt ? formatDate(o.etaAt, lang) : '',
    o.createdAt ? formatDate(o.createdAt, lang) : '',
  ]);
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n');
}

export function downloadCsv(filename, csv) {
  // Prepend UTF-8 BOM so Excel renders Arabic correctly.
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportOrdersCsv(orders, lang = 'en', filename) {
  const stamp = new Date().toISOString().slice(0, 10);
  downloadCsv(filename || `workbench-orders-${stamp}.csv`, ordersToCsv(orders, lang));
}

// ── wa.me deep links ───────────────────────────────────────────────────────
// Opens WhatsApp (web or installed app) with phone + prefilled message. `phone`
// must already be normalised to digits-only (no +, no spaces); the server's
// /whatsapp/preview endpoint returns a canonical +E.164 — strip the leading +.

export function waMeUrl(phone, message) {
  const digits = String(phone || '').replace(/[^0-9]/g, '');
  if (!digits) return null;
  const text = message ? `?text=${encodeURIComponent(message)}` : '';
  return `https://wa.me/${digits}${text}`;
}

export function openWaMe(phone, message) {
  const url = waMeUrl(phone, message);
  if (!url) return false;
  window.open(url, '_blank', 'noopener,noreferrer');
  return true;
}

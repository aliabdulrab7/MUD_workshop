// Shared constants + i18n dictionary. The prototype's richer in-memory order
// seed is now served by the API; this file only keeps what the UI needs at
// render time: translations, status metadata, and formatters.

export const I18N = {
  en: {
    brand: 'Workbench',
    brandSub: 'Jewelry workshop ops',
    search: 'Search orders, customers, IDs…',
    sidebar: {
      section1: 'Workspace', section2: 'Admin',
      dashboard: 'Dashboard', orders: 'All orders', inbox: 'My queue',
      newOrder: 'New intake', scan: 'Scan', label: 'Label print', track: 'Customer track',
      inventory: 'Inventory', reports: 'Reports', branches: 'Branches', users: 'Users',
      monitor: 'Live monitor', workflowMap: 'Workflow map', controlTower: 'Control Tower',
    },
    crumbs: {
      dashboard: 'Dashboard', orders: 'Orders', newOrder: 'Orders · New intake',
      scan: 'Scan', label: 'Label print', track: 'Customer tracking',
      branches: 'Admin · Branches', users: 'Admin · Users',
      monitor: 'Admin · Live monitor', workflowMap: 'Admin · Workflow map',
      controlTower: 'Admin · Control Tower',
    },
    stats: {
      received: 'Received', inspection: 'Inspecting', waiting: 'Awaiting approval',
      repair: 'In repair', quality: 'Quality check', ready: 'Ready to return', delivered: 'At branch',
    },
    status: {
      RECEIVED:         'Received',
      INSPECTION:       'Inspecting',
      WAITING_APPROVAL: 'Awaiting approval',
      IN_REPAIR:        'In repair',
      QUALITY_CHECK:    'Quality check',
      READY_FOR_RETURN: 'Ready',
      RETURNED_TO_SHOP: 'At branch',
      DELIVERED:        'Delivered',
      CLOSED:           'Closed',
    },
    table: {
      id: 'Order', customer: 'Customer', piece: 'Piece', branch: 'Branch',
      technician: 'Technician', status: 'Status', eta: 'ETA', updated: 'Updated',
      value: 'Value', unassigned: 'Unassigned',
    },
    actions: {
      newOrder: 'New intake', assign: 'Assign', changeStatus: 'Change status',
      printLabel: 'Print label', notify: 'Notify customer', export: 'Export',
      filter: 'Filter', sort: 'Sort', group: 'Group',
    },
    detail: {
      customer: 'Customer', piece: 'Piece', branch: 'Branch', technician: 'Technician',
      intakeAt: 'Intake', quotedAt: 'Quoted', eta: 'ETA', value: 'Declared value',
      notes: 'Intake notes', workshopNotes: 'Workshop notes', history: 'Activity',
      services: 'Services', costs: 'Costs',
    },
    bulk: { selected: 'selected', clear: 'Clear' },
    paletteHint: 'Search or run a command',
    paletteGroups: { jump: 'Jump to', actions: 'Actions', orders: 'Recent orders' },
  },
  ar: {
    brand: 'ورشة',
    brandSub: 'إدارة ورشة المجوهرات',
    search: 'بحث عن طلبات، عملاء، أرقام…',
    sidebar: {
      section1: 'مساحة العمل', section2: 'الإدارة',
      dashboard: 'اللوحة', orders: 'كل الطلبات', inbox: 'طابوري',
      newOrder: 'استلام جديد', scan: 'مسح', label: 'طباعة ملصق', track: 'تتبع العميل',
      inventory: 'المخزون', reports: 'التقارير', branches: 'الفروع', users: 'المستخدمون',
      monitor: 'المراقبة الحية', workflowMap: 'خريطة العمل', controlTower: 'برج التحكم',
    },
    crumbs: {
      dashboard: 'اللوحة', orders: 'الطلبات', newOrder: 'الطلبات · استلام جديد',
      scan: 'مسح', label: 'طباعة ملصق', track: 'تتبع الطلب',
      branches: 'الإدارة · الفروع', users: 'الإدارة · المستخدمون',
      monitor: 'الإدارة · المراقبة', workflowMap: 'الإدارة · خريطة العمل',
      controlTower: 'الإدارة · برج التحكم',
    },
    stats: {
      received: 'مستلمة', inspection: 'قيد الفحص', waiting: 'بانتظار الموافقة',
      repair: 'قيد الإصلاح', quality: 'فحص الجودة', ready: 'جاهزة للإرجاع', delivered: 'وصلت للفرع',
    },
    status: {
      RECEIVED:         'مستلمة',
      INSPECTION:       'قيد الفحص',
      WAITING_APPROVAL: 'بانتظار الموافقة',
      IN_REPAIR:        'قيد الإصلاح',
      QUALITY_CHECK:    'فحص الجودة',
      READY_FOR_RETURN: 'جاهزة',
      RETURNED_TO_SHOP: 'بالفرع',
      DELIVERED:        'تم التسليم',
      CLOSED:           'مغلقة',
    },
    table: {
      id: 'الطلب', customer: 'العميل', piece: 'القطعة', branch: 'الفرع',
      technician: 'الفني', status: 'الحالة', eta: 'الموعد', updated: 'التحديث',
      value: 'القيمة', unassigned: 'غير مُعيّن',
    },
    actions: {
      newOrder: 'استلام جديد', assign: 'تعيين', changeStatus: 'تغيير الحالة',
      printLabel: 'طباعة ملصق', notify: 'إشعار العميل', export: 'تصدير',
      filter: 'فلتر', sort: 'ترتيب', group: 'تجميع',
    },
    detail: {
      customer: 'العميل', piece: 'القطعة', branch: 'الفرع', technician: 'الفني',
      intakeAt: 'الاستلام', quotedAt: 'التسعير', eta: 'الموعد', value: 'القيمة المُقدَّرة',
      notes: 'ملاحظات الاستلام', workshopNotes: 'ملاحظات الورشة', history: 'السجل',
      services: 'الخدمات', costs: 'التكاليف',
    },
    bulk: { selected: 'مختارة', clear: 'إلغاء' },
    paletteHint: 'ابحث أو نفّذ أمرًا',
    paletteGroups: { jump: 'انتقل إلى', actions: 'إجراءات', orders: 'طلبات حديثة' },
  },
};

export const STATUS_ORDER = [
  'RECEIVED','INSPECTION','WAITING_APPROVAL','IN_REPAIR',
  'QUALITY_CHECK','READY_FOR_RETURN','RETURNED_TO_SHOP','DELIVERED','CLOSED',
];

// Mirrors server/src/workflow.js ROLE_TRANSITIONS. Used to propose the next
// legal status for an order from the bulk bar *and* to hide buttons the
// current user's role can't perform. Server still validates every PATCH so
// a stale copy here fails safely with a 403/422.
//
// Ownership map per Docs/PERMISSION_AND_WORKFLOW_GUARDS.md:
//   SHOP     owns the intake/delivery bookends (DELIVERED, CLOSED)
//   WORKSHOP owns everything in between
//   ADMIN    unrestricted
export const ROLE_TRANSITIONS = {
  RECEIVED:         { INSPECTION:       ['WORKSHOP'] },
  INSPECTION:       { WAITING_APPROVAL: ['WORKSHOP'] },
  WAITING_APPROVAL: { IN_REPAIR:        ['WORKSHOP'] },
  IN_REPAIR:        { QUALITY_CHECK:    ['WORKSHOP'] },
  QUALITY_CHECK:    { READY_FOR_RETURN: ['WORKSHOP'],
                      IN_REPAIR:        ['WORKSHOP'] },
  READY_FOR_RETURN: { RETURNED_TO_SHOP: ['WORKSHOP'] },
  RETURNED_TO_SHOP: { DELIVERED:        ['SHOP'] },
  DELIVERED:        { CLOSED:           ['SHOP'] },
  CLOSED:           {},
};

export const TRANSITIONS = Object.fromEntries(
  Object.entries(ROLE_TRANSITIONS).map(([from, edges]) => [from, Object.keys(edges)]),
);

export function canRoleTransition(role, from, to) {
  const roles = ROLE_TRANSITIONS[from]?.[to];
  if (!roles) return false;
  return role === 'ADMIN' || roles.includes(role);
}

// The first status the caller is *allowed* to advance to, role included.
// Returns null if no edge is open to their role (e.g. a SHOP user viewing
// an order that's INSPECTION — only the workshop can move it forward).
export function nextStatusForRole(from, role) {
  const edges = ROLE_TRANSITIONS[from] || {};
  for (const [to, roles] of Object.entries(edges)) {
    if (role === 'ADMIN' || roles.includes(role)) return to;
  }
  return null;
}

export function nextStatus(from) {
  return TRANSITIONS[from]?.[0] ?? null;
}

// Docs/AUTO_PRIORITY_ENGINE.md §1 — the engine classifies into four levels.
// RUSH is legacy (the original prototype label) and is treated as HIGH.
export const PRIORITIES = ['LOW', 'NORMAL', 'RUSH', 'HIGH', 'URGENT'];

// Band thresholds mirror server/src/lib/priority.js.
export function priorityLevelFromScore(score = 0) {
  if (score >= 76) return 'URGENT';
  if (score >= 51) return 'HIGH';
  if (score >= 26) return 'NORMAL';
  return 'LOW';
}

export const STATUS_META = {
  RECEIVED:         { color: 'var(--status-received)',   key: 'RECEIVED' },
  INSPECTION:       { color: 'var(--status-inspection)', key: 'INSPECTION' },
  WAITING_APPROVAL: { color: 'var(--status-waiting)',    key: 'WAITING_APPROVAL' },
  IN_REPAIR:        { color: 'var(--status-repair)',     key: 'IN_REPAIR' },
  QUALITY_CHECK:    { color: 'var(--status-quality)',    key: 'QUALITY_CHECK' },
  READY_FOR_RETURN: { color: 'var(--status-ready)',      key: 'READY_FOR_RETURN' },
  RETURNED_TO_SHOP: { color: 'var(--status-delivered)',  key: 'RETURNED_TO_SHOP' },
  DELIVERED:        { color: 'var(--status-delivered)',  key: 'DELIVERED' },
  CLOSED:           { color: 'var(--status-closed)',     key: 'CLOSED' },
};

export const PIECE_TYPES = [
  { type: 'RING',     en: 'Ring',     ar: 'خاتم' },
  { type: 'BRACELET', en: 'Bracelet', ar: 'سوار' },
  { type: 'NECKLACE', en: 'Necklace', ar: 'عقد' },
  { type: 'EARRINGS', en: 'Earrings', ar: 'حلق' },
  { type: 'WATCH',    en: 'Watch',    ar: 'ساعة' },
  { type: 'PENDANT',  en: 'Pendant',  ar: 'قلادة' },
  { type: 'BAND',     en: 'Band',     ar: 'دبلة' },
  { type: 'OTHER',    en: 'Other',    ar: 'أخرى' },
];

export const MATERIALS = [
  { type: 'GOLD',     en: 'Gold',     ar: 'ذهب' },
  { type: 'SILVER',   en: 'Silver',   ar: 'فضة' },
  { type: 'PLATINUM', en: 'Platinum', ar: 'بلاتين' },
  { type: 'MIXED',    en: 'Mixed',    ar: 'مختلط' },
];

// ── Formatters ─────────────────────────────────────────────────────────────

const REFERENCE_NOW = new Date('2026-04-18T10:40:00Z').getTime();
function now() {
  // The seed dataset is frozen at April 2026; during tests use that reference.
  // For live data we'd use Date.now(). Swap here without touching callers.
  return Date.now() > REFERENCE_NOW ? Date.now() : REFERENCE_NOW;
}

export function relTime(d, dir = 'ltr') {
  if (!d) return '';
  const t = d instanceof Date ? d : new Date(d);
  const diff = Math.round((t.getTime() - now()) / 60000);
  const abs = Math.abs(diff);
  const past = diff < 0;
  let out;
  if (abs < 1) out = dir === 'rtl' ? 'الآن' : 'just now';
  else if (abs < 60) out = dir === 'rtl' ? `${abs} د` : `${abs}m`;
  else if (abs < 1440) out = dir === 'rtl' ? `${Math.round(abs/60)} س` : `${Math.round(abs/60)}h`;
  else out = dir === 'rtl' ? `${Math.round(abs/1440)} ي` : `${Math.round(abs/1440)}d`;
  if (dir === 'rtl') return past ? `قبل ${out}` : `بعد ${out}`;
  return past ? `${out} ago` : `in ${out}`;
}

export function formatDate(d, dir = 'ltr') {
  if (!d) return '';
  const t = d instanceof Date ? d : new Date(d);
  return t.toLocaleDateString(dir === 'rtl' ? 'ar' : 'en', { day: 'numeric', month: 'short' });
}

export function formatMoney(v, dir = 'ltr') {
  if (v == null) return '';
  const n = v.toLocaleString(dir === 'rtl' ? 'ar-EG' : 'en-US');
  return dir === 'rtl' ? `${n} ر.س` : `SAR ${n}`;
}

export function pad(n, w = 4) { return String(n).padStart(w, '0'); }

// Derive a displayable piece object from the first JewelryItem on an order.
// Keeps page_* components mostly compatible with the prototype's shape.
export function piecePresent(order, lang = 'en') {
  const first = order.items?.[0];
  if (!first) return { en: '—', ar: '—' };
  const meta = PIECE_TYPES.find(p => p.type === first.itemType) || { en: first.itemType, ar: first.itemType };
  return { en: meta.en, ar: meta.ar };
}

export function customerPresent(order, lang = 'en') {
  const c = order.customer || {};
  return {
    en: c.name || '—',
    ar: c.nameAr || c.name || '—',
    phone: c.phone || '',
  };
}

export function branchPresent(order) {
  const b = order.branch || {};
  return { en: b.nameEn || '—', ar: b.nameAr || '—' };
}

export function techPresent(order) {
  const t = order.technician;
  if (!t) return null;
  return { id: t.id, en: t.nameEn, ar: t.nameAr, skill: t.skill };
}

export function issuePresent(order, lang = 'en') {
  const first = order.items?.[0];
  const text = first?.customerRequest || first?.intakeNotes || order.intakeNotes || '';
  return { en: text, ar: text };
}

export function statusCounts(orders) {
  const c = Object.fromEntries(STATUS_ORDER.map(s => [s, 0]));
  for (const o of orders) c[o.status] = (c[o.status] || 0) + 1;
  return c;
}

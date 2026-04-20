import { useEffect, useMemo, useState } from 'react';
import {
  I18N, STATUS_ORDER, TRANSITIONS, PRIORITIES, formatDate, formatMoney, relTime, statusCounts,
  customerPresent, piecePresent, branchPresent, techPresent, issuePresent,
  canRoleTransition, nextStatusForRole,
} from '../data.js';
import { Icon } from '../icons.jsx';
import { Avatar, Checkbox, Kbd, Popover, PriorityDot, RowMenu, StatusPill } from '../primitives.jsx';
import { api, ApiError } from '../api.js';
import { useAuth } from '../auth.jsx';
import { exportOrdersCsv, openWaMe } from '../share.js';

const ALL_COLS = [
  { key: 'order_number', w: 100, sortable: true  },
  { key: 'status',       w: 110, sortable: true  },
  { key: 'customer',     w: 200, sortable: true  },
  { key: 'piece',        w: 180, sortable: false },
  { key: 'branch',       w: 150, sortable: false },
  { key: 'technician',   w: 140, sortable: false },
  { key: 'etaAt',        w: 130, sortable: true  },
  { key: 'value',        w: 100, sortable: true  },
];

function loadCols() {
  try {
    const raw = localStorage.getItem('wb:cols');
    if (!raw) return ALL_COLS.map(c => c.key);
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : ALL_COLS.map(c => c.key);
  } catch { return ALL_COLS.map(c => c.key); }
}
function saveCols(cols) {
  try { localStorage.setItem('wb:cols', JSON.stringify(cols)); } catch {}
}

export function OrdersPage({
  lang, orders, filter, setFilter, onOpenOrder, selected, setSelected,
  onNewOrder, onOpenLabel, reload,
}) {
  const t = I18N[lang];
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const { user } = useAuth();

  const [sort, setSort] = useState({ col: 'createdAt', dir: 'desc' });
  const [search, setSearch] = useState('');
  const [focusRow, setFocusRow] = useState(0);
  const [rowMenu, setRowMenu] = useState(null); // orderId with open menu
  const [err, setErr] = useState(null);

  // Toolbar popovers
  const [filterOpen, setFilterOpen]   = useState(false);
  const [groupOpen, setGroupOpen]     = useState(false);
  const [sortOpen, setSortOpen]       = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Filters beyond status chips
  const [branchFilter,     setBranchFilter]     = useState('');
  const [technicianFilter, setTechnicianFilter] = useState('');
  const [priorityFilter,   setPriorityFilter]   = useState('');
  const [fromDate,         setFromDate]         = useState('');
  const [toDate,           setToDate]           = useState('');
  const activeAdv = !!(branchFilter || technicianFilter || priorityFilter || fromDate || toDate);

  // Group + visible columns
  const [groupBy, setGroupBy] = useState(''); // '' | 'status' | 'branch' | 'technician' | 'priority'
  const [visibleCols, setVisibleCols] = useState(loadCols);
  useEffect(() => { saveCols(visibleCols); }, [visibleCols]);

  // Reference data for pickers
  const [branches, setBranches]       = useState([]);
  const [technicians, setTechnicians] = useState([]);
  useEffect(() => {
    api.branches().then(setBranches).catch(() => {});
    api.technicians().then(setTechnicians).catch(() => {});
  }, []);

  // Bulk action modals
  const [showAssign, setShowAssign] = useState(false);
  const [showStatus, setShowStatus] = useState(false);

  const counts = statusCounts(orders);
  const chips = [
    { key: 'all', label: lang === 'ar' ? 'الكل' : 'All', count: orders.length },
    { key: 'RECEIVED', label: t.stats.received, count: counts.RECEIVED },
    { key: 'INSPECTION', label: t.stats.inspection, count: counts.INSPECTION },
    { key: 'WAITING_APPROVAL', label: t.stats.waiting, count: counts.WAITING_APPROVAL },
    { key: 'IN_REPAIR', label: t.stats.repair, count: counts.IN_REPAIR },
    { key: 'QUALITY_CHECK', label: t.stats.quality, count: counts.QUALITY_CHECK },
    { key: 'READY_FOR_RETURN', label: t.stats.ready, count: counts.READY_FOR_RETURN },
    { key: 'DELIVERED', label: t.stats.delivered, count: counts.DELIVERED + counts.RETURNED_TO_SHOP },
  ];

  const filtered = useMemo(() => {
    let list = orders;
    if (filter !== 'all') {
      if (filter === 'DELIVERED') list = list.filter(o => o.status === 'DELIVERED' || o.status === 'RETURNED_TO_SHOP');
      else list = list.filter(o => o.status === filter);
    }
    if (branchFilter)     list = list.filter(o => o.branchId === branchFilter);
    if (technicianFilter) list = list.filter(o => o.technicianId === technicianFilter);
    if (priorityFilter)   list = list.filter(o => o.priority === priorityFilter);
    if (fromDate) {
      const t0 = new Date(fromDate).getTime();
      list = list.filter(o => new Date(o.createdAt).getTime() >= t0);
    }
    if (toDate) {
      const t1 = new Date(toDate).getTime() + 24 * 3600 * 1000; // inclusive end-of-day
      list = list.filter(o => new Date(o.createdAt).getTime() < t1);
    }
    if (search) {
      const s = search.toLowerCase();
      list = list.filter(o => {
        const cust = customerPresent(o);
        return o.orderNumber.toLowerCase().includes(s)
          || cust.en.toLowerCase().includes(s)
          || cust.ar.includes(search)
          || (cust.phone || '').includes(s);
      });
    }
    list = [...list].sort((a, b) => {
      const getVal = (o) => {
        if (sort.col === 'createdAt') return new Date(o.createdAt).getTime();
        if (sort.col === 'etaAt')     return o.etaAt ? new Date(o.etaAt).getTime() : 0;
        if (sort.col === 'value')     return o.declaredValue || 0;
        if (sort.col === 'order_number') return o.orderNumber;
        if (sort.col === 'customer')  return (customerPresent(o)[lang] || '').toLowerCase();
        if (sort.col === 'status')    return STATUS_ORDER.indexOf(o.status);
        return 0;
      };
      const av = getVal(a), bv = getVal(b);
      if (av < bv) return sort.dir === 'asc' ? -1 : 1;
      if (av > bv) return sort.dir === 'asc' ? 1 : -1;
      return 0;
    });
    return list;
  }, [orders, filter, search, sort, lang, branchFilter, technicianFilter, priorityFilter, fromDate, toDate]);

  // Group the filtered list into [{ key, label, items }] so we can render
  // headers above each run. When no grouping is active we emit a single group.
  const groups = useMemo(() => {
    if (!groupBy) return [{ key: 'all', label: '', items: filtered }];
    const by = new Map();
    for (const o of filtered) {
      let k = '—', label = lang === 'ar' ? 'بدون' : 'None';
      if (groupBy === 'status')     { k = o.status; label = I18N[lang].status[o.status] || o.status; }
      if (groupBy === 'branch')     { k = o.branchId || '—'; label = branchPresent(o)[lang] || label; }
      if (groupBy === 'technician') { k = o.technicianId || '—'; label = techPresent(o)?.[lang] || (lang === 'ar' ? 'غير مُعيّن' : 'Unassigned'); }
      if (groupBy === 'priority')   { k = o.priority; label = o.priority; }
      if (!by.has(k)) by.set(k, { key: k, label, items: [] });
      by.get(k).items.push(o);
    }
    return [...by.values()];
  }, [filtered, groupBy, lang]);

  function toggleSelect(id) {
    setSelected(s => s.includes(id) ? s.filter(x => x !== id) : [...s, id]);
  }
  const allSelected = filtered.length > 0 && filtered.every(o => selected.includes(o.id));
  function toggleSelectAll() {
    if (allSelected) setSelected([]);
    else setSelected(filtered.map(o => o.id));
  }
  function setSortCol(col) {
    setSort(s => s.col === col ? { col, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { col, dir: 'desc' });
  }

  useEffect(() => {
    function onKey(e) {
      if (['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
      if (e.key === 'j') { e.preventDefault(); setFocusRow(f => Math.min(filtered.length - 1, f + 1)); }
      if (e.key === 'k') { e.preventDefault(); setFocusRow(f => Math.max(0, f - 1)); }
      if (e.key === 'x' || e.key === ' ') {
        if (filtered[focusRow]) { e.preventDefault(); toggleSelect(filtered[focusRow].id); }
      }
      if (e.key === 'Enter') {
        if (filtered[focusRow]) { e.preventDefault(); onOpenOrder(filtered[focusRow]); }
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [filtered, focusRow]); // eslint-disable-line react-hooks/exhaustive-deps

  const SortIcon = ({ col }) => {
    if (sort.col !== col) return <span className="sort">⇅</span>;
    return <span className="sort" style={{ opacity: 0.9, color: 'var(--primary)' }}>{sort.dir === 'asc' ? '↑' : '↓'}</span>;
  };

  // Row-level actions
  async function onDeleteOrder(o) {
    const ok = window.confirm(
      lang === 'ar'
        ? `حذف ${o.orderNumber}؟ لا يمكن التراجع.`
        : `Delete ${o.orderNumber}? This cannot be undone.`,
    );
    if (!ok) return;
    try {
      await api.deleteOrder(o.id);
      await reload();
    } catch (e) { setErr(e instanceof ApiError ? e.message : String(e)); }
  }

  async function onSendWaDirect(o) {
    try {
      const preview = await api.previewMessage(o.id);
      if (!preview.phone) {
        setErr(lang === 'ar' ? 'رقم العميل غير متاح' : 'Customer phone is missing');
        return;
      }
      openWaMe(preview.phone, preview.message);
    } catch (e) { setErr(e instanceof ApiError ? e.message : String(e)); }
  }

  // Bulk: fire wa.me for each selected order, in sequence with a short spacer
  // so the browser's pop-up blocker has time to breathe between openings.
  async function bulkNotify() {
    const previews = [];
    for (const id of selected) {
      try {
        const p = await api.previewMessage(id);
        if (p.phone) previews.push(p);
      } catch {}
    }
    if (!previews.length) {
      setErr(lang === 'ar' ? 'لا توجد أرقام صالحة' : 'No reachable customers in selection');
      return;
    }
    previews.forEach((p, i) => {
      setTimeout(() => openWaMe(p.phone, p.message), i * 220);
    });
  }

  const selectedOrders = useMemo(
    () => orders.filter(o => selected.includes(o.id)),
    [orders, selected],
  );

  const colSet = new Set(visibleCols);
  const showCol = (k) => colSet.has(k);

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">{t.sidebar.orders}</h1>
          <div className="page-sub">
            {filtered.length} {lang === 'ar' ? 'من' : 'of'} {orders.length}
            {groupBy && ` · ${lang === 'ar' ? 'مُجمَّعة حسب' : 'grouped by'} ${groupBy}`}
          </div>
        </div>
        <div className="page-actions">
          <button className="btn btn-sm" onClick={reload}><Icon.Refresh size={13}/></button>
          <button className="btn btn-sm" onClick={() => exportOrdersCsv(filtered, lang)}>
            <Icon.Download size={13}/> {t.actions.export}
          </button>
          <button className="btn btn-sm btn-primary" onClick={onNewOrder}><Icon.Plus size={13}/> {t.actions.newOrder}</button>
        </div>
      </div>

      {err && (
        <div style={{ margin: '0 24px 12px', padding: 10, background: 'var(--danger-soft)', color: 'var(--danger)', borderRadius: 6, fontSize: 12.5 }}>
          {err} <button className="btn btn-ghost btn-sm" style={{ marginLeft: 8 }} onClick={() => setErr(null)}>✕</button>
        </div>
      )}

      <div style={{ padding: '0 24px 12px', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {chips.map(f => (
          <button key={f.key} className={`chip ${filter === f.key ? 'active' : ''}`} onClick={() => setFilter(f.key)}>
            {f.label}<span className="count">{f.count}</span>
          </button>
        ))}
      </div>

      <div className="table-wrap">
        <div className="table-toolbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1 }}>
            <Icon.Search size={13} stroke="var(--text-muted)"/>
            <input className="input" style={{ border: 'none', background: 'transparent', height: 26, maxWidth: 260 }}
                   placeholder={lang === 'ar' ? 'بحث…' : 'Search by name, ID, phone…'}
                   value={search} onChange={e => setSearch(e.target.value)}/>
          </div>

          <div style={{ position: 'relative' }}>
            <button className={`btn btn-sm ${activeAdv ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setFilterOpen(v => !v)}>
              <Icon.Filter size={13}/> {t.actions.filter}{activeAdv ? ' •' : ''}
            </button>
            {filterOpen && (
              <FilterPopover lang={lang} onClose={() => setFilterOpen(false)}
                branches={branches} technicians={technicians}
                branchFilter={branchFilter} setBranchFilter={setBranchFilter}
                technicianFilter={technicianFilter} setTechnicianFilter={setTechnicianFilter}
                priorityFilter={priorityFilter} setPriorityFilter={setPriorityFilter}
                fromDate={fromDate} setFromDate={setFromDate}
                toDate={toDate} setToDate={setToDate}
                onReset={() => {
                  setBranchFilter(''); setTechnicianFilter(''); setPriorityFilter('');
                  setFromDate(''); setToDate('');
                }}/>
            )}
          </div>

          <div style={{ position: 'relative' }}>
            <button className={`btn btn-sm ${groupBy ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setGroupOpen(v => !v)}>
              <Icon.Group size={13}/> {t.actions.group}{groupBy ? ` · ${groupBy}` : ''}
            </button>
            {groupOpen && (
              <Popover onClose={() => setGroupOpen(false)} width={170}>
                {[
                  ['', lang === 'ar' ? 'بدون تجميع' : 'No grouping'],
                  ['status', lang === 'ar' ? 'الحالة' : 'Status'],
                  ['branch', lang === 'ar' ? 'الفرع' : 'Branch'],
                  ['technician', lang === 'ar' ? 'الفني' : 'Technician'],
                  ['priority', lang === 'ar' ? 'الأولوية' : 'Priority'],
                ].map(([k, label]) => (
                  <button key={k} className="btn btn-ghost btn-sm" style={{ display: 'flex', width: '100%', justifyContent: 'space-between' }}
                          onClick={() => { setGroupBy(k); setGroupOpen(false); }}>
                    <span>{label}</span>
                    {groupBy === k && <Icon.Check size={12}/>}
                  </button>
                ))}
              </Popover>
            )}
          </div>

          <div style={{ position: 'relative' }}>
            <button className={`btn btn-sm btn-ghost`} onClick={() => setSortOpen(v => !v)}>
              <Icon.Sort size={13}/> {t.actions.sort}
            </button>
            {sortOpen && (
              <Popover onClose={() => setSortOpen(false)} width={200}>
                {[
                  ['order_number', lang === 'ar' ? 'رقم الطلب' : 'Order #'],
                  ['status',       lang === 'ar' ? 'الحالة' : 'Status'],
                  ['customer',     lang === 'ar' ? 'العميل' : 'Customer'],
                  ['etaAt',        lang === 'ar' ? 'الموعد' : 'ETA'],
                  ['value',        lang === 'ar' ? 'القيمة' : 'Value'],
                  ['createdAt',    lang === 'ar' ? 'تاريخ الإنشاء' : 'Created'],
                ].map(([col, label]) => (
                  <button key={col} className="btn btn-ghost btn-sm" style={{ display: 'flex', width: '100%', justifyContent: 'space-between' }}
                          onClick={() => { setSortCol(col); setSortOpen(false); }}>
                    <span>{label}</span>
                    {sort.col === col && <span className="sort" style={{ color: 'var(--primary)' }}>{sort.dir === 'asc' ? '↑' : '↓'}</span>}
                  </button>
                ))}
              </Popover>
            )}
          </div>

          <div className="divider"/>
          <button className="btn btn-sm btn-ghost btn-icon" onClick={reload}><Icon.Refresh size={13}/></button>
          <div style={{ position: 'relative' }}>
            <button className="btn btn-sm btn-ghost btn-icon" onClick={() => setSettingsOpen(v => !v)}>
              <Icon.Settings size={13}/>
            </button>
            {settingsOpen && (
              <Popover onClose={() => setSettingsOpen(false)} width={200}>
                <div style={{ padding: '6px 10px', fontWeight: 600, fontSize: 11.5, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  {lang === 'ar' ? 'الأعمدة' : 'Columns'}
                </div>
                {ALL_COLS.map(c => (
                  <label key={c.key} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 10px', fontSize: 12.5, cursor: 'pointer' }}>
                    <input type="checkbox" checked={colSet.has(c.key)}
                           onChange={e => {
                             setVisibleCols(v => e.target.checked ? [...v, c.key] : v.filter(x => x !== c.key));
                           }}/>
                    {t.table[c.key === 'order_number' ? 'id' : c.key === 'etaAt' ? 'eta' : c.key]}
                  </label>
                ))}
              </Popover>
            )}
          </div>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <colgroup>
              <col style={{ width: 36 }}/>
              {ALL_COLS.filter(c => showCol(c.key)).map(c => <col key={c.key} style={{ width: c.w }}/>)}
              <col style={{ width: 36 }}/>
            </colgroup>
            <thead>
              <tr>
                <th className="col-check"><Checkbox checked={allSelected} indeterminate={!allSelected && selected.length > 0} onChange={toggleSelectAll}/></th>
                {showCol('order_number') && <th className="sortable" onClick={() => setSortCol('order_number')}>{t.table.id} <SortIcon col="order_number"/></th>}
                {showCol('status')       && <th className="sortable" onClick={() => setSortCol('status')}>{t.table.status} <SortIcon col="status"/></th>}
                {showCol('customer')     && <th className="sortable" onClick={() => setSortCol('customer')}>{t.table.customer} <SortIcon col="customer"/></th>}
                {showCol('piece')        && <th>{t.table.piece}</th>}
                {showCol('branch')       && <th>{t.table.branch}</th>}
                {showCol('technician')   && <th>{t.table.technician}</th>}
                {showCol('etaAt')        && <th className="sortable" onClick={() => setSortCol('etaAt')}>{t.table.eta} <SortIcon col="etaAt"/></th>}
                {showCol('value')        && <th className="sortable" onClick={() => setSortCol('value')} style={{ textAlign: 'right' }}>{t.table.value} <SortIcon col="value"/></th>}
                <th></th>
              </tr>
            </thead>
            <tbody>
              {groups.map(g => (
                <GroupBlock key={g.key} group={g} groupBy={groupBy} showCol={showCol}
                            lang={lang} dir={dir} t={t}
                            selected={selected} toggleSelect={toggleSelect}
                            focusRow={focusRow} setFocusRow={setFocusRow}
                            onOpenOrder={onOpenOrder}
                            rowMenu={rowMenu} setRowMenu={setRowMenu}
                            user={user}
                            onPrintLabel={(o) => onOpenLabel?.(o.id)}
                            onSendWa={onSendWaDirect}
                            onDelete={onDeleteOrder}/>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan={10} style={{ textAlign: 'center', padding: '48px 0', color: 'var(--text-faint)' }}>
                  {lang === 'ar' ? 'لا توجد نتائج' : 'No results'}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div style={{ padding: '8px 14px', borderTop: '1px solid var(--border)', fontSize: 11.5, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 12 }}>
          <span>{lang === 'ar' ? 'تنقّل' : 'Navigate'}: <Kbd>J</Kbd> <Kbd>K</Kbd></span>
          <span>{lang === 'ar' ? 'حدّد' : 'Select'}: <Kbd>X</Kbd></span>
          <span>{lang === 'ar' ? 'افتح' : 'Open'}: <Kbd>↵</Kbd></span>
          <span style={{ marginLeft: 'auto', fontFamily: 'var(--font-mono)' }}>{filtered.length} {lang === 'ar' ? 'صف' : 'rows'}</span>
        </div>
      </div>

      {selected.length > 0 && (
        <div style={{ position: 'sticky', bottom: 20, zIndex: 50, display: 'flex', justifyContent: 'center', margin: '20px 24px 24px' }}>
          <BulkBar count={selected.length} lang={lang} user={user}
                   onClear={() => setSelected([])}
                   onAssign={() => setShowAssign(true)}
                   onChangeStatus={() => setShowStatus(true)}
                   onPrintLabel={() => onOpenLabel?.(selected)}
                   onNotify={bulkNotify}/>
        </div>
      )}

      {showAssign && (
        <AssignModal lang={lang} technicians={technicians}
                     orders={selectedOrders}
                     onClose={() => setShowAssign(false)}
                     onDone={async () => { setShowAssign(false); setSelected([]); await reload(); }}
                     onError={setErr}/>
      )}
      {showStatus && (
        <BulkStatusModal lang={lang} role={user?.role} orders={selectedOrders}
                         onClose={() => setShowStatus(false)}
                         onDone={async () => { setShowStatus(false); setSelected([]); await reload(); }}
                         onError={setErr}/>
      )}
    </div>
  );
}

// ── Row rendering ──────────────────────────────────────────────────────────

function GroupBlock({ group, groupBy, showCol, lang, dir, t, selected, toggleSelect, focusRow, setFocusRow, onOpenOrder, rowMenu, setRowMenu, user, onPrintLabel, onSendWa, onDelete }) {
  const colCount = 1 + ALL_COLS.filter(c => showCol(c.key)).length + 1;
  return (
    <>
      {groupBy && (
        <tr>
          <td colSpan={colCount} style={{ padding: '10px 14px 4px', fontWeight: 600, fontSize: 11.5, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', background: 'var(--bg-soft)' }}>
            {group.label} <span className="mono text-xs text-mute">· {group.items.length}</span>
          </td>
        </tr>
      )}
      {group.items.map((o, i) => (
        <OrderRow key={o.id} o={o} idx={i} lang={lang} dir={dir} t={t}
                  showCol={showCol}
                  selected={selected.includes(o.id)}
                  toggleSelect={toggleSelect}
                  focused={i === focusRow}
                  setFocusRow={setFocusRow}
                  onOpenOrder={onOpenOrder}
                  menuOpen={rowMenu === o.id}
                  setMenuOpen={(open) => setRowMenu(open ? o.id : null)}
                  user={user}
                  onPrintLabel={onPrintLabel}
                  onSendWa={onSendWa}
                  onDelete={onDelete}/>
      ))}
    </>
  );
}

function OrderRow({ o, idx, lang, dir, t, showCol, selected, toggleSelect, focused, setFocusRow, onOpenOrder, menuOpen, setMenuOpen, user, onPrintLabel, onSendWa, onDelete }) {
  const cust = customerPresent(o);
  const piece = piecePresent(o);
  const branch = branchPresent(o);
  const tech = techPresent(o);
  const issue = issuePresent(o);
  const qty = o.items?.[0]?.quantity ?? 1;
  return (
    <tr className={`${selected ? 'selected' : ''} ${focused ? 'focused' : ''}`}
        onClick={() => onOpenOrder(o)} onMouseEnter={() => setFocusRow(idx)}>
      <td className="col-check"><Checkbox checked={selected} onChange={() => toggleSelect(o.id)}/></td>
      {showCol('order_number') && (
        <td>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <PriorityDot priority={o.priority}/>
            <span className="stamp">{o.orderNumber}</span>
          </div>
        </td>
      )}
      {showCol('status')   && <td><StatusPill status={o.status} dir={dir}/></td>}
      {showCol('customer') && (
        <td>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Avatar name={cust.en} size={20}/>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis' }}>{lang === 'ar' ? cust.ar : cust.en}</div>
              <div className="mono" style={{ fontSize: 11, color: 'var(--text-faint)' }}>
                {cust.phone && <>+{cust.phone.slice(0,3)} {cust.phone.slice(3,5)} {cust.phone.slice(5,8)} {cust.phone.slice(8)}</>}
              </div>
            </div>
          </div>
        </td>
      )}
      {showCol('piece') && (
        <td>
          <div style={{ fontWeight: 500 }}>{lang === 'ar' ? piece.ar : piece.en} {qty > 1 && <span className="mono text-xs text-mute">×{qty}</span>}</div>
          <div className="subline">{issue[lang] || issue.en}</div>
        </td>
      )}
      {showCol('branch') && <td className="text-mute">{lang === 'ar' ? branch.ar : branch.en}</td>}
      {showCol('technician') && (
        <td>
          {tech ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Avatar name={tech.en} size={18}/>
              <span>{lang === 'ar' ? tech.ar : tech.en}</span>
            </div>
          ) : <span className="text-mute" style={{ fontStyle: 'italic' }}>{t.table.unassigned}</span>}
        </td>
      )}
      {showCol('etaAt') && <td className="mono text-sm">{formatDate(o.etaAt, dir)} <span className="text-mute text-xs">· {relTime(o.etaAt, dir)}</span></td>}
      {showCol('value') && <td className="mono text-sm" style={{ textAlign: 'right' }}>{formatMoney(o.declaredValue, dir)}</td>}
      <td>
        <div style={{ position: 'relative' }}>
          <button className="btn btn-ghost btn-icon btn-sm"
                  onClick={e => { e.stopPropagation(); setMenuOpen(!menuOpen); }}>
            <Icon.Ellipsis size={13}/>
          </button>
          {menuOpen && (
            <RowMenu lang={lang} user={user}
                     onClose={() => setMenuOpen(false)}
                     onOpen={() => { setMenuOpen(false); onOpenOrder(o); }}
                     onPrintLabel={() => { setMenuOpen(false); onPrintLabel(o); }}
                     onSendWhatsApp={() => { setMenuOpen(false); onSendWa(o); }}
                     onDelete={() => { setMenuOpen(false); onDelete(o); }}/>
          )}
        </div>
      </td>
    </tr>
  );
}

// ── Toolbar popovers ───────────────────────────────────────────────────────

function FilterPopover({ lang, onClose, branches, technicians, branchFilter, setBranchFilter, technicianFilter, setTechnicianFilter, priorityFilter, setPriorityFilter, fromDate, setFromDate, toDate, setToDate, onReset }) {
  return (
    <Popover onClose={onClose} width={280}>
      <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <Field label={lang === 'ar' ? 'الفرع' : 'Branch'}>
          <select className="select" value={branchFilter} onChange={e => setBranchFilter(e.target.value)}>
            <option value="">{lang === 'ar' ? 'كل الفروع' : 'All branches'}</option>
            {branches.map(b => <option key={b.id} value={b.id}>{lang === 'ar' ? b.nameAr : b.nameEn}</option>)}
          </select>
        </Field>
        <Field label={lang === 'ar' ? 'الفني' : 'Technician'}>
          <select className="select" value={technicianFilter} onChange={e => setTechnicianFilter(e.target.value)}>
            <option value="">{lang === 'ar' ? 'أي فني' : 'Any technician'}</option>
            {technicians.map(tech => <option key={tech.id} value={tech.id}>{lang === 'ar' ? tech.nameAr : tech.nameEn} — {tech.skill}</option>)}
          </select>
        </Field>
        <Field label={lang === 'ar' ? 'الأولوية' : 'Priority'}>
          <select className="select" value={priorityFilter} onChange={e => setPriorityFilter(e.target.value)}>
            <option value="">{lang === 'ar' ? 'الكل' : 'Any'}</option>
            {PRIORITIES.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
        </Field>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <Field label={lang === 'ar' ? 'من' : 'From'}>
            <input className="input" type="date" value={fromDate} onChange={e => setFromDate(e.target.value)}/>
          </Field>
          <Field label={lang === 'ar' ? 'إلى' : 'To'}>
            <input className="input" type="date" value={toDate} onChange={e => setToDate(e.target.value)}/>
          </Field>
        </div>
        <div style={{ display: 'flex', gap: 6, paddingTop: 4 }}>
          <button className="btn btn-sm" onClick={onReset}>{lang === 'ar' ? 'مسح' : 'Clear'}</button>
          <button className="btn btn-sm btn-primary" style={{ marginLeft: 'auto' }} onClick={onClose}>{lang === 'ar' ? 'تم' : 'Done'}</button>
        </div>
      </div>
    </Popover>
  );
}

function Field({ label, children }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
      <span className="field-label">{label}</span>
      {children}
    </label>
  );
}

// ── Bulk bar + modals ──────────────────────────────────────────────────────

function BulkBar({ count, lang, user, onClear, onAssign, onChangeStatus, onPrintLabel, onNotify }) {
  const t = I18N[lang];
  const canAssign = user?.role === 'WORKSHOP' || user?.role === 'ADMIN';
  return (
    <div className="bulk-bar">
      <span className="count">{count}</span>
      <span style={{ opacity: 0.7 }}>{t.bulk.selected}</span>
      <span className="divider"/>
      <button className="b-btn" disabled={!canAssign} onClick={onAssign}><Icon.User size={12}/> {t.actions.assign}</button>
      <button className="b-btn" onClick={onChangeStatus}><Icon.Sparkle size={12}/> {t.actions.changeStatus}</button>
      <button className="b-btn" onClick={onPrintLabel}><Icon.Printer size={12}/> {t.actions.printLabel}</button>
      <button className="b-btn" onClick={onNotify}><Icon.Bell size={12}/> {t.actions.notify}</button>
      <span className="divider"/>
      <button className="b-btn close" onClick={onClear}><Icon.X size={12}/></button>
    </div>
  );
}

function ModalShell({ title, onClose, children }) {
  return (
    <>
      <div className="drawer-backdrop" style={{ zIndex: 160 }} onClick={onClose}/>
      <div style={{
        position: 'fixed', top: '50%', left: '50%', transform: 'translate(-50%,-50%)',
        width: 520, maxWidth: '92vw', maxHeight: '85vh', overflow: 'auto',
        background: 'var(--bg-raised)', border: '1px solid var(--border)',
        borderRadius: 'var(--radius-lg)', boxShadow: 'var(--shadow-lg)', zIndex: 161, padding: 18,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 12 }}>
          <span style={{ fontWeight: 600, fontSize: 14 }}>{title}</span>
          <button className="btn btn-ghost btn-icon btn-sm" style={{ marginLeft: 'auto' }} onClick={onClose}><Icon.X size={13}/></button>
        </div>
        {children}
      </div>
    </>
  );
}

function AssignModal({ lang, technicians, orders, onClose, onDone, onError }) {
  const ar = lang === 'ar';
  const [techId, setTechId] = useState('');
  const [busy, setBusy] = useState(false);
  const [skillFilter, setSkillFilter] = useState('');

  // Suggested skill = most common piece-type across the selected orders, used
  // as a gentle hint (and a one-click filter) rather than a hard constraint.
  const suggestedSkill = useMemo(() => {
    const tally = {};
    for (const o of orders) {
      const item = o.items?.[0];
      if (item?.itemType) tally[item.itemType] = (tally[item.itemType] || 0) + 1;
    }
    const [top] = Object.entries(tally).sort((a, b) => b[1] - a[1]);
    return top?.[0] || '';
  }, [orders]);

  const skills = useMemo(() => {
    const s = new Set();
    for (const t of technicians) if (t.skill) s.add(t.skill);
    return Array.from(s).sort();
  }, [technicians]);

  const filtered = useMemo(() => {
    const list = skillFilter
      ? technicians.filter(t => (t.skill || '').toLowerCase().includes(skillFilter.toLowerCase()))
      : technicians.slice();
    // Surface the least-busy first — the load signal is the whole point.
    list.sort((a, b) => (a.activeCount ?? 0) - (b.activeCount ?? 0));
    return list;
  }, [technicians, skillFilter]);

  async function submit(e) {
    e.preventDefault(); setBusy(true);
    try {
      await Promise.all(orders.map(o => api.updateOrder(o.id, { technicianId: techId || null })));
      onDone();
    } catch (e) { onError(e instanceof ApiError ? e.message : String(e)); setBusy(false); }
  }

  // Visual capacity meter — one dot per active job, with colour rising as
  // load grows. Gives the picker an at-a-glance sense of who's free.
  function LoadPips({ count }) {
    const max = 8;
    const tone = count >= 6 ? 'var(--danger)' : count >= 4 ? 'var(--warn, #c48a00)' : 'var(--status-ready, #10b981)';
    return (
      <div style={{ display: 'inline-flex', gap: 2, alignItems: 'center' }}>
        {Array.from({ length: Math.min(count, max) }).map((_, i) => (
          <span key={i} style={{ width: 5, height: 5, borderRadius: '50%', background: tone }}/>
        ))}
        {count > max && <span className="text-xs text-mute" style={{ marginLeft: 2 }}>+{count - max}</span>}
      </div>
    );
  }

  return (
    <ModalShell title={ar ? `تعيين ${orders.length} طلبًا` : `Assign ${orders.length} order${orders.length > 1 ? 's' : ''}`} onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span className="text-xs text-mute">{ar ? 'تصفية حسب المهارة' : 'Filter by skill'}</span>
          <button
            type="button"
            className={`btn btn-sm ${skillFilter === '' ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setSkillFilter('')}
          >
            {ar ? 'الكل' : 'All'}
          </button>
          {skills.map(s => (
            <button
              key={s}
              type="button"
              className={`btn btn-sm ${skillFilter === s ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => setSkillFilter(skillFilter === s ? '' : s)}
            >
              {s}
            </button>
          ))}
        </div>

        {suggestedSkill && (
          <div className="text-xs text-mute">
            {ar
              ? `اقتراح: النوع الأكثر في الطلبات المختارة هو ${suggestedSkill}`
              : `Hint: most common piece type in selection — ${suggestedSkill}`}
          </div>
        )}

        <div
          className="card"
          style={{ maxHeight: 300, overflowY: 'auto', padding: 4, background: 'var(--bg-raised)' }}
          role="listbox"
        >
          <button
            type="button"
            role="option"
            aria-selected={techId === ''}
            onClick={() => setTechId('')}
            className="mini-row"
            style={{
              width: '100%', textAlign: 'start', cursor: 'pointer',
              background: techId === '' ? 'var(--primary-soft)' : 'transparent',
            }}
          >
            <span style={{ flex: 1 }}>{ar ? 'إلغاء التعيين' : 'Unassign'}</span>
          </button>
          {filtered.length === 0 ? (
            <div className="text-xs text-mute" style={{ padding: 12, textAlign: 'center' }}>
              {ar ? 'لا يوجد فنيون مطابقون' : 'No matching technicians'}
            </div>
          ) : filtered.map(tt => {
            const active = tt.activeCount ?? 0;
            const matches = suggestedSkill && (tt.skill || '').toLowerCase().includes(suggestedSkill.toLowerCase());
            return (
              <button
                key={tt.id}
                type="button"
                role="option"
                aria-selected={techId === tt.id}
                onClick={() => setTechId(tt.id)}
                className="mini-row"
                style={{
                  width: '100%', textAlign: 'start', cursor: 'pointer',
                  background: techId === tt.id ? 'var(--primary-soft)' : 'transparent',
                }}
              >
                <span className="name" style={{ flex: 1, fontWeight: matches ? 600 : 400 }}>
                  {ar ? tt.nameAr : tt.nameEn}
                </span>
                <span className="text-xs text-mute" style={{ marginInlineEnd: 10 }}>
                  {tt.skill}
                  {matches && <span style={{ marginInlineStart: 6, color: 'var(--primary)' }}>★</span>}
                </span>
                <LoadPips count={active}/>
                <span className="mono text-xs text-mute" style={{ width: 28, textAlign: 'end' }}>
                  {active}
                </span>
              </button>
            );
          })}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn btn-sm" onClick={onClose}>{ar ? 'إلغاء' : 'Cancel'}</button>
          <button type="submit" className="btn btn-sm btn-primary" disabled={busy}>
            {busy ? (ar ? 'جارٍ…' : 'Applying…') : (ar ? 'تطبيق' : 'Apply')}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

function BulkStatusModal({ lang, role, orders, onClose, onDone, onError }) {
  // Only offer the legal next status *the caller's role can set* per order.
  // Rows that neither transition nor the role can act on are shown read-only.
  const [choices, setChoices] = useState(() =>
    Object.fromEntries(orders.map(o => [o.id, nextStatusForRole(o.status, role) || ''])),
  );
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault(); setBusy(true);
    try {
      const jobs = orders
        .filter(o => choices[o.id])
        .map(o => api.setStatus(o.id, choices[o.id]));
      // Let each promise settle — partial failures should not block the rest.
      const results = await Promise.allSettled(jobs);
      const fail = results.find(r => r.status === 'rejected');
      if (fail) onError(fail.reason?.message || 'Some transitions failed');
      onDone();
    } catch (e) { onError(e instanceof ApiError ? e.message : String(e)); setBusy(false); }
  }

  return (
    <ModalShell title={lang === 'ar' ? 'تغيير حالة الطلبات' : 'Change order status'} onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
          {lang === 'ar'
            ? 'تُعرض الحالة التالية القانونية لكل طلب. قد تفشل بعض التحولات لقواعد سير العمل (مثل انتظار موافقة العميل).'
            : 'Only the legal next status is offered per order. Some may still be rejected by workflow rules (e.g. awaiting approval).'}
        </div>
        <div className="card" style={{ overflow: 'hidden', maxHeight: 320, overflowY: 'auto' }}>
          {orders.map(o => {
            const opts = (TRANSITIONS[o.status] || []).filter(s => canRoleTransition(role, o.status, s));
            return (
              <div key={o.id} style={{ display: 'grid', gridTemplateColumns: '110px 1fr 1fr', gap: 8, alignItems: 'center', padding: '8px 12px', borderBottom: '1px solid var(--border)', fontSize: 12.5 }}>
                <span className="stamp">{o.orderNumber}</span>
                <span><StatusPill status={o.status} dir={lang === 'ar' ? 'rtl' : 'ltr'}/></span>
                {opts.length === 0 ? (
                  <span className="text-mute">{lang === 'ar' ? 'لا يوجد تحوّل' : 'No legal next'}</span>
                ) : (
                  <select className="select" value={choices[o.id] || ''}
                          onChange={e => setChoices(c => ({ ...c, [o.id]: e.target.value }))}>
                    <option value="">{lang === 'ar' ? 'تخطّى' : 'Skip'}</option>
                    {opts.map(s => <option key={s} value={s}>{I18N[lang].status[s] || s}</option>)}
                  </select>
                )}
              </div>
            );
          })}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn btn-sm" onClick={onClose}>{lang === 'ar' ? 'إلغاء' : 'Cancel'}</button>
          <button type="submit" className="btn btn-sm btn-primary" disabled={busy}>{lang === 'ar' ? 'تطبيق' : 'Apply'}</button>
        </div>
      </form>
    </ModalShell>
  );
}

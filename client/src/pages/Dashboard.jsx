import { useEffect, useMemo, useState } from 'react';
import {
  I18N, STATUS_META, formatDate, formatMoney, relTime, statusCounts,
  customerPresent, piecePresent, branchPresent, techPresent,
} from '../data.js';
import { Icon } from '../icons.jsx';
import { Avatar, PriorityDot, Sparkline, StatusPill } from '../primitives.jsx';
import { api } from '../api.js';
import { exportOrdersCsv } from '../share.js';

export function DashboardPage({ lang, orders, onOpenOrder, onOpenOrders, reload }) {
  const t = I18N[lang];
  const [counts, setCounts] = useState(() => statusCounts(orders));

  useEffect(() => { setCounts(statusCounts(orders)); }, [orders]);
  useEffect(() => {
    let alive = true;
    api.statusCounts().then(c => { if (alive) setCounts(c); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const statCards = [
    { key: 'RECEIVED', value: counts.RECEIVED, label: t.stats.received, color: 'var(--status-received)', spark: [3,4,2,5,6,4,7] },
    { key: 'INSPECTION', value: counts.INSPECTION, label: t.stats.inspection, color: 'var(--status-inspection)', spark: [2,3,3,4,2,3,2] },
    { key: 'WAITING_APPROVAL', value: counts.WAITING_APPROVAL, label: t.stats.waiting, color: 'var(--status-waiting)', spark: [1,2,2,3,2,2,2] },
    { key: 'IN_REPAIR', value: counts.IN_REPAIR, label: t.stats.repair, color: 'var(--status-repair)', spark: [4,5,4,5,4,4,4] },
    { key: 'QUALITY_CHECK', value: counts.QUALITY_CHECK, label: t.stats.quality, color: 'var(--status-quality)', spark: [1,2,1,2,2,2,2] },
    { key: 'READY_FOR_RETURN', value: counts.READY_FOR_RETURN, label: t.stats.ready, color: 'var(--status-ready)', spark: [2,2,3,3,3,3,3] },
    { key: 'RETURNED_TO_SHOP', value: counts.RETURNED_TO_SHOP + counts.DELIVERED, label: t.stats.delivered, color: 'var(--status-delivered)', spark: [1,1,2,2,2,2,2] },
  ];

  const received = orders.filter(o => o.status === 'RECEIVED');
  const awaitingApproval = orders.filter(o => o.status === 'WAITING_APPROVAL');
  const ready = orders.filter(o => o.status === 'READY_FOR_RETURN');

  const dateStr = new Date().toLocaleDateString(lang === 'ar' ? 'ar' : 'en', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">{t.sidebar.dashboard}</h1>
          <div className="page-sub">{dateStr} · {orders.length} {lang === 'ar' ? 'طلبًا نشطًا' : 'active orders'}</div>
        </div>
        <div className="page-actions">
          <button className="btn btn-sm" onClick={reload}><Icon.Refresh size={13}/> {lang === 'ar' ? 'تحديث' : 'Refresh'}</button>
          <button className="btn btn-sm" onClick={() => exportOrdersCsv(orders, lang)}><Icon.Download size={13}/> {t.actions.export}</button>
        </div>
      </div>

      <div className="dash">
        <div className="grid-stats">
          {statCards.map(c => (
            <div key={c.key} className="stat-card card" onClick={() => onOpenOrders(c.key)}>
              <div className="stat-label">
                <span className="dot" style={{ width: 6, height: 6, borderRadius: 50, background: c.color }}/>
                {c.label}
              </div>
              <div className="stat-value" style={{ color: c.color }}>{c.value}</div>
              <Sparkline data={c.spark} color={c.color}/>
            </div>
          ))}
        </div>

        <div className="grid-two">
          <ActionPanel title={lang === 'ar' ? 'تنتظر التقييم' : 'Awaiting intake review'}
                       icon={<Icon.Inbox/>} count={received.length} color="var(--status-received)"
                       orders={received.slice(0, 4)} lang={lang} onOrder={onOpenOrder}
                       empty={lang === 'ar' ? 'لا جديد' : 'Nothing new'}/>
          <ActionPanel title={lang === 'ar' ? 'بانتظار موافقة العميل' : 'Awaiting customer approval'}
                       icon={<Icon.Clock/>} count={awaitingApproval.length} color="var(--status-waiting)"
                       orders={awaitingApproval.slice(0, 4)} lang={lang} onOrder={onOpenOrder}
                       empty={lang === 'ar' ? 'لا طلبات معلّقة' : 'None pending'}/>
        </div>

        <ActionPanel title={lang === 'ar' ? 'جاهزة للإرجاع للفروع' : 'Ready to return to branches'}
                     icon={<Icon.Check/>} count={ready.length} color="var(--status-ready)"
                     orders={ready.slice(0, 4)} lang={lang} onOrder={onOpenOrder}
                     empty={lang === 'ar' ? 'لا يوجد جاهز' : 'Nothing ready'}/>
      </div>
    </div>
  );
}

function ActionPanel({ title, icon, count, color, orders, lang, onOrder, empty }) {
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  return (
    <div className="card" style={{ marginTop: 20 }}>
      <div className="sec-head">
        <span className="sec-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ color }}>{icon}</span>
          {title}
          <span style={{ padding: '1px 7px', borderRadius: 99, background: 'var(--bg-soft)', color: 'var(--text-muted)', fontSize: 11 }}>{count}</span>
        </span>
      </div>
      {orders.length === 0 ? (
        <div style={{ padding: 28, textAlign: 'center', fontSize: 12.5, color: 'var(--text-faint)' }}>{empty}</div>
      ) : (
        <div>
          {orders.map(o => {
            const cust = customerPresent(o);
            const piece = piecePresent(o);
            const branch = branchPresent(o);
            const tech = techPresent(o);
            return (
              <div key={o.id} className="mini-row" onClick={() => onOrder(o)}>
                <PriorityDot priority={o.priority}/>
                <span className="stamp">{o.orderNumber}</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: 1 }}>
                  <Avatar name={cust.en} size={18}/>
                  <span className="name">{lang === 'ar' ? cust.ar : cust.en}</span>
                </div>
                <span className="meta">{lang === 'ar' ? piece.ar : piece.en}</span>
                <span className="meta" style={{ color: 'var(--text-faint)' }}>{lang === 'ar' ? branch.ar : branch.en}</span>
                <StatusPill status={o.status} dir={dir}/>
                <span className="mono text-xs text-mute">{formatDate(o.etaAt, dir)}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

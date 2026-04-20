import { Fragment, useEffect, useState } from 'react';
import { I18N } from './data.js';
import { Icon } from './icons.jsx';
import { Kbd, Popover } from './primitives.jsx';
import { api } from './api.js';

export function Topbar({ page, lang, setLang, onOpenPalette, onNewOrder }) {
  const t = I18N[lang];
  const crumb = t.crumbs[page] || '';
  const parts = crumb.split(' · ');
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifs, setNotifs] = useState([]);
  const [notifErr, setNotifErr] = useState(null);

  useEffect(() => {
    if (!notifOpen) return;
    let alive = true;
    setNotifErr(null);
    api.recentMessages(15)
      .then(r => { if (alive) setNotifs(r.items || []); })
      .catch(e => { if (alive) setNotifErr(e.message); });
    return () => { alive = false; };
  }, [notifOpen]);

  const unread = notifs.filter(m => m.status === 'FAILED').length;

  return (
    <div className="topbar">
      <div className="topbar-crumbs">
        <span>{t.brand}</span>
        <span className="sep">/</span>
        {parts.map((p, i) => (
          <Fragment key={i}>
            {i > 0 && <span className="sep">/</span>}
            <span className={i === parts.length - 1 ? 'current' : ''}>{p}</span>
          </Fragment>
        ))}
      </div>

      <div className="topbar-search" onClick={onOpenPalette}>
        <Icon.Search size={14} />
        <span>{t.search}</span>
        <span className="hint"><Kbd>⌘</Kbd><Kbd>K</Kbd></span>
      </div>

      <div className="topbar-actions">
        <button className="btn btn-sm" onClick={() => setLang(lang === 'en' ? 'ar' : 'en')} title="Language">
          <Icon.Globe size={13}/>
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}>{lang === 'en' ? 'AR' : 'EN'}</span>
        </button>
        <div style={{ position: 'relative' }}>
          <button className="btn btn-icon btn-sm" title="Notifications" onClick={() => setNotifOpen(v => !v)}>
            <Icon.Bell size={14}/>
            {unread > 0 && (
              <span style={{
                position: 'absolute', top: 2, right: 2,
                background: 'var(--danger)', color: '#fff', fontSize: 9,
                borderRadius: 8, padding: '0 4px', lineHeight: '12px',
                minWidth: 12, textAlign: 'center',
              }}>{unread}</span>
            )}
          </button>
          {notifOpen && (
            <Popover onClose={() => setNotifOpen(false)} width={340}>
              <div style={{ padding: '6px 10px', fontWeight: 600, fontSize: 12.5, borderBottom: '1px solid var(--border)' }}>
                {lang === 'ar' ? 'آخر الرسائل' : 'Recent WhatsApp'}
              </div>
              <div style={{ maxHeight: 360, overflow: 'auto' }}>
                {notifErr && <div style={{ padding: 12, fontSize: 12, color: 'var(--text-muted)' }}>{notifErr}</div>}
                {!notifErr && notifs.length === 0 && (
                  <div style={{ padding: 14, fontSize: 12, color: 'var(--text-muted)' }}>
                    {lang === 'ar' ? 'لا توجد رسائل' : 'No messages yet'}
                  </div>
                )}
                {notifs.map(m => (
                  <div key={m.id} style={{ padding: '8px 10px', borderBottom: '1px solid var(--border)', fontSize: 12 }}>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 2 }}>
                      <span className="stamp mono">{m.order?.orderNumber || ''}</span>
                      <span className="mono text-xs text-mute">{m.trigger}</span>
                      <span className="mono text-xs" style={{ marginLeft: 'auto',
                        color: m.status === 'SENT' ? 'var(--status-ready)' : m.status === 'FAILED' ? 'var(--danger)' : 'var(--text-muted)' }}>
                        {m.status.toLowerCase()}
                      </span>
                    </div>
                    <div style={{ color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {m.message.split('\n')[0]}
                    </div>
                  </div>
                ))}
              </div>
            </Popover>
          )}
        </div>
        <button className="btn btn-sm btn-primary" onClick={onNewOrder}>
          <Icon.Plus size={13}/> {t.actions.newOrder}
          <Kbd>N</Kbd>
        </button>
      </div>
    </div>
  );
}

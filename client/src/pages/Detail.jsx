import { useEffect, useState } from 'react';
import {
  I18N, STATUS_ORDER, formatDate, formatMoney, relTime,
  customerPresent, piecePresent, branchPresent, techPresent,
  nextStatusForRole,
} from '../data.js';
import { Icon } from '../icons.jsx';
import { Avatar, Kbd, RowMenu, StatusPill } from '../primitives.jsx';
import { api, ApiError, assetUrl } from '../api.js';
import { useAuth } from '../auth.jsx';
import { openWaMe } from '../share.js';

export function OrderDetail({ order, onClose, lang, onUpdate, onOpenLabel, onDeleted }) {
  const t = I18N[lang];
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const { user } = useAuth();
  const [technicians, setTechnicians] = useState([]);
  const [editingNote, setEditingNote] = useState(false);
  const [note, setNote] = useState(order.workshopNotes || '');
  const [editingTech, setEditingTech] = useState(false);
  const [techId, setTechId] = useState(order.technicianId || '');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);

  const [showDiagnosis, setShowDiagnosis] = useState(false);
  const [showRepair, setShowRepair] = useState(false);
  const [showPhotos, setShowPhotos] = useState(false);
  const [showMessage, setShowMessage] = useState(false);
  const [messages, setMessages] = useState([]);
  const [messagesTick, setMessagesTick] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    setNote(order.workshopNotes || '');
    setTechId(order.technicianId || '');
  }, [order.id, order.workshopNotes, order.technicianId]);

  useEffect(() => {
    api.technicians().then(setTechnicians).catch(() => {});
  }, []);

  useEffect(() => {
    let alive = true;
    api.listMessages(order.id)
      .then(r => { if (alive) setMessages(r.items || []); })
      .catch(() => {});
    return () => { alive = false; };
  }, [order.id, messagesTick]);

  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape' && !editingNote && !editingTech && !showDiagnosis && !showRepair && !showPhotos) onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, editingNote, editingTech, showDiagnosis, showRepair, showPhotos]);

  const status = order.status;
  // Pick the next status only if the current user's role is allowed to set it
  // (see Docs/PERMISSION_AND_WORKFLOW_GUARDS.md). Returning null hides the
  // advance button — the backend would 403 the PATCH anyway.
  const nextStatus = nextStatusForRole(status, user?.role);
  const cust = customerPresent(order);
  const piece = piecePresent(order);
  const branch = branchPresent(order);
  const tech = techPresent(order);
  const services = order.services || [];
  const totalCost = services.reduce((s, x) => s + (x.price || 0), 0);

  async function commitStatus(nextStatus) {
    setErr(null); setBusy(true);
    try {
      const updated = await api.setStatus(order.id, nextStatus);
      onUpdate(updated);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : String(e));
    } finally { setBusy(false); }
  }

  async function commitNote() {
    setEditingNote(false);
    if ((order.workshopNotes || '') === note) return;
    try {
      const updated = await api.updateOrder(order.id, { workshopNotes: note });
      onUpdate(updated);
    } catch (e) { setErr(e instanceof ApiError ? e.message : String(e)); }
  }

  async function commitTechnician(id) {
    setEditingTech(false);
    if ((order.technicianId || '') === id) return;
    try {
      const updated = await api.updateOrder(order.id, { technicianId: id || null });
      setTechId(id);
      onUpdate(updated);
    } catch (e) { setErr(e instanceof ApiError ? e.message : String(e)); }
  }

  async function sendWhatsappDirect() {
    setMenuOpen(false);
    try {
      // Use the server's canonical render for the current status so the wa.me
      // prefill matches what the backend would have sent on a status push.
      const preview = await api.previewMessage(order.id);
      if (!preview.phone) {
        setErr(lang === 'ar' ? 'رقم العميل غير متاح' : 'Customer phone is missing');
        return;
      }
      openWaMe(preview.phone, preview.message);
    } catch (e) { setErr(e instanceof ApiError ? e.message : String(e)); }
  }

  async function deleteOrder() {
    setMenuOpen(false);
    const ok = window.confirm(
      lang === 'ar'
        ? `حذف الطلب ${order.orderNumber}؟ لا يمكن التراجع.`
        : `Delete order ${order.orderNumber}? This cannot be undone.`,
    );
    if (!ok) return;
    try {
      await api.deleteOrder(order.id);
      onDeleted?.(order.id);
    } catch (e) { setErr(e instanceof ApiError ? e.message : String(e)); }
  }

  return (
    <>
      <div className="drawer-backdrop" onClick={onClose}/>
      <div className="drawer">
        <div className="drawer-head">
          <button className="btn btn-ghost btn-icon btn-sm" onClick={onClose}><Icon.X size={14}/></button>
          <span className="stamp" style={{ fontSize: 12 }}>{order.orderNumber}</span>
          <StatusPill status={status} dir={dir}/>
          {order.priority === 'RUSH' && (
            <span className="pill" style={{ color: 'var(--danger)', borderColor: 'color-mix(in oklch, var(--danger) 30%, var(--border))', background: 'color-mix(in oklch, var(--danger) 8%, white)' }}>
              <Icon.Bolt size={10}/> {lang === 'ar' ? 'عاجل' : 'Rush'}
            </span>
          )}
          <div style={{ flex: 1 }}/>
          {nextStatus && (
            <button className="btn btn-sm btn-primary" disabled={busy} onClick={() => commitStatus(nextStatus)}>
              <Icon.Check size={12}/> {I18N[lang].status[nextStatus]} <Kbd>S</Kbd>
            </button>
          )}
          <button className="btn btn-sm" onClick={() => onOpenLabel?.(order.id)}>
            <Icon.Printer size={12}/> {t.actions.printLabel}
          </button>
          <div style={{ position: 'relative' }}>
            <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setMenuOpen(v => !v)}>
              <Icon.Ellipsis size={14}/>
            </button>
            {menuOpen && (
              <RowMenu lang={lang} user={user}
                       onClose={() => setMenuOpen(false)}
                       onPrintLabel={() => { setMenuOpen(false); onOpenLabel?.(order.id); }}
                       onSendMessage={() => { setMenuOpen(false); setShowMessage(true); }}
                       onSendWhatsApp={sendWhatsappDirect}
                       onDelete={deleteOrder}/>
            )}
          </div>
        </div>

        <div className="drawer-body">
          {err && (
            <div style={{ margin: '0 0 14px', padding: 10, background: 'color-mix(in oklch, var(--danger) 10%, white)', border: '1px solid color-mix(in oklch, var(--danger) 35%, var(--border))', borderRadius: 6, color: 'var(--danger)', fontSize: 12.5 }}>
              <Icon.Warn size={12}/> &nbsp;{err}
            </div>
          )}

          <div className="detail-section">
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 6 }}>
              <Avatar name={cust.en} size={36}/>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600, fontSize: 15 }}>{lang === 'ar' ? cust.ar : cust.en}</div>
                <div className="mono" style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                  {cust.phone && <>+{cust.phone.slice(0,3)} {cust.phone.slice(3,5)} {cust.phone.slice(5,8)} {cust.phone.slice(8)}</>}
                </div>
              </div>
              <button className="btn btn-sm" onClick={() => setShowMessage(true)}>
                <Icon.Phone size={12}/> WhatsApp
              </button>
            </div>
          </div>

          <div className="detail-section">
            <div className="detail-section-label">{lang === 'ar' ? 'البيانات' : 'Properties'}</div>
            <div className="kv-grid">
              <div className="kv-key">{t.detail.piece}</div>
              <div className="kv-val">
                <Icon.Diamond size={12} stroke="var(--text-muted)"/> &nbsp;{lang === 'ar' ? piece.ar : piece.en}
                {order.items?.[0]?.quantity > 1 && <span className="mono text-mute text-xs">&nbsp;×{order.items[0].quantity}</span>}
              </div>

              <div className="kv-key">{t.detail.branch}</div>
              <div className="kv-val">{lang === 'ar' ? branch.ar : branch.en}</div>

              <div className="kv-key">{t.detail.technician}</div>
              <div className="kv-val">
                {!editingTech ? (
                  <div className="inline-edit" onClick={() => setEditingTech(true)} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {tech ? <><Avatar name={tech.en} size={18}/> <span>{lang === 'ar' ? tech.ar : tech.en}</span><span className="text-mute text-xs">· {tech.skill}</span></>
                      : <span className="text-mute">{t.table.unassigned}</span>}
                  </div>
                ) : (
                  <select className="select" style={{ height: 26, fontSize: 12.5 }} autoFocus value={techId}
                          onBlur={() => commitTechnician(techId)}
                          onChange={e => { setTechId(e.target.value); commitTechnician(e.target.value); }}>
                    <option value="">{t.table.unassigned}</option>
                    {technicians.map(x => <option key={x.id} value={x.id}>{(lang === 'ar' ? x.nameAr : x.nameEn)} — {x.skill}</option>)}
                  </select>
                )}
              </div>

              <div className="kv-key">{t.detail.intakeAt}</div>
              <div className="kv-val mono text-sm">{new Date(order.createdAt).toLocaleString(lang === 'ar' ? 'ar' : 'en', { dateStyle: 'medium', timeStyle: 'short' })}</div>

              {order.etaAt && <>
                <div className="kv-key">{t.detail.eta}</div>
                <div className="kv-val mono text-sm">{formatDate(order.etaAt, dir)} <span className="text-mute">· {relTime(order.etaAt, dir)}</span></div>
              </>}

              {order.declaredValue != null && <>
                <div className="kv-key">{t.detail.value}</div>
                <div className="kv-val mono">{formatMoney(order.declaredValue, dir)}</div>
              </>}
            </div>
          </div>

          {order.intakeNotes && (
            <div className="detail-section">
              <div className="detail-section-label">{t.detail.notes}</div>
              <div style={{ padding: 10, background: 'var(--bg-soft)', border: '1px solid var(--border)', borderRadius: 6, fontSize: 12.5 }}>
                {order.intakeNotes}
              </div>
            </div>
          )}

          <div className="detail-section">
            <div className="detail-section-label">{t.detail.workshopNotes}</div>
            {!editingNote ? (
              <div className="inline-edit" style={{ padding: 10, background: 'var(--bg-soft)', border: '1px solid var(--border)', borderRadius: 6, fontSize: 12.5, minHeight: 60 }}
                   onClick={() => setEditingNote(true)}>
                {note || <span className="text-mute">—</span>} <span className="text-mute text-xs">· {lang === 'ar' ? 'انقر للتعديل' : 'click to edit'}</span>
              </div>
            ) : (
              <textarea autoFocus className="textarea" rows={3} value={note} onChange={e => setNote(e.target.value)} onBlur={commitNote}/>
            )}
          </div>

          {services.length > 0 && (
            <div className="detail-section">
              <div className="detail-section-label">{t.detail.services}</div>
              <div className="card" style={{ overflow: 'hidden' }}>
                {services.map((s, i) => (
                  <div key={s.id || i} style={{ display: 'flex', alignItems: 'center', padding: '8px 12px', borderBottom: i < services.length - 1 ? '1px solid var(--border)' : 'none', fontSize: 12.5 }}>
                    <span>{lang === 'ar' ? (s.nameAr || s.nameEn) : s.nameEn}</span>
                    <span className="mono text-mute" style={{ marginLeft: 'auto' }}>{formatMoney(s.price, dir)}</span>
                  </div>
                ))}
                <div style={{ display: 'flex', padding: '8px 12px', borderTop: '1px solid var(--border)', background: 'var(--bg-soft)', fontSize: 12.5, fontWeight: 600 }}>
                  <span>{lang === 'ar' ? 'الإجمالي' : 'Total'}</span>
                  <span className="mono" style={{ marginLeft: 'auto' }}>{formatMoney(totalCost, dir)}</span>
                </div>
              </div>
            </div>
          )}

          <ReportsSection order={order} lang={lang} user={user} onUpdate={onUpdate}
            showDiagnosis={showDiagnosis} setShowDiagnosis={setShowDiagnosis}
            showRepair={showRepair} setShowRepair={setShowRepair}
            showPhotos={showPhotos} setShowPhotos={setShowPhotos}/>

          <MessagesSection lang={lang} messages={messages}
            onCompose={() => setShowMessage(true)}/>

          <div className="detail-section">
            <div className="detail-section-label">{t.detail.history}</div>
            <div className="timeline">
              {(order.history || []).map((h, i, arr) => (
                <div key={h.id || i} className="tl-item">
                  <span className={`tl-dot ${i === arr.length - 1 ? 'current' : 'done'}`}/>
                  <div className="tl-title">{I18N[lang].status[h.status]}</div>
                  <div className="tl-meta mono">
                    {new Date(h.updatedAt).toLocaleString(lang === 'ar' ? 'ar' : 'en', { dateStyle: 'short', timeStyle: 'short' })}
                    {h.updatedBy?.name && ` · ${h.updatedBy.name}`}
                  </div>
                </div>
              ))}
              {STATUS_ORDER.slice(STATUS_ORDER.indexOf(status) + 1, STATUS_ORDER.indexOf(status) + 3).map((s, i) => (
                <div key={'f'+i} className="tl-item" style={{ opacity: 0.4 }}>
                  <span className="tl-dot"/>
                  <div className="tl-title">{I18N[lang].status[s]}</div>
                  <div className="tl-meta">{lang === 'ar' ? 'متوقعة' : 'upcoming'}</div>
                </div>
              ))}
            </div>
          </div>

          <div style={{ fontSize: 11, color: 'var(--text-faint)', marginTop: 20, display: 'flex', gap: 12 }}>
            <span><Kbd>esc</Kbd> {lang === 'ar' ? 'إغلاق' : 'close'}</span>
            <span><Kbd>S</Kbd> {lang === 'ar' ? 'تقدّم الحالة' : 'advance status'}</span>
            <span><Kbd>E</Kbd> {lang === 'ar' ? 'تعديل' : 'edit note'}</span>
            <span><Kbd>P</Kbd> {lang === 'ar' ? 'طباعة' : 'print'}</span>
          </div>
        </div>
      </div>
      {showDiagnosis && <DiagnosisModal order={order} lang={lang} onClose={() => setShowDiagnosis(false)} onUpdate={onUpdate}/>}
      {showRepair && <RepairModal order={order} lang={lang} onClose={() => setShowRepair(false)} onUpdate={onUpdate}/>}
      {showPhotos && <PhotosModal order={order} lang={lang} onClose={() => setShowPhotos(false)} onUpdate={onUpdate}/>}
      {showMessage && <MessageModal order={order} lang={lang}
        onClose={() => setShowMessage(false)}
        onSent={() => { setShowMessage(false); setMessagesTick(x => x + 1); }}/>}
    </>
  );
}

function MessagesSection({ lang, messages, onCompose }) {
  const ar = lang === 'ar';
  const pill = (status) => {
    const map = {
      SENT:    { bg: 'var(--status-ready-soft, #d1fae5)', fg: 'var(--status-ready, #059669)', label: ar ? 'مُرسل' : 'sent' },
      PENDING: { bg: 'var(--bg-soft)',                    fg: 'var(--text-muted)',          label: ar ? 'قيد الإرسال' : 'pending' },
      FAILED:  { bg: 'var(--danger-soft)',                fg: 'var(--danger)',              label: ar ? 'فشل' : 'failed' },
    };
    const s = map[status] || map.PENDING;
    return <span className="pill" style={{ background: s.bg, color: s.fg, borderColor: 'transparent' }}>{s.label}</span>;
  };
  return (
    <div className="detail-section">
      <div className="detail-section-label" style={{ display: 'flex', alignItems: 'center' }}>
        <span>{ar ? 'رسائل واتساب' : 'WhatsApp messages'}</span>
        <button className="btn btn-sm" style={{ marginLeft: 'auto' }} onClick={onCompose}>
          <Icon.Phone size={12}/> {ar ? 'إرسال رسالة' : 'Send message'}
        </button>
      </div>
      {messages.length === 0 ? (
        <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
          {ar ? 'لم تُرسل أي رسائل بعد.' : 'No messages sent yet.'}
        </div>
      ) : (
        <div className="card" style={{ overflow: 'hidden' }}>
          {messages.slice(0, 10).map((m, i) => (
            <div key={m.id} style={{
              padding: '10px 12px', fontSize: 12.5,
              borderBottom: i < Math.min(messages.length, 10) - 1 ? '1px solid var(--border)' : 'none',
            }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4 }}>
                {pill(m.status)}
                <span className="mono text-xs text-mute">{m.trigger}</span>
                <span className="mono text-xs text-mute" style={{ marginLeft: 'auto' }}>
                  {new Date(m.createdAt).toLocaleString(ar ? 'ar' : 'en', { dateStyle: 'short', timeStyle: 'short' })}
                </span>
              </div>
              <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 4 }}>{m.phone}</div>
              <div style={{ whiteSpace: 'pre-wrap', color: 'var(--text)' }}>{m.message}</div>
              {m.status === 'FAILED' && m.providerResponse && (
                <div style={{ fontSize: 11, color: 'var(--danger)', marginTop: 4 }}>{m.providerResponse}</div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function MessageModal({ order, lang, onClose, onSent }) {
  const ar = lang === 'ar';
  const cust = customerPresent(order);
  const defaultLink = `${location.origin}/track/${order.orderNumber}`;
  const [message, setMessage] = useState(
    ar
      ? `مرحبًا ${cust.ar || cust.en}،\nلدينا تحديث بشأن طلبك ${order.orderNumber}.\nتتبع:\n${defaultLink}`
      : `Hello ${cust.en},\nUpdate on your order ${order.orderNumber}.\nTrack:\n${defaultLink}`,
  );
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      await api.sendMessage(order.id, message);
      onSent?.();
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }

  return (
    <ModalShell title={ar ? 'إرسال رسالة واتساب' : 'Send WhatsApp message'} onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <Field label={ar ? 'المستلم' : 'To'}>
          <input className="input mono" value={cust.phone || ''} readOnly/>
        </Field>
        <Field label={ar ? 'الرسالة' : 'Message'}>
          <textarea className="textarea" rows={6} value={message}
                    onChange={e => setMessage(e.target.value)} required/>
        </Field>
        {err && <div style={{ color: 'var(--danger)', fontSize: 12 }}>{err}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn btn-sm" onClick={onClose}>{ar ? 'إلغاء' : 'Cancel'}</button>
          <button type="submit" className="btn btn-sm btn-primary" disabled={busy || !message.trim()}>
            {ar ? 'إرسال' : 'Send'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

// ── Diagnosis / Repair / Photos sub-panels ────────────────────────────────

function ReportsSection({ order, lang, user, onUpdate, showDiagnosis, setShowDiagnosis, showRepair, setShowRepair, showPhotos, setShowPhotos }) {
  const isWorkshop = user?.role === 'WORKSHOP' || user?.role === 'ADMIN';
  const photos = order.photos || [];
  return (
    <>
      <div className="detail-section">
        <div className="detail-section-label">{lang === 'ar' ? 'تقرير الفحص' : 'Diagnosis report'}</div>
        {order.diagnosis ? (
          <div className="card" style={{ padding: 12, fontSize: 12.5 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, rowGap: 6 }}>
              <div><b>{lang === 'ar' ? 'المشكلة' : 'Problem'}:</b> {order.diagnosis.problem}</div>
              <div><b>{lang === 'ar' ? 'الحل' : 'Solution'}:</b> {order.diagnosis.solution}</div>
              {order.diagnosis.materialsRequired && <div><b>{lang === 'ar' ? 'المواد' : 'Materials'}:</b> {order.diagnosis.materialsRequired}</div>}
              <div><b>{lang === 'ar' ? 'التكلفة' : 'Est. cost'}:</b> {formatMoney(order.diagnosis.estimatedCost, lang === 'ar' ? 'rtl' : 'ltr')}</div>
              <div><b>{lang === 'ar' ? 'الوقت' : 'Est. time'}:</b> {order.diagnosis.estimatedTimeHours} h</div>
            </div>
          </div>
        ) : (
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
            {lang === 'ar' ? 'لا يوجد تقرير فحص بعد.' : 'No diagnosis filed yet.'}
          </div>
        )}
        {isWorkshop && (() => {
          const needsCost = !order.diagnosis && ['RECEIVED', 'INSPECTION'].includes(order.status);
          const cls  = needsCost ? 'btn btn-primary' : 'btn btn-sm';
          const label = order.diagnosis
            ? (lang === 'ar' ? 'تحديث الفحص' : 'Update diagnosis')
            : needsCost
              ? (lang === 'ar' ? 'أضف التكلفة وأرسل للعميل' : 'Add cost & send for approval')
              : (lang === 'ar' ? 'أضف فحصًا' : 'File diagnosis');
          return (
            <button className={cls} style={{ marginTop: 8 }} onClick={() => setShowDiagnosis(true)}>
              <Icon.Sparkle size={needsCost ? 13 : 12}/> {label}
            </button>
          );
        })()}
      </div>

      <div className="detail-section">
        <div className="detail-section-label">{lang === 'ar' ? 'تقرير الإصلاح' : 'Repair report'}</div>
        {order.repair ? (
          <div className="card" style={{ padding: 12, fontSize: 12.5 }}>
            <div><b>{lang === 'ar' ? 'ما تم' : 'Work done'}:</b> {order.repair.workDone}</div>
            {order.repair.materialsAdded && <div><b>{lang === 'ar' ? 'المواد المُضافة' : 'Materials added'}:</b> {order.repair.materialsAdded}</div>}
            {order.repair.finalWeight != null && <div><b>{lang === 'ar' ? 'الوزن النهائي' : 'Final weight'}:</b> {order.repair.finalWeight}g</div>}
            {order.repair.notes && <div><b>{lang === 'ar' ? 'ملاحظات' : 'Notes'}:</b> {order.repair.notes}</div>}
            <div style={{ color: 'var(--text-muted)', marginTop: 4 }}>
              {new Date(order.repair.completedAt).toLocaleString()}
            </div>
          </div>
        ) : (
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
            {lang === 'ar' ? 'لم يُرفع تقرير إصلاح بعد.' : 'No repair report filed yet.'}
          </div>
        )}
        {isWorkshop && order.status === 'IN_REPAIR' && !order.repair && (
          <button className="btn btn-sm" style={{ marginTop: 8 }} onClick={() => setShowRepair(true)}>
            <Icon.Check size={12}/> {lang === 'ar' ? 'إنهاء الإصلاح' : 'File repair report'}
          </button>
        )}
      </div>

      <div className="detail-section">
        <div className="detail-section-label">{lang === 'ar' ? 'الصور' : 'Photos'}</div>
        {photos.length === 0 ? (
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{lang === 'ar' ? 'لا توجد صور.' : 'No photos.'}</div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
            {photos.map(p => (
              <a key={p.id} href={assetUrl(p.url)} target="_blank" rel="noreferrer" style={{ aspectRatio: '1/1', overflow: 'hidden', borderRadius: 6, border: '1px solid var(--border)' }}>
                <img src={assetUrl(p.url)} alt={p.type} style={{ width: '100%', height: '100%', objectFit: 'cover' }}/>
              </a>
            ))}
          </div>
        )}
        <button className="btn btn-sm" style={{ marginTop: 8 }} onClick={() => setShowPhotos(true)}>
          <Icon.Camera size={12}/> {lang === 'ar' ? 'رفع صورة' : 'Upload photo'}
        </button>
      </div>
    </>
  );
}

function DiagnosisModal({ order, lang, onClose, onUpdate }) {
  const initial = order.diagnosis || {};
  const [form, setForm] = useState({
    problem: initial.problem || '',
    solution: initial.solution || '',
    materialsRequired: initial.materialsRequired || '',
    estimatedCost: initial.estimatedCost || 0,
    estimatedTimeHours: initial.estimatedTimeHours || 4,
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  async function submit(e) {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      if (order.diagnosis) await api.updateDiagnosis(order.id, form);
      else                 await api.createDiagnosis({ orderId: order.id, ...form });
      const fresh = await api.getOrder(order.id);
      onUpdate(fresh);
      onClose();
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }

  return (
    <ModalShell title={lang === 'ar' ? 'تقرير الفحص' : 'Diagnosis report'} onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <Field label={lang === 'ar' ? 'المشكلة' : 'Problem'}><textarea className="textarea" rows={2} value={form.problem} onChange={e => setForm({ ...form, problem: e.target.value })} required/></Field>
        <Field label={lang === 'ar' ? 'الحل المقترح' : 'Proposed solution'}><textarea className="textarea" rows={2} value={form.solution} onChange={e => setForm({ ...form, solution: e.target.value })} required/></Field>
        <Field label={lang === 'ar' ? 'المواد المطلوبة' : 'Materials required'}><input className="input" value={form.materialsRequired} onChange={e => setForm({ ...form, materialsRequired: e.target.value })}/></Field>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <Field label={lang === 'ar' ? 'التكلفة المقدّرة (ر.س)' : 'Estimated cost (SAR)'}>
            <input className="input mono" type="number" min="0" step="0.01" value={form.estimatedCost} onChange={e => setForm({ ...form, estimatedCost: +e.target.value })} required/>
          </Field>
          <Field label={lang === 'ar' ? 'الوقت المقدّر (ساعة)' : 'Estimated time (hours)'}>
            <input className="input mono" type="number" min="1" value={form.estimatedTimeHours} onChange={e => setForm({ ...form, estimatedTimeHours: +e.target.value })} required/>
          </Field>
        </div>
        {err && <div style={{ color: 'var(--danger)', fontSize: 12 }}>{err}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn btn-sm" onClick={onClose}>{lang === 'ar' ? 'إلغاء' : 'Cancel'}</button>
          <button type="submit" className="btn btn-sm btn-primary" disabled={busy}>{lang === 'ar' ? 'حفظ' : 'Save'}</button>
        </div>
      </form>
    </ModalShell>
  );
}

function RepairModal({ order, lang, onClose, onUpdate }) {
  const [form, setForm] = useState({
    workDone: '', materialsAdded: '', finalWeight: '', notes: '',
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  async function submit(e) {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      await api.createRepair({
        orderId: order.id,
        workDone: form.workDone,
        materialsAdded: form.materialsAdded || undefined,
        finalWeight: form.finalWeight ? parseFloat(form.finalWeight) : undefined,
        notes: form.notes || undefined,
      });
      const fresh = await api.getOrder(order.id);
      onUpdate(fresh);
      onClose();
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }

  return (
    <ModalShell title={lang === 'ar' ? 'تقرير الإصلاح' : 'Repair report'} onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <Field label={lang === 'ar' ? 'ما تم من أعمال' : 'Work done'}><textarea className="textarea" rows={3} required value={form.workDone} onChange={e => setForm({ ...form, workDone: e.target.value })}/></Field>
        <Field label={lang === 'ar' ? 'المواد المُضافة' : 'Materials added'}><input className="input" value={form.materialsAdded} onChange={e => setForm({ ...form, materialsAdded: e.target.value })}/></Field>
        <Field label={lang === 'ar' ? 'الوزن النهائي (غ)' : 'Final weight (g)'}>
          <input className="input mono" type="number" min="0" step="0.01" value={form.finalWeight} onChange={e => setForm({ ...form, finalWeight: e.target.value })}/>
        </Field>
        <Field label={lang === 'ar' ? 'ملاحظات' : 'Notes'}><textarea className="textarea" rows={2} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })}/></Field>
        {err && <div style={{ color: 'var(--danger)', fontSize: 12 }}>{err}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn btn-sm" onClick={onClose}>{lang === 'ar' ? 'إلغاء' : 'Cancel'}</button>
          <button type="submit" className="btn btn-sm btn-primary" disabled={busy}>{lang === 'ar' ? 'إرسال إلى الجودة' : 'Submit to QC'}</button>
        </div>
      </form>
    </ModalShell>
  );
}

function PhotosModal({ order, lang, onClose, onUpdate }) {
  const [type, setType] = useState('BEFORE_FRONT');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  async function submit(e) {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      if (!file) throw new Error('Pick a file first');
      await api.uploadPhoto(order.id, type, file);
      const fresh = await api.getOrder(order.id);
      onUpdate(fresh);
      onClose();
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }

  return (
    <ModalShell title={lang === 'ar' ? 'رفع صورة' : 'Upload photo'} onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <Field label={lang === 'ar' ? 'النوع' : 'Type'}>
          <select className="select" value={type} onChange={e => setType(e.target.value)}>
            <option value="BEFORE_FRONT">{lang === 'ar' ? 'قبل — أمامية' : 'Before — front'}</option>
            <option value="BEFORE_BACK">{lang === 'ar' ? 'قبل — خلفية' : 'Before — back'}</option>
            <option value="BEFORE_DAMAGE">{lang === 'ar' ? 'قبل — تلف' : 'Before — damage'}</option>
            <option value="AFTER_FINAL">{lang === 'ar' ? 'بعد — نهائية' : 'After — final'}</option>
          </select>
        </Field>
        <Field label={lang === 'ar' ? 'الملف' : 'File'}>
          <input type="file" accept="image/*" onChange={e => setFile(e.target.files?.[0] || null)} required/>
        </Field>
        {err && <div style={{ color: 'var(--danger)', fontSize: 12 }}>{err}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn btn-sm" onClick={onClose}>{lang === 'ar' ? 'إلغاء' : 'Cancel'}</button>
          <button type="submit" className="btn btn-sm btn-primary" disabled={busy}>{lang === 'ar' ? 'رفع' : 'Upload'}</button>
        </div>
      </form>
    </ModalShell>
  );
}

function Field({ label, children }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span className="field-label">{label}</span>
      {children}
    </label>
  );
}

function ModalShell({ title, onClose, children }) {
  return (
    <>
      {/* Sit above the order detail drawer (z-index 90 in styles.css) so
          modals opened from inside the drawer aren't hidden behind it. */}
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

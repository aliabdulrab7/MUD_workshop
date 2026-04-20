// Admin-only branches page. Mirrors Docs/MULTI_BRANCH_SYSTEM.md §6:
//  - admins can create/edit/deactivate SHOP branches
//  - the single WORKSHOP branch is shown read-only (can't be deactivated)
// Non-admins get a forbidden message — the sidebar item stays visible for
// everyone but the page itself gates on role.

import { useEffect, useState } from 'react';
import { Icon } from '../icons.jsx';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';

export function BranchesPage({ lang }) {
  const { user } = useAuth();
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(null); // row | 'new' | null

  const isAdmin = user?.role === 'ADMIN';

  async function load() {
    setLoading(true); setError(null);
    try {
      const res = await api.adminListBranches();
      setItems(res.items || []);
    } catch (e) {
      setError(e.message || 'Failed to load branches');
    } finally { setLoading(false); }
  }

  useEffect(() => { if (isAdmin) load(); else setLoading(false); }, [isAdmin]);

  if (!isAdmin) {
    return (
      <div>
        <div className="page-head">
          <div>
            <h1 className="page-title">{lang === 'ar' ? 'الفروع' : 'Branches'}</h1>
          </div>
        </div>
        <div style={{ padding: '0 24px' }}>
          <div className="card" style={{ padding: 32, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
            {lang === 'ar' ? 'هذه الصفحة متاحة للمسؤول فقط' : 'This page is admin-only.'}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div dir={dir}>
      <div className="page-head">
        <div>
          <h1 className="page-title">{lang === 'ar' ? 'الفروع' : 'Branches'}</h1>
          <div className="page-sub">
            {lang === 'ar'
              ? 'إدارة فروع المتاجر — الورشة المركزية ثابتة ولا يمكن حذفها'
              : 'Shop branches — the central workshop is fixed and cannot be removed'}
          </div>
        </div>
        <button className="btn btn-primary" onClick={() => setEditing('new')}>
          <Icon.Plus size={13}/> {lang === 'ar' ? 'فرع جديد' : 'New branch'}
        </button>
      </div>

      <div style={{ padding: '0 24px 24px' }}>
        {error && (
          <div style={{
            padding: '10px 14px', marginBottom: 12,
            background: 'var(--danger-soft)', color: 'var(--danger)',
            borderRadius: 6, fontSize: 12.5,
          }}>{error}</div>
        )}
        {loading ? (
          <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
            {lang === 'ar' ? 'جارٍ التحميل…' : 'Loading…'}
          </div>
        ) : (
          <div className="card" style={{ overflow: 'hidden' }}>
            <table className="tbl">
              <thead>
                <tr>
                  <th>{lang === 'ar' ? 'الاسم' : 'Name'}</th>
                  <th>{lang === 'ar' ? 'النوع' : 'Type'}</th>
                  <th>{lang === 'ar' ? 'الموقع' : 'Location'}</th>
                  <th>{lang === 'ar' ? 'الهاتف' : 'Phone'}</th>
                  <th>{lang === 'ar' ? 'الطلبات' : 'Orders'}</th>
                  <th>{lang === 'ar' ? 'المستخدمون' : 'Users'}</th>
                  <th>{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {items.map(b => (
                  <tr key={b.id} style={{ opacity: b.isActive ? 1 : 0.55 }}>
                    <td>
                      <div style={{ fontWeight: 500 }}>{lang === 'ar' ? b.nameAr : b.nameEn}</div>
                      <div className="mono text-xs text-mute">{b.id}</div>
                    </td>
                    <td>
                      <span className="pill" style={{
                        color: b.type === 'WORKSHOP' ? 'var(--primary)' : 'var(--text-muted)',
                        borderColor: 'var(--border)',
                      }}>{b.type}</span>
                    </td>
                    <td className="text-mute text-xs">{b.location || '—'}</td>
                    <td className="mono text-xs">{b.phone || '—'}</td>
                    <td className="mono text-xs">{b._count?.orders ?? 0}</td>
                    <td className="mono text-xs">{b._count?.users ?? 0}</td>
                    <td>
                      {b.isActive
                        ? <span className="text-xs" style={{ color: 'var(--status-ready)' }}>
                            {lang === 'ar' ? 'نشط' : 'Active'}
                          </span>
                        : <span className="text-xs text-mute">
                            {lang === 'ar' ? 'غير نشط' : 'Inactive'}
                          </span>}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button className="btn btn-sm btn-ghost" onClick={() => setEditing(b)}>
                        {lang === 'ar' ? 'تحرير' : 'Edit'}
                      </button>
                    </td>
                  </tr>
                ))}
                {items.length === 0 && (
                  <tr><td colSpan={8} style={{ padding: 32, textAlign: 'center', color: 'var(--text-muted)' }}>
                    {lang === 'ar' ? 'لا توجد فروع' : 'No branches yet'}
                  </td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editing && (
        <BranchEditor
          branch={editing === 'new' ? null : editing}
          lang={lang}
          onClose={() => setEditing(null)}
          onSaved={async () => { setEditing(null); await load(); }}
        />
      )}
    </div>
  );
}

function BranchEditor({ branch, lang, onClose, onSaved }) {
  const isNew = !branch;
  const isWorkshop = branch?.type === 'WORKSHOP';
  const [form, setForm] = useState(() => ({
    id:       branch?.id       || '',
    nameEn:   branch?.nameEn   || '',
    nameAr:   branch?.nameAr   || '',
    phone:    branch?.phone    || '',
    location: branch?.location || '',
    isActive: branch?.isActive ?? true,
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      if (isNew) {
        await api.adminCreateBranch({
          id: form.id.trim(),
          nameEn: form.nameEn.trim(),
          nameAr: form.nameAr.trim(),
          phone: form.phone.trim() || undefined,
          location: form.location.trim() || undefined,
        });
      } else {
        await api.adminUpdateBranch(branch.id, {
          nameEn: form.nameEn.trim(),
          nameAr: form.nameAr.trim(),
          phone: form.phone.trim() || undefined,
          location: form.location.trim() || undefined,
          isActive: form.isActive,
        });
      }
      await onSaved();
    } catch (e) {
      setError(e.message || 'Failed to save');
    } finally { setBusy(false); }
  }

  return (
    <div onClick={onClose} style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)',
      display: 'grid', placeItems: 'center', zIndex: 200, padding: 20,
    }}>
      <form onClick={e => e.stopPropagation()} onSubmit={submit} className="card"
            style={{ width: 440, padding: 22, maxHeight: '90vh', overflow: 'auto' }}>
        <h2 style={{ fontSize: 15, fontWeight: 600, margin: 0, marginBottom: 14 }}>
          {isNew
            ? (lang === 'ar' ? 'فرع جديد' : 'New branch')
            : (lang === 'ar' ? 'تحرير الفرع' : 'Edit branch')}
        </h2>

        {isWorkshop && (
          <div style={{
            padding: '8px 12px', marginBottom: 12,
            background: 'var(--primary-soft)', color: 'var(--primary)',
            borderRadius: 6, fontSize: 12,
          }}>
            {lang === 'ar'
              ? 'الورشة المركزية — لا يمكن تعطيلها أو حذفها'
              : 'Central workshop — cannot be deactivated.'}
          </div>
        )}

        {isNew && (
          <>
            <label className="field-label">{lang === 'ar' ? 'المعرّف' : 'ID (slug)'}</label>
            <input className="input mono" value={form.id}
                   onChange={e => setForm(f => ({ ...f, id: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') }))}
                   placeholder="riyadh-kingdom" required style={{ marginBottom: 10 }}/>
          </>
        )}

        <label className="field-label">{lang === 'ar' ? 'الاسم (إنجليزي)' : 'Name (English)'}</label>
        <input className="input" value={form.nameEn}
               onChange={e => setForm(f => ({ ...f, nameEn: e.target.value }))}
               required style={{ marginBottom: 10 }}/>

        <label className="field-label">{lang === 'ar' ? 'الاسم (عربي)' : 'Name (Arabic)'}</label>
        <input className="input" value={form.nameAr} dir="rtl"
               onChange={e => setForm(f => ({ ...f, nameAr: e.target.value }))}
               required style={{ marginBottom: 10 }}/>

        <label className="field-label">{lang === 'ar' ? 'الموقع' : 'Location'}</label>
        <input className="input" value={form.location}
               onChange={e => setForm(f => ({ ...f, location: e.target.value }))}
               style={{ marginBottom: 10 }}/>

        <label className="field-label">{lang === 'ar' ? 'الهاتف' : 'Phone'}</label>
        <input className="input mono" value={form.phone}
               onChange={e => setForm(f => ({ ...f, phone: e.target.value }))}
               placeholder="966112345001" style={{ marginBottom: 10 }}/>

        {!isNew && !isWorkshop && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, margin: '8px 0 12px' }}>
            <input type="checkbox" checked={form.isActive}
                   onChange={e => setForm(f => ({ ...f, isActive: e.target.checked }))}/>
            {lang === 'ar' ? 'نشط' : 'Active'}
          </label>
        )}

        {error && (
          <div style={{
            padding: '8px 12px', marginBottom: 12,
            background: 'var(--danger-soft)', color: 'var(--danger)',
            borderRadius: 6, fontSize: 12.5,
          }}>{error}</div>
        )}

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 8 }}>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {lang === 'ar' ? 'إلغاء' : 'Cancel'}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? '…' : (lang === 'ar' ? 'حفظ' : 'Save')}
          </button>
        </div>
      </form>
    </div>
  );
}

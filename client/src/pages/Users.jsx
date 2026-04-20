// Admin-only user management. Create / edit / deactivate / reset-password.
// Per Docs/MULTI_BRANCH_SYSTEM.md §7: a password reset flips
// mustChangePassword=true; the user is forced to pick a new one on next login.

import { useEffect, useState } from 'react';
import { Icon } from '../icons.jsx';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';

const ROLES = ['SHOP', 'WORKSHOP', 'ADMIN'];

export function UsersPage({ lang }) {
  const { user } = useAuth();
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const [items, setItems] = useState([]);
  const [branches, setBranches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(null);    // user | 'new' | null
  const [resetting, setResetting] = useState(null); // user | null

  const isAdmin = user?.role === 'ADMIN';

  async function load() {
    setLoading(true); setError(null);
    try {
      const [users, branchRes] = await Promise.all([
        api.adminListUsers(),
        api.adminListBranches(),
      ]);
      setItems(users.items || []);
      setBranches(branchRes.items || []);
    } catch (e) {
      setError(e.message || 'Failed to load users');
    } finally { setLoading(false); }
  }

  useEffect(() => { if (isAdmin) load(); else setLoading(false); }, [isAdmin]);

  if (!isAdmin) {
    return (
      <div>
        <div className="page-head">
          <div><h1 className="page-title">{lang === 'ar' ? 'المستخدمون' : 'Users'}</h1></div>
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
          <h1 className="page-title">{lang === 'ar' ? 'المستخدمون' : 'Users'}</h1>
          <div className="page-sub">
            {lang === 'ar'
              ? 'إنشاء وإعادة تعيين وتعطيل حسابات المستخدمين'
              : 'Create, reset, and deactivate user accounts'}
          </div>
        </div>
        <button className="btn btn-primary" onClick={() => setEditing('new')}>
          <Icon.Plus size={13}/> {lang === 'ar' ? 'مستخدم جديد' : 'New user'}
        </button>
      </div>

      <div style={{ padding: '0 24px 24px' }}>
        {error && (
          <div style={{ padding: '10px 14px', marginBottom: 12,
                        background: 'var(--danger-soft)', color: 'var(--danger)',
                        borderRadius: 6, fontSize: 12.5 }}>{error}</div>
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
                  <th>{lang === 'ar' ? 'البريد' : 'Email'}</th>
                  <th>{lang === 'ar' ? 'الدور' : 'Role'}</th>
                  <th>{lang === 'ar' ? 'الفرع' : 'Branch'}</th>
                  <th>{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {items.map(u => (
                  <tr key={u.id} style={{ opacity: u.isActive ? 1 : 0.55 }}>
                    <td>
                      <div style={{ fontWeight: 500 }}>{u.name}</div>
                      {u.mustChangePassword && (
                        <div className="text-xs" style={{ color: 'var(--status-waiting)' }}>
                          {lang === 'ar' ? 'سيُطلب منه تغيير كلمة المرور' : 'must change password'}
                        </div>
                      )}
                    </td>
                    <td className="mono text-xs">{u.email}</td>
                    <td><span className="pill">{u.role}</span></td>
                    <td className="text-xs text-mute">
                      {u.branch ? (lang === 'ar' ? u.branch.nameAr : u.branch.nameEn) : '—'}
                    </td>
                    <td>
                      {u.isActive
                        ? <span className="text-xs" style={{ color: 'var(--status-ready)' }}>
                            {lang === 'ar' ? 'نشط' : 'Active'}
                          </span>
                        : <span className="text-xs text-mute">
                            {lang === 'ar' ? 'معطّل' : 'Disabled'}
                          </span>}
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button className="btn btn-sm btn-ghost" onClick={() => setResetting(u)}>
                        {lang === 'ar' ? 'إعادة تعيين' : 'Reset pw'}
                      </button>
                      <button className="btn btn-sm btn-ghost" onClick={() => setEditing(u)}>
                        {lang === 'ar' ? 'تحرير' : 'Edit'}
                      </button>
                    </td>
                  </tr>
                ))}
                {items.length === 0 && (
                  <tr><td colSpan={6} style={{ padding: 32, textAlign: 'center', color: 'var(--text-muted)' }}>
                    {lang === 'ar' ? 'لا يوجد مستخدمون' : 'No users yet'}
                  </td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editing && (
        <UserEditor
          user={editing === 'new' ? null : editing}
          branches={branches}
          currentUserId={user.id}
          lang={lang}
          onClose={() => setEditing(null)}
          onSaved={async () => { setEditing(null); await load(); }}
        />
      )}
      {resetting && (
        <ResetPasswordModal
          user={resetting}
          lang={lang}
          onClose={() => setResetting(null)}
          onDone={async () => { setResetting(null); await load(); }}
        />
      )}
    </div>
  );
}

function UserEditor({ user, branches, currentUserId, lang, onClose, onSaved }) {
  const isNew = !user;
  const [form, setForm] = useState(() => ({
    email:    user?.email    || '',
    password: '',
    name:     user?.name     || '',
    role:     user?.role     || 'SHOP',
    branchId: user?.branchId || '',
    isActive: user?.isActive ?? true,
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const shopBranches = branches.filter(b => b.type === 'SHOP');
  const workshopBranch = branches.find(b => b.type === 'WORKSHOP');
  const eligible = form.role === 'SHOP' ? shopBranches
                 : form.role === 'WORKSHOP' && workshopBranch ? [workshopBranch]
                 : [];

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      if (isNew) {
        await api.adminCreateUser({
          email:    form.email.trim(),
          password: form.password,
          name:     form.name.trim(),
          role:     form.role,
          branchId: form.branchId || undefined,
        });
      } else {
        await api.adminUpdateUser(user.id, {
          name:     form.name.trim(),
          role:     form.role,
          branchId: form.branchId || null,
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
            ? (lang === 'ar' ? 'مستخدم جديد' : 'New user')
            : (lang === 'ar' ? 'تحرير المستخدم' : 'Edit user')}
        </h2>

        <label className="field-label">{lang === 'ar' ? 'الاسم' : 'Name'}</label>
        <input className="input" value={form.name}
               onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
               required style={{ marginBottom: 10 }}/>

        <label className="field-label">{lang === 'ar' ? 'البريد' : 'Email'}</label>
        <input className="input mono" type="email" value={form.email}
               onChange={e => setForm(f => ({ ...f, email: e.target.value }))}
               required disabled={!isNew} style={{ marginBottom: 10 }}/>

        {isNew && (
          <>
            <label className="field-label">
              {lang === 'ar' ? 'كلمة المرور المؤقتة' : 'Temporary password'}
            </label>
            <input className="input mono" type="text" value={form.password}
                   onChange={e => setForm(f => ({ ...f, password: e.target.value }))}
                   required minLength={8} style={{ marginBottom: 4 }}/>
            <div className="text-xs text-mute" style={{ marginBottom: 10 }}>
              {lang === 'ar'
                ? 'سيُطلب من المستخدم تغييرها عند أول دخول'
                : 'User will be forced to change on first login'}
            </div>
          </>
        )}

        <label className="field-label">{lang === 'ar' ? 'الدور' : 'Role'}</label>
        <select className="input" value={form.role}
                onChange={e => setForm(f => ({ ...f, role: e.target.value, branchId: '' }))}
                style={{ marginBottom: 10 }}>
          {ROLES.map(r => <option key={r} value={r}>{r}</option>)}
        </select>

        {(form.role === 'SHOP' || form.role === 'WORKSHOP') && (
          <>
            <label className="field-label">{lang === 'ar' ? 'الفرع' : 'Branch'}</label>
            <select className="input" value={form.branchId}
                    onChange={e => setForm(f => ({ ...f, branchId: e.target.value }))}
                    style={{ marginBottom: 10 }}>
              <option value="">—</option>
              {eligible.map(b => (
                <option key={b.id} value={b.id}>{lang === 'ar' ? b.nameAr : b.nameEn}</option>
              ))}
            </select>
          </>
        )}

        {!isNew && user.id !== currentUserId && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, margin: '8px 0 12px' }}>
            <input type="checkbox" checked={form.isActive}
                   onChange={e => setForm(f => ({ ...f, isActive: e.target.checked }))}/>
            {lang === 'ar' ? 'نشط' : 'Active'}
          </label>
        )}

        {error && (
          <div style={{ padding: '8px 12px', marginBottom: 12,
                        background: 'var(--danger-soft)', color: 'var(--danger)',
                        borderRadius: 6, fontSize: 12.5 }}>{error}</div>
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

function ResetPasswordModal({ user, lang, onClose, onDone }) {
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      await api.adminResetPassword(user.id, pw);
      await onDone();
    } catch (e) {
      setError(e.message || 'Failed');
    } finally { setBusy(false); }
  }

  return (
    <div onClick={onClose} style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)',
      display: 'grid', placeItems: 'center', zIndex: 200, padding: 20,
    }}>
      <form onClick={e => e.stopPropagation()} onSubmit={submit} className="card"
            style={{ width: 380, padding: 22 }}>
        <h2 style={{ fontSize: 15, fontWeight: 600, margin: 0, marginBottom: 6 }}>
          {lang === 'ar' ? 'إعادة تعيين كلمة المرور' : 'Reset password'}
        </h2>
        <div className="text-xs text-mute" style={{ marginBottom: 14 }}>
          {user.name} · <span className="mono">{user.email}</span>
        </div>

        <label className="field-label">{lang === 'ar' ? 'كلمة مرور مؤقتة' : 'Temporary password'}</label>
        <input className="input mono" type="text" value={pw}
               onChange={e => setPw(e.target.value)} required minLength={8}
               style={{ marginBottom: 4 }}/>
        <div className="text-xs text-mute" style={{ marginBottom: 14 }}>
          {lang === 'ar'
            ? 'سيُطلب من المستخدم تغييرها عند أول دخول'
            : 'User will be forced to change it on next login'}
        </div>

        {error && (
          <div style={{ padding: '8px 12px', marginBottom: 12,
                        background: 'var(--danger-soft)', color: 'var(--danger)',
                        borderRadius: 6, fontSize: 12.5 }}>{error}</div>
        )}

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {lang === 'ar' ? 'إلغاء' : 'Cancel'}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? '…' : (lang === 'ar' ? 'إعادة تعيين' : 'Reset')}
          </button>
        </div>
      </form>
    </div>
  );
}

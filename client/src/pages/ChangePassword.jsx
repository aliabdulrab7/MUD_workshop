// Shown whenever the current user has mustChangePassword=true — typically
// right after an admin reset. Blocks the rest of the app until they pick a
// new password. The backend (/auth/change-password) clears the flag.

import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';

export function ChangePasswordPage({ lang, setLang }) {
  const { logout, refresh } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const dir = lang === 'ar' ? 'rtl' : 'ltr';

  async function submit(e) {
    e.preventDefault();
    if (next !== confirm) {
      setError(lang === 'ar' ? 'كلمتا المرور غير متطابقتين' : 'Passwords do not match');
      return;
    }
    setBusy(true); setError(null);
    try {
      await api.changePassword(current, next);
      await refresh?.();
    } catch (e) {
      setError(e.message || (lang === 'ar' ? 'تعذّر تغيير كلمة المرور' : 'Failed to change password'));
    } finally { setBusy(false); }
  }

  return (
    <div dir={dir} style={{
      minHeight: '100vh', background: 'var(--bg)',
      display: 'grid', placeItems: 'center', padding: 20,
    }}>
      <div style={{ width: 380 }}>
        <div style={{ textAlign: 'center', marginBottom: 20 }}>
          <div className="brand-mark" style={{ display: 'inline-grid', width: 40, height: 40, fontSize: 16, marginBottom: 12 }}>W</div>
          <h1 style={{ fontSize: 18, fontWeight: 600, margin: 0 }}>
            {lang === 'ar' ? 'يُرجى تعيين كلمة مرور جديدة' : 'Set a new password'}
          </h1>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 6 }}>
            {lang === 'ar'
              ? 'تمّت إعادة تعيين حسابك — اختر كلمة مرور جديدة للمتابعة'
              : 'Your password was reset — pick a new one to continue'}
          </div>
        </div>

        <form onSubmit={submit} className="card" style={{ padding: 22 }}>
          <label className="field-label">
            {lang === 'ar' ? 'كلمة المرور الحالية' : 'Current password'}
          </label>
          <input className="input" type="password" autoComplete="current-password"
                 value={current} onChange={e => setCurrent(e.target.value)}
                 required style={{ marginBottom: 12 }}/>

          <label className="field-label">
            {lang === 'ar' ? 'كلمة المرور الجديدة' : 'New password'}
          </label>
          <input className="input" type="password" autoComplete="new-password"
                 value={next} onChange={e => setNext(e.target.value)}
                 required minLength={8} style={{ marginBottom: 12 }}/>

          <label className="field-label">
            {lang === 'ar' ? 'تأكيد كلمة المرور' : 'Confirm password'}
          </label>
          <input className="input" type="password" autoComplete="new-password"
                 value={confirm} onChange={e => setConfirm(e.target.value)}
                 required minLength={8} style={{ marginBottom: 14 }}/>

          {error && (
            <div style={{
              padding: '8px 12px', marginBottom: 12,
              background: 'var(--danger-soft)', color: 'var(--danger)',
              borderRadius: 6, fontSize: 12.5,
            }}>{error}</div>
          )}

          <button className="btn btn-primary btn-lg" type="submit" disabled={busy}
                  style={{ width: '100%', justifyContent: 'center' }}>
            {busy ? '…' : (lang === 'ar' ? 'حفظ' : 'Save')}
          </button>

          <div style={{ marginTop: 12, textAlign: 'center' }}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={logout}>
              {lang === 'ar' ? 'تسجيل خروج' : 'Log out'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

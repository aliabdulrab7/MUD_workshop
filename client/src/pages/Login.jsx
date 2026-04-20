import { useState } from 'react';
import { Icon } from '../icons.jsx';
import { useAuth } from '../auth.jsx';

export function LoginPage({ lang, setLang }) {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setError(null); setBusy(true);
    try {
      await login(email.trim(), password);
    } catch (err) {
      setError(err?.message || (lang === 'ar' ? 'تعذّر تسجيل الدخول' : 'Login failed'));
    } finally {
      setBusy(false);
    }
  }

  function fillDemo(role) {
    const map = {
      SHOP:     { email: 'shop@workbench.sa',     password: 'password123' },
      WORKSHOP: { email: 'workshop@workbench.sa', password: 'password123' },
      ADMIN:    { email: 'admin@workbench.sa',    password: 'password123' },
    };
    setEmail(map[role].email);
    setPassword(map[role].password);
  }

  const dir = lang === 'ar' ? 'rtl' : 'ltr';

  return (
    <div dir={dir} style={{
      minHeight: '100vh', background: 'var(--bg)',
      display: 'grid', placeItems: 'center', padding: 20,
    }}>
      <div style={{ width: 360 }}>
        <div style={{ textAlign: 'center', marginBottom: 28 }}>
          <div className="brand-mark" style={{ display: 'inline-grid', width: 40, height: 40, fontSize: 16, marginBottom: 12 }}>W</div>
          <h1 style={{ fontSize: 20, fontWeight: 600, margin: 0 }}>Workbench</h1>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 4 }}>
            {lang === 'ar' ? 'إدارة ورشة المجوهرات' : 'Jewelry workshop ops'}
          </div>
        </div>

        <form onSubmit={submit} className="card" style={{ padding: 22 }}>
          <label className="field-label">{lang === 'ar' ? 'البريد الإلكتروني' : 'Email'}</label>
          <input className="input" type="email" autoComplete="username"
                 value={email} onChange={e => setEmail(e.target.value)}
                 required style={{ marginBottom: 12 }}/>

          <label className="field-label">{lang === 'ar' ? 'كلمة المرور' : 'Password'}</label>
          <input className="input" type="password" autoComplete="current-password"
                 value={password} onChange={e => setPassword(e.target.value)}
                 required style={{ marginBottom: 14 }}/>

          {error && (
            <div style={{
              padding: '8px 12px', marginBottom: 12,
              background: 'var(--danger-soft)', color: 'var(--danger)',
              borderRadius: 6, fontSize: 12.5,
            }}>
              {error}
            </div>
          )}

          <button className="btn btn-primary btn-lg" type="submit" disabled={busy}
                  style={{ width: '100%', justifyContent: 'center' }}>
            {busy ? '…' : (lang === 'ar' ? 'تسجيل الدخول' : 'Sign in')}
          </button>

          <div style={{
            marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--border)',
            fontSize: 11, color: 'var(--text-muted)',
          }}>
            <div style={{ marginBottom: 8 }}>
              {lang === 'ar' ? 'حسابات تجريبية:' : 'Demo accounts:'}
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => fillDemo('SHOP')}>Shop</button>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => fillDemo('WORKSHOP')}>Workshop</button>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => fillDemo('ADMIN')}>Admin</button>
            </div>
            <div style={{ marginTop: 8, fontFamily: 'var(--font-mono)', fontSize: 10.5, color: 'var(--text-faint)' }}>
              password: password123
            </div>
          </div>
        </form>

        <div style={{ textAlign: 'center', marginTop: 16 }}>
          <button className="btn btn-ghost btn-sm"
                  onClick={() => setLang(lang === 'en' ? 'ar' : 'en')}>
            <Icon.Globe size={13}/> {lang === 'en' ? 'العربية' : 'English'}
          </button>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { I18N, PIECE_TYPES, MATERIALS } from '../data.js';
import { Icon } from '../icons.jsx';
import { Kbd } from '../primitives.jsx';
import { api, ApiError } from '../api.js';

const emptyItem = () => ({
  itemType: 'RING',
  material: 'GOLD',
  quantity: 1,
  weight: '',
  stoneType: '',
  description: '',
  intakeNotes: '',
  customerRequest: '',
});

export function NewOrderPage({ lang, onCancel, onSaved }) {
  const t = I18N[lang];
  const dir = lang === 'ar' ? 'rtl' : 'ltr';

  const [branches, setBranches] = useState([]);
  const [customerName, setCustomerName] = useState('');
  const [customerNameAr, setCustomerNameAr] = useState('');
  const [phone, setPhone] = useState('');
  const [branchId, setBranchId] = useState('');
  const [declaredValue, setDeclaredValue] = useState('');
  const [priority, setPriority] = useState('NORMAL');
  const [intakeNotes, setIntakeNotes] = useState('');
  const [items, setItems] = useState([emptyItem()]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let alive = true;
    api.branches()
      .then(b => { if (alive) { setBranches(b); setBranchId(b[0]?.id || ''); } })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  function updateItem(i, k, v) {
    setItems(arr => arr.map((it, idx) => idx === i ? { ...it, [k]: v } : it));
  }
  function addItem()    { setItems(arr => [...arr, emptyItem()]); }
  function removeItem(i){ setItems(arr => arr.length === 1 ? arr : arr.filter((_, idx) => idx !== i)); }

  function validate() {
    if (!customerName.trim()) return lang === 'ar' ? 'اسم العميل مطلوب' : 'Customer name is required';
    if (!/^\d{9,10}$/.test(phone)) return lang === 'ar' ? 'رقم جوال غير صالح' : 'Enter a valid 9-digit phone';
    if (!branchId) return lang === 'ar' ? 'اختر فرعًا' : 'Pick a branch';
    for (const [i, it] of items.entries()) {
      if (!it.customerRequest.trim()) return (lang === 'ar' ? `الصنف ${i + 1}: اكتب الإصلاح المطلوب` : `Item ${i + 1}: describe the requested repair`);
    }
    return null;
  }

  async function handleSave() {
    const err = validate();
    if (err) { setError(err); return; }
    setSaving(true); setError(null);
    try {
      const payload = {
        customer: {
          name: customerName.trim(),
          nameAr: customerNameAr.trim() || null,
          phone: '+966' + phone,
        },
        branchId,
        priority,
        declaredValue: declaredValue ? Number(declaredValue) : null,
        intakeNotes: intakeNotes.trim() || null,
        items: items.map(it => ({
          itemType: it.itemType,
          material: it.material,
          quantity: Math.max(1, Number(it.quantity) || 1),
          weight: it.weight ? Number(it.weight) : null,
          stoneType: it.stoneType.trim() || null,
          description: it.description.trim() || null,
          intakeNotes: it.intakeNotes.trim() || null,
          customerRequest: it.customerRequest.trim(),
        })),
      };
      const created = await api.createOrder(payload);
      onSaved?.(created);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : (lang === 'ar' ? 'تعذّر حفظ الطلب' : 'Could not save the order'));
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') onCancel?.();
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); handleSave(); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const pieceLabel = (type) => {
    const m = PIECE_TYPES.find(p => p.type === type);
    return m ? (lang === 'ar' ? m.ar : m.en) : type;
  };
  const materialLabel = (type) => {
    const m = MATERIALS.find(p => p.type === type);
    return m ? (lang === 'ar' ? m.ar : m.en) : type;
  };

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">{t.sidebar.newOrder}</h1>
          <div className="page-sub">
            {lang === 'ar'
              ? 'أنشئ طلب صيانة جديد — سيُرسَل رقم تتبّع للعميل تلقائيًا'
              : 'Create a new repair intake — customer gets a tracking link automatically'}
          </div>
        </div>
        <div className="page-actions">
          <button className="btn btn-sm" onClick={onCancel} disabled={saving}>
            {lang === 'ar' ? 'إلغاء' : 'Cancel'} <Kbd>esc</Kbd>
          </button>
          <button className="btn btn-sm btn-primary" onClick={handleSave} disabled={saving}>
            <Icon.Check size={12}/> {saving ? (lang === 'ar' ? 'جارٍ الحفظ…' : 'Saving…') : (lang === 'ar' ? 'حفظ الطلب' : 'Save intake')}
            <Kbd>⌘</Kbd><Kbd>S</Kbd>
          </button>
        </div>
      </div>

      <div className="form-wrap">
        <div className="form-card">
          {error && (
            <div style={{
              marginBottom: 14, padding: 10,
              background: 'var(--danger-soft)', color: 'var(--danger)',
              borderRadius: 6, fontSize: 12.5,
              display: 'flex', gap: 8, alignItems: 'center',
            }}>
              <Icon.Warn size={13}/> {error}
            </div>
          )}

          <div className="form-row" style={{ marginBottom: 16 }}>
            <div>
              <label className="field-label">{lang === 'ar' ? 'اسم العميل' : 'Customer name'}</label>
              <input className="input"
                     placeholder={lang === 'ar' ? 'محمد العتيبي' : 'Mohammed Al-Otaibi'}
                     value={customerName} onChange={e => setCustomerName(e.target.value)}/>
            </div>
            <div>
              <label className="field-label">{lang === 'ar' ? 'رقم الجوال' : 'Phone'}</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <span className="input mono" style={{ width: 66, display: 'grid', placeItems: 'center', background: 'var(--bg-soft)', color: 'var(--text-muted)', flexShrink: 0 }}>+966</span>
                <input className="input mono" placeholder="5XX XXX XXX"
                       value={phone}
                       onChange={e => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}/>
              </div>
            </div>
          </div>

          {lang === 'ar' && (
            <div style={{ marginBottom: 16 }}>
              <label className="field-label">الاسم باللغة العربية (اختياري)</label>
              <input className="input" dir="rtl"
                     value={customerNameAr} onChange={e => setCustomerNameAr(e.target.value)}/>
            </div>
          )}

          <div className="form-row" style={{ marginBottom: 16 }}>
            <div>
              <label className="field-label">{lang === 'ar' ? 'الفرع المُستلِم' : 'Receiving branch'}</label>
              <select className="select" value={branchId} onChange={e => setBranchId(e.target.value)}>
                {branches.map(b => (
                  <option key={b.id} value={b.id}>{lang === 'ar' ? b.nameAr : b.nameEn}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="field-label">{lang === 'ar' ? 'الأولوية' : 'Priority'}</label>
              <select className="select" value={priority} onChange={e => setPriority(e.target.value)}>
                <option value="LOW">{lang === 'ar' ? 'منخفضة' : 'Low'}</option>
                <option value="NORMAL">{lang === 'ar' ? 'عادية' : 'Normal'}</option>
                <option value="HIGH">{lang === 'ar' ? 'مرتفعة' : 'High'}</option>
                <option value="URGENT">{lang === 'ar' ? 'عاجلة جداً' : 'Urgent'}</option>
              </select>
            </div>
          </div>

          <div className="form-row" style={{ marginBottom: 16 }}>
            <div>
              <label className="field-label">{lang === 'ar' ? 'القيمة المُقدَّرة (ر.س) (اختياري)' : 'Declared value (SAR) (optional)'}</label>
              <input className="input mono" type="number" min="0" step="0.01"
                     value={declaredValue}
                     onChange={e => setDeclaredValue(e.target.value)}/>
            </div>
            <div>
              <label className="field-label">{lang === 'ar' ? 'ملاحظات الاستلام (اختياري)' : 'Intake notes (optional)'}</label>
              <input className="input"
                     placeholder={lang === 'ar' ? 'ملاحظات عامة عند الاستلام…' : 'Any general notes at intake…'}
                     value={intakeNotes} onChange={e => setIntakeNotes(e.target.value)}/>
            </div>
          </div>

          <label className="field-label">{lang === 'ar' ? 'الأصناف' : 'Items'}</label>
          <div className="items-table">
            <div className="items-thead">
              <span>{lang === 'ar' ? 'النوع' : 'Piece'}</span>
              <span style={{ textAlign: 'center' }}>{lang === 'ar' ? 'عدد' : 'Qty'}</span>
              <span>{lang === 'ar' ? 'ملاحظات الاستلام' : 'Intake notes'}</span>
              <span>{lang === 'ar' ? 'الإصلاح المطلوب *' : 'Repair requested *'}</span>
              <span></span>
            </div>
            {items.map((row, i) => (
              <div key={i} className="items-row">
                <select className="select" value={row.itemType}
                        onChange={e => updateItem(i, 'itemType', e.target.value)}
                        style={{ height: 30 }}>
                  {PIECE_TYPES.map(p => (
                    <option key={p.type} value={p.type}>{pieceLabel(p.type)}</option>
                  ))}
                </select>
                <input className="input mono" style={{ textAlign: 'center', height: 30 }}
                       type="number" min="1" value={row.quantity}
                       onChange={e => updateItem(i, 'quantity', Math.max(1, parseInt(e.target.value) || 1))}/>
                <input className="input" style={{ height: 30 }}
                       placeholder={lang === 'ar' ? 'خدش طفيف، سلسلة تالفة…' : 'light scratch, broken chain…'}
                       value={row.intakeNotes}
                       onChange={e => updateItem(i, 'intakeNotes', e.target.value)}/>
                <input className="input" style={{ height: 30 }}
                       placeholder={lang === 'ar' ? 'لحام، تلميع، إعادة تحجير…' : 'solder, polish, reset stone…'}
                       value={row.customerRequest}
                       onChange={e => updateItem(i, 'customerRequest', e.target.value)}/>
                <button className="btn btn-ghost btn-icon btn-sm"
                        onClick={() => removeItem(i)} disabled={items.length === 1}
                        style={{ opacity: items.length === 1 ? 0.3 : 1 }}>
                  <Icon.X size={13}/>
                </button>
              </div>
            ))}
            <button className="items-add" onClick={addItem}>
              <Icon.Plus size={12}/> &nbsp;{lang === 'ar' ? 'إضافة صنف' : 'Add item'}
            </button>
          </div>

          {items.some(it => it.material || it.weight || it.stoneType) && (
            <>
              <hr className="hr"/>
              <label className="field-label">{lang === 'ar' ? 'تفاصيل إضافية' : 'Item details (optional)'}</label>
              <div style={{ display: 'grid', gap: 10, marginTop: 8 }}>
                {items.map((row, i) => (
                  <div key={i} style={{ display: 'grid', gridTemplateColumns: '80px 1fr 1fr 1fr', gap: 8 }}>
                    <span style={{ fontSize: 11.5, color: 'var(--text-muted)', alignSelf: 'center' }}>#{i + 1}</span>
                    <select className="select" style={{ height: 30 }}
                            value={row.material}
                            onChange={e => updateItem(i, 'material', e.target.value)}>
                      {MATERIALS.map(m => (
                        <option key={m.type} value={m.type}>{materialLabel(m.type)}</option>
                      ))}
                    </select>
                    <input className="input mono" style={{ height: 30 }}
                           placeholder={lang === 'ar' ? 'الوزن (جم) — اختياري' : 'Weight (g) — optional'}
                           type="number" step="0.01" min="0"
                           value={row.weight}
                           onChange={e => updateItem(i, 'weight', e.target.value)}/>
                    <input className="input" style={{ height: 30 }}
                           placeholder={lang === 'ar' ? 'نوع الحجر — اختياري' : 'Stone type — optional'}
                           value={row.stoneType}
                           onChange={e => updateItem(i, 'stoneType', e.target.value)}/>
                  </div>
                ))}
              </div>
            </>
          )}

          <hr className="hr"/>

          <div style={{
            display: 'flex', gap: 10, alignItems: 'start',
            background: 'var(--bg-soft)', padding: 12,
            borderRadius: 6, border: '1px solid var(--border)',
          }}>
            <Icon.Sparkle size={14} stroke="var(--primary)"/>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              {lang === 'ar'
                ? <>عند الحفظ: سيحصل الطلب على رقم تتبّع فريد، ويُسجَّل في السجل كـ"مستلم". يمكنك بعد ذلك طباعة الملصق وبدء الفحص.</>
                : <>On save: the order receives a unique tracking number and its first history entry ("Received"). You can then print the label and start inspection.</>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

import { Plus, Trash2 } from 'lucide-react';
import { COMP_ITEMS, type Comp } from '../../utils/electricalBom';

// Components of one breaker / feeder: item, specification, make, model / part no., qty, unit (cable = metres)
const inp: React.CSSProperties = { padding: '4px 6px', border: '1px solid #CBD5E1', borderRadius: 6, fontSize: 12, width: '100%', boxSizing: 'border-box', background: '#fff' };
export default function ComponentEditor({ comps, ro, onChange, isDefault }: { comps: Comp[]; ro: boolean; onChange: (c: Comp[]) => void; isDefault?: boolean }) {
  const set = (i: number, k: keyof Comp, v: any) => onChange(comps.map((x, j) => j === i ? { ...x, [k]: v, ...(k === 'item' && /cable/i.test(v) ? { unit: 'm' } : {}) } : x));
  return (
    <div data-comp-editor style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 8, padding: 8, position: 'sticky', left: 0, boxSizing: 'border-box', width: 'min(1150px, calc(100vw - 300px))', minWidth: 320, overflowX: 'auto' }}>
      {isDefault && <div style={{ fontSize: 11, color: '#B45309', marginBottom: 6 }}>Worked out from the SLD — enter the make / model{ro ? '' : ' and save'}.</div>}
      <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
        <thead><tr style={{ color: '#64748B', textAlign: 'left' }}><th style={{ width: 200, padding: 3 }}>Component</th><th style={{ padding: 3 }}>Specification</th><th style={{ width: 140, padding: 3 }}>Make</th><th style={{ width: 160, padding: 3 }}>Model / part no.</th><th style={{ width: 70, padding: 3, textAlign: 'right' }}>Qty</th><th style={{ width: 60, padding: 3 }}>Unit</th>{!ro && <th style={{ width: 30 }}/>}</tr></thead>
        <tbody>
          {comps.map((x, i) => <tr key={i} style={{ borderTop: '1px solid #E2E8F0' }}>
            <td style={{ padding: 3 }}>{ro ? <b>{x.item}</b> : <select value={x.item} onChange={e => set(i, 'item', e.target.value)} style={inp}>{[...new Set([...COMP_ITEMS, x.item])].map(t => <option key={t}>{t}</option>)}</select>}</td>
            <td style={{ padding: 3 }}>{ro ? x.spec : <input value={x.spec} onChange={e => set(i, 'spec', e.target.value)} style={inp}/>}</td>
            <td style={{ padding: 3 }}>{ro ? (x.make || <span style={{ color: '#CBD5E1' }}>—</span>) : <input value={x.make} placeholder="e.g. ABB / Schneider" onChange={e => set(i, 'make', e.target.value)} style={inp}/>}</td>
            <td style={{ padding: 3 }}>{ro ? (x.model || <span style={{ color: '#CBD5E1' }}>—</span>) : <input value={x.model} onChange={e => set(i, 'model', e.target.value)} style={inp}/>}</td>
            <td style={{ padding: 3, textAlign: 'right' }}>{ro ? (x.qty || (x.unit === 'm' ? <span style={{ color: '#D97706' }}>?</span> : 0)) : <input type="number" min={0} value={x.qty} onChange={e => set(i, 'qty', Number(e.target.value) || 0)} style={{ ...inp, textAlign: 'right' }}/>}</td>
            <td style={{ padding: 3 }}>{ro ? x.unit : <select value={x.unit} onChange={e => set(i, 'unit', e.target.value)} style={inp}><option value="nos">nos</option><option value="m">m</option><option value="set">set</option></select>}</td>
            {!ro && <td><button title="Remove" onClick={() => onChange(comps.filter((_, j) => j !== i))} style={{ border: '1px solid #FECACA', background: '#fff', color: '#DC2626', borderRadius: 6, cursor: 'pointer', padding: '3px 5px' }}><Trash2 size={11}/></button></td>}
          </tr>)}
        </tbody>
      </table>
      {!ro && <button onClick={() => onChange([...comps, { item: 'Other', spec: '', make: '', model: '', qty: 1, unit: 'nos' }])} style={{ marginTop: 6, border: '1px solid #CBD5E1', background: '#fff', borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 700, padding: '3px 8px', display: 'inline-flex', alignItems: 'center', gap: 4 }}><Plus size={11}/> Add component</button>}
    </div>
  );
}
/** one-line summary for tables: "MCCB 630 A TP, 55 kA (ABB) · cable 60 m" */
export const compSummary = (comps: Comp[]) => comps.filter(x => x.item !== 'Capacitor bank').map(x => x.unit === 'm' ? `${/earth/i.test(x.item) ? 'Earth' : 'Cable'} ${x.spec}${x.make ? ` (${x.make})` : ''} – ${x.qty || '?'} m` : `${x.item}${x.make ? ` (${x.make}${x.model ? ' ' + x.model : ''})` : ''}${x.qty > 1 ? ` ×${x.qty}` : ''}`).join(' · ');

import { useEffect, useMemo, useState } from 'react';
import { ClipboardList, Download, FileText, Search, Edit2, Trash2, X, Save } from 'lucide-react';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { apiFetch } from '../utils/api';
import { COMPANY_NAME, COMPANY_LOC, DEPT_NAME } from '../config/dept';
import { useAuth } from '../context/AuthContext';
import { bomRows, groupBom, cableBySize, isBreaker, sortGroups, applyBomEdit, type BomRow, type BomGroup, type Comp } from '../utils/electricalBom';

// Energy → Electrical BOM: every breaker, accessory, cable and major item in the HV switching station and the LV panels,
// grouped for spares / stock planning. Built live from the HV & LV load-card layouts (components per breaker).

type Tab = 'breakers' | 'cables' | 'other' | 'panels';
const n0 = (x: number) => Math.round(x).toLocaleString('en-US');
const inp: React.CSSProperties = { padding: '6px 8px', border: '1px solid #CBD5E1', borderRadius: 6, fontSize: 12, background: '#fff' };
const today = () => new Date().toISOString().slice(0, 10);

export default function ElectricalBom() {
  const { user } = useAuth();
  const isManager = user?.role === 'manager' || user?.role === 'deputy_manager';
  const [edit, setEdit] = useState<{ title: string; rows: BomRow[]; f: { make: string; model: string; spec: string; qty: string }; single: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const [hv, setHv] = useState<any>(null);
  const [lv, setLv] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('breakers');
  const [area, setArea] = useState<'' | 'HV' | 'LV'>('');
  const [panel, setPanel] = useState('');
  const [q, setQ] = useState('');
  const [openRow, setOpenRow] = useState('');
  const load = async () => {
    setLoading(true); setError('');
    try { const [h, l] = await Promise.all([apiFetch('/api/hv/config'), apiFetch('/api/lv/config')]); setHv(h); setLv(l); }
    catch (e: any) { setError(e?.message || 'Could not load the panel data'); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  /** write a change to the HV / LV layouts (only the panels that changed) */
  const commit = async (targets: BomRow[], fn: (c: Comp) => Comp | null) => {
    const res = applyBomEdit(hv, lv, targets, fn);
    if (res.hv) setHv(await apiFetch('/api/hv/config', { method: 'PUT', body: JSON.stringify(res.hv) }));
    let panels = lv?.panels;
    for (const p of res.lvPanels) panels = (await apiFetch(`/api/lv/config/${p.id}`, { method: 'PUT', body: JSON.stringify(p) })).panels;
    if (res.lvPanels.length) setLv({ panels });
  };
  const editable = (rs: BomRow[]) => rs.filter(r => r.ref.kind !== 'fixed');
  const openEdit = (title: string, rs: BomRow[], single: boolean) => { const c0 = rs[0].comp; setEdit({ title, rows: editable(rs), single, f: { make: c0.make, model: c0.model, spec: c0.spec, qty: String(c0.qty ?? '') } }); };
  const saveEdit = async () => {
    if (!edit) return; setSaving(true);
    try { const f = edit.f; await commit(edit.rows, c => ({ ...c, make: f.make.trim(), model: f.model.trim(), spec: f.spec.trim() || c.spec, ...(edit.single && f.qty !== '' ? { qty: Number(f.qty) || 0 } : {}) })); setEdit(null); }
    catch (e: any) { alert(e?.message || 'Could not save'); } finally { setSaving(false); }
  };
  const del = async (title: string, rs: BomRow[]) => {
    const ed = editable(rs); if (!ed.length) return;
    if (!confirm(`Remove "${title}" from ${ed.length} place${ed.length > 1 ? 's' : ''} (${ed.slice(0, 6).map(r => `${r.panel.replace(/ \(.*\)$/, '')} ${r.point}`).join(', ')}${ed.length > 6 ? '…' : ''})?`)) return;
    setSaving(true); try { await commit(ed, () => null); } catch (e: any) { alert(e?.message || 'Could not delete'); } finally { setSaving(false); }
  };
  const actBtn: React.CSSProperties = { border: '1px solid #E2E8F0', background: '#fff', borderRadius: 6, cursor: 'pointer', padding: '3px 6px', display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 11, fontWeight: 700 };
  const actions = (title: string, rs: BomRow[], single: boolean) => isManager && editable(rs).length > 0 ? <span style={{ whiteSpace: 'nowrap', display: 'inline-flex', gap: 4 }}>
    <button title={single ? 'Edit this item' : `Edit make / model for all ${editable(rs).length}`} style={{ ...actBtn, color: '#1D4ED8' }} disabled={saving} onClick={() => openEdit(title, rs, single)}><Edit2 size={11}/> Edit</button>
    <button title={single ? 'Delete this item' : `Delete from all ${editable(rs).length} places`} style={{ ...actBtn, color: '#DC2626', borderColor: '#FECACA' }} disabled={saving} onClick={() => del(title, rs)}><Trash2 size={11}/></button></span> : null;

  const all = useMemo(() => bomRows(hv, lv), [hv, lv]);
  const panels = useMemo(() => [...new Set(all.map(r => r.panel))], [all]);
  const rows: BomRow[] = useMemo(() => all.filter(r => (!area || r.area === area) && (!panel || r.panel === panel)
    && (!q || `${r.comp.item} ${r.comp.spec} ${r.comp.make} ${r.comp.model} ${r.point} ${r.pointName} ${r.panel}`.toLowerCase().includes(q.toLowerCase()))), [all, area, panel, q]);
  const groups = useMemo(() => groupBom(rows).sort(sortGroups), [rows]);
  const breakers = groups.filter(g => isBreaker(g.item));
  const cables = groups.filter(g => g.unit === 'm');
  const other = groups.filter(g => !isBreaker(g.item) && g.unit !== 'm');
  const sizes = useMemo(() => cableBySize(rows), [rows]);
  const cnt = (re: RegExp) => breakers.filter(g => re.test(g.item)).reduce((a, g) => a + g.qty, 0);
  const noMake = rows.filter(r => !r.comp.make && r.comp.item !== 'Busbar').length;
  const noLen = rows.filter(r => r.comp.unit === 'm' && !r.comp.qty).length;
  const kvar = rows.filter(r => r.comp.item === 'Capacitor bank').reduce((a, r) => a + Number((r.comp.spec.match(/(\d+)\s*kVAr/) || [])[1] || 0), 0);

  const exportXl = () => {
    const wb = XLSX.utils.book_new();
    const gsheet = (gs: BomGroup[]) => gs.map(g => ({ Component: g.item, Specification: g.spec, Make: g.make, 'Model / part no.': g.model, Qty: g.qty, Unit: g.unit, Area: g.area, 'Used in': g.where.join(', ') }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(gsheet(breakers)), 'Breakers');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sizes.map(s => ({ 'Cable size': s.size, 'Total length m': Math.round(s.metres), Runs: s.runs, 'Used in': s.where.join(', ') }))), 'Cable by size');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(gsheet(cables).map(x => ({ ...x, 'Route length m': x.Qty, Feeders: groups.find(g => g.spec === x.Specification)?.count }))), 'Cable by feeder spec');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(gsheet(other)), 'Other components');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.map(r => ({ Area: r.area, Substation: r.substation, Panel: r.panel, 'Feeder / point': r.point, Description: r.pointName, Component: r.comp.item, Specification: r.comp.spec, Make: r.comp.make, 'Model / part no.': r.comp.model, Qty: r.comp.qty, Unit: r.comp.unit }))), 'Panel-wise');
    XLSX.writeFile(wb, `Electrical_BOM_${today()}.xlsx`);
  };
  const exportPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const W = doc.internal.pageSize.getWidth();
    doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.text(`${COMPANY_NAME} — Electrical BOM (HV & LV panels)`, 12, 14);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
    doc.text(`${COMPANY_LOC} · ${DEPT_NAME} department · ${area || 'HV + LV'}${panel ? ' · ' + panel : ''} · printed ${new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}`, 12, 20);
    doc.text(`Breakers: ${n0(cnt(/ACB/))} ACB · ${n0(cnt(/MCCB/))} MCCB · ${n0(cnt(/VCB/))} HV panels   Cable: ${n0(sizes.reduce((a, s) => a + s.metres, 0))} core-run metres   Capacitor banks: ${n0(kvar)} kVAr`, 12, 25);
    let y = 30;
    const sec = (title: string, head: string[], body: any[][], widths?: Record<number, number>) => {
      if (y > 175) { doc.addPage(); y = 14; }
      doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text(title, 12, y + 4);
      autoTable(doc, { startY: y + 6, head: [head], body, styles: { fontSize: 7.5, cellPadding: 1.4 }, headStyles: { fillColor: [30, 64, 175] }, margin: { left: 12, right: 12 },
        columnStyles: Object.fromEntries(Object.entries(widths || {}).map(([k, w]) => [k, { cellWidth: w }])) });
      y = (doc as any).lastAutoTable.finalY + 6;
    };
    const wh = (g: BomGroup) => { const t = g.where.join(', '); return t.length > 160 ? t.slice(0, 157) + '…' : t; };
    sec('Breakers', ['Type', 'Specification', 'Make', 'Model / part no.', 'Qty', 'Used in'], breakers.map(g => [g.item, g.spec, g.make || '—', g.model || '—', g.qty, wh(g)]), { 0: 38, 1: 55, 4: 12 });
    sec('Cable — total length by size', ['Cable size', 'Total length (m)', 'Runs', 'Used in'], sizes.map(s => [s.size, n0(s.metres), s.runs, s.where.join(', ').slice(0, 200)]), { 0: 40, 1: 28, 2: 14 });
    sec('Cable — by feeder specification', ['Cable', 'Make', 'Route length (m)', 'Feeders', 'Used in'], cables.map(g => [g.spec, g.make || '—', n0(g.qty), g.count, wh(g)]), { 0: 85, 2: 24, 3: 16 });
    sec('Other components', ['Component', 'Specification', 'Make', 'Model', 'Qty', 'Used in'], other.map(g => [g.item, g.spec, g.make || '—', g.model || '—', g.qty, wh(g)]), { 0: 45, 1: 70, 4: 12 });
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFontSize(8); doc.setTextColor(120); doc.text(`Page ${i} of ${pages}`, W - 30, 205); doc.setTextColor(0); }
    doc.save(`Electrical_BOM_${today()}.pdf`);
  };

  if (loading) return <div className="glass-card" style={{ padding: 30, textAlign: 'center', color: '#64748B' }}>Loading BOM…</div>;
  if (error) return <div className="glass-card" style={{ padding: 30, textAlign: 'center', color: '#B91C1C' }}>{error}<div style={{ marginTop: 10 }}><button className="btn-secondary" onClick={load}>Retry</button></div></div>;
  const kpi = (l: string, v: string, s: string, c: string) => <div key={l} className="glass-card" style={{ padding: '10px 14px', borderLeft: `4px solid ${c}` }}><div style={{ fontSize: 11, color: '#64748B', fontWeight: 600 }}>{l}</div><div style={{ fontSize: 19, fontWeight: 800 }}>{v}</div><div style={{ fontSize: 11, color: c, fontWeight: 700 }}>{s}</div></div>;
  const where = (key: string, w: string[]) => <span>{openRow === key ? w.join(', ') : w.slice(0, 4).join(', ')}{w.length > 4 && <button onClick={() => setOpenRow(openRow === key ? '' : key)} style={{ marginLeft: 4, border: 'none', background: 'none', color: '#2563EB', cursor: 'pointer', fontSize: 11 }}>{openRow === key ? 'less' : `+${w.length - 4} more`}</button>}</span>;
  const gTable = (gs: BomGroup[], cable = false) => (
    <table className="data-table" style={{ fontSize: 12, width: '100%', minWidth: 1000 }}>
      <thead><tr><th>{cable ? 'Cable' : 'Component'}</th>{!cable && <th>Specification</th>}<th>Make</th><th>Model / part no.</th><th style={{ textAlign: 'right' }}>{cable ? 'Route length m' : 'Qty'}</th>{cable && <th style={{ textAlign: 'right' }}>Feeders</th>}<th>Area</th><th>Used in</th>{isManager && <th/>}</tr></thead>
      <tbody>{gs.length ? gs.map((g, i) => { const k = `${tab}${i}`; return <tr key={k}>
        <td><b>{cable ? g.spec : g.item}</b></td>{!cable && <td>{g.spec}</td>}<td>{g.make || <span style={{ color: '#D97706' }}>not entered</span>}</td><td>{g.model || '—'}</td>
        <td style={{ textAlign: 'right', fontWeight: 800 }}>{n0(g.qty)}{cable && g.where.some(w => w) && g.qty === 0 ? ' ?' : ''}</td>{cable && <td style={{ textAlign: 'right' }}>{g.count}</td>}<td>{g.area}</td>
        <td style={{ fontSize: 11, color: '#475569', maxWidth: 420 }}>{where(k, g.where)}</td>{isManager && <td>{actions(`${g.item} ${g.spec}`, g.rows, false)}</td>}</tr>; })
        : <tr><td colSpan={8} style={{ textAlign: 'center', color: '#94A3B8', padding: 20 }}>Nothing matches</td></tr>}</tbody>
    </table>);
  const TABS: [Tab, string, number][] = [['breakers', 'Breakers', breakers.reduce((a, g) => a + g.qty, 0)], ['cables', 'Cables', sizes.length], ['other', 'Other components', other.reduce((a, g) => a + g.qty, 0)], ['panels', 'Panel-wise list', rows.length]];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="glass-card" style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ width: 42, height: 42, borderRadius: 12, background: '#E0E7FF', color: '#4338CA', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><ClipboardList size={22}/></div>
        <div><div style={{ fontSize: 17, fontWeight: 800, color: '#1E293B' }}>Electrical BOM — HV & LV Panels</div>
          <div style={{ fontSize: 12, color: '#64748B' }}>Breakers, accessories, cables and major equipment from the load-card layouts · for spares & stock planning · Manager / Deputy: Edit sets make / model for a whole group at once (or per item in the panel-wise list)</div></div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <button className="btn-secondary" onClick={exportXl} style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><Download size={13}/> Excel</button>
          <button className="btn-primary" onClick={exportPdf} style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><FileText size={13}/> PDF</button>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
        {kpi('ACB', n0(cnt(/^ACB$/)), 'air circuit breakers', '#1D4ED8')}
        {kpi('MCCB', n0(cnt(/^MCCB$/)), 'moulded case breakers', '#0369A1')}
        {kpi('HV panels (VCB)', n0(cnt(/VCB/)), '11 kV switchgear', '#B45309')}
        {kpi('Cable', `${n0(sizes.reduce((a, s) => a + s.metres, 0))} m`, `core-runs · ${noLen ? `${noLen} length(s) missing` : 'all lengths known'}`, noLen ? '#D97706' : '#15803D')}
        {kpi('Capacitor banks', `${n0(kvar)} kVAr`, `${rows.filter(r => r.comp.item === 'Capacitor bank').length} banks`, '#7C3AED')}
        {kpi('Make not entered', n0(noMake), `of ${rows.length} items`, noMake ? '#D97706' : '#15803D')}
      </div>
      <div className="glass-card" style={{ padding: '10px 14px', display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ display: 'flex', gap: 3, background: '#F1F5F9', padding: 3, borderRadius: 8, flexWrap: 'wrap' }}>
          {TABS.map(([k, t, n]) => <button key={k} onClick={() => setTab(k)} style={{ padding: '6px 11px', borderRadius: 6, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 700, background: tab === k ? '#fff' : 'transparent', color: tab === k ? '#1E293B' : '#64748B' }}>{t} <span style={{ color: '#94A3B8' }}>{n}</span></button>)}
        </div>
        <select value={area} onChange={e => { setArea(e.target.value as any); setPanel(''); }} style={inp}><option value="">HV + LV</option><option value="HV">HV only</option><option value="LV">LV only</option></select>
        <select value={panel} onChange={e => setPanel(e.target.value)} style={inp}><option value="">All panels</option>{panels.filter(p => !area || all.find(r => r.panel === p)?.area === area).map(p => <option key={p}>{p}</option>)}</select>
        <div style={{ position: 'relative', marginLeft: 'auto' }}><Search size={13} style={{ position: 'absolute', left: 8, top: 9, color: '#94A3B8' }}/><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search rating, make, feeder…" style={{ ...inp, paddingLeft: 26, width: 230 }}/></div>
      </div>
      <div className="glass-card" style={{ padding: 0, overflow: 'auto' }}>
        {tab === 'breakers' && gTable(breakers)}
        {tab === 'cables' && <>
          <div style={{ padding: '10px 14px', fontWeight: 800, fontSize: 13 }}>Total length by cable size <span style={{ fontWeight: 400, fontSize: 11, color: '#64748B' }}>(runs × route length; ECC = earth continuity conductor)</span></div>
          <table className="data-table" style={{ fontSize: 12, width: '100%', minWidth: 800 }}>
            <thead><tr><th>Cable size</th><th style={{ textAlign: 'right' }}>Total length m</th><th style={{ textAlign: 'right' }}>Runs</th><th>Used in</th></tr></thead>
            <tbody>{sizes.map((s, i) => <tr key={s.size}><td><b>{s.size}</b></td><td style={{ textAlign: 'right', fontWeight: 800 }}>{n0(s.metres)}</td><td style={{ textAlign: 'right' }}>{s.runs}</td><td style={{ fontSize: 11, color: '#475569' }}>{where('s' + i, s.where)}</td></tr>)}</tbody>
          </table>
          <div style={{ padding: '14px 14px 6px', fontWeight: 800, fontSize: 13 }}>By feeder cable specification</div>
          {gTable(cables, true)}
        </>}
        {tab === 'other' && gTable(other)}
        {tab === 'panels' && <table className="data-table" style={{ fontSize: 12, width: '100%', minWidth: 1100 }}>
          <thead><tr><th>Panel</th><th>Feeder</th><th>Description</th><th>Component</th><th>Specification</th><th>Make</th><th>Model</th><th style={{ textAlign: 'right' }}>Qty</th><th>Unit</th>{isManager && <th/>}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i} style={{ background: r.area === 'HV' ? '#FFFBEB' : undefined }}><td style={{ whiteSpace: 'nowrap' }}>{r.panel}</td><td><b>{r.point}</b></td><td>{r.pointName}</td><td>{r.comp.item}</td><td>{r.comp.spec}</td><td>{r.comp.make || <span style={{ color: '#D97706' }}>—</span>}</td><td>{r.comp.model}</td>
            <td style={{ textAlign: 'right' }}>{r.comp.qty || (r.comp.unit === 'm' ? <span style={{ color: '#D97706' }}>?</span> : 0)}</td><td>{r.comp.unit}</td>{isManager && <td>{actions(`${r.comp.item} at ${r.panel.replace(/ \(.*\)$/, '')} ${r.point}`, [r], true)}</td>}</tr>)}</tbody>
        </table>}
      </div>
      {edit && <div className="modal-overlay" onClick={() => !saving && setEdit(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 }}>
        <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 12, padding: 18, width: 'min(560px, 100%)', boxShadow: '0 20px 50px rgba(0,0,0,.25)', display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center' }}><b style={{ fontSize: 15 }}>Edit {edit.single ? 'item' : 'component'}</b><button onClick={() => setEdit(null)} style={{ marginLeft: 'auto', border: 'none', background: 'none', cursor: 'pointer' }}><X size={16}/></button></div>
          <div style={{ color: '#334155' }}><b>{edit.title}</b></div>
          {!edit.single && <div style={{ background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: 8, padding: '6px 8px', color: '#1E3A8A' }}>Applies to all <b>{edit.rows.length}</b>: {edit.rows.slice(0, 8).map(r => `${r.panel.replace(/ \(.*\)$/, '')} ${r.point}`).join(', ')}{edit.rows.length > 8 ? ` +${edit.rows.length - 8} more` : ''}</div>}
          <label>Make<input autoFocus value={edit.f.make} placeholder="e.g. ABB, Schneider, Siemens, Legrand" onChange={e => setEdit({ ...edit, f: { ...edit.f, make: e.target.value } })} style={{ ...inp, width: '100%', boxSizing: 'border-box' }}/></label>
          <label>Model / part no.<input value={edit.f.model} placeholder="e.g. Emax 2 E4.2, NSX630F, 3WL1" onChange={e => setEdit({ ...edit, f: { ...edit.f, model: e.target.value } })} style={{ ...inp, width: '100%', boxSizing: 'border-box' }}/></label>
          <label>Specification<input value={edit.f.spec} onChange={e => setEdit({ ...edit, f: { ...edit.f, spec: e.target.value } })} style={{ ...inp, width: '100%', boxSizing: 'border-box' }}/></label>
          {edit.single && <label>Qty ({edit.rows[0]?.comp.unit}) <input type="number" min={0} value={edit.f.qty} onChange={e => setEdit({ ...edit, f: { ...edit.f, qty: e.target.value } })} style={{ ...inp, width: 120 }}/></label>}
          <div style={{ fontSize: 11, color: '#64748B' }}>Saved to the HV / LV load card (Feeders & components) of each feeder.</div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button className="btn-secondary" onClick={() => setEdit(null)} disabled={saving}>Cancel</button>
            <button className="btn-primary" onClick={saveEdit} disabled={saving} style={{ display: 'flex', alignItems: 'center', gap: 5 }}><Save size={13}/>{saving ? 'Saving…' : 'Save'}</button>
          </div>
        </div>
      </div>}
    </div>
  );
}

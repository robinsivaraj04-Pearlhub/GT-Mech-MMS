import { useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardList, Download, FileText, Search, Edit2, Trash2, X, Save, Upload, Send, FileSpreadsheet } from 'lucide-react';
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
  const isManager = user?.role === 'super_admin' || user?.role === 'manager' || user?.role === 'deputy_manager';
  const [edit, setEdit] = useState<{ title: string; rows: BomRow[]; f: { make: string; model: string; spec: string; qty: string }; single: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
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
  const commit = async (targets: BomRow[], fn: (c: Comp, t: BomRow) => Comp | null) => {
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

  const buildXl = () => {
    const wb = XLSX.utils.book_new();
    const gsheet = (gs: BomGroup[]) => gs.map(g => ({ Component: g.item, Specification: g.spec, Make: g.make, 'Model / part no.': g.model, Qty: g.qty, Unit: g.unit, Area: g.area, 'Used in': g.where.join(', ') }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(gsheet(breakers)), 'Breakers');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sizes.map(s => ({ 'Cable size': s.size, 'Total length m': Math.round(s.metres), Runs: s.runs, 'Used in': s.where.join(', ') }))), 'Cable by size');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(gsheet(cables).map(x => ({ ...x, 'Route length m': x.Qty, Feeders: groups.find(g => g.spec === x.Specification)?.count }))), 'Cable by feeder spec');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(gsheet(other)), 'Other components');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.map(r => ({ Area: r.area, Substation: r.substation, Panel: r.panel, 'Feeder / point': r.point, Description: r.pointName, Component: r.comp.item, Specification: r.comp.spec, Make: r.comp.make, 'Model / part no.': r.comp.model, Qty: r.comp.qty, Unit: r.comp.unit }))), 'Panel-wise');
    return wb;
  };
  const exportXl = () => XLSX.writeFile(buildXl(), `Electrical_BOM_${today()}.xlsx`);
  const buildPdf = () => {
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
    return doc;
  };
  const exportPdf = () => buildPdf().save(`Electrical_BOM_${today()}.pdf`);

  // ── make / model sheet: download → fill offline → upload ──
  const SHEET_COLS = ['Component', 'Specification', 'Unit', 'Qty', 'Current make', 'Current model', 'New make', 'New model', 'Used in'];
  const downloadSheet = () => {
    const gs = groupBom(all.filter(r => r.ref.kind !== 'fixed')).sort(sortGroups);
    const ws = XLSX.utils.json_to_sheet(gs.map(g => ({ Component: g.item, Specification: g.spec, Unit: g.unit, Qty: g.qty, 'Current make': g.make, 'Current model': g.model, 'New make': '', 'New model': '', 'Used in': g.where.join(', ') })), { header: SHEET_COLS });
    ws['!cols'] = [{ wch: 26 }, { wch: 44 }, { wch: 6 }, { wch: 8 }, { wch: 16 }, { wch: 18 }, { wch: 18 }, { wch: 22 }, { wch: 80 }];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Make & model');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['How to use'], ['1. Fill "New make" and / or "New model" for the rows you know (leave the other columns unchanged).'], ['2. Save the file and upload it in Electrical BOM → Upload sheet.'], ['3. Each row updates every item of that group (all feeders in "Used in").']]), 'Help');
    XLSX.writeFile(wb, `BOM_make_model_sheet_${today()}.xlsx`);
  };
  const uploadSheet = async (file: File) => {
    try {
      const wb = XLSX.read(await file.arrayBuffer()), ws = wb.Sheets['Make & model'] || wb.Sheets[wb.SheetNames[0]];
      const data: any[] = XLSX.utils.sheet_to_json(ws, { defval: '' });
      if (!data.length || !('New make' in data[0] || 'New model' in data[0])) { alert('This is not the BOM make / model sheet. Download it with "Make / model sheet" first.'); return; }
      const groups = groupBom(all.filter(r => r.ref.kind !== 'fixed'));
      const S = (v: any) => String(v ?? '').trim();
      const jobs: { g: BomGroup; make: string; model: string }[] = []; let unmatched = 0;
      data.forEach(r => {
        const nm = S(r['New make']), nd = S(r['New model']); if (!nm && !nd) return;
        const g = groups.find(x => x.item === S(r.Component) && x.spec === S(r.Specification) && x.unit === S(r.Unit) && x.make === S(r['Current make']) && x.model === S(r['Current model']));
        if (!g) { unmatched++; return; }
        jobs.push({ g, make: nm || g.make, model: nd || g.model });
      });
      if (!jobs.length) { alert(unmatched ? `No row matched the current BOM (${unmatched} row(s) changed since the sheet was downloaded). Download a fresh sheet.` : 'Nothing to update — fill "New make" / "New model".'); return; }
      const items = jobs.reduce((a, j) => a + j.g.rows.length, 0);
      if (!confirm(`Update ${jobs.length} group(s) — ${items} item(s)${unmatched ? `; ${unmatched} row(s) did not match and will be skipped` : ''}?`)) return;
      setSaving(true);
      // one pass: map every BOM line to its new make / model
      const newOf = new Map<BomRow, { make: string; model: string }>(); jobs.forEach(j => j.g.rows.forEach(r => newOf.set(r, j)));
      await commit([...newOf.keys()], (c, t) => { const j = newOf.get(t); return j ? { ...c, make: j.make, model: j.model } : c; });
      alert(`Updated ${jobs.length} group(s), ${items} item(s).`);
    } catch (e: any) { alert(e?.message || 'Could not read the sheet'); } finally { setSaving(false); if (fileRef.current) fileRef.current.value = ''; }
  };

  // ── share to management ──
  const [share, setShare] = useState<{ to: string; cc: string; subject: string; message: string; pdf: boolean; xl: boolean } | null>(null);
  const [sending, setSending] = useState(false);
  const b64 = (buf: ArrayBuffer) => { let bin = ''; const u = new Uint8Array(buf); for (let k = 0; k < u.length; k += 0x8000) bin += String.fromCharCode(...u.subarray(k, k + 0x8000)); return btoa(bin); };
  const openShare = () => setShare({ to: (() => { try { return localStorage.getItem('bomShareTo') || ''; } catch { return ''; } })(), cc: '', subject: `Electrical BOM — HV & LV panels (${new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })})`,
    message: `Dear Sir,\n\nPlease find attached the Electrical BOM of the HV switching station and LV panels (breakers, cables and other components with make / model), for spares and stock planning.\n\nRegards,\n${user?.name || ''}\n${DEPT_NAME} department`, pdf: true, xl: true });
  const sendShare = async () => {
    if (!share) return; setSending(true);
    try {
      const body = { to: share.to, cc: share.cc, subject: share.subject, message: share.message, fileBase: `Electrical_BOM_${today()}`,
        pdfBase64: share.pdf ? b64(buildPdf().output('arraybuffer')) : '', xlsxBase64: share.xl ? b64(XLSX.write(buildXl(), { type: 'array', bookType: 'xlsx' })) : '' };
      const r = await apiFetch('/api/hv/bom/send', { method: 'POST', body: JSON.stringify(body) });
      try { localStorage.setItem('bomShareTo', share.to); } catch { /* ignore */ }
      alert(r.message || 'Sent'); setShare(null);
    } catch (e: any) { alert(e?.message || 'Could not send'); } finally { setSending(false); }
  };
  const nativeShare = async () => {
    const files = [new File([buildPdf().output('blob')], `Electrical_BOM_${today()}.pdf`, { type: 'application/pdf' }),
      new File([XLSX.write(buildXl(), { type: 'array', bookType: 'xlsx' })], `Electrical_BOM_${today()}.xlsx`, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })];
    try { await (navigator as any).share({ files, title: 'Electrical BOM' }); } catch { /* cancelled */ }
  };
  const canNative = typeof navigator !== 'undefined' && !!(navigator as any).canShare && (() => { try { return (navigator as any).canShare({ files: [new File([new Blob(['x'])], 'x.pdf', { type: 'application/pdf' })] }); } catch { return false; } })();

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
          <button className="btn-secondary" onClick={exportPdf} style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><FileText size={13}/> PDF</button>
          {isManager && <>
            <button className="btn-secondary" onClick={downloadSheet} title="Excel sheet to fill make / model offline" style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><FileSpreadsheet size={13}/> Make / model sheet</button>
            <button className="btn-secondary" disabled={saving} onClick={() => fileRef.current?.click()} title="Upload the filled make / model sheet" style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><Upload size={13}/> Upload sheet</button>
            <input ref={fileRef} type="file" accept=".xlsx,.xls" style={{ display: 'none' }} onChange={e => { const f = e.target.files?.[0]; if (f) uploadSheet(f); }}/>
            <button className="btn-primary" onClick={openShare} style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><Send size={13}/> Share to management</button>
          </>}
          {!isManager && canNative && <button className="btn-primary" onClick={nativeShare} style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><Send size={13}/> Share</button>}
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
      {share && <div className="modal-overlay" onClick={() => !sending && setShare(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 }}>
        <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 12, padding: 18, width: 'min(600px, 100%)', boxShadow: '0 20px 50px rgba(0,0,0,.25)', display: 'flex', flexDirection: 'column', gap: 9, fontSize: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center' }}><b style={{ fontSize: 15 }}>Share BOM report to management</b><button onClick={() => setShare(null)} style={{ marginLeft: 'auto', border: 'none', background: 'none', cursor: 'pointer' }}><X size={16}/></button></div>
          <label>To *<input value={share.to} placeholder="management@company.com, …" onChange={e => setShare({ ...share, to: e.target.value })} style={{ ...inp, width: '100%', boxSizing: 'border-box' }}/></label>
          <label>CC<input value={share.cc} onChange={e => setShare({ ...share, cc: e.target.value })} style={{ ...inp, width: '100%', boxSizing: 'border-box' }}/></label>
          <label>Subject<input value={share.subject} onChange={e => setShare({ ...share, subject: e.target.value })} style={{ ...inp, width: '100%', boxSizing: 'border-box' }}/></label>
          <label>Message<textarea rows={7} value={share.message} onChange={e => setShare({ ...share, message: e.target.value })} style={{ ...inp, width: '100%', boxSizing: 'border-box', fontFamily: 'inherit', resize: 'vertical' }}/></label>
          <div style={{ display: 'flex', gap: 14 }}><b>Attach:</b>
            <label style={{ cursor: 'pointer' }}><input type="checkbox" checked={share.pdf} onChange={e => setShare({ ...share, pdf: e.target.checked })}/> PDF report</label>
            <label style={{ cursor: 'pointer' }}><input type="checkbox" checked={share.xl} onChange={e => setShare({ ...share, xl: e.target.checked })}/> Excel (all sheets)</label></div>
          <div style={{ fontSize: 11, color: '#64748B' }}>Sent from the MMS mail account; replies go to you. If e-mail is not set up on the server, download the PDF / Excel and attach them in your own mail{canNative ? ' or use Share on this device' : ''}.</div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
            {canNative && <button className="btn-secondary" onClick={nativeShare} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>Share on device</button>}
            <button className="btn-secondary" onClick={() => { exportPdf(); exportXl(); }}><Download size={13}/> Download both</button>
            <button className="btn-primary" disabled={sending || !share.to.trim() || (!share.pdf && !share.xl)} onClick={sendShare} style={{ display: 'flex', alignItems: 'center', gap: 5 }}><Send size={13}/>{sending ? 'Sending…' : 'Send e-mail'}</button>
          </div>
        </div>
      </div>}
    </div>
  );
}

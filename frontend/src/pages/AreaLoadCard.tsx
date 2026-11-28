import { useEffect, useMemo, useState } from 'react';
import { LayoutGrid, ChevronRight, ChevronDown, Download, FileText, Save, Wand2, Search } from 'lucide-react';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { apiFetch } from '../utils/api';
import { useAuth } from '../context/AuthContext';
import { COMPANY_NAME, COMPANY_LOC } from '../config/dept';
import { splitCable, powerSpec, earthSpec } from '../utils/electricalBom';
import { LV_AREAS } from './LvLoadCard';

// Energy → Area Load Card (replaces the old sample Energy Dashboard): every LV outgoing feeder grouped by plant area,
// area total, drill-down to the feeders of that area, grand total. Areas come from LV Load Card → Feeders & components;
// feeders without an area get a suggestion from their name (marked "suggested") that the Manager / Deputy can accept.

const NA = 'Not assigned';
const n0 = (x: number) => Math.round(x).toLocaleString('en-IN');
const n1 = (x: number) => (Math.round(x * 10) / 10).toLocaleString('en-IN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const inp: React.CSSProperties = { padding: '6px 8px', border: '1px solid #CBD5E1', borderRadius: 6, fontSize: 12, background: '#fff' };
const AREA_C = ['#2563EB', '#DC2626', '#7C3AED', '#D97706', '#0891B2', '#16A34A', '#DB2777', '#0D9488', '#CA8A04', '#4F46E5', '#64748B', '#9333EA', '#475569'];

/** area suggestion from the feeder name / load type (only for feeders without an area) */
export function suggestArea(f: { name: string; loadType: string }): string {
  const s = `${f.name} ${f.loadType}`;
  if (/capacitor/i.test(s)) return 'Capacitor Bank';
  if (/lehr/i.test(s)) return 'Lehr';
  if (/batch|dosing|weighing|mixing|silo|cullet|big bag|\bBBS\b/i.test(s)) return 'Batch Plant';
  if (/cutting line/i.test(s)) return 'Cutting Line';
  if (/solar/i.test(s)) return 'Solar Line';
  if (/green ?house|green quench|-Green\b/i.test(s)) return 'Green House';
  if (/furnace equipment/i.test(f.name)) return 'Furnace';
  if (/compressor|dryer|chiller|fire pump|ETP|\bRO\b|utility|cooling unit/i.test(s)) return 'Utilities';
  if (/smoke extract|SEF/i.test(s)) return 'General - Utilities';
  if (/workshop|crane|ESMDB|service block|admin|warehouse|accomm|downstream process/i.test(s)) return 'General - Light';
  return '';
}

interface Row { panelId: string; panel: string; tr: string; kva: number; ss: string; code: string; name: string; loadType: string; priority: string; breaker: string; cable: string; lengthM: number; kw: number; kvar: number; area: string; saved: string; suggested: boolean }

export default function AreaLoadCard() {
  const { user } = useAuth();
  const isManager = user?.role === 'manager' || user?.role === 'deputy_manager';
  const [panels, setPanels] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [ss, setSs] = useState('');
  const [q, setQ] = useState('');
  const [df, setDf] = useState(0.7);
  const [edits, setEdits] = useState<Record<string, string>>({});            // `${panelId}|${code}` → area
  const load = async () => {
    setLoading(true); setError('');
    try { setPanels((await apiFetch('/api/lv/config')).panels); setEdits({}); }
    catch (e: any) { setError(e?.message || 'Could not load the LV panels'); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const all: Row[] = useMemo(() => panels.filter(p => p.configured).flatMap(p => p.feeders.map((f: any) => {
    const key = `${p.id}|${f.code}`, chosen = edits[key] ?? f.area ?? '', sug = chosen ? '' : suggestArea(f);
    return { panelId: p.id, panel: p.name, tr: p.transformer, kva: p.kva, ss: p.substation, code: f.code, name: f.name, loadType: f.loadType, priority: f.priority, breaker: f.breaker, cable: f.cable,
      lengthM: f.lengthM, kw: Number(f.connectedKw) || 0, kvar: Number(f.kvar) || 0, area: chosen || sug || NA, saved: f.area || '', suggested: !chosen && !!sug };
  })), [panels, edits]);
  const rows = all.filter(r => (!ss || r.ss === ss) && (!q || `${r.area} ${r.name} ${r.code} ${r.tr} ${r.loadType}`.toLowerCase().includes(q.toLowerCase())));
  const order = [...LV_AREAS, ...[...new Set(rows.map(r => r.area))].filter(a => a !== NA && !LV_AREAS.includes(a)).sort(), NA];
  const areas = order.map(a => ({ area: a, list: rows.filter(r => r.area === a) })).filter(x => x.list.length)
    .map(x => ({ ...x, kw: x.list.reduce((s, r) => s + r.kw, 0), kvar: x.list.reduce((s, r) => s + r.kvar, 0), trs: [...new Set(x.list.map(r => r.tr))], sug: x.list.filter(r => r.suggested).length }));
  const total = rows.reduce((s, r) => s + r.kw, 0), max = Math.max(1, ...areas.map(a => a.kw));
  const kvaInstalled = panels.filter(p => p.configured && (!ss || p.substation === ss)).reduce((s, p) => s + (p.kva || 0), 0);
  const pending = Object.entries(edits).filter(([k, v]) => { const [pid, code] = k.split('|'); return (panels.find(p => p.id === pid)?.feeders.find((f: any) => f.code === code)?.area || '') !== v; });
  const nSug = all.filter(r => r.suggested).length, nNa = all.filter(r => r.area === NA).length;
  const toggle = (a: string) => setOpen(o => { const n = new Set(o); n.has(a) ? n.delete(a) : n.add(a); return n; });

  const saveAreas = async () => {
    setSaving(true);
    try {
      const byPanel = new Map<string, Record<string, string>>();
      pending.forEach(([k, v]) => { const [pid, code] = k.split('|'); byPanel.set(pid, { ...(byPanel.get(pid) || {}), [code]: v }); });
      let latest = panels;
      for (const [pid, m] of byPanel) {
        const p = latest.find(x => x.id === pid);
        latest = (await apiFetch(`/api/lv/config/${pid}`, { method: 'PUT', body: JSON.stringify({ ...p, feeders: p.feeders.map((f: any) => f.code in m ? { ...f, area: m[f.code] } : f) }) })).panels;
      }
      setPanels(latest); setEdits({});
    } catch (e: any) { alert(e?.message || 'Could not save the areas'); } finally { setSaving(false); }
  };
  const acceptSuggestions = () => setEdits(e => ({ ...e, ...Object.fromEntries(all.filter(r => r.suggested).map(r => [`${r.panelId}|${r.code}`, r.area])) }));

  const cableTxt = (c: string) => { const s = splitCable(c); return [powerSpec(s.power), earthSpec(s.earth)].filter(Boolean).join(' + '); };
  const exportXl = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([...areas.map(a => ({ Area: a.area, Feeders: a.list.length, Transformers: a.trs.join(', '), 'Connected kW': Math.round(a.kw * 10) / 10, 'Share %': Math.round(a.kw / (total || 1) * 1000) / 10, [`Est. demand kW (×${df})`]: Math.round(a.kw * df), 'Capacitor kVAr': a.kvar || '' })),
      { Area: 'TOTAL', Feeders: rows.length, Transformers: '', 'Connected kW': Math.round(total * 10) / 10, 'Share %': 100, [`Est. demand kW (×${df})`]: Math.round(total * df), 'Capacitor kVAr': areas.reduce((s, a) => s + a.kvar, 0) }]), 'Area summary');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(areas.flatMap(a => a.list.map(r => ({ Area: a.area + (r.suggested ? ' (suggested)' : ''), Substation: r.ss, Transformer: r.tr, Panel: r.panel, Feeder: r.code, Load: r.name, 'Load type': r.loadType, Priority: r.priority, Breaker: r.breaker, Cable: cableTxt(r.cable), 'Length m': r.lengthM || '', 'Connected kW': r.kw })))), 'Area-wise feeders');
    XLSX.writeFile(wb, `Area_Load_Card_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };
  const exportPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.text(`${COMPANY_NAME} — Area-wise Load Card (LV)`, 12, 14);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
    doc.text(`${COMPANY_LOC} · ${ss ? `Sub Station-${ss.slice(3)}` : 'Sub Station-1 + 2'} · total connected ${n1(total)} kW · est. demand ${n0(total * df)} kW (×${df}) · printed ${new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}`, 12, 20);
    autoTable(doc, { startY: 25, head: [['Area', 'Feeders', 'Transformers', 'Connected kW', 'Share %', `Est. demand kW`]],
      body: [...areas.map(a => [a.area, a.list.length, a.trs.join(', '), n1(a.kw), n1(a.kw / (total || 1) * 100), n0(a.kw * df)]), ['TOTAL', rows.length, '', n1(total), '100.0', n0(total * df)]],
      styles: { fontSize: 8, cellPadding: 1.5 }, headStyles: { fillColor: [30, 64, 175] }, margin: { left: 12, right: 12 },
      didParseCell: d => { if (d.section === 'body' && d.row.index === areas.length) d.cell.styles.fontStyle = 'bold'; } });
    for (const a of areas) {
      let y = (doc as any).lastAutoTable.finalY + 8; if (y > 180) { doc.addPage(); y = 14; }
      doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text(`${a.area} — ${n1(a.kw)} kW (${a.list.length} feeders)`, 12, y);
      autoTable(doc, { startY: y + 2, head: [['Transformer', 'Feeder', 'Load', 'Load type', 'Breaker', 'Cable', 'Length m', 'kW']],
        body: [...a.list.map(r => [`${r.tr} (${r.ss})`, r.code, r.name + (r.suggested ? ' *' : ''), r.loadType, r.breaker, cableTxt(r.cable), r.lengthM || '', n1(r.kw)]), ['', '', '', '', '', '', 'Total', n1(a.kw)]],
        styles: { fontSize: 7.2, cellPadding: 1.2 }, headStyles: { fillColor: [71, 85, 105] }, margin: { left: 12, right: 12 }, columnStyles: { 0: { cellWidth: 24 }, 1: { cellWidth: 16 }, 2: { cellWidth: 62 }, 5: { cellWidth: 62 }, 6: { cellWidth: 16 }, 7: { cellWidth: 16 } },
        didParseCell: d => { if (d.section === 'body' && d.row.index === a.list.length) d.cell.styles.fontStyle = 'bold'; } });
    }
    if (nSug) { const y = (doc as any).lastAutoTable.finalY + 6; doc.setFontSize(8); doc.text('* area suggested from the feeder name — not yet confirmed', 12, y > 200 ? 200 : y); }
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFontSize(8); doc.setTextColor(120); doc.text(`Page ${i} of ${pages}`, 267, 205); doc.setTextColor(0); }
    doc.save(`Area_Load_Card_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  if (loading) return <div className="glass-card" style={{ padding: 30, textAlign: 'center', color: '#64748B' }}>Loading area load card…</div>;
  if (error) return <div className="glass-card" style={{ padding: 30, textAlign: 'center', color: '#B91C1C' }}>{error}<div style={{ marginTop: 10 }}><button className="btn-secondary" onClick={load}>Retry</button></div></div>;
  const kpi = (l: string, v: string, s: string, c: string) => <div key={l} className="glass-card" style={{ padding: '10px 14px', borderLeft: `4px solid ${c}` }}><div style={{ fontSize: 11, color: '#64748B', fontWeight: 600 }}>{l}</div><div style={{ fontSize: 20, fontWeight: 800 }}>{v}</div><div style={{ fontSize: 11, color: c, fontWeight: 700 }}>{s}</div></div>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="glass-card" style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ width: 42, height: 42, borderRadius: 12, background: '#DBEAFE', color: '#1D4ED8', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><LayoutGrid size={22}/></div>
        <div><div style={{ fontSize: 17, fontWeight: 800, color: '#1E293B' }}>Area-wise Load Card</div>
          <div style={{ fontSize: 12, color: '#64748B' }}>Connected load of every LV outgoing feeder, grouped by plant area · click an area for its feeders · areas are set in LV Load Card → Feeders & components</div></div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <button className="btn-secondary" onClick={exportXl} style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><Download size={13}/> Excel</button>
          <button className="btn-primary" onClick={exportPdf} style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><FileText size={13}/> PDF</button>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
        {kpi('Total connected load', `${n0(total)} kW`, `${rows.length} feeders · ${areas.filter(a => a.area !== NA).length} areas`, '#1D4ED8')}
        {kpi('Estimated max. demand', `${n0(total * df)} kW`, `connected × ${df}`, '#7C3AED')}
        {kpi('Transformers installed', `${n0(kvaInstalled)} kVA`, `demand = ${n0(total * df / 0.9 / (kvaInstalled || 1) * 100)}% of kVA`, '#15803D')}
        {kpi('Capacitor banks', `${n0(areas.reduce((s, a) => s + a.kvar, 0))} kVAr`, 'power-factor correction', '#0891B2')}
        {kpi('Area to confirm', `${nSug + nNa}`, `${nSug} suggested · ${nNa} not assigned`, nSug + nNa ? '#D97706' : '#15803D')}
      </div>
      <div className="glass-card" style={{ padding: '10px 14px', display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', fontSize: 12 }}>
        <select value={ss} onChange={e => setSs(e.target.value)} style={inp}><option value="">Sub Station-1 + 2</option><option value="SS-1">Sub Station-1</option><option value="SS-2">Sub Station-2</option></select>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>Demand factor <input type="number" step="0.05" min={0.1} max={1} value={df} onChange={e => setDf(Number(e.target.value) || 0.7)} style={{ ...inp, width: 70 }}/></label>
        <button className="btn-secondary" onClick={() => setOpen(open.size ? new Set() : new Set(areas.map(a => a.area)))} style={{ fontSize: 12 }}>{open.size ? 'Collapse all' : 'Expand all'}</button>
        {isManager && nSug > 0 && <button className="btn-secondary" onClick={acceptSuggestions} style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><Wand2 size={13}/> Accept {nSug} suggested areas</button>}
        {isManager && pending.length > 0 && <button className="btn-primary" disabled={saving} onClick={saveAreas} style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><Save size={13}/>{saving ? 'Saving…' : `Save ${pending.length} area change${pending.length > 1 ? 's' : ''}`}</button>}
        <div style={{ position: 'relative', marginLeft: 'auto' }}><Search size={13} style={{ position: 'absolute', left: 8, top: 9, color: '#94A3B8' }}/><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search load, feeder, TR…" style={{ ...inp, paddingLeft: 26, width: 220 }}/></div>
      </div>
      <div className="glass-card" style={{ padding: 0, overflow: 'auto' }}>
        <table className="data-table" style={{ fontSize: 12, width: '100%', minWidth: 900 }}>
          <thead><tr><th style={{ width: 28 }}/><th>Area</th><th style={{ textAlign: 'right' }}>Feeders</th><th>Transformers</th><th style={{ width: '30%' }}>Share of total</th><th style={{ textAlign: 'right' }}>Connected kW</th><th style={{ textAlign: 'right' }}>Est. demand kW</th></tr></thead>
          <tbody>
            {areas.map((a, ai) => { const op = open.has(a.area), c = a.area === NA ? '#94A3B8' : AREA_C[ai % AREA_C.length]; return [
              <tr key={a.area} onClick={() => toggle(a.area)} style={{ cursor: 'pointer', background: op ? '#F8FAFC' : undefined }}>
                <td>{op ? <ChevronDown size={15}/> : <ChevronRight size={15}/>}</td>
                <td><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: c, marginRight: 8 }}/><b style={{ fontSize: 13 }}>{a.area}</b>{a.sug > 0 && <span style={{ marginLeft: 8, fontSize: 10, color: '#B45309', fontWeight: 700 }}>{a.sug} suggested</span>}</td>
                <td style={{ textAlign: 'right' }}>{a.list.length}</td>
                <td style={{ fontSize: 11, color: '#475569' }}>{a.trs.join(', ')}</td>
                <td><div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><div style={{ flex: 1, height: 8, background: '#F1F5F9', borderRadius: 4 }}><div style={{ width: `${a.kw / max * 100}%`, height: 8, borderRadius: 4, background: c }}/></div><span style={{ width: 44, textAlign: 'right', fontSize: 11, color: '#475569' }}>{n1(a.kw / (total || 1) * 100)}%</span></div></td>
                <td style={{ textAlign: 'right', fontWeight: 800, fontSize: 13 }}>{n1(a.kw)}{a.kvar ? <div style={{ fontSize: 10, color: '#0891B2', fontWeight: 600 }}>{n0(a.kvar)} kVAr</div> : null}</td>
                <td style={{ textAlign: 'right' }}>{n0(a.kw * df)}</td>
              </tr>,
              op && <tr key={a.area + '-d'}><td/><td colSpan={6} style={{ padding: '4px 8px 12px' }}>
                <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse', background: '#fff', border: '1px solid #E2E8F0', borderRadius: 8 }}>
                  <thead><tr style={{ background: '#F8FAFC', color: '#64748B', textAlign: 'left' }}>{['Transformer', 'Feeder', 'Load', 'Load type / priority', 'Breaker', 'Cable', 'Length m', 'kW', ...(isManager ? ['Area'] : [])].map(h => <th key={h} style={{ padding: '6px 8px', fontSize: 11, textAlign: h === 'kW' || h === 'Length m' ? 'right' : 'left' }}>{h}</th>)}</tr></thead>
                  <tbody>
                    {a.list.map(r => { const sc = splitCable(r.cable); return <tr key={r.panelId + r.code} style={{ borderTop: '1px solid #F1F5F9' }}>
                      <td style={{ padding: '6px 8px', whiteSpace: 'nowrap' }}><b>{r.tr}</b> <span style={{ fontSize: 10, color: '#64748B' }}>{r.ss}</span></td>
                      <td style={{ padding: '6px 8px' }}>{r.code}</td>
                      <td style={{ padding: '6px 8px' }}>{r.name}{r.suggested && <span style={{ marginLeft: 6, fontSize: 10, color: '#B45309', fontWeight: 700 }}>area suggested</span>}</td>
                      <td style={{ padding: '6px 8px' }}>{r.loadType}<div style={{ fontSize: 10, color: r.priority === 'Critical' ? '#B91C1C' : '#64748B' }}>{r.priority}</div></td>
                      <td style={{ padding: '6px 8px' }}>{r.breaker}</td>
                      <td style={{ padding: '6px 8px', fontSize: 11 }}>{sc.power && <div>{powerSpec(sc.power)}</div>}{sc.earth && <div style={{ color: '#15803D' }}>{earthSpec(sc.earth)}</div>}</td>
                      <td style={{ padding: '6px 8px', textAlign: 'right' }}>{r.lengthM || ''}</td>
                      <td style={{ padding: '6px 8px', textAlign: 'right', fontWeight: 700 }}>{r.kw ? n1(r.kw) : r.kvar ? `${r.kvar} kVAr` : '0'}</td>
                      {isManager && <td style={{ padding: '6px 8px' }} onClick={e => e.stopPropagation()}><select value={edits[`${r.panelId}|${r.code}`] ?? r.saved} onChange={e => setEdits(x => ({ ...x, [`${r.panelId}|${r.code}`]: e.target.value }))} style={{ ...inp, padding: '4px 6px', minWidth: 150 }}>
                        <option value="">{r.suggested ? `— (suggested: ${r.area})` : '— not assigned —'}</option>{[...new Set([...LV_AREAS, ...(r.saved ? [r.saved] : [])])].map(o => <option key={o}>{o}</option>)}</select></td>}
                    </tr>; })}
                    <tr style={{ background: '#F8FAFC', fontWeight: 800 }}><td colSpan={7} style={{ padding: '6px 8px', textAlign: 'right' }}>{a.area} total</td><td style={{ padding: '6px 8px', textAlign: 'right' }}>{n1(a.kw)}</td>{isManager && <td/>}</tr>
                  </tbody>
                </table>
              </td></tr>,
            ]; })}
            <tr style={{ background: '#EFF6FF', fontWeight: 800, fontSize: 13 }}><td/><td>TOTAL LOAD</td><td style={{ textAlign: 'right' }}>{rows.length}</td><td style={{ fontSize: 11, color: '#475569', fontWeight: 600 }}>{[...new Set(rows.map(r => r.tr))].length} transformers</td><td/><td style={{ textAlign: 'right' }}>{n1(total)}</td><td style={{ textAlign: 'right' }}>{n0(total * df)}</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

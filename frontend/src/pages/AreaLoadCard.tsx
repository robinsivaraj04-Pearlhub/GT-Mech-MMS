import { useEffect, useMemo, useState } from 'react';
import { LayoutGrid, ChevronRight, ChevronDown, Download, FileText, Save, Wand2, Search, Receipt } from 'lucide-react';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { apiFetch } from '../utils/api';
import { useAuth } from '../context/AuthContext';
import { COMPANY_NAME, COMPANY_LOC } from '../config/dept';
import { splitCable, powerSpec, earthSpec } from '../utils/electricalBom';
import { LV_AREAS } from './LvLoadCard';

// Energy → Area Load Card: every LV outgoing feeder grouped by plant area, with a demand factor per feeder (0 = not in use)
// → estimated load → energy (daily / monthly / yearly) and EWE cost by tariff class. Areas / demand factors are saved in the LV layout.

const NA = 'Not assigned';
const n0 = (x: number) => Math.round(x).toLocaleString('en-IN');
const n1 = (x: number) => (Math.round(x * 10) / 10).toLocaleString('en-IN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const n2 = (x: number) => x.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const inp: React.CSSProperties = { padding: '6px 8px', border: '1px solid #CBD5E1', borderRadius: 6, fontSize: 12, background: '#fff' };
const AREA_C = ['#2563EB', '#DC2626', '#7C3AED', '#D97706', '#0891B2', '#16A34A', '#DB2777', '#0D9488', '#CA8A04', '#4F46E5', '#64748B', '#9333EA', '#475569'];
const DF_OPTS = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];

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

export interface TariffRow { cls: string; min: number; max: number; fils: number }
export interface EnergySettings { hoursPerDay: number; daysPerMonth: number; defaultDf: number; classBasis: 'monthly' | 'yearly'; method: 'class' | 'slab'; tariff: TariffRow[]; updatedBy?: string }
/** EWE cost in fils for a consumption: 'class' = the class rate on all kWh; 'slab' = each slab at its own rate */
export function tariffCost(kwh: number, t: TariffRow[], method: 'class' | 'slab'): { fils: number; cls: string; rate: number } {
  const rows = [...t].sort((a, b) => a.min - b.min);
  const hit = rows.find(r => kwh >= r.min && kwh <= r.max) || rows[rows.length - 1];
  if (method === 'class') return { fils: kwh * hit.fils, cls: hit.cls, rate: hit.fils };
  let fils = 0;
  rows.forEach(r => { const lo = Math.max(r.min - 1, 0), part = Math.max(0, Math.min(kwh, r.max) - lo); fils += part * r.fils; });
  return { fils, cls: hit.cls, rate: kwh ? fils / kwh : hit.fils };
}

interface Row { panelId: string; panel: string; tr: string; kva: number; ss: string; code: string; name: string; loadType: string; priority: string; breaker: string; cable: string; lengthM: number;
  kw: number; kvar: number; area: string; saved: string; suggested: boolean; df: number; dfOwn: boolean; est: number;
  shownKw: number;                 // connected kW of the feeder as on the SLD (kw = what is counted in the totals)
  ups?: UpsLoad[];                 // UPS feeder: loads fed by the UPS (counted in their own areas)
  via?: string; vIdx?: number;     // a load fed through a UPS feeder
  redundant?: boolean }            // UPS+N1 feeder: redundant supply, not counted
export interface UpsLoad { name: string; area: string; kw: number }
type Edit = { area?: string; df?: number | null; upsLoads?: UpsLoad[] };
const UPS = 'UPS', UPSN1 = 'UPS+N1';

export default function AreaLoadCard() {
  const { user } = useAuth();
  const isManager = user?.role === 'manager' || user?.role === 'deputy_manager';
  const [panels, setPanels] = useState<any[]>([]);
  const [st, setSt] = useState<EnergySettings | null>(null);
  const [stSaved, setStSaved] = useState<EnergySettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [showTariff, setShowTariff] = useState(false);
  const [period, setPeriod] = useState<'day' | 'month' | 'year'>('month');
  const [ss, setSs] = useState('');
  const [q, setQ] = useState('');
  const [edits, setEdits] = useState<Record<string, Edit>>({});            // `${panelId}|${code}` → changes
  const load = async () => {
    setLoading(true); setError('');
    try { const [c, s] = await Promise.all([apiFetch('/api/lv/config'), apiFetch('/api/lv/settings')]); setPanels(c.panels); setSt(s); setStSaved(s); setEdits({}); }
    catch (e: any) { setError(e?.message || 'Could not load the LV panels'); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const defDf = st?.defaultDf ?? 0.7;
  const all: Row[] = useMemo(() => panels.filter(p => p.configured).flatMap(p => p.feeders.flatMap((f: any): Row[] => {
    const key = `${p.id}|${f.code}`, e = edits[key] || {}, chosen = e.area ?? f.area ?? '', sug = chosen ? '' : suggestArea(f);
    const own = e.df !== undefined ? e.df : (typeof f.df === 'number' ? f.df : null);
    const df = own ?? defDf, kw = Number(f.connectedKw) || 0, area = chosen || sug || NA;
    const base: Row = { panelId: p.id, panel: p.name, tr: p.transformer, kva: p.kva, ss: p.substation, code: f.code, name: f.name, loadType: f.loadType, priority: f.priority, breaker: f.breaker, cable: f.cable,
      lengthM: f.lengthM, kw, shownKw: kw, kvar: Number(f.kvar) || 0, area, saved: f.area || '', suggested: !chosen && !!sug, df, dfOwn: own !== null, est: kw * df };
    if (area === UPSN1) return [{ ...base, kw: 0, est: 0, redundant: true }];
    if (area !== UPS) return [base];
    const raw: UpsLoad[] = e.upsLoads ?? f.upsLoads ?? [], loads = raw.filter(l => l && (l.name || l.kw));
    if (!loads.length) return [{ ...base, ups: raw }];                    // no loads defined yet → feeder load counted under UPS
    return [{ ...base, kw: 0, est: 0, ups: raw },
      ...loads.map((l, i) => ({ ...base, name: l.name || 'UPS load', kw: Number(l.kw) || 0, shownKw: Number(l.kw) || 0, est: (Number(l.kw) || 0) * df, area: l.area || UPS,
        suggested: false, via: `${p.transformer} ${f.code}`, vIdx: i, breaker: '', cable: '', lengthM: 0, kvar: 0 }))];
  })), [panels, edits, defDf]);
  const rows = all.filter(r => (!ss || r.ss === ss) && (!q || `${r.area} ${r.name} ${r.code} ${r.tr} ${r.loadType}`.toLowerCase().includes(q.toLowerCase())));
  const order = [...LV_AREAS, ...[...new Set(rows.map(r => r.area))].filter(a => a !== NA && !LV_AREAS.includes(a)).sort(), NA];
  const areas = order.map(a => ({ area: a, list: rows.filter(r => r.area === a) })).filter(x => x.list.length)
    .map(x => ({ ...x, kw: x.list.reduce((s, r) => s + r.kw, 0), est: x.list.reduce((s, r) => s + r.est, 0), kvar: x.list.reduce((s, r) => s + r.kvar, 0), trs: [...new Set(x.list.map(r => r.tr))], sug: x.list.filter(r => r.suggested).length }));
  const total = rows.reduce((s, r) => s + r.kw, 0), totalEst = rows.reduce((s, r) => s + r.est, 0), max = Math.max(1, ...areas.map(a => a.kw));
  const kvaInstalled = panels.filter(p => p.configured && (!ss || p.substation === ss)).reduce((s, p) => s + (p.kva || 0), 0);

  // energy & EWE cost: the tariff class is set by the whole plant's consumption; every area / feeder is costed at that average rate
  const H = st?.hoursPerDay ?? 24, D = st?.daysPerMonth ?? 30;
  const kwhOf = (kw: number) => ({ day: kw * H, month: kw * H * D, year: kw * H * 365 });
  const plantEst = all.reduce((s, r) => s + r.est, 0), plantKwh = kwhOf(plantEst);
  const bill = st ? tariffCost(st.classBasis === 'yearly' ? plantKwh.year : plantKwh.month, st.tariff, st.method) : { fils: 0, cls: '-', rate: 0 };
  const rate = bill.rate;                                                   // fils / kWh
  const aed = (kwh: number) => kwh * rate / 100;
  const pending = Object.entries(edits).filter(([k, e]) => { const [pid, code] = k.split('|'); const f = panels.find(p => p.id === pid)?.feeders.find((x: any) => x.code === code); if (!f) return false;
    return (e.area !== undefined && (f.area || '') !== e.area) || (e.df !== undefined && (typeof f.df === 'number' ? f.df : null) !== e.df) || (e.upsLoads !== undefined && JSON.stringify(f.upsLoads || []) !== JSON.stringify(e.upsLoads)); });
  const stDirty = JSON.stringify(st) !== JSON.stringify(stSaved);
  const nSug = all.filter(r => r.suggested && !r.via).length, nNa = all.filter(r => r.area === NA && !r.via).length, nOff = all.filter(r => r.df === 0 && r.kw > 0).length;
  const toggle = (a: string) => setOpen(o => { const n = new Set(o); n.has(a) ? n.delete(a) : n.add(a); return n; });
  const setEdit = (r: Row, e: Edit) => setEdits(x => ({ ...x, [`${r.panelId}|${r.code}`]: { ...(x[`${r.panelId}|${r.code}`] || {}), ...e } }));

  const saveAll = async () => {
    setSaving(true);
    try {
      if (stDirty && st) { const s = await apiFetch('/api/lv/settings', { method: 'PUT', body: JSON.stringify(st) }); setSt(s); setStSaved(s); }
      const byPanel = new Map<string, Record<string, Edit>>();
      pending.forEach(([k, v]) => { const [pid, code] = k.split('|'); byPanel.set(pid, { ...(byPanel.get(pid) || {}), [code]: v }); });
      let latest = panels;
      for (const [pid, m] of byPanel) {
        const p = latest.find(x => x.id === pid);
        latest = (await apiFetch(`/api/lv/config/${pid}`, { method: 'PUT', body: JSON.stringify({ ...p, feeders: p.feeders.map((f: any) => {
          const e = m[f.code]; if (!e) return f;
          const out: any = { ...f, ...(e.area !== undefined ? { area: e.area } : {}) };
          if (e.df !== undefined) { if (e.df === null) delete out.df; else out.df = e.df; }
          if (e.upsLoads !== undefined) out.upsLoads = e.upsLoads.filter(l => l.name || l.kw).map(l => ({ name: l.name.trim(), area: l.area, kw: Number(l.kw) || 0 }));
          return out; }) }) })).panels;
      }
      setPanels(latest); setEdits({});
    } catch (e: any) { alert(e?.message || 'Could not save'); } finally { setSaving(false); }
  };
  const acceptSuggestions = () => setEdits(e => ({ ...e, ...Object.fromEntries(all.filter(r => r.suggested && !r.via).map(r => [`${r.panelId}|${r.code}`, { ...(e[`${r.panelId}|${r.code}`] || {}), area: r.area }])) }));

  const cableTxt = (c: string) => { const s = splitCable(c); return [powerSpec(s.power), earthSpec(s.earth)].filter(Boolean).join(' + '); };
  const basisTxt = st ? `${H} h/day · ${D} days/month · EWE class ${bill.cls} (${st.classBasis} ${n0(st.classBasis === 'yearly' ? plantKwh.year : plantKwh.month)} kWh) · ${st.method === 'class' ? `${bill.rate} fils/kWh on all units` : `slab-wise, average ${n2(bill.rate)} fils/kWh`}` : '';
  const exportXl = () => {
    const wb = XLSX.utils.book_new();
    const line = (name: string, n: number, trs: string, kw: number, est: number, kvar = 0) => { const e = kwhOf(est); return { Area: name, Feeders: n, Transformers: trs, 'Connected kW': Math.round(kw * 10) / 10, 'Estimated kW': Math.round(est * 10) / 10,
      'kWh / day': Math.round(e.day), 'kWh / month': Math.round(e.month), 'kWh / year': Math.round(e.year), 'AED / day': Math.round(aed(e.day)), 'AED / month': Math.round(aed(e.month)), 'AED / year': Math.round(aed(e.year)), 'Capacitor kVAr': kvar || '' }; };
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([...areas.map(a => line(a.area, a.list.length, a.trs.join(', '), a.kw, a.est, a.kvar)), line('TOTAL', rows.length, '', total, totalEst, areas.reduce((s, a) => s + a.kvar, 0)), {}, { Area: 'Basis', Feeders: basisTxt as any }]), 'Area summary');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(areas.flatMap(a => a.list.map(r => { const e = kwhOf(r.est); return { Area: a.area + (r.suggested ? ' (suggested)' : ''), Substation: r.ss, Transformer: r.tr, Feeder: r.code, Load: r.name, 'Load type': r.loadType, Priority: r.priority,
      Breaker: r.breaker, Cable: cableTxt(r.cable), 'Length m': r.lengthM || '', 'Connected kW': r.kw, 'Demand factor': r.df, 'Estimated kW': Math.round(r.est * 10) / 10, 'kWh / month': Math.round(e.month), 'AED / month': Math.round(aed(e.month)), 'AED / year': Math.round(aed(e.year)) }; }))), 'Area-wise feeders');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet((st?.tariff || []).map(t => ({ Class: t.cls, 'Min kWh': t.min, 'Max kWh': t.max, 'Tariff (fils/kWh)': t.fils }))), 'EWE tariff');
    XLSX.writeFile(wb, `Area_Load_Card_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };
  const exportPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.text(`${COMPANY_NAME} — Area-wise Load Card, Energy & Cost (LV)`, 12, 14);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
    doc.text(`${COMPANY_LOC} · ${ss ? `Sub Station-${ss.slice(3)}` : 'Sub Station-1 + 2'} · connected ${n1(total)} kW · estimated ${n1(totalEst)} kW · printed ${new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}`, 12, 19.5);
    doc.text(basisTxt, 12, 24);
    const sumRow = (name: string, n: number, kw: number, est: number) => { const e = kwhOf(est); return [name, n, n1(kw), n1(est), n0(e.day), n0(e.month), n0(e.year), n0(aed(e.day)), n0(aed(e.month)), n0(aed(e.year))]; };
    autoTable(doc, { startY: 28, head: [['Area', 'Feeders', 'Connected kW', 'Est. kW', 'kWh/day', 'kWh/month', 'kWh/year', 'AED/day', 'AED/month', 'AED/year']],
      body: [...areas.map(a => sumRow(a.area, a.list.length, a.kw, a.est)), sumRow('TOTAL', rows.length, total, totalEst)],
      styles: { fontSize: 8, cellPadding: 1.5, halign: 'right' }, columnStyles: { 0: { halign: 'left' } }, headStyles: { fillColor: [30, 64, 175], halign: 'right' }, margin: { left: 12, right: 12 },
      didParseCell: d => { if (d.section === 'body' && d.row.index === areas.length) d.cell.styles.fontStyle = 'bold'; } });
    for (const a of areas) {
      let y = (doc as any).lastAutoTable.finalY + 8; if (y > 180) { doc.addPage(); y = 14; }
      doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text(`${a.area} — connected ${n1(a.kw)} kW · estimated ${n1(a.est)} kW · AED ${n0(aed(kwhOf(a.est).month))} / month`, 12, y);
      autoTable(doc, { startY: y + 2, head: [['Transformer', 'Feeder', 'Load', 'Breaker', 'Cable', 'm', 'kW', 'DF', 'Est. kW', 'kWh/month', 'AED/month']],
        body: [...a.list.map(r => [`${r.tr} (${r.ss})`, r.code, r.name + (r.suggested ? ' *' : ''), r.breaker, cableTxt(r.cable), r.lengthM || '', n1(r.kw), r.df.toFixed(1) + (r.df === 0 ? ' off' : ''), n1(r.est), n0(kwhOf(r.est).month), n0(aed(kwhOf(r.est).month))]),
          ['', '', '', '', '', '', n1(a.kw), '', n1(a.est), n0(kwhOf(a.est).month), n0(aed(kwhOf(a.est).month))]],
        styles: { fontSize: 7, cellPadding: 1.1 }, headStyles: { fillColor: [71, 85, 105] }, margin: { left: 12, right: 12 },
        columnStyles: { 0: { cellWidth: 20 }, 1: { cellWidth: 14 }, 2: { cellWidth: 52 }, 3: { cellWidth: 40 }, 4: { cellWidth: 52 }, 5: { cellWidth: 10 }, 6: { halign: 'right' }, 7: { halign: 'right' }, 8: { halign: 'right' }, 9: { halign: 'right' }, 10: { halign: 'right' } },
        didParseCell: d => { if (d.section === 'body' && d.row.index === a.list.length) d.cell.styles.fontStyle = 'bold'; } });
    }
    let y = (doc as any).lastAutoTable.finalY + 8; if (y > 165) { doc.addPage(); y = 14; }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text('EWE tariff used', 12, y);
    autoTable(doc, { startY: y + 2, head: [['Class', 'Min kWh', 'Max kWh', 'Fils / kWh']], body: (st?.tariff || []).map(t => [t.cls, n0(t.min), n0(t.max), t.fils]), styles: { fontSize: 7.5, cellPadding: 1.1 }, tableWidth: 110, margin: { left: 12 } });
    if (nSug) doc.text('* area suggested from the feeder name — not yet confirmed', 12, Math.min(200, (doc as any).lastAutoTable.finalY + 6));
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFontSize(8); doc.setTextColor(120); doc.text(`Page ${i} of ${pages}`, 267, 205); doc.setTextColor(0); }
    doc.save(`Area_Load_Card_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  if (loading) return <div className="glass-card" style={{ padding: 30, textAlign: 'center', color: '#64748B' }}>Loading area load card…</div>;
  if (error || !st) return <div className="glass-card" style={{ padding: 30, textAlign: 'center', color: '#B91C1C' }}>{error}<div style={{ marginTop: 10 }}><button className="btn-secondary" onClick={load}>Retry</button></div></div>;
  const kpi = (l: string, v: string, s: string, c: string) => <div key={l} className="glass-card" style={{ padding: '10px 14px', borderLeft: `4px solid ${c}` }}><div style={{ fontSize: 11, color: '#64748B', fontWeight: 600 }}>{l}</div><div style={{ fontSize: 20, fontWeight: 800 }}>{v}</div><div style={{ fontSize: 11, color: c, fontWeight: 700 }}>{s}</div></div>;
  const P = { day: 'Daily', month: 'Monthly', year: 'Yearly' }[period];
  const setS = (k: keyof EnergySettings, v: any) => setSt(x => x ? { ...x, [k]: v } : x);
  const totE = kwhOf(totalEst);
  const th: React.CSSProperties = { textAlign: 'right' };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="glass-card" style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ width: 42, height: 42, borderRadius: 12, background: '#DBEAFE', color: '#1D4ED8', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><LayoutGrid size={22}/></div>
        <div><div style={{ fontSize: 17, fontWeight: 800, color: '#1E293B' }}>Area-wise Load Card — Energy & Cost</div>
          <div style={{ fontSize: 12, color: '#64748B' }}>LV feeders by plant area · demand factor per feeder (0 = not in use) → estimated load → energy and EWE cost · click an area for its feeders</div></div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <button className="btn-secondary" onClick={exportXl} style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><Download size={13}/> Excel</button>
          <button className="btn-primary" onClick={exportPdf} style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><FileText size={13}/> PDF</button>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
        {kpi('Connected load', `${n0(total)} kW`, `${rows.length} feeders · ${n0(kvaInstalled)} kVA installed`, '#1D4ED8')}
        {kpi('Estimated load', `${n0(totalEst)} kW`, `${nOff} feeder(s) not in use · ${n0(totalEst / 0.9 / (kvaInstalled || 1) * 100)}% of kVA`, '#7C3AED')}
        {kpi('Energy / month', `${n0(totE.month)} kWh`, `${n0(totE.day)} kWh / day`, '#0891B2')}
        {kpi('EWE cost / month', `AED ${n0(aed(totE.month))}`, `AED ${n0(aed(totE.year))} / year`, '#DC2626')}
        {kpi('Tariff', `${st.method === 'class' ? bill.rate : n2(bill.rate)} fils/kWh`, `EWE class ${bill.cls} · ${st.classBasis} basis`, '#B45309')}
        {kpi('Area to confirm', `${nSug + nNa}`, `${nSug} suggested · ${nNa} not assigned`, nSug + nNa ? '#D97706' : '#15803D')}
      </div>
      <div className="glass-card" style={{ padding: '10px 14px', display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', fontSize: 12 }}>
        <select value={ss} onChange={e => setSs(e.target.value)} style={inp}><option value="">Sub Station-1 + 2</option><option value="SS-1">Sub Station-1</option><option value="SS-2">Sub Station-2</option></select>
        <div style={{ display: 'flex', gap: 3, background: '#F1F5F9', padding: 3, borderRadius: 8 }}>{(['day', 'month', 'year'] as const).map(k => <button key={k} onClick={() => setPeriod(k)} style={{ padding: '5px 11px', borderRadius: 6, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 700, background: period === k ? '#fff' : 'transparent', color: period === k ? '#1E293B' : '#64748B' }}>{{ day: 'Daily', month: 'Monthly', year: 'Yearly' }[k]}</button>)}</div>
        <button className="btn-secondary" onClick={() => setShowTariff(!showTariff)} style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><Receipt size={13}/> Tariff & hours</button>
        <button className="btn-secondary" onClick={() => setOpen(open.size ? new Set() : new Set(areas.map(a => a.area)))} style={{ fontSize: 12 }}>{open.size ? 'Collapse all' : 'Expand all'}</button>
        {isManager && nSug > 0 && <button className="btn-secondary" onClick={acceptSuggestions} style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><Wand2 size={13}/> Accept {nSug} suggested areas</button>}
        {isManager && (pending.length > 0 || stDirty) && <button className="btn-primary" disabled={saving} onClick={saveAll} style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><Save size={13}/>{saving ? 'Saving…' : `Save ${pending.length + (stDirty ? 1 : 0)} change${pending.length + (stDirty ? 1 : 0) > 1 ? 's' : ''}`}</button>}
        <div style={{ position: 'relative', marginLeft: 'auto' }}><Search size={13} style={{ position: 'absolute', left: 8, top: 9, color: '#94A3B8' }}/><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search load, feeder, TR…" style={{ ...inp, paddingLeft: 26, width: 210 }}/></div>
      </div>
      {showTariff && <div className="glass-card" style={{ padding: 14, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16, fontSize: 12 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, alignContent: 'start' }}>
          <b style={{ gridColumn: '1 / -1', fontSize: 13 }}>Energy basis {!isManager && <span style={{ fontWeight: 400, color: '#64748B' }}>(view only)</span>}</b>
          <label>Operating hours / day<input type="number" min={0} max={24} value={st.hoursPerDay} disabled={!isManager} onChange={e => setS('hoursPerDay', Number(e.target.value) || 0)} style={{ ...inp, width: '100%' }}/></label>
          <label>Days / month<input type="number" min={1} max={31} value={st.daysPerMonth} disabled={!isManager} onChange={e => setS('daysPerMonth', Number(e.target.value) || 30)} style={{ ...inp, width: '100%' }}/></label>
          <label>Default demand factor<select value={st.defaultDf} disabled={!isManager} onChange={e => setS('defaultDf', Number(e.target.value))} style={{ ...inp, width: '100%' }}>{DF_OPTS.map(d => <option key={d} value={d}>{d.toFixed(1)}</option>)}</select></label>
          <label>Tariff class decided on<select value={st.classBasis} disabled={!isManager} onChange={e => setS('classBasis', e.target.value)} style={{ ...inp, width: '100%' }}><option value="monthly">Monthly consumption</option><option value="yearly">Yearly consumption</option></select></label>
          <label style={{ gridColumn: '1 / -1' }}>Cost method<select value={st.method} disabled={!isManager} onChange={e => setS('method', e.target.value)} style={{ ...inp, width: '100%' }}><option value="class">Class rate on all units (whole consumption at the class rate)</option><option value="slab">Slab-wise (each band at its own rate)</option></select></label>
          <div style={{ gridColumn: '1 / -1', color: '#64748B' }}>Feeders without their own demand factor use the default. Plant total sets the EWE class; every area is costed at the resulting rate ({st.method === 'class' ? bill.rate : n2(bill.rate)} fils/kWh).</div>
        </div>
        <div>
          <b style={{ fontSize: 13 }}>EWE tariff</b>
          <table className="data-table" style={{ fontSize: 12, width: '100%', marginTop: 6 }}>
            <thead><tr><th>Class</th><th style={th}>Min kWh</th><th style={th}>Max kWh</th><th style={th}>Fils / kWh</th></tr></thead>
            <tbody>{st.tariff.map((t, i) => <tr key={i} style={{ background: t.cls === bill.cls && t.fils === (st.method === 'class' ? bill.rate : t.fils) && st.method === 'class' ? '#FEF3C7' : undefined }}>
              {(['cls', 'min', 'max', 'fils'] as const).map(k => <td key={k} style={k === 'cls' ? {} : th}>{isManager ? <input value={t[k]} type={k === 'cls' ? 'text' : 'number'} onChange={e => setS('tariff', st.tariff.map((x, j) => j === i ? { ...x, [k]: k === 'cls' ? e.target.value : Number(e.target.value) } : x))} style={{ ...inp, width: k === 'cls' ? 50 : 110, textAlign: k === 'cls' ? 'left' : 'right', padding: '3px 6px' }}/> : k === 'cls' ? t.cls : n0(t[k] as number)}</td>)}
            </tr>)}</tbody>
          </table>
        </div>
      </div>}
      <div className="glass-card" style={{ padding: 0, overflow: 'auto' }}>
        <table className="data-table" style={{ fontSize: 12, width: '100%', minWidth: 1150 }}>
          <thead>
            <tr><th style={{ width: 28 }} rowSpan={2}/><th rowSpan={2}>Area</th><th rowSpan={2} style={th}>Feeders</th><th rowSpan={2} style={{ width: '18%' }}>Share of connected</th><th rowSpan={2} style={th}>Connected kW</th><th rowSpan={2} style={th}>Estimated kW</th>
              <th colSpan={3} style={{ textAlign: 'center', background: '#ECFEFF' }}>Energy kWh</th><th colSpan={3} style={{ textAlign: 'center', background: '#FEF2F2' }}>EWE cost AED</th></tr>
            <tr><th style={{ ...th, background: '#ECFEFF' }}>Daily</th><th style={{ ...th, background: '#ECFEFF' }}>Monthly</th><th style={{ ...th, background: '#ECFEFF' }}>Yearly</th><th style={{ ...th, background: '#FEF2F2' }}>Daily</th><th style={{ ...th, background: '#FEF2F2' }}>Monthly</th><th style={{ ...th, background: '#FEF2F2' }}>Yearly</th></tr>
          </thead>
          <tbody>
            {areas.map((a, ai) => { const op = open.has(a.area), c = a.area === NA ? '#94A3B8' : AREA_C[ai % AREA_C.length], e = kwhOf(a.est); return [
              <tr key={a.area} onClick={() => toggle(a.area)} style={{ cursor: 'pointer', background: op ? '#F8FAFC' : undefined }}>
                <td>{op ? <ChevronDown size={15}/> : <ChevronRight size={15}/>}</td>
                <td><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: c, marginRight: 8 }}/><b style={{ fontSize: 13 }}>{a.area}</b>{a.sug > 0 && <span style={{ marginLeft: 8, fontSize: 10, color: '#B45309', fontWeight: 700 }}>{a.sug} suggested</span>}<div style={{ fontSize: 10, color: '#64748B', marginLeft: 18 }}>{a.trs.join(', ')}</div></td>
                <td style={th}>{a.list.length}</td>
                <td><div style={{ display: 'flex', alignItems: 'center', gap: 6 }}><div style={{ flex: 1, height: 8, background: '#F1F5F9', borderRadius: 4 }}><div style={{ width: `${a.kw / max * 100}%`, height: 8, borderRadius: 4, background: c }}/></div><span style={{ width: 40, textAlign: 'right', fontSize: 11, color: '#475569' }}>{n1(a.kw / (total || 1) * 100)}%</span></div></td>
                <td style={th}>{n1(a.kw)}{a.kvar ? <div style={{ fontSize: 10, color: '#0891B2' }}>{n0(a.kvar)} kVAr</div> : null}</td>
                <td style={{ ...th, fontWeight: 800, fontSize: 13 }}>{n1(a.est)}</td>
                <td style={th}>{n0(e.day)}</td><td style={th}>{n0(e.month)}</td><td style={th}>{n0(e.year)}</td>
                <td style={th}>{n0(aed(e.day))}</td><td style={{ ...th, fontWeight: 700 }}>{n0(aed(e.month))}</td><td style={th}>{n0(aed(e.year))}</td>
              </tr>,
              op && <tr key={a.area + '-d'}><td/><td colSpan={11} style={{ padding: '4px 8px 12px' }}>
                <table style={{ width: '100%', minWidth: isManager ? 1480 : 1320, fontSize: 12, borderCollapse: 'collapse', background: '#fff', border: '1px solid #E2E8F0' }}>
                  <thead><tr style={{ background: '#F8FAFC', color: '#64748B', textAlign: 'left' }}>{['Transformer', 'Feeder', 'Load', 'Breaker', 'Cable', 'm', 'Connected kW', 'Demand factor', 'Est. kW', `${P} kWh`, `${P} AED`, ...(isManager ? ['Area'] : [])].map(h => <th key={h} style={{ padding: '6px 8px', fontSize: 11, textAlign: /kW|kWh|AED|^m$/.test(h) ? 'right' : 'left', minWidth: ({ Load: 250, Breaker: 190, Cable: 230, Transformer: 80 } as Record<string, number>)[h] }}>{h}</th>)}</tr></thead>
                  <tbody>
                    {a.list.map(r => { const sc = splitCable(r.cable), re = kwhOf(r.est)[period], off = r.df === 0 || !!r.redundant, ed = isManager && !r.via; return [<tr key={r.panelId + r.code + (r.via ? '-u' + r.vIdx : '')} style={{ borderTop: '1px solid #F1F5F9', opacity: off ? 0.55 : 1, background: r.via ? '#F5F3FF' : undefined }}>
                      <td style={{ padding: '6px 8px', whiteSpace: 'nowrap' }}><b>{r.tr}</b> <span style={{ fontSize: 10, color: '#64748B' }}>{r.ss}</span></td>
                      <td style={{ padding: '6px 8px' }}>{r.code}</td>
                      <td style={{ padding: '6px 8px' }}>{r.name}{r.suggested && <span style={{ marginLeft: 6, fontSize: 10, color: '#B45309', fontWeight: 700 }}>area suggested</span>}
                        {r.via ? <div style={{ fontSize: 10, color: '#6D28D9', fontWeight: 700 }}>via UPS · {r.via}</div> : <div style={{ fontSize: 10, color: r.priority === 'Critical' ? '#B91C1C' : '#64748B' }}>{r.loadType} · {r.priority}</div>}
                        {r.redundant && <div style={{ fontSize: 10, color: '#6D28D9', fontWeight: 700 }}>N+1 redundant supply — not counted (load is counted on the UPS feeder)</div>}
                        {r.ups && <div style={{ fontSize: 10, color: '#6D28D9', fontWeight: 700 }}>{r.kw === 0 && r.shownKw !== 0 || r.ups.some(l => l.name || l.kw) ? `UPS load ${n1(r.ups.reduce((s2, l) => s2 + (Number(l.kw) || 0), 0))} kW counted in its areas (feeder ${n1(r.shownKw)} kW not counted)` : 'UPS loads not defined yet — feeder kW counted here'}</div>}</td>
                      <td style={{ padding: '6px 8px' }}>{r.breaker}</td>
                      <td style={{ padding: '6px 8px', fontSize: 11 }}>{sc.power && <div>{powerSpec(sc.power)}</div>}{sc.earth && <div style={{ color: '#15803D' }}>{earthSpec(sc.earth)}</div>}</td>
                      <td style={{ padding: '6px 8px', textAlign: 'right' }}>{r.lengthM || ''}</td>
                      <td style={{ padding: '6px 8px', textAlign: 'right' }}>{r.shownKw ? n1(r.shownKw) : r.kvar ? `${r.kvar} kVAr` : '0'}{r.shownKw !== r.kw && <div style={{ fontSize: 10, color: '#6D28D9' }}>counted {n1(r.kw)}</div>}</td>
                      <td style={{ padding: '6px 8px' }} onClick={e => e.stopPropagation()}>{ed
                        ? <select value={edits[`${r.panelId}|${r.code}`]?.df === null ? '' : r.dfOwn ? String(r.df) : ''} onChange={e => setEdit(r, { df: e.target.value === '' ? null : Number(e.target.value) })} style={{ ...inp, padding: '4px 6px', minWidth: 120, color: off ? '#B91C1C' : undefined, fontWeight: r.dfOwn ? 700 : 400 }}>
                            <option value="">Default ({defDf.toFixed(1)})</option>{DF_OPTS.map(d => <option key={d} value={String(d)}>{d === 0 ? '0 — not in use' : d.toFixed(1)}</option>)}</select>
                        : <span style={{ color: off ? '#B91C1C' : undefined, fontWeight: r.dfOwn ? 700 : 400 }}>{off ? '0 — not in use' : r.df.toFixed(1)}{!r.dfOwn && ' (default)'}</span>}</td>
                      <td style={{ padding: '6px 8px', textAlign: 'right', fontWeight: 700 }}>{n1(r.est)}</td>
                      <td style={{ padding: '6px 8px', textAlign: 'right' }}>{n0(re)}</td>
                      <td style={{ padding: '6px 8px', textAlign: 'right' }}>{n0(aed(re))}</td>
                      {isManager && <td style={{ padding: '6px 8px' }} onClick={e => e.stopPropagation()}>{r.via ? <span style={{ fontSize: 11, color: '#6D28D9' }}>edit on the UPS feeder</span> : <select value={edits[`${r.panelId}|${r.code}`]?.area ?? r.saved} onChange={e => setEdit(r, { area: e.target.value })} style={{ ...inp, padding: '4px 6px', minWidth: 150 }}>
                        <option value="">{r.suggested ? `— (suggested: ${r.area})` : '— not assigned —'}</option>{[...new Set([...LV_AREAS, ...(r.saved ? [r.saved] : [])])].map(o => <option key={o}>{o}</option>)}</select>}</td>}
                    </tr>, r.ups && <tr key={r.panelId + r.code + '-ups'}><td/><td colSpan={isManager ? 11 : 10} style={{ padding: '2px 8px 10px' }}><UpsEditor loads={r.ups} ro={!isManager} onChange={l => setEdit(r, { upsLoads: l })}/></td></tr>]; })}
                    <tr style={{ background: '#F8FAFC', fontWeight: 800 }}><td colSpan={6} style={{ padding: '6px 8px', textAlign: 'right' }}>{a.area} total</td><td style={{ padding: '6px 8px', textAlign: 'right' }}>{n1(a.kw)}</td><td/><td style={{ padding: '6px 8px', textAlign: 'right' }}>{n1(a.est)}</td>
                      <td style={{ padding: '6px 8px', textAlign: 'right' }}>{n0(kwhOf(a.est)[period])}</td><td style={{ padding: '6px 8px', textAlign: 'right' }}>{n0(aed(kwhOf(a.est)[period]))}</td>{isManager && <td/>}</tr>
                  </tbody>
                </table>
              </td></tr>,
            ]; })}
            <tr style={{ background: '#EFF6FF', fontWeight: 800, fontSize: 13 }}><td/><td>TOTAL LOAD<div style={{ fontSize: 10, color: '#64748B', fontWeight: 600 }}>{[...new Set(rows.map(r => r.tr))].length} transformers</div></td><td style={th}>{rows.length}</td><td/><td style={th}>{n1(total)}</td><td style={th}>{n1(totalEst)}</td>
              <td style={th}>{n0(totE.day)}</td><td style={th}>{n0(totE.month)}</td><td style={th}>{n0(totE.year)}</td><td style={th}>{n0(aed(totE.day))}</td><td style={th}>{n0(aed(totE.month))}</td><td style={th}>{n0(aed(totE.year))}</td></tr>
          </tbody>
        </table>
        <div style={{ padding: '8px 14px', fontSize: 11, color: '#64748B' }}>Basis: {basisTxt}{ss ? ' · tariff class from the whole plant' : ''}.</div>
      </div>
    </div>
  );
}

/** loads fed by a UPS feeder: name, area where it is used, kW */
function UpsEditor({ loads, ro, onChange }: { loads: UpsLoad[]; ro: boolean; onChange: (l: UpsLoad[]) => void }) {
  const areas = LV_AREAS.filter(a => a !== UPS && a !== UPSN1);
  const set = (i: number, k: keyof UpsLoad, v: any) => onChange(loads.map((l, j) => j === i ? { ...l, [k]: v } : l));
  const sum = loads.reduce((s, l) => s + (Number(l.kw) || 0), 0);
  return (
    <div style={{ border: '1px dashed #C4B5FD', background: '#FAF5FF', borderRadius: 8, padding: 8, maxWidth: 760 }}>
      <div style={{ fontSize: 11, fontWeight: 800, color: '#6D28D9', marginBottom: 4 }}>Loads fed by this UPS (control supplies etc.) — each is counted in its own area</div>
      {loads.length > 0 && <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
        <thead><tr style={{ color: '#64748B', textAlign: 'left' }}><th style={{ padding: 3 }}>Load</th><th style={{ padding: 3, width: 190 }}>Area</th><th style={{ padding: 3, width: 90, textAlign: 'right' }}>kW</th>{!ro && <th style={{ width: 30 }}/>}</tr></thead>
        <tbody>{loads.map((l, i) => <tr key={i}>
          <td style={{ padding: 3 }}>{ro ? l.name : <input value={l.name} placeholder="e.g. Furnace control panel" onChange={e => set(i, 'name', e.target.value)} style={{ ...inp, width: '100%', boxSizing: 'border-box', padding: '4px 6px' }}/>}</td>
          <td style={{ padding: 3 }}>{ro ? (l.area || UPS) : <select value={l.area} onChange={e => set(i, 'area', e.target.value)} style={{ ...inp, width: '100%', padding: '4px 6px' }}><option value="">UPS (no area)</option>{areas.map(o => <option key={o}>{o}</option>)}</select>}</td>
          <td style={{ padding: 3, textAlign: 'right' }}>{ro ? n1(Number(l.kw) || 0) : <input type="number" min={0} step="any" value={l.kw} onChange={e => set(i, 'kw', Number(e.target.value) || 0)} style={{ ...inp, width: 80, textAlign: 'right', padding: '4px 6px' }}/>}</td>
          {!ro && <td><button title="Remove" onClick={() => onChange(loads.filter((_, j) => j !== i))} style={{ border: '1px solid #FECACA', background: '#fff', color: '#DC2626', borderRadius: 6, cursor: 'pointer', padding: '2px 6px' }}>×</button></td>}
        </tr>)}
          <tr style={{ fontWeight: 800 }}><td style={{ padding: 3, textAlign: 'right' }} colSpan={2}>UPS load total</td><td style={{ padding: 3, textAlign: 'right' }}>{n1(sum)}</td>{!ro && <td/>}</tr></tbody>
      </table>}
      {!ro && <button onClick={() => onChange([...loads, { name: '', area: '', kw: 0 }])} style={{ marginTop: 4, border: '1px solid #C4B5FD', background: '#fff', color: '#6D28D9', borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 700, padding: '3px 8px' }}>+ Add UPS load</button>}
      {ro && !loads.length && <div style={{ fontSize: 11, color: '#64748B' }}>No UPS loads defined yet.</div>}
    </div>
  );
}

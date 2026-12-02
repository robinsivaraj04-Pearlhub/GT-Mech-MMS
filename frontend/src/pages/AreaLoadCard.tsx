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

// M&U Load Card → Area Load Card (mode 'load'): LV feeders by plant area, demand factor per feeder (0 = not in use), estimated load, areas / UPS loads.
// M&U Load Card → Consumption & Costing (mode 'cost'): energy (daily / monthly / yearly) and EWE cost of that estimated load, tariff & hours.

const NA = 'Not assigned';
const n0 = (x: number) => Math.round(x).toLocaleString('en-US');
const n1 = (x: number) => (Math.round(x * 10) / 10).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const n2 = (x: number) => x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const inp: React.CSSProperties = { padding: '6px 8px', border: '1px solid #CBD5E1', borderRadius: 6, fontSize: 12, background: '#fff' };
/** plant load categories: Raw Glass and Deprocessing Line by area; everything else is General Load (common to both) */
export const LOAD_CATS: { key: string; name: string; areas: string[] | null; color: string; bg: string }[] = [
  { key: 'raw', name: 'Raw Glass', areas: ['Batch Plant', 'Furnace', 'Rolling Machine', 'Lehr', 'Cutting Line'], color: '#B45309', bg: '#FFFBEB' },
  { key: 'dep', name: 'Deprocessing Line', areas: ['Solar Line', 'Green House'], color: '#0369A1', bg: '#F0F9FF' },
  { key: 'gen', name: 'General Load', areas: null, color: '#475569', bg: '#F8FAFC' },
];
export const catOf = (area: string) => LOAD_CATS.find(c => c.areas?.includes(area)) || LOAD_CATS[2];
const AREA_C = ['#2563EB', '#DC2626', '#7C3AED', '#D97706', '#0891B2', '#16A34A', '#DB2777', '#0D9488', '#CA8A04', '#4F46E5', '#64748B', '#9333EA', '#475569'];
const DF_OPTS = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];

/** area suggestion from the feeder name / load type (only for feeders without an area) */
export function suggestArea(f: { name: string; loadType: string }): string {
  const s = `${f.name} ${f.loadType === 'Utility Load' ? 'utility' : f.loadType === 'Capacitor Bank' ? 'capacitor' : ''}`;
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
  if (f.loadType === 'Building Load') return 'General - Light';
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
  redundant?: boolean }            // UPS+N1 feeder: counted in connected load, estimated load 0 (redundant supply)
export interface UpsLoad { name: string; area: string; kw: number }
type Edit = { area?: string; df?: number | null; upsLoads?: UpsLoad[] };
const UPS = 'UPS', UPSN1 = 'UPS+N1';

export default function AreaLoadCard({ mode = 'load' }: { mode?: 'load' | 'cost' }) {
  const { user } = useAuth();
  const isManager = user?.role === 'super_admin' || user?.role === 'manager' || user?.role === 'deputy_manager';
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
    if (area === UPSN1) return [{ ...base, est: 0, redundant: true }];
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
  const cats = LOAD_CATS.map(c => { const as = areas.filter(a => catOf(a.area).key === c.key);
    return { ...c, list: as, kw: as.reduce((s2, a) => s2 + a.kw, 0), est: as.reduce((s2, a) => s2 + a.est, 0), feeders: as.reduce((s2, a) => s2 + a.list.length, 0), kvar: as.reduce((s2, a) => s2 + a.kvar, 0) }; });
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
  const cost = mode === 'cost';
  const title = cost ? 'Consumption & Costing' : 'Area-wise Load Card';
  const fileBase = cost ? 'Consumption_Costing' : 'Area_Load_Card';
  const exportXl = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([...cats.map(c => { const e = kwhOf(c.est); return { Category: c.name, Areas: c.list.map(a => a.area).join(', '), Feeders: c.feeders, 'Connected kW': Math.round(c.kw * 10) / 10, 'Estimated kW': Math.round(c.est * 10) / 10,
      'Share of estimated %': Math.round(c.est / (totalEst || 1) * 1000) / 10, ...(cost ? { 'kWh / month': Math.round(e.month), 'AED / month': Math.round(aed(e.month)), 'AED / year': Math.round(aed(e.year)) } : {}) }; }),
      { Category: 'TOTAL', Areas: '', Feeders: rows.length, 'Connected kW': Math.round(total * 10) / 10, 'Estimated kW': Math.round(totalEst * 10) / 10, 'Share of estimated %': 100, ...(cost ? { 'kWh / month': Math.round(kwhOf(totalEst).month), 'AED / month': Math.round(aed(kwhOf(totalEst).month)), 'AED / year': Math.round(aed(kwhOf(totalEst).year)) } : {}) }]), 'Categories');
    if (!cost) {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([...areas.map(a => ({ Area: a.area, Feeders: a.list.length, Transformers: a.trs.join(', '), 'Connected kW': Math.round(a.kw * 10) / 10, 'Share %': Math.round(a.kw / (total || 1) * 1000) / 10, 'Estimated kW': Math.round(a.est * 10) / 10, 'Capacitor kVAr': a.kvar || '' })),
        { Area: 'TOTAL', Feeders: rows.length, Transformers: '', 'Connected kW': Math.round(total * 10) / 10, 'Share %': 100, 'Estimated kW': Math.round(totalEst * 10) / 10, 'Capacitor kVAr': areas.reduce((s2, a) => s2 + a.kvar, 0) }]), 'Area summary');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(areas.flatMap(a => a.list.map(r => ({ Area: a.area + (r.suggested ? ' (suggested)' : ''), Substation: r.ss, Transformer: r.tr, Feeder: r.code, Load: r.name + (r.via ? ` (via UPS ${r.via})` : ''), 'Load type': r.loadType, Priority: r.priority,
        Breaker: r.breaker, Cable: cableTxt(r.cable), 'Length m': r.lengthM || '', 'Connected kW': r.shownKw, 'Counted kW': r.kw, 'Demand factor': r.df, 'Estimated kW': Math.round(r.est * 10) / 10 })))), 'Area-wise feeders');
    } else {
      const line = (name: string, n: number, est: number) => { const e = kwhOf(est); return { Area: name, Feeders: n, 'Estimated kW': Math.round(est * 10) / 10,
        'kWh / day': Math.round(e.day), 'kWh / month': Math.round(e.month), 'kWh / year': Math.round(e.year), 'AED / day': Math.round(aed(e.day)), 'AED / month': Math.round(aed(e.month)), 'AED / year': Math.round(aed(e.year)) }; };
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([...areas.map(a => line(a.area, a.list.length, a.est)), line('TOTAL', rows.length, totalEst), {}, { Area: 'Basis', Feeders: basisTxt as any }]), 'Consumption & cost');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(areas.flatMap(a => a.list.map(r => { const e = kwhOf(r.est); return { Area: a.area, Transformer: r.tr, Feeder: r.code, Load: r.name, 'Estimated kW': Math.round(r.est * 10) / 10,
        'kWh / day': Math.round(e.day), 'kWh / month': Math.round(e.month), 'kWh / year': Math.round(e.year), 'AED / month': Math.round(aed(e.month)), 'AED / year': Math.round(aed(e.year)) }; }))), 'Feeder-wise');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet((st?.tariff || []).map(t => ({ Class: t.cls, 'Min kWh': t.min, 'Max kWh': t.max, 'Tariff (fils/kWh)': t.fils }))), 'EWE tariff');
    }
    XLSX.writeFile(wb, `${fileBase}_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };
  const exportPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.text(`${COMPANY_NAME} — ${title} (LV)`, 12, 14);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
    doc.text(`${COMPANY_LOC} · ${ss ? `Sub Station-${ss.slice(3)}` : 'Sub Station-1 + 2'} · connected ${n1(total)} kW · estimated ${n1(totalEst)} kW · printed ${new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}`, 12, 19.5);
    if (cost) doc.text(basisTxt, 12, 24);
    const bold = (n: number) => (d: any) => { if (d.section === 'body' && d.row.index === n) d.cell.styles.fontStyle = 'bold'; };
    autoTable(doc, { startY: cost ? 28 : 25, head: [cost ? ['Category', 'Areas', 'Feeders', 'Est. kW', 'Share %', 'kWh/month', 'AED/month', 'AED/year'] : ['Category', 'Areas', 'Feeders', 'Connected kW', 'Estimated kW', 'Share of est. %']],
      body: [...cats.map(c => cost ? [c.name, c.list.map(a => a.area).join(', '), c.feeders, n1(c.est), n1(c.est / (totalEst || 1) * 100), n0(kwhOf(c.est).month), n0(aed(kwhOf(c.est).month)), n0(aed(kwhOf(c.est).year))]
        : [c.name, c.list.map(a => a.area).join(', '), c.feeders, n1(c.kw), n1(c.est), n1(c.est / (totalEst || 1) * 100)]),
        cost ? ['TOTAL', '', rows.length, n1(totalEst), '100.0', n0(kwhOf(totalEst).month), n0(aed(kwhOf(totalEst).month)), n0(aed(kwhOf(totalEst).year))] : ['TOTAL', '', rows.length, n1(total), n1(totalEst), '100.0']],
      styles: { fontSize: 9, cellPadding: 1.8 }, headStyles: { fillColor: [120, 53, 15] }, columnStyles: { 0: { fontStyle: 'bold', cellWidth: 38 }, 1: { cellWidth: 90 } }, margin: { left: 12, right: 12 }, didParseCell: bold(cats.length) });
    const catEnd = (doc as any).lastAutoTable.finalY + 6;
    if (!cost) {
      autoTable(doc, { startY: catEnd, head: [['Area', 'Feeders', 'Transformers', 'Connected kW', 'Share %', 'Estimated kW']],
        body: [...areas.map(a => [a.area, a.list.length, a.trs.join(', '), n1(a.kw), n1(a.kw / (total || 1) * 100), n1(a.est)]), ['TOTAL', rows.length, '', n1(total), '100.0', n1(totalEst)]],
        styles: { fontSize: 8, cellPadding: 1.5 }, headStyles: { fillColor: [30, 64, 175] }, margin: { left: 12, right: 12 }, didParseCell: bold(areas.length) });
      for (const a of areas) {
        let y = (doc as any).lastAutoTable.finalY + 8; if (y > 180) { doc.addPage(); y = 14; }
        doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text(`${a.area} — connected ${n1(a.kw)} kW · estimated ${n1(a.est)} kW`, 12, y);
        autoTable(doc, { startY: y + 2, head: [['Transformer', 'Feeder', 'Load', 'Breaker', 'Cable', 'm', 'kW', 'DF', 'Est. kW']],
          body: [...a.list.map(r => [`${r.tr} (${r.ss})`, r.code, r.name + (r.via ? ` (via UPS ${r.via})` : '') + (r.suggested ? ' *' : ''), r.breaker, cableTxt(r.cable), r.lengthM || '', n1(r.kw), r.df.toFixed(1) + (r.df === 0 ? ' off' : ''), n1(r.est)]), ['', '', '', '', '', '', n1(a.kw), '', n1(a.est)]],
          styles: { fontSize: 7.2, cellPadding: 1.1 }, headStyles: { fillColor: [71, 85, 105] }, margin: { left: 12, right: 12 },
          columnStyles: { 0: { cellWidth: 22 }, 1: { cellWidth: 15 }, 2: { cellWidth: 62 }, 3: { cellWidth: 46 }, 4: { cellWidth: 62 }, 5: { cellWidth: 11 }, 6: { halign: 'right' }, 7: { halign: 'right' }, 8: { halign: 'right' } }, didParseCell: bold(a.list.length) });
      }
      if (nSug) doc.text('* area suggested from the feeder name — not yet confirmed', 12, Math.min(200, (doc as any).lastAutoTable.finalY + 6));
    } else {
      const sumRow = (name: string, n: number, est: number) => { const e = kwhOf(est); return [name, n, n1(est), n0(e.day), n0(e.month), n0(e.year), n0(aed(e.day)), n0(aed(e.month)), n0(aed(e.year))]; };
      autoTable(doc, { startY: catEnd, head: [['Area', 'Feeders', 'Est. kW', 'kWh/day', 'kWh/month', 'kWh/year', 'AED/day', 'AED/month', 'AED/year']],
        body: [...areas.map(a => sumRow(a.area, a.list.length, a.est)), sumRow('TOTAL', rows.length, totalEst)],
        styles: { fontSize: 8.5, cellPadding: 1.6, halign: 'right' }, columnStyles: { 0: { halign: 'left' } }, headStyles: { fillColor: [30, 64, 175], halign: 'right' }, margin: { left: 12, right: 12 }, didParseCell: bold(areas.length) });
      for (const a of areas) {
        let y = (doc as any).lastAutoTable.finalY + 8; if (y > 180) { doc.addPage(); y = 14; }
        doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text(`${a.area} — ${n0(kwhOf(a.est).month)} kWh · AED ${n0(aed(kwhOf(a.est).month))} per month`, 12, y);
        autoTable(doc, { startY: y + 2, head: [['Transformer', 'Feeder', 'Load', 'Est. kW', 'kWh/day', 'kWh/month', 'kWh/year', 'AED/month', 'AED/year']],
          body: [...a.list.map(r => { const e = kwhOf(r.est); return [`${r.tr} (${r.ss})`, r.code, r.name, n1(r.est), n0(e.day), n0(e.month), n0(e.year), n0(aed(e.month)), n0(aed(e.year))]; }),
            ['', '', 'Total', n1(a.est), n0(kwhOf(a.est).day), n0(kwhOf(a.est).month), n0(kwhOf(a.est).year), n0(aed(kwhOf(a.est).month)), n0(aed(kwhOf(a.est).year))]],
          styles: { fontSize: 7.5, cellPadding: 1.1, halign: 'right' }, headStyles: { fillColor: [71, 85, 105], halign: 'right' }, margin: { left: 12, right: 12 },
          columnStyles: { 0: { halign: 'left', cellWidth: 24 }, 1: { halign: 'left', cellWidth: 16 }, 2: { halign: 'left', cellWidth: 80 } }, didParseCell: bold(a.list.length) });
      }
      let y = (doc as any).lastAutoTable.finalY + 8; if (y > 165) { doc.addPage(); y = 14; }
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text('EWE tariff used', 12, y);
      autoTable(doc, { startY: y + 2, head: [['Class', 'Min kWh', 'Max kWh', 'Fils / kWh']], body: (st?.tariff || []).map(t => [t.cls, n0(t.min), n0(t.max), t.fils]), styles: { fontSize: 7.5, cellPadding: 1.1 }, tableWidth: 110, margin: { left: 12 } });
    }
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFontSize(8); doc.setTextColor(120); doc.text(`Page ${i} of ${pages}`, 267, 205); doc.setTextColor(0); }
    doc.save(`${fileBase}_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  if (loading) return <div className="glass-card" style={{ padding: 30, textAlign: 'center', color: '#64748B' }}>Loading…</div>;
  if (error || !st) return <div className="glass-card" style={{ padding: 30, textAlign: 'center', color: '#B91C1C' }}>{error}<div style={{ marginTop: 10 }}><button className="btn-secondary" onClick={load}>Retry</button></div></div>;
  const kpi = (l: string, v: string, sub: string, c: string) => <div key={l} className="glass-card" style={{ padding: '10px 14px', borderLeft: `4px solid ${c}` }}><div style={{ fontSize: 11, color: '#64748B', fontWeight: 600 }}>{l}</div><div style={{ fontSize: 20, fontWeight: 800 }}>{v}</div><div style={{ fontSize: 11, color: c, fontWeight: 700 }}>{sub}</div></div>;
  const P = { day: 'Daily', month: 'Monthly', year: 'Yearly' }[period];
  const setS = (k: keyof EnergySettings, v: any) => setSt(x => x ? { ...x, [k]: v } : x);
  const totE = kwhOf(totalEst);
  const th: React.CSSProperties = { textAlign: 'right' };
  const td: React.CSSProperties = { padding: '6px 8px' }, tdr: React.CSSProperties = { padding: '6px 8px', textAlign: 'right' };
  const nChanges = (cost ? 0 : pending.length) + (stDirty ? 1 : 0);
  const cols = cost ? 9 : 7;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="glass-card" style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ width: 42, height: 42, borderRadius: 12, background: cost ? '#FEE2E2' : '#DBEAFE', color: cost ? '#B91C1C' : '#1D4ED8', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{cost ? <Receipt size={22}/> : <LayoutGrid size={22}/>}</div>
        <div><div style={{ fontSize: 17, fontWeight: 800, color: '#1E293B' }}>{title}</div>
          <div style={{ fontSize: 12, color: '#64748B' }}>{cost
            ? 'Energy and EWE cost of the estimated load, by area · daily / monthly / yearly · load and demand factors come from the Area Load Card'
            : 'LV feeders grouped by plant area · connected load, demand factor per feeder (0 = not in use) and estimated load · click an area for its feeders'}</div></div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <button className="btn-secondary" onClick={exportXl} style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><Download size={13}/> Excel</button>
          <button className="btn-primary" onClick={exportPdf} style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><FileText size={13}/> PDF</button>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
        {cats.map(c => { const e = kwhOf(c.est), sh = c.est / (totalEst || 1) * 100; return <div key={c.key} className="glass-card" style={{ padding: '12px 16px', borderTop: `5px solid ${c.color}`, background: c.bg }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}><div style={{ fontSize: 15, fontWeight: 800, color: c.color }}>{c.name}</div><div style={{ marginLeft: 'auto', fontSize: 12, fontWeight: 800, color: c.color }}>{n1(sh)}%</div></div>
          <div style={{ fontSize: 11, color: '#64748B', minHeight: 15 }}>{c.areas ? c.areas.join(' · ') : 'Utilities, general light / AC / utilities, UPS, capacitor banks and other common loads'}</div>
          <div style={{ height: 6, background: '#E2E8F0', borderRadius: 3, margin: '8px 0' }}><div style={{ width: `${Math.min(100, sh)}%`, height: 6, borderRadius: 3, background: c.color }}/></div>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            {cost ? <>
              <div><div style={{ fontSize: 10, color: '#64748B', fontWeight: 700 }}>ESTIMATED</div><div style={{ fontSize: 18, fontWeight: 800 }}>{n0(c.est)} <span style={{ fontSize: 11 }}>kW</span></div></div>
              <div><div style={{ fontSize: 10, color: '#64748B', fontWeight: 700 }}>ENERGY / MONTH</div><div style={{ fontSize: 18, fontWeight: 800 }}>{n0(e.month)} <span style={{ fontSize: 11 }}>kWh</span></div></div>
              <div><div style={{ fontSize: 10, color: '#64748B', fontWeight: 700 }}>COST / MONTH</div><div style={{ fontSize: 18, fontWeight: 800, color: '#B91C1C' }}><span style={{ fontSize: 11 }}>AED</span> {n0(aed(e.month))}</div><div style={{ fontSize: 10, color: '#B91C1C' }}>AED {n0(aed(e.year))} / year</div></div>
            </> : <>
              <div><div style={{ fontSize: 10, color: '#64748B', fontWeight: 700 }}>CONNECTED</div><div style={{ fontSize: 18, fontWeight: 800 }}>{n0(c.kw)} <span style={{ fontSize: 11 }}>kW</span></div></div>
              <div><div style={{ fontSize: 10, color: '#64748B', fontWeight: 700 }}>ESTIMATED</div><div style={{ fontSize: 18, fontWeight: 800, color: '#6D28D9' }}>{n0(c.est)} <span style={{ fontSize: 11 }}>kW</span></div></div>
              <div><div style={{ fontSize: 10, color: '#64748B', fontWeight: 700 }}>FEEDERS</div><div style={{ fontSize: 18, fontWeight: 800 }}>{c.feeders}</div></div>
            </>}
          </div>
        </div>; })}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
        {!cost && kpi('Connected load', `${n0(total)} kW`, `${rows.length} feeders · ${areas.filter(a => a.area !== NA).length} areas`, '#1D4ED8')}
        {kpi('Estimated load', `${n0(totalEst)} kW`, cost ? `default demand factor ${defDf.toFixed(1)}` : `${nOff} feeder(s) not in use`, '#7C3AED')}
        {!cost && kpi('Transformers installed', `${n0(kvaInstalled)} kVA`, `estimated = ${n0(totalEst / 0.9 / (kvaInstalled || 1) * 100)}% of kVA`, '#15803D')}
        {!cost && kpi('Capacitor banks', `${n0(areas.reduce((s2, a) => s2 + a.kvar, 0))} kVAr`, 'power-factor correction', '#0891B2')}
        {!cost && kpi('Area to confirm', `${nSug + nNa}`, `${nSug} suggested · ${nNa} not assigned`, nSug + nNa ? '#D97706' : '#15803D')}
        {cost && kpi('Energy / day', `${n0(totE.day)} kWh`, `${H} h / day`, '#0891B2')}
        {cost && kpi('Energy / month', `${n0(totE.month)} kWh`, `${D} days / month`, '#0891B2')}
        {cost && kpi('EWE cost / month', `AED ${n0(aed(totE.month))}`, `AED ${n0(aed(totE.day))} / day`, '#DC2626')}
        {cost && kpi('EWE cost / year', `AED ${n0(aed(totE.year))}`, `${n0(totE.year)} kWh / year`, '#DC2626')}
        {cost && kpi('Tariff', `${st.method === 'class' ? bill.rate : n2(bill.rate)} fils/kWh`, `EWE class ${bill.cls} · ${st.classBasis} basis`, '#B45309')}
      </div>
      <div className="glass-card" style={{ padding: '10px 14px', display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', fontSize: 12 }}>
        <select value={ss} onChange={e => setSs(e.target.value)} style={inp}><option value="">Sub Station-1 + 2</option><option value="SS-1">Sub Station-1</option><option value="SS-2">Sub Station-2</option></select>
        {cost && <div style={{ display: 'flex', gap: 3, background: '#F1F5F9', padding: 3, borderRadius: 8 }}>{(['day', 'month', 'year'] as const).map(k => <button key={k} onClick={() => setPeriod(k)} style={{ padding: '5px 11px', borderRadius: 6, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 700, background: period === k ? '#fff' : 'transparent', color: period === k ? '#1E293B' : '#64748B' }}>{{ day: 'Daily', month: 'Monthly', year: 'Yearly' }[k]}</button>)}</div>}
        {cost && <button className="btn-secondary" onClick={() => setShowTariff(!showTariff)} style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><Receipt size={13}/> Tariff & hours</button>}
        {!cost && <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>Default demand factor <select value={st.defaultDf} disabled={!isManager} onChange={e => setS('defaultDf', Number(e.target.value))} style={{ ...inp, padding: '5px 6px' }}>{DF_OPTS.map(d => <option key={d} value={d}>{d.toFixed(1)}</option>)}</select></label>}
        <button className="btn-secondary" onClick={() => setOpen(open.size ? new Set() : new Set(areas.map(a => a.area)))} style={{ fontSize: 12 }}>{open.size ? 'Collapse all' : 'Expand all'}</button>
        {!cost && isManager && nSug > 0 && <button className="btn-secondary" onClick={acceptSuggestions} style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><Wand2 size={13}/> Accept {nSug} suggested areas</button>}
        {isManager && nChanges > 0 && <button className="btn-primary" disabled={saving} onClick={saveAll} style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><Save size={13}/>{saving ? 'Saving…' : `Save ${nChanges} change${nChanges > 1 ? 's' : ''}`}</button>}
        <div style={{ position: 'relative', marginLeft: 'auto' }}><Search size={13} style={{ position: 'absolute', left: 8, top: 9, color: '#94A3B8' }}/><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search load, feeder, TR…" style={{ ...inp, paddingLeft: 26, width: 210 }}/></div>
      </div>
      {cost && showTariff && <div className="glass-card" style={{ padding: 14, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16, fontSize: 12 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, alignContent: 'start' }}>
          <b style={{ gridColumn: '1 / -1', fontSize: 13 }}>Energy basis {!isManager && <span style={{ fontWeight: 400, color: '#64748B' }}>(view only)</span>}</b>
          <label>Operating hours / day<input type="number" min={0} max={24} value={st.hoursPerDay} disabled={!isManager} onChange={e => setS('hoursPerDay', Number(e.target.value) || 0)} style={{ ...inp, width: '100%' }}/></label>
          <label>Days / month<input type="number" min={1} max={31} value={st.daysPerMonth} disabled={!isManager} onChange={e => setS('daysPerMonth', Number(e.target.value) || 30)} style={{ ...inp, width: '100%' }}/></label>
          <label>Tariff class decided on<select value={st.classBasis} disabled={!isManager} onChange={e => setS('classBasis', e.target.value)} style={{ ...inp, width: '100%' }}><option value="monthly">Monthly consumption</option><option value="yearly">Yearly consumption</option></select></label>
          <label>Cost method<select value={st.method} disabled={!isManager} onChange={e => setS('method', e.target.value)} style={{ ...inp, width: '100%' }}><option value="class">Class rate on all units</option><option value="slab">Slab-wise (each band at its own rate)</option></select></label>
          <div style={{ gridColumn: '1 / -1', color: '#64748B' }}>The plant's total consumption sets the EWE class; once a limit is crossed every unit is charged at that class rate ({st.method === 'class' ? bill.rate : n2(bill.rate)} fils/kWh), and each area is costed at that rate.</div>
        </div>
        <div>
          <b style={{ fontSize: 13 }}>EWE tariff</b>
          <table className="data-table" style={{ fontSize: 12, width: '100%', marginTop: 6 }}>
            <thead><tr><th>Class</th><th style={th}>Min kWh</th><th style={th}>Max kWh</th><th style={th}>Fils / kWh</th></tr></thead>
            <tbody>{st.tariff.map((t, i) => <tr key={i} style={{ background: st.method === 'class' && t.cls === bill.cls && t.fils === bill.rate ? '#FEF3C7' : undefined }}>
              {(['cls', 'min', 'max', 'fils'] as const).map(k => <td key={k} style={k === 'cls' ? {} : th}>{isManager ? <input value={t[k]} type={k === 'cls' ? 'text' : 'number'} onChange={e => setS('tariff', st.tariff.map((x, j) => j === i ? { ...x, [k]: k === 'cls' ? e.target.value : Number(e.target.value) } : x))} style={{ ...inp, width: k === 'cls' ? 50 : 110, textAlign: k === 'cls' ? 'left' : 'right', padding: '3px 6px' }}/> : k === 'cls' ? t.cls : n0(t[k] as number)}</td>)}
            </tr>)}</tbody>
          </table>
        </div>
      </div>}
      <div className="glass-card" style={{ padding: 0, overflow: 'auto' }}>
        <table className="data-table" style={{ fontSize: 12, width: '100%', minWidth: cost ? 1050 : 860 }}>
          <thead>
            {cost ? <>
              <tr><th style={{ width: 28 }} rowSpan={2}/><th rowSpan={2}>Area</th><th rowSpan={2} style={th}>Feeders</th><th rowSpan={2} style={th}>Estimated kW</th>
                <th colSpan={3} style={{ textAlign: 'center', background: '#ECFEFF' }}>Energy kWh</th><th colSpan={3} style={{ textAlign: 'center', background: '#FEF2F2' }}>EWE cost AED</th></tr>
              <tr><th style={{ ...th, background: '#ECFEFF' }}>Daily</th><th style={{ ...th, background: '#ECFEFF' }}>Monthly</th><th style={{ ...th, background: '#ECFEFF' }}>Yearly</th><th style={{ ...th, background: '#FEF2F2' }}>Daily</th><th style={{ ...th, background: '#FEF2F2' }}>Monthly</th><th style={{ ...th, background: '#FEF2F2' }}>Yearly</th></tr>
            </> : <tr><th style={{ width: 28 }}/><th>Area</th><th style={th}>Feeders</th><th style={{ width: '28%' }}>Share of connected</th><th style={th}>Connected kW</th><th style={th}>Estimated kW</th><th style={th}>% of total est.</th></tr>}
          </thead>
          <tbody>
            {cats.flatMap(cat => cat.list.length ? [
              <tr key={'cat-' + cat.key}><td colSpan={cols + 1} style={{ background: cat.bg, borderLeft: `5px solid ${cat.color}`, padding: '8px 12px' }}>
                <span style={{ fontSize: 13, fontWeight: 800, color: cat.color, letterSpacing: 0.3 }}>{cat.name.toUpperCase()}</span>
                <span style={{ marginLeft: 10, fontSize: 11, color: '#64748B' }}>{cat.list.map(a => a.area).join(' · ')}</span></td></tr>,
              ...cat.list.map(a => ({ a, ai: areas.indexOf(a) })).flatMap(({ a, ai }) => { const op = open.has(a.area), c = a.area === NA ? '#94A3B8' : AREA_C[ai % AREA_C.length], e = kwhOf(a.est); return [
              <tr key={a.area} onClick={() => toggle(a.area)} style={{ cursor: 'pointer', background: op ? '#F8FAFC' : undefined }}>
                <td>{op ? <ChevronDown size={15}/> : <ChevronRight size={15}/>}</td>
                <td><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: c, marginRight: 8 }}/><b style={{ fontSize: 13 }}>{a.area}</b>{!cost && a.sug > 0 && <span style={{ marginLeft: 8, fontSize: 10, color: '#B45309', fontWeight: 700 }}>{a.sug} suggested</span>}<div style={{ fontSize: 10, color: '#64748B', marginLeft: 18 }}>{a.trs.join(', ')}</div></td>
                <td style={th}>{a.list.length}</td>
                {cost ? <>
                  <td style={{ ...th, fontWeight: 800, fontSize: 13 }}>{n1(a.est)}</td>
                  <td style={th}>{n0(e.day)}</td><td style={th}>{n0(e.month)}</td><td style={th}>{n0(e.year)}</td>
                  <td style={th}>{n0(aed(e.day))}</td><td style={{ ...th, fontWeight: 700 }}>{n0(aed(e.month))}</td><td style={th}>{n0(aed(e.year))}</td>
                </> : <>
                  <td><div style={{ display: 'flex', alignItems: 'center', gap: 6 }}><div style={{ flex: 1, height: 8, background: '#F1F5F9', borderRadius: 4 }}><div style={{ width: `${a.kw / max * 100}%`, height: 8, borderRadius: 4, background: c }}/></div><span style={{ width: 40, textAlign: 'right', fontSize: 11, color: '#475569' }}>{n1(a.kw / (total || 1) * 100)}%</span></div></td>
                  <td style={th}>{n1(a.kw)}{a.kvar ? <div style={{ fontSize: 10, color: '#0891B2' }}>{n0(a.kvar)} kVAr</div> : null}</td>
                  <td style={{ ...th, fontWeight: 800, fontSize: 13 }}>{n1(a.est)}</td>
                  <td style={th}>{n1(a.est / (totalEst || 1) * 100)}%</td>
                </>}
              </tr>,
              op && <tr key={a.area + '-d'}><td/><td colSpan={cols} style={{ padding: '4px 8px 12px' }}>
                {cost ? <table style={{ width: '100%', minWidth: 900, fontSize: 12, borderCollapse: 'collapse', background: '#fff', border: '1px solid #E2E8F0' }}>
                  <thead><tr style={{ background: '#F8FAFC', color: '#64748B', textAlign: 'left' }}>{['Transformer', 'Feeder', 'Load', 'Connected kW', 'Demand factor', 'Est. kW', `${P} kWh`, `${P} AED`].map(h => <th key={h} style={{ padding: '6px 8px', fontSize: 11, textAlign: /kW|kWh|AED|factor/.test(h) ? 'right' : 'left', minWidth: h === 'Load' ? 260 : undefined }}>{h}</th>)}</tr></thead>
                  <tbody>
                    {a.list.map(r => { const re = kwhOf(r.est)[period], off = r.df === 0 || !!r.redundant; return <tr key={r.panelId + r.code + (r.via ? '-u' + r.vIdx : '')} style={{ borderTop: '1px solid #F1F5F9', opacity: off ? 0.55 : 1, background: r.via ? '#F5F3FF' : undefined }}>
                      <td style={{ ...td, whiteSpace: 'nowrap' }}><b>{r.tr}</b> <span style={{ fontSize: 10, color: '#64748B' }}>{r.ss}</span></td><td style={td}>{r.code}</td>
                      <td style={td}>{r.name}{r.via && <div style={{ fontSize: 10, color: '#6D28D9', fontWeight: 700 }}>via UPS · {r.via}</div>}{r.redundant && <div style={{ fontSize: 10, color: '#6D28D9' }}>N+1 redundant — estimated 0</div>}</td>
                      <td style={tdr}>{n1(r.kw)}</td><td style={{ ...tdr, color: off ? '#B91C1C' : undefined }}>{r.redundant ? '0 — N+1 standby' : off ? '0 — not in use' : r.df.toFixed(1)}</td>
                      <td style={{ ...tdr, fontWeight: 700 }}>{n1(r.est)}</td><td style={tdr}>{n0(re)}</td><td style={{ ...tdr, fontWeight: 700 }}>{n0(aed(re))}</td>
                    </tr>; })}
                    <tr style={{ background: '#F8FAFC', fontWeight: 800 }}><td colSpan={3} style={{ ...td, textAlign: 'right' }}>{a.area} total</td><td style={tdr}>{n1(a.kw)}</td><td/><td style={tdr}>{n1(a.est)}</td><td style={tdr}>{n0(kwhOf(a.est)[period])}</td><td style={tdr}>{n0(aed(kwhOf(a.est)[period]))}</td></tr>
                  </tbody>
                </table>
                : <table style={{ width: '100%', minWidth: isManager ? 1380 : 1220, fontSize: 12, borderCollapse: 'collapse', background: '#fff', border: '1px solid #E2E8F0' }}>
                  <thead><tr style={{ background: '#F8FAFC', color: '#64748B', textAlign: 'left' }}>{['Transformer', 'Feeder', 'Load', 'Breaker', 'Cable', 'm', 'Connected kW', 'Demand factor', 'Est. kW', ...(isManager ? ['Area'] : [])].map(h => <th key={h} style={{ padding: '6px 8px', fontSize: 11, textAlign: /kW|^m$/.test(h) ? 'right' : 'left', minWidth: ({ Load: 250, Breaker: 190, Cable: 230, Transformer: 80 } as Record<string, number>)[h] }}>{h}</th>)}</tr></thead>
                  <tbody>
                    {a.list.map(r => { const sc = splitCable(r.cable), off = r.df === 0 || !!r.redundant, ed = isManager && !r.via && !r.redundant; return [<tr key={r.panelId + r.code + (r.via ? '-u' + r.vIdx : '')} style={{ borderTop: '1px solid #F1F5F9', opacity: off ? 0.55 : 1, background: r.via ? '#F5F3FF' : undefined }}>
                      <td style={{ ...td, whiteSpace: 'nowrap' }}><b>{r.tr}</b> <span style={{ fontSize: 10, color: '#64748B' }}>{r.ss}</span></td>
                      <td style={td}>{r.code}</td>
                      <td style={td}>{r.name}{r.suggested && <span style={{ marginLeft: 6, fontSize: 10, color: '#B45309', fontWeight: 700 }}>area suggested</span>}
                        {r.via ? <div style={{ fontSize: 10, color: '#6D28D9', fontWeight: 700 }}>via UPS · {r.via}</div> : <div style={{ fontSize: 10, color: r.priority === 'Critical' ? '#B91C1C' : '#64748B' }}>{r.loadType} · {r.priority}</div>}
                        {r.redundant && <div style={{ fontSize: 10, color: '#6D28D9', fontWeight: 700 }}>N+1 redundant supply — counted in connected load, estimated load 0</div>}
                        {r.ups && <div style={{ fontSize: 10, color: '#6D28D9', fontWeight: 700 }}>{r.kw === 0 && r.shownKw !== 0 || r.ups.some(l => l.name || l.kw) ? `UPS load ${n1(r.ups.reduce((s2, l) => s2 + (Number(l.kw) || 0), 0))} kW counted in its areas (feeder ${n1(r.shownKw)} kW not counted)` : 'UPS loads not defined yet — feeder kW counted here'}</div>}</td>
                      <td style={td}>{r.breaker}</td>
                      <td style={{ ...td, fontSize: 11 }}>{sc.power && <div>{powerSpec(sc.power)}</div>}{sc.earth && <div style={{ color: '#15803D' }}>{earthSpec(sc.earth)}</div>}</td>
                      <td style={tdr}>{r.lengthM || ''}</td>
                      <td style={tdr}>{r.shownKw ? n1(r.shownKw) : r.kvar ? `${r.kvar} kVAr` : '0'}{r.shownKw !== r.kw && <div style={{ fontSize: 10, color: '#6D28D9' }}>counted {n1(r.kw)}</div>}</td>
                      <td style={td} onClick={e => e.stopPropagation()}>{ed
                        ? <select value={edits[`${r.panelId}|${r.code}`]?.df === null ? '' : r.dfOwn ? String(r.df) : ''} onChange={e => setEdit(r, { df: e.target.value === '' ? null : Number(e.target.value) })} style={{ ...inp, padding: '4px 6px', minWidth: 120, color: off ? '#B91C1C' : undefined, fontWeight: r.dfOwn ? 700 : 400 }}>
                            <option value="">Default ({defDf.toFixed(1)})</option>{DF_OPTS.map(d => <option key={d} value={String(d)}>{d === 0 ? '0 — not in use' : d.toFixed(1)}</option>)}</select>
                        : <span style={{ color: off ? '#B91C1C' : undefined, fontWeight: r.dfOwn ? 700 : 400 }}>{r.redundant ? '0 — N+1 standby' : off ? '0 — not in use' : r.df.toFixed(1)}{!r.dfOwn && ' (default)'}</span>}</td>
                      <td style={{ ...tdr, fontWeight: 700 }}>{n1(r.est)}</td>
                      {isManager && <td style={td} onClick={e => e.stopPropagation()}>{r.via ? <span style={{ fontSize: 11, color: '#6D28D9' }}>edit on the UPS feeder</span> : <select value={edits[`${r.panelId}|${r.code}`]?.area ?? r.saved} onChange={e => setEdit(r, { area: e.target.value })} style={{ ...inp, padding: '4px 6px', minWidth: 150 }}>
                        <option value="">{r.suggested ? `— (suggested: ${r.area})` : '— not assigned —'}</option>{[...new Set([...LV_AREAS, ...(r.saved ? [r.saved] : [])])].map(o => <option key={o}>{o}</option>)}</select>}</td>}
                    </tr>, r.ups && <tr key={r.panelId + r.code + '-ups'}><td/><td colSpan={isManager ? 9 : 8} style={{ padding: '2px 8px 10px' }}><UpsEditor loads={r.ups} ro={!isManager} onChange={l => setEdit(r, { upsLoads: l })}/></td></tr>]; })}
                    <tr style={{ background: '#F8FAFC', fontWeight: 800 }}><td colSpan={6} style={{ ...td, textAlign: 'right' }}>{a.area} total</td><td style={tdr}>{n1(a.kw)}</td><td/><td style={tdr}>{n1(a.est)}</td>{isManager && <td/>}</tr>
                  </tbody>
                </table>}
              </td></tr>,
            ]; }),
              (() => { const e = kwhOf(cat.est); return <tr key={'catsum-' + cat.key} style={{ background: cat.bg, fontWeight: 800, borderBottom: `2px solid ${cat.color}` }}><td/><td style={{ color: cat.color }}>{cat.name} total</td><td style={th}>{cat.feeders}</td>
                {cost ? <><td style={th}>{n1(cat.est)}</td><td style={th}>{n0(e.day)}</td><td style={th}>{n0(e.month)}</td><td style={th}>{n0(e.year)}</td><td style={th}>{n0(aed(e.day))}</td><td style={th}>{n0(aed(e.month))}</td><td style={th}>{n0(aed(e.year))}</td></>
                  : <><td><span style={{ fontSize: 11, color: '#475569' }}>{n1(cat.kw / (total || 1) * 100)}% of connected</span></td><td style={th}>{n1(cat.kw)}</td><td style={th}>{n1(cat.est)}</td><td style={th}>{n1(cat.est / (totalEst || 1) * 100)}%</td></>}</tr>; })(),
            ] : [])}
            <tr style={{ background: '#EFF6FF', fontWeight: 800, fontSize: 13 }}><td/><td>TOTAL{cost ? '' : ' LOAD'}<div style={{ fontSize: 10, color: '#64748B', fontWeight: 600 }}>{[...new Set(rows.map(r => r.tr))].length} transformers</div></td><td style={th}>{rows.length}</td>
              {cost ? <><td style={th}>{n1(totalEst)}</td><td style={th}>{n0(totE.day)}</td><td style={th}>{n0(totE.month)}</td><td style={th}>{n0(totE.year)}</td><td style={th}>{n0(aed(totE.day))}</td><td style={th}>{n0(aed(totE.month))}</td><td style={th}>{n0(aed(totE.year))}</td></>
                : <><td/><td style={th}>{n1(total)}</td><td style={th}>{n1(totalEst)}</td><td style={th}>100.0%</td></>}</tr>
          </tbody>
        </table>
        {cost && <div style={{ padding: '8px 14px', fontSize: 11, color: '#64748B' }}>Basis: {basisTxt}{ss ? ' · tariff class from the whole plant' : ''}.</div>}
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

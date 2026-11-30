// Electrical components per breaker / feeder (HV + LV panels) and the project BOM built from them.
// A feeder without saved components gets defaults worked out from its SLD data (breaker, ELR, isolator, cable, capacitor…);
// make / model are blank until entered.

export interface Comp { item: string; spec: string; make: string; model: string; qty: number; unit: 'nos' | 'm' | 'set' }
export const COMP_ITEMS = ['ACB', 'MCCB', 'MCB', 'VCB', 'HV incomer panel (VCB)', 'HV feeder panel (VCB)', 'HV bus section panel (VCB)', 'RMU', 'Current transformer', 'Protection relay',
  'Energy meter', 'Earth leakage relay (ELR) + CBCT', 'ELCB', 'Shunt trip coil', 'Isolator (at load)', 'Contactor', 'Power cable', 'Earth cable (ECC)', 'HV cable', 'Cable gland', 'Cable lug',
  'Capacitor bank', 'Transformer', 'DG set', 'Busbar', 'Other'];
const c = (item: string, spec: string, qty = 1, unit: Comp['unit'] = 'nos'): Comp => ({ item, spec, make: '', model: '', qty, unit });

export function parseBreaker(s: string) {
  const type = (s.match(/\b(ACB|MCCB|MCB|VCB)\b/) || [])[1] || '';
  const ratingA = Number((s.match(/(\d+)\s*A\b/) || [])[1] || 0);
  const poles = (s.match(/\b(TP|4P|3P|DP|SP|TPN)\b/) || [])[1] || '';
  const ka = Number((s.match(/(\d+(?:\.\d+)?)\s*kA/) || [])[1] || 0);
  return { type, ratingA, poles, ka };
}
/** "2×4C×185 + 2×1C×95 ECC" → power "2×4C×185", earth "2×1C×95" */
export function splitCable(cable: string): { power: string; earth: string } {
  const parts = String(cable || '').replace(/\s*from .*$/i, '').split('+').map(x => x.trim()).filter(Boolean);
  const clean = (x: string) => x.replace(/\s*(ECC|XLPE|CU\b|sq\.?\s*mm|mm²|,).*$/i, '').trim();
  return { power: parts.filter(x => !/ECC/i.test(x)).map(clean).join(' + '), earth: parts.filter(x => /ECC/i.test(x)).map(clean).join(' + ') };
}
export const joinCable = (power: string, earth: string) => [power.trim(), earth.trim() ? `${earth.trim()} ECC` : ''].filter(Boolean).join(' + ');
const fmtSize = (x: string) => x.split('+').map(p => p.trim().replace(/\s*[×x]\s*/g, '×').replace(/^(\d+)×(?=\d+C)/, '$1 × ') + ' mm²').join(' + ');
/** full SLD wording: "2 × 4C×185 mm² XLPE/PVC/SWA/CU" */
export const powerSpec = (power: string) => power ? `${fmtSize(power)} ${cableType(power)}` : '';
/** full SLD wording: "2 × 1C×95 mm² CU, YG, ECC" */
export const earthSpec = (earth: string) => earth ? `${fmtSize(earth)} CU, YG, ECC` : '';
const cableType = (cable: string) => { const cores = [...cable.matchAll(/(\d+)\s*C\b/g)].map(m => m[1]); return cores.length && cores.every(x => x === '1') ? 'XLPE/PVC/CU' : 'XLPE/PVC/SWA/CU'; };

/** Breaker + accessories + isolator + cable + capacitor for one LV feeder / incomer / coupler */
export function defaultLvComps(x: { breaker?: string; ratingA?: number; name?: string; cable?: string; lengthM?: number; kvar?: number; loadType?: string }): Comp[] {
  const out: Comp[] = [];
  const brk = String(x.breaker || '');
  const main = brk.split(/,\s*(?=ELR|ELCB)|·/)[0].trim();
  const p = parseBreaker(main);
  if (p.type) {
    const extra = (main.match(/\(([^)]*)\)/) || [])[1];
    out.push(c(p.type, `${p.ratingA || x.ratingA || ''} A ${p.poles}${p.ka ? `, ${p.ka} kA` : ''}${extra ? `, ${extra}` : ''}`.replace(/\s+,/g, ',')));
  }
  if (/ELR/.test(brk)) out.push(c('Earth leakage relay (ELR) + CBCT', /no trip/i.test(brk) ? 'Alarm only (no trip)' : 'With shunt trip'));
  if (/shunt trip/i.test(brk)) out.push(c('Shunt trip coil', `For ${p.type || 'breaker'} ${p.ratingA || ''} A`.trim()));
  const elcb = brk.match(/ELCB\s*([\d]+\s*A\s*\/\s*\d+\s*mA)/);
  if (elcb) out.push(c('ELCB', `4P ${elcb[1].replace(/\s+/g, ' ')}`));
  const iso = String(x.name || '').match(/(\d+)\s*A\s*(?:3PH\s*)?4P\s*isolator(\s*WP)?/i);
  if (iso) out.push(c('Isolator (at load)', `${iso[1]} A 4P${iso[2] ? ', weatherproof' : ''}`));
  const cable = String(x.cable || (brk.split('·')[1] || '')).trim();
  const sc = splitCable(cable), L = Number(x.lengthM) || 0;
  if (sc.power) out.push(c('Power cable', powerSpec(sc.power), L, 'm'));
  if (sc.earth) out.push(c('Earth cable (ECC)', earthSpec(sc.earth), L, 'm'));
  if (x.kvar || /^capacitor bank$/i.test(x.loadType || '')) out.push(c('Capacitor bank', `${x.kvar ? x.kvar + ' kVAr' : 'kVAr ?'}, detuned with harmonic filter, ventilation / cooling`));
  return out;
}
/** HV panel components */
export function defaultHvComps(kind: 'incomer' | 'feeder' | 'coupler', x: any, faultKa = 31.5, kv = 11): Comp[] {
  if (kind === 'incomer') return [c('HV incomer panel (VCB)', `${kv} kV, ${faultKa} kA`), c('Current transformer', x.ctRatio, 3), c('Protection relay', 'O/C + E/F'), c('Energy meter', 'Multifunction'),
    c('RMU', x.rmu || ''), c('HV cable', x.cable || '', 0, 'm')];
  if (kind === 'coupler') return [c('HV bus section panel (VCB)', `${kv} kV, ${faultKa} kA`), c('Current transformer', x.ctRatio, 3), c('Protection relay', 'O/C + E/F')];
  return [c('HV feeder panel (VCB)', `${kv} kV, ${faultKa} kA${x.spare ? ', spare' : ''}`), c('Current transformer', x.ctRatio, 3), c('Protection relay', 'O/C + E/F'),
    ...(x.transformer ? [c('Transformer', `${x.kva} kVA, ${x.ratio || '11 / 0.433 kV'}`), c('HV cable', `To ${x.transformer}`, 0, 'm')] : [])];
}
export const compsOf = (x: { components?: Comp[] }, def: () => Comp[]) => x.components && x.components.length ? x.components : def();

// ── project BOM ──
/** where a BOM line comes from, so it can be edited / deleted at the source (fixed = busbar / DG lines, not editable) */
export interface BomRef { kind: 'hvInc' | 'hvCpl' | 'hvFdr' | 'lvInc' | 'lvCpl' | 'lvFdr' | 'fixed'; panelId?: string; idx: number; ci: number }
export interface BomRow { area: 'HV' | 'LV'; panel: string; substation: string; point: string; pointName: string; comp: Comp; ref: BomRef }
const HV_ARR: Record<string, string> = { hvInc: 'incomers', hvCpl: 'couplers', hvFdr: 'feeders' }, LV_ARR: Record<string, string> = { lvInc: 'incomers', lvCpl: 'couplers', lvFdr: 'feeders' };
const hvDefault = (hv: any, kind: string, x: any) => defaultHvComps(kind === 'hvInc' ? 'incomer' : kind === 'hvCpl' ? 'coupler' : 'feeder', x, hv.buses?.[0]?.faultKa || 31.5, hv.voltageKv || 11);
export function bomRows(hv: any, lv: any): BomRow[] {
  const rows: BomRow[] = [];
  if (hv) {
    const P = `${hv.voltageKv || 11} kV switching station`;
    (['hvInc', 'hvCpl', 'hvFdr'] as const).forEach(kind => (hv[HV_ARR[kind]] || []).forEach((x: any, idx: number) =>
      compsOf(x, () => hvDefault(hv, kind, x)).forEach((comp, ci) => rows.push({ area: 'HV', panel: P, substation: kind === 'hvFdr' ? (x.substation || 'HV') : 'HV', point: x.code || x.id, pointName: x.name, comp, ref: { kind, idx, ci } }))));
  }
  (lv?.panels || []).filter((p: any) => p.configured).forEach((p: any) => {
    const base = { area: 'LV' as const, panel: `${p.name} (${p.transformer})`, substation: p.substation };
    if (p.busbar) rows.push({ ...base, point: 'BUS', pointName: 'Main busbar', comp: c('Busbar', p.busbar), ref: { kind: 'fixed', panelId: p.id, idx: 0, ci: 0 } });
    if (p.dg) rows.push({ ...base, point: 'DG', pointName: p.dgName || 'DG', comp: c('DG set', `${p.dgKva || '?'} kVA, ${p.volts || 415} V`), ref: { kind: 'fixed', panelId: p.id, idx: 0, ci: 0 } });
    (['lvInc', 'lvCpl', 'lvFdr'] as const).forEach(kind => (p[LV_ARR[kind]] || []).forEach((x: any, idx: number) =>
      compsOf(x, () => defaultLvComps(x)).forEach((comp, ci) => rows.push({ ...base, point: x.code || x.id, pointName: x.name, comp, ref: { kind, panelId: p.id, idx, ci } }))));
  });
  return rows;
}
/** apply a change to the given BOM lines at their source: fn returns the new component, or null to delete it.
 *  Returns the updated HV layout (or null if unchanged) and the LV panels that changed. */
export function applyBomEdit(hv: any, lv: any, targets: BomRow[], fn: (c: Comp, t: BomRow) => Comp | null): { hv: any | null; lvPanels: any[] } {
  const H = hv ? JSON.parse(JSON.stringify(hv)) : null, panels: any[] = JSON.parse(JSON.stringify(lv?.panels || []));
  const touched = new Map<any, { list: (Comp | null)[] }>(), lvChanged = new Set<string>(); let hvChanged = false;
  targets.filter(t => t.ref.kind !== 'fixed').forEach(t => {
    const r = t.ref; let obj: any;
    if (r.kind.startsWith('hv')) { obj = H?.[HV_ARR[r.kind]]?.[r.idx]; hvChanged = true; }
    else { const p = panels.find(x => x.id === r.panelId); obj = p?.[LV_ARR[r.kind]]?.[r.idx]; if (p) lvChanged.add(p.id); }
    if (!obj) return;
    let e = touched.get(obj);
    if (!e) { e = { list: JSON.parse(JSON.stringify(compsOf(obj, () => r.kind.startsWith('hv') ? hvDefault(H, r.kind, obj) : defaultLvComps(obj)))) }; touched.set(obj, e); }
    if (e.list[r.ci]) e.list[r.ci] = fn(e.list[r.ci] as Comp, t);
  });
  touched.forEach((e, obj) => { obj.components = e.list.filter(Boolean); });
  return { hv: hvChanged ? H : null, lvPanels: panels.filter(p => lvChanged.has(p.id)) };
}
export interface BomGroup { item: string; spec: string; make: string; model: string; unit: string; qty: number; count: number; where: string[]; area: string; rows: BomRow[] }
export function groupBom(rows: BomRow[]): BomGroup[] {
  const m = new Map<string, BomGroup>();
  rows.forEach(r => {
    const k = [r.comp.item, r.comp.spec, r.comp.make, r.comp.model, r.comp.unit].join('|');
    const g = m.get(k) || { item: r.comp.item, spec: r.comp.spec, make: r.comp.make, model: r.comp.model, unit: r.comp.unit, qty: 0, count: 0, where: [], area: r.area, rows: [] };
    g.qty += Number(r.comp.qty) || 0; g.count += 1; g.where.push(`${r.panel.replace(/ \(.*\)$/, '')} ${r.point}`); g.rows.push(r);
    if (g.area !== r.area) g.area = 'HV + LV';
    m.set(k, g);
  });
  return [...m.values()];
}
export const isBreaker = (item: string) => /^(ACB|MCCB|MCB|VCB)$|panel \(VCB\)/.test(item);
const ratingOf = (spec: string) => Number((spec.match(/(\d+)\s*A\b/) || [])[1] || 0);
export const sortGroups = (a: BomGroup, b: BomGroup) => a.item.localeCompare(b.item) || ratingOf(b.spec) - ratingOf(a.spec) || a.spec.localeCompare(b.spec);

/** cable by size: "2 × 4C×185 mm²" over L m → 4C×185: 2L (power and earth cables kept apart) */
export function cableBySize(rows: BomRow[]) {
  const m = new Map<string, { size: string; cores: number; mm2: number; ecc: boolean; metres: number; runs: number; where: string[] }>();
  rows.filter(r => r.comp.unit === 'm' && /cable/i.test(r.comp.item)).forEach(r => {
    const L = Number(r.comp.qty) || 0, spec = r.comp.spec, earthItem = /earth/i.test(r.comp.item), hv = r.comp.item === 'HV cable';
    const runsWord = Number((spec.match(/(\d+)\s*runs?/i) || [])[1] || 0);
    spec.split('+').forEach(part => {
      const x = part.match(/(?:(\d+)\s*[×x]\s*)?(\d+)\s*C\s*[×x]\s*(\d+)/i); if (!x) return;
      const runs = Number(x[1] || runsWord || 1), cores = Number(x[2]), mm2 = Number(x[3]), ecc = earthItem || /ECC/i.test(part);
      const key = `${cores}C × ${mm2} mm² ${ecc ? 'CU, YG, ECC' : hv ? 'XLPE, 11 kV' : cores === 1 ? 'XLPE/PVC/CU' : 'XLPE/PVC/SWA/CU'}`;
      const g = m.get(key) || { size: key, cores, mm2, ecc, metres: 0, runs: 0, where: [] };
      g.metres += runs * L; g.runs += runs; g.where.push(`${r.panel.replace(/ \(.*\)$/, '')} ${r.point}${L ? '' : ' (length ?)'}`); m.set(key, g);
    });
  });
  return [...m.values()].sort((a, b) => a.cores - b.cores || b.mm2 - a.mm2 || Number(a.ecc) - Number(b.ecc));
}

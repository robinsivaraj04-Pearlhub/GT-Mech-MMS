import { useEffect, useMemo, useState } from 'react';
import { Zap, Plus, Trash2, RotateCcw, Save, AlertTriangle, CheckCircle2, Power, Settings2, Activity, FileText, Share2 } from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { COMPANY_NAME, COMPANY_LOC } from '../config/dept';
import { apiFetch } from '../utils/api';
import { useAuth } from '../context/AuthContext';
import { compsOf, defaultHvComps, type Comp } from '../utils/electricalBom';
import { lvByTransformer, sumPrio, prioOf, PRIOS, type Prio, type PrioKw, type LvTrLoad } from '../utils/lvLoad';
import ComponentEditor, { compSummary } from '../components/energy/ComponentEditor';

// Energy → HV Load Card: 11 kV switching station (3 EWE incomers, 3 bus sections, 2 bus couplers, outgoing feeders)
// Readings per incomer / feeder, bus totals, incomer-failure → bus-coupler transfer study, feeder load types.

interface Bus { id: string; name: string; ratingA: number; faultKa: number }
interface Incomer { id: string; code: string; name: string; bus: string; rmu: string; cable: string; ctRatio: string; capacityA: number; tclKw: number; mdlKw: number; components?: Comp[] }
interface Coupler { id: string; name: string; between: [string, string]; ctRatio: string; normally: string; components?: Comp[] }
interface Feeder { code: string; name: string; bus: string; transformer: string; kva: number; ratio: string; lvPanel: string; tclKw: number; df: number; mdlKw: number; loadType: string; priority: string; area: string; spare: boolean; ctRatio: string; substation?: string; dg?: boolean; components?: Comp[] }
interface Cfg { voltageKv: number; pf: number; drawing: string; totalTclKw: number; totalMdlKw: number; buses: Bus[]; incomers: Incomer[]; couplers: Coupler[]; feeders: Feeder[]; updatedBy?: string; updatedAt?: string }
export interface Val { a?: number; kw?: number; pf?: number; kwh?: number }
interface Reading { id: string; at: string; shift: string; takenBy: string; busKv: Record<string, number>; incomers: Record<string, Val>; feeders: Record<string, Val>; couplers: Record<string, string>; remarks: string; recordedBy: string; recordedById: string }

export const LOAD_TYPES = ['Mixed LV distribution', 'Process / production line', 'Furnace / melting', 'Glass processing machines', 'HVAC / chillers', 'Air compressors', 'Pumps / cooling water',
  'Lighting & small power', 'Utilities (mixed)', 'Office / admin building', 'Warehouse / stores', 'Auxiliary / station supply', 'HV motor (direct)', 'Capacitor bank', 'Spare', 'Other'];
export const PRIORITIES = ['Critical', 'Essential', 'Non-essential'];
export const PRI_C: Record<string, [string, string]> = { Critical: ['#FEE2E2', '#B91C1C'], Essential: ['#DBEAFE', '#1D4ED8'], 'Non-essential': ['#F1F5F9', '#475569'] };
export const SQ3 = Math.sqrt(3);
export const n0 = (x: number) => Math.round(x).toLocaleString('en-US');
export const n1 = (x: number) => (Math.round(x * 10) / 10).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const fmtDT = (s?: string) => s ? new Date(s).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
export const localNow = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
export const pctC = (p: number) => p > 100 ? '#DC2626' : p > 85 ? '#D97706' : '#15803D';
export const chip = (t: string, [bg, c]: [string, string]) => <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 7px', borderRadius: 10, background: bg, color: c, whiteSpace: 'nowrap' }}>{t}</span>;
export const btn = (bg: string, bd: string, c: string): React.CSSProperties => ({ padding: '4px 9px', borderRadius: 6, border: `1px solid ${bd}`, background: bg, color: c, cursor: 'pointer', fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 });
export const inp: React.CSSProperties = { padding: '5px 7px', border: '1px solid #CBD5E1', borderRadius: 6, fontSize: 12, width: '100%', boxSizing: 'border-box', background: '#fff' };

/** kW of a reading point: entered kW, else √3·kV·A·PF */
export const kwOf = (v: Val | undefined, kv: number, pf: number): number | undefined => v?.kw !== undefined ? v.kw : v?.a !== undefined ? SQ3 * kv * v.a * (v.pf ?? pf) : undefined;
export const ampOf = (kw: number, kv: number, pf: number) => kw / (SQ3 * kv * pf);

// ── Bus-transfer study ───────────────────────────────────────────────
interface Group { buses: string[]; healthy: Incomer[]; loadKw: number; shedKw: number; status: 'ok' | 'dead' | 'parallel'; fedBy?: Incomer; amps: number; pct: number }
interface Study { groups: Group[]; busGroup: Record<string, Group>; flows: Record<string, number>; supplied: number; lost: number; shed: number; overload: number; maxPct: number; parallel: boolean }
function study(cfg: Cfg, failed: Set<string>, closed: Set<string>, load: (f: Feeder) => number, shed: Set<string>): Study {
  const adj: Record<string, string[]> = Object.fromEntries(cfg.buses.map(b => [b.id, []]));
  cfg.couplers.filter(c => closed.has(c.id)).forEach(c => { adj[c.between[0]]?.push(c.between[1]); adj[c.between[1]]?.push(c.between[0]); });
  const seen = new Set<string>(), groups: Group[] = [], busGroup: Record<string, Group> = {};
  const busLoad = (b: string) => cfg.feeders.filter(f => f.bus === b && !shed.has(f.code)).reduce((s, f) => s + load(f), 0);
  for (const b of cfg.buses) {
    if (seen.has(b.id)) continue;
    const comp: string[] = [], q = [b.id]; seen.add(b.id);
    while (q.length) { const x = q.shift()!; comp.push(x); (adj[x] || []).forEach(y => { if (!seen.has(y)) { seen.add(y); q.push(y); } }); }
    const healthy = cfg.incomers.filter(i => comp.includes(i.bus) && !failed.has(i.id));
    const loadKw = comp.reduce((s, x) => s + busLoad(x), 0);
    const shedKw = cfg.feeders.filter(f => comp.includes(f.bus) && shed.has(f.code)).reduce((s, f) => s + load(f), 0);
    const fedBy = healthy.length === 1 ? healthy[0] : undefined;
    const amps = ampOf(loadKw, cfg.voltageKv, cfg.pf), pct = fedBy ? amps / (fedBy.capacityA || 1) * 100 : 0;
    const g: Group = { buses: comp, healthy, loadKw, shedKw, status: healthy.length === 0 ? 'dead' : healthy.length > 1 ? 'parallel' : 'ok', fedBy, amps, pct };
    groups.push(g); comp.forEach(x => busGroup[x] = g);
  }
  // power through each closed coupler = load on the side away from the feeding incomer
  const flows: Record<string, number> = {};
  cfg.couplers.filter(c => closed.has(c.id)).forEach(c => {
    const g = busGroup[c.between[0]]; if (!g?.fedBy) return;
    const side = new Set<string>([c.between[0]]), q = [c.between[0]];
    while (q.length) { const x = q.shift()!; (adj[x] || []).forEach(y => { if (side.has(y)) return; if ((x === c.between[0] && y === c.between[1]) || (x === c.between[1] && y === c.between[0])) return; side.add(y); q.push(y); }); }
    const far = side.has(g.fedBy.bus) ? g.buses.filter(b => !side.has(b)) : [...side];
    flows[c.id] = far.reduce((s, b) => s + busLoad(b), 0);
  });
  const supplied = groups.filter(g => g.status === 'ok').reduce((s, g) => s + g.loadKw, 0);
  const lost = groups.filter(g => g.status === 'dead').reduce((s, g) => s + g.loadKw, 0);
  const overload = groups.filter(g => g.status === 'ok').reduce((s, g) => s + Math.max(0, g.amps - (g.fedBy!.capacityA || 0)), 0);
  return { groups, busGroup, flows, supplied, lost, shed: groups.reduce((s, g) => s + g.shedKw, 0), overload, maxPct: Math.max(0, ...groups.map(g => g.pct)), parallel: groups.some(g => g.status === 'parallel') };
}
/** best coupler arrangement for a failure: no paralleling, least load lost, least overload, lowest loading, fewest couplers closed */
function bestCouplers(cfg: Cfg, failed: Set<string>, load: (f: Feeder) => number, shed: Set<string>): Set<string> {
  const ids = cfg.couplers.map(c => c.id); let best: { set: Set<string>; key: number[] } | null = null;
  for (let m = 0; m < (1 << ids.length); m++) {
    const set = new Set(ids.filter((_, i) => m & (1 << i))), s = study(cfg, failed, set, load, shed);
    if (s.parallel) continue;
    const key = [Math.round(s.lost), Math.round(s.overload), Math.round(s.maxPct * 10), set.size];
    const d = best ? key.findIndex((k, i) => k !== best!.key[i]) : -1;
    if (!best || (d >= 0 && key[d] < best.key[d])) best = { set, key };
  }
  return best?.set || new Set();
}

// ── Single-line diagram ──────────────────────────────────────────────
interface SldProps {
  cfg: Cfg; st?: Study; failed?: Set<string>; closed: Set<string>; shed?: Set<string>;
  inc: (i: Incomer) => { kw?: number; a?: number; extra?: string }; fdr: (f: Feeder) => { kw?: number; a?: number; extra?: string; design?: boolean; prio?: { p: Prio; kw: number; on: boolean }[] };
  onIncomer?: (i: Incomer) => void; onCoupler?: (c: Coupler) => void; onFeeder?: (f: Feeder) => void; onPrio?: (f: Feeder, p: Prio) => void;
}
function Sld({ cfg, st, failed, closed, shed, inc, fdr, onIncomer, onCoupler, onFeeder, onPrio }: SldProps) {
  const cols = cfg.buses.flatMap((b, i) => i ? ['74px', `${Math.max(2, cfg.feeders.filter(f => f.bus === b.id).length)}fr`] : [`${Math.max(2, cfg.feeders.filter(f => f.bus === b.id).length)}fr`]).join(' ');
  const busColor = (b: string) => { const g = st?.busGroup[b]; return !st ? '#2563EB' : g?.status === 'dead' ? '#DC2626' : g?.status === 'parallel' ? '#9333EA' : '#16A34A'; };
  return (
    <div style={{ overflowX: 'auto' }}>
      <div style={{ display: 'grid', gridTemplateColumns: cols, minWidth: 980, alignItems: 'stretch' }}>
        {cfg.buses.map((b, bi) => {
          const incs = cfg.incomers.filter(i => i.bus === b.id), feeders = cfg.feeders.filter(f => f.bus === b.id), g = st?.busGroup[b.id];
          const cpl = bi ? cfg.couplers.find(c => c.between.includes(cfg.buses[bi - 1].id) && c.between.includes(b.id)) : undefined;
          return [
            bi > 0 && <div key={'c' + b.id} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <div style={{ height: 118 }}/>
              {cpl ? <button onClick={() => onCoupler?.(cpl)} disabled={!onCoupler} title={onCoupler ? 'Click to open / close' : ''}
                style={{ marginTop: -14, width: 66, padding: '4px 2px', borderRadius: 8, border: `2px solid ${closed.has(cpl.id) ? '#16A34A' : '#94A3B8'}`, background: closed.has(cpl.id) ? '#DCFCE7' : '#fff', cursor: onCoupler ? 'pointer' : 'default', zIndex: 1 }}>
                <div style={{ fontSize: 11, fontWeight: 800, color: '#1E293B' }}>{cpl.id}</div>
                <div style={{ fontSize: 9, color: '#64748B' }}>Bus coupler</div>
                <div style={{ fontSize: 10, fontWeight: 800, color: closed.has(cpl.id) ? '#15803D' : '#64748B' }}>{closed.has(cpl.id) ? '● CLOSED' : '○ OPEN'}</div>
                {st?.flows[cpl.id] !== undefined && <div style={{ fontSize: 9, color: '#15803D', fontWeight: 700 }}>{n0(st.flows[cpl.id])} kW</div>}
              </button> : <div/>}
            </div>,
            <div key={b.id} style={{ display: 'flex', flexDirection: 'column' }}>
              <div style={{ display: 'flex', justifyContent: 'center', gap: 8, height: 104 }}>
                {incs.map(i => { const v = inc(i), down = failed?.has(i.id), pc = v.a !== undefined ? v.a / (i.capacityA || 1) * 100 : undefined; return (
                  <button key={i.id} onClick={() => onIncomer?.(i)} disabled={!onIncomer} title={onIncomer ? 'Click to mark failed / restore' : ''}
                    style={{ width: 168, borderRadius: 10, border: `2px solid ${down ? '#DC2626' : '#0EA5E9'}`, background: down ? '#FEF2F2' : '#F0F9FF', padding: '6px 8px', textAlign: 'left', cursor: onIncomer ? 'pointer' : 'default' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><span style={{ fontSize: 12, fontWeight: 800, color: '#0C4A6E' }}>{i.code} · {i.name}</span>{down ? <span style={{ fontSize: 9, fontWeight: 800, color: '#DC2626' }}>✕ FAILED</span> : <Power size={12} color="#16A34A"/>}</div>
                    <div style={{ fontSize: 9, color: '#64748B' }}>{i.rmu} · CT {i.ctRatio}</div>
                    <div style={{ fontSize: 15, fontWeight: 800, color: down ? '#DC2626' : '#0F172A', marginTop: 2 }}>{down ? '0 kW' : v.kw !== undefined ? `${n0(v.kw)} kW` : '—'}</div>
                    <div style={{ fontSize: 10, color: pc !== undefined ? pctC(pc) : '#64748B', fontWeight: 700 }}>{!down && v.a !== undefined ? `${n1(v.a)} A · ${n0(pc!)}% of ${i.capacityA} A` : v.extra || ''}</div>
                  </button>); })}
              </div>
              <div style={{ width: 2, height: 14, background: '#334155', margin: '0 auto' }}/>
              <div style={{ height: 8, borderRadius: 4, background: busColor(b.id), margin: bi === 0 ? '0 0 0 8px' : bi === cfg.buses.length - 1 ? '0 8px 0 0' : 0 }}/>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, padding: '3px 8px', color: '#334155' }}>
                <b>{b.name} · {cfg.voltageKv} kV · {b.ratingA} A</b>
                {g && <span style={{ fontWeight: 800, color: busColor(b.id) }}>{g.status === 'dead' ? 'DE-ENERGISED' : g.status === 'parallel' ? 'PARALLEL – NOT ALLOWED' : `fed by ${g.fedBy!.code}`}</span>}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.max(1, feeders.length)}, 1fr)`, gap: 6, padding: '0 6px' }}>
                {feeders.map(f => { const v = fdr(f), off = shed?.has(f.code) || (g && g.status !== 'ok'), trPct = v.kw !== undefined && f.kva ? v.kw / cfg.pf / f.kva * 100 : undefined; return (
                  <div key={f.code} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                    <div style={{ width: 2, height: 16, background: off ? '#CBD5E1' : '#334155' }}/>
                    <button onClick={() => onFeeder?.(f)} disabled={!onFeeder} title={onFeeder ? (shed?.has(f.code) ? 'Click to restore this feeder' : 'Click to shed (trip) this feeder') : ''}
                      style={{ width: '100%', minWidth: 0, borderRadius: 8, border: `1.5px solid ${f.spare ? '#CBD5E1' : off ? '#FCA5A5' : '#CBD5E1'}`, background: shed?.has(f.code) ? '#FEF2F2' : f.spare ? '#F8FAFC' : '#fff', padding: '5px 5px', cursor: onFeeder ? 'pointer' : 'default', textAlign: 'center', opacity: f.spare ? 0.7 : 1 }}>
                      <div style={{ fontSize: 11, fontWeight: 800, color: '#1E293B' }}>{f.code}</div>
                      <div style={{ fontSize: 9, color: '#64748B', lineHeight: 1.2 }}>{f.spare ? 'Spare' : `${f.transformer} · ${f.kva} kVA${f.substation ? ` · ${f.substation}` : ''}${f.dg ? ' · DG' : ''}`}</div>
                      <div style={{ fontSize: 9, color: '#0369A1', lineHeight: 1.2, minHeight: 22, overflow: 'hidden' }}>{f.loadType}</div>
                      <div style={{ fontSize: 13, fontWeight: 800, color: shed?.has(f.code) ? '#DC2626' : off ? '#94A3B8' : '#0F172A', textDecoration: shed?.has(f.code) ? 'line-through' : 'none' }}>{v.kw !== undefined ? n0(v.kw) : '—'}<span style={{ fontSize: 9, fontWeight: 600 }}> kW</span></div>
                      <div style={{ fontSize: 9, color: '#64748B' }}>{v.a !== undefined ? `${n1(v.a)} A` : v.extra || ' '}{v.design ? ' (design)' : ''}</div>
                      {v.prio && <div style={{ marginTop: 3, borderTop: '1px dashed #E2E8F0', paddingTop: 2 }}>{v.prio.map(x => { const [bg, c] = PRI_C[x.p] || PRI_C.Essential; return <span key={x.p} role={onPrio ? 'button' : undefined} title={onPrio ? (x.on ? `Disconnect ${x.p} load of ${f.code}` : `Connect ${x.p} load of ${f.code}`) : ''}
                        onClick={onPrio ? e => { e.stopPropagation(); onPrio(f, x.p); } : undefined}
                        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2, fontSize: 8.5, lineHeight: 1.3, margin: '1px 0', padding: '1px 3px', borderRadius: 4, cursor: onPrio ? 'pointer' : 'default',
                          background: x.on ? bg : 'transparent', border: `1px solid ${x.on ? c : '#E2E8F0'}`, color: x.on ? c : '#94A3B8', textDecoration: x.on ? 'none' : 'line-through', fontWeight: 700 }}>
                        <span style={{ whiteSpace: 'nowrap' }}>{onPrio ? (x.on ? '☑' : '☐') : ''}{({ Critical: 'Crit', Essential: 'Ess', 'Non-essential': 'Non-ess' } as Record<Prio, string>)[x.p]}</span><span style={{ whiteSpace: 'nowrap' }}>{n0(x.kw)}</span></span>; })}</div>}
                      {trPct !== undefined && <div style={{ height: 4, background: '#E2E8F0', borderRadius: 2, marginTop: 3 }}><div style={{ width: `${Math.min(100, trPct)}%`, height: 4, borderRadius: 2, background: pctC(trPct) }}/></div>}
                      {shed?.has(f.code) && <div style={{ fontSize: 9, fontWeight: 800, color: '#DC2626' }}>SHED</div>}
                    </button>
                    <div style={{ fontSize: 8, color: '#94A3B8', marginTop: 2 }}>{chip(f.priority, PRI_C[f.priority] || PRI_C.Essential)}</div>
                  </div>); })}
              </div>
            </div>,
          ];
        })}
      </div>
    </div>
  );
}

type Tab = 'live' | 'failure' | 'feeders';

export default function HvLoadCard() {
  const { user } = useAuth();
  const isManager = user?.role === 'manager' || user?.role === 'deputy_manager';
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [lv, setLv] = useState<Record<string, LvTrLoad>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<Tab>('live');

  const load = async () => {
    setLoading(true); setError('');
    try {
      const [c, l, st] = await Promise.all([apiFetch('/api/hv/config'), apiFetch('/api/lv/config').catch(() => null), apiFetch('/api/lv/settings').catch(() => null)]);
      setCfg(c); setLv(l ? lvByTransformer(l.panels, st?.defaultDf ?? 0.7) : {});
    }
    catch (e: any) { setError(e?.message || 'Could not load the HV load card'); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);
  const call = async (fn: () => Promise<void>) => { setSaving(true); try { await fn(); } catch (e: any) { alert(e?.message || 'Could not save'); } finally { setSaving(false); } };

  if (loading) return <div className="glass-card" style={{ padding: 30, textAlign: 'center', color: '#64748B' }}>Loading HV load card…</div>;
  if (error || !cfg) return <div className="glass-card" style={{ padding: 30, textAlign: 'center', color: '#B91C1C' }}>{error}<div style={{ marginTop: 10 }}><button className="btn-secondary" onClick={load}>Retry</button></div></div>;

  const TABS: [Tab, string, JSX.Element][] = [['live', 'SLD & feeder details', <Activity size={14}/>], ['failure', 'Incomer failure / Bus coupler', <AlertTriangle size={14}/>],
    ['feeders', 'Feeders & components', <Settings2 size={14}/>]];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="glass-card" style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ width: 42, height: 42, borderRadius: 12, background: '#FEF3C7', color: '#B45309', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Zap size={22}/></div>
        <div><div style={{ fontSize: 17, fontWeight: 800, color: '#1E293B' }}>HV Load Card — {cfg.voltageKv} kV Switching Station</div>
          <div style={{ fontSize: 12, color: '#64748B' }}>{cfg.incomers.length} EWE incomers · {cfg.buses.length} bus sections · couplers {cfg.couplers.map(c => c.id).join(' / ')} · {cfg.feeders.length} outgoing feeders · {cfg.drawing}</div></div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 3, background: '#F1F5F9', padding: 3, borderRadius: 8, flexWrap: 'wrap' }}>
          {TABS.map(([k, t, ic]) => <button key={k} onClick={() => setTab(k)} style={{ padding: '6px 11px', borderRadius: 6, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 5, background: tab === k ? '#fff' : 'transparent', color: tab === k ? '#1E293B' : '#64748B', boxShadow: tab === k ? '0 1px 2px rgba(0,0,0,.08)' : 'none' }}>{ic}{t}</button>)}
        </div>
      </div>
      {tab === 'live' && <HvDetails cfg={cfg} lv={lv}/>}
      {tab === 'failure' && <FailureView cfg={cfg} readings={[]} lv={lv}/>}
      {tab === 'feeders' && <FeedersView cfg={cfg} isManager={isManager} saving={saving}
        onSave={(c) => call(async () => setCfg(await apiFetch('/api/hv/config', { method: 'PUT', body: JSON.stringify(c) })))}
        onReset={() => call(async () => { if (!confirm('Reset the layout, feeder load types and capacities back to the SLD defaults?')) return; setCfg(await apiFetch('/api/hv/config/reset', { method: 'POST' })); })}/>}
    </div>
  );
}

// ── SLD (design loads) + feeder / breaker details ──────────────────
function HvDetails({ cfg, lv }: { cfg: Cfg; lv: Record<string, LvTrLoad> }) {
  const ka = cfg.buses[0]?.faultKa || 31.5, kv = cfg.voltageKv;
  const ic = (i: Incomer) => compsOf(i, () => defaultHvComps('incomer', i, ka, kv)), cc = (c: Coupler) => compsOf(c, () => defaultHvComps('coupler', c, ka, kv)), fc = (f: Feeder) => compsOf(f, () => defaultHvComps('feeder', f, ka, kv));
  const tcl = cfg.feeders.reduce((s, f) => s + f.tclKw, 0), mdl = cfg.feeders.reduce((s, f) => s + f.mdlKw, 0), trs = cfg.feeders.filter(f => f.transformer);
  const tile = (l: string, v: string, s: string, c: string) => <div key={l} className="glass-card" style={{ padding: '10px 14px', borderLeft: `4px solid ${c}` }}><div style={{ fontSize: 11, color: '#64748B', fontWeight: 600 }}>{l}</div><div style={{ fontSize: 19, fontWeight: 800 }}>{v}</div><div style={{ fontSize: 11, color: c, fontWeight: 700 }}>{s}</div></div>;
  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
        {tile('Total connected load', `${n0(tcl)} kW`, 'sum of feeder TCL', '#0369A1')}
        {tile('Design max. demand', `${n0(mdl)} kW`, `${n1(ampOf(mdl, kv, cfg.pf))} A @ ${kv} kV`, '#7C3AED')}
        {cfg.incomers.map(i => tile(i.name, `${n0(i.mdlKw)} kW`, `design MDL · ${n0(ampOf(i.mdlKw, kv, cfg.pf) / i.capacityA * 100)}% of ${i.capacityA} A`, pctC(ampOf(i.mdlKw, kv, cfg.pf) / i.capacityA * 100)))}
        {tile('Transformers', `${trs.length}`, `${n0(trs.reduce((s, f) => s + f.kva, 0))} kVA installed`, '#15803D')}
        {Object.keys(lv).length > 0 && tile('LV load card', `${n0(Object.values(lv).reduce((s, t) => s + sumPrio(t.est), 0))} kW`, `estimated · ${n0(Object.values(lv).reduce((s, t) => s + sumPrio(t.conn), 0))} kW connected (${Object.keys(lv).length} LV panels)`, '#B45309')}
      </div>
      <div className="glass-card" style={{ padding: 14 }}>
        <div style={{ fontSize: 11, color: '#64748B', marginBottom: 8 }}>Design loads from the SLD (MDL = connected load × demand factor).</div>
        <Sld cfg={cfg} closed={new Set(cfg.couplers.filter(c => c.normally === 'Closed').map(c => c.id))} inc={i => ({ kw: i.mdlKw, a: ampOf(i.mdlKw, kv, cfg.pf) })} fdr={f => ({ kw: f.mdlKw || undefined, a: f.mdlKw ? ampOf(f.mdlKw, kv, cfg.pf) : undefined, design: !!f.mdlKw })}/>
      </div>
      <div className="glass-card" style={{ padding: 0, overflow: 'auto' }}>
        <table className="data-table" style={{ fontSize: 12, width: '100%', minWidth: 1500 }}>
          <thead><tr><th>Panel</th><th>Incomer / feeder</th><th>Bus</th><th>Load type</th><th>Transformer → LV panel</th><th>CT ratio</th><th style={{ textAlign: 'right' }}>TCL kW</th><th style={{ textAlign: 'right' }}>MDL kW</th><th style={{ textAlign: 'right', background: '#FFFBEB' }}>LV connected kW</th><th style={{ textAlign: 'right', background: '#FFFBEB' }}>LV estimated kW</th><th style={{ background: '#FFFBEB' }}>Critical / Essential / Non-ess. (est.)</th><th>Components (make)</th></tr></thead>
          <tbody>
            {cfg.buses.map(b => [
              ...cfg.incomers.filter(i => i.bus === b.id).map(i => <tr key={i.id} style={{ background: '#F0F9FF' }}><td><b>{i.code}</b></td><td><b>{i.name}</b><div style={{ fontSize: 10, color: '#64748B' }}>{i.rmu} · {i.cable}</div></td><td style={{ whiteSpace: 'nowrap' }}>{b.name}</td><td>EWE supply</td><td/><td>{i.ctRatio}</td><td style={{ textAlign: 'right' }}>{n0(i.tclKw)}</td><td style={{ textAlign: 'right', fontWeight: 700 }}>{n0(i.mdlKw)}</td><td style={{ textAlign: 'right' }}>{(() => { const v = cfg.feeders.filter(f => f.bus === b.id).reduce((s, f) => s + (lv[f.transformer] ? sumPrio(lv[f.transformer].conn) : 0), 0); return v ? n0(v) : ''; })()}</td><td style={{ textAlign: 'right', fontWeight: 700 }}>{(() => { const v = cfg.feeders.filter(f => f.bus === b.id).reduce((s, f) => s + (lv[f.transformer] ? sumPrio(lv[f.transformer].est) : 0), 0); return v ? n0(v) : ''; })()}</td><td/><td style={{ fontSize: 11, color: '#475569' }}>{compSummary(ic(i))}</td></tr>),
              ...cfg.feeders.filter(f => f.bus === b.id).map(f => <tr key={f.code} style={{ opacity: f.spare ? 0.6 : 1 }}><td>{f.code}</td><td>{f.name}{f.area && <div style={{ fontSize: 10, color: '#64748B' }}>{f.area}</div>}</td><td style={{ whiteSpace: 'nowrap' }}>{b.name}</td><td>{f.loadType} {chip(f.priority, PRI_C[f.priority] || PRI_C.Essential)}</td>
                <td>{f.transformer ? `${f.transformer} ${f.kva} kVA → ${f.lvPanel}${f.substation ? ` (${f.substation})` : ''}` : '—'}</td><td>{f.ctRatio}</td><td style={{ textAlign: 'right' }}>{f.tclKw ? n0(f.tclKw) : ''}</td><td style={{ textAlign: 'right', fontWeight: 700 }}>{f.mdlKw ? n0(f.mdlKw) : ''}</td>{(() => { const t = lv[f.transformer]; return t ? <><td style={{ textAlign: 'right' }}>{n0(sumPrio(t.conn))}</td><td style={{ textAlign: 'right', fontWeight: 700 }}>{n0(sumPrio(t.est))}</td><td style={{ fontSize: 11, whiteSpace: 'nowrap' }}>{PRIOS.map((p, k) => <span key={p} style={{ color: (PRI_C[p] || PRI_C.Essential)[1], fontWeight: 700 }}>{k ? ' / ' : ''}{n0(t.est[p])}</span>)}</td></> : <td colSpan={3} style={{ fontSize: 11, color: '#94A3B8' }}>{f.transformer ? 'LV SLD pending' : ''}</td>; })()}<td style={{ fontSize: 11, color: '#475569' }}>{compSummary(fc(f))}</td></tr>),
            ])}
            {cfg.couplers.map(c => <tr key={c.id} style={{ background: '#F8FAFC' }}><td><b>{c.id}</b></td><td>{c.name} (normally {c.normally.toLowerCase()})</td><td>{c.between.map(b => cfg.buses.find(x => x.id === b)?.name).join(' ↔ ')}</td><td>Bus coupler</td><td/><td>{c.ctRatio}</td><td/><td/><td/><td/><td/><td style={{ fontSize: 11, color: '#475569' }}>{compSummary(cc(c))}</td></tr>)}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ── Incomer failure → bus-coupler transfer study ─────────────────────
type Basis = 'latest' | 'peak' | 'mdl' | 'tcl' | 'lvest' | 'lvconn';
const PRI_SHORT: Record<Prio, string> = { Critical: 'Critical', Essential: 'Essential', 'Non-essential': 'Non-essential' };
function FailureView({ cfg, readings, lv }: { cfg: Cfg; readings: Reading[]; lv: Record<string, LvTrLoad> }) {
  const { user } = useAuth();
  const hasLv = Object.keys(lv).length > 0;
  const [basis, setBasis] = useState<Basis>(readings.length ? 'latest' : hasLv ? 'lvest' : 'mdl');
  const [keep, setKeep] = useState<Set<Prio>>(new Set(PRIOS));      // priorities picked up through the bus coupler (all feeders of the failed incomer's bus)
  const [fKeep, setFKeep] = useState<Record<string, Set<Prio>>>({});   // per-feeder choice (overrides the above)
  const [failed, setFailed] = useState<Set<string>>(new Set([cfg.incomers[0]?.id].filter(Boolean)));
  const [shed, setShed] = useState<Set<string>>(new Set());
  const [manual, setManual] = useState<Set<string> | null>(null);
  const [capA, setCapA] = useState<Record<string, number>>(Object.fromEntries(cfg.incomers.map(i => [i.id, i.capacityA])));
  const c2: Cfg = useMemo(() => ({ ...cfg, incomers: cfg.incomers.map(i => ({ ...i, capacityA: capA[i.id] || i.capacityA })) }), [cfg, capA]);
  const latest = readings[0];
  const peak = useMemo(() => Object.fromEntries(cfg.feeders.map(f => [f.code, Math.max(0, ...readings.map(r => kwOf(r.feeders?.[f.code], r.busKv?.[f.bus] || cfg.voltageKv, cfg.pf) || 0))])), [cfg, readings]);
  // priority split of an HV feeder's load: from its LV panel (by transformer); HV-only feeders use the HV feeder priority
  const prioKw = (f: Feeder): { kw: PrioKw; design: boolean } => {
    const t = lv[f.transformer], one = (v: number): PrioKw => ({ Critical: 0, Essential: 0, 'Non-essential': 0, [prioOf(f.priority)]: v });
    const scale = (v: number): PrioKw => { const c = t ? sumPrio(t.conn) : 0; return c ? Object.fromEntries(PRIOS.map(p => [p, t!.conn[p] / c * v])) as PrioKw : one(v); };
    if (basis === 'lvest') return t ? { kw: t.est, design: false } : { kw: one(f.mdlKw), design: true };
    if (basis === 'lvconn') return t ? { kw: t.conn, design: false } : { kw: one(f.tclKw), design: true };
    if (basis === 'tcl') return { kw: scale(f.tclKw), design: true };
    if (basis === 'mdl') return { kw: scale(f.mdlKw), design: true };
    const r = loadInfoReading(f); return { kw: scale(r.kw), design: r.design };
  };
  const transferred = (bus: string) => cfg.incomers.some(i => i.bus === bus && failed.has(i.id));   // own incomer failed → fed through a coupler
  const keepOf = (f: Feeder): Set<Prio> => fKeep[f.code] ?? (transferred(f.bus) ? keep : new Set(PRIOS));
  const togglePrio = (f: Feeder, p: Prio) => { const n = new Set(keepOf(f)); n.has(p) ? n.delete(p) : n.add(p); setFKeep(x => ({ ...x, [f.code]: n })); setManual(null); };
  const loadInfo = (f: Feeder): { kw: number; design: boolean } => { const x = prioKw(f); return { kw: sumPrio(x.kw, keepOf(f)), design: x.design }; };
  const loadInfoReading = (f: Feeder): { kw: number; design: boolean } => {
    const v = basis === 'peak' ? (peak[f.code] || undefined) : kwOf(latest?.feeders?.[f.code], latest?.busKv?.[f.bus] || cfg.voltageKv, cfg.pf);
    return v !== undefined ? { kw: v, design: false } : { kw: f.mdlKw, design: true };
  };
  const load = (f: Feeder) => loadInfo(f).kw;
  const auto = bestCouplers(c2, failed, load, shed);
  const closed = manual || auto;
  const st = study(c2, failed, closed, load, shed);
  const normal = study(c2, new Set(), new Set(), load, new Set());
  const total = cfg.feeders.reduce((s, f) => s + sumPrio(prioKw(f).kw), 0);
  const xfer = cfg.feeders.filter(f => transferred(f.bus)), xferAll = xfer.reduce((s, f) => s + sumPrio(prioKw(f).kw), 0), xferKept = xfer.reduce((s, f) => s + (shed.has(f.code) ? 0 : load(f)), 0);
  const healthyCap = c2.incomers.filter(i => !failed.has(i.id)).reduce((s, i) => s + SQ3 * cfg.voltageKv * i.capacityA * cfg.pf, 0);
  // suggest shedding: per overloaded group, Non-essential first, then Essential (largest first); Critical never
  const suggestShed = () => {
    const s = new Set(shed);
    for (const g of st.groups.filter(x => x.status === 'ok' && x.pct > 100)) {
      const capKw = SQ3 * cfg.voltageKv * g.fedBy!.capacityA * cfg.pf; let kw = g.loadKw;
      const cands = cfg.feeders.filter(f => g.buses.includes(f.bus) && !s.has(f.code) && f.priority !== 'Critical' && load(f) > 0)
        .sort((a, b) => (a.priority === 'Non-essential' ? 0 : 1) - (b.priority === 'Non-essential' ? 0 : 1) || load(b) - load(a));
      for (const f of cands) { if (kw <= capKw) break; s.add(f.code); kw -= load(f); }
    }
    setShed(s);
  };
  const toggle = <T,>(set: Set<T>, v: T) => { const n = new Set(set); n.has(v) ? n.delete(v) : n.add(v); return n; };
  const steps: string[] = [];
  if (failed.size) {
    cfg.incomers.filter(i => failed.has(i.id)).forEach(i => steps.push(`Confirm ${i.code} ${i.name} breaker is OPEN (tripped) and racked out / earthed as required — no back-feed to EWE.`));
    if (st.lost > 0) steps.push(`⚠ ${n0(st.lost)} kW cannot be restored — no healthy incomer can reach ${st.groups.filter(g => g.status === 'dead').flatMap(g => g.buses).map(b => cfg.buses.find(x => x.id === b)?.name).join(', ')}.`);
    if (shed.size) steps.push(`Before closing the coupler, trip / keep OFF the shed feeders: ${[...shed].join(', ')}.`);
    cfg.feeders.filter(f => lv[f.transformer] && !shed.has(f.code)).forEach(f => {
      const off = PRIOS.filter(p => !keepOf(f).has(p)); if (!off.length) return;
      const list = lv[f.transformer].feeders.filter(x => off.includes(x.priority) && x.conn > 0);
      if (list.length) steps.push(`${transferred(f.bus) && closed.size ? 'Before closing the coupler, open' : 'Keep OFF'} these ${off.join(' / ')} LV feeders on ${f.transformer} (${f.code}): ${list.map(x => `${x.code} ${x.name}`).join('; ')}.`);
    });
    cfg.couplers.filter(c => closed.has(c.id)).forEach(c => { const g = st.busGroup[c.between[0]]; steps.push(`Close bus coupler ${c.id} (${cfg.buses.find(b => b.id === c.between[0])?.name} ↔ ${cfg.buses.find(b => b.id === c.between[1])?.name}) — transfers ${n0(st.flows[c.id] || 0)} kW, fed from ${g?.fedBy?.code} ${g?.fedBy?.name}.`); });
    st.groups.filter(g => g.status === 'ok').forEach(g => steps.push(`Watch ${g.fedBy!.code} ${g.fedBy!.name}: ${n1(g.amps)} A of ${g.fedBy!.capacityA} A (${n0(g.pct)}%)${g.pct > 100 ? ' — OVERLOADED, shed more load' : g.pct > 85 ? ' — high, monitor closely' : ''}.`));
    steps.push('When the failed incomer is restored: open the bus coupler FIRST, then close the incomer (never parallel two EWE incomers), then restore shed feeders one by one.');
  }

  // ── Emergency switching instruction (PDF): what stays ON / OFF for the scenario on screen ──
  const buildPdf = (): jsPDF => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const W = doc.internal.pageSize.getWidth(), now = new Date();
    const when = now.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    const basisName = ({ lvest: 'LV load card — estimated (demand factors)', lvconn: 'LV load card — connected', mdl: 'Design max. demand (MDL)', tcl: 'Total connected load (TCL)', latest: 'Latest reading', peak: 'Peak reading' } as Record<string, string>)[basis] || basis;
    const head = (t: string, y: number) => { doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(30, 41, 59); doc.text(t, 12, y); doc.setTextColor(0); };
    const next = (gap = 7) => { let y = (doc as any).lastAutoTable.finalY + gap; if (y > 270) { doc.addPage(); y = 16; } return y; };
    const onOff = (txt: string) => (d: any) => { if (d.section !== 'body') return; const v = String(d.cell.raw); if (d.column.dataKey === txt || d.column.index === Number(txt)) {
      if (/^(ON|CLOSE)/.test(v)) { d.cell.styles.textColor = [21, 128, 61]; d.cell.styles.fontStyle = 'bold'; } else if (/^(OFF|OPEN|FAILED)/.test(v)) { d.cell.styles.textColor = [185, 28, 28]; d.cell.styles.fontStyle = 'bold'; } } };
    // title block
    doc.setFillColor(185, 28, 28); doc.rect(0, 0, W, 20, 'F');
    doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.text('EMERGENCY SWITCHING INSTRUCTION', 12, 9);
    doc.setFontSize(9); doc.setFont('helvetica', 'normal'); doc.text(`${COMPANY_NAME} · ${cfg.voltageKv} kV switching station & LV panels · ${COMPANY_LOC}`, 12, 15); doc.setTextColor(0);
    doc.setFontSize(9);
    const failedTxt = cfg.incomers.filter(i => failed.has(i.id)).map(i => `${i.code} ${i.name}`).join(', ') || 'none';
    const lines = [`Date / time: ${when}`, `Prepared by: ${user?.name || ''}`, `Failed incomer(s): ${failedTxt}`,
      `Bus couplers: ${cfg.couplers.map(c => `${c.id} ${closed.has(c.id) ? 'CLOSE' : 'OPEN'}`).join(' · ')}`, `Load basis: ${basisName}`,
      `Plant load ${n0(total)} kW · supplied ${n0(st.supplied)} kW · disconnected ${n0(total - st.supplied)} kW · through coupler ${n0(xferKept)} kW`];
    lines.forEach((l, k) => doc.text(l, 12, 27 + k * 5));
    // 1. HV breakers
    let y = 27 + lines.length * 5 + 4; head('1. HV switchgear (11 kV) — breaker positions', y);
    const hvRows: any[] = [];
    cfg.buses.forEach(b => {
      const g = st.busGroup[b.id];
      cfg.incomers.filter(i => i.bus === b.id).forEach(i => { const mine = g?.fedBy?.id === i.id; hvRows.push([i.code, `${i.name} (incomer)`, b.name, failed.has(i.id) ? 'OFF — FAILED / OPEN' : mine ? 'ON' : 'OFF', mine ? n0(g.loadKw) : '0', mine ? `${n1(g.amps)} A · ${n0(g.pct)}%` : '']); });
      cfg.feeders.filter(f => f.bus === b.id).forEach(f => { const on = !f.spare && !shed.has(f.code) && g?.status === 'ok' && load(f) > 0 || (!f.spare && !shed.has(f.code) && g?.status === 'ok' && !lv[f.transformer]);
        const pk = keepOf(f); hvRows.push([f.code, `${f.name}${f.transformer ? ` -> ${f.transformer}` : ''}`, b.name, f.spare ? 'OFF (spare)' : on ? 'ON' : 'OFF', on ? n0(load(f)) : '0', f.spare ? '' : shed.has(f.code) ? 'feeder tripped (load shedding)' : g?.status !== 'ok' ? 'bus de-energised' : !on ? 'no LV load selected' : PRIOS.filter(p => pk.has(p)).map(p => p === 'Non-essential' ? 'Non-ess' : p).join(' + ')]); });
    });
    cfg.couplers.forEach(c => hvRows.push([c.id, `${c.name} (${c.between.map(x => cfg.buses.find(b => b.id === x)?.name).join(' <-> ')})`, '', closed.has(c.id) ? 'CLOSE' : 'OPEN', closed.has(c.id) ? n0(st.flows[c.id] || 0) : '', closed.has(c.id) ? 'bus coupler in line' : '']));
    autoTable(doc, { startY: y + 2, head: [['Panel', 'Description', 'Bus', 'Position', 'Load kW', 'Remarks / loads connected']], body: hvRows, theme: 'grid',
      styles: { fontSize: 8, cellPadding: 1.4 }, headStyles: { fillColor: [30, 41, 59] }, columnStyles: { 0: { cellWidth: 14, fontStyle: 'bold' }, 3: { cellWidth: 32 }, 4: { halign: 'right', cellWidth: 16 } }, margin: { left: 12, right: 12 }, didParseCell: onOff('3') });
    // 2. LV breakers
    y = next(); head('2. LV panels (415 V) — outgoing feeder breakers', y);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(100); doc.text('Keep the breakers marked ON closed; switch OFF (and keep OFF) the breakers marked OFF before the bus coupler is closed.', 12, y + 4.5); doc.setTextColor(0);
    let first = true, nOn = 0, nOff = 0;
    cfg.feeders.filter(f => f.transformer && lv[f.transformer]).forEach(f => {
      const t = lv[f.transformer], g = st.busGroup[f.bus], live = g?.status === 'ok' && !shed.has(f.code), pk = keepOf(f);
      const rows = t.feeders.map(x => { const on = live && pk.has(x.priority); on ? nOn++ : nOff++; const kw = basis === 'lvconn' ? x.conn : x.est;
        return [x.code, x.name, x.priority === 'Non-essential' ? 'Non-ess' : x.priority, on ? 'ON' : 'OFF', on ? n1(kw) : '0']; });
      const onKw = t.feeders.filter(x => live && pk.has(x.priority)).reduce((s2, x) => s2 + (basis === 'lvconn' ? x.conn : x.est), 0);
      const yy = first ? y + 8 : next(5); first = false;
      autoTable(doc, { startY: yy, head: [[{ content: `${f.transformer} · ${t.panel} — fed from HV ${f.code} (${cfg.buses.find(b => b.id === f.bus)?.name}) · ${live ? `${n0(onKw)} kW connected` : 'HV feeder OFF — whole panel OFF'}`, colSpan: 5 }], ['Feeder', 'Load', 'Priority', 'Breaker', 'kW']],
        body: rows, theme: 'grid', styles: { fontSize: 7.6, cellPadding: 1.1 }, headStyles: { fillColor: live ? [71, 85, 105] : [185, 28, 28], fontSize: 8 }, margin: { left: 12, right: 12 },
        columnStyles: { 0: { cellWidth: 16 }, 2: { cellWidth: 20 }, 3: { cellWidth: 16 }, 4: { cellWidth: 16, halign: 'right' } }, didParseCell: onOff('3') });
    });
    // 3. sequence
    y = next(); head('3. Switching sequence', y); y += 2;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
    steps.forEach((s2, k) => { const wrapped = doc.splitTextToSize(`${k + 1}. ${s2.replace(/↔/g, '<->').replace(/→/g, '->').replace(/⚠\s*/g, 'WARNING: ')}`, W - 24); if (y + wrapped.length * 4 > 282) { doc.addPage(); y = 16; } doc.text(wrapped, 12, y + 4); y += wrapped.length * 4 + 1.5; });
    // 4. sign-off
    if (y > 250) { doc.addPage(); y = 16; }
    y += 6; head(`Summary: LV breakers ON ${nOn} · OFF ${nOff}`, y); y += 10;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
    [['Prepared by', user?.name || ''], ['Approved by (Manager / Deputy)', ''], ['Carried out by (shift engineer)', '']].forEach(([l, v], k) => { const x = 12 + k * 63; doc.text(l, x, y); doc.line(x, y + 12, x + 56, y + 12); doc.setFontSize(8); doc.text(v || 'Name / signature / time', x, y + 16); doc.setFontSize(9); });
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFontSize(7.5); doc.setTextColor(120); doc.text(`Emergency switching · ${when} · page ${i} of ${pages}`, W - 12, 292, { align: 'right' }); doc.setTextColor(0); }
    return doc;
  };
  const pdfName = () => `Emergency_switching_${cfg.incomers.filter(i => failed.has(i.id)).map(i => i.code).join('_') || 'normal'}_${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}.pdf`;
  const canShare = typeof navigator !== 'undefined' && !!(navigator as any).canShare && (() => { try { return (navigator as any).canShare({ files: [new File([new Blob(['x'])], 'x.pdf', { type: 'application/pdf' })] }); } catch { return false; } })();
  const sharePdf = async () => {
    const file = new File([buildPdf().output('blob')], pdfName(), { type: 'application/pdf' });
    try { await (navigator as any).share({ files: [file], title: 'Emergency switching instruction', text: `Incomer failure: ${cfg.incomers.filter(i => failed.has(i.id)).map(i => i.code).join(', ')}` }); } catch { /* cancelled */ }
  };
  return (
    <>
      <div className="glass-card" style={{ padding: '12px 16px', display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center', fontSize: 12 }}>
        <div><b>Failed incomer(s):</b> {cfg.incomers.map(i => <label key={i.id} style={{ marginLeft: 10, cursor: 'pointer', fontWeight: 700, color: failed.has(i.id) ? '#DC2626' : '#334155' }}><input type="checkbox" checked={failed.has(i.id)} onChange={() => { setFailed(toggle(failed, i.id)); setManual(null); setShed(new Set()); setFKeep({}); }}/> {i.code} {i.name}</label>)}</div>
        <div><b>Load basis:</b> <select value={basis} onChange={e => { setBasis(e.target.value as Basis); setShed(new Set()); }} style={{ ...inp, width: 'auto' }}>
          {readings.length > 0 && <><option value="latest">Latest reading{latest ? ` (${fmtDT(latest.at)})` : ''}</option><option value="peak">Peak of all readings</option></>}{hasLv && <><option value="lvest">LV load card — estimated (demand factors)</option><option value="lvconn">LV load card — connected</option></>}<option value="mdl">Design max. demand (MDL)</option><option value="tcl">Total connected load (TCL)</option></select></div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}><b>All feeders of the failed incomer's bus:</b>
          {PRIOS.map(p => { const on = keep.has(p), [bg, c] = PRI_C[p] || PRI_C.Essential; return <button key={p} onClick={() => { const n = new Set(keep); on ? n.delete(p) : n.add(p); setKeep(n); setFKeep(x => Object.fromEntries(Object.entries(x).filter(([code]) => !cfg.feeders.some(f => f.code === code && transferred(f.bus))))); setManual(null); setShed(new Set()); }}
            style={{ padding: '4px 10px', borderRadius: 14, border: `1.5px solid ${on ? c : '#CBD5E1'}`, background: on ? bg : '#fff', color: on ? c : '#94A3B8', fontWeight: 800, fontSize: 11, cursor: 'pointer' }}>{on ? '✓ ' : ''}{PRI_SHORT[p]} <span style={{ fontWeight: 600 }}>{n0(cfg.feeders.filter(f => transferred(f.bus)).reduce((s2, f) => s2 + prioKw(f).kw[p], 0))} kW</span></button>; })}
        </div>
        <div style={{ display: 'flex', gap: 6, marginLeft: 'auto' }}>
          {manual && <button style={btn('#EFF6FF', '#BFDBFE', '#1D4ED8')} onClick={() => setManual(null)}><RotateCcw size={11}/> Use suggested couplers</button>}
          <button style={btn('#FFF7ED', '#FED7AA', '#C2410C')} onClick={suggestShed} disabled={!st.groups.some(g => g.pct > 100)}>Suggest load shedding</button>
          <button style={btn('#B91C1C', '#B91C1C', '#fff')} disabled={!failed.size} title={failed.size ? 'PDF for the team: breakers ON / OFF, loads and switching sequence' : 'Tick a failed incomer first'} onClick={() => buildPdf().save(pdfName())}><FileText size={11}/> Emergency switching PDF</button>
          {canShare && failed.size > 0 && <button style={btn('#fff', '#FCA5A5', '#B91C1C')} onClick={sharePdf}><Share2 size={11}/> Share</button>}
          {shed.size > 0 && <button style={btn('#fff', '#E2E8F0', '#334155')} onClick={() => setShed(new Set())}>Restore all feeders</button>}
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
        {[['Total plant load', `${n0(total)} kW`, `${n1(ampOf(total, cfg.voltageKv, cfg.pf))} A @ ${cfg.voltageKv} kV, PF ${cfg.pf}`, '#0369A1'],
          ['Load supplied', `${n0(st.supplied)} kW`, `${total ? n0(st.supplied / total * 100) : 0}% of plant load`, st.supplied >= total - 1 ? '#15803D' : '#D97706'],
          ['Load lost (dead bus)', `${n0(st.lost)} kW`, st.lost ? 'no healthy source' : 'all buses energised', st.lost ? '#DC2626' : '#15803D'],
          ['Load shed', `${n0(st.shed + cfg.feeders.filter(f => !shed.has(f.code)).reduce((s, f) => s + sumPrio(prioKw(f).kw) - load(f), 0))} kW`, `${shed.size ? `${shed.size} HV feeder(s) tripped · ` : ''}${cfg.feeders.filter(f => keepOf(f).size < 3).length} feeder(s) with loads disconnected`, shed.size || cfg.feeders.some(f => keepOf(f).size < 3) ? '#C2410C' : '#64748B'],
          ...(failed.size ? [['Taken through coupler', `${n0(xferKept)} kW`, `of ${n0(xferAll)} kW on the failed incomer's bus`, '#7C3AED']] : []),
          ['Healthy incomer capacity', `${n0(healthyCap)} kW`, `${cfg.incomers.length - failed.size} of ${cfg.incomers.length} incomers`, healthyCap >= total ? '#15803D' : '#DC2626'],
        ].map(([l, v, s, c]) => <div key={l} className="glass-card" style={{ padding: '10px 14px', borderLeft: `4px solid ${c}` }}><div style={{ fontSize: 11, color: '#64748B', fontWeight: 600 }}>{l}</div><div style={{ fontSize: 19, fontWeight: 800, color: '#0F172A' }}>{v}</div><div style={{ fontSize: 11, color: c, fontWeight: 700 }}>{s}</div></div>)}
      </div>
      {st.parallel && <div className="glass-card" style={{ padding: '10px 16px', background: '#FAF5FF', border: '1px solid #D8B4FE', color: '#7E22CE', fontWeight: 700, fontSize: 13 }}><AlertTriangle size={14} style={{ verticalAlign: -2 }}/> Interlock: this coupler arrangement parallels two healthy EWE incomers — not permitted. Open one coupler.</div>}
      <div className="glass-card" style={{ padding: 14 }}>
        <div style={{ fontSize: 11, color: '#64748B', marginBottom: 8 }}>Click an incomer to fail / restore it, a bus coupler to open / close it (the suggestion is pre-selected), a feeder to shed / restore it. Green bus = energised, red = dead. Under each feeder: its LV load by priority — click Critical / Essential / Non-ess. to connect (☑) or disconnect (☐) that part of the feeder's load; the buttons above set all feeders of the failed incomer's bus at once.</div>
        <Sld cfg={c2} st={st} failed={failed} closed={closed} shed={shed}
          inc={i => { const g = st.busGroup[i.bus]; return failed.has(i.id) ? {} : g?.fedBy?.id === i.id ? { kw: g.loadKw, a: g.amps } : { extra: 'parallel' }; }}
          fdr={f => { const x = loadInfo(f), pk = prioKw(f).kw, k = keepOf(f); return { kw: x.kw || (f.spare ? undefined : 0), a: x.kw ? ampOf(x.kw, cfg.voltageKv, cfg.pf) : undefined, design: x.design && basis !== 'mdl' && basis !== 'tcl' && !f.spare,
            prio: f.spare ? undefined : PRIOS.map(p => ({ p, kw: pk[p], on: k.has(p) })) }; }}
          onIncomer={i => { setFailed(toggle(failed, i.id)); setManual(null); setShed(new Set()); setFKeep({}); }} onCoupler={c => setManual(toggle(closed, c.id))} onFeeder={f => setShed(toggle(shed, f.code))} onPrio={togglePrio}/>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: 14 }}>
        <div className="glass-card" style={{ padding: 0, overflow: 'auto' }}>
          <div style={{ padding: '10px 14px', fontWeight: 800, fontSize: 13, borderBottom: '1px solid #E5E7EB' }}>Incomer loading — normal vs after transfer</div>
          <table className="data-table" style={{ fontSize: 12, width: '100%' }}>
            <thead><tr><th>Incomer</th><th style={{ textAlign: 'right' }}>Capacity A</th><th style={{ textAlign: 'right' }}>Normal kW / A</th><th style={{ textAlign: 'right' }}>After kW / A</th><th style={{ textAlign: 'right' }}>Loading</th></tr></thead>
            <tbody>{c2.incomers.map(i => { const gn = normal.busGroup[i.bus], g = st.busGroup[i.bus], mine = g?.fedBy?.id === i.id; return <tr key={i.id} style={{ background: failed.has(i.id) ? '#FEF2F2' : undefined }}>
              <td><b>{i.code}</b> {i.name}</td>
              <td style={{ textAlign: 'right' }}><input type="number" value={capA[i.id]} min={1} onChange={e => setCapA(x => ({ ...x, [i.id]: Number(e.target.value) || 0 }))} style={{ ...inp, width: 70, textAlign: 'right' }} title="Allowed current (CT / cable / EWE contract)"/></td>
              <td style={{ textAlign: 'right' }}>{n0(gn.loadKw)} / {n1(gn.amps)}</td>
              <td style={{ textAlign: 'right', fontWeight: 800 }}>{failed.has(i.id) ? <span style={{ color: '#DC2626' }}>FAILED</span> : mine ? `${n0(g.loadKw)} / ${n1(g.amps)}` : '—'}</td>
              <td style={{ textAlign: 'right', fontWeight: 800, color: mine ? pctC(g.pct) : '#94A3B8' }}>{mine ? `${n0(g.pct)}%` : ''}</td></tr>; })}</tbody>
          </table>
          <div style={{ padding: '8px 14px', fontSize: 11, color: '#64748B' }}>Bus rating {cfg.buses[0]?.ratingA} A, coupler CT {cfg.couplers[0]?.ctRatio}. Capacity defaults to the incomer CT primary ({cfg.incomers[0]?.ctRatio}); change it to the EWE agreed demand if lower.</div>
        </div>
        <div className="glass-card" style={{ padding: '10px 14px' }}>
          <div style={{ fontWeight: 800, fontSize: 13, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>{st.lost || st.overload ? <AlertTriangle size={15} color="#DC2626"/> : <CheckCircle2 size={15} color="#16A34A"/>} Switching sequence</div>
          {failed.size ? <ol style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: '#334155', lineHeight: 1.6 }}>{steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
            : <div style={{ fontSize: 12, color: '#64748B' }}>All incomers healthy — couplers {cfg.couplers.map(c => c.id).join(' / ')} stay {cfg.couplers.map(c => c.normally).join(' / ')}. Tick an incomer above to study its failure.</div>}
        </div>
      </div>
    </>
  );
}

// ── Feeders & load types (layout master) ─────────────────────────────
function FeedersView({ cfg, isManager, saving, onSave, onReset }: { cfg: Cfg; isManager: boolean; saving: boolean; onSave: (c: Cfg) => void; onReset: () => void }) {
  const [d, setD] = useState<Cfg>(cfg);
  useEffect(() => setD(cfg), [cfg]);
  const dirty = JSON.stringify(d) !== JSON.stringify(cfg);
  const setF = (i: number, k: keyof Feeder, v: any) => setD(x => ({ ...x, feeders: x.feeders.map((f, j) => j === i ? { ...f, [k]: v, ...(k === 'loadType' ? { spare: v === 'Spare' } : {}) } : f) }));
  const setI = (i: number, k: keyof Incomer, v: any) => setD(x => ({ ...x, incomers: x.incomers.map((f, j) => j === i ? { ...f, [k]: v } : f) }));
  const ro = !isManager;
  const [open, setOpen] = useState<string>('');
  const ka = d.buses[0]?.faultKa || 31.5;
  const cbtn = (key: string, comps: Comp[], saved: boolean) => <button style={btn(open === key ? '#EFF6FF' : '#fff', open === key ? '#93C5FD' : '#E2E8F0', saved ? '#1D4ED8' : '#B45309')} onClick={() => setOpen(open === key ? '' : key)}>{comps.length} items{saved ? '' : ' *'}</button>;
  const setCompsF = (i: number, cs: Comp[]) => setD(x => ({ ...x, feeders: x.feeders.map((f, j) => j === i ? { ...f, components: cs } : f) }));
  const setCompsI = (i: number, cs: Comp[]) => setD(x => ({ ...x, incomers: x.incomers.map((f, j) => j === i ? { ...f, components: cs } : f) }));
  const setCompsC = (i: number, cs: Comp[]) => setD(x => ({ ...x, couplers: x.couplers.map((f, j) => j === i ? { ...f, components: cs } : f) }));
  const cell = (v: any, on: (s: string) => void, type = 'text', w = 0) => ro ? <span>{v}</span> : <input type={type} value={v ?? ''} onChange={e => on(e.target.value)} style={{ ...inp, ...(w ? { width: w } : {}), ...(type === 'number' ? { textAlign: 'right' } : {}) }}/>;
  const addFeeder = () => setD(x => ({ ...x, feeders: [...x.feeders, { code: '', name: `Outgoing Feeder-${x.feeders.length + 1}`, bus: x.buses[0]?.id || 'B1', transformer: '', kva: 0, ratio: '11 / 0.433 kV', lvPanel: '', tclKw: 0, df: 0.7, mdlKw: 0, loadType: 'Mixed LV distribution', priority: 'Essential', area: '', spare: false, ctRatio: '600-300/1A' }] }));
  return (
    <>
      <div className="glass-card" style={{ padding: 0, overflow: 'auto' }}>
        <div style={{ padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 8, borderBottom: '1px solid #E5E7EB', flexWrap: 'wrap' }}>
          <b style={{ fontSize: 13 }}>Outgoing feeders</b><span style={{ fontSize: 11, color: '#64748B' }}>Load type & priority are drop-downs (defaults from the SLD). Priority decides the load-shedding order in an incomer failure: Non-essential first, Critical never.</span>
          {isManager && <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
            <button style={btn('#fff', '#E2E8F0', '#334155')} onClick={addFeeder}><Plus size={11}/> Add feeder</button>
            <button style={btn('#fff', '#E2E8F0', '#64748B')} onClick={onReset} disabled={saving}><RotateCcw size={11}/> SLD defaults</button>
            <button className="btn-primary" disabled={!dirty || saving} onClick={() => onSave(d)} style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><Save size={13}/>{saving ? 'Saving…' : 'Save changes'}</button></div>}
        </div>
        <table className="data-table" style={{ fontSize: 12, width: '100%', minWidth: 1250 }}>
          <thead><tr><th style={{ width: 70 }}>Panel</th><th>Feeder name</th><th style={{ width: 90 }}>Bus</th><th style={{ width: 200 }}>Load type</th><th style={{ width: 120 }}>Priority</th><th>Area / served load</th><th style={{ width: 80 }}>Transformer</th><th style={{ width: 75 }}>kVA</th><th>LV panel</th><th style={{ width: 80 }}>Substation</th><th style={{ width: 90 }}>TCL kW</th><th style={{ width: 90 }}>MDL kW</th><th style={{ width: 90 }}>Components</th>{isManager && <th/>}</tr></thead>
          <tbody>{d.feeders.map((f, i) => { const cs = compsOf(f, () => defaultHvComps('feeder', f, ka, d.voltageKv)); return [<tr key={i} style={{ opacity: f.spare ? 0.7 : 1 }}>
            <td>{cell(f.code, v => setF(i, 'code', v.toUpperCase()), 'text', 60)}</td>
            <td>{cell(f.name, v => setF(i, 'name', v))}</td>
            <td>{ro ? cfg.buses.find(b => b.id === f.bus)?.name : <select value={f.bus} onChange={e => setF(i, 'bus', e.target.value)} style={inp}>{d.buses.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}</td>
            <td>{ro ? f.loadType : <select value={f.loadType} onChange={e => setF(i, 'loadType', e.target.value)} style={inp}>{[...new Set([...LOAD_TYPES, f.loadType])].map(t => <option key={t}>{t}</option>)}</select>}</td>
            <td>{ro ? chip(f.priority, PRI_C[f.priority] || PRI_C.Essential) : <select value={f.priority} onChange={e => setF(i, 'priority', e.target.value)} style={{ ...inp, color: (PRI_C[f.priority] || PRI_C.Essential)[1], fontWeight: 700 }}>{PRIORITIES.map(p => <option key={p}>{p}</option>)}</select>}</td>
            <td>{cell(f.area, v => setF(i, 'area', v))}</td>
            <td>{cell(f.transformer, v => setF(i, 'transformer', v))}</td>
            <td>{cell(f.kva, v => setF(i, 'kva', Number(v) || 0), 'number')}</td>
            <td>{cell(f.lvPanel, v => setF(i, 'lvPanel', v))}</td>
            <td>{ro ? `${f.substation || ''}${f.dg ? ' · DG' : ''}` : <select value={f.substation || ''} onChange={e => setF(i, 'substation', e.target.value)} style={inp}><option value="">—</option><option>SS-1</option><option>SS-2</option></select>}</td>
            <td style={{ textAlign: 'right' }}>{cell(f.tclKw, v => setF(i, 'tclKw', Number(v) || 0), 'number')}</td>
            <td style={{ textAlign: 'right' }}>{cell(f.mdlKw, v => setF(i, 'mdlKw', Number(v) || 0), 'number')}</td>
            <td>{cbtn('f' + i, cs, !!f.components?.length)}</td>
            {isManager && <td><button title="Remove feeder" style={btn('#fff', '#FECACA', '#DC2626')} onClick={() => confirm(`Remove ${f.code || 'this feeder'} from the layout?`) && setD(x => ({ ...x, feeders: x.feeders.filter((_, j) => j !== i) }))}><Trash2 size={11}/></button></td>}
          </tr>, open === 'f' + i && <tr key={'c' + i}><td colSpan={isManager ? 14 : 13}><ComponentEditor comps={cs} ro={ro} isDefault={!f.components?.length} onChange={x => setCompsF(i, x)}/></td></tr>]; })}
            <tr style={{ fontWeight: 800, background: '#F8FAFC' }}><td colSpan={10} style={{ textAlign: 'right' }}>Total</td><td style={{ textAlign: 'right' }}>{n0(d.feeders.reduce((s, f) => s + f.tclKw, 0))}</td><td style={{ textAlign: 'right' }}>{n0(d.feeders.reduce((s, f) => s + f.mdlKw, 0))}</td><td/>{isManager && <td/>}</tr>
          </tbody>
        </table>
      </div>
      <div className="glass-card" style={{ padding: 0, overflow: 'auto' }}>
        <div style={{ padding: '10px 14px', fontWeight: 800, fontSize: 13, borderBottom: '1px solid #E5E7EB' }}>Incomers & bus couplers</div>
        <table className="data-table" style={{ fontSize: 12, width: '100%', minWidth: 900 }}>
          <thead><tr><th>Panel</th><th>Name</th><th>Bus</th><th>RMU</th><th>Cable</th><th>CT ratio</th><th style={{ width: 110 }}>Capacity A</th><th style={{ textAlign: 'right' }}>TCL kW</th><th style={{ textAlign: 'right' }}>MDL kW</th><th>Components</th></tr></thead>
          <tbody>{d.incomers.map((i, k) => { const cs = compsOf(i, () => defaultHvComps('incomer', i, ka, d.voltageKv)); return [<tr key={i.id}><td><b>{i.code}</b></td><td>{cell(i.name, v => setI(k, 'name', v))}</td><td>{cfg.buses.find(b => b.id === i.bus)?.name}</td><td>{i.rmu}</td><td>{i.cable}</td><td>{i.ctRatio}</td>
            <td>{cell(i.capacityA, v => setI(k, 'capacityA', Number(v) || 0), 'number')}</td><td style={{ textAlign: 'right' }}>{n0(i.tclKw)}</td><td style={{ textAlign: 'right' }}>{n0(i.mdlKw)}</td><td>{cbtn('i' + k, cs, !!i.components?.length)}</td></tr>,
            open === 'i' + k && <tr key={'ci' + k}><td colSpan={10}><ComponentEditor comps={cs} ro={ro} isDefault={!i.components?.length} onChange={x => setCompsI(k, x)}/></td></tr>]; })}
            {d.couplers.map((c, k) => { const cs = compsOf(c, () => defaultHvComps('coupler', c, ka, d.voltageKv)); return [<tr key={c.id} style={{ background: '#F8FAFC' }}><td><b>{c.id}</b></td><td>{c.name}</td><td>{c.between.map(b => cfg.buses.find(x => x.id === b)?.name).join(' ↔ ')}</td><td/><td/><td>{c.ctRatio}</td><td>normally {c.normally.toLowerCase()}</td><td/><td/><td>{cbtn('c' + k, cs, !!c.components?.length)}</td></tr>,
              open === 'c' + k && <tr key={'cc' + k}><td colSpan={10}><ComponentEditor comps={cs} ro={ro} isDefault={!c.components?.length} onChange={x => setCompsC(k, x)}/></td></tr>]; })}</tbody>
        </table>
        <div style={{ padding: '8px 14px', fontSize: 11, color: '#64748B' }}>Couplers: {cfg.couplers.map(c => `${c.id} ${c.name} (${c.between.map(b => cfg.buses.find(x => x.id === b)?.name).join(' ↔ ')}, CT ${c.ctRatio}, normally ${c.normally})`).join(' · ')}. {cfg.updatedBy ? `Last changed by ${cfg.updatedBy.replace(/\s*\(.*\)$/, '')} on ${fmtDT(cfg.updatedAt)}.` : 'Layout from the SLD drawing.'}</div>
      </div>
    </>
  );
}


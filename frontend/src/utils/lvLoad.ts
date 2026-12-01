// LV load per transformer and priority — links the LV load card to the HV switching station (HV feeder ↔ LV panel by transformer, e.g. TR-1).
// Per LV feeder: connected kW (UPS feeder with defined UPS loads → sum of those loads; UPS+N1 redundant feeder counted) and
// estimated kW = connected × the feeder's demand factor (or the default from the Area Load Card settings).

export type Prio = 'Critical' | 'Essential' | 'Non-essential';
export const PRIOS: Prio[] = ['Critical', 'Essential', 'Non-essential'];
export type PrioKw = Record<Prio, number>;
export interface LvFeederLoad { code: string; name: string; priority: Prio; conn: number; est: number }
export interface LvTrLoad { panel: string; conn: PrioKw; est: PrioKw; feeders: LvFeederLoad[] }
const zero = (): PrioKw => ({ Critical: 0, Essential: 0, 'Non-essential': 0 });
export const prioOf = (p: string): Prio => (PRIOS.includes(p as Prio) ? p : 'Essential') as Prio;
export const sumPrio = (x: PrioKw, keep: Iterable<Prio> = PRIOS) => [...keep].reduce((s, p) => s + (x[p] || 0), 0);

export function lvByTransformer(panels: any[], defaultDf = 0.7): Record<string, LvTrLoad> {
  const out: Record<string, LvTrLoad> = {};
  (panels || []).filter(p => p.configured && p.transformer && p.feeders?.length).forEach(p => {
    const t: LvTrLoad = out[p.transformer] || { panel: p.name, conn: zero(), est: zero(), feeders: [] };
    p.feeders.forEach((f: any) => {
      let conn = Number(f.connectedKw) || 0;
      if (f.area === 'UPS' && Array.isArray(f.upsLoads) && f.upsLoads.some((l: any) => Number(l.kw))) conn = f.upsLoads.reduce((s: number, l: any) => s + (Number(l.kw) || 0), 0);
      const df = f.area === 'UPS+N1' ? 0 : typeof f.df === 'number' ? f.df : defaultDf, pr = prioOf(f.priority);   // UPS+N1: estimated 0
      t.conn[pr] += conn; t.est[pr] += conn * df;
      t.feeders.push({ code: f.code, name: f.name, priority: pr, conn, est: conn * df });
    });
    out[p.transformer] = t;
  });
  return out;
}

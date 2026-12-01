import { Router, Request } from 'express';
import { HvConfig, LvReading } from '../models/Hv';
import User from '../models/User';

// /api/lv — 415 V LV panel load cards (one per transformer)
const router = Router();
const out = (d: any) => { const o = d?.toObject ? d.toObject() : d; return { ...o, id: String(o._id) }; };
const isManager = (req: Request) => ['manager', 'deputy_manager'].includes((req as any).user?.role);
const canRead = (req: Request) => isManager(req) || (req as any).user?.role === 'shift_engineer';
async function who(req: Request): Promise<string> {
  const u = (req as any).user || {};
  if (u.name) return `${u.name} (${u.email})`;
  try { const x: any = await User.findById(u.id); return x ? `${x.name} (${x.email})` : 'Unknown'; } catch { return 'Unknown'; }
}

const Fd = (code: string, name: string, section: string, breaker: string, ratingA: number, cable: string, lengthM: number, vdPct: number, kw: number, loadType: string, priority = 'Essential', extra: any = {}) =>
  ({ code, name, section, breaker, ratingA, cable, lengthM, vdPct, connectedKw: kw, loadType, priority, area: '', spare: false, ...extra });
// LV Panel-1 from the TR-1 LV SLD extract; the other panels are placeholders until their SLDs are added
const LV1 = {
  id: 'LV1', name: 'LV Panel-1', transformer: 'TR-1', kva: 2000, substation: 'SS-1', dg: true, dgName: 'DG-1', dgKva: 1650, volts: 415, pf: 0.9, configured: true,
  busbar: '415 V, 3200 A TPN+E, 55 kA, tinned copper 3 nos. 10×80 mm, Form 4',
  sections: [{ id: 'A', name: 'Section-A' }, { id: 'B', name: 'Section-B' }],
  incomers: [
    { id: 'IN1', name: 'Incomer-1 (TR-1)', source: 'Transformer', section: 'A', breaker: '3200 A 4P ACB, 65 kA (UV trip, EF + OL)', ratingA: 3200 },
    { id: 'IN2', name: 'Incomer-2 (DG-1)', source: 'DG', section: 'B', breaker: '3200 A 4P ACB, 65 kA (UV trip, EF + OL)', ratingA: 3200 },
  ],
  couplers: [{ id: 'BC-1', name: 'Bus coupler', between: ['A', 'B'], breaker: '3200 A 4P ACB', ratingA: 3200, normally: 'Closed' }],
  feeders: [
    Fd('RYB-01', 'Capacitor bank 900 kVAr (detuned, harmonic filter)', 'A', '2000 A TP ACB 55 kA', 2000, '11×1C×630 + 3×1C×300 ECC', 0, 0, 0, 'Capacitor bank', 'Non-essential', { kvar: 900 }),
    Fd('RYB-02', 'SMDB Mechanical Workshop', 'A', '100 A TP MCCB 55 kA', 100, '4C×35 + 1C×25 ECC', 140, 3.35, 47.35, 'Workshop / small power', 'Non-essential'),
    Fd('RYB-03', 'MCC-6 (Annealing Lehr 2 RHS)', 'A', '1000 A TP ACB 55 kA', 1000, '7×1C×630 + 2×1C×300 ECC', 70, 0.53, 537.0, 'Process / production line', 'Critical'),
    Fd('RYB-04', 'Compressor-01 (630 A 4P isolator WP)', 'B', '630 A TP MCCB 55 kA, ELR + shunt trip', 630, '2×4C×185 + 2×1C×95 ECC', 115, 2.19, 325.0, 'Air compressors', 'Essential'),
    Fd('RYB-05', 'Dryer-01 (40 A 4P isolator WP)', 'B', '40 A TP MCCB 55 kA, ELCB 40 A / 100 mA', 40, '4C×16 + 1C×16 ECC', 30, 0.54, 12.2, 'Air compressors', 'Essential'),
    Fd('RYB-06', 'Power cabinet P1 – furnace equipment', 'B', '630 A TP MCCB 55 kA', 630, '2×4C×240 + 2×1C×120 ECC', 185, 2.76, 320.0, 'Furnace / melting', 'Critical'),
    Fd('RYB-07', 'SMDB-Crane', 'B', '40 A TP MCCB 55 kA', 40, '4C×25 + 1C×16 ECC', 120, 1.84, 20.25, 'Cranes / hoists', 'Non-essential'),
    Fd('RYB-08', 'ESMDB-Plant-1', 'B', '100 A TP MCCB 55 kA', 100, '4C×35 + 1C×25 ECC', 50, 1.20, 43.28, 'Emergency / essential DB', 'Critical'),
    Fd('RYB-09', 'ESMDB-Plant-2', 'B', '100 A TP MCCB 55 kA', 100, '4C×50 + 1C×25 ECC', 125, 2.21, 45.09, 'Emergency / essential DB', 'Critical'),
    Fd('RYB-10', 'SMDB-SEF-1 (smoke extract fans)', 'B', '630 A TP MCCB 55 kA', 630, '2×4C×185 + 2×1C×95 ECC', 50, 1.05, 328.0, 'Fire / life safety', 'Critical'),
    Fd('RYB-11', 'Feeder RYB-11 (name to be confirmed)', 'B', '225 A TP MCCB 55 kA', 225, '4C×120 + 1C×70 ECC', 170, 3.25, 0, 'Other'),
    Fd('RYB-12', 'Feeder RYB-12 (name to be confirmed)', 'B', '225 A TP MCCB 55 kA', 225, '4C×120 + 1C×70 ECC', 170, 3.25, 0, 'Other'),
    Fd('RYB-13', 'Power cabinet for cutting line 1', 'B', '400 A TP MCCB 55 kA', 400, '4C×240 + 1C×120 ECC', 125, 2.43, 207.0, 'Glass processing machines', 'Essential'),
  ],
};
// LV Panel-2 / MDB-02 from the TR-2 LV SLD
const LV2 = {
  id: 'LV2', name: 'LV Panel-2 (MDB-02)', transformer: 'TR-2', kva: 2000, substation: 'SS-1', dg: true, dgName: 'DG-2', dgKva: 1650, volts: 415, pf: 0.9, configured: true,
  trDetails: 'Transformer-02 2000 kVA, 11000 / 415 V Dyn11, 50 Hz, 4% impedance, Federal make', location: 'LV Room 1', drawingTotalKw: 2084.0,
  genLoad: { tcl: 1432.0, df: 0.70, md: 1002.4, pf: 0.90, kva: 1591.11 },
  busbar: '415 V, 3200 A TPN+E, 55 kA, tinned copper 3 nos. 10×80 mm, Form 4',
  sections: [{ id: 'A', name: 'Section-A' }, { id: 'B', name: 'Section-B' }],
  incomers: [
    { id: 'IN1', name: 'Incomer-1 (TR-2)', source: 'Transformer', section: 'A', breaker: '3200 A 4P ACB, 65 kA (UV trip, EF + OL) · 14×1C×630 XLPE/PVC/CU', ratingA: 3200 },
    { id: 'IN2', name: 'Incomer-2 (DG-2)', source: 'DG', section: 'B', breaker: '3200 A 4P ACB, 65 kA (UV trip, EF + OL) · 14×1C×630 + 3×1C×300 ECC from generator synchronisation panel', ratingA: 3200 },
  ],
  couplers: [{ id: 'BC-1', name: 'Bus coupler', between: ['A', 'B'], breaker: '3200 A 4P ACB', ratingA: 3200, normally: 'Closed' }],
  feeders: [
    Fd('RYB-01', 'Capacitor bank 875 kVAr (detuned, harmonic filter)', 'A', '2000 A TP ACB 55 kA', 2000, '11×1C×630 + 3×1C×300 ECC', 0, 0, 0, 'Capacitor bank', 'Non-essential', { kvar: 875 }),
    Fd('RYB-02', 'MCC-5 (Annealing Lehr-1 LHS)', 'A', '1000 A TP ACB 55 kA', 1000, '7×1C×630 + 2×1C×300 ECC', 140, 0.90, 537.0, 'Process / production line', 'Critical'),
    Fd('RYB-03', 'Power cabinet P2 – furnace equipment (630 A 4P isolator)', 'B', '630 A TP MCCB 55 kA', 630, '2×4C×185 + 2×1C×95 ECC', 210, 3.82, 320.0, 'Furnace / melting', 'Critical'),
    Fd('RYB-04', 'Power cabinet – cutting line 2 (350 A 4P isolator)', 'B', '350 A TP MCCB 55 kA', 350, '4C×240 + 1C×120 ECC', 155, 3.76, 185.0, 'Glass processing machines', 'Essential'),
    Fd('RYB-05', 'Tempering oven drive unit & controls (125 A 4P isolator)', 'B', '125 A TP MCCB 55 kA', 125, '4C×95 + 1C×50 ECC', 330, 3.89, 60.0, 'Process / production line', 'Critical'),
    Fd('RYB-06', 'Batch conveyors for emergency cullet feeding (200 A 4P isolator WP)', 'B', '200 A TP MCCB 55 kA, ELR + shunt trip', 200, '4C×185 + 1C×95 ECC', 280, 3.67, 100.0, 'Process / production line', 'Critical'),
    Fd('RYB-07', 'Feeder RYB-07 (name to be confirmed)', 'B', '225 A TP MCCB 55 kA', 225, '4C×185 + 1C×95 ECC', 195, 3.24, 0, 'Other'),
    Fd('RYB-08', 'Feeder RYB-08 (name to be confirmed)', 'B', '225 A TP MCCB 55 kA', 225, '4C×185 + 1C×95 ECC', 195, 3.24, 0, 'Other'),
    Fd('RYB-09', 'Feeder RYB-09 (name to be confirmed)', 'B', '200 A TP MCCB 55 kA', 200, '4C×95 + 1C×50 ECC', 70, 1.67, 0, 'Other'),
    Fd('RYB-10', 'Feeder RYB-10 (name to be confirmed)', 'B', '200 A TP MCCB 55 kA', 200, '4C×95 + 1C×50 ECC', 70, 1.67, 0, 'Other'),
    Fd('RYB-11', 'SMDB-SEF-2 (smoke extract fans)', 'B', '400 A TP MCCB 55 kA', 400, '2×4C×120 + 1C×70 ECC', 125, 1.63, 216.0, 'Fire / life safety', 'Critical'),
    Fd('RYB-12', 'Belt conveyor – cullet return (500 A 4P isolator WP)', 'B', '500 A TP MCCB 55 kA, ELR + shunt trip', 500, '2×4C×185 + 2×1C×95 ECC', 70, 2.06, 250.0, 'Process / production line', 'Essential'),
    Fd('RYB-13', 'Annealing lehr LHS (63 A 4P isolator WP)', 'B', '63 A TP MCCB 55 kA, ELR + shunt trip', 63, '4C×25 + 1C×16 ECC', 80, 1.61, 30.0, 'Process / production line', 'Critical'),
    Fd('RYB-14', 'Annealing lehr RHS (63 A 4P isolator WP)', 'B', '63 A TP MCCB 55 kA, ELR + shunt trip', 63, '4C×25 + 1C×16 ECC', 150, 3.27, 30.0, 'Process / production line', 'Critical'),
  ],
};
// LV Panel-3 from the TR-3 LV SLD (no DG)
const LV3 = {
  id: 'LV3', name: 'LV Panel-3', transformer: 'TR-3', kva: 2000, substation: 'SS-1', dg: false, dgKva: 0, volts: 415, pf: 0.9, configured: true,
  busbar: '415 V, 3200 A TPN+E, 55 kA, tinned copper 3×10×80 mm, Form 4',
  sections: [{ id: 'A', name: 'Main bus' }],
  incomers: [{ id: 'IN1', name: 'Incomer-1 (TR-3)', source: 'Transformer', section: 'A', breaker: '3200 A 4P ACB', ratingA: 3200 }],
  couplers: [],
  feeders: [
    Fd('RYB-01', 'Compressor-02 (630 A 4P isolator WP)', 'A', '630 A TP MCCB 55 kA, ELR + shunt trip', 630, '2×4C×185 + 2×1C×95 ECC', 60, 1.19, 325.0, 'Air compressors', 'Essential'),
    Fd('RYB-02', 'Dryer-02 (40 A 4P isolator WP)', 'A', '40 A TP MCCB 55 kA, ELCB 40 A / 100 mA', 40, '4C×16 + 1C×16 ECC', 65, 0.96, 12.2, 'Air compressors', 'Essential'),
    Fd('RYB-03', 'SMDB-1-LL (service block)', 'A', '125 A TP MCCB 55 kA', 125, '4C×50 + 1C×25 ECC', 20, 0.59, 63.72, 'Office / admin building', 'Essential'),
    Fd('RYB-04', 'SMDB-GSW (glass storage warehouse)', 'A', '40 A TP MCCB 55 kA', 40, '4C×16 + 1C×16 ECC', 40, 0.75, 14.9, 'Warehouse / stores', 'Non-essential'),
    Fd('RYB-05', 'SMDB-BBS (big bag storage)', 'A', '63 A TP MCCB 55 kA', 63, '4C×50 + 1C×25 ECC', 305, 3.24, 27.96, 'Warehouse / stores', 'Non-essential'),
    Fd('RYB-06', 'Dosing / weighing / mixing (500 A 4P isolator WP)', 'A', '500 A TP MCCB 55 kA, ELR + shunt trip', 500, '2×4C×150 + 2×1C×95 ECC', 250, 3.90, 240.0, 'Process / production line', 'Essential'),
    Fd('RYB-07', 'SMDB-BH (batch house)', 'A', '300 A TP MCCB 55 kA', 300, '4C×300 + 1C×150 ECC', 255, 3.31, 161.16, 'Process / production line', 'Essential'),
    Fd('RYB-08', 'SMDB-PA (production area)', 'A', '500 A TP MCCB 55 kA', 500, '2×4C×185 + 2×1C×95 ECC', 100, 2.83, 247.95, 'Process / production line', 'Essential'),
    Fd('RYB-09', 'Raw material silo loading (225 A 4P isolator WP)', 'A', '225 A TP MCCB 55 kA, ELR + shunt trip', 225, '4C×185 + 1C×95 ECC', 260, 3.53, 120.0, 'Process / production line', 'Non-essential'),
    Fd('RYB-10', 'Roll earth system (500 A 4P isolator WP)', 'A', '500 A TP MCCB 55 kA, ELR + shunt trip', 500, '2×4C×185 + 2×1C×95 ECC', 265, 3.88, 260.0, 'Other', 'Essential'),
    Fd('RYB-11', 'Boogie furnace-01 (225 A 4P isolator WP)', 'A', '225 A TP MCCB 55 kA, ELR + shunt trip', 225, '4C×120 + 1C×70 ECC', 170, 3.29, 120.0, 'Furnace / melting', 'Essential'),
    Fd('RYB-12', 'Boogie furnace-02 (225 A 4P isolator WP)', 'A', '225 A TP MCCB 55 kA, ELR + shunt trip', 225, '4C×120 + 1C×70 ECC', 175, 3.38, 120.0, 'Furnace / melting', 'Essential'),
    Fd('RYB-13', 'Capacitor bank', 'A', '1600 A TP ACB 55 kA', 1600, '7×1C×630 + 2×1C×300 ECC', 0, 0, 0, 'Capacitor bank', 'Non-essential'),
  ],
};
// LV Panel-4 from the TR-4 LV SLD (Sub Station-2, no DG)
const LV4 = {
  id: 'LV4', name: 'LV Panel-4', transformer: 'TR-4', kva: 2000, substation: 'SS-2', dg: false, dgKva: 0, volts: 415, pf: 0.9, configured: true,
  busbar: '415 V, 3200 A TPN+E, 55 kA, 1 section, tinned copper 3×10×80 mm, Form 4',
  sections: [{ id: 'A', name: 'Main bus' }],
  incomers: [{ id: 'IN1', name: 'Incomer-1 (TR-4)', source: 'Transformer', section: 'A', breaker: '3200 A 4P ACB, 65 kA (UV trip, EF + OL)', ratingA: 3200 }],
  couplers: [],
  feeders: [
    Fd('RYB-01', 'Tempering oven-1 – furnace top heater (1000 A 4P isolator WP)', 'A', '1000 A TP ACB 55 kA', 1000, '7×1C×630 + 2×1C×300 ECC', 185, 1.02, 479.0, 'Furnace / melting', 'Essential'),
    Fd('RYB-02', 'Tempering oven-4# blowers (200 A 4P isolator WP)', 'A', '200 A TP MCCB 55 kA', 200, '4C×95 + 1C×50 ECC', 150, 2.69, 90.0, 'Process / production line', 'Essential'),
    Fd('RYB-03', 'Tempering oven-1 – furnace bottom heater (1000 A 4P isolator WP)', 'A', '1000 A TP ACB 55 kA', 1000, '7×1C×630 + 2×1C×300 ECC', 185, 1.02, 479.0, 'Furnace / melting', 'Essential'),
    Fd('RYB-04', 'Tempering oven-5# blowers (200 A 4P isolator WP)', 'A', '200 A TP MCCB 55 kA', 200, '4C×95 + 1C×50 ECC', 145, 2.61, 90.0, 'Process / production line', 'Essential'),
    Fd('RYB-05', 'CP-tempering oven-2 – furnace top heater (1000 A 4P isolator WP)', 'A', '1000 A TP ACB 55 kA', 1000, '7×1C×630 + 2×1C×300 ECC', 180, 1.00, 479.0, 'Furnace / melting', 'Essential'),
    Fd('RYB-06', 'MCC-1-Solar (process line 2)', 'A', '400 A TP MCCB 55 kA', 400, '2×4C×240 + 2×1C×120 ECC', 280, 2.75, 211.0, 'Process / production line', 'Essential'),
    Fd('RYB-07', 'MCC-4-Solar (process line 2)', 'A', '250 A TP MCCB 55 kA', 250, '4C×300 + 1C×150 ECC', 325, 3.60, 137.0, 'Process / production line', 'Essential'),
    Fd('RYB-08', 'Capacitor bank 825 kVAr (detuned, harmonic filter)', 'A', '2000 A TP ACB 55 kA', 2000, '11×1C×630 + 3×1C×300 ECC', 0, 0, 0, 'Capacitor bank', 'Non-essential', { kvar: 825 }),
  ],
};
// LV Panel-5 from the TR-5 LV SLD (Sub Station-2, no DG)
const LV5 = {
  id: 'LV5', name: 'LV Panel-5', transformer: 'TR-5', kva: 2000, substation: 'SS-2', dg: false, dgKva: 0, volts: 415, pf: 0.9, configured: true,
  busbar: '415 V, 3200 A TPN+E, 55 kA, 1 section, tinned copper 3×10×80 mm, Form 4',
  sections: [{ id: 'A', name: 'Main bus' }],
  incomers: [{ id: 'IN1', name: 'Incomer-1 (TR-5)', source: 'Transformer', section: 'A', breaker: '3200 A 4P ACB', ratingA: 3200 }],
  couplers: [],
  feeders: [
    Fd('RYB-01', 'Blower-1 (800 A 4P isolator WP)', 'A', '800 A TP MCCB 55 kA, ELR + shunt trip', 800, '2×4C×300 + 2×1C×150 ECC', 150, 2.78, 450.0, 'Process / production line', 'Essential'),
    Fd('RYB-02', 'Blower-2 (800 A panel)', 'A', '800 A TP MCCB 55 kA, ELR + shunt trip', 800, '2×4C×300 + 2×1C×150 ECC', 144, 2.68, 450.0, 'Process / production line', 'Essential'),
    Fd('RYB-03', 'Blower-3 (630 A panel)', 'A', '630 A TP MCCB 55 kA, ELR + shunt trip', 630, '2×4C×185 + 2×1C×95 ECC', 143, 2.62, 315.0, 'Process / production line', 'Essential'),
    Fd('RYB-04', 'SMDB-ETP/RO', 'A', '200 A TP MCCB 55 kA', 200, '2×4C×300 + 2×1C×150 ECC', 198, 3.49, 112.8, 'Pumps / cooling water', 'Essential'),
    Fd('RYB-05', 'Solar glass washing machine pump (40 A 4P isolator WP)', 'A', '40 A TP MCCB 55 kA, ELCB 40 A / 30 mA', 40, '4C×50 + 1C×25 ECC', 200, 3.77, 15.0, 'Pumps / cooling water', 'Non-essential'),
    Fd('RYB-06', 'Tempering oven-2 – furnace bottom heater (1000 A 4P isolator WP)', 'A', '1000 A TP ACB 55 kA', 1000, '7×1C×630 + 2×1C×300 ECC', 180, 1.02, 479.0, 'Furnace / melting', 'Essential'),
    Fd('RYB-07', 'Tempering oven-3 – furnace top heater (800 A 4P isolator WP)', 'A', '800 A TP MCCB 55 kA', 800, '7×1C×630 + 2×1C×300 ECC', 170, 3.53, 446.0, 'Furnace / melting', 'Essential'),
    Fd('RYB-08', 'Capacitor bank 950 kVAr (detuned, harmonic filter)', 'A', '2000 A TP ACB 55 kA', 2000, '11×1C×630 + 3×1C×300 ECC', 0, 0, 0, 'Capacitor bank', 'Non-essential', { kvar: 950 }),
  ],
};
// LV Panel-6 from the TR-6 LV SLD (Sub Station-2, no DG)
const LV6 = {
  id: 'LV6', name: 'LV Panel-6', transformer: 'TR-6', kva: 2000, substation: 'SS-2', dg: false, dgKva: 0, volts: 415, pf: 0.9, configured: true,
  busbar: '415 V, 3200 A TPN+E, 55 kA, 1 section, tinned copper 3×10×80 mm, Form 4',
  sections: [{ id: 'A', name: 'Main bus' }],
  incomers: [{ id: 'IN1', name: 'Incomer-1 (TR-6)', source: 'Transformer', section: 'A', breaker: '3200 A 4P ACB, 65 kA (UV trip, EF + OL)', ratingA: 3200 }],
  couplers: [],
  feeders: [
    Fd('RYB-01', 'Tempering oven-5 – furnace top / bottom heater (1000 A 4P isolator WP)', 'A', '1000 A TP ACB 55 kA', 1000, '7×1C×630 + 2×1C×300 ECC', 165, 0.93, 468.0, 'Furnace / melting', 'Essential'),
    Fd('RYB-02', 'Tempering oven-4 – furnace bottom heater (630 A 4P isolator WP)', 'A', '630 A TP MCCB 55 kA', 630, '2×4C×185 + 2×1C×95 ECC', 170, 3.11, 318.0, 'Furnace / melting', 'Essential'),
    Fd('RYB-03', 'Tempering oven-3 – furnace bottom heater (1000 A 4P isolator WP)', 'A', '1000 A TP ACB 55 kA', 1000, '7×1C×630 + 2×1C×300 ECC', 180, 0.96, 446.0, 'Furnace / melting', 'Essential'),
    Fd('RYB-04', 'Tempering oven-4 – furnace top heater (630 A 4P isolator WP)', 'A', '630 A TP MCCB 55 kA', 630, '2×4C×185 + 2×1C×95 ECC', 170, 3.11, 318.0, 'Furnace / melting', 'Essential'),
    Fd('RYB-05', 'MCC-2-Solar (process line 2)', 'A', '800 A TP MCCB 55 kA', 800, '7×1C×630 + 2×1C×300 ECC', 250, 1.28, 451.0, 'Process / production line', 'Essential'),
    Fd('RYB-06', 'MCC-3-Solar (process line 2)', 'A', '400 A TP MCCB 55 kA', 400, '4C×300 + 1C×150 ECC', 311, 3.73, 148.0, 'Process / production line', 'Essential'),
    Fd('RYB-07', 'MCC-5-Solar (process line 2)', 'A', '125 A TP MCCB 55 kA', 125, '4C×50 + 1C×25 ECC', 70, 1.95, 70.0, 'Process / production line', 'Essential'),
    Fd('RYB-08', 'Capacitor bank 930 kVAr (detuned, harmonic filter)', 'A', '2000 A TP ACB 55 kA', 2000, '11×1C×630 + 3×1C×300 ECC', 0, 0, 0, 'Capacitor bank', 'Non-essential', { kvar: 930 }),
  ],
};
// LV Panel-7 from the TR-7 LV SLD (Sub Station-1, no DG)
const LV7 = {
  id: 'LV7', name: 'LV Panel-7', transformer: 'TR-7', kva: 2000, substation: 'SS-1', dg: false, dgKva: 0, volts: 415, pf: 0.9, configured: true,
  busbar: '415 V, 3200 A TPN+E, 55 kA, 1 section, tinned copper 3×10×80 mm, Form 4',
  sections: [{ id: 'A', name: 'Main bus' }],
  incomers: [{ id: 'IN1', name: 'Incomer-1 (TR-7)', source: 'Transformer', section: 'A', breaker: '3200 A 4P ACB, 65 kA (UV trip, EF + OL)', ratingA: 3200 }],
  couplers: [],
  feeders: [
    Fd('RYB-01', 'Chiller-01 (630 A 4P isolator WP)', 'A', '630 A TP MCCB 25 kA', 630, '2×4C×300 + 2×1C×150 ECC', 265, 3.64, 340.0, 'HVAC / chillers', 'Essential'),
    Fd('RYB-02', 'Chiller-02 (630 A 4P isolator WP)', 'A', '630 A TP MCCB 25 kA', 630, '2×4C×300 + 2×1C×150 ECC', 270, 3.71, 340.0, 'HVAC / chillers', 'Essential'),
    Fd('RYB-03', 'Chiller-03 (630 A 4P isolator WP)', 'A', '630 A TP MCCB 25 kA', 630, '2×4C×300 + 2×1C×150 ECC', 275, 3.77, 340.0, 'HVAC / chillers', 'Essential'),
    Fd('RYB-04', 'Chiller-04 (630 A 4P isolator WP)', 'A', '630 A TP MCCB 25 kA', 630, '2×4C×300 + 2×1C×150 ECC', 280, 3.84, 340.0, 'HVAC / chillers', 'Essential'),
    Fd('RYB-05', 'Fire pump (400 A 4P isolator WP)', 'A', '400 A TP MCCB 25 kA, ELR + alarm (no trip)', 400, '4C×185 + 1C×95 ECC', 140, 2.42, 149.14, 'Fire / life safety', 'Critical'),
    Fd('RYB-06', 'Capacitor bank 650 kVAr (detuned, harmonic filter)', 'A', '1200 A TP ACB 55 kA', 1200, '11×1C×630 + 3×1C×300 ECC', 0, 0, 0, 'Capacitor bank', 'Non-essential', { kvar: 650 }),
  ],
};
// LV Panel-8 from the TR-8 LV SLD (Sub Station-2, no DG)
const LV8 = {
  id: 'LV8', name: 'LV Panel-8', transformer: 'TR-8', kva: 2000, substation: 'SS-2', dg: false, dgKva: 0, volts: 415, pf: 0.9, configured: true,
  busbar: '415 V, 3200 A TPN+E, 55 kA, 1 section, tinned copper 3×10×80 mm, Form 4',
  sections: [{ id: 'A', name: 'Main bus' }],
  incomers: [{ id: 'IN1', name: 'Incomer-1 (TR-8)', source: 'Transformer', section: 'A', breaker: '3200 A 4P ACB, 65 kA (UV trip, EF + OL)', ratingA: 3200 }],
  couplers: [],
  feeders: [
    Fd('RYB-01', 'CP1 heating equipment – tempering greenhouse glass line (1200 A 4P isolator WP)', 'A', '1200 A TP ACB 55 kA, ELR + shunt trip', 1200, '7×1C×630 + 2×1C×300 ECC', 140, 0.95, 600.0, 'Furnace / melting', 'Essential'),
    Fd('RYB-02', 'CP2 heating equipment – tempering greenhouse glass line (1200 A 4P isolator WP)', 'A', '1200 A TP ACB 55 kA, ELR + shunt trip', 1200, '7×1C×630 + 2×1C×300 ECC', 130, 0.89, 600.0, 'Furnace / melting', 'Essential'),
    Fd('RYB-03', 'SMDB-LA-GF (labour accommodation, ground floor)', 'A', '300 A TP MCCB 55 kA', 300, '4C×240 + 1C×120 ECC', 170, 2.48, 157.37, 'Lighting & small power', 'Essential'),
    Fd('RYB-04', 'SMDB-LA-FF (labour accommodation, first floor)', 'A', '200 A TP MCCB 55 kA', 200, '4C×120 + 1C×70 ECC', 180, 3.01, 103.29, 'Lighting & small power', 'Essential'),
    Fd('RYB-05', 'SMDB-LA-SF (labour accommodation, second floor)', 'A', '200 A TP MCCB 55 kA', 200, '4C×120 + 1C×70 ECC', 185, 3.21, 107.49, 'Lighting & small power', 'Essential'),
    Fd('RYB-06', 'SMDB-2-LL (service block)', 'A', '200 A TP MCCB 55 kA', 200, '4C×70 + 1C×35 ECC', 20, 0.61, 95.86, 'Office / admin building', 'Essential'),
    Fd('RYB-07', 'Capacitor bank 700 kVAr (detuned, harmonic filter)', 'A', '1600 A TP ACB 55 kA', 1600, '7×1C×630 + 2×1C×300 ECC', 0, 0, 0, 'Capacitor bank', 'Non-essential', { kvar: 700 }),
  ],
};
// LV Panel-9 from the TR-9 LV SLD (Sub Station-2, no DG)
const LV9 = {
  id: 'LV9', name: 'LV Panel-9', transformer: 'TR-9', kva: 2000, substation: 'SS-2', dg: false, dgKva: 0, volts: 415, pf: 0.9, configured: true,
  busbar: '415 V, 3200 A TPN+E, 55 kA, 1 section, tinned copper 3×10×80 mm, Form 4',
  sections: [{ id: 'A', name: 'Main bus' }],
  incomers: [{ id: 'IN1', name: 'Incomer-1 (TR-9)', source: 'Transformer', section: 'A', breaker: '3200 A 4P ACB, 65 kA (UV trip, EF + OL)', ratingA: 3200 }],
  couplers: [],
  feeders: [
    Fd('RYB-01', 'CP-1-Green, process line 1 (800 A 4P isolator WP)', 'A', '800 A TP MCCB 55 kA, ELR + shunt trip', 800, '2×4C×300 + 2×1C×150 ECC', 185, 3.24, 435.0, 'Process / production line', 'Essential'),
    Fd('RYB-02', 'CP-2-Green, process line 1 (630 A 4P isolator WP)', 'A', '630 A TP MCCB 55 kA, ELR + shunt trip', 630, '2×4C×185 + 2×1C×95 ECC', 217, 3.98, 326.0, 'Process / production line', 'Essential'),
    Fd('RYB-03', 'CP-3-Green, process line 1 (200 A 3PH)', 'A', '200 A TP MCCB 55 kA, ELR + shunt trip', 200, '4C×70 + 1C×35 ECC', 75, 1.82, 90.0, 'Process / production line', 'Essential'),
    Fd('RYB-04', 'CP-tempering oven – green quench unit-1 (500 A 4P isolator WP)', 'A', '500 A TP MCCB 55 kA, ELR + shunt trip', 500, '2×4C×150 + 2×1C×95 ECC', 180, 3.02, 256.0, 'Furnace / melting', 'Essential'),
    Fd('RYB-05', 'SMDB-DPA (downstream process area)', 'A', '200 A TP MCCB 55 kA', 200, '4C×120 + 1C×70 ECC', 130, 2.40, 113.11, 'Lighting & small power', 'Essential'),
    Fd('RYB-06', 'SMDB-FPW (finished product warehouse)', 'A', '200 A TP MCCB 55 kA', 200, '4C×70 + 1C×35 ECC', 120, 2.36, 74.15, 'Warehouse / stores', 'Non-essential'),
    Fd('RYB-07', 'SMDB-OFF (admin building)', 'A', '350 A TP MCCB 55 kA', 350, '4C×150 + 1C×95 ECC', 50, 1.25, 180.08, 'Office / admin building', 'Essential'),
    Fd('RYB-08', 'SMDB-Utility (utility area)', 'A', '300 A TP MCCB 55 kA', 300, '4C×150 + 1C×95 ECC', 20, 0.54, 166.0, 'Utilities (mixed)', 'Essential'),
    Fd('RYB-09', 'Capacitor bank 675 kVAr (detuned, harmonic filter)', 'A', '1600 A TP ACB 55 kA', 1600, '7×1C×630 + 2×1C×300 ECC', 0, 0, 0, 'Capacitor bank', 'Non-essential', { kvar: 675 }),
  ],
};
// LV Panel-10 from the TR-10 LV SLD (Sub Station-2, no DG)
const LV10 = {
  id: 'LV10', name: 'LV Panel-10', transformer: 'TR-10', kva: 2000, substation: 'SS-2', dg: false, dgKva: 0, volts: 415, pf: 0.9, configured: true,
  busbar: '415 V, 3200 A TPN+E, 55 kA, 1 section, tinned copper 3×10×80 mm, Form 4',
  sections: [{ id: 'A', name: 'Main bus' }],
  incomers: [{ id: 'IN1', name: 'Incomer-1 (TR-10)', source: 'Transformer', section: 'A', breaker: '3200 A 4P ACB, 65 kA (UV trip, EF + OL)', ratingA: 3200 }],
  couplers: [],
  feeders: [
    Fd('RYB-01', 'CP-cooling unit-01 (1200 A 3PH)', 'A', '1200 A TP ACB 55 kA, ELR + shunt trip', 1200, '7×1C×630 + 2×1C×300 ECC', 180, 1.37, 686.0, 'Process / production line', 'Essential'),
    Fd('RYB-02', 'Green house oven-3 (1200 A 4P isolator WP)', 'A', '1200 A TP ACB 55 kA, ELR + shunt trip', 1200, '7×1C×630 + 2×1C×300 ECC', 155, 1.20, 686.0, 'Furnace / melting', 'Essential'),
    Fd('RYB-03', 'CP-tempering oven – green quench unit-2 (400 A 4P isolator WP)', 'A', '400 A TP MCCB 55 kA, ELR + shunt trip', 400, '2×4C×150 + 2×1C×95 ECC', 160, 2.16, 200.0, 'Furnace / melting', 'Essential'),
    Fd('RYB-04', 'CP-cooling unit-02 (800 A 3PH)', 'A', '800 A TP MCCB 55 kA, ELR + shunt trip', 800, '2×4C×300 + 2×1C×150 ECC', 178, 3.25, 450.0, 'Process / production line', 'Essential'),
    Fd('RYB-05', 'Capacitor bank 850 kVAr (detuned, harmonic filter)', 'A', '1600 A TP ACB 55 kA', 1600, '11×1C×630 + 3×1C×300 ECC', 0, 0, 0, 'Capacitor bank', 'Non-essential', { kvar: 850 }),
  ],
};
// LV Panel-11 (station / auxiliary panel) from the TR-11 LV SLD (Sub Station-2, no DG) — feeders visible on the drawing extract
const LV11 = {
  id: 'LV11', name: 'Station / auxiliary panel', transformer: 'TR-11', kva: 500, substation: 'SS-2', dg: false, dgKva: 0, volts: 415, pf: 0.9, configured: true,
  location: 'Switchgear room',
  busbar: '415 V, 500 A TPN+E, 35 kA for 1 sec, 1 section, tinned copper bus bar 1 no. 10×30 mm',
  sections: [{ id: 'A', name: 'Main bus' }],
  incomers: [{ id: 'IN1', name: 'Incomer-1 (TR-11)', source: 'Transformer', section: 'A', breaker: '500 A TP MCCB, 40 kA · 1C×630 XLPE/PVC/SWA/CU + 1C×300 ECC Y/G', ratingA: 500 }],
  couplers: [],
  feeders: [
    Fd('RYB-01', 'DB-SG (switchgear room)', 'A', '40 A TP MCCB 25 kA', 40, '4C×16 + 1C×16 ECC', 0, 0, 11.15, 'Lighting & small power', 'Essential', { imaxA: 28.02, area: 'General - Light' }),
    Fd('RYB-02', 'Package unit (40 A 3PH 4P isolator WP)', 'A', '40 A TP MCCB 25 kA, ELCB 4P 40 A / 100 mA', 40, '4C×16 + 1C×16 ECC', 0, 0, 22.0, 'HVAC / chillers', 'Essential', { imaxA: 38.23, area: 'General - AC' }),
    Fd('RYB-03', 'Equipment M/C-01 (250 A 3PH 4P isolator)', 'A', '250 A TP MCCB 25 kA, ELR + shunt trip', 250, '4C×150 + 1C×95 ECC', 0, 0, 139.58, 'Other', 'Essential', { imaxA: 242.33 }),
    Fd('RYB-04', '11 kV switchgear panel light (20 A 1PH 2P isolator)', 'A', '20 A SP MCCB 25 kA, ELCB 2P 40 A / 100 mA', 20, '2C×4 + 1C×4 ECC', 0, 0, 4.0, 'Lighting & small power', 'Critical', { imaxA: 20.83, area: 'General - Light' }),
    Fd('RYB-05', 'Battery charger-01 (63 A 3PH 4P isolator, battery room)', 'A', '63 A TP MCCB 25 kA, ELR + shunt trip', 63, '4C×16 + 1C×16 ECC', 0, 0, 30.0, 'Emergency / essential DB', 'Critical', { imaxA: 52.08, area: 'General - Utilities' }),
    Fd('RYB-06', 'Battery charger-02 (63 A 3PH 4P isolator, battery room)', 'A', '63 A TP MCCB 25 kA, ELR + shunt trip', 63, '4C×16 + 1C×16 ECC', 0, 0, 30.0, 'Emergency / essential DB', 'Critical', { imaxA: 52.08, area: 'General - Utilities' }),
  ],
};
const stub = (n: number, tr: string, kva: number, ss: string, dg: boolean, name = `LV Panel-${n}`) => ({
  id: `LV${n}`, name, transformer: tr, kva, substation: ss, dg, dgKva: dg ? 1650 : 0, volts: 415, pf: 0.9, configured: false, busbar: '',
  sections: [{ id: 'A', name: 'Section-A' }],
  incomers: [{ id: 'IN1', name: `Incomer-1 (${tr})`, source: 'Transformer', section: 'A', breaker: '', ratingA: Math.round(kva * 1000 / (Math.sqrt(3) * 415)) }, ...(dg ? [{ id: 'IN2', name: 'Incomer-2 (DG 1650 kVA)', source: 'DG', section: 'A', breaker: '', ratingA: Math.round(kva * 1000 / (Math.sqrt(3) * 415)) }] : [])],
  couplers: [], feeders: [],
});
export const DEFAULT_LV = { panels: [
  LV1, LV2, LV3, LV7,
  LV4, LV5, LV6, LV8,
  LV9, LV10, LV11,
] };

// LV load types (LV Load Card drop-down). Older names saved in panels / UPS boards are mapped to the new list when read.
export const LV_LOAD_TYPES = ['Process Load', 'Motor Load', 'Heating Load', 'HVAC Load', 'Utility Load', 'Lighting Load', 'Building Load', 'IT & Control Load', 'Safety Load', 'Capacitor Bank', 'Other'];
const OLD_LOAD_TYPE: Record<string, string> = {
  'Process / production line': 'Process Load', 'Glass processing machines': 'Process Load', 'Furnace / melting': 'Heating Load',
  'Air compressors': 'Motor Load', 'Pumps / cooling water': 'Motor Load', 'Cranes / hoists': 'Motor Load', 'HVAC / chillers': 'HVAC Load',
  'Workshop / small power': 'Utility Load', 'Utilities (mixed)': 'Utility Load', 'Lighting & small power': 'Lighting Load',
  'Office / admin building': 'Building Load', 'Warehouse / stores': 'Building Load', 'Emergency / essential DB': 'Safety Load', 'Fire / life safety': 'Safety Load',
  'Capacitor bank': 'Capacitor Bank', 'Spare': 'Other', '': 'Other',
};
export const lvLoadType = (t: any) => { const v = String(t ?? '').trim(); return OLD_LOAD_TYPE[v] ?? v; };
const normFeeders = (o: any) => (o && Array.isArray(o.feeders) ? { ...o, feeders: o.feeders.map((f: any) => ({ ...f, loadType: lvLoadType(f.loadType) })) } : o);

async function getPanels(): Promise<any[]> {
  const c: any = await HvConfig.findOne({ key: 'lv' }).lean();
  const defs: any[] = JSON.parse(JSON.stringify(DEFAULT_LV.panels));
  if (!c?.data?.panels) return defs.map(normFeeders);
  // saved layout wins, except "SLD pending" panels that now have drawing data in the defaults; new default panels are added
  const saved: any[] = JSON.parse(JSON.stringify(c.data.panels));
  const merged = saved.map(p => { const d = defs.find(x => x.id === p.id); return d && !p.configured && d.configured ? d : p; });
  defs.forEach(d => { if (!merged.some(p => p.id === d.id)) merged.push(d); });
  return merged.map(normFeeders);
}
async function savePanels(panels: any[], by: string) {
  const cur: any = await HvConfig.findOne({ key: 'lv' }).lean();
  if (cur) await HvConfig.findByIdAndUpdate(String(cur._id), { $set: { data: { panels }, updatedBy: by } });
  else await HvConfig.create({ key: 'lv', data: { panels }, updatedBy: by });
}

router.get('/config', async (_req, res) => res.json({ panels: await getPanels() }));

// Energy-cost settings for the Area Load Card: EWE tariff classes, operating hours, default demand factor
export const DEFAULT_LV_SETTINGS = {
  hoursPerDay: 24, daysPerMonth: 30, defaultDf: 0.7, classBasis: 'monthly', method: 'class',
  tariff: [
    { cls: 'A', min: 0, max: 264000, fils: 45 }, { cls: 'A', min: 264001, max: 528000, fils: 42 }, { cls: 'B', min: 528001, max: 2640000, fils: 40 },
    { cls: 'C', min: 2640001, max: 5280000, fils: 38 }, { cls: 'D', min: 5280001, max: 10000000, fils: 35 }, { cls: 'E', min: 10000001, max: 20000000, fils: 32 },
    { cls: 'F', min: 20000001, max: 30000000, fils: 29 }, { cls: 'G', min: 30000001, max: 999999999, fils: 26 },
  ],
};
router.get('/settings', async (_req, res) => {
  const c: any = await HvConfig.findOne({ key: 'lv-settings' }).lean();
  res.json({ ...DEFAULT_LV_SETTINGS, ...(c?.data || {}), updatedBy: c?.updatedBy || '' });
});
router.put('/settings', async (req, res) => {
  if (!isManager(req)) return res.status(403).json({ message: 'Only the Manager or Deputy Manager can change the tariff / energy settings' });
  const b = req.body || {}, n = (v: any) => Number(v);
  const tariff = Array.isArray(b.tariff) ? b.tariff.map((t: any) => ({ cls: String(t.cls || '').trim(), min: n(t.min), max: n(t.max), fils: n(t.fils) })) : DEFAULT_LV_SETTINGS.tariff;
  if (!tariff.length || tariff.some((t: any) => !t.cls || isNaN(t.min) || isNaN(t.max) || isNaN(t.fils) || t.max < t.min || t.fils <= 0)) return res.status(400).json({ message: 'Check the tariff rows (class, min, max, fils / kWh)' });
  const data = { hoursPerDay: Math.min(24, Math.max(0, n(b.hoursPerDay) || 24)), daysPerMonth: Math.min(31, Math.max(1, n(b.daysPerMonth) || 30)),
    defaultDf: Math.min(1, Math.max(0, isNaN(n(b.defaultDf)) ? 0.7 : n(b.defaultDf))), classBasis: b.classBasis === 'yearly' ? 'yearly' : 'monthly', method: b.method === 'slab' ? 'slab' : 'class', tariff };
  const by = await who(req), cur: any = await HvConfig.findOne({ key: 'lv-settings' }).lean();
  if (cur) await HvConfig.findByIdAndUpdate(String(cur._id), { $set: { data, updatedBy: by } }); else await HvConfig.create({ key: 'lv-settings', data, updatedBy: by });
  res.json({ ...data, updatedBy: by });
});
router.put('/config/:panel', async (req, res) => {
  if (!isManager(req)) return res.status(403).json({ message: 'Only the Manager or Deputy Manager can change an LV panel layout' });
  const p = req.body || {};
  if (!Array.isArray(p.sections) || !p.sections.length || !Array.isArray(p.incomers) || !Array.isArray(p.feeders) || !Array.isArray(p.couplers)) return res.status(400).json({ message: 'Incomplete panel layout' });
  const codes = p.feeders.map((f: any) => String(f.code || '').trim());
  if (codes.some((c: string) => !c) || new Set(codes).size !== codes.length) return res.status(400).json({ message: 'Every feeder needs a unique feeder no. (e.g. RYB-01)' });
  const panels = await getPanels();
  const i = panels.findIndex(x => x.id === req.params.panel);
  if (i < 0) return res.status(404).json({ message: 'LV panel not found' });
  panels[i] = normFeeders({ ...p, id: req.params.panel, configured: true });
  await savePanels(panels, await who(req));
  res.json({ panels });
});
router.post('/config/:panel/reset', async (req, res) => {
  if (!isManager(req)) return res.status(403).json({ message: 'Only the Manager or Deputy Manager can reset an LV panel layout' });
  const panels = await getPanels(), def = DEFAULT_LV.panels.find(x => x.id === req.params.panel), i = panels.findIndex(x => x.id === req.params.panel);
  if (!def || i < 0) return res.status(404).json({ message: 'LV panel not found' });
  panels[i] = normFeeders(JSON.parse(JSON.stringify(def))); await savePanels(panels, await who(req));
  res.json({ panels });
});

router.get('/readings', async (req, res) => {
  const q: any = req.query.panel ? { panel: String(req.query.panel) } : {};
  res.json((await LvReading.find(q).sort({ at: -1 }).lean() as any[]).map(out));
});
const num = (v: any) => (v === '' || v === null || v === undefined || isNaN(Number(v))) ? undefined : Number(v);
const cleanSet = (o: any) => Object.fromEntries(Object.entries(o || {}).map(([k, v]: any) => [k, Object.fromEntries(['a', 'kw', 'pf', 'kwh'].map(f => [f, num(v?.[f])]).filter(([, x]) => x !== undefined))]).filter(([, v]: any) => Object.keys(v).length));
router.post('/readings', async (req, res) => {
  if (!canRead(req)) return res.status(403).json({ message: 'Only the Manager, Deputy or Engineers can enter LV readings' });
  const b = req.body || {};
  if (!(await getPanels()).some(p => p.id === b.panel)) return res.status(400).json({ message: 'Select the LV panel' });
  const at = new Date(String(b.at || ''));
  if (isNaN(at.getTime())) return res.status(400).json({ message: 'Select the reading date & time' });
  if (at.getTime() > Date.now() + 10 * 60000) return res.status(400).json({ message: 'Reading time is in the future' });
  const incomers = cleanSet(b.incomers), feeders = cleanSet(b.feeders);
  if (!Object.keys(incomers).length && !Object.keys(feeders).length) return res.status(400).json({ message: 'Enter at least one reading' });
  for (const [k, v] of Object.entries({ ...incomers, ...feeders }) as any) {
    if (v.pf !== undefined && (v.pf <= 0 || v.pf > 1)) return res.status(400).json({ message: `${k}: power factor must be between 0 and 1` });
    if ((v.a ?? 0) < 0 || (v.kw ?? 0) < 0 || (v.kwh ?? 0) < 0) return res.status(400).json({ message: `${k}: values cannot be negative` });
  }
  const by = await who(req);
  const doc = await LvReading.create({ panel: b.panel, at, shift: String(b.shift || ''), takenBy: String(b.takenBy || by.replace(/\s*\(.*\)$/, '')), volts: num(b.volts),
    incomers, feeders, couplers: Object.fromEntries(Object.entries(b.couplers || {}).filter(([, v]) => v === 'Open' || v === 'Closed')), remarks: String(b.remarks || ''), recordedBy: by, recordedById: (req as any).user?.id || '' });
  res.status(201).json(out(doc));
});
router.delete('/readings/:id', async (req, res) => {
  const r: any = await LvReading.findById(req.params.id).lean();
  if (!r) return res.status(404).json({ message: 'Reading not found' });
  if (!isManager(req) && r.recordedById !== (req as any).user?.id) return res.status(403).json({ message: 'Only the Manager / Deputy or the person who entered it can delete a reading' });
  await LvReading.findByIdAndDelete(req.params.id);
  res.json({ message: 'Deleted' });
});

// UPS / SMDB distribution boards — record only (their load is already counted on the LV feeder that supplies them)
const U = (code: string, name: string, breaker: string, ratingA: number, cable: string, lengthM: number, vdPct: number, kw: number, loadType = 'Pumps / cooling water', priority = 'Critical') =>
  ({ code, name, section: 'A', breaker, ratingA, cable, lengthM, vdPct, connectedKw: kw, loadType, priority, area: '', spare: false });
export const DEFAULT_UPS_BOARDS = [{
  id: 'UPS1', name: 'USMDB-UTILITY', fedFrom: '', incomer: '225 A TP MCCB 35 kA', incomerA: 225, cable: '', lengthM: 170,
  busbar: '415 V, 225 A TPN+E, 35 kA, 1 section, tinned copper bus bar 1 no. 10×20 mm', drawingTcl: 117.5, df: 0, location: '',
  feeders: [
    U('RYB-01', 'Circulation pump-01 (40 A 3PH 4P isolator WP)', '40 A TP MCCB 25 kA, ELCB 4P 40 A / 30 mA', 40, '4C×25 + 1C×16 ECC', 70, 3.98, 15.0),
    U('RYB-02', 'Circulation pump-02 (40 A 3PH 4P isolator WP)', '40 A TP MCCB 25 kA, ELCB 4P 40 A / 30 mA', 40, '4C×16 + 1C×16 ECC', 68, 3.96, 15.0),
    U('RYB-03', 'Circulation pump-03 (40 A 3PH 4P isolator WP)', '40 A TP MCCB 25 kA, ELCB 4P 40 A / 30 mA', 40, '4C×16 + 1C×16 ECC', 70, 3.98, 15.0),
    U('RYB-04', 'Circulation pump-04 (40 A 3PH 4P isolator WP)', '40 A TP MCCB 25 kA, ELCB 4P 40 A / 30 mA', 40, '4C×16 + 1C×16 ECC', 70, 3.98, 15.0),
    U('RYB-05', 'Inverter pump (63 A 3PH 4P isolator WP)', '63 A TP MCCB 25 kA, ELR + shunt trip', 63, '4C×35 + 1C×25 ECC', 45, 3.97, 33.0),
    U('RYB-06', 'R.O reject water (32 A 3PH 4P isolator WP)', '32 A TP MCCB 25 kA, ELCB 4P 40 A / 30 mA', 32, '4C×25 + 1C×16 ECC', 95, 3.98, 11.0),
    U('RYB-07', 'Transfer pump (25 A 3PH 4P isolator WP)', '25 A TP MCCB 25 kA, ELCB 4P 40 A / 30 mA', 25, '4C×6 + 1C×6 ECC', 100, 1.70, 6.0),
    U('RYB-08', 'Industrial pump (25 A 3PH 4P isolator WP)', '25 A TP MCCB 25 kA, ELCB 4P 40 A / 30 mA', 25, '4C×6 + 1C×6 ECC', 100, 1.64, 5.5),
    U('RYB-09', 'MES (20 A 3PH 4P isolator WP)', '20 A TP MCCB 25 kA, ELCB 4P 40 A / 30 mA', 20, '4C×4 + 1C×4 ECC', 100, 1.28, 2.0, 'Other'),
  ],
}, {
  id: 'UPS2', name: 'USMDB-LEHR+CUTTING', fedFrom: '', incomer: '200 A TP MCCB 35 kA', incomerA: 200, cable: '4C×95 + 1C×50 ECC', lengthM: 70, vdPct: 1.67,
  busbar: '415 V, 200 A TPN+E, 35 kA, 1 section, tinned copper bus bar 1 no. 10×20 mm', drawingTcl: 115.0, df: 0.8, location: 'UPS room',
  feeders: [
    U('RYB-01', 'MDB 1 & 2 control (20 A 3PH 4P isolator WP)', '20 A TP MCCB 25 kA, ELCB 4P 40 A / 100 mA', 20, '4C×4 + 1C×4 ECC', 20, 1.71, 2.0, 'Utilities (mixed)'),
    U('RYB-02', 'Annealing lehr-LHS (63 A 3PH 4P isolator WP)', '63 A TP MCCB 25 kA, ELR + shunt trip', 63, '4C×25 + 1C×16 ECC', 12, 1.92, 30.0, 'Process / production line'),
    U('RYB-03', 'Annealing lehr-RHS (63 A 3PH 4P isolator WP)', '63 A TP MCCB 25 kA, ELR + shunt trip', 63, '4C×25 + 1C×16 ECC', 10, 1.88, 30.0, 'Process / production line'),
    U('RYB-04', 'Batch plant control (32 A 3PH 4P isolator WP)', '32 A TP MCCB 25 kA, ELCB 4P 40 A / 100 mA', 32, '4C×10 + 1C×10 ECC', 10, 1.78, 10.0, 'Process / production line'),
    U('RYB-05', 'Lehr LHS control (25 A 3PH 4P isolator WP)', '25 A TP MCCB 25 kA, ELCB 4P 40 A / 100 mA', 25, '4C×6 + 1C×6 ECC', 35, 1.82, 4.0, 'Process / production line'),
    U('RYB-06', 'Lehr RHS control (25 A 3PH 4P isolator WP)', '25 A TP MCCB 25 kA, ELCB 4P 40 A / 100 mA', 25, '4C×6 + 1C×6 ECC', 40, 1.84, 4.0, 'Process / production line'),
    U('RYB-07', 'Lehr DCS (25 A 3PH 4P isolator WP)', '25 A TP MCCB 25 kA, ELCB 4P 40 A / 100 mA', 25, '4C×6 + 1C×6 ECC', 40, 1.88, 5.0, 'Process / production line'),
    U('RYB-08', 'Control cabinet cutting line-01 (40 A 3PH 4P isolator WP)', '40 A TP MCCB 25 kA, ELCB 4P 40 A / 100 mA', 40, '4C×16 + 1C×16 ECC', 10, 1.83, 15.0, 'Glass processing machines'),
    U('RYB-09', 'Control cabinet cutting line-02 (40 A 3PH 4P isolator WP)', '40 A TP MCCB 25 kA, ELCB 4P 40 A / 100 mA', 40, '4C×16 + 1C×16 ECC', 10, 1.83, 15.0, 'Glass processing machines'),
  ],
}, {
  id: 'UPS3', name: 'USMDB-FURNACE', fedFrom: '', incomer: '225 A TP MCCB 35 kA', incomerA: 225, cable: '', lengthM: 195, vdPct: 3.24,
  busbar: '415 V, 225 A TPN+E, 35 kA, 1 section, tinned copper bus bar 1 no. 10×20 mm', drawingTcl: 126.0, df: 0.8, location: 'UPS room',
  feeders: [
    U('RYB-01', 'Batch charger 1 – left hand side (25 A 3PH 4P isolator WP)', '25 A TP MCCB 25 kA, ELCB 4P 40 A / 30 mA', 25, '4C×6 + 1C×6 ECC', 30, 3.40, 5.0, 'Furnace / melting'),
    U('RYB-02', 'Batch charger 2 – right hand side (25 A 3PH 4P isolator WP)', '25 A TP MCCB 25 kA, ELCB 4P 40 A / 30 mA', 25, '4C×6 + 1C×6 ECC', 34, 3.42, 5.0, 'Furnace / melting'),
    U('RYB-03', 'Power supply for control equipment – furnace (40 A 3PH 4P isolator WP)', '40 A TP MCCB 25 kA, ELCB 4P 40 A / 30 mA', 40, '4C×16 + 1C×16 ECC', 9, 3.43, 20.0, 'Furnace / melting'),
    U('RYB-04', 'Rolling machine 1 – LHS, load as per OEM (100 A 3PH 4P isolator WP)', '100 A TP MCCB 25 kA, ELR + shunt trip', 100, '4C×50 + 1C×25 ECC', 10, 3.42, 48.0, 'Process / production line'),
    U('RYB-05', 'Rolling machine 2 – RHS, load as per OEM (100 A 3PH 4P isolator WP)', '100 A TP MCCB 25 kA, ELR + shunt trip', 100, '4C×50 + 1C×25 ECC', 10, 3.42, 48.0, 'Process / production line'),
  ],
}, {
  // SMDB (sub-main distribution boards) — record only as well
  id: 'SMDB2', kind: 'SMDB', name: 'SMDB-UTILITY', fedFrom: 'MDB-09 (LV Panel-9, TR-9) RYB-08', incomer: '300 A TP MCCB 35 kA', incomerA: 300, cable: '4C×150 + 1C×95 ECC', lengthM: 150, vdPct: 2.65,
  busbar: '415 V, 300 A TPN+E, 35 kA, 1 section, tinned copper bus bar 1 no. 10×25 mm', drawingTcl: 166.0, df: 0.8, location: 'Utility block',
  feeders: [
    { ...U('RYB-01', 'CP-RO PLANT (sub-board, see SMDB CP-RO PLANT)', '200 A TP MCCB 25 kA, ELR + shunt trip', 200, '4C×185 + 1C×95 ECC', 265, 3.46, 101.0, 'Pumps / cooling water', 'Essential'), imaxA: 175.35, area: 'R.O plant' },
    { ...U('RYB-02', 'E.T.P sellutor (40 A 3PH 4P isolator WP)', '40 A TP MCCB 25 kA, ELCB 4P 40 A / 30 mA', 40, '', 300, 3.65, 15.0, 'Pumps / cooling water', 'Essential'), imaxA: 26.04, area: 'ETP' },
    { ...U('RYB-03', 'Landscape pump-01 (32 A 3PH 4P isolator WP)', '40 A TP MCCB 25 kA, ELCB 4P 40 A / 30 mA', 40, '', 85, 1.88, 15.0, 'Pumps / cooling water', 'Non-essential'), imaxA: 26.04, area: 'Utility block' },
    { ...U('RYB-04', 'STP transfer pump (32 A 3PH 4P isolator WP)', '40 A TP MCCB 25 kA, ELCB 4P 40 A / 30 mA', 40, '', 90, 1.95, 15.0, 'Pumps / cooling water', 'Essential'), imaxA: 26.04, area: 'Utility block' },
    { ...U('RYB-05', 'STP (40 A 3PH 4P isolator WP)', '40 A TP MCCB 25 kA, ELCB 4P 40 A / 30 mA', 40, '', 80, 2.22, 20.0, 'Pumps / cooling water', 'Essential'), imaxA: 34.72, area: 'STP' },
  ],
}, {
  id: 'SMDB1', kind: 'SMDB', name: 'CP-RO PLANT', fedFrom: 'SMDB-UTILITY', incomer: '200 A TP MCCB 35 kA', incomerA: 200, cable: '4C×185 + 1C×95 ECC', lengthM: 310, vdPct: 2.46,
  busbar: '415 V, 200 A TPN+E, 35 kA, 1 section, tinned copper bus bar 1 no. 10×20 mm', drawingTcl: 101.0, df: 0.8, location: 'R.O plant',
  feeders: [
    { ...U('RYB-01', 'Fresh water filter (40 A 3PH 4P isolator WP)', '40 A TP MCCB 25 kA, ELCB 4P 40 A / 30 mA', 40, '', 0, 0, 11.0, 'Pumps / cooling water', 'Essential'), imaxA: 19.10 },
    { ...U('RYB-02', 'R.O plant / 33.5 CMH (63 A 3PH 4P isolator WP)', '63 A TP MCCB 25 kA, ELR + shunt trip', 63, '', 0, 0, 32.0, 'Pumps / cooling water', 'Essential'), imaxA: 55.56 },
    { ...U('RYB-03', 'R.O plant / 20 CMH (40 A 3PH 4P isolator WP)', '40 A TP MCCB 25 kA, ELCB 4P 40 A / 30 mA', 40, '', 0, 0, 22.0, 'Pumps / cooling water', 'Essential'), imaxA: 38.19 },
    { ...U('RYB-04', 'R.O plant / 3 CMH (32 A 3PH 4P isolator WP)', '32 A TP MCCB 25 kA, ELCB 4P 40 A / 30 mA', 32, '', 0, 0, 7.0, 'Pumps / cooling water', 'Essential'), imaxA: 12.15 },
    { ...U('RYB-05', 'Wash machine water (40 A 3PH 4P isolator WP)', '40 A TP MCCB 25 kA, ELCB 4P 40 A / 30 mA', 40, '', 0, 0, 11.0, 'Pumps / cooling water', 'Essential'), imaxA: 19.10 },
    { ...U('RYB-06', 'Waste water (40 A 3PH 4P isolator WP)', '40 A TP MCCB 25 kA, ELCB 4P 40 A / 30 mA', 40, '', 0, 0, 11.0, 'Pumps / cooling water', 'Essential'), imaxA: 19.10 },
    { ...U('RYB-07', 'De-watering (32 A 3PH 4P isolator WP)', '32 A TP MCCB 25 kA, ELCB 4P 40 A / 30 mA', 32, '', 0, 0, 7.0, 'Pumps / cooling water', 'Essential'), imaxA: 12.15 },
  ],
}, {
  id: 'SMDB3', kind: 'SMDB', name: 'SMDB ETP/RO', fedFrom: 'MDB-5 (LV Panel-5, TR-5) RYB-04', incomer: '200 A TP MCCB 35 kA', incomerA: 200, cable: '2×4C×300 + 2×1C×150 ECC', lengthM: 198, vdPct: 3.49,
  busbar: '415 V, 200 A TPN+E, 35 kA, 1 section, tinned copper bus bar 1 no. 10×20 mm', drawingTcl: 112.8, df: 0.8, location: 'R.O plant',
  feeders: [
    { ...U('RYB-01', 'RO1 transfer pump (32 A 3PH 4P isolator WP)', '40 A TP MCCB 25 kA, ELCB 4P 40 A / 30 mA', 40, '', 15, 2.75, 8.0, 'Pumps / cooling water', 'Essential'), imaxA: 13.85, area: 'R.O plant' },
    { ...U('RYB-02', 'RO2 permeate pump (40 A 3PH 4P isolator WP)', '63 A TP MCCB 25 kA, ELCB 4P 40 A / 30 mA', 63, '', 22, 3.85, 15.0, 'Pumps / cooling water', 'Essential'), imaxA: 26.04, area: 'R.O plant' },
    { ...U('RYB-03', 'RO3 permeate pump (32 A 3PH 4P isolator WP)', '32 A TP MCCB 25 kA, ELCB 4P 40 A / 30 mA', 32, '', 18, 2.7, 4.4, 'Pumps / cooling water', 'Essential'), imaxA: 7.64, area: 'R.O plant' },
    { ...U('RYB-04', 'Raw water transfer pump (32 A 3PH 4P isolator WP)', '40 A TP MCCB 25 kA, ELCB 4P 40 A / 30 mA', 40, '', 10, 2.7, 7.4, 'Pumps / cooling water', 'Essential'), imaxA: 12.85, area: 'R.O plant' },
    { ...U('RYB-05', 'ETP plant (80 A 3PH 4P isolator WP)', '80 A TP MCCB 25 kA, ELR + shunt trip', 80, '', 28, 3.23, 45.0, 'Pumps / cooling water', 'Essential'), imaxA: 78.13, area: 'R.O plant' },
    { ...U('RYB-06', 'ETP water supply pump (40 A 3PH 4P isolator WP)', '40 A TP MCCB 25 kA, ELCB 4P 40 A / 30 mA', 40, '', 14, 2.99, 22.0, 'Pumps / cooling water', 'Essential'), imaxA: 38.19, area: '' },
    { ...U('RYB-07', 'Submersible pump (32 A 3PH 4P isolator WP)', '32 A TP MCCB 25 kA, ELCB 4P 40 A / 30 mA', 32, '', 15, 2.79, 11.0, 'Pumps / cooling water', 'Essential'), imaxA: 19.1, area: '' },
  ],
}];
router.get('/ups-boards', async (_req, res) => {
  const c: any = await HvConfig.findOne({ key: 'lv-ups' }).lean();
  if (!c?.data?.boards) return res.json(DEFAULT_UPS_BOARDS.map(normFeeders));
  // built-in boards added later appear unless they were deleted on purpose
  const saved: any[] = c.data.boards, removed: string[] = c.data.removed || [];
  res.json([...saved, ...DEFAULT_UPS_BOARDS.filter(d => !saved.some(b => b.id === d.id) && !removed.includes(d.id))].map(normFeeders));
});
router.put('/ups-boards', async (req, res) => {
  if (!isManager(req)) return res.status(403).json({ message: 'Only the Manager or Deputy Manager can change the UPS boards' });
  const boards = Array.isArray(req.body?.boards) ? req.body.boards.map(normFeeders) : null;
  if (!boards || boards.some((b: any) => !String(b.name || '').trim() || !Array.isArray(b.feeders))) return res.status(400).json({ message: 'Every UPS board needs a name' });
  for (const b of boards) { const codes = b.feeders.map((f: any) => String(f.code || '').trim()); if (codes.some((c: string) => !c) || new Set(codes).size !== codes.length) return res.status(400).json({ message: `${b.name}: every feeder needs a unique feeder no.` }); }
  const by = await who(req), cur: any = await HvConfig.findOne({ key: 'lv-ups' }).lean();
  const before: string[] = (cur?.data?.boards || DEFAULT_UPS_BOARDS).map((b: any) => b.id).concat(DEFAULT_UPS_BOARDS.map(b => b.id));
  const removed = [...new Set([...(cur?.data?.removed || []), ...before.filter(id => !boards.some((b: any) => b.id === id))])];
  if (cur) await HvConfig.findByIdAndUpdate(String(cur._id), { $set: { data: { boards, removed }, updatedBy: by } }); else await HvConfig.create({ key: 'lv-ups', data: { boards, removed }, updatedBy: by });
  res.json(boards);
});

export default router;

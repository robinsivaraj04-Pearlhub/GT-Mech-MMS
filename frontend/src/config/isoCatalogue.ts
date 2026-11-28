// Audit checklist for the E&I (Electrical & Instrumentation) department of the solar glass plant:
// the E&I documents and records an auditor expects for ISO 9001, ISO 14001 and ISO 45001, clause by clause.
// kind: 'Mandatory document' = "maintain documented information" (a controlled document)
//       'Mandatory record'   = "retain documented information" (evidence / record)
//       'Recommended'        = not literally required, but auditors normally ask the E&I department for it
//       'Plant specific'     = legal / plant records the E&I department is responsible for
// freq: records that must be renewed — days after the last record before it is "due" (0 = no).
// perArea: one document / record is expected for every E&I area (or one marked "All areas").

export type IsoStd = '9001' | '14001' | '45001';
export type IsoKind = 'Mandatory document' | 'Mandatory record' | 'Recommended' | 'Plant specific';
export interface IsoReq { id: string; std: IsoStd; clause: string; title: string; kind: IsoKind; hint: string; freq?: number; docType?: string; perArea?: boolean; short?: string; }

export const ISO_STDS: Record<IsoStd, { code: string; name: string; short: string; color: string; bg: string; system: string }> = {
  '9001':  { code: 'ISO 9001',  name: 'Quality Management System',                  short: 'QMS',   color: '#2563EB', bg: '#EFF6FF', system: 'Quality' },
  '14001': { code: 'ISO 14001', name: 'Environmental Management System',            short: 'EMS',   color: '#16A34A', bg: '#F0FDF4', system: 'Environment' },
  '45001': { code: 'ISO 45001', name: 'Occupational Health & Safety Management System', short: 'OH&S', color: '#EA580C', bg: '#FFF7ED', system: 'Health & Safety' },
};

// E&I areas of the plant. 'All areas' = a document that covers every area.
export const ALL_AREAS = 'All areas';
export const EI_AREAS = ['Batch Plant', 'Furnace', 'Rolling Machine', 'Lehr', 'Cutting Line', 'Solar Processing Line', 'Switchgear', 'Green House'];

// Annex SL high-level structure — the same clause headings in all three standards
export const CLAUSES: Record<string, string> = {
  '4': 'Context of the organization', '5': 'Leadership', '6': 'Planning', '7': 'Support',
  '8': 'Operation', '9': 'Performance evaluation', '10': 'Improvement',
};

export const DOC_TYPES = ['Policy', 'Manual', 'Procedure', 'Work instruction', 'Drawing', 'Form / checklist', 'Register', 'Plan', 'Record', 'Report', 'Test certificate', 'Minutes', 'Certificate', 'Permit / licence', 'Training record', 'Software backup', 'Other'];

const MD: IsoKind = 'Mandatory document', MR: IsoKind = 'Mandatory record', RC: IsoKind = 'Recommended', PS: IsoKind = 'Plant specific';

export const ISO_CATALOGUE: IsoReq[] = [
  // ───────────────────────── ISO 9001 — QMS (E&I) ─────────────────────────
  { id: 'Q-4.1', std: '9001', clause: '4.1 / 4.2', title: 'E&I context & interested parties', kind: RC, hint: 'E&I internal / external issues (power reliability, spares lead time, obsolete PLCs, heat), needs of production, utility (power supplier), OEMs, contractors.', docType: 'Register' },
  { id: 'Q-4.3', std: '9001', clause: '4.3', title: 'Scope of E&I department within the QMS', kind: MD, hint: 'E&I services covered: power distribution & switchgear, drives & motors, PLC / DCS / SCADA, field instrumentation for Batch Plant, Furnace, Rolling Machine, Lehr, Cutting Line, Solar Processing Line and Green House.', docType: 'Manual' },
  { id: 'Q-4.4', std: '9001', clause: '4.4', title: 'E&I process map — breakdown, PM, calibration, spares, projects', kind: RC, hint: 'Inputs, outputs, owners and KPIs of each E&I process and its interface with production.', docType: 'Manual' },
  { id: 'Q-5.2', std: '9001', clause: '5.2', title: 'Quality policy (displayed in E&I workshop / control room)', kind: MD, hint: 'Company policy, communicated to the E&I team.', docType: 'Policy' },
  { id: 'Q-5.3', std: '9001', clause: '5.3', title: 'E&I organisation chart, job descriptions & authorities', kind: RC, hint: 'Shift engineers, technicians, electrical authorisation levels (the Org Chart module can be printed as evidence).', docType: 'Other' },
  { id: 'Q-6.1', std: '9001', clause: '6.1', title: 'E&I risk & opportunity register', kind: RC, hint: 'e.g. single-point failures (furnace control PLC, gas skid instruments, main incomer), obsolete hardware, critical spares; actions & review.', docType: 'Register', freq: 365 },
  { id: 'Q-6.2', std: '9001', clause: '6.2', title: 'E&I objectives & KPI targets', kind: MD, hint: 'Breakdown hours, MTBF / MTTR, PM compliance %, calibration compliance %, power outage minutes — with owner, target, timeline.', docType: 'Plan', freq: 365 },
  { id: 'Q-6.3', std: '9001', clause: '6.3', title: 'Management of change — PLC / DCS logic, setpoints, electrical modifications', kind: RC, hint: 'Change request, risk review, approval, testing, as-built update for control logic and electrical changes.', docType: 'Record' },
  { id: 'Q-7.1.3', short: 'PM records', std: '9001', clause: '7.1.3', title: 'Preventive maintenance schedule & records', kind: RC, hint: 'Motors, drives, MCCs, panels, instruments — PM plan and completed checklists (Job Tracker can be exported).', docType: 'Record', freq: 31, perArea: true },
  { id: 'Q-7.1.3b', std: '9001', clause: '7.1.3', title: 'Breakdown / failure history & root cause analysis', kind: RC, hint: 'Breakdown log with downtime, cause and action for repeated failures (Job Tracker / Logbook).', docType: 'Report', freq: 31 },
  { id: 'Q-7.1.3c', short: 'Drawings (as-built)', std: '9001', clause: '7.1.3', title: 'Electrical & instrumentation drawings (SLD, P&ID, loop, panel wiring) — as-built', kind: RC, hint: 'Current revision of single line diagrams, P&IDs, loop diagrams, panel GA / wiring and cable schedules for each area.', docType: 'Drawing', perArea: true },
  { id: 'Q-7.1.3d', short: 'PLC / HMI backups', std: '9001', clause: '7.1.3', title: 'PLC / DCS / SCADA / HMI program backups', kind: RC, hint: 'Latest backup with date and version for each controller; stored off-line.', docType: 'Software backup', freq: 183, perArea: true },
  { id: 'Q-7.1.3e', std: '9001', clause: '7.1.3', title: 'Critical spares list & minimum stock', kind: RC, hint: 'Critical E&I spares per area (drives, cards, thermocouples, sensors) with stock and lead time (Spare Parts module).', docType: 'Register' },
  { id: 'Q-7.1.5a', short: 'Instrument register', std: '9001', clause: '7.1.5', title: 'Instrument & measuring equipment register with calibration plan', kind: RC, hint: 'Process instruments (thermocouples, pyrometers, gas & air flow meters, pressure / level transmitters, load cells, thickness / dimension gauges) and test equipment (Tools Master).', docType: 'Register', perArea: true },
  { id: 'Q-7.1.5b', short: 'Calibration certificates', std: '9001', clause: '7.1.5.2', title: 'Calibration certificates (process instruments & test equipment)', kind: MR, hint: 'Traceable certificates: furnace / regenerator thermocouples, pyrometers, gas flow meters, batch weighing load cells, lehr temperature controllers, cutting-line gauges, multimeters / insulation testers.', docType: 'Test certificate', freq: 365, perArea: true },
  { id: 'Q-7.1.6', std: '9001', clause: '7.1.6', title: 'E&I technical library & lessons learned', kind: RC, hint: 'OEM manuals, datasheets, fault-finding notes for each area.', docType: 'Other' },
  { id: 'Q-7.2', std: '9001', clause: '7.2', title: 'E&I competence — training records & skills matrix', kind: MR, hint: 'Qualifications, electrical authorisation, PLC / drive training, OEM training, effectiveness evaluation.', docType: 'Training record', freq: 365 },
  { id: 'Q-7.3', std: '9001', clause: '7.3 / 7.4', title: 'E&I awareness & communication (shift handover, toolbox talks)', kind: RC, hint: 'Shift handover log, communication with production on planned shutdowns.', docType: 'Record' },
  { id: 'Q-7.5', std: '9001', clause: '7.5', title: 'E&I document master list & document control', kind: RC, hint: 'Numbering, approval and revision of E&I SOPs, drawings and forms; retention of records. This module serves as the master list.', docType: 'Procedure' },
  { id: 'Q-8.1', std: '9001', clause: '8.1', title: 'E&I maintenance plan / annual shutdown plan', kind: MD, hint: 'Planning of PM, calibration and shutdown jobs per area.', docType: 'Plan', freq: 365 },
  { id: 'Q-8.4a', std: '9001', clause: '8.4', title: 'E&I supplier & contractor evaluation', kind: MR, hint: 'Electrical / instrument suppliers, calibration labs, OEM service providers, rental and outsourced contractors (Outsource / Rental modules).', docType: 'Record', freq: 365 },
  { id: 'Q-8.4b', std: '9001', clause: '8.4', title: 'Purchase specifications & incoming inspection of E&I material', kind: RC, hint: 'RFQ / PO technical specs, inspection of received E&I material (Purchase module).', docType: 'Record' },
  { id: 'Q-8.5.1', short: 'E&I SOPs', std: '9001', clause: '8.5.1', title: 'E&I SOPs & work instructions', kind: RC, hint: 'Operation & maintenance instructions for drives, PLC, furnace firing control, lehr zone control, cutting-line servo / vision, switchgear operation.', docType: 'Work instruction', perArea: true },
  { id: 'Q-8.5.6', std: '9001', clause: '8.5.6', title: 'Records of changes to process parameters / control setpoints', kind: MR, hint: 'Who changed which setpoint or interlock, why, and approval.', docType: 'Record' },
  { id: 'Q-8.6', std: '9001', clause: '8.6', title: 'Commissioning / loop check / SAT records for new or modified equipment', kind: MR, hint: 'Loop checks, interlock tests, FAT / SAT reports, handover to production.', docType: 'Report' },
  { id: 'Q-8.7', std: '9001', clause: '8.7', title: 'Nonconforming output caused by E&I faults', kind: MR, hint: 'Quality losses due to instrument / control failures and the action taken.', docType: 'Record' },
  { id: 'Q-9.1.1', std: '9001', clause: '9.1.1', title: 'Monthly E&I KPI report', kind: MR, hint: 'Breakdowns, downtime, MTBF / MTTR, PM & calibration compliance, power interruptions, cost.', docType: 'Report', freq: 31 },
  { id: 'Q-9.1.2', std: '9001', clause: '9.1.2', title: 'Internal customer (production) feedback on E&I service', kind: RC, hint: 'Feedback / complaints from production areas and response.', docType: 'Record', freq: 365 },
  { id: 'Q-9.2a', std: '9001', clause: '9.2', title: 'Internal audit of E&I department — plan & report', kind: MR, hint: 'Audit checklist, findings, auditor.', docType: 'Report', freq: 365 },
  { id: 'Q-9.3', std: '9001', clause: '9.3', title: 'E&I input to management review', kind: MR, hint: 'E&I performance, resources, risks and improvements presented at management review.', docType: 'Minutes', freq: 365 },
  { id: 'Q-10.2', std: '9001', clause: '10.2', title: 'E&I nonconformity & corrective action records (CAPA)', kind: MR, hint: 'Root cause, action and effectiveness for repeated failures / audit findings (Audits & NCR / CAPA).', docType: 'Record' },
  { id: 'Q-10.3', std: '9001', clause: '10.3', title: 'E&I improvement projects', kind: RC, hint: 'Upgrades, automation, reliability improvements with results (Projects module).', docType: 'Record' },

  // ───────────────────────── ISO 14001 — EMS (E&I) ─────────────────────────
  { id: 'E-4.1', std: '14001', clause: '4.1 / 4.2', title: 'E&I environmental context', kind: RC, hint: 'Energy use, SF6 switchgear, transformer oil, batteries, e-waste, refrigerants (Green House / HVAC).', docType: 'Register' },
  { id: 'E-4.3', std: '14001', clause: '4.3', title: 'Scope of the EMS covering E&I activities', kind: MD, hint: 'E&I activities and areas included.', docType: 'Manual' },
  { id: 'E-5.2', std: '14001', clause: '5.2', title: 'Environmental policy (communicated to E&I)', kind: MD, hint: 'Company policy, communicated to the E&I team.', docType: 'Policy' },
  { id: 'E-6.1.1', std: '14001', clause: '6.1.1', title: 'E&I environmental risks & opportunities', kind: MD, hint: 'e.g. transformer oil leak, SF6 release, energy waste from idle drives, solar / VFD energy-saving opportunities.', docType: 'Register', freq: 365 },
  { id: 'E-6.1.2', short: 'Aspects & impacts', std: '14001', clause: '6.1.2', title: 'E&I environmental aspects & impacts register', kind: MD, hint: 'Electricity & gas consumption, transformer / hydraulic oil, lead-acid / Li batteries, e-waste, cables & scrap, SF6, refrigerant, lamps, noise — per area with significance.', docType: 'Register', freq: 365, perArea: true },
  { id: 'E-6.1.3', std: '14001', clause: '6.1.3', title: 'Compliance obligations relevant to E&I', kind: MD, hint: 'Waste (oil, batteries, e-waste) disposal rules, ozone-depleting substances, emission monitoring requirements in the plant permit.', docType: 'Register', freq: 365 },
  { id: 'E-6.2', std: '14001', clause: '6.2', title: 'Energy & environmental objectives (E&I)', kind: MD, hint: 'kWh per ton glass, compressed-air leak reduction, power factor, LED / VFD retrofits.', docType: 'Plan', freq: 365 },
  { id: 'E-7.2', std: '14001', clause: '7.2', title: 'E&I environmental awareness training', kind: MR, hint: 'Waste segregation, oil / battery handling, spill response.', docType: 'Training record', freq: 365 },
  { id: 'E-8.1a', std: '14001', clause: '8.1', title: 'Handling & disposal procedure — transformer oil, batteries, e-waste, SF6, refrigerants', kind: MD, hint: 'Storage, labelling, licensed disposal; SF6 / refrigerant recovery by certified technicians.', docType: 'Procedure' },
  { id: 'E-8.2a', std: '14001', clause: '8.2', title: 'Emergency response — transformer oil spill / fire, gas leak', kind: MD, hint: 'Spill kits at transformers, bund checks, isolation steps.', docType: 'Plan' },
  { id: 'E-8.2b', std: '14001', clause: '8.2', title: 'Spill / emergency drill records (E&I)', kind: MR, hint: 'Drill report with lessons learned.', docType: 'Record', freq: 365 },
  { id: 'E-9.1a', std: '14001', clause: '9.1.1', title: 'CEMS / stack emission analyser calibration & availability', kind: MR, hint: 'Calibration and maintenance of furnace stack analysers (NOx, SOx, dust, O2) and data availability.', docType: 'Test certificate', freq: 183 },
  { id: 'E-9.1d', short: 'Energy report', std: '14001', clause: '9.1.1', title: 'Energy monitoring — electricity & gas consumption report', kind: PS, hint: 'Monthly kWh per area from power meters, MD, power factor, natural gas to furnace; specific energy per ton glass.', docType: 'Report', freq: 31, perArea: true },
  { id: 'E-9.1c', std: '14001', clause: '9.1.1', title: 'Calibration of energy meters & gas flow meters', kind: MR, hint: 'Meters used for energy / emission reporting.', docType: 'Test certificate', freq: 365 },
  { id: 'E-9.1e', std: '14001', clause: '9.1.1', title: 'Compressed air leak survey', kind: RC, hint: 'Ultrasonic leak survey and repairs.', docType: 'Report', freq: 365 },
  { id: 'E-9.1.2', std: '14001', clause: '9.1.2', title: 'Evaluation of compliance — E&I obligations', kind: MR, hint: 'Check of waste disposal, emission monitoring, refrigerant / SF6 records.', docType: 'Record', freq: 365 },
  { id: 'E-P2', std: '14001', clause: 'Legal', title: 'Waste disposal records — used oil, batteries, e-waste, cables (licensed contractor)', kind: PS, hint: 'Manifests and contractor licence copies.', docType: 'Record', freq: 92 },
  { id: 'E-P3', std: '14001', clause: '8.1', title: 'E&I chemical register & SDS', kind: PS, hint: 'Transformer oil, contact cleaner, battery electrolyte, SF6, refrigerants, solvents.', docType: 'Register', freq: 365 },
  { id: 'E-P4', std: '14001', clause: '8.1', title: 'SF6 inventory & gas handling records (switchgear)', kind: PS, hint: 'SF6 quantity per breaker / RMU, top-ups, leak checks, recovery.', docType: 'Register', freq: 365 },
  { id: 'E-9.2', std: '14001', clause: '9.2', title: 'Internal audit report (EMS) — E&I', kind: MR, hint: 'Findings for E&I activities.', docType: 'Report', freq: 365 },
  { id: 'E-10.2', std: '14001', clause: '10.2', title: 'E&I environmental incidents & corrective actions', kind: MR, hint: 'Oil leaks, emission analyser downtime, exceedances and actions.', docType: 'Record' },

  // ───────────────────────── ISO 45001 — OH&S (E&I) ─────────────────────────
  { id: 'S-4.3', std: '45001', clause: '4.3', title: 'Scope of the OH&S system covering E&I work', kind: MD, hint: 'E&I activities, workers and contractors covered.', docType: 'Manual' },
  { id: 'S-5.2', std: '45001', clause: '5.2', title: 'OH&S policy (communicated to E&I)', kind: MD, hint: 'Company policy, communicated to the E&I team and contractors.', docType: 'Policy' },
  { id: 'S-5.3', std: '45001', clause: '5.3', title: 'Electrical safety roles — authorised / competent persons list', kind: MD, hint: 'Who may switch HV / LV, issue permits, work live-dead; authorisation letters.', docType: 'Register', freq: 365 },
  { id: 'S-5.4', std: '45001', clause: '5.4', title: 'E&I participation in safety committee / toolbox talks', kind: RC, hint: 'Minutes and toolbox talk records.', docType: 'Minutes', freq: 31 },
  { id: 'S-6.1.2', short: 'HIRA', std: '45001', clause: '6.1.2', title: 'HIRA / risk assessment for E&I activities', kind: MD, hint: 'Electrical shock & arc flash, work near furnace (heat, molten glass), working at height on cranes / lehr, rotating machinery on rolling machine & cutting line, confined spaces (regenerators, cable trenches), gas skid, Green House.', docType: 'Register', freq: 365, perArea: true },
  { id: 'S-6.1.2b', std: '45001', clause: '6.1.2', title: 'Arc flash study & PPE category labels (switchgear / MCC)', kind: RC, hint: 'Incident energy study, labels on panels, arc-rated PPE.', docType: 'Report' },
  { id: 'S-6.1.3', std: '45001', clause: '6.1.3', title: 'Legal requirements — electrical safety', kind: MD, hint: 'UAE OSH requirements, utility / authority wiring regulations, Civil Defence code for fire systems.', docType: 'Register', freq: 365 },
  { id: 'S-6.2', std: '45001', clause: '6.2', title: 'E&I safety objectives', kind: MD, hint: 'Zero electrical incidents, LOTO audits, permit compliance, training hours.', docType: 'Plan', freq: 365 },
  { id: 'S-7.2', std: '45001', clause: '7.2', title: 'E&I safety training records', kind: MR, hint: 'LOTO, electrical safety / NFPA 70E, HV switching, working at height, confined space, first aid, fire fighting.', docType: 'Training record', freq: 365 },
  { id: 'S-8.1a', std: '45001', clause: '8.1', title: 'Electrical permit-to-work & LOTO procedure', kind: MD, hint: 'PTW, isolation, lock-out / tag-out, test-before-touch; filed permits.', docType: 'Procedure' },
  { id: 'S-8.1a2', short: 'LOTO points', std: '45001', clause: '8.1', title: 'Isolation point / LOTO point list', kind: RC, hint: 'Energy isolation points per machine (electrical, pneumatic, hydraulic).', docType: 'Register', perArea: true },
  { id: 'S-8.1b', std: '45001', clause: '8.1.2', title: 'E&I PPE matrix & insulated tools register', kind: RC, hint: 'Arc-rated clothing, insulated gloves (test dates), insulated tools, heat-resistant PPE near furnace (Tools Master).', docType: 'Register' },
  { id: 'S-8.1c', std: '45001', clause: '8.1.3', title: 'Safety review in MOC for E&I changes (interlocks, safety circuits)', kind: RC, hint: 'Risk review before bypassing / changing interlocks, emergency stops, burner management.', docType: 'Record' },
  { id: 'S-8.1d', std: '45001', clause: '8.1.4', title: 'E&I contractor safety — method statements & risk assessments', kind: RC, hint: 'For contractor electrical / instrument work (Outsource module).', docType: 'Record' },
  { id: 'S-8.1e', short: 'Interlock / E-stop tests', std: '45001', clause: '8.1', title: 'Interlock / emergency stop / safety device test records', kind: MR, hint: 'E-stops, guard switches, light curtains (cutting line), furnace burner safety interlocks, gas detection trips.', docType: 'Record', freq: 183, perArea: true },
  { id: 'S-8.2a', std: '45001', clause: '8.2', title: 'Emergency response — power failure, electrical fire, electrocution', kind: MD, hint: 'Furnace power-failure response (standby DG / UPS), first response to electric shock.', docType: 'Plan' },
  { id: 'S-8.2b', std: '45001', clause: '8.2', title: 'Emergency drill records involving E&I (power failure / fire)', kind: MR, hint: 'Drill report with lessons learned.', docType: 'Record', freq: 365 },
  { id: 'S-9.1b', std: '45001', clause: '9.1.1', title: 'Calibration of gas detectors & safety instruments', kind: MR, hint: 'Fixed & portable gas detectors (natural gas, CO), flame scanners, temperature switches.', docType: 'Test certificate', freq: 183 },
  { id: 'S-9.1c', short: 'Safety inspections', std: '45001', clause: '9.1.1', title: 'E&I safety inspections (panels, cable trays, earthing, housekeeping)', kind: MR, hint: 'Monthly inspection checklist with actions.', docType: 'Form / checklist', freq: 31, perArea: true },
  { id: 'S-9.2', std: '45001', clause: '9.2', title: 'Internal audit report (OH&S) — E&I', kind: MR, hint: 'Including LOTO / permit audits.', docType: 'Report', freq: 365 },
  { id: 'S-10.2a', std: '45001', clause: '10.2', title: 'E&I incident / near-miss investigations & actions', kind: MR, hint: 'Electrical incidents, near misses, root cause and actions.', docType: 'Record' },
  { id: 'S-P1', std: '45001', clause: 'Legal', title: 'Fire alarm, fire fighting & emergency lighting maintenance records', kind: PS, hint: 'Quarterly maintenance by approved contractor; Civil Defence certificate.', docType: 'Record', freq: 92 },
  { id: 'S-P3', std: '45001', clause: 'Legal', title: 'Lifting equipment third-party inspection (E&I cranes / hoists / man-lifts)', kind: PS, hint: 'Yearly certificates for cranes and man-lifts used by E&I.', docType: 'Certificate', freq: 365 },
  { id: 'S-P5', short: 'Thermography', std: '45001', clause: '8.1', title: 'Thermography of switchgear, MCCs & panels', kind: PS, hint: 'Infrared survey with hot-spot actions.', docType: 'Report', freq: 365, perArea: true },
  { id: 'S-P5b', std: '45001', clause: '8.1', title: 'Earth pit / earthing resistance & lightning protection test reports', kind: PS, hint: 'Earth resistance per pit, lightning arrestor checks.', docType: 'Test certificate', freq: 365 },
  { id: 'S-P5c', std: '45001', clause: '8.1', title: 'Switchgear, transformer & protection relay test records', kind: PS, hint: 'Breaker maintenance, relay secondary injection / settings, transformer oil BDV / DGA, IR & PI tests.', docType: 'Test certificate', freq: 365 },
  { id: 'S-P5d', std: '45001', clause: '8.1', title: 'UPS, battery & standby DG test records', kind: PS, hint: 'Battery discharge tests, UPS service, DG load test (furnace / control-room supply).', docType: 'Record', freq: 183 },
  { id: 'S-P6', std: '45001', clause: '8.1', title: 'Insulated gloves / tools & safety equipment test records', kind: PS, hint: 'Rubber gloves, HV sticks, voltage detectors — periodic test dates.', docType: 'Test certificate', freq: 183 },
];

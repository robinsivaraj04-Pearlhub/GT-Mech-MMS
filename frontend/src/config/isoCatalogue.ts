// Audit checklist: documented information an auditor expects for ISO 9001, ISO 14001 and ISO 45001,
// clause by clause, plus records typical for a solar (patterned / tempered) glass plant.
// kind: 'Mandatory document' = "maintain documented information" (a controlled document)
//       'Mandatory record'   = "retain documented information" (evidence / record)
//       'Recommended'        = not literally required, but auditors normally ask for it
//       'Plant specific'     = legal / plant records expected for a glass plant in the UAE
// freq: records that must be renewed — days after the last record before it is "due" (0 = no).

export type IsoStd = '9001' | '14001' | '45001';
export type IsoKind = 'Mandatory document' | 'Mandatory record' | 'Recommended' | 'Plant specific';
export interface IsoReq { id: string; std: IsoStd; clause: string; title: string; kind: IsoKind; hint: string; freq?: number; docType?: string; }

export const ISO_STDS: Record<IsoStd, { code: string; name: string; short: string; color: string; bg: string; system: string }> = {
  '9001':  { code: 'ISO 9001',  name: 'Quality Management System',                  short: 'QMS',   color: '#2563EB', bg: '#EFF6FF', system: 'Quality' },
  '14001': { code: 'ISO 14001', name: 'Environmental Management System',            short: 'EMS',   color: '#16A34A', bg: '#F0FDF4', system: 'Environment' },
  '45001': { code: 'ISO 45001', name: 'Occupational Health & Safety Management System', short: 'OH&S', color: '#EA580C', bg: '#FFF7ED', system: 'Health & Safety' },
};

// Annex SL high-level structure — the same clause headings in all three standards
export const CLAUSES: Record<string, string> = {
  '4': 'Context of the organization', '5': 'Leadership', '6': 'Planning', '7': 'Support',
  '8': 'Operation', '9': 'Performance evaluation', '10': 'Improvement',
};

export const DOC_TYPES = ['Policy', 'Manual', 'Procedure', 'Work instruction', 'Form', 'Register', 'Plan', 'Record', 'Report', 'Minutes', 'Certificate', 'Permit / licence', 'Training record', 'Other'];

const MD: IsoKind = 'Mandatory document', MR: IsoKind = 'Mandatory record', RC: IsoKind = 'Recommended', PS: IsoKind = 'Plant specific';

export const ISO_CATALOGUE: IsoReq[] = [
  // ───────────────────────── ISO 9001 — QMS ─────────────────────────
  { id: 'Q-4.1', std: '9001', clause: '4.1 / 4.2', title: 'Context analysis & interested parties', kind: RC, hint: 'SWOT / PESTLE, internal & external issues, needs and expectations of customers, suppliers, authorities.', docType: 'Register' },
  { id: 'Q-4.3', std: '9001', clause: '4.3', title: 'Scope of the QMS', kind: MD, hint: 'Products (solar glass: patterned, tempered, AR-coated), site, and justification for any requirement not applicable (e.g. 8.3 design).', docType: 'Manual' },
  { id: 'Q-4.4', std: '9001', clause: '4.4', title: 'Process map, process interaction & process owners', kind: RC, hint: 'Batch house → furnace → rolling → annealing lehr → cutting → tempering / coating → packing → dispatch; inputs, outputs, KPIs.', docType: 'Manual' },
  { id: 'Q-5.2', std: '9001', clause: '5.2', title: 'Quality policy', kind: MD, hint: 'Signed by top management, communicated and displayed.', docType: 'Policy' },
  { id: 'Q-5.3', std: '9001', clause: '5.3', title: 'Organisation chart, roles, responsibilities & authorities', kind: RC, hint: 'Org chart and job descriptions (the Org Chart module can be printed as evidence).', docType: 'Other' },
  { id: 'Q-6.1', std: '9001', clause: '6.1', title: 'Risk & opportunity register', kind: RC, hint: 'Risks and opportunities with actions and effectiveness review.', docType: 'Register', freq: 365 },
  { id: 'Q-6.2', std: '9001', clause: '6.2', title: 'Quality objectives & action plans', kind: MD, hint: 'Measurable objectives (yield %, rejection %, customer complaints, OTIF) with owner, target and timeline.', docType: 'Plan', freq: 365 },
  { id: 'Q-6.3', std: '9001', clause: '6.3', title: 'Planning of changes', kind: RC, hint: 'Change requests / MOC for product, process or system changes.', docType: 'Record' },
  { id: 'Q-7.1.3', std: '9001', clause: '7.1.3 / 7.1.4', title: 'Infrastructure & preventive maintenance records', kind: RC, hint: 'PM schedule and records for furnace, rolling machine, lehr, cutting & tempering lines, utilities (Job Tracker / Logbook can be exported).', docType: 'Record', freq: 31 },
  { id: 'Q-7.1.5a', std: '9001', clause: '7.1.5', title: 'Measuring equipment register & calibration plan', kind: RC, hint: 'All instruments used for product / process acceptance with calibration due dates (see Tools Master).', docType: 'Register' },
  { id: 'Q-7.1.5b', std: '9001', clause: '7.1.5.2', title: 'Calibration / verification certificates', kind: MR, hint: 'Traceable to national / international standards; thickness gauges, transmittance meter, thermocouples, pyrometers, weighing scales.', docType: 'Certificate', freq: 365 },
  { id: 'Q-7.1.6', std: '9001', clause: '7.1.6', title: 'Organisational knowledge', kind: RC, hint: 'Lessons learned, technical library, furnace operating know-how.', docType: 'Other' },
  { id: 'Q-7.2', std: '9001', clause: '7.2', title: 'Competence evidence — training records & skills matrix', kind: MR, hint: 'Qualifications, training attendance, effectiveness evaluation, skills matrix per position.', docType: 'Training record', freq: 365 },
  { id: 'Q-7.3', std: '9001', clause: '7.3 / 7.4', title: 'Awareness & communication (induction, communication matrix)', kind: RC, hint: 'Induction records, toolbox talks, what / when / with whom / how to communicate.', docType: 'Record' },
  { id: 'Q-7.5', std: '9001', clause: '7.5', title: 'Control of documented information (procedure + master list)', kind: RC, hint: 'Document numbering, approval, revision, distribution, retention period of records. This module can serve as the master list.', docType: 'Procedure' },
  { id: 'Q-8.1', std: '9001', clause: '8.1', title: 'Operational planning — control plan / production plan', kind: MD, hint: 'Control plan per product with process parameters, inspection points and acceptance criteria.', docType: 'Plan' },
  { id: 'Q-8.2', std: '9001', clause: '8.2.3', title: 'Review of customer requirements (order / contract review)', kind: MR, hint: 'Specifications, tolerances, packaging and delivery agreed before acceptance; records of changes to orders.', docType: 'Record' },
  { id: 'Q-8.3', std: '9001', clause: '8.3', title: 'Design & development records (or N/A justification)', kind: MR, hint: 'New glass pattern / coating development: inputs, reviews, verification, validation, changes. Mark N/A with justification if not done on site.', docType: 'Record' },
  { id: 'Q-8.4a', std: '9001', clause: '8.4', title: 'Supplier evaluation, selection & re-evaluation', kind: MR, hint: 'Criteria and results for raw material (sand, soda ash, dolomite, limestone), natural gas, packaging and service providers.', docType: 'Record', freq: 365 },
  { id: 'Q-8.4b', std: '9001', clause: '8.4', title: 'Approved supplier list & incoming material inspection', kind: RC, hint: 'Raw material COA / test reports, incoming inspection records.', docType: 'Register' },
  { id: 'Q-8.5.1', std: '9001', clause: '8.5.1', title: 'Work instructions / SOPs for production & maintenance', kind: RC, hint: 'Batch mixing, furnace operation, rolling, lehr, cutting, tempering, coating, packing; E&I maintenance SOPs.', docType: 'Work instruction' },
  { id: 'Q-8.5.2', std: '9001', clause: '8.5.2', title: 'Identification & traceability records', kind: MR, hint: 'Batch / lot / pallet labels linking finished glass to production date, line and shift.', docType: 'Record', freq: 31 },
  { id: 'Q-8.5.3', std: '9001', clause: '8.5.3', title: 'Customer / supplier property records', kind: MR, hint: 'Loss or damage of customer-owned items (racks, packaging, drawings).', docType: 'Record' },
  { id: 'Q-8.5.6', std: '9001', clause: '8.5.6', title: 'Control of changes in production', kind: MR, hint: 'Review of changes, who authorised, actions.', docType: 'Record' },
  { id: 'Q-8.6', std: '9001', clause: '8.6', title: 'Product release — inspection & test records', kind: MR, hint: 'Thickness, dimensions, flatness / bow, solar transmittance, fragmentation & strength (tempered), visual defects; who released the product.', docType: 'Record', freq: 31 },
  { id: 'Q-8.6b', std: '9001', clause: '8.6', title: 'Product type test certificates (solar glass)', kind: PS, hint: 'Third-party reports, e.g. tempered safety glass (EN 12150-1), solar transmittance (ISO 9050 / IEC 62805), as required by customers.', docType: 'Certificate', freq: 365 },
  { id: 'Q-8.7', std: '9001', clause: '8.7', title: 'Nonconforming output records (NCR, rejects, concessions)', kind: MR, hint: 'Description, action taken, concessions, who decided.', docType: 'Record' },
  { id: 'Q-9.1.1', std: '9001', clause: '9.1.1', title: 'Monitoring & measurement results / KPI report', kind: MR, hint: 'Monthly KPIs: pull rate, yield, rejection, downtime, energy per ton.', docType: 'Report', freq: 31 },
  { id: 'Q-9.1.2', std: '9001', clause: '9.1.2', title: 'Customer satisfaction & complaints register', kind: RC, hint: 'Survey results, complaint log with investigation and response.', docType: 'Register', freq: 365 },
  { id: 'Q-9.2a', std: '9001', clause: '9.2', title: 'Internal audit programme', kind: MR, hint: 'Annual plan covering all processes and clauses.', docType: 'Plan', freq: 365 },
  { id: 'Q-9.2b', std: '9001', clause: '9.2', title: 'Internal audit reports & auditor competence', kind: MR, hint: 'Checklists, findings, auditor qualification.', docType: 'Report', freq: 365 },
  { id: 'Q-9.3', std: '9001', clause: '9.3', title: 'Management review minutes', kind: MR, hint: 'All required inputs and outputs (decisions, resources, improvement).', docType: 'Minutes', freq: 365 },
  { id: 'Q-10.2', std: '9001', clause: '10.2', title: 'Nonconformity & corrective action records (CAPA)', kind: MR, hint: 'Root cause, action, effectiveness check (the Quality Module NCR / CAPA register can be used).', docType: 'Record' },
  { id: 'Q-10.3', std: '9001', clause: '10.3', title: 'Continual improvement records', kind: RC, hint: 'Kaizen, improvement projects, savings.', docType: 'Record' },

  // ───────────────────────── ISO 14001 — EMS ─────────────────────────
  { id: 'E-4.1', std: '14001', clause: '4.1 / 4.2', title: 'Environmental context & interested parties', kind: RC, hint: 'Environmental conditions (water scarcity, heat, dust), neighbours, authorities, customers’ requirements.', docType: 'Register' },
  { id: 'E-4.3', std: '14001', clause: '4.3', title: 'Scope of the EMS', kind: MD, hint: 'Site boundaries, activities, products and services.', docType: 'Manual' },
  { id: 'E-5.2', std: '14001', clause: '5.2', title: 'Environmental policy', kind: MD, hint: 'Commitment to protection of the environment, pollution prevention, compliance obligations, continual improvement.', docType: 'Policy' },
  { id: 'E-5.3', std: '14001', clause: '5.3', title: 'EMS roles, responsibilities & authorities', kind: RC, hint: 'Environment coordinator, waste handler, emergency team.', docType: 'Other' },
  { id: 'E-6.1.1', std: '14001', clause: '6.1.1', title: 'Risks & opportunities (environment) and process to address them', kind: MD, hint: 'Register of risks / opportunities related to aspects, obligations and context.', docType: 'Register', freq: 365 },
  { id: 'E-6.1.2', std: '14001', clause: '6.1.2', title: 'Environmental aspects & impacts register (with significance criteria)', kind: MD, hint: 'Furnace stack emissions (NOx, SOx, dust, CO2), natural gas & electricity use, water, batch dust, cullet, refractory waste, used oil, noise, heat.', docType: 'Register', freq: 365 },
  { id: 'E-6.1.3', std: '14001', clause: '6.1.3', title: 'Compliance obligations (legal register)', kind: MD, hint: 'UAE federal environmental law and RAK environment authority requirements, permit conditions, customer requirements.', docType: 'Register', freq: 365 },
  { id: 'E-6.2', std: '14001', clause: '6.2', title: 'Environmental objectives & programmes', kind: MD, hint: 'Energy per ton glass, CO2 intensity, water use, cullet / waste recycling %, with action plans.', docType: 'Plan', freq: 365 },
  { id: 'E-7.2', std: '14001', clause: '7.2', title: 'Competence & awareness records (environment)', kind: MR, hint: 'Training on waste segregation, spill response, chemical handling.', docType: 'Training record', freq: 365 },
  { id: 'E-7.4', std: '14001', clause: '7.4', title: 'Communication records (internal & external, authority correspondence)', kind: MR, hint: 'Letters to / from authorities, complaints from neighbours, reporting.', docType: 'Record' },
  { id: 'E-8.1a', std: '14001', clause: '8.1', title: 'Operational control procedures (environment)', kind: MD, hint: 'Waste management, chemical & fuel storage, spill control, emission control, dust control in batch house.', docType: 'Procedure' },
  { id: 'E-8.1b', std: '14001', clause: '8.1', title: 'Life-cycle perspective & outsourced processes control', kind: RC, hint: 'Packaging, transport, end-of-life; environmental requirements to contractors and suppliers.', docType: 'Record' },
  { id: 'E-8.2a', std: '14001', clause: '8.2', title: 'Emergency preparedness & response plan (environment)', kind: MD, hint: 'Gas leak, oil / chemical spill, fire, molten glass run-out — environmental consequences.', docType: 'Plan' },
  { id: 'E-8.2b', std: '14001', clause: '8.2', title: 'Emergency drill records (spill, gas leak)', kind: MR, hint: 'Drill report with lessons learned.', docType: 'Record', freq: 180 },
  { id: 'E-9.1a', std: '14001', clause: '9.1.1', title: 'Furnace stack emission monitoring reports', kind: MR, hint: 'NOx, SOx, particulate, CO by accredited lab or CEMS, compared with permit limits.', docType: 'Report', freq: 180 },
  { id: 'E-9.1b', std: '14001', clause: '9.1.1', title: 'Ambient air, noise & effluent monitoring', kind: MR, hint: 'Boundary noise, ambient dust, wastewater / cooling water discharge results.', docType: 'Report', freq: 365 },
  { id: 'E-9.1c', std: '14001', clause: '9.1.1', title: 'Calibration of environmental monitoring equipment (CEMS, flow meters)', kind: MR, hint: 'Certificates for analysers, meters used for reporting.', docType: 'Certificate', freq: 365 },
  { id: 'E-9.1d', std: '14001', clause: '9.1.1', title: 'Energy & utility consumption records', kind: PS, hint: 'Monthly natural gas, electricity, water, diesel; specific energy per ton glass.', docType: 'Report', freq: 31 },
  { id: 'E-9.1e', std: '14001', clause: '9.1.1', title: 'Greenhouse gas (carbon) inventory', kind: RC, hint: 'Scope 1 (natural gas, batch carbonates), scope 2 (electricity); yearly.', docType: 'Report', freq: 365 },
  { id: 'E-9.1.2', std: '14001', clause: '9.1.2', title: 'Evaluation of compliance records', kind: MR, hint: 'Periodic check of each legal requirement / permit condition with result.', docType: 'Record', freq: 365 },
  { id: 'E-P1', std: '14001', clause: 'Legal', title: 'Environmental permit / operating licence', kind: PS, hint: 'Valid environmental permit from the RAK authority — enter “valid until” as the review date.', docType: 'Permit / licence' },
  { id: 'E-P2', std: '14001', clause: 'Legal', title: 'Waste disposal manifests & waste contractor licences', kind: PS, hint: 'Hazardous (used oil, batteries, chemicals, refractory) and non-hazardous waste; licensed transporter / recycler.', docType: 'Record', freq: 31 },
  { id: 'E-P3', std: '14001', clause: '8.1', title: 'Chemical register & safety data sheets (SDS)', kind: PS, hint: 'All chemicals, oils, gases on site with current SDS.', docType: 'Register', freq: 365 },
  { id: 'E-9.2', std: '14001', clause: '9.2', title: 'Internal audit programme & reports (EMS)', kind: MR, hint: 'Plan and reports covering the EMS.', docType: 'Report', freq: 365 },
  { id: 'E-9.3', std: '14001', clause: '9.3', title: 'Management review minutes (EMS)', kind: MR, hint: 'Including compliance status, objectives, aspects, communications.', docType: 'Minutes', freq: 365 },
  { id: 'E-10.2', std: '14001', clause: '10.2', title: 'Environmental nonconformity & corrective action records', kind: MR, hint: 'Exceedances, spills, complaints with corrective actions.', docType: 'Record' },

  // ───────────────────────── ISO 45001 — OH&S ─────────────────────────
  { id: 'S-4.1', std: '45001', clause: '4.1 / 4.2', title: 'OH&S context & needs of workers / interested parties', kind: RC, hint: 'Heat, shift work, contractors, Civil Defence, MOHRE, insurers.', docType: 'Register' },
  { id: 'S-4.3', std: '45001', clause: '4.3', title: 'Scope of the OH&S management system', kind: MD, hint: 'Site, activities, workers and contractors covered.', docType: 'Manual' },
  { id: 'S-5.2', std: '45001', clause: '5.2', title: 'OH&S policy', kind: MD, hint: 'Safe and healthy working conditions, eliminate hazards, consultation of workers, compliance.', docType: 'Policy' },
  { id: 'S-5.3', std: '45001', clause: '5.3', title: 'OH&S roles, responsibilities & authorities', kind: MD, hint: 'Safety officer, fire wardens, first-aiders, permit issuers, emergency team.', docType: 'Other' },
  { id: 'S-5.4', std: '45001', clause: '5.4', title: 'Consultation & participation of workers (safety committee minutes)', kind: RC, hint: 'Monthly safety committee meetings with worker representatives.', docType: 'Minutes', freq: 31 },
  { id: 'S-6.1.1', std: '45001', clause: '6.1.1', title: 'OH&S risks & opportunities and process to address them', kind: MD, hint: 'Register with actions; link to HIRA.', docType: 'Register', freq: 365 },
  { id: 'S-6.1.2', std: '45001', clause: '6.1.2', title: 'Hazard identification & risk assessment (HIRA / JSA)', kind: MD, hint: 'Molten glass & furnace hot work, glass handling cuts, tempering line, forklifts & cranes, HV / LV electrical, natural gas, working at height, confined spaces (regenerators), noise, heat stress.', docType: 'Register', freq: 365 },
  { id: 'S-6.1.3', std: '45001', clause: '6.1.3', title: 'Legal & other requirements register (OH&S)', kind: MD, hint: 'UAE labour law OSH requirements, Civil Defence code, midday break rule, emirate regulations.', docType: 'Register', freq: 365 },
  { id: 'S-6.2', std: '45001', clause: '6.2', title: 'OH&S objectives & programmes', kind: MD, hint: 'LTIFR, near-miss reporting, training hours, inspections completed.', docType: 'Plan', freq: 365 },
  { id: 'S-7.2', std: '45001', clause: '7.2', title: 'Safety training & competence records', kind: MR, hint: 'Induction, fire fighting, first aid, forklift / crane operator licences, electrical authorisation, permit issuer training.', docType: 'Training record', freq: 365 },
  { id: 'S-7.4', std: '45001', clause: '7.4', title: 'OH&S communication records', kind: MR, hint: 'Toolbox talks, safety alerts, notices to contractors.', docType: 'Record', freq: 31 },
  { id: 'S-8.1a', std: '45001', clause: '8.1', title: 'Permit-to-work system (hot work, confined space, height, electrical isolation / LOTO)', kind: MD, hint: 'PTW procedure and filed permits; LOTO register for electrical & mechanical isolation.', docType: 'Procedure' },
  { id: 'S-8.1b', std: '45001', clause: '8.1.2', title: 'PPE matrix & PPE issue register', kind: RC, hint: 'Heat-resistant clothing, cut-resistant gloves & sleeves, face shields, safety shoes, hearing protection.', docType: 'Register' },
  { id: 'S-8.1c', std: '45001', clause: '8.1.3', title: 'Management of change (MOC) records', kind: RC, hint: 'Risk review before changes to equipment, process or organisation.', docType: 'Record' },
  { id: 'S-8.1d', std: '45001', clause: '8.1.4', title: 'Contractor safety — prequalification, induction & monitoring', kind: RC, hint: 'Contractor evaluation, method statements, risk assessments, site induction (see Outsource module).', docType: 'Record' },
  { id: 'S-8.2a', std: '45001', clause: '8.2', title: 'Emergency preparedness & response plan (OH&S)', kind: MD, hint: 'Fire, gas leak, molten glass run-out, electrical shock, heat stroke, evacuation, assembly points.', docType: 'Plan' },
  { id: 'S-8.2b', std: '45001', clause: '8.2', title: 'Fire / evacuation drill records', kind: MR, hint: 'Drill report, evacuation time, lessons learned.', docType: 'Record', freq: 180 },
  { id: 'S-9.1a', std: '45001', clause: '9.1.1', title: 'Workplace monitoring & safety inspection records', kind: MR, hint: 'Noise, heat (WBGT), dust surveys; weekly / monthly safety inspections.', docType: 'Report', freq: 31 },
  { id: 'S-9.1b', std: '45001', clause: '9.1.1', title: 'Calibration of safety monitoring equipment', kind: MR, hint: 'Gas detectors, noise meters, WBGT meters.', docType: 'Certificate', freq: 365 },
  { id: 'S-9.1.2', std: '45001', clause: '9.1.2', title: 'Evaluation of compliance (OH&S)', kind: MR, hint: 'Periodic check of legal requirements with result.', docType: 'Record', freq: 365 },
  { id: 'S-9.2', std: '45001', clause: '9.2', title: 'Internal audit programme & reports (OH&S)', kind: MR, hint: 'Plan and reports.', docType: 'Report', freq: 365 },
  { id: 'S-9.3', std: '45001', clause: '9.3', title: 'Management review minutes (OH&S)', kind: MR, hint: 'Including incidents, consultation, legal compliance, objectives.', docType: 'Minutes', freq: 365 },
  { id: 'S-10.2a', std: '45001', clause: '10.2', title: 'Incident / near-miss investigation & corrective actions', kind: MR, hint: 'Accident register, investigation reports (root cause), corrective actions and their effectiveness.', docType: 'Record' },
  { id: 'S-10.2b', std: '45001', clause: '9.1.1', title: 'Monthly safety statistics (LTI, LTIFR, near misses, man-hours)', kind: PS, hint: 'Monthly safety performance report.', docType: 'Report', freq: 31 },
  { id: 'S-P1', std: '45001', clause: 'Legal', title: 'Civil Defence certificate (fire safety completion / renewal)', kind: PS, hint: 'Enter “valid until” as the review date.', docType: 'Certificate' },
  { id: 'S-P2', std: '45001', clause: '8.2', title: 'Fire alarm, fire fighting & emergency lighting maintenance records', kind: PS, hint: 'Quarterly maintenance by approved contractor; extinguisher inspection tags.', docType: 'Record', freq: 92 },
  { id: 'S-P3', std: '45001', clause: 'Legal', title: 'Lifting equipment & forklift third-party inspection certificates', kind: PS, hint: 'Overhead cranes, hoists, forklifts, slings, man-lifts — yearly third-party inspection.', docType: 'Certificate', freq: 365 },
  { id: 'S-P4', std: '45001', clause: 'Legal', title: 'Pressure vessel / air receiver inspection certificates', kind: PS, hint: 'Compressed air receivers, gas skid vessels.', docType: 'Certificate', freq: 365 },
  { id: 'S-P5', std: '45001', clause: '8.1', title: 'Electrical safety inspections (thermography, earth pit testing, RCD tests)', kind: PS, hint: 'Yearly thermography of panels / MCCs, earth resistance test reports.', docType: 'Report', freq: 365 },
  { id: 'S-P6', std: '45001', clause: '8.1', title: 'Occupational health — medical fitness & surveillance records', kind: PS, hint: 'Pre-employment and periodic medicals, audiometry for noisy areas, heat-stress programme.', docType: 'Record', freq: 365 },
  { id: 'S-P7', std: '45001', clause: '8.2', title: 'First-aid & emergency equipment checklists', kind: PS, hint: 'First-aid boxes, eye-wash / safety showers, SCBA, gas detectors — monthly checks.', docType: 'Record', freq: 31 },
];

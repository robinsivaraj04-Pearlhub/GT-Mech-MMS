import { Router, Request } from 'express';
import Tool from '../models/Tool';
import ToolLoan from '../models/ToolLoan';
import ToolAudit, { ToolAuditSession } from '../models/ToolAudit';
import User from '../models/User';

// ── /api/tools — tool register, /api/tool-loans — issue / return log ──
export const toolRouter = Router();
export const loanRouter = Router();

const out = (d: any) => { const o = d?.toObject ? d.toObject() : d; return { ...o, id: String(o._id) }; };
const isManager = (req: Request) => ['manager', 'deputy_manager'].includes((req as any).user?.role);
// Tools Master (add / edit / upload / audit) is maintained by the Manager and Deputy Manager only
const managerOnly = (req: Request, res: any, next: any) => isManager(req) ? next() : res.status(403).json({ message: 'Only the Manager or Deputy Manager can change the Tools Master' });
async function who(req: Request): Promise<string> {
  const u = (req as any).user || {};
  if (u.name) return `${u.name} (${u.email})`;
  try { const x: any = await User.findById(u.id); return x ? `${x.name} (${x.email})` : 'Unknown'; } catch { return 'Unknown'; }
}
const pick = (b: any, keys: string[]) => Object.fromEntries(keys.filter(k => b?.[k] !== undefined).map(k => [k, b[k]]));
const today = () => new Date().toISOString().slice(0, 10);
// quantity of a register tool that is out right now
async function outQty(toolId: string, exceptLoan?: string): Promise<number> {
  const open: any[] = await ToolLoan.find({ toolId, status: 'Issued' }).lean();
  return open.filter(l => String(l._id) !== exceptLoan).reduce((t, l) => t + (Number(l.quantity) || 0), 0);
}

// ─── Register ───
const TOOL_FIELDS = ['toolCode', 'name', 'category', 'make', 'modelNo', 'serialNo', 'purchaseDate', 'cost', 'lifeYears', 'quantity', 'unit', 'homeLocation', 'condition', 'calibrationDue', 'remarks'];

toolRouter.get('/', async (_req, res) => {
  const tools: any[] = await Tool.find().sort({ toolCode: 1 }).lean();
  const open: any[] = await ToolLoan.find({ status: 'Issued' }).lean();
  const audits: any[] = await ToolAudit.find().sort({ month: -1 }).lean();
  // latest issue / return / use of each tool (for follow-up from the Tools Master)
  const moves: any[] = await ToolLoan.find({ status: { $in: ['Issued', 'Returned', 'Lost', 'Consumed'] } }).lean();
  const moveDate = (l: any) => l.status === 'Returned' || l.status === 'Lost' ? (l.returnDate || l.issueDate || '') : l.status === 'Consumed' ? (l.consumedDate || l.issueDate || '') : (l.issueDate || '');
  const lastMove = new Map<string, any>();
  moves.filter(l => l.toolId).forEach(l => { const p = lastMove.get(l.toolId); if (!p || moveDate(l) > moveDate(p) || (moveDate(l) === moveDate(p) && String(l.updatedAt) > String(p.updatedAt))) lastMove.set(l.toolId, l); });
  const lastAudit = new Map<string, any>();
  audits.forEach(a => { const p = lastAudit.get(a.toolId); if (!p || a.month > p.month) lastAudit.set(a.toolId, a); });
  res.json(tools.map(t => {
    const loans = open.filter(l => l.toolId === String(t._id));
    const issued = loans.reduce((s, l) => s + (Number(l.quantity) || 0), 0);
    const la = lastAudit.get(String(t._id));
    return { ...out(t), issuedQty: issued, available: Math.max(0, (Number(t.quantity) || 0) - issued), holders: loans.map(l => l.issuedToName),
      lastAudit: la ? { month: la.month, status: la.status, checkedBy: la.checkedBy, checkedAt: la.checkedAt, auditDate: la.auditDate || '', auditor: la.auditor || '' } : null,
      lastMove: (() => { const l = lastMove.get(String(t._id)); return l ? { loanNo: l.loanNo, status: l.status, date: moveDate(l), issuedToName: l.issuedToName, issueDate: l.issueDate,
        receivedByName: l.receivedByName, inspectedByName: l.inspectedByName, conditionIn: l.conditionIn, storageLocation: l.storageLocation, remarks: l.status === 'Consumed' ? l.consumedRemarks : l.inspectionRemarks,
        totalIssues: moves.filter(m => m.toolId === String(t._id)).length } : null; })() };
  }));
});

// Next free TL-nnn codes
async function nextCodes(n: number): Promise<string[]> {
  const all: any[] = await Tool.find({}, { toolCode: 1 }).lean();
  let max = Math.max(0, ...all.map(t => parseInt(String(t.toolCode || '').replace(/^TL-/, ''))).filter(x => !isNaN(x)));
  return Array.from({ length: n }, () => `TL-${String(++max).padStart(3, '0')}`);
}

// ─── Monthly audit ───
toolRouter.get('/audits', async (req, res) => {
  const month = String(req.query.month || '');
  if (!/^\d{4}-\d{2}$/.test(month)) return res.status(400).json({ message: 'month=YYYY-MM is required' });
  res.json((await ToolAudit.find({ month }).lean()).map(out));
});
// Record (or change) one tool's check for a month; status '' clears it
// Monthly audit marks: Manager, Deputy and Engineers (guests are blocked by readOnlyForGuests)
toolRouter.post('/audits', async (req, res) => {
  const month = String(req.body?.month || ''), toolId = String(req.body?.toolId || ''), status = String(req.body?.status || '');
  if (!/^\d{4}-\d{2}$/.test(month)) return res.status(400).json({ message: 'Select the audit month' });
  if (month > new Date().toISOString().slice(0, 7)) return res.status(400).json({ message: 'Cannot audit a future month' });
  const tool: any = await Tool.findById(toolId).lean();
  if (!tool) return res.status(404).json({ message: 'Tool not found' });
  if (await ToolAuditSession.findOne({ month }).lean()) return res.status(400).json({ message: 'The audit for this month is saved — reopen it to make changes' });
  const existing: any = await ToolAudit.findOne({ month, toolId }).lean();
  if (!status) {
    if (existing) await ToolAudit.findByIdAndDelete(existing._id);
    return res.json({ message: 'Cleared', toolId, month });
  }
  if (!['Verified', 'With user', 'Damaged', 'Missing'].includes(status)) return res.status(400).json({ message: 'Invalid audit status' });
  const remarks = String(req.body?.remarks || '').trim();
  if (['Damaged', 'Missing'].includes(status) && !remarks) return res.status(400).json({ message: 'Add a remark for a damaged or missing tool' });
  const auditDate = String(req.body?.auditDate || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(auditDate) || auditDate.slice(0, 7) !== month) return res.status(400).json({ message: 'Select the audit date (within the audit month)' });
  const auditor = String(req.body?.auditor || '').trim();
  if (!auditor) return res.status(400).json({ message: 'Select who is doing the audit' });
  const set: any = { month, toolId, toolCode: tool.toolCode, status, remarks, auditDate, auditor, auditorEmpId: String(req.body?.auditorEmpId || ''), checkedBy: await who(req), checkedAt: new Date() };
  const doc = existing ? await ToolAudit.findByIdAndUpdate(existing._id, { $set: set }, { new: true }) : await ToolAudit.create(set);
  if (status === 'Damaged' && tool.condition === 'Good') await Tool.findByIdAndUpdate(toolId, { $set: { condition: 'Under repair' } });
  res.json(out(doc));
});

// ── Saved (completed) monthly audits ──
toolRouter.get('/audit-sessions', async (_req, res) => {
  res.json((await ToolAuditSession.find().sort({ month: -1 }).lean()).map(out));
});
// Save = complete the month's audit. Every tool must be checked first.
toolRouter.post('/audit-sessions', async (req, res) => {
  const month = String(req.body?.month || '');
  if (!/^\d{4}-\d{2}$/.test(month)) return res.status(400).json({ message: 'Select the audit month' });
  if (await ToolAuditSession.findOne({ month }).lean()) return res.status(400).json({ message: 'The audit for this month is already saved' });
  const auditDate = String(req.body?.auditDate || ''), auditor = String(req.body?.auditor || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(auditDate) || auditDate.slice(0, 7) !== month) return res.status(400).json({ message: 'Select the audit date (within the audit month)' });
  if (!auditor) return res.status(400).json({ message: 'Select who did the audit' });
  const tools: any[] = await Tool.find().lean();
  const marks: any[] = await ToolAudit.find({ month }).lean();
  const done = new Set(marks.map(m => m.toolId));
  const left = tools.filter(t => !done.has(String(t._id)));
  if (left.length) return res.status(400).json({ message: `${left.length} tool${left.length > 1 ? 's are' : ' is'} not checked yet: ${left.slice(0, 5).map(t => t.toolCode).join(', ')}${left.length > 5 ? '…' : ''}` });
  const n = (st: string) => marks.filter(m => m.status === st).length;
  const doc = await ToolAuditSession.create({ month, auditDate, auditor, auditorEmpId: String(req.body?.auditorEmpId || ''), remarks: String(req.body?.remarks || '').trim(),
    total: tools.length, verified: n('Verified'), withUser: n('With user'), damaged: n('Damaged'), missing: n('Missing'), savedBy: await who(req), savedAt: new Date() });
  res.status(201).json(out(doc));
});
// Reopen a saved audit to correct it (Manager / Deputy)
toolRouter.delete('/audit-sessions/:month', managerOnly, async (req, res) => {
  const ex: any = await ToolAuditSession.findOne({ month: String(req.params.month) }).lean();
  if (!ex) return res.status(404).json({ message: 'No saved audit for this month' });
  await ToolAuditSession.findByIdAndDelete(ex._id);
  res.json({ message: 'Reopened' });
});

// Same tool? Description must match; make, model, unit, cost, purchase date and remarks must match when the row has them.
const k0 = (v: any) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
function sameTool(b: any, t: any): boolean {
  if (!b.name || k0(b.name) !== k0(t.name)) return false;
  return ['make', 'modelNo', 'unit', 'purchaseDate', 'remarks'].every(f => b[f] === undefined || k0(b[f]) === k0(t[f]))
    && (b.cost === undefined || Number(b.cost) === Number(t.cost || 0));
}

// ─── Duplicates (e.g. the same Excel uploaded more than once) ───
// Group tools with the same description, make, model, unit, cost and remarks. In each group the tool with
// the most data (loans, audits, serial no., calibration; then lowest code) is kept; the others can be removed
// only if they have no serial no., no calibration, no issue history and no audit.
async function duplicateGroups() {
  const tools: any[] = await Tool.find().lean();
  const loans: any[] = await ToolLoan.find().lean();
  const audits: any[] = await ToolAudit.find().lean();
  const used = new Set([...loans.map(l => l.toolId), ...audits.map(a => a.toolId)]);
  const score = (t: any) => (used.has(String(t._id)) ? 8 : 0) + (k0(t.serialNo) ? 4 : 0) + (t.calibrationDue ? 2 : 0) + (t.purchaseDate ? 1 : 0);
  const groups = new Map<string, any[]>();
  tools.forEach(t => { const g = ['name', 'make', 'modelNo', 'unit', 'remarks'].map(f => k0(t[f])).join('|') + '|' + Number(t.cost || 0); groups.set(g, [...(groups.get(g) || []), t]); });
  return [...groups.values()].filter(g => g.length > 1).map(g => {
    g.sort((a, b) => score(b) - score(a) || String(a.toolCode).localeCompare(String(b.toolCode), undefined, { numeric: true }));
    const [keep, ...rest] = g;
    const brief = (t: any) => ({ id: String(t._id), toolCode: t.toolCode, name: t.name, make: t.make, modelNo: t.modelNo, serialNo: t.serialNo, quantity: t.quantity });
    return { keep: brief(keep), remove: rest.filter(t => score(t) <= 1).map(brief), kept: rest.filter(t => score(t) > 1).map(brief) };
  }).filter(g => g.remove.length).sort((a, b) => String(a.keep.toolCode).localeCompare(String(b.keep.toolCode), undefined, { numeric: true }));
}
toolRouter.get('/duplicates', async (_req, res) => { res.json(await duplicateGroups()); });
toolRouter.post('/remove-duplicates', managerOnly, async (req, res) => {
  const want = new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(String));
  const allowed = (await duplicateGroups()).flatMap(g => g.remove).filter(t => want.has(t.id));
  for (const t of allowed) await Tool.findByIdAndDelete(t.id);
  res.json({ removed: allowed.length, codes: allowed.map(t => t.toolCode) });
});

// Bulk import / update from Excel (rows already mapped to tool fields).
// A row whose Tool code (or, without a code, Serial no.) matches an existing tool updates it —
// blank cells keep the current value; other rows are added as new tools.
toolRouter.post('/import', managerOnly, async (req, res) => {
  const rows: any[] = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (!rows.length) return res.status(400).json({ message: 'No rows to import' });
  if (rows.length > 2000) return res.status(400).json({ message: 'Import at most 2000 rows at a time' });
  const existing: any[] = await Tool.find().lean();
  const open: any[] = await ToolLoan.find({ status: 'Issued' }).lean();
  const key = (v: any) => String(v ?? '').trim().toLowerCase();
  const byCode = new Map(existing.filter(t => key(t.toolCode)).map(t => [key(t.toolCode), t]));
  const bySerial = new Map(existing.filter(t => key(t.serialNo)).map(t => [key(t.serialNo), t]));
  const seen = new Set<string>(); const newSerials = new Set<string>();
  const forceNew = req.body?.forceNew === true;
  existing.sort((a, b) => String(a.toolCode).localeCompare(String(b.toolCode), undefined, { numeric: true }));
  const skipped: string[] = []; const toCreate: any[] = []; const toUpdate: [string, any][] = [];
  let unchanged = 0;
  rows.forEach((r, i) => {
    const row = `Row ${i + 2}`;
    const b: any = pick(r, TOOL_FIELDS);
    Object.keys(b).forEach(k => { if (typeof b[k] === 'string') b[k] = b[k].trim(); if (b[k] === '' || b[k] === null) delete b[k]; });
    if (b.quantity !== undefined) { b.quantity = Number(b.quantity); if (!(b.quantity >= 0)) { skipped.push(`${row}: quantity “${r.quantity}” is not a number`); return; } }
    if (b.cost !== undefined) { b.cost = Number(String(b.cost).replace(/[^\d.]/g, '')) || 0; }
    if (b.lifeYears !== undefined) { b.lifeYears = Number(String(b.lifeYears).replace(/[^\d.]/g, '')) || 0; }
    for (const d of ['purchaseDate', 'calibrationDue']) if (b[d] !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(b[d])) { skipped.push(`${row}: date “${b[d]}” not understood (use DD/MM/YYYY)`); return; }
    if (b.condition !== undefined) {
      const c = ['Good', 'Under repair', 'Out of service'].find(x => x.toLowerCase() === key(b.condition));
      if (!c) { skipped.push(`${row}: condition “${b.condition}” must be Good / Under repair / Out of service`); return; }
      b.condition = c;
    }
    let match = (b.toolCode && byCode.get(key(b.toolCode))) || (!b.toolCode && b.serialNo && bySerial.get(key(b.serialNo))) || null;
    // No code: the same row uploaded again (same description, make, model, … as an existing tool) updates
    // that tool instead of adding it twice. Each existing tool is matched once, lowest code first.
    if (!match && !b.toolCode && !forceNew) match = existing.find(t => !seen.has(String(t._id)) && (!b.serialNo || !key(t.serialNo)) && sameTool(b, t)) || null;
    if (match) {
      const id = String(match._id);
      if (seen.has(id)) { skipped.push(`${row}: ${match.toolCode} appears twice in the file`); return; }
      seen.add(id);
      if (b.serialNo && key(b.serialNo) !== key(match.serialNo) && bySerial.has(key(b.serialNo))) { skipped.push(`${row}: serial no. ${b.serialNo} belongs to ${bySerial.get(key(b.serialNo)).toolCode}`); return; }
      const out = open.filter(l => l.toolId === id).reduce((s, l) => s + (Number(l.quantity) || 0), 0);
      if (b.quantity !== undefined && b.quantity < out) { skipped.push(`${row}: ${match.toolCode} has ${out} issued now — quantity can't be ${b.quantity}`); return; }
      delete b.toolCode;
      const changes = Object.fromEntries(Object.entries(b).filter(([k, v]) => String(v) !== String(match[k] ?? '')));
      if (!Object.keys(changes).length) { unchanged++; return; }
      toUpdate.push([id, changes]);
    } else {
      if (!b.name) { skipped.push(`${row}: ${b.toolCode ? `code ${b.toolCode} not found and ` : ''}no description`); return; }
      if (b.serialNo && (bySerial.has(key(b.serialNo)) || newSerials.has(key(b.serialNo)))) { skipped.push(`${row}: serial no. ${b.serialNo} already exists${bySerial.has(key(b.serialNo)) ? ` (${bySerial.get(key(b.serialNo)).toolCode})` : ''}`); return; }
      if (b.toolCode && toCreate.some(x => key(x.toolCode) === key(b.toolCode))) { skipped.push(`${row}: code ${b.toolCode} appears twice in the file`); return; }
      if (b.serialNo) newSerials.add(key(b.serialNo));
      b.quantity = b.quantity > 0 ? b.quantity : 1;
      toCreate.push(b);
    }
  });
  const fresh = await nextCodes(toCreate.filter(b => !b.toolCode).length);
  for (const b of toCreate) { if (!b.toolCode) b.toolCode = fresh.shift(); await Tool.create(b); }
  for (const [id, changes] of toUpdate) await Tool.findByIdAndUpdate(id, { $set: changes }, { runValidators: true });
  res.json({ created: toCreate.length, updated: toUpdate.length, unchanged, skipped });
});

toolRouter.post('/', managerOnly, async (req, res) => {
  const body: any = pick(req.body, TOOL_FIELDS);
  if (!String(body.name || '').trim()) return res.status(400).json({ message: 'Tool name is required' });
  if (!String(body.toolCode || '').trim()) body.toolCode = (await nextCodes(1))[0];
  else if (await Tool.findOne({ toolCode: String(body.toolCode).trim() }).lean()) {
    return res.status(400).json({ message: `Tool code ${body.toolCode} already exists` });
  }
  res.status(201).json(out(await Tool.create(body)));
});

toolRouter.put('/:id', managerOnly, async (req, res) => {
  const body: any = pick(req.body, TOOL_FIELDS);
  if (body.quantity !== undefined) {
    const o = await outQty(String(req.params.id));
    if (Number(body.quantity) < o) return res.status(400).json({ message: `${o} of this tool are issued now — quantity can't be less than that` });
  }
  const doc = await Tool.findByIdAndUpdate(req.params.id, { $set: body }, { new: true, runValidators: true });
  if (!doc) return res.status(404).json({ message: 'Tool not found' });
  res.json(out(doc));
});

toolRouter.delete('/:id', async (req, res) => {
  if (!isManager(req)) return res.status(403).json({ message: 'Only the Manager or Deputy Manager can delete a tool' });
  if (await outQty(req.params.id) > 0) return res.status(400).json({ message: 'This tool is issued now — record the return first' });
  const doc = await Tool.findByIdAndDelete(req.params.id);
  if (!doc) return res.status(404).json({ message: 'Tool not found' });
  res.json({ message: 'Deleted' });
});

// ─── Issue / return log ───
const ISSUE_FIELDS = ['toolId', 'toolName', 'toolCode', 'quantity', 'accessories', 'conditionOut', 'issuedByName', 'issuedByEmpId', 'issuedToType', 'issuedToName',
  'issuedToEmpId', 'issuedToCompany', 'issuedToPhone', 'purpose', 'workLocation', 'issueDate', 'expectedReturn'];

loanRouter.get('/', async (_req, res) => {
  res.json((await ToolLoan.find().sort({ createdAt: -1 }).lean()).map(out));
});

// Issue a tool
loanRouter.post('/', async (req, res) => {
  const body: any = pick(req.body, ISSUE_FIELDS);
  body.quantity = Number(body.quantity) || 1;
  if (body.toolId) {
    const tool: any = await Tool.findById(body.toolId).lean();
    if (!tool) return res.status(400).json({ message: 'Tool not found in the register' });
    if (tool.condition !== 'Good') return res.status(400).json({ message: `${tool.name} is ${tool.condition.toLowerCase()} — it can't be issued` });
    const avail = (Number(tool.quantity) || 0) - await outQty(body.toolId);
    if (body.quantity > avail) return res.status(400).json({ message: `Only ${Math.max(0, avail)} ${tool.unit || ''} of ${tool.name} available now` });
    body.toolName = tool.name; body.toolCode = tool.toolCode;
  }
  if (!String(body.toolName || '').trim()) return res.status(400).json({ message: 'Select the tool' });
  if (!String(body.issuedToName || '').trim()) return res.status(400).json({ message: 'Enter who the tool is given to' });
  if (!String(body.issuedByName || '').trim()) return res.status(400).json({ message: 'Select who is giving the tool' });
  if (!body.expectedReturn) return res.status(400).json({ message: 'Enter the expected return date' });
  body.issueDate = body.issueDate || today();
  if (body.expectedReturn < body.issueDate) return res.status(400).json({ message: 'Expected return is before the issue date' });
  const by = await who(req);
  const year = new Date().getFullYear();
  const last: any = await ToolLoan.findOne({ loanNo: new RegExp(`^TI-${year}-`) }).sort({ createdAt: -1 }).lean();
  const n = last ? (parseInt(String(last.loanNo).split('-')[2]) || 0) + 1 : 1;
  // Manager / Deputy issue directly; anyone else's entry waits for their approval
  const direct = isManager(req);
  const doc = await ToolLoan.create({
    ...body, loanNo: `TI-${year}-${String(n).padStart(3, '0')}`, status: direct ? 'Issued' : 'Pending', recordedBy: by, recordedById: (req as any).user?.id || '',
    ...(direct ? { approvedBy: by, approvedAt: new Date() } : {}),
    history: [{ action: direct ? 'Issued' : 'Requested', by, at: new Date(), comment: `to ${body.issuedToName}${body.purpose ? ` — ${body.purpose}` : ''}` }],
  });
  res.status(201).json(out(doc));
});

// Edit issue details while the tool is out — the person who recorded it, or a manager
loanRouter.put('/:id', async (req, res) => {
  const loan: any = await ToolLoan.findById(req.params.id).lean();
  if (!loan) return res.status(404).json({ message: 'Record not found' });
  if (!['Issued', 'Pending'].includes(loan.status)) return res.status(400).json({ message: `${loan.status} records can't be edited` });
  if (!isManager(req) && loan.recordedById !== (req as any).user?.id) return res.status(403).json({ message: 'Only the person who recorded it or a manager can edit' });
  const body: any = pick(req.body, ISSUE_FIELDS.filter(k => !['toolId', 'toolName', 'toolCode'].includes(k)));
  if (body.quantity !== undefined && loan.toolId) {
    const tool: any = await Tool.findById(loan.toolId).lean();
    const avail = (Number(tool?.quantity) || 0) - await outQty(loan.toolId, String(loan._id));
    if (Number(body.quantity) > avail) return res.status(400).json({ message: `Only ${Math.max(0, avail)} available` });
  }
  const doc = await ToolLoan.findByIdAndUpdate(req.params.id, { $set: body, $push: { history: { action: 'Edited', by: await who(req), at: new Date(), comment: '' } } }, { new: true, runValidators: true });
  res.json(out(doc));
});

// Approve / reject an issue request — Manager & Deputy Manager only; reject needs a comment
loanRouter.post('/:id/decision', async (req, res) => {
  if (!isManager(req)) return res.status(403).json({ message: 'Only the Manager or Deputy Manager can approve tool issues' });
  const loan: any = await ToolLoan.findById(req.params.id).lean();
  if (!loan) return res.status(404).json({ message: 'Record not found' });
  if (loan.status !== 'Pending') return res.status(400).json({ message: `Already ${loan.status.toLowerCase()}` });
  const decision = String(req.body?.decision || ''), comment = String(req.body?.comment || '').trim();
  if (!['Approved', 'Rejected'].includes(decision)) return res.status(400).json({ message: 'Decision must be Approved or Rejected' });
  if (decision === 'Rejected' && !comment) return res.status(400).json({ message: 'Give a reason for rejecting' });
  if (decision === 'Approved' && loan.toolId) {
    const tool: any = await Tool.findById(loan.toolId).lean();
    if (!tool) return res.status(400).json({ message: 'Tool no longer in the Tools Master' });
    if (tool.condition !== 'Good') return res.status(400).json({ message: `${tool.name} is ${tool.condition.toLowerCase()} — it can't be issued` });
    const avail = (Number(tool.quantity) || 0) - await outQty(loan.toolId);
    if (loan.quantity > avail) return res.status(400).json({ message: `Only ${Math.max(0, avail)} of ${tool.name} available now` });
  }
  const by = await who(req);
  const doc = await ToolLoan.findByIdAndUpdate(req.params.id, {
    $set: { status: decision === 'Approved' ? 'Issued' : 'Rejected', approvedBy: by, approvedAt: new Date(), decisionComment: comment },
    $push: { history: { action: decision === 'Approved' ? 'Approved & issued' : 'Rejected', by, at: new Date(), comment } },
  }, { new: true });
  res.json(out(doc));
});

// Extend the expected return date (comment required)
loanRouter.post('/:id/extend', async (req, res) => {
  const loan: any = await ToolLoan.findById(req.params.id).lean();
  if (!loan) return res.status(404).json({ message: 'Record not found' });
  if (loan.status !== 'Issued') return res.status(400).json({ message: 'Tool is already returned' });
  const date = String(req.body?.expectedReturn || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < loan.issueDate) return res.status(400).json({ message: 'Enter a valid new return date' });
  const comment = String(req.body?.comment || '').trim();
  if (!comment) return res.status(400).json({ message: 'Give a reason for the extension' });
  const doc = await ToolLoan.findByIdAndUpdate(req.params.id, {
    $set: { expectedReturn: date }, $push: { history: { action: 'Due date extended', by: await who(req), at: new Date(), comment: `${loan.expectedReturn} → ${date}: ${comment}` } },
  }, { new: true });
  res.json(out(doc));
});

// Used up — one-time use item that will not come back (remarks required). The quantity leaves the Tools Master stock.
loanRouter.post('/:id/consume', async (req, res) => {
  const loan: any = await ToolLoan.findById(req.params.id).lean();
  if (!loan) return res.status(404).json({ message: 'Record not found' });
  if (loan.status !== 'Issued') return res.status(400).json({ message: `Only an issued tool can be marked as used (this one is ${loan.status.toLowerCase()})` });
  const remarks = String(req.body?.remarks || '').trim();
  if (!remarks) return res.status(400).json({ message: 'Enter where / how it was used' });
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body?.date || '')) ? String(req.body.date) : today();
  const by = await who(req);
  const doc = await ToolLoan.findByIdAndUpdate(req.params.id, {
    $set: { status: 'Consumed', consumedDate: date, consumedRemarks: remarks, consumedBy: by, quantityReturned: 0 },
    $push: { history: { action: 'Used up (consumed)', by, at: new Date(), comment: remarks } },
  }, { new: true });
  if (loan.toolId) {
    const tool: any = await Tool.findById(loan.toolId).lean();
    if (tool) await Tool.findByIdAndUpdate(loan.toolId, { $set: { quantity: Math.max(0, (Number(tool.quantity) || 0) - (Number(loan.quantity) || 0)) } });
  }
  res.json(out(doc));
});

// Return + inspection
loanRouter.post('/:id/return', async (req, res) => {
  const loan: any = await ToolLoan.findById(req.params.id).lean();
  if (!loan) return res.status(404).json({ message: 'Record not found' });
  if (loan.status !== 'Issued') return res.status(400).json({ message: `Already ${loan.status.toLowerCase()}` });
  const b = req.body || {};
  const conditionIn = String(b.conditionIn || '');
  const lost = conditionIn === 'Lost';
  const qtyBack = lost ? 0 : Number(b.quantityReturned ?? loan.quantity);
  if (!['Good', 'Needs repair', 'Damaged', 'Missing parts', 'Lost'].includes(conditionIn)) return res.status(400).json({ message: 'Select the condition found at inspection' });
  if (!String(b.receivedByName || '').trim()) return res.status(400).json({ message: 'Select who received the tool' });
  if (!String(b.inspectedByName || '').trim()) return res.status(400).json({ message: 'Select who inspected the tool' });
  if (!lost && !String(b.storageLocation || '').trim()) return res.status(400).json({ message: 'Enter where the tool is kept now' });
  if (!(qtyBack >= 0 && qtyBack <= loan.quantity)) return res.status(400).json({ message: `Returned quantity must be 0 – ${loan.quantity}` });
  if (!lost && qtyBack === 0) return res.status(400).json({ message: 'Returned quantity is 0 — choose condition "Lost" instead' });
  if (conditionIn !== 'Good' && !String(b.inspectionRemarks || '').trim()) return res.status(400).json({ message: 'Describe the problem found at inspection' });
  const returnDate = String(b.returnDate || today());
  const missing = loan.quantity - qtyBack;
  const by = await who(req);
  const doc = await ToolLoan.findByIdAndUpdate(req.params.id, {
    $set: {
      status: lost ? 'Lost' : 'Returned', returnDate, conditionIn, quantityReturned: qtyBack,
      returnedByName: String(b.returnedByName || loan.issuedToName), receivedByName: String(b.receivedByName), inspectedByName: String(b.inspectedByName),
      inspectionRemarks: String(b.inspectionRemarks || ''), storageLocation: lost ? '' : String(b.storageLocation),
    },
    $push: { history: { action: lost ? 'Lost' : 'Returned', by, at: new Date(),
      comment: [`Condition: ${conditionIn}`, missing > 0 ? `${missing} not returned` : '', b.inspectionRemarks || '', !lost ? `kept at ${b.storageLocation}` : ''].filter(Boolean).join(' · ') } },
  }, { new: true });
  // Keep the register in line: tools not returned leave the stock, damaged ones go for repair, new storage place
  if (loan.toolId) {
    const tool: any = await Tool.findById(loan.toolId).lean();
    if (tool) {
      const set: any = {};
      if (missing > 0) set.quantity = Math.max(0, (Number(tool.quantity) || 0) - missing);
      if (['Needs repair', 'Damaged'].includes(conditionIn)) set.condition = 'Under repair';
      if (!lost && b.storageLocation) set.homeLocation = String(b.storageLocation);
      if (Object.keys(set).length) await Tool.findByIdAndUpdate(loan.toolId, { $set: set });
    }
  }
  res.json(out(doc));
});

loanRouter.delete('/:id', async (req, res) => {
  if (!isManager(req)) {
    const l: any = await ToolLoan.findById(req.params.id).lean();
    if (!l || l.status !== 'Pending' || l.recordedById !== (req as any).user?.id) return res.status(403).json({ message: 'Only the Manager or Deputy Manager can delete a record (you can cancel your own pending request)' });
  }
  const doc = await ToolLoan.findByIdAndDelete(req.params.id);
  if (!doc) return res.status(404).json({ message: 'Record not found' });
  res.json({ message: 'Deleted' });
});

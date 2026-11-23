import { Router, Request } from 'express';
import Tool from '../models/Tool';
import ToolLoan from '../models/ToolLoan';
import ToolAudit from '../models/ToolAudit';
import User from '../models/User';

// ── /api/tools — tool register, /api/tool-loans — issue / return log ──
export const toolRouter = Router();
export const loanRouter = Router();

const out = (d: any) => { const o = d?.toObject ? d.toObject() : d; return { ...o, id: String(o._id) }; };
const isManager = (req: Request) => ['manager', 'deputy_manager'].includes((req as any).user?.role);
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
const TOOL_FIELDS = ['toolCode', 'name', 'category', 'make', 'modelNo', 'serialNo', 'purchaseDate', 'cost', 'quantity', 'unit', 'homeLocation', 'condition', 'calibrationDue', 'remarks'];

toolRouter.get('/', async (_req, res) => {
  const tools: any[] = await Tool.find().sort({ toolCode: 1 }).lean();
  const open: any[] = await ToolLoan.find({ status: 'Issued' }).lean();
  const audits: any[] = await ToolAudit.find().sort({ month: -1 }).lean();
  const lastAudit = new Map<string, any>();
  audits.forEach(a => { const p = lastAudit.get(a.toolId); if (!p || a.month > p.month) lastAudit.set(a.toolId, a); });
  res.json(tools.map(t => {
    const loans = open.filter(l => l.toolId === String(t._id));
    const issued = loans.reduce((s, l) => s + (Number(l.quantity) || 0), 0);
    const la = lastAudit.get(String(t._id));
    return { ...out(t), issuedQty: issued, available: Math.max(0, (Number(t.quantity) || 0) - issued), holders: loans.map(l => l.issuedToName),
      lastAudit: la ? { month: la.month, status: la.status, checkedBy: la.checkedBy, checkedAt: la.checkedAt } : null };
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
toolRouter.post('/audits', async (req, res) => {
  const month = String(req.body?.month || ''), toolId = String(req.body?.toolId || ''), status = String(req.body?.status || '');
  if (!/^\d{4}-\d{2}$/.test(month)) return res.status(400).json({ message: 'Select the audit month' });
  if (month > new Date().toISOString().slice(0, 7)) return res.status(400).json({ message: 'Cannot audit a future month' });
  const tool: any = await Tool.findById(toolId).lean();
  if (!tool) return res.status(404).json({ message: 'Tool not found' });
  const existing: any = await ToolAudit.findOne({ month, toolId }).lean();
  if (!status) {
    if (existing) await ToolAudit.findByIdAndDelete(existing._id);
    return res.json({ message: 'Cleared', toolId, month });
  }
  if (!['Verified', 'With user', 'Damaged', 'Missing'].includes(status)) return res.status(400).json({ message: 'Invalid audit status' });
  const remarks = String(req.body?.remarks || '').trim();
  if (['Damaged', 'Missing'].includes(status) && !remarks) return res.status(400).json({ message: 'Add a remark for a damaged or missing tool' });
  const set: any = { month, toolId, toolCode: tool.toolCode, status, remarks, checkedBy: await who(req), checkedAt: new Date() };
  const doc = existing ? await ToolAudit.findByIdAndUpdate(existing._id, { $set: set }, { new: true }) : await ToolAudit.create(set);
  if (status === 'Damaged' && tool.condition === 'Good') await Tool.findByIdAndUpdate(toolId, { $set: { condition: 'Under repair' } });
  res.json(out(doc));
});

// Bulk import from Excel (rows already mapped to tool fields); duplicates by code or serial no. are skipped
toolRouter.post('/import', async (req, res) => {
  const rows: any[] = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (!rows.length) return res.status(400).json({ message: 'No rows to import' });
  if (rows.length > 2000) return res.status(400).json({ message: 'Import at most 2000 rows at a time' });
  const existing: any[] = await Tool.find({}, { toolCode: 1, serialNo: 1 }).lean();
  const codes = new Set(existing.map(t => String(t.toolCode || '').trim().toLowerCase()).filter(Boolean));
  const serials = new Set(existing.map(t => String(t.serialNo || '').trim().toLowerCase()).filter(Boolean));
  const skipped: string[] = []; const toCreate: any[] = [];
  rows.forEach((r, i) => {
    const b: any = pick(r, TOOL_FIELDS);
    const name = String(b.name || '').trim();
    const code = String(b.toolCode || '').trim(), sn = String(b.serialNo || '').trim();
    if (!name) { skipped.push(`Row ${i + 2}: no description`); return; }
    if (code && codes.has(code.toLowerCase())) { skipped.push(`Row ${i + 2}: code ${code} already exists`); return; }
    if (sn && serials.has(sn.toLowerCase())) { skipped.push(`Row ${i + 2}: serial no. ${sn} already exists`); return; }
    if (code) codes.add(code.toLowerCase()); if (sn) serials.add(sn.toLowerCase());
    b.quantity = Number(b.quantity) > 0 ? Number(b.quantity) : 1; b.cost = Number(b.cost) || 0;
    if (!['Good', 'Under repair', 'Out of service'].includes(b.condition)) b.condition = 'Good';
    toCreate.push(b);
  });
  const fresh = await nextCodes(toCreate.filter(b => !String(b.toolCode || '').trim()).length);
  for (const b of toCreate) { if (!String(b.toolCode || '').trim()) b.toolCode = fresh.shift(); await Tool.create(b); }
  res.json({ created: toCreate.length, skipped });
});

toolRouter.post('/', async (req, res) => {
  const body: any = pick(req.body, TOOL_FIELDS);
  if (!String(body.name || '').trim()) return res.status(400).json({ message: 'Tool name is required' });
  if (!String(body.toolCode || '').trim()) body.toolCode = (await nextCodes(1))[0];
  else if (await Tool.findOne({ toolCode: String(body.toolCode).trim() }).lean()) {
    return res.status(400).json({ message: `Tool code ${body.toolCode} already exists` });
  }
  res.status(201).json(out(await Tool.create(body)));
});

toolRouter.put('/:id', async (req, res) => {
  const body: any = pick(req.body, TOOL_FIELDS);
  if (body.quantity !== undefined) {
    const o = await outQty(req.params.id);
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
  const doc = await ToolLoan.create({
    ...body, loanNo: `TI-${year}-${String(n).padStart(3, '0')}`, status: 'Issued', recordedBy: by, recordedById: (req as any).user?.id || '',
    history: [{ action: 'Issued', by, at: new Date(), comment: `to ${body.issuedToName}${body.purpose ? ` — ${body.purpose}` : ''}` }],
  });
  res.status(201).json(out(doc));
});

// Edit issue details while the tool is out — the person who recorded it, or a manager
loanRouter.put('/:id', async (req, res) => {
  const loan: any = await ToolLoan.findById(req.params.id).lean();
  if (!loan) return res.status(404).json({ message: 'Record not found' });
  if (loan.status !== 'Issued') return res.status(400).json({ message: 'Returned records can\'t be edited' });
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
  if (!isManager(req)) return res.status(403).json({ message: 'Only the Manager or Deputy Manager can delete a record' });
  const doc = await ToolLoan.findByIdAndDelete(req.params.id);
  if (!doc) return res.status(404).json({ message: 'Record not found' });
  res.json({ message: 'Deleted' });
});

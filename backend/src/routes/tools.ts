import { Router, Request } from 'express';
import Tool from '../models/Tool';
import ToolLoan from '../models/ToolLoan';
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
const TOOL_FIELDS = ['toolCode', 'name', 'category', 'make', 'serialNo', 'quantity', 'unit', 'homeLocation', 'condition', 'calibrationDue', 'remarks'];

toolRouter.get('/', async (_req, res) => {
  const tools: any[] = await Tool.find().sort({ toolCode: 1 }).lean();
  const open: any[] = await ToolLoan.find({ status: 'Issued' }).lean();
  res.json(tools.map(t => {
    const loans = open.filter(l => l.toolId === String(t._id));
    const issued = loans.reduce((s, l) => s + (Number(l.quantity) || 0), 0);
    return { ...out(t), issuedQty: issued, available: Math.max(0, (Number(t.quantity) || 0) - issued), holders: loans.map(l => l.issuedToName) };
  }));
});

toolRouter.post('/', async (req, res) => {
  const body: any = pick(req.body, TOOL_FIELDS);
  if (!String(body.name || '').trim()) return res.status(400).json({ message: 'Tool name is required' });
  if (!String(body.toolCode || '').trim()) {
    const all: any[] = await Tool.find({}, { toolCode: 1 }).lean();
    const nums = all.map(t => parseInt(String(t.toolCode || '').replace(/^TL-/, ''))).filter(n => !isNaN(n));
    body.toolCode = `TL-${String((nums.length ? Math.max(...nums) : 0) + 1).padStart(3, '0')}`;
  } else if (await Tool.findOne({ toolCode: String(body.toolCode).trim() }).lean()) {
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

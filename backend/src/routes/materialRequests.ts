import { Router, Request } from 'express';
import MaterialRequest from '../models/MaterialRequest';
import User from '../models/User';

const router = Router();
const out = (d: any) => { const o = d.toObject ? d.toObject() : d; return { ...o, id: String(o._id) }; };
const isManager = (req: Request) => ['manager', 'deputy_manager'].includes((req as any).user?.role);

// "Name (email)" of the logged-in user (token carries it; older tokens are looked up)
async function who(req: Request): Promise<string> {
  const u = (req as any).user || {};
  if (u.name) return `${u.name} (${u.email})`;
  try { const x: any = await User.findById(u.id); return x ? `${x.name} (${x.email})` : 'Unknown'; } catch { return 'Unknown'; }
}
// Fields a requester may set; status / decision / history are server-controlled
const EDITABLE = ['employeeName', 'employeeEmpId', 'itemDescription', 'specification', 'quantity', 'unit', 'area', 'requiredBy', 'priority', 'purpose', 'relatedJob'];
const pick = (b: any) => Object.fromEntries(EDITABLE.filter(k => b?.[k] !== undefined).map(k => [k, b[k]]));

router.get('/', async (_req, res) => {
  try { res.json((await MaterialRequest.find().sort({ createdAt: -1 }).lean()).map(out)); }
  catch (err: any) { res.status(500).json({ message: err.message }); }
});

// Raise a request
router.post('/', async (req, res) => {
  try {
    const body = pick(req.body);
    if (!String(body.employeeName || '').trim()) return res.status(400).json({ message: 'Select the employee who needs the material' });
    if (!String(body.itemDescription || '').trim()) return res.status(400).json({ message: 'Item description is required' });
    if (!(Number(body.quantity) > 0)) return res.status(400).json({ message: 'Quantity must be more than 0' });
    const by = await who(req);
    const year = new Date().getFullYear();
    const last: any = await MaterialRequest.findOne({ mrNo: new RegExp(`^MR-${year}-`) }).sort({ createdAt: -1 }).lean();
    const nextNo = last ? (parseInt(String(last.mrNo).split('-')[2]) || 0) + 1 : 1;
    const doc = await MaterialRequest.create({
      ...body, mrNo: `MR-${year}-${String(nextNo).padStart(3, '0')}`,
      status: 'Pending', requestedBy: by, requestedById: (req as any).user?.id || '',
      history: [{ action: 'Raised', by, at: new Date(), comment: body.purpose || '' }],
    });
    res.status(201).json(out(doc));
  } catch (err: any) { res.status(400).json({ message: err.message }); }
});

// Edit while pending — the requester, or a manager
router.put('/:id', async (req, res) => {
  try {
    const mr: any = await MaterialRequest.findById(req.params.id).lean();
    if (!mr) return res.status(404).json({ message: 'Request not found' });
    if (mr.status !== 'Pending') return res.status(400).json({ message: `Request is already ${mr.status.toLowerCase()} and can't be edited` });
    if (!isManager(req) && mr.requestedById !== (req as any).user?.id) return res.status(403).json({ message: 'You can only edit your own requests' });
    const by = await who(req);
    const doc = await MaterialRequest.findByIdAndUpdate(req.params.id,
      { $set: pick(req.body), $push: { history: { action: 'Edited', by, at: new Date(), comment: '' } } }, { new: true, runValidators: true });
    res.json(out(doc));
  } catch (err: any) { res.status(400).json({ message: err.message }); }
});

// Approve / reject — Manager & Deputy Manager only; a comment is required to reject
router.post('/:id/decision', async (req, res) => {
  try {
    if (!isManager(req)) return res.status(403).json({ message: 'Only the Manager or Deputy Manager can approve or reject' });
    const decision = req.body?.decision;
    const comment = String(req.body?.comment || '').trim();
    if (!['Approved', 'Rejected'].includes(decision)) return res.status(400).json({ message: 'Decision must be Approved or Rejected' });
    if (decision === 'Rejected' && !comment) return res.status(400).json({ message: 'Please give a reason for rejecting' });
    const mr: any = await MaterialRequest.findById(req.params.id).lean();
    if (!mr) return res.status(404).json({ message: 'Request not found' });
    if (mr.status !== 'Pending') return res.status(400).json({ message: `Request is already ${mr.status.toLowerCase()}` });
    const by = await who(req);
    const doc = await MaterialRequest.findByIdAndUpdate(req.params.id, {
      $set: { status: decision, decisionBy: by, decisionAt: new Date(), decisionComment: comment },
      $push: { history: { action: decision, by, at: new Date(), comment } },
    }, { new: true });
    res.json(out(doc));
  } catch (err: any) { res.status(400).json({ message: err.message }); }
});

// Cancel own pending request
router.post('/:id/cancel', async (req, res) => {
  try {
    const mr: any = await MaterialRequest.findById(req.params.id).lean();
    if (!mr) return res.status(404).json({ message: 'Request not found' });
    if (mr.status !== 'Pending') return res.status(400).json({ message: `Request is already ${mr.status.toLowerCase()}` });
    if (!isManager(req) && mr.requestedById !== (req as any).user?.id) return res.status(403).json({ message: 'You can only cancel your own requests' });
    const by = await who(req);
    const doc = await MaterialRequest.findByIdAndUpdate(req.params.id, {
      $set: { status: 'Cancelled' }, $push: { history: { action: 'Cancelled', by, at: new Date(), comment: String(req.body?.comment || '') } },
    }, { new: true });
    res.json(out(doc));
  } catch (err: any) { res.status(400).json({ message: err.message }); }
});

// Delete — managers only
router.delete('/:id', async (req, res) => {
  try {
    if (!isManager(req)) return res.status(403).json({ message: 'Only the Manager or Deputy Manager can delete requests' });
    const doc = await MaterialRequest.findByIdAndDelete(req.params.id);
    if (!doc) return res.status(404).json({ message: 'Request not found' });
    res.json({ message: 'Deleted' });
  } catch (err: any) { res.status(500).json({ message: err.message }); }
});

export default router;

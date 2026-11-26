import { Router, Request } from 'express';
import nodemailer from 'nodemailer';
import { PpeItem, PpeRequest, PpeSetting, PpeIndividual } from '../models/Ppe';
import User from '../models/User';

// /api/ppe — PPE master list, monthly / project PPE requests to the Safety team
const router = Router();
const out = (d: any) => { const o = d?.toObject ? d.toObject() : d; return { ...o, id: String(o._id) }; };
const isManager = (req: Request) => ['manager', 'deputy_manager'].includes((req as any).user?.role);
const managerOnly = (req: Request, res: any, next: any) => isManager(req) ? next() : res.status(403).json({ message: 'Only the Manager or Deputy Manager can change PPE requests' });
async function who(req: Request): Promise<string> {
  const u = (req as any).user || {};
  if (u.name) return `${u.name} (${u.email})`;
  try { const x: any = await User.findById(u.id); return x ? `${x.name} (${x.email})` : 'Unknown'; } catch { return 'Unknown'; }
}
const pick = (b: any, keys: string[]) => Object.fromEntries(keys.filter(k => b?.[k] !== undefined).map(k => [k, b[k]]));

// Standard E&I PPE (electrical work, hot climate) — loaded with "Load standard list"
export const STANDARD_PPE = [
  ['Head', 'Safety helmet with chin strap', 'Non-conductive, Class E / EN 50365 (1000 V)', 'Nos', '', 1, 24, 1, 'project'],
  ['Eye & face', 'Safety glasses — clear, anti-fog', 'EN 166 / ANSI Z87.1', 'Nos', '', 1, 3, 1, 'project'],
  ['Eye & face', 'Safety glasses — tinted (outdoor)', 'EN 172, UV protection', 'Nos', '', 1, 6, 0, 'none'],
  ['Arc flash', 'Arc flash face shield with hard hat', 'Min. 8 cal/cm², IEC 61482', 'Nos', '', 1, 0, 0, 'none'],
  ['Arc flash', 'Arc flash suit kit (jacket, trouser, hood)', 'PPE Cat 2 / 8 cal/cm², NFPA 70E', 'Set', '', 1, 0, 0, 'none'],
  ['Hand', 'Electrical insulating gloves Class 0', '1000 V AC, IEC 60903 / EN 60903', 'Pair', 'glove', 1, 6, 1, 'project'],
  ['Hand', 'Leather protector over-gloves', 'For insulating gloves, EN 60903', 'Pair', 'glove', 1, 6, 1, 'project'],
  ['Hand', 'General work gloves — cotton / knitted', 'EN 388, free size', 'Pair', '', 4, 1, 1, 'week'],
  ['Hand', 'Cut-resistant gloves', 'EN 388 level C', 'Pair', '', 1, 1, 1, 'month'],
  ['Foot', 'Safety shoes — electrical hazard (EH)', 'EN ISO 20345 S1P / ASTM F2413 EH', 'Pair', 'shoe', 1, 12, 1, 'project'],
  ['Body', 'FR coverall (flame resistant)', 'IEC 61482-2 / NFPA 2112, cotton', 'Nos', 'coverall', 2, 6, 2, 'project'],
  ['Body', 'High-visibility reflective vest', 'EN ISO 20471 Class 2', 'Nos', '', 1, 6, 1, 'project'],
  ['Hearing', 'Ear plugs — disposable', 'SNR ≥ 30 dB', 'Pair', '', 20, 1, 1, 'day'],
  ['Hearing', 'Ear muffs', 'SNR ≥ 27 dB, EN 352-1', 'Nos', '', 1, 12, 0, 'none'],
  ['Respiratory', 'Dust mask', 'FFP2 / N95', 'Nos', '', 10, 1, 1, 'day'],
  ['Fall protection', 'Full body harness with double lanyard', 'EN 361 / EN 355, shock absorber', 'Set', '', 1, 0, 0, 'none'],
  ['Other', 'Personal LOTO padlock with tag', 'Non-conductive body, keyed different', 'Set', '', 1, 24, 1, 'project'],
  ['Heat stress', 'Cooling towel / neck sun cover', 'Hot weather work', 'Nos', '', 1, 3, 1, 'project'],
  ['Heat stress', 'Sunscreen SPF 50', '100 ml tube', 'Nos', '', 1, 1, 1, 'month'],
] as const;

// ── master list ──
const ITEM_FIELDS = ['name', 'category', 'spec', 'unit', 'sized', 'sizeType', 'qtyPerIssue', 'everyMonths', 'projectQty', 'projectPer', 'active', 'sortOrder', 'remarks'];
// One-time fix: cotton / cut-resistant gloves from the first standard list asked for a glove size — they are free size
async function freeSizeGlovesOnce() {
  if (await PpeSetting.findOne({ key: 'fix-free-size-gloves' }).lean()) return;
  for (const name of ['General work gloves — cotton / knitted', 'Cut-resistant gloves']) {
    const it: any = await PpeItem.findOne({ name, sizeType: 'glove' }).lean();
    if (it) await PpeItem.findByIdAndUpdate(String(it._id), { $set: { sizeType: '', sized: false } });
  }
  await PpeSetting.create({ key: 'fix-free-size-gloves', value: true });
}
router.get('/items', async (_req, res) => {
  try { await freeSizeGlovesOnce(); } catch { /* not critical */ }
  res.json((await PpeItem.find().sort({ sortOrder: 1, name: 1 }).lean()).map(out));
});
router.post('/items/standard', managerOnly, async (_req, res) => {
  const have: any[] = await PpeItem.find().lean();
  const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  let added = 0, n = have.length;
  for (const [category, name, spec, unit, sizeType, qtyPerIssue, everyMonths, projectQty, projectPer] of STANDARD_PPE) {
    if (have.some(h => key(h.name) === key(name))) continue;
    await PpeItem.create({ category, name, spec, unit, sized: !!sizeType, sizeType, qtyPerIssue, everyMonths, projectQty, projectPer, sortOrder: ++n });
    added++;
  }
  res.json({ added, items: (await PpeItem.find().sort({ sortOrder: 1, name: 1 }).lean()).map(out) });
});
router.post('/items', managerOnly, async (req, res) => {
  const b: any = pick(req.body, ITEM_FIELDS);
  if (!String(b.name || '').trim()) return res.status(400).json({ message: 'Enter the PPE item name' });
  if (b.sortOrder === undefined) b.sortOrder = (await PpeItem.countDocuments({})) + 1;
  res.status(201).json(out(await PpeItem.create(b)));
});
router.put('/items/:id', managerOnly, async (req, res) => {
  const doc = await PpeItem.findByIdAndUpdate(req.params.id, { $set: pick(req.body, ITEM_FIELDS) }, { new: true, runValidators: true });
  if (!doc) return res.status(404).json({ message: 'Item not found' });
  res.json(out(doc));
});
router.delete('/items/:id', managerOnly, async (req, res) => {
  const doc = await PpeItem.findByIdAndDelete(req.params.id);
  if (!doc) return res.status(404).json({ message: 'Item not found' });
  res.json({ message: 'Deleted (old requests keep their copy of the item)' });
});

// ── requests ──
const REQ_FIELDS = ['type', 'month', 'items', 'lines', 'project', 'projLines', 'notes'];
router.get('/requests', async (_req, res) => {
  res.json((await PpeRequest.find().sort({ createdAt: -1 }).lean()).map(out));
});
async function nextNo(): Promise<string> {
  const year = new Date().getFullYear();
  const rows: any[] = await PpeRequest.find({ requestNo: new RegExp(`^PPE-${year}-`) }).lean();
  const n = Math.max(0, ...rows.map(r => parseInt(String(r.requestNo).split('-')[2]) || 0)) + 1;
  return `PPE-${year}-${String(n).padStart(3, '0')}`;
}
function validate(b: any): string {
  if (!['Monthly', 'Project'].includes(b.type)) return 'Type must be Monthly or Project';
  if (b.type === 'Monthly' && !/^\d{4}-\d{2}$/.test(String(b.month || ''))) return 'Select the month';
  if (b.type === 'Project') {
    if (!String(b.project?.name || '').trim()) return 'Enter the project name';
    if (!(Number(b.project?.manpower) > 0)) return 'Enter the manpower';
    if (!b.project?.startDate || !b.project?.endDate || b.project.endDate < b.project.startDate) return 'Enter the project start and end dates';
  }
  return '';
}
router.post('/requests', managerOnly, async (req, res) => {
  const b: any = pick(req.body, REQ_FIELDS);
  const err = validate(b); if (err) return res.status(400).json({ message: err });
  if (b.type === 'Monthly') {
    const dup: any = await PpeRequest.findOne({ type: 'Monthly', month: b.month }).lean();
    if (dup) return res.status(400).json({ message: `The PPE request for ${b.month} already exists (${dup.requestNo}) — open it to edit` });
  }
  const by = await who(req);
  const doc = await PpeRequest.create({ ...b, requestNo: await nextNo(), status: 'Draft', createdBy: by, history: [{ action: 'Created', by, at: new Date(), comment: '' }] });
  res.status(201).json(out(doc));
});
router.put('/requests/:id', managerOnly, async (req, res) => {
  const cur: any = await PpeRequest.findById(req.params.id).lean();
  if (!cur) return res.status(404).json({ message: 'Request not found' });
  const b: any = pick(req.body, REQ_FIELDS.filter(k => k !== 'type'));
  const err = validate({ ...cur, ...b }); if (err) return res.status(400).json({ message: err });
  if (b.month && b.month !== cur.month && await PpeRequest.findOne({ type: 'Monthly', month: b.month }).lean()) return res.status(400).json({ message: `A request for ${b.month} already exists` });
  const doc = await PpeRequest.findByIdAndUpdate(req.params.id, { $set: b, $push: { history: { action: cur.status === 'Draft' ? 'Edited' : `Edited after ${cur.status.toLowerCase()}`, by: await who(req), at: new Date(), comment: '' } } }, { new: true });
  res.json(out(doc));
});
router.delete('/requests/:id', managerOnly, async (req, res) => {
  const doc = await PpeRequest.findByIdAndDelete(req.params.id);
  if (!doc) return res.status(404).json({ message: 'Request not found' });
  res.json({ message: 'Deleted' });
});
router.post('/requests/:id/received', managerOnly, async (req, res) => {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body?.date || '')) ? String(req.body.date) : new Date().toISOString().slice(0, 10);
  const doc = await PpeRequest.findByIdAndUpdate(req.params.id, { $set: { status: 'Received', receivedAt: date }, $push: { history: { action: 'PPE received from Safety', by: await who(req), at: new Date(), comment: String(req.body?.comment || '') } } }, { new: true });
  if (!doc) return res.status(404).json({ message: 'Request not found' });
  res.json(out(doc));
});

// Mark as sent without e-mail from the app (e.g. sent from own Outlook with the downloaded PDF)
router.post('/requests/:id/mark-sent', managerOnly, async (req, res) => {
  const to = String(req.body?.to || '').trim();
  const doc = await PpeRequest.findByIdAndUpdate(req.params.id, { $set: { status: 'Sent', sentAt: new Date(), sentTo: to }, $push: { history: { action: 'Marked as sent', by: await who(req), at: new Date(), comment: to ? `to ${to} (own e-mail)` : 'own e-mail' } } }, { new: true });
  if (!doc) return res.status(404).json({ message: 'Request not found' });
  res.json(out(doc));
});

// E-mail the PDF to the Safety team (uses the server mail account: MAIL_USER / MAIL_PASS)
const emails = (s: string) => String(s || '').split(/[,;\s]+/).map(x => x.trim()).filter(Boolean);
const okMail = (e: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);
router.post('/requests/:id/send', managerOnly, async (req, res) => {
  const r: any = await PpeRequest.findById(req.params.id).lean();
  if (!r) return res.status(404).json({ message: 'Request not found' });
  const b = req.body || {};
  const to = emails(b.to), cc = emails(b.cc);
  if (!to.length || ![...to, ...cc].every(okMail)) return res.status(400).json({ message: 'Enter valid e-mail address(es) for the Safety team' });
  const pdf = String(b.pdfBase64 || '').replace(/^data:application\/pdf;[^,]*,/, '');
  if (pdf.length < 100) return res.status(400).json({ message: 'PDF missing' });
  if (!process.env.MAIL_USER || !process.env.MAIL_PASS) return res.status(422).json({ code: 'NO_MAIL', message: 'E-mail is not set up on the server (MAIL_USER / MAIL_PASS). Download the PDF and send it from your own e-mail, then use “Mark as sent”.' });
  const by = await who(req);
  const name = by.replace(/\s*\(.*\)$/, '');
  const replyTo = (by.match(/\(([^)]+@[^)]+)\)/) || [])[1];
  try {
    const transporter = nodemailer.createTransport({ service: 'gmail', auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASS } });
    const message = String(b.message || '');
    await transporter.sendMail({
      from: `"E&I MMS — ${name}" <${process.env.MAIL_USER}>`, to: to.join(', '), cc: cc.length ? cc.join(', ') : undefined, replyTo,
      subject: String(b.subject || `PPE request ${r.requestNo}`),
      text: message,
      html: `<div style="font-family:Arial,sans-serif;font-size:14px;white-space:pre-wrap">${message.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' } as any)[c])}</div>`,
      attachments: [{ filename: String(b.fileName || `${r.requestNo}.pdf`).replace(/[^\w.\- ]/g, '_'), content: Buffer.from(pdf, 'base64'), contentType: 'application/pdf' }],
    });
  } catch (e: any) {
    return res.status(502).json({ message: `E-mail could not be sent: ${e?.message || e}` });
  }
  const doc = await PpeRequest.findByIdAndUpdate(req.params.id, { $set: { status: r.status === 'Received' ? 'Received' : 'Sent', sentAt: new Date(), sentTo: to.join(', '), sentCc: cc.join(', ') },
    $push: { history: { action: 'E-mailed to Safety', by, at: new Date(), comment: `to ${to.join(', ')}${cc.length ? ` cc ${cc.join(', ')}` : ''}` } } }, { new: true });
  res.json(out(doc));
});

// ── standard monthly quantities (master for every month) ──
router.get('/standard', async (_req, res) => {
  const s: any = await PpeSetting.findOne({ key: 'monthlyStandard' }).lean();
  res.json(s ? { lines: s.value?.lines || [], updatedBy: s.updatedBy, updatedAt: s.updatedAt } : { lines: [] });
});
router.put('/standard', managerOnly, async (req, res) => {
  const lines = Array.isArray(req.body?.lines) ? req.body.lines.map((l: any) => ({
    empId: String(l.empId || ''), empName: String(l.empName || ''), shoeSize: String(l.shoeSize || ''), coverallSize: String(l.coverallSize || ''), gloveSize: String(l.gloveSize || ''),
    qty: Object.fromEntries(Object.entries(l.qty || {}).filter(([, q]) => Number(q) > 0).map(([k, q]) => [k, Math.floor(Number(q))])),
  })) : null;
  if (!lines) return res.status(400).json({ message: 'Nothing to save' });
  const by = await who(req);
  const cur: any = await PpeSetting.findOne({ key: 'monthlyStandard' }).lean();
  if (cur) await PpeSetting.findByIdAndUpdate(String(cur._id), { $set: { value: { lines }, updatedBy: by } });
  else await PpeSetting.create({ key: 'monthlyStandard', value: { lines }, updatedBy: by });
  res.json({ lines, updatedBy: by, updatedAt: new Date() });
});

// ── individual / additional PPE requests ──
const nkey = (s: string) => String(s || '').toLowerCase().replace(/^\s*(mr|mrs|ms|miss|dr)\b\.?/, '').replace(/[^a-z]/g, '');
async function isSelf(req: Request, empId: string, name: string): Promise<boolean> {
  const u = (req as any).user || {};
  let x: any = null; try { x = await User.findById(u.id); } catch { /* token only */ }
  const myEmp = String(x?.employeeId || ''), myName = String(x?.name || u.name || '');
  return (!!empId && !!myEmp && myEmp === empId) || (!!myName && nkey(myName) === nkey(name));
}
const REASONS = ['Damaged', 'Lost', 'Worn out', 'Size change', 'New joiner', 'Special job', 'Visitor / guest', 'Other'];
router.get('/individual', async (_req, res) => {
  res.json((await PpeIndividual.find().sort({ createdAt: -1 }).lean()).map(out));
});
router.post('/individual', async (req, res) => {
  const b = req.body || {};
  const useType = b.useType === 'General' ? 'General' : 'Personal';
  const empName = String(b.empName || '').trim(), empId = String(b.empId || '');
  if (!empName) return res.status(400).json({ message: 'Select who the PPE is for' });
  if (!isManager(req) && !(await isSelf(req, empId, empName))) return res.status(403).json({ message: 'You can raise a PPE request only for yourself (the Manager can raise for others)' });
  if (!REASONS.includes(String(b.reason))) return res.status(400).json({ message: 'Select the reason' });
  if (['Other', 'Special job', 'Damaged', 'Lost'].includes(b.reason) && !String(b.details || '').trim()) return res.status(400).json({ message: 'Explain the reason in the details' });
  const items = (Array.isArray(b.items) ? b.items : []).map((i: any) => ({ itemId: String(i.itemId || ''), name: String(i.name || '').trim(), unit: String(i.unit || 'Nos'), qty: Math.floor(Number(i.qty) || 0), size: String(i.size || ''), special: !i.itemId }))
    .filter((i: any) => i.name && i.qty > 0);
  if (!items.length) return res.status(400).json({ message: 'Add at least one PPE item with quantity' });
  const year = new Date().getFullYear();
  const rows: any[] = await PpeIndividual.find({ reqNo: new RegExp(`^PR-${year}-`) }).lean();
  const reqNo = `PR-${year}-${String(Math.max(0, ...rows.map(r => parseInt(String(r.reqNo).split('-')[2]) || 0)) + 1).padStart(3, '0')}`;
  const by = await who(req);
  const doc = await PpeIndividual.create({ reqNo, empId, empName, designation: String(b.designation || ''), useType, reason: b.reason, details: String(b.details || '').trim(), neededBy: String(b.neededBy || ''),
    items, status: 'Pending', raisedBy: by, raisedById: (req as any).user?.id || '', history: [{ action: 'Requested', by, at: new Date(), comment: `${useType} use — ${b.reason}` }] });
  res.status(201).json(out(doc));
});
// Approve (quantities may be changed) / reject — Manager & Deputy
router.post('/individual/:id/decision', managerOnly, async (req, res) => {
  const r: any = await PpeIndividual.findById(req.params.id).lean();
  if (!r) return res.status(404).json({ message: 'Request not found' });
  if (r.status !== 'Pending') return res.status(400).json({ message: `Already ${String(r.status).toLowerCase()}` });
  const decision = String(req.body?.decision || ''), comment = String(req.body?.comment || '').trim();
  if (!['Approved', 'Rejected'].includes(decision)) return res.status(400).json({ message: 'Decision must be Approved or Rejected' });
  if (decision === 'Rejected' && !comment) return res.status(400).json({ message: 'Give a reason for rejecting' });
  let items = r.items;
  if (decision === 'Approved' && Array.isArray(req.body?.items)) {
    items = r.items.map((i: any, n: number) => ({ ...i, qty: Math.max(0, Math.floor(Number(req.body.items[n]?.qty ?? i.qty) || 0)) }));
    if (!items.some((i: any) => i.qty > 0)) return res.status(400).json({ message: 'All quantities are 0 — reject instead' });
  }
  const by = await who(req);
  const doc = await PpeIndividual.findByIdAndUpdate(req.params.id, { $set: { status: decision, decidedBy: by, decidedAt: new Date(), decisionComment: comment, items },
    $push: { history: { action: decision, by, at: new Date(), comment } } }, { new: true });
  res.json(out(doc));
});
router.post('/individual/:id/handover', managerOnly, async (req, res) => {
  const r: any = await PpeIndividual.findById(req.params.id).lean();
  if (!r) return res.status(404).json({ message: 'Request not found' });
  if (r.status !== 'Approved') return res.status(400).json({ message: r.status === 'Pending' ? 'Approve it first' : `Request is ${String(r.status).toLowerCase()}` });
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body?.date || '')) ? String(req.body.date) : new Date().toISOString().slice(0, 10);
  const by = await who(req);
  const doc = await PpeIndividual.findByIdAndUpdate(req.params.id, { $set: { status: 'Handed over', handedOverAt: date, handedOverBy: String(req.body?.handedOverBy || by.replace(/\s*\(.*\)$/, '')), receivedBy: String(req.body?.receivedBy || r.empName) },
    $push: { history: { action: 'Handed over', by, at: new Date(), comment: `on ${date} to ${req.body?.receivedBy || r.empName}` } } }, { new: true });
  res.json(out(doc));
});
router.delete('/individual/:id', async (req, res) => {
  const r: any = await PpeIndividual.findById(req.params.id).lean();
  if (!r) return res.status(404).json({ message: 'Request not found' });
  const own = r.status === 'Pending' && r.raisedById && r.raisedById === (req as any).user?.id;
  if (!own && !isManager(req)) return res.status(403).json({ message: 'Only the Manager / Deputy, or the person who raised a pending request, can delete it' });
  await PpeIndividual.findByIdAndDelete(req.params.id);
  res.json({ message: 'Deleted' });
});

export default router;

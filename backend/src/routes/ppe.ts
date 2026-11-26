import { Router, Request } from 'express';
import nodemailer from 'nodemailer';
import { PpeItem, PpeRequest } from '../models/Ppe';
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
  ['Hand', 'General work gloves — cotton / knitted', 'EN 388', 'Pair', 'glove', 4, 1, 1, 'week'],
  ['Hand', 'Cut-resistant gloves', 'EN 388 level C', 'Pair', 'glove', 1, 1, 1, 'month'],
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
router.get('/items', async (_req, res) => {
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
  if (!process.env.MAIL_USER || !process.env.MAIL_PASS) return res.status(503).json({ code: 'NO_MAIL', message: 'E-mail is not set up on the server (MAIL_USER / MAIL_PASS). Download the PDF and send it from your own e-mail, then use “Mark as sent”.' });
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

export default router;

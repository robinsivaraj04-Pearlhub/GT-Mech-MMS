import { Router, Request } from 'express';
import multer from 'multer';
import IsoDocument from '../models/IsoDocument';
import IsoFile from '../models/IsoFile';
import { IsoRequirement, IsoCert } from '../models/IsoSetting';

// /api/iso — ISO 9001 / 14001 / 45001 documents, checklist settings, certificates.
// Writes: Manager / Deputy (engineers are blocked by engineerWriteScope, guests are read-only).
const router = Router();
const STANDARDS = ['9001', '14001', '45001'];
const out = (d: any) => { const o = d?.toObject ? d.toObject() : d; return { ...o, id: String(o._id) }; };
const who = (req: Request) => { const u = (req as any).user || {}; return u.name ? `${u.name} (${u.email})` : 'Unknown'; };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const upload = multer({
  storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ok = /^(application\/pdf|application\/msword|application\/vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet|presentationml\.presentation)|application\/vnd\.ms-(excel|powerpoint)|text\/csv|image\/(jpeg|png|webp))$/.test(file.mimetype);
    cb(ok ? null : new Error('Upload PDF, Word, Excel, PowerPoint, CSV or image files (max 10 MB).') as any, ok);
  },
});
const list = (v: any): string[] => { if (Array.isArray(v)) return v.map(String); try { const j = JSON.parse(v); return Array.isArray(j) ? j.map(String) : []; } catch { return v ? String(v).split(',').map(s => s.trim()).filter(Boolean) : []; } };
const DOC_FIELDS = ['docNo', 'title', 'docType', 'revision', 'issueDate', 'reviewDate', 'owner', 'department', 'status', 'remarks'];
function docBody(b: any) {
  const o: any = Object.fromEntries(DOC_FIELDS.filter(k => b?.[k] !== undefined).map(k => [k, String(b[k]).trim()]));
  if (b?.standards !== undefined) o.standards = list(b.standards).filter(s => STANDARDS.includes(s));
  if (b?.requirementIds !== undefined) o.requirementIds = [...new Set(list(b.requirementIds))];
  if (b?.areas !== undefined) o.areas = [...new Set(list(b.areas).map(x => x.trim()).filter(Boolean))];
  for (const d of ['issueDate', 'reviewDate']) if (o[d] && !DATE.test(o[d])) throw new Error(`${d === 'issueDate' ? 'Issue' : 'Review / valid-until'} date is not valid`);
  return o;
}
async function saveFile(f: Express.Multer.File) {
  const doc: any = await IsoFile.create({ name: f.originalname, mime: f.mimetype, size: f.size, data: f.buffer.toString('base64') });
  return { fileId: String(doc._id), fileName: f.originalname, mimeType: f.mimetype, fileSize: f.size };
}

// ── Documents ──
router.get('/documents', async (_req, res) => {
  res.json((await IsoDocument.find().sort({ updatedAt: -1 }).lean()).map(out));
});

router.post('/documents', upload.single('file'), async (req, res) => {
  const b = docBody(req.body);
  if (!b.title) return res.status(400).json({ message: 'Title is required' });
  if (!b.standards?.length) return res.status(400).json({ message: 'Select at least one ISO standard' });
  if (b.docNo && await IsoDocument.findOne({ docNo: b.docNo, status: { $ne: 'Obsolete' } }).lean()) return res.status(400).json({ message: `Document no. ${b.docNo} already exists` });
  const file = req.file ? await saveFile(req.file) : {};
  const doc = await IsoDocument.create({ ...b, ...file, createdBy: who(req) });
  res.status(201).json(out(doc));
});

router.put('/documents/:id', async (req, res) => {
  const b = docBody(req.body);
  if (b.standards && !b.standards.length) return res.status(400).json({ message: 'Select at least one ISO standard' });
  const doc = await IsoDocument.findByIdAndUpdate(req.params.id, { $set: b }, { new: true, runValidators: true });
  if (!doc) return res.status(404).json({ message: 'Document not found' });
  res.json(out(doc));
});

// New revision: the current file goes to history (superseded), the new one becomes current
router.post('/documents/:id/revision', upload.single('file'), async (req, res) => {
  const cur: any = await IsoDocument.findById(req.params.id).lean();
  if (!cur) return res.status(404).json({ message: 'Document not found' });
  if (!req.file) return res.status(400).json({ message: 'Attach the new revision file' });
  const revision = String(req.body?.revision || '').trim();
  if (!revision) return res.status(400).json({ message: 'Enter the new revision no.' });
  const issueDate = String(req.body?.issueDate || ''), reviewDate = String(req.body?.reviewDate || '');
  for (const d of [issueDate, reviewDate]) if (d && !DATE.test(d)) return res.status(400).json({ message: 'Date is not valid' });
  const file = await saveFile(req.file);
  const prev = cur.fileId ? [{ revision: cur.revision, fileId: cur.fileId, fileName: cur.fileName, mimeType: cur.mimeType, fileSize: cur.fileSize, issueDate: cur.issueDate, changeNote: '', by: cur.createdBy, at: cur.updatedAt }] : [];
  const doc = await IsoDocument.findByIdAndUpdate(req.params.id, {
    $set: { ...file, revision, issueDate: issueDate || new Date().toISOString().slice(0, 10), ...(reviewDate ? { reviewDate } : {}), status: 'Approved', remarks: String(req.body?.changeNote || cur.remarks || '') },
    $push: { history: { $each: prev.map((p, i) => i === 0 ? { ...p, changeNote: `Superseded by rev. ${revision}${req.body?.changeNote ? ` — ${req.body.changeNote}` : ''}` } : p) } },
  }, { new: true });
  res.json(out(doc));
});

router.delete('/documents/:id', async (req, res) => {
  const role = (req as any).user?.role;
  if (!['manager', 'deputy_manager'].includes(role)) return res.status(403).json({ message: 'Only the Manager or Deputy Manager can delete documents' });
  const doc: any = await IsoDocument.findByIdAndDelete(req.params.id);
  if (!doc) return res.status(404).json({ message: 'Document not found' });
  for (const id of [doc.fileId, ...(doc.history || []).map((h: any) => h.fileId)].filter(Boolean)) await IsoFile.findByIdAndDelete(id);
  res.json({ message: 'Deleted' });
});

// File download (current or an old revision). Path ends with /file so a ?token= link works in a new tab.
router.get('/files/:fileId/file', async (req, res) => {
  const f: any = await IsoFile.findById(req.params.fileId).select('+data').lean();
  if (!f || !f.data) return res.status(404).json({ message: 'File not found' });
  res.setHeader('Content-Type', f.mime || 'application/octet-stream');
  res.setHeader('Content-Disposition', `inline; filename="${String(f.name).replace(/["\\\r\n]/g, '')}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(Buffer.from(f.data, 'base64'));
});

// ── Checklist requirement settings / custom requirements ──
router.get('/requirements', async (_req, res) => {
  res.json((await IsoRequirement.find().lean()).map(out));
});
// Change owner / mark not applicable (built-in or custom); creates the setting when needed
router.put('/requirements/:reqId', async (req, res) => {
  const b = req.body || {};
  const set: any = {};
  for (const k of ['owner', 'justification', 'title', 'clause', 'hint', 'kind']) if (b[k] !== undefined) set[k] = String(b[k]).trim();
  if (b.frequencyDays !== undefined) set.frequencyDays = Math.max(0, Number(b.frequencyDays) || 0);
  if (b.notApplicable !== undefined) {
    set.notApplicable = !!b.notApplicable;
    if (set.notApplicable && !String(b.justification ?? '').trim()) return res.status(400).json({ message: 'Give the justification for “not applicable” (auditors ask for it)' });
  }
  const reqId = String(req.params.reqId);
  const ex: any = await IsoRequirement.findOne({ reqId }).lean();
  const doc = ex ? await IsoRequirement.findByIdAndUpdate(ex._id, { $set: set }, { new: true }) : await IsoRequirement.create({ reqId, ...set });
  res.json(out(doc));
});
router.post('/requirements', async (req, res) => {
  const b = req.body || {};
  if (!STANDARDS.includes(String(b.standard))) return res.status(400).json({ message: 'Select the standard' });
  if (!String(b.title || '').trim()) return res.status(400).json({ message: 'Enter the requirement / document name' });
  const reqId = `C${b.standard}-${Date.now().toString(36)}`;
  const doc = await IsoRequirement.create({
    reqId, custom: true, standard: String(b.standard), clause: String(b.clause || '').trim(), title: String(b.title).trim(),
    kind: String(b.kind || 'Plant'), hint: String(b.hint || '').trim(), frequencyDays: Math.max(0, Number(b.frequencyDays) || 0), owner: String(b.owner || '').trim(),
  });
  res.status(201).json(out(doc));
});
router.delete('/requirements/:reqId', async (req, res) => {
  const ex: any = await IsoRequirement.findOne({ reqId: String(req.params.reqId) }).lean();
  if (!ex || !ex.custom) return res.status(400).json({ message: 'Only requirements you added can be deleted' });
  await IsoRequirement.findByIdAndDelete(ex._id);
  res.json({ message: 'Deleted' });
});

// ── Certificates ──
router.get('/certs', async (_req, res) => { res.json((await IsoCert.find().lean()).map(out)); });
router.put('/certs/:standard', async (req, res) => {
  const standard = String(req.params.standard);
  if (!STANDARDS.includes(standard)) return res.status(400).json({ message: 'Unknown standard' });
  const b = req.body || {};
  const set: any = {};
  for (const k of ['version', 'certBody', 'certNo', 'issueDate', 'expiryDate', 'nextAuditDate', 'nextAuditType', 'scope', 'mr']) if (b[k] !== undefined) set[k] = String(b[k]).trim();
  for (const k of ['issueDate', 'expiryDate', 'nextAuditDate']) if (set[k] && !DATE.test(set[k])) return res.status(400).json({ message: 'Date is not valid' });
  const ex: any = await IsoCert.findOne({ standard }).lean();
  const doc = ex ? await IsoCert.findByIdAndUpdate(ex._id, { $set: set }, { new: true }) : await IsoCert.create({ standard, ...set });
  res.json(out(doc));
});

// multer errors (size / type) → 400
router.use((err: any, _req: any, res: any, next: any) => {
  if (err instanceof multer.MulterError || /Upload PDF/.test(err?.message || '')) return res.status(400).json({ message: err.code === 'LIMIT_FILE_SIZE' ? 'File is larger than 10 MB — compress the PDF or split it' : err.message });
  next(err);
});

export default router;

import { useEffect, useMemo, useState, Fragment } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ShieldCheck, Leaf, HardHat, Upload, Download, Search, X, FileText, CheckCircle2, AlertTriangle, Clock, Ban, Plus, Link2, History, Edit2, Trash2, RefreshCw, Award, CalendarClock, LayoutDashboard, ChevronDown, ChevronRight } from 'lucide-react';
import * as XLSX from 'xlsx';
import { apiFetch } from '../utils/api';
import { withToken } from '../utils/authFetch';
import { useAuth } from '../context/AuthContext';
import { ISO_STDS, ISO_CATALOGUE, CLAUSES, DOC_TYPES, EI_AREAS, ALL_AREAS, type IsoStd, type IsoReq, type IsoKind } from '../config/isoCatalogue';

// ISO management system — M&U department documents for ISO 9001 (QMS), ISO 14001 (EMS) and ISO 45001 (OH&S):
// audit checklist per clause, controlled documents with revisions, certificate & audit dates, IMS dashboard.

interface Rev { revision: string; fileId: string; fileName: string; mimeType: string; fileSize: number; issueDate: string; changeNote: string; by: string; at: string; }
interface Doc {
  id: string; docNo: string; title: string; docType: string; standards: IsoStd[]; requirementIds: string[]; areas?: string[]; revision: string; issueDate: string; reviewDate: string;
  owner: string; department: string; status: 'Draft' | 'Under review' | 'Approved' | 'Obsolete'; remarks: string; fileId: string; fileName: string; mimeType: string; fileSize: number;
  history: Rev[]; createdBy: string; createdAt: string; updatedAt: string;
}
interface ReqSetting { reqId: string; custom: boolean; standard: IsoStd; clause: string; title: string; kind: IsoKind; hint: string; frequencyDays: number; notApplicable: boolean; justification: string; owner: string; }
interface Cert { standard: IsoStd; version: string; certBody: string; certNo: string; issueDate: string; expiryDate: string; nextAuditDate: string; nextAuditType: string; scope: string; mr: string; }
type Status = 'OK' | 'Due soon' | 'Record due' | 'Overdue' | 'Partial' | 'In progress' | 'Missing' | 'N/A';
interface AreaSt { area: string; status: Status; note: string; }
interface Row extends IsoReq { custom?: boolean; owner: string; na: boolean; justification: string; docs: Doc[]; status: Status; note: string; areaStatus?: AreaSt[]; }

const STDS: IsoStd[] = ['9001', '14001', '45001'];
const STD_ICON: Record<IsoStd, React.ReactNode> = { '9001': <ShieldCheck size={20}/>, '14001': <Leaf size={20}/>, '45001': <HardHat size={20}/> };
const ST: Record<Status, { c: string; bg: string; icon: React.ReactNode }> = {
  OK:            { c: '#15803D', bg: '#DCFCE7', icon: <CheckCircle2 size={12}/> },
  'Due soon':    { c: '#B45309', bg: '#FEF3C7', icon: <Clock size={12}/> },
  'Record due':  { c: '#C2410C', bg: '#FFEDD5', icon: <CalendarClock size={12}/> },
  Overdue:       { c: '#B91C1C', bg: '#FEE2E2', icon: <AlertTriangle size={12}/> },
  Partial:       { c: '#C2410C', bg: '#FFEDD5', icon: <AlertTriangle size={12}/> },
  'In progress': { c: '#1D4ED8', bg: '#DBEAFE', icon: <Edit2 size={12}/> },
  Missing:       { c: '#B91C1C', bg: '#FEF2F2', icon: <X size={12}/> },
  'N/A':         { c: '#64748B', bg: '#F1F5F9', icon: <Ban size={12}/> },
};
const KIND_C: Record<string, string> = { 'Mandatory document': '#7C3AED', 'Mandatory record': '#2563EB', Recommended: '#0D9488', 'Plant specific': '#B45309' };

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const todayIso = () => iso(new Date());
const days = (a: string, b: string) => Math.round((new Date(b + 'T00:00:00').getTime() - new Date(a + 'T00:00:00').getTime()) / 86400000);
const addDays = (s: string, n: number) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return iso(d); };
const fmtD = (s?: string) => { if (!s) return 'Nil'; const d = new Date(s.length === 10 ? s + 'T00:00:00' : s); return isNaN(d.getTime()) ? s : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); };
const fmtSize = (n: number) => n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
const nameOnly = (s: string) => (s || '').replace(/\s*\(.*\)$/, '');
const clauseGroup = (c: string) => { const m = /^(\d+)/.exec(c); return m ? m[1] : 'Legal'; };
const freqText = (n?: number) => !n ? '' : n <= 31 ? 'monthly' : n <= 92 ? 'quarterly' : n <= 183 ? 'every 6 months' : 'yearly';

// Status of one checklist requirement from its linked documents
function evaluate(r: IsoReq, docs: Doc[], na: boolean): { status: Status; note: string } {
  if (na) return { status: 'N/A', note: 'Not applicable' };
  const linked = docs.filter(d => d.status !== 'Obsolete');
  if (!linked.length) return { status: 'Missing', note: 'No document / record uploaded' };
  const appr = linked.filter(d => d.status === 'Approved');
  if (!appr.length) return { status: 'In progress', note: `${linked[0].status}: ${linked[0].title}` };
  const t = todayIso();
  const valid = appr.filter(d => !d.reviewDate || d.reviewDate >= t);
  if (!valid.length) { const d = appr.sort((a, b) => b.reviewDate.localeCompare(a.reviewDate))[0]; return { status: 'Overdue', note: `Review / validity ended ${fmtD(d.reviewDate)}` }; }
  if (r.freq) {
    const last = appr.map(d => d.issueDate).filter(Boolean).sort().pop();
    if (last && days(last, t) > r.freq) return { status: 'Record due', note: `Last record ${fmtD(last)} — needed ${freqText(r.freq)}` };
  }
  const soon = valid.filter(d => d.reviewDate && days(t, d.reviewDate) <= 30);
  if (soon.length === valid.length && soon.length) return { status: 'Due soon', note: `Review / renewal by ${fmtD(soon[0].reviewDate)}` };
  return { status: 'OK', note: '' };
}
const isReady = (s: Status) => s === 'OK' || s === 'Due soon';
// Documents with no area, or 'All areas', count for every area
const coversArea = (d: Doc, a: string) => !d.areas?.length || d.areas.includes(ALL_AREAS) || d.areas.includes(a);
// Requirements needed for every M&U area: ready only when each area has its own (or an all-areas) document
function evaluateAreas(r: IsoReq, docs: Doc[], na: boolean): { status: Status; note: string; areaStatus?: AreaSt[] } {
  const all = evaluate(r, docs, na);
  if (!r.perArea || na) return all;
  const areaStatus = EI_AREAS.map(area => ({ area, ...evaluate(r, docs.filter(d => coversArea(d, area)), false) }));
  const ready = areaStatus.filter(a => isReady(a.status));
  if (ready.length === areaStatus.length || all.status === 'Missing') return { ...all, areaStatus };
  return { status: 'Partial', note: `${ready.length}/${areaStatus.length} areas ready — missing: ${areaStatus.filter(a => !isReady(a.status)).map(a => a.area).join(', ')}`, areaStatus };
}

const BLANK_DOC = { docNo: '', title: '', docType: 'Procedure', standards: [] as IsoStd[], requirementIds: [] as string[], areas: [ALL_AREAS] as string[], revision: '00', issueDate: '', reviewDate: '', owner: '', department: 'M&U', status: 'Approved', remarks: '' };

export default function IsoModule() {
  const { std: stdParam } = useParams();
  const std = (STDS.includes(stdParam as IsoStd) ? stdParam : undefined) as IsoStd | undefined;
  const navigate = useNavigate();
  const { user } = useAuth();
  const canEdit = user?.role === 'super_admin' || user?.role === 'manager' || user?.role === 'deputy_manager';

  const [docs, setDocs] = useState<Doc[]>([]);
  const [settings, setSettings] = useState<ReqSetting[]>([]);
  const [certs, setCerts] = useState<Cert[]>([]);
  const [capas, setCapas] = useState<any[]>([]);
  const [tools, setTools] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'checklist' | 'documents'>('checklist');
  const [filter, setFilter] = useState<'all' | 'attention' | 'missing' | 'mandatory'>('all');
  const [q, setQ] = useState('');
  const [area, setArea] = useState('');
  const [openReq, setOpenReq] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // modals
  const [docForm, setDocForm] = useState<(typeof BLANK_DOC & { id?: string }) | null>(null);
  const [docFile, setDocFile] = useState<File | null>(null);
  const [reqSearch, setReqSearch] = useState('');
  const [revForm, setRevForm] = useState<{ doc: Doc; revision: string; issueDate: string; reviewDate: string; changeNote: string; file: File | null } | null>(null);
  const [histDoc, setHistDoc] = useState<Doc | null>(null);
  const [linkFor, setLinkFor] = useState<Row | null>(null);
  const [naFor, setNaFor] = useState<{ row: Row; justification: string } | null>(null);
  const [certForm, setCertForm] = useState<Cert | null>(null);
  const [newReq, setNewReq] = useState<{ standard: IsoStd; clause: string; title: string; kind: string; hint: string; frequencyDays: string } | null>(null);

  const load = async () => {
    setLoading(true); setError('');
    try {
      const [d, s, c] = await Promise.all([apiFetch('/api/iso/documents'), apiFetch('/api/iso/requirements'), apiFetch('/api/iso/certs')]);
      setDocs(d); setSettings(s); setCerts(c);
      apiFetch('/api/quality/capas').then((r: any) => setCapas(r?.records || [])).catch(() => setCapas([]));
      apiFetch('/api/tools').then((r: any) => setTools(Array.isArray(r) ? r : [])).catch(() => setTools([]));
    } catch (e: any) { setError(e?.message || 'Could not load the ISO module'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);
  useEffect(() => { setTab('checklist'); setFilter('all'); setQ(''); }, [std]);

  // ── checklist rows (catalogue + custom), with status ──
  const rows = useMemo<Row[]>(() => {
    const set = new Map(settings.map(s => [s.reqId, s]));
    const custom: IsoReq[] = settings.filter(s => s.custom).map(s => ({ id: s.reqId, std: s.standard, clause: s.clause || 'Other', title: s.title, kind: (s.kind as IsoKind) || 'Plant specific', hint: s.hint, freq: s.frequencyDays || 0, docType: 'Record' }));
    return [...ISO_CATALOGUE, ...custom].map(r => {
      const s = set.get(r.id);
      const linked = docs.filter(d => d.requirementIds.includes(r.id));
      const na = !!s?.notApplicable;
      return { ...r, custom: !!s?.custom, owner: s?.owner || '', na, justification: s?.justification || '', docs: linked, ...evaluateAreas(r, linked, na) };
    });
  }, [docs, settings]);
  const certOf = (s: IsoStd): Cert => certs.find(c => c.standard === s) || { standard: s, version: '', certBody: '', certNo: '', issueDate: '', expiryDate: '', nextAuditDate: '', nextAuditType: 'Surveillance audit', scope: '', mr: '' };
  const scoreOf = (s: IsoStd) => {
    const rs = rows.filter(r => r.std === s && !r.na);
    const mand = rs.filter(r => r.kind.startsWith('Mandatory'));
    const count = (st: Status) => rs.filter(r => r.status === st).length;
    return {
      total: rs.length, ready: rs.filter(r => isReady(r.status)).length,
      pct: rs.length ? Math.round(rs.filter(r => isReady(r.status)).length / rs.length * 100) : 0,
      mandPct: mand.length ? Math.round(mand.filter(r => isReady(r.status)).length / mand.length * 100) : 0,
      mandMissing: mand.filter(r => r.status === 'Missing').length,
      missing: count('Missing'), overdue: count('Overdue'), recordDue: count('Record due'), soon: count('Due soon'), progress: count('In progress') + count('Partial'), na: rows.filter(r => r.std === s && r.na).length,
      docs: docs.filter(d => d.standards.includes(s) && d.status !== 'Obsolete').length,
    };
  };
  const capasOf = (s: IsoStd) => capas.filter(c => String(c.standard || '').includes(`ISO ${s}`) && c.status !== 'Closed');
  const calOverdue = tools.filter(t => t.calibrationDue && t.calibrationDue < todayIso()).length;
  const calSoon = tools.filter(t => t.calibrationDue && t.calibrationDue >= todayIso() && days(todayIso(), t.calibrationDue) <= 30).length;

  // ── actions ──
  const openFile = (fileId: string) => window.open(withToken(`/api/iso/files/${fileId}/file`), '_blank', 'noopener,noreferrer');
  const openUpload = (pre?: Partial<typeof BLANK_DOC>) => {
    setDocFile(null); setReqSearch('');
    setDocForm({ ...BLANK_DOC, standards: std ? [std] : [], issueDate: todayIso(), owner: nameOnly(user?.name || ''), ...pre });
  };
  const uploadFor = (r: Row, area?: string) => openUpload({ title: area ? `${r.title} — ${area}` : r.title, docType: r.docType || 'Record', standards: [r.std], requirementIds: [r.id], reviewDate: r.freq ? addDays(todayIso(), r.freq) : '',
    areas: area ? [area] : r.perArea ? [] : [ALL_AREAS] });
  const saveDoc = async () => {
    if (!docForm) return;
    if (!docForm.title.trim()) return alert('Enter the document title.');
    if (!docForm.standards.length) return alert('Tick at least one ISO standard.');
    if (!docForm.areas.length) return alert('Select the M&U area(s) this document covers (or “All areas”).');
    setSaving(true);
    try {
      if (docForm.id) {
        const { id, ...body } = docForm;
        const d = await apiFetch(`/api/iso/documents/${id}`, { method: 'PUT', body: JSON.stringify(body) });
        setDocs(ds => ds.map(x => x.id === d.id ? d : x));
      } else {
        const fd = new FormData();
        Object.entries(docForm).forEach(([k, v]) => fd.append(k, Array.isArray(v) ? JSON.stringify(v) : String(v ?? '')));
        if (docFile) fd.append('file', docFile);
        const d = await apiFetch('/api/iso/documents', { method: 'POST', body: fd });
        setDocs(ds => [d, ...ds]);
      }
      setDocForm(null);
    } catch (e: any) { alert(e?.message || 'Could not save'); } finally { setSaving(false); }
  };
  const saveRevision = async () => {
    if (!revForm) return;
    if (!revForm.file) return alert('Attach the new revision file.');
    if (!revForm.revision.trim()) return alert('Enter the new revision no.');
    setSaving(true);
    try {
      const fd = new FormData();
      (['revision', 'issueDate', 'reviewDate', 'changeNote'] as const).forEach(k => fd.append(k, revForm[k]));
      fd.append('file', revForm.file);
      const d = await apiFetch(`/api/iso/documents/${revForm.doc.id}/revision`, { method: 'POST', body: fd });
      setDocs(ds => ds.map(x => x.id === d.id ? d : x)); setRevForm(null);
    } catch (e: any) { alert(e?.message || 'Could not upload the revision'); } finally { setSaving(false); }
  };
  const deleteDoc = async (d: Doc) => {
    if (!window.confirm(`Delete “${d.title}” and all its revisions? (To keep the history, set the status to Obsolete instead.)`)) return;
    try { await apiFetch(`/api/iso/documents/${d.id}`, { method: 'DELETE' }); setDocs(ds => ds.filter(x => x.id !== d.id)); } catch (e: any) { alert(e?.message); }
  };
  const toggleLink = async (d: Doc, reqId: string) => {
    const ids = d.requirementIds.includes(reqId) ? d.requirementIds.filter(x => x !== reqId) : [...d.requirementIds, reqId];
    const r = rows.find(x => x.id === reqId);
    const standards = r && !d.standards.includes(r.std) ? [...d.standards, r.std] : d.standards;
    try { const n = await apiFetch(`/api/iso/documents/${d.id}`, { method: 'PUT', body: JSON.stringify({ requirementIds: ids, standards }) }); setDocs(ds => ds.map(x => x.id === n.id ? n : x)); }
    catch (e: any) { alert(e?.message); }
  };
  const putReq = async (reqId: string, body: any) => {
    const s = await apiFetch(`/api/iso/requirements/${encodeURIComponent(reqId)}`, { method: 'PUT', body: JSON.stringify(body) });
    setSettings(ss => [...ss.filter(x => x.reqId !== s.reqId), s]);
  };
  const saveNa = async () => {
    if (!naFor) return;
    if (!naFor.justification.trim()) return alert('Give the justification — the auditor will ask for it.');
    try { await putReq(naFor.row.id, { notApplicable: true, justification: naFor.justification.trim() }); setNaFor(null); } catch (e: any) { alert(e?.message); }
  };
  const saveCert = async () => {
    if (!certForm) return;
    try { const c = await apiFetch(`/api/iso/certs/${certForm.standard}`, { method: 'PUT', body: JSON.stringify(certForm) }); setCerts(cs => [...cs.filter(x => x.standard !== c.standard), c]); setCertForm(null); }
    catch (e: any) { alert(e?.message); }
  };
  const saveNewReq = async () => {
    if (!newReq) return;
    if (!newReq.title.trim()) return alert('Enter the document / record name.');
    try { const s = await apiFetch('/api/iso/requirements', { method: 'POST', body: JSON.stringify({ ...newReq, frequencyDays: Number(newReq.frequencyDays) || 0 }) }); setSettings(ss => [...ss, s]); setNewReq(null); }
    catch (e: any) { alert(e?.message); }
  };
  const deleteReq = async (r: Row) => {
    if (!window.confirm(`Remove “${r.title}” from the checklist? (Linked documents are kept.)`)) return;
    try { await apiFetch(`/api/iso/requirements/${encodeURIComponent(r.id)}`, { method: 'DELETE' }); setSettings(ss => ss.filter(x => x.reqId !== r.id)); } catch (e: any) { alert(e?.message); }
  };

  const exportChecklist = (only?: IsoStd) => {
    const wb = XLSX.utils.book_new();
    for (const s of only ? [only] : STDS) {
      const data = rows.filter(r => r.std === s).map((r, i) => ({
        'Sl.': i + 1, Clause: r.clause, 'Required document / record': r.title, Type: r.kind, Status: r.status, Note: r.na ? `N/A — ${r.justification}` : r.note, 'Per area': r.areaStatus ? r.areaStatus.map(a => `${a.area}: ${a.status}`).join('; ') : '',
        'Evidence (doc no. / rev.)': r.docs.filter(d => d.status !== 'Obsolete').map(d => `${d.docNo || d.title} rev ${d.revision}${d.status !== 'Approved' ? ` (${d.status})` : ''}`).join('; '),
        'Issue date': r.docs.map(d => d.issueDate).filter(Boolean).sort().pop() || '', 'Review / valid until': r.docs.map(d => d.reviewDate).filter(Boolean).sort().pop() || '',
        Frequency: freqText(r.freq), Owner: r.owner, 'What the auditor looks for': r.hint,
      }));
      const ws = XLSX.utils.json_to_sheet(data);
      ws['!cols'] = [{ wch: 4 }, { wch: 10 }, { wch: 50 }, { wch: 18 }, { wch: 11 }, { wch: 34 }, { wch: 34 }, { wch: 11 }, { wch: 14 }, { wch: 13 }, { wch: 16 }, { wch: 80 }];
      XLSX.utils.book_append_sheet(wb, ws, ISO_STDS[s].code);
    }
    const reg = XLSX.utils.json_to_sheet(docs.map(d => ({
      'Doc no.': d.docNo, Title: d.title, Type: d.docType, 'M&U area': (d.areas?.length ? d.areas : [ALL_AREAS]).join(', '), Standards: d.standards.map(s => ISO_STDS[s].code).join(', '), Rev: d.revision, 'Issue date': d.issueDate,
      'Review / valid until': d.reviewDate, Owner: d.owner, Status: d.status, File: d.fileName, 'Previous revisions': d.history.length,
    })));
    XLSX.utils.book_append_sheet(wb, reg, 'Document register');
    XLSX.writeFile(wb, `ISO_audit_checklist_${only ? ISO_STDS[only].code.replace(' ', '_') + '_' : ''}${todayIso()}.xlsx`);
  };

  // ── styles ──
  const inp: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '8px 10px', fontSize: 13, border: '1px solid #CBD5E1', borderRadius: 8, background: '#fff', color: '#1E293B' };
  const lbl: React.CSSProperties = { fontSize: 11, fontWeight: 700, color: '#475569', marginBottom: 4, display: 'block' };
  const pill = (bg: string, bd: string, c: string): React.CSSProperties => ({ padding: '4px 9px', borderRadius: 6, border: `1px solid ${bd}`, background: bg, color: c, fontWeight: 700, fontSize: 11, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' });
  const iconBtn: React.CSSProperties = { padding: '4px 7px', borderRadius: 6, border: '1px solid #E2E8F0', background: '#fff', color: '#64748B', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 11 };
  const chip = (s: Status) => <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 8px', borderRadius: 12, fontSize: 11, fontWeight: 700, background: ST[s].bg, color: ST[s].c, whiteSpace: 'nowrap' }}>{ST[s].icon}{s}</span>;
  const modal = (onClose: () => void, width: number, body: React.ReactNode) => (
    <div className="modal-overlay" onClick={() => !saving && onClose()}>
      <div className="glass-card" onClick={e => e.stopPropagation()} style={{ width: `min(${width}px, 95vw)`, padding: 22, maxHeight: '92vh', overflowY: 'auto' }}>{body}</div>
    </div>
  );
  const head = (title: string, onClose: () => void, sub?: string) => (
    <div style={{ marginBottom: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center' }}><div style={{ fontSize: 16, fontWeight: 800, color: '#1E293B' }}>{title}</div>
        <button onClick={onClose} style={{ marginLeft: 'auto', border: 'none', background: 'none', cursor: 'pointer', color: '#64748B' }}><X size={18}/></button></div>
      {sub && <div style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>{sub}</div>}
    </div>
  );
  const foot = (onCancel: () => void, onSave: () => void, label: string) => (
    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
      <button className="btn-secondary" onClick={onCancel} disabled={saving} style={{ fontSize: 13 }}>Cancel</button>
      <button className="btn-primary" onClick={onSave} disabled={saving} style={{ fontSize: 13 }}>{saving ? 'Saving…' : label}</button>
    </div>
  );
  const bar = (pct: number, color: string, h = 8) => (
    <div style={{ height: h, background: '#F1F5F9', borderRadius: h, overflow: 'hidden' }}><div style={{ width: `${pct}%`, height: '100%', background: color, borderRadius: h, transition: 'width .4s' }}/></div>
  );
  const pctColor = (p: number) => p >= 90 ? '#16A34A' : p >= 70 ? '#65A30D' : p >= 40 ? '#D97706' : '#DC2626';
  const countdown = (date: string) => { if (!date) return null; const d = days(todayIso(), date); return d < 0 ? { t: `${-d} days ago`, c: '#DC2626' } : { t: d === 0 ? 'today' : `in ${d} days`, c: d <= 30 ? '#DC2626' : d <= 90 ? '#D97706' : '#475569' }; };

  if (loading) return <div className="glass-card" style={{ padding: 40, textAlign: 'center', color: '#64748B' }}>Loading ISO management system…</div>;
  if (error) return <div className="glass-card" style={{ padding: 40, textAlign: 'center', color: '#B91C1C' }}>{error} <button className="btn-secondary" onClick={load} style={{ marginLeft: 8 }}>Retry</button></div>;

  // ───────────────────────── page header (shared) ─────────────────────────
  const nav = (
    <div style={{ display: 'flex', gap: 4, background: '#F1F5F9', padding: 3, borderRadius: 10, flexWrap: 'wrap', alignSelf: 'flex-start' }}>
      {([['', 'IMS Dashboard', <LayoutDashboard key="d" size={14}/>], ...STDS.map(s => [s, `${ISO_STDS[s].code} · ${ISO_STDS[s].short}`, null])] as [string, string, React.ReactNode][]).map(([k, l, ic]) => {
        const active = (std || '') === k;
        const c = k ? ISO_STDS[k as IsoStd].color : '#1E293B';
        return <button key={k || 'dash'} onClick={() => navigate(k ? `/iso/${k}` : '/iso')} style={{ padding: '7px 14px', borderRadius: 8, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 6,
          background: active ? '#fff' : 'transparent', color: active ? c : '#64748B', boxShadow: active ? '0 1px 3px rgba(0,0,0,0.1)' : 'none' }}>{ic}{l}</button>;
      })}
    </div>
  );

  // ───────────────────────── DASHBOARD ─────────────────────────
  if (!std) {
    const t = todayIso();
    const attention = rows.filter(r => ['Missing', 'Overdue', 'Record due'].includes(r.status) && (r.status !== 'Missing' || r.kind.startsWith('Mandatory')))
      .sort((a, b) => ['Overdue', 'Missing', 'Record due'].indexOf(a.status) - ['Overdue', 'Missing', 'Record due'].indexOf(b.status));
    const upcoming = docs.filter(d => d.status !== 'Obsolete' && d.reviewDate && d.reviewDate >= t && days(t, d.reviewDate) <= 60).sort((a, b) => a.reviewDate.localeCompare(b.reviewDate));
    const all = STDS.map(scoreOf);
    const overall = Math.round(all.reduce((s, x) => s + x.ready, 0) / Math.max(1, all.reduce((s, x) => s + x.total, 0)) * 100);
    const audits = STDS.map(s => ({ s, c: certOf(s) })).filter(x => x.c.nextAuditDate).sort((a, b) => a.c.nextAuditDate.localeCompare(b.c.nextAuditDate));
    const nextAudit = audits.find(a => a.c.nextAuditDate >= t);
    const areaReqs = rows.filter(r => r.perArea);
    const shortTitle = (r: Row) => r.short || r.title.replace(/\s*\(.*?\)/g, '').replace(/ — .*/, '').split(/ & | \/ |, /).slice(0, 2).join(' & ').slice(0, 34);
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="glass-card" style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <div style={{ width: 44, height: 44, borderRadius: 12, background: 'linear-gradient(135deg,#2563EB,#16A34A 55%,#EA580C)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Award size={22}/></div>
          <div>
            <div style={{ fontSize: 17, fontWeight: 800, color: '#1E293B' }}>Integrated Management System — E&amp;I Department</div>
            <div style={{ fontSize: 12, color: '#64748B' }}>ISO 9001 · ISO 14001 · ISO 45001 — E&amp;I documents &amp; records for {EI_AREAS.join(', ')}</div>
          </div>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
            <button className="btn-secondary" onClick={() => exportChecklist()} style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}><Download size={14}/> Audit checklist (Excel)</button>
            {canEdit && <button className="btn-primary" onClick={() => openUpload()} style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}><Upload size={14}/> Upload document</button>}
          </div>
        </div>
        {nav}

        {/* Overall + next audit */}
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,2fr)', gap: 12 }}>
          <div className="glass-card" style={{ padding: 18, display: 'flex', alignItems: 'center', gap: 18 }}>
            <div style={{ position: 'relative', width: 110, height: 110, flexShrink: 0 }}>
              <svg viewBox="0 0 36 36" width={110} height={110}><circle cx="18" cy="18" r="15.9" fill="none" stroke="#F1F5F9" strokeWidth="3.4"/>
                <circle cx="18" cy="18" r="15.9" fill="none" stroke={pctColor(overall)} strokeWidth="3.4" strokeDasharray={`${overall} ${100 - overall}`} strokeDashoffset="25" strokeLinecap="round"/></svg>
              <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                <div style={{ fontSize: 26, fontWeight: 900, color: pctColor(overall) }}>{overall}%</div><div style={{ fontSize: 10, color: '#94A3B8', fontWeight: 700 }}>READY</div>
              </div>
            </div>
            <div>
              <div style={{ fontSize: 13, fontWeight: 800, color: '#1E293B' }}>Audit readiness — all three systems</div>
              <div style={{ fontSize: 12, color: '#64748B', marginTop: 4 }}>{all.reduce((s, x) => s + x.ready, 0)} of {all.reduce((s, x) => s + x.total, 0)} required documents &amp; records are approved and up to date.</div>
              <div style={{ fontSize: 12, color: '#B91C1C', marginTop: 4, fontWeight: 700 }}>{all.reduce((s, x) => s + x.mandMissing, 0)} mandatory items missing</div>
              <div style={{ fontSize: 12, color: '#475569', marginTop: 2 }}>{docs.filter(d => d.status !== 'Obsolete').length} controlled documents</div>
            </div>
          </div>
          <div className="glass-card" style={{ padding: 18 }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: '#1E293B', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}><CalendarClock size={15}/> Certification &amp; external audits</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 10 }}>
              {STDS.map(s => { const c = certOf(s); const na = countdown(c.nextAuditDate); const ex = countdown(c.expiryDate); return (
                <div key={s} style={{ border: `1px solid ${ISO_STDS[s].color}33`, background: ISO_STDS[s].bg, borderRadius: 10, padding: '10px 12px', cursor: 'pointer' }} onClick={() => navigate(`/iso/${s}`)}>
                  <div style={{ fontSize: 12, fontWeight: 800, color: ISO_STDS[s].color }}>{c.version || ISO_STDS[s].code}</div>
                  <div style={{ fontSize: 11, color: '#475569' }}>{c.certBody || 'Certification body not set'}{c.certNo ? ` · ${c.certNo}` : ''}</div>
                  <div style={{ fontSize: 11, marginTop: 6, color: '#334155' }}>{c.nextAuditType || 'Next audit'}: <b>{c.nextAuditDate ? fmtD(c.nextAuditDate) : 'not set'}</b>{na && <span style={{ color: na.c, fontWeight: 700 }}> ({na.t})</span>}</div>
                  <div style={{ fontSize: 11, color: '#334155' }}>Certificate valid until: <b>{c.expiryDate ? fmtD(c.expiryDate) : 'not set'}</b>{ex && <span style={{ color: ex.c, fontWeight: 700 }}> ({ex.t})</span>}</div>
                </div>); })}
            </div>
            {nextAudit && <div style={{ marginTop: 10, fontSize: 12, color: '#1E293B', fontWeight: 700 }}>Next: {ISO_STDS[nextAudit.s].code} {nextAudit.c.nextAuditType} {countdown(nextAudit.c.nextAuditDate)?.t} — readiness {scoreOf(nextAudit.s).pct}%</div>}
          </div>
        </div>

        {/* Per-standard cards */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12 }}>
          {STDS.map((s, i) => { const sc = all[i]; const m = ISO_STDS[s]; const open = capasOf(s); return (
            <div key={s} className="glass-card" onClick={() => navigate(`/iso/${s}`)} style={{ padding: 16, cursor: 'pointer', borderTop: `4px solid ${m.color}` }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ width: 38, height: 38, borderRadius: 10, background: m.bg, color: m.color, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{STD_ICON[s]}</div>
                <div><div style={{ fontSize: 15, fontWeight: 900, color: '#1E293B' }}>{m.code}</div><div style={{ fontSize: 11, color: '#64748B' }}>{m.name}</div></div>
                <div style={{ marginLeft: 'auto', fontSize: 24, fontWeight: 900, color: pctColor(sc.pct) }}>{sc.pct}%</div>
              </div>
              <div style={{ marginTop: 10 }}>{bar(sc.pct, pctColor(sc.pct))}</div>
              <div style={{ fontSize: 11, color: '#64748B', marginTop: 4 }}>Mandatory items ready: <b style={{ color: pctColor(sc.mandPct) }}>{sc.mandPct}%</b> · {sc.docs} documents</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6, marginTop: 10 }}>
                {([['Missing', sc.missing, '#DC2626'], ['Overdue', sc.overdue, '#B91C1C'], ['Record due', sc.recordDue, '#C2410C'], ['Open CAPA', open.length, '#7C3AED']] as [string, number, string][]).map(([l, n, c]) => (
                  <div key={l} style={{ textAlign: 'center', background: '#F8FAFC', borderRadius: 8, padding: '6px 2px' }}><div style={{ fontSize: 17, fontWeight: 900, color: n ? c : '#94A3B8' }}>{n}</div><div style={{ fontSize: 9, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>{l}</div></div>
                ))}
              </div>
            </div>); })}
        </div>

        {/* Clause heat map */}
        <div className="glass-card" style={{ padding: 16, overflowX: 'auto' }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: '#1E293B', marginBottom: 10 }}>Clause coverage — where the gaps are</div>
          <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 4, fontSize: 11, minWidth: 760 }}>
            <thead><tr><th></th>{[...Object.keys(CLAUSES), 'Legal'].map(c => <th key={c} style={{ fontWeight: 700, color: '#64748B', textAlign: 'center' }}>{c === 'Legal' ? 'Legal / plant' : `${c} · ${CLAUSES[c]}`}</th>)}</tr></thead>
            <tbody>{STDS.map(s => (
              <tr key={s}><td style={{ fontWeight: 800, color: ISO_STDS[s].color, whiteSpace: 'nowrap' }}>{ISO_STDS[s].code}</td>
                {[...Object.keys(CLAUSES), 'Legal'].map(c => {
                  const rs = rows.filter(r => r.std === s && !r.na && clauseGroup(r.clause) === c);
                  const p = rs.length ? Math.round(rs.filter(r => isReady(r.status)).length / rs.length * 100) : -1;
                  return <td key={c} onClick={() => navigate(`/iso/${s}`)} title={rs.map(r => `${r.status} — ${r.title}`).join('\n')} style={{ cursor: 'pointer', textAlign: 'center', borderRadius: 6, padding: '8px 4px', fontWeight: 800,
                    background: p < 0 ? '#F8FAFC' : p >= 90 ? '#DCFCE7' : p >= 60 ? '#FEF9C3' : p >= 30 ? '#FFEDD5' : '#FEE2E2', color: p < 0 ? '#CBD5E1' : pctColor(p) }}>{p < 0 ? '—' : `${p}%`}<div style={{ fontSize: 9, fontWeight: 600, color: '#94A3B8' }}>{rs.length ? `${rs.filter(r => isReady(r.status)).length}/${rs.length}` : ''}</div></td>;
                })}
              </tr>))}</tbody>
          </table>
        </div>

        {/* M&U area coverage */}
        <div className="glass-card" style={{ padding: 16, overflowX: 'auto' }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: '#1E293B', marginBottom: 4 }}>E&amp;I area coverage</div>
          <div style={{ fontSize: 11, color: '#94A3B8', marginBottom: 8 }}>Records needed for every area — green ready, amber due / in progress, red missing or overdue. Click a red cell to upload for that area.</div>
          <table style={{ borderCollapse: 'separate', borderSpacing: 3, fontSize: 11, minWidth: 900 }}>
            <thead><tr><th style={{ textAlign: 'left', color: '#64748B' }}>Area</th>{areaReqs.map(r => <th key={r.id} title={`${ISO_STDS[r.std].code} ${r.clause} — ${r.title}`} style={{ color: ISO_STDS[r.std].color, fontWeight: 700, maxWidth: 92, fontSize: 10, verticalAlign: 'bottom', lineHeight: 1.2 }}>{shortTitle(r)}<div style={{ color: '#94A3B8', fontWeight: 600 }}>{r.std} · {r.clause}</div></th>)}<th style={{ color: '#64748B' }}>Ready</th></tr></thead>
            <tbody>{EI_AREAS.map(a => { const cells = areaReqs.map(r => ({ r, st: r.na ? undefined : r.areaStatus?.find(x => x.area === a) })); const ok = cells.filter(c => c.st && isReady(c.st.status)).length; const n = cells.filter(c => c.st).length; return (
              <tr key={a}><td style={{ fontWeight: 800, color: '#334155', whiteSpace: 'nowrap', paddingRight: 8 }}>{a}</td>
                {cells.map(({ r, st }) => <td key={r.id} onClick={() => st && !isReady(st.status) && canEdit && uploadFor(r, a)} title={st ? `${st.status}${st.note ? ` — ${st.note}` : ''}` : 'N/A'}
                  style={{ textAlign: 'center', borderRadius: 5, padding: '6px 2px', cursor: st && !isReady(st.status) && canEdit ? 'pointer' : 'default', fontWeight: 800, fontSize: 12,
                    background: !st ? '#F8FAFC' : isReady(st.status) ? '#DCFCE7' : ['Missing', 'Overdue'].includes(st.status) ? '#FEE2E2' : '#FEF3C7',
                    color: !st ? '#CBD5E1' : isReady(st.status) ? '#15803D' : ['Missing', 'Overdue'].includes(st.status) ? '#DC2626' : '#B45309' }}>{!st ? '—' : isReady(st.status) ? '✓' : ['Missing', 'Overdue'].includes(st.status) ? '✕' : '!'}</td>)}
                <td style={{ fontWeight: 800, textAlign: 'center', color: pctColor(n ? ok / n * 100 : 0) }}>{n ? Math.round(ok / n * 100) : 0}%</td></tr>); })}</tbody>
          </table>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.5fr) minmax(0,1fr)', gap: 12 }}>
          {/* Needs attention */}
          <div className="glass-card" style={{ padding: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: '#1E293B', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}><AlertTriangle size={15} color="#DC2626"/> Needs attention before the audit <span style={{ color: '#94A3B8', fontWeight: 600 }}>({attention.length})</span></div>
            {attention.length === 0 ? <div style={{ fontSize: 12, color: '#16A34A', padding: 12 }}>Nothing overdue or missing in the mandatory items. 👍</div> : (
              <div style={{ maxHeight: 360, overflowY: 'auto' }}>
                {attention.slice(0, 60).map(r => (
                  <div key={r.id} onClick={() => navigate(`/iso/${r.std}`)} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 4px', borderBottom: '1px solid #F1F5F9', cursor: 'pointer', fontSize: 12 }}>
                    <span style={{ fontSize: 10, fontWeight: 800, color: ISO_STDS[r.std].color, minWidth: 62 }}>{ISO_STDS[r.std].code.replace('ISO ', '')} · {r.clause}</span>
                    <span style={{ flex: 1, color: '#1E293B' }}>{r.title}<div style={{ fontSize: 10, color: '#94A3B8' }}>{r.note}</div></span>{chip(r.status)}
                  </div>))}
              </div>)}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {/* Live evidence from other modules */}
            <div className="glass-card" style={{ padding: 16 }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: '#1E293B', marginBottom: 8 }}>Live evidence from other modules</div>
              {([
                ['Calibration overdue (Tools Master · 9001 7.1.5)', calOverdue, calSoon ? `${calSoon} due within 30 days` : 'none due soon', '/tools-master', calOverdue ? '#DC2626' : '#16A34A'],
                ['Open NCR / CAPA (Quality Module · 10.2)', capas.filter(c => c.status !== 'Closed').length, `${capas.filter(c => c.status !== 'Closed' && c.targetDate && String(c.targetDate).slice(0, 10) < t).length} past target date`, '/quality', capas.some(c => c.status !== 'Closed') ? '#D97706' : '#16A34A'],
                ['Documents past review date', docs.filter(d => d.status !== 'Obsolete' && d.reviewDate && d.reviewDate < t).length, 'revise or renew', '', '#DC2626'],
                ['Drafts / under review', docs.filter(d => d.status === 'Draft' || d.status === 'Under review').length, 'waiting for approval', '', '#2563EB'],
              ] as [string, number, string, string, string][]).map(([l, n, sub, path, c]) => (
                <div key={l} onClick={() => path && navigate(path)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 0', borderBottom: '1px solid #F1F5F9', cursor: path ? 'pointer' : 'default' }}>
                  <div style={{ fontSize: 20, fontWeight: 900, color: n ? c : '#94A3B8', minWidth: 34, textAlign: 'center' }}>{n}</div>
                  <div style={{ fontSize: 12, color: '#334155' }}>{l}<div style={{ fontSize: 10, color: '#94A3B8' }}>{sub}</div></div>
                </div>))}
            </div>
            {/* Upcoming reviews */}
            <div className="glass-card" style={{ padding: 16 }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: '#1E293B', marginBottom: 8 }}>Reviews &amp; renewals — next 60 days</div>
              {upcoming.length === 0 ? <div style={{ fontSize: 12, color: '#94A3B8' }}>Nothing due in the next 60 days.</div> : upcoming.slice(0, 12).map(d => (
                <div key={d.id} style={{ display: 'flex', gap: 8, fontSize: 12, padding: '5px 0', borderBottom: '1px solid #F8FAFC' }}>
                  <span style={{ color: days(t, d.reviewDate) <= 14 ? '#DC2626' : '#D97706', fontWeight: 700, minWidth: 80 }}>{fmtD(d.reviewDate)}</span>
                  <span style={{ flex: 1, color: '#334155' }}>{d.title}<span style={{ color: '#94A3B8' }}> · {d.standards.map(s => s).join('/')}</span></span>
                </div>))}
            </div>
          </div>
        </div>
        {renderModals()}
      </div>
    );
  }

  // ───────────────────────── STANDARD PAGE ─────────────────────────
  const m = ISO_STDS[std];
  const sc = scoreOf(std);
  const cert = certOf(std);
  const myRows = rows.filter(r => r.std === std);
  // With an area selected, per-area items show that area's status and documents
  const vs = (r: Row): { status: Status; note: string } => (area && r.areaStatus?.find(a => a.area === area)) || { status: r.status, note: r.note };
  const shownRows = myRows.filter(r => {
    const t = q.trim().toLowerCase();
    return (filter === 'all' || (filter === 'missing' && vs(r).status === 'Missing') || (filter === 'mandatory' && r.kind.startsWith('Mandatory')) || (filter === 'attention' && !isReady(vs(r).status) && r.status !== 'N/A'))
      && (!t || `${r.clause} ${r.title} ${r.hint} ${r.docs.map(d => `${d.docNo} ${d.title}`).join(' ')}`.toLowerCase().includes(t));
  });
  const myDocs = docs.filter(d => d.standards.includes(std) && (!area || coversArea(d, area))).filter(d => { const t = q.trim().toLowerCase(); return !t || `${d.docNo} ${d.title} ${d.docType} ${d.owner} ${d.fileName}`.toLowerCase().includes(t); })
    .sort((a, b) => (a.status === 'Obsolete' ? 1 : 0) - (b.status === 'Obsolete' ? 1 : 0) || (a.docNo || a.title).localeCompare(b.docNo || b.title, undefined, { numeric: true }));
  const groups = [...Object.keys(CLAUSES), 'Legal'].map(g => ({ g, rows: shownRows.filter(r => clauseGroup(r.clause) === g) })).filter(x => x.rows.length);
  const na = countdown(cert.nextAuditDate);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="glass-card" style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', borderTop: `4px solid ${m.color}` }}>
        <div style={{ width: 44, height: 44, borderRadius: 12, background: m.bg, color: m.color, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{STD_ICON[std]}</div>
        <div>
          <div style={{ fontSize: 17, fontWeight: 800, color: '#1E293B' }}>{cert.version || m.code} — {m.name}</div>
          <div style={{ fontSize: 12, color: '#64748B' }}>{cert.certBody ? `${cert.certBody}${cert.certNo ? ` · Cert. ${cert.certNo}` : ''} · valid until ${fmtD(cert.expiryDate)}` : 'Certificate details not entered yet'}{cert.mr ? ` · System owner: ${cert.mr}` : ''}</div>
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn-secondary" onClick={() => setCertForm({ ...cert })} disabled={!canEdit} style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}><Award size={14}/> Certificate &amp; audit</button>
          <button className="btn-secondary" onClick={() => exportChecklist(std)} style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}><Download size={14}/> Checklist (Excel)</button>
          {canEdit && <button className="btn-primary" onClick={() => openUpload()} style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 6, background: m.color, borderColor: m.color }}><Upload size={14}/> Upload document</button>}
        </div>
      </div>
      {nav}

      {/* Readiness strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
        <div className="glass-card" style={{ padding: '12px 16px', gridColumn: 'span 2' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}><div style={{ fontSize: 28, fontWeight: 900, color: pctColor(sc.pct) }}>{sc.pct}%</div><div style={{ fontSize: 12, fontWeight: 700, color: '#334155' }}>audit ready</div>
            <div style={{ marginLeft: 'auto', fontSize: 11, color: '#64748B' }}>{sc.ready}/{sc.total} items · mandatory {sc.mandPct}%</div></div>
          {bar(sc.pct, pctColor(sc.pct), 10)}
          <div style={{ fontSize: 11, color: '#64748B', marginTop: 6 }}>{cert.nextAuditDate ? <>{cert.nextAuditType}: <b>{fmtD(cert.nextAuditDate)}</b> {na && <span style={{ color: na.c, fontWeight: 700 }}>({na.t})</span>}</> : 'Next external audit date not set'}</div>
        </div>
        {([['Missing', sc.missing, '#DC2626', 'missing'], ['Overdue', sc.overdue, '#B91C1C', 'attention'], ['Record due', sc.recordDue, '#C2410C', 'attention'], ['In progress', sc.progress, '#2563EB', 'attention'], ['Open CAPA', capasOf(std).length, '#7C3AED', '']] as [string, number, string, string][]).map(([l, n, c, f]) => (
          <div key={l} className="glass-card" onClick={() => f ? (setTab('checklist'), setFilter(f as any)) : navigate('/quality')} style={{ padding: '12px 16px', borderTop: `3px solid ${c}`, cursor: 'pointer' }}>
            <div style={{ fontSize: 26, fontWeight: 900, color: n ? c : '#94A3B8' }}>{n}</div><div style={{ fontSize: 12, fontWeight: 700, color: '#334155' }}>{l}</div>
          </div>))}
      </div>

      {/* Tabs + filters */}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 3, background: '#F1F5F9', padding: 3, borderRadius: 9 }}>
          {([['checklist', `Audit checklist (${myRows.length})`], ['documents', `Documents (${docs.filter(d => d.standards.includes(std) && d.status !== 'Obsolete').length})`]] as const).map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} style={{ padding: '6px 14px', borderRadius: 7, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 700, background: tab === k ? '#fff' : 'transparent', color: tab === k ? '#1E293B' : '#64748B', boxShadow: tab === k ? '0 1px 3px rgba(0,0,0,0.1)' : 'none' }}>{l}</button>
          ))}
        </div>
        {tab === 'checklist' && <select value={filter} onChange={e => setFilter(e.target.value as any)} style={{ ...inp, width: 'auto', height: 34, padding: '0 8px', fontSize: 12 }}>
          <option value="all">All requirements</option><option value="attention">Needs attention</option><option value="missing">Missing only</option><option value="mandatory">Mandatory only</option>
        </select>}
        <select value={area} onChange={e => setArea(e.target.value)} style={{ ...inp, width: 'auto', height: 34, padding: '0 8px', fontSize: 12 }} title="M&U area">
          <option value="">All E&amp;I areas</option>{EI_AREAS.map(a => <option key={a}>{a}</option>)}
        </select>
        {tab === 'checklist' && canEdit && <button onClick={() => setNewReq({ standard: std, clause: '', title: '', kind: 'Plant specific', hint: '', frequencyDays: '0' })} style={pill('#fff', '#CBD5E1', '#334155')}><Plus size={12}/> Add requirement</button>}
        <div style={{ position: 'relative', marginLeft: 'auto', minWidth: 260 }}>
          <Search size={13} style={{ position: 'absolute', left: 10, top: 10, color: '#94A3B8' }}/>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder={tab === 'checklist' ? 'Search clause, requirement, document…' : 'Search doc no., title, owner…'} style={{ ...inp, height: 34, padding: '0 10px 0 28px' }}/>
        </div>
      </div>

      {tab === 'checklist' ? (
        <div className="glass-card" style={{ padding: 0, overflow: 'auto' }}>
          <table className="data-table" style={{ fontSize: 12, width: '100%', minWidth: 1050 }}>
            <thead><tr><th style={{ width: 24 }}></th><th style={{ width: 80 }}>Clause</th><th>Required document / record</th><th style={{ width: 130 }}>Type</th><th>Evidence</th><th style={{ width: 120 }}>Status</th><th style={{ width: 200 }}>Actions</th></tr></thead>
            <tbody>
              {groups.map(({ g, rows: rs }) => (
                <Fragment key={g}>
                  <tr><td colSpan={7} style={{ background: m.bg, color: m.color, fontWeight: 800, fontSize: 11, padding: '6px 12px', letterSpacing: 0.3 }}>{g === 'Legal' ? 'LEGAL & PLANT-SPECIFIC RECORDS' : `CLAUSE ${g} — ${CLAUSES[g].toUpperCase()}`} <span style={{ color: '#94A3B8', fontWeight: 600 }}>· {rs.filter(r => isReady(r.status)).length}/{rs.filter(r => !r.na).length} ready</span></td></tr>
                  {rs.map(r => { const open = openReq === r.id; const live = r.docs.filter(d => d.status !== 'Obsolete' && (!area || coversArea(d, area))); const v = vs(r); return (
                    <Fragment key={r.id}>
                      <tr style={{ background: v.status === 'Missing' && r.kind.startsWith('Mandatory') ? '#FFFBFB' : undefined }}>
                        <td><button onClick={() => setOpenReq(open ? null : r.id)} style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#94A3B8', padding: 0 }}>{open ? <ChevronDown size={14}/> : <ChevronRight size={14}/>}</button></td>
                        <td style={{ fontWeight: 700, color: '#475569', whiteSpace: 'nowrap' }}>{r.clause}</td>
                        <td><div style={{ fontWeight: 700, color: r.na ? '#94A3B8' : '#1E293B', textDecoration: r.na ? 'line-through' : 'none' }}>{r.title}</div>
                          <div style={{ fontSize: 10, color: '#94A3B8' }}>{[r.perArea ? 'needed for each M&U area' : '', r.freq ? `needed ${freqText(r.freq)}` : '', r.owner ? `owner: ${r.owner}` : '', r.custom ? 'added by plant' : ''].filter(Boolean).join(' · ')}</div></td>
                        <td><span style={{ fontSize: 10, fontWeight: 800, color: KIND_C[r.kind] || '#475569' }}>{r.kind}</span></td>
                        <td>
                          {r.na ? <span style={{ fontSize: 11, color: '#64748B', fontStyle: 'italic' }}>N/A — {r.justification}</span>
                          : live.length ? <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>{live.map(d => (
                            <button key={d.id} onClick={() => d.fileId ? openFile(d.fileId) : undefined} title={`${d.title} · rev ${d.revision} · ${d.status}${d.reviewDate ? ` · review ${fmtD(d.reviewDate)}` : ''}`} style={{ ...iconBtn, color: d.status === 'Approved' ? '#1D4ED8' : '#64748B', borderColor: d.status === 'Approved' ? '#BFDBFE' : '#E2E8F0', cursor: d.fileId ? 'pointer' : 'default' }}>
                              <FileText size={11}/>{d.docNo || d.title.slice(0, 22)} <span style={{ color: '#94A3B8' }}>r{d.revision}</span></button>))}</div>
                          : <span style={{ fontSize: 11, color: '#CBD5E1' }}>—</span>}
                          {!r.na && v.note && v.status !== 'OK' && v.status !== 'Missing' && v.status !== 'Partial' && <div style={{ fontSize: 10, color: ST[v.status].c, marginTop: 2 }}>{v.note}</div>}
                          {!r.na && !area && r.areaStatus && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3, marginTop: 4 }}>{r.areaStatus.map(a => (
                            <span key={a.area} onClick={() => canEdit && !isReady(a.status) && uploadFor(r, a.area)} title={`${a.area}: ${a.status}${a.note ? ` — ${a.note}` : ''}${canEdit && !isReady(a.status) ? ' (click to upload)' : ''}`}
                              style={{ fontSize: 9, fontWeight: 700, padding: '1px 6px', borderRadius: 8, background: ST[a.status].bg, color: ST[a.status].c, cursor: canEdit && !isReady(a.status) ? 'pointer' : 'default' }}>{a.area}</span>))}</div>}
                        </td>
                        <td>{chip(v.status)}</td>
                        <td><div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                          {canEdit && !r.na && <button onClick={() => uploadFor(r, area && r.perArea ? area : undefined)} style={pill(m.bg, `${m.color}55`, m.color)}><Upload size={11}/> Upload</button>}
                          {canEdit && !r.na && <button title="Link an existing document" onClick={() => setLinkFor(r)} style={iconBtn}><Link2 size={12}/></button>}
                          {canEdit && (r.na ? <button onClick={() => putReq(r.id, { notApplicable: false })} style={iconBtn}>Applicable</button>
                            : <button title="Mark not applicable (with justification)" onClick={() => setNaFor({ row: r, justification: r.justification })} style={iconBtn}>N/A</button>)}
                          {canEdit && r.custom && <button title="Remove from checklist" onClick={() => deleteReq(r)} style={{ ...iconBtn, color: '#DC2626', borderColor: '#FECACA' }}><Trash2 size={12}/></button>}
                        </div></td>
                      </tr>
                      {open && (
                        <tr><td></td><td colSpan={6} style={{ background: '#F8FAFC', padding: '8px 12px', fontSize: 12, color: '#475569' }}>
                          <b>What the auditor looks for:</b> {r.hint || '—'}
                          {canEdit && <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 6 }}>Owner:
                            <input defaultValue={r.owner} onBlur={e => e.target.value.trim() !== r.owner && putReq(r.id, { owner: e.target.value })} placeholder="responsible person" style={{ ...inp, width: 220, padding: '4px 8px', fontSize: 12 }}/></div>}
                          {r.docs.some(d => d.status === 'Obsolete') && <div style={{ marginTop: 4, fontSize: 11, color: '#94A3B8' }}>Obsolete: {r.docs.filter(d => d.status === 'Obsolete').map(d => `${d.docNo || d.title} rev ${d.revision}`).join(', ')}</div>}
                        </td></tr>)}
                    </Fragment>); })}
                </Fragment>))}
              {groups.length === 0 && <tr><td colSpan={7} style={{ padding: 30, textAlign: 'center', color: '#94A3B8' }}>Nothing matches the filter.</td></tr>}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="glass-card" style={{ padding: 0, overflow: 'auto' }}>
          <table className="data-table" style={{ fontSize: 12, width: '100%', minWidth: 1150 }}>
            <thead><tr><th>Doc no.</th><th>Title</th><th>Type</th><th>E&amp;I area</th><th>Standards</th><th style={{ textAlign: 'center' }}>Rev.</th><th>Issued</th><th>Review / valid until</th><th>Owner</th><th>Status</th><th>File</th><th>Actions</th></tr></thead>
            <tbody>
              {myDocs.map(d => { const late = d.reviewDate && d.reviewDate < todayIso() && d.status !== 'Obsolete'; const soon = d.reviewDate && !late && days(todayIso(), d.reviewDate) <= 30; return (
                <tr key={d.id} style={{ opacity: d.status === 'Obsolete' ? 0.55 : 1 }}>
                  <td style={{ fontFamily: 'monospace', fontWeight: 800, color: m.color, whiteSpace: 'nowrap' }}>{d.docNo || '—'}</td>
                  <td style={{ minWidth: 220 }}><div style={{ fontWeight: 700, color: '#1E293B' }}>{d.title}</div><div style={{ fontSize: 10, color: '#94A3B8' }}>{d.requirementIds.length} checklist item{d.requirementIds.length === 1 ? '' : 's'}{d.remarks ? ` · ${d.remarks}` : ''}</div></td>
                  <td>{d.docType}</td>
                  <td style={{ fontSize: 11, color: '#475569', maxWidth: 160 }}>{(d.areas?.length ? d.areas : [ALL_AREAS]).join(', ')}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{d.standards.map(s => <span key={s} style={{ fontSize: 10, fontWeight: 800, color: ISO_STDS[s].color, background: ISO_STDS[s].bg, borderRadius: 4, padding: '1px 5px', marginRight: 3 }}>{s}</span>)}</td>
                  <td style={{ textAlign: 'center', fontWeight: 700 }}>{d.revision}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{fmtD(d.issueDate)}</td>
                  <td style={{ whiteSpace: 'nowrap', color: late ? '#DC2626' : soon ? '#D97706' : '#475569', fontWeight: late || soon ? 700 : 400 }}>{d.reviewDate ? fmtD(d.reviewDate) : '—'}{late && <div style={{ fontSize: 10 }}>overdue</div>}</td>
                  <td>{d.owner || '—'}</td>
                  <td><span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 10, background: d.status === 'Approved' ? '#DCFCE7' : d.status === 'Obsolete' ? '#F1F5F9' : '#DBEAFE', color: d.status === 'Approved' ? '#15803D' : d.status === 'Obsolete' ? '#64748B' : '#1D4ED8' }}>{d.status}</span></td>
                  <td>{d.fileId ? <button onClick={() => openFile(d.fileId)} style={pill('#EFF6FF', '#BFDBFE', '#1D4ED8')} title={d.fileName}><Download size={11}/> {fmtSize(d.fileSize)}</button> : <span style={{ color: '#CBD5E1' }}>no file</span>}</td>
                  <td><div style={{ display: 'flex', gap: 4 }}>
                    {canEdit && d.status !== 'Obsolete' && <button title="Upload new revision" onClick={() => setRevForm({ doc: d, revision: String((parseInt(d.revision) || 0) + 1).padStart(2, '0'), issueDate: todayIso(), reviewDate: '', changeNote: '', file: null })} style={iconBtn}><RefreshCw size={12}/></button>}
                    {d.history.length > 0 && <button title="Revision history" onClick={() => setHistDoc(d)} style={iconBtn}><History size={12}/>{d.history.length}</button>}
                    {canEdit && <button title="Edit details" onClick={() => setDocForm({ id: d.id, docNo: d.docNo, title: d.title, docType: d.docType, standards: d.standards, requirementIds: d.requirementIds, areas: d.areas?.length ? d.areas : [ALL_AREAS], revision: d.revision, issueDate: d.issueDate, reviewDate: d.reviewDate, owner: d.owner, department: d.department, status: d.status, remarks: d.remarks })} style={iconBtn}><Edit2 size={12}/></button>}
                    {canEdit && <button title="Delete" onClick={() => deleteDoc(d)} style={{ ...iconBtn, color: '#DC2626', borderColor: '#FECACA' }}><Trash2 size={12}/></button>}
                  </div></td>
                </tr>); })}
              {myDocs.length === 0 && <tr><td colSpan={12} style={{ padding: 30, textAlign: 'center', color: '#94A3B8' }}>No documents yet — use “Upload” on a checklist item or “Upload document”.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {renderModals()}
    </div>
  );

  // ───────────────────────── modals ─────────────────────────
  function renderModals() {
    const reqChoices = docForm ? rows.filter(r => docForm.standards.includes(r.std) && (!reqSearch || `${r.clause} ${r.title}`.toLowerCase().includes(reqSearch.toLowerCase()))) : [];
    return <>
      {docForm && modal(() => setDocForm(null), 760, <>
        {head(docForm.id ? 'Edit document' : 'Upload document / record', () => setDocForm(null), 'One document can serve several standards and checklist items (e.g. one integrated policy or document-control procedure).')}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
          {!docForm.id && <label style={{ gridColumn: '1 / -1' }}><span style={lbl}>File (PDF, Word, Excel, image — max 10 MB)</span>
            <input type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.jpg,.jpeg,.png,.webp" onChange={e => { const f = e.target.files?.[0] || null; setDocFile(f); if (f && !docForm.title) setDocForm(x => x && { ...x, title: f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ') }); }} style={{ ...inp, padding: 6 }}/></label>}
          <label style={{ gridColumn: '1 / 3' }}><span style={lbl}>Title *</span><input style={inp} value={docForm.title} onChange={e => setDocForm(x => x && { ...x, title: e.target.value })}/></label>
          <label><span style={lbl}>Document no.</span><input style={inp} value={docForm.docNo} onChange={e => setDocForm(x => x && { ...x, docNo: e.target.value })} placeholder="e.g. GT-QP-07"/></label>
          <label><span style={lbl}>Type</span><select style={inp} value={docForm.docType} onChange={e => setDocForm(x => x && { ...x, docType: e.target.value })}>{DOC_TYPES.map(t => <option key={t}>{t}</option>)}</select></label>
          <label><span style={lbl}>Revision</span><input style={inp} value={docForm.revision} onChange={e => setDocForm(x => x && { ...x, revision: e.target.value })} disabled={!!docForm.id}/></label>
          <label><span style={lbl}>Status</span><select style={inp} value={docForm.status} onChange={e => setDocForm(x => x && { ...x, status: e.target.value })}>{['Draft', 'Under review', 'Approved', 'Obsolete'].map(t => <option key={t}>{t}</option>)}</select></label>
          <label><span style={lbl}>Issue date / date of record</span><input style={inp} type="date" value={docForm.issueDate} onChange={e => setDocForm(x => x && { ...x, issueDate: e.target.value })}/></label>
          <label><span style={lbl}>Next review / valid until</span><input style={inp} type="date" value={docForm.reviewDate} onChange={e => setDocForm(x => x && { ...x, reviewDate: e.target.value })}/>
            <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>{[['+1 yr', 365], ['+2 yrs', 730], ['+3 yrs', 1095]].map(([l, n]) => <button key={l} type="button" onClick={() => setDocForm(x => x && { ...x, reviewDate: addDays(x.issueDate || todayIso(), n as number) })} style={{ fontSize: 10, padding: '2px 6px', borderRadius: 5, border: '1px solid #E2E8F0', background: '#F8FAFC', cursor: 'pointer' }}>{l}</button>)}</div></label>
          <label><span style={lbl}>Owner</span><input style={inp} value={docForm.owner} onChange={e => setDocForm(x => x && { ...x, owner: e.target.value })}/></label>
          <label style={{ gridColumn: '1 / -1' }}><span style={lbl}>Remarks</span><input style={inp} value={docForm.remarks} onChange={e => setDocForm(x => x && { ...x, remarks: e.target.value })}/></label>
          <div style={{ gridColumn: '1 / -1' }}><span style={lbl}>ISO standards *</span>
            <div style={{ display: 'flex', gap: 14 }}>{STDS.map(s => <label key={s} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 13, fontWeight: 700, color: ISO_STDS[s].color }}>
              <input type="checkbox" checked={docForm.standards.includes(s)} onChange={e => setDocForm(x => x && { ...x, standards: e.target.checked ? [...x.standards, s] : x.standards.filter(y => y !== s), requirementIds: e.target.checked ? x.requirementIds : x.requirementIds.filter(id => rows.find(r => r.id === id)?.std !== s) })}/>{ISO_STDS[s].code} {ISO_STDS[s].short}</label>)}</div></div>
          <div style={{ gridColumn: '1 / -1' }}><span style={lbl}>E&amp;I area(s) *</span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{[ALL_AREAS, ...EI_AREAS].map(a => { const on = docForm.areas.includes(a); return (
              <button key={a} type="button" onClick={() => setDocForm(x => x && { ...x, areas: a === ALL_AREAS ? (on ? [] : [ALL_AREAS]) : on ? x.areas.filter(y => y !== a) : [...x.areas.filter(y => y !== ALL_AREAS), a] })}
                style={{ padding: '4px 10px', borderRadius: 14, fontSize: 12, fontWeight: 700, cursor: 'pointer', border: `1px solid ${on ? '#2563EB' : '#CBD5E1'}`, background: on ? '#EFF6FF' : '#fff', color: on ? '#1D4ED8' : '#64748B' }}>{a}</button>); })}</div></div>
          <div style={{ gridColumn: '1 / -1' }}><span style={lbl}>Evidence for checklist items ({docForm.requirementIds.length} selected)</span>
            <input style={{ ...inp, marginBottom: 6 }} value={reqSearch} onChange={e => setReqSearch(e.target.value)} placeholder="Search requirement…"/>
            <div style={{ maxHeight: 180, overflowY: 'auto', border: '1px solid #E2E8F0', borderRadius: 8, padding: 6 }}>
              {reqChoices.length === 0 ? <div style={{ fontSize: 12, color: '#94A3B8', padding: 6 }}>Tick a standard first.</div> : reqChoices.map(r => (
                <label key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, padding: '3px 4px', background: docForm.requirementIds.includes(r.id) ? '#EFF6FF' : undefined, borderRadius: 4 }}>
                  <input type="checkbox" checked={docForm.requirementIds.includes(r.id)} onChange={e => setDocForm(x => x && { ...x, requirementIds: e.target.checked ? [...x.requirementIds, r.id] : x.requirementIds.filter(y => y !== r.id) })}/>
                  <span style={{ fontSize: 10, fontWeight: 800, color: ISO_STDS[r.std].color, minWidth: 74 }}>{r.std} · {r.clause}</span>{r.title}</label>))}
            </div></div>
        </div>
        {foot(() => setDocForm(null), saveDoc, docForm.id ? 'Save' : 'Upload')}
      </>)}

      {revForm && modal(() => setRevForm(null), 520, <>
        {head(`New revision — ${revForm.doc.docNo || revForm.doc.title}`, () => setRevForm(null), `Current rev. ${revForm.doc.revision} is kept in the revision history (superseded).`)}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <label style={{ gridColumn: '1 / -1' }}><span style={lbl}>New file *</span><input type="file" onChange={e => setRevForm(r => r && { ...r, file: e.target.files?.[0] || null })} style={{ ...inp, padding: 6 }}/></label>
          <label><span style={lbl}>New revision no. *</span><input style={inp} value={revForm.revision} onChange={e => setRevForm(r => r && { ...r, revision: e.target.value })}/></label>
          <label><span style={lbl}>Issue date</span><input style={inp} type="date" value={revForm.issueDate} onChange={e => setRevForm(r => r && { ...r, issueDate: e.target.value })}/></label>
          <label><span style={lbl}>Next review / valid until</span><input style={inp} type="date" value={revForm.reviewDate} onChange={e => setRevForm(r => r && { ...r, reviewDate: e.target.value })}/></label>
          <label><span style={lbl}>What changed</span><input style={inp} value={revForm.changeNote} onChange={e => setRevForm(r => r && { ...r, changeNote: e.target.value })} placeholder="e.g. updated after management review"/></label>
        </div>
        {foot(() => setRevForm(null), saveRevision, 'Upload revision')}
      </>)}

      {histDoc && modal(() => setHistDoc(null), 560, <>
        {head(`Revision history — ${histDoc.docNo || histDoc.title}`, () => setHistDoc(null))}
        <div style={{ fontSize: 12 }}>
          <div style={{ padding: '6px 0', borderBottom: '1px solid #F1F5F9' }}><b>Rev. {histDoc.revision}</b> (current) · {fmtD(histDoc.issueDate)} {histDoc.fileId && <button onClick={() => openFile(histDoc.fileId)} style={{ ...iconBtn, marginLeft: 6 }}><Download size={11}/> open</button>}</div>
          {[...histDoc.history].reverse().map((h, i) => (
            <div key={i} style={{ padding: '6px 0', borderBottom: '1px solid #F1F5F9', color: '#475569' }}>Rev. {h.revision} · {fmtD(h.issueDate)} · {h.changeNote}
              {h.fileId && <button onClick={() => openFile(h.fileId)} style={{ ...iconBtn, marginLeft: 6 }}><Download size={11}/> open</button>}</div>))}
        </div>
      </>)}

      {linkFor && modal(() => setLinkFor(null), 620, <>
        {head('Link existing document', () => setLinkFor(null), `${ISO_STDS[linkFor.std].code} ${linkFor.clause} — ${linkFor.title}`)}
        <div style={{ maxHeight: 380, overflowY: 'auto' }}>
          {docs.filter(d => d.status !== 'Obsolete').length === 0 ? <div style={{ fontSize: 12, color: '#94A3B8' }}>No documents uploaded yet.</div> :
            docs.filter(d => d.status !== 'Obsolete').map(d => { const on = d.requirementIds.includes(linkFor.id); return (
              <label key={d.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 4px', fontSize: 12, borderBottom: '1px solid #F8FAFC', background: on ? '#EFF6FF' : undefined }}>
                <input type="checkbox" checked={on} onChange={() => toggleLink(d, linkFor.id)}/>
                <span style={{ fontFamily: 'monospace', fontWeight: 700, minWidth: 90 }}>{d.docNo || '—'}</span><span style={{ flex: 1 }}>{d.title}</span>
                <span style={{ fontSize: 10, color: '#94A3B8' }}>{d.standards.join('/')} · rev {d.revision}</span></label>); })}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}><button className="btn-primary" onClick={() => setLinkFor(null)} style={{ fontSize: 13 }}>Done</button></div>
      </>)}

      {naFor && modal(() => setNaFor(null), 480, <>
        {head('Not applicable', () => setNaFor(null), `${naFor.row.clause} — ${naFor.row.title}`)}
        <label><span style={lbl}>Justification * (shown to the auditor)</span><textarea rows={3} style={{ ...inp, fontFamily: 'inherit' }} value={naFor.justification} onChange={e => setNaFor(n => n && { ...n, justification: e.target.value })} placeholder="e.g. Product design is done by the parent company; the plant manufactures to customer specifications only."/></label>
        {foot(() => setNaFor(null), saveNa, 'Mark N/A')}
      </>)}

      {certForm && modal(() => setCertForm(null), 620, <>
        {head(`Certificate & audit — ${ISO_STDS[certForm.standard].code}`, () => setCertForm(null))}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          {([['version', 'Standard & version', 'e.g. ISO 9001:2015'], ['certBody', 'Certification body', 'e.g. TÜV, BV, DNV, SGS'], ['certNo', 'Certificate no.', ''], ['mr', 'System owner / MR', '']] as const).map(([k, l, ph]) =>
            <label key={k}><span style={lbl}>{l}</span><input style={inp} value={certForm[k]} placeholder={ph} onChange={e => setCertForm(c => c && { ...c, [k]: e.target.value })}/></label>)}
          <label><span style={lbl}>Certificate issue date</span><input style={inp} type="date" value={certForm.issueDate} onChange={e => setCertForm(c => c && { ...c, issueDate: e.target.value })}/></label>
          <label><span style={lbl}>Certificate valid until</span><input style={inp} type="date" value={certForm.expiryDate} onChange={e => setCertForm(c => c && { ...c, expiryDate: e.target.value })}/></label>
          <label><span style={lbl}>Next external audit</span><input style={inp} type="date" value={certForm.nextAuditDate} onChange={e => setCertForm(c => c && { ...c, nextAuditDate: e.target.value })}/></label>
          <label><span style={lbl}>Audit type</span><select style={inp} value={certForm.nextAuditType} onChange={e => setCertForm(c => c && { ...c, nextAuditType: e.target.value })}>{['Surveillance audit', 'Recertification audit', 'Initial certification (Stage 1)', 'Initial certification (Stage 2)', 'Special / follow-up audit'].map(t => <option key={t}>{t}</option>)}</select></label>
          <label style={{ gridColumn: '1 / -1' }}><span style={lbl}>Certified scope</span><textarea rows={2} style={{ ...inp, fontFamily: 'inherit' }} value={certForm.scope} onChange={e => setCertForm(c => c && { ...c, scope: e.target.value })} placeholder="e.g. Manufacture of patterned, tempered and AR-coated solar glass"/></label>
        </div>
        {foot(() => setCertForm(null), saveCert, 'Save')}
      </>)}

      {newReq && modal(() => setNewReq(null), 560, <>
        {head(`Add requirement — ${ISO_STDS[newReq.standard].code}`, () => setNewReq(null), 'Add any document or record your auditor, customer or authority expects that is not in the list.')}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 12 }}>
          <label><span style={lbl}>Clause</span><input style={inp} value={newReq.clause} onChange={e => setNewReq(n => n && { ...n, clause: e.target.value })} placeholder="e.g. 8.1 or Legal"/></label>
          <label><span style={lbl}>Document / record *</span><input style={inp} value={newReq.title} onChange={e => setNewReq(n => n && { ...n, title: e.target.value })}/></label>
          <label><span style={lbl}>Type</span><select style={inp} value={newReq.kind} onChange={e => setNewReq(n => n && { ...n, kind: e.target.value })}>{['Mandatory document', 'Mandatory record', 'Recommended', 'Plant specific'].map(k => <option key={k}>{k}</option>)}</select></label>
          <label><span style={lbl}>Needed again every</span><select style={inp} value={newReq.frequencyDays} onChange={e => setNewReq(n => n && { ...n, frequencyDays: e.target.value })}>{[['0', 'Not periodic'], ['31', 'Month'], ['92', 'Quarter'], ['183', '6 months'], ['365', 'Year']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label style={{ gridColumn: '1 / -1' }}><span style={lbl}>Notes (what the auditor looks for)</span><input style={inp} value={newReq.hint} onChange={e => setNewReq(n => n && { ...n, hint: e.target.value })}/></label>
        </div>
        {foot(() => setNewReq(null), saveNewReq, 'Add to checklist')}
      </>)}
    </>;
  }
}

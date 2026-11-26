import { useEffect, useMemo, useState, Fragment } from 'react';
import { Hammer, Boxes, Search, ChevronDown, ChevronRight, Edit2, Trash2, X, Undo2, CalendarPlus, MessageCircle, Printer, Download, AlertTriangle, PackageCheck, Copy, CheckCheck, UserCheck, ShieldAlert } from 'lucide-react';
import * as XLSX from 'xlsx';
import { apiFetch } from '../utils/api';
import { useAuth } from '../context/AuthContext';
import { useEmployees } from '../context/EmployeeContext';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { TOOL_STORE_PLACES as STORE_PLACES, SHIFTS, type Tool } from '../config/tools';

// Tools digital log: who has which tool, when it is due back, and the return inspection
// (received by, inspected by, condition, where it is kept now). Tools come from the Tools Master.

interface LoanHistory { action: string; by: string; at: string; comment: string; }
interface Loan {
  id: string; loanNo: string; toolId: string; toolCode: string; toolName: string; quantity: number; accessories: string; conditionOut: string;
  issuedByName: string; issuedByEmpId: string; issuedToType: string; issuedToName: string; issuedToEmpId: string; issuedToCompany: string; issuedToPhone: string;
  purpose: string; workLocation: string; issueDate: string; expectedReturn: string; handover?: 'Temporary' | 'Permanent'; shift?: string; damageReportNo?: string; replacesLoanNo?: string; clearanceNo?: string; status: 'Pending' | 'Rejected' | 'Issued' | 'Returned' | 'Lost' | 'Consumed'; consumedDate?: string; consumedRemarks?: string; consumedBy?: string; approvedBy?: string; approvedAt?: string; decisionComment?: string;
  returnDate: string; returnedByName: string; receivedByName: string; inspectedByName: string; quantityReturned: number; conditionIn: string;
  inspectionRemarks: string; storageLocation: string; recordedBy: string; recordedById: string; history: LoanHistory[]; createdAt: string;
}

const AREAS = ['Batch Plant', 'Furnace', 'Rolling Machine', 'Lehr', 'Cutting Line', 'Cullet Return', 'Solar Line', 'Green House', 'Utility', 'Diesel Engine', 'UPS', 'Electrical Panel', 'Raw Material', 'General', 'Power Plant', 'IT', 'Project', 'Outside plant'];
const TAKER_TYPES = ['Employee', 'Other department', 'Contractor', 'Other'];
const COND_IN = ['Good', 'Needs repair', 'Damaged', 'Missing parts', 'Lost'];
const COND_COLOR: Record<string, string> = { Good: '#15803D', 'Needs repair': '#B45309', Damaged: '#DC2626', 'Missing parts': '#C2410C', Lost: '#7F1D1D', 'Under repair': '#B45309', 'Out of service': '#64748B' };

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const todayIso = () => iso(new Date());
const addDays = (s: string, n: number) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return iso(d); };
const daysBetween = (a: string, b: string) => Math.round((new Date(b + 'T00:00:00').getTime() - new Date(a + 'T00:00:00').getTime()) / 86400000);
const fmtD = (s?: string) => { if (!s) return 'Nil'; const d = new Date(s.length === 10 ? s + 'T00:00:00' : s); return isNaN(d.getTime()) ? s : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' }); };
const fmtDT = (s?: string) => s ? new Date(s).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
const nameOnly = (s: string) => (s || '').replace(/\s*\(.*\)$/, '');
const nameKey = (s: string) => (s || '').toLowerCase().replace(/^\s*(mr|mrs|ms|miss|dr)\b\.?/, '').replace(/[^a-z]/g, '');
const BLANKV = /^(nil|n\/a|none|--|—|-|na)$/i;
const esc = (s: any) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as any)[c]);
const isPerm = (l: { handover?: string }) => l.handover === 'Permanent';
const isOverdue = (l: Loan) => l.status === 'Issued' && !isPerm(l) && !!l.expectedReturn && l.expectedReturn < todayIso();


const BLANK_ISSUE = { toolId: '', toolName: '', quantity: '1', accessories: '', conditionOut: 'Good', issuedByName: '', issuedByEmpId: '', issuedToType: 'Employee',
  issuedToName: '', issuedToEmpId: '', issuedToCompany: '', issuedToPhone: '', purpose: '', workLocation: '', issueDate: '', expectedReturn: '', handover: 'Temporary', shift: '' };
const BLANK_RETURN = { returnDate: '', returnedByName: '', receivedByName: '', inspectedByName: '', quantityReturned: '1', conditionIn: 'Good', inspectionRemarks: '', storageLocation: '' };

type Tab = 'pending' | 'out' | 'permanent' | 'overdue' | 'returned' | 'consumed' | 'all';

export default function ToolsLog() {
  const { user } = useAuth();
  const isManager = user?.role === 'manager' || user?.role === 'deputy_manager';
  const canWrite = !!user && user.role !== 'guest';
  const { employees } = useEmployees();
  const activeEmps = useMemo(() => employees.filter(e => e.status !== 'resigned' && e.status !== 'not_joined').sort((a, b) => a.name.localeCompare(b.name)), [employees]);
  const empById = (empId: string) => employees.find(e => e.empId === empId);
  const me = () => activeEmps.find(e => nameKey(e.name) === nameKey(user?.name || ''));
  const phoneOf = (e: any) => e ? ([e.uaePhone, e.companyPhone, e.indiaPhone].find((v: any) => v && !BLANKV.test(String(v).trim())) || '') : '';

  const [tools, setTools] = useState<Tool[]>([]);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('out');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [issue, setIssue] = useState<typeof BLANK_ISSUE | null>(null);
  const [issueEditId, setIssueEditId] = useState<string | null>(null);
  const [ret, setRet] = useState<{ loan: Loan; f: typeof BLANK_RETURN } | null>(null);
  const [ext, setExt] = useState<{ loan: Loan; date: string; comment: string } | null>(null);
  const [remind, setRemind] = useState<Loan | null>(null);
  const [rej, setRej] = useState<{ loan: Loan; comment: string } | null>(null);
  const [used, setUsed] = useState<{ loan: Loan; date: string; remarks: string } | null>(null);

  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const load = async () => {
    setLoading(true); setError('');
    try { const [t, l] = await Promise.all([apiFetch('/api/tools'), apiFetch('/api/tool-loans')]); setTools(t); setLoans(l); }
    catch (e: any) { setError(e?.message || 'Could not load the tools log'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);
  // Links from the Tools Master: ?issue=<toolId> opens Issue for that tool, ?q=<code> shows its history
  useEffect(() => {
    if (loading) return;
    const iss = params.get('issue'), qq = params.get('q');
    if (!iss && !qq) return;
    if (qq) { setQ(qq); setTab('all'); }
    if (iss && canWrite) openIssue(tools.some(t => t.id === iss) ? iss : '');
    setParams({}, { replace: true });
  }, [loading]);   // eslint-disable-line react-hooks/exhaustive-deps
  const reloadTools = async () => { try { setTools(await apiFetch('/api/tools')); } catch { /* keep */ } };

  const month = todayIso().slice(0, 7);
  const stats = useMemo(() => ({
    tools: tools.length, units: tools.reduce((t, x) => t + (Number(x.quantity) || 0), 0),
    out: loans.filter(l => l.status === 'Issued' && !isPerm(l)).length,          // returnable (temporary) only
    perm: loans.filter(l => l.status === 'Issued' && isPerm(l)).length,           // permanent shift custody
    permPeople: new Set(loans.filter(l => l.status === 'Issued' && isPerm(l)).map(l => l.issuedToEmpId || l.issuedToName)).size,
    pending: loans.filter(l => l.status === 'Pending').length,
    overdue: loans.filter(isOverdue).length,
    returnedMonth: loans.filter(l => l.status === 'Returned' && (l.returnDate || '').startsWith(month)).length,
    problem: loans.filter(l => l.status === 'Lost').length + tools.filter(t => t.condition !== 'Good').length,
  }), [tools, loans, month]);

  const shownLoans = useMemo(() => {
    const t = q.trim().toLowerCase();
    return loans.filter(l => (tab === 'all' || (tab === 'out' && l.status === 'Issued' && !isPerm(l)) || (tab === 'permanent' && l.status === 'Issued' && isPerm(l)) || (tab === 'overdue' && isOverdue(l)) || (tab === 'returned' && (l.status === 'Returned' || l.status === 'Lost')) || (tab === 'consumed' && l.status === 'Consumed') || (tab === 'pending' && l.status === 'Pending'))
      && (!t || `${l.loanNo} ${l.toolCode} ${l.toolName} ${l.issuedToName} ${l.issuedToCompany} ${l.issuedByName} ${l.purpose} ${l.workLocation} ${l.storageLocation} ${l.inspectedByName} ${l.receivedByName} ${l.consumedRemarks || ''}`.toLowerCase().includes(t)))
      .sort((a, b) => tab === 'permanent' ? (a.issuedToName || '').localeCompare(b.issuedToName || '') || (a.toolName || '').localeCompare(b.toolName || '') : tab === 'returned' ? (b.returnDate || '').localeCompare(a.returnDate || '') : tab === 'consumed' ? (b.consumedDate || '').localeCompare(a.consumedDate || '')
        : a.status !== b.status ? ((a.status === 'Pending' ? -2 : a.status === 'Issued' ? -1 : 0) - (b.status === 'Pending' ? -2 : b.status === 'Issued' ? -1 : 0))
        : a.status === 'Issued' ? (a.expectedReturn || '').localeCompare(b.expectedReturn || '') : (b.issueDate || '').localeCompare(a.issueDate || ''));
  }, [loans, tab, q]);
  const places = useMemo(() => [...new Set([...STORE_PLACES, ...tools.map(t => t.homeLocation).filter(Boolean)])], [tools]);
  const replaceLoan = (l: Loan) => setLoans(ls => ls.map(x => x.id === l.id ? l : x));

  // ── Issue ──
  const openIssue = (toolId = '') => {
    const m = me(); const d = todayIso();
    setIssueEditId(null);
    setIssue({ ...BLANK_ISSUE, toolId, issuedByName: m?.name || user?.name || '', issuedByEmpId: m?.empId || '', issueDate: d, expectedReturn: addDays(d, 1) });
  };
  const setI = (k: keyof typeof BLANK_ISSUE, v: string) => setIssue(f => f ? { ...f, [k]: v } : f);
  const selTool = issue?.toolId ? tools.find(t => t.id === issue.toolId) : undefined;
  const saveIssue = async () => {
    if (!issue) return;
    if (!issueEditId && !issue.toolId && !issue.toolName.trim()) return alert('Select the tool (or type its name if it is not in the register).');
    if (!issue.issuedToName.trim()) return alert('Enter who the tool is given to.');
    if (!issue.issuedByName.trim()) return alert('Select who is giving the tool.');
    if (issue.handover !== 'Permanent' && !issue.expectedReturn) return alert('Enter the expected return date.');
    if (issue.handover === 'Permanent' && issue.issuedToType !== 'Employee') return alert('Permanent custody is only for employees.');
    if (issue.issuedToType !== 'Employee' && !issue.issuedToPhone.trim() && !window.confirm('No phone number — reminders cannot be sent by WhatsApp. Continue?')) return;
    setSaving(true);
    try {
      const body = JSON.stringify({ ...issue, quantity: Number(issue.quantity) || 1 });
      if (issueEditId) replaceLoan(await apiFetch(`/api/tool-loans/${issueEditId}`, { method: 'PUT', body }));
      else { const l = await apiFetch('/api/tool-loans', { method: 'POST', body }); setLoans(ls => [l, ...ls]); setTab(l.status === 'Pending' ? 'pending' : isPerm(l) ? 'permanent' : 'out'); }
      await reloadTools(); setIssue(null); setIssueEditId(null);
    } catch (e: any) { alert(e?.message || 'Could not save'); }
    finally { setSaving(false); }
  };

  // ── Return & inspection ──
  const openReturn = (l: Loan) => {
    const m = me();
    setRet({ loan: l, f: { ...BLANK_RETURN, returnDate: todayIso(), returnedByName: l.issuedToName, receivedByName: m?.name || user?.name || '', inspectedByName: m?.name || user?.name || '',
      quantityReturned: String(l.quantity), storageLocation: tools.find(t => t.id === l.toolId)?.homeLocation || 'E&I Store' } });
  };
  const setR = (k: keyof typeof BLANK_RETURN, v: string) => setRet(r => r ? { ...r, f: { ...r.f, [k]: v } } : r);
  const saveReturn = async () => {
    if (!ret) return;
    const f = ret.f; const lost = f.conditionIn === 'Lost';
    if (!f.receivedByName) return alert('Select who received the tool.');
    if (!f.inspectedByName) return alert('Select who inspected the tool.');
    if (!lost && !f.storageLocation.trim()) return alert('Enter where the tool is kept now.');
    if (f.conditionIn !== 'Good' && !f.inspectionRemarks.trim()) return alert('Describe what was found at inspection.');
    setSaving(true);
    try {
      replaceLoan(await apiFetch(`/api/tool-loans/${ret.loan.id}/return`, { method: 'POST', body: JSON.stringify({ ...f, quantityReturned: Number(f.quantityReturned) }) }));
      await reloadTools(); setRet(null);
    } catch (e: any) { alert(e?.message || 'Could not record the return'); }
    finally { setSaving(false); }
  };
  const saveExtend = async () => {
    if (!ext) return;
    if (!ext.comment.trim()) return alert('Give a reason for the extension.');
    setSaving(true);
    try { replaceLoan(await apiFetch(`/api/tool-loans/${ext.loan.id}/extend`, { method: 'POST', body: JSON.stringify({ expectedReturn: ext.date, comment: ext.comment }) })); setExt(null); }
    catch (e: any) { alert(e?.message || 'Could not extend'); }
    finally { setSaving(false); }
  };
  const decideLoan = async (l: Loan, decision: 'Approved' | 'Rejected', comment = '') => {
    if (decision === 'Approved' && !window.confirm(`Approve ${l.loanNo}: ${l.toolName}${l.quantity > 1 ? ` × ${l.quantity}` : ''} to ${l.issuedToName}?`)) return false;
    setSaving(true);
    try { replaceLoan(await apiFetch(`/api/tool-loans/${l.id}/decision`, { method: 'POST', body: JSON.stringify({ decision, comment }) })); await reloadTools(); return true; }
    catch (e: any) { alert(e?.message || 'Could not save the decision'); return false; }
    finally { setSaving(false); }
  };
  const saveUsed = async () => {
    if (!used) return;
    if (!used.remarks.trim()) return alert('Enter where / how it was used.');
    setSaving(true);
    try { replaceLoan(await apiFetch(`/api/tool-loans/${used.loan.id}/consume`, { method: 'POST', body: JSON.stringify({ date: used.date, remarks: used.remarks.trim() }) })); await reloadTools(); setUsed(null); setTab('consumed'); }
    catch (e: any) { alert(e?.message || 'Could not save'); } finally { setSaving(false); }
  };
  const removeLoan = async (l: Loan, cancel = false) => {
    if (!window.confirm(cancel ? `Cancel request ${l.loanNo}?` : `Delete ${l.loanNo} permanently?`)) return;
    try { await apiFetch(`/api/tool-loans/${l.id}`, { method: 'DELETE' }); setLoans(ls => ls.filter(x => x.id !== l.id)); await reloadTools(); }
    catch (e: any) { alert(e?.message || 'Could not delete'); }
  };

  // ── Reminder / slip / export ──
  const reminderText = (l: Loan) => {
    const late = isOverdue(l) ? daysBetween(l.expectedReturn, todayIso()) : 0;
    return `Dear ${l.issuedToName},\nReminder from E&I: the tool "${l.toolName}"${l.toolCode ? ` (${l.toolCode})` : ''}${l.quantity > 1 ? ` × ${l.quantity}` : ''} was issued to you on ${fmtD(l.issueDate)} (ref ${l.loanNo})`
      + `${late > 0 ? ` and was due back on ${fmtD(l.expectedReturn)} — ${late} day${late > 1 ? 's' : ''} overdue` : ` and is due back on ${fmtD(l.expectedReturn)}`}.\nPlease return it to the E&I store${l.accessories ? ` with ${l.accessories}` : ''}.\nThank you,\n${nameOnly(user?.name || 'E&I Department')}`;
  };
  const waLink = (l: Loan) => { const d = (l.issuedToPhone || '').replace(/[^\d]/g, '').replace(/^00/, ''); return d.length >= 8 ? `https://wa.me/${d}?text=${encodeURIComponent(reminderText(l))}` : ''; };

  const printSlip = (l: Loan) => {
    const row = (k: string, v: any) => `<tr><th>${k}</th><td>${esc(v) || '&nbsp;'}</td></tr>`;
    const back = l.status !== 'Issued';
    const html = `<html><head><title>${esc(l.loanNo)}</title><style>
      body{font-family:Arial,sans-serif;font-size:11pt;margin:24px;color:#111} h2{margin:6px 0 2px} .sub{color:#555;font-size:10pt;margin-bottom:12px}
      table{width:100%;border-collapse:collapse;margin-bottom:12px} th,td{border:1px solid #999;padding:6px 8px;text-align:left;vertical-align:top} th{width:32%;background:#f1f5f9}
      .sig{display:flex;gap:16px;margin-top:36px} .sig div{flex:1;border-top:1px solid #333;padding-top:4px;font-size:10pt;text-align:center} .sec{font-weight:bold;margin:14px 0 6px;color:#1e3a8a}
    </style></head><body>
      <img src="${window.location.origin}/logo.svg" style="height:40px" onerror="this.style.display='none'"/>
      <h2>Tool Issue Slip — ${esc(l.loanNo)}</h2><div class="sub">E&amp;I Department · printed ${fmtDT(new Date().toISOString())}</div>
      <div class="sec">Tool</div><table>${row('Tool', `${l.toolCode ? l.toolCode + ' · ' : ''}${l.toolName}`)}${row('Quantity', l.quantity)}${row('Accessories', l.accessories)}${row('Condition when issued', l.conditionOut)}</table>
      <div class="sec">Issue</div><table>${row('Given to', `${l.issuedToName}${l.issuedToEmpId ? ` (${l.issuedToEmpId})` : ''}`)}${row('Type / company', [l.issuedToType, l.issuedToCompany].filter(Boolean).join(' · '))}${row('Phone', l.issuedToPhone)}
        ${row('Given by', l.issuedByName)}${row('Purpose', l.purpose)}${row('Work location', l.workLocation)}${row('Issue date', fmtD(l.issueDate))}${isPerm(l) ? row('Handover', `Permanent custody${l.shift ? ` — shift ${l.shift}` : ''} (keep until damaged / replaced / clearance)`) : row('Return by', fmtD(l.expectedReturn))}</table>
      <div class="sec">Return &amp; inspection</div><table>${row('Return date', back ? fmtD(l.returnDate) : '')}${row('Returned by', back ? l.returnedByName : '')}${row('Received by', back ? l.receivedByName : '')}
        ${row('Inspected by', back ? l.inspectedByName : '')}${row('Condition / qty returned', back ? `${l.conditionIn} · ${l.quantityReturned} of ${l.quantity}` : '')}${row('Remarks', back ? l.inspectionRemarks : '')}${row('Kept at', back ? l.storageLocation : '')}</table>
      <div class="sig"><div>Given by</div><div>Received by (taker)</div><div>Returned — received by</div><div>Inspected by</div></div>
      <script>window.onload=()=>setTimeout(()=>window.print(),300)</script></body></html>`;
    const w = window.open('', '_blank'); if (!w) return; w.document.write(html); w.document.close();
  };

  const exportXlsx = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(loans.map(l => ({
      'Ref': l.loanNo, 'Tool code': l.toolCode, 'Tool': l.toolName, 'Qty': l.quantity, 'Accessories': l.accessories, 'Given to': l.issuedToName, 'Type': l.issuedToType,
      'Company / dept': l.issuedToCompany, 'Phone': l.issuedToPhone, 'Given by': l.issuedByName, 'Purpose': l.purpose, 'Location': l.workLocation,
      'Issue date': l.issueDate, 'Handover': l.handover || 'Temporary', 'Shift': l.shift || '', 'Due back': isPerm(l) ? 'Permanent' : l.expectedReturn, 'Status': isOverdue(l) ? 'Overdue' : l.status, 'Days out': daysBetween(l.issueDate, l.status === 'Issued' ? todayIso() : (l.returnDate || todayIso())),
      'Return date': l.returnDate, 'Returned by': l.returnedByName, 'Received by': l.receivedByName, 'Inspected by': l.inspectedByName,
      'Qty returned': l.status === 'Issued' ? '' : l.quantityReturned, 'Condition': l.conditionIn, 'Inspection remarks': l.inspectionRemarks, 'Kept at': l.storageLocation, 'Used up on': l.consumedDate || '', 'Used remarks': l.consumedRemarks || '',
    }))), 'Issue log');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(loans.filter(l => l.status === 'Issued' && isPerm(l)).sort((a, b) => (a.issuedToName || '').localeCompare(b.issuedToName || '')).map(l => ({
      'Employee': l.issuedToName, 'Emp ID': l.issuedToEmpId, 'Shift': l.shift || '', 'Tool code': l.toolCode, 'Tool': l.toolName, 'Qty': l.quantity, 'Accessories': l.accessories,
      'Issued on': l.issueDate, 'Held (days)': daysBetween(l.issueDate, todayIso()), 'Given by': l.issuedByName, 'Ref': l.loanNo,
    }))), 'Permanent custody');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(tools.map(t => ({
      'Code': t.toolCode, 'Tool': t.name, 'Category': t.category, 'Make': t.make, 'Serial no.': t.serialNo, 'Qty': t.quantity, 'Unit': t.unit, 'Out now': t.issuedQty,
      'Available': t.available, 'With': (t.holders || []).join(', '), 'Kept at': t.homeLocation, 'Condition': t.condition, 'Calibration due': t.calibrationDue, 'Remarks': t.remarks,
    }))), 'Tool register');
    XLSX.writeFile(wb, `Tools_Log_${todayIso()}.xlsx`);
  };

  // ── styles ──
  const inp: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '8px 10px', fontSize: 13, border: '1px solid #CBD5E1', borderRadius: 8, background: '#fff', color: '#1E293B' };
  const lbl: React.CSSProperties = { fontSize: 11, fontWeight: 700, color: '#475569', marginBottom: 4, display: 'block' };
  const sec = (t: string, c: string) => <div style={{ gridColumn: '1 / -1', fontSize: 11, fontWeight: 800, color: c, borderBottom: `1px solid ${c}33`, paddingBottom: 3, marginTop: 4 }}>{t}</div>;
  const btn = (bg: string, bd: string, c: string): React.CSSProperties => ({ padding: '4px 9px', borderRadius: 6, border: `1px solid ${bd}`, background: bg, color: c, fontWeight: 700, fontSize: 11, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 });
  const iconBtn: React.CSSProperties = { padding: '4px 7px', borderRadius: 6, border: '1px solid #E2E8F0', background: '#fff', color: '#64748B', cursor: 'pointer', display: 'inline-flex', alignItems: 'center' };
  const empOptions = activeEmps.map(e => <option key={e.id} value={e.name}>{e.name} — {e.designation || 'Employee'} ({e.empId})</option>);
  const empSelect = (value: string, onChange: (v: string) => void) => (
    <select style={inp} value={value} onChange={e => onChange(e.target.value)}>
      <option value="">Select employee</option>
      {value && !activeEmps.some(e => e.name === value) && <option value={value}>{value}</option>}
      {empOptions}
    </select>
  );
  const modal = (onClose: () => void, width: number, children: React.ReactNode) => (
    <div className="modal-overlay" onClick={() => !saving && onClose()}>
      <div className="glass-card" onClick={e => e.stopPropagation()} style={{ width: `min(${width}px, 95vw)`, padding: 22, maxHeight: '92vh', overflowY: 'auto' }}>{children}</div>
    </div>
  );
  const modalHead = (title: string, onClose: () => void, sub?: string) => (
    <div style={{ marginBottom: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center' }}>
        <div style={{ fontSize: 16, fontWeight: 800, color: '#1E293B' }}>{title}</div>
        <button onClick={onClose} style={{ marginLeft: 'auto', border: 'none', background: 'none', cursor: 'pointer', color: '#64748B' }}><X size={18}/></button>
      </div>
      {sub && <div style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>{sub}</div>}
    </div>
  );
  const footer = (onCancel: () => void, onSave: () => void, label: string, color?: string) => (
    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
      <button className="btn-secondary" onClick={onCancel} disabled={saving} style={{ fontSize: 13 }}>Cancel</button>
      <button className="btn-primary" onClick={onSave} disabled={saving} style={{ fontSize: 13, ...(color ? { background: color, borderColor: color } : {}) }}>{saving ? 'Saving…' : label}</button>
    </div>
  );

  const dueCell = (l: Loan) => {
    if (l.status === 'Pending' || l.status === 'Rejected') return <div style={{ color: '#475569' }}>{fmtD(l.expectedReturn)}</div>;
    if (l.status === 'Consumed') return <div style={{ color: '#94A3B8' }}>not returnable</div>;
    if (isPerm(l) && l.status === 'Issued') return <>
      <div style={{ fontWeight: 700, color: '#7C3AED' }}>Permanent</div>
      <div style={{ fontSize: 10, color: '#64748B' }}>{l.shift ? `Shift ${l.shift} · ` : ''}held {daysBetween(l.issueDate, todayIso())}d</div>
    </>;
    if (isPerm(l)) return <div style={{ color: '#7C3AED' }}>Permanent{l.clearanceNo ? <div style={{ fontSize: 10, color: '#94A3B8' }}>clearance {l.clearanceNo}</div> : l.damageReportNo ? <div style={{ fontSize: 10, color: '#94A3B8' }}>damage slip {l.damageReportNo}</div> : null}</div>;
    if (l.status !== 'Issued') {
      const late = l.expectedReturn && l.returnDate ? daysBetween(l.expectedReturn, l.returnDate) : 0;
      return <><div style={{ color: '#475569' }}>{fmtD(l.expectedReturn)}</div>{late > 0 && <div style={{ fontSize: 10, color: '#B45309', fontWeight: 700 }}>returned {late}d late</div>}</>;
    }
    const d = daysBetween(todayIso(), l.expectedReturn);
    return <>
      <div style={{ fontWeight: 700, color: d < 0 ? '#DC2626' : d === 0 ? '#D97706' : '#334155' }}>{fmtD(l.expectedReturn)}</div>
      <div style={{ fontSize: 10, fontWeight: 700, color: d < 0 ? '#DC2626' : d === 0 ? '#D97706' : '#64748B' }}>{d < 0 ? `${-d} day${d < -1 ? 's' : ''} overdue` : d === 0 ? 'due today' : `in ${d} day${d > 1 ? 's' : ''}`}</div>
      <div style={{ fontSize: 10, color: '#94A3B8' }}>out {daysBetween(l.issueDate, todayIso())}d</div>
    </>;
  };
  const statusChip = (l: Loan) => {
    const s = l.status === 'Pending' ? { t: 'Waiting approval', bg: '#FEF3C7', c: '#B45309' } : l.status === 'Rejected' ? { t: 'Rejected', bg: '#F1F5F9', c: '#64748B' }
      : isOverdue(l) ? { t: 'Overdue', bg: '#FEE2E2', c: '#B91C1C' } : l.status === 'Issued' ? (isPerm(l) ? { t: 'In custody', bg: '#EDE9FE', c: '#6D28D9' } : { t: 'With taker', bg: '#DBEAFE', c: '#1D4ED8' }) : l.status === 'Lost' ? { t: 'Lost', bg: '#FEE2E2', c: '#7F1D1D' } : l.status === 'Consumed' ? { t: 'Used up', bg: '#EDE9FE', c: '#6D28D9' } : { t: 'Returned', bg: '#DCFCE7', c: '#15803D' };
    return <span style={{ display: 'inline-block', padding: '3px 9px', borderRadius: 12, fontSize: 11, fontWeight: 700, background: s.bg, color: s.c, whiteSpace: l.status === 'Pending' ? 'normal' : 'nowrap', lineHeight: 1.3 }}>{s.t}</span>;
  };

  const tabs: [Tab, string, number][] = [['pending', 'Waiting approval', stats.pending], ['out', 'Out now (returnable)', stats.out], ['permanent', 'Permanent custody', stats.perm], ['overdue', 'Overdue', stats.overdue], ['returned', 'Returned', loans.filter(l => l.status === 'Returned' || l.status === 'Lost').length], ['consumed', 'Consumed', loans.filter(l => l.status === 'Consumed').length], ['all', 'All records', loans.length]];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Header */}
      <div className="glass-card" style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ width: 42, height: 42, borderRadius: 12, background: '#FFF7ED', color: '#EA580C', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Hammer size={22}/></div>
        <div>
          <div style={{ fontSize: 17, fontWeight: 800, color: '#1E293B' }}>Tools Digital Log</div>
          <div style={{ fontSize: 12, color: '#64748B' }}>Who has which tool · due back · return inspection and where it is kept</div>
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn-secondary" onClick={exportXlsx} style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}><Download size={14}/> Excel</button>
          <button className="btn-secondary" onClick={() => navigate('/tools-master')} title="All department tools: add, edit, audit" style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}><Boxes size={14}/> Tools Master</button>
          <button className="btn-secondary" onClick={() => navigate('/tool-custody')} title="Tools each employee holds, damage slips, resignation clearance" style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}><UserCheck size={14}/> Tool Custody</button>
          {canWrite && <button className="btn-primary" onClick={() => openIssue()} style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}><Hammer size={14}/> {isManager ? 'Issue tool' : 'Request tool issue'}</button>}
        </div>
      </div>

      {/* Stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
        {([
          ['master', stats.tools, 'Tools in master list', `${stats.units} units`, '#4F46E5'],
          ['out', stats.out, 'Out now — returnable', 'must come back', '#2563EB'],
          ['permanent', stats.perm, 'Permanent custody', `with ${stats.permPeople} employee${stats.permPeople === 1 ? '' : 's'} · shift kit`, '#7C3AED'],
          ['overdue', stats.overdue, 'Overdue', 'not returned on time', '#DC2626'],
          ['returned', stats.returnedMonth, 'Returned this month', 'inspected & stored', '#16A34A'],
          ['master', stats.problem, 'Lost / under repair', 'needs attention', '#B45309'],
        ] as [Tab | 'master', number, string, string, string][]).map(([k, n, t, sub, c], i) => (
          <div key={i} className="glass-card" onClick={() => k === 'master' ? navigate('/tools-master') : setTab(k)} style={{ padding: '12px 16px', borderTop: `3px solid ${c}`, cursor: 'pointer' }}>
            <div style={{ fontSize: 26, fontWeight: 900, color: c, lineHeight: 1.1 }}>{n}</div>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#334155' }}>{t}</div>
            <div style={{ fontSize: 11, color: '#94A3B8' }}>{sub}</div>
          </div>
        ))}
      </div>

      {isManager && stats.pending > 0 && tab !== 'pending' && (
        <div onClick={() => setTab('pending')} style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8, padding: '9px 14px', borderRadius: 10, background: '#FFFBEB', border: '1px solid #FCD34D', color: '#92400E', fontSize: 13 }}>
          <Hammer size={15}/> <b>{stats.pending}</b> tool issue request{stats.pending > 1 ? 's' : ''} waiting for your approval — click to approve or reject
        </div>
      )}
      {stats.overdue > 0 && tab !== 'overdue' && (
        <div onClick={() => setTab('overdue')} style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8, padding: '9px 14px', borderRadius: 10, background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', fontSize: 13 }}>
          <AlertTriangle size={15}/> <b>{stats.overdue}</b> tool{stats.overdue > 1 ? 's are' : ' is'} overdue: {loans.filter(isOverdue).slice(0, 4).map(l => `${l.toolName} (${l.issuedToName})`).join(', ')}{stats.overdue > 4 ? '…' : ''} — click to view and send reminders
        </div>
      )}

      {/* Filters */}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 3, background: '#F1F5F9', padding: 3, borderRadius: 9, flexWrap: 'wrap' }}>
          {tabs.map(([k, label, n]) => (
            <button key={k} onClick={() => setTab(k)} style={{ padding: '6px 14px', borderRadius: 7, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 700,
              background: tab === k ? '#fff' : 'transparent', color: tab === k ? (k === 'overdue' && n ? '#DC2626' : '#1E293B') : '#64748B', boxShadow: tab === k ? '0 1px 3px rgba(0,0,0,0.1)' : 'none' }}>
              {label} <span style={{ color: k === 'overdue' && n ? '#DC2626' : '#94A3B8' }}>{n}</span>
            </button>
          ))}
        </div>
        <div style={{ position: 'relative', marginLeft: 'auto', minWidth: 260 }}>
          <Search size={13} style={{ position: 'absolute', left: 10, top: 10, color: '#94A3B8' }}/>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search tool, person, ref, location…" style={{ ...inp, height: 34, padding: '0 10px 0 28px' }}/>
        </div>
      </div>

      {tab === 'permanent' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 14px', borderRadius: 10, background: '#F5F3FF', border: '1px solid #DDD6FE', color: '#5B21B6', fontSize: 13, flexWrap: 'wrap' }}>
          <UserCheck size={15}/> Permanent shift kit — kept by the employee until damaged / replaced or they leave. No return date. Sorted by employee.
          <button onClick={() => navigate('/tool-custody')} style={{ marginLeft: 'auto', border: 'none', background: 'none', color: '#6D28D9', fontWeight: 700, cursor: 'pointer', fontSize: 12 }}>Employee-wise view in Tool Custody ›</button>
        </div>
      )}
      {/* Tables */}
      <div className="glass-card" style={{ padding: 0, overflow: 'auto' }}>
        {loading ? <div style={{ padding: 32, textAlign: 'center', color: '#64748B' }}>Loading…</div>
        : error ? <div style={{ padding: 32, textAlign: 'center', color: '#B91C1C' }}>{error}</div>
        : (
          <table className="data-table" style={{ fontSize: 12, minWidth: 1200, width: '100%', tableLayout: 'fixed' }}>
            <colgroup>
              <col style={{ width: '2%' }}/><col style={{ width: '9%' }}/><col style={{ width: '14%' }}/><col style={{ width: '12%' }}/><col style={{ width: '14%' }}/>
              <col style={{ width: '8%' }}/><col style={{ width: '8%' }}/><col style={{ width: '14%' }}/><col style={{ width: '19%' }}/>
            </colgroup>
            <thead><tr>
              <th></th><th>Ref / Issued</th><th>Tool</th><th>Given to</th><th>Given by · Purpose</th><th>Due back</th><th>Status</th><th>Return &amp; inspection</th><th>Actions</th>
            </tr></thead>
            <tbody>
              {shownLoans.map(l => {
                const isOpen = open === l.id; const over = isOverdue(l);
                const mine = !!user && (l.recordedBy || '').includes(`(${user.email})`);
                const canEdit = isManager || mine;
                return (
                  <Fragment key={l.id}>
                    <tr style={{ background: over ? '#FEF2F2' : isOpen ? '#F8FAFC' : undefined }}>
                      <td><button onClick={() => setOpen(isOpen ? null : l.id)} title="History" style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#94A3B8', padding: 0 }}>{isOpen ? <ChevronDown size={14}/> : <ChevronRight size={14}/>}</button></td>
                      <td><div style={{ fontWeight: 800, color: '#EA580C', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>{l.loanNo}</div><div style={{ fontSize: 11, color: '#94A3B8' }}>{fmtD(l.issueDate)}</div></td>
                      <td style={{ wordBreak: 'break-word' }}>
                        <div style={{ fontWeight: 700, color: '#1E293B' }}>{l.toolName}{l.quantity > 1 && <span style={{ color: '#64748B' }}> × {l.quantity}</span>}</div>
                        <div style={{ fontSize: 11, color: '#64748B' }}>{[l.toolCode || 'not in Tools Master', l.accessories && `with ${l.accessories}`].filter(Boolean).join(' · ')}</div>
                      </td>
                      <td style={{ wordBreak: 'break-word' }}>
                        <div style={{ fontWeight: 700, color: '#1E293B' }}>{l.issuedToName}</div>
                        <div style={{ fontSize: 11, color: '#64748B' }}>{l.issuedToType === 'Employee' ? [l.issuedToEmpId, empById(l.issuedToEmpId)?.designation].filter(Boolean).join(' · ') : [l.issuedToType, l.issuedToCompany].filter(Boolean).join(' · ')}</div>
                        {l.issuedToPhone && <div style={{ fontSize: 11, color: '#94A3B8' }}>{l.issuedToPhone}</div>}
                      </td>
                      <td style={{ wordBreak: 'break-word' }}>
                        <div style={{ color: '#334155' }}>{l.issuedByName}</div>
                        {(l.purpose || l.workLocation) && <div style={{ fontSize: 11, color: '#94A3B8', fontStyle: 'italic' }}>{[l.purpose, l.workLocation].filter(Boolean).join(' · ')}</div>}
                      </td>
                      <td>{dueCell(l)}</td>
                      <td>{statusChip(l)}</td>
                      <td style={{ wordBreak: 'break-word' }}>
                        {l.status === 'Pending' ? <span style={{ color: '#B45309' }}>Waiting for Manager / Deputy approval</span>
                        : l.status === 'Rejected' ? <div><div style={{ color: '#64748B' }}>Rejected by {nameOnly(l.approvedBy || '')}</div>{l.decisionComment && <div style={{ fontSize: 11, color: '#94A3B8', fontStyle: 'italic' }}>“{l.decisionComment}”</div>}</div>
                        : l.status === 'Consumed' ? <div><div style={{ color: '#6D28D9', fontWeight: 700 }}>Used up · {fmtD(l.consumedDate)}</div>{l.consumedRemarks && <div style={{ fontSize: 11, color: '#475569' }}>“{l.consumedRemarks}”</div>}<div style={{ fontSize: 10, color: '#94A3B8' }}>by {nameOnly(l.consumedBy || '')} · removed from stock</div></div>
                        : l.status === 'Issued' ? <span style={{ color: '#94A3B8' }}>Not returned yet{l.approvedBy && nameKey(nameOnly(l.approvedBy)) !== nameKey(nameOnly(l.recordedBy)) ? <div style={{ fontSize: 10 }}>approved by {nameOnly(l.approvedBy)}</div> : null}</span> : <>
                          <div><span style={{ fontWeight: 700, color: COND_COLOR[l.conditionIn] || '#334155' }}>{l.conditionIn}</span>{l.quantityReturned < l.quantity && <span style={{ color: '#DC2626', fontWeight: 700 }}> · {l.quantity - l.quantityReturned} missing</span>} <span style={{ color: '#94A3B8' }}>· {fmtD(l.returnDate)}</span></div>
                          <div style={{ fontSize: 11, color: '#475569' }}>Received: {l.receivedByName} · Inspected: {l.inspectedByName}</div>
                          {l.storageLocation && <div style={{ fontSize: 11, color: '#475569' }}>Kept at: <b>{l.storageLocation}</b></div>}
                          {l.inspectionRemarks && <div style={{ fontSize: 11, color: '#94A3B8', fontStyle: 'italic' }}>“{l.inspectionRemarks}”</div>}
                        </>}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                          {l.status === 'Issued' && canWrite && <>
                            <button onClick={() => openReturn(l)} style={btn('#F0FDF4', '#86EFAC', '#15803D')}><Undo2 size={11}/> Return</button>
                            <button title="Raise a damage / replacement slip (needs Manager / Deputy approval)" onClick={() => navigate(`/tool-custody?damage=${l.id}`)} style={btn('#FEF2F2', '#FCA5A5', '#B91C1C')}><ShieldAlert size={11}/> Damaged</button>
                            {!isPerm(l) && <button title="One-time use — used up, will not come back" onClick={() => setUsed({ loan: l, date: todayIso(), remarks: '' })} style={btn('#F5F3FF', '#C4B5FD', '#6D28D9')}><CheckCheck size={11}/> Used</button>}
                            {!isPerm(l) && <><button title="Extend the return date" onClick={() => setExt({ loan: l, date: addDays(l.expectedReturn > todayIso() ? l.expectedReturn : todayIso(), 1), comment: '' })} style={btn('#FFFBEB', '#FCD34D', '#B45309')}><CalendarPlus size={11}/> Extend</button>
                            <button title="Send a reminder" onClick={() => setRemind(l)} style={btn(over ? '#FEF2F2' : '#fff', over ? '#FCA5A5' : '#E2E8F0', over ? '#B91C1C' : '#475569')}><MessageCircle size={11}/> Remind</button></>}
                          </>}
                          {l.status === 'Pending' && isManager && <>
                            <button onClick={() => decideLoan(l, 'Approved')} style={btn('#F0FDF4', '#86EFAC', '#15803D')}>✓ Approve</button>
                            <button onClick={() => setRej({ loan: l, comment: '' })} style={btn('#FEF2F2', '#FCA5A5', '#B91C1C')}>✕ Reject</button>
                          </>}
                          {l.status === 'Pending' && !isManager && mine && <button title="Cancel my request" onClick={() => removeLoan(l, true)} style={btn('#fff', '#E2E8F0', '#64748B')}>Cancel</button>}
                          {l.status !== 'Pending' && l.status !== 'Rejected' && <button title="Print slip (for signatures)" onClick={() => printSlip(l)} style={iconBtn}><Printer size={12}/></button>}
                          {(l.status === 'Issued' || l.status === 'Pending') && canWrite && canEdit && <button title="Edit" onClick={() => { setIssueEditId(l.id); setIssue({ toolId: l.toolId, toolName: l.toolName, quantity: String(l.quantity), accessories: l.accessories, conditionOut: l.conditionOut, issuedByName: l.issuedByName, issuedByEmpId: l.issuedByEmpId, issuedToType: l.issuedToType, issuedToName: l.issuedToName, issuedToEmpId: l.issuedToEmpId, issuedToCompany: l.issuedToCompany, issuedToPhone: l.issuedToPhone, purpose: l.purpose, workLocation: l.workLocation, issueDate: l.issueDate, expectedReturn: l.expectedReturn, handover: l.handover || 'Temporary', shift: l.shift || '' }); }} style={iconBtn}><Edit2 size={12}/></button>}
                          {isManager && <button title="Delete" onClick={() => removeLoan(l)} style={{ ...iconBtn, color: '#DC2626', borderColor: '#FECACA' }}><Trash2 size={12}/></button>}
                        </div>
                      </td>
                    </tr>
                    {isOpen && (
                      <tr><td></td><td colSpan={8} style={{ background: '#F8FAFC', padding: '8px 12px' }}>
                        <div style={{ fontSize: 11, fontWeight: 800, color: '#475569', marginBottom: 4 }}>History {l.conditionOut && <span style={{ fontWeight: 500, color: '#94A3B8' }}>· condition when issued: {l.conditionOut} · recorded by {nameOnly(l.recordedBy)}</span>}</div>
                        {(l.history || []).slice().reverse().map((h, i) => (
                          <div key={i} style={{ fontSize: 12, color: '#334155', padding: '2px 0' }}>
                            <span style={{ color: '#94A3B8', display: 'inline-block', minWidth: 130 }}>{fmtDT(h.at)}</span><b>{h.action}</b> by {nameOnly(h.by)}{h.comment ? ` — ${h.comment}` : ''}
                          </div>
                        ))}
                      </td></tr>
                    )}
                  </Fragment>
                );
              })}
              {shownLoans.length === 0 && <tr><td colSpan={9} style={{ padding: 32, textAlign: 'center', color: '#94A3B8' }}>{tab === 'overdue' ? 'No overdue tools. 👍' : tab === 'out' ? 'No returnable tools are out right now.' : tab === 'permanent' ? 'No tools in permanent custody.' : 'No records here.'}</td></tr>}
            </tbody>
          </table>
        )}
      </div>

      {/* Issue tool */}
      {issue && modal(() => setIssue(null), 680, <>
        {modalHead(issueEditId ? 'Edit issue record' : 'Issue tool', () => setIssue(null), issue.handover === 'Permanent' ? 'Permanent shift custody — the employee keeps the tool until it is damaged / replaced or they leave (clearance).' : 'Record every tool handed over — the person, the purpose and when it must come back.')}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          {sec('Tool', '#EA580C')}
          {issueEditId ? (
            <div style={{ gridColumn: '1 / -1', fontWeight: 700, color: '#1E293B', fontSize: 13 }}>{issue.toolName}</div>
          ) : <>
            <label style={{ gridColumn: '1 / -1' }}><span style={lbl}>Tool *</span>
              <select style={inp} value={issue.toolId} onChange={e => setIssue(f => f && { ...f, toolId: e.target.value, toolName: '', quantity: '1' })}>
                <option value="">— Tool not in the Tools Master (type below) —</option>
                {tools.map(t => <option key={t.id} value={t.id} disabled={t.condition !== 'Good' || t.available <= 0}>
                  {t.toolCode} · {t.name}{t.make ? ` (${t.make})` : ''} — {t.condition !== 'Good' ? t.condition : t.available > 0 ? `${t.available} available` : `out with ${(t.holders || []).join(', ')}`}
                </option>)}
              </select></label>
            {!issue.toolId && <label style={{ gridColumn: '1 / -1' }}><span style={lbl}>Tool name *</span><input style={inp} value={issue.toolName} onChange={e => setI('toolName', e.target.value)} placeholder="e.g. Hilti drill machine (tip: add it to the Tools Master)"/></label>}
          </>}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <label><span style={lbl}>Quantity{selTool ? ` (max ${selTool.available})` : ''}</span><input style={inp} type="number" min={1} max={selTool?.available} value={issue.quantity} onChange={e => setI('quantity', e.target.value)}/></label>
            <label><span style={lbl}>Condition</span><select style={inp} value={issue.conditionOut} onChange={e => setI('conditionOut', e.target.value)}>{['Good', 'Minor wear', 'Needs attention'].map(c => <option key={c}>{c}</option>)}</select></label>
          </div>
          <label><span style={lbl}>Accessories given with it</span><input style={inp} value={issue.accessories} onChange={e => setI('accessories', e.target.value)} placeholder="e.g. case, charger, 2 batteries, test leads"/></label>

          {sec('Given to', '#2563EB')}
          <label><span style={lbl}>Type</span>
            <select style={inp} value={issue.issuedToType} onChange={e => setIssue(f => f && { ...f, issuedToType: e.target.value, issuedToName: '', issuedToEmpId: '', issuedToPhone: '', issuedToCompany: '', ...(e.target.value !== 'Employee' && f.handover === 'Permanent' ? { handover: 'Temporary', shift: '', expectedReturn: addDays(f.issueDate || todayIso(), 1) } : {}) })}>{TAKER_TYPES.map(t => <option key={t}>{t}</option>)}</select></label>
          {issue.issuedToType === 'Employee' ? (
            <label><span style={lbl}>Employee *</span>
              <select style={inp} value={issue.issuedToEmpId || (issue.issuedToName ? `name:${issue.issuedToName}` : '')} onChange={e => { const emp = empById(e.target.value); setIssue(f => f && { ...f, issuedToEmpId: emp?.empId || '', issuedToName: emp?.name || '', issuedToPhone: phoneOf(emp), issuedToCompany: emp?.department || '' }); }}>
                <option value="">Select employee</option>
                {issue.issuedToName && !issue.issuedToEmpId && <option value={`name:${issue.issuedToName}`}>{issue.issuedToName}</option>}
                {activeEmps.map(e => <option key={e.id} value={e.empId}>{e.name} — {e.designation || 'Employee'} ({e.empId})</option>)}
              </select></label>
          ) : (
            <label><span style={lbl}>Person name *</span><input style={inp} value={issue.issuedToName} onChange={e => setI('issuedToName', e.target.value)} placeholder="Full name"/></label>
          )}
          {issue.issuedToType !== 'Employee' && <label><span style={lbl}>{issue.issuedToType === 'Contractor' ? 'Contractor company' : 'Department / company'}</span><input style={inp} value={issue.issuedToCompany} onChange={e => setI('issuedToCompany', e.target.value)} placeholder={issue.issuedToType === 'Contractor' ? 'e.g. ABC Electromechanical' : 'e.g. Mechanical / Production'}/></label>}
          <label><span style={lbl}>Mobile (for WhatsApp reminder)</span><input style={inp} value={issue.issuedToPhone} onChange={e => setI('issuedToPhone', e.target.value)} placeholder="+971 5x xxx xxxx"/></label>

          {sec('Handover', '#16A34A')}
          <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 8 }}>
            {([['Temporary', 'Temporary — for a job', 'comes back by a return date'], ['Permanent', 'Permanent — shift custody', 'kept by the employee until damaged / replaced / clearance']] as const).map(([k, t, sub]) => {
              const on = (issue.handover || 'Temporary') === k; const dis = k === 'Permanent' && issue.issuedToType !== 'Employee';
              return <button key={k} type="button" disabled={dis} title={dis ? 'Only for employees' : ''} onClick={() => setIssue(f => f && { ...f, handover: k, shift: k === 'Permanent' ? (f.shift || 'General') : '', expectedReturn: k === 'Permanent' ? '' : (f.expectedReturn || addDays(f.issueDate || todayIso(), 1)) })}
                style={{ flex: 1, textAlign: 'left', padding: '8px 12px', borderRadius: 9, cursor: dis ? 'not-allowed' : 'pointer', opacity: dis ? 0.5 : 1, border: `1.5px solid ${on ? (k === 'Permanent' ? '#7C3AED' : '#2563EB') : '#E2E8F0'}`, background: on ? (k === 'Permanent' ? '#F5F3FF' : '#EFF6FF') : '#fff' }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: on ? (k === 'Permanent' ? '#6D28D9' : '#1D4ED8') : '#334155' }}>{t}</div>
                <div style={{ fontSize: 11, color: '#64748B' }}>{sub}</div>
              </button>;
            })}
          </div>
          <label><span style={lbl}>Given by *</span>{empSelect(issue.issuedByName, v => setIssue(f => f && { ...f, issuedByName: v, issuedByEmpId: activeEmps.find(e => e.name === v)?.empId || '' }))}</label>
          <label><span style={lbl}>Work location</span><select style={inp} value={issue.workLocation} onChange={e => setI('workLocation', e.target.value)}><option value="">Select area</option>{AREAS.map(a => <option key={a}>{a}</option>)}</select></label>
          <label style={{ gridColumn: '1 / -1' }}><span style={lbl}>Purpose</span><input style={inp} value={issue.purpose} onChange={e => setI('purpose', e.target.value)} placeholder={issue.handover === 'Permanent' ? 'e.g. Personal tool kit for shift maintenance' : 'e.g. Lehr fan motor insulation test'}/></label>
          <label><span style={lbl}>Issue date</span><input style={inp} type="date" max={todayIso()} value={issue.issueDate} onChange={e => setI('issueDate', e.target.value)}/></label>
          {issue.handover === 'Permanent' ? (
            <label><span style={lbl}>Shift</span><select style={inp} value={issue.shift} onChange={e => setI('shift', e.target.value)}>{SHIFTS.map(x => <option key={x} value={x}>{x === 'General' ? 'General shift' : `Shift ${x}`}</option>)}</select>
              <div style={{ fontSize: 10, color: '#7C3AED', marginTop: 4 }}>No return date — shown under the employee in Tool Custody.</div></label>
          ) : <label><span style={lbl}>Return by *</span><input style={inp} type="date" min={issue.issueDate} value={issue.expectedReturn} onChange={e => setI('expectedReturn', e.target.value)}/>
            <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
              {[['Same day', 0], ['+1 day', 1], ['+3 days', 3], ['+1 week', 7]].map(([t, n]) => (
                <button key={t as string} type="button" onClick={() => setI('expectedReturn', addDays(issue.issueDate || todayIso(), n as number))} style={{ fontSize: 10, padding: '2px 6px', borderRadius: 5, border: '1px solid #E2E8F0', background: '#F8FAFC', cursor: 'pointer', color: '#475569' }}>{t}</button>
              ))}
            </div></label>}
        </div>
        {!isManager && !issueEditId && <div style={{ marginTop: 12, fontSize: 12, padding: '8px 10px', borderRadius: 8, background: '#FFFBEB', border: '1px solid #FCD34D', color: '#92400E' }}>This request goes to the Manager / Deputy Manager for approval. Hand over the tool after it is approved.</div>}
        {footer(() => setIssue(null), saveIssue, issueEditId ? 'Save changes' : isManager ? 'Issue tool' : 'Send for approval')}
      </>)}

      {/* Return + inspection */}
      {ret && modal(() => setRet(null), 620, <>
        {modalHead(`Return & inspection — ${ret.loan.loanNo}`, () => setRet(null), `${ret.loan.toolName}${ret.loan.quantity > 1 ? ` × ${ret.loan.quantity}` : ''} · with ${ret.loan.issuedToName} since ${fmtD(ret.loan.issueDate)}${ret.loan.accessories ? ` · check: ${ret.loan.accessories}` : ''}`)}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <label><span style={lbl}>Return date</span><input style={inp} type="date" min={ret.loan.issueDate} max={todayIso()} value={ret.f.returnDate} onChange={e => setR('returnDate', e.target.value)}/></label>
          <label><span style={lbl}>Returned by</span><input style={inp} value={ret.f.returnedByName} onChange={e => setR('returnedByName', e.target.value)}/></label>
          <label><span style={lbl}>Received by *</span>{empSelect(ret.f.receivedByName, v => setR('receivedByName', v))}</label>
          <label><span style={lbl}>Inspection done by *</span>{empSelect(ret.f.inspectedByName, v => setR('inspectedByName', v))}</label>
          <label><span style={lbl}>Condition found *</span>
            <select style={{ ...inp, color: COND_COLOR[ret.f.conditionIn], fontWeight: 700 }} value={ret.f.conditionIn} onChange={e => setRet(r => r && { ...r, f: { ...r.f, conditionIn: e.target.value, quantityReturned: e.target.value === 'Lost' ? '0' : (r.f.quantityReturned === '0' ? String(r.loan.quantity) : r.f.quantityReturned) } })}>{COND_IN.map(c => <option key={c}>{c}</option>)}</select></label>
          <label><span style={lbl}>Quantity returned (of {ret.loan.quantity})</span><input style={inp} type="number" min={0} max={ret.loan.quantity} disabled={ret.f.conditionIn === 'Lost'} value={ret.f.quantityReturned} onChange={e => setR('quantityReturned', e.target.value)}/></label>
          {ret.f.conditionIn !== 'Lost' && <label style={{ gridColumn: '1 / -1' }}><span style={lbl}>Kept at (storage location) *</span><input style={inp} list="tool-places-r" value={ret.f.storageLocation} onChange={e => setR('storageLocation', e.target.value)} placeholder="e.g. E&I Store – Cabinet 2, Rack B"/>
            <datalist id="tool-places-r">{places.map(p => <option key={p} value={p}/>)}</datalist></label>}
          <label style={{ gridColumn: '1 / -1' }}><span style={lbl}>Inspection remarks {ret.f.conditionIn !== 'Good' ? '*' : ''}</span>
            <textarea rows={2} style={{ ...inp, resize: 'vertical', fontFamily: 'inherit' }} value={ret.f.inspectionRemarks} onChange={e => setR('inspectionRemarks', e.target.value)} placeholder={ret.f.conditionIn === 'Good' ? 'e.g. Checked, working, all accessories received' : 'What was found / missing?'}/></label>
        </div>
        {(['Needs repair', 'Damaged'].includes(ret.f.conditionIn) || ret.f.conditionIn === 'Lost' || Number(ret.f.quantityReturned) < ret.loan.quantity) && ret.loan.toolId && (
          <div style={{ marginTop: 10, fontSize: 12, padding: '8px 10px', borderRadius: 8, background: '#FFFBEB', border: '1px solid #FCD34D', color: '#92400E' }}>
            Tools Master will be updated: {[['Needs repair', 'Damaged'].includes(ret.f.conditionIn) && 'tool marked “Under repair”', (ret.f.conditionIn === 'Lost' ? ret.loan.quantity : ret.loan.quantity - Number(ret.f.quantityReturned)) > 0 && `${ret.f.conditionIn === 'Lost' ? ret.loan.quantity : ret.loan.quantity - Number(ret.f.quantityReturned)} removed from stock (not returned)`].filter(Boolean).join(', ')}.
          </div>
        )}
        {footer(() => setRet(null), saveReturn, ret.f.conditionIn === 'Lost' ? 'Record as lost' : 'Record return', ret.f.conditionIn === 'Lost' ? '#DC2626' : '#16A34A')}
      </>)}

      {/* Extend */}
      {ext && modal(() => setExt(null), 460, <>
        {modalHead(`Extend return date — ${ext.loan.loanNo}`, () => setExt(null), `${ext.loan.toolName} · with ${ext.loan.issuedToName} · due ${fmtD(ext.loan.expectedReturn)}`)}
        <div style={{ display: 'grid', gap: 12 }}>
          <label><span style={lbl}>New return date</span><input style={inp} type="date" min={ext.loan.issueDate} value={ext.date} onChange={e => setExt(x => x && { ...x, date: e.target.value })}/></label>
          <label><span style={lbl}>Reason *</span><input style={inp} autoFocus value={ext.comment} onChange={e => setExt(x => x && { ...x, comment: e.target.value })} placeholder="e.g. Job extended to shutdown on Friday"/></label>
        </div>
        {footer(() => setExt(null), saveExtend, 'Extend')}
      </>)}

      {/* Used up (one-time use) */}
      {used && modal(() => setUsed(null), 480, <>
        {modalHead(`Used up — ${used.loan.loanNo}`, () => setUsed(null), `${used.loan.toolName}${used.loan.quantity > 1 ? ` × ${used.loan.quantity}` : ''} · with ${used.loan.issuedToName}. For one-time use items that will not come back.`)}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 12 }}>
          <label><span style={lbl}>Used on</span><input style={inp} type="date" min={used.loan.issueDate} max={todayIso()} value={used.date} onChange={e => setUsed(u => u && { ...u, date: e.target.value })}/></label>
          <label><span style={lbl}>Remarks — where / how it was used *</span><textarea rows={3} autoFocus style={{ ...inp, fontFamily: 'inherit', resize: 'vertical' }} value={used.remarks} onChange={e => setUsed(u => u && { ...u, remarks: e.target.value })} placeholder="e.g. Soldering iron used for Green House panel rework, tip worn out — not reusable"/></label>
        </div>
        {used.loan.toolId && <div style={{ marginTop: 10, fontSize: 12, padding: '8px 10px', borderRadius: 8, background: '#F5F3FF', border: '1px solid #DDD6FE', color: '#5B21B6' }}>{used.loan.quantity} will be removed from the Tools Master stock ({used.loan.toolCode}). The record moves to the <b>Consumed</b> list.</div>}
        {footer(() => setUsed(null), saveUsed, 'Mark as used', '#7C3AED')}
      </>)}

      {/* Reject issue request */}
      {rej && modal(() => setRej(null), 460, <>
        {modalHead(`Reject ${rej.loan.loanNo}`, () => setRej(null), `${rej.loan.toolName}${rej.loan.quantity > 1 ? ` × ${rej.loan.quantity}` : ''} · for ${rej.loan.issuedToName} · requested by ${nameOnly(rej.loan.recordedBy)}`)}
        <label><span style={lbl}>Reason *</span><input style={inp} autoFocus value={rej.comment} onChange={e => setRej(r => r && { ...r, comment: e.target.value })} placeholder="e.g. Tool needed for shutdown job, use the spare set"/></label>
        {footer(() => setRej(null), async () => { if (!rej.comment.trim()) return alert('Give a reason.'); if (await decideLoan(rej.loan, 'Rejected', rej.comment.trim())) setRej(null); }, 'Reject', '#DC2626')}
      </>)}

      {/* Reminder */}
      {remind && modal(() => setRemind(null), 520, <>
        {modalHead(`Reminder — ${remind.issuedToName}`, () => setRemind(null), remind.issuedToPhone ? `Mobile: ${remind.issuedToPhone}` : 'No mobile number saved — copy the text and send it')}
        <textarea readOnly rows={8} value={reminderText(remind)} style={{ ...inp, fontFamily: 'inherit', resize: 'vertical' }}/>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
          <button className="btn-secondary" onClick={() => { navigator.clipboard?.writeText(reminderText(remind)); alert('Reminder copied.'); }} style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}><Copy size={13}/> Copy text</button>
          {waLink(remind) && <a href={waLink(remind)} target="_blank" rel="noreferrer" className="btn-primary" style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 6, background: '#16A34A', borderColor: '#16A34A', textDecoration: 'none' }}><MessageCircle size={13}/> Send on WhatsApp</a>}
          <button className="btn-secondary" onClick={() => setRemind(null)} style={{ fontSize: 13 }}><PackageCheck size={13}/> Done</button>
        </div>
      </>)}
    </div>
  );
}

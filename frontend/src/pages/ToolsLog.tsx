import { useEffect, useMemo, useState, Fragment } from 'react';
import { Hammer, Plus, Search, ChevronDown, ChevronRight, Edit2, Trash2, X, Undo2, CalendarPlus, MessageCircle, Printer, Download, AlertTriangle, PackageCheck, Wrench, Copy } from 'lucide-react';
import * as XLSX from 'xlsx';
import { apiFetch } from '../utils/api';
import { useAuth } from '../context/AuthContext';
import { useEmployees } from '../context/EmployeeContext';

// Tools digital log: who has which tool, when it is due back, and the return inspection
// (received by, inspected by, condition, where it is kept now). Tool register keeps stock.

interface Tool {
  id: string; toolCode: string; name: string; category: string; make: string; serialNo: string; quantity: number; unit: string;
  homeLocation: string; condition: 'Good' | 'Under repair' | 'Out of service'; calibrationDue: string; remarks: string;
  issuedQty: number; available: number; holders: string[];
}
interface LoanHistory { action: string; by: string; at: string; comment: string; }
interface Loan {
  id: string; loanNo: string; toolId: string; toolCode: string; toolName: string; quantity: number; accessories: string; conditionOut: string;
  issuedByName: string; issuedByEmpId: string; issuedToType: string; issuedToName: string; issuedToEmpId: string; issuedToCompany: string; issuedToPhone: string;
  purpose: string; workLocation: string; issueDate: string; expectedReturn: string; status: 'Issued' | 'Returned' | 'Lost';
  returnDate: string; returnedByName: string; receivedByName: string; inspectedByName: string; quantityReturned: number; conditionIn: string;
  inspectionRemarks: string; storageLocation: string; recordedBy: string; recordedById: string; history: LoanHistory[]; createdAt: string;
}

const AREAS = ['Batch Plant', 'Furnace', 'Rolling Machine', 'Lehr', 'Cutting Line', 'Cullet Return', 'Solar Line', 'Green House', 'Utility', 'Diesel Engine', 'UPS', 'Electrical Panel', 'Raw Material', 'General', 'Power Plant', 'IT', 'Project', 'Outside plant'];
const TOOL_CATEGORIES = ['Power tool', 'Hand tool', 'Test & measuring instrument', 'Calibrator', 'Crimping / cable tool', 'Safety equipment', 'Ladder / access', 'Lifting', 'Laptop / programming', 'Other'];
const STORE_PLACES = ['E&I Store', 'E&I Workshop', 'Tool cabinet', 'Control room', 'Instrument room'];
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
const isOverdue = (l: Loan) => l.status === 'Issued' && !!l.expectedReturn && l.expectedReturn < todayIso();

const BLANK_TOOL = { toolCode: '', name: '', category: '', make: '', serialNo: '', quantity: '1', unit: 'Nos', homeLocation: 'E&I Store', condition: 'Good', calibrationDue: '', remarks: '' };
const BLANK_ISSUE = { toolId: '', toolName: '', quantity: '1', accessories: '', conditionOut: 'Good', issuedByName: '', issuedByEmpId: '', issuedToType: 'Employee',
  issuedToName: '', issuedToEmpId: '', issuedToCompany: '', issuedToPhone: '', purpose: '', workLocation: '', issueDate: '', expectedReturn: '' };
const BLANK_RETURN = { returnDate: '', returnedByName: '', receivedByName: '', inspectedByName: '', quantityReturned: '1', conditionIn: 'Good', inspectionRemarks: '', storageLocation: '' };

type Tab = 'out' | 'overdue' | 'returned' | 'all' | 'register';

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
  const [toolForm, setToolForm] = useState<typeof BLANK_TOOL | null>(null);
  const [toolEditId, setToolEditId] = useState<string | null>(null);
  const [issue, setIssue] = useState<typeof BLANK_ISSUE | null>(null);
  const [issueEditId, setIssueEditId] = useState<string | null>(null);
  const [ret, setRet] = useState<{ loan: Loan; f: typeof BLANK_RETURN } | null>(null);
  const [ext, setExt] = useState<{ loan: Loan; date: string; comment: string } | null>(null);
  const [remind, setRemind] = useState<Loan | null>(null);

  const load = async () => {
    setLoading(true); setError('');
    try { const [t, l] = await Promise.all([apiFetch('/api/tools'), apiFetch('/api/tool-loans')]); setTools(t); setLoans(l); }
    catch (e: any) { setError(e?.message || 'Could not load the tools log'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);
  const reloadTools = async () => { try { setTools(await apiFetch('/api/tools')); } catch { /* keep */ } };

  const month = todayIso().slice(0, 7);
  const stats = useMemo(() => ({
    tools: tools.length, units: tools.reduce((t, x) => t + (Number(x.quantity) || 0), 0),
    out: loans.filter(l => l.status === 'Issued').length,
    overdue: loans.filter(isOverdue).length,
    returnedMonth: loans.filter(l => l.status === 'Returned' && (l.returnDate || '').startsWith(month)).length,
    problem: loans.filter(l => l.status === 'Lost').length + tools.filter(t => t.condition !== 'Good').length,
  }), [tools, loans, month]);

  const shownLoans = useMemo(() => {
    const t = q.trim().toLowerCase();
    return loans.filter(l => (tab === 'all' || (tab === 'out' && l.status === 'Issued') || (tab === 'overdue' && isOverdue(l)) || (tab === 'returned' && l.status !== 'Issued'))
      && (!t || `${l.loanNo} ${l.toolCode} ${l.toolName} ${l.issuedToName} ${l.issuedToCompany} ${l.issuedByName} ${l.purpose} ${l.workLocation} ${l.storageLocation} ${l.inspectedByName} ${l.receivedByName}`.toLowerCase().includes(t)))
      .sort((a, b) => tab === 'returned' ? (b.returnDate || '').localeCompare(a.returnDate || '')
        : a.status !== b.status ? (a.status === 'Issued' ? -1 : 1)
        : a.status === 'Issued' ? (a.expectedReturn || '').localeCompare(b.expectedReturn || '') : (b.issueDate || '').localeCompare(a.issueDate || ''));
  }, [loans, tab, q]);
  const shownTools = useMemo(() => {
    const t = q.trim().toLowerCase();
    return tools.filter(x => !t || `${x.toolCode} ${x.name} ${x.category} ${x.make} ${x.serialNo} ${x.homeLocation} ${(x.holders || []).join(' ')}`.toLowerCase().includes(t));
  }, [tools, q]);
  const places = useMemo(() => [...new Set([...STORE_PLACES, ...tools.map(t => t.homeLocation).filter(Boolean)])], [tools]);
  const replaceLoan = (l: Loan) => setLoans(ls => ls.map(x => x.id === l.id ? l : x));

  // ── Register ──
  const saveTool = async () => {
    if (!toolForm) return;
    if (!toolForm.name.trim()) return alert('Enter the tool name.');
    setSaving(true);
    try {
      const body = JSON.stringify({ ...toolForm, quantity: Number(toolForm.quantity) || 0 });
      if (toolEditId) await apiFetch(`/api/tools/${toolEditId}`, { method: 'PUT', body });
      else await apiFetch('/api/tools', { method: 'POST', body });
      await reloadTools(); setToolForm(null); setToolEditId(null);
    } catch (e: any) { alert(e?.message || 'Could not save the tool'); }
    finally { setSaving(false); }
  };
  const removeTool = async (t: Tool) => {
    if (!window.confirm(`Delete ${t.toolCode} ${t.name} from the register?`)) return;
    try { await apiFetch(`/api/tools/${t.id}`, { method: 'DELETE' }); setTools(ts => ts.filter(x => x.id !== t.id)); }
    catch (e: any) { alert(e?.message || 'Could not delete'); }
  };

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
    if (!issue.expectedReturn) return alert('Enter the expected return date.');
    if (issue.issuedToType !== 'Employee' && !issue.issuedToPhone.trim() && !window.confirm('No phone number — reminders cannot be sent by WhatsApp. Continue?')) return;
    setSaving(true);
    try {
      const body = JSON.stringify({ ...issue, quantity: Number(issue.quantity) || 1 });
      if (issueEditId) replaceLoan(await apiFetch(`/api/tool-loans/${issueEditId}`, { method: 'PUT', body }));
      else { const l = await apiFetch('/api/tool-loans', { method: 'POST', body }); setLoans(ls => [l, ...ls]); setTab('out'); }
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
  const removeLoan = async (l: Loan) => {
    if (!window.confirm(`Delete ${l.loanNo} permanently?`)) return;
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
        ${row('Given by', l.issuedByName)}${row('Purpose', l.purpose)}${row('Work location', l.workLocation)}${row('Issue date', fmtD(l.issueDate))}${row('Return by', fmtD(l.expectedReturn))}</table>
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
      'Issue date': l.issueDate, 'Due back': l.expectedReturn, 'Status': isOverdue(l) ? 'Overdue' : l.status, 'Days out': daysBetween(l.issueDate, l.status === 'Issued' ? todayIso() : (l.returnDate || todayIso())),
      'Return date': l.returnDate, 'Returned by': l.returnedByName, 'Received by': l.receivedByName, 'Inspected by': l.inspectedByName,
      'Qty returned': l.status === 'Issued' ? '' : l.quantityReturned, 'Condition': l.conditionIn, 'Inspection remarks': l.inspectionRemarks, 'Kept at': l.storageLocation,
    }))), 'Issue log');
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
    const s = isOverdue(l) ? { t: 'Overdue', bg: '#FEE2E2', c: '#B91C1C' } : l.status === 'Issued' ? { t: 'With taker', bg: '#DBEAFE', c: '#1D4ED8' } : l.status === 'Lost' ? { t: 'Lost', bg: '#FEE2E2', c: '#7F1D1D' } : { t: 'Returned', bg: '#DCFCE7', c: '#15803D' };
    return <span style={{ display: 'inline-block', padding: '3px 9px', borderRadius: 12, fontSize: 11, fontWeight: 700, background: s.bg, color: s.c, whiteSpace: 'nowrap' }}>{s.t}</span>;
  };

  const tabs: [Tab, string, number][] = [['out', 'Out now', stats.out], ['overdue', 'Overdue', stats.overdue], ['returned', 'Returned', loans.filter(l => l.status !== 'Issued').length], ['all', 'All records', loans.length], ['register', 'Tool register', tools.length]];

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
          {canWrite && <button className="btn-secondary" onClick={() => { setToolEditId(null); setToolForm({ ...BLANK_TOOL }); }} style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}><Plus size={14}/> Add tool</button>}
          {canWrite && <button className="btn-primary" onClick={() => openIssue()} style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}><Hammer size={14}/> Issue tool</button>}
        </div>
      </div>

      {/* Stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
        {([
          ['register', stats.tools, 'Tools in register', `${stats.units} units`, '#4F46E5'],
          ['out', stats.out, 'Out now', 'with someone', '#2563EB'],
          ['overdue', stats.overdue, 'Overdue', 'not returned on time', '#DC2626'],
          ['returned', stats.returnedMonth, 'Returned this month', 'inspected & stored', '#16A34A'],
          ['register', stats.problem, 'Lost / under repair', 'needs attention', '#B45309'],
        ] as [Tab, number, string, string, string][]).map(([k, n, t, sub, c], i) => (
          <div key={i} className="glass-card" onClick={() => setTab(k)} style={{ padding: '12px 16px', borderTop: `3px solid ${c}`, cursor: 'pointer' }}>
            <div style={{ fontSize: 26, fontWeight: 900, color: c, lineHeight: 1.1 }}>{n}</div>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#334155' }}>{t}</div>
            <div style={{ fontSize: 11, color: '#94A3B8' }}>{sub}</div>
          </div>
        ))}
      </div>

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
          <input value={q} onChange={e => setQ(e.target.value)} placeholder={tab === 'register' ? 'Search tool, code, make, location…' : 'Search tool, person, ref, location…'} style={{ ...inp, height: 34, padding: '0 10px 0 28px' }}/>
        </div>
      </div>

      {/* Tables */}
      <div className="glass-card" style={{ padding: 0, overflow: 'auto' }}>
        {loading ? <div style={{ padding: 32, textAlign: 'center', color: '#64748B' }}>Loading…</div>
        : error ? <div style={{ padding: 32, textAlign: 'center', color: '#B91C1C' }}>{error}</div>
        : tab === 'register' ? (
          <table className="data-table" style={{ fontSize: 12, minWidth: 1100, width: '100%' }}>
            <thead><tr>
              <th>Code</th><th>Tool</th><th>Category</th><th style={{ textAlign: 'center' }}>Qty</th><th style={{ textAlign: 'center' }}>Available</th><th>Now with</th><th>Kept at</th><th>Condition</th><th>Calibration due</th><th>Actions</th>
            </tr></thead>
            <tbody>
              {shownTools.map(t => {
                const calLate = t.calibrationDue && t.calibrationDue < todayIso();
                return (
                  <tr key={t.id}>
                    <td style={{ fontFamily: 'monospace', fontWeight: 800, color: '#EA580C', whiteSpace: 'nowrap' }}>{t.toolCode}</td>
                    <td><div style={{ fontWeight: 700, color: '#1E293B' }}>{t.name}</div><div style={{ fontSize: 11, color: '#64748B' }}>{[t.make, t.serialNo && `S/N ${t.serialNo}`].filter(Boolean).join(' · ')}</div>{t.remarks && <div style={{ fontSize: 11, color: '#94A3B8', fontStyle: 'italic' }}>{t.remarks}</div>}</td>
                    <td style={{ color: '#475569' }}>{t.category || 'Nil'}</td>
                    <td style={{ textAlign: 'center', fontWeight: 700 }}>{t.quantity} <span style={{ fontWeight: 400, color: '#64748B' }}>{t.unit}</span></td>
                    <td style={{ textAlign: 'center', fontWeight: 800, color: t.available > 0 && t.condition === 'Good' ? '#15803D' : '#DC2626' }}>{t.condition === 'Good' ? t.available : 0}</td>
                    <td style={{ color: '#334155' }}>{(t.holders || []).length ? t.holders.join(', ') : <span style={{ color: '#94A3B8' }}>In store</span>}</td>
                    <td style={{ color: '#475569' }}>{t.homeLocation || 'Nil'}</td>
                    <td><span style={{ fontWeight: 700, color: COND_COLOR[t.condition] || '#334155' }}>{t.condition}</span></td>
                    <td style={{ color: calLate ? '#DC2626' : '#475569', fontWeight: calLate ? 700 : 400 }}>{t.calibrationDue ? fmtD(t.calibrationDue) : 'Nil'}{calLate && <div style={{ fontSize: 10 }}>calibration overdue</div>}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                        {canWrite && t.condition === 'Good' && t.available > 0 && <button onClick={() => openIssue(t.id)} style={btn('#EFF6FF', '#BFDBFE', '#1D4ED8')}><Hammer size={11}/> Issue</button>}
                        {canWrite && t.condition !== 'Good' && <button title="Mark as repaired / good" onClick={async () => { try { await apiFetch(`/api/tools/${t.id}`, { method: 'PUT', body: JSON.stringify({ condition: 'Good' }) }); await reloadTools(); } catch (e: any) { alert(e?.message); } }} style={btn('#F0FDF4', '#86EFAC', '#15803D')}><Wrench size={11}/> Repaired</button>}
                        <button title="Issue history" onClick={() => { setQ(t.toolCode); setTab('all'); }} style={iconBtn}>History</button>
                        {canWrite && <button title="Edit" onClick={() => { setToolEditId(t.id); setToolForm({ toolCode: t.toolCode, name: t.name, category: t.category, make: t.make, serialNo: t.serialNo, quantity: String(t.quantity), unit: t.unit, homeLocation: t.homeLocation, condition: t.condition, calibrationDue: t.calibrationDue, remarks: t.remarks }); }} style={iconBtn}><Edit2 size={12}/></button>}
                        {isManager && <button title="Delete" onClick={() => removeTool(t)} style={{ ...iconBtn, color: '#DC2626', borderColor: '#FECACA' }}><Trash2 size={12}/></button>}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {shownTools.length === 0 && <tr><td colSpan={10} style={{ padding: 32, textAlign: 'center', color: '#94A3B8' }}>No tools in the register yet — use “Add tool”.</td></tr>}
            </tbody>
          </table>
        ) : (
          <table className="data-table" style={{ fontSize: 12, minWidth: 1320, width: '100%', tableLayout: 'fixed' }}>
            <colgroup>
              <col style={{ width: 28 }}/><col style={{ width: 110 }}/><col style={{ width: 190 }}/><col style={{ width: 175 }}/><col style={{ width: 150 }}/>
              <col style={{ width: 105 }}/><col style={{ width: 95 }}/><col/><col style={{ width: 245 }}/>
            </colgroup>
            <thead><tr>
              <th></th><th>Ref / Issued</th><th>Tool</th><th>Given to</th><th>Given by · Purpose</th><th>Due back</th><th>Status</th><th>Return &amp; inspection</th><th>Actions</th>
            </tr></thead>
            <tbody>
              {shownLoans.map(l => {
                const isOpen = open === l.id; const over = isOverdue(l);
                const canEdit = isManager || l.recordedById === user?.id;
                return (
                  <Fragment key={l.id}>
                    <tr style={{ background: over ? '#FEF2F2' : isOpen ? '#F8FAFC' : undefined }}>
                      <td><button onClick={() => setOpen(isOpen ? null : l.id)} title="History" style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#94A3B8', padding: 0 }}>{isOpen ? <ChevronDown size={14}/> : <ChevronRight size={14}/>}</button></td>
                      <td><div style={{ fontWeight: 800, color: '#EA580C', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>{l.loanNo}</div><div style={{ fontSize: 11, color: '#94A3B8' }}>{fmtD(l.issueDate)}</div></td>
                      <td style={{ wordBreak: 'break-word' }}>
                        <div style={{ fontWeight: 700, color: '#1E293B' }}>{l.toolName}{l.quantity > 1 && <span style={{ color: '#64748B' }}> × {l.quantity}</span>}</div>
                        <div style={{ fontSize: 11, color: '#64748B' }}>{[l.toolCode || 'not in register', l.accessories && `with ${l.accessories}`].filter(Boolean).join(' · ')}</div>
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
                        {l.status === 'Issued' ? <span style={{ color: '#94A3B8' }}>Not returned yet</span> : <>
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
                            <button title="Extend the return date" onClick={() => setExt({ loan: l, date: addDays(l.expectedReturn > todayIso() ? l.expectedReturn : todayIso(), 1), comment: '' })} style={btn('#FFFBEB', '#FCD34D', '#B45309')}><CalendarPlus size={11}/> Extend</button>
                            <button title="Send a reminder" onClick={() => setRemind(l)} style={btn(over ? '#FEF2F2' : '#fff', over ? '#FCA5A5' : '#E2E8F0', over ? '#B91C1C' : '#475569')}><MessageCircle size={11}/> Remind</button>
                          </>}
                          <button title="Print slip (for signatures)" onClick={() => printSlip(l)} style={iconBtn}><Printer size={12}/></button>
                          {l.status === 'Issued' && canWrite && canEdit && <button title="Edit" onClick={() => { setIssueEditId(l.id); setIssue({ toolId: l.toolId, toolName: l.toolName, quantity: String(l.quantity), accessories: l.accessories, conditionOut: l.conditionOut, issuedByName: l.issuedByName, issuedByEmpId: l.issuedByEmpId, issuedToType: l.issuedToType, issuedToName: l.issuedToName, issuedToEmpId: l.issuedToEmpId, issuedToCompany: l.issuedToCompany, issuedToPhone: l.issuedToPhone, purpose: l.purpose, workLocation: l.workLocation, issueDate: l.issueDate, expectedReturn: l.expectedReturn }); }} style={iconBtn}><Edit2 size={12}/></button>}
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
              {shownLoans.length === 0 && <tr><td colSpan={9} style={{ padding: 32, textAlign: 'center', color: '#94A3B8' }}>{tab === 'overdue' ? 'No overdue tools. 👍' : tab === 'out' ? 'No tools are out right now.' : 'No records here.'}</td></tr>}
            </tbody>
          </table>
        )}
      </div>

      {/* Add / edit tool */}
      {toolForm && modal(() => setToolForm(null), 620, <>
        {modalHead(toolEditId ? 'Edit tool' : 'Add tool to register', () => setToolForm(null))}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <label style={{ gridColumn: '1 / -1' }}><span style={lbl}>Tool name *</span><input style={inp} autoFocus value={toolForm.name} onChange={e => setToolForm(f => f && { ...f, name: e.target.value })} placeholder="e.g. Fluke 87V Multimeter"/></label>
          <label><span style={lbl}>Tool code / tag</span><input style={inp} value={toolForm.toolCode} onChange={e => setToolForm(f => f && { ...f, toolCode: e.target.value })} placeholder="blank = automatic (TL-001)"/></label>
          <label><span style={lbl}>Category</span><input style={inp} list="tool-cats" value={toolForm.category} onChange={e => setToolForm(f => f && { ...f, category: e.target.value })} placeholder="e.g. Test & measuring instrument"/>
            <datalist id="tool-cats">{TOOL_CATEGORIES.map(c => <option key={c} value={c}/>)}</datalist></label>
          <label><span style={lbl}>Make / model</span><input style={inp} value={toolForm.make} onChange={e => setToolForm(f => f && { ...f, make: e.target.value })} placeholder="e.g. Fluke"/></label>
          <label><span style={lbl}>Serial no.</span><input style={inp} value={toolForm.serialNo} onChange={e => setToolForm(f => f && { ...f, serialNo: e.target.value })}/></label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <label><span style={lbl}>Quantity</span><input style={inp} type="number" min={0} value={toolForm.quantity} onChange={e => setToolForm(f => f && { ...f, quantity: e.target.value })}/></label>
            <label><span style={lbl}>Unit</span><select style={inp} value={toolForm.unit} onChange={e => setToolForm(f => f && { ...f, unit: e.target.value })}>{['Nos', 'Set', 'Pair', 'Kit'].map(u => <option key={u}>{u}</option>)}</select></label>
          </div>
          <label><span style={lbl}>Kept at</span><input style={inp} list="tool-places" value={toolForm.homeLocation} onChange={e => setToolForm(f => f && { ...f, homeLocation: e.target.value })}/></label>
          <label><span style={lbl}>Condition</span><select style={inp} value={toolForm.condition} onChange={e => setToolForm(f => f && { ...f, condition: e.target.value })}>{['Good', 'Under repair', 'Out of service'].map(c => <option key={c}>{c}</option>)}</select></label>
          <label><span style={lbl}>Calibration due (instruments)</span><input style={inp} type="date" value={toolForm.calibrationDue} onChange={e => setToolForm(f => f && { ...f, calibrationDue: e.target.value })}/></label>
          <label style={{ gridColumn: '1 / -1' }}><span style={lbl}>Remarks</span><input style={inp} value={toolForm.remarks} onChange={e => setToolForm(f => f && { ...f, remarks: e.target.value })} placeholder="e.g. with test leads and case"/></label>
        </div>
        <datalist id="tool-places">{places.map(p => <option key={p} value={p}/>)}</datalist>
        {footer(() => setToolForm(null), saveTool, toolEditId ? 'Save changes' : 'Add tool')}
      </>)}

      {/* Issue tool */}
      {issue && modal(() => setIssue(null), 680, <>
        {modalHead(issueEditId ? 'Edit issue record' : 'Issue tool', () => setIssue(null), 'Record every tool handed over — the person, the purpose and when it must come back.')}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          {sec('Tool', '#EA580C')}
          {issueEditId ? (
            <div style={{ gridColumn: '1 / -1', fontWeight: 700, color: '#1E293B', fontSize: 13 }}>{issue.toolName}</div>
          ) : <>
            <label style={{ gridColumn: '1 / -1' }}><span style={lbl}>Tool *</span>
              <select style={inp} value={issue.toolId} onChange={e => setIssue(f => f && { ...f, toolId: e.target.value, toolName: '', quantity: '1' })}>
                <option value="">— Tool not in the register (type below) —</option>
                {tools.map(t => <option key={t.id} value={t.id} disabled={t.condition !== 'Good' || t.available <= 0}>
                  {t.toolCode} · {t.name}{t.make ? ` (${t.make})` : ''} — {t.condition !== 'Good' ? t.condition : t.available > 0 ? `${t.available} available` : `out with ${(t.holders || []).join(', ')}`}
                </option>)}
              </select></label>
            {!issue.toolId && <label style={{ gridColumn: '1 / -1' }}><span style={lbl}>Tool name *</span><input style={inp} value={issue.toolName} onChange={e => setI('toolName', e.target.value)} placeholder="e.g. Hilti drill machine (tip: add it to the register to track stock)"/></label>}
          </>}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <label><span style={lbl}>Quantity{selTool ? ` (max ${selTool.available})` : ''}</span><input style={inp} type="number" min={1} max={selTool?.available} value={issue.quantity} onChange={e => setI('quantity', e.target.value)}/></label>
            <label><span style={lbl}>Condition</span><select style={inp} value={issue.conditionOut} onChange={e => setI('conditionOut', e.target.value)}>{['Good', 'Minor wear', 'Needs attention'].map(c => <option key={c}>{c}</option>)}</select></label>
          </div>
          <label><span style={lbl}>Accessories given with it</span><input style={inp} value={issue.accessories} onChange={e => setI('accessories', e.target.value)} placeholder="e.g. case, charger, 2 batteries, test leads"/></label>

          {sec('Given to', '#2563EB')}
          <label><span style={lbl}>Type</span>
            <select style={inp} value={issue.issuedToType} onChange={e => setIssue(f => f && { ...f, issuedToType: e.target.value, issuedToName: '', issuedToEmpId: '', issuedToPhone: '', issuedToCompany: '' })}>{TAKER_TYPES.map(t => <option key={t}>{t}</option>)}</select></label>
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
          <label><span style={lbl}>Given by *</span>{empSelect(issue.issuedByName, v => setIssue(f => f && { ...f, issuedByName: v, issuedByEmpId: activeEmps.find(e => e.name === v)?.empId || '' }))}</label>
          <label><span style={lbl}>Work location</span><select style={inp} value={issue.workLocation} onChange={e => setI('workLocation', e.target.value)}><option value="">Select area</option>{AREAS.map(a => <option key={a}>{a}</option>)}</select></label>
          <label style={{ gridColumn: '1 / -1' }}><span style={lbl}>Purpose</span><input style={inp} value={issue.purpose} onChange={e => setI('purpose', e.target.value)} placeholder="e.g. Lehr fan motor insulation test"/></label>
          <label><span style={lbl}>Issue date</span><input style={inp} type="date" max={todayIso()} value={issue.issueDate} onChange={e => setI('issueDate', e.target.value)}/></label>
          <label><span style={lbl}>Return by *</span><input style={inp} type="date" min={issue.issueDate} value={issue.expectedReturn} onChange={e => setI('expectedReturn', e.target.value)}/>
            <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
              {[['Same day', 0], ['+1 day', 1], ['+3 days', 3], ['+1 week', 7]].map(([t, n]) => (
                <button key={t as string} type="button" onClick={() => setI('expectedReturn', addDays(issue.issueDate || todayIso(), n as number))} style={{ fontSize: 10, padding: '2px 6px', borderRadius: 5, border: '1px solid #E2E8F0', background: '#F8FAFC', cursor: 'pointer', color: '#475569' }}>{t}</button>
              ))}
            </div></label>
        </div>
        {footer(() => setIssue(null), saveIssue, issueEditId ? 'Save changes' : 'Issue tool')}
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
            Tool register will be updated: {[['Needs repair', 'Damaged'].includes(ret.f.conditionIn) && 'tool marked “Under repair”', (ret.f.conditionIn === 'Lost' ? ret.loan.quantity : ret.loan.quantity - Number(ret.f.quantityReturned)) > 0 && `${ret.f.conditionIn === 'Lost' ? ret.loan.quantity : ret.loan.quantity - Number(ret.f.quantityReturned)} removed from stock (not returned)`].filter(Boolean).join(', ')}.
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

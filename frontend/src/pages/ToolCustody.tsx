import { useEffect, useMemo, useState, Fragment } from 'react';
import { UserCheck, Search, ShieldAlert, Printer, X, Hammer, LogOut, Trash2, ChevronDown, ChevronRight, AlertTriangle, Download, PackagePlus } from 'lucide-react';
import * as XLSX from 'xlsx';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { apiFetch } from '../utils/api';
import { useAuth } from '../context/AuthContext';
import { useEmployees } from '../context/EmployeeContext';
import { TOOL_STORE_PLACES, type Tool } from '../config/tools';

// Tool custody: which tools each employee holds (permanent shift kit + temporary issues),
// damage / replacement slips (approved by Manager / Deputy) and clearance when an employee resigns or leaves.

interface Hist { action: string; by: string; at: string; comment: string; }
interface Loan {
  id: string; loanNo: string; toolId: string; toolCode: string; toolName: string; quantity: number; accessories: string; conditionOut: string;
  issuedToType: string; issuedToName: string; issuedToEmpId: string; issuedByName: string; purpose: string; workLocation: string;
  issueDate: string; expectedReturn: string; handover?: string; shift?: string; status: string; returnDate?: string; conditionIn?: string; clearanceNo?: string; damageReportNo?: string;
}
interface Damage {
  id: string; reportNo: string; loanId: string; loanNo: string; toolId: string; toolCode: string; toolName: string; quantity: number;
  employeeName: string; employeeEmpId: string; damageDate: string; cause: string; description: string; workLocation: string; replacementNeeded: boolean;
  status: 'Pending' | 'Approved' | 'Replaced' | 'Closed' | 'Rejected'; decidedBy: string; decidedAt: string; decisionComment: string; disposition: string;
  replacementToolCode: string; replacementToolName: string; replacementLoanNo: string; replacedAt: string; raisedBy: string; raisedById: string; history: Hist[]; createdAt: string;
}
interface Clearance {
  id: string; clearanceNo: string; employeeName: string; employeeEmpId: string; reason: string; lastWorkingDay: string; clearanceDate: string;
  receivedByName: string; inspectedByName: string; storageLocation: string; result: string; remarks: string; recordedBy: string; createdAt: string;
  items: { loanNo: string; toolCode: string; toolName: string; quantity: number; handover: string; conditionIn: string; quantityReturned: number; remarks: string }[];
}

const CAUSES = ['Normal wear & tear', 'Accidental damage', 'Electrical fault / burnt', 'Misuse', 'Lost / stolen', 'Other'];
const REASONS = ['Resignation', 'Termination', 'Transfer', 'End of contract', 'Long leave / vacation', 'Other'];
const COND_IN = ['Good', 'Needs repair', 'Damaged', 'Missing parts', 'Lost'];
const COND_COLOR: Record<string, string> = { Good: '#15803D', 'Needs repair': '#B45309', Damaged: '#DC2626', 'Missing parts': '#C2410C', Lost: '#7F1D1D' };
const DSTAT: Record<string, { t: string; bg: string; c: string }> = {
  Pending: { t: 'Waiting approval', bg: '#FEF3C7', c: '#B45309' }, Approved: { t: 'Approved — new tool pending', bg: '#DBEAFE', c: '#1D4ED8' },
  Replaced: { t: 'Replaced', bg: '#DCFCE7', c: '#15803D' }, Closed: { t: 'Closed', bg: '#F1F5F9', c: '#475569' }, Rejected: { t: 'Rejected', bg: '#FEE2E2', c: '#B91C1C' },
};

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const todayIso = () => iso(new Date());
const daysBetween = (a: string, b: string) => Math.round((new Date(b + 'T00:00:00').getTime() - new Date(a + 'T00:00:00').getTime()) / 86400000);
const fmtD = (s?: string) => { if (!s) return '—'; const d = new Date(s.length === 10 ? s + 'T00:00:00' : s); return isNaN(d.getTime()) ? s : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' }); };
const fmtDT = (s?: string) => s ? new Date(s).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
const nameOnly = (s: string) => (s || '').replace(/\s*\(.*\)$/, '');
const nameKey = (s: string) => (s || '').toLowerCase().replace(/^\s*(mr|mrs|ms|miss|dr)\b\.?/, '').replace(/[^a-z]/g, '');
const esc = (s: any) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as any)[c]);
const isPerm = (l: { handover?: string }) => l.handover === 'Permanent';
const holderKey = (empId: string, name: string) => empId || `name:${(name || '').trim().toLowerCase()}`;

type Tab = 'custody' | 'damage' | 'clearance';
interface Holder { key: string; name: string; empId: string; loans: Loan[]; }

function printDoc(title: string, body: string) {
  const html = `<html><head><title>${esc(title)}</title><style>
    body{font-family:Arial,sans-serif;font-size:11pt;margin:24px;color:#111} h2{margin:6px 0 2px} .sub{color:#555;font-size:10pt;margin-bottom:12px}
    table{width:100%;border-collapse:collapse;margin-bottom:12px} th,td{border:1px solid #999;padding:6px 8px;text-align:left;vertical-align:top} th{background:#f1f5f9}
    table.kv th{width:30%} .sig{display:flex;gap:16px;margin-top:40px} .sig div{flex:1;border-top:1px solid #333;padding-top:4px;font-size:10pt;text-align:center}
    .sec{font-weight:bold;margin:14px 0 6px;color:#1e3a8a} .note{font-size:10pt;color:#333;margin:8px 0}
  </style></head><body><img src="${window.location.origin}/logo.svg" style="height:40px" onerror="this.style.display='none'"/>${body}
  <script>window.onload=()=>setTimeout(()=>window.print(),300)</script></body></html>`;
  const w = window.open('', '_blank'); if (!w) return; w.document.write(html); w.document.close();
}

export default function ToolCustody() {
  const { user } = useAuth();
  const isManager = user?.role === 'manager' || user?.role === 'deputy_manager';
  const canWrite = !!user && user.role !== 'guest';
  const { employees } = useEmployees();
  const activeEmps = useMemo(() => employees.filter(e => e.status !== 'resigned' && e.status !== 'not_joined').sort((a, b) => a.name.localeCompare(b.name)), [employees]);
  const empOf = (empId: string, name: string) => employees.find(e => (empId && e.empId === empId) || (!empId && nameKey(e.name) === nameKey(name)));
  const me = () => activeEmps.find(e => nameKey(e.name) === nameKey(user?.name || ''));
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();

  const [tools, setTools] = useState<Tool[]>([]);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [damages, setDamages] = useState<Damage[]>([]);
  const [clears, setClears] = useState<Clearance[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('custody');
  const [q, setQ] = useState('');
  const [permOnly, setPermOnly] = useState(false);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [raise, setRaise] = useState<{ loanId: string; damageDate: string; cause: string; description: string; workLocation: string; replacementNeeded: boolean } | null>(null);
  const [approve, setApprove] = useState<{ d: Damage; disposition: string; toolId: string; comment: string } | null>(null);
  const [reject, setReject] = useState<{ d: Damage; comment: string } | null>(null);
  const [replace, setReplace] = useState<{ d: Damage; toolId: string } | null>(null);
  const [closeD, setCloseD] = useState<{ d: Damage; comment: string } | null>(null);
  const [clr, setClr] = useState<{ h: Holder; reason: string; lastWorkingDay: string; clearanceDate: string; receivedByName: string; inspectedByName: string; storageLocation: string; remarks: string;
    items: Record<string, { conditionIn: string; remarks: string }> } | null>(null);

  const load = async () => {
    setLoading(true); setError('');
    try {
      const [t, l, d, c] = await Promise.all([apiFetch('/api/tools'), apiFetch('/api/tool-loans'), apiFetch('/api/tool-damage'), apiFetch('/api/tool-clearance')]);
      setTools(t); setLoans(l); setDamages(d); setClears(c);
    } catch (e: any) { setError(e?.message || 'Could not load tool custody'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const openLoans = useMemo(() => loans.filter(l => l.status === 'Issued' && (l.issuedToType || 'Employee') === 'Employee'), [loans]);
  const openRaise = (loanId = '') => {
    const l = loans.find(x => x.id === loanId);
    setRaise({ loanId, damageDate: todayIso(), cause: '', description: '', workLocation: l?.workLocation || '', replacementNeeded: true });
  };
  // ?damage=<loanId> from the Tools Log opens the damage slip for that tool
  useEffect(() => {
    if (loading) return;
    const d = params.get('damage');
    if (d && canWrite) { openRaise(openLoans.some(l => l.id === d) ? d : ''); setTab('damage'); }
    if (d) setParams({}, { replace: true });
  }, [loading]);   // eslint-disable-line react-hooks/exhaustive-deps

  const holders = useMemo(() => {
    const m = new Map<string, Holder>();
    for (const l of openLoans) {
      const k = holderKey(l.issuedToEmpId, l.issuedToName);
      if (!m.has(k)) m.set(k, { key: k, name: l.issuedToName, empId: l.issuedToEmpId, loans: [] });
      m.get(k)!.loans.push(l);
    }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [openLoans]);
  const damagesOf = (h: { empId: string; name: string }) => damages.filter(d => holderKey(d.employeeEmpId, d.employeeName) === holderKey(h.empId, h.name));
  const resignedHolders = holders.filter(h => empOf(h.empId, h.name)?.status === 'resigned');

  const stats = useMemo(() => ({
    holders: holders.length,
    perm: openLoans.filter(isPerm).length,
    temp: openLoans.filter(l => !isPerm(l)).length,
    pending: damages.filter(d => d.status === 'Pending').length,
    awaitingNew: damages.filter(d => d.status === 'Approved').length,
    damagedYear: damages.filter(d => d.status !== 'Rejected' && (d.damageDate || '').startsWith(todayIso().slice(0, 4))).length,
  }), [holders, openLoans, damages]);

  const shownHolders = useMemo(() => {
    const t = q.trim().toLowerCase();
    return holders.map(h => ({ ...h, loans: permOnly ? h.loans.filter(isPerm) : h.loans }))
      .filter(h => h.loans.length && (!t || `${h.name} ${h.empId} ${empOf(h.empId, h.name)?.designation || ''} ${h.loans.map(l => `${l.toolCode} ${l.toolName} ${l.shift || ''}`).join(' ')}`.toLowerCase().includes(t)))
      .sort((a, b) => Number(empOf(b.empId, b.name)?.status === 'resigned') - Number(empOf(a.empId, a.name)?.status === 'resigned') || a.name.localeCompare(b.name));
  }, [holders, q, permOnly, employees]);   // eslint-disable-line react-hooks/exhaustive-deps
  const shownDamages = useMemo(() => {
    const t = q.trim().toLowerCase();
    const rank = (s: string) => ['Pending', 'Approved'].includes(s) ? 0 : 1;
    return damages.filter(d => !t || `${d.reportNo} ${d.toolCode} ${d.toolName} ${d.employeeName} ${d.cause} ${d.description} ${d.replacementToolName}`.toLowerCase().includes(t))
      .sort((a, b) => rank(a.status) - rank(b.status) || b.createdAt.localeCompare(a.createdAt));
  }, [damages, q]);
  const shownClears = useMemo(() => {
    const t = q.trim().toLowerCase();
    return clears.filter(c => !t || `${c.clearanceNo} ${c.employeeName} ${c.employeeEmpId} ${c.reason} ${c.items.map(i => i.toolName).join(' ')}`.toLowerCase().includes(t));
  }, [clears, q]);

  const goodTools = tools.filter(t => t.condition === 'Good' && t.available > 0);
  const suggest = (d: Damage) => {
    const old = tools.find(t => t.id === d.toolId);
    const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2));
    const ow = words(d.toolName);
    const score = (t: Tool) => (old && t.category === old.category ? 2 : 0) + [...words(t.name)].filter(w => ow.has(w)).length;
    return goodTools.filter(t => t.id !== d.toolId).sort((a, b) => score(b) - score(a));
  };

  // ── actions ──
  const call = async (fn: () => Promise<void>) => { setSaving(true); try { await fn(); } catch (e: any) { alert(e?.message || 'Could not save'); } finally { setSaving(false); } };
  const saveRaise = () => raise && call(async () => {
    if (!raise.loanId) return alert('Select the tool that is damaged.');
    if (!raise.cause) return alert('Select the cause.');
    if (!raise.description.trim()) return alert('Describe the damage.');
    const d = await apiFetch('/api/tool-damage', { method: 'POST', body: JSON.stringify(raise) });
    setDamages(x => [d, ...x]); setRaise(null); setTab('damage');
  });
  const saveApprove = () => approve && call(async () => {
    if (approve.d.cause !== 'Lost / stolen' && !approve.disposition) return alert('Choose: send for repair or scrap.');
    const r = await apiFetch(`/api/tool-damage/${approve.d.id}/decision`, { method: 'POST', body: JSON.stringify({ decision: 'Approved', disposition: approve.disposition, replacementToolId: approve.toolId, comment: approve.comment.trim() }) });
    if (r.warning) alert(r.warning);
    setApprove(null); await load();
  });
  const saveReject = () => reject && call(async () => {
    if (!reject.comment.trim()) return alert('Give a reason.');
    const r = await apiFetch(`/api/tool-damage/${reject.d.id}/decision`, { method: 'POST', body: JSON.stringify({ decision: 'Rejected', comment: reject.comment.trim() }) });
    setDamages(x => x.map(d => d.id === r.id ? r : d)); setReject(null);
  });
  const saveReplace = () => replace && call(async () => {
    if (!replace.toolId) return alert('Select the new tool.');
    await apiFetch(`/api/tool-damage/${replace.d.id}/replace`, { method: 'POST', body: JSON.stringify({ toolId: replace.toolId }) });
    setReplace(null); await load();
  });
  const saveClose = () => closeD && call(async () => {
    if (!closeD.comment.trim()) return alert('Give a reason.');
    const r = await apiFetch(`/api/tool-damage/${closeD.d.id}/close`, { method: 'POST', body: JSON.stringify({ comment: closeD.comment.trim() }) });
    setDamages(x => x.map(d => d.id === r.id ? r : d)); setCloseD(null);
  });
  const delDamage = (d: Damage) => window.confirm(`Delete damage slip ${d.reportNo}?`) && call(async () => {
    await apiFetch(`/api/tool-damage/${d.id}`, { method: 'DELETE' }); setDamages(x => x.filter(y => y.id !== d.id));
  });
  const openClearance = (h: Holder) => {
    const e = empOf(h.empId, h.name); const m = me();
    const all = holders.find(x => x.key === h.key) || h;
    setClr({ h: all, reason: e?.status === 'resigned' ? 'Resignation' : 'Resignation', lastWorkingDay: todayIso(), clearanceDate: todayIso(), receivedByName: m?.name || user?.name || '',
      inspectedByName: m?.name || user?.name || '', storageLocation: 'E&I Store', remarks: '', items: Object.fromEntries(all.loans.map(l => [l.id, { conditionIn: 'Good', remarks: '' }])) });
  };
  const saveClearance = () => clr && call(async () => {
    const bad = clr.h.loans.find(l => clr.items[l.id].conditionIn !== 'Good' && !clr.items[l.id].remarks.trim());
    if (bad) return alert(`Describe the problem with ${bad.toolName}.`);
    if (!clr.receivedByName || !clr.inspectedByName) return alert('Select who received and who inspected the tools.');
    if (!window.confirm(`Record clearance for ${clr.h.name}: ${clr.h.loans.length} tool(s) handed back?`)) return;
    const c = await apiFetch('/api/tool-clearance', { method: 'POST', body: JSON.stringify({
      employeeEmpId: clr.h.empId, employeeName: clr.h.name, reason: clr.reason, lastWorkingDay: clr.lastWorkingDay, clearanceDate: clr.clearanceDate,
      receivedByName: clr.receivedByName, inspectedByName: clr.inspectedByName, storageLocation: clr.storageLocation, remarks: clr.remarks,
      items: clr.h.loans.map(l => ({ loanId: l.id, conditionIn: clr.items[l.id].conditionIn, remarks: clr.items[l.id].remarks.trim() })),
    }) });
    setClr(null); await load(); setTab('clearance'); printClearance(c);
  });
  const delClearance = (c: Clearance) => window.confirm(`Delete clearance record ${c.clearanceNo}? (The tool returns stay in the Tools Log.)`) && call(async () => {
    await apiFetch(`/api/tool-clearance/${c.id}`, { method: 'DELETE' }); setClears(x => x.filter(y => y.id !== c.id));
  });

  // ── prints ──
  const printCustody = (h: Holder) => {
    const e = empOf(h.empId, h.name);
    printDoc(`Tool custody — ${h.name}`, `<h2>Tool Custody Acknowledgement</h2><div class="sub">E&amp;I Department · printed ${fmtDT(new Date().toISOString())}</div>
      <table class="kv"><tr><th>Employee</th><td>${esc(h.name)}${h.empId ? ` (${esc(h.empId)})` : ''}</td></tr><tr><th>Designation</th><td>${esc(e?.designation || '')}</td></tr>
      <tr><th>Shift</th><td>${esc([...new Set(h.loans.map(l => l.shift).filter(Boolean))].join(', '))}</td></tr></table>
      <table><tr><th>#</th><th>Code</th><th>Tool</th><th>Qty</th><th>Accessories</th><th>Type</th><th>Issued on</th><th>Ref</th></tr>
      ${h.loans.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.toolCode)}</td><td>${esc(l.toolName)}</td><td>${l.quantity}</td><td>${esc(l.accessories)}</td><td>${isPerm(l) ? 'Permanent' : `Temporary — return by ${fmtD(l.expectedReturn)}`}</td><td>${fmtD(l.issueDate)}</td><td>${esc(l.loanNo)}</td></tr>`).join('')}</table>
      <div class="note">I have received the above tools in good condition. I will use them only for company work, report any damage or loss immediately through a damage slip,
      and hand all of them back to the E&amp;I Manager / Deputy Manager before my last working day (resignation, transfer or end of contract).</div>
      <div class="sig"><div>Employee signature</div><div>Issued by</div><div>Manager / Deputy Manager</div></div>`);
  };
  const printDamage = (d: Damage) => {
    const row = (k: string, v: any) => `<tr><th>${k}</th><td>${esc(v) || '&nbsp;'}</td></tr>`;
    printDoc(d.reportNo, `<h2>Tool Damage / Replacement Slip — ${esc(d.reportNo)}</h2><div class="sub">E&amp;I Department · printed ${fmtDT(new Date().toISOString())}</div>
      <div class="sec">Tool</div><table class="kv">${row('Tool', `${d.toolCode ? d.toolCode + ' · ' : ''}${d.toolName}`)}${row('Quantity', d.quantity)}${row('Issue ref', d.loanNo)}</table>
      <div class="sec">Damage</div><table class="kv">${row('Held by', `${d.employeeName}${d.employeeEmpId ? ` (${d.employeeEmpId})` : ''}`)}${row('Date of damage', fmtD(d.damageDate))}${row('Cause', d.cause)}
        ${row('Description', d.description)}${row('Work location', d.workLocation)}${row('Replacement requested', d.replacementNeeded ? 'Yes' : 'No')}${row('Raised by', nameOnly(d.raisedBy))}</table>
      <div class="sec">Approval</div><table class="kv">${row('Status', DSTAT[d.status]?.t || d.status)}${row('Decided by', d.decidedBy ? `${nameOnly(d.decidedBy)} · ${fmtDT(d.decidedAt)}` : '')}
        ${row('Old tool', d.disposition)}${row('Comment', d.decisionComment)}${row('New tool issued', d.replacementLoanNo ? `${d.replacementToolCode} · ${d.replacementToolName} (${d.replacementLoanNo}) on ${fmtD(d.replacedAt)}` : '')}</table>
      <div class="sig"><div>Employee</div><div>Raised by</div><div>Approved by (Manager / Deputy)</div><div>New tool received by</div></div>`);
  };
  const printClearance = (c: Clearance) => {
    printDoc(c.clearanceNo, `<h2>Tool Clearance Certificate — ${esc(c.clearanceNo)}</h2><div class="sub">E&amp;I Department · printed ${fmtDT(new Date().toISOString())}</div>
      <table class="kv"><tr><th>Employee</th><td>${esc(c.employeeName)}${c.employeeEmpId ? ` (${esc(c.employeeEmpId)})` : ''}</td></tr><tr><th>Reason</th><td>${esc(c.reason)}</td></tr>
      <tr><th>Last working day</th><td>${fmtD(c.lastWorkingDay)}</td></tr><tr><th>Handed over on</th><td>${fmtD(c.clearanceDate)}</td></tr>
      <tr><th>Received by / inspected by</th><td>${esc(c.receivedByName)} / ${esc(c.inspectedByName)}</td></tr><tr><th>Kept at</th><td>${esc(c.storageLocation)}</td></tr>
      <tr><th>Result</th><td><b>${esc(c.result)}</b>${c.remarks ? ` — ${esc(c.remarks)}` : ''}</td></tr></table>
      <table><tr><th>#</th><th>Code</th><th>Tool</th><th>Qty</th><th>Type</th><th>Condition</th><th>Remarks</th></tr>
      ${c.items.map((i, n) => `<tr><td>${n + 1}</td><td>${esc(i.toolCode)}</td><td>${esc(i.toolName)}</td><td>${i.quantityReturned} of ${i.quantity}</td><td>${esc(i.handover)}</td><td>${esc(i.conditionIn)}</td><td>${esc(i.remarks)}</td></tr>`).join('')}</table>
      <div class="note">All E&amp;I tools issued to the above employee have been handed back${c.result === 'Cleared' ? ' in good condition' : ' — see remarks for damaged / missing items'}. Nothing further is pending from the E&amp;I tool store.</div>
      <div class="sig"><div>Employee</div><div>Received by</div><div>Inspected by</div><div>Manager / Deputy Manager</div></div>`);
  };
  const exportXlsx = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(holders.flatMap(h => h.loans.map(l => ({
      'Employee': h.name, 'Emp ID': h.empId, 'Designation': empOf(h.empId, h.name)?.designation || '', 'Employee status': empOf(h.empId, h.name)?.status || '',
      'Tool code': l.toolCode, 'Tool': l.toolName, 'Qty': l.quantity, 'Accessories': l.accessories, 'Type': isPerm(l) ? 'Permanent' : 'Temporary', 'Shift': l.shift || '',
      'Issued on': l.issueDate, 'Return by': isPerm(l) ? '' : l.expectedReturn, 'Ref': l.loanNo,
    })))), 'Custody');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(damages.map(d => ({
      'Slip': d.reportNo, 'Date': d.damageDate, 'Employee': d.employeeName, 'Emp ID': d.employeeEmpId, 'Tool code': d.toolCode, 'Tool': d.toolName, 'Cause': d.cause, 'Description': d.description,
      'Status': d.status, 'Decided by': nameOnly(d.decidedBy), 'Old tool': d.disposition, 'Comment': d.decisionComment, 'New tool': d.replacementLoanNo ? `${d.replacementToolCode} ${d.replacementToolName}` : '', 'New issue ref': d.replacementLoanNo,
    }))), 'Damage slips');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(clears.flatMap(c => c.items.map(i => ({
      'Clearance': c.clearanceNo, 'Employee': c.employeeName, 'Emp ID': c.employeeEmpId, 'Reason': c.reason, 'Last working day': c.lastWorkingDay, 'Handed over': c.clearanceDate,
      'Tool code': i.toolCode, 'Tool': i.toolName, 'Qty': i.quantity, 'Returned': i.quantityReturned, 'Condition': i.conditionIn, 'Remarks': i.remarks, 'Result': c.result,
    })))), 'Clearances');
    XLSX.writeFile(wb, `Tool_Custody_${todayIso()}.xlsx`);
  };

  // ── styles ──
  const inp: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '8px 10px', fontSize: 13, border: '1px solid #CBD5E1', borderRadius: 8, background: '#fff', color: '#1E293B' };
  const lbl: React.CSSProperties = { fontSize: 11, fontWeight: 700, color: '#475569', marginBottom: 4, display: 'block' };
  const btn = (bg: string, bd: string, c: string): React.CSSProperties => ({ padding: '4px 9px', borderRadius: 6, border: `1px solid ${bd}`, background: bg, color: c, fontWeight: 700, fontSize: 11, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' });
  const iconBtn: React.CSSProperties = { padding: '4px 7px', borderRadius: 6, border: '1px solid #E2E8F0', background: '#fff', color: '#64748B', cursor: 'pointer', display: 'inline-flex', alignItems: 'center' };
  const chip = (t: string, bg: string, c: string) => <span style={{ display: 'inline-block', padding: '2px 8px', borderRadius: 10, fontSize: 10, fontWeight: 700, background: bg, color: c, whiteSpace: 'nowrap' }}>{t}</span>;
  const empSelect = (value: string, onChange: (v: string) => void) => (
    <select style={inp} value={value} onChange={e => onChange(e.target.value)}>
      <option value="">Select employee</option>
      {value && !activeEmps.some(e => e.name === value) && <option value={value}>{value}</option>}
      {activeEmps.map(e => <option key={e.id} value={e.name}>{e.name} — {e.designation || 'Employee'} ({e.empId})</option>)}
    </select>
  );
  const modal = (onClose: () => void, width: number, title: string, sub: string, children: React.ReactNode, onSave: () => void, label: string, color?: string) => (
    <div className="modal-overlay" onClick={() => !saving && onClose()}>
      <div className="glass-card" onClick={e => e.stopPropagation()} style={{ width: `min(${width}px, 95vw)`, padding: 22, maxHeight: '92vh', overflowY: 'auto' }}>
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <div style={{ fontSize: 16, fontWeight: 800, color: '#1E293B' }}>{title}</div>
          <button onClick={onClose} style={{ marginLeft: 'auto', border: 'none', background: 'none', cursor: 'pointer', color: '#64748B' }}><X size={18}/></button>
        </div>
        {sub && <div style={{ fontSize: 12, color: '#64748B', marginTop: 2, marginBottom: 12 }}>{sub}</div>}
        {children}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
          <button className="btn-secondary" onClick={onClose} disabled={saving} style={{ fontSize: 13 }}>Cancel</button>
          <button className="btn-primary" onClick={onSave} disabled={saving} style={{ fontSize: 13, ...(color ? { background: color, borderColor: color } : {}) }}>{saving ? 'Saving…' : label}</button>
        </div>
      </div>
    </div>
  );
  const toolOptions = (list: Tool[]) => list.map(t => <option key={t.id} value={t.id}>{t.toolCode} · {t.name}{t.make ? ` (${t.make})` : ''} — {t.available} available</option>);
  const note = (bg: string, bd: string, c: string, children: React.ReactNode) => <div style={{ marginTop: 10, fontSize: 12, padding: '8px 10px', borderRadius: 8, background: bg, border: `1px solid ${bd}`, color: c }}>{children}</div>;

  const tabs: [Tab, string, number][] = [['custody', 'Employee custody', stats.holders], ['damage', 'Damage / replacement slips', damages.length], ['clearance', 'Clearances', clears.length]];
  const raiseLoan = raise ? loans.find(l => l.id === raise.loanId) : undefined;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="glass-card" style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ width: 42, height: 42, borderRadius: 12, background: '#F5F3FF', color: '#7C3AED', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><UserCheck size={22}/></div>
        <div>
          <div style={{ fontSize: 17, fontWeight: 800, color: '#1E293B' }}>Tool Custody</div>
          <div style={{ fontSize: 12, color: '#64748B' }}>Tools each employee holds for shift work · damage &amp; replacement slips · handover on resignation</div>
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn-secondary" onClick={exportXlsx} style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}><Download size={14}/> Excel</button>
          <button className="btn-secondary" onClick={() => navigate('/tools-log')} style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}><Hammer size={14}/> Tools Log</button>
          {canWrite && <button className="btn-primary" onClick={() => openRaise()} style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 6, background: '#DC2626', borderColor: '#DC2626' }}><ShieldAlert size={14}/> Report damaged tool</button>}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
        {([
          ['custody', stats.holders, 'Employees holding tools', `${stats.perm + stats.temp} tools out`, '#7C3AED'],
          ['custody', stats.perm, 'Permanent (shift kit)', `${stats.temp} temporary issues`, '#4F46E5'],
          ['damage', stats.pending, 'Damage slips to approve', 'Manager / Deputy', '#D97706'],
          ['damage', stats.awaitingNew, 'Approved — new tool pending', 'issue the replacement', '#2563EB'],
          ['damage', stats.damagedYear, `Damaged / lost in ${todayIso().slice(0, 4)}`, 'approved + pending slips', '#DC2626'],
        ] as [Tab, number, string, string, string][]).map(([k, n, t, sub, c], i) => (
          <div key={i} className="glass-card" onClick={() => setTab(k)} style={{ padding: '12px 16px', borderTop: `3px solid ${c}`, cursor: 'pointer' }}>
            <div style={{ fontSize: 26, fontWeight: 900, color: c, lineHeight: 1.1 }}>{n}</div>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#334155' }}>{t}</div>
            <div style={{ fontSize: 11, color: '#94A3B8' }}>{sub}</div>
          </div>
        ))}
      </div>

      {resignedHolders.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 14px', borderRadius: 10, background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', fontSize: 13, flexWrap: 'wrap' }}>
          <AlertTriangle size={15}/> <b>Resigned but still holding tools:</b> {resignedHolders.map(h => `${h.name} (${h.loans.length})`).join(', ')}
          {isManager && <span style={{ color: '#7F1D1D' }}>— use <b>Clearance</b> to take the tools back.</span>}
        </div>
      )}
      {isManager && stats.pending > 0 && tab !== 'damage' && (
        <div onClick={() => setTab('damage')} style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8, padding: '9px 14px', borderRadius: 10, background: '#FFFBEB', border: '1px solid #FCD34D', color: '#92400E', fontSize: 13 }}>
          <ShieldAlert size={15}/> <b>{stats.pending}</b> damage slip{stats.pending > 1 ? 's' : ''} waiting for your approval — click to review
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 3, background: '#F1F5F9', padding: 3, borderRadius: 9, flexWrap: 'wrap' }}>
          {tabs.map(([k, label, n]) => (
            <button key={k} onClick={() => setTab(k)} style={{ padding: '6px 14px', borderRadius: 7, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 700,
              background: tab === k ? '#fff' : 'transparent', color: tab === k ? '#1E293B' : '#64748B', boxShadow: tab === k ? '0 1px 3px rgba(0,0,0,0.1)' : 'none' }}>
              {label} <span style={{ color: k === 'damage' && stats.pending ? '#D97706' : '#94A3B8' }}>{n}</span>
            </button>
          ))}
        </div>
        {tab === 'custody' && <label style={{ fontSize: 12, color: '#475569', display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}><input type="checkbox" checked={permOnly} onChange={e => setPermOnly(e.target.checked)}/> Permanent (shift kit) only</label>}
        <div style={{ position: 'relative', marginLeft: 'auto', minWidth: 260 }}>
          <Search size={13} style={{ position: 'absolute', left: 10, top: 10, color: '#94A3B8' }}/>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search employee, tool, slip no…" style={{ ...inp, height: 34, padding: '0 10px 0 28px' }}/>
        </div>
      </div>

      {loading ? <div className="glass-card" style={{ padding: 32, textAlign: 'center', color: '#64748B' }}>Loading…</div>
      : error ? <div className="glass-card" style={{ padding: 32, textAlign: 'center', color: '#B91C1C' }}>{error}</div>
      : tab === 'custody' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {shownHolders.length === 0 && <div className="glass-card" style={{ padding: 32, textAlign: 'center', color: '#94A3B8' }}>No employee is holding {permOnly ? 'permanent ' : ''}tools{q ? ' that match the search' : ''}. Issue tools from the Tools Log — choose <b>Permanent — shift custody</b>.</div>}
          {shownHolders.map(h => {
            const e = empOf(h.empId, h.name); const resigned = e?.status === 'resigned';
            const dmg = damagesOf(h); const shifts = [...new Set(h.loans.map(l => l.shift).filter(Boolean))];
            return (
              <div key={h.key} className="glass-card" style={{ padding: 0, overflow: 'hidden', border: resigned ? '1.5px solid #FCA5A5' : undefined }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', background: resigned ? '#FEF2F2' : '#F8FAFC', borderBottom: '1px solid #E5E7EB', flexWrap: 'wrap' }}>
                  <div style={{ width: 36, height: 36, borderRadius: '50%', background: resigned ? '#FECACA' : '#EDE9FE', color: resigned ? '#B91C1C' : '#6D28D9', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800 }}>{nameOnly(h.name).replace(/^(mr|mrs|ms)\.?\s*/i, '').charAt(0).toUpperCase()}</div>
                  <div style={{ minWidth: 200 }}>
                    <div style={{ fontWeight: 800, color: '#1E293B', fontSize: 14 }}>{h.name} {resigned && chip('Resigned — tools pending handover', '#FEE2E2', '#B91C1C')}</div>
                    <div style={{ fontSize: 11, color: '#64748B' }}>{[h.empId, e?.designation, shifts.length ? `Shift ${shifts.join(', ')}` : ''].filter(Boolean).join(' · ')}</div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {chip(`${h.loans.filter(isPerm).length} permanent`, '#EDE9FE', '#6D28D9')}
                    {h.loans.some(l => !isPerm(l)) && chip(`${h.loans.filter(l => !isPerm(l)).length} temporary`, '#DBEAFE', '#1D4ED8')}
                    {dmg.length > 0 && chip(`${dmg.filter(d => d.status !== 'Rejected').length} damage slip${dmg.length > 1 ? 's' : ''}`, '#FEE2E2', '#B91C1C')}
                  </div>
                  <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
                    <button onClick={() => printCustody(h)} style={btn('#fff', '#E2E8F0', '#475569')} title="Custody acknowledgement for the employee to sign"><Printer size={11}/> Custody list</button>
                    {isManager && <button onClick={() => openClearance(h)} style={btn(resigned ? '#DC2626' : '#fff', resigned ? '#DC2626' : '#FCA5A5', resigned ? '#fff' : '#B91C1C')} title="Employee hands back all tools (resignation / transfer)"><LogOut size={11}/> Clearance</button>}
                  </div>
                </div>
                <table className="data-table" style={{ fontSize: 12, width: '100%', tableLayout: 'fixed' }}>
                  <colgroup><col style={{ width: '9%' }}/><col style={{ width: '27%' }}/><col style={{ width: '6%' }}/><col style={{ width: '18%' }}/><col style={{ width: '15%' }}/><col style={{ width: '12%' }}/><col style={{ width: '13%' }}/></colgroup>
                  <thead><tr><th>Code</th><th>Tool</th><th>Qty</th><th>Accessories</th><th>Type</th><th>Since</th><th>Action</th></tr></thead>
                  <tbody>{h.loans.map(l => {
                    const pend = damages.find(d => d.loanId === l.id && d.status === 'Pending');
                    return (
                      <tr key={l.id}>
                        <td style={{ fontFamily: 'monospace', color: '#64748B' }}>{l.toolCode || '—'}</td>
                        <td style={{ wordBreak: 'break-word' }}><div style={{ fontWeight: 700, color: '#1E293B' }}>{l.toolName}</div><div style={{ fontSize: 10, color: '#94A3B8' }}>{l.loanNo}{l.purpose ? ` · ${l.purpose}` : ''}</div></td>
                        <td>{l.quantity}</td>
                        <td style={{ wordBreak: 'break-word', color: '#475569' }}>{l.accessories || '—'}</td>
                        <td>{isPerm(l) ? chip(`Permanent${l.shift ? ` · ${l.shift === 'General' ? 'Gen' : l.shift}` : ''}`, '#EDE9FE', '#6D28D9') : <>{chip('Temporary', '#DBEAFE', '#1D4ED8')}<div style={{ fontSize: 10, color: l.expectedReturn < todayIso() ? '#DC2626' : '#94A3B8', marginTop: 2 }}>back by {fmtD(l.expectedReturn)}</div></>}</td>
                        <td><div>{fmtD(l.issueDate)}</div><div style={{ fontSize: 10, color: '#94A3B8' }}>{daysBetween(l.issueDate, todayIso())} days</div></td>
                        <td>{pend ? <span style={{ fontSize: 11, color: '#B45309', fontWeight: 700 }}>{pend.reportNo} pending</span>
                          : canWrite && <button onClick={() => openRaise(l.id)} style={btn('#FEF2F2', '#FCA5A5', '#B91C1C')}><ShieldAlert size={11}/> Damaged</button>}</td>
                      </tr>
                    );
                  })}</tbody>
                </table>
              </div>
            );
          })}
        </div>
      ) : tab === 'damage' ? (
        <div className="glass-card" style={{ padding: 0, overflow: 'auto' }}>
          <table className="data-table" style={{ fontSize: 12, minWidth: 1100, width: '100%', tableLayout: 'fixed' }}>
            <colgroup><col style={{ width: '2%' }}/><col style={{ width: '10%' }}/><col style={{ width: '16%' }}/><col style={{ width: '13%' }}/><col style={{ width: '20%' }}/><col style={{ width: '11%' }}/><col style={{ width: '15%' }}/><col style={{ width: '13%' }}/></colgroup>
            <thead><tr><th></th><th>Slip / date</th><th>Tool</th><th>Held by</th><th>Cause · description</th><th>Status</th><th>Decision · new tool</th><th>Actions</th></tr></thead>
            <tbody>
              {shownDamages.map(d => {
                const s = DSTAT[d.status]; const isOpen = openRow === d.id;
                const mine = !!user && (d.raisedBy || '').includes(`(${user.email})`);
                return (
                  <Fragment key={d.id}>
                    <tr style={{ background: d.status === 'Pending' ? '#FFFBEB' : undefined }}>
                      <td><button onClick={() => setOpenRow(isOpen ? null : d.id)} style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#94A3B8', padding: 0 }}>{isOpen ? <ChevronDown size={14}/> : <ChevronRight size={14}/>}</button></td>
                      <td><div style={{ fontWeight: 800, color: '#DC2626', fontFamily: 'monospace' }}>{d.reportNo}</div><div style={{ fontSize: 11, color: '#94A3B8' }}>{fmtD(d.damageDate)}</div></td>
                      <td style={{ wordBreak: 'break-word' }}><div style={{ fontWeight: 700, color: '#1E293B' }}>{d.toolName}{d.quantity > 1 ? ` × ${d.quantity}` : ''}</div><div style={{ fontSize: 11, color: '#64748B' }}>{d.toolCode} · {d.loanNo}</div></td>
                      <td style={{ wordBreak: 'break-word' }}><div style={{ fontWeight: 700 }}>{d.employeeName}</div><div style={{ fontSize: 11, color: '#64748B' }}>{d.employeeEmpId}</div></td>
                      <td style={{ wordBreak: 'break-word' }}><div style={{ fontWeight: 700, color: d.cause === 'Lost / stolen' ? '#7F1D1D' : '#B91C1C' }}>{d.cause}</div><div style={{ fontSize: 11, color: '#475569' }}>{d.description}</div>
                        <div style={{ fontSize: 10, color: '#94A3B8' }}>raised by {nameOnly(d.raisedBy)}{d.workLocation ? ` · ${d.workLocation}` : ''}</div></td>
                      <td><span style={{ display: 'inline-block', padding: '3px 9px', borderRadius: 12, fontSize: 11, fontWeight: 700, background: s.bg, color: s.c, lineHeight: 1.3 }}>{s.t}</span></td>
                      <td style={{ wordBreak: 'break-word' }}>
                        {d.status === 'Pending' ? <span style={{ color: '#B45309' }}>Waiting for Manager / Deputy{d.replacementNeeded ? ' · replacement requested' : ''}</span> : <>
                          <div style={{ color: '#334155' }}>{d.status === 'Rejected' ? 'Rejected' : d.disposition} · {nameOnly(d.decidedBy)}</div>
                          {d.decisionComment && <div style={{ fontSize: 11, color: '#94A3B8', fontStyle: 'italic' }}>“{d.decisionComment}”</div>}
                          {d.replacementLoanNo && <div style={{ fontSize: 11, color: '#15803D', fontWeight: 700 }}>New: {d.replacementToolCode} {d.replacementToolName} ({d.replacementLoanNo})</div>}
                        </>}
                      </td>
                      <td><div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                        {d.status === 'Pending' && isManager && <>
                          <button onClick={() => setApprove({ d, disposition: d.cause === 'Lost / stolen' ? 'Written off (lost)' : '', toolId: d.replacementNeeded ? (suggest(d)[0]?.id || '') : '', comment: '' })} style={btn('#F0FDF4', '#86EFAC', '#15803D')}>✓ Approve</button>
                          <button onClick={() => setReject({ d, comment: '' })} style={btn('#FEF2F2', '#FCA5A5', '#B91C1C')}>✕ Reject</button>
                        </>}
                        {d.status === 'Approved' && isManager && <>
                          <button onClick={() => setReplace({ d, toolId: suggest(d)[0]?.id || '' })} style={btn('#EFF6FF', '#93C5FD', '#1D4ED8')}><PackagePlus size={11}/> Issue new</button>
                          <button onClick={() => setCloseD({ d, comment: '' })} style={btn('#fff', '#E2E8F0', '#64748B')}>Close</button>
                        </>}
                        <button title="Print slip" onClick={() => printDamage(d)} style={iconBtn}><Printer size={12}/></button>
                        {((d.status === 'Pending' && mine) || (isManager && ['Pending', 'Rejected'].includes(d.status))) && <button title="Delete" onClick={() => delDamage(d)} style={{ ...iconBtn, color: '#DC2626', borderColor: '#FECACA' }}><Trash2 size={12}/></button>}
                      </div></td>
                    </tr>
                    {isOpen && <tr><td></td><td colSpan={7} style={{ background: '#F8FAFC', padding: '8px 12px' }}>
                      {(d.history || []).slice().reverse().map((x, i) => <div key={i} style={{ fontSize: 12, color: '#334155', padding: '2px 0' }}><span style={{ color: '#94A3B8', display: 'inline-block', minWidth: 130 }}>{fmtDT(x.at)}</span><b>{x.action}</b> by {nameOnly(x.by)}{x.comment ? ` — ${x.comment}` : ''}</div>)}
                    </td></tr>}
                  </Fragment>
                );
              })}
              {shownDamages.length === 0 && <tr><td colSpan={8} style={{ padding: 32, textAlign: 'center', color: '#94A3B8' }}>No damage slips.</td></tr>}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="glass-card" style={{ padding: 0, overflow: 'auto' }}>
          <table className="data-table" style={{ fontSize: 12, minWidth: 900, width: '100%', tableLayout: 'fixed' }}>
            <colgroup><col style={{ width: '11%' }}/><col style={{ width: '17%' }}/><col style={{ width: '12%' }}/><col style={{ width: '32%' }}/><col style={{ width: '16%' }}/><col style={{ width: '12%' }}/></colgroup>
            <thead><tr><th>Clearance</th><th>Employee</th><th>Reason</th><th>Tools handed back</th><th>Received · inspected</th><th>Actions</th></tr></thead>
            <tbody>
              {shownClears.map(c => (
                <tr key={c.id}>
                  <td><div style={{ fontWeight: 800, color: '#7C3AED', fontFamily: 'monospace' }}>{c.clearanceNo}</div><div style={{ fontSize: 11, color: '#94A3B8' }}>{fmtD(c.clearanceDate)}</div></td>
                  <td><div style={{ fontWeight: 700 }}>{c.employeeName}</div><div style={{ fontSize: 11, color: '#64748B' }}>{c.employeeEmpId}</div></td>
                  <td><div>{c.reason}</div><div style={{ fontSize: 11, color: '#94A3B8' }}>LWD {fmtD(c.lastWorkingDay)}</div></td>
                  <td style={{ wordBreak: 'break-word' }}>
                    <div style={{ marginBottom: 3 }}>{chip(c.result, c.result === 'Cleared' ? '#DCFCE7' : '#FEF3C7', c.result === 'Cleared' ? '#15803D' : '#B45309')}</div>
                    {c.items.map((i, n) => <div key={n} style={{ fontSize: 11, color: '#334155' }}>{i.toolCode} {i.toolName}{i.quantity > 1 ? ` × ${i.quantity}` : ''} — <b style={{ color: COND_COLOR[i.conditionIn] }}>{i.conditionIn}</b>{i.conditionIn !== 'Good' && i.remarks ? ` (${i.remarks})` : ''}</div>)}
                  </td>
                  <td><div>{c.receivedByName}</div><div style={{ fontSize: 11, color: '#64748B' }}>{c.inspectedByName} · {c.storageLocation}</div></td>
                  <td><div style={{ display: 'flex', gap: 5 }}>
                    <button onClick={() => printClearance(c)} style={btn('#fff', '#E2E8F0', '#475569')}><Printer size={11}/> Certificate</button>
                    {isManager && <button title="Delete" onClick={() => delClearance(c)} style={{ ...iconBtn, color: '#DC2626', borderColor: '#FECACA' }}><Trash2 size={12}/></button>}
                  </div></td>
                </tr>
              ))}
              {shownClears.length === 0 && <tr><td colSpan={6} style={{ padding: 32, textAlign: 'center', color: '#94A3B8' }}>No clearances yet. When an employee resigns, open <b>Employee custody</b> and click <b>Clearance</b>.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {/* Raise damage slip */}
      {raise && modal(() => setRaise(null), 600, 'Damage / replacement slip', 'The tool holder (or engineer) reports the damage. The Manager / Deputy Manager approves it and issues the new tool.', <>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <label style={{ gridColumn: '1 / -1' }}><span style={lbl}>Damaged tool *</span>
            <select style={inp} value={raise.loanId} onChange={e => { const l = loans.find(x => x.id === e.target.value); setRaise(r => r && { ...r, loanId: e.target.value, workLocation: r.workLocation || l?.workLocation || '' }); }}>
              <option value="">Select the tool (who holds it)</option>
              {holders.map(h => <optgroup key={h.key} label={`${h.name}${h.empId ? ` (${h.empId})` : ''}`}>
                {h.loans.map(l => <option key={l.id} value={l.id} disabled={damages.some(d => d.loanId === l.id && d.status === 'Pending')}>{l.toolCode} · {l.toolName}{l.quantity > 1 ? ` × ${l.quantity}` : ''} — {isPerm(l) ? 'permanent' : 'temporary'}</option>)}
              </optgroup>)}
            </select></label>
          {raiseLoan && <div style={{ gridColumn: '1 / -1', fontSize: 12, color: '#475569', marginTop: -6 }}>Held by <b>{raiseLoan.issuedToName}</b> since {fmtD(raiseLoan.issueDate)}{raiseLoan.accessories ? ` · with ${raiseLoan.accessories}` : ''}</div>}
          <label><span style={lbl}>Date of damage</span><input style={inp} type="date" max={todayIso()} value={raise.damageDate} onChange={e => setRaise(r => r && { ...r, damageDate: e.target.value })}/></label>
          <label><span style={lbl}>Cause *</span><select style={inp} value={raise.cause} onChange={e => setRaise(r => r && { ...r, cause: e.target.value })}><option value="">Select</option>{CAUSES.map(c => <option key={c}>{c}</option>)}</select></label>
          <label style={{ gridColumn: '1 / -1' }}><span style={lbl}>What happened? *</span><textarea rows={3} style={{ ...inp, fontFamily: 'inherit', resize: 'vertical' }} value={raise.description} onChange={e => setRaise(r => r && { ...r, description: e.target.value })} placeholder="e.g. Clamp jaw cracked when it fell from the cable tray at Furnace burner panel; display working"/></label>
          <label><span style={lbl}>Where</span><input style={inp} value={raise.workLocation} onChange={e => setRaise(r => r && { ...r, workLocation: e.target.value })} placeholder="e.g. Furnace"/></label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#334155', marginTop: 18 }}><input type="checkbox" checked={raise.replacementNeeded} onChange={e => setRaise(r => r && { ...r, replacementNeeded: e.target.checked })}/> New tool needed (replacement)</label>
        </div>
        {!isManager && note('#FFFBEB', '#FCD34D', '#92400E', 'This slip goes to the Manager / Deputy Manager. Keep the damaged tool until it is approved — hand it over when you receive the new one.')}
      </>, saveRaise, isManager ? 'Raise slip' : 'Send for approval', '#DC2626')}

      {/* Approve */}
      {approve && modal(() => setApprove(null), 560, `Approve ${approve.d.reportNo}`, `${approve.d.toolName} · held by ${approve.d.employeeName} · ${approve.d.cause}`, <>
        <div style={{ fontSize: 12, color: '#475569', marginBottom: 10, fontStyle: 'italic' }}>“{approve.d.description}”</div>
        <div style={{ display: 'grid', gap: 12 }}>
          <div><span style={lbl}>Damaged tool *</span>
            {approve.d.cause === 'Lost / stolen' ? <div style={{ fontSize: 13, color: '#7F1D1D', fontWeight: 700 }}>Written off (lost) — removed from the stock</div> : (
              <div style={{ display: 'flex', gap: 8 }}>
                {[['Send for repair', 'marked “Under repair” in the Tools Master'], ['Scrap', 'removed from the stock / out of service']].map(([k, sub]) => (
                  <button key={k} type="button" onClick={() => setApprove(a => a && { ...a, disposition: k })} style={{ flex: 1, textAlign: 'left', padding: '8px 12px', borderRadius: 9, cursor: 'pointer',
                    border: `1.5px solid ${approve.disposition === k ? '#2563EB' : '#E2E8F0'}`, background: approve.disposition === k ? '#EFF6FF' : '#fff' }}>
                    <div style={{ fontSize: 13, fontWeight: 700, color: '#1E293B' }}>{k}</div><div style={{ fontSize: 11, color: '#64748B' }}>{sub}</div>
                  </button>
                ))}
              </div>)}
          </div>
          <label><span style={lbl}>Give new tool now{approve.d.replacementNeeded ? ' (replacement requested)' : ''}</span>
            <select style={inp} value={approve.toolId} onChange={e => setApprove(a => a && { ...a, toolId: e.target.value })}>
              <option value="">— Not now (issue later / not required) —</option>
              {toolOptions(suggest(approve.d))}
            </select>
            <div style={{ fontSize: 10, color: '#94A3B8', marginTop: 3 }}>New tool not in the list? Add it in the Tools Master first, then use “Issue new” on this slip.</div></label>
          <label><span style={lbl}>Comment</span><input style={inp} value={approve.comment} onChange={e => setApprove(a => a && { ...a, comment: e.target.value })} placeholder="e.g. Genuine wear — replace with new clamp meter"/></label>
        </div>
        {note('#F0FDF4', '#86EFAC', '#166534', <>On approval: {approve.d.loanNo} is closed (tool received back{approve.d.cause === 'Lost / stolen' ? ' — lost' : ''}){approve.toolId ? <>, and the new tool is issued to <b>{approve.d.employeeName}</b> with the same handover type</> : ''}.</>)}
      </>, saveApprove, approve.toolId ? 'Approve & issue new tool' : 'Approve', '#16A34A')}

      {reject && modal(() => setReject(null), 460, `Reject ${reject.d.reportNo}`, `${reject.d.toolName} · ${reject.d.employeeName}`, <>
        <label><span style={lbl}>Reason *</span><input style={inp} autoFocus value={reject.comment} onChange={e => setReject(r => r && { ...r, comment: e.target.value })} placeholder="e.g. Tool checked — working, only needs new test leads"/></label>
      </>, saveReject, 'Reject', '#DC2626')}

      {replace && modal(() => setReplace(null), 520, `Issue new tool — ${replace.d.reportNo}`, `Replacement for ${replace.d.toolName} · to ${replace.d.employeeName}`, <>
        <label><span style={lbl}>New tool *</span><select style={inp} value={replace.toolId} onChange={e => setReplace(r => r && { ...r, toolId: e.target.value })}><option value="">Select</option>{toolOptions(suggest(replace.d))}</select></label>
        {goodTools.length === 0 && note('#FFFBEB', '#FCD34D', '#92400E', 'No tool is available — add the new tool in the Tools Master first.')}
      </>, saveReplace, 'Issue new tool')}

      {closeD && modal(() => setCloseD(null), 460, `Close ${closeD.d.reportNo} without replacement`, `${closeD.d.toolName} · ${closeD.d.employeeName}`, <>
        <label><span style={lbl}>Reason *</span><input style={inp} autoFocus value={closeD.comment} onChange={e => setCloseD(c => c && { ...c, comment: e.target.value })} placeholder="e.g. Repaired tool given back / not needed in this shift"/></label>
      </>, saveClose, 'Close slip')}

      {/* Clearance */}
      {clr && modal(() => setClr(null), 760, `Tool clearance — ${clr.h.name}`, 'Every tool the employee holds must be handed back and inspected. A clearance certificate is printed at the end.', <>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
          <label><span style={lbl}>Reason *</span><select style={inp} value={clr.reason} onChange={e => setClr(c => c && { ...c, reason: e.target.value })}>{REASONS.map(r => <option key={r}>{r}</option>)}</select></label>
          <label><span style={lbl}>Last working day</span><input style={inp} type="date" value={clr.lastWorkingDay} onChange={e => setClr(c => c && { ...c, lastWorkingDay: e.target.value })}/></label>
          <label><span style={lbl}>Handed over on</span><input style={inp} type="date" max={todayIso()} value={clr.clearanceDate} onChange={e => setClr(c => c && { ...c, clearanceDate: e.target.value })}/></label>
          <label><span style={lbl}>Received by *</span>{empSelect(clr.receivedByName, v => setClr(c => c && { ...c, receivedByName: v }))}</label>
          <label><span style={lbl}>Inspected by *</span>{empSelect(clr.inspectedByName, v => setClr(c => c && { ...c, inspectedByName: v }))}</label>
          <label><span style={lbl}>Kept at *</span><input style={inp} list="clr-places" value={clr.storageLocation} onChange={e => setClr(c => c && { ...c, storageLocation: e.target.value })}/><datalist id="clr-places">{TOOL_STORE_PLACES.map(p => <option key={p} value={p}/>)}</datalist></label>
        </div>
        <table className="data-table" style={{ fontSize: 12, width: '100%', marginTop: 14, tableLayout: 'fixed' }}>
          <colgroup><col style={{ width: '38%' }}/><col style={{ width: '20%' }}/><col style={{ width: '42%' }}/></colgroup>
          <thead><tr><th>Tool</th><th>Condition *</th><th>Remarks</th></tr></thead>
          <tbody>{clr.h.loans.map(l => {
            const it = clr.items[l.id]; const set = (k: 'conditionIn' | 'remarks', v: string) => setClr(c => c && { ...c, items: { ...c.items, [l.id]: { ...c.items[l.id], [k]: v } } });
            const pend = damages.find(d => d.loanId === l.id && d.status === 'Pending');
            return <tr key={l.id}>
              <td style={{ wordBreak: 'break-word' }}><div style={{ fontWeight: 700 }}>{l.toolCode} · {l.toolName}{l.quantity > 1 ? ` × ${l.quantity}` : ''}</div><div style={{ fontSize: 10, color: '#94A3B8' }}>{isPerm(l) ? 'Permanent' : 'Temporary'} · since {fmtD(l.issueDate)}{l.accessories ? ` · with ${l.accessories}` : ''}</div>
                {pend && <div style={{ fontSize: 10, color: '#B45309', fontWeight: 700 }}>Damage slip {pend.reportNo} pending — decide it first</div>}</td>
              <td><select style={{ ...inp, padding: '6px 8px', color: COND_COLOR[it.conditionIn], fontWeight: 700 }} value={it.conditionIn} onChange={e => set('conditionIn', e.target.value)}>{COND_IN.map(c => <option key={c}>{c}</option>)}</select></td>
              <td><input style={{ ...inp, padding: '6px 8px' }} value={it.remarks} onChange={e => set('remarks', e.target.value)} placeholder={it.conditionIn === 'Good' ? 'optional' : 'what is wrong / missing? *'}/></td>
            </tr>;
          })}</tbody>
        </table>
        <label style={{ display: 'block', marginTop: 10 }}><span style={lbl}>Remarks</span><input style={inp} value={clr.remarks} onChange={e => setClr(c => c && { ...c, remarks: e.target.value })} placeholder="e.g. Cost of lost multimeter to be recovered from final settlement"/></label>
        {clr.h.loans.some(l => clr.items[l.id].conditionIn !== 'Good') && note('#FFFBEB', '#FCD34D', '#92400E', 'Damaged tools go “Under repair”, lost tools leave the stock in the Tools Master. The certificate shows them as “Cleared with remarks”.')}
      </>, saveClearance, 'Record clearance & print', '#7C3AED')}
    </div>
  );
}

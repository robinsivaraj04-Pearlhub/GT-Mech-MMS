import { useEffect, useMemo, useState } from 'react';
import { HardHat, CalendarDays, Briefcase, ListChecks, History, FileDown, Send, Save, Wand2, Copy, Plus, Trash2, X, CheckCircle2, Mail } from 'lucide-react';
import { apiFetch } from '../utils/api';
import { useAuth } from '../context/AuthContext';
import { useEmployees } from '../context/EmployeeContext';
import { byHierarchy } from '../utils/designationRank';
import { DEPT_NAME } from '../config/dept';
import { PPE_CATEGORIES, PPE_UNITS, PROJECT_PER, SIZE_TYPES, monthLabel, monthsBetween, projectDays, projectQtyOf, ruleText, everyText,
  type PpeItem, type PpeLine, type PpeProjLine, type PpeRequest } from '../config/ppe';
import { buildPpePdf, ppeFileName } from '../utils/ppePDF';

// Safety → PPE Requests: PPE master list for E&I, monthly PPE per employee, project PPE (manpower × duration),
// PDF + e-mail to the Safety team.

type Tab = 'monthly' | 'project' | 'master' | 'history';
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const todayIso = () => iso(new Date());
const thisMonth = () => todayIso().slice(0, 7);
const addMonth = (m: string, n: number) => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + n, 1); return iso(d).slice(0, 7); };
const fmtD = (s?: string) => { if (!s) return '—'; const d = new Date(s.length === 10 ? s + 'T00:00:00' : s); return isNaN(d.getTime()) ? s : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' }); };
const fmtDT = (s?: string) => s ? new Date(s).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
const nameOnly = (s: string) => (s || '').replace(/\s*\(.*\)$/, '');
const STAT: Record<string, [string, string]> = { Draft: ['#F1F5F9', '#475569'], Sent: ['#DBEAFE', '#1D4ED8'], Received: ['#DCFCE7', '#15803D'] };
const LS_TO = 'ppe.safetyTo', LS_CC = 'ppe.safetyCc';
const ls = (k: string) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
const lsSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };
const BLANK_ITEM: Omit<PpeItem, 'id'> = { name: '', category: 'Other', spec: '', unit: 'Nos', sized: false, sizeType: '', qtyPerIssue: 1, everyMonths: 0, projectQty: 0, projectPer: 'none', active: true, sortOrder: 0, remarks: '' };
const BLANK_PROJ = { name: '', location: '', manpowerType: 'Own team', contractor: '', manpower: 1, startDate: '', endDate: '' };

export default function PpeRequests() {
  const { user } = useAuth();
  const isManager = user?.role === 'manager' || user?.role === 'deputy_manager';
  const { employees } = useEmployees();
  const staff = useMemo(() => employees.filter(e => e.status !== 'resigned' && e.status !== 'not_joined').sort(byHierarchy), [employees]);

  const [tab, setTab] = useState<Tab>('monthly');
  const [items, setItems] = useState<PpeItem[]>([]);
  const [reqs, setReqs] = useState<PpeRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true); setError('');
    try { const [i, r] = await Promise.all([apiFetch('/api/ppe/items'), apiFetch('/api/ppe/requests')]); setItems(i); setReqs(r); }
    catch (e: any) { setError(e?.message || 'Could not load PPE data'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);
  const active = useMemo(() => items.filter(i => i.active), [items]);
  const call = async (fn: () => Promise<void>) => { setSaving(true); try { await fn(); } catch (e: any) { alert(e?.message || 'Could not save'); } finally { setSaving(false); } };
  const upsertReq = (r: PpeRequest) => setReqs(x => x.some(y => y.id === r.id) ? x.map(y => y.id === r.id ? r : y) : [r, ...x]);

  // ── Monthly ──
  const [month, setMonth] = useState(thisMonth());
  const [draft, setDraft] = useState<PpeRequest | null>(null);   // editing copy of the month's request (saved or new)
  const [dirty, setDirty] = useState(false);
  const [hideZero, setHideZero] = useState(false);
  const saved = reqs.find(r => r.type === 'Monthly' && r.month === month);
  // when an item was last given to an employee (earlier monthly requests)
  const lastGiven = useMemo(() => {
    const m = new Map<string, string>();
    reqs.filter(r => r.type === 'Monthly' && r.month < month).sort((a, b) => a.month.localeCompare(b.month))
      .forEach(r => r.lines.forEach(l => Object.entries(l.qty || {}).forEach(([id, q]) => { if (Number(q) > 0) m.set(`${l.empId}|${id}`, r.month); })));
    return m;
  }, [reqs, month]);
  const prevLine = (empId: string) => { const p = reqs.filter(r => r.type === 'Monthly' && r.month < month).sort((a, b) => b.month.localeCompare(a.month)); for (const r of p) { const l = r.lines.find(x => x.empId === empId); if (l) return l; } return undefined; };
  const suggestQty = (empId: string, it: PpeItem) => {
    if (!it.everyMonths) return 0;
    const last = lastGiven.get(`${empId}|${it.id}`);
    if (!last) return it.everyMonths === 1 ? it.qtyPerIssue : 0;   // never given in MMS: only monthly consumables
    return monthsBetween(last, month) >= it.everyMonths ? it.qtyPerIssue : 0;
  };
  const buildLines = (mode: 'suggest' | 'copy' | 'blank'): PpeLine[] => {
    const prev = reqs.filter(r => r.type === 'Monthly' && r.month < month).sort((a, b) => b.month.localeCompare(a.month))[0];
    return staff.map(e => {
      const pl = prevLine(e.empId);
      const qty: Record<string, number> = {};
      active.forEach(it => {
        const v = mode === 'suggest' ? suggestQty(e.empId, it) : mode === 'copy' ? Number(prev?.lines.find(l => l.empId === e.empId)?.qty?.[it.id]) || 0 : 0;
        if (v) qty[it.id] = v;
      });
      return { empId: e.empId, empName: e.name, designation: e.designation || '', shoeSize: pl?.shoeSize || '', coverallSize: pl?.coverallSize || '', gloveSize: pl?.gloveSize || '', qty, remarks: '' };
    });
  };
  const snapItems = () => active.map(i => ({ itemId: i.id, name: i.name, category: i.category, spec: i.spec, unit: i.unit }));
  useEffect(() => {
    if (loading) return;
    if (saved) {
      // add employees who joined since it was saved
      const missing = staff.filter(e => !saved.lines.some(l => l.empId === e.empId)).map(e => ({ empId: e.empId, empName: e.name, designation: e.designation || '', shoeSize: '', coverallSize: '', gloveSize: '', qty: {}, remarks: '' }));
      setDraft({ ...saved, lines: [...saved.lines, ...missing] });
    } else setDraft(null);
    setDirty(false);
  }, [loading, month, saved?.id, saved?.updatedAt, saved?.status, saved?.sentAt]);   // eslint-disable-line react-hooks/exhaustive-deps
  const startMonth = (mode: 'suggest' | 'copy' | 'blank') => {
    setDraft({ id: '', requestNo: '(new)', type: 'Monthly', month, items: snapItems(), lines: buildLines(mode), projLines: [], notes: '', status: 'Draft', sentTo: '', sentCc: '', receivedAt: '', createdBy: '', history: [], createdAt: '', updatedAt: '' });
    setDirty(true);
  };
  // columns: items in the request snapshot + any new active master items
  const cols = useMemo(() => {
    if (!draft) return [] as { itemId: string; name: string; unit: string; spec: string; category: string }[];
    const base = [...draft.items];
    active.forEach(i => { if (!base.some(b => b.itemId === i.id)) base.push({ itemId: i.id, name: i.name, category: i.category, spec: i.spec, unit: i.unit }); });
    return hideZero ? base.filter(c => draft.lines.some(l => Number(l.qty?.[c.itemId]) > 0)) : base;
  }, [draft, active, hideZero]);
  const setCell = (empId: string, itemId: string, v: string) => { setDraft(d => d && { ...d, lines: d.lines.map(l => l.empId === empId ? { ...l, qty: { ...l.qty, [itemId]: Math.max(0, Math.floor(Number(v) || 0)) } } : l) }); setDirty(true); };
  const setLine = (empId: string, k: 'shoeSize' | 'coverallSize' | 'gloveSize' | 'remarks', v: string) => { setDraft(d => d && { ...d, lines: d.lines.map(l => l.empId === empId ? { ...l, [k]: v } : l) }); setDirty(true); };
  const applySuggest = () => { if (!draft) return; if (!window.confirm('Fill quantities for items that are due (replacement interval reached)? Quantities you typed stay unless they are 0.')) return;
    setDraft(d => d && { ...d, lines: d.lines.map(l => { const q = { ...l.qty }; active.forEach(it => { if (!Number(q[it.id])) { const s = suggestQty(l.empId, it); if (s) q[it.id] = s; } }); return { ...l, qty: q }; }) }); setDirty(true); };
  const totalOf = (r: PpeRequest, itemId: string) => r.lines.reduce((s, l) => s + (Number(l.qty?.[itemId]) || 0), 0);
  const saveMonthly = (): Promise<PpeRequest | null> => new Promise(resolve => call(async () => {
    if (!draft) return resolve(null);
    const used = new Set(draft.lines.flatMap(l => Object.entries(l.qty || {}).filter(([, q]) => Number(q) > 0).map(([id]) => id)));
    const itemsSnap = [...draft.items.filter(i => used.has(i.itemId) || active.some(a => a.id === i.itemId)), ...snapItems().filter(s => !draft.items.some(i => i.itemId === s.itemId))];
    const lines = draft.lines.map(l => ({ ...l, qty: Object.fromEntries(Object.entries(l.qty || {}).filter(([, q]) => Number(q) > 0)) }));
    const body = JSON.stringify({ type: 'Monthly', month: draft.month, items: itemsSnap, lines, notes: draft.notes });
    const r: PpeRequest = draft.id ? await apiFetch(`/api/ppe/requests/${draft.id}`, { method: 'PUT', body }) : await apiFetch('/api/ppe/requests', { method: 'POST', body });
    upsertReq(r); setDirty(false); resolve(r);
  }).then(() => resolve(null)));

  // ── Project ──
  const [proj, setProj] = useState<{ id: string; p: typeof BLANK_PROJ; lines: PpeProjLine[]; notes: string } | null>(null);
  const projDaysN = proj ? projectDays(proj.p.startDate, proj.p.endDate) : 0;
  const recalc = (p: typeof BLANK_PROJ, lines: PpeProjLine[]) => lines.map(l => ({ ...l, qty: projectQtyOf(l, p.manpower, projectDays(p.startDate, p.endDate)) }));
  const newProject = () => {
    const p = { ...BLANK_PROJ, startDate: todayIso(), endDate: todayIso() };
    setProj({ id: '', p, notes: '', lines: recalc(p, active.map(i => ({ itemId: i.id, name: i.name, unit: i.unit, spec: i.spec, projectQty: i.projectQty, projectPer: i.projectPer, qty: 0, include: i.projectPer !== 'none' && i.projectQty > 0 }))) });
  };
  const openProject = (r: PpeRequest) => { setTab('project'); setProj({ id: r.id, p: { name: r.project?.name || '', location: r.project?.location || '', manpowerType: r.project?.manpowerType || 'Own team', contractor: r.project?.contractor || '', manpower: r.project?.manpower || 1, startDate: r.project?.startDate || '', endDate: r.project?.endDate || '' }, notes: r.notes, lines: r.projLines }); };
  const setP = (k: keyof typeof BLANK_PROJ, v: any) => setProj(x => { if (!x) return x; const p = { ...x.p, [k]: v }; return { ...x, p, lines: ['manpower', 'startDate', 'endDate'].includes(k) ? recalc(p, x.lines) : x.lines }; });
  const setPL = (itemId: string, patch: Partial<PpeProjLine>) => setProj(x => x && { ...x, lines: x.lines.map(l => l.itemId === itemId ? { ...l, ...patch } : l) });
  const saveProject = (): Promise<PpeRequest | null> => new Promise(resolve => call(async () => {
    if (!proj) return resolve(null);
    if (!proj.p.name.trim()) { alert('Enter the project name.'); return resolve(null); }
    if (!projDaysN) { alert('Enter valid start and end dates.'); return resolve(null); }
    const body = JSON.stringify({ type: 'Project', project: { ...proj.p, manpower: Number(proj.p.manpower) || 0, days: projDaysN }, projLines: proj.lines, notes: proj.notes,
      items: proj.lines.filter(l => l.include).map(l => ({ itemId: l.itemId, name: l.name, spec: l.spec, unit: l.unit, category: '' })) });
    const r: PpeRequest = proj.id ? await apiFetch(`/api/ppe/requests/${proj.id}`, { method: 'PUT', body }) : await apiFetch('/api/ppe/requests', { method: 'POST', body });
    upsertReq(r); setProj(x => x && { ...x, id: r.id }); resolve(r);
  }).then(() => resolve(null)));

  // ── PDF / send ──
  const me = nameOnly(user?.name || '');
  const pdfOf = async (r: PpeRequest) => buildPpePdf(r, `${me}${user?.role === 'deputy_manager' ? ' (Deputy Manager)' : user?.role === 'manager' ? ' (Manager)' : ''}`);
  const downloadPdf = async (r: PpeRequest) => { (await pdfOf(r)).save(ppeFileName(r)); };
  const [send, setSend] = useState<{ r: PpeRequest; to: string; cc: string; subject: string; message: string; noMail?: string } | null>(null);
  const subjectOf = (r: PpeRequest) => r.type === 'Monthly' ? `PPE request — ${monthLabel(r.month)} — ${DEPT_NAME} Department (${r.requestNo})` : `PPE request — ${r.project?.name} — ${DEPT_NAME} Department (${r.requestNo})`;
  const messageOf = (r: PpeRequest) => {
    const sum = r.type === 'Monthly'
      ? r.items.map(i => [i.name, totalOf(r, i.itemId), i.unit] as const).filter(([, q]) => q > 0).map(([n, q, u]) => `• ${n}: ${q} ${u}`).join('\n')
      : r.projLines.filter(l => l.include && l.qty > 0).map(l => `• ${l.name}: ${l.qty} ${l.unit}`).join('\n');
    const what = r.type === 'Monthly' ? `the ${DEPT_NAME} team's PPE for ${monthLabel(r.month)}` : `PPE for the project "${r.project?.name}"${r.project?.location ? ` at ${r.project.location}` : ''} — ${r.project?.manpower} persons, ${fmtD(r.project?.startDate)} to ${fmtD(r.project?.endDate)} (${r.project?.days} days)`;
    return `Dear Safety Team,\n\nPlease arrange ${what}. The detailed request (${r.requestNo}) is attached as PDF.\n\nSummary:\n${sum}\n\nThank you,\n${me}\n${DEPT_NAME} Department`;
  };
  const openSend = (r: PpeRequest) => setSend({ r, to: r.sentTo || ls(LS_TO), cc: r.sentCc || ls(LS_CC), subject: subjectOf(r), message: messageOf(r) });
  const doSend = () => send && call(async () => {
    if (!send.to.trim()) return alert('Enter the Safety team e-mail.');
    lsSet(LS_TO, send.to.trim()); lsSet(LS_CC, send.cc.trim());
    const pdf = await pdfOf(send.r);
    const b64 = pdf.output('datauristring');
    try {
      const r = await apiFetch(`/api/ppe/requests/${send.r.id}/send`, { method: 'POST', body: JSON.stringify({ to: send.to, cc: send.cc, subject: send.subject, message: send.message, pdfBase64: b64, fileName: ppeFileName(send.r) }) });
      upsertReq(r); setSend(null); alert(`E-mailed to ${r.sentTo}.`);
    } catch (e: any) {
      if (/not set up on the server/i.test(e?.message || '')) { pdf.save(ppeFileName(send.r)); setSend(s => s && { ...s, noMail: e.message }); }
      else throw e;
    }
  });
  const mailto = (s: NonNullable<typeof send>) => `mailto:${encodeURIComponent(s.to)}?${new URLSearchParams({ ...(s.cc ? { cc: s.cc } : {}), subject: s.subject, body: `${s.message}\n\n(PDF attached: ${ppeFileName(s.r)})` }).toString().replace(/\+/g, '%20')}`;
  const markSent = (r: PpeRequest, to: string) => call(async () => { upsertReq(await apiFetch(`/api/ppe/requests/${r.id}/mark-sent`, { method: 'POST', body: JSON.stringify({ to }) })); setSend(null); });
  const markReceived = (r: PpeRequest) => window.confirm(`Mark ${r.requestNo} as received from Safety (today)?`) && call(async () => { upsertReq(await apiFetch(`/api/ppe/requests/${r.id}/received`, { method: 'POST', body: JSON.stringify({ date: todayIso() }) })); });
  const delReq = (r: PpeRequest) => window.confirm(`Delete ${r.requestNo}?`) && call(async () => { await apiFetch(`/api/ppe/requests/${r.id}`, { method: 'DELETE' }); setReqs(x => x.filter(y => y.id !== r.id)); if (proj?.id === r.id) setProj(null); });
  const saveThen = async (fn: (r: PpeRequest) => void, kind: 'monthly' | 'project') => {
    const cur = kind === 'monthly' ? (dirty || !draft?.id ? await saveMonthly() : draft) : await saveProject();
    if (cur && cur.id) fn(cur);
  };

  // ── Master ──
  const [edit, setEdit] = useState<(Omit<PpeItem, 'id'> & { id?: string }) | null>(null);
  const saveItem = () => edit && call(async () => {
    if (!edit.name.trim()) return alert('Enter the item name.');
    const body = JSON.stringify({ ...edit, sized: !!edit.sizeType, qtyPerIssue: Number(edit.qtyPerIssue) || 0, everyMonths: Number(edit.everyMonths) || 0, projectQty: Number(edit.projectQty) || 0 });
    const it: PpeItem = edit.id ? await apiFetch(`/api/ppe/items/${edit.id}`, { method: 'PUT', body }) : await apiFetch('/api/ppe/items', { method: 'POST', body });
    setItems(x => x.some(y => y.id === it.id) ? x.map(y => y.id === it.id ? it : y) : [...x, it]); setEdit(null);
  });
  const delItem = (it: PpeItem) => window.confirm(`Delete "${it.name}" from the PPE master list? (Old requests keep their copy.)`) && call(async () => { await apiFetch(`/api/ppe/items/${it.id}`, { method: 'DELETE' }); setItems(x => x.filter(y => y.id !== it.id)); });
  const loadStandard = () => call(async () => { const r = await apiFetch('/api/ppe/items/standard', { method: 'POST' }); setItems(r.items); alert(r.added ? `${r.added} standard E&I PPE items added.` : 'All standard items are already in the list.'); });

  // ── styles ──
  const inp: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '7px 9px', fontSize: 13, border: '1px solid #CBD5E1', borderRadius: 8, background: '#fff', color: '#1E293B' };
  const lbl: React.CSSProperties = { fontSize: 11, fontWeight: 700, color: '#475569', marginBottom: 4, display: 'block' };
  const btn = (bg: string, bd: string, c: string): React.CSSProperties => ({ padding: '6px 12px', borderRadius: 8, border: `1px solid ${bd}`, background: bg, color: c, fontWeight: 700, fontSize: 12, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap' });
  const chip = (s: string) => <span style={{ display: 'inline-block', padding: '2px 9px', borderRadius: 10, fontSize: 11, fontWeight: 700, background: STAT[s]?.[0], color: STAT[s]?.[1] }}>{s}</span>;
  const cellIn: React.CSSProperties = { width: 46, padding: '4px 2px', fontSize: 12, textAlign: 'center', border: '1px solid #E2E8F0', borderRadius: 6, background: '#fff' };
  const modal = (onClose: () => void, width: number, title: string, children: React.ReactNode, footer: React.ReactNode) => (
    <div className="modal-overlay" onClick={() => !saving && onClose()}>
      <div className="glass-card" onClick={e => e.stopPropagation()} style={{ width: `min(${width}px, 95vw)`, padding: 22, maxHeight: '92vh', overflowY: 'auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 12 }}><div style={{ fontSize: 16, fontWeight: 800, color: '#1E293B' }}>{title}</div>
          <button onClick={onClose} style={{ marginLeft: 'auto', border: 'none', background: 'none', cursor: 'pointer', color: '#64748B' }}><X size={18}/></button></div>
        {children}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16, flexWrap: 'wrap' }}>{footer}</div>
      </div>
    </div>
  );
  const sentInfo = (r: PpeRequest) => r.sentAt ? <span style={{ fontSize: 11, color: '#64748B' }}>sent {fmtDT(r.sentAt)}{r.sentTo ? ` to ${r.sentTo}` : ''}{r.receivedAt ? ` · received ${fmtD(r.receivedAt)}` : ''}</span> : null;
  const actionsBar = (r: PpeRequest | null, kind: 'monthly' | 'project') => (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
      {isManager && <button disabled={saving} onClick={() => kind === 'monthly' ? saveMonthly() : saveProject()} className="btn-secondary" style={{ ...btn('#fff', '#E2E8F0', '#334155') }}><Save size={13}/> {saving ? 'Saving…' : 'Save'}</button>}
      <button disabled={saving} onClick={() => isManager ? saveThen(downloadPdf, kind) : r?.id && downloadPdf(r)} style={btn('#fff', '#E2E8F0', '#334155')}><FileDown size={13}/> PDF</button>
      {isManager && <button disabled={saving} onClick={() => saveThen(openSend, kind)} style={btn('#2563EB', '#2563EB', '#fff')}><Send size={13}/> Send to Safety</button>}
      {isManager && r?.id && r.status === 'Sent' && <button onClick={() => markReceived(r)} style={btn('#F0FDF4', '#86EFAC', '#15803D')}><CheckCircle2 size={13}/> Mark received</button>}
    </div>
  );

  const tabs: [Tab, string, React.ReactNode][] = [['monthly', 'Monthly PPE (employees)', <CalendarDays size={14}/>], ['project', 'Project PPE', <Briefcase size={14}/>], ['master', 'PPE master list', <ListChecks size={14}/>], ['history', 'Requests sent', <History size={14}/>]];
  const projects = reqs.filter(r => r.type === 'Project');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="glass-card" style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ width: 42, height: 42, borderRadius: 12, background: '#FEF3C7', color: '#D97706', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><HardHat size={22}/></div>
        <div>
          <div style={{ fontSize: 17, fontWeight: 800, color: '#1E293B' }}>PPE Requests</div>
          <div style={{ fontSize: 12, color: '#64748B' }}>Electrical PPE master list · monthly PPE per employee · project PPE by manpower &amp; duration · PDF &amp; e-mail to Safety</div>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 3, background: '#F1F5F9', padding: 3, borderRadius: 9, flexWrap: 'wrap', alignSelf: 'flex-start' }}>
        {tabs.map(([k, label, icon]) => (
          <button key={k} onClick={() => setTab(k)} style={{ padding: '7px 14px', borderRadius: 7, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6,
            background: tab === k ? '#fff' : 'transparent', color: tab === k ? '#1E293B' : '#64748B', boxShadow: tab === k ? '0 1px 3px rgba(0,0,0,0.1)' : 'none' }}>{icon}{label}</button>
        ))}
      </div>

      {loading ? <div className="glass-card" style={{ padding: 32, textAlign: 'center', color: '#64748B' }}>Loading…</div>
      : error ? <div className="glass-card" style={{ padding: 32, textAlign: 'center', color: '#B91C1C' }}>{error}<div style={{ marginTop: 10 }}><button className="btn-secondary" onClick={load}>Retry</button></div></div>
      : items.length === 0 && tab !== 'master' ? (
        <div className="glass-card" style={{ padding: 32, textAlign: 'center', color: '#475569' }}>
          <div style={{ fontWeight: 700, marginBottom: 6 }}>First create the PPE master list</div>
          <div style={{ fontSize: 13, color: '#64748B', marginBottom: 12 }}>The list of PPE the E&amp;I team needs, how many and how often. Monthly and project requests are built from it.</div>
          {isManager && <button onClick={loadStandard} disabled={saving} style={btn('#2563EB', '#2563EB', '#fff')}><ListChecks size={13}/> Load standard E&amp;I PPE list</button>}
          <button onClick={() => setTab('master')} style={{ ...btn('#fff', '#E2E8F0', '#334155'), marginLeft: 8 }}>Open master list</button>
        </div>
      )
      : tab === 'monthly' ? (
        <div className="glass-card" style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', borderBottom: '1px solid #E5E7EB', flexWrap: 'wrap' }}>
            <button onClick={() => setMonth(addMonth(month, -1))} style={btn('#fff', '#E2E8F0', '#475569')}>‹</button>
            <input type="month" value={month} onChange={e => e.target.value && setMonth(e.target.value)} style={{ ...inp, width: 160 }}/>
            <button onClick={() => setMonth(addMonth(month, 1))} style={btn('#fff', '#E2E8F0', '#475569')}>›</button>
            <div style={{ fontWeight: 800, color: '#1E293B' }}>{monthLabel(month)}</div>
            {draft && <>{chip(draft.id ? draft.status : 'Draft')}<span style={{ fontSize: 11, color: '#94A3B8', fontFamily: 'monospace' }}>{draft.requestNo}</span>{draft.id && sentInfo(draft)}{dirty && <span style={{ fontSize: 11, color: '#D97706', fontWeight: 700 }}>unsaved changes</span>}</>}
            <div style={{ marginLeft: 'auto' }}>{draft && actionsBar(draft.id ? draft : null, 'monthly')}</div>
          </div>
          {!draft ? (
            <div style={{ padding: 28, textAlign: 'center' }}>
              <div style={{ color: '#475569', marginBottom: 12 }}>No PPE request for <b>{monthLabel(month)}</b> yet.</div>
              {isManager ? <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
                <button onClick={() => startMonth('suggest')} style={btn('#2563EB', '#2563EB', '#fff')}><Wand2 size={13}/> Create — fill items that are due</button>
                <button onClick={() => startMonth('copy')} style={btn('#fff', '#E2E8F0', '#334155')}><Copy size={13}/> Copy last month</button>
                <button onClick={() => startMonth('blank')} style={btn('#fff', '#E2E8F0', '#334155')}>Blank</button>
              </div> : <div style={{ fontSize: 12, color: '#94A3B8' }}>The Manager / Deputy Manager prepares it.</div>}
              <div style={{ fontSize: 11, color: '#94A3B8', marginTop: 10 }}>“Due” uses each item's replacement interval and when the employee last got it in an earlier month.</div>
            </div>
          ) : (<>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 16px', flexWrap: 'wrap', background: '#F8FAFC', borderBottom: '1px solid #E5E7EB' }}>
              {isManager && <button onClick={applySuggest} style={btn('#fff', '#E2E8F0', '#334155')}><Wand2 size={12}/> Fill due items</button>}
              <label style={{ fontSize: 12, color: '#475569', display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}><input type="checkbox" checked={hideZero} onChange={e => setHideZero(e.target.checked)}/> Hide items with no quantity</label>
              <span style={{ fontSize: 11, color: '#94A3B8' }}>Yellow cell = due this month · hover a cell to see when it was last given</span>
            </div>
            <div style={{ overflow: 'auto', maxHeight: '64vh' }}>
              <table style={{ borderCollapse: 'separate', borderSpacing: 0, fontSize: 12 }}>
                <thead><tr>
                  <th style={{ position: 'sticky', top: 0, left: 0, zIndex: 3, background: '#F1F5F9', padding: '8px 10px', textAlign: 'left', minWidth: 210, borderBottom: '1px solid #E2E8F0' }}>Employee</th>
                  <th style={{ position: 'sticky', top: 0, zIndex: 2, background: '#F1F5F9', padding: '8px 6px', minWidth: 150, borderBottom: '1px solid #E2E8F0', fontSize: 11 }}>Sizes (shoe · coverall · glove)</th>
                  {cols.map(c => <th key={c.itemId} title={`${c.name}\n${c.spec}`} style={{ position: 'sticky', top: 0, zIndex: 2, background: '#F1F5F9', padding: '6px 4px', width: 70, minWidth: 70, maxWidth: 78, borderBottom: '1px solid #E2E8F0', fontSize: 10, fontWeight: 700, color: '#334155', lineHeight: 1.2, verticalAlign: 'bottom' }}>
                    {c.name.replace(/\s*\(.*\)$/, '')}<div style={{ color: '#94A3B8', fontWeight: 500 }}>{c.unit}</div></th>)}
                  <th style={{ position: 'sticky', top: 0, zIndex: 2, background: '#F1F5F9', padding: '8px 6px', minWidth: 160, borderBottom: '1px solid #E2E8F0', textAlign: 'left' }}>Remarks</th>
                </tr></thead>
                <tbody>{draft.lines.map(l => (
                  <tr key={l.empId}>
                    <td style={{ position: 'sticky', left: 0, zIndex: 1, background: '#fff', padding: '6px 10px', borderBottom: '1px solid #F1F5F9' }}>
                      <div style={{ fontWeight: 700, color: '#1E293B' }}>{l.empName}</div><div style={{ fontSize: 10, color: '#94A3B8' }}>{l.designation} · {l.empId}</div></td>
                    <td style={{ padding: '4px 6px', borderBottom: '1px solid #F1F5F9', whiteSpace: 'nowrap' }}>
                      {(['shoeSize', 'coverallSize', 'gloveSize'] as const).map((k, i) => <input key={k} disabled={!isManager} value={l[k]} onChange={e => setLine(l.empId, k, e.target.value)} placeholder={['42', 'L', '9'][i]} style={{ ...cellIn, width: 40, marginRight: 3 }}/>)}
                    </td>
                    {cols.map(c => {
                      const it = active.find(a => a.id === c.itemId); const v = Number(l.qty?.[c.itemId]) || 0;
                      const due = it ? suggestQty(l.empId, it) > 0 : false; const last = lastGiven.get(`${l.empId}|${c.itemId}`);
                      return <td key={c.itemId} style={{ padding: 3, textAlign: 'center', borderBottom: '1px solid #F1F5F9', background: due ? '#FFFBEB' : undefined }}>
                        <input disabled={!isManager} type="number" min={0} value={v || ''} onChange={e => setCell(l.empId, c.itemId, e.target.value)} title={`${c.name}${last ? ` — last given ${monthLabel(last)}` : ' — not given in MMS before'}${it ? ` · ${everyText(it.everyMonths)}` : ''}`}
                          style={{ ...cellIn, fontWeight: v ? 800 : 400, color: v ? '#1E293B' : '#94A3B8', borderColor: v ? '#93C5FD' : '#E2E8F0' }}/></td>;
                    })}
                    <td style={{ padding: '3px 6px', borderBottom: '1px solid #F1F5F9' }}><input disabled={!isManager} value={l.remarks} onChange={e => setLine(l.empId, 'remarks', e.target.value)} style={{ ...cellIn, width: 150, textAlign: 'left', padding: '4px 6px' }}/></td>
                  </tr>
                ))}</tbody>
                <tfoot><tr>
                  <td style={{ position: 'sticky', left: 0, bottom: 0, zIndex: 3, background: '#E0E7FF', padding: '8px 10px', fontWeight: 800 }}>Total</td>
                  <td style={{ position: 'sticky', bottom: 0, background: '#E0E7FF' }}></td>
                  {cols.map(c => <td key={c.itemId} style={{ position: 'sticky', bottom: 0, background: '#E0E7FF', textAlign: 'center', fontWeight: 800, color: '#1E3A8A' }}>{totalOf(draft, c.itemId) || ''}</td>)}
                  <td style={{ position: 'sticky', bottom: 0, background: '#E0E7FF' }}></td>
                </tr></tfoot>
              </table>
            </div>
            <div style={{ padding: '10px 16px', borderTop: '1px solid #E5E7EB' }}>
              <label><span style={lbl}>Notes for Safety</span><input disabled={!isManager} style={inp} value={draft.notes} onChange={e => { setDraft(d => d && { ...d, notes: e.target.value }); setDirty(true); }} placeholder="e.g. 2 new joiners included; summer — extra cooling towels"/></label>
            </div>
          </>)}
        </div>
      )
      : tab === 'project' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {!proj && <div className="glass-card" style={{ padding: 0, overflow: 'auto' }}>
            <div style={{ display: 'flex', alignItems: 'center', padding: '12px 16px', borderBottom: '1px solid #E5E7EB' }}>
              <div style={{ fontWeight: 800, color: '#1E293B' }}>Project PPE requests</div>
              {isManager && <button onClick={newProject} style={{ ...btn('#2563EB', '#2563EB', '#fff'), marginLeft: 'auto' }}><Plus size={13}/> New project request</button>}
            </div>
            <table className="data-table" style={{ fontSize: 12, width: '100%', minWidth: 800 }}>
              <thead><tr><th>Ref</th><th>Project</th><th>Manpower</th><th>Duration</th><th>Items</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {projects.map(r => <tr key={r.id} style={{ cursor: 'pointer' }} onClick={() => openProject(r)}>
                  <td style={{ fontFamily: 'monospace', color: '#D97706', fontWeight: 800 }}>{r.requestNo}</td>
                  <td><div style={{ fontWeight: 700 }}>{r.project?.name}</div><div style={{ fontSize: 11, color: '#94A3B8' }}>{r.project?.location}</div></td>
                  <td>{r.project?.manpower} · {r.project?.manpowerType}{r.project?.contractor ? ` (${r.project.contractor})` : ''}</td>
                  <td>{fmtD(r.project?.startDate)} – {fmtD(r.project?.endDate)} <span style={{ color: '#94A3B8' }}>({r.project?.days}d)</span></td>
                  <td>{r.projLines.filter(l => l.include && l.qty > 0).length}</td>
                  <td>{chip(r.status)}<div>{sentInfo(r)}</div></td>
                  <td style={{ color: '#2563EB', fontWeight: 700 }}>Open ›</td>
                </tr>)}
                {projects.length === 0 && <tr><td colSpan={7} style={{ padding: 28, textAlign: 'center', color: '#94A3B8' }}>No project PPE requests yet.</td></tr>}
              </tbody>
            </table>
          </div>}
          {proj && <div className="glass-card" style={{ padding: 18 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
              <button onClick={() => setProj(null)} style={btn('#fff', '#E2E8F0', '#475569')}>‹ All projects</button>
              <div style={{ fontWeight: 800, color: '#1E293B' }}>{proj.id ? reqs.find(r => r.id === proj.id)?.requestNo : 'New project request'}</div>
              {proj.id && (() => { const r = reqs.find(x => x.id === proj.id); return r ? <>{chip(r.status)}{sentInfo(r)}</> : null; })()}
              <div style={{ marginLeft: 'auto' }}>{actionsBar(reqs.find(r => r.id === proj.id) || null, 'project')}</div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
              <label style={{ gridColumn: 'span 2' }}><span style={lbl}>Project name *</span><input disabled={!isManager} style={inp} value={proj.p.name} onChange={e => setP('name', e.target.value)} placeholder="e.g. Furnace cold repair — cable laying"/></label>
              <label><span style={lbl}>Location / area</span><input disabled={!isManager} style={inp} value={proj.p.location} onChange={e => setP('location', e.target.value)} placeholder="e.g. Furnace"/></label>
              <label><span style={lbl}>Manpower type</span><select disabled={!isManager} style={inp} value={proj.p.manpowerType} onChange={e => setP('manpowerType', e.target.value)}>{['Own team', 'Contractor', 'Own team + contractor'].map(x => <option key={x}>{x}</option>)}</select></label>
              {proj.p.manpowerType !== 'Own team' && <label><span style={lbl}>Contractor</span><input disabled={!isManager} style={inp} value={proj.p.contractor} onChange={e => setP('contractor', e.target.value)}/></label>}
              <label><span style={lbl}>Manpower (persons) *</span><input disabled={!isManager} style={inp} type="number" min={1} value={proj.p.manpower} onChange={e => setP('manpower', Math.max(0, Number(e.target.value) || 0))}/></label>
              <label><span style={lbl}>Start date *</span><input disabled={!isManager} style={inp} type="date" value={proj.p.startDate} onChange={e => setP('startDate', e.target.value)}/></label>
              <label><span style={lbl}>End date *</span><input disabled={!isManager} style={inp} type="date" min={proj.p.startDate} value={proj.p.endDate} onChange={e => setP('endDate', e.target.value)}/>
                <div style={{ fontSize: 11, color: projDaysN ? '#2563EB' : '#DC2626', marginTop: 3, fontWeight: 700 }}>{projDaysN ? `${projDaysN} day${projDaysN === 1 ? '' : 's'} · ${Math.ceil(projDaysN / 7)} week(s)` : 'end before start'}</div></label>
            </div>
            <table className="data-table" style={{ fontSize: 12, width: '100%', marginTop: 14 }}>
              <thead><tr><th style={{ width: 40 }}>Use</th><th>PPE item</th><th>Basis (from master list)</th><th style={{ width: 110, textAlign: 'center' }}>Calculated</th><th style={{ width: 110, textAlign: 'center' }}>Request qty</th></tr></thead>
              <tbody>{proj.lines.map(l => { const calc = projectQtyOf(l, proj.p.manpower, projDaysN); return (
                <tr key={l.itemId} style={{ opacity: l.include ? 1 : 0.5 }}>
                  <td><input disabled={!isManager} type="checkbox" checked={l.include} onChange={e => setPL(l.itemId, { include: e.target.checked, qty: e.target.checked && !l.qty ? calc : l.qty })}/></td>
                  <td><div style={{ fontWeight: 700 }}>{l.name}</div><div style={{ fontSize: 10, color: '#94A3B8' }}>{l.spec}</div></td>
                  <td style={{ color: '#475569' }}>{ruleText(l.projectQty, l.projectPer, l.unit)}</td>
                  <td style={{ textAlign: 'center', color: '#64748B' }}>{calc ? `${calc} ${l.unit}` : '—'}</td>
                  <td style={{ textAlign: 'center' }}><input disabled={!isManager || !l.include} type="number" min={0} value={l.qty || ''} onChange={e => setPL(l.itemId, { qty: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} style={{ ...cellIn, width: 64, fontWeight: 800, borderColor: l.qty !== calc ? '#FCD34D' : '#E2E8F0' }}/> <span style={{ fontSize: 10, color: '#94A3B8' }}>{l.unit}</span></td>
                </tr>); })}</tbody>
              <tfoot><tr style={{ fontWeight: 800, background: '#F8FAFC' }}><td colSpan={4} style={{ padding: '8px 10px' }}>Total ({proj.lines.filter(l => l.include && l.qty > 0).length} items)</td><td style={{ textAlign: 'center' }}>{proj.lines.filter(l => l.include).reduce((s, l) => s + l.qty, 0)}</td></tr></tfoot>
            </table>
            <label style={{ display: 'block', marginTop: 12 }}><span style={lbl}>Notes for Safety</span><input disabled={!isManager} style={inp} value={proj.notes} onChange={e => setProj(x => x && { ...x, notes: e.target.value })} placeholder="e.g. Contractor workers need induction before PPE issue"/></label>
            <div style={{ fontSize: 11, color: '#94A3B8', marginTop: 8 }}>Quantity = qty per person × manpower × periods (project / months / weeks / days of the duration). Change any quantity before sending; edited ones are outlined in yellow.</div>
          </div>}
        </div>
      )
      : tab === 'master' ? (
        <div className="glass-card" style={{ padding: 0, overflow: 'auto' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 16px', borderBottom: '1px solid #E5E7EB', flexWrap: 'wrap' }}>
            <div style={{ fontWeight: 800, color: '#1E293B' }}>PPE master list — {DEPT_NAME}</div><span style={{ fontSize: 12, color: '#94A3B8' }}>{active.length} active of {items.length}</span>
            {isManager && <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
              <button onClick={loadStandard} disabled={saving} style={btn('#fff', '#E2E8F0', '#334155')}><ListChecks size={13}/> Add standard E&amp;I items</button>
              <button onClick={() => setEdit({ ...BLANK_ITEM })} style={btn('#2563EB', '#2563EB', '#fff')}><Plus size={13}/> Add item</button>
            </div>}
          </div>
          <table className="data-table" style={{ fontSize: 12, width: '100%', minWidth: 1000 }}>
            <thead><tr><th>Category</th><th>PPE item</th><th>Specification / standard</th><th>Unit</th><th>Size</th><th>Monthly (per employee)</th><th>Project</th><th>Status</th>{isManager && <th></th>}</tr></thead>
            <tbody>
              {items.map(it => <tr key={it.id} style={{ opacity: it.active ? 1 : 0.5 }}>
                <td style={{ color: '#64748B' }}>{it.category}</td>
                <td style={{ fontWeight: 700 }}>{it.name}</td>
                <td style={{ color: '#475569' }}>{it.spec}</td>
                <td>{it.unit}</td>
                <td>{SIZE_TYPES.find(s => s[0] === it.sizeType)?.[1] || '—'}</td>
                <td>{it.everyMonths ? <><b>{it.qtyPerIssue}</b> {it.unit.toLowerCase()} {everyText(it.everyMonths)}</> : <span style={{ color: '#94A3B8' }}>on request</span>}</td>
                <td>{ruleText(it.projectQty, it.projectPer, it.unit)}</td>
                <td>{it.active ? <span style={{ color: '#15803D', fontWeight: 700 }}>Active</span> : <span style={{ color: '#94A3B8' }}>Inactive</span>}</td>
                {isManager && <td style={{ whiteSpace: 'nowrap' }}><button onClick={() => setEdit({ ...it })} style={btn('#fff', '#E2E8F0', '#334155')}>Edit</button> <button onClick={() => delItem(it)} style={{ ...btn('#fff', '#FECACA', '#DC2626'), padding: '6px 8px' }}><Trash2 size={12}/></button></td>}
              </tr>)}
              {items.length === 0 && <tr><td colSpan={9} style={{ padding: 28, textAlign: 'center', color: '#94A3B8' }}>Empty — {isManager ? 'click “Add standard E&I items” to start with the electrical PPE list, then adjust.' : 'the Manager sets it up.'}</td></tr>}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="glass-card" style={{ padding: 0, overflow: 'auto' }}>
          <table className="data-table" style={{ fontSize: 12, width: '100%', minWidth: 900 }}>
            <thead><tr><th>Ref</th><th>Type</th><th>For</th><th>Quantity</th><th>Status</th><th>Sent</th><th>Actions</th></tr></thead>
            <tbody>
              {reqs.map(r => { const qty = r.type === 'Monthly' ? r.items.reduce((s, i) => s + totalOf(r, i.itemId), 0) : r.projLines.filter(l => l.include).reduce((s, l) => s + l.qty, 0); return (
                <tr key={r.id}>
                  <td style={{ fontFamily: 'monospace', color: '#D97706', fontWeight: 800 }}>{r.requestNo}</td>
                  <td>{r.type}</td>
                  <td style={{ fontWeight: 700 }}>{r.type === 'Monthly' ? monthLabel(r.month) : r.project?.name}<div style={{ fontSize: 11, color: '#94A3B8', fontWeight: 400 }}>{r.type === 'Monthly' ? `${r.lines.filter(l => Object.values(l.qty || {}).some(q => Number(q) > 0)).length} employees` : `${r.project?.manpower} persons · ${r.project?.days} days`}</div></td>
                  <td>{qty} pcs</td>
                  <td>{chip(r.status)}</td>
                  <td style={{ fontSize: 11, color: '#64748B' }}>{r.sentAt ? <>{fmtDT(r.sentAt)}<div>{r.sentTo}</div></> : '—'}{r.receivedAt && <div style={{ color: '#15803D' }}>received {fmtD(r.receivedAt)}</div>}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button onClick={() => { if (r.type === 'Monthly') { setMonth(r.month); setTab('monthly'); } else openProject(r); }} style={btn('#fff', '#E2E8F0', '#334155')}>Open</button>{' '}
                    <button onClick={() => downloadPdf(r)} style={btn('#fff', '#E2E8F0', '#334155')}><FileDown size={12}/></button>{' '}
                    {isManager && r.status === 'Sent' && <><button onClick={() => markReceived(r)} style={btn('#F0FDF4', '#86EFAC', '#15803D')}>Received</button>{' '}</>}
                    {isManager && <button onClick={() => delReq(r)} style={{ ...btn('#fff', '#FECACA', '#DC2626'), padding: '6px 8px' }}><Trash2 size={12}/></button>}
                  </td>
                </tr>); })}
              {reqs.length === 0 && <tr><td colSpan={7} style={{ padding: 28, textAlign: 'center', color: '#94A3B8' }}>No requests yet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {/* Edit master item */}
      {edit && modal(() => setEdit(null), 620, edit.id ? 'Edit PPE item' : 'Add PPE item', (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <label style={{ gridColumn: '1 / -1' }}><span style={lbl}>PPE item *</span><input style={inp} value={edit.name} onChange={e => setEdit(x => x && { ...x, name: e.target.value })} placeholder="e.g. Electrical insulating gloves Class 0"/></label>
          <label><span style={lbl}>Category</span><select style={inp} value={edit.category} onChange={e => setEdit(x => x && { ...x, category: e.target.value })}>{PPE_CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></label>
          <label><span style={lbl}>Unit</span><select style={inp} value={edit.unit} onChange={e => setEdit(x => x && { ...x, unit: e.target.value })}>{PPE_UNITS.map(c => <option key={c}>{c}</option>)}</select></label>
          <label style={{ gridColumn: '1 / -1' }}><span style={lbl}>Specification / standard</span><input style={inp} value={edit.spec} onChange={e => setEdit(x => x && { ...x, spec: e.target.value })} placeholder="e.g. 1000 V AC, IEC 60903"/></label>
          <label><span style={lbl}>Size needed</span><select style={inp} value={edit.sizeType} onChange={e => setEdit(x => x && { ...x, sizeType: e.target.value })}>{SIZE_TYPES.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
          <label><span style={lbl}>Active</span><select style={inp} value={edit.active ? '1' : '0'} onChange={e => setEdit(x => x && { ...x, active: e.target.value === '1' })}><option value="1">Active</option><option value="0">Inactive</option></select></label>
          <div style={{ gridColumn: '1 / -1', fontSize: 11, fontWeight: 800, color: '#2563EB', borderBottom: '1px solid #DBEAFE', paddingBottom: 3 }}>Monthly — per employee</div>
          <label><span style={lbl}>Quantity each time</span><input style={inp} type="number" min={0} value={edit.qtyPerIssue} onChange={e => setEdit(x => x && { ...x, qtyPerIssue: Number(e.target.value) })}/></label>
          <label><span style={lbl}>Replace every (months)</span><input style={inp} type="number" min={0} value={edit.everyMonths} onChange={e => setEdit(x => x && { ...x, everyMonths: Number(e.target.value) })}/><div style={{ fontSize: 10, color: '#94A3B8', marginTop: 3 }}>1 = every month · 12 = yearly · 0 = only on request</div></label>
          <div style={{ gridColumn: '1 / -1', fontSize: 11, fontWeight: 800, color: '#D97706', borderBottom: '1px solid #FDE68A', paddingBottom: 3 }}>Project</div>
          <label><span style={lbl}>Quantity per person</span><input style={inp} type="number" min={0} step="0.5" value={edit.projectQty} onChange={e => setEdit(x => x && { ...x, projectQty: Number(e.target.value) })}/></label>
          <label><span style={lbl}>Per</span><select style={inp} value={edit.projectPer} onChange={e => setEdit(x => x && { ...x, projectPer: e.target.value as any })}>{PROJECT_PER.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
        </div>
      ), <><button className="btn-secondary" onClick={() => setEdit(null)} style={{ fontSize: 13 }}>Cancel</button><button className="btn-primary" disabled={saving} onClick={saveItem} style={{ fontSize: 13 }}>{saving ? 'Saving…' : 'Save'}</button></>)}

      {/* Send */}
      {send && modal(() => setSend(null), 620, `Send ${send.r.requestNo} to Safety`, (
        <div style={{ display: 'grid', gap: 10 }}>
          {send.noMail ? (
            <div style={{ fontSize: 12, padding: '10px 12px', borderRadius: 8, background: '#FFFBEB', border: '1px solid #FCD34D', color: '#92400E' }}>
              <b>E-mail from the app is not set up yet.</b> The PDF <b>{ppeFileName(send.r)}</b> has been downloaded.
              Click <b>Open in my e-mail</b> (subject and text are filled in), attach the PDF and send — then click <b>Mark as sent</b>.
            </div>
          ) : <div style={{ fontSize: 12, color: '#64748B' }}>The PDF ({ppeFileName(send.r)}) is attached automatically.</div>}
          <label><span style={lbl}>To (Safety team) *</span><input style={inp} value={send.to} onChange={e => setSend(s => s && { ...s, to: e.target.value })} placeholder="safety@company.com"/></label>
          <label><span style={lbl}>Cc</span><input style={inp} value={send.cc} onChange={e => setSend(s => s && { ...s, cc: e.target.value })} placeholder="optional, separate with commas"/></label>
          <label><span style={lbl}>Subject</span><input style={inp} value={send.subject} onChange={e => setSend(s => s && { ...s, subject: e.target.value })}/></label>
          <label><span style={lbl}>Message</span><textarea rows={9} style={{ ...inp, fontFamily: 'inherit', resize: 'vertical' }} value={send.message} onChange={e => setSend(s => s && { ...s, message: e.target.value })}/></label>
        </div>
      ), send.noMail ? <>
        <button className="btn-secondary" onClick={() => setSend(null)} style={{ fontSize: 13 }}>Close</button>
        <a href={mailto(send)} className="btn-secondary" style={{ fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6, textDecoration: 'none' }}><Mail size={13}/> Open in my e-mail</a>
        <button className="btn-primary" disabled={saving} onClick={() => markSent(send.r, send.to)} style={{ fontSize: 13 }}>Mark as sent</button>
      </> : <>
        <button className="btn-secondary" onClick={() => setSend(null)} style={{ fontSize: 13 }}>Cancel</button>
        <button className="btn-primary" disabled={saving} onClick={doSend} style={{ fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6 }}><Send size={13}/> {saving ? 'Sending…' : 'Send e-mail with PDF'}</button>
      </>)}
    </div>
  );
}

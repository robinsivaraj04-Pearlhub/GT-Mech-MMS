import { useEffect, useMemo, useState, Fragment } from 'react';
import { PackagePlus, Plus, CheckCircle2, XCircle, Clock, Search, ChevronDown, ChevronRight, Edit2, Ban, Trash2, X } from 'lucide-react';
import { apiFetch } from '../utils/api';
import { useAuth } from '../context/AuthContext';
import { useEmployees } from '../context/EmployeeContext';

// Material Request: team members request material that is not in the store;
// Manager / Deputy Manager approves or rejects with a comment.

interface MRHistory { action: string; by: string; at: string; comment: string; }
interface MR {
  id: string; mrNo: string; employeeName?: string; employeeEmpId?: string; itemDescription: string; specification: string; quantity: number; unit: string;
  area: string; requiredBy: string; priority: string; purpose: string; relatedJob: string;
  status: 'Pending' | 'Approved' | 'Rejected' | 'Cancelled';
  requestedBy: string; requestedById: string; decisionBy: string; decisionAt?: string; decisionComment: string;
  history: MRHistory[]; createdAt: string;
}

const AREAS = ['Batch Plant', 'Furnace', 'Rolling Machine', 'Lehr', 'Cutting Line', 'Cullet Return', 'Solar Line', 'Green House', 'Utility', 'Diesel Engine', 'UPS', 'Electrical Panel', 'Raw Material', 'General', 'Power Plant', 'IT', 'Project'];
const UNITS = ['Nos', 'Set', 'Mtr', 'Roll', 'Box', 'Pkt', 'Kg', 'Ltr', 'Pair', 'Lot'];
const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];
const STATUS_STYLE: Record<string, { bg: string; tc: string; icon: React.ReactNode }> = {
  Pending:   { bg: '#FEF3C7', tc: '#B45309', icon: <Clock size={12}/> },
  Approved:  { bg: '#DCFCE7', tc: '#15803D', icon: <CheckCircle2 size={12}/> },
  Rejected:  { bg: '#FEE2E2', tc: '#B91C1C', icon: <XCircle size={12}/> },
  Cancelled: { bg: '#F1F5F9', tc: '#64748B', icon: <Ban size={12}/> },
};
const PRIO_COLOR: Record<string, string> = { Urgent: '#DC2626', High: '#EA580C', Medium: '#D97706', Low: '#16A34A' };
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fmtD = (s?: string) => { if (!s) return 'Nil'; const d = new Date(s); return isNaN(d.getTime()) ? s : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' }); };
const fmtDT = (s?: string) => s ? new Date(s).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
const nameOnly = (s: string) => (s || '').replace(/\s*\(.*\)$/, '');
const nameKey = (s: string) => (s || '').toLowerCase().replace(/^\s*(mr|mrs|ms|miss|dr)\b\.?/, '').replace(/[^a-z]/g, '');
const BLANK = { employeeName: '', employeeEmpId: '', itemDescription: '', specification: '', quantity: '1', unit: 'Nos', area: '', requiredBy: '', priority: 'Medium', purpose: '', relatedJob: '' };

export default function MaterialRequests() {
  const { user } = useAuth();
  const isManager = user?.role === 'manager' || user?.role === 'deputy_manager';
  const canRaise = !!user && user.role !== 'guest';
  // Employee who needs the material — chosen from the employee list
  const { employees } = useEmployees();
  const activeEmps = useMemo(() => employees.filter(e => e.status !== 'resigned' && e.status !== 'not_joined')
    .sort((a, b) => a.name.localeCompare(b.name)), [employees]);
  const empById = (empId: string) => employees.find(e => e.empId === empId);
  const meAsEmployee = () => activeEmps.find(e => nameKey(e.name) === nameKey(user?.name || ''));

  const [list, setList] = useState<MR[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'Pending' | 'Approved' | 'Rejected' | 'All'>('Pending');
  const [mine, setMine] = useState(false);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [form, setForm] = useState<typeof BLANK | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [decide, setDecide] = useState<{ mr: MR; decision: 'Approved' | 'Rejected'; comment: string } | null>(null);

  const load = async () => {
    setLoading(true); setError('');
    try { setList(await apiFetch('/api/material-requests')); }
    catch (e: any) { setError(e?.message || 'Could not load material requests'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const isMine = (r: MR) => !!user && (r.requestedBy || '').includes(`(${user.email})`);
  const counts = useMemo(() => ({
    Pending: list.filter(r => r.status === 'Pending').length,
    Approved: list.filter(r => r.status === 'Approved').length,
    Rejected: list.filter(r => r.status === 'Rejected').length,
    All: list.length,
  }), [list]);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return list.filter(r => (tab === 'All' || r.status === tab) && (!mine || isMine(r))
      && (!t || `${r.mrNo} ${r.employeeName || ''} ${r.employeeEmpId || ''} ${r.itemDescription} ${r.specification} ${r.area} ${r.requestedBy} ${r.purpose}`.toLowerCase().includes(t)));
  }, [list, tab, mine, q]);   // eslint-disable-line react-hooks/exhaustive-deps

  const replace = (mr: MR) => setList(l => l.map(x => x.id === mr.id ? mr : x));

  const saveForm = async () => {
    if (!form) return;
    if (!form.employeeName.trim()) return alert('Select the employee who needs the material.');
    if (!form.itemDescription.trim()) return alert('Enter the item description.');
    if (!(Number(form.quantity) > 0)) return alert('Enter the quantity.');
    if (!form.purpose.trim()) return alert('Enter the reason / purpose.');
    setSaving(true);
    try {
      const body = JSON.stringify({ ...form, quantity: Number(form.quantity) });
      if (editId) replace(await apiFetch(`/api/material-requests/${editId}`, { method: 'PUT', body }));
      else { const mr = await apiFetch('/api/material-requests', { method: 'POST', body }); setList(l => [mr, ...l]); setTab('Pending'); }
      setForm(null); setEditId(null);
    } catch (e: any) { alert(e?.message || 'Could not save the request'); }
    finally { setSaving(false); }
  };

  const saveDecision = async () => {
    if (!decide) return;
    if (decide.decision === 'Rejected' && !decide.comment.trim()) return alert('Please give a reason for rejecting.');
    setSaving(true);
    try {
      replace(await apiFetch(`/api/material-requests/${decide.mr.id}/decision`, { method: 'POST', body: JSON.stringify({ decision: decide.decision, comment: decide.comment }) }));
      setDecide(null);
    } catch (e: any) { alert(e?.message || 'Could not save the decision'); }
    finally { setSaving(false); }
  };

  const cancel = async (mr: MR) => {
    if (!window.confirm(`Cancel ${mr.mrNo}?`)) return;
    try { replace(await apiFetch(`/api/material-requests/${mr.id}/cancel`, { method: 'POST', body: '{}' })); }
    catch (e: any) { alert(e?.message || 'Could not cancel'); }
  };
  const remove = async (mr: MR) => {
    if (!window.confirm(`Delete ${mr.mrNo} permanently?`)) return;
    try { await apiFetch(`/api/material-requests/${mr.id}`, { method: 'DELETE' }); setList(l => l.filter(x => x.id !== mr.id)); }
    catch (e: any) { alert(e?.message || 'Could not delete'); }
  };

  const inp: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '8px 10px', fontSize: 13, border: '1px solid #CBD5E1', borderRadius: 8, background: '#fff', color: '#1E293B' };
  const lbl: React.CSSProperties = { fontSize: 11, fontWeight: 700, color: '#475569', marginBottom: 4, display: 'block' };
  const setF = (k: keyof typeof BLANK, v: string) => setForm(f => f ? { ...f, [k]: v } : f);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Header */}
      <div className="glass-card" style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ width: 42, height: 42, borderRadius: 12, background: '#EEF2FF', color: '#4F46E5', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><PackagePlus size={22}/></div>
        <div>
          <div style={{ fontSize: 17, fontWeight: 800, color: '#1E293B' }}>Material Request</div>
          <div style={{ fontSize: 12, color: '#64748B' }}>Request material that is not available in the store · {isManager ? 'approve or reject with comments' : 'Manager / Deputy Manager approves'}</div>
        </div>
        {canRaise && (
          <button className="btn-primary" onClick={() => { const me = meAsEmployee(); setEditId(null); setForm({ ...BLANK, employeeName: me?.name || '', employeeEmpId: me?.empId || '' }); }} style={{ marginLeft: 'auto', fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}>
            <Plus size={15}/> New Material Request
          </button>
        )}
      </div>

      {/* Counts */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
        {([['Pending', 'Waiting for approval', '#D97706'], ['Approved', 'Approved requests', '#16A34A'], ['Rejected', 'Rejected requests', '#DC2626'], ['All', 'All requests', '#4F46E5']] as const).map(([k, sub, c]) => (
          <div key={k} className="glass-card" onClick={() => setTab(k)} style={{ padding: '12px 16px', borderTop: `3px solid ${c}`, cursor: 'pointer', outline: tab === k ? `2px solid ${c}40` : 'none' }}>
            <div style={{ fontSize: 26, fontWeight: 900, color: c, lineHeight: 1.1 }}>{counts[k]}</div>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#334155' }}>{k === 'All' ? 'Total' : k}</div>
            <div style={{ fontSize: 11, color: '#94A3B8' }}>{sub}</div>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 3, background: '#F1F5F9', padding: 3, borderRadius: 9 }}>
          {(['Pending', 'Approved', 'Rejected', 'All'] as const).map(k => (
            <button key={k} onClick={() => setTab(k)} style={{ padding: '6px 14px', borderRadius: 7, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 700,
              background: tab === k ? '#fff' : 'transparent', color: tab === k ? '#1E293B' : '#64748B', boxShadow: tab === k ? '0 1px 3px rgba(0,0,0,0.1)' : 'none' }}>
              {k} <span style={{ color: '#94A3B8' }}>{counts[k]}</span>
            </button>
          ))}
        </div>
        <label style={{ fontSize: 12, color: '#475569', display: 'flex', alignItems: 'center', gap: 5 }}>
          <input type="checkbox" checked={mine} onChange={e => setMine(e.target.checked)}/> My requests only
        </label>
        <div style={{ position: 'relative', marginLeft: 'auto', minWidth: 240 }}>
          <Search size={13} style={{ position: 'absolute', left: 10, top: 10, color: '#94A3B8' }}/>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search MR no., employee, item, area…" style={{ ...inp, paddingLeft: 28, height: 34, padding: '0 10px 0 28px' }}/>
        </div>
      </div>

      {/* Table */}
      <div className="glass-card" style={{ padding: 0, overflow: 'auto' }}>
        {loading ? <div style={{ padding: 32, textAlign: 'center', color: '#64748B' }}>Loading…</div>
        : error ? <div style={{ padding: 32, textAlign: 'center', color: '#B91C1C' }}>{error}</div>
        : (
          <table className="data-table" style={{ fontSize: 12, minWidth: 1100, tableLayout: 'fixed', width: '100%' }}>
            <colgroup>
              <col style={{ width: 28 }}/><col style={{ width: 125 }}/><col/><col style={{ width: 80 }}/><col style={{ width: 110 }}/>
              <col style={{ width: 95 }}/><col style={{ width: 75 }}/><col style={{ width: 180 }}/><col style={{ width: 110 }}/><col style={{ width: 200 }}/>
            </colgroup>
            <thead><tr>
              <th></th><th>MR No. / Date</th><th>Item &amp; Specification</th><th style={{ textAlign: 'center' }}>Qty</th><th>Area</th>
              <th>Required by</th><th>Priority</th><th>Employee</th><th>Status</th><th>Action / Comment</th>
            </tr></thead>
            <tbody>
              {shown.map(r => {
                const st = STATUS_STYLE[r.status]; const isOpen = open === r.id;
                const overdue = r.status === 'Pending' && r.requiredBy && r.requiredBy < todayIso();
                return (
                  <Fragment key={r.id}>
                    <tr style={{ background: isOpen ? '#F8FAFC' : undefined }}>
                      <td><button onClick={() => setOpen(isOpen ? null : r.id)} title="History" style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#94A3B8', padding: 0 }}>{isOpen ? <ChevronDown size={14}/> : <ChevronRight size={14}/>}</button></td>
                      <td><div style={{ fontWeight: 800, color: '#4F46E5', fontFamily: 'monospace', whiteSpace: 'nowrap', fontSize: 12 }}>{r.mrNo}</div><div style={{ fontSize: 11, color: '#94A3B8' }}>{fmtD(r.createdAt)}</div></td>
                      <td style={{ wordBreak: 'break-word' }}>
                        <div style={{ fontWeight: 700, color: '#1E293B' }}>{r.itemDescription}</div>
                        {r.specification && <div style={{ fontSize: 11, color: '#64748B' }}>{r.specification}</div>}
                        {r.purpose && <div style={{ fontSize: 11, color: '#94A3B8', fontStyle: 'italic' }}>Reason: {r.purpose}</div>}
                      </td>
                      <td style={{ textAlign: 'center', fontWeight: 800, color: '#1E293B' }}>{r.quantity} <span style={{ fontWeight: 500, color: '#64748B' }}>{r.unit}</span></td>
                      <td style={{ color: '#475569' }}>{r.area || 'Nil'}</td>
                      <td style={{ color: overdue ? '#DC2626' : '#475569', fontWeight: overdue ? 700 : 400 }}>{fmtD(r.requiredBy)}</td>
                      <td><span style={{ fontWeight: 700, color: PRIO_COLOR[r.priority] || '#64748B' }}>{r.priority}</span></td>
                      <td style={{ overflow: 'hidden' }} title={`Raised by ${r.requestedBy}`}>
                        {r.employeeName ? <>
                          <div style={{ fontWeight: 700, color: '#1E293B', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.employeeName}</div>
                          <div style={{ fontSize: 11, color: '#64748B', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{[r.employeeEmpId, empById(r.employeeEmpId || '')?.designation].filter(Boolean).join(' · ')}</div>
                          {nameKey(r.employeeName) !== nameKey(nameOnly(r.requestedBy)) && <div style={{ fontSize: 10, color: '#94A3B8' }}>raised by {nameOnly(r.requestedBy)}</div>}
                        </> : <div style={{ color: '#334155' }}>{nameOnly(r.requestedBy)}</div>}
                      </td>
                      <td><span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 9px', borderRadius: 12, fontSize: 11, fontWeight: 700, background: st.bg, color: st.tc }}>{st.icon}{r.status}</span></td>
                      <td>
                        {r.status === 'Pending' ? (
                          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                            {isManager && <>
                              <button onClick={() => setDecide({ mr: r, decision: 'Approved', comment: '' })} style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid #86EFAC', background: '#F0FDF4', color: '#15803D', fontWeight: 700, fontSize: 11, cursor: 'pointer' }}>✓ Approve</button>
                              <button onClick={() => setDecide({ mr: r, decision: 'Rejected', comment: '' })} style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid #FCA5A5', background: '#FEF2F2', color: '#B91C1C', fontWeight: 700, fontSize: 11, cursor: 'pointer' }}>✕ Reject</button>
                            </>}
                            {(isManager || isMine(r)) && <>
                              <button title="Edit" onClick={() => { setEditId(r.id); setForm({ employeeName: r.employeeName || '', employeeEmpId: r.employeeEmpId || '', itemDescription: r.itemDescription, specification: r.specification, quantity: String(r.quantity), unit: r.unit, area: r.area, requiredBy: r.requiredBy, priority: r.priority, purpose: r.purpose, relatedJob: r.relatedJob }); }} style={{ padding: '4px 7px', borderRadius: 6, border: '1px solid #E2E8F0', background: '#fff', color: '#64748B', cursor: 'pointer' }}><Edit2 size={12}/></button>
                              {isMine(r) && <button title="Cancel request" onClick={() => cancel(r)} style={{ padding: '4px 7px', borderRadius: 6, border: '1px solid #E2E8F0', background: '#fff', color: '#64748B', cursor: 'pointer' }}><Ban size={12}/></button>}
                            </>}
                            {!isManager && !isMine(r) && <span style={{ color: '#94A3B8' }}>Waiting for approval</span>}
                          </div>
                        ) : (
                          <div>
                            {r.decisionComment && <div style={{ color: '#334155', wordBreak: 'break-word' }}>“{r.decisionComment}”</div>}
                            <div style={{ fontSize: 11, color: '#94A3B8' }}>{r.status === 'Cancelled' ? 'Cancelled' : `${nameOnly(r.decisionBy)} · ${fmtD(r.decisionAt)}`}</div>
                            {isManager && <button title="Delete" onClick={() => remove(r)} style={{ marginTop: 3, padding: '2px 6px', borderRadius: 5, border: '1px solid #FECACA', background: '#fff', color: '#DC2626', cursor: 'pointer' }}><Trash2 size={11}/></button>}
                          </div>
                        )}
                      </td>
                    </tr>
                    {isOpen && (
                      <tr><td></td><td colSpan={9} style={{ background: '#F8FAFC', padding: '8px 12px' }}>
                        <div style={{ fontSize: 11, fontWeight: 800, color: '#475569', marginBottom: 4 }}>History</div>
                        {(r.history || []).slice().reverse().map((h, i) => (
                          <div key={i} style={{ fontSize: 12, color: '#334155', padding: '2px 0' }}>
                            <span style={{ color: '#94A3B8', display: 'inline-block', minWidth: 130 }}>{fmtDT(h.at)}</span>
                            <b style={{ color: STATUS_STYLE[h.action]?.tc || '#334155' }}>{h.action}</b> by {nameOnly(h.by)}{h.comment ? ` — “${h.comment}”` : ''}
                          </div>
                        ))}
                        {r.relatedJob && <div style={{ fontSize: 12, color: '#64748B', marginTop: 4 }}>Related job: {r.relatedJob}</div>}
                      </td></tr>
                    )}
                  </Fragment>
                );
              })}
              {shown.length === 0 && <tr><td colSpan={10} style={{ padding: 32, textAlign: 'center', color: '#94A3B8' }}>{tab === 'Pending' ? 'No requests waiting for approval.' : 'No material requests here.'}</td></tr>}
            </tbody>
          </table>
        )}
      </div>

      {/* New / edit request */}
      {form && (
        <div className="modal-overlay" onClick={() => !saving && setForm(null)}>
          <div className="glass-card" onClick={e => e.stopPropagation()} style={{ width: 'min(640px, 94vw)', padding: 22, maxHeight: '90vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', alignItems: 'center', marginBottom: 14 }}>
              <div style={{ fontSize: 16, fontWeight: 800, color: '#1E293B' }}>{editId ? 'Edit Material Request' : 'New Material Request'}</div>
              <button onClick={() => setForm(null)} style={{ marginLeft: 'auto', border: 'none', background: 'none', cursor: 'pointer', color: '#64748B' }}><X size={18}/></button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <label style={{ gridColumn: '1 / -1' }}><span style={lbl}>Employee (who needs the material) *</span>
                <select style={inp} value={form.employeeEmpId || (form.employeeName ? `name:${form.employeeName}` : '')}
                  onChange={e => { const emp = empById(e.target.value); setForm(f => f ? { ...f, employeeEmpId: emp?.empId || '', employeeName: emp?.name || '' } : f); }}>
                  <option value="">Select employee</option>
                  {form.employeeName && !form.employeeEmpId && <option value={`name:${form.employeeName}`}>{form.employeeName}</option>}
                  {activeEmps.map(e => <option key={e.id} value={e.empId}>{e.name} — {e.designation || 'Employee'} ({e.empId})</option>)}
                </select></label>
              <label style={{ gridColumn: '1 / -1' }}><span style={lbl}>Item description *</span>
                <input style={inp} autoFocus value={form.itemDescription} onChange={e => setF('itemDescription', e.target.value)} placeholder="e.g. Contactor 3-pole 40A"/></label>
              <label style={{ gridColumn: '1 / -1' }}><span style={lbl}>Specification / part no. / make</span>
                <input style={inp} value={form.specification} onChange={e => setF('specification', e.target.value)} placeholder="e.g. Siemens 3RT2026-1AP00, 230V coil"/></label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <label><span style={lbl}>Quantity *</span><input style={inp} type="number" min={0} value={form.quantity} onChange={e => setF('quantity', e.target.value)}/></label>
                <label><span style={lbl}>Unit</span><select style={inp} value={form.unit} onChange={e => setF('unit', e.target.value)}>{UNITS.map(u => <option key={u}>{u}</option>)}</select></label>
              </div>
              <label><span style={lbl}>Area / location</span>
                <select style={inp} value={form.area} onChange={e => setF('area', e.target.value)}><option value="">Select area</option>{AREAS.map(a => <option key={a}>{a}</option>)}</select></label>
              <label><span style={lbl}>Required by</span><input style={inp} type="date" min={todayIso()} value={form.requiredBy} onChange={e => setF('requiredBy', e.target.value)}/></label>
              <label><span style={lbl}>Priority</span>
                <select style={inp} value={form.priority} onChange={e => setF('priority', e.target.value)}>{PRIORITIES.map(p => <option key={p}>{p}</option>)}</select></label>
              <label style={{ gridColumn: '1 / -1' }}><span style={lbl}>Reason / purpose *</span>
                <textarea rows={3} style={{ ...inp, resize: 'vertical', fontFamily: 'inherit' }} value={form.purpose} onChange={e => setF('purpose', e.target.value)} placeholder="Why is it needed? e.g. Lehr fan contactor burnt, no spare in store"/></label>
              <label style={{ gridColumn: '1 / -1' }}><span style={lbl}>Related job (optional)</span>
                <input style={inp} value={form.relatedJob} onChange={e => setF('relatedJob', e.target.value)} placeholder="e.g. JOB-2026-145"/></label>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
              <button className="btn-secondary" onClick={() => setForm(null)} disabled={saving} style={{ fontSize: 13 }}>Cancel</button>
              <button className="btn-primary" onClick={saveForm} disabled={saving} style={{ fontSize: 13 }}>{saving ? 'Saving…' : editId ? 'Save changes' : 'Submit request'}</button>
            </div>
          </div>
        </div>
      )}

      {/* Approve / reject with comment */}
      {decide && (
        <div className="modal-overlay" onClick={() => !saving && setDecide(null)}>
          <div className="glass-card" onClick={e => e.stopPropagation()} style={{ width: 'min(520px, 94vw)', padding: 22 }}>
            <div style={{ fontSize: 16, fontWeight: 800, color: decide.decision === 'Approved' ? '#15803D' : '#B91C1C', marginBottom: 4 }}>
              {decide.decision === 'Approved' ? '✓ Approve' : '✕ Reject'} {decide.mr.mrNo}
            </div>
            <div style={{ fontSize: 13, color: '#334155', marginBottom: 12 }}>
              <b>{decide.mr.itemDescription}</b> — {decide.mr.quantity} {decide.mr.unit} · for {decide.mr.employeeName || nameOnly(decide.mr.requestedBy)}
              {decide.mr.purpose && <div style={{ fontSize: 12, color: '#64748B', marginTop: 4 }}>Reason: {decide.mr.purpose}</div>}
            </div>
            <label><span style={lbl}>Comment {decide.decision === 'Rejected' ? '* (required)' : '(optional)'}</span>
              <textarea rows={3} autoFocus style={{ ...inp, resize: 'vertical', fontFamily: 'inherit' }} value={decide.comment}
                onChange={e => setDecide(d => d ? { ...d, comment: e.target.value } : d)}
                placeholder={decide.decision === 'Approved' ? 'e.g. Approved — raise RFQ with 2 quotations' : 'e.g. Use the spare from Furnace panel store'}/></label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
              <button className="btn-secondary" onClick={() => setDecide(null)} disabled={saving} style={{ fontSize: 13 }}>Cancel</button>
              <button onClick={saveDecision} disabled={saving} style={{ fontSize: 13, padding: '8px 16px', borderRadius: 8, border: 'none', cursor: 'pointer', fontWeight: 700, color: '#fff', background: decide.decision === 'Approved' ? '#16A34A' : '#DC2626' }}>
                {saving ? 'Saving…' : decide.decision === 'Approved' ? 'Approve' : 'Reject'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

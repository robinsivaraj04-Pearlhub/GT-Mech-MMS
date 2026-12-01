import { useMemo, useState, Fragment } from 'react';
import { ChevronDown, ChevronRight, History, Check, X } from 'lucide-react';
import { apiFetch } from '../utils/api';
import { STATUS_FLOW, REJECTED, STATUS_WEB, normaliseStatus, isRejected, stepOf, statusLabel, type StatusChange } from '../config/purchaseStatus';

// Purchase History: for every item, the date it reached each workflow stage,
// taken from the status change log the server writes on every status change.

export interface Rec {
  id: string; itemDescription: string; prNumber: string; requestDate: string;
  currentStatus: string; statusHistory?: StatusChange[]; updatedAt?: string;
  // payment / store details (shown when a row is opened)
  budget?: number; paymentStatus?: string; receivedDate?: string; paymentHistory?: { date: string; amount: number; remarks?: string }[];
  storage?: string; storageQty?: number; storageUnit?: string;
}

const DAY = 86400000;
export const fmt = (d: Date) => d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' });
const fmtTime = (d: Date) => d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
// Whole calendar days between two dates (10 Oct → 19 Oct = 9), ignoring time of day
const dayNo = (d: Date) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY);
export const days = (a: Date, b: Date) => Math.max(0, dayNo(b) - dayNo(a));
// "2026-10-10" is a calendar date — read it as local midnight, not UTC
const parseDay = (s: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(s); };
const SHORT: Record<string, string> = {
  'RFQ created': 'RFQ Created', 'Quotation Received': 'Quotation Received',
  'Technical Review Under Progress': 'Tech. Review In Progress', 'Technical Review Done': 'Tech. Review Done',
  'PO done': 'PO Done', 'Partially Received': 'Partially Received', 'Material Received': 'Material Received',
};

export function analyse(r: Rec) {
  const log = (r.statusHistory || [])
    .map(h => ({ status: normaliseStatus(h.status), from: normaliseStatus(h.from || ''), at: new Date(h.at), edited: !!h.edited }))
    .filter(h => !isNaN(h.at.getTime()))
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  const reached = new Map<string, Date>();
  const editedSteps = new Set<string>();
  for (const h of log) if (!reached.has(h.status)) { reached.set(h.status, h.at); if (h.edited) editedSteps.add(h.status); }
  const current = normaliseStatus(r.currentStatus || '');
  const curStep = stepOf(current);
  const rejectedAt = [...log].reverse().find(h => h.status === REJECTED)?.at;
  const lastChange = log.length ? log[log.length - 1].at : (r.updatedAt ? new Date(r.updatedAt) : null);
  // Request date and "RFQ created" are the same moment → one start date
  const start = r.requestDate ? parseDay(r.requestDate) : (reached.get('RFQ created') ?? log[0]?.at);
  const doneAt = reached.get('Material Received');
  const completed = current === 'Material Received' || current === REJECTED;
  const endAt = doneAt ?? rejectedAt;          // when it was completed / rejected (if logged)
  return { log, reached, editedSteps, current, curStep, rejectedAt, lastChange, start, doneAt, completed, endAt };
}

// What each of the 7 step cells shows — shared by the page and the PDF report
export type Cell =
  | { kind: 'date'; date: Date; gap: number | null; current: boolean; edited?: boolean }   // reached on a recorded date
  | { kind: 'current' }                                                  // current step, reached before tracking
  | { kind: 'done' }                                                     // passed, no date recorded
  | { kind: 'nil' };                                                     // not reached
export function stageCells(a: ReturnType<typeof analyse>): Cell[] {
  const cells: Cell[] = [];
  // Step 1: request date = RFQ created
  cells.push(a.start ? { kind: 'date', date: a.start, gap: null, current: a.current === 'RFQ created' }
                     : a.current === 'RFQ created' ? { kind: 'current' } : { kind: 'nil' });
  let prev: Date | undefined = a.start;
  STATUS_FLOW.slice(1).forEach((st, j) => {
    const step = j + 2, d = a.reached.get(st);
    if (d) { cells.push({ kind: 'date', date: d, gap: prev ? days(prev, d) : null, current: a.current === st, edited: a.editedSteps.has(st) }); prev = d; }
    else if (a.current === st) cells.push({ kind: 'current' });
    else if (a.curStep > step) cells.push({ kind: 'done' });
    else cells.push({ kind: 'nil' });
  });
  return cells;
}

// Columns shown: "Technical Review" combines step 3 (in progress) and step 4 (done) in one column
export const COLS: { label: string; steps: string[] }[] = [
  { label: 'Request / RFQ Created', steps: ['RFQ created'] },
  { label: 'Quotation Received', steps: ['Quotation Received'] },
  { label: 'Technical Review', steps: ['Technical Review Under Progress', 'Technical Review Done'] },
  { label: 'PO Done', steps: ['PO done'] },
  { label: 'Partially Received', steps: ['Partially Received'] },
  { label: 'Material Received', steps: ['Material Received'] },
];
export type ColCell = Cell & { note?: string; colorStep: string };
function mergeReview(s: Cell, d: Cell): ColCell {
  const IP = 'Technical Review Under Progress', DONE = 'Technical Review Done';
  if (d.kind === 'date') return { kind: 'date', date: d.date, gap: s.kind === 'date' ? (s.gap ?? 0) + (d.gap ?? 0) : d.gap, current: d.current, edited: d.edited || (s.kind === 'date' && !!s.edited),
    note: s.kind === 'date' ? `started ${fmt(s.date)}` : 'review done', colorStep: DONE };
  if (s.kind === 'date') return { ...s, current: s.current || d.kind === 'current', note: d.kind === 'nil' ? 'in progress' : 'review done', colorStep: d.kind === 'nil' ? IP : DONE };
  if (d.kind === 'current' || s.kind === 'current') return { kind: 'current', note: d.kind === 'current' ? 'review done' : 'in progress', colorStep: d.kind === 'current' ? DONE : IP };
  if (d.kind === 'done' || s.kind === 'done') return { kind: 'done', colorStep: DONE };
  return { kind: 'nil', colorStep: IP };
}
/** the 6 columns (Technical Review combined) — used by the page and the PDF report */
export function columnCells(a: ReturnType<typeof analyse>): ColCell[] {
  const c = stageCells(a);
  return [{ ...c[0], colorStep: 'RFQ created' }, { ...c[1], colorStep: 'Quotation Received' }, mergeReview(c[2], c[3]),
    { ...c[4], colorStep: 'PO done' }, { ...c[5], colorStep: 'Partially Received' }, { ...c[6], colorStep: 'Material Received' }];
}

// Uniform square-cornered box used for every step cell
function StageBox({ cell, color, title, onEdit, note, wide }: { cell: Cell; color: string; title: string; onEdit?: () => void; note?: string; wide?: boolean }) {
  const base: React.CSSProperties = {
    width: wide ? 112 : 92, height: note ? 52 : 42, margin: '0 auto', boxSizing: 'border-box', borderRadius: 3, position: 'relative',
    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
    fontSize: 11, fontWeight: 700, lineHeight: 1.25,
  };
  if (onEdit && cell.kind !== 'nil') {
    // Editable: click opens the date editor
    return (
      <div onClick={e => { e.stopPropagation(); onEdit(); }} title={`${title}\nClick to set the actual date`} style={{ cursor: 'pointer' }} className="stage-box-edit">
        <StageBox cell={cell} color={color} title="" note={note} wide={wide}/>
      </div>
    );
  }
  if (cell.kind === 'date') return (
    <div title={title} style={{ ...base, border: `1.5px solid ${color}`, background: cell.current ? color : '#fff', color: cell.current ? '#fff' : '#1e293b' }}>
      {fmt(cell.date)}
      {cell.gap !== null && <span style={{ fontSize: 10, fontWeight: 600, opacity: 0.85 }}>+{cell.gap} day{cell.gap === 1 ? '' : 's'}</span>}
      {note && <span style={{ fontSize: 9, fontWeight: 600, opacity: 0.8 }}>{note}</span>}
      {cell.edited && <span title="Date entered manually" style={{ position: 'absolute', top: 1, right: 3, fontSize: 9, opacity: 0.8 }}>✎</span>}
    </div>
  );
  if (cell.kind === 'current') return (
    <div title="Current step — reached before history tracking started" style={{ ...base, border: `1.5px solid ${color}`, background: color, color: '#fff' }}>
      Current<span style={{ fontSize: 10, fontWeight: 600, opacity: 0.85 }}>No date</span>{note && <span style={{ fontSize: 9, fontWeight: 600, opacity: 0.8 }}>{note}</span>}
    </div>
  );
  if (cell.kind === 'done') return (
    <div title="Passed — no date recorded" style={{ ...base, border: '1.5px solid #cbd5e1', background: '#f1f5f9', color: '#64748b' }}>
      ✓<span style={{ fontSize: 10, fontWeight: 600 }}>Done</span>
    </div>
  );
  return <div title="Not reached yet" style={{ ...base, border: '1.5px dashed #e2e8f0', background: '#fff', color: '#cbd5e1', fontWeight: 600 }}>Nil</div>;
}

// Inline editor shown in place of a step box
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function DateEditor({ initial, onSave, onCancel }: { initial: Date | null; onSave: (v: string) => Promise<void>; onCancel: () => void }) {
  const [v, setV] = useState(initial ? ymd(initial) : ymd(new Date()));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const save = async () => {
    if (!v) return;
    setBusy(true); setErr('');
    try { await onSave(v); } catch (e: any) { setErr(e?.message || 'Could not save'); setBusy(false); }
  };
  const btn = (bg: string): React.CSSProperties => ({ width: 24, height: 22, border: 'none', borderRadius: 3, background: bg, color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 });
  return (
    <div onClick={e => e.stopPropagation()} style={{ width: 120, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 3 }}>
      <input type="date" value={v} max={ymd(new Date())} autoFocus onChange={e => setV(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') save(); if (e.key === 'Escape') onCancel(); }}
        style={{ width: '100%', boxSizing: 'border-box', fontSize: 11, padding: '3px 4px', border: '1.5px solid #6366f1', borderRadius: 3 }}/>
      <div style={{ display: 'flex', gap: 4, justifyContent: 'center' }}>
        <button type="button" title="Save" disabled={busy} onClick={save} style={btn('#16a34a')}><Check size={13}/></button>
        <button type="button" title="Cancel" disabled={busy} onClick={onCancel} style={btn('#94a3b8')}><X size={13}/></button>
      </div>
      {err && <div style={{ fontSize: 10, color: '#dc2626' }}>{err}</div>}
    </div>
  );
}

function ReviewEditor({ start, done, onSave, onCancel }: { start: Date | null; done: Date | null; onSave: (s: string, d: string) => Promise<void>; onCancel: () => void }) {
  const [a, setA] = useState(start ? ymd(start) : ''), [b, setB] = useState(done ? ymd(done) : '');
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const save = async () => { if (b && a && b < a) { setErr('Done is before start'); return; } setBusy(true); setErr(''); try { await onSave(a, b); } catch (e: any) { setErr(e?.message || 'Could not save'); setBusy(false); } };
  const inp: React.CSSProperties = { width: '100%', boxSizing: 'border-box', fontSize: 11, padding: '2px 4px', border: '1.5px solid #6366f1', borderRadius: 3 };
  const btn = (bg: string): React.CSSProperties => ({ width: 24, height: 22, border: 'none', borderRadius: 3, background: bg, color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 });
  return (
    <div onClick={e => e.stopPropagation()} style={{ width: 128, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 2, textAlign: 'left' }}>
      <span style={{ fontSize: 9, fontWeight: 700, color: '#64748b' }}>Review started</span>
      <input type="date" value={a} max={ymd(new Date())} autoFocus onChange={e => setA(e.target.value)} style={inp}/>
      <span style={{ fontSize: 9, fontWeight: 700, color: '#64748b' }}>Review done</span>
      <input type="date" value={b} max={ymd(new Date())} onChange={e => setB(e.target.value)} style={inp}/>
      <div style={{ display: 'flex', gap: 4, justifyContent: 'center', marginTop: 2 }}>
        <button type="button" title="Save" disabled={busy} onClick={save} style={btn('#16a34a')}><Check size={13}/></button>
        <button type="button" title="Cancel" disabled={busy} onClick={onCancel} style={btn('#94a3b8')}><X size={13}/></button>
      </div>
      {err && <div style={{ fontSize: 10, color: '#dc2626' }}>{err}</div>}
    </div>
  );
}
const money = (n: number) => `AED ${(Number(n) || 0).toLocaleString('en-US')}`;
const fmtD = (s?: string) => s ? fmt(parseDay(s)) : '—';

export default function PurchaseStatusHistory({ records, canEdit = false, onUpdated }: {
  records: Rec[];
  canEdit?: boolean;                       // show the date editor (not for guests)
  onUpdated?: (updated: any) => void;      // record returned by the server after an edit
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; k: number } | null>(null);
  // Step 1 is the request date; other steps are entries in the status history
  const saveDate = async (r: Rec, k: number, value: string, keepOpen = false) => {
    const [Y, Mo, D] = value.split('-').map(Number);
    const updated = k === 0
      ? await apiFetch(`/api/purchase-followup/${r.id}`, { method: 'PUT', body: JSON.stringify({ requestDate: value }) })
      : await apiFetch(`/api/purchase-followup/${r.id}/stage-date`, { method: 'PATCH',
          body: JSON.stringify({ status: STATUS_FLOW[k], date: new Date(Y, Mo - 1, D, 12).toISOString() }) });
    onUpdated?.(updated);
    if (!keepOpen) setEditing(null);
  };
  const [view, setView] = useState<'pending' | 'completed'>('pending');
  const all = useMemo(() => records.map(r => ({ r, a: analyse(r) })), [records]);
  const pendingRows   = useMemo(() => all.filter(x => !x.a.completed)
    .sort((x, y) => (x.a.start?.getTime() ?? Infinity) - (y.a.start?.getTime() ?? Infinity)), [all]);   // oldest request first
  const finishedAt = (a: ReturnType<typeof analyse>) => (a.endAt ?? a.lastChange)?.getTime() ?? 0;
  const completedRows = useMemo(() => all.filter(x => x.a.completed)
    .sort((x, y) => finishedAt(y.a) - finishedAt(x.a)), [all]);   // latest completed first
  const rows = view === 'pending' ? pendingRows : completedRows;

  const weekAgo = Date.now() - 7 * DAY;
  const changesThisWeek = rows.reduce((n, { a }) => n + a.log.filter(h => h.at.getTime() >= weekAgo).length, 0);
  const atStage = (st: string) => rows.filter(({ a }) => a.current === st).length;
  const summaryStages = view === 'pending' ? STATUS_FLOW.slice(0, -1) : ['Material Received', REJECTED];
  const today = new Date();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Pending / Completed */}
      <div style={{ display: 'flex', gap: 4, background: '#F1F5F9', padding: 4, borderRadius: 10, width: 'fit-content' }}>
        {([
          { key: 'pending',   label: 'Pending',   count: pendingRows.length,   color: '#f59e0b' },
          { key: 'completed', label: 'Completed', count: completedRows.length, color: '#16a34a' },
        ] as const).map(t => (
          <button key={t.key} onClick={() => { setView(t.key); setOpen(null); }} style={{
            display: 'flex', alignItems: 'center', gap: 8, padding: '7px 16px', borderRadius: 8, border: 'none', cursor: 'pointer',
            fontSize: 13, fontWeight: 700, background: view === t.key ? '#fff' : 'transparent', color: view === t.key ? t.color : '#64748b',
            boxShadow: view === t.key ? '0 1px 3px rgba(15,23,42,0.12)' : 'none',
          }}>
            {t.label}
            <span style={{ padding: '0 8px', borderRadius: 20, fontSize: 11, background: view === t.key ? `${t.color}22` : '#E2E8F0', color: view === t.key ? t.color : '#64748b' }}>{t.count}</span>
          </button>
        ))}
        <span style={{ alignSelf: 'center', fontSize: 11, color: '#94a3b8', padding: '0 8px' }}>
          {view === 'pending' ? 'Not yet received · oldest request first' : 'Material received or rejected · latest first'}
        </span>
      </div>

      {/* Where items are now */}
      <div style={{ background: '#fff', border: '1px solid #E2E8F0', borderRadius: 12, padding: '12px 14px', display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <History size={16} color="#6366f1"/>
        <span style={{ fontSize: 12, fontWeight: 700, color: '#334155', marginRight: 4 }}>Items at each stage</span>
        {summaryStages.map(st => (
          <span key={st} title={st} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '3px 10px', borderRadius: 20, fontSize: 11, fontWeight: 700, background: STATUS_WEB[st]?.bg, color: '#fff' }}>
            {statusLabel(st).replace(/^(\d+)\. .*/, '$1')}{isRejected(st) ? '✕' : ''} {SHORT[st] || 'Rejected'} <span style={{ background: 'rgba(255,255,255,0.25)', borderRadius: 10, padding: '0 6px' }}>{atStage(st)}</span>
          </span>
        ))}
        <span style={{ marginLeft: 'auto', fontSize: 12, color: '#64748b' }}>{changesThisWeek} status change{changesThisWeek === 1 ? '' : 's'} in the last 7 days</span>
      </div>

      <div style={{ background: '#fff', border: '1px solid #E2E8F0', borderRadius: 12, overflow: 'auto' }}>
        <table className="data-table" style={{ minWidth: 1300 }}>
          <thead>
            <tr>
              <th style={{ width: 28 }}></th>
              <th style={{ minWidth: 240 }}>Item / PR No.</th>
              <th style={{ textAlign: 'center', minWidth: 104, borderBottom: `3px solid ${STATUS_WEB['RFQ created'].bg}` }}>
                <div style={{ fontSize: 10, color: '#94a3b8' }}>Step 1</div>Request / RFQ Created
              </th>
              {COLS.slice(1).map((c, i) => (
                <th key={c.label} style={{ textAlign: 'center', minWidth: c.steps.length > 1 ? 116 : 92, borderBottom: `3px solid ${STATUS_WEB[c.steps[c.steps.length - 1]].bg}` }}>
                  <div style={{ fontSize: 10, color: '#94a3b8' }}>Step {i + 2}</div>{c.label}
                </th>
              ))}
              <th style={{ textAlign: 'center' }}>{view === 'pending' ? 'Days open' : 'Total days'}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ r, a }) => {
              const isOpen = open === r.id;
              return (
                <Fragment key={r.id}>
                  <tr onClick={() => setOpen(isOpen ? null : r.id)} style={{ cursor: 'pointer', background: isOpen ? '#EEF2FF' : undefined }}>
                    <td>{isOpen ? <ChevronDown size={14}/> : <ChevronRight size={14}/>}</td>
                    <td style={{ minWidth: 240, maxWidth: 320 }}>
                      <div style={{ fontWeight: 600, color: '#111827' }}>{r.itemDescription}</div>
                      <div style={{ fontSize: 11, color: '#60a5fa', fontFamily: 'monospace' }}>{r.prNumber}</div>
                      {a.rejectedAt && <div style={{ fontSize: 11, color: '#475569', fontWeight: 700 }}>✕ {REJECTED} · {fmt(a.rejectedAt)}</div>}
                    </td>
                    {columnCells(a).map((cell, ci) => {
                      const col = COLS[ci], k = STATUS_FLOW.indexOf(col.steps[0] as any), review = col.steps.length > 1;
                      const sAt = a.reached.get('Technical Review Under Progress') ?? null, dAt = a.reached.get('Technical Review Done') ?? null;
                      return (
                        <td key={col.label} style={{ textAlign: 'center', padding: '6px 4px' }}>
                          {editing?.id === r.id && editing.k === k ? (
                            review
                              ? <ReviewEditor start={sAt} done={dAt} onCancel={() => setEditing(null)}
                                  onSave={async (v1, v2) => { if (v1 && v1 !== (sAt ? ymd(sAt) : '')) await saveDate(r, 2, v1, true); if (v2 && v2 !== (dAt ? ymd(dAt) : '')) await saveDate(r, 3, v2, true); setEditing(null); }}/>
                              : <DateEditor initial={cell.kind === 'date' ? cell.date : null} onSave={v => saveDate(r, k, v)} onCancel={() => setEditing(null)}/>
                          ) : (
                            <StageBox cell={cell} color={STATUS_WEB[cell.colorStep].bg} note={cell.note} wide={review}
                              title={review ? `Technical Review — started: ${sAt ? fmtTime(sAt) : 'not recorded'} · done: ${dAt ? fmtTime(dAt) : 'not yet'}`
                                : cell.kind === 'date' ? `${k === 0 ? 'Requested / RFQ created' : col.steps[0]}: ${fmtTime(cell.date)}` : col.steps[0]}
                              onEdit={canEdit ? () => setEditing({ id: r.id, k }) : undefined}/>
                          )}
                        </td>
                      );
                    })}
                    <td style={{ textAlign: 'center', fontSize: 12, whiteSpace: 'nowrap' }}>
                      {a.completed ? (
                        a.start && a.endAt
                          ? <span style={{ fontWeight: 700, color: a.doneAt ? '#16a34a' : '#475569' }}>{days(a.start, a.endAt)} days</span>
                          : <span style={{ color: a.current === REJECTED ? '#475569' : '#16a34a', fontWeight: 600 }} title="Completed before history tracking started">{a.current === REJECTED ? 'Rejected' : 'Received'}</span>
                      ) : a.start ? (
                        <span style={{ color: '#b45309', fontWeight: 600 }} title="Still open — days so far">{days(a.start, today)} days</span>
                      ) : <span style={{ color: '#cbd5e1' }}>Nil</span>}
                    </td>
                  </tr>
                  {isOpen && (
                    <tr>
                      <td></td>
                      <td colSpan={COLS.length + 2} style={{ background: '#F8FAFC', padding: '10px 14px' }}>
                        {(() => {
                          const pays = r.paymentHistory || [], paid = pays.reduce((t, p) => t + (Number(p.amount) || 0), 0), total = Number(r.budget) || 0;
                          const full = (total > 0 && paid >= total) || r.paymentStatus === 'Payment Done', rem = full ? 0 : Math.max(0, total - paid);
                          if (!pays.length && !r.paymentStatus && !a.completed && !total) return null;
                          const box = (l: string, v: string, c = '#0f172a') => <div style={{ background: '#fff', border: '1px solid #E2E8F0', borderRadius: 8, padding: '6px 10px', minWidth: 110 }}><div style={{ fontSize: 10, color: '#64748b' }}>{l}</div><div style={{ fontSize: 13, fontWeight: 800, color: c }}>{v}</div></div>;
                          return (
                            <div style={{ marginBottom: 12 }}>
                              <div style={{ fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 6 }}>Payment history</div>
                              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                                {box('PO total', total ? money(total) : '—')}
                                {box('Paid', paid ? money(paid) : '—', '#7c3aed')}
                                {box('Remaining', full ? '✓ Fully paid' : rem ? money(rem) : '—', full ? '#16a34a' : '#d97706')}
                                {box('Payment status', r.paymentStatus || (full ? 'Payment Done' : 'Not set'), full ? '#16a34a' : '#475569')}
                                {box('Received date', fmtD(r.receivedDate))}
                                {r.storage ? box('Storage', `${r.storage}${r.storageQty ? ` · ${r.storageQty} ${(r.storageUnit || '').toLowerCase()}` : ''}`, '#0f766e') : null}
                              </div>
                              {pays.length ? (
                                <table style={{ fontSize: 12, borderCollapse: 'collapse', minWidth: 460 }}>
                                  <thead><tr style={{ color: '#64748b', textAlign: 'left' }}><th style={{ padding: '3px 12px 3px 0' }}>#</th><th style={{ padding: '3px 12px 3px 0' }}>Paid on</th><th style={{ padding: '3px 12px 3px 0', textAlign: 'right' }}>Amount</th><th style={{ padding: '3px 12px 3px 0', textAlign: 'right' }}>Balance after</th><th style={{ padding: '3px 0' }}>Remarks</th></tr></thead>
                                  <tbody>{pays.map((p, i) => { const cum = pays.slice(0, i + 1).reduce((t, x) => t + (Number(x.amount) || 0), 0), after = Math.max(0, total - cum); return (
                                    <tr key={i}><td style={{ padding: '3px 12px 3px 0', color: '#7c3aed', fontWeight: 700 }}>P{i + 1}</td><td style={{ padding: '3px 12px 3px 0' }}>{fmtD(p.date)}</td>
                                      <td style={{ padding: '3px 12px 3px 0', textAlign: 'right', fontWeight: 700 }}>{money(p.amount)}</td>
                                      <td style={{ padding: '3px 12px 3px 0', textAlign: 'right', color: after ? '#d97706' : '#16a34a' }}>{total ? (after ? money(after) : '✓ cleared') : '—'}</td>
                                      <td style={{ padding: '3px 0', color: '#475569' }}>{p.remarks || '—'}</td></tr>); })}</tbody>
                                </table>
                              ) : <div style={{ fontSize: 12, color: '#94a3b8' }}>No payment entered{full ? ' (marked Payment Done)' : ''}.</div>}
                            </div>
                          );
                        })()}
                        <div style={{ fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 6 }}>Status change log</div>
                        {a.log.length === 0 ? (
                          <div style={{ fontSize: 12, color: '#94a3b8' }}>
                            No changes recorded yet. Dates are recorded from now on whenever the status is changed.
                            {a.current && <> Current status: <b>{statusLabel(a.current)}</b>.</>}
                          </div>
                        ) : (
                          <table style={{ fontSize: 12, borderCollapse: 'collapse' }}>
                            <tbody>
                              {[...a.log].reverse().map((h, i) => (
                                <tr key={i}>
                                  <td style={{ padding: '3px 12px 3px 0', color: '#64748b', whiteSpace: 'nowrap' }}>{fmtTime(h.at)}</td>
                                  <td style={{ padding: '3px 6px', color: '#94a3b8' }}>{h.from ? statusLabel(h.from) : 'New item'}</td>
                                  <td style={{ padding: '3px 6px', color: '#94a3b8' }}>→</td>
                                  <td style={{ padding: '3px 6px' }}>
                                    <span style={{ padding: '1px 8px', borderRadius: 6, fontWeight: 700, color: '#fff', background: STATUS_WEB[h.status]?.bg || '#94a3b8' }}>{statusLabel(h.status) || 'Nil'}</span>
                                    {h.from && stepOf(h.status) && stepOf(h.from) > stepOf(h.status) && <span style={{ marginLeft: 6, color: '#dc2626', fontWeight: 600 }}>moved back</span>}
                                    {h.edited && <span style={{ marginLeft: 6, color: '#6366f1', fontWeight: 600 }}>✎ date entered manually</span>}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {rows.length === 0 && (
              <tr><td colSpan={COLS.length + 3} style={{ textAlign: 'center', padding: 32, color: '#94a3b8' }}>{view === 'pending' ? 'No pending items match.' : 'No completed items match.'}</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <div style={{ fontSize: 11, color: '#94a3b8' }}>
        Dates are recorded automatically each time the Current Status changes. "+N days" = days since the previous stage (or since the request date).
        Click any Done, Current or dated box to enter the actual date the step happened (✎ = date entered manually). "Nil" = step not reached yet.
      </div>
    </div>
  );
}

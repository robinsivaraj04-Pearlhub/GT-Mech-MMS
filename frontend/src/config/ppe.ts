// PPE master list + requests (Safety → PPE Requests)

export interface PpeItem {
  id: string; name: string; category: string; spec: string; unit: string; sized: boolean; sizeType: '' | 'shoe' | 'coverall' | 'glove' | string;
  qtyPerIssue: number; everyMonths: number; projectQty: number; projectPer: 'project' | 'month' | 'week' | 'day' | 'none'; active: boolean; sortOrder: number; minStock?: number; remarks: string;
}
export interface PpeLine { empId: string; empName: string; designation: string; shoeSize: string; coverallSize: string; gloveSize: string; qty: Record<string, number>; remarks: string; }
export interface PpeProjLine { itemId: string; name: string; unit: string; spec: string; projectQty: number; projectPer: string; qty: number; include: boolean; }
export interface PpeRequest {
  id: string; requestNo: string; type: 'Monthly' | 'Project'; month: string;
  items: { itemId: string; name: string; category: string; spec: string; unit: string }[];
  lines: PpeLine[];
  project?: { name: string; location: string; manpowerType: string; contractor: string; manpower: number; startDate: string; endDate: string; days: number };
  projLines: PpeProjLine[];
  notes: string; status: 'Draft' | 'Sent' | 'Partly received' | 'Received' | 'Closed';
  rejected?: { rid: string; itemId: string; name: string; unit: string; size: string; qty: number; reason: string; date: string; by: string }[]; sentTo: string; sentCc: string; sentAt?: string; receivedAt: string; createdBy: string;
  history: { action: string; by: string; at: string; comment: string }[]; createdAt: string; updatedAt: string;
}

export const PPE_CATEGORIES = ['Head', 'Eye & face', 'Arc flash', 'Hand', 'Foot', 'Body', 'Hearing', 'Respiratory', 'Fall protection', 'Heat stress', 'Other'];
export const PPE_UNITS = ['Nos', 'Pair', 'Set', 'Box', 'Pack'];
export const PROJECT_PER: [string, string][] = [['project', 'per person (once)'], ['month', 'per person / month'], ['week', 'per person / week'], ['day', 'per person / day'], ['none', 'not for projects']];
export const SIZE_TYPES: [string, string][] = [['', '—'], ['shoe', 'Shoe size'], ['coverall', 'Coverall size'], ['glove', 'Glove size']];

export const monthLabel = (m: string) => { if (!/^\d{4}-\d{2}$/.test(m || '')) return m || ''; const [y, mo] = m.split('-').map(Number); return new Date(y, mo - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }); };
export const monthsBetween = (a: string, b: string) => { const [ya, ma] = a.split('-').map(Number), [yb, mb] = b.split('-').map(Number); return (yb - ya) * 12 + (mb - ma); };
export const projectDays = (s: string, e: string) => (s && e && e >= s) ? Math.round((new Date(e + 'T00:00:00').getTime() - new Date(s + 'T00:00:00').getTime()) / 86400000) + 1 : 0;
export const periodsFor = (per: string, days: number) => per === 'project' ? 1 : per === 'month' ? Math.ceil(days / 30) : per === 'week' ? Math.ceil(days / 7) : per === 'day' ? days : 0;
export const projectQtyOf = (it: { projectQty: number; projectPer: string }, manpower: number, days: number) =>
  Math.ceil((Number(it.projectQty) || 0) * (Number(manpower) || 0) * periodsFor(it.projectPer, days));
export const ruleText = (qty: number, per: string, unit: string) => per === 'none' || !qty ? '—' : `${qty} ${unit.toLowerCase()} ${PROJECT_PER.find(p => p[0] === per)?.[1] || ''}`;
export const everyText = (n: number) => !n ? 'on request' : n === 1 ? 'every month' : n === 12 ? 'every year' : n === 24 ? 'every 2 years' : `every ${n} months`;

export const GENERAL_ID = 'GENERAL';
export const GENERAL_LINE = { empId: GENERAL_ID, empName: 'General stock (visitors / spare)', designation: 'Safety stock' };
export const PPE_REASONS = ['Damaged', 'Lost', 'Worn out', 'Size change', 'New joiner', 'Special job', 'Visitor / guest', 'Other'];
export const REASON_NEEDS_DETAILS = ['Other', 'Special job', 'Damaged', 'Lost'];
export interface PpeIndividual {
  id: string; reqNo: string; empId: string; empName: string; designation: string; useType: 'Personal' | 'General'; reason: string; details: string; neededBy: string;
  items: { itemId: string; name: string; unit: string; qty: number; size: string; special: boolean }[];
  status: 'Pending' | 'Approved' | 'Rejected' | 'Handed over'; decidedBy: string; decidedAt?: string; decisionComment: string;
  handedOverAt: string; handedOverBy: string; receivedBy: string; raisedBy: string; raisedById: string; history: { action: string; by: string; at: string; comment: string }[]; createdAt: string;
}

// Department PPE store — one line per movement (+ receipt, − issue, ± stock-count correction)
export interface PpeStockTxn {
  id: string; txnNo: string; groupId: string; date: string; kind: 'Receipt' | 'Issue' | 'Adjustment'; itemId: string; name: string; unit: string; size: string; qty: number;
  source: string; refType: string; refId: string; refNo: string; party: string; empId: string; remarks: string; by: string; createdAt: string;
}
export const stockKey = (l: { itemId?: string; name: string }) => l.itemId ? `id:${l.itemId}` : `name:${(l.name || '').trim().toLowerCase()}`;

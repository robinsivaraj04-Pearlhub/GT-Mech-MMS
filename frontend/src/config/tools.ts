// Shared by Tools Master and Tools Log
export const TOOL_CATEGORIES = ['Power tool', 'Hand tool', 'Test & measuring instrument', 'Calibrator', 'Crimping / cable tool', 'Safety equipment', 'Ladder / access', 'Lifting', 'Laptop / programming', 'Other'];
export const TOOL_STORE_PLACES = ['M&U Store', 'M&U Workshop', 'Tool cabinet', 'Control room', 'Instrument room'];
export const TOOL_CONDITIONS = ['Good', 'Under repair', 'Out of service'] as const;
export const TOOL_UNITS = ['Nos', 'Set', 'Pair', 'Kit'];
export const SHIFTS = ['A', 'B', 'C', 'General'];

export interface Tool {
  id: string; toolCode: string; name: string; category: string; make: string; modelNo: string; serialNo: string;
  purchaseDate: string; cost: number; lifeYears?: number; quantity: number; unit: string; homeLocation: string;
  condition: 'Good' | 'Under repair' | 'Out of service'; calibrationDue: string; remarks: string;
  issuedQty: number; available: number; holders: string[];
  lastAudit: { month: string; status: string; checkedBy: string; checkedAt: string } | null;
  lastMove?: { loanNo: string; status: 'Issued' | 'Returned' | 'Lost' | 'Consumed'; date: string; issuedToName: string; issueDate: string; receivedByName: string;
    inspectedByName: string; conditionIn: string; storageLocation: string; remarks: string; totalIssues: number } | null;
}

// ── Life span & book value ──
// Straight-line: value falls evenly from the purchase cost to 0 at the end of life; after that the tool is in "extended use".
export function lifeOf(t: { purchaseDate?: string; lifeYears?: number; cost?: number; quantity?: number }, today = new Date()) {
  const life = Number(t.lifeYears) || 0;
  if (!life || !t.purchaseDate || !/^\d{4}-\d{2}-\d{2}$/.test(t.purchaseDate)) return null;
  const start = new Date(t.purchaseDate + 'T00:00:00');
  const end = new Date(start); end.setMonth(end.getMonth() + Math.round(life * 12));
  const usedYears = Math.max(0, (today.getTime() - start.getTime()) / (365.25 * 86400000));
  const pct = Math.min(100, (usedYears / life) * 100);
  const total = (Number(t.cost) || 0) * (Number(t.quantity) || 0);
  const bookValue = Math.max(0, total * (1 - usedYears / life));
  const leftYears = life - usedYears;
  const endIso = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`;
  return { life, end: endIso, usedYears, leftYears, pct, bookValue, extended: leftYears <= 0 };
}

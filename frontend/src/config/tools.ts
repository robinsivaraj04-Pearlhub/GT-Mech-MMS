// Shared by Tools Master and Tools Log
export const TOOL_CATEGORIES = ['Power tool', 'Hand tool', 'Test & measuring instrument', 'Calibrator', 'Crimping / cable tool', 'Safety equipment', 'Ladder / access', 'Lifting', 'Laptop / programming', 'Other'];
export const TOOL_STORE_PLACES = ['E&I Store', 'E&I Workshop', 'Tool cabinet', 'Control room', 'Instrument room'];
export const TOOL_CONDITIONS = ['Good', 'Under repair', 'Out of service'] as const;
export const TOOL_UNITS = ['Nos', 'Set', 'Pair', 'Kit'];

export interface Tool {
  id: string; toolCode: string; name: string; category: string; make: string; modelNo: string; serialNo: string;
  purchaseDate: string; cost: number; quantity: number; unit: string; homeLocation: string;
  condition: 'Good' | 'Under repair' | 'Out of service'; calibrationDue: string; remarks: string;
  issuedQty: number; available: number; holders: string[];
  lastAudit: { month: string; status: string; checkedBy: string; checkedAt: string } | null;
  lastMove?: { loanNo: string; status: 'Issued' | 'Returned' | 'Lost' | 'Consumed'; date: string; issuedToName: string; issueDate: string; receivedByName: string;
    inspectedByName: string; conditionIn: string; storageLocation: string; remarks: string; totalIssues: number } | null;
}

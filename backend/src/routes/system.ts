import { Router } from 'express';
import mongoose from 'mongoose';

// /api/system — Manager / Deputy only (mounted with authorize in app.ts)
const router = Router();

// Friendly module names for the collections (model name → what the user knows it as)
const MODULE: Record<string, string> = {
  IsoFile: 'ISO documents — files', IsoDocument: 'ISO documents', IsoRequirement: 'ISO requirements', IsoCert: 'ISO certificates',
  ActivityLog: 'Activity log', Employee: 'Employees', User: 'Logins', AttendanceRecord: 'Attendance', Overtime: 'Overtime', OrgPosition: 'Organisation chart', TeamMember: 'Team members',
  Breakdown: 'Breakdowns', PendingJob: 'Job tracker', FollowupJob: 'Job tracker — follow-up', Reminder: 'Reminders', Task: 'Task list', TaskTemplate: 'Task templates',
  SparePart: 'Spare parts', SpareIssue: 'Spare issue slips', MaterialRequest: 'Material requests',
  Tool: 'Tools master', ToolLoan: 'Tools log', ToolReceipt: 'Tools received from others', ToolDamage: 'Tool damage slips', ToolClearance: 'Tool clearance', ToolSelfAudit: 'Tool self-audits', ToolAudit: 'Tool audits', ToolAuditSession: 'Tool audit sessions',
  PpeItem: 'PPE master list', PpeRequest: 'PPE requests', PpeIndividual: 'Employee PPE requests', PpeStockTxn: 'PPE stock movements', PpeSetting: 'PPE settings',
  HvConfig: 'E&I load card settings', HvReading: 'HV readings', LvReading: 'LV readings',
  PurchaseFollowup: 'Purchase follow-up', AccessoryEntry: 'Accessories', InvoiceDraft: 'Invoice scans', OutsourceEntry: 'Outsource', PurchasePO: 'Purchase orders', PurchaseRFQ: 'Purchase RFQs',
  QualityRecord: 'Quality records', Asset: 'Assets', Machine: 'Machines', MachineMaster: 'Machine master', Project: 'Projects', Contract: 'Contracts', Equipment: 'Rental equipment', EquipmentEntry: 'Rental equipment entries',
  Calibration: 'Calibration', AMCMaster: 'AMC', AMCSchedule: 'AMC schedule', AMCPayment: 'AMC payments', AMCBudget: 'AMC budget', ReportLog: 'Report e-mails',
};

// Database size vs the Atlas free-tier limit (512 MB, or DB_LIMIT_MB), and the largest collections
router.get('/db-usage', async (_req, res) => {
  const db = mongoose.connection.db;
  if (!db) return res.status(503).json({ message: 'Database not connected' });
  const s: any = await db.stats();
  const limitMb = Number(process.env.DB_LIMIT_MB) || 512;
  const modelOf = new Map<string, string>(Object.values(mongoose.models).map((m: any) => [m.collection?.collectionName, m.modelName]));
  const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map((c: any) => c.name).filter((n: string) => !n.startsWith('system.'));
  const collections = [];
  for (const name of names) {
    let count = 0, dataBytes = 0, storageBytes = 0, indexBytes = 0;
    try {
      const [x]: any[] = await db.collection(name).aggregate([{ $collStats: { storageStats: {} } }]).toArray();
      const st = x?.storageStats || {};
      count = Number(st.count) || 0; dataBytes = Number(st.size) || 0; storageBytes = Number(st.storageSize) || 0; indexBytes = Number(st.totalIndexSize) || 0;
    } catch {
      try { count = await db.collection(name).estimatedDocumentCount(); } catch { /* not allowed */ }
    }
    const model = modelOf.get(name) || '';
    collections.push({ name, model, module: MODULE[model] || model || name, count, dataBytes, storageBytes, indexBytes });
  }
  collections.sort((a, b) => (b.storageBytes + b.indexBytes) - (a.storageBytes + a.indexBytes) || b.dataBytes - a.dataBytes);
  res.json({ dbName: db.databaseName, limitMb, objects: Number(s.objects) || 0, dataBytes: Number(s.dataSize) || 0, storageBytes: Number(s.storageSize) || 0,
    indexBytes: Number(s.indexSize) || 0, collections, at: new Date() });
});

export default router;

import mongoose, { Schema } from 'mongoose';

// Monthly tool audit: one check per tool per month.
const ToolAuditSchema = new Schema({
  month:     { type: String, required: true },                // YYYY-MM
  toolId:    { type: String, required: true },
  toolCode:  { type: String, default: '' },
  status:    { type: String, enum: ['Verified', 'With user', 'Damaged', 'Missing'], required: true },
  remarks:   { type: String, default: '' },
  auditDate: { type: String, default: '' },                // YYYY-MM-DD — date the tool was physically checked
  auditor:   { type: String, default: '' },                // employee who did the audit (from the employee list)
  auditorEmpId: { type: String, default: '' },
  checkedBy: { type: String, default: '' },                // login that entered it
  checkedAt: { type: Date, default: Date.now },
}, { timestamps: true });
ToolAuditSchema.index({ month: 1, toolId: 1 }, { unique: true });

export default mongoose.model('ToolAudit', ToolAuditSchema);

// One saved (completed) audit per month — the monthly audit is mandatory; without it the month shows "Audit pending".
const ToolAuditSessionSchema = new Schema({
  month:        { type: String, required: true, unique: true },   // YYYY-MM
  auditDate:    { type: String, default: '' },
  auditor:      { type: String, default: '' },
  auditorEmpId: { type: String, default: '' },
  remarks:      { type: String, default: '' },
  total:        { type: Number, default: 0 },
  verified:     { type: Number, default: 0 },
  withUser:     { type: Number, default: 0 },
  damaged:      { type: Number, default: 0 },
  missing:      { type: Number, default: 0 },
  status:       { type: String, enum: ['Complete', 'Partial'], default: 'Complete' },   // Partial = saved with tools still unchecked; the audit stays open
  pending:      { type: Number, default: 0 },          // tools not checked when saved
  pendingCodes: { type: [String], default: [] },
  history:      { type: [{ at: Date, by: String, status: String, checked: Number, pending: Number, _id: false }], default: [] },
  savedBy:      { type: String, default: '' },
  savedAt:      { type: Date, default: Date.now },
}, { timestamps: true });
export const ToolAuditSession = mongoose.model('ToolAuditSession', ToolAuditSessionSchema);

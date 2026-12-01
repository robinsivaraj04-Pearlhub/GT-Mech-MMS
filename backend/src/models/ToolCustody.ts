import mongoose, { Schema } from 'mongoose';

const HistorySchema = new Schema({
  action:  { type: String, default: '' },
  by:      { type: String, default: '' },
  at:      { type: Date, default: Date.now },
  comment: { type: String, default: '' },
}, { _id: false });

// Damage / replacement slip: the employee holding a tool reports it damaged; Manager / Deputy approve,
// decide what happens to the old tool (repair / scrap) and issue a replacement.
const ToolDamageSchema = new Schema({
  reportNo:        { type: String, default: '' },             // TD-2026-001
  loanId:          { type: String, default: '' },
  loanNo:          { type: String, default: '' },
  toolId:          { type: String, default: '' },
  toolCode:        { type: String, default: '' },
  toolName:        { type: String, required: true },
  quantity:        { type: Number, default: 1 },
  employeeName:    { type: String, required: true },
  employeeEmpId:   { type: String, default: '' },
  damageDate:      { type: String, default: '' },             // YYYY-MM-DD
  cause:           { type: String, default: '' },             // Normal wear & tear / Accidental / Electrical fault / Misuse / Lost / Other
  description:     { type: String, default: '' },
  workLocation:    { type: String, default: '' },
  replacementNeeded:{ type: Boolean, default: true },
  status:          { type: String, enum: ['Pending', 'Approved', 'Replaced', 'Closed', 'Rejected'], default: 'Pending' },
  // decision
  decidedBy:       { type: String, default: '' },
  decidedAt:       { type: Date },
  decisionComment: { type: String, default: '' },
  disposition:     { type: String, default: '' },             // Send for repair / Scrap / Lost — written off
  // replacement
  replacementToolId:   { type: String, default: '' },
  replacementToolCode: { type: String, default: '' },
  replacementToolName: { type: String, default: '' },
  replacementLoanNo:   { type: String, default: '' },
  replacedAt:          { type: String, default: '' },
  raisedBy:        { type: String, default: '' },
  raisedById:      { type: String, default: '' },
  history:         { type: [HistorySchema], default: [] },
}, { timestamps: true });

// Clearance: all tools held by an employee handed back (resignation / transfer / long leave)
const ClearanceItemSchema = new Schema({
  loanId: String, loanNo: String, toolCode: String, toolName: String, quantity: Number,
  handover: String, conditionIn: String, quantityReturned: Number, remarks: String,
}, { _id: false });
const ToolClearanceSchema = new Schema({
  clearanceNo:     { type: String, default: '' },             // TC-2026-001
  employeeName:    { type: String, required: true },
  employeeEmpId:   { type: String, default: '' },
  reason:          { type: String, default: 'Resignation' },
  lastWorkingDay:  { type: String, default: '' },
  clearanceDate:   { type: String, default: '' },
  receivedByName:  { type: String, default: '' },
  inspectedByName: { type: String, default: '' },
  storageLocation: { type: String, default: '' },
  items:           { type: [ClearanceItemSchema], default: [] },
  result:          { type: String, default: 'Cleared' },      // Cleared / Cleared with remarks
  remarks:         { type: String, default: '' },
  recordedBy:      { type: String, default: '' },
}, { timestamps: true });

export const ToolDamage = mongoose.model('ToolDamage', ToolDamageSchema);
export const ToolClearance = mongoose.model('ToolClearance', ToolClearanceSchema);

// Self-audit: the employee confirms every tool they hold (with me / damaged / missing); Manager / Deputy approve.
const SelfAuditItemSchema = new Schema({
  loanId: String, loanNo: String, toolCode: String, toolName: String, quantity: Number, handover: String,
  status: { type: String, default: 'OK' },          // OK / Damaged / Missing
  remarks: { type: String, default: '' },
  damageReportNo: { type: String, default: '' },    // slip raised from this line on approval
}, { _id: false });
const ToolSelfAuditSchema = new Schema({
  auditNo:         { type: String, default: '' },             // SA-2026-001
  employeeName:    { type: String, required: true },
  employeeEmpId:   { type: String, default: '' },
  month:           { type: String, default: '' },             // YYYY-MM
  auditDate:       { type: String, default: '' },
  items:           { type: [SelfAuditItemSchema], default: [] },
  selfDone:        { type: Boolean, default: true },          // false = recorded by the Manager on the employee's behalf
  submittedBy:     { type: String, default: '' },
  submittedById:   { type: String, default: '' },
  status:          { type: String, enum: ['Pending', 'Approved', 'Rejected'], default: 'Pending' },
  decidedBy:       { type: String, default: '' },
  decidedAt:       { type: Date },
  decisionComment: { type: String, default: '' },
}, { timestamps: true });
export const ToolSelfAudit = mongoose.model('ToolSelfAudit', ToolSelfAuditSchema);

// Tools received / borrowed from someone outside the M&U store (another department, contractor, vendor, employee).
// Open while held; 'Returned' once given back to the owner (kept as a record).
const ToolReceiptSchema = new Schema({
  receiptNo:      { type: String, required: true, unique: true },     // TR-2026-001
  receivedDate:   { type: String, required: true },
  fromType:       { type: String, default: 'Department' },            // Department / Contractor / Vendor / Employee / Other
  fromName:       { type: String, required: true },                   // person / company / department it came from
  fromContact:    { type: String, default: '' },
  toolName:       { type: String, required: true },
  makeModel:      { type: String, default: '' },
  serialNo:       { type: String, default: '' },
  quantity:       { type: Number, default: 1 },
  unit:           { type: String, default: 'Nos' },
  conditionIn:    { type: String, default: 'Good' },
  accessories:    { type: String, default: '' },
  purpose:        { type: String, default: '' },
  expectedReturn: { type: String, default: '' },
  receivedBy:     { type: String, default: '' },                      // M&U person who received it
  keptAt:         { type: String, default: '' },
  remarks:        { type: String, default: '' },
  status:         { type: String, default: 'Held' },                  // Held / Returned
  returnDate:     { type: String, default: '' },
  returnedBy:     { type: String, default: '' },
  returnedTo:     { type: String, default: '' },
  conditionOut:   { type: String, default: '' },
  returnRemarks:  { type: String, default: '' },
  recordedBy:     { type: String, default: '' },
  recordedById:   { type: String, default: '' },
  history:        { type: [HistorySchema], default: [] },
}, { timestamps: true });
export const ToolReceipt = mongoose.model('ToolReceipt', ToolReceiptSchema);

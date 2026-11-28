import mongoose, { Schema } from 'mongoose';

// Tools digital log: one record per tool handed to someone, closed by a return inspection.
const LoanHistorySchema = new Schema({
  action:  { type: String, default: '' },    // Issued / Edited / Due date extended / Returned / Lost
  by:      { type: String, default: '' },
  at:      { type: Date, default: Date.now },
  comment: { type: String, default: '' },
}, { _id: false });

const ToolLoanSchema = new Schema({
  loanNo:          { type: String, default: '' },             // TI-2026-001
  toolId:          { type: String, default: '' },             // register tool (blank = tool not in register)
  toolCode:        { type: String, default: '' },
  toolName:        { type: String, required: true, trim: true },
  quantity:        { type: Number, default: 1, min: 1 },
  accessories:     { type: String, default: '' },             // case, charger, bits, leads…
  conditionOut:    { type: String, default: 'Good' },
  // who hands it over (employee list)
  issuedByName:    { type: String, default: '' },
  issuedByEmpId:   { type: String, default: '' },
  // who takes it
  issuedToType:    { type: String, enum: ['Employee', 'Other department', 'Contractor', 'Other'], default: 'Employee' },
  issuedToName:    { type: String, required: true, trim: true },
  issuedToEmpId:   { type: String, default: '' },
  issuedToCompany: { type: String, default: '' },             // department / contractor company
  issuedToPhone:   { type: String, default: '' },
  purpose:         { type: String, default: '' },
  workLocation:    { type: String, default: '' },
  issueDate:       { type: String, default: '' },             // YYYY-MM-DD
  expectedReturn:  { type: String, default: '' },             // YYYY-MM-DD (blank for permanent custody)
  // Temporary = for a job, comes back by expectedReturn. Permanent = kept by the employee for shift work until damaged / replaced / resignation.
  handover:        { type: String, enum: ['Temporary', 'Permanent'], default: 'Temporary' },
  shift:           { type: String, default: '' },             // A / B / C / General (permanent custody)
  damageReportNo:  { type: String, default: '' },             // closed through a damage slip (TD-…)
  replacesLoanNo:  { type: String, default: '' },             // this issue replaces a damaged tool (TI-…)
  clearanceNo:     { type: String, default: '' },             // returned through a resignation / transfer clearance (TC-…)
  status:          { type: String, enum: ['Pending', 'Rejected', 'Issued', 'Returned', 'Lost', 'Consumed'], default: 'Issued' },   // Consumed = one-time use item, used up (not returned)   // Pending = engineer's request waiting for Manager / Deputy
  approvedBy:      { type: String, default: '' },
  approvedAt:      { type: Date },
  decisionComment: { type: String, default: '' },
  // return + inspection
  returnDate:      { type: String, default: '' },
  returnedByName:  { type: String, default: '' },
  receivedByName:  { type: String, default: '' },
  inspectedByName: { type: String, default: '' },
  quantityReturned:{ type: Number, default: 0 },
  conditionIn:     { type: String, default: '' },             // Good / Needs repair / Damaged / Missing parts / Lost
  inspectionRemarks:{ type: String, default: '' },
  storageLocation: { type: String, default: '' },             // where it was kept after return
  consumedDate:    { type: String, default: '' },             // used up on (one-time use items)
  consumedRemarks: { type: String, default: '' },
  consumedBy:      { type: String, default: '' },
  recordedBy:      { type: String, default: '' },             // login that made the entry
  recordedById:    { type: String, default: '' },
  history:         { type: [LoanHistorySchema], default: [] },
}, { timestamps: true });

export default mongoose.model('ToolLoan', ToolLoanSchema);

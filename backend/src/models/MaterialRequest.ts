import mongoose, { Schema } from 'mongoose';

// Material Request: a team member asks for material that is not in the store;
// Manager / Deputy Manager approves or rejects it with a comment.
const MRHistorySchema = new Schema({
  action:  { type: String, default: '' },   // Raised / Edited / Approved / Rejected / Cancelled
  by:      { type: String, default: '' },
  at:      { type: Date, default: Date.now },
  comment: { type: String, default: '' },
}, { _id: false });

const MaterialRequestSchema = new Schema({
  mrNo:            { type: String, default: '' },          // MR-2026-001
  employeeName:    { type: String, default: '' },           // employee who needs the material (from the employee list)
  employeeEmpId:   { type: String, default: '' },
  itemDescription: { type: String, required: true, trim: true },
  specification:   { type: String, default: '' },          // part no / make / rating
  quantity:        { type: Number, required: true, min: 0 },
  unit:            { type: String, default: 'Nos' },
  area:            { type: String, default: '' },
  requiredBy:      { type: String, default: '' },           // YYYY-MM-DD
  priority:        { type: String, enum: ['Low', 'Medium', 'High', 'Urgent'], default: 'Medium' },
  purpose:         { type: String, default: '' },
  relatedJob:      { type: String, default: '' },
  status:          { type: String, enum: ['Pending', 'Approved', 'Rejected', 'Cancelled'], default: 'Pending' },
  requestedBy:     { type: String, default: '' },           // "Name (email)"
  requestedById:   { type: String, default: '' },
  decisionBy:      { type: String, default: '' },
  decisionAt:      { type: Date },
  decisionComment: { type: String, default: '' },
  history:         { type: [MRHistorySchema], default: [] },
}, { timestamps: true });

export default mongoose.model('MaterialRequest', MaterialRequestSchema);

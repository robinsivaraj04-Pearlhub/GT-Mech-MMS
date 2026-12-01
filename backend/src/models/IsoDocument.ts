import mongoose, { Schema } from 'mongoose';

// ISO management system (ISO 9001 / 14001 / 45001) — controlled documents & records.
// One document can serve several standards (integrated documents) and several checklist requirements.
const RevisionSchema = new Schema({
  revision:   { type: String, default: '' },
  fileId:     { type: String, default: '' },
  fileName:   { type: String, default: '' },
  mimeType:   { type: String, default: '' },
  fileSize:   { type: Number, default: 0 },
  issueDate:  { type: String, default: '' },
  changeNote: { type: String, default: '' },
  by:         { type: String, default: '' },
  at:         { type: Date, default: Date.now },
}, { _id: false });

const IsoDocumentSchema = new Schema({
  docNo:          { type: String, default: '' },
  title:          { type: String, required: true, trim: true },
  docType:        { type: String, default: 'Procedure' },     // Policy, Manual, Procedure, Work instruction, Form, Record, Register, Plan, Report, Certificate, Permit
  standards:      { type: [String], default: [] },            // '9001' | '14001' | '45001'
  requirementIds: { type: [String], default: [] },            // checklist items this document is evidence for
  areas:          { type: [String], default: [] },            // M&U areas covered (Batch Plant, Furnace, … or 'All areas')
  revision:       { type: String, default: '00' },
  issueDate:      { type: String, default: '' },              // YYYY-MM-DD (date of issue / date of the record)
  reviewDate:     { type: String, default: '' },              // next review / valid until (certificates, permits)
  owner:          { type: String, default: '' },
  department:     { type: String, default: 'M&U' },
  status:         { type: String, enum: ['Draft', 'Under review', 'Approved', 'Obsolete'], default: 'Approved' },
  remarks:        { type: String, default: '' },
  fileId:         { type: String, default: '' },
  fileName:       { type: String, default: '' },
  mimeType:       { type: String, default: '' },
  fileSize:       { type: Number, default: 0 },
  history:        { type: [RevisionSchema], default: [] },    // previous revisions (superseded)
  createdBy:      { type: String, default: '' },
}, { timestamps: true });

export default mongoose.model('IsoDocument', IsoDocumentSchema);

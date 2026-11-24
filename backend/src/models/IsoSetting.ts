import mongoose, { Schema } from 'mongoose';

// Checklist requirement settings (owner, not applicable + justification) and custom requirements
// added by the plant; built-in requirements live in the frontend catalogue and are stored here only when changed.
const IsoRequirementSchema = new Schema({
  reqId:         { type: String, required: true, unique: true },
  custom:        { type: Boolean, default: false },
  standard:      { type: String, default: '' },
  clause:        { type: String, default: '' },
  title:         { type: String, default: '' },
  kind:          { type: String, default: 'Plant' },          // Mandatory document / Mandatory record / Recommended / Plant
  hint:          { type: String, default: '' },
  frequencyDays: { type: Number, default: 0 },                // records that must be refreshed (0 = no)
  notApplicable: { type: Boolean, default: false },
  justification: { type: String, default: '' },
  owner:         { type: String, default: '' },
}, { timestamps: true });
export const IsoRequirement = mongoose.model('IsoRequirement', IsoRequirementSchema);

// Certification status per standard
const IsoCertSchema = new Schema({
  standard:      { type: String, required: true, unique: true },   // '9001' | '14001' | '45001'
  version:       { type: String, default: '' },                   // e.g. ISO 9001:2015
  certBody:      { type: String, default: '' },
  certNo:        { type: String, default: '' },
  issueDate:     { type: String, default: '' },
  expiryDate:    { type: String, default: '' },
  nextAuditDate: { type: String, default: '' },
  nextAuditType: { type: String, default: 'Surveillance audit' },
  scope:         { type: String, default: '' },
  mr:            { type: String, default: '' },                   // management representative / system owner
}, { timestamps: true });
export const IsoCert = mongoose.model('IsoCert', IsoCertSchema);

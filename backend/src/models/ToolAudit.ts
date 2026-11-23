import mongoose, { Schema } from 'mongoose';

// Monthly tool audit: one check per tool per month.
const ToolAuditSchema = new Schema({
  month:     { type: String, required: true },                // YYYY-MM
  toolId:    { type: String, required: true },
  toolCode:  { type: String, default: '' },
  status:    { type: String, enum: ['Verified', 'With user', 'Damaged', 'Missing'], required: true },
  remarks:   { type: String, default: '' },
  checkedBy: { type: String, default: '' },
  checkedAt: { type: Date, default: Date.now },
}, { timestamps: true });
ToolAuditSchema.index({ month: 1, toolId: 1 }, { unique: true });

export default mongoose.model('ToolAudit', ToolAuditSchema);

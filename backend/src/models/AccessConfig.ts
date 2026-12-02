import mongoose, { Schema } from 'mongoose';

const AccessConfigSchema = new Schema({
  roleConfig: { type: Schema.Types.Mixed, required: true },
  updatedBy:  { type: String, default: '' },
}, { timestamps: true });

export default mongoose.model('AccessConfig', AccessConfigSchema);

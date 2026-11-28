import mongoose, { Schema } from 'mongoose';
// File contents kept apart from the document list so the list stays light.
const IsoFileSchema = new Schema({
  name: { type: String, default: '' },
  mime: { type: String, default: '' },
  size: { type: Number, default: 0 },
  data: { type: String, default: '', select: false },   // base64
}, { timestamps: true });
export default mongoose.model('IsoFile', IsoFileSchema);

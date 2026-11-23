import mongoose, { Schema } from 'mongoose';

// Tool register — every tool / tool set the E&I team owns and lends out.
const ToolSchema = new Schema({
  toolCode:       { type: String, default: '' },              // TL-001 (auto) or own tag
  name:           { type: String, required: true, trim: true },
  category:       { type: String, default: '' },              // Power tool, Hand tool, Test instrument …
  make:           { type: String, default: '' },
  serialNo:       { type: String, default: '' },
  quantity:       { type: Number, default: 1, min: 0 },
  unit:           { type: String, default: 'Nos' },
  homeLocation:   { type: String, default: '' },              // where it is kept (store / cabinet / rack)
  condition:      { type: String, enum: ['Good', 'Under repair', 'Out of service'], default: 'Good' },
  calibrationDue: { type: String, default: '' },              // YYYY-MM-DD, for test instruments
  remarks:        { type: String, default: '' },
}, { timestamps: true });

export default mongoose.model('Tool', ToolSchema);

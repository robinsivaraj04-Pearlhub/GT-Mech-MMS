import mongoose, { Schema } from 'mongoose';

// Tools master list — every tool / tool set the M&U department owns (used by the Tools Log and monthly audit).
const ToolSchema = new Schema({
  toolCode:       { type: String, default: '' },              // TL-001 (auto) or own tag
  name:           { type: String, required: true, trim: true },
  category:       { type: String, default: '' },              // Power tool, Hand tool, Test instrument …
  make:           { type: String, default: '' },
  modelNo:        { type: String, default: '' },
  serialNo:       { type: String, default: '' },
  purchaseDate:   { type: String, default: '' },              // YYYY-MM-DD
  cost:           { type: Number, default: 0 },               // AED per unit (optional)
  lifeYears:      { type: Number, default: 0 },               // expected life from purchase date (0 = not set); value reaches 0 at end of life
  quantity:       { type: Number, default: 1, min: 0 },
  unit:           { type: String, default: 'Nos' },
  homeLocation:   { type: String, default: '' },              // where it is kept (store / cabinet / rack)
  condition:      { type: String, enum: ['Good', 'Under repair', 'Out of service'], default: 'Good' },
  calibrationDue: { type: String, default: '' },              // YYYY-MM-DD, for test instruments
  remarks:        { type: String, default: '' },
}, { timestamps: true });

export default mongoose.model('Tool', ToolSchema);

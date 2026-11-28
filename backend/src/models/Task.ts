import mongoose, { Schema } from 'mongoose';

// Routine task — repeats every day / week / month / quarter / year (e.g. "Tools master monthly audit")
const TaskTemplateSchema = new Schema({
  title:       { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  audience:    { type: String, enum: ['manager', 'engineer'], required: true },
  frequency:   { type: String, enum: ['once', 'daily', 'weekly', 'monthly', 'quarterly', 'yearly'], default: 'monthly' },
  onceDate:    { type: String, default: '' },         // 'once' (when needed): the date it is due
  startFrom:   { type: String, default: '' },         // YYYY-MM-DD: first task is the first one due on / after this (no overdue tasks on day one)
  dueDay:      { type: Number, default: 1 },          // monthly / quarterly: day of month · weekly: 1 = Mon … 7 = Sun
  dueMonth:    { type: Number, default: 1 },          // yearly: month 1–12
  link:        { type: String, default: '' },         // app page to open, e.g. /tools-master
  category:    { type: String, default: '' },
  priority:    { type: String, enum: ['High', 'Normal', 'Low'], default: 'Normal' },
  assignedTo:  { type: String, default: '' },         // person it is assigned to (blank = anyone in that group)
  assignedEmpId: { type: String, default: '' },
  active:      { type: Boolean, default: true },
  createdBy:   { type: String, default: '' },
}, { timestamps: true });

// One task to do: generated from a routine for a period, or added by hand
const TaskSchema = new Schema({
  templateId:  { type: String, default: '' },
  period:      { type: String, default: '' },         // 2026-12 / 2026-W49 / 2026-12-03 / 2026-Q4 / 2026
  source:      { type: String, enum: ['routine', 'manual'], default: 'manual' },
  title:       { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  audience:    { type: String, enum: ['manager', 'engineer'], required: true },
  frequency:   { type: String, default: '' },
  dueDate:     { type: String, default: '' },         // YYYY-MM-DD
  link:        { type: String, default: '' },
  category:    { type: String, default: '' },
  priority:    { type: String, enum: ['High', 'Normal', 'Low'], default: 'Normal' },
  assignedTo:  { type: String, default: '' },
  assignedEmpId: { type: String, default: '' },
  status:      { type: String, enum: ['Open', 'Completed', 'Skipped'], default: 'Open' },
  completedAt: { type: Date },
  completedBy: { type: String, default: '' },
  remarks:     { type: String, default: '' },
  createdBy:   { type: String, default: '' },
}, { timestamps: true });

// one task per routine per period, even if two people open the list at the same moment
TaskSchema.index({ templateId: 1, period: 1 }, { unique: true, partialFilterExpression: { source: 'routine' } });

export const TaskTemplate: mongoose.Model<any> = mongoose.model<any>('TaskTemplate', TaskTemplateSchema);
export const Task: mongoose.Model<any> = mongoose.model<any>('Task', TaskSchema);

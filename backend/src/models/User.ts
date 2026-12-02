import mongoose, { Schema, Document } from 'mongoose';
import bcrypt from 'bcryptjs';

export interface IUser extends Document {
  name: string;
  email: string;
  password: string;
  role: 'manager' | 'deputy_manager' | 'shift_engineer' | 'guest';
  department: string;
  employeeId: string;
  shift?: string;
  phone?: string;
  avatar?: string;
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt?: Date;
  holdReason?: string;
  sessionsValidAfter?: Date;
  tokenVersion?: number;
  comparePassword(candidate: string): Promise<boolean>;
}

const UserSchema = new Schema<IUser>({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true },
  password: { type: String, required: true, minlength: 6 },
  role: { type: String, enum: ['super_admin', 'manager', 'deputy_manager', 'shift_engineer', 'guest'], default: 'guest' },
  department: { type: String, default: 'Mechanical & Utility' },
  employeeId: { type: String, required: true, unique: true },
  shift: String,
  phone: String,
  avatar: String,
  isActive: { type: Boolean, default: true },
  // Set on accounts created with an initial password; cleared when the user changes it
  mustChangePassword: { type: Boolean, default: false },
  lastLoginAt: { type: Date },
  holdReason: { type: String, default: '' },            // why the login is on hold
  sessionsValidAfter: { type: Date },                   // when the sessions were last ended (password reset / hold)
  tokenVersion: { type: Number, default: 0 },           // +1 on password reset / hold → older login tokens stop working
}, { timestamps: true });

// Mongoose 9 no longer passes `next` to pre hooks — an async hook just resolves.
UserSchema.pre('save', async function () {
  if (!this.isModified('password')) return;
  this.password = await bcrypt.hash(this.password, 12);
});

UserSchema.methods.comparePassword = async function (candidate: string) {
  return bcrypt.compare(candidate, this.password);
};

export default mongoose.model<IUser>('User', UserSchema);

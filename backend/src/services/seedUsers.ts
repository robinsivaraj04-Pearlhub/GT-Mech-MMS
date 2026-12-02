import User from '../models/User';

// Old E&I seed accounts — removed automatically on first run of the new Mechanical MMS
const OLD_SEED_EMAILS = [
  'manager@mms.com', 'deputy@mms.com', 'shift@mms.com', 'guest@mms.com',
  'superadmin@mms.com',  // previous email — replaced by glasstechnology one
];

const SUPER_ADMIN_EMAIL = 'superadminmech@glasstechnology';

export async function seedUsers() {
  // 1. Remove all old seed accounts
  for (const email of OLD_SEED_EMAILS) {
    try {
      const deleted = await User.findOneAndDelete({ email });
      if (deleted) console.log(`🗑️  Removed old seed account: ${email}`);
    } catch (err: any) {
      console.error(`Could not remove old seed account ${email}:`, err.message);
    }
  }

  // 2. Create the single Super Admin account if no super_admin exists yet
  try {
    if (await User.exists({ role: 'super_admin' })) {
      console.log('✅ Super Admin already exists');
      return;
    }
    const pw = process.env.SEED_PASSWORD_SUPERADMIN || 'Admin@2026';
    await User.create({
      email: SUPER_ADMIN_EMAIL,
      name: 'Super Admin',
      role: 'super_admin',
      employeeId: 'SA-001',
      department: 'Mechanical & Utility',
      password: pw,
      mustChangePassword: true,
    });
    console.log(`👤 Created Super Admin login (${SUPER_ADMIN_EMAIL}) — change the password after first login`);
  } catch (err: any) {
    console.error('❌ Could not create Super Admin:', err.message);
  }
}

// Called from the public /api/setup endpoint — safe because it only creates if none exists
export async function ensureSuperAdmin(): Promise<{ created: boolean; email?: string; message: string }> {
  try {
    const existing = await User.findOne({ role: 'super_admin' });
    if (existing) return { created: false, email: existing.email, message: 'Super Admin already exists' };
    // Remove stale old accounts first
    for (const email of OLD_SEED_EMAILS) {
      await User.deleteOne({ email }).catch(() => {});
    }
    const pw = process.env.SEED_PASSWORD_SUPERADMIN || 'Admin@2026';
    await User.create({
      email: SUPER_ADMIN_EMAIL, name: 'Super Admin', role: 'super_admin',
      employeeId: 'SA-001', department: 'Mechanical & Utility',
      password: pw, mustChangePassword: true,
    });
    return { created: true, email: SUPER_ADMIN_EMAIL, message: 'Super Admin created successfully' };
  } catch (err: any) {
    throw new Error(err.message);
  }
}

import User from '../models/User';

// Old E&I seed accounts — removed automatically on first run of the new Mechanical MMS
const OLD_SEED_EMAILS = ['manager@mms.com', 'deputy@mms.com', 'shift@mms.com', 'guest@mms.com'];

export async function seedUsers() {
  // 1. Remove old E&I default accounts if they still exist
  for (const email of OLD_SEED_EMAILS) {
    try {
      const deleted = await User.findOneAndDelete({ email });
      if (deleted) console.log(`🗑️  Removed old seed account: ${email}`);
    } catch (err: any) {
      console.error(`Could not remove old seed account ${email}:`, err.message);
    }
  }

  // 2. Create the single Super Admin account if it does not exist yet
  try {
    if (await User.exists({ email: 'superadmin@mms.com' })) return;
    const pw = process.env.SEED_PASSWORD_SUPERADMIN || 'Admin@2026';
    await User.create({
      email: 'superadmin@mms.com',
      name: 'Super Admin',
      role: 'super_admin',
      employeeId: 'SA-001',
      department: 'Mechanical & Utility',
      password: pw,
      mustChangePassword: true,
    });
    console.log('👤 Created Super Admin login (superadmin@mms.com) — change the password after first login');
  } catch (err: any) {
    console.error('❌ Could not create Super Admin:', err.message);
  }
}

import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import User from '../models/User';
import { authorize, forgetUserStatus } from '../middleware/auth';
import { logActivity } from '../middleware/activityLog';

// /api/users — login management, Super Admin only:
// create a login for each team member, edit, reset password, put on hold / activate, delete.
// Managers and Deputy Managers cannot list or change logins.
const router = Router();
router.use(authorize('super_admin'));

const ROLES = ['super_admin', 'manager', 'deputy_manager', 'shift_engineer', 'guest'];
const ROLE_LABEL: Record<string, string> = { super_admin: 'Super Admin', manager: 'Manager', deputy_manager: 'Deputy Manager', shift_engineer: 'Engineer', guest: 'User' };
const view = (u: any) => ({
  id: String(u._id), name: u.name, loginId: u.email, role: u.role, department: u.department, employeeId: u.employeeId, shift: u.shift || '', phone: u.phone || '',
  isActive: u.isActive !== false, holdReason: u.holdReason || '', mustChangePassword: !!u.mustChangePassword, lastLoginAt: u.lastLoginAt || null, createdAt: u.createdAt || null,
});
const me = (req: Request) => (req as any).user || {};
const isSuperAdmin = (req: Request) => me(req).role === 'super_admin';
const isMgr = (req: Request) => me(req).role === 'manager';
// Permission hierarchy: super_admin > manager > deputy_manager
// super_admin: can touch anyone
// manager: can touch anyone except super_admin
// deputy_manager: can touch anyone except manager and super_admin
const mayTouch = (req: Request, target: any) => {
  if (isSuperAdmin(req)) return true;
  if (isMgr(req)) return target.role !== 'super_admin';
  return target.role !== 'manager' && target.role !== 'super_admin';
};
const log = (req: Request, action: string, item: string) => logActivity({ userId: me(req).id, role: me(req).role, userName: `${me(req).name} (${me(req).email})`, module: 'Login & Users', action, item, path: req.originalUrl, method: req.method });
// readable temporary password: 3 letters + 4 digits + 1 symbol, e.g. "Kmt4821#"
function tempPassword(): string {
  const L = 'ABCDEFGHJKMNPQRSTUVWXYZ', l = 'abcdefghjkmnpqrstuvwxyz', S = '#@$%';
  const r = (s: string) => s[crypto.randomInt(s.length)];
  return r(L) + r(l) + r(l) + String(crypto.randomInt(1000, 10000)) + r(S);
}
const cleanId = (s: any) => String(s || '').trim().toLowerCase();
const validId = (s: string) => /^[a-z0-9][a-z0-9._@-]{2,63}$/.test(s);
async function all(): Promise<any[]> { return (await (User as any).find({})) || []; }
async function activeManagers(exceptId?: string) { return (await all()).filter(u => u.role === 'manager' && u.isActive !== false && String(u._id) !== exceptId).length; }
async function activeSuperAdmins(exceptId?: string) { return (await all()).filter(u => u.role === 'super_admin' && u.isActive !== false && String(u._id) !== exceptId).length; }

router.get('/', async (_req: Request, res: Response) => {
  const list = (await all()).map(view).sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || a.name.localeCompare(b.name));
  res.json(list);
});

router.post('/', async (req: Request, res: Response) => {
  const b = req.body || {};
  const loginId = cleanId(b.loginId), name = String(b.name || '').trim(), employeeId = String(b.employeeId || '').trim(), role = String(b.role || 'guest');
  if (!name) return res.status(400).json({ message: 'Enter the name' });
  if (!validId(loginId)) return res.status(400).json({ message: 'Login ID: 3–64 characters — letters, numbers, . _ - @ (e.g. gt-74 or aniket.s)' });
  if (!employeeId) return res.status(400).json({ message: 'Enter the employee ID' });
  if (!ROLES.includes(role)) return res.status(400).json({ message: 'Select the role' });
  if (role === 'super_admin' && !isSuperAdmin(req)) return res.status(403).json({ message: 'Only Super Admin can create another Super Admin login' });
  if (role === 'manager' && !isMgr(req) && !isSuperAdmin(req)) return res.status(403).json({ message: 'Only the Manager or Super Admin can create a Manager login' });
  const users = await all();
  if (users.some(u => u.email === loginId)) return res.status(400).json({ message: `Login ID "${loginId}" is already used` });
  if (users.some(u => String(u.employeeId).toLowerCase() === employeeId.toLowerCase())) return res.status(400).json({ message: `Employee ${employeeId} already has a login` });
  const pw = String(b.password || '') || tempPassword();
  if (pw.length < 8) return res.status(400).json({ message: 'Password must be at least 8 characters' });
  const user = await (User as any).create({ name, email: loginId, password: pw, role, employeeId, department: String(b.department || 'Mechanical & Utility'),
    phone: String(b.phone || ''), shift: String(b.shift || ''), mustChangePassword: true, isActive: true });
  log(req, 'Login created', `${name} (${loginId}) — ${ROLE_LABEL[role]}`);
  res.status(201).json({ user: view(user), tempPassword: pw });
});

router.put('/:id', async (req: Request, res: Response) => {
  const u: any = await User.findById(req.params.id);
  if (!u) return res.status(404).json({ message: 'Login not found' });
  if (!mayTouch(req, u)) return res.status(403).json({ message: 'You do not have permission to edit this login' });
  const b = req.body || {};
  if (b.role !== undefined) {
    if (!ROLES.includes(b.role)) return res.status(400).json({ message: 'Select the role' });
    if (b.role === 'super_admin' && !isSuperAdmin(req)) return res.status(403).json({ message: 'Only Super Admin can assign the Super Admin role' });
    if (b.role === 'manager' && !isMgr(req) && !isSuperAdmin(req)) return res.status(403).json({ message: 'Only the Manager or Super Admin can give the Manager role' });
    if (u.role === 'super_admin' && b.role !== 'super_admin' && await activeSuperAdmins(String(u._id)) === 0) return res.status(400).json({ message: 'Keep at least one active Super Admin login' });
    if (u.role === 'manager' && b.role !== 'manager' && await activeManagers(String(u._id)) === 0) return res.status(400).json({ message: 'Keep at least one active Manager login' });
    if (String(u._id) === me(req).id && b.role !== u.role) return res.status(400).json({ message: 'You cannot change your own role' });
  }
  if (b.loginId !== undefined) {
    const id = cleanId(b.loginId);
    if (!validId(id)) return res.status(400).json({ message: 'Login ID: 3–64 characters — letters, numbers, . _ - @' });
    if (id !== u.email && (await all()).some(x => x.email === id)) return res.status(400).json({ message: `Login ID "${id}" is already used` });
    u.email = id;
  }
  if (b.employeeId !== undefined) {
    const e = String(b.employeeId).trim();
    if (!e) return res.status(400).json({ message: 'Enter the employee ID' });
    if (e.toLowerCase() !== String(u.employeeId).toLowerCase() && (await all()).some(x => String(x.employeeId).toLowerCase() === e.toLowerCase())) return res.status(400).json({ message: `Employee ${e} already has a login` });
    u.employeeId = e;
  }
  for (const k of ['name', 'role', 'department', 'phone', 'shift']) if (b[k] !== undefined) u[k] = String(b[k]).trim();
  if (!u.name) return res.status(400).json({ message: 'Enter the name' });
  await u.save(); forgetUserStatus(String(u._id));
  log(req, 'Login edited', `${u.name} (${u.email}) — ${ROLE_LABEL[u.role]}`);
  res.json(view(u));
});

router.post('/:id/reset-password', async (req: Request, res: Response) => {
  const u: any = await User.findById(req.params.id);
  if (!u) return res.status(404).json({ message: 'Login not found' });
  if (!mayTouch(req, u)) return res.status(403).json({ message: 'Only the Manager can reset a Manager password' });
  const pw = String(req.body?.password || '') || tempPassword();
  if (pw.length < 8) return res.status(400).json({ message: 'Password must be at least 8 characters' });
  u.password = pw; u.mustChangePassword = true; u.sessionsValidAfter = new Date(); u.tokenVersion = (Number(u.tokenVersion) || 0) + 1;
  await u.save(); forgetUserStatus(String(u._id));
  log(req, 'Password reset', `${u.name} (${u.email})`);
  res.json({ user: view(u), tempPassword: pw });
});

router.post('/:id/status', async (req: Request, res: Response) => {
  const u: any = await User.findById(req.params.id);
  if (!u) return res.status(404).json({ message: 'Login not found' });
  if (!mayTouch(req, u)) return res.status(403).json({ message: 'You do not have permission to hold this login' });
  const active = !!req.body?.active;
  if (!active) {
    if (String(u._id) === me(req).id) return res.status(400).json({ message: 'You cannot put your own login on hold' });
    if (u.role === 'super_admin' && await activeSuperAdmins(String(u._id)) === 0) return res.status(400).json({ message: 'Keep at least one active Super Admin login' });
    if (u.role === 'manager' && await activeManagers(String(u._id)) === 0) return res.status(400).json({ message: 'Keep at least one active Manager login' });
    if (!String(req.body?.reason || '').trim()) return res.status(400).json({ message: 'Give a reason (e.g. long leave, resigned)' });
  }
  u.isActive = active; u.holdReason = active ? '' : String(req.body.reason).trim();
  if (!active) { u.sessionsValidAfter = new Date(); u.tokenVersion = (Number(u.tokenVersion) || 0) + 1; }
  await u.save(); forgetUserStatus(String(u._id));
  log(req, active ? 'Login activated' : 'Login put on hold', `${u.name} (${u.email})${active ? '' : ` — ${u.holdReason}`}`);
  res.json(view(u));
});

router.delete('/:id', async (req: Request, res: Response) => {
  const u: any = await User.findById(req.params.id);
  if (!u) return res.status(404).json({ message: 'Login not found' });
  if (!mayTouch(req, u)) return res.status(403).json({ message: 'You do not have permission to delete this login' });
  if (String(u._id) === me(req).id) return res.status(400).json({ message: 'You cannot delete your own login' });
  if (u.role === 'super_admin' && await activeSuperAdmins(String(u._id)) === 0) return res.status(400).json({ message: 'Keep at least one active Super Admin login' });
  if (u.role === 'manager' && await activeManagers(String(u._id)) === 0) return res.status(400).json({ message: 'Keep at least one active Manager login' });
  await (User as any).findByIdAndDelete(String(u._id)); forgetUserStatus(String(u._id));
  log(req, 'Login deleted', `${u.name} (${u.email})`);
  res.json({ message: 'Deleted' });
});

export default router;

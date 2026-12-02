import { Router, Request, Response } from 'express';
import AccessConfig from '../models/AccessConfig';
import { authorize } from '../middleware/auth';

const router = Router();
const me = (req: Request) => (req as any).user || {};

export const DEFAULT_ACCESS_CONFIG = {
  deputy_manager: {
    'task-list': 'full', maintenance: 'full', assets: 'full', 'spare-parts': 'full',
    projects: 'full',    safety: 'full',       employees: 'full', attendance: 'full',
    'org-chart': 'full', manpower: 'full',      training: 'full',  outsource: 'full',
    equipment: 'full',   purchase: 'full',      finance: 'full',   iso: 'full',
    energy: 'full',      reports: 'full',       'activity-log': 'full',
  },
  shift_engineer: {
    'task-list': 'full', maintenance: 'full', assets: 'view',  'spare-parts': 'full',
    projects: 'view',    safety: 'full',       employees: 'view', attendance: 'view',
    'org-chart': 'view', manpower: 'view',      training: 'view',  outsource: 'full',
    equipment: 'full',   purchase: 'full',      finance: 'none',   iso: 'view',
    energy: 'view',      reports: 'view',       'activity-log': 'none',
  },
  guest: {
    'task-list': 'view', maintenance: 'view', assets: 'view', 'spare-parts': 'view',
    projects: 'view',    safety: 'view',       employees: 'view', attendance: 'view',
    'org-chart': 'view', manpower: 'view',      training: 'view',  outsource: 'view',
    equipment: 'view',   purchase: 'view',      finance: 'none',   iso: 'view',
    energy: 'view',      reports: 'view',       'activity-log': 'none',
  },
};

// GET — readable by all authenticated users (sidebar needs it on login)
router.get('/', async (_req: Request, res: Response) => {
  try {
    const doc = await AccessConfig.findOne().lean() as any;
    res.json(doc?.roleConfig ?? DEFAULT_ACCESS_CONFIG);
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
});

// PUT — only manager / super_admin can change permissions
router.put('/', authorize('super_admin', 'manager'), async (req: Request, res: Response) => {
  try {
    const caller = me(req);
    const { deputy_manager, shift_engineer, guest } = req.body ?? {};
    if (!deputy_manager || !shift_engineer || !guest) {
      return res.status(400).json({ message: 'Invalid config: must include deputy_manager, shift_engineer, and guest' });
    }
    await AccessConfig.findOneAndUpdate(
      {},
      { roleConfig: { deputy_manager, shift_engineer, guest }, updatedBy: caller.email ?? '' },
      { upsert: true, new: true }
    );
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
});

export default router;

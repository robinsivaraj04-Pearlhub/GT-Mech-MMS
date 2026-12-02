// Which pages each role may open, and where it may only look.
// Super Admin: everything. Manager: everything except User Logins (Super Admin only). Guest: everything, read-only (server enforced).
// Engineer: only the pages in ENGINEER_PAGES. Dynamic config (from Settings) overrides these defaults.
import type { UserRole } from '../types';

export type AccessLevel = 'full' | 'view' | 'none';

export interface RoleAccessConfig {
  deputy_manager: Record<string, AccessLevel>;
  shift_engineer: Record<string, AccessLevel>;
  guest: Record<string, AccessLevel>;
}

const ENGINEER_PAGES = [
  '/dashboard',
  '/tasks/engineer',                                               // Task list: own / engineer tasks
  '/contractor/entry', '/contractor/report',                       // Outsource: work entry & cost report
  '/rental/entry', '/rental/accessories', '/rental/report',        // Rental equipment
  '/purchase/rfq', '/purchase/followup',                           // Purchase
  '/job-tracker',                                                  // Job Tracker
  '/material-requests',                                            // Material Request
  '/tools-log', '/tools-master', '/tool-custody',                  // Tools
  '/spare-parts', '/spare-consumption',                            // Spare inventory
  '/energy', '/energy/hv-load', '/energy/lv-load', '/energy/bom', // Energy
  '/safety/ppe',                                                   // PPE requests
  '/attendance', '/org-chart',                                     // View only
  '/notifications', '/settings',                                   // Always accessible
];
const ENGINEER_VIEW_ONLY = ['/purchase/followup', '/attendance', '/org-chart'];

const MANAGEMENT_PAGES = ['/activity-log', '/tasks/manager', '/tasks/master'];
// Only the Super Admin — not even the Manager — may open these
const SUPER_ADMIN_PAGES = ['/user-logins'];

// Module key → path prefixes (used by dynamic access control in Settings → Access Control tab)
export const MODULE_PATHS: Record<string, string[]> = {
  'task-list':    ['/tasks'],
  maintenance:    ['/job-tracker', '/material-requests', '/tools-log', '/tools-master', '/tool-custody', '/breakdowns', '/pm', '/work-orders'],
  assets:         ['/assets', '/machines', '/calibration', '/amc'],
  'spare-parts':  ['/spare-parts', '/spare-consumption'],
  projects:       ['/projects'],
  safety:         ['/safety', '/shutdown'],
  employees:      ['/employees'],
  attendance:     ['/attendance'],
  'org-chart':    ['/org-chart'],
  manpower:       ['/manpower'],
  training:       ['/training'],
  outsource:      ['/contractor'],
  equipment:      ['/rental'],
  purchase:       ['/purchase'],
  finance:        ['/budget', '/vendors', '/finance'],
  iso:            ['/iso', '/quality'],
  energy:         ['/energy'],
  reports:        ['/reports'],
  'activity-log': ['/activity-log'],
};

export function getModuleForPath(path: string): string | null {
  for (const [mod, paths] of Object.entries(MODULE_PATHS)) {
    if (paths.some(p => path === p || path.startsWith(p + '/'))) return mod;
  }
  return null;
}

const matches = (list: string[], path: string) => list.some(p => path === p || path.startsWith(p + '/'));

/** May this role open the page at `path`? Accepts optional dynamic config loaded from server. */
export function canSeePage(role: UserRole | undefined, path: string, dynamicConfig?: RoleAccessConfig): boolean {
  if (matches(SUPER_ADMIN_PAGES, path)) return role === 'super_admin';
  if (role === 'super_admin' || role === 'manager') return true;
  if (matches(MANAGEMENT_PAGES, path)) return role === 'deputy_manager';

  // Dynamic config from Settings → Access Control overrides hardcoded defaults
  if (dynamicConfig && role) {
    const roleConfig = dynamicConfig[role as keyof RoleAccessConfig];
    if (roleConfig) {
      const mod = getModuleForPath(path);
      if (mod) return (roleConfig[mod] ?? 'full') !== 'none';
    }
  }

  // Fallback: hardcoded engineer page list (used before config loads)
  if (role === 'shift_engineer') return matches(ENGINEER_PAGES, path);
  return true;
}

/** Is this page view-only for this role? */
export function isViewOnly(role: UserRole | undefined, path: string, dynamicConfig?: RoleAccessConfig): boolean {
  if (role === 'guest') return true;
  if (dynamicConfig && role && role !== 'super_admin' && role !== 'manager') {
    const roleConfig = dynamicConfig[role as keyof RoleAccessConfig];
    if (roleConfig) {
      const mod = getModuleForPath(path);
      if (mod) return (roleConfig[mod] ?? 'full') === 'view';
    }
  }
  if (role === 'shift_engineer') return matches(ENGINEER_VIEW_ONLY, path);
  return false;
}

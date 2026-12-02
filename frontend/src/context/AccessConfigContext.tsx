import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react';
import { useAuth } from './AuthContext';
import type { AccessLevel, RoleAccessConfig } from '../config/access';

export type { AccessLevel, RoleAccessConfig };

export const DEFAULT_ACCESS_CONFIG: RoleAccessConfig = {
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

interface AccessConfigContextType {
  config: RoleAccessConfig;
  loading: boolean;
  reload: () => Promise<void>;
  saveConfig: (cfg: RoleAccessConfig) => Promise<void>;
}

const API = (import.meta as any).env?.VITE_API_URL ?? '';

const Ctx = createContext<AccessConfigContextType>({
  config: DEFAULT_ACCESS_CONFIG,
  loading: false,
  reload: async () => {},
  saveConfig: async () => {},
});

export function AccessConfigProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth();
  const [config, setConfig] = useState<RoleAccessConfig>(DEFAULT_ACCESS_CONFIG);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch(`${API}/api/access-config`);
      if (r.ok) {
        const data = await r.json();
        setConfig({
          deputy_manager: { ...DEFAULT_ACCESS_CONFIG.deputy_manager, ...(data.deputy_manager ?? {}) },
          shift_engineer: { ...DEFAULT_ACCESS_CONFIG.shift_engineer, ...(data.shift_engineer ?? {}) },
          guest:          { ...DEFAULT_ACCESS_CONFIG.guest,          ...(data.guest ?? {}) },
        });
      }
    } catch {}
    setLoading(false);
  }, []);

  useEffect(() => {
    if (isAuthenticated) load();
    else setConfig(DEFAULT_ACCESS_CONFIG);
  }, [isAuthenticated, load]);

  const saveConfig = async (cfg: RoleAccessConfig) => {
    const r = await fetch(`${API}/api/access-config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cfg),
    });
    if (!r.ok) {
      const data = await r.json().catch(() => ({}));
      throw new Error(data.message ?? 'Failed to save access config');
    }
    setConfig(cfg);
  };

  return (
    <Ctx.Provider value={{ config, loading, reload: load, saveConfig }}>
      {children}
    </Ctx.Provider>
  );
}

export const useAccessConfig = () => useContext(Ctx);

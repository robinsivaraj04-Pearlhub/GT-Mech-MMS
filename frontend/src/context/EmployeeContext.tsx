import React, { createContext, useContext, useState, useEffect } from 'react';
import { mockEmployees, type FullEmployee } from '../data/employeeData';
import { useAuth } from './AuthContext';

interface EmployeeContextType {
  employees: FullEmployee[];
  loading: boolean;
  addEmployee: (emp: FullEmployee) => Promise<void>;
  updateEmployee: (id: string, patch: Partial<FullEmployee>) => Promise<void>;
  deleteEmployee: (id: string) => Promise<void>;
  refetch: () => Promise<void>;
}

const EmployeeContext = createContext<EmployeeContextType | undefined>(undefined);

const API = '/api/employees';

async function apiFetch(path: string, options?: RequestInit) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export function EmployeeProvider({ children }: { children: React.ReactNode }) {
  const [employees, setEmployees] = useState<FullEmployee[]>([]);
  const [loading, setLoading] = useState(true);

  // Load the real employee list once someone is logged in, and again whenever the login changes.
  // (Loading on the login page used to fail with 401 and fall back to the built-in demo names.)
  const { user } = useAuth();
  const loginKey = user ? `${user.email}|${user.role}` : '';
  useEffect(() => {
    if (!loginKey) { setEmployees([]); setLoading(false); return; }
    let cancelled = false;
    setLoading(true);
    (async () => {
      for (let attempt = 0; attempt < 3 && !cancelled; attempt++) {
        try {
          // Wake up Render backend first (free tier cold start ~50s)
          await fetch('/api/health');
          if (cancelled) return;
          let data: FullEmployee[] = await apiFetch(API);
          // Empty database: only a Manager / Deputy may load the starter list
          if (data.length === 0 && (user?.role === 'super_admin' || user?.role === 'manager' || user?.role === 'deputy_manager')) {
            await apiFetch(`${API}/seed`, { method: 'POST', body: JSON.stringify(mockEmployees) });
            data = await apiFetch(API);
          }
          if (!cancelled) { setEmployees(data); setLoading(false); }
          return;
        } catch {
          await new Promise(r => setTimeout(r, 4000));   // server waking up — try again, never show demo names
        }
      }
      if (!cancelled) setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [loginKey]);   // eslint-disable-line react-hooks/exhaustive-deps

  const addEmployee = async (emp: FullEmployee) => {
    try {
      const created: FullEmployee = await apiFetch(API, {
        method: 'POST',
        body: JSON.stringify(emp),
      });
      setEmployees(prev => [...prev, created]);
    } catch {
      // Optimistic fallback
      setEmployees(prev => [...prev, emp]);
    }
  };

  const updateEmployee = async (id: string, patch: Partial<FullEmployee>) => {
    // Optimistic update
    setEmployees(prev => prev.map(e => e.id === id ? { ...e, ...patch } : e));
    try {
      await apiFetch(`${API}/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
    } catch {
      // If API fails, local state already updated — acceptable for demo
    }
  };

  const deleteEmployee = async (id: string) => {
    setEmployees(prev => prev.filter(e => e.id !== id));
    try {
      await apiFetch(`${API}/${id}`, { method: 'DELETE' });
    } catch {
      // Optimistic delete — local state already removed
    }
  };

  const refetch = async () => {
    try {
      const data: FullEmployee[] = await apiFetch(API);
      setEmployees(data);
    } catch {
      // keep existing state on error
    }
  };

  return (
    <EmployeeContext.Provider value={{ employees, loading, addEmployee, updateEmployee, deleteEmployee, refetch }}>
      {children}
    </EmployeeContext.Provider>
  );
}

export function useEmployees() {
  const ctx = useContext(EmployeeContext);
  if (!ctx) throw new Error('useEmployees must be used within EmployeeProvider');
  return ctx;
}

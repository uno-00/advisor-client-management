import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { User } from '@/types';
import { api } from '@/services';
import { setUnauthorizedHandler } from '@/services/http/client';

interface AuthApi {
  user: User | null;
  /** False until the first `me()` check finishes — guards must wait for it before redirecting. */
  ready: boolean;
  login: (input: { email: string; password: string; remember?: boolean }) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthApi | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const queryClient = useQueryClient();

  useEffect(() => {
    let cancelled = false;
    api.auth
      .me()
      .then((u) => !cancelled && setUser(u))
      .catch(() => !cancelled && setUser(null))
      .finally(() => !cancelled && setReady(true));
    return () => {
      cancelled = true;
    };
  }, []);

  // A 401 from any live API call signs the advisor out (Stage B); harmless in mock mode.
  useEffect(() => {
    // The cached data of an expired session is dropped too, so nothing of it shows after the next sign-in.
    setUnauthorizedHandler(() => {
      setUser(null);
      queryClient.clear();
    });
    return () => setUnauthorizedHandler(null);
  }, [queryClient]);

  const login = useCallback(async (input: { email: string; password: string; remember?: boolean }) => {
    setUser(await api.auth.login(input));
  }, []);

  const logout = useCallback(async () => {
    await api.auth.logout();
    setUser(null);
    queryClient.clear(); // never keep one session's data cached for the next sign-in
  }, [queryClient]);

  const value = useMemo(() => ({ user, ready, login, logout }), [user, ready, login, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

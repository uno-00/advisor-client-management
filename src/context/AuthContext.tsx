import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { User } from '@/types';
import { api } from '@/services';
import { setUnauthorizedHandler } from '@/services/http/client';

interface AuthApi {
  user: User | null;
  /** False until the first `me()` check finishes — guards must wait for it before redirecting. */
  ready: boolean;
  /** 'two-factor': the password was right; completeTwoFactor() with the app code finishes signing in. */
  login: (input: { email: string; password: string; remember?: boolean }) => Promise<'signed-in' | 'two-factor'>;
  completeTwoFactor: (input: { code?: string; recoveryCode?: string; trustDevice: boolean }) => Promise<void>;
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
    const res = await api.auth.login(input);
    if ('twoFactor' in res) return 'two-factor' as const;
    setUser(res);
    return 'signed-in' as const;
  }, []);

  const completeTwoFactor = useCallback(async (input: { code?: string; recoveryCode?: string; trustDevice: boolean }) => {
    setUser(await api.auth.twoFactorChallenge(input));
  }, []);

  const logout = useCallback(async () => {
    await api.auth.logout();
    setUser(null);
    queryClient.clear(); // never keep one session's data cached for the next sign-in
  }, [queryClient]);

  const value = useMemo(() => ({ user, ready, login, completeTwoFactor, logout }), [user, ready, login, completeTwoFactor, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

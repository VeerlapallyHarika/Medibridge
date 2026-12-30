import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { authService } from '@/services/api/authService';
import {
  clearStoredTokens,
  getStoredToken,
  registerUnauthorizedListener,
} from '@/services/api/client';
import type { AuthUser, LoginRequest, UserRole } from '@/types/auth';

interface AuthContextValue {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isInitializing: boolean;
  login: (credentials: LoginRequest) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function getDashboardPathForRole(role: UserRole): string {
  switch (role) {
    case 'PATIENT':
      return '/patient/assistant';
    case 'DOCTOR':
      return '/doctor/dashboard';
    case 'HOSPITAL_ADMIN':
      return '/hospital-admin/dashboard';
    case 'PLATFORM_ADMIN':
      return '/admin/dashboard';
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isInitializing, setIsInitializing] = useState<boolean>(true);

  const loadSession = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setIsInitializing(false);
      return;
    }

    try {
      const currentUser = await authService.getCurrentUser();
      setUser(currentUser);
    } catch {
      clearStoredTokens();
      setUser(null);
    } finally {
      setIsInitializing(false);
    }
  }, []);

  useEffect(() => {
    registerUnauthorizedListener(() => {
      setUser(null);
    });
    void loadSession();
    return () => registerUnauthorizedListener(null);
  }, [loadSession]);

  const login = useCallback(async (credentials: LoginRequest): Promise<AuthUser> => {
    const session = await authService.login(credentials);
    setUser(session.user);
    return session.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await authService.logout();
    } catch {
      clearStoredTokens();
    } finally {
      setUser(null);
    }
  }, []);

  const refreshUser = useCallback(async () => {
    await loadSession();
  }, [loadSession]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: Boolean(user),
        isInitializing,
        login,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

export interface AuthUser {
  id: string;
  orgId: string;
  role: string;
  name: string;
  email: string;
  emailVerified?: boolean;
  isSuperAdmin?: boolean;
  teamId?: string;
  teamIds?: string[];
}

interface AuthContextType {
  user: AuthUser | null;
  token: string | null;
  login: (token: string, user: AuthUser) => void;
  logout: () => Promise<void>;
  refreshSession: () => Promise<string | null>;
  isLoading: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const REFRESH_INTERVAL_MS = 12 * 60 * 1000; // Refresh 15m access token every 12 minutes

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const clearAuth = useCallback(() => {
    localStorage.removeItem('costwatcher_token');
    setToken(null);
    setUser(null);
  }, []);

  const refreshSession = useCallback(async (): Promise<string | null> => {
    try {
      const res = await fetch('/api/v1/auth/refresh', {
        method: 'POST',
        credentials: 'include',
      });
      if (!res.ok) {
        clearAuth();
        return null;
      }
      const data = await res.json();
      if (data.data?.token && data.data?.user) {
        setToken(data.data.token);
        setUser(data.data.user);
        return data.data.token;
      }
      clearAuth();
      return null;
    } catch {
      clearAuth();
      return null;
    }
  }, [clearAuth]);

  // Hydrate session on initial mount via httpOnly refresh cookie
  useEffect(() => {
    // Clean up legacy localStorage token from pre-Phase 3 builds
    localStorage.removeItem('costwatcher_token');
    refreshSession().finally(() => setIsLoading(false));
  }, [refreshSession]);

  // Periodically rotate access + refresh tokens while signed in
  useEffect(() => {
    if (!token) return;
    const id = window.setInterval(() => {
      refreshSession();
    }, REFRESH_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [token, refreshSession]);

  const login = (newToken: string, newUser: AuthUser) => {
    localStorage.removeItem('costwatcher_token');
    setToken(newToken);
    setUser(newUser);
  };

  const logout = async () => {
    try {
      await fetch('/api/v1/auth/logout', {
        method: 'POST',
        credentials: 'include',
      });
    } catch {
      // Ignore network errors during logout
    } finally {
      clearAuth();
    }
  };

  return (
    <AuthContext.Provider value={{ user, token, login, logout, refreshSession, isLoading }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { API_EVENT_UNAUTHORIZED, apiGet, getErrorMessage, TOKEN_KEY } from '../lib/api';
import { AuthContext, type User } from './auth';

const USER_KEY = 'ups_user';

function readStoredUser(): User | null {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) ?? 'null');
  } catch {
    return null; // Corrupt entry: /me fills it again
  }
}

/** Keeps the session and the first-run state of the server. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY));
  const [user, setUser] = useState(readStoredUser);
  const [isSetup, setIsSetup] = useState<boolean | null>(null);
  const [setupError, setSetupError] = useState<string | null>(null);

  const checkSetupStatus = useCallback(() => apiGet<{ isSetup: boolean }>('/api/auth/setup-status').then(
    result => { setSetupError(null); setIsSetup(result.isSetup); },
    error => setSetupError(getErrorMessage(error)),
  ), []);

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    setToken(null);
    setUser(null);
  }, []);

  const login = useCallback((newToken: string, newUser: User) => {
    localStorage.setItem(TOKEN_KEY, newToken);
    localStorage.setItem(USER_KEY, JSON.stringify(newUser));
    setToken(newToken);
    setUser(newUser);
  }, []);

  useEffect(() => {
    // Signing in or out in another tab applies to this one too
    const syncTabs = ({ key }: StorageEvent) => {
      if (key !== null && key !== TOKEN_KEY && key !== USER_KEY) return;
      setToken(localStorage.getItem(TOKEN_KEY));
      setUser(readStoredUser());
    };
    window.addEventListener('storage', syncTabs);
    window.addEventListener(API_EVENT_UNAUTHORIZED, logout);
    void checkSetupStatus();
    // Only a 401 ends the session, through the event above; a network failure must not
    if (localStorage.getItem(TOKEN_KEY)) apiGet<User>('/api/auth/me').then(setUser, () => undefined);
    return () => {
      window.removeEventListener('storage', syncTabs);
      window.removeEventListener(API_EVENT_UNAUTHORIZED, logout);
    };
  }, [checkSetupStatus, logout]);

  return (
    <AuthContext.Provider value={{ token, user, isSetup, setupError, login, logout, checkSetupStatus }}>
      {children}
    </AuthContext.Provider>
  );
}

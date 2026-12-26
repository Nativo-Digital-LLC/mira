import { createContext, useContext } from 'react';

export interface User {
  id: number;
  email: string;
}

export interface AuthContextType {
  token: string | null;
  user: User | null;
  /** Null until the server answers */
  isSetup: boolean | null;
  setupError: string | null;
  login: (token: string, user: User) => void;
  logout: () => void;
  checkSetupStatus: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

/** Returns the current session. Must be used inside AuthProvider. */
export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
}

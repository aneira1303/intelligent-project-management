import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, refreshSession, setSignedOutHandler, setToken } from '../services/api';
import { connect, disconnect } from '../services/live';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(undefined); // undefined while checking, null when signed out

  const signedOut = useCallback(() => { setToken(null); disconnect(); setUser(null); }, []);
  const start = useCallback((session) => { setToken(session.access_token); setUser(session.user); connect(); }, []);

  useEffect(() => {
    setSignedOutHandler(signedOut);
    let active = true;
    refreshSession().then((found) => { if (active) { setUser(found); connect(); } }).catch(() => active && setUser(null));
    return () => { active = false; };
  }, [signedOut]);

  const value = useMemo(() => ({
    user, setUser, start,
    can: (permission) => Boolean(user?.permissions.includes(permission)),
    isClient: user?.role === 'Client',
    /** Returns a ticket when the account also needs a code from the phone. */
    login: async (data) => { const result = await api.post('/auth/login', data); if (result.two_factor) return result.ticket; start(result); return null; },
    finishLogin: async (data) => start(await api.post('/auth/two-factor', data)),
    register: async (data) => start(await api.post('/auth/register', data)),
    logout: async () => { await api.post('/auth/logout').catch(() => {}); signedOut(); },
  }), [user, start, signedOut]);
  return <AuthContext value={value}>{children}</AuthContext>;
}

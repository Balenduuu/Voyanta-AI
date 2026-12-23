import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, authFetch, logOutFirebase, setMemorySessionToken, signInWithGoogle } from '../lib/firebase.ts';
import type { UserProfile } from '../types/voyanta.ts';

// Resolve legacy bookmarks, notification links and history entries in one place.
const legacyRoutes: Record<string, [string, string?, string?]> = {
  '/admin/login': ['/admin'],
  '/admin': ['/admin'],
  '/maps': ['/explore', 'view', 'map'],
  '/stays': ['/accommodation'],
  '/hotels': ['/accommodation', 'category', 'hotel'],
  '/resorts': ['/accommodation', 'category', 'resort'],
  '/homestays': ['/accommodation', 'category', 'homestay'],
  '/restaurants': ['/food-dining', 'category', 'food'],
  '/food': ['/food-dining', 'category', 'cuisine'],
  '/attractions': ['/things-to-do', 'category', 'sightseeing'],
  '/experiences': ['/things-to-do', 'category', 'activities'],
};
function canonicalPath(path: string) {
  const [base, query] = path.split('?');
  const target = legacyRoutes[base.replace(/\/$/, '')];
  if (!target) return path;
  const params = new URLSearchParams(query);
  if (target[1] && target[2]) params.set(target[1], target[2]);
  return target[0] + (params.size ? '?' + params : '');
}
function readLocation() {
  const path = location.pathname + location.search;
  const resolved = canonicalPath(path);
  if (path !== resolved) history.replaceState(history.state, '', resolved + location.hash);
  return resolved;
}

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  unreadNotifications: number;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  currentPath: string;
  navigate: (to: string) => void;
  refreshUser: () => Promise<void>;
  loginWithGooglePopup: () => Promise<void>;
  loginWithEmail: (email: string, password: string, administrator?: boolean) => Promise<void>;
  registerWithEmail: (
    email: string,
    password: string,
    displayName: string,
    homeCity?: string,
  ) => Promise<void>;
  logout: () => Promise<void>;
  setUnreadNotifications: React.Dispatch<React.SetStateAction<number>>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [currentPath, setCurrentPath] = useState(readLocation);

  const navigate = useCallback((to: string) => {
    if (!to.startsWith('/') || to.startsWith('//') || to.includes('\\')) return;
    to = canonicalPath(to);
    if (to === window.location.pathname + window.location.search) return;
    window.history.pushState({}, '', to);
    setCurrentPath(to);
    window.scrollTo({
      top: 0,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setCurrentPath(readLocation());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const resp = await authFetch('/api/auth/me');
      if (resp.ok) {
        const data = (await resp.json()) as { user: UserProfile | null; unreadNotifications: number };
        setUser(data.user);
        setUnreadNotifications(data.unreadNotifications ?? 0);
      } else {
        setUser(null);
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!auth) {
      void refreshUser();
      return;
    }
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        try {
          const resp = await authFetch('/api/auth/firebase-sync', { method: 'POST' });
          if (resp.ok) {
            const data = (await resp.json()) as { user: UserProfile };
            setUser(data.user);
          }
        } catch (err) {
          console.error('Firebase sync error:', err);
        }
      }
      await refreshUser();
    });
    return () => unsub();
  }, [refreshUser]);

  const loginWithGooglePopup = useCallback(async () => {
    const cred = await signInWithGoogle();
    if (cred.user) {
      const resp = await authFetch('/api/auth/firebase-sync', { method: 'POST' });
      if (!resp.ok) {
        const err = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Failed to sync Google account.');
      }
      await refreshUser();
      setAuthModalOpen(false);
    }
  }, [refreshUser]);

  const loginWithEmail = useCallback(
    async (email: string, password: string, administrator = false) => {
      const resp = await fetch(administrator ? '/api/auth/admin-login' : '/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'VOYANTA-SPA' },
        credentials: 'include',
        body: JSON.stringify({ email, password }),
      });
      const data = (await resp.json()) as { user?: UserProfile; token?: string; error?: string };
      if (!resp.ok || !data.user) {
        throw new Error(data.error || 'Invalid credentials.');
      }
      if (administrator) {
        if (!data.user.canAdmin) throw Error('Administrator access required.');
        if (auth?.currentUser) await logOutFirebase();
        setMemorySessionToken(null);
        const session = await authFetch('/api/auth/me');
        const checked = session.ok ? await session.json() : null;
        if (!checked?.user?.canAdmin || checked.user.id !== data.user.id)
          throw Error('Session unavailable. Allow cookies and sign in again.');
        setUser(checked.user);
        setUnreadNotifications(checked.unreadNotifications ?? 0);
      } else {
        if (data.token) setMemorySessionToken(data.token);
        setUser(data.user);
        await refreshUser();
      }
      setAuthModalOpen(false);
    },
    [refreshUser],
  );

  const registerWithEmail = useCallback(
    async (email: string, password: string, displayName: string, homeCity?: string) => {
      const resp = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'VOYANTA-SPA' },
        credentials: 'include',
        body: JSON.stringify({ email, password, displayName, homeCity }),
      });
      const data = (await resp.json()) as { user?: UserProfile; token?: string; error?: string };
      if (!resp.ok || !data.user) {
        throw new Error(data.error || 'Registration failed.');
      }
      if (data.token) setMemorySessionToken(data.token);
      setUser(data.user);
      setAuthModalOpen(false);
      await refreshUser();
    },
    [refreshUser],
  );

  const logout = useCallback(async () => {
    setMemorySessionToken(null);
    await Promise.all([
      logOutFirebase().catch(() => undefined),
      fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'X-Requested-With': 'VOYANTA-SPA' },
        credentials: 'include',
      }).catch(() => undefined),
    ]);
    setUser(null);
    setUnreadNotifications(0);
    navigate('/');
  }, [navigate]);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        unreadNotifications,
        authModalOpen,
        setAuthModalOpen,
        currentPath,
        navigate,
        refreshUser,
        loginWithGooglePopup,
        loginWithEmail,
        registerWithEmail,
        logout,
        setUnreadNotifications,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

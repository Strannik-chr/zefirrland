import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import {
  auth,
  BOOTSTRAPPED_SUPERADMIN_EMAIL,
  db,
  googleAuthProvider,
} from '../lib/firebase';
import { syncUserProfile } from '../services/firestoreService';
import { RBAC_PERMISSION_MATRIX, RoleType, UserProfile } from '../types/platform';

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  role: RoleType;
  permissions: (typeof RBAC_PERMISSION_MATRIX)[RoleType];
  loading: boolean;
  authError: string | null;
  admin2faToken: string | null;
  setAdmin2faToken: (token: string | null) => void;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [role, setRole] = useState<RoleType>('student');
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  // Held strictly in React memory (never localStorage)
  const [admin2faToken, setAdmin2faToken] = useState<string | null>(null);

  const resolveIdentity = useCallback(async (user: User) => {
    try {
      const synced = await syncUserProfile({
        uid: user.uid,
        email: user.email || '',
        displayName: user.displayName || user.email?.split('@')[0] || 'Ученик',
      });
      setProfile(synced);

      if (
        user.emailVerified &&
        user.email?.toLowerCase() === BOOTSTRAPPED_SUPERADMIN_EMAIL.toLowerCase()
      ) {
        setRole('superadmin');
        return;
      }

      try {
        const staffSnap = await getDoc(doc(db, 'admins', user.uid));
        if (staffSnap.exists()) {
          const staffRole = staffSnap.data().role as RoleType;
          setRole(staffRole || 'student');
          return;
        }
      } catch {
        // Not a staff user
      }
      setRole('student');
    } catch (error) {
      console.error('Failed to resolve user profile:', error);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        await resolveIdentity(user);
      } else {
        setProfile(null);
        setRole('student');
        setAdmin2faToken(null);
      }
      setLoading(false);
    });
    return () => unsub();
  }, [resolveIdentity]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Не удалось выполнить вход';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError('Не удалось завершить вход через Google. Проверьте разрешение всплывающих окон.');
      }
    }
  }, []);

  const logout = useCallback(async () => {
    setAdmin2faToken(null);
    await signOut(auth);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (firebaseUser) {
      await resolveIdentity(firebaseUser);
    }
  }, [firebaseUser, resolveIdentity]);

  const getIdToken = useCallback(async () => {
    if (!firebaseUser) return null;
    return firebaseUser.getIdToken();
  }, [firebaseUser]);

  const permissions = useMemo(() => RBAC_PERMISSION_MATRIX[role], [role]);

  const value = useMemo<AuthContextValue>(
    () => ({
      firebaseUser,
      profile,
      role,
      permissions,
      loading,
      authError,
      admin2faToken,
      setAdmin2faToken,
      signInWithGoogle,
      logout,
      refreshProfile,
      getIdToken,
    }),
    [
      firebaseUser,
      profile,
      role,
      permissions,
      loading,
      authError,
      admin2faToken,
      signInWithGoogle,
      logout,
      refreshProfile,
      getIdToken,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

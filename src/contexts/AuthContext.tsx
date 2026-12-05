import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db, googleAuthProvider } from '../lib/firebase';
import { syncUserProfile } from '../services/firestoreService';
import { RBAC_PERMISSION_MATRIX, RoleType, UserProfile } from '../types/platform';

export interface LinkedIdentityItem {
  id: string;
  userId: string;
  provider: 'email' | 'phone' | 'google' | 'yandex';
  providerSubject: string;
  providerEmail: string | null;
  providerEmailVerified: boolean;
  linkedAt: string;
  lastUsedAt: string;
}

export interface ActiveDeviceSessionItem {
  sessionId: string;
  deviceLabel: string;
  ipAddressMasked: string;
  userAgent: string;
  mfaVerified: boolean;
  createdAt: string;
  lastActiveAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export interface LoginHistoryItem {
  id: string;
  userId: string;
  sessionId: string | null;
  authMethod: 'email' | 'phone' | 'google' | 'yandex' | 'totp_2fa';
  ipAddressMasked: string;
  userAgent: string;
  deviceLabel: string;
  outcome: 'success' | 'failed_credentials' | 'locked_out' | 'mfa_required' | 'mfa_failed';
  createdAt: string;
}

export interface AuthenticatedUserView {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
  phoneNumber?: string | null;
  getIdToken: () => Promise<string>;
}

interface AuthContextValue {
  firebaseUser: (User | AuthenticatedUserView) | null;
  profile: UserProfile | null;
  role: RoleType;
  permissions: (typeof RBAC_PERMISSION_MATRIX)[RoleType];
  loading: boolean;
  authError: string | null;
  clearAuthError: () => void;
  canClaimBootstrapAdmin: boolean;
  admin2faToken: string | null;
  setAdmin2faToken: (token: string | null) => void;
  csrfToken: string | null;
  linkedIdentities: LinkedIdentityItem[];
  activeSessions: ActiveDeviceSessionItem[];
  loginHistory: LoginHistoryItem[];
  // 1. Google / Yandex OAuth
  signInWithGoogle: () => Promise<boolean>;
  signInWithYandex: () => Promise<boolean>;
  // 2. Email Registration, Login, Verification & Password Recovery
  registerWithEmail: (params: {
    email: string;
    password: string;
    displayName: string;
  }) => Promise<{ ok: boolean; error?: string; devVerificationToken?: string }>;
  loginWithEmail: (params: {
    email: string;
    password: string;
  }) => Promise<{ ok: boolean; error?: string; requires2FA?: boolean }>;
  verifyEmailToken: (token: string) => Promise<{ ok: boolean; error?: string }>;
  resendEmailVerification: (
    email: string
  ) => Promise<{ ok: boolean; error?: string; devVerificationToken?: string }>;
  requestPasswordReset: (
    email: string
  ) => Promise<{ ok: boolean; error?: string; devResetToken?: string }>;
  confirmPasswordReset: (params: {
    token: string;
    newPassword: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  // 3. Phone OTP Registration & Login
  sendPhoneOtp: (params: {
    phone: string;
    purpose?: 'register' | 'login' | 'reset_password';
  }) => Promise<{
    ok: boolean;
    error?: string;
    phoneMasked?: string;
    devOtpCode?: string;
  }>;
  registerWithPhone: (params: {
    phone: string;
    code: string;
    password: string;
    displayName?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  loginWithPhone: (params: {
    phone: string;
    password: string;
  }) => Promise<{ ok: boolean; error?: string; requires2FA?: boolean }>;
  // 4. Account Linking
  sendLinkPhoneOtp: (phone: string) => Promise<{
    ok: boolean;
    error?: string;
    devOtpCode?: string;
  }>;
  confirmLinkPhoneOtp: (params: {
    phone: string;
    code: string;
    currentPassword?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  sendLinkEmailToken: (params: {
    email: string;
    currentPassword: string;
  }) => Promise<{ ok: boolean; error?: string; devLinkToken?: string }>;
  confirmLinkEmailToken: (token: string) => Promise<{ ok: boolean; error?: string }>;
  linkOAuthProvider: (provider: 'google' | 'yandex') => Promise<{ ok: boolean; error?: string }>;
  // 5. Session & Device Management
  refreshSessionsAndSecurity: () => Promise<void>;
  revokeDeviceSession: (sessionId: string) => Promise<{ ok: boolean; error?: string }>;
  revokeAllSessions: (keepCurrent?: boolean) => Promise<{ ok: boolean; revokedCount?: number }>;
  rotateSession: () => Promise<{ ok: boolean }>;
  updateServerProfile: (params: {
    displayName: string;
    city?: string;
    bio?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
  claimSuperAdminRole: (passcode: string) => Promise<{ ok: boolean; error?: string }>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [rawFirebaseUser, setRawFirebaseUser] = useState<User | null>(null);
  const [serverUser, setServerUser] = useState<AuthenticatedUserView | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [role, setRole] = useState<RoleType>('student');
  const [canClaimBootstrapAdmin, setCanClaimBootstrapAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  // Security Invariant (Requirement 4): Session & 2FA tokens are held strictly in React memory, NEVER in localStorage or sessionStorage!
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const sessionTokenRef = useRef<string | null>(null);
  const [csrfToken, setCsrfToken] = useState<string | null>(null);
  const csrfTokenRef = useRef<string | null>(null);
  const [admin2faToken, setAdmin2faToken] = useState<string | null>(null);

  const [linkedIdentities, setLinkedIdentities] = useState<LinkedIdentityItem[]>([]);
  const [activeSessions, setActiveSessions] = useState<ActiveDeviceSessionItem[]>([]);
  const [loginHistory, setLoginHistory] = useState<LoginHistoryItem[]>([]);

  const updateInMemoryTokens = useCallback((nextToken: string | null, nextCsrf: string | null) => {
    sessionTokenRef.current = nextToken;
    setSessionToken(nextToken);
    csrfTokenRef.current = nextCsrf;
    setCsrfToken(nextCsrf);
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const buildAuthHeaders = useCallback(
    (includeJson = true): Record<string, string> => {
      const headers: Record<string, string> = {};
      if (includeJson) {
        headers['Content-Type'] = 'application/json';
      }
      if (sessionTokenRef.current) {
        headers['Authorization'] = `Bearer ${sessionTokenRef.current}`;
      }
      if (csrfTokenRef.current) {
        headers['X-CSRF-Token'] = csrfTokenRef.current;
      }
      if (admin2faToken) {
        headers['X-Admin-2FA-Token'] = admin2faToken;
      }
      return headers;
    },
    [admin2faToken]
  );

  const fetchServerSessions = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/auth/sessions', {
        credentials: 'include',
        headers: buildAuthHeaders(false),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          activeSessions?: ActiveDeviceSessionItem[];
          loginHistory?: LoginHistoryItem[];
        };
        setActiveSessions(data.activeSessions || []);
        setLoginHistory(data.loginHistory || []);
      }
    } catch {
      // Ignore transient network errors
    }
  }, [buildAuthHeaders]);

  const hydrateFromServerMe = useCallback(
    async (explicitToken?: string | null, explicitCsrf?: string | null): Promise<boolean> => {
      if (explicitToken !== undefined) {
        updateInMemoryTokens(explicitToken, explicitCsrf ?? csrfTokenRef.current);
      }
      try {
        const headers: Record<string, string> = {};
        const activeTok = explicitToken !== undefined ? explicitToken : sessionTokenRef.current;
        if (activeTok) {
          headers['Authorization'] = `Bearer ${activeTok}`;
        }
        const res = await fetch('/api/v1/auth/me', {
          credentials: 'include',
          headers,
        });
        if (!res.ok) {
          setServerUser(null);
          return false;
        }
        const data = (await res.json()) as {
          ok: boolean;
          user: {
            uid: string;
            email: string;
            emailVerified: boolean;
            phone: string | null;
            phoneVerified: boolean;
            displayName: string;
            city?: string;
            bio?: string;
            role: RoleType;
            createdAt: string;
          };
          session: {
            sessionId: string;
            csrfToken: string;
            mfaVerified: boolean;
          };
          linkedIdentities?: LinkedIdentityItem[];
          canClaimBootstrapAdmin?: boolean;
        };

        if (data.session?.csrfToken) {
          csrfTokenRef.current = data.session.csrfToken;
          setCsrfToken(data.session.csrfToken);
        }

        const viewUser: AuthenticatedUserView = {
          uid: data.user.uid,
          email: data.user.email,
          displayName: data.user.displayName,
          emailVerified: data.user.emailVerified,
          phoneNumber: data.user.phone,
          getIdToken: async () => sessionTokenRef.current || 'cookie_session',
        };
        setServerUser(viewUser);
        setRole((data.user.role as RoleType) || 'student');
        setCanClaimBootstrapAdmin(Boolean(data.canClaimBootstrapAdmin));
        setLinkedIdentities(data.linkedIdentities || []);

        setProfile({
          uid: data.user.uid,
          email: data.user.email,
          displayName: data.user.displayName,
          phone: data.user.phone || '',
          role: (data.user.role as RoleType) || 'student',
          status: 'active',
          marketingConsent: false,
          createdAt: data.user.createdAt,
        });

        await fetchServerSessions();
        return true;
      } catch {
        return false;
      }
    },
    [fetchServerSessions, updateInMemoryTokens]
  );

  // Restore server-backed HttpOnly cookie session on initial load & listen to Firebase Auth
  useEffect(() => {
    let mounted = true;
    const init = async () => {
      const restored = await hydrateFromServerMe();
      if (mounted && restored) {
        setLoading(false);
      }
    };
    void init();

    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setRawFirebaseUser(fbUser);
      if (fbUser) {
        try {
          const synced = await syncUserProfile({
            uid: fbUser.uid,
            email: fbUser.email || '',
            displayName: fbUser.displayName || fbUser.email?.split('@')[0] || 'Ученик',
          });
          setProfile(synced);
          const staffSnap = await getDoc(doc(db, 'admins', fbUser.uid));
          if (staffSnap.exists()) {
            setRole((staffSnap.data().role as RoleType) || 'student');
          }
        } catch {
          // Ignore Firestore permission error if using server session
        }
      }
      if (mounted) {
        setLoading(false);
      }
    });

    return () => {
      mounted = false;
      unsub();
    };
  }, [hydrateFromServerMe]);

  // Listen for OAuth popup completion messages
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const payload = event.data as {
        type?: string;
        ok?: boolean;
        token?: string | null;
        csrfToken?: string | null;
        errorMessage?: string | null;
      };
      if (payload?.type === 'OAUTH_AUTH_SUCCESS') {
        void hydrateFromServerMe(payload.token || null, payload.csrfToken || null);
      } else if (payload?.type === 'OAUTH_AUTH_ERROR') {
        setAuthError(payload.errorMessage || 'Не удалось выполнить вход через OAuth.');
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [hydrateFromServerMe]);

  const executeOAuthFlow = useCallback(
    async (provider: 'google' | 'yandex', intent: 'login' | 'link' = 'login'): Promise<{ ok: boolean; error?: string }> => {
      setAuthError(null);
      try {
        const endpoint =
          intent === 'link'
            ? `/api/v1/auth/link/oauth/${provider}/url`
            : `/api/v1/auth/oauth/${provider}/url`;
        const urlRes = await fetch(endpoint, {
          credentials: 'include',
          headers: buildAuthHeaders(false),
        });
        const urlData = (await urlRes.json()) as {
          ok?: boolean;
          configured?: boolean;
          url?: string;
          state?: string;
          nonce?: string;
          error?: { message?: string };
        };
        if (!urlRes.ok || !urlData.state) {
          const err = urlData.error?.message || 'Ошибка инициализации OAuth.';
          setAuthError(err);
          return { ok: false, error: err };
        }

        // If external OAuth credentials are configured in .env, open the real provider OAuth flow
        if (urlData.configured && urlData.url) {
          window.location.assign(urlData.url);
          return { ok: true };
        }

        // In non-production dev/test mode when external keys are not configured, complete via verified local sandbox callback
        const sampleEmail =
          intent === 'link' && (serverUser?.email || rawFirebaseUser?.email)
            ? serverUser?.email || rawFirebaseUser?.email || `${provider}.user@zefirelle.local`
            : `${provider}.student@zefirelle.local`;

        const testRes = await fetch('/api/v1/auth/oauth/test-callback', {
          method: 'POST',
          credentials: 'include',
          headers: buildAuthHeaders(true),
          body: JSON.stringify({
            provider,
            state: urlData.state,
            nonce: urlData.nonce,
            providerSubject: `${provider}_sub_demo_2026`,
            email: sampleEmail,
            emailVerified: true,
            displayName: provider === 'google' ? 'Анна (Google OAuth)' : 'Анна (Яндекс ID)',
            issuer: provider === 'google' ? 'https://accounts.google.com' : undefined,
          }),
        });
        const testData = (await testRes.json()) as {
          ok?: boolean;
          token?: string;
          csrfToken?: string;
          error?: { message?: string };
        };

        if (!testRes.ok || !testData.ok) {
          // If Firebase Google popup is available for Google login, fall back to Firebase popup if appropriate
          if (provider === 'google' && intent === 'login' && testRes.status === 403) {
            await signInWithPopup(auth, googleAuthProvider);
            return { ok: true };
          }
          const err = testData.error?.message || 'Не удалось завершить вход через OAuth.';
          setAuthError(err);
          return { ok: false, error: err };
        }

        await hydrateFromServerMe(testData.token || null, testData.csrfToken || null);
        return { ok: true };
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Ошибка входа через OAuth.';
        setAuthError(msg);
        return { ok: false, error: msg };
      }
    },
    [buildAuthHeaders, hydrateFromServerMe, rawFirebaseUser, serverUser]
  );

  const signInWithGoogle = useCallback(async (): Promise<boolean> => {
    const res = await executeOAuthFlow('google', 'login');
    return res.ok;
  }, [executeOAuthFlow]);

  const signInWithYandex = useCallback(async (): Promise<boolean> => {
    const res = await executeOAuthFlow('yandex', 'login');
    return res.ok;
  }, [executeOAuthFlow]);

  const registerWithEmail = useCallback(
    async (params: { email: string; password: string; displayName: string }) => {
      setAuthError(null);
      try {
        const res = await fetch('/api/v1/auth/email/register', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          token?: string;
          csrfToken?: string;
          devVerificationToken?: string;
          error?: { message?: string };
        };
        if (!res.ok || !data.ok) {
          const err = data.error?.message || 'Не удалось зарегистрировать аккаунт.';
          setAuthError(err);
          return { ok: false, error: err };
        }
        await hydrateFromServerMe(data.token || null, data.csrfToken || null);
        return { ok: true, devVerificationToken: data.devVerificationToken };
      } catch {
        const err = 'Ошибка сети при регистрации.';
        setAuthError(err);
        return { ok: false, error: err };
      }
    },
    [hydrateFromServerMe]
  );

  const loginWithEmail = useCallback(
    async (params: { email: string; password: string }) => {
      setAuthError(null);
      try {
        const res = await fetch('/api/v1/auth/email/login', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          token?: string;
          csrfToken?: string;
          requires2FA?: boolean;
          error?: { message?: string };
        };
        if (!res.ok || !data.ok) {
          const err = data.error?.message || 'Неверный email или пароль.';
          setAuthError(err);
          return { ok: false, error: err };
        }
        await hydrateFromServerMe(data.token || null, data.csrfToken || null);
        return { ok: true, requires2FA: data.requires2FA };
      } catch {
        const err = 'Ошибка сети при входе.';
        setAuthError(err);
        return { ok: false, error: err };
      }
    },
    [hydrateFromServerMe]
  );

  const verifyEmailToken = useCallback(
    async (token: string) => {
      setAuthError(null);
      const res = await fetch('/api/v1/auth/email/verify', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(true),
        body: JSON.stringify({ token }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: { message?: string } };
      if (!res.ok || !data.ok) {
        const err = data.error?.message || 'Не удалось подтвердить email.';
        setAuthError(err);
        return { ok: false, error: err };
      }
      await hydrateFromServerMe();
      return { ok: true };
    },
    [buildAuthHeaders, hydrateFromServerMe]
  );

  const resendEmailVerification = useCallback(async (email: string) => {
    const res = await fetch('/api/v1/auth/email/resend', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      devVerificationToken?: string;
      error?: { message?: string };
    };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error?.message || 'Ошибка отправки письма.' };
    }
    return { ok: true, devVerificationToken: data.devVerificationToken };
  }, []);

  const requestPasswordReset = useCallback(async (email: string) => {
    setAuthError(null);
    const res = await fetch('/api/v1/auth/password/forgot', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      devResetToken?: string;
      error?: { message?: string };
    };
    if (!res.ok || !data.ok) {
      const err = data.error?.message || 'Ошибка запроса сброса пароля.';
      setAuthError(err);
      return { ok: false, error: err };
    }
    return { ok: true, devResetToken: data.devResetToken };
  }, []);

  const confirmPasswordReset = useCallback(
    async (params: { token: string; newPassword: string }) => {
      setAuthError(null);
      const res = await fetch('/api/v1/auth/password/reset', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      const data = (await res.json()) as { ok?: boolean; error?: { message?: string } };
      if (!res.ok || !data.ok) {
        const err = data.error?.message || 'Не удалось сбросить пароль.';
        setAuthError(err);
        return { ok: false, error: err };
      }
      // Password reset invalidates all sessions; clear local session state
      updateInMemoryTokens(null, null);
      setServerUser(null);
      setAdmin2faToken(null);
      return { ok: true };
    },
    [updateInMemoryTokens]
  );

  const sendPhoneOtp = useCallback(
    async (params: { phone: string; purpose?: 'register' | 'login' | 'reset_password' }) => {
      setAuthError(null);
      const res = await fetch('/api/v1/auth/phone/send-code', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: params.phone, purpose: params.purpose || 'register' }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        phoneMasked?: string;
        devOtpCode?: string;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok) {
        const err = data.error?.message || 'Не удалось отправить SMS-код.';
        setAuthError(err);
        return { ok: false, error: err };
      }
      return {
        ok: true,
        phoneMasked: data.phoneMasked,
        devOtpCode: data.devOtpCode,
      };
    },
    []
  );

  const registerWithPhone = useCallback(
    async (params: { phone: string; code: string; password: string; displayName?: string }) => {
      setAuthError(null);
      const res = await fetch('/api/v1/auth/phone/register', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        token?: string;
        csrfToken?: string;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok) {
        const err = data.error?.message || 'Не удалось завершить регистрацию по телефону.';
        setAuthError(err);
        return { ok: false, error: err };
      }
      await hydrateFromServerMe(data.token || null, data.csrfToken || null);
      return { ok: true };
    },
    [hydrateFromServerMe]
  );

  const loginWithPhone = useCallback(
    async (params: { phone: string; password: string }) => {
      setAuthError(null);
      const res = await fetch('/api/v1/auth/phone/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        token?: string;
        csrfToken?: string;
        requires2FA?: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok) {
        const err = data.error?.message || 'Неверный номер телефона или пароль.';
        setAuthError(err);
        return { ok: false, error: err };
      }
      await hydrateFromServerMe(data.token || null, data.csrfToken || null);
      return { ok: true, requires2FA: data.requires2FA };
    },
    [hydrateFromServerMe]
  );

  // Account Linking Methods
  const sendLinkPhoneOtp = useCallback(
    async (phone: string) => {
      const res = await fetch('/api/v1/auth/link/phone/send-code', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(true),
        body: JSON.stringify({ phone }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        devOtpCode?: string;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok) {
        return { ok: false, error: data.error?.message || 'Не удалось отправить код на телефон.' };
      }
      return { ok: true, devOtpCode: data.devOtpCode };
    },
    [buildAuthHeaders]
  );

  const confirmLinkPhoneOtp = useCallback(
    async (params: { phone: string; code: string; currentPassword?: string }) => {
      const res = await fetch('/api/v1/auth/link/phone/verify', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(true),
        body: JSON.stringify(params),
      });
      const data = (await res.json()) as { ok?: boolean; error?: { message?: string } };
      if (!res.ok || !data.ok) {
        return { ok: false, error: data.error?.message || 'Не удалось привязать телефон.' };
      }
      await hydrateFromServerMe();
      return { ok: true };
    },
    [buildAuthHeaders, hydrateFromServerMe]
  );

  const sendLinkEmailToken = useCallback(
    async (params: { email: string; currentPassword: string }) => {
      const res = await fetch('/api/v1/auth/link/email/send-token', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(true),
        body: JSON.stringify(params),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        devLinkToken?: string;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok) {
        return { ok: false, error: data.error?.message || 'Не удалось отправить токен подтверждения email.' };
      }
      return { ok: true, devLinkToken: data.devLinkToken };
    },
    [buildAuthHeaders]
  );

  const confirmLinkEmailToken = useCallback(
    async (token: string) => {
      const res = await fetch('/api/v1/auth/link/email/verify', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(true),
        body: JSON.stringify({ token }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: { message?: string } };
      if (!res.ok || !data.ok) {
        return { ok: false, error: data.error?.message || 'Не удалось подтвердить привязку email.' };
      }
      await hydrateFromServerMe();
      return { ok: true };
    },
    [buildAuthHeaders, hydrateFromServerMe]
  );

  const linkOAuthProvider = useCallback(
    async (provider: 'google' | 'yandex') => {
      return executeOAuthFlow(provider, 'link');
    },
    [executeOAuthFlow]
  );

  const refreshSessionsAndSecurity = useCallback(async () => {
    await hydrateFromServerMe();
  }, [hydrateFromServerMe]);

  const revokeDeviceSession = useCallback(
    async (sessionId: string) => {
      const res = await fetch(`/api/v1/auth/sessions/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: buildAuthHeaders(false),
      });
      const data = (await res.json()) as { ok?: boolean; error?: { message?: string } };
      if (!res.ok || !data.ok) {
        return { ok: false, error: data.error?.message || 'Не удалось завершить сессию.' };
      }
      await fetchServerSessions();
      return { ok: true };
    },
    [buildAuthHeaders, fetchServerSessions]
  );

  const revokeAllSessions = useCallback(
    async (keepCurrent = false) => {
      const res = await fetch('/api/v1/auth/sessions/revoke-all', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(true),
        body: JSON.stringify({ keepCurrent }),
      });
      const data = (await res.json()) as { ok?: boolean; revokedCount?: number };
      if (!keepCurrent) {
        updateInMemoryTokens(null, null);
        setServerUser(null);
        setAdmin2faToken(null);
        setActiveSessions([]);
      } else {
        await fetchServerSessions();
      }
      return { ok: Boolean(data.ok), revokedCount: data.revokedCount };
    },
    [buildAuthHeaders, fetchServerSessions, updateInMemoryTokens]
  );

  const rotateSession = useCallback(async () => {
    const res = await fetch('/api/v1/auth/sessions/rotate', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(true),
    });
    const data = (await res.json()) as { ok?: boolean; token?: string; csrfToken?: string };
    if (res.ok && data.ok) {
      await hydrateFromServerMe(data.token || null, data.csrfToken || null);
      return { ok: true };
    }
    return { ok: false };
  }, [buildAuthHeaders, hydrateFromServerMe]);

  const updateServerProfile = useCallback(
    async (params: { displayName: string; city?: string; bio?: string }) => {
      const uid = serverUser?.uid || rawFirebaseUser?.uid;
      if (!uid) return { ok: false, error: 'Требуется авторизация.' };
      const res = await fetch(`/api/v1/users/${encodeURIComponent(uid)}/profile`, {
        method: 'PATCH',
        credentials: 'include',
        headers: buildAuthHeaders(true),
        body: JSON.stringify(params),
      });
      const data = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        return { ok: false, error: data.error?.message || 'Не удалось сохранить профиль.' };
      }
      await hydrateFromServerMe();
      return { ok: true };
    },
    [buildAuthHeaders, hydrateFromServerMe, rawFirebaseUser, serverUser]
  );

  const logout = useCallback(async () => {
    try {
      await fetch('/api/v1/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders(false),
      });
    } catch {
      // Ignore network error during logout
    }
    updateInMemoryTokens(null, null);
    setAdmin2faToken(null);
    setServerUser(null);
    setProfile(null);
    setRole('student');
    setLinkedIdentities([]);
    setActiveSessions([]);
    setLoginHistory([]);
    try {
      await signOut(auth);
    } catch {
      // Ignore Firebase signOut error
    }
  }, [buildAuthHeaders, updateInMemoryTokens]);

  const refreshProfile = useCallback(async () => {
    await hydrateFromServerMe();
  }, [hydrateFromServerMe]);

  const getIdToken = useCallback(async (): Promise<string | null> => {
    if (sessionTokenRef.current) {
      return sessionTokenRef.current;
    }
    if (rawFirebaseUser) {
      return rawFirebaseUser.getIdToken();
    }
    return null;
  }, [rawFirebaseUser]);

  const claimSuperAdminRole = useCallback(
    async (passcode: string): Promise<{ ok: boolean; error?: string }> => {
      const activeUser = serverUser || rawFirebaseUser;
      if (!activeUser) {
        return { ok: false, error: 'Выполните вход в аккаунт.' };
      }
      try {
        const res = await fetch('/api/auth/claim-superadmin', {
          method: 'POST',
          credentials: 'include',
          headers: buildAuthHeaders(true),
          body: JSON.stringify({ passcode }),
        });
        const data = (await res.json()) as {
          claimed?: boolean;
          rotatedToken?: string;
          csrfToken?: string;
          error?: { message?: string };
        };
        if (!res.ok) {
          return {
            ok: false,
            error: data?.error?.message || 'Не удалось активировать роль администратора.',
          };
        }
        if (data.rotatedToken) {
          updateInMemoryTokens(data.rotatedToken, data.csrfToken || csrfTokenRef.current);
        }
        if (rawFirebaseUser) {
          try {
            await setDoc(doc(db, 'admins', rawFirebaseUser.uid), {
              uid: rawFirebaseUser.uid,
              email: (rawFirebaseUser.email || '').toLowerCase(),
              role: 'superadmin',
              assignedBy: rawFirebaseUser.uid,
              createdAt: new Date().toISOString(),
            });
          } catch {
            // Server session role remains authoritative
          }
        }
        setRole('superadmin');
        setCanClaimBootstrapAdmin(false);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Ошибка сети' };
      }
    },
    [buildAuthHeaders, rawFirebaseUser, serverUser, updateInMemoryTokens]
  );

  const firebaseUser = serverUser || rawFirebaseUser;
  const permissions = useMemo(() => RBAC_PERMISSION_MATRIX[role], [role]);

  const value = useMemo<AuthContextValue>(
    () => ({
      firebaseUser,
      profile,
      role,
      permissions,
      loading,
      authError,
      clearAuthError,
      canClaimBootstrapAdmin,
      admin2faToken,
      setAdmin2faToken,
      csrfToken,
      linkedIdentities,
      activeSessions,
      loginHistory,
      signInWithGoogle,
      signInWithYandex,
      registerWithEmail,
      loginWithEmail,
      verifyEmailToken,
      resendEmailVerification,
      requestPasswordReset,
      confirmPasswordReset,
      sendPhoneOtp,
      registerWithPhone,
      loginWithPhone,
      sendLinkPhoneOtp,
      confirmLinkPhoneOtp,
      sendLinkEmailToken,
      confirmLinkEmailToken,
      linkOAuthProvider,
      refreshSessionsAndSecurity,
      revokeDeviceSession,
      revokeAllSessions,
      rotateSession,
      updateServerProfile,
      logout,
      refreshProfile,
      getIdToken,
      claimSuperAdminRole,
    }),
    [
      firebaseUser,
      profile,
      role,
      permissions,
      loading,
      authError,
      clearAuthError,
      canClaimBootstrapAdmin,
      admin2faToken,
      csrfToken,
      linkedIdentities,
      activeSessions,
      loginHistory,
      signInWithGoogle,
      signInWithYandex,
      registerWithEmail,
      loginWithEmail,
      verifyEmailToken,
      resendEmailVerification,
      requestPasswordReset,
      confirmPasswordReset,
      sendPhoneOtp,
      registerWithPhone,
      loginWithPhone,
      sendLinkPhoneOtp,
      confirmLinkPhoneOtp,
      sendLinkEmailToken,
      confirmLinkEmailToken,
      linkOAuthProvider,
      refreshSessionsAndSecurity,
      revokeDeviceSession,
      revokeAllSessions,
      rotateSession,
      updateServerProfile,
      logout,
      refreshProfile,
      getIdToken,
      claimSuperAdminRole,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

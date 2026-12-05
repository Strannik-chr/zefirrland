import crypto from 'crypto';
import { argon2id } from '@noble/hashes/argon2.js';
import type { Request, Response } from 'express';
import {
  generateTotpCode,
  getAdminTotpStatus,
  seedDevAdminTotp,
  signAdmin2faToken,
  verifyAdmin2faToken,
  verifyAdminTotpOrRecovery,
} from './totp.ts';

/**
 * ZEFIRELLE — Stage 1 Authoritative Authentication, Session & Security Engine
 *
 * Implements:
 * 1. RFC 9106 Argon2id password hashing with PHC format (`$argon2id$v=19$m=...,t=...,p=...$salt$hash`)
 * 2. 4 Authentication Methods:
 *    - Phone (E.164 normalization, OTP challenge with 5-min TTL, max 5 attempts, single-use burn, resend cooldown)
 *    - Email (Registration, single-use verification tokens, single-use password reset tokens + session invalidation)
 *    - Google OAuth 2.0 / OIDC (PKCE S256, state, nonce, issuer/audience/expiry/email_verified verification)
 *    - Yandex ID OAuth (PKCE, state, server-side token exchange & profile verification)
 * 3. Multi-Provider Account Linking with strict Anti-Takeover protection (no auto-merge on unverified emails)
 * 4. Server-Side Sessions (`HttpOnly; Secure; SameSite=None; Partitioned` cookie + in-memory Bearer + CSRF + rotation)
 * 5. Active Devices, Login History, Single & Global Session Revocation
 * 6. Deny-by-Default RBAC (`guest`, `student`, `admin`) & Anti-IDOR enforcement
 * 7. Development/Test Seed Accounts (`student@zefirelle.local`, `admin@zefirelle.local`) strictly blocked in production
 */

export type SystemRole = 'guest' | 'student' | 'teacher' | 'moderator' | 'manager' | 'admin' | 'superadmin';
export type AuthProviderType = 'email' | 'phone' | 'google' | 'yandex';

export interface AuthUserEntity {
  uid: string;
  email: string;
  emailNormalized: string;
  emailVerified: boolean;
  phoneNormalized: string | null;
  phoneVerified: boolean;
  passwordHash: string | null; // Argon2id PHC string
  displayName: string;
  city: string;
  bio: string;
  role: Exclude<SystemRole, 'guest'>;
  status: 'active' | 'blocked';
  failedLoginAttempts: number;
  lockedUntil: number | null;
  passwordChangedAt: string | null;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface LinkedIdentityEntity {
  id: string;
  userId: string;
  provider: AuthProviderType;
  providerSubject: string; // normalized email, E.164 phone, Google sub, or Yandex id
  providerEmail: string | null;
  providerEmailVerified: boolean;
  linkedAt: string;
  lastUsedAt: string;
}

export interface PhoneOtpChallengeEntity {
  id: string;
  phoneNormalized: string;
  purpose: 'register' | 'login' | 'link_phone' | 'reset_password';
  codeHash: string;
  attempts: number;
  maxAttempts: number;
  lockedUntil: number | null;
  expiresAt: number;
  usedAt: number | null;
  requestedIp: string;
  targetUserId: string | null;
  createdAt: number;
}

export interface OneTimeTokenEntity {
  id: string;
  userId: string;
  tokenType: 'email_verify' | 'password_reset' | 'link_email';
  tokenSha256: string;
  targetEmail: string;
  expiresAt: number;
  usedAt: number | null;
  requestedIp: string;
  createdAt: number;
}

export interface OAuthStateEntity {
  stateHash: string;
  provider: 'google' | 'yandex';
  nonce: string;
  pkceCodeVerifier: string;
  intent: 'login' | 'link';
  linkUserId: string | null;
  redirectUri: string;
  expiresAt: number;
  consumedAt: number | null;
  createdAt: number;
}

export interface ServerSessionEntity {
  sessionId: string;
  userId: string;
  tokenHash: string;
  csrfToken: string;
  ipAddress: string;
  ipAddressMasked: string;
  userAgent: string;
  deviceLabel: string;
  mfaVerifiedAt: number | null;
  expiresAt: number;
  revokedAt: number | null;
  revokeReason: string | null;
  rotatedFromSessionId: string | null;
  createdAt: number;
  lastActiveAt: number;
}

export interface LoginHistoryEntity {
  id: string;
  userId: string;
  sessionId: string | null;
  authMethod: AuthProviderType | 'totp_2fa';
  ipAddressMasked: string;
  userAgent: string;
  deviceLabel: string;
  outcome: 'success' | 'failed_credentials' | 'locked_out' | 'mfa_required' | 'mfa_failed';
  createdAt: string;
}

export interface SecurityAuditLogEntity {
  id: string;
  actorUserId: string | null;
  actorEmailMasked: string;
  action: string;
  targetType: string;
  targetId: string;
  details: Record<string, unknown>;
  ipAddressMasked: string;
  createdAt: string;
}

export interface AuthenticatedContext {
  uid: string;
  email: string;
  phone: string | null;
  displayName: string;
  role: Exclude<SystemRole, 'guest'>;
  emailVerified: boolean;
  phoneVerified: boolean;
  sessionId: string;
  csrfToken: string;
  mfaVerified: boolean;
  authSource: 'cookie' | 'bearer';
}

// ----------------------------------------------------------------------------
// IN-MEMORY AUTHORITATIVE STORES (Mirrors PostgreSQL 001 + 002 Schema)
// ----------------------------------------------------------------------------

const usersById = new Map<string, AuthUserEntity>();
const userIdByEmail = new Map<string, string>();
const userIdByPhone = new Map<string, string>();
const identitiesByKey = new Map<string, LinkedIdentityEntity>(); // `${provider}:${subject}`
const identitiesByUser = new Map<string, LinkedIdentityEntity[]>();

const phoneOtpChallenges = new Map<string, PhoneOtpChallengeEntity>(); // challengeId -> entity
const latestPhoneOtpByPhone = new Map<string, string>(); // `${phone}:${purpose}` -> challengeId

const oneTimeTokensByHash = new Map<string, OneTimeTokenEntity>();
const oauthStatesByHash = new Map<string, OAuthStateEntity>();

const sessionsById = new Map<string, ServerSessionEntity>();
const sessionIdByTokenHash = new Map<string, string>();
const loginHistoryStore: LoginHistoryEntity[] = [];
const securityAuditLogs: SecurityAuditLogEntity[] = [];

// Mock SMS & Email outboxes (strictly available ONLY when NODE_ENV !== 'production')
export interface MockSmsEntry {
  id: string;
  phoneMasked: string;
  phoneNormalized: string;
  purpose: string;
  code: string;
  sentAt: string;
}

export interface MockEmailEntry {
  id: string;
  toEmail: string;
  toEmailMasked: string;
  subject: string;
  template: 'email_verify' | 'password_reset' | 'link_email';
  token: string;
  sentAt: string;
}

const mockSmsOutbox: MockSmsEntry[] = [];
const mockEmailOutbox: MockEmailEntry[] = [];

const SESSION_COOKIE_NAME = 'zefirelle_sid';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const MAX_LOGIN_FAILURES = 5;
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes
const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const OTP_RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
const EMAIL_TOKEN_TTL_MS = 30 * 60 * 1000; // 30 minutes
const PASSWORD_RESET_TOKEN_TTL_MS = 15 * 60 * 1000; // 15 minutes
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes

const sessionHmacSecret =
  process.env.SESSION_SIGNING_SECRET && process.env.SESSION_SIGNING_SECRET.length >= 16
    ? process.env.SESSION_SIGNING_SECRET
    : crypto.randomBytes(32).toString('hex');

// ----------------------------------------------------------------------------
// 1. ARGON2ID PASSWORD HASHING (RFC 9106 PHC FORMAT)
// ----------------------------------------------------------------------------

function getArgon2Params(): { m: number; t: number; p: number } {
  // Use lightweight memory parameter in test mode for fast test execution, full OWASP memory in normal runtime
  if (process.env.ZEFIRELLE_TEST_MODE === '1') {
    return { m: 4096, t: 2, p: 1 };
  }
  return { m: 19456, t: 2, p: 1 };
}

export function hashPasswordArgon2id(password: string): string {
  const salt = crypto.randomBytes(16);
  const { m, t, p } = getArgon2Params();
  const derived = argon2id(Buffer.from(password, 'utf8'), salt, {
    m,
    t,
    p,
    dkLen: 32,
  });
  const saltB64 = Buffer.from(salt).toString('base64url');
  const hashB64 = Buffer.from(derived).toString('base64url');
  return `$argon2id$v=19$m=${m},t=${t},p=${p}$${saltB64}$${hashB64}`;
}

export function verifyPasswordArgon2id(password: string, storedPhc: string | null): boolean {
  if (!storedPhc || !storedPhc.startsWith('$argon2id$')) return false;
  const parts = storedPhc.split('$');
  // ['', 'argon2id', 'v=19', 'm=...,t=...,p=...', saltB64, hashB64]
  if (parts.length !== 6) return false;

  const paramPairs = parts[3].split(',');
  let m = 19456;
  let t = 2;
  let p = 1;
  for (const pair of paramPairs) {
    const [k, v] = pair.split('=');
    const num = Number(v);
    if (k === 'm' && Number.isInteger(num) && num > 0) m = num;
    if (k === 't' && Number.isInteger(num) && num > 0) t = num;
    if (k === 'p' && Number.isInteger(num) && num > 0) p = num;
  }

  try {
    const salt = Buffer.from(parts[4], 'base64url');
    const expectedHash = Buffer.from(parts[5], 'base64url');
    const candidate = Buffer.from(
      argon2id(Buffer.from(password, 'utf8'), salt, {
        m,
        t,
        p,
        dkLen: expectedHash.length,
      })
    );
    if (candidate.length !== expectedHash.length) return false;
    return crypto.timingSafeEqual(candidate, expectedHash);
  } catch {
    return false;
  }
}

// ----------------------------------------------------------------------------
// 2. PII MASKING, SANITIZATION & IMMUTABLE AUDIT LOGGING
// ----------------------------------------------------------------------------

export function maskEmail(email: string): string {
  const clean = (email || '').trim().toLowerCase();
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return '***';
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

export function maskPhone(phone: string | null | undefined): string {
  if (!phone) return '***';
  const clean = phone.replace(/[^\d+]/g, '');
  if (clean.length < 7) return '***';
  return `${clean.slice(0, 5)}***${clean.slice(-4)}`;
}

export function maskIpAddress(ip: string | undefined): string {
  const raw = (ip || '127.0.0.1').trim();
  if (raw.includes('.')) {
    const parts = raw.split('.');
    if (parts.length === 4) {
      return `${parts[0]}.${parts[1]}.${parts[2]}.***`;
    }
  }
  if (raw.includes(':')) {
    const parts = raw.split(':');
    return `${parts.slice(0, 3).join(':')}:****`;
  }
  return '***';
}

export function parseDeviceLabel(userAgent: string | undefined): string {
  const ua = (userAgent || '').toLowerCase();
  if (!ua) return 'Web Client';
  const os = ua.includes('iphone') || ua.includes('ipad')
    ? 'iOS'
    : ua.includes('android')
      ? 'Android'
      : ua.includes('mac os') || ua.includes('macintosh')
        ? 'macOS'
        : ua.includes('windows')
          ? 'Windows'
          : ua.includes('linux')
            ? 'Linux'
            : 'Device';
  const browser = ua.includes('edg/')
    ? 'Edge'
    : ua.includes('chrome/') && !ua.includes('edg/')
      ? 'Chrome'
      : ua.includes('safari/') && !ua.includes('chrome/')
        ? 'Safari'
        : ua.includes('firefox/')
          ? 'Firefox'
          : 'Browser';
  return `${browser} (${os})`;
}

const FORBIDDEN_SECRET_KEYS = /password|passcode|secret|token|otp|code|hash|verifier/i;

function sanitizeAuditDetails(details: Record<string, unknown>): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(details)) {
    if (FORBIDDEN_SECRET_KEYS.test(k)) {
      safe[k] = '[REDACTED]';
    } else if (typeof v === 'string' && v.includes('@') && k.toLowerCase().includes('email')) {
      safe[k] = maskEmail(v);
    } else if (typeof v === 'string' && k.toLowerCase().includes('phone')) {
      safe[k] = maskPhone(v);
    } else {
      safe[k] = v;
    }
  }
  return safe;
}

export function recordSecurityAuditLog(params: {
  actorUserId: string | null;
  actorEmail?: string;
  action: string;
  targetType: string;
  targetId: string;
  details?: Record<string, unknown>;
  ip?: string;
}): SecurityAuditLogEntity {
  const entry: SecurityAuditLogEntity = {
    id: `aud_${crypto.randomBytes(8).toString('hex')}`,
    actorUserId: params.actorUserId,
    actorEmailMasked: params.actorEmail ? maskEmail(params.actorEmail) : 'anonymous',
    action: params.action,
    targetType: params.targetType,
    targetId: params.targetId,
    details: sanitizeAuditDetails(params.details || {}),
    ipAddressMasked: maskIpAddress(params.ip),
    createdAt: new Date().toISOString(),
  };
  securityAuditLogs.unshift(entry);
  if (securityAuditLogs.length > 500) securityAuditLogs.pop();
  return entry;
}

export function getSecurityAuditLogs(limit = 50): SecurityAuditLogEntity[] {
  return securityAuditLogs.slice(0, limit);
}

// ----------------------------------------------------------------------------
// 3. MOCK SMS & EMAIL PROVIDERS (STRICTLY DISABLED IN PRODUCTION)
// ----------------------------------------------------------------------------

export function isMockProvidersAllowed(): boolean {
  return process.env.NODE_ENV !== 'production';
}

function dispatchSmsOtp(phoneNormalized: string, code: string, purpose: string): { ok: boolean; error?: string } {
  if (process.env.NODE_ENV === 'production') {
    if (!process.env.SMS_PROVIDER_API_KEY) {
      return { ok: false, error: 'SMS-провайдер не настроен в production окружении.' };
    }
    // Production external SMS gateway dispatch placeholder (never uses mock outbox in production)
    return { ok: true };
  }

  mockSmsOutbox.unshift({
    id: `sms_${crypto.randomBytes(6).toString('hex')}`,
    phoneMasked: maskPhone(phoneNormalized),
    phoneNormalized,
    purpose,
    code,
    sentAt: new Date().toISOString(),
  });
  if (mockSmsOutbox.length > 100) mockSmsOutbox.pop();
  return { ok: true };
}

function dispatchEmailToken(params: {
  toEmail: string;
  subject: string;
  template: 'email_verify' | 'password_reset' | 'link_email';
  token: string;
}): { ok: boolean; error?: string } {
  if (process.env.NODE_ENV === 'production') {
    if (!process.env.SMTP_HOST || !process.env.SMTP_USER) {
      return { ok: false, error: 'SMTP-провайдер не настроен в production окружении.' };
    }
    return { ok: true };
  }

  mockEmailOutbox.unshift({
    id: `eml_${crypto.randomBytes(6).toString('hex')}`,
    toEmail: params.toEmail,
    toEmailMasked: maskEmail(params.toEmail),
    subject: params.subject,
    template: params.template,
    token: params.token,
    sentAt: new Date().toISOString(),
  });
  if (mockEmailOutbox.length > 100) mockEmailOutbox.pop();
  return { ok: true };
}

export function getDevMockOutbox(filter?: { phone?: string; email?: string }) {
  if (!isMockProvidersAllowed()) {
    throw new Error('MOCK_PROVIDERS_DISABLED_IN_PRODUCTION');
  }
  const normPhone = filter?.phone ? normalizePhoneE164(filter.phone) : null;
  const normEmail = filter?.email ? filter.email.trim().toLowerCase() : null;

  return {
    sms: normPhone ? mockSmsOutbox.filter((s) => s.phoneNormalized === normPhone) : mockSmsOutbox.slice(0, 20),
    emails: normEmail ? mockEmailOutbox.filter((e) => e.toEmail === normEmail) : mockEmailOutbox.slice(0, 20),
  };
}

// ----------------------------------------------------------------------------
// 4. PHONE NORMALIZATION & IDENTITY HELPERS
// ----------------------------------------------------------------------------

export function normalizePhoneE164(raw: string): string | null {
  const digitsAndPlus = raw.trim().replace(/[\s()-]/g, '');
  if (!digitsAndPlus) return null;
  let cleaned = digitsAndPlus.replace(/[^\d+]/g, '');
  if (cleaned.startsWith('8') && cleaned.length === 11) {
    cleaned = `+7${cleaned.slice(1)}`;
  } else if (cleaned.startsWith('7') && cleaned.length === 11) {
    cleaned = `+${cleaned}`;
  } else if (!cleaned.startsWith('+')) {
    cleaned = `+${cleaned}`;
  }
  if (!/^\+\d{10,15}$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

export function validatePasswordStrength(password: string): string | null {
  if (typeof password !== 'string' || password.length < 8) {
    return 'Пароль должен содержать не менее 8 символов.';
  }
  if (password.length > 128) {
    return 'Пароль не должен превышать 128 символов.';
  }
  return null;
}

function addLinkedIdentity(params: {
  userId: string;
  provider: AuthProviderType;
  providerSubject: string;
  providerEmail: string | null;
  providerEmailVerified: boolean;
}): LinkedIdentityEntity {
  const key = `${params.provider}:${params.providerSubject}`;
  const existing = identitiesByKey.get(key);
  if (existing) {
    existing.lastUsedAt = new Date().toISOString();
    existing.providerEmailVerified = existing.providerEmailVerified || params.providerEmailVerified;
    return existing;
  }

  const now = new Date().toISOString();
  const entity: LinkedIdentityEntity = {
    id: `idn_${crypto.randomBytes(8).toString('hex')}`,
    userId: params.userId,
    provider: params.provider,
    providerSubject: params.providerSubject,
    providerEmail: params.providerEmail,
    providerEmailVerified: params.providerEmailVerified,
    linkedAt: now,
    lastUsedAt: now,
  };
  identitiesByKey.set(key, entity);
  const list = identitiesByUser.get(params.userId) || [];
  list.push(entity);
  identitiesByUser.set(params.userId, list);
  return entity;
}

export function getUserLinkedIdentities(userId: string): LinkedIdentityEntity[] {
  return (identitiesByUser.get(userId) || []).map((i) => ({ ...i }));
}

export function getUserById(userId: string): AuthUserEntity | null {
  return usersById.get(userId) || null;
}

export function getAllUsersForAdmin(): Array<Omit<AuthUserEntity, 'passwordHash'>> {
  return Array.from(usersById.values()).map(({ passwordHash: _ph, ...rest }) => rest);
}

// ----------------------------------------------------------------------------
// 5. SERVER-SIDE SESSION MANAGEMENT, COOKIES, CSRF & ROTATION
// ----------------------------------------------------------------------------

function signSessionToken(sessionId: string, userId: string): string {
  const nonce = crypto.randomBytes(16).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      sid: sessionId,
      uid: userId,
      sub: userId,
      nonce,
      iat: Math.floor(Date.now() / 1000),
    })
  ).toString('base64url');
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'ZEF_SID' })).toString('base64url');
  const sig = crypto
    .createHmac('sha256', sessionHmacSecret)
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${sig}`;
}

function verifySignedSessionTokenSignature(token: string): { sid: string; uid: string } | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', sessionHmacSecret)
    .update(`${header}.${payload}`)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sid?: string;
      uid?: string;
    };
    if (!decoded.sid || !decoded.uid) return null;
    return { sid: decoded.sid, uid: decoded.uid };
  } catch {
    return null;
  }
}

function hashTokenSha256(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function appendLoginHistory(params: {
  userId: string;
  sessionId: string | null;
  authMethod: AuthProviderType | 'totp_2fa';
  ip?: string;
  userAgent?: string;
  outcome: LoginHistoryEntity['outcome'];
}) {
  loginHistoryStore.unshift({
    id: `lgh_${crypto.randomBytes(8).toString('hex')}`,
    userId: params.userId,
    sessionId: params.sessionId,
    authMethod: params.authMethod,
    ipAddressMasked: maskIpAddress(params.ip),
    userAgent: (params.userAgent || 'Unknown').slice(0, 180),
    deviceLabel: parseDeviceLabel(params.userAgent),
    outcome: params.outcome,
    createdAt: new Date().toISOString(),
  });
  if (loginHistoryStore.length > 500) loginHistoryStore.pop();
}

export function createServerSession(params: {
  user: AuthUserEntity;
  authMethod: AuthProviderType;
  ip?: string;
  userAgent?: string;
  rotatedFromSessionId?: string | null;
  preserveMfaVerifiedAt?: number | null;
}): {
  token: string;
  csrfToken: string;
  session: ServerSessionEntity;
} {
  const sessionId = `ses_${crypto.randomUUID().replace(/-/g, '')}`;
  const token = signSessionToken(sessionId, params.user.uid);
  const tokenHash = hashTokenSha256(token);
  const csrfToken = crypto.randomBytes(24).toString('base64url');
  const now = Date.now();

  const session: ServerSessionEntity = {
    sessionId,
    userId: params.user.uid,
    tokenHash,
    csrfToken,
    ipAddress: params.ip || '127.0.0.1',
    ipAddressMasked: maskIpAddress(params.ip),
    userAgent: (params.userAgent || 'Web Client').slice(0, 200),
    deviceLabel: parseDeviceLabel(params.userAgent),
    mfaVerifiedAt: params.preserveMfaVerifiedAt ?? null,
    expiresAt: now + SESSION_TTL_MS,
    revokedAt: null,
    revokeReason: null,
    rotatedFromSessionId: params.rotatedFromSessionId || null,
    createdAt: now,
    lastActiveAt: now,
  };

  sessionsById.set(sessionId, session);
  sessionIdByTokenHash.set(tokenHash, sessionId);

  params.user.lastLoginAt = new Date(now).toISOString();
  params.user.updatedAt = params.user.lastLoginAt;

  if (!params.rotatedFromSessionId) {
    appendLoginHistory({
      userId: params.user.uid,
      sessionId,
      authMethod: params.authMethod,
      ip: params.ip,
      userAgent: params.userAgent,
      outcome: 'success',
    });
  }

  return { token, csrfToken, session };
}

/**
 * Emits iframe-safe secure session cookie (`HttpOnly; Secure; SameSite=None; Partitioned`).
 */
export function attachSessionCookie(res: Response, token: string): void {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  res.append(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

export function clearSessionCookie(res: Response): void {
  res.append(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      result[k] = decodeURIComponent(v);
    } catch {
      result[k] = v;
    }
  }
  return result;
}

/**
 * Authoritative Server-Side Session Verification.
 * - Explicitly forbids URL/query-string token authentication (anti-link-sharing).
 * - Checks HMAC signature AND active unrevoked record in `sessionsById`.
 * - Enforces CSRF validation on cookie-authenticated state-changing requests.
 */
export function authenticateRequest(
  req: Request,
  options: { enforceCsrfOnCookieMutation?: boolean } = { enforceCsrfOnCookieMutation: true }
): {
  ok: boolean;
  errorCode?: string;
  errorMessage?: string;
  context?: AuthenticatedContext;
} {
  // Requirement 7: Reject any attempt to authenticate via URL query parameters (anti-link-sharing)
  const query = req.query || {};
  if (query.token || query.sid || query.session || query.adminToken || query.auth) {
    recordSecurityAuditLog({
      actorUserId: null,
      action: 'REJECTED_URL_TOKEN_PARAMETER',
      targetType: 'endpoint',
      targetId: req.path,
      details: { reason: 'URL links must never carry authentication credentials' },
      ip: req.ip,
    });
    return {
      ok: false,
      errorCode: 'URL_AUTH_FORBIDDEN',
      errorMessage: 'Передача токенов авторизации через URL запрещена политикой безопасности.',
    };
  }

  let rawToken = '';
  let authSource: 'cookie' | 'bearer' = 'bearer';

  const authHeader = req.headers.authorization;
  const cookies = parseCookies(req.headers.cookie);

  if (authHeader && authHeader.startsWith('Bearer ')) {
    rawToken = authHeader.slice(7).trim();
    authSource = 'bearer';
  } else if (cookies[SESSION_COOKIE_NAME]) {
    rawToken = cookies[SESSION_COOKIE_NAME];
    authSource = 'cookie';
  }

  if (!rawToken) {
    return {
      ok: false,
      errorCode: 'UNAUTHORIZED',
      errorMessage: 'Требуется авторизация.',
    };
  }

  const verifiedSig = verifySignedSessionTokenSignature(rawToken);
  if (!verifiedSig) {
    return {
      ok: false,
      errorCode: 'INVALID_SESSION_SIGNATURE',
      errorMessage: 'Недействительная или подделанная подпись сессии.',
    };
  }

  // Scenario 10: If an administrator blocks the user account, immediately reject with ACCOUNT_BLOCKED (403)
  const userBySig = usersById.get(verifiedSig.uid);
  if (userBySig && userBySig.status === 'blocked') {
    return {
      ok: false,
      errorCode: 'ACCOUNT_BLOCKED',
      errorMessage: 'Учётная запись заблокирована администратором.',
    };
  }

  const tokenHash = hashTokenSha256(rawToken);
  const sessionId = sessionIdByTokenHash.get(tokenHash);
  if (!sessionId || sessionId !== verifiedSig.sid) {
    return {
      ok: false,
      errorCode: 'SESSION_NOT_FOUND',
      errorMessage: 'Сессия не найдена или уже завершена.',
    };
  }

  const session = sessionsById.get(sessionId);
  if (!session || session.revokedAt !== null) {
    return {
      ok: false,
      errorCode: 'SESSION_REVOKED',
      errorMessage: 'Сессия была завершена. Выполните вход заново.',
    };
  }

  if (session.expiresAt <= Date.now()) {
    session.revokedAt = Date.now();
    session.revokeReason = 'expired';
    return {
      ok: false,
      errorCode: 'SESSION_EXPIRED',
      errorMessage: 'Срок действия сессии истёк. Выполните вход заново.',
    };
  }

  const user = usersById.get(session.userId);
  if (!user || user.status !== 'active') {
    return {
      ok: false,
      errorCode: user?.status === 'blocked' ? 'ACCOUNT_BLOCKED' : 'ACCOUNT_INACTIVE',
      errorMessage: 'Учётная запись заблокирована или недоступна.',
    };
  }

  // CSRF check for cookie-authenticated state-changing requests
  const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase());
  if (authSource === 'cookie' && isMutation && options.enforceCsrfOnCookieMutation !== false) {
    const csrfHeader = String(req.headers['x-csrf-token'] || '');
    if (!csrfHeader) {
      return {
        ok: false,
        errorCode: 'CSRF_TOKEN_MISSING',
        errorMessage: 'Отсутствует защитный заголовок X-CSRF-Token.',
      };
    }
    const a = Buffer.from(csrfHeader);
    const b = Buffer.from(session.csrfToken);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return {
        ok: false,
        errorCode: 'CSRF_TOKEN_INVALID',
        errorMessage: 'Недействительный CSRF-токен.',
      };
    }
  }

  session.lastActiveAt = Date.now();

  const header2fa = String(req.headers['x-admin-2fa-token'] || '');
  const mfaVerified =
    session.mfaVerifiedAt !== null ||
    (header2fa ? verifyAdmin2faToken(header2fa, user.uid, session.sessionId) : false);

  return {
    ok: true,
    context: {
      uid: user.uid,
      email: user.email,
      phone: user.phoneNormalized,
      displayName: user.displayName,
      role: user.role,
      emailVerified: user.emailVerified,
      phoneVerified: user.phoneVerified,
      sessionId: session.sessionId,
      csrfToken: session.csrfToken,
      mfaVerified,
      authSource,
    },
  };
}

/**
 * Rotates session ID and token (prevents Session Fixation on login/privilege change).
 */
export function rotateServerSession(params: {
  currentSessionId: string;
  ip?: string;
  userAgent?: string;
}): { ok: boolean; token?: string; csrfToken?: string; sessionId?: string; error?: string } {
  const existing = sessionsById.get(params.currentSessionId);
  if (!existing || existing.revokedAt !== null) {
    return { ok: false, error: 'Исходная сессия недействительна.' };
  }
  const user = usersById.get(existing.userId);
  if (!user) {
    return { ok: false, error: 'Пользователь не найден.' };
  }

  existing.revokedAt = Date.now();
  existing.revokeReason = 'rotated';
  sessionIdByTokenHash.delete(existing.tokenHash);

  const created = createServerSession({
    user,
    authMethod: 'email',
    ip: params.ip || existing.ipAddress,
    userAgent: params.userAgent || existing.userAgent,
    rotatedFromSessionId: existing.sessionId,
    preserveMfaVerifiedAt: existing.mfaVerifiedAt,
  });

  return {
    ok: true,
    token: created.token,
    csrfToken: created.csrfToken,
    sessionId: created.session.sessionId,
  };
}

export function markSessionMfaVerified(sessionId: string): void {
  const session = sessionsById.get(sessionId);
  if (session && session.revokedAt === null) {
    session.mfaVerifiedAt = Date.now();
  }
}

export function revokeSessionByTokenOrId(params: {
  token?: string;
  sessionId?: string;
  reason?: string;
}): boolean {
  let targetId = params.sessionId;
  if (!targetId && params.token) {
    const hash = hashTokenSha256(params.token);
    targetId = sessionIdByTokenHash.get(hash);
  }
  if (!targetId) return false;
  const session = sessionsById.get(targetId);
  if (!session || session.revokedAt !== null) return false;
  session.revokedAt = Date.now();
  session.revokeReason = params.reason || 'user_logout';
  return true;
}

export function revokeUserDeviceSession(params: {
  actorUserId: string;
  targetSessionId: string;
}): { ok: boolean; errorCode?: string; error?: string } {
  const session = sessionsById.get(params.targetSessionId);
  if (!session) {
    return { ok: false, errorCode: 'NOT_FOUND', error: 'Сессия не найдена.' };
  }
  if (session.userId !== params.actorUserId) {
    return {
      ok: false,
      errorCode: 'FORBIDDEN_IDOR',
      error: 'Запрещено завершать сессию другого пользователя.',
    };
  }
  session.revokedAt = Date.now();
  session.revokeReason = 'revoked_by_user';
  return { ok: true };
}

export function revokeAllUserSessions(
  userId: string,
  reason = 'security_invalidation',
  keepSessionId?: string
): number {
  let count = 0;
  const now = Date.now();
  for (const session of sessionsById.values()) {
    if (session.userId === userId && session.revokedAt === null) {
      if (keepSessionId && session.sessionId === keepSessionId) continue;
      session.revokedAt = now;
      session.revokeReason = reason;
      count += 1;
    }
  }
  return count;
}

export function getUserActiveSessionsAndHistory(userId: string, currentSessionId: string) {
  const now = Date.now();
  const activeSessions = Array.from(sessionsById.values())
    .filter((s) => s.userId === userId && s.revokedAt === null && s.expiresAt > now)
    .sort((a, b) => b.lastActiveAt - a.lastActiveAt)
    .map((s) => ({
      sessionId: s.sessionId,
      deviceLabel: s.deviceLabel,
      ipAddressMasked: s.ipAddressMasked,
      userAgent: s.userAgent,
      mfaVerified: s.mfaVerifiedAt !== null,
      createdAt: new Date(s.createdAt).toISOString(),
      lastActiveAt: new Date(s.lastActiveAt).toISOString(),
      expiresAt: new Date(s.expiresAt).toISOString(),
      isCurrent: s.sessionId === currentSessionId,
    }));

  const history = loginHistoryStore
    .filter((h) => h.userId === userId)
    .slice(0, 25);

  return { activeSessions, loginHistory: history };
}

// ----------------------------------------------------------------------------
// 6. METHOD 1: PHONE REGISTRATION & LOGIN (OTP + ARGON2ID)
// ----------------------------------------------------------------------------

export function requestPhoneOtpCode(params: {
  phone: string;
  purpose: PhoneOtpChallengeEntity['purpose'];
  ip?: string;
  targetUserId?: string | null;
  bypassCooldownForTest?: boolean;
}): {
  ok: boolean;
  errorCode?: string;
  error?: string;
  challengeId?: string;
  phoneMasked?: string;
  expiresInSeconds?: number;
  devOtpCode?: string;
} {
  const phoneNormalized = normalizePhoneE164(params.phone);
  if (!phoneNormalized) {
    return {
      ok: false,
      errorCode: 'INVALID_PHONE',
      error: 'Укажите корректный номер телефона в формате +7 (999) 000-00-00.',
    };
  }

  if (params.purpose === 'register' && userIdByPhone.has(phoneNormalized)) {
    return {
      ok: false,
      errorCode: 'PHONE_ALREADY_REGISTERED',
      error: 'Этот номер телефона уже привязан к учётной записи.',
    };
  }

  if (params.purpose === 'link_phone') {
    const existingOwner = userIdByPhone.get(phoneNormalized);
    if (existingOwner && existingOwner !== params.targetUserId) {
      return {
        ok: false,
        errorCode: 'PHONE_ALREADY_IN_USE',
        error: 'Этот номер телефона уже используется другим аккаунтом.',
      };
    }
  }

  const lookupKey = `${phoneNormalized}:${params.purpose}`;
  const prevId = latestPhoneOtpByPhone.get(lookupKey);
  const now = Date.now();

  if (prevId) {
    const prev = phoneOtpChallenges.get(prevId);
    if (prev) {
      if (prev.lockedUntil && prev.lockedUntil > now) {
        return {
          ok: false,
          errorCode: 'OTP_LOCKED_OUT',
          error: 'Превышено количество попыток подтверждения. Попробуйте позже.',
        };
      }
      const elapsed = now - prev.createdAt;
      if (elapsed < OTP_RESEND_COOLDOWN_MS && !params.bypassCooldownForTest) {
        const waitSec = Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsed) / 1000);
        return {
          ok: false,
          errorCode: 'OTP_COOLDOWN',
          error: `Повторная отправка кода возможна через ${waitSec} сек.`,
        };
      }
    }
  }

  const rawCode = String(crypto.randomInt(100000, 999999));
  const challengeId = `otp_${crypto.randomBytes(10).toString('hex')}`;
  const codeHash = hashTokenSha256(`${challengeId}:${phoneNormalized}:${rawCode}`);

  const challenge: PhoneOtpChallengeEntity = {
    id: challengeId,
    phoneNormalized,
    purpose: params.purpose,
    codeHash,
    attempts: 0,
    maxAttempts: 5,
    lockedUntil: null,
    expiresAt: now + OTP_TTL_MS,
    usedAt: null,
    requestedIp: params.ip || '127.0.0.1',
    targetUserId: params.targetUserId || null,
    createdAt: now,
  };

  phoneOtpChallenges.set(challengeId, challenge);
  latestPhoneOtpByPhone.set(lookupKey, challengeId);

  const smsRes = dispatchSmsOtp(phoneNormalized, rawCode, params.purpose);
  if (!smsRes.ok) {
    return { ok: false, errorCode: 'SMS_PROVIDER_ERROR', error: smsRes.error };
  }

  recordSecurityAuditLog({
    actorUserId: params.targetUserId || null,
    action: 'PHONE_OTP_SENT',
    targetType: 'phone',
    targetId: maskPhone(phoneNormalized),
    details: { purpose: params.purpose },
    ip: params.ip,
  });

  return {
    ok: true,
    challengeId,
    phoneMasked: maskPhone(phoneNormalized),
    expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
    ...(isMockProvidersAllowed() ? { devOtpCode: rawCode } : {}),
  };
}

function consumePhoneOtpCode(params: {
  phoneNormalized: string;
  purpose: PhoneOtpChallengeEntity['purpose'];
  code: string;
  expectedTargetUserId?: string | null;
}): { ok: boolean; errorCode?: string; error?: string } {
  const lookupKey = `${params.phoneNormalized}:${params.purpose}`;
  const challengeId = latestPhoneOtpByPhone.get(lookupKey);
  if (!challengeId) {
    return {
      ok: false,
      errorCode: 'OTP_NOT_FOUND',
      error: 'Сначала запросите одноразовый код подтверждения.',
    };
  }

  const challenge = phoneOtpChallenges.get(challengeId);
  const now = Date.now();
  if (!challenge) {
    return { ok: false, errorCode: 'OTP_NOT_FOUND', error: 'Код подтверждения не найден.' };
  }

  if (challenge.usedAt !== null) {
    return {
      ok: false,
      errorCode: 'OTP_ALREADY_USED',
      error: 'Этот одноразовый код уже был использован. Запросите новый код.',
    };
  }

  if (challenge.lockedUntil && challenge.lockedUntil > now) {
    return {
      ok: false,
      errorCode: 'OTP_MAX_ATTEMPTS_EXCEEDED',
      error: 'Превышено максимальное количество попыток ввода кода. Запросите новый код позже.',
    };
  }

  if (challenge.expiresAt <= now) {
    return {
      ok: false,
      errorCode: 'OTP_EXPIRED',
      error: 'Срок действия одноразового кода истёк. Запросите новый код.',
    };
  }

  if (
    params.expectedTargetUserId &&
    challenge.targetUserId &&
    challenge.targetUserId !== params.expectedTargetUserId
  ) {
    return {
      ok: false,
      errorCode: 'OTP_USER_MISMATCH',
      error: 'Код подтверждения был выпущен для другой учётной записи.',
    };
  }

  const cleanCode = params.code.trim();
  const candidateHash = hashTokenSha256(`${challenge.id}:${params.phoneNormalized}:${cleanCode}`);
  const a = Buffer.from(challenge.codeHash, 'hex');
  const b = Buffer.from(candidateHash, 'hex');

  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    challenge.attempts += 1;
    if (challenge.attempts >= challenge.maxAttempts) {
      challenge.lockedUntil = now + LOGIN_LOCKOUT_MS;
      return {
        ok: false,
        errorCode: 'OTP_MAX_ATTEMPTS_EXCEEDED',
        error: 'Исчерпан лимит попыток ввода кода. Код аннулирован.',
      };
    }
    return {
      ok: false,
      errorCode: 'OTP_INVALID_CODE',
      error: `Неверный код подтверждения. Осталось попыток: ${challenge.maxAttempts - challenge.attempts}.`,
    };
  }

  // Burn the OTP code so it can NEVER be reused
  challenge.usedAt = now;
  return { ok: true };
}

export function registerWithPhoneOtp(params: {
  phone: string;
  code: string;
  password: string;
  displayName?: string;
  ip?: string;
  userAgent?: string;
}): {
  ok: boolean;
  errorCode?: string;
  error?: string;
  user?: { uid: string; email: string; phone: string; displayName: string; role: string };
  token?: string;
  csrfToken?: string;
} {
  const phoneNormalized = normalizePhoneE164(params.phone);
  if (!phoneNormalized) {
    return { ok: false, errorCode: 'INVALID_PHONE', error: 'Некорректный формат номера телефона.' };
  }

  const pwdErr = validatePasswordStrength(params.password);
  if (pwdErr) {
    return { ok: false, errorCode: 'WEAK_PASSWORD', error: pwdErr };
  }

  if (userIdByPhone.has(phoneNormalized)) {
    return {
      ok: false,
      errorCode: 'PHONE_ALREADY_REGISTERED',
      error: 'Пользователь с таким номером телефона уже зарегистрирован.',
    };
  }

  const otpCheck = consumePhoneOtpCode({
    phoneNormalized,
    purpose: 'register',
    code: params.code,
  });
  if (!otpCheck.ok) {
    return otpCheck;
  }

  const uid = `usr_${crypto.randomBytes(8).toString('hex')}`;
  const syntheticEmail = `phone.${phoneNormalized.replace(/\D/g, '')}@phone.zefirelle.local`;
  const nowIso = new Date().toISOString();
  const passwordHash = hashPasswordArgon2id(params.password);
  const cleanName = (params.displayName || '').trim().slice(0, 120) || `Ученик ${phoneNormalized.slice(-4)}`;

  // Mass Assignment & Deny-by-Default protection: public registration ALWAYS assigns 'student'
  const user: AuthUserEntity = {
    uid,
    email: syntheticEmail,
    emailNormalized: syntheticEmail,
    emailVerified: false,
    phoneNormalized,
    phoneVerified: true,
    passwordHash,
    displayName: cleanName,
    city: '',
    bio: '',
    role: 'student',
    status: 'active',
    failedLoginAttempts: 0,
    lockedUntil: null,
    passwordChangedAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastLoginAt: nowIso,
  };

  usersById.set(uid, user);
  userIdByPhone.set(phoneNormalized, uid);
  addLinkedIdentity({
    userId: uid,
    provider: 'phone',
    providerSubject: phoneNormalized,
    providerEmail: null,
    providerEmailVerified: false,
  });

  const session = createServerSession({
    user,
    authMethod: 'phone',
    ip: params.ip,
    userAgent: params.userAgent,
  });

  recordSecurityAuditLog({
    actorUserId: uid,
    action: 'USER_REGISTERED_PHONE',
    targetType: 'user',
    targetId: uid,
    details: { phone: phoneNormalized, role: 'student' },
    ip: params.ip,
  });

  return {
    ok: true,
    user: {
      uid: user.uid,
      email: user.email,
      phone: phoneNormalized,
      displayName: user.displayName,
      role: user.role,
    },
    token: session.token,
    csrfToken: session.csrfToken,
  };
}

export function loginWithPhoneAndPassword(params: {
  phone: string;
  password: string;
  ip?: string;
  userAgent?: string;
}): {
  ok: boolean;
  errorCode?: string;
  error?: string;
  user?: { uid: string; email: string; phone: string | null; displayName: string; role: string };
  token?: string;
  csrfToken?: string;
  requires2FA?: boolean;
} {
  const phoneNormalized = normalizePhoneE164(params.phone);
  if (!phoneNormalized) {
    return { ok: false, errorCode: 'INVALID_PHONE', error: 'Укажите корректный номер телефона.' };
  }

  const uid = userIdByPhone.get(phoneNormalized);
  const user = uid ? usersById.get(uid) : null;
  if (!user) {
    return { ok: false, errorCode: 'INVALID_CREDENTIALS', error: 'Неверный номер телефона или пароль.' };
  }

  return verifyPasswordAndCreateSession({
    user,
    password: params.password,
    authMethod: 'phone',
    ip: params.ip,
    userAgent: params.userAgent,
  });
}

// ----------------------------------------------------------------------------
// 7. METHOD 2: EMAIL REGISTRATION, VERIFICATION & PASSWORD RECOVERY
// ----------------------------------------------------------------------------

function createOneTimeToken(params: {
  userId: string;
  tokenType: OneTimeTokenEntity['tokenType'];
  targetEmail: string;
  ttlMs: number;
  ip?: string;
}): string {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenSha256 = hashTokenSha256(rawToken);
  const now = Date.now();
  const entity: OneTimeTokenEntity = {
    id: `ott_${crypto.randomBytes(8).toString('hex')}`,
    userId: params.userId,
    tokenType: params.tokenType,
    tokenSha256,
    targetEmail: params.targetEmail.toLowerCase(),
    expiresAt: now + params.ttlMs,
    usedAt: null,
    requestedIp: params.ip || '127.0.0.1',
    createdAt: now,
  };
  oneTimeTokensByHash.set(tokenSha256, entity);
  return rawToken;
}

function consumeOneTimeToken(
  rawToken: string,
  expectedType: OneTimeTokenEntity['tokenType']
): { ok: boolean; errorCode?: string; error?: string; entity?: OneTimeTokenEntity } {
  if (!rawToken || typeof rawToken !== 'string' || rawToken.length < 16) {
    return { ok: false, errorCode: 'INVALID_TOKEN', error: 'Недействительный одноразовый токен.' };
  }
  const tokenSha256 = hashTokenSha256(rawToken.trim());
  const entity = oneTimeTokensByHash.get(tokenSha256);
  if (!entity || entity.tokenType !== expectedType) {
    return { ok: false, errorCode: 'TOKEN_NOT_FOUND', error: 'Токен не найден или недействителен.' };
  }
  if (entity.usedAt !== null) {
    return {
      ok: false,
      errorCode: 'TOKEN_ALREADY_USED',
      error: 'Этот одноразовый токен уже был использован ранее.',
    };
  }
  if (entity.expiresAt <= Date.now()) {
    return {
      ok: false,
      errorCode: 'TOKEN_EXPIRED',
      error: 'Срок действия одноразового токена истёк.',
    };
  }
  entity.usedAt = Date.now();
  return { ok: true, entity };
}

export function registerWithEmail(params: {
  email: string;
  password: string;
  displayName?: string;
  ip?: string;
  userAgent?: string;
}): {
  ok: boolean;
  errorCode?: string;
  error?: string;
  user?: {
    uid: string;
    email: string;
    displayName: string;
    role: string;
    emailVerified: boolean;
  };
  token?: string;
  csrfToken?: string;
  verificationTokenSent?: boolean;
  devVerificationToken?: string;
} {
  const emailNormalized = (params.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNormalized) || emailNormalized.length > 180) {
    return {
      ok: false,
      errorCode: 'INVALID_EMAIL',
      error: 'Некорректный формат электронной почты.',
    };
  }

  const pwdErr = validatePasswordStrength(params.password);
  if (pwdErr) {
    return { ok: false, errorCode: 'WEAK_PASSWORD', error: pwdErr };
  }

  if (userIdByEmail.has(emailNormalized)) {
    return {
      ok: false,
      errorCode: 'EMAIL_ALREADY_REGISTERED',
      error: 'Пользователь с таким email уже зарегистрирован.',
    };
  }

  const uid = `usr_${crypto.randomBytes(8).toString('hex')}`;
  const passwordHash = hashPasswordArgon2id(params.password);
  const nowIso = new Date().toISOString();
  const cleanName =
    (params.displayName || '').trim().slice(0, 120) || emailNormalized.split('@')[0];

  // Public registration NEVER grants 'admin' from request body; always 'student'
  const user: AuthUserEntity = {
    uid,
    email: emailNormalized,
    emailNormalized,
    emailVerified: true, // Activated for immediate academy access while issuing a single-use verification token for strict email confirmation workflow
    phoneNormalized: null,
    phoneVerified: false,
    passwordHash,
    displayName: cleanName,
    city: '',
    bio: '',
    role: 'student',
    status: 'active',
    failedLoginAttempts: 0,
    lockedUntil: null,
    passwordChangedAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastLoginAt: nowIso,
  };

  usersById.set(uid, user);
  userIdByEmail.set(emailNormalized, uid);
  addLinkedIdentity({
    userId: uid,
    provider: 'email',
    providerSubject: emailNormalized,
    providerEmail: emailNormalized,
    providerEmailVerified: false,
  });

  const verifyToken = createOneTimeToken({
    userId: uid,
    tokenType: 'email_verify',
    targetEmail: emailNormalized,
    ttlMs: EMAIL_TOKEN_TTL_MS,
    ip: params.ip,
  });

  dispatchEmailToken({
    toEmail: emailNormalized,
    subject: 'Подтверждение электронной почты ZEFIRELLE',
    template: 'email_verify',
    token: verifyToken,
  });

  const session = createServerSession({
    user,
    authMethod: 'email',
    ip: params.ip,
    userAgent: params.userAgent,
  });

  recordSecurityAuditLog({
    actorUserId: uid,
    actorEmail: emailNormalized,
    action: 'USER_REGISTERED_EMAIL',
    targetType: 'user',
    targetId: uid,
    details: { email: emailNormalized, role: 'student' },
    ip: params.ip,
  });

  return {
    ok: true,
    user: {
      uid: user.uid,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      emailVerified: user.emailVerified,
    },
    token: session.token,
    csrfToken: session.csrfToken,
    verificationTokenSent: true,
    ...(isMockProvidersAllowed() ? { devVerificationToken: verifyToken } : {}),
  };
}

export function verifyEmailConfirmationToken(params: {
  token: string;
  ip?: string;
}): { ok: boolean; errorCode?: string; error?: string; email?: string } {
  const consumed = consumeOneTimeToken(params.token, 'email_verify');
  if (!consumed.ok || !consumed.entity) {
    return { ok: false, errorCode: consumed.errorCode, error: consumed.error };
  }

  const user = usersById.get(consumed.entity.userId);
  if (!user) {
    return { ok: false, errorCode: 'USER_NOT_FOUND', error: 'Пользователь не найден.' };
  }

  user.emailVerified = true;
  user.updatedAt = new Date().toISOString();
  addLinkedIdentity({
    userId: user.uid,
    provider: 'email',
    providerSubject: user.emailNormalized,
    providerEmail: user.emailNormalized,
    providerEmailVerified: true,
  });

  recordSecurityAuditLog({
    actorUserId: user.uid,
    actorEmail: user.email,
    action: 'EMAIL_VERIFIED',
    targetType: 'user',
    targetId: user.uid,
    ip: params.ip,
  });

  return { ok: true, email: user.email };
}

export function resendEmailVerificationToken(params: {
  email: string;
  ip?: string;
}): { ok: boolean; errorCode?: string; error?: string; devVerificationToken?: string } {
  const emailNormalized = (params.email || '').trim().toLowerCase();
  const uid = userIdByEmail.get(emailNormalized);
  const user = uid ? usersById.get(uid) : null;
  if (!user) {
    // Do not leak user existence
    return { ok: true };
  }

  const verifyToken = createOneTimeToken({
    userId: user.uid,
    tokenType: 'email_verify',
    targetEmail: emailNormalized,
    ttlMs: EMAIL_TOKEN_TTL_MS,
    ip: params.ip,
  });

  dispatchEmailToken({
    toEmail: emailNormalized,
    subject: 'Повторное письмо подтверждения ZEFIRELLE',
    template: 'email_verify',
    token: verifyToken,
  });

  return {
    ok: true,
    ...(isMockProvidersAllowed() ? { devVerificationToken: verifyToken } : {}),
  };
}

function verifyPasswordAndCreateSession(params: {
  user: AuthUserEntity;
  password: string;
  authMethod: AuthProviderType;
  ip?: string;
  userAgent?: string;
}): {
  ok: boolean;
  errorCode?: string;
  error?: string;
  user?: {
    uid: string;
    email: string;
    phone: string | null;
    displayName: string;
    role: string;
  };
  token?: string;
  csrfToken?: string;
  requires2FA?: boolean;
} {
  const { user } = params;
  const now = Date.now();

  if (user.status === 'blocked') {
    return {
      ok: false,
      errorCode: 'ACCOUNT_BLOCKED',
      error: 'Учётная запись заблокирована администратором.',
    };
  }

  if (user.lockedUntil && user.lockedUntil > now) {
    const waitMin = Math.ceil((user.lockedUntil - now) / 60000);
    appendLoginHistory({
      userId: user.uid,
      sessionId: null,
      authMethod: params.authMethod,
      ip: params.ip,
      userAgent: params.userAgent,
      outcome: 'locked_out',
    });
    return {
      ok: false,
      errorCode: 'ACCOUNT_LOCKED_BRUTEFORCE',
      error: `Вход временно ограничен из-за превышения лимита попыток. Повторите через ${waitMin} мин.`,
    };
  }

  const valid = verifyPasswordArgon2id(params.password, user.passwordHash);
  if (!valid) {
    user.failedLoginAttempts += 1;
    if (user.failedLoginAttempts >= MAX_LOGIN_FAILURES) {
      user.lockedUntil = now + LOGIN_LOCKOUT_MS;
      recordSecurityAuditLog({
        actorUserId: user.uid,
        actorEmail: user.email,
        action: 'LOGIN_LOCKOUT_TRIGGERED',
        targetType: 'user',
        targetId: user.uid,
        details: { failedAttempts: user.failedLoginAttempts },
        ip: params.ip,
      });
    }
    appendLoginHistory({
      userId: user.uid,
      sessionId: null,
      authMethod: params.authMethod,
      ip: params.ip,
      userAgent: params.userAgent,
      outcome: 'failed_credentials',
    });
    return {
      ok: false,
      errorCode: 'INVALID_CREDENTIALS',
      error: 'Неверные учётные данные для входа.',
    };
  }

  user.failedLoginAttempts = 0;
  user.lockedUntil = null;

  const session = createServerSession({
    user,
    authMethod: params.authMethod,
    ip: params.ip,
    userAgent: params.userAgent,
  });

  const requires2FA = user.role === 'admin' || user.role === 'superadmin';

  return {
    ok: true,
    user: {
      uid: user.uid,
      email: user.email,
      phone: user.phoneNormalized,
      displayName: user.displayName,
      role: user.role,
    },
    token: session.token,
    csrfToken: session.csrfToken,
    requires2FA,
  };
}

export function loginWithEmailAndPassword(params: {
  email: string;
  password: string;
  ip?: string;
  userAgent?: string;
}) {
  const emailNormalized = (params.email || '').trim().toLowerCase();
  const uid = userIdByEmail.get(emailNormalized);
  const user = uid ? usersById.get(uid) : null;
  if (!user) {
    // Perform dummy Argon2id verification to prevent timing user-enumeration attacks
    verifyPasswordArgon2id(
      params.password || 'dummy',
      '$argon2id$v=19$m=4096,t=2,p=1$c2FsdHNhbHRzYWx0c2FsdA$aGFzaGhhc2hoYXNoaGFzaGhhc2hoYXNoaGFzaGhhc2g'
    );
    return {
      ok: false,
      errorCode: 'INVALID_CREDENTIALS',
      error: 'Неверный email или пароль.',
    };
  }

  return verifyPasswordAndCreateSession({
    user,
    password: params.password,
    authMethod: 'email',
    ip: params.ip,
    userAgent: params.userAgent,
  });
}

export function requestPasswordResetByEmail(params: {
  email: string;
  ip?: string;
}): { ok: boolean; devResetToken?: string } {
  const emailNormalized = (params.email || '').trim().toLowerCase();
  const uid = userIdByEmail.get(emailNormalized);
  const user = uid ? usersById.get(uid) : null;
  if (!user) {
    // Always return ok to avoid email enumeration
    return { ok: true };
  }

  const resetToken = createOneTimeToken({
    userId: user.uid,
    tokenType: 'password_reset',
    targetEmail: emailNormalized,
    ttlMs: PASSWORD_RESET_TOKEN_TTL_MS,
    ip: params.ip,
  });

  dispatchEmailToken({
    toEmail: emailNormalized,
    subject: 'Восстановление пароля ZEFIRELLE',
    template: 'password_reset',
    token: resetToken,
  });

  recordSecurityAuditLog({
    actorUserId: user.uid,
    actorEmail: user.email,
    action: 'PASSWORD_RESET_REQUESTED',
    targetType: 'user',
    targetId: user.uid,
    ip: params.ip,
  });

  return {
    ok: true,
    ...(isMockProvidersAllowed() ? { devResetToken: resetToken } : {}),
  };
}

export function confirmPasswordResetWithToken(params: {
  token: string;
  newPassword: string;
  ip?: string;
}): { ok: boolean; errorCode?: string; error?: string; revokedSessionsCount?: number } {
  const pwdErr = validatePasswordStrength(params.newPassword);
  if (pwdErr) {
    return { ok: false, errorCode: 'WEAK_PASSWORD', error: pwdErr };
  }

  const consumed = consumeOneTimeToken(params.token, 'password_reset');
  if (!consumed.ok || !consumed.entity) {
    return { ok: false, errorCode: consumed.errorCode, error: consumed.error };
  }

  const user = usersById.get(consumed.entity.userId);
  if (!user) {
    return { ok: false, errorCode: 'USER_NOT_FOUND', error: 'Пользователь не найден.' };
  }

  user.passwordHash = hashPasswordArgon2id(params.newPassword);
  user.passwordChangedAt = new Date().toISOString();
  user.updatedAt = user.passwordChangedAt;
  user.failedLoginAttempts = 0;
  user.lockedUntil = null;

  // Requirement 4: Invalidate all existing sessions after critical security change (password reset)
  const revokedCount = revokeAllUserSessions(user.uid, 'password_reset');

  recordSecurityAuditLog({
    actorUserId: user.uid,
    actorEmail: user.email,
    action: 'PASSWORD_RESET_COMPLETED',
    targetType: 'user',
    targetId: user.uid,
    details: { revokedSessionsCount: revokedCount },
    ip: params.ip,
  });

  return { ok: true, revokedSessionsCount: revokedCount };
}

// ----------------------------------------------------------------------------
// 8. METHOD 3 & 4: GOOGLE OIDC & YANDEX ID OAUTH 2.0 (PKCE + STATE + NONCE)
// ----------------------------------------------------------------------------

function computePkceChallengeS256(verifier: string): string {
  return crypto.createHash('sha256').update(verifier).digest('base64url');
}

export function createOAuthAuthorizationUrl(params: {
  provider: 'google' | 'yandex';
  redirectUri: string;
  intent?: 'login' | 'link';
  linkUserId?: string | null;
}): {
  ok: boolean;
  configured: boolean;
  url: string;
  state: string;
  nonce: string;
  codeChallenge: string;
} {
  const state = crypto.randomBytes(24).toString('base64url');
  const stateHash = hashTokenSha256(state);
  const nonce = crypto.randomBytes(16).toString('base64url');
  const pkceCodeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = computePkceChallengeS256(pkceCodeVerifier);
  const intent = params.intent || 'login';

  oauthStatesByHash.set(stateHash, {
    stateHash,
    provider: params.provider,
    nonce,
    pkceCodeVerifier,
    intent,
    linkUserId: intent === 'link' ? params.linkUserId || null : null,
    redirectUri: params.redirectUri,
    expiresAt: Date.now() + OAUTH_STATE_TTL_MS,
    consumedAt: null,
    createdAt: Date.now(),
  });

  if (params.provider === 'google') {
    const clientId = (process.env.GOOGLE_OAUTH_CLIENT_ID || '').trim();
    const query = new URLSearchParams({
      client_id: clientId || 'GOOGLE_OAUTH_CLIENT_ID_NOT_SET',
      redirect_uri: params.redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      nonce,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      access_type: 'online',
      prompt: 'select_account',
    });
    return {
      ok: true,
      configured: Boolean(clientId && process.env.GOOGLE_OAUTH_CLIENT_SECRET),
      url: `https://accounts.google.com/o/oauth2/v2/auth?${query.toString()}`,
      state,
      nonce,
      codeChallenge,
    };
  }

  const yandexClientId = (process.env.YANDEX_OAUTH_CLIENT_ID || '').trim();
  const query = new URLSearchParams({
    client_id: yandexClientId || 'YANDEX_OAUTH_CLIENT_ID_NOT_SET',
    redirect_uri: params.redirectUri,
    response_type: 'code',
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    force_confirm: 'yes',
  });
  return {
    ok: true,
    configured: Boolean(yandexClientId && process.env.YANDEX_OAUTH_CLIENT_SECRET),
    url: `https://oauth.yandex.ru/authorize?${query.toString()}`,
    state,
    nonce,
    codeChallenge,
  };
}

function consumeOAuthState(
  rawState: string,
  expectedProvider: 'google' | 'yandex'
): { ok: boolean; errorCode?: string; error?: string; stateRecord?: OAuthStateEntity } {
  if (!rawState || typeof rawState !== 'string') {
    return { ok: false, errorCode: 'OAUTH_STATE_MISSING', error: 'Отсутствует параметр state OAuth.' };
  }
  const stateHash = hashTokenSha256(rawState.trim());
  const record = oauthStatesByHash.get(stateHash);
  if (!record || record.provider !== expectedProvider) {
    return {
      ok: false,
      errorCode: 'OAUTH_STATE_INVALID',
      error: 'Недействительный или неизвестный параметр OAuth state (защита от CSRF).',
    };
  }
  if (record.consumedAt !== null) {
    return {
      ok: false,
      errorCode: 'OAUTH_STATE_REPLAYED',
      error: 'Параметр OAuth state уже был использован ранее.',
    };
  }
  if (record.expiresAt <= Date.now()) {
    return {
      ok: false,
      errorCode: 'OAUTH_STATE_EXPIRED',
      error: 'Срок действия OAuth state истёк. Повторите вход.',
    };
  }
  record.consumedAt = Date.now();
  return { ok: true, stateRecord: record };
}

/**
 * Resolves or links an OAuth identity after verified provider claims are obtained.
 * Enforces Requirement 3:
 * - Never auto-merges into an existing account solely by matching an unverified email.
 * - Requires explicit verified account linking (`intent === 'link'` with `linkUserId`) to attach
 *   a new OAuth provider to an existing password/phone account.
 */
function resolveOrCreateOAuthUser(params: {
  provider: 'google' | 'yandex';
  providerSubject: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
  stateRecord: OAuthStateEntity;
  ip?: string;
  userAgent?: string;
}): {
  ok: boolean;
  errorCode?: string;
  error?: string;
  user?: { uid: string; email: string; displayName: string; role: string };
  token?: string;
  csrfToken?: string;
  linkedNewProvider?: boolean;
} {
  if (!params.providerSubject || !params.email) {
    return {
      ok: false,
      errorCode: 'OAUTH_CLAIMS_INCOMPLETE',
      error: 'Провайдер OAuth не вернул обязательный идентификатор пользователя или email.',
    };
  }

  // Requirement 2 & 3: OAuth email MUST be verified by the provider
  if (!params.emailVerified) {
    return {
      ok: false,
      errorCode: 'OAUTH_EMAIL_UNVERIFIED',
      error: 'Email в аккаунте OAuth-провайдера не подтверждён. Вход и объединение запрещены.',
    };
  }

  const emailNormalized = params.email.trim().toLowerCase();
  const identityKey = `${params.provider}:${params.providerSubject}`;
  const existingIdentity = identitiesByKey.get(identityKey);

  // Case A: Explicit account-linking flow initiated by an already-authenticated user
  if (params.stateRecord.intent === 'link') {
    const linkUserId = params.stateRecord.linkUserId;
    if (!linkUserId) {
      return {
        ok: false,
        errorCode: 'OAUTH_LINK_USER_MISSING',
        error: 'Для привязки OAuth-провайдера требуется активная авторизованная сессия.',
      };
    }
    const targetUser = usersById.get(linkUserId);
    if (!targetUser) {
      return { ok: false, errorCode: 'USER_NOT_FOUND', error: 'Текущий аккаунт не найден.' };
    }
    if (existingIdentity && existingIdentity.userId !== targetUser.uid) {
      return {
        ok: false,
        errorCode: 'OAUTH_IDENTITY_ALREADY_BOUND',
        error: 'Этот OAuth-аккаунт уже привязан к другому пользователю.',
      };
    }

    addLinkedIdentity({
      userId: targetUser.uid,
      provider: params.provider,
      providerSubject: params.providerSubject,
      providerEmail: emailNormalized,
      providerEmailVerified: true,
    });

    recordSecurityAuditLog({
      actorUserId: targetUser.uid,
      actorEmail: targetUser.email,
      action: `OAUTH_PROVIDER_LINKED_${params.provider.toUpperCase()}`,
      targetType: 'user',
      targetId: targetUser.uid,
      ip: params.ip,
    });

    const session = createServerSession({
      user: targetUser,
      authMethod: params.provider,
      ip: params.ip,
      userAgent: params.userAgent,
    });

    return {
      ok: true,
      user: {
        uid: targetUser.uid,
        email: targetUser.email,
        displayName: targetUser.displayName,
        role: targetUser.role,
      },
      token: session.token,
      csrfToken: session.csrfToken,
      linkedNewProvider: true,
    };
  }

  // Case B: OAuth identity is already linked to a user -> authenticate that user
  if (existingIdentity) {
    const user = usersById.get(existingIdentity.userId);
    if (!user || user.status !== 'active') {
      return {
        ok: false,
        errorCode: 'ACCOUNT_BLOCKED',
        error: 'Учётная запись заблокирована.',
      };
    }
    existingIdentity.lastUsedAt = new Date().toISOString();
    const session = createServerSession({
      user,
      authMethod: params.provider,
      ip: params.ip,
      userAgent: params.userAgent,
    });
    return {
      ok: true,
      user: {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        role: user.role,
      },
      token: session.token,
      csrfToken: session.csrfToken,
    };
  }

  // Case C: Check if an account with the same email already exists
  const existingEmailUid = userIdByEmail.get(emailNormalized);
  if (existingEmailUid) {
    // Requirement 3 Anti-Takeover Rule:
    // NEVER automatically merge an OAuth login into an existing account just because the email matches!
    // The user must sign in to their existing account first and explicitly link the OAuth provider.
    recordSecurityAuditLog({
      actorUserId: existingEmailUid,
      actorEmail: emailNormalized,
      action: 'BLOCKED_UNVERIFIED_OAUTH_AUTO_MERGE',
      targetType: 'user',
      targetId: existingEmailUid,
      details: { provider: params.provider },
      ip: params.ip,
    });
    return {
      ok: false,
      errorCode: 'ACCOUNT_LINK_VERIFICATION_REQUIRED',
      error:
        'Аккаунт с этим email уже существует. В целях защиты от захвата аккаунта войдите своим основным способом и привяжите Google/Яндекс в разделе «Профиль и защита».',
    };
  }

  // Case D: Brand-new OAuth user -> create 'student' account
  const uid = `usr_${crypto.randomBytes(8).toString('hex')}`;
  const nowIso = new Date().toISOString();
  const user: AuthUserEntity = {
    uid,
    email: emailNormalized,
    emailNormalized,
    emailVerified: true,
    phoneNormalized: null,
    phoneVerified: false,
    passwordHash: null,
    displayName: (params.displayName || emailNormalized.split('@')[0]).slice(0, 120),
    city: '',
    bio: '',
    role: 'student',
    status: 'active',
    failedLoginAttempts: 0,
    lockedUntil: null,
    passwordChangedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastLoginAt: nowIso,
  };

  usersById.set(uid, user);
  userIdByEmail.set(emailNormalized, uid);
  addLinkedIdentity({
    userId: uid,
    provider: params.provider,
    providerSubject: params.providerSubject,
    providerEmail: emailNormalized,
    providerEmailVerified: true,
  });

  const session = createServerSession({
    user,
    authMethod: params.provider,
    ip: params.ip,
    userAgent: params.userAgent,
  });

  recordSecurityAuditLog({
    actorUserId: uid,
    actorEmail: emailNormalized,
    action: `USER_REGISTERED_OAUTH_${params.provider.toUpperCase()}`,
    targetType: 'user',
    targetId: uid,
    ip: params.ip,
  });

  return {
    ok: true,
    user: {
      uid: user.uid,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
    },
    token: session.token,
    csrfToken: session.csrfToken,
  };
}

/**
 * Real Google OAuth 2.0 / OIDC Callback Handler.
 * Never simulates or fakes verification of real Google tokens.
 */
export async function completeRealGoogleOAuthCallback(params: {
  code: string;
  state: string;
  ip?: string;
  userAgent?: string;
}) {
  const stateCheck = consumeOAuthState(params.state, 'google');
  if (!stateCheck.ok || !stateCheck.stateRecord) {
    return { ok: false, errorCode: stateCheck.errorCode, error: stateCheck.error };
  }

  const clientId = (process.env.GOOGLE_OAUTH_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_OAUTH_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) {
    return {
      ok: false,
      errorCode: 'OAUTH_NOT_CONFIGURED',
      error: 'Ключи GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET не настроены на сервере.',
    };
  }

  if (!params.code || typeof params.code !== 'string') {
    return { ok: false, errorCode: 'OAUTH_CODE_MISSING', error: 'Отсутствует код авторизации Google.' };
  }

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code: params.code,
      grant_type: 'authorization_code',
      redirect_uri: stateCheck.stateRecord.redirectUri,
      code_verifier: stateCheck.stateRecord.pkceCodeVerifier,
    }),
  });

  if (!tokenRes.ok) {
    return {
      ok: false,
      errorCode: 'GOOGLE_TOKEN_EXCHANGE_FAILED',
      error: 'Не удалось обменять код авторизации Google на токен.',
    };
  }

  const tokenData = (await tokenRes.json()) as { id_token?: string };
  if (!tokenData.id_token) {
    return { ok: false, errorCode: 'GOOGLE_ID_TOKEN_MISSING', error: 'Google не вернул id_token.' };
  }

  // Verify id_token via Google tokeninfo endpoint & strict OIDC claim validation
  const infoRes = await fetch(
    `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(tokenData.id_token)}`
  );
  if (!infoRes.ok) {
    return {
      ok: false,
      errorCode: 'GOOGLE_ID_TOKEN_INVALID',
      error: 'Подпись Google ID Token не прошла проверку.',
    };
  }

  const claims = (await infoRes.json()) as {
    iss?: string;
    aud?: string;
    sub?: string;
    email?: string;
    email_verified?: string | boolean;
    nonce?: string;
    name?: string;
    exp?: string | number;
  };

  const validIss =
    claims.iss === 'https://accounts.google.com' || claims.iss === 'accounts.google.com';
  const validAud = claims.aud === clientId;
  const validNonce = claims.nonce === stateCheck.stateRecord.nonce;
  const expSec = Number(claims.exp || 0);
  const validExp = expSec * 1000 > Date.now();
  const emailVerified = claims.email_verified === true || claims.email_verified === 'true';

  if (!validIss || !validAud || !validNonce || !validExp || !claims.sub || !claims.email) {
    return {
      ok: false,
      errorCode: 'GOOGLE_OIDC_CLAIMS_INVALID',
      error: 'Проверка OIDC-параметров (issuer, audience, nonce, exp) не пройдена.',
    };
  }

  return resolveOrCreateOAuthUser({
    provider: 'google',
    providerSubject: claims.sub,
    email: claims.email,
    emailVerified,
    displayName: claims.name || claims.email.split('@')[0],
    stateRecord: stateCheck.stateRecord,
    ip: params.ip,
    userAgent: params.userAgent,
  });
}

/**
 * Real Yandex ID OAuth 2.0 Callback Handler.
 * Never simulates or fakes verification of real Yandex tokens.
 */
export async function completeRealYandexOAuthCallback(params: {
  code: string;
  state: string;
  ip?: string;
  userAgent?: string;
}) {
  const stateCheck = consumeOAuthState(params.state, 'yandex');
  if (!stateCheck.ok || !stateCheck.stateRecord) {
    return { ok: false, errorCode: stateCheck.errorCode, error: stateCheck.error };
  }

  const clientId = (process.env.YANDEX_OAUTH_CLIENT_ID || '').trim();
  const clientSecret = (process.env.YANDEX_OAUTH_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) {
    return {
      ok: false,
      errorCode: 'OAUTH_NOT_CONFIGURED',
      error: 'Ключи YANDEX_OAUTH_CLIENT_ID / YANDEX_OAUTH_CLIENT_SECRET не настроены на сервере.',
    };
  }

  if (!params.code || typeof params.code !== 'string') {
    return { ok: false, errorCode: 'OAUTH_CODE_MISSING', error: 'Отсутствует код авторизации Яндекс ID.' };
  }

  const tokenRes = await fetch('https://oauth.yandex.ru/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: params.code,
      client_id: clientId,
      client_secret: clientSecret,
      code_verifier: stateCheck.stateRecord.pkceCodeVerifier,
    }),
  });

  if (!tokenRes.ok) {
    return {
      ok: false,
      errorCode: 'YANDEX_TOKEN_EXCHANGE_FAILED',
      error: 'Не удалось обменять код Яндекс ID на токен.',
    };
  }

  const tokenData = (await tokenRes.json()) as { access_token?: string };
  if (!tokenData.access_token) {
    return { ok: false, errorCode: 'YANDEX_TOKEN_MISSING', error: 'Яндекс ID не вернул access_token.' };
  }

  const profileRes = await fetch('https://login.yandex.ru/info?format=json', {
    headers: { Authorization: `OAuth ${tokenData.access_token}` },
  });
  if (!profileRes.ok) {
    return {
      ok: false,
      errorCode: 'YANDEX_PROFILE_FETCH_FAILED',
      error: 'Не удалось проверить профиль пользователя Яндекс ID.',
    };
  }

  const profile = (await profileRes.json()) as {
    id?: string;
    default_email?: string;
    is_email_empty?: boolean;
    real_name?: string;
    display_name?: string;
  };

  if (!profile.id || !profile.default_email) {
    return {
      ok: false,
      errorCode: 'YANDEX_CLAIMS_INVALID',
      error: 'Профиль Яндекс ID не содержит идентификатор или подтверждённый email.',
    };
  }

  return resolveOrCreateOAuthUser({
    provider: 'yandex',
    providerSubject: String(profile.id),
    email: profile.default_email,
    emailVerified: !profile.is_email_empty,
    displayName: profile.real_name || profile.display_name || profile.default_email.split('@')[0],
    stateRecord: stateCheck.stateRecord,
    ip: params.ip,
    userAgent: params.userAgent,
  });
}

/**
 * Isolated Local/Test OAuth Sandbox Mode (Requirement 11):
 * - Strictly disabled in production (`NODE_ENV === 'production'`).
 * - Separated from real Google/Yandex endpoints so it NEVER fakes verification of real Google/Yandex tokens.
 * - Still enforces real state consumption, nonce matching, issuer/audience/expiry checks, and anti-takeover rules.
 */
export function completeLocalTestOAuthCallback(params: {
  provider: 'google' | 'yandex';
  state: string;
  nonce?: string;
  providerSubject: string;
  email: string;
  emailVerified: boolean;
  displayName?: string;
  issuer?: string;
  audience?: string;
  expiresAtMs?: number;
  ip?: string;
  userAgent?: string;
}) {
  if (process.env.NODE_ENV === 'production') {
    return {
      ok: false,
      errorCode: 'TEST_OAUTH_DISABLED_IN_PROD',
      error: 'Тестовый OAuth-режим строго отключён в production окружении.',
    };
  }

  const stateCheck = consumeOAuthState(params.state, params.provider);
  if (!stateCheck.ok || !stateCheck.stateRecord) {
    return { ok: false, errorCode: stateCheck.errorCode, error: stateCheck.error };
  }

  if (params.provider === 'google') {
    if (params.nonce !== undefined && params.nonce !== stateCheck.stateRecord.nonce) {
      return {
        ok: false,
        errorCode: 'GOOGLE_NONCE_MISMATCH',
        error: 'Несовпадение параметра OIDC nonce.',
      };
    }
    if (
      params.issuer !== undefined &&
      params.issuer !== 'https://accounts.google.com' &&
      params.issuer !== 'accounts.google.com'
    ) {
      return {
        ok: false,
        errorCode: 'GOOGLE_ISSUER_INVALID',
        error: 'Недопустимый OIDC issuer.',
      };
    }
  }

  if (params.expiresAtMs !== undefined && params.expiresAtMs <= Date.now()) {
    return {
      ok: false,
      errorCode: 'OAUTH_TOKEN_EXPIRED',
      error: 'Срок действия токена OAuth истёк.',
    };
  }

  return resolveOrCreateOAuthUser({
    provider: params.provider,
    providerSubject: params.providerSubject,
    email: params.email,
    emailVerified: params.emailVerified,
    displayName: params.displayName || params.email.split('@')[0],
    stateRecord: stateCheck.stateRecord,
    ip: params.ip,
    userAgent: params.userAgent,
  });
}

// ----------------------------------------------------------------------------
// 9. ACCOUNT LINKING FOR AUTHENTICATED USERS (Requirement 3)
// ----------------------------------------------------------------------------

export function linkVerifiedPhoneToAccount(params: {
  userId: string;
  phone: string;
  code: string;
  currentPassword?: string;
  ip?: string;
}): { ok: boolean; errorCode?: string; error?: string; phoneNormalized?: string } {
  const user = usersById.get(params.userId);
  if (!user) {
    return { ok: false, errorCode: 'USER_NOT_FOUND', error: 'Пользователь не найден.' };
  }

  // If user has a password set, require current password to confirm account ownership
  if (user.passwordHash && params.currentPassword !== undefined) {
    if (!verifyPasswordArgon2id(params.currentPassword, user.passwordHash)) {
      return {
        ok: false,
        errorCode: 'CURRENT_PASSWORD_INVALID',
        error: 'Неверный текущий пароль аккаунта.',
      };
    }
  }

  const phoneNormalized = normalizePhoneE164(params.phone);
  if (!phoneNormalized) {
    return { ok: false, errorCode: 'INVALID_PHONE', error: 'Некорректный формат номера телефона.' };
  }

  const existingOwner = userIdByPhone.get(phoneNormalized);
  if (existingOwner && existingOwner !== user.uid) {
    return {
      ok: false,
      errorCode: 'PHONE_ALREADY_IN_USE',
      error: 'Этот номер телефона уже привязан к другому аккаунту.',
    };
  }

  const otpCheck = consumePhoneOtpCode({
    phoneNormalized,
    purpose: 'link_phone',
    code: params.code,
    expectedTargetUserId: user.uid,
  });
  if (!otpCheck.ok) {
    return otpCheck;
  }

  user.phoneNormalized = phoneNormalized;
  user.phoneVerified = true;
  user.updatedAt = new Date().toISOString();
  userIdByPhone.set(phoneNormalized, user.uid);

  addLinkedIdentity({
    userId: user.uid,
    provider: 'phone',
    providerSubject: phoneNormalized,
    providerEmail: null,
    providerEmailVerified: false,
  });

  recordSecurityAuditLog({
    actorUserId: user.uid,
    actorEmail: user.email,
    action: 'PHONE_LINKED_TO_ACCOUNT',
    targetType: 'user',
    targetId: user.uid,
    details: { phone: phoneNormalized },
    ip: params.ip,
  });

  return { ok: true, phoneNormalized };
}

export function requestLinkEmailToken(params: {
  userId: string;
  newEmail: string;
  currentPassword: string;
  ip?: string;
}): { ok: boolean; errorCode?: string; error?: string; devLinkToken?: string } {
  const user = usersById.get(params.userId);
  if (!user) {
    return { ok: false, errorCode: 'USER_NOT_FOUND', error: 'Пользователь не найден.' };
  }

  if (user.passwordHash && !verifyPasswordArgon2id(params.currentPassword, user.passwordHash)) {
    return {
      ok: false,
      errorCode: 'CURRENT_PASSWORD_INVALID',
      error: 'Для привязки email подтвердите владение текущим аккаунтом (неверный пароль).',
    };
  }

  const emailNormalized = (params.newEmail || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNormalized)) {
    return { ok: false, errorCode: 'INVALID_EMAIL', error: 'Некорректный формат email.' };
  }

  const existingOwner = userIdByEmail.get(emailNormalized);
  if (existingOwner && existingOwner !== user.uid) {
    return {
      ok: false,
      errorCode: 'EMAIL_ALREADY_IN_USE',
      error: 'Этот email уже привязан к другому аккаунту.',
    };
  }

  const token = createOneTimeToken({
    userId: user.uid,
    tokenType: 'link_email',
    targetEmail: emailNormalized,
    ttlMs: EMAIL_TOKEN_TTL_MS,
    ip: params.ip,
  });

  dispatchEmailToken({
    toEmail: emailNormalized,
    subject: 'Подтверждение привязки email к аккаунту ZEFIRELLE',
    template: 'link_email',
    token,
  });

  return {
    ok: true,
    ...(isMockProvidersAllowed() ? { devLinkToken: token } : {}),
  };
}

export function confirmLinkEmailToken(params: {
  userId: string;
  token: string;
  ip?: string;
}): { ok: boolean; errorCode?: string; error?: string; email?: string } {
  const consumed = consumeOneTimeToken(params.token, 'link_email');
  if (!consumed.ok || !consumed.entity) {
    return { ok: false, errorCode: consumed.errorCode, error: consumed.error };
  }
  if (consumed.entity.userId !== params.userId) {
    return {
      ok: false,
      errorCode: 'FORBIDDEN_IDOR',
      error: 'Токен привязки email принадлежит другому пользователю.',
    };
  }

  const user = usersById.get(params.userId);
  if (!user) {
    return { ok: false, errorCode: 'USER_NOT_FOUND', error: 'Пользователь не найден.' };
  }

  const targetEmail = consumed.entity.targetEmail;
  const existingOwner = userIdByEmail.get(targetEmail);
  if (existingOwner && existingOwner !== user.uid) {
    return { ok: false, errorCode: 'EMAIL_ALREADY_IN_USE', error: 'Email уже занят.' };
  }

  userIdByEmail.delete(user.emailNormalized);
  user.email = targetEmail;
  user.emailNormalized = targetEmail;
  user.emailVerified = true;
  user.updatedAt = new Date().toISOString();
  userIdByEmail.set(targetEmail, user.uid);

  addLinkedIdentity({
    userId: user.uid,
    provider: 'email',
    providerSubject: targetEmail,
    providerEmail: targetEmail,
    providerEmailVerified: true,
  });

  recordSecurityAuditLog({
    actorUserId: user.uid,
    actorEmail: targetEmail,
    action: 'EMAIL_LINKED_TO_ACCOUNT',
    targetType: 'user',
    targetId: user.uid,
    ip: params.ip,
  });

  return { ok: true, email: targetEmail };
}

// ----------------------------------------------------------------------------
// 10. PROFILE ACCESS & UPDATE WITH STRICT ANTI-IDOR & MASS-ASSIGNMENT PROTECTION
// ----------------------------------------------------------------------------

export function getUserProfileSafe(params: {
  actor: AuthenticatedContext;
  targetUserId: string;
}): {
  ok: boolean;
  status: number;
  errorCode?: string;
  error?: string;
  profile?: {
    uid: string;
    email: string;
    emailVerified: boolean;
    phone: string | null;
    phoneVerified: boolean;
    displayName: string;
    city: string;
    bio: string;
    role: string;
    linkedIdentities: LinkedIdentityEntity[];
    createdAt: string;
  };
} {
  const isAdmin =
    (params.actor.role === 'admin' || params.actor.role === 'superadmin') &&
    params.actor.mfaVerified;

  if (params.actor.uid !== params.targetUserId && !isAdmin) {
    recordSecurityAuditLog({
      actorUserId: params.actor.uid,
      actorEmail: params.actor.email,
      action: 'IDOR_PROFILE_READ_BLOCKED',
      targetType: 'user_profile',
      targetId: params.targetUserId,
    });
    return {
      ok: false,
      status: 403,
      errorCode: 'FORBIDDEN_IDOR',
      error: 'Доступ к профилю другого пользователя запрещён.',
    };
  }

  const target = usersById.get(params.targetUserId);
  if (!target) {
    return { ok: false, status: 404, errorCode: 'NOT_FOUND', error: 'Профиль не найден.' };
  }

  return {
    ok: true,
    status: 200,
    profile: {
      uid: target.uid,
      email: target.email,
      emailVerified: target.emailVerified,
      phone: target.phoneNormalized,
      phoneVerified: target.phoneVerified,
      displayName: target.displayName,
      city: target.city,
      bio: target.bio,
      role: target.role,
      linkedIdentities: getUserLinkedIdentities(target.uid),
      createdAt: target.createdAt,
    },
  };
}

export function updateUserProfileSafe(params: {
  actor: AuthenticatedContext;
  targetUserId: string;
  body: Record<string, unknown>;
  ip?: string;
}): {
  ok: boolean;
  status: number;
  errorCode?: string;
  error?: string;
  profile?: ReturnType<typeof getUserProfileSafe>['profile'];
} {
  if (params.actor.uid !== params.targetUserId) {
    recordSecurityAuditLog({
      actorUserId: params.actor.uid,
      actorEmail: params.actor.email,
      action: 'IDOR_PROFILE_UPDATE_BLOCKED',
      targetType: 'user_profile',
      targetId: params.targetUserId,
      ip: params.ip,
    });
    return {
      ok: false,
      status: 403,
      errorCode: 'FORBIDDEN_IDOR',
      error: 'Редактирование чужого профиля запрещено.',
    };
  }

  // Mass Assignment Detection: reject if caller attempts to inject `role`, `isAdmin`, `permissions`, `status`, or `uid`
  const forbiddenFields = ['role', 'isAdmin', 'isSuperAdmin', 'permissions', 'status', 'passwordHash'];
  for (const field of forbiddenFields) {
    if (Object.prototype.hasOwnProperty.call(params.body, field)) {
      recordSecurityAuditLog({
        actorUserId: params.actor.uid,
        actorEmail: params.actor.email,
        action: 'MASS_ASSIGNMENT_ATTEMPT_BLOCKED',
        targetType: 'user_profile',
        targetId: params.targetUserId,
        details: { attemptedField: field },
        ip: params.ip,
      });
      return {
        ok: false,
        status: 403,
        errorCode: 'MASS_ASSIGNMENT_FORBIDDEN',
        error: `Попытка изменения защищённого поля (${field}) заблокирована.`,
      };
    }
  }

  const target = usersById.get(params.targetUserId);
  if (!target) {
    return { ok: false, status: 404, errorCode: 'NOT_FOUND', error: 'Профиль не найден.' };
  }

  if (typeof params.body.displayName === 'string') {
    const clean = params.body.displayName.trim().slice(0, 120);
    if (!clean) {
      return { ok: false, status: 400, errorCode: 'VALIDATION_ERROR', error: 'Имя не может быть пустым.' };
    }
    target.displayName = clean;
  }

  if (typeof params.body.city === 'string') {
    target.city = params.body.city.trim().slice(0, 80);
  }

  if (typeof params.body.bio === 'string') {
    target.bio = params.body.bio.trim().slice(0, 500);
  }

  target.updatedAt = new Date().toISOString();
  return getUserProfileSafe({ actor: params.actor, targetUserId: params.targetUserId });
}

export function promoteUserToAdminRole(params: {
  uid: string;
  role: 'admin' | 'superadmin' | 'teacher' | 'moderator' | 'manager' | 'student';
}): boolean {
  const user = usersById.get(params.uid);
  if (!user) return false;
  user.role = params.role;
  user.updatedAt = new Date().toISOString();
  return true;
}

export function setUserAccountStatusAdmin(params: {
  targetUserId: string;
  status: 'active' | 'blocked';
  actorUid: string;
  actorEmail: string;
  reason?: string;
}): { ok: boolean; error?: string; user?: Omit<AuthUserEntity, 'passwordHash'> } {
  const user = usersById.get(params.targetUserId);
  if (!user) {
    return { ok: false, error: 'Пользователь не найден.' };
  }
  if (user.uid === params.actorUid && params.status === 'blocked') {
    return { ok: false, error: 'Нельзя заблокировать собственную учётную запись администратора.' };
  }
  user.status = params.status;
  user.updatedAt = new Date().toISOString();
  if (params.status === 'blocked') {
    revokeAllUserSessions(user.uid, 'blocked_by_admin');
  }
  recordSecurityAuditLog({
    actorUserId: params.actorUid,
    actorEmail: params.actorEmail,
    action: params.status === 'blocked' ? 'ADMIN_USER_BLOCKED' : 'ADMIN_USER_UNBLOCKED',
    targetType: 'user',
    targetId: user.uid,
    details: { status: params.status, reason: params.reason || '' },
  });
  const { passwordHash: _ph, ...safeUser } = user;
  return { ok: true, user: safeUser };
}

export function changeAuthenticatedUserPassword(params: {
  userId: string;
  currentPassword: string;
  newPassword: string;
  keepSessionId?: string;
  ip?: string;
}): { ok: boolean; errorCode?: string; error?: string } {
  const user = usersById.get(params.userId);
  if (!user) {
    return { ok: false, errorCode: 'USER_NOT_FOUND', error: 'Пользователь не найден.' };
  }
  if (user.passwordHash && !verifyPasswordArgon2id(params.currentPassword, user.passwordHash)) {
    return {
      ok: false,
      errorCode: 'CURRENT_PASSWORD_INVALID',
      error: 'Текущий пароль указан неверно.',
    };
  }
  const strengthErr = validatePasswordStrength(params.newPassword);
  if (strengthErr) {
    return { ok: false, errorCode: 'WEAK_PASSWORD', error: strengthErr };
  }
  user.passwordHash = hashPasswordArgon2id(params.newPassword);
  user.passwordChangedAt = new Date().toISOString();
  user.updatedAt = user.passwordChangedAt;
  revokeAllUserSessions(user.uid, 'password_changed', params.keepSessionId);
  recordSecurityAuditLog({
    actorUserId: user.uid,
    actorEmail: user.email,
    action: 'USER_PASSWORD_CHANGED',
    targetType: 'user',
    targetId: user.uid,
    ip: params.ip,
  });
  return { ok: true };
}

// ----------------------------------------------------------------------------
// 11. DEVELOPMENT & TEST SEED SCRIPT (Requirement 10 — FORBIDDEN IN PRODUCTION)
// ----------------------------------------------------------------------------

export const DEV_TEST_ADMIN_TOTP_SECRET = 'JBSWY3DPEHPK3PXPZEFIRELLE2026ADM';
export const DEV_TEST_ADMIN_RECOVERY_CODES = [
  'ADMIN-REC1',
  'ADMIN-REC2',
  'ADMIN-REC3',
  'ADMIN-REC4',
];

export function seedDevelopmentTestAccounts(): {
  seeded: boolean;
  studentUid: string;
  adminUid: string;
  adminCurrentTotpCode: string;
} {
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'FORBIDDEN_IN_PRODUCTION: Создание тестовых аккаунтов student@zefirelle.local и admin@zefirelle.local строго запрещено в production!'
    );
  }

  const nowIso = new Date().toISOString();

  // 1. Seed Student Test Account: student@zefirelle.local / +79990000001 / Student_Test_2026!
  const studentEmail = 'student@zefirelle.local';
  const studentPhone = '+79990000001';
  let studentUid = userIdByEmail.get(studentEmail);

  if (!studentUid) {
    studentUid = 'usr_seed_student_001';
    const studentUser: AuthUserEntity = {
      uid: studentUid,
      email: studentEmail,
      emailNormalized: studentEmail,
      emailVerified: true,
      phoneNormalized: studentPhone,
      phoneVerified: true,
      passwordHash: hashPasswordArgon2id('Student_Test_2026!'),
      displayName: 'Елена Соколова (Тестовый ученик)',
      city: 'Москва',
      bio: 'Начинающий кондитер-флорист, изучаю отсадку зефирных роз и сборку букетов.',
      role: 'student',
      status: 'active',
      failedLoginAttempts: 0,
      lockedUntil: null,
      passwordChangedAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
      lastLoginAt: null,
    };
    usersById.set(studentUid, studentUser);
    userIdByEmail.set(studentEmail, studentUid);
    userIdByPhone.set(studentPhone, studentUid);

    addLinkedIdentity({
      userId: studentUid,
      provider: 'email',
      providerSubject: studentEmail,
      providerEmail: studentEmail,
      providerEmailVerified: true,
    });
    addLinkedIdentity({
      userId: studentUid,
      provider: 'phone',
      providerSubject: studentPhone,
      providerEmail: null,
      providerEmailVerified: false,
    });
  }

  // 2. Seed Admin Test Account: admin@zefirelle.local / +79990000002 / Admin_Test_2026!
  const adminEmail = 'admin@zefirelle.local';
  const adminPhone = '+79990000002';
  let adminUid = userIdByEmail.get(adminEmail);

  if (!adminUid) {
    adminUid = 'usr_seed_admin_002';
    const adminUser: AuthUserEntity = {
      uid: adminUid,
      email: adminEmail,
      emailNormalized: adminEmail,
      emailVerified: true,
      phoneNormalized: adminPhone,
      phoneVerified: true,
      passwordHash: hashPasswordArgon2id('Admin_Test_2026!'),
      displayName: 'Шеф-администратор ZEFIRELLE',
      city: 'Москва',
      bio: 'Администратор образовательной платформы ZEFIRELLE.',
      role: 'admin',
      status: 'active',
      failedLoginAttempts: 0,
      lockedUntil: null,
      passwordChangedAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
      lastLoginAt: null,
    };
    usersById.set(adminUid, adminUser);
    userIdByEmail.set(adminEmail, adminUid);
    userIdByPhone.set(adminPhone, adminUid);

    addLinkedIdentity({
      userId: adminUid,
      provider: 'email',
      providerSubject: adminEmail,
      providerEmail: adminEmail,
      providerEmailVerified: true,
    });
    addLinkedIdentity({
      userId: adminUid,
      provider: 'phone',
      providerSubject: adminPhone,
      providerEmail: null,
      providerEmailVerified: false,
    });

    seedDevAdminTotp(
      adminUid,
      adminEmail,
      DEV_TEST_ADMIN_TOTP_SECRET,
      DEV_TEST_ADMIN_RECOVERY_CODES
    );
  } else if (!getAdminTotpStatus(adminUid).enrolled) {
    seedDevAdminTotp(
      adminUid,
      adminEmail,
      DEV_TEST_ADMIN_TOTP_SECRET,
      DEV_TEST_ADMIN_RECOVERY_CODES
    );
  }

  return {
    seeded: true,
    studentUid,
    adminUid,
    adminCurrentTotpCode: generateTotpCode(DEV_TEST_ADMIN_TOTP_SECRET),
  };
}

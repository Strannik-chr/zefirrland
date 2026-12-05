import crypto from 'crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < buffer.length; i++) {
    value = (value << 8) | buffer[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/**
 * Computes an RFC 6238 6-digit TOTP code for a given Base32 secret and Unix timestamp.
 */
export function generateTotpCode(base32Secret: string, timeMs = Date.now(), stepSeconds = 30): string {
  const key = base32Decode(base32Secret);
  const counter = Math.floor(timeMs / 1000 / stepSeconds);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  return String(binary % 1_000_000).padStart(6, '0');
}

/**
 * Constant-time TOTP verification with ±1 time-step skew tolerance (90s window)
 * and step counter extraction for replay protection.
 */
export function verifyTotpCodeWithStep(
  base32Secret: string,
  candidateCode: string,
  nowMs = Date.now(),
  stepSeconds = 30
): { valid: boolean; matchedStep: number | null } {
  const cleaned = candidateCode.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleaned)) return { valid: false, matchedStep: null };

  const candidateBuf = Buffer.from(cleaned, 'utf8');
  const baseStep = Math.floor(nowMs / 1000 / stepSeconds);

  for (const skew of [-1, 0, 1]) {
    const step = baseStep + skew;
    const expected = generateTotpCode(base32Secret, step * stepSeconds * 1000, stepSeconds);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (crypto.timingSafeEqual(candidateBuf, expectedBuf)) {
      return { valid: true, matchedStep: step };
    }
  }
  return { valid: false, matchedStep: null };
}

export function verifyTotpCode(base32Secret: string, candidateCode: string): boolean {
  return verifyTotpCodeWithStep(base32Secret, candidateCode).valid;
}

interface AdminTotpRecord {
  uid: string;
  email: string;
  secret: string;
  recoveryHashes: string[];
  verified: boolean;
  lastUsedStep: number | null;
  failedAttempts: number;
  lockedUntil: number | null;
  keyVersion: number;
  createdAt: number;
}

const adminTotpStore = new Map<string, AdminTotpRecord>();
const sessionSigningKey =
  process.env.SESSION_SIGNING_SECRET && process.env.SESSION_SIGNING_SECRET.length >= 16
    ? process.env.SESSION_SIGNING_SECRET
    : crypto.randomBytes(32).toString('hex');

const MAX_2FA_FAILED_ATTEMPTS = 5;
const LOCKOUT_2FA_DURATION_MS = 5 * 60 * 1000; // 5 minutes

function hashRecoveryCode(code: string, salt: string): string {
  return crypto.scryptSync(code.toUpperCase(), `zef_2fa_rec:${salt}`, 32).toString('hex');
}

export function getAdminTotpStatus(uid: string): {
  enrolled: boolean;
  verified: boolean;
  remainingRecoveryCodes: number;
  lockedUntil: string | null;
} {
  const record = adminTotpStore.get(uid);
  const isLocked = Boolean(record?.lockedUntil && record.lockedUntil > Date.now());
  return {
    enrolled: Boolean(record),
    verified: Boolean(record?.verified),
    remainingRecoveryCodes: record ? record.recoveryHashes.length : 0,
    lockedUntil: isLocked && record?.lockedUntil ? new Date(record.lockedUntil).toISOString() : null,
  };
}

export function initAdminTotpSetup(uid: string, email: string, forceReset = false) {
  const existing = adminTotpStore.get(uid);
  if (existing && existing.verified && !forceReset) {
    return {
      alreadyEnrolled: true,
      otpauthUri: null,
      secretMasked: `${existing.secret.slice(0, 4)}••••${existing.secret.slice(-4)}`,
      recoveryCodes: [],
    };
  }

  const secret = base32Encode(crypto.randomBytes(20));
  const recoveryCodes: string[] = [];
  const recoveryHashes: string[] = [];

  for (let i = 0; i < 8; i++) {
    const raw = `${crypto.randomBytes(2).toString('hex').toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    recoveryCodes.push(raw);
    recoveryHashes.push(hashRecoveryCode(raw, uid));
  }

  const nextVersion = existing ? existing.keyVersion + 1 : 1;

  adminTotpStore.set(uid, {
    uid,
    email,
    secret,
    recoveryHashes,
    verified: false,
    lastUsedStep: null,
    failedAttempts: 0,
    lockedUntil: null,
    keyVersion: nextVersion,
    createdAt: Date.now(),
  });

  const issuer = encodeURIComponent(process.env.ADMIN_TOTP_ISSUER || 'ZEFIRELLE Academy');
  const label = encodeURIComponent(`ZEFIRELLE:${email}`);
  const otpauthUri = `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;

  return {
    alreadyEnrolled: false,
    secret,
    otpauthUri,
    recoveryCodes,
  };
}

export function signAdmin2faToken(
  uid: string,
  email: string,
  sessionId?: string
): { token: string; expiresAt: number } {
  const record = adminTotpStore.get(uid);
  const keyVersion = record?.keyVersion ?? 1;
  const expiresAt = Date.now() + 8 * 60 * 60 * 1000; // 8 hours
  const payload = Buffer.from(
    JSON.stringify({ uid, email, sid: sessionId || null, kv: keyVersion, exp: expiresAt })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', sessionSigningKey).update(payload).digest('base64url');
  return { token: `${payload}.${sig}`, expiresAt };
}

export function verifyAdmin2faToken(
  token: string,
  expectedUid: string,
  expectedSessionId?: string
): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', sessionSigningKey).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return false;
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid: string;
      sid?: string | null;
      kv?: number;
      exp: number;
    };
    if (decoded.uid !== expectedUid || decoded.exp <= Date.now()) {
      return false;
    }
    // If token was bound to a specific sessionId and caller provides expectedSessionId, verify binding
    if (decoded.sid && expectedSessionId && decoded.sid !== expectedSessionId) {
      return false;
    }
    const record = adminTotpStore.get(expectedUid);
    if (record && decoded.kv !== undefined && decoded.kv !== record.keyVersion) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function verifyAdminTotpOrRecovery(
  uid: string,
  code: string
): {
  ok: boolean;
  usedRecovery: boolean;
  errorCode?: 'NOT_ENROLLED' | 'LOCKED_OUT' | 'REPLAY_DETECTED' | 'INVALID_CODE';
  errorMessage?: string;
} {
  const record = adminTotpStore.get(uid);
  if (!record) {
    return {
      ok: false,
      usedRecovery: false,
      errorCode: 'NOT_ENROLLED',
      errorMessage: 'Двухфакторная аутентификация ещё не инициализирована.',
    };
  }

  const now = Date.now();
  if (record.lockedUntil && record.lockedUntil > now) {
    const waitSec = Math.ceil((record.lockedUntil - now) / 1000);
    return {
      ok: false,
      usedRecovery: false,
      errorCode: 'LOCKED_OUT',
      errorMessage: `Превышено число попыток 2FA. Повторите через ${waitSec} сек.`,
    };
  }

  const totpCheck = verifyTotpCodeWithStep(record.secret, code, now);
  if (totpCheck.valid && totpCheck.matchedStep !== null) {
    // Replay protection: reject if the exact same 30-second TOTP step was already consumed
    if (record.lastUsedStep !== null && totpCheck.matchedStep <= record.lastUsedStep) {
      return {
        ok: false,
        usedRecovery: false,
        errorCode: 'REPLAY_DETECTED',
        errorMessage: 'Этот одноразовый код TOTP уже был использован. Дождитесь следующего кода.',
      };
    }
    record.lastUsedStep = totpCheck.matchedStep;
    record.verified = true;
    record.failedAttempts = 0;
    record.lockedUntil = null;
    return { ok: true, usedRecovery: false };
  }

  // Check one-time recovery codes
  const normalized = code.trim().toUpperCase();
  const candidateHash = hashRecoveryCode(normalized, uid);
  const idx = record.recoveryHashes.findIndex((stored) => {
    const a = Buffer.from(stored, 'hex');
    const b = Buffer.from(candidateHash, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  });

  if (idx !== -1) {
    record.recoveryHashes.splice(idx, 1); // Single-use burn
    record.verified = true;
    record.failedAttempts = 0;
    record.lockedUntil = null;
    return { ok: true, usedRecovery: true };
  }

  record.failedAttempts += 1;
  if (record.failedAttempts >= MAX_2FA_FAILED_ATTEMPTS) {
    record.lockedUntil = now + LOCKOUT_2FA_DURATION_MS;
    return {
      ok: false,
      usedRecovery: false,
      errorCode: 'LOCKED_OUT',
      errorMessage: 'Слишком много неверных попыток ввода кода 2FA. Вход временно заблокирован на 5 минут.',
    };
  }

  return {
    ok: false,
    usedRecovery: false,
    errorCode: 'INVALID_CODE',
    errorMessage: 'Неверный код подтверждения 2FA.',
  };
}

/**
 * Safely disables and re-initializes 2FA after verifying current 2FA code or recovery code.
 * Increments keyVersion so all previously issued admin2faTokens are immediately invalidated.
 */
export function disableAndResetAdminTotp(
  uid: string,
  email: string,
  currentCode?: string
) {
  if (currentCode !== undefined) {
    const verifyRes = verifyAdminTotpOrRecovery(uid, currentCode);
    if (!verifyRes.ok) {
      return {
        ok: false,
        resetCompleted: false,
        error:
          verifyRes.errorMessage ||
          'Для перенастройки 2FA подтвердите текущий код TOTP или резервный код.',
      };
    }
  }
  const setup = initAdminTotpSetup(uid, email, true);
  return {
    ok: true,
    resetCompleted: true,
    ...setup,
  };
}

/**
 * Seeds deterministic TOTP configuration for the development/test admin account ONLY in non-production.
 */
export function seedDevAdminTotp(
  uid: string,
  email: string,
  secret = 'JBSWY3DPEHPK3PXPZEFIRELLE2026ADM',
  recoveryCodes = ['ADMIN-REC1', 'ADMIN-REC2', 'ADMIN-REC3', 'ADMIN-REC4']
): void {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('FORBIDDEN_IN_PRODUCTION: Cannot seed dev TOTP in production');
  }
  const recoveryHashes = recoveryCodes.map((c) => hashRecoveryCode(c, uid));
  adminTotpStore.set(uid, {
    uid,
    email,
    secret,
    recoveryHashes,
    verified: true,
    lastUsedStep: null,
    failedAttempts: 0,
    lockedUntil: null,
    keyVersion: 1,
    createdAt: Date.now(),
  });
}

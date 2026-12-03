import crypto from 'crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buffer: Buffer): string {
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

function base32Decode(input: string): Buffer {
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
 * Constant-time TOTP verification with ±1 time-step skew tolerance (90s window).
 */
export function verifyTotpCode(base32Secret: string, candidateCode: string): boolean {
  const cleaned = candidateCode.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleaned)) return false;

  const now = Date.now();
  const candidateBuf = Buffer.from(cleaned, 'utf8');

  for (const skew of [-1, 0, 1]) {
    const expected = generateTotpCode(base32Secret, now + skew * 30_000);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (crypto.timingSafeEqual(candidateBuf, expectedBuf)) {
      return true;
    }
  }
  return false;
}

interface AdminTotpRecord {
  uid: string;
  email: string;
  secret: string;
  recoveryHashes: string[];
  verified: boolean;
  createdAt: number;
}

const adminTotpStore = new Map<string, AdminTotpRecord>();
const sessionSigningKey =
  process.env.SESSION_SIGNING_SECRET && process.env.SESSION_SIGNING_SECRET.length >= 16
    ? process.env.SESSION_SIGNING_SECRET
    : crypto.randomBytes(32).toString('hex');

function hashRecoveryCode(code: string, salt: string): string {
  return crypto.scryptSync(code.toUpperCase(), salt, 32).toString('hex');
}

export function getAdminTotpStatus(uid: string): { enrolled: boolean; verified: boolean } {
  const record = adminTotpStore.get(uid);
  return {
    enrolled: Boolean(record),
    verified: Boolean(record?.verified),
  };
}

export function initAdminTotpSetup(uid: string, email: string) {
  const existing = adminTotpStore.get(uid);
  if (existing && existing.verified) {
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

  adminTotpStore.set(uid, {
    uid,
    email,
    secret,
    recoveryHashes,
    verified: false,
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

export function signAdmin2faToken(uid: string, email: string): { token: string; expiresAt: number } {
  const expiresAt = Date.now() + 8 * 60 * 60 * 1000; // 8 hours
  const payload = Buffer.from(JSON.stringify({ uid, email, exp: expiresAt })).toString('base64url');
  const sig = crypto.createHmac('sha256', sessionSigningKey).update(payload).digest('base64url');
  return { token: `${payload}.${sig}`, expiresAt };
}

export function verifyAdmin2faToken(token: string, expectedUid: string): boolean {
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
      exp: number;
    };
    return decoded.uid === expectedUid && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

export function verifyAdminTotpOrRecovery(uid: string, code: string): { ok: boolean; usedRecovery: boolean } {
  const record = adminTotpStore.get(uid);
  if (!record) return { ok: false, usedRecovery: false };

  if (verifyTotpCode(record.secret, code)) {
    record.verified = true;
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
    return { ok: true, usedRecovery: true };
  }

  return { ok: false, usedRecovery: false };
}

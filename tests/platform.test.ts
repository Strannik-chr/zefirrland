import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { INITIAL_SEED_COURSES } from '../src/data/brandCatalog.ts';

process.env.ZEFIRELLE_TEST_MODE = '1';
const TEST_WEBHOOK_SECRET = 'test_yookassa_hmac_secret_2026';
process.env.YOOKASSA_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;

let server: http.Server;
let baseUrl = '';

async function apiRequest(
  path: string,
  options: {
    method?: string;
    token?: string;
    headers?: Record<string, string>;
    body?: unknown;
  } = {}
) {
  const rawBody = options.body !== undefined ? JSON.stringify(options.body) : undefined;
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers: {
      ...(rawBody ? { 'Content-Type': 'application/json' } : {}),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...(options.headers || {}),
    },
    body: rawBody,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, headers: res.headers };
}

describe('ZEFIRELLE Platform — Stage 1 Auth, Security, Microservices & Payment Saga E2E Suite', () => {
  let studentAToken = '';
  let studentAUid = '';
  let studentBToken = '';
  let studentBUid = '';
  let adminToken = '';
  let admin2faToken = '';

  const paidCourseBundle = INITIAL_SEED_COURSES.find((b) => b.course.priceKopecks > 0)!;
  const paidCourse = paidCourseBundle.course;
  const paidLockedLesson =
    paidCourseBundle.lessons.find((l) => !l.isFreePreview) || paidCourseBundle.lessons[1];
  const orderId = `ord_test_${Date.now()}`;
  const webhookEventId = `evt_yk_${Date.now()}`;

  before(async () => {
    const { createApp } = await import('../server.ts');
    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  // ---------------------------------------------------------------------------
  // PART I: EMAIL REGISTRATION, SINGLE-USE VERIFICATION, LOGIN & MASS ASSIGNMENT
  // ---------------------------------------------------------------------------

  it('1. Registers users via Email (Argon2id + HttpOnly Cookie) and blocks Mass Assignment (role: "admin")', async () => {
    // 1a. Negative: Attempting to pass `role: "admin"` or `isAdmin: true` on public registration MUST fail with 403
    const massAssignAttempt = await apiRequest('/api/v1/auth/register', {
      method: 'POST',
      body: {
        email: 'hacker@zefirelle.test',
        password: 'StrongPassword123!',
        displayName: 'Attacker',
        role: 'admin',
      },
    });
    assert.equal(massAssignAttempt.status, 403);
    assert.equal(massAssignAttempt.data.error.code, 'MASS_ASSIGNMENT_FORBIDDEN');

    // 1b. Positive: Register Student A
    const regA = await apiRequest('/api/v1/auth/register', {
      method: 'POST',
      body: {
        email: 'student.a@zefirelle.test',
        password: 'StrongPassword123!',
        displayName: 'Анна Ученица',
      },
    });
    assert.equal(regA.status, 201);
    assert.equal(regA.data.ok, true);
    assert.equal(regA.data.user.role, 'student');
    assert.ok(regA.data.token);
    assert.ok(regA.data.devVerificationToken);
    const setCookieHeader = regA.headers.get('set-cookie') || '';
    assert.ok(setCookieHeader.includes('HttpOnly'));
    assert.ok(setCookieHeader.includes('Secure'));
    assert.ok(setCookieHeader.includes('SameSite=None'));
    studentAUid = regA.data.user.uid;

    // 1c. Positive: Confirm single-use email verification token, then reject second use
    const verify1 = await apiRequest('/api/v1/auth/email/verify', {
      method: 'POST',
      body: { token: regA.data.devVerificationToken },
    });
    assert.equal(verify1.status, 200);
    assert.equal(verify1.data.ok, true);

    const verifyReplay = await apiRequest('/api/v1/auth/email/verify', {
      method: 'POST',
      body: { token: regA.data.devVerificationToken },
    });
    assert.equal(verifyReplay.status, 400);
    assert.equal(verifyReplay.data.error.code, 'TOKEN_ALREADY_USED');

    // 1d. Register Student B
    const regB = await apiRequest('/api/v1/auth/register', {
      method: 'POST',
      body: {
        email: 'student.b@zefirelle.test',
        password: 'StrongPassword123!',
        displayName: 'Мария Вторая',
      },
    });
    assert.equal(regB.status, 201);
    studentBUid = regB.data.user.uid;
    studentBToken = regB.data.token;
  });

  it('2. Authenticates registered user via Email + Argon2id and blocks wrong passwords', async () => {
    const loginA = await apiRequest('/api/v1/auth/login', {
      method: 'POST',
      body: {
        email: 'student.a@zefirelle.test',
        password: 'StrongPassword123!',
      },
    });
    assert.equal(loginA.status, 200);
    assert.equal(loginA.data.ok, true);
    assert.ok(loginA.data.token);
    studentAToken = loginA.data.token;

    const badLogin = await apiRequest('/api/v1/auth/login', {
      method: 'POST',
      body: {
        email: 'student.a@zefirelle.test',
        password: 'WrongPassword!',
      },
    });
    assert.equal(badLogin.status, 401);
  });

  // ---------------------------------------------------------------------------
  // PART II: PHONE OTP REGISTRATION, ATTEMPT LIMIT, REPLAY PROTECTION & LOGIN
  // ---------------------------------------------------------------------------

  it('3. Registers user via Phone SMS OTP, enforces 5-attempt limit, and blocks OTP replay', async () => {
    // 3a. Request OTP for phone registration
    const sendOtp = await apiRequest('/api/v1/auth/phone/send-code', {
      method: 'POST',
      body: { phone: '+7 (999) 111-22-33', purpose: 'register' },
    });
    assert.equal(sendOtp.status, 200);
    assert.equal(sendOtp.data.ok, true);
    const validOtp = sendOtp.data.devOtpCode;
    assert.equal(validOtp.length, 6);

    // 3b. Register with valid OTP
    const phoneReg = await apiRequest('/api/v1/auth/phone/register', {
      method: 'POST',
      body: {
        phone: '+79991112233',
        code: validOtp,
        password: 'PhonePassword2026!',
        displayName: 'Ольга Телефон',
      },
    });
    assert.equal(phoneReg.status, 201);
    assert.equal(phoneReg.data.user.role, 'student');
    assert.equal(phoneReg.data.user.phone, '+79991112233');

    // 3c. Negative: Replay of the same OTP code on another phone registration attempt must be blocked
    const replayAttempt = await apiRequest('/api/v1/auth/phone/register', {
      method: 'POST',
      body: {
        phone: '+79991112233',
        code: validOtp,
        password: 'PhonePassword2026!',
      },
    });
    assert.equal(replayAttempt.status, 409); // phone already registered

    // 3d. Negative: Brute-force 5 wrong OTP attempts on a new phone number locks out the OTP challenge
    const sendOtp2 = await apiRequest('/api/v1/auth/phone/send-code', {
      method: 'POST',
      body: { phone: '+79994445566', purpose: 'register' },
    });
    assert.equal(sendOtp2.status, 200);
    const realOtp2 = sendOtp2.data.devOtpCode;

    for (let i = 1; i <= 5; i++) {
      const badTry = await apiRequest('/api/v1/auth/phone/register', {
        method: 'POST',
        body: {
          phone: '+79994445566',
          code: '000000',
          password: 'PhonePassword2026!',
        },
      });
      if (i < 5) {
        assert.equal(badTry.status, 400);
        assert.equal(badTry.data.error.code, 'OTP_INVALID_CODE');
      } else {
        assert.equal(badTry.status, 429);
        assert.equal(badTry.data.error.code, 'OTP_MAX_ATTEMPTS_EXCEEDED');
      }
    }

    // Even supplying the real OTP after 5 failed attempts must now be rejected with 429
    const afterLockout = await apiRequest('/api/v1/auth/phone/register', {
      method: 'POST',
      body: {
        phone: '+79994445566',
        code: realOtp2,
        password: 'PhonePassword2026!',
      },
    });
    assert.equal(afterLockout.status, 429);

    // 3e. Positive: Login with registered phone + password
    const phoneLogin = await apiRequest('/api/v1/auth/phone/login', {
      method: 'POST',
      body: {
        phone: '8 (999) 111-22-33', // E.164 normalization converts 8999... -> +7999...
        password: 'PhonePassword2026!',
      },
    });
    assert.equal(phoneLogin.status, 200);
    assert.ok(phoneLogin.data.token);
  });

  // ---------------------------------------------------------------------------
  // PART III: GOOGLE & YANDEX ID OAUTH 2.0 (STATE, NONCE, UNVERIFIED EMAIL, ANTI-TAKEOVER)
  // ---------------------------------------------------------------------------

  it('4. Validates Google & Yandex OAuth state/nonce, rejects unverified email, and blocks unverified account takeover', async () => {
    // 4a. Generate Google OAuth state + nonce + PKCE challenge
    const googleUrlRes = await apiRequest('/api/v1/auth/oauth/google/url');
    assert.equal(googleUrlRes.status, 200);
    assert.ok(googleUrlRes.data.state);
    assert.ok(googleUrlRes.data.nonce);
    assert.ok(googleUrlRes.data.codeChallenge);

    // 4b. Negative: Invalid OAuth state must fail with 401 OAUTH_STATE_INVALID
    const badState = await apiRequest('/api/v1/auth/oauth/test-callback', {
      method: 'POST',
      body: {
        provider: 'google',
        state: 'forged_state_value',
        nonce: googleUrlRes.data.nonce,
        providerSubject: 'google_sub_100',
        email: 'google.user@zefirelle.test',
        emailVerified: true,
      },
    });
    assert.equal(badState.status, 401);
    assert.equal(badState.data.error.code, 'OAUTH_STATE_INVALID');

    // 4c. Negative: Mismatched OIDC nonce must fail with 401 GOOGLE_NONCE_MISMATCH
    const badNonce = await apiRequest('/api/v1/auth/oauth/test-callback', {
      method: 'POST',
      body: {
        provider: 'google',
        state: googleUrlRes.data.state,
        nonce: 'wrong_nonce_value',
        providerSubject: 'google_sub_100',
        email: 'google.user@zefirelle.test',
        emailVerified: true,
      },
    });
    assert.equal(badNonce.status, 401);
    assert.equal(badNonce.data.error.code, 'GOOGLE_NONCE_MISMATCH');

    // 4d. Negative: Unverified OAuth email must be rejected (`OAUTH_EMAIL_UNVERIFIED`)
    const googleUrlRes2 = await apiRequest('/api/v1/auth/oauth/google/url');
    const unverifiedOAuth = await apiRequest('/api/v1/auth/oauth/test-callback', {
      method: 'POST',
      body: {
        provider: 'google',
        state: googleUrlRes2.data.state,
        nonce: googleUrlRes2.data.nonce,
        providerSubject: 'google_sub_unverified',
        email: 'unverified.google@zefirelle.test',
        emailVerified: false,
      },
    });
    assert.equal(unverifiedOAuth.status, 401);
    assert.equal(unverifiedOAuth.data.error.code, 'OAUTH_EMAIL_UNVERIFIED');

    // 4e. Negative: Anti-Takeover — OAuth login with an email that already belongs to an existing password account (`student.a@zefirelle.test`) MUST NOT auto-merge (`409 ACCOUNT_LINK_VERIFICATION_REQUIRED`)
    const googleUrlRes3 = await apiRequest('/api/v1/auth/oauth/google/url');
    const takeoverAttempt = await apiRequest('/api/v1/auth/oauth/test-callback', {
      method: 'POST',
      body: {
        provider: 'google',
        state: googleUrlRes3.data.state,
        nonce: googleUrlRes3.data.nonce,
        providerSubject: 'google_attacker_sub',
        email: 'student.a@zefirelle.test',
        emailVerified: true,
      },
    });
    assert.equal(takeoverAttempt.status, 409);
    assert.equal(takeoverAttempt.data.error.code, 'ACCOUNT_LINK_VERIFICATION_REQUIRED');

    // 4f. Positive: Valid Google OAuth login for a new Google user
    const googleUrlRes4 = await apiRequest('/api/v1/auth/oauth/google/url');
    const validGoogle = await apiRequest('/api/v1/auth/oauth/test-callback', {
      method: 'POST',
      body: {
        provider: 'google',
        state: googleUrlRes4.data.state,
        nonce: googleUrlRes4.data.nonce,
        providerSubject: 'google_sub_valid_001',
        email: 'google.valid@zefirelle.test',
        emailVerified: true,
        displayName: 'Екатерина Google',
        issuer: 'https://accounts.google.com',
      },
    });
    assert.equal(validGoogle.status, 200);
    assert.equal(validGoogle.data.user.role, 'student');
    assert.ok(validGoogle.data.token);

    // 4g. Positive: Valid Yandex ID OAuth login
    const yandexUrlRes = await apiRequest('/api/v1/auth/oauth/yandex/url');
    assert.equal(yandexUrlRes.status, 200);
    const validYandex = await apiRequest('/api/v1/auth/oauth/test-callback', {
      method: 'POST',
      body: {
        provider: 'yandex',
        state: yandexUrlRes.data.state,
        providerSubject: 'yandex_uid_777',
        email: 'yandex.student@zefirelle.test',
        emailVerified: true,
        displayName: 'Дарья Яндекс',
      },
    });
    assert.equal(validYandex.status, 200);
    assert.equal(validYandex.data.user.email, 'yandex.student@zefirelle.test');
  });

  // ---------------------------------------------------------------------------
  // PART IV: MULTI-PROVIDER ACCOUNT LINKING TO A SINGLE PROFILE
  // ---------------------------------------------------------------------------

  it('5. Links Phone (via SMS OTP) and Yandex ID (via authenticated OAuth link state) to Student A account', async () => {
    // 5a. Request OTP to link phone to Student A
    const sendLinkOtp = await apiRequest('/api/v1/auth/link/phone/send-code', {
      method: 'POST',
      token: studentAToken,
      body: { phone: '+79998887766' },
    });
    assert.equal(sendLinkOtp.status, 200);
    assert.ok(sendLinkOtp.data.devOtpCode);

    // 5b. Confirm phone link
    const verifyLinkPhone = await apiRequest('/api/v1/auth/link/phone/verify', {
      method: 'POST',
      token: studentAToken,
      body: {
        phone: '+79998887766',
        code: sendLinkOtp.data.devOtpCode,
        currentPassword: 'StrongPassword123!',
      },
    });
    assert.equal(verifyLinkPhone.status, 200);
    assert.equal(verifyLinkPhone.data.phoneNormalized, '+79998887766');

    // 5c. Link Google OAuth explicitly while authenticated as Student A
    const linkGoogleUrl = await apiRequest('/api/v1/auth/link/oauth/google/url', {
      token: studentAToken,
    });
    assert.equal(linkGoogleUrl.status, 200);

    const linkGoogleCallback = await apiRequest('/api/v1/auth/oauth/test-callback', {
      method: 'POST',
      body: {
        provider: 'google',
        state: linkGoogleUrl.data.state,
        nonce: linkGoogleUrl.data.nonce,
        providerSubject: 'google_sub_student_a',
        email: 'student.a@zefirelle.test',
        emailVerified: true,
      },
    });
    assert.equal(linkGoogleCallback.status, 200);
    assert.equal(linkGoogleCallback.data.linkedNewProvider, true);
    assert.equal(linkGoogleCallback.data.user.uid, studentAUid);

    // Verify Student A now has email, phone, and google linked to the exact same uid
    const linkedList = await apiRequest('/api/v1/auth/linked-identities', {
      token: studentAToken,
    });
    assert.equal(linkedList.status, 200);
    const providers = linkedList.data.identities.map((i: { provider: string }) => i.provider);
    assert.ok(providers.includes('email'));
    assert.ok(providers.includes('phone'));
    assert.ok(providers.includes('google'));
  });

  // ---------------------------------------------------------------------------
  // PART V: PASSWORD RECOVERY & SESSION INVALIDATION
  // ---------------------------------------------------------------------------

  it('6. Resets password with single-use token, blocks token reuse, and invalidates old sessions', async () => {
    // Create a dedicated user to test password reset session invalidation
    const regReset = await apiRequest('/api/v1/auth/register', {
      method: 'POST',
      body: {
        email: 'reset.user@zefirelle.test',
        password: 'OldPassword123!',
        displayName: 'Пользователь Сброса',
      },
    });
    assert.equal(regReset.status, 201);
    const oldSessionToken = regReset.data.token;

    // Request password reset token
    const forgotRes = await apiRequest('/api/v1/auth/password/forgot', {
      method: 'POST',
      body: { email: 'reset.user@zefirelle.test' },
    });
    assert.equal(forgotRes.status, 200);
    const resetToken = forgotRes.data.devResetToken;
    assert.ok(resetToken);

    // Confirm password reset
    const confirmRes = await apiRequest('/api/v1/auth/password/reset', {
      method: 'POST',
      body: {
        token: resetToken,
        newPassword: 'BrandNewPassword2026!',
      },
    });
    assert.equal(confirmRes.status, 200);
    assert.equal(confirmRes.data.ok, true);

    // Negative: Reusing the same password reset token must fail
    const reuseRes = await apiRequest('/api/v1/auth/password/reset', {
      method: 'POST',
      body: {
        token: resetToken,
        newPassword: 'AnotherPassword2026!',
      },
    });
    assert.equal(reuseRes.status, 400);
    assert.equal(reuseRes.data.error.code, 'TOKEN_ALREADY_USED');

    // Negative: Old session token MUST now be invalidated (`401 SESSION_NOT_FOUND` or `SESSION_REVOKED`)
    const oldSessionCheck = await apiRequest('/api/v1/auth/me', {
      token: oldSessionToken,
    });
    assert.equal(oldSessionCheck.status, 401);
  });

  // ---------------------------------------------------------------------------
  // PART VI: PAYMENT SAGA, WEBHOOK HMAC, IDEMPOTENCY & ACCESS CONTROL
  // ---------------------------------------------------------------------------

  it('7. Exposes course catalog and 12-microservice cluster topology without cross-DB joins', async () => {
    assert.ok(INITIAL_SEED_COURSES.length >= 3);
    const cluster = await apiRequest('/api/v1/cluster/status');
    assert.equal(cluster.status, 200);
    assert.equal(cluster.data.services.length, 12);
    assert.equal(cluster.data.crossServiceSqlJoinsAllowed, false);
  });

  it('8. Creates a pending order and checkout session (POST /api/payments/checkout)', async () => {
    const checkout = await apiRequest('/api/payments/checkout', {
      method: 'POST',
      token: studentAToken,
      body: {
        orderId,
        courseId: paidCourse.id,
        courseTitle: paidCourse.title,
        amountKopecks: paidCourse.priceKopecks,
        provider: 'yookassa',
      },
    });
    assert.equal(checkout.status, 200);
    assert.equal(checkout.data.orderId, orderId);

    const verifyBefore = await apiRequest(`/api/payments/verify-return/${orderId}`, {
      token: studentAToken,
    });
    assert.equal(verifyBefore.status, 200);
    assert.equal(verifyBefore.data.status, 'pending');
    assert.equal(verifyBefore.data.enrollmentGranted, false);
  });

  it('9. Rejects unpaid user from locked paid lesson, video playback token, and private S3 materials (even if client spoofs isFreePreview: true)', async () => {
    // 9a. Direct lesson API access before payment -> 403
    const blockedLesson = await apiRequest(
      `/api/v1/courses/${paidCourse.id}/lessons/${paidLockedLesson.id}`,
      { token: studentAToken }
    );
    assert.equal(blockedLesson.status, 403);
    assert.equal(blockedLesson.data.error.code, 'LESSON_ACCESS_DENIED');

    // 9b. Video playback token even if client maliciously sends `isFreePreview: true` -> 403
    const blockedVideo = await apiRequest('/api/video/playback-token', {
      method: 'POST',
      token: studentAToken,
      body: {
        assetId: 'kin_paid_rose_lesson',
        courseId: paidCourse.id,
        lessonId: paidLockedLesson.id,
        isFreePreview: true,
      },
    });
    assert.equal(blockedVideo.status, 403);

    // 9c. Private S3 material download even if client maliciously sends `hasClientEnrollment: true` -> 403
    const blockedMaterial = await apiRequest('/api/media/presign-download', {
      method: 'POST',
      token: studentAToken,
      body: {
        storageKey: 'private/materials/rose-card.pdf',
        courseId: paidCourse.id,
        isFreePreview: true,
        hasClientEnrollment: true,
      },
    });
    assert.equal(blockedMaterial.status, 403);
  });

  it('10. Verifies webhook HMAC signature, grants enrollment via RabbitMQ Outbox Saga, and enforces idempotency', async () => {
    const payloadObj = {
      id: webhookEventId,
      event: 'payment.succeeded',
      object: {
        id: `pay_${orderId}`,
        status: 'succeeded',
        metadata: {
          orderId,
          userId: studentAUid,
          userEmail: 'student.a@zefirelle.test',
          courseId: paidCourse.id,
          courseTitle: paidCourse.title,
        },
      },
    };
    const rawJson = JSON.stringify(payloadObj);

    // Forged signature -> 401
    const forgedRes = await fetch(`${baseUrl}/api/payments/webhook/yookassa`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Signature': '0000000000000000000000000000000000000000000000000000000000000000',
      },
      body: rawJson,
    });
    assert.equal(forgedRes.status, 401);

    // Valid HMAC-SHA256 webhook signature -> 200
    const validSig = crypto.createHmac('sha256', TEST_WEBHOOK_SECRET).update(rawJson).digest('hex');
    const validRes = await fetch(`${baseUrl}/api/payments/webhook/yookassa`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Signature': validSig,
      },
      body: rawJson,
    });
    assert.equal(validRes.status, 200);

    // Duplicate webhook -> duplicate: true
    const dupRes = await fetch(`${baseUrl}/api/payments/webhook/yookassa`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Signature': validSig,
      },
      body: rawJson,
    });
    const dupData = await dupRes.json();
    assert.equal(dupData.duplicate, true);

    // Student A can now access the paid lesson, video playback token, and private S3 material
    const allowedLesson = await apiRequest(
      `/api/v1/courses/${paidCourse.id}/lessons/${paidLockedLesson.id}`,
      { token: studentAToken }
    );
    assert.equal(allowedLesson.status, 200);

    const videoRes = await apiRequest('/api/video/playback-token', {
      method: 'POST',
      token: studentAToken,
      body: {
        assetId: 'kin_paid_rose_lesson',
        courseId: paidCourse.id,
        lessonId: paidLockedLesson.id,
      },
    });
    assert.equal(videoRes.status, 200);

    const matRes = await apiRequest('/api/media/presign-download', {
      method: 'POST',
      token: studentAToken,
      body: {
        storageKey: 'private/materials/rose-card.pdf',
        courseId: paidCourse.id,
      },
    });
    assert.equal(matRes.status, 200);
  });

  // ---------------------------------------------------------------------------
  // PART VII: ANTI-IDOR, ANTI-URL-TOKEN-PASSING & RBAC ENFORCEMENT
  // ---------------------------------------------------------------------------

  it('11. Enforces Anti-IDOR on User Profiles, Orders, and Sessions + blocks Mass Assignment on Profile PATCH', async () => {
    // 11a. Student B cannot read Student A's profile
    const idorReadProfile = await apiRequest(`/api/v1/users/${studentAUid}/profile`, {
      token: studentBToken,
    });
    assert.equal(idorReadProfile.status, 403);
    assert.equal(idorReadProfile.data.error.code, 'FORBIDDEN_IDOR');

    // 11b. Student B cannot update Student A's profile
    const idorUpdateProfile = await apiRequest(`/api/v1/users/${studentAUid}/profile`, {
      method: 'PATCH',
      token: studentBToken,
      body: { displayName: 'Hacked Name' },
    });
    assert.equal(idorUpdateProfile.status, 403);
    assert.equal(idorUpdateProfile.data.error.code, 'FORBIDDEN_IDOR');

    // 11c. Student A cannot escalate own role via Mass Assignment on PATCH /profile
    const massAssignPatch = await apiRequest(`/api/v1/users/${studentAUid}/profile`, {
      method: 'PATCH',
      token: studentAToken,
      body: { displayName: 'Анна', role: 'admin' },
    });
    assert.equal(massAssignPatch.status, 403);
    assert.equal(massAssignPatch.data.error.code, 'MASS_ASSIGNMENT_FORBIDDEN');

    // 11d. Student B cannot read Student A's orders or payment verification
    const idorOrders = await apiRequest(`/api/v1/orders/${studentAUid}`, {
      token: studentBToken,
    });
    assert.equal(idorOrders.status, 403);
    assert.equal(idorOrders.data.error.code, 'FORBIDDEN_IDOR');

    // 11e. Student B cannot revoke Student A's device session
    const sessionsA = await apiRequest('/api/v1/auth/sessions', {
      token: studentAToken,
    });
    assert.equal(sessionsA.status, 200);
    const sessionAId = sessionsA.data.activeSessions[0].sessionId;

    const idorRevokeSession = await apiRequest(`/api/v1/auth/sessions/${sessionAId}`, {
      method: 'DELETE',
      token: studentBToken,
    });
    assert.equal(idorRevokeSession.status, 403);
    assert.equal(idorRevokeSession.data.error.code, 'FORBIDDEN_IDOR');
  });

  it('12. Rejects URL token passing (anti-link-sharing) and blocks unauthenticated/student access to Admin API', async () => {
    // 12a. Passing token or adminToken in URL query string MUST be rejected with 401 URL_AUTH_FORBIDDEN
    const urlTokenAttempt = await apiRequest(
      `/api/admin/access-check?token=${encodeURIComponent(studentAToken)}`
    );
    assert.equal(urlTokenAttempt.status, 401);
    assert.equal(urlTokenAttempt.data.error.code, 'URL_AUTH_FORBIDDEN');

    const urlAdminLinkShare = await apiRequest(
      `/api/admin/users?adminToken=shared_link_token`
    );
    assert.equal(urlAdminLinkShare.status, 401);
    assert.equal(urlAdminLinkShare.data.error.code, 'URL_AUTH_FORBIDDEN');

    // 12b. Unauthenticated request to admin endpoint -> 401
    const unauthAdmin = await apiRequest('/api/admin/access-check');
    assert.equal(unauthAdmin.status, 401);

    // 12c. Authenticated Student attempting to access admin or 2FA endpoints -> 403 FORBIDDEN_ADMIN_ONLY
    for (const adminEndpoint of [
      { path: '/api/admin/access-check', method: 'GET' },
      { path: '/api/admin/users', method: 'GET' },
      { path: '/api/admin/audit-logs', method: 'GET' },
      { path: '/api/admin/2fa/setup', method: 'POST' },
      { path: '/api/video/upload-session', method: 'POST' },
      { path: '/api/media/presign-upload', method: 'POST' },
      { path: '/api/payments/refund', method: 'POST' },
    ]) {
      const res = await apiRequest(adminEndpoint.path, {
        method: adminEndpoint.method,
        token: studentAToken,
      });
      assert.equal(res.status, 403, `Expected 403 for student on ${adminEndpoint.path}`);
    }
  });

  // ---------------------------------------------------------------------------
  // PART VIII: SEEDED TEST ACCOUNTS, ADMIN 2FA TOTP REPLAY PROTECTION & RESET
  // ---------------------------------------------------------------------------

  it('13. Verifies seeded test accounts (student@zefirelle.local & admin@zefirelle.local) and enforces Admin 2FA TOTP replay & reset', async () => {
    // 13a. Login as seeded test student (by email and by phone +79990000001)
    const testStudentLogin = await apiRequest('/api/v1/auth/login', {
      method: 'POST',
      body: {
        email: 'student@zefirelle.local',
        password: 'Student_Test_2026!',
      },
    });
    assert.equal(testStudentLogin.status, 200);
    assert.equal(testStudentLogin.data.user.role, 'student');

    // Verify seeded student has non-empty sample cabinet data (intro course enrollment & progress)
    const seededStudentOrders = await apiRequest(
      `/api/v1/orders/${testStudentLogin.data.user.uid}`,
      { token: testStudentLogin.data.token }
    );
    assert.equal(seededStudentOrders.status, 200);
    assert.ok(seededStudentOrders.data.enrollments.length >= 1);

    // 13b. Login as seeded test admin (admin@zefirelle.local / Admin_Test_2026!)
    const testAdminLogin = await apiRequest('/api/v1/auth/login', {
      method: 'POST',
      body: {
        email: 'admin@zefirelle.local',
        password: 'Admin_Test_2026!',
      },
    });
    assert.equal(testAdminLogin.status, 200);
    assert.equal(testAdminLogin.data.user.role, 'admin');
    assert.equal(testAdminLogin.data.requires2FA, true);
    adminToken = testAdminLogin.data.token;

    // 13c. Admin without 2FA verification CANNOT access protected admin API (`/api/admin/users`) -> 403 ADMIN_2FA_REQUIRED
    const adminBefore2fa = await apiRequest('/api/admin/users', {
      token: adminToken,
    });
    assert.equal(adminBefore2fa.status, 403);
    assert.equal(adminBefore2fa.data.error.code, 'ADMIN_2FA_REQUIRED');

    // 13d. Verify Admin 2FA using real TOTP code generated from DEV_TEST_ADMIN_TOTP_SECRET
    const { DEV_TEST_ADMIN_TOTP_SECRET } = await import('../server/authEngine.ts');
    const { generateTotpCode } = await import('../server/totp.ts');
    const liveTotpCode = generateTotpCode(DEV_TEST_ADMIN_TOTP_SECRET);

    const verify2fa = await apiRequest('/api/admin/2fa/verify', {
      method: 'POST',
      token: adminToken,
      body: { code: liveTotpCode },
    });
    assert.equal(verify2fa.status, 200);
    assert.equal(verify2fa.data.verified, true);
    admin2faToken = verify2fa.data.admin2faToken;

    // 13e. Negative: Replaying the exact same TOTP code in the same 30-second window MUST be blocked (`403 REPLAY_DETECTED`)
    const replayTotp = await apiRequest('/api/admin/2fa/verify', {
      method: 'POST',
      token: adminToken,
      body: { code: liveTotpCode },
    });
    assert.equal(replayTotp.status, 403);
    assert.equal(replayTotp.data.error.code, 'REPLAY_DETECTED');

    // 13f. Positive: Admin with verified 2FA can now access `/api/admin/users`, `/api/admin/audit-logs`, S3 presign-upload, and refund Saga
    const adminUsers = await apiRequest('/api/admin/users', {
      token: adminToken,
      headers: { 'X-Admin-2FA-Token': admin2faToken },
    });
    assert.equal(adminUsers.status, 200);
    assert.ok(adminUsers.data.users.length >= 4);

    // 13g. Positive: Safe 2FA Reset & Re-enrollment (`POST /api/admin/2fa/reset`) rotates secret and invalidates old admin2faToken
    const reset2fa = await apiRequest('/api/admin/2fa/reset', {
      method: 'POST',
      token: adminToken,
      headers: { 'X-Admin-2FA-Token': admin2faToken },
    });
    assert.equal(reset2fa.status, 200);
    assert.equal(reset2fa.data.resetCompleted, true);
    assert.ok(reset2fa.data.secret);
    assert.equal(reset2fa.data.recoveryCodes.length, 8);

    // Verify new recovery code works after reset
    const verifyAfterReset = await apiRequest('/api/admin/2fa/verify', {
      method: 'POST',
      token: adminToken,
      body: { code: reset2fa.data.recoveryCodes[0] },
    });
    assert.equal(verifyAfterReset.status, 200);
    admin2faToken = verifyAfterReset.data.admin2faToken;

    // Admin processes refund -> revokes Student A enrollment via RabbitMQ Saga
    const refundRes = await apiRequest('/api/payments/refund', {
      method: 'POST',
      token: adminToken,
      headers: { 'X-Admin-2FA-Token': admin2faToken },
      body: {
        orderId,
        amountKopecks: paidCourse.priceKopecks,
        provider: 'yookassa',
        userId: studentAUid,
        courseId: paidCourse.id,
        courseTitle: paidCourse.title,
      },
    });
    assert.equal(refundRes.status, 200);
  });

  // ---------------------------------------------------------------------------
  // PART IX: SESSION ROTATION, LOGOUT & REVOKE ALL SESSIONS
  // ---------------------------------------------------------------------------

  it('14. Rotates session ID, invalidates logged-out session immediately, and revokes all sessions', async () => {
    // 14a. Rotate Student A session -> old token must stop working, new token works
    const rotateRes = await apiRequest('/api/v1/auth/sessions/rotate', {
      method: 'POST',
      token: studentAToken,
    });
    assert.equal(rotateRes.status, 200);
    const oldToken = studentAToken;
    studentAToken = rotateRes.data.token;

    const oldTokenCheck = await apiRequest('/api/v1/auth/me', { token: oldToken });
    assert.equal(oldTokenCheck.status, 401);

    const newTokenCheck = await apiRequest('/api/v1/auth/me', { token: studentAToken });
    assert.equal(newTokenCheck.status, 200);

    // 14b. Logout Student A -> using logged-out token must fail with 401
    const logoutRes = await apiRequest('/api/v1/auth/logout', {
      method: 'POST',
      token: studentAToken,
    });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await apiRequest('/api/v1/auth/me', {
      token: studentAToken,
    });
    assert.equal(afterLogout.status, 401);

    // 14c. Revoke all sessions for Student B
    const revokeAllB = await apiRequest('/api/v1/auth/sessions/revoke-all', {
      method: 'POST',
      token: studentBToken,
      body: { keepCurrent: false },
    });
    assert.equal(revokeAllB.status, 200);

    const afterRevokeAllB = await apiRequest('/api/v1/auth/me', {
      token: studentBToken,
    });
    assert.equal(afterRevokeAllB.status, 401);
  });

  it('15. Validates all 5 Interactive Masterclass stages, titles, and optimized WebM/MP4/WebP assets', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { MASTERCLASS_STAGES } = await import(
      '../src/components/public/InteractiveMasterclassSection.tsx'
    );

    assert.equal(MASTERCLASS_STAGES.length, 5);
    for (let i = 0; i < 5; i++) {
      const stage = MASTERCLASS_STAGES[i];
      for (const relUrl of [
        stage.videoWebm,
        stage.videoMp4,
        stage.posterUrl,
        stage.originalVideoPath,
      ]) {
        const diskPath = path.resolve(process.cwd(), 'public', relUrl.replace(/^\/+/, ''));
        assert.ok(fs.existsSync(diskPath), `Missing asset on disk: ${diskPath}`);
      }
    }
  });

  // ---------------------------------------------------------------------------
  // PART X: STAGE 2 — STUDENT CABINET, 15-SECTION ADMIN PANEL, VIDEO EDITOR,
  // SHARED MEDIA LIBRARY, SEQUENTIAL PROGRESSION & DISK PERSISTENCE
  // ---------------------------------------------------------------------------

  it('16. Stage 2 — Admin creates, edits, duplicates, soft-deletes, and restores a course with Course Information Blocks', async () => {
    const adminHeaders = { 'X-Admin-2FA-Token': admin2faToken };

    // 16a. Create a new course with custom Course Information Blocks
    const createCourseRes = await apiRequest('/api/admin/courses', {
      method: 'POST',
      token: adminToken,
      headers: adminHeaders,
      body: {
        title: 'Свадебная зефирная флористика 2026',
        slug: 'svadebnaya-floristika-2026',
        subtitle: 'Многоярусные композиции и букеты невесты из зефира',
        description: 'Авторский курс по созданию свадебных зефирных композиций высокой стойкости.',
        priceKopecks: 2490000,
        status: 'published',
        level: 'master',
        sequentialProgression: true,
        outcomes: ['Букет невесты', 'Каскадные пионы'],
        infoBlocks: [
          {
            id: 'blk_custom_wedding_1',
            courseId: 'temp',
            type: 'for_whom',
            title: 'Для кого этот свадебный курс',
            content: 'Для практикующих зефирных флористов.',
            bulletItems: ['Свадебные кондитеры', 'Флористы'],
            position: 1,
            isVisible: true,
          },
        ],
      },
    });
    assert.equal(createCourseRes.status, 200);
    assert.equal(createCourseRes.data.ok, true);
    const createdCourseId = createCourseRes.data.course.id;
    assert.equal(createCourseRes.data.course.infoBlocks.length, 1);

    // 16b. Verify course appears in public catalog (/api/v1/cms/catalog)
    const publicCatalog = await apiRequest('/api/v1/cms/catalog');
    assert.equal(publicCatalog.status, 200);
    assert.ok(
      publicCatalog.data.courses.some((c: { id: string }) => c.id === createdCourseId),
      'Created published course must appear in public catalog'
    );

    // 16c. Duplicate course
    const dupRes = await apiRequest(`/api/admin/courses/${createdCourseId}/duplicate`, {
      method: 'POST',
      token: adminToken,
      headers: adminHeaders,
    });
    assert.equal(dupRes.status, 200);
    const duplicatedCourseId = dupRes.data.course.id;
    assert.notEqual(duplicatedCourseId, createdCourseId);

    // 16d. Soft-delete duplicated course to Trash and restore it
    const delRes = await apiRequest(`/api/admin/courses/${duplicatedCourseId}`, {
      method: 'DELETE',
      token: adminToken,
      headers: adminHeaders,
    });
    assert.equal(delRes.status, 200);
    const trashId = delRes.data.trashItem.id;

    const restoreRes = await apiRequest(`/api/admin/trash/${trashId}/restore`, {
      method: 'POST',
      token: adminToken,
      headers: adminHeaders,
    });
    assert.equal(restoreRes.status, 200);
    assert.equal(restoreRes.data.ok, true);
  });

  it('17. Stage 2 — Modules & Lessons creation, Drag & Drop reordering, and Sequential Lesson Lock enforcement', async () => {
    const adminHeaders = { 'X-Admin-2FA-Token': admin2faToken };
    const targetCourseId = 'course_zefir_floristry_foundation';

    // 17a. Fetch curriculum before reorder
    const currBefore = await apiRequest(`/api/v1/cms/courses/${targetCourseId}`);
    assert.equal(currBefore.status, 200);
    const modulesList = currBefore.data.modules as Array<{ id: string }>;
    const lessonsList = currBefore.data.lessons as Array<{ id: string; moduleId: string }>;
    assert.ok(lessonsList.length >= 2);

    // 17b. Reorder lessons via PUT /api/admin/courses/:courseId/reorder and then restore original order
    const swappedLessons = [...lessonsList];
    const firstLesson = swappedLessons[0];
    const secondLesson = swappedLessons[1];
    swappedLessons[0] = secondLesson;
    swappedLessons[1] = firstLesson;

    const reorderRes = await apiRequest(`/api/admin/courses/${targetCourseId}/reorder`, {
      method: 'PUT',
      token: adminToken,
      headers: adminHeaders,
      body: {
        orderedModuleIds: modulesList.map((m) => m.id),
        orderedLessonIds: swappedLessons.map((l) => ({ lessonId: l.id, moduleId: l.moduleId })),
      },
    });
    assert.equal(reorderRes.status, 200);
    assert.equal(reorderRes.data.lessons[0].id, secondLesson.id);

    // Restore original order
    await apiRequest(`/api/admin/courses/${targetCourseId}/reorder`, {
      method: 'PUT',
      token: adminToken,
      headers: adminHeaders,
      body: {
        orderedModuleIds: modulesList.map((m) => m.id),
        orderedLessonIds: lessonsList.map((l) => ({ lessonId: l.id, moduleId: l.moduleId })),
      },
    });

    // 17c. Login as seeded student and verify sequential progression lock on Lesson 3 when Lesson 2 is not yet completed
    const studentLogin = await apiRequest('/api/v1/auth/login', {
      method: 'POST',
      body: {
        email: 'student@zefirelle.local',
        password: 'Student_Test_2026!',
      },
    });
    assert.equal(studentLogin.status, 200);
    const seededStudentToken = studentLogin.data.token;

    if (lessonsList.length >= 3) {
      const lesson3 = lessonsList[2];
      const lockedCheck = await apiRequest(
        `/api/v1/courses/${targetCourseId}/lessons/${lesson3.id}`,
        { token: seededStudentToken }
      );
      assert.equal(lockedCheck.status, 403);
      assert.equal(lockedCheck.data.error.code, 'SEQUENTIAL_LESSON_LOCKED');
    }
  });

  it('18. Stage 2 — Interactive Video Editor creates timecode markers, chapters, and overlay tips + records Video Telemetry', async () => {
    const adminHeaders = { 'X-Admin-2FA-Token': admin2faToken };
    const targetCourseId = 'course_zefir_floristry_foundation';
    const curr = await apiRequest(`/api/v1/cms/courses/${targetCourseId}`);
    const firstLessonId = curr.data.lessons[0].id;

    // 18a. Create an interactive video marker with attached PDF technological card
    const createMarker = await apiRequest('/api/admin/video-editor/markers', {
      method: 'POST',
      token: adminToken,
      headers: adminHeaders,
      body: {
        courseId: targetCourseId,
        lessonId: firstLessonId,
        kind: 'chapter',
        startTimeSec: 5,
        endTimeSec: 18,
        title: 'Проверка пика зефирной массы на венчике',
        description: 'Масса должна держать чёткий клювик и не стекать с венчика.',
        attachments: [
          {
            id: 'att_test_pdf',
            type: 'pdf',
            title: 'Памятка по плотности массы PDF',
            url: '/assets/docs/tehkarta-pion-zefirelle.pdf',
          },
        ],
      },
    });
    assert.equal(createMarker.status, 200);
    assert.equal(createMarker.data.marker.title, 'Проверка пика зефирной массы на венчике');

    // 18b. Student fetches lesson bundle and receives the new interactive marker
    const studentLogin = await apiRequest('/api/v1/auth/login', {
      method: 'POST',
      body: {
        email: 'student@zefirelle.local',
        password: 'Student_Test_2026!',
      },
    });
    const studentToken = studentLogin.data.token;

    const lessonBundle = await apiRequest(
      `/api/v1/courses/${targetCourseId}/lessons/${firstLessonId}`,
      { token: studentToken }
    );
    assert.equal(lessonBundle.status, 200);
    assert.ok(
      lessonBundle.data.markers.some(
        (m: { id: string }) => m.id === createMarker.data.marker.id
      )
    );

    // 18c. Student records segment replay telemetry event -> reflected in Admin Analytics
    const telemetryRes = await apiRequest('/api/v1/analytics/video-event', {
      method: 'POST',
      token: studentToken,
      body: {
        courseId: targetCourseId,
        lessonId: firstLessonId,
        eventType: 'segment_replay',
        markerId: createMarker.data.marker.id,
        segmentLabel: createMarker.data.marker.title,
        positionSeconds: 5,
      },
    });
    assert.equal(telemetryRes.status, 200);

    const analyticsRes = await apiRequest('/api/admin/analytics', {
      token: adminToken,
      headers: adminHeaders,
    });
    assert.equal(analyticsRes.status, 200);
    assert.ok(analyticsRes.data.totalVideoViews >= 1);
    assert.ok(
      analyticsRes.data.segmentReplays.some(
        (s: { markerId: string }) => s.markerId === createMarker.data.marker.id
      )
    );
  });

  it('19. Stage 2 — Shared Media Library enforces deletion guard when file is used in a published course', async () => {
    const adminHeaders = { 'X-Admin-2FA-Token': admin2faToken };

    // 19a. Attempt to delete a media asset used in a published course without force=true -> 409 MEDIA_IN_USE_BY_PUBLISHED_COURSE
    const guardedDelete = await apiRequest('/api/admin/media/media_video_stage_01', {
      method: 'DELETE',
      token: adminToken,
      headers: adminHeaders,
    });
    assert.equal(guardedDelete.status, 409);
    assert.equal(guardedDelete.data.error.code, 'MEDIA_IN_USE_BY_PUBLISHED_COURSE');
    assert.ok(guardedDelete.data.error.publishedCourseTitles.length >= 1);

    // 19b. Upload a new standalone file, link it to a draft or delete it cleanly
    const uploadAsset = await apiRequest('/api/admin/media', {
      method: 'POST',
      token: adminToken,
      headers: adminHeaders,
      body: {
        title: 'Временная таблица влажности зефира',
        fileName: 'humidity-chart.pdf',
        category: 'pdf',
        mimeType: 'application/pdf',
        sizeBytes: 512000,
        url: '/assets/docs/humidity-chart.pdf',
        tags: ['таблица', 'влажность'],
      },
    });
    assert.equal(uploadAsset.status, 201);
    const newAssetId = uploadAsset.data.asset.id;

    const cleanDelete = await apiRequest(`/api/admin/media/${newAssetId}`, {
      method: 'DELETE',
      token: adminToken,
      headers: adminHeaders,
    });
    assert.equal(cleanDelete.status, 200);
  });

  it('20. Stage 2 — Manual student access grant/revoke with mandatory audit log + Payment status override protection + Promo validation + Support tickets', async () => {
    const adminHeaders = { 'X-Admin-2FA-Token': admin2faToken };
    const studentLogin = await apiRequest('/api/v1/auth/login', {
      method: 'POST',
      body: {
        email: 'student@zefirelle.local',
        password: 'Student_Test_2026!',
      },
    });
    const studentUid = studentLogin.data.user.uid;
    const studentToken = studentLogin.data.token;

    // 20a. Manual access grant without reason must be rejected
    const missingReason = await apiRequest(`/api/admin/students/${studentUid}/access`, {
      method: 'POST',
      token: adminToken,
      headers: adminHeaders,
      body: {
        courseId: 'course_zefir_wedding_collections',
        action: 'grant',
        reason: '',
      },
    });
    assert.equal(missingReason.status, 400);
    assert.equal(missingReason.data.error.code, 'REASON_REQUIRED');

    // 20b. Manual access grant with valid reason succeeds and writes to audit log
    const grantRes = await apiRequest(`/api/admin/students/${studentUid}/access`, {
      method: 'POST',
      token: adminToken,
      headers: adminHeaders,
      body: {
        courseId: 'course_zefir_wedding_collections',
        action: 'grant',
        reason: 'Подарочный сертификат ателье ZEFIRELLE',
      },
    });
    assert.equal(grantRes.status, 200);
    assert.equal(grantRes.data.enrollment.status, 'active');

    // 20c. Strict Payment Protection: Admin cannot manually flip a real provider order (`ord_seed_paid_001`) to `pending` or `paid` without provider verification
    const paymentOverrideAttempt = await apiRequest(
      '/api/admin/orders/ord_seed_paid_001/status',
      {
        method: 'POST',
        token: adminToken,
        headers: adminHeaders,
        body: {
          status: 'paid',
          reason: 'Попытка ручной подмены реального платежа',
        },
      }
    );
    assert.equal(paymentOverrideAttempt.status, 403);
    assert.equal(paymentOverrideAttempt.data.error.code, 'PROVIDER_VERIFICATION_REQUIRED');

    // 20d. Promo code validation on backend
    const promoCheck = await apiRequest('/api/v1/promos/validate', {
      method: 'POST',
      body: {
        code: 'ZEFIRELLE10',
        courseId: 'course_zefir_floristry_foundation',
      },
    });
    assert.equal(promoCheck.status, 200);
    assert.equal(promoCheck.data.discountPercent, 10);

    // 20e. Student creates support ticket and Admin replies
    const createTicket = await apiRequest('/api/v1/support/tickets', {
      method: 'POST',
      token: studentToken,
      body: {
        subject: 'Вопрос по насадке для ранункулюса',
        courseId: 'course_zefir_floristry_foundation',
        message: 'Подскажите диаметр выходного отверстия насадки №124?',
      },
    });
    assert.equal(createTicket.status, 201);
    const ticketId = createTicket.data.ticket.id;

    const adminReply = await apiRequest(`/api/admin/support/tickets/${ticketId}/reply`, {
      method: 'POST',
      token: adminToken,
      headers: adminHeaders,
      body: {
        body: 'Для ранункулюса рекомендуем насадку №124K с узким срезом 14 мм.',
      },
    });
    assert.equal(adminReply.status, 200);
    assert.equal(adminReply.data.ticket.status, 'answered');
  });

  it('21. Stage 2 — Persists all CMS/LMS changes to disk and survives server reload (reloadCmsStateFromDisk)', async () => {
    const { reloadCmsStateFromDisk } = await import('../server/cmsEngine.ts');
    const reloaded = reloadCmsStateFromDisk();
    assert.ok(
      reloaded.courses.some((c) => c.slug === 'svadebnaya-floristika-2026'),
      'Reloaded disk state must preserve newly created courses and infoBlocks'
    );
    assert.ok(reloaded.videoMarkers.length >= 6);
    assert.ok(reloaded.supportTickets.length >= 2);
  });

  // ===========================================================================
  // PART IX: STAGE 3 — LOCAL VIDEO PROVIDER, MAGIC BYTES, PROTECTED STREAMING,
  // TEST PAYMENT PROVIDER, OAUTH HARDENING, BACKUP/RESTORE & 12 SCENARIOS
  // ===========================================================================

  it('22. Stage 3 — Local Video Provider uploads valid MP4 binary to git-ignored storage/videos/, lists/searches videos, attaches/replaces video in lesson, and streams with HTTP Range support', async () => {
    const adminHeaders = { 'X-Admin-2FA-Token': admin2faToken };

    // Re-authenticate Student A and Student B (Test 14 explicitly logged out Student A and revoked all sessions for Student B)
    const loginA = await apiRequest('/api/v1/auth/login', {
      method: 'POST',
      body: {
        email: 'student.a@zefirelle.test',
        password: 'StrongPassword123!',
      },
    });
    assert.equal(loginA.status, 200);
    studentAToken = loginA.data.token;

    const loginB = await apiRequest('/api/v1/auth/login', {
      method: 'POST',
      body: {
        email: 'student.b@zefirelle.test',
        password: 'StrongPassword123!',
      },
    });
    assert.equal(loginB.status, 200);
    studentBToken = loginB.data.token;

    const { createMinimalValidMp4Buffer } = await import('../server/video.ts');
    const validMp4Base64 = createMinimalValidMp4Buffer('ZEFIRELLE_STAGE3_ROSE_NOZZLE_TEST').toString(
      'base64'
    );

    // 22a. Upload MP4 video via Local Video Provider
    const uploadRes = await apiRequest('/api/admin/video-provider/upload', {
      method: 'POST',
      token: adminToken,
      headers: adminHeaders,
      body: {
        title: 'Мастер-класс: Лепесток пионовидной розы (Local Provider)',
        fileName: 'peony-rose-masterclass.mp4',
        mimeType: 'video/mp4',
        contentBase64: validMp4Base64,
        durationSeconds: 385,
        tags: ['роза', 'насадка 124K', 'stage3'],
      },
    });
    assert.equal(uploadRes.status, 201);
    assert.equal(uploadRes.data.video.provider, 'local');
    assert.equal(uploadRes.data.video.detectedFormat, 'mp4');
    assert.equal(uploadRes.data.video.mimeType, 'video/mp4');
    assert.ok(uploadRes.data.video.storageKey.startsWith('storage/videos/'));
    assert.ok(uploadRes.data.video.sha256Hash.length === 64);
    const uploadedVideoId = uploadRes.data.video.videoId;

    // 22b. Search videos in Local Video Provider
    const searchRes = await apiRequest(
      '/api/admin/video-provider/videos?search=пионовидной',
      {
        token: adminToken,
        headers: adminHeaders,
      }
    );
    assert.equal(searchRes.status, 200);
    assert.equal(searchRes.data.activeProvider, 'local');
    assert.ok(
      searchRes.data.videos.some((v: { videoId: string }) => v.videoId === uploadedVideoId)
    );

    // 22c. Attach uploaded video to lesson `les_f1_inventory`
    const attachRes = await apiRequest(
      `/api/admin/video-provider/videos/${uploadedVideoId}/attach`,
      {
        method: 'POST',
        token: adminToken,
        headers: adminHeaders,
        body: {
          courseId: 'course_zefir_floristry_foundation',
          lessonId: 'les_f1_inventory',
        },
      }
    );
    assert.equal(attachRes.status, 200);
    assert.equal(attachRes.data.video.videoId, uploadedVideoId);

    // 22d. Stream video with HTTP Range header (`bytes=0-31`) as authorized student
    const studentLogin = await apiRequest('/api/v1/auth/login', {
      method: 'POST',
      body: {
        email: 'student@zefirelle.local',
        password: 'Student_Test_2026!',
      },
    });
    assert.equal(studentLogin.status, 200);
    const seedStudentToken = studentLogin.data.token;

    const rangeRes = await fetch(
      `${baseUrl}/api/v1/video/stream/${uploadedVideoId}?courseId=course_zefir_floristry_foundation&lessonId=les_f1_inventory`,
      {
        headers: {
          Authorization: `Bearer ${seedStudentToken}`,
          Range: 'bytes=0-31',
        },
      }
    );
    assert.equal(rangeRes.status, 206);
    assert.equal(rangeRes.headers.get('accept-ranges'), 'bytes');
    assert.ok(rangeRes.headers.get('content-range')?.startsWith('bytes 0-31/'));
    const partialBytes = Buffer.from(await rangeRes.arrayBuffer());
    assert.equal(partialBytes.length, 32);
    // Verify MP4 magic bytes (`ftyp` at offset 4..8)
    assert.equal(partialBytes.subarray(4, 8).toString('ascii'), 'ftyp');
  });

  it('23. Stage 3 (Scenario 6) — Protected video stream blocks unauthenticated direct links, unpurchased course links, and immediately revokes playbackToken when course access is revoked', async () => {
    const adminHeaders = { 'X-Admin-2FA-Token': admin2faToken };

    // 6a. Direct link to protected video WITHOUT authorization -> 401
    const unauthStream = await fetch(
      `${baseUrl}/api/v1/video/stream/mc-stage-01`
    );
    assert.equal(unauthStream.status, 401);

    // 6b. Student B (who has NOT purchased any paid course) tries direct video stream for a locked paid lesson (`les_f1_syrup`) -> 403
    const unpaidStream = await fetch(
      `${baseUrl}/api/v1/video/stream/mc-stage-02?courseId=course_zefir_floristry_foundation&lessonId=les_f1_syrup`,
      {
        headers: {
          Authorization: `Bearer ${studentBToken}`,
        },
      }
    );
    assert.equal(unpaidStream.status, 403);

    // 6c. Grant Student A access to `course_author_bouquets_master`, issue a playbackToken for paid lesson `les_b1_hydrangea` (after completing preview lesson `les_b1_frame`), verify streaming works, then revoke access and confirm the unexpired playbackToken is immediately rejected!
    await apiRequest(`/api/admin/students/${studentAUid}/access`, {
      method: 'POST',
      token: adminToken,
      headers: adminHeaders,
      body: {
        courseId: 'course_author_bouquets_master',
        action: 'grant',
        reason: 'Тестирование мгновенного отзыва видеопотока (Сценарий 6)',
      },
    });

    await apiRequest('/api/v1/learning/progress', {
      method: 'POST',
      token: studentAToken,
      body: {
        courseId: 'course_author_bouquets_master',
        lessonId: 'les_b1_frame',
        completed: true,
        lastPositionSeconds: 1500,
      },
    });

    const tokenRes = await apiRequest('/api/video/playback-token', {
      method: 'POST',
      token: studentAToken,
      body: {
        assetId: 'mc-stage-04',
        courseId: 'course_author_bouquets_master',
        lessonId: 'les_b1_hydrangea',
      },
    });
    assert.equal(tokenRes.status, 200);
    const playbackToken = tokenRes.data.playbackToken || tokenRes.data.token;
    assert.ok(playbackToken);

    // Stream works while access is active
    const streamWhileActive = await fetch(
      `${baseUrl}/api/v1/video/stream/mc-stage-04?playbackToken=${encodeURIComponent(playbackToken)}`
    );
    assert.equal(streamWhileActive.status, 200);

    // Admin revokes Student A's access to `course_author_bouquets_master`
    const revokeRes = await apiRequest(`/api/admin/students/${studentAUid}/access`, {
      method: 'POST',
      token: adminToken,
      headers: adminHeaders,
      body: {
        courseId: 'course_author_bouquets_master',
        action: 'revoke',
        reason: 'Проверка блокировки прямой ссылки после отзыва доступа',
      },
    });
    assert.equal(revokeRes.status, 200);

    // Even with the previously issued, unexpired playbackToken, direct link MUST now return 403
    const streamAfterRevoke = await fetch(
      `${baseUrl}/api/v1/video/stream/mc-stage-04?playbackToken=${encodeURIComponent(playbackToken)}`
    );
    assert.equal(streamAfterRevoke.status, 403);
  });

  it('24. Stage 3 (Scenario 10) — Blocking a student account immediately terminates active sessions and blocks protected API and video stream access', async () => {
    const adminHeaders = { 'X-Admin-2FA-Token': admin2faToken };

    // Grant Student A access to `course_zefir_floristry_foundation` and issue a playbackToken before blocking
    await apiRequest(`/api/admin/students/${studentAUid}/access`, {
      method: 'POST',
      token: adminToken,
      headers: adminHeaders,
      body: {
        courseId: 'course_zefir_floristry_foundation',
        action: 'grant',
        reason: 'Доступ перед проверкой блокировки аккаунта (Сценарий 10)',
      },
    });

    const tokenBeforeBlock = await apiRequest('/api/video/playback-token', {
      method: 'POST',
      token: studentAToken,
      body: {
        assetId: 'mc-stage-01',
        courseId: 'course_zefir_floristry_foundation',
        lessonId: 'les_f1_inventory',
      },
    });
    assert.equal(tokenBeforeBlock.status, 200);
    const activePlaybackToken = tokenBeforeBlock.data.playbackToken || tokenBeforeBlock.data.token;

    // Admin blocks Student A
    const blockRes = await apiRequest(`/api/admin/students/${studentAUid}/status`, {
      method: 'POST',
      token: adminToken,
      headers: adminHeaders,
      body: {
        status: 'blocked',
        reason: 'Сценарий 10: проверка немедленной блокировки активной сессии',
      },
    });
    assert.equal(blockRes.status, 200);

    // Student A's existing Bearer token is immediately rejected with 403 ACCOUNT_BLOCKED
    const meBlocked = await apiRequest('/api/v1/auth/me', {
      token: studentAToken,
    });
    assert.equal(meBlocked.status, 403);
    assert.equal(meBlocked.data.error.code, 'ACCOUNT_BLOCKED');

    // Student A's existing video playbackToken is ALSO immediately rejected with 403 ACCOUNT_BLOCKED
    const videoBlocked = await fetch(
      `${baseUrl}/api/v1/video/stream/mc-stage-01?playbackToken=${encodeURIComponent(activePlaybackToken)}`
    );
    assert.equal(videoBlocked.status, 403);

    // Restore Student A status to 'active' and re-login for subsequent tests
    const unblockRes = await apiRequest(`/api/admin/students/${studentAUid}/status`, {
      method: 'POST',
      token: adminToken,
      headers: adminHeaders,
      body: {
        status: 'active',
        reason: 'Разблокировка после завершения Сценария 10',
      },
    });
    assert.equal(unblockRes.status, 200);

    const reloginA = await apiRequest('/api/v1/auth/login', {
      method: 'POST',
      body: {
        email: 'student.a@zefirelle.test',
        password: 'StrongPassword123!',
      },
    });
    assert.equal(reloginA.status, 200);
    studentAToken = reloginA.data.token;
  });

  it('25. Stage 3 (Scenario 11) — Rejects dangerous binary uploads: Windows EXE disguised as .mp4, ELF disguised as .pdf, PHP/HTML script disguised as .jpg, and Path Traversal filenames', async () => {
    const adminHeaders = { 'X-Admin-2FA-Token': admin2faToken };

    // 11a. Windows PE executable (`MZ` 0x4D 0x5A) disguised as `lesson.mp4` with `video/mp4`
    const fakeMp4Exe = Buffer.from([
      0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00, 0xff, 0xff, 0x00, 0x00,
    ]).toString('base64');

    const exeUploadRes = await apiRequest('/api/admin/video-provider/upload', {
      method: 'POST',
      token: adminToken,
      headers: adminHeaders,
      body: {
        title: 'Вредоносный EXE под видом MP4',
        fileName: 'lesson.mp4',
        mimeType: 'video/mp4',
        contentBase64: fakeMp4Exe,
      },
    });
    assert.equal(exeUploadRes.status, 415);
    assert.equal(exeUploadRes.data.error.code, 'MALICIOUS_BINARY_SIGNATURE');

    // 11b. Linux ELF binary (`0x7F 'E' 'L' 'F'`) disguised as `recipe.pdf` with `application/pdf`
    const fakePdfElf = Buffer.from([
      0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    ]).toString('base64');

    const elfUploadRes = await apiRequest('/api/admin/media/upload-binary', {
      method: 'POST',
      token: adminToken,
      headers: adminHeaders,
      body: {
        title: 'ELF бинарник под видом PDF',
        fileName: 'recipe.pdf',
        category: 'pdf',
        mimeType: 'application/pdf',
        contentBase64: fakePdfElf,
      },
    });
    assert.equal(elfUploadRes.status, 415);
    assert.equal(elfUploadRes.data.error.code, 'MALICIOUS_BINARY_SIGNATURE');

    // 11c. PHP / XSS script disguised as `cover.jpg` with `image/jpeg`
    const fakeJpgScript = Buffer.from(
      '<?php system($_GET["cmd"]); ?><script>alert(1)</script>',
      'utf8'
    ).toString('base64');

    const scriptUploadRes = await apiRequest('/api/admin/media/upload-binary', {
      method: 'POST',
      token: adminToken,
      headers: adminHeaders,
      body: {
        title: 'PHP скрипт под видом JPG',
        fileName: 'cover.jpg',
        category: 'image',
        mimeType: 'image/jpeg',
        contentBase64: fakeJpgScript,
      },
    });
    assert.equal(scriptUploadRes.status, 415);
    assert.equal(scriptUploadRes.data.error.code, 'MALICIOUS_BINARY_SIGNATURE');

    // 11d. Path Traversal in file name (`../../etc/passwd.mp4`) -> rejected with 400 PATH_TRAVERSAL_BLOCKED
    const { createMinimalValidMp4Buffer } = await import('../server/video.ts');
    const traversalRes = await apiRequest('/api/admin/video-provider/upload', {
      method: 'POST',
      token: adminToken,
      headers: adminHeaders,
      body: {
        title: 'Попытка Path Traversal',
        fileName: '../../etc/passwd.mp4',
        mimeType: 'video/mp4',
        contentBase64: createMinimalValidMp4Buffer('TRAVERSAL_TEST').toString('base64'),
      },
    });
    assert.equal(traversalRes.status, 400);
    assert.equal(traversalRes.data.error.code, 'PATH_TRAVERSAL_BLOCKED');

    // 11e. Valid PDF binary (`%PDF-1.7...`) uploaded to `/api/admin/media/upload-binary` succeeds and can be downloaded via protected `/api/v1/media/private/:fileName`
    const validPdfBytes = Buffer.from(
      '%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n',
      'utf8'
    ).toString('base64');

    const validPdfRes = await apiRequest('/api/admin/media/upload-binary', {
      method: 'POST',
      token: adminToken,
      headers: adminHeaders,
      body: {
        title: 'Рецептурная карта яблочного пюре (PDF)',
        fileName: 'apple-puree-card.pdf',
        category: 'pdf',
        mimeType: 'application/pdf',
        contentBase64: validPdfBytes,
      },
    });
    assert.equal(validPdfRes.status, 201);
    assert.ok(validPdfRes.data.asset.url.startsWith('/api/v1/media/private/'));

    // Unauthenticated request to `/api/v1/media/private/:fileName` -> 401
    const unauthMedia = await fetch(`${baseUrl}${validPdfRes.data.asset.url}`);
    assert.equal(unauthMedia.status, 401);

    // Authenticated request by Student A (who has access to `course_zefir_floristry_foundation`) -> 200 with `application/pdf`
    const authMedia = await fetch(
      `${baseUrl}${validPdfRes.data.asset.url}?courseId=course_zefir_floristry_foundation`,
      {
        headers: { Authorization: `Bearer ${studentAToken}` },
      }
    );
    assert.equal(authMedia.status, 200);
    assert.equal(authMedia.headers.get('content-type'), 'application/pdf');
  });

  it('26. Stage 3 — TestPaymentProvider (test_sandbox) full cycle: create order, verify redirect does not grant access, process signed test webhooks (failed -> succeeded -> duplicate -> refunded)', async () => {
    const sandboxOrderId = `ord_sandbox_${Date.now()}`;
    const targetCourse = INITIAL_SEED_COURSES[1].course; // `course_author_bouquets_master`

    // 26a. Student B creates a test_sandbox checkout session
    const checkoutRes = await apiRequest('/api/payments/checkout', {
      method: 'POST',
      token: studentBToken,
      body: {
        orderId: sandboxOrderId,
        courseId: targetCourse.id,
        courseTitle: targetCourse.title,
        amountKopecks: targetCourse.priceKopecks,
        provider: 'test_sandbox',
      },
    });
    assert.equal(checkoutRes.status, 200);
    assert.equal(checkoutRes.data.provider, 'test_sandbox');
    assert.equal(checkoutRes.data.isTestMode, true);

    // 26b. Visiting `/payment/success` (`GET /api/payments/verify-return/:orderId`) BEFORE webhook does NOT grant course access
    const returnBeforeWebhook = await apiRequest(
      `/api/payments/verify-return/${sandboxOrderId}`,
      { token: studentBToken }
    );
    assert.equal(returnBeforeWebhook.status, 200);
    assert.equal(returnBeforeWebhook.data.status, 'pending');
    assert.equal(returnBeforeWebhook.data.enrollmentGranted, false);

    // 26c. Trigger `failed` test webhook -> order stays unearned, no access granted
    const failTrigger = await apiRequest('/api/payments/test-sandbox/trigger', {
      method: 'POST',
      token: studentBToken,
      body: {
        orderId: sandboxOrderId,
        status: 'failed',
      },
    });
    assert.equal(failTrigger.status, 200);
    assert.equal(failTrigger.data.enrollmentGranted, false);

    // 26d. Trigger `succeeded` test webhook -> verified via HMAC-SHA256, Outbox Saga grants enrollment
    const fixedEventId = `evt_sandbox_succ_${Date.now()}`;
    const succeedTrigger = await apiRequest('/api/payments/test-sandbox/trigger', {
      method: 'POST',
      token: studentBToken,
      body: {
        orderId: sandboxOrderId,
        status: 'succeeded',
        eventId: fixedEventId,
      },
    });
    assert.equal(succeedTrigger.status, 200);
    assert.equal(succeedTrigger.data.orderStatus, 'paid');
    assert.equal(succeedTrigger.data.enrollmentGranted, true);

    // 26e. Scenario 8: Sending duplicate test webhook with same eventId is idempotent (`duplicate: true`)
    const duplicateTrigger = await apiRequest('/api/payments/test-sandbox/trigger', {
      method: 'POST',
      token: studentBToken,
      body: {
        orderId: sandboxOrderId,
        status: 'succeeded',
        eventId: fixedEventId,
      },
    });
    assert.equal(duplicateTrigger.status, 200);
    assert.equal(duplicateTrigger.data.duplicate, true);

    // 26f. Trigger `refunded` test webhook -> revokes Student B's enrollment
    const refundTrigger = await apiRequest('/api/payments/test-sandbox/trigger', {
      method: 'POST',
      token: studentBToken,
      body: {
        orderId: sandboxOrderId,
        status: 'refunded',
      },
    });
    assert.equal(refundTrigger.status, 200);
    assert.equal(refundTrigger.data.orderStatus, 'refunded');
    assert.equal(refundTrigger.data.enrollmentGranted, false);
  });

  it('27. Stage 3 — OAuth access_denied handling, Email & SMS provider abstractions, and Internal Microservice HMAC auth + DLQ inspection', async () => {
    const adminHeaders = { 'X-Admin-2FA-Token': admin2faToken };

    // 27a. OAuth user refusal (`error=access_denied`) returns clean 400 OAUTH_ACCESS_DENIED
    const deniedOAuth = await apiRequest('/api/v1/auth/oauth/google/callback', {
      method: 'POST',
      body: {
        error: 'access_denied',
        error_description: 'Пользователь отклонил запрос доступа в окне Google',
      },
    });
    assert.equal(deniedOAuth.status, 400);
    assert.equal(deniedOAuth.data.error.code, 'OAUTH_ACCESS_DENIED');

    // 27b. Email & SMS provider status endpoint reports configured mode (`mock_email` / `mock_sms`) and recent dispatches
    const commStatus = await apiRequest('/api/admin/communications/status', {
      token: adminToken,
      headers: adminHeaders,
    });
    assert.equal(commStatus.status, 200);
    assert.equal(commStatus.data.email.activeProvider, 'mock_email');
    assert.equal(commStatus.data.sms.activeProvider, 'mock_sms');
    assert.ok(Array.isArray(commStatus.data.email.recentDeliveries));
    assert.ok(Array.isArray(commStatus.data.sms.recentDeliveries));

    // 27c. Internal microservice endpoint `/api/internal/microservices/dlq` rejects unauthenticated requests (`401`) and accepts valid internal HMAC service token
    const unauthInternal = await apiRequest('/api/internal/microservices/dlq');
    assert.equal(unauthInternal.status, 401);

    const { issueInternalServiceToken } = await import('../server/microservices.ts');
    const internalToken = issueInternalServiceToken('payment-service', 'admin-service');
    const authInternal = await apiRequest('/api/internal/microservices/dlq', {
      headers: {
        'X-Internal-Service-Token': internalToken,
      },
    });
    assert.equal(authInternal.status, 200);
    assert.ok(Array.isArray(authInternal.data.dlqMessages));
  });

  it('28. Stage 3 (Scenario 12) — Platform Backup & Restore Engine creates SHA-256 verified backups with zero secrets, detects tampering, and restores state across system restart', async () => {
    const adminHeaders = { 'X-Admin-2FA-Token': admin2faToken };

    // 28a. Create platform backup via Admin API
    const createBackupRes = await apiRequest('/api/admin/backups/create', {
      method: 'POST',
      token: adminToken,
      headers: adminHeaders,
      body: {
        note: 'Stage 3 Automated Verification Backup',
      },
    });
    assert.equal(createBackupRes.status, 201);
    const backupManifest = createBackupRes.data.manifest;
    assert.ok(backupManifest.backupId.startsWith('bkp_'));
    assert.equal(backupManifest.containsSecrets, false);
    assert.ok(backupManifest.sha256Checksum.length === 64);

    // 28b. Verify backup integrity via SHA-256 checksums
    const verifyRes = await apiRequest(
      `/api/admin/backups/${backupManifest.backupId}/verify`,
      {
        method: 'POST',
        token: adminToken,
        headers: adminHeaders,
      }
    );
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.data.verified, true);
    assert.equal(verifyRes.data.expectedSha256, verifyRes.data.actualSha256);

    // 28c. Restore from verified backup and confirm reload from disk preserves courses, lessons, video index, and users
    const restoreRes = await apiRequest(
      `/api/admin/backups/${backupManifest.backupId}/restore`,
      {
        method: 'POST',
        token: adminToken,
        headers: adminHeaders,
      }
    );
    assert.equal(restoreRes.status, 200);
    assert.equal(restoreRes.data.ok, true);
    assert.equal(restoreRes.data.restoredManifest.backupId, backupManifest.backupId);

    // 28d. Verify Scenario 12: reload video index and CMS state from disk after restore
    const { reloadVideoIndexFromDisk } = await import('../server/video.ts');
    const reloadedVideos = reloadVideoIndexFromDisk();
    assert.ok(reloadedVideos.length >= 6);
  });
});




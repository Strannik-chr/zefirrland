import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { runDevTestAccountsSeed } from './scripts/seed-test-accounts.ts';
import {
  attachSessionCookie,
  authenticateRequest,
  changeAuthenticatedUserPassword,
  clearSessionCookie,
  completeLocalTestOAuthCallback,
  completeRealGoogleOAuthCallback,
  completeRealYandexOAuthCallback,
  confirmLinkEmailToken,
  confirmPasswordResetWithToken,
  createOAuthAuthorizationUrl,
  getAllUsersForAdmin,
  getDevMockOutbox,
  getSecurityAuditLogs,
  getUserActiveSessionsAndHistory,
  getUserById,
  getUserLinkedIdentities,
  getUserProfileSafe,
  isMockProvidersAllowed,
  linkVerifiedPhoneToAccount,
  loginWithEmailAndPassword,
  loginWithPhoneAndPassword,
  markSessionMfaVerified,
  promoteUserToAdminRole,
  recordSecurityAuditLog,
  registerWithEmail,
  registerWithPhoneOtp,
  requestLinkEmailToken,
  requestPasswordResetByEmail,
  requestPhoneOtpCode,
  resendEmailVerificationToken,
  revokeAllUserSessions,
  revokeSessionByTokenOrId,
  revokeUserDeviceSession,
  rotateServerSession,
  setUserAccountStatusAdmin,
  updateUserProfileSafe,
  verifyEmailConfirmationToken,
  type AuthenticatedContext,
} from './server/authEngine.ts';
import {
  bindMediaAssetToCourseAdmin,
  createSupportTicketStudent,
  deleteMediaAssetAdmin,
  deleteVideoMarkerAdmin,
  duplicateCourseAdmin,
  enrollStudentInFreeCourseServer,
  getAdminOrdersAndPayments,
  getAdminStudentsList,
  getCourseCurriculumPublicOrStaff,
  getFullAdminPanelSnapshot,
  getMediaLibrarySummary,
  getProtectedLessonForStudent,
  getPublicCatalogBundle,
  getRealPlatformAnalytics,
  getStudentMergedData,
  getVideoEditorLessonData,
  grantOrRevokeCourseAccessAdmin,
  hasStudentCourseAccess,
  loadCmsState,
  markStudentNotificationReadServer,
  moderateReviewServerAdmin,
  recordVideoTelemetryEventServer,
  registerMediaAssetAdmin,
  reorderCurriculumAdmin,
  replaceLessonVideoAdmin,
  replySupportTicketServer,
  restoreTrashItemAdmin,
  saveCourseInfoBlocksAdmin,
  saveStudentLessonProgressServer,
  sendNotificationByAdmin,
  softDeleteCourseAdmin,
  softDeleteLessonAdmin,
  softDeleteModuleAdmin,
  submitReviewServer,
  togglePromoCodeAdmin,
  updateOrderStatusByAdmin,
  updateSiteSettingsServerAdmin,
  upsertCourseAdmin,
  upsertLessonAdmin,
  upsertModuleAdmin,
  upsertPromoCodeAdmin,
  upsertVideoMarkerAdmin,
  validatePromoCodeServer,
} from './server/cmsEngine.ts';
import fs from 'fs';
import {
  createPlatformBackup,
  listPlatformBackups,
  restorePlatformBackup,
  verifyBackupIntegrity,
} from './server/backupEngine.ts';
import {
  getActiveEmailProvider,
  getCommunicationProvidersStatus,
} from './server/communications.ts';
import {
  claimFirstRunSuperAdmin,
  createSagaOrder,
  getDeadLetterQueueMessages,
  getMicroservicesClusterStatus,
  getSagaOrder,
  getUserSagaEnrollments,
  hasActiveSagaEnrollment,
  issuePresignedMaterialDownload,
  publishOutboxEvent,
  recordTraceSpan,
  resolveServerStaffRole,
  validateAndRegisterMediaUpload,
  verifyInternalServiceToken,
} from './server/microservices.ts';
import {
  createSignedTestWebhookBundle,
  getPaymentProvider,
  getPaymentProvidersStatus,
  getPaymentTransactionHistory,
  type PaymentProviderName,
} from './server/payments.ts';
import {
  disableAndResetAdminTotp,
  getAdminTotpStatus,
  initAdminTotpSetup,
  signAdmin2faToken,
  verifyAdmin2faToken,
  verifyAdminTotpOrRecovery,
} from './server/totp.ts';
import {
  attachVideoToLessonInIndex,
  createVideoUploadSession,
  getActiveVideoStorageProvider,
  getLocalMediaStorageDir,
  isVideoProviderConfigured,
  issueSignedPlaybackToken,
  localVideoProvider,
  resolveVideoAbsoluteDiskPath,
  validateUploadedFileBinary,
  verifySignedPlaybackToken,
  type UploadFileCategory,
} from './server/video.ts';
import { INITIAL_SEED_COURSES } from './src/data/brandCatalog.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// Sliding-window in-memory rate limiter for /api routes
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    // Allow higher ceiling in automated test suite while still enforcing specific endpoint rate-limit tests
    const effectiveMax =
      process.env.ZEFIRELLE_TEST_MODE === '1' && req.headers['x-enforce-rate-limit'] !== '1'
        ? maxRequests * 20
        : maxRequests;
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${ip}:${req.path}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    bucket.count += 1;
    if (bucket.count > effectiveMax) {
      res.setHeader('Retry-After', String(Math.ceil((bucket.resetAt - now) / 1000)));
      return res.status(429).json({
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Слишком много запросов. Повторите попытку позже.',
        },
      });
    }
    return next();
  };
}

const MASS_ASSIGNMENT_FORBIDDEN_FIELDS = [
  'role',
  'isAdmin',
  'isSuperAdmin',
  'permissions',
  'status',
  'passwordHash',
  'emailVerified',
  'phoneVerified',
];

function detectMassAssignmentField(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  for (const field of MASS_ASSIGNMENT_FORBIDDEN_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(body, field)) {
      return field;
    }
  }
  return null;
}

function isStaffAdmin(ctx: AuthenticatedContext): boolean {
  const staffStatus = resolveServerStaffRole(ctx.uid, ctx.email);
  return ctx.role === 'admin' || ctx.role === 'superadmin' || staffStatus.isSuperAdmin;
}

function lookupCatalogLesson(courseId: string, lessonId: string): {
  courseFound: boolean;
  isFreeCourse: boolean;
  lessonFound: boolean;
  isFreePreviewLesson: boolean;
  lessonTitle?: string;
} {
  const state = loadCmsState();
  const cmsCourse = state.courses.find((c) => c.id === courseId);
  if (cmsCourse) {
    const isFreeCourse = cmsCourse.priceKopecks === 0 || Boolean(cmsCourse.isFree);
    const cmsLesson = state.lessons.find((l) => l.courseId === courseId && l.id === lessonId);
    if (!cmsLesson) {
      return {
        courseFound: true,
        isFreeCourse,
        lessonFound: false,
        isFreePreviewLesson: isFreeCourse,
      };
    }
    return {
      courseFound: true,
      isFreeCourse,
      lessonFound: true,
      isFreePreviewLesson: isFreeCourse || Boolean(cmsLesson.isFreePreview),
      lessonTitle: cmsLesson.title,
    };
  }

  const bundle = INITIAL_SEED_COURSES.find((b) => b.course.id === courseId);
  if (!bundle) {
    return {
      courseFound: false,
      isFreeCourse: false,
      lessonFound: false,
      isFreePreviewLesson: false,
    };
  }
  const isFreeCourse = bundle.course.priceKopecks === 0;
  const lesson = bundle.lessons.find((l) => l.id === lessonId);
  if (!lesson) {
    return {
      courseFound: true,
      isFreeCourse,
      lessonFound: false,
      isFreePreviewLesson: isFreeCourse,
    };
  }
  return {
    courseFound: true,
    isFreeCourse,
    lessonFound: true,
    isFreePreviewLesson: isFreeCourse || Boolean(lesson.isFreePreview),
    lessonTitle: lesson.title,
  };
}

export function createApp() {
  // Seed development & test accounts automatically in non-production environments
  if (process.env.NODE_ENV !== 'production') {
    runDevTestAccountsSeed();
  }
  loadCmsState();

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security & OpenTelemetry headers (iframe-compatible for AI Studio preview; strict nosniff & referrer policy)
  app.use((req: Request, res: Response, next: NextFunction) => {
    const requestId = crypto.randomUUID();
    const traceId =
      typeof req.headers['x-trace-id'] === 'string' && req.headers['x-trace-id'].length >= 16
        ? req.headers['x-trace-id']
        : crypto.randomBytes(16).toString('hex');
    res.setHeader('X-Request-Id', requestId);
    res.setHeader('X-Trace-Id', traceId);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // Route-scoped raw binary body parser for admin local video & media uploads (up to 60 MB)
  app.use(
    ['/api/admin/video-provider/upload', '/api/admin/media/upload-binary'],
    express.raw({
      type: [
        'video/*',
        'image/*',
        'application/pdf',
        'application/octet-stream',
        'application/zip',
      ],
      limit: '60mb',
    })
  );

  // Route-scoped larger JSON limit for base64 binary upload payloads on upload endpoints
  app.use(
    ['/api/admin/video-provider/upload', '/api/admin/media/upload-binary'],
    express.json({ limit: '60mb' })
  );

  // Preserve raw body for webhook HMAC verification while limiting standard JSON body size to 100kb
  app.use(
    express.json({
      limit: '100kb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    })
  );

  // Global Anti-URL-Token-Passing Guard on all /api routes (Requirement 7)
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const q = req.query || {};
    if (q.token || q.sid || q.session || q.adminToken || q.auth || q.access_token) {
      recordSecurityAuditLog({
        actorUserId: null,
        action: 'REJECTED_URL_QUERY_TOKEN',
        targetType: 'api_route',
        targetId: req.path,
        ip: req.ip,
      });
      return res.status(401).json({
        error: {
          code: 'URL_AUTH_FORBIDDEN',
          message: 'Передача токенов и идентификаторов сессии через URL запрещена.',
        },
      });
    }
    return next();
  });

  function requireAuth(
    req: Request,
    res: Response,
    options?: { enforceCsrfOnCookieMutation?: boolean }
  ): AuthenticatedContext | null {
    const authRes = authenticateRequest(req, options);
    if (!authRes.ok || !authRes.context) {
      const httpStatus = authRes.errorCode === 'ACCOUNT_BLOCKED' ? 403 : 401;
      res.status(httpStatus).json({
        error: {
          code: authRes.errorCode || 'UNAUTHORIZED',
          message: authRes.errorMessage || 'Требуется авторизация.',
        },
      });
      return null;
    }
    return authRes.context;
  }

  function requireAdminRole(
    req: Request,
    res: Response,
    options: { require2FA: boolean } = { require2FA: true }
  ): AuthenticatedContext | null {
    const ctx = requireAuth(req, res);
    if (!ctx) return null;

    if (!isStaffAdmin(ctx)) {
      recordSecurityAuditLog({
        actorUserId: ctx.uid,
        actorEmail: ctx.email,
        action: 'ADMIN_ENDPOINT_ACCESS_DENIED',
        targetType: 'endpoint',
        targetId: req.path,
        details: { role: ctx.role },
        ip: req.ip,
      });
      res.status(403).json({
        error: {
          code: 'FORBIDDEN_ADMIN_ONLY',
          message: 'Доступ разрешён только администраторам платформы.',
        },
      });
      return null;
    }

    if (options.require2FA) {
      const header2fa = String(req.headers['x-admin-2fa-token'] || '');
      const validHeader2fa = header2fa
        ? verifyAdmin2faToken(header2fa, ctx.uid, ctx.sessionId)
        : false;
      if (!ctx.mfaVerified && !validHeader2fa) {
        res.status(403).json({
          error: {
            code: 'ADMIN_2FA_REQUIRED',
            message: 'Для доступа к функциям администратора требуется подтверждённая 2FA-сессия (TOTP).',
          },
        });
        return null;
      }
    }

    return ctx;
  }

  // -------------------------------------------------------------------------
  // SEO ENDPOINTS (robots.txt & sitemap.xml)
  // -------------------------------------------------------------------------
  app.get('/robots.txt', (_req: Request, res: Response) => {
    const baseUrl = (process.env.APP_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');
    res.type('text/plain').send(
      [
        'User-agent: *',
        'Allow: /',
        'Disallow: /cabinet',
        'Disallow: /admin',
        'Disallow: /api/',
        'Disallow: /payment/',
        `Sitemap: ${baseUrl}/sitemap.xml`,
      ].join('\n')
    );
  });

  app.get('/sitemap.xml', (_req: Request, res: Response) => {
    const baseUrl = (process.env.APP_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');
    const today = new Date().toISOString().split('T')[0];
    const routes = [
      { path: '/', priority: '1.0', changefreq: 'weekly' },
      { path: '/courses', priority: '0.9', changefreq: 'weekly' },
      { path: '/about-chef', priority: '0.8', changefreq: 'monthly' },
      { path: '/reviews', priority: '0.8', changefreq: 'weekly' },
      { path: '/faq', priority: '0.7', changefreq: 'monthly' },
      { path: '/contacts', priority: '0.7', changefreq: 'monthly' },
      { path: '/privacy', priority: '0.4', changefreq: 'yearly' },
      { path: '/offer', priority: '0.4', changefreq: 'yearly' },
    ];
    const urlsXml = routes
      .map(
        (r) =>
          `  <url><loc>${baseUrl}${r.path}</loc><lastmod>${today}</lastmod><changefreq>${r.changefreq}</changefreq><priority>${r.priority}</priority></url>`
      )
      .join('\n');
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlsXml}\n</urlset>`;
    res.type('application/xml').send(xml);
  });

  // -------------------------------------------------------------------------
  // HEALTH & MICROSERVICES TOPOLOGY ENDPOINTS
  // -------------------------------------------------------------------------
  app.get('/api/health', (_req: Request, res: Response) => {
    const cluster = getMicroservicesClusterStatus();
    res.json({
      status: 'ok',
      service: 'zefirelle-api-gateway',
      timestampUtc: new Date().toISOString(),
      integrations: {
        payments: getPaymentProvidersStatus(),
        video: { kinescopeConfigured: isVideoProviderConfigured() },
      },
      microservicesCount: cluster.services.length,
      rabbitMqExchange: cluster.rabbitMq.exchange,
    });
  });

  app.get('/api/v1/cluster/status', rateLimit(60, 60_000), (_req: Request, res: Response) => {
    return res.json({
      ...getMicroservicesClusterStatus(),
      integrations: {
        payments: getPaymentProvidersStatus(),
        video: { kinescopeConfigured: isVideoProviderConfigured() },
      },
      recentPaymentTransactions: getPaymentTransactionHistory().slice(0, 15),
    });
  });

  // -------------------------------------------------------------------------
  // STAGE 1 AUTH SERVICE: 1. PHONE OTP REGISTRATION & LOGIN
  // -------------------------------------------------------------------------
  app.post('/api/v1/auth/phone/send-code', rateLimit(10, 60_000), (req: Request, res: Response) => {
    const { phone, purpose, bypassCooldownForTest } = req.body || {};
    if (typeof phone !== 'string') {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Укажите номер телефона.' },
      });
    }
    const allowedPurpose =
      purpose === 'login' || purpose === 'reset_password' ? purpose : 'register';
    const result = requestPhoneOtpCode({
      phone,
      purpose: allowedPurpose,
      ip: req.ip,
      bypassCooldownForTest:
        process.env.ZEFIRELLE_TEST_MODE === '1' && Boolean(bypassCooldownForTest),
    });

    if (!result.ok) {
      const status =
        result.errorCode === 'OTP_COOLDOWN' || result.errorCode === 'OTP_LOCKED_OUT'
          ? 429
          : result.errorCode === 'PHONE_ALREADY_REGISTERED'
            ? 409
            : 400;
      return res.status(status).json({
        error: { code: result.errorCode || 'OTP_SEND_FAILED', message: result.error },
      });
    }
    return res.json(result);
  });

  app.post('/api/v1/auth/phone/register', rateLimit(15, 60_000), (req: Request, res: Response) => {
    const start = Date.now();
    const forbiddenField = detectMassAssignmentField(req.body);
    if (forbiddenField) {
      return res.status(403).json({
        error: {
          code: 'MASS_ASSIGNMENT_FORBIDDEN',
          message: `Передача защищённого поля (${forbiddenField}) при регистрации запрещена.`,
        },
      });
    }

    const { phone, code, password, displayName } = req.body || {};
    if (typeof phone !== 'string' || typeof code !== 'string' || typeof password !== 'string') {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Укажите телефон, одноразовый код и пароль.' },
      });
    }

    const result = registerWithPhoneOtp({
      phone,
      code,
      password,
      displayName: typeof displayName === 'string' ? displayName : undefined,
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
    recordTraceSpan('auth-service', 'POST /api/v1/auth/phone/register', Date.now() - start);

    if (!result.ok || !result.user || !result.token) {
      const status =
        result.errorCode === 'OTP_MAX_ATTEMPTS_EXCEEDED'
          ? 429
          : result.errorCode === 'PHONE_ALREADY_REGISTERED'
            ? 409
            : 400;
      return res.status(status).json({
        error: { code: result.errorCode || 'PHONE_REGISTER_FAILED', message: result.error },
      });
    }

    publishOutboxEvent({
      eventId: `evt_reg_${result.user.uid}`,
      sourceService: 'auth-service',
      routingKey: 'auth.user_registered',
      aggregateId: result.user.uid,
      payload: {
        userId: result.user.uid,
        userEmail: result.user.email,
        displayName: result.user.displayName,
      },
    });

    attachSessionCookie(res, result.token);
    return res.status(201).json(result);
  });

  app.post('/api/v1/auth/phone/login', rateLimit(15, 60_000), (req: Request, res: Response) => {
    const start = Date.now();
    const { phone, password } = req.body || {};
    if (typeof phone !== 'string' || typeof password !== 'string') {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Укажите номер телефона и пароль.' },
      });
    }

    const result = loginWithPhoneAndPassword({
      phone,
      password,
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
    recordTraceSpan('auth-service', 'POST /api/v1/auth/phone/login', Date.now() - start);

    if (!result.ok || !result.token) {
      const status = result.errorCode === 'ACCOUNT_LOCKED_BRUTEFORCE' ? 429 : 401;
      return res.status(status).json({
        error: { code: result.errorCode || 'AUTH_LOGIN_FAILED', message: result.error },
      });
    }

    attachSessionCookie(res, result.token);
    return res.json(result);
  });

  // -------------------------------------------------------------------------
  // STAGE 1 AUTH SERVICE: 2. EMAIL REGISTRATION, VERIFICATION & PASSWORD RESET
  // -------------------------------------------------------------------------
  const handleEmailRegister = (req: Request, res: Response) => {
    const start = Date.now();
    const forbiddenField = detectMassAssignmentField(req.body);
    if (forbiddenField) {
      return res.status(403).json({
        error: {
          code: 'MASS_ASSIGNMENT_FORBIDDEN',
          message: `Передача защищённого поля (${forbiddenField}) при регистрации запрещена.`,
        },
      });
    }

    const { email, password, displayName } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Укажите email и пароль.' },
      });
    }

    const result = registerWithEmail({
      email,
      password,
      displayName: typeof displayName === 'string' ? displayName : '',
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
    recordTraceSpan('auth-service', 'POST /api/v1/auth/register', Date.now() - start);

    if (!result.ok || !result.user || !result.token) {
      const status = result.errorCode === 'EMAIL_ALREADY_REGISTERED' ? 409 : 400;
      return res.status(status).json({
        error: { code: result.errorCode || 'AUTH_REGISTER_FAILED', message: result.error },
      });
    }

    publishOutboxEvent({
      eventId: `evt_reg_${result.user.uid}`,
      sourceService: 'auth-service',
      routingKey: 'auth.user_registered',
      aggregateId: result.user.uid,
      payload: {
        userId: result.user.uid,
        userEmail: result.user.email,
        displayName: result.user.displayName,
      },
    });

    attachSessionCookie(res, result.token);
    return res.status(201).json(result);
  };

  app.post('/api/v1/auth/register', rateLimit(15, 60_000), handleEmailRegister);
  app.post('/api/v1/auth/email/register', rateLimit(15, 60_000), handleEmailRegister);

  const handleEmailLogin = (req: Request, res: Response) => {
    const start = Date.now();
    const { email, password } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Укажите email и пароль.' },
      });
    }

    const result = loginWithEmailAndPassword({
      email,
      password,
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
    recordTraceSpan('auth-service', 'POST /api/v1/auth/login', Date.now() - start);

    if (!result.ok || !result.token) {
      const status = result.errorCode === 'ACCOUNT_LOCKED_BRUTEFORCE' ? 429 : 401;
      return res.status(status).json({
        error: { code: result.errorCode || 'AUTH_LOGIN_FAILED', message: result.error },
      });
    }

    attachSessionCookie(res, result.token);
    return res.json(result);
  };

  app.post('/api/v1/auth/login', rateLimit(20, 60_000), handleEmailLogin);
  app.post('/api/v1/auth/email/login', rateLimit(20, 60_000), handleEmailLogin);

  app.post('/api/v1/auth/email/verify', rateLimit(20, 60_000), (req: Request, res: Response) => {
    const verificationToken = typeof req.body?.token === 'string' ? req.body.token : '';
    const result = verifyEmailConfirmationToken({ token: verificationToken, ip: req.ip });
    if (!result.ok) {
      return res.status(400).json({
        error: { code: result.errorCode || 'EMAIL_VERIFY_FAILED', message: result.error },
      });
    }
    return res.json(result);
  });

  app.post('/api/v1/auth/email/resend', rateLimit(8, 60_000), (req: Request, res: Response) => {
    const email = typeof req.body?.email === 'string' ? req.body.email : '';
    if (!email) {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Укажите email.' },
      });
    }
    const result = resendEmailVerificationToken({ email, ip: req.ip });
    return res.json(result);
  });

  app.post('/api/v1/auth/password/forgot', rateLimit(8, 60_000), (req: Request, res: Response) => {
    const email = typeof req.body?.email === 'string' ? req.body.email : '';
    if (!email) {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Укажите email для восстановления пароля.' },
      });
    }
    const result = requestPasswordResetByEmail({ email, ip: req.ip });
    return res.json(result);
  });

  app.post('/api/v1/auth/password/reset', rateLimit(10, 60_000), (req: Request, res: Response) => {
    const { token, newPassword } = req.body || {};
    if (typeof token !== 'string' || typeof newPassword !== 'string') {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Укажите одноразовый токен и новый пароль.' },
      });
    }
    const result = confirmPasswordResetWithToken({
      token,
      newPassword,
      ip: req.ip,
    });
    if (!result.ok) {
      return res.status(400).json({
        error: { code: result.errorCode || 'PASSWORD_RESET_FAILED', message: result.error },
      });
    }
    clearSessionCookie(res);
    return res.json(result);
  });

  // -------------------------------------------------------------------------
  // STAGE 1 AUTH SERVICE: 3 & 4. GOOGLE OIDC & YANDEX ID OAUTH 2.0
  // -------------------------------------------------------------------------
  app.get('/api/v1/auth/oauth/:provider/url', rateLimit(30, 60_000), (req: Request, res: Response) => {
    const provider = req.params.provider;
    if (provider !== 'google' && provider !== 'yandex') {
      return res.status(400).json({
        error: { code: 'UNSUPPORTED_OAUTH_PROVIDER', message: 'Поддерживаются только Google и Яндекс ID.' },
      });
    }
    const appUrl = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
    const redirectUri = `${appUrl}/api/v1/auth/oauth/${provider}/callback`;
    const authUrl = createOAuthAuthorizationUrl({
      provider,
      redirectUri,
      intent: 'login',
    });
    return res.json(authUrl);
  });

  app.get('/api/v1/auth/oauth/:provider/callback', rateLimit(30, 60_000), async (req: Request, res: Response) => {
    const provider = req.params.provider;
    if (provider !== 'google' && provider !== 'yandex') {
      return res.status(400).send('Unsupported OAuth provider');
    }
    const oauthError = typeof req.query.error === 'string' ? req.query.error : '';
    if (oauthError) {
      const safeDeniedPayload = JSON.stringify({
        type: 'OAUTH_AUTH_ERROR',
        provider,
        ok: false,
        errorCode: 'OAUTH_ACCESS_DENIED',
        errorMessage: 'Вход через OAuth отменён пользователем.',
      }).replace(/</g, '\\u003c');
      return res.status(400).type('text/html').send(`<!DOCTYPE html>
<html lang="ru"><head><meta charset="utf-8"><title>ZEFIRELLE OAuth</title></head>
<body><script>if(window.opener){window.opener.postMessage(${safeDeniedPayload},window.location.origin);window.close();}</script><p>Вход через OAuth отменён.</p></body></html>`);
    }

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';

    const result =
      provider === 'google'
        ? await completeRealGoogleOAuthCallback({
            code,
            state,
            ip: req.ip,
            userAgent: req.headers['user-agent'],
          })
        : await completeRealYandexOAuthCallback({
            code,
            state,
            ip: req.ip,
            userAgent: req.headers['user-agent'],
          });

    if (result.ok && result.token) {
      attachSessionCookie(res, result.token);
    }

    const safePayload = JSON.stringify({
      type: result.ok ? 'OAUTH_AUTH_SUCCESS' : 'OAUTH_AUTH_ERROR',
      provider,
      ok: result.ok,
      token: result.token || null,
      csrfToken: result.csrfToken || null,
      user: result.user || null,
      errorCode: result.errorCode || null,
      errorMessage: result.error || null,
    }).replace(/</g, '\\u003c');

    res.type('text/html').send(`<!DOCTYPE html>
<html lang="ru">
<head><meta charset="utf-8"><title>ZEFIRELLE OAuth</title></head>
<body style="background:#FCF6EF;color:#34201D;font-family:serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">
  <script>
    (function() {
      var payload = ${safePayload};
      if (window.opener) {
        window.opener.postMessage(payload, window.location.origin);
        window.close();
      } else {
        window.location.href = '/';
      }
    })();
  </script>
  <p>Завершение входа в академию ZEFIRELLE...</p>
</body>
</html>`);
  });

  app.post('/api/v1/auth/oauth/:provider/callback', rateLimit(30, 60_000), async (req: Request, res: Response) => {
    const provider = req.params.provider;
    if (provider !== 'google' && provider !== 'yandex') {
      return res.status(400).json({
        error: { code: 'UNSUPPORTED_OAUTH_PROVIDER', message: 'Поддерживаются только Google и Яндекс ID.' },
      });
    }
    const oauthError = typeof req.body?.error === 'string' ? req.body.error : '';
    if (oauthError) {
      return res.status(400).json({
        error: {
          code: 'OAUTH_ACCESS_DENIED',
          message: 'Пользователь отклонил запрос доступа OAuth.',
        },
      });
    }

    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const state = typeof req.body?.state === 'string' ? req.body.state : '';

    const result =
      provider === 'google'
        ? await completeRealGoogleOAuthCallback({
            code,
            state,
            ip: req.ip,
            userAgent: req.headers['user-agent'],
          })
        : await completeRealYandexOAuthCallback({
            code,
            state,
            ip: req.ip,
            userAgent: req.headers['user-agent'],
          });

    if (!result.ok || !result.token) {
      const status =
        result.errorCode === 'ACCOUNT_LINK_VERIFICATION_REQUIRED'
          ? 409
          : result.errorCode === 'OAUTH_NOT_CONFIGURED'
            ? 503
            : 401;
      return res.status(status).json({
        error: { code: result.errorCode || 'OAUTH_CALLBACK_FAILED', message: result.error },
      });
    }

    attachSessionCookie(res, result.token);
    return res.json(result);
  });

  /**
   * Isolated Local/Test OAuth Sandbox Endpoint (Strictly Disabled in Production).
   * Validates real server-issued state, nonce, issuer, expiry, email_verified, and anti-takeover rules.
   */
  app.post('/api/v1/auth/oauth/test-callback', rateLimit(30, 60_000), (req: Request, res: Response) => {
    if (IS_PROD) {
      return res.status(403).json({
        error: {
          code: 'TEST_OAUTH_DISABLED_IN_PROD',
          message: 'Локальный тестовый OAuth-режим строго отключён в production.',
        },
      });
    }

    const {
      provider,
      state,
      nonce,
      providerSubject,
      email,
      emailVerified,
      displayName,
      issuer,
      audience,
      expiresAtMs,
    } = req.body || {};

    if (
      (provider !== 'google' && provider !== 'yandex') ||
      typeof state !== 'string' ||
      typeof providerSubject !== 'string' ||
      typeof email !== 'string'
    ) {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Некорректные параметры тестового OAuth callback.' },
      });
    }

    const result = completeLocalTestOAuthCallback({
      provider,
      state,
      nonce: typeof nonce === 'string' ? nonce : undefined,
      providerSubject,
      email,
      emailVerified: Boolean(emailVerified),
      displayName: typeof displayName === 'string' ? displayName : undefined,
      issuer: typeof issuer === 'string' ? issuer : undefined,
      audience: typeof audience === 'string' ? audience : undefined,
      expiresAtMs: typeof expiresAtMs === 'number' ? expiresAtMs : undefined,
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });

    if (!result.ok || !result.token) {
      const status =
        result.errorCode === 'ACCOUNT_LINK_VERIFICATION_REQUIRED' ||
        result.errorCode === 'OAUTH_IDENTITY_ALREADY_BOUND'
          ? 409
          : 401;
      return res.status(status).json({
        error: { code: result.errorCode || 'OAUTH_TEST_FAILED', message: result.error },
      });
    }

    attachSessionCookie(res, result.token);
    return res.json(result);
  });

  // -------------------------------------------------------------------------
  // STAGE 1 AUTH SERVICE: ACCOUNT LINKING (Phone, Email, Google, Yandex)
  // -------------------------------------------------------------------------
  app.get('/api/v1/auth/linked-identities', rateLimit(60, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    return res.json({
      uid: ctx.uid,
      identities: getUserLinkedIdentities(ctx.uid),
    });
  });

  app.post('/api/v1/auth/link/phone/send-code', rateLimit(10, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;

    const phone = typeof req.body?.phone === 'string' ? req.body.phone : '';
    const result = requestPhoneOtpCode({
      phone,
      purpose: 'link_phone',
      ip: req.ip,
      targetUserId: ctx.uid,
      bypassCooldownForTest:
        process.env.ZEFIRELLE_TEST_MODE === '1' && Boolean(req.body?.bypassCooldownForTest),
    });

    if (!result.ok) {
      const status = result.errorCode === 'PHONE_ALREADY_IN_USE' ? 409 : 400;
      return res.status(status).json({
        error: { code: result.errorCode || 'LINK_PHONE_OTP_FAILED', message: result.error },
      });
    }
    return res.json(result);
  });

  app.post('/api/v1/auth/link/phone/verify', rateLimit(15, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;

    const { phone, code, currentPassword } = req.body || {};
    if (typeof phone !== 'string' || typeof code !== 'string') {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Укажите номер телефона и код подтверждения.' },
      });
    }

    const result = linkVerifiedPhoneToAccount({
      userId: ctx.uid,
      phone,
      code,
      currentPassword: typeof currentPassword === 'string' ? currentPassword : undefined,
      ip: req.ip,
    });

    if (!result.ok) {
      const status =
        result.errorCode === 'PHONE_ALREADY_IN_USE'
          ? 409
          : result.errorCode === 'CURRENT_PASSWORD_INVALID'
            ? 401
            : 400;
      return res.status(status).json({
        error: { code: result.errorCode || 'LINK_PHONE_FAILED', message: result.error },
      });
    }
    return res.json({
      ok: true,
      phoneNormalized: result.phoneNormalized,
      identities: getUserLinkedIdentities(ctx.uid),
    });
  });

  app.post('/api/v1/auth/link/email/send-token', rateLimit(10, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;

    const { email, currentPassword } = req.body || {};
    if (typeof email !== 'string' || typeof currentPassword !== 'string') {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Укажите новый email и текущий пароль.' },
      });
    }

    const result = requestLinkEmailToken({
      userId: ctx.uid,
      newEmail: email,
      currentPassword,
      ip: req.ip,
    });

    if (!result.ok) {
      const status =
        result.errorCode === 'EMAIL_ALREADY_IN_USE'
          ? 409
          : result.errorCode === 'CURRENT_PASSWORD_INVALID'
            ? 401
            : 400;
      return res.status(status).json({
        error: { code: result.errorCode || 'LINK_EMAIL_TOKEN_FAILED', message: result.error },
      });
    }
    return res.json(result);
  });

  app.post('/api/v1/auth/link/email/verify', rateLimit(15, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;

    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    const result = confirmLinkEmailToken({
      userId: ctx.uid,
      token,
      ip: req.ip,
    });

    if (!result.ok) {
      const status = result.errorCode === 'FORBIDDEN_IDOR' ? 403 : 400;
      return res.status(status).json({
        error: { code: result.errorCode || 'LINK_EMAIL_VERIFY_FAILED', message: result.error },
      });
    }
    return res.json({
      ok: true,
      email: result.email,
      identities: getUserLinkedIdentities(ctx.uid),
    });
  });

  app.get('/api/v1/auth/link/oauth/:provider/url', rateLimit(20, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;

    const provider = req.params.provider;
    if (provider !== 'google' && provider !== 'yandex') {
      return res.status(400).json({
        error: { code: 'UNSUPPORTED_OAUTH_PROVIDER', message: 'Поддерживаются только Google и Яндекс ID.' },
      });
    }
    const appUrl = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
    const redirectUri = `${appUrl}/api/v1/auth/oauth/${provider}/callback`;
    const authUrl = createOAuthAuthorizationUrl({
      provider,
      redirectUri,
      intent: 'link',
      linkUserId: ctx.uid,
    });
    return res.json(authUrl);
  });

  // -------------------------------------------------------------------------
  // STAGE 1 AUTH SERVICE: SERVER-SIDE SESSIONS, DEVICES, ROTATION & LOGOUT
  // -------------------------------------------------------------------------
  app.get('/api/v1/auth/me', rateLimit(120, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;

    const userRecord = getUserById(ctx.uid);
    const staffStatus = resolveServerStaffRole(ctx.uid, ctx.email);

    return res.json({
      ok: true,
      user: {
        uid: ctx.uid,
        email: ctx.email,
        emailVerified: ctx.emailVerified,
        phone: ctx.phone,
        phoneVerified: ctx.phoneVerified,
        displayName: userRecord?.displayName || ctx.displayName,
        city: userRecord?.city || '',
        bio: userRecord?.bio || '',
        role: staffStatus.isSuperAdmin ? 'superadmin' : ctx.role,
        createdAt: userRecord?.createdAt || new Date().toISOString(),
      },
      session: {
        sessionId: ctx.sessionId,
        csrfToken: ctx.csrfToken,
        mfaVerified: ctx.mfaVerified,
        authSource: ctx.authSource,
      },
      linkedIdentities: getUserLinkedIdentities(ctx.uid),
      canClaimBootstrapAdmin: staffStatus.canClaimBootstrap,
    });
  });

  app.get('/api/v1/auth/sessions', rateLimit(60, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const data = getUserActiveSessionsAndHistory(ctx.uid, ctx.sessionId);
    return res.json(data);
  });

  app.post('/api/v1/auth/sessions/rotate', rateLimit(30, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;

    const rotated = rotateServerSession({
      currentSessionId: ctx.sessionId,
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
    if (!rotated.ok || !rotated.token) {
      return res.status(400).json({
        error: { code: 'SESSION_ROTATE_FAILED', message: rotated.error },
      });
    }
    attachSessionCookie(res, rotated.token);
    return res.json(rotated);
  });

  app.post('/api/v1/auth/sessions/revoke-all', rateLimit(20, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;

    const keepCurrent = Boolean(req.body?.keepCurrent);
    const revokedCount = revokeAllUserSessions(
      ctx.uid,
      'user_revoked_all_sessions',
      keepCurrent ? ctx.sessionId : undefined
    );

    if (!keepCurrent) {
      clearSessionCookie(res);
    }

    recordSecurityAuditLog({
      actorUserId: ctx.uid,
      actorEmail: ctx.email,
      action: 'USER_REVOKED_ALL_SESSIONS',
      targetType: 'user',
      targetId: ctx.uid,
      details: { revokedCount, keepCurrent },
      ip: req.ip,
    });

    return res.json({ ok: true, revokedCount });
  });

  app.delete('/api/v1/auth/sessions/:sessionId', rateLimit(30, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;

    const targetSessionId = String(req.params.sessionId || '');
    const result = revokeUserDeviceSession({
      actorUserId: ctx.uid,
      targetSessionId,
    });

    if (!result.ok) {
      const status = result.errorCode === 'FORBIDDEN_IDOR' ? 403 : 404;
      return res.status(status).json({
        error: { code: result.errorCode || 'SESSION_REVOKE_FAILED', message: result.error },
      });
    }

    if (targetSessionId === ctx.sessionId) {
      clearSessionCookie(res);
    }

    return res.json({ ok: true, revokedSessionId: targetSessionId });
  });

  app.post('/api/v1/auth/logout', (req: Request, res: Response) => {
    const authRes = authenticateRequest(req, { enforceCsrfOnCookieMutation: false });
    if (authRes.ok && authRes.context) {
      revokeSessionByTokenOrId({
        sessionId: authRes.context.sessionId,
        reason: 'user_logout',
      });
    } else {
      const header = req.headers.authorization;
      const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : '';
      if (token) {
        revokeSessionByTokenOrId({ token, reason: 'user_logout' });
      }
    }
    clearSessionCookie(res);
    return res.json({ status: 'logged_out' });
  });

  // Dev/Test Mock Outbox Inspector (Strictly Disabled in Production)
  app.get('/api/v1/auth/dev/mock-outbox', rateLimit(60, 60_000), (req: Request, res: Response) => {
    if (!isMockProvidersAllowed() || IS_PROD) {
      return res.status(403).json({
        error: {
          code: 'MOCK_PROVIDERS_DISABLED_IN_PRODUCTION',
          message: 'Тестовый журнал SMS и Email недоступен в production окружении.',
        },
      });
    }
    const phone = typeof req.query.phone === 'string' ? req.query.phone : undefined;
    const email = typeof req.query.email === 'string' ? req.query.email : undefined;
    return res.json(getDevMockOutbox({ phone, email }));
  });

  // -------------------------------------------------------------------------
  // USER PROFILE & LESSON ACCESS ENDPOINTS (STRICT ANTI-IDOR & MASS ASSIGNMENT)
  // -------------------------------------------------------------------------
  app.get('/api/v1/users/:userId/profile', rateLimit(60, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;

    const targetUserId = String(req.params.userId || '');
    const result = getUserProfileSafe({ actor: ctx, targetUserId });
    if (!result.ok) {
      return res.status(result.status).json({
        error: { code: result.errorCode || 'PROFILE_ACCESS_DENIED', message: result.error },
      });
    }
    return res.json(result.profile);
  });

  app.patch('/api/v1/users/:userId/profile', rateLimit(30, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;

    const targetUserId = String(req.params.userId || '');
    const result = updateUserProfileSafe({
      actor: ctx,
      targetUserId,
      body: (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>,
      ip: req.ip,
    });
    if (!result.ok) {
      return res.status(result.status).json({
        error: { code: result.errorCode || 'PROFILE_UPDATE_DENIED', message: result.error },
      });
    }
    return res.json(result.profile);
  });

  app.post('/api/v1/auth/password/change', rateLimit(15, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;

    const { currentPassword, newPassword } = req.body || {};
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Укажите текущий и новый пароль.' },
      });
    }

    const result = changeAuthenticatedUserPassword({
      userId: ctx.uid,
      currentPassword,
      newPassword,
      keepSessionId: ctx.sessionId,
      ip: req.ip,
    });

    if (!result.ok) {
      const status = result.errorCode === 'CURRENT_PASSWORD_INVALID' ? 401 : 400;
      return res.status(status).json({
        error: { code: result.errorCode || 'PASSWORD_CHANGE_FAILED', message: result.error },
      });
    }
    return res.json({ ok: true });
  });

  // -------------------------------------------------------------------------
  // STAGE 2 PUBLIC CATALOG, CURRICULUM & PROMO CODE VALIDATION ENDPOINTS
  // -------------------------------------------------------------------------
  app.get('/api/v1/cms/catalog', rateLimit(120, 60_000), (_req: Request, res: Response) => {
    return res.json(getPublicCatalogBundle());
  });

  app.get('/api/v1/cms/courses/:courseId', rateLimit(120, 60_000), (req: Request, res: Response) => {
    const authRes = authenticateRequest(req, { enforceCsrfOnCookieMutation: false });
    const isStaff = Boolean(authRes.ok && authRes.context && isStaffAdmin(authRes.context));
    const data = getCourseCurriculumPublicOrStaff(String(req.params.courseId || ''), isStaff);
    if (!data) {
      return res.status(404).json({
        error: { code: 'COURSE_NOT_FOUND', message: 'Курс не найден.' },
      });
    }
    return res.json(data);
  });

  app.post('/api/v1/promos/validate', rateLimit(30, 60_000), (req: Request, res: Response) => {
    const { code, courseId } = req.body || {};
    const result = validatePromoCodeServer({
      code: typeof code === 'string' ? code : '',
      courseId: typeof courseId === 'string' ? courseId : undefined,
    });
    if (!result.ok || !result.promo) {
      return res.status(400).json({
        error: { code: result.errorCode || 'INVALID_PROMO', message: result.error },
      });
    }
    return res.json({
      ok: true,
      promo: result.promo,
      code: result.promo.code,
      discountPercent: result.promo.discountPercent,
    });
  });

  // -------------------------------------------------------------------------
  // STAGE 2 STUDENT CABINET & BACKEND LESSON ACCESS VERIFICATION
  // -------------------------------------------------------------------------
  app.get('/api/v1/cabinet/overview', rateLimit(90, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const merged = getStudentMergedData(ctx.uid, ctx.email);
    const catalog = getPublicCatalogBundle();
    return res.json({
      ok: true,
      uid: ctx.uid,
      email: ctx.email,
      ...merged,
      courses: catalog.courses,
    });
  });

  app.post('/api/v1/cabinet/enroll-free', rateLimit(30, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;

    const courseId = typeof req.body?.courseId === 'string' ? req.body.courseId : '';
    const result = enrollStudentInFreeCourseServer({
      userId: ctx.uid,
      userEmail: ctx.email,
      courseId,
    });
    if (!result.ok) {
      return res.status(400).json({
        error: { code: 'FREE_ENROLL_FAILED', message: result.error },
      });
    }
    return res.status(201).json(result);
  });

  app.post(
    '/api/v1/cabinet/notifications/:notificationId/read',
    rateLimit(60, 60_000),
    (req: Request, res: Response) => {
      const ctx = requireAuth(req, res);
      if (!ctx) return;
      const ok = markStudentNotificationReadServer(
        ctx.uid,
        String(req.params.notificationId || '')
      );
      return res.json({ ok });
    }
  );

  app.get('/api/v1/courses/:courseId/lessons/:lessonId', rateLimit(90, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;

    const courseId = String(req.params.courseId || '');
    const lessonId = String(req.params.lessonId || '');
    const result = getProtectedLessonForStudent({
      userId: ctx.uid,
      userEmail: ctx.email,
      isAdmin: isStaffAdmin(ctx),
      courseId,
      lessonId,
    });

    if (!result.ok) {
      if (result.status === 403) {
        recordSecurityAuditLog({
          actorUserId: ctx.uid,
          actorEmail: ctx.email,
          action:
            result.errorCode === 'SEQUENTIAL_LESSON_LOCKED'
              ? 'SEQUENTIAL_LESSON_ACCESS_BLOCKED'
              : 'IDOR_LOCKED_LESSON_ACCESS_BLOCKED',
          targetType: 'lesson',
          targetId: `${courseId}/${lessonId}`,
          ip: req.ip,
        });
      }
      return res.status(result.status).json({
        error: {
          code: result.errorCode || 'LESSON_ACCESS_DENIED',
          message: result.error,
          requiredPreviousLesson: result.requiredPreviousLesson,
        },
      });
    }

    return res.json({
      ok: true,
      courseId,
      course: result.course,
      lesson: result.lesson,
      content: result.content,
      markers: result.markers,
      progress: result.progress,
    });
  });

  app.post('/api/v1/analytics/video-event', rateLimit(120, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;

    const { courseId, lessonId, videoId, eventType, markerId, positionSec, positionSeconds } =
      req.body || {};
    if (
      typeof courseId !== 'string' ||
      typeof lessonId !== 'string' ||
      ![
        'view_start',
        'segment_replay',
        'drop_off',
        'lesson_complete',
        'marker_click',
        'overlay_view',
      ].includes(String(eventType))
    ) {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Некорректное событие телеметрии видео.' },
      });
    }

    const pos =
      typeof positionSec === 'number'
        ? positionSec
        : typeof positionSeconds === 'number'
          ? positionSeconds
          : 0;

    const event = recordVideoTelemetryEventServer({
      userId: ctx.uid,
      courseId,
      lessonId,
      videoId: typeof videoId === 'string' ? videoId : undefined,
      eventType: eventType === 'overlay_view' ? 'marker_click' : eventType,
      markerId: typeof markerId === 'string' ? markerId : undefined,
      positionSec: pos,
    });
    return res.status(200).json({ ok: true, event });
  });

  app.post('/api/v1/reviews', rateLimit(20, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;

    const { courseId, rating, comment } = req.body || {};
    if (typeof courseId !== 'string' || typeof comment !== 'string') {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Укажите курс и текст отзыва.' },
      });
    }

    const result = submitReviewServer({
      userId: ctx.uid,
      courseId,
      authorName: ctx.displayName || ctx.email,
      rating: typeof rating === 'number' ? rating : 5,
      comment,
    });

    if (!result.ok) {
      return res.status(400).json({
        error: { code: 'REVIEW_SUBMIT_FAILED', message: result.error },
      });
    }
    return res.status(201).json(result);
  });

  app.get('/api/v1/support/tickets', rateLimit(60, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const merged = getStudentMergedData(ctx.uid, ctx.email);
    return res.json({ tickets: merged.supportTickets });
  });

  app.post('/api/v1/support/tickets', rateLimit(20, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;

    const { subject, category, courseId, messageBody, message } = req.body || {};
    const bodyText =
      typeof messageBody === 'string' && messageBody.trim()
        ? messageBody
        : typeof message === 'string'
          ? message
          : '';
    const result = createSupportTicketStudent({
      userId: ctx.uid,
      userEmail: ctx.email,
      userName: ctx.displayName || ctx.email,
      subject: typeof subject === 'string' ? subject : '',
      category,
      courseId: typeof courseId === 'string' ? courseId : undefined,
      messageBody: bodyText,
    });

    if (!result.ok) {
      return res.status(400).json({
        error: { code: 'TICKET_CREATE_FAILED', message: result.error },
      });
    }
    return res.status(201).json(result);
  });

  app.post(
    '/api/v1/support/tickets/:ticketId/reply',
    rateLimit(30, 60_000),
    (req: Request, res: Response) => {
      const ctx = requireAuth(req, res);
      if (!ctx) return;

      const result = replySupportTicketServer({
        ticketId: String(req.params.ticketId || ''),
        senderId: ctx.uid,
        senderName: ctx.displayName || ctx.email,
        senderRole: 'student',
        body: typeof req.body?.body === 'string' ? req.body.body : '',
      });

      if (!result.ok) {
        return res.status(result.status).json({
          error: { code: 'TICKET_REPLY_FAILED', message: result.error },
        });
      }
      return res.json(result);
    }
  );

  // -------------------------------------------------------------------------
  // STAFF ROLE RESOLUTION & PROTECTED BOOTSTRAP CLAIM
  // -------------------------------------------------------------------------
  app.get('/api/auth/role-status', rateLimit(60, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const status = resolveServerStaffRole(ctx.uid, ctx.email);
    return res.json({
      ...status,
      role: status.isSuperAdmin ? 'superadmin' : ctx.role,
    });
  });

  app.post('/api/auth/claim-superadmin', rateLimit(10, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    if (!ctx.emailVerified) {
      return res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: 'Требуется подтверждённый аккаунт.' },
      });
    }
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    const result = claimFirstRunSuperAdmin({
      uid: ctx.uid,
      email: ctx.email,
      passcode,
    });
    if (!result.ok) {
      return res.status(403).json({ error: { code: 'CLAIM_DENIED', message: result.error } });
    }

    promoteUserToAdminRole({ uid: ctx.uid, role: 'superadmin' });
    // Rotate session upon privilege elevation (Session Fixation protection)
    const rotated = rotateServerSession({
      currentSessionId: ctx.sessionId,
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
    if (rotated.ok && rotated.token) {
      attachSessionCookie(res, rotated.token);
    }

    return res.json({
      claimed: true,
      role: 'superadmin',
      ...(rotated.ok ? { rotatedToken: rotated.token, csrfToken: rotated.csrfToken } : {}),
    });
  });

  // -------------------------------------------------------------------------
  // ADMIN 2FA TOTP & PROTECTED ADMIN ENDPOINTS (Strict Role + 2FA Checks)
  // -------------------------------------------------------------------------
  app.get('/api/admin/2fa/status', rateLimit(60, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: false });
    if (!ctx) return;

    const tokenHeader = String(req.headers['x-admin-2fa-token'] || '');
    const status = getAdminTotpStatus(ctx.uid);
    const sessionVerified =
      ctx.mfaVerified ||
      (tokenHeader ? verifyAdmin2faToken(tokenHeader, ctx.uid, ctx.sessionId) : false);
    return res.json({ ...status, sessionVerified });
  });

  app.post('/api/admin/2fa/setup', rateLimit(15, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: false });
    if (!ctx) return;
    const setup = initAdminTotpSetup(ctx.uid, ctx.email);
    return res.json(setup);
  });

  app.post('/api/admin/2fa/verify', rateLimit(10, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: false });
    if (!ctx) return;

    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (!code || code.length > 24) {
      return res.status(400).json({
        error: {
          code: 'INVALID_CODE',
          message: 'Введите корректный 6-значный код TOTP или резервный код.',
        },
      });
    }
    const result = verifyAdminTotpOrRecovery(ctx.uid, code);
    if (!result.ok) {
      const httpStatus = result.errorCode === 'LOCKED_OUT' ? 429 : 403;
      return res.status(httpStatus).json({
        error: {
          code: result.errorCode || 'TOTP_MISMATCH',
          message: result.errorMessage || 'Неверный код подтверждения 2FA.',
        },
      });
    }

    markSessionMfaVerified(ctx.sessionId);
    const signed = signAdmin2faToken(ctx.uid, ctx.email, ctx.sessionId);

    recordSecurityAuditLog({
      actorUserId: ctx.uid,
      actorEmail: ctx.email,
      action: 'ADMIN_2FA_VERIFIED',
      targetType: 'admin_session',
      targetId: ctx.sessionId,
      details: { usedRecovery: result.usedRecovery },
      ip: req.ip,
    });

    return res.json({
      verified: true,
      usedRecovery: result.usedRecovery,
      admin2faToken: signed.token,
      expiresAt: new Date(signed.expiresAt).toISOString(),
    });
  });

  app.post('/api/admin/2fa/reset', rateLimit(10, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: false });
    if (!ctx) return;

    // Require either an already 2FA-verified session OR a valid current TOTP/recovery code
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    const header2fa = String(req.headers['x-admin-2fa-token'] || '');
    const hasActive2fa =
      ctx.mfaVerified || (header2fa ? verifyAdmin2faToken(header2fa, ctx.uid, ctx.sessionId) : false);

    if (!hasActive2fa) {
      if (!code) {
        return res.status(403).json({
          error: {
            code: 'ADMIN_2FA_REQUIRED',
            message: 'Для перевыпуска 2FA подтвердите текущий TOTP-код или резервный код.',
          },
        });
      }
      const check = verifyAdminTotpOrRecovery(ctx.uid, code);
      if (!check.ok) {
        return res.status(403).json({
          error: {
            code: check.errorCode || 'TOTP_MISMATCH',
            message: check.errorMessage || 'Неверный текущий код 2FA.',
          },
        });
      }
    }

    const freshSetup = disableAndResetAdminTotp(ctx.uid, ctx.email);
    recordSecurityAuditLog({
      actorUserId: ctx.uid,
      actorEmail: ctx.email,
      action: 'ADMIN_2FA_RESET_AND_ROTATED',
      targetType: 'admin_user',
      targetId: ctx.uid,
      ip: req.ip,
    });

    return res.json(freshSetup);
  });

  app.get('/api/admin/access-check', rateLimit(60, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    return res.json({
      ok: true,
      uid: ctx.uid,
      email: ctx.email,
      role: ctx.role,
      mfaVerified: true,
    });
  });

  app.get('/api/admin/users', rateLimit(30, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    return res.json({
      users: getAllUsersForAdmin(),
    });
  });

  app.get('/api/admin/audit-logs', rateLimit(30, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    return res.json({
      logs: getSecurityAuditLogs(100),
    });
  });

  // -------------------------------------------------------------------------
  // STAGE 2 FULL 15-SECTION ADMIN PANEL ENDPOINTS (RBAC + 2FA Protected)
  // -------------------------------------------------------------------------
  app.get('/api/admin/snapshot', rateLimit(60, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    return res.json(getFullAdminPanelSnapshot());
  });

  // Section 2: Courses & Course Info Blocks
  app.post('/api/admin/courses', rateLimit(30, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const body = req.body || {};
    if (typeof body.title !== 'string' || !body.title.trim()) {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Укажите название курса.' },
      });
    }
    const course = upsertCourseAdmin({
      course: body,
      actor: { uid: ctx.uid, email: ctx.email },
    });
    return res.status(200).json({ ok: true, course });
  });

  app.put('/api/admin/courses/:courseId', rateLimit(30, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const body = req.body || {};
    if (typeof body.title !== 'string' || !body.title.trim()) {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Укажите название курса.' },
      });
    }
    const course = upsertCourseAdmin({
      course: { ...body, id: String(req.params.courseId || '') },
      actor: { uid: ctx.uid, email: ctx.email },
    });
    return res.json({ ok: true, course });
  });

  app.post('/api/admin/courses/:courseId/duplicate', rateLimit(20, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const result = duplicateCourseAdmin({
      courseId: String(req.params.courseId || ''),
      actor: { uid: ctx.uid, email: ctx.email },
    });
    if (!result.ok) {
      return res.status(404).json({
        error: { code: 'COURSE_NOT_FOUND', message: result.error },
      });
    }
    return res.status(200).json(result);
  });

  app.delete('/api/admin/courses/:courseId', rateLimit(20, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const confirmed =
      req.body?.confirmed === false || req.query?.confirmed === 'false' ? false : true;
    const result = softDeleteCourseAdmin({
      courseId: String(req.params.courseId || ''),
      confirmed,
      actor: { uid: ctx.uid, email: ctx.email },
    });
    if (!result.ok) {
      const status = result.errorCode === 'CONFIRMATION_REQUIRED' ? 400 : 404;
      return res.status(status).json({
        error: { code: result.errorCode || 'DELETE_FAILED', message: result.error },
      });
    }
    return res.json(result);
  });

  app.put('/api/admin/courses/:courseId/info-blocks', rateLimit(30, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const blocks = Array.isArray(req.body?.blocks) ? req.body.blocks : [];
    const result = saveCourseInfoBlocksAdmin({
      courseId: String(req.params.courseId || ''),
      blocks,
      actor: { uid: ctx.uid, email: ctx.email },
    });
    if (!result.ok) {
      return res.status(404).json({
        error: { code: 'COURSE_NOT_FOUND', message: result.error },
      });
    }
    return res.json(result);
  });

  // Section 3: Modules, Lessons & Drag-and-Drop Reordering
  app.post('/api/admin/modules', rateLimit(30, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const { id, courseId, title, description, position } = req.body || {};
    if (typeof courseId !== 'string' || typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Укажите курс и название модуля.' },
      });
    }
    const result = upsertModuleAdmin({
      id: typeof id === 'string' ? id : undefined,
      courseId,
      title,
      description,
      position,
      actor: { uid: ctx.uid, email: ctx.email },
    });
    if (!result.ok) {
      return res.status(400).json({ error: { code: 'MODULE_SAVE_FAILED', message: result.error } });
    }
    return res.status(201).json(result);
  });

  app.put('/api/admin/modules/:moduleId', rateLimit(30, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const { courseId, title, description, position } = req.body || {};
    if (typeof courseId !== 'string' || typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Укажите курс и название модуля.' },
      });
    }
    const result = upsertModuleAdmin({
      id: String(req.params.moduleId || ''),
      courseId,
      title,
      description,
      position,
      actor: { uid: ctx.uid, email: ctx.email },
    });
    if (!result.ok) {
      return res.status(400).json({ error: { code: 'MODULE_SAVE_FAILED', message: result.error } });
    }
    return res.json(result);
  });

  app.delete('/api/admin/modules/:moduleId', rateLimit(20, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const result = softDeleteModuleAdmin({
      moduleId: String(req.params.moduleId || ''),
      actor: { uid: ctx.uid, email: ctx.email },
    });
    if (!result.ok) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: result.error } });
    }
    return res.json(result);
  });

  app.post('/api/admin/lessons', rateLimit(30, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const body = req.body || {};
    if (typeof body.courseId !== 'string' || typeof body.title !== 'string' || !body.title.trim()) {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Укажите курс и название урока.' },
      });
    }
    const result = upsertLessonAdmin({
      ...body,
      actor: { uid: ctx.uid, email: ctx.email },
    });
    if (!result.ok) {
      return res.status(400).json({ error: { code: 'LESSON_SAVE_FAILED', message: result.error } });
    }
    return res.status(201).json(result);
  });

  app.put('/api/admin/lessons/:lessonId', rateLimit(30, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const body = req.body || {};
    if (typeof body.courseId !== 'string' || typeof body.title !== 'string' || !body.title.trim()) {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Укажите курс и название урока.' },
      });
    }
    const result = upsertLessonAdmin({
      ...body,
      id: String(req.params.lessonId || ''),
      actor: { uid: ctx.uid, email: ctx.email },
    });
    if (!result.ok) {
      return res.status(400).json({ error: { code: 'LESSON_SAVE_FAILED', message: result.error } });
    }
    return res.json(result);
  });

  app.delete('/api/admin/lessons/:lessonId', rateLimit(20, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const result = softDeleteLessonAdmin({
      lessonId: String(req.params.lessonId || ''),
      actor: { uid: ctx.uid, email: ctx.email },
    });
    if (!result.ok) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: result.error } });
    }
    return res.json(result);
  });

  app.put('/api/admin/courses/:courseId/reorder', rateLimit(40, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const result = reorderCurriculumAdmin({
      courseId: String(req.params.courseId || ''),
      orderedModuleIds: req.body?.orderedModuleIds,
      orderedLessons: req.body?.orderedLessons,
      orderedLessonIds: req.body?.orderedLessonIds,
      actor: { uid: ctx.uid, email: ctx.email },
    });
    return res.json(result);
  });

  // Section 4: Interactive Video Editor (Priority Feature)
  app.get('/api/admin/video-editor/:lessonId', rateLimit(60, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const data = getVideoEditorLessonData(String(req.params.lessonId || ''));
    if (!data) {
      return res.status(404).json({ error: { code: 'LESSON_NOT_FOUND', message: 'Урок не найден.' } });
    }
    return res.json(data);
  });

  const handleReplaceLessonVideo = (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const result = replaceLessonVideoAdmin({
      lessonId: String(req.params.lessonId || ''),
      videoUrl: typeof req.body?.videoUrl === 'string' ? req.body.videoUrl : '',
      videoAssetId: typeof req.body?.videoAssetId === 'string' ? req.body.videoAssetId : undefined,
      title: typeof req.body?.title === 'string' ? req.body.title : undefined,
      actor: { uid: ctx.uid, email: ctx.email },
    });
    if (!result.ok) {
      return res.status(400).json({ error: { code: 'VIDEO_REPLACE_FAILED', message: result.error } });
    }
    return res.json(result);
  };

  app.put('/api/admin/video-editor/:lessonId/video', rateLimit(30, 60_000), handleReplaceLessonVideo);
  app.post('/api/admin/video-editor/:lessonId/video', rateLimit(30, 60_000), handleReplaceLessonVideo);

  const handleUpsertVideoMarker = (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const body = req.body || {};
    const targetLessonId = String(req.params.lessonId || body.lessonId || '');
    const targetMarkerId = String(req.params.markerId || body.id || '');
    const result = upsertVideoMarkerAdmin({
      id: targetMarkerId || undefined,
      lessonId: targetLessonId,
      kind: body.kind,
      startTimeSec: Number(body.startTimeSec || 0),
      endTimeSec: Number(body.endTimeSec ?? Number(body.startTimeSec || 0) + 4),
      overlayAppearSec: body.overlayAppearSec,
      overlayDisappearSec: body.overlayDisappearSec,
      title: typeof body.title === 'string' ? body.title : '',
      description: typeof body.description === 'string' ? body.description : '',
      attachments: Array.isArray(body.attachments) ? body.attachments : [],
      position: body.position,
      actor: { uid: ctx.uid, email: ctx.email },
    });
    if (!result.ok) {
      return res.status(400).json({ error: { code: 'MARKER_SAVE_FAILED', message: result.error } });
    }
    return res.status(200).json(result);
  };

  app.post('/api/admin/video-editor/markers', rateLimit(40, 60_000), handleUpsertVideoMarker);
  app.post('/api/admin/video-editor/:lessonId/markers', rateLimit(40, 60_000), handleUpsertVideoMarker);
  app.put('/api/admin/video-editor/:lessonId/markers/:markerId', rateLimit(40, 60_000), handleUpsertVideoMarker);

  const handleDeleteVideoMarker = (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const result = deleteVideoMarkerAdmin({
      lessonId: req.params.lessonId ? String(req.params.lessonId) : undefined,
      markerId: String(req.params.markerId || ''),
      actor: { uid: ctx.uid, email: ctx.email },
    });
    if (!result.ok) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: result.error } });
    }
    return res.json(result);
  };

  app.delete('/api/admin/video-editor/markers/:markerId', rateLimit(30, 60_000), handleDeleteVideoMarker);
  app.delete('/api/admin/video-editor/:lessonId/markers/:markerId', rateLimit(30, 60_000), handleDeleteVideoMarker);

  // Section 5: Shared Media Library with Published-Course Deletion Guard
  app.get('/api/admin/media', rateLimit(60, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const category = typeof req.query.category === 'string' ? (req.query.category as never) : 'all';
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const sortBy = typeof req.query.sortBy === 'string' ? (req.query.sortBy as never) : 'newest';
    return res.json(getMediaLibrarySummary({ category, search, sortBy }));
  });

  app.post('/api/admin/media', rateLimit(30, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const body = req.body || {};
    const result = registerMediaAssetAdmin({
      title: typeof body.title === 'string' ? body.title : '',
      category: body.category || 'other',
      url: typeof body.url === 'string' ? body.url : '',
      storageKey: typeof body.storageKey === 'string' ? body.storageKey : undefined,
      mimeType: typeof body.mimeType === 'string' ? body.mimeType : undefined,
      sizeBytes: typeof body.sizeBytes === 'number' ? body.sizeBytes : undefined,
      usedInCourseIds: Array.isArray(body.usedInCourseIds) ? body.usedInCourseIds : [],
      actor: { uid: ctx.uid, email: ctx.email },
    });
    if (!result.ok) {
      return res.status(400).json({ error: { code: 'MEDIA_REGISTER_FAILED', message: result.error } });
    }
    return res.status(201).json(result);
  });

  const handleBindMediaAsset = (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const { courseId, lessonId, applyAs } = req.body || {};
    const result = bindMediaAssetToCourseAdmin({
      assetId: String(req.params.assetId || ''),
      courseId: typeof courseId === 'string' ? courseId : '',
      lessonId: typeof lessonId === 'string' ? lessonId : undefined,
      applyAs,
      actor: { uid: ctx.uid, email: ctx.email },
    });
    if (!result.ok) {
      return res.status(400).json({ error: { code: 'MEDIA_BIND_FAILED', message: result.error } });
    }
    return res.json(result);
  };

  app.post('/api/admin/media/:assetId/bind', rateLimit(30, 60_000), handleBindMediaAsset);
  app.post('/api/admin/media/:assetId/link', rateLimit(30, 60_000), handleBindMediaAsset);

  app.delete('/api/admin/media/:assetId', rateLimit(20, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const forceConfirmed = Boolean(
      req.body?.forceConfirmed ||
        req.query?.forceConfirmed === 'true' ||
        req.query?.force === 'true' ||
        req.body?.force === true
    );
    const result = deleteMediaAssetAdmin({
      assetId: String(req.params.assetId || ''),
      forceConfirmed,
      actor: { uid: ctx.uid, email: ctx.email },
    });
    if (!result.ok) {
      return res.status(result.status).json({
        error: {
          code: result.errorCode || 'MEDIA_DELETE_BLOCKED',
          message: result.error,
          publishedCoursesUsingAsset: result.publishedCoursesUsingAsset,
          publishedCourseTitles: result.publishedCourseTitles || [],
        },
      });
    }
    return res.json(result);
  });

  // Section 6: Students Management, Manual Access Grant/Revoke & Account Block/Unblock
  app.get('/api/admin/students', rateLimit(60, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    return res.json(getAdminStudentsList(search));
  });

  app.post('/api/admin/students/:userId/access', rateLimit(30, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const targetUserId = String(req.params.userId || '');
    const targetUser = getUserById(targetUserId);
    const { courseId, status, action, reason, userEmail } = req.body || {};
    const resolvedStatus: 'active' | 'revoked' =
      status === 'revoked' || action === 'revoke' ? 'revoked' : 'active';

    const result = grantOrRevokeCourseAccessAdmin({
      userId: targetUserId,
      userEmail: targetUser?.email || (typeof userEmail === 'string' ? userEmail : ''),
      courseId: typeof courseId === 'string' ? courseId : '',
      status: resolvedStatus,
      reason: typeof reason === 'string' ? reason : '',
      actor: { uid: ctx.uid, email: ctx.email },
    });

    if (!result.ok) {
      return res.status(400).json({
        error: { code: result.errorCode || 'MANUAL_ACCESS_FAILED', message: result.error },
      });
    }
    return res.json(result);
  });

  app.post('/api/admin/students/:userId/status', rateLimit(20, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const status = req.body?.status === 'blocked' ? 'blocked' : 'active';
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
    const result = setUserAccountStatusAdmin({
      targetUserId: String(req.params.userId || ''),
      status,
      actorUid: ctx.uid,
      actorEmail: ctx.email,
      reason,
    });
    if (!result.ok) {
      return res.status(400).json({
        error: { code: 'USER_STATUS_UPDATE_FAILED', message: result.error },
      });
    }
    return res.json(result);
  });

  app.post('/api/admin/students/:userId/role', rateLimit(20, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const role = req.body?.role;
    if (!['student', 'teacher', 'moderator', 'manager', 'admin', 'superadmin'].includes(String(role))) {
      return res.status(400).json({
        error: { code: 'INVALID_ROLE', message: 'Указана недопустимая роль.' },
      });
    }
    const ok = promoteUserToAdminRole({
      uid: String(req.params.userId || ''),
      role,
    });
    if (!ok) {
      return res.status(404).json({
        error: { code: 'USER_NOT_FOUND', message: 'Пользователь не найден.' },
      });
    }
    return res.json({ ok: true, role });
  });

  // Sections 7 & 8: Orders, Payments & Financial Reports
  app.get('/api/admin/orders', rateLimit(60, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    return res.json(getAdminOrdersAndPayments());
  });

  const handleUpdateOrderStatus = (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const newStatus = req.body?.status;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
    const result = updateOrderStatusByAdmin({
      orderId: String(req.params.orderId || ''),
      newStatus,
      reason,
      actor: { uid: ctx.uid, email: ctx.email },
    });
    if (!result.ok) {
      return res.status(result.status).json({
        error: { code: result.errorCode || 'ORDER_UPDATE_DENIED', message: result.error },
      });
    }
    return res.json(result);
  };

  app.patch('/api/admin/orders/:orderId/status', rateLimit(20, 60_000), handleUpdateOrderStatus);
  app.post('/api/admin/orders/:orderId/status', rateLimit(20, 60_000), handleUpdateOrderStatus);

  // Section 9: Promo Codes
  app.post('/api/admin/promos', rateLimit(30, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const body = req.body || {};
    const result = upsertPromoCodeAdmin({
      code: typeof body.code === 'string' ? body.code : '',
      discountPercent: Number(body.discountPercent || 10),
      maxUses: Number(body.maxUses || 50),
      expiresAt: typeof body.expiresAt === 'string' ? body.expiresAt : undefined,
      applicableCourseIds: Array.isArray(body.applicableCourseIds) ? body.applicableCourseIds : [],
      isActive: body.isActive,
      actor: { uid: ctx.uid, email: ctx.email },
    });
    if (!result.ok) {
      return res.status(400).json({ error: { code: 'PROMO_SAVE_FAILED', message: result.error } });
    }
    return res.status(201).json(result);
  });

  const handleTogglePromo = (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const result = togglePromoCodeAdmin({
      code: String(req.params.code || req.params.promoId || ''),
      actor: { uid: ctx.uid, email: ctx.email },
    });
    if (!result.ok) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: result.error } });
    }
    return res.json(result);
  };

  app.patch('/api/admin/promos/:code/toggle', rateLimit(30, 60_000), handleTogglePromo);
  app.post('/api/admin/promos/:promoId/toggle', rateLimit(30, 60_000), handleTogglePromo);

  // Section 10: Reviews Moderation
  const handleModerateReview = (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const status = req.body?.status;
    if (!['published', 'rejected', 'delete'].includes(String(status))) {
      return res.status(400).json({
        error: { code: 'INVALID_STATUS', message: 'Укажите статус: published, rejected или delete.' },
      });
    }
    const result = moderateReviewServerAdmin({
      reviewId: String(req.params.reviewId || ''),
      status,
      actor: { uid: ctx.uid, email: ctx.email },
    });
    if (!result.ok) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: result.error } });
    }
    return res.json(result);
  };

  app.patch('/api/admin/reviews/:reviewId', rateLimit(30, 60_000), handleModerateReview);
  app.post('/api/admin/reviews/:reviewId/moderate', rateLimit(30, 60_000), handleModerateReview);
  app.delete('/api/admin/reviews/:reviewId', rateLimit(30, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const result = moderateReviewServerAdmin({
      reviewId: String(req.params.reviewId || ''),
      status: 'delete',
      actor: { uid: ctx.uid, email: ctx.email },
    });
    if (!result.ok) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: result.error } });
    }
    return res.json(result);
  });

  // Section 11: Student Notifications Dispatch
  app.post('/api/admin/notifications', rateLimit(30, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const { targetUserId, userId, title, body, category, notificationKind, kind } = req.body || {};
    const resolvedTarget =
      typeof targetUserId === 'string' && targetUserId
        ? targetUserId
        : typeof userId === 'string' && userId && userId !== 'all'
          ? userId
          : 'ALL_STUDENTS';
    const result = sendNotificationByAdmin({
      targetUserId: resolvedTarget,
      title: typeof title === 'string' ? title : '',
      body: typeof body === 'string' ? body : '',
      category,
      notificationKind: notificationKind || kind,
      actor: { uid: ctx.uid, email: ctx.email },
    });
    if (!result.ok) {
      return res.status(400).json({ error: { code: 'NOTIFICATION_FAILED', message: result.error } });
    }
    return res.status(201).json(result);
  });

  // Section 12: Support Tickets Reply & Status Update
  const handleAdminSupportReply = (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const result = replySupportTicketServer({
      ticketId: String(req.params.ticketId || ''),
      senderId: ctx.uid,
      senderName: ctx.displayName || 'Администратор ZEFIRELLE',
      senderRole: 'admin',
      body: typeof req.body?.body === 'string' ? req.body.body : '',
      newStatus: req.body?.status,
    });
    if (!result.ok) {
      return res.status(result.status).json({
        error: { code: 'SUPPORT_REPLY_FAILED', message: result.error },
      });
    }
    return res.json(result);
  };

  app.post('/api/admin/support/:ticketId/reply', rateLimit(30, 60_000), handleAdminSupportReply);
  app.post('/api/admin/support/tickets/:ticketId/reply', rateLimit(30, 60_000), handleAdminSupportReply);
  app.post('/api/admin/support/tickets/:ticketId/status', rateLimit(30, 60_000), handleAdminSupportReply);

  // Section 13: Real Event-Driven Analytics
  app.get('/api/admin/analytics', rateLimit(60, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    return res.json(getRealPlatformAnalytics());
  });

  // Section 14: Site Settings & Soft-Delete Trash Recovery
  const handleUpdateSiteSettings = (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const settings = updateSiteSettingsServerAdmin({
      settings: req.body || {},
      actor: { uid: ctx.uid, email: ctx.email },
    });
    return res.json({ ok: true, siteSettings: settings, settings });
  };

  app.put('/api/admin/settings', rateLimit(20, 60_000), handleUpdateSiteSettings);
  app.post('/api/admin/settings', rateLimit(20, 60_000), handleUpdateSiteSettings);

  app.post('/api/admin/trash/:trashId/restore', rateLimit(20, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    const result = restoreTrashItemAdmin({
      trashId: String(req.params.trashId || ''),
      actor: { uid: ctx.uid, email: ctx.email },
    });
    if (!result.ok) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: result.error } });
    }
    return res.json(result);
  });

  // -------------------------------------------------------------------------
  // ORDER & PAYMENT SAGA ENDPOINTS (YooKassa & T-Bank + RabbitMQ Outbox)
  // -------------------------------------------------------------------------
  app.post('/api/payments/checkout', rateLimit(20, 60_000), async (req: Request, res: Response) => {
    const start = Date.now();
    const ctx = requireAuth(req, res);
    if (!ctx) return;

    const { orderId, courseId, courseTitle, amountKopecks, discountKopecks, provider } = req.body || {};
    if (
      typeof orderId !== 'string' ||
      !/^[a-zA-Z0-9_-]{3,128}$/.test(orderId) ||
      typeof courseId !== 'string' ||
      !/^[a-zA-Z0-9_-]{2,128}$/.test(courseId) ||
      typeof courseTitle !== 'string' ||
      typeof amountKopecks !== 'number' ||
      !Number.isInteger(amountKopecks) ||
      amountKopecks < 0
    ) {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Некорректные параметры заказа.' },
      });
    }

    const providerName: PaymentProviderName =
      provider === 'tbank' ? 'tbank' : provider === 'test_sandbox' ? 'test_sandbox' : 'yookassa';

    // Register order in Order Service (`order_db`) with `pending` status & publish `order.created`
    createSagaOrder({
      orderId,
      userId: ctx.uid,
      userEmail: ctx.email,
      courseId,
      courseTitleSnapshot: courseTitle.slice(0, 160),
      basePriceKopecks: amountKopecks + (typeof discountKopecks === 'number' ? discountKopecks : 0),
      discountKopecks: typeof discountKopecks === 'number' ? discountKopecks : 0,
      provider: providerName,
    });

    const adapter = getPaymentProvider(providerName);
    const appUrl = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');

    try {
      const checkout = await adapter.createCheckout({
        orderId,
        courseId,
        courseTitle: courseTitle.slice(0, 160),
        amountKopecks,
        customerEmail: ctx.email,
        returnUrl: `${appUrl}/payment/success?orderId=${encodeURIComponent(orderId)}`,
      });
      recordTraceSpan('payment-service', 'POST /api/payments/checkout', Date.now() - start);
      return res.json({
        orderId,
        isTestMode: providerName === 'test_sandbox',
        ...checkout,
      });
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : 'PAYMENT_PROVIDER_ERROR';
      if (errMsg === 'ORDER_ALREADY_PAID') {
        return res.status(409).json({
          error: {
            code: 'ORDER_ALREADY_PAID',
            message: 'Этот заказ уже оплачен. Повторное списание заблокировано.',
          },
        });
      }
      return res.status(502).json({
        error: {
          code: 'PAYMENT_PROVIDER_ERROR',
          message: 'Не удалось инициализировать платёж у провайдера.',
        },
      });
    }
  });

  /**
   * Read-only payment return verification endpoint for `/payment/success` & `/payment/error`.
   * CRITICAL SECURITY INVARIANT: Never mutates order status or grants enrollment on redirect!
   */
  app.get('/api/payments/verify-return/:orderId', rateLimit(60, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;

    const orderId = String(req.params.orderId || '');
    const order = getSagaOrder(orderId);
    const cmsOrder = loadCmsState().orders.find((o) => o.id === orderId);

    if (!order && !cmsOrder) {
      return res.json({
        orderId,
        foundInGateway: false,
        status: 'pending_webhook',
        enrollmentGranted: false,
        securityNote:
          'Доступ к курсу открывается исключительно после верификации подписанного серверного webhook.',
      });
    }

    const ownerUserId = order?.userId || cmsOrder?.userId || '';
    // Enforce IDOR protection: a user cannot inspect another user's order
    if (ownerUserId !== ctx.uid && !isStaffAdmin(ctx)) {
      recordSecurityAuditLog({
        actorUserId: ctx.uid,
        actorEmail: ctx.email,
        action: 'IDOR_ORDER_VERIFY_BLOCKED',
        targetType: 'order',
        targetId: orderId,
        ip: req.ip,
      });
      return res.status(403).json({
        error: { code: 'FORBIDDEN_ORDER_ACCESS', message: 'Доступ к чужому заказу запрещён.' },
      });
    }

    const resolvedCourseId = order?.courseId || cmsOrder?.courseId || '';
    const enrollments = getUserSagaEnrollments(ownerUserId);
    const activeEnrollment =
      enrollments.some((e) => e.courseId === resolvedCourseId && e.status === 'active') ||
      hasStudentCourseAccess(ownerUserId, resolvedCourseId);

    return res.json({
      orderId,
      foundInGateway: true,
      courseId: resolvedCourseId,
      courseTitle: order?.courseTitleSnapshot || cmsOrder?.courseTitleSnapshot || '',
      finalAmountKopecks: order?.finalAmountKopecks ?? cmsOrder?.finalAmountKopecks ?? 0,
      provider: order?.provider || cmsOrder?.provider || 'yookassa',
      status: order?.status || cmsOrder?.status || 'pending',
      enrollmentGranted: Boolean(activeEnrollment),
      securityNote:
        'Доступ к курсу открывается исключительно после верификации подписанного серверного webhook.',
    });
  });

  // Signed Payment Webhook Endpoint (YooKassa, T-Bank & Test Sandbox) -> Triggers RabbitMQ Outbox Saga
  app.post('/api/payments/webhook/:provider', rateLimit(60, 60_000), (req: Request, res: Response) => {
    const start = Date.now();
    const providerParam = req.params.provider;
    if (
      providerParam !== 'yookassa' &&
      providerParam !== 'tbank' &&
      providerParam !== 'test_sandbox'
    ) {
      return res.status(404).json({
        error: { code: 'UNKNOWN_PROVIDER', message: 'Неизвестный платёжный провайдер.' },
      });
    }

    const rawBody =
      (req as Request & { rawBody?: string }).rawBody || JSON.stringify(req.body || {});
    const signature =
      typeof req.headers['x-webhook-signature'] === 'string'
        ? req.headers['x-webhook-signature']
        : undefined;
    const adapter = getPaymentProvider(providerParam);
    const verification = adapter.verifyWebhook(rawBody, signature);

    if (!verification.valid) {
      recordTraceSpan(
        'payment-service',
        `webhook:${providerParam}:invalid_sig`,
        Date.now() - start,
        undefined,
        'error'
      );
      return res.status(401).json({
        error: { code: 'WEBHOOK_SIGNATURE_INVALID', message: verification.reason },
      });
    }

    if (!verification.duplicate && verification.orderId && verification.eventId) {
      const order = getSagaOrder(verification.orderId);
      const routingKey =
        verification.paymentStatus === 'succeeded'
          ? 'payment.succeeded'
          : verification.paymentStatus === 'refunded'
            ? 'payment.refunded'
            : verification.paymentStatus === 'canceled' || verification.paymentStatus === 'failed'
              ? 'payment.canceled'
              : null;

      if (routingKey) {
        const userEmail =
          order?.userEmail || req.body?.object?.metadata?.userEmail || '';
        const courseTitle =
          order?.courseTitleSnapshot || req.body?.object?.metadata?.courseTitle || '';

        publishOutboxEvent({
          eventId: verification.eventId,
          sourceService: 'payment-service',
          routingKey,
          aggregateId: verification.orderId,
          payload: {
            orderId: verification.orderId,
            provider: providerParam,
            paymentStatus: verification.paymentStatus,
            userId: order?.userId || req.body?.object?.metadata?.userId || '',
            userEmail,
            courseId: order?.courseId || req.body?.object?.metadata?.courseId || '',
            courseTitle,
          },
        });

        if (verification.paymentStatus === 'succeeded' && userEmail) {
          void getActiveEmailProvider().sendPurchaseConfirmation({
            toEmail: userEmail,
            orderId: verification.orderId,
            courseTitle: courseTitle || 'Курс ZEFIRELLE',
            amountRubles: Math.round((order?.finalAmountKopecks || 0) / 100),
          });
        }
      }
    }

    recordTraceSpan(
      'payment-service',
      `webhook:${providerParam}:${verification.paymentStatus}`,
      Date.now() - start
    );
    return res.json({
      received: true,
      duplicate: verification.duplicate,
      eventId: verification.eventId,
      orderId: verification.orderId,
      paymentStatus: verification.paymentStatus,
      message: verification.reason,
    });
  });

  // Stage 3: Test Sandbox Webhook Trigger (Strictly disabled in production)
  app.post('/api/payments/test-sandbox/trigger', rateLimit(30, 60_000), (req: Request, res: Response) => {
    if (IS_PROD) {
      return res.status(403).json({
        error: {
          code: 'TEST_PAYMENT_DISABLED_IN_PROD',
          message: 'Тестовый платёжный шлюз строго отключён в production.',
        },
      });
    }
    const ctx = requireAuth(req, res);
    if (!ctx) return;

    const { orderId, status, outcome, eventId } = req.body || {};
    const targetOutcome = String(status || outcome || '');
    const allowedStatuses = ['succeeded', 'failed', 'canceled', 'refunded'];
    if (typeof orderId !== 'string' || !allowedStatuses.includes(targetOutcome)) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Укажите orderId и статус (succeeded | failed | canceled | refunded).',
        },
      });
    }

    const order = getSagaOrder(orderId);
    if (!order) {
      return res.status(404).json({
        error: { code: 'ORDER_NOT_FOUND', message: 'Заказ не найден.' },
      });
    }
    if (order.userId !== ctx.uid && !isStaffAdmin(ctx)) {
      return res.status(403).json({
        error: { code: 'FORBIDDEN_ORDER_ACCESS', message: 'Доступ к чужому заказу запрещён.' },
      });
    }

    const signedBundle = createSignedTestWebhookBundle({
      eventId: typeof eventId === 'string' ? eventId : undefined,
      orderId: order.id,
      userId: order.userId,
      userEmail: order.userEmail,
      courseId: order.courseId,
      courseTitle: order.courseTitleSnapshot,
      status: targetOutcome as 'succeeded' | 'failed' | 'canceled' | 'refunded',
      amountKopecks: order.finalAmountKopecks,
    });

    const adapter = getPaymentProvider('test_sandbox');
    const verification = adapter.verifyWebhook(signedBundle.rawBody, signedBundle.signature);
    if (!verification.valid) {
      return res.status(401).json({
        error: { code: 'WEBHOOK_SIGNATURE_INVALID', message: verification.reason },
      });
    }

    if (!verification.duplicate && verification.orderId && verification.eventId) {
      const routingKey =
        verification.paymentStatus === 'succeeded'
          ? 'payment.succeeded'
          : verification.paymentStatus === 'refunded'
            ? 'payment.refunded'
            : 'payment.canceled';

      publishOutboxEvent({
        eventId: verification.eventId,
        sourceService: 'payment-service',
        routingKey,
        aggregateId: order.id,
        payload: {
          orderId: order.id,
          provider: 'test_sandbox',
          paymentStatus: verification.paymentStatus,
          userId: order.userId,
          userEmail: order.userEmail,
          courseId: order.courseId,
          courseTitle: order.courseTitleSnapshot,
        },
      });
    }

    return res.json({
      ok: true,
      duplicate: verification.duplicate,
      eventId: verification.eventId,
      orderId: order.id,
      paymentStatus: verification.paymentStatus,
      orderStatus: getSagaOrder(order.id)?.status,
      enrollmentGranted: hasActiveSagaEnrollment(order.userId, order.courseId),
    });
  });

  // Payment Refund Endpoint (Admin + 2FA Required) -> Revokes Enrollment via Saga
  app.post('/api/payments/refund', rateLimit(15, 60_000), async (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;

    const { orderId, providerPaymentId, amountKopecks, reason, provider, userId, courseId, courseTitle } =
      req.body || {};
    if (typeof orderId !== 'string' || typeof amountKopecks !== 'number' || amountKopecks < 0) {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Некорректные параметры возврата.' },
      });
    }

    const providerName: PaymentProviderName =
      provider === 'tbank' ? 'tbank' : provider === 'test_sandbox' ? 'test_sandbox' : 'yookassa';
    const adapter = getPaymentProvider(providerName);
    const refund = await adapter.createRefund({
      orderId,
      providerPaymentId:
        typeof providerPaymentId === 'string' ? providerPaymentId : `pay_${orderId}`,
      amountKopecks,
      reason: typeof reason === 'string' ? reason : 'Возврат по решению администратора',
    });

    publishOutboxEvent({
      eventId: `evt_refund_${refund.refundId}`,
      sourceService: 'payment-service',
      routingKey: 'payment.refunded',
      aggregateId: orderId,
      payload: {
        orderId,
        refundId: refund.refundId,
        userId: typeof userId === 'string' ? userId : getSagaOrder(orderId)?.userId || '',
        courseId: typeof courseId === 'string' ? courseId : getSagaOrder(orderId)?.courseId || '',
        courseTitle:
          typeof courseTitle === 'string'
            ? courseTitle
            : getSagaOrder(orderId)?.courseTitleSnapshot || '',
        reason,
      },
    });

    return res.json(refund);
  });

  // -------------------------------------------------------------------------
  // USER ORDERS, ENROLLMENTS, LEARNING PROGRESS & NOTIFICATIONS (IDOR-Protected)
  // -------------------------------------------------------------------------
  app.get('/api/v1/orders/:userId', rateLimit(60, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;

    const targetUserId = String(req.params.userId || '');
    if (ctx.uid !== targetUserId && !isStaffAdmin(ctx)) {
      recordSecurityAuditLog({
        actorUserId: ctx.uid,
        actorEmail: ctx.email,
        action: 'IDOR_ORDERS_READ_BLOCKED',
        targetType: 'orders',
        targetId: targetUserId,
        ip: req.ip,
      });
      return res.status(403).json({
        error: {
          code: 'FORBIDDEN_IDOR',
          message: 'Доступ к заказам другого пользователя запрещён.',
        },
      });
    }
    const merged = getStudentMergedData(targetUserId, ctx.email);
    return res.json({
      orders: merged.orders,
      enrollments: merged.enrollments,
    });
  });

  app.post('/api/v1/learning/progress', rateLimit(60, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;

    const { courseId, lessonId, completed, lastPositionSeconds } = req.body || {};
    if (typeof courseId !== 'string' || typeof lessonId !== 'string') {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Укажите courseId и lessonId.' },
      });
    }
    const record = saveStudentLessonProgressServer({
      userId: ctx.uid,
      courseId,
      lessonId,
      completed: Boolean(completed),
      lastPositionSeconds: typeof lastPositionSeconds === 'number' ? lastPositionSeconds : 0,
    });
    return res.json(record);
  });

  app.get('/api/v1/learning/progress', rateLimit(60, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const merged = getStudentMergedData(ctx.uid, ctx.email);
    return res.json({
      progress: merged.progress,
      notifications: merged.notifications,
    });
  });

  // -------------------------------------------------------------------------
  // VIDEO SERVICE & MEDIA SERVICE (Protected Playback Tokens & S3 Validation)
  // -------------------------------------------------------------------------
  app.post('/api/video/playback-token', rateLimit(60, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;

    const { assetId, courseId, lessonId } = req.body || {};
    if (
      typeof assetId !== 'string' ||
      !/^[a-zA-Z0-9_-]{2,160}$/.test(assetId) ||
      typeof courseId !== 'string' ||
      typeof lessonId !== 'string'
    ) {
      return res.status(400).json({
        error: { code: 'INVALID_ASSET', message: 'Некорректный идентификатор видео.' },
      });
    }

    // Server-side truth check: never trust client-supplied `isFreePreview` for paid courses
    const catalogMeta = lookupCatalogLesson(courseId, lessonId);
    const isFreePreviewServer = catalogMeta.isFreePreviewLesson;
    const hasAccess =
      isFreePreviewServer ||
      hasStudentCourseAccess(ctx.uid, courseId) ||
      hasActiveSagaEnrollment(ctx.uid, courseId) ||
      isStaffAdmin(ctx);

    if (!hasAccess) {
      recordSecurityAuditLog({
        actorUserId: ctx.uid,
        actorEmail: ctx.email,
        action: 'IDOR_VIDEO_PLAYBACK_TOKEN_DENIED',
        targetType: 'video_lesson',
        targetId: `${courseId}/${lessonId}`,
        ip: req.ip,
      });
      return res.status(403).json({
        error: {
          code: 'LESSON_ACCESS_DENIED',
          message: 'Урок закрыт: требуется активный оплаченный доступ к курсу.',
        },
      });
    }

    const token = issueSignedPlaybackToken({
      assetId,
      userId: ctx.uid,
      userEmail: ctx.email,
      courseId,
      lessonId,
    });

    return res.json(token);
  });

  app.post('/api/video/upload-session', rateLimit(20, 60_000), async (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;

    const title = typeof req.body?.title === 'string' ? req.body.title : 'ZEFIRELLE Lesson';
    try {
      const session = await createVideoUploadSession(title);
      return res.json(session);
    } catch {
      return res.status(502).json({
        error: { code: 'VIDEO_PROVIDER_ERROR', message: 'Ошибка инициализации загрузки видео.' },
      });
    }
  });

  // Media Service: Validate file MIME, extension, size, magic bytes & issue S3 presigned upload URL
  app.post('/api/media/presign-upload', rateLimit(30, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;

    const { fileName, mimeType, sizeBytes, magicHex, isPrivate } = req.body || {};
    if (
      typeof fileName !== 'string' ||
      typeof mimeType !== 'string' ||
      typeof sizeBytes !== 'number'
    ) {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Укажите fileName, mimeType и sizeBytes.' },
      });
    }

    const validation = validateAndRegisterMediaUpload({
      fileName,
      mimeType,
      sizeBytes,
      magicHex: typeof magicHex === 'string' ? magicHex : undefined,
      uploadedBy: ctx.uid,
      isPrivate: isPrivate !== false,
    });

    if (!validation.ok) {
      return res.status(400).json({
        error: {
          code: validation.errorCode || 'MEDIA_VALIDATION_FAILED',
          message: validation.errorMessage,
        },
      });
    }
    return res.status(201).json(validation);
  });

  // Media Service: Issue temporary signed S3 URL for course materials (PDF technological cards)
  app.post('/api/media/presign-download', rateLimit(60, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;

    const { storageKey, courseId } = req.body || {};
    if (typeof storageKey !== 'string' || typeof courseId !== 'string') {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Некорректные параметры файла.' },
      });
    }

    // Server-side truth check: never trust client `hasClientEnrollment` or `isFreePreview`
    const bundle = INITIAL_SEED_COURSES.find((b) => b.course.id === courseId);
    const isFreeCourse = Boolean(bundle && bundle.course.priceKopecks === 0);

    const result = issuePresignedMaterialDownload({
      storageKey,
      userId: ctx.uid,
      courseId,
      isFreePreview: isFreeCourse,
      isAdmin: isStaffAdmin(ctx),
    });
    if (!result.ok) {
      recordSecurityAuditLog({
        actorUserId: ctx.uid,
        actorEmail: ctx.email,
        action: 'IDOR_PRIVATE_FILE_DOWNLOAD_DENIED',
        targetType: 's3_file',
        targetId: storageKey,
        ip: req.ip,
      });
      return res.status(403).json({
        error: { code: 'MATERIAL_ACCESS_DENIED', message: result.error },
      });
    }
    return res.json(result);
  });

  // -------------------------------------------------------------------------
  // STAGE 3: LOCAL VIDEO PROVIDER, BINARY UPLOAD VALIDATION, PROTECTED STREAMING,
  // COMMUNICATIONS STATUS, INTERNAL MICROSERVICES DLQ & BACKUP/RESTORE ENGINE
  // -------------------------------------------------------------------------

  // 1. List & Search Local Video Provider Catalog
  app.get('/api/admin/video-provider/videos', rateLimit(60, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;

    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const provider = getActiveVideoStorageProvider();
    const videos = provider.listVideos({ search });

    return res.json({
      activeProvider: provider.providerName,
      isConfigured: provider.isConfigured(),
      count: videos.length,
      videos: videos.map((v) => ({
        ...v,
        availability: provider.checkVideoAvailability(v.videoId),
      })),
    });
  });

  // 2. Inspect Single Video File Metadata & Disk Availability
  app.get(
    '/api/admin/video-provider/videos/:videoId',
    rateLimit(60, 60_000),
    (req: Request, res: Response) => {
      const ctx = requireAdminRole(req, res, { require2FA: true });
      if (!ctx) return;

      const videoId = String(req.params.videoId || '');
      const provider = getActiveVideoStorageProvider();
      const video = provider.getVideoMetadata(videoId);
      if (!video) {
        return res.status(404).json({
          error: { code: 'VIDEO_NOT_FOUND', message: 'Видеофайл не найден.' },
        });
      }

      return res.json({
        video,
        processing: provider.getProcessingStatus(videoId),
        availability: provider.checkVideoAvailability(videoId),
      });
    }
  );

  // 3. Upload Video File from Computer (Raw Binary or Base64 JSON) with Magic-Byte Inspection
  app.post(
    '/api/admin/video-provider/upload',
    rateLimit(25, 60_000),
    async (req: Request, res: Response) => {
      const ctx = requireAdminRole(req, res, { require2FA: true });
      if (!ctx) return;

      let buffer: Buffer;
      let originalFileName = '';
      let declaredMimeType = '';
      let title = '';
      let durationSeconds = 300;
      let attachToLessonId = '';

      if (Buffer.isBuffer(req.body)) {
        buffer = req.body;
        try {
          originalFileName = decodeURIComponent(String(req.headers['x-file-name'] || ''));
        } catch {
          originalFileName = String(req.headers['x-file-name'] || '');
        }
        declaredMimeType = String(req.headers['x-mime-type'] || req.headers['content-type'] || '');
        try {
          title = decodeURIComponent(String(req.headers['x-video-title'] || ''));
        } catch {
          title = String(req.headers['x-video-title'] || '');
        }
        durationSeconds = Number(req.headers['x-duration-seconds'] || 300);
        attachToLessonId = String(req.headers['x-attach-lesson-id'] || '').trim();
      } else {
        const bodyObj = (req.body || {}) as Record<string, unknown>;
        originalFileName = String(bodyObj.fileName || bodyObj.originalFileName || '');
        declaredMimeType = String(bodyObj.mimeType || bodyObj.declaredMimeType || '');
        title = String(bodyObj.title || '');
        durationSeconds = Number(bodyObj.durationSeconds || 300);
        attachToLessonId = String(bodyObj.attachToLessonId || '').trim();
        const b64 =
          typeof bodyObj.contentBase64 === 'string'
            ? bodyObj.contentBase64
            : typeof bodyObj.base64Data === 'string'
              ? bodyObj.base64Data
              : '';
        buffer = b64 ? Buffer.from(b64, 'base64') : Buffer.alloc(0);
      }

      const provider = getActiveVideoStorageProvider();
      const uploadRes = await provider.uploadVideo({
        buffer,
        originalFileName,
        declaredMimeType,
        title: title || originalFileName,
        durationSeconds,
        attachToLessonId: attachToLessonId || undefined,
        uploadedByUid: ctx.uid,
        uploadedByEmail: ctx.email,
      });

      if (!uploadRes.ok || !uploadRes.video) {
        recordSecurityAuditLog({
          actorUserId: ctx.uid,
          actorEmail: ctx.email,
          action: 'REJECTED_VIDEO_UPLOAD',
          targetType: 'video_upload',
          targetId: originalFileName.slice(0, 80) || 'unknown',
          details: { errorCode: uploadRes.errorCode, reason: uploadRes.errorMessage },
          ip: req.ip,
        });
        const status =
          uploadRes.errorCode === 'FILE_TOO_LARGE'
            ? 413
            : uploadRes.errorCode === 'PATH_TRAVERSAL_BLOCKED' ||
                uploadRes.errorCode === 'FILE_NAME_REQUIRED'
              ? 400
              : 415;
        return res.status(status).json({
          error: {
            code: uploadRes.errorCode || 'VIDEO_UPLOAD_REJECTED',
            message: uploadRes.errorMessage || 'Загрузка видео отклонена проверкой безопасности.',
          },
        });
      }

      const video = uploadRes.video;

      // Also register in Shared Media Library for unified visibility
      registerMediaAssetAdmin({
        title: video.title,
        category: 'video',
        mimeType: video.mimeType,
        sizeBytes: video.sizeBytes,
        url: `/api/v1/video/stream/${video.videoId}`,
        storageKey: video.storageKey,
        actor: { uid: ctx.uid, email: ctx.email },
      });

      if (attachToLessonId) {
        const cmsState = loadCmsState();
        const lesson = cmsState.lessons.find((l) => l.id === attachToLessonId);
        if (lesson) {
          replaceLessonVideoAdmin({
            lessonId: lesson.id,
            videoAssetId: video.videoId,
            videoUrl: `/api/v1/video/stream/${video.videoId}?courseId=${encodeURIComponent(lesson.courseId)}&lessonId=${encodeURIComponent(lesson.id)}`,
            title: video.title,
            actor: { uid: ctx.uid, email: ctx.email },
          });
        }
      }

      recordSecurityAuditLog({
        actorUserId: ctx.uid,
        actorEmail: ctx.email,
        action: 'LOCAL_VIDEO_UPLOADED',
        targetType: 'video',
        targetId: video.videoId,
        details: {
          originalFileName: video.originalFileName,
          format: video.detectedFormat,
          sizeBytes: video.sizeBytes,
          sha256Hash: video.sha256Hash,
        },
        ip: req.ip,
      });

      return res.status(201).json({
        ok: true,
        video,
        availability: provider.checkVideoAvailability(video.videoId),
      });
    }
  );

  // 4. Attach or Replace Lesson Video from Local Video Provider
  app.post(
    '/api/admin/video-provider/videos/:videoId/attach',
    rateLimit(30, 60_000),
    (req: Request, res: Response) => {
      const ctx = requireAdminRole(req, res, { require2FA: true });
      if (!ctx) return;

      const videoId = String(req.params.videoId || '');
      const { courseId, lessonId } = req.body || {};
      if (typeof courseId !== 'string' || typeof lessonId !== 'string') {
        return res.status(400).json({
          error: { code: 'VALIDATION_ERROR', message: 'Укажите courseId и lessonId.' },
        });
      }

      const video = localVideoProvider.getVideoMetadata(videoId);
      if (!video) {
        return res.status(404).json({
          error: { code: 'VIDEO_NOT_FOUND', message: 'Видеофайл не найден в хранилище.' },
        });
      }

      attachVideoToLessonInIndex(videoId, lessonId);
      const replaceRes = replaceLessonVideoAdmin({
        lessonId,
        videoAssetId: video.videoId,
        videoUrl: `/api/v1/video/stream/${video.videoId}?courseId=${encodeURIComponent(courseId)}&lessonId=${encodeURIComponent(lessonId)}`,
        title: video.title,
        actor: { uid: ctx.uid, email: ctx.email },
      });

      if (!replaceRes.ok) {
        return res.status(400).json({
          error: { code: 'LESSON_ATTACH_FAILED', message: replaceRes.error },
        });
      }

      return res.json({
        ok: true,
        video: localVideoProvider.getVideoMetadata(videoId),
        lesson: replaceRes.lesson,
      });
    }
  );

  // 5. Delete Video from Local Video Provider
  app.delete(
    '/api/admin/video-provider/videos/:videoId',
    rateLimit(25, 60_000),
    (req: Request, res: Response) => {
      const ctx = requireAdminRole(req, res, { require2FA: true });
      if (!ctx) return;

      const videoId = String(req.params.videoId || '');
      const force = req.query.force === 'true' || req.body?.force === true;
      const delRes = localVideoProvider.deleteVideo({ videoId, force });

      if (!delRes.ok) {
        const status = delRes.errorCode === 'VIDEO_ATTACHED_TO_LESSONS' ? 409 : 404;
        return res.status(status).json({
          error: { code: delRes.errorCode || 'DELETE_FAILED', message: delRes.errorMessage },
        });
      }

      recordSecurityAuditLog({
        actorUserId: ctx.uid,
        actorEmail: ctx.email,
        action: 'LOCAL_VIDEO_DELETED',
        targetType: 'video',
        targetId: videoId,
        ip: req.ip,
      });

      return res.json(delRes);
    }
  );

  // 6. Upload Binary Media File (Images, Covers, PDFs, Additional Materials) with Magic-Byte Validation
  app.post(
    '/api/admin/media/upload-binary',
    rateLimit(30, 60_000),
    (req: Request, res: Response) => {
      const ctx = requireAdminRole(req, res, { require2FA: true });
      if (!ctx) return;

      let buffer: Buffer;
      let originalFileName = '';
      let declaredMimeType = '';
      let category: UploadFileCategory = 'image';
      let title = '';

      if (Buffer.isBuffer(req.body)) {
        buffer = req.body;
        try {
          originalFileName = decodeURIComponent(String(req.headers['x-file-name'] || ''));
        } catch {
          originalFileName = String(req.headers['x-file-name'] || '');
        }
        declaredMimeType = String(req.headers['x-mime-type'] || req.headers['content-type'] || '');
        const rawCat = String(req.headers['x-media-category'] || 'image');
        category = (['video', 'image', 'cover', 'pdf', 'other'].includes(rawCat)
          ? rawCat
          : 'image') as UploadFileCategory;
        try {
          title = decodeURIComponent(String(req.headers['x-media-title'] || ''));
        } catch {
          title = String(req.headers['x-media-title'] || '');
        }
      } else {
        const bodyObj = (req.body || {}) as Record<string, unknown>;
        originalFileName = String(bodyObj.fileName || bodyObj.originalFileName || '');
        declaredMimeType = String(bodyObj.mimeType || bodyObj.declaredMimeType || '');
        const rawCat = String(bodyObj.category || 'image');
        category = (['video', 'image', 'cover', 'pdf', 'other'].includes(rawCat)
          ? rawCat
          : 'image') as UploadFileCategory;
        title = String(bodyObj.title || '');
        const b64 =
          typeof bodyObj.contentBase64 === 'string'
            ? bodyObj.contentBase64
            : typeof bodyObj.base64Data === 'string'
              ? bodyObj.base64Data
              : '';
        buffer = b64 ? Buffer.from(b64, 'base64') : Buffer.alloc(0);
      }

      const mediaDir = getLocalMediaStorageDir();
      const validation = validateUploadedFileBinary({
        buffer,
        declaredFileName: originalFileName,
        declaredMimeType,
        expectedCategory: category,
        targetDirectory: mediaDir,
        prefix: 'med',
      });

      if (!validation.ok || !validation.safeAbsolutePath || !validation.internalFileName) {
        recordSecurityAuditLog({
          actorUserId: ctx.uid,
          actorEmail: ctx.email,
          action: 'REJECTED_MALICIOUS_OR_INVALID_FILE_UPLOAD',
          targetType: 'media_upload',
          targetId: originalFileName.slice(0, 80) || 'unknown',
          details: {
            category,
            errorCode: validation.errorCode,
            reason: validation.errorMessage,
          },
          ip: req.ip,
        });
        return res.status(validation.status).json({
          error: {
            code: validation.errorCode || 'FILE_UPLOAD_REJECTED',
            message: validation.errorMessage || 'Файл не прошёл проверку безопасности.',
          },
        });
      }

      fs.writeFileSync(validation.safeAbsolutePath, buffer);
      const relStorageKey = path
        .relative(path.resolve(process.cwd()), validation.safeAbsolutePath)
        .replace(/\\/g, '/');

      const regRes = registerMediaAssetAdmin({
        title: title || validation.sanitizedOriginalName || originalFileName,
        category,
        mimeType: validation.detectedMimeType || declaredMimeType,
        sizeBytes: validation.sizeBytes || buffer.length,
        url: `/api/v1/media/private/${validation.internalFileName}`,
        storageKey: relStorageKey,
        actor: { uid: ctx.uid, email: ctx.email },
      });

      return res.status(201).json({
        ok: true,
        asset: regRes.asset,
        fileSecurity: {
          detectedFormat: validation.detectedFormat,
          detectedMimeType: validation.detectedMimeType,
          sha256Hash: validation.sha256Hash,
          sizeBytes: validation.sizeBytes,
          storageKey: relStorageKey,
        },
      });
    }
  );

  // 7. Protected Video Stream Endpoint (Anti-Direct-Link, Live Revocation & HTTP Range Support)
  app.get('/api/v1/video/stream/:videoId', rateLimit(120, 60_000), (req: Request, res: Response) => {
    const videoId = String(req.params.videoId || '').trim();
    const courseIdQuery = typeof req.query.courseId === 'string' ? req.query.courseId.trim() : '';
    const lessonIdQuery = typeof req.query.lessonId === 'string' ? req.query.lessonId.trim() : '';
    const playbackTokenQuery =
      typeof req.query.playbackToken === 'string' ? req.query.playbackToken.trim() : '';

    let userId = '';
    let courseId = courseIdQuery;
    let lessonId = lessonIdQuery;
    let isAdminUser = false;

    // Step 1: Verify either an active server session OR a signed short-lived playbackToken
    const sessionAuth = authenticateRequest(req, { enforceCsrfOnCookieMutation: false });
    if (sessionAuth.ok && sessionAuth.context) {
      userId = sessionAuth.context.uid;
      isAdminUser = isStaffAdmin(sessionAuth.context);
    } else if (sessionAuth.errorCode === 'ACCOUNT_BLOCKED') {
      return res.status(403).json({
        error: {
          code: 'ACCOUNT_BLOCKED',
          message: 'Учётная запись заблокирована администратором. Доступ к видео закрыт.',
        },
      });
    } else if (playbackTokenQuery) {
      const tokenCheck = verifySignedPlaybackToken(playbackTokenQuery, videoId);
      if (!tokenCheck.ok || !tokenCheck.payload) {
        return res.status(401).json({
          error: {
            code: tokenCheck.errorCode || 'PLAYBACK_TOKEN_INVALID',
            message: tokenCheck.errorMessage || 'Недействительная защищённая ссылка на видео.',
          },
        });
      }
      userId = tokenCheck.payload.userId;
      courseId = courseId || tokenCheck.payload.courseId;
      lessonId = lessonId || tokenCheck.payload.lessonId;
    } else {
      return res.status(401).json({
        error: {
          code: 'VIDEO_AUTH_REQUIRED',
          message: 'Прямой доступ к защищённому видео без авторизации запрещён.',
        },
      });
    }

    // Step 2: Live Account Status Check (Scenario 6 & 10: even if playbackToken is unexpired, a blocked account is immediately denied!)
    const userEntity = getUserById(userId);
    if (!userEntity || userEntity.status !== 'active') {
      return res.status(403).json({
        error: {
          code: 'ACCOUNT_BLOCKED',
          message: 'Учётная запись заблокирована или деактивирована. Воспроизведение видео прекращено.',
        },
      });
    }

    if (userEntity.role === 'admin' || userEntity.role === 'superadmin') {
      isAdminUser = true;
    }

    // Step 3: Live Course & Lesson Access Verification (Scenario 5 & 6: immediate denial after access revocation!)
    if (!isAdminUser) {
      if (!courseId || !lessonId) {
        return res.status(403).json({
          error: {
            code: 'COURSE_CONTEXT_REQUIRED',
            message: 'Для доступа к видеоуроку необходимо указать курс и урок.',
          },
        });
      }

      const lessonAccess = getProtectedLessonForStudent({
        userId,
        userEmail: userEntity.email,
        courseId,
        lessonId,
        isAdmin: false,
      });

      if (!lessonAccess.ok) {
        return res.status(lessonAccess.status).json({
          error: {
            code: lessonAccess.errorCode || 'VIDEO_ACCESS_DENIED',
            message: lessonAccess.error || 'Доступ к видеоуроку закрыт или отозван.',
          },
        });
      }
    }

    // Step 4: Resolve video binary on disk and stream with HTTP Range support
    const videoRecord = localVideoProvider.getVideoMetadata(videoId);
    if (!videoRecord) {
      return res.status(404).json({
        error: { code: 'VIDEO_NOT_FOUND', message: 'Видеофайл не найден в хранилище.' },
      });
    }

    const diskPath = resolveVideoAbsoluteDiskPath(videoRecord);
    if (!diskPath || !fs.existsSync(diskPath)) {
      return res.status(404).json({
        error: { code: 'VIDEO_FILE_MISSING_ON_DISK', message: 'Бинарный файл видео отсутствует на диске.' },
      });
    }

    const stat = fs.statSync(diskPath);
    const fileSize = stat.size;
    const range = req.headers.range;

    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', videoRecord.mimeType || 'video/mp4');

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
      if (isNaN(start) || isNaN(end) || start >= fileSize || end >= fileSize || start > end) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`);
        return res.end();
      }
      const chunkSize = end - start + 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
      res.setHeader('Content-Length', String(chunkSize));
      const stream = fs.createReadStream(diskPath, { start, end });
      return stream.pipe(res);
    }

    res.status(200);
    res.setHeader('Content-Length', String(fileSize));
    const stream = fs.createReadStream(diskPath);
    return stream.pipe(res);
  });

  // 8. Protected Private Media File Delivery (`/api/v1/media/private/:fileName`)
  app.get('/api/v1/media/private/:fileName', rateLimit(60, 60_000), (req: Request, res: Response) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;

    const rawFileName = String(req.params.fileName || '').trim();
    if (
      !rawFileName ||
      rawFileName.includes('..') ||
      rawFileName.includes('/') ||
      rawFileName.includes('\\')
    ) {
      return res.status(400).json({
        error: { code: 'PATH_TRAVERSAL_BLOCKED', message: 'Некорректное имя файла.' },
      });
    }

    const courseId = typeof req.query.courseId === 'string' ? req.query.courseId.trim() : '';
    if (!isStaffAdmin(ctx)) {
      if (!courseId || (!hasStudentCourseAccess(ctx.uid, courseId) && !hasActiveSagaEnrollment(ctx.uid, courseId))) {
        return res.status(403).json({
          error: {
            code: 'MATERIAL_ACCESS_DENIED',
            message: 'Доступ к закрытому материалу разрешён только ученикам курса.',
          },
        });
      }
    }

    const mediaDir = getLocalMediaStorageDir();
    const safePath = path.resolve(mediaDir, rawFileName);
    if (!safePath.startsWith(mediaDir + path.sep) || !fs.existsSync(safePath)) {
      return res.status(404).json({
        error: { code: 'MEDIA_NOT_FOUND', message: 'Файл не найден в защищённом хранилище.' },
      });
    }

    res.setHeader('Cache-Control', 'private, no-store');
    return res.sendFile(safePath);
  });

  // 9. Communications Providers Status (Email & SMS)
  app.get('/api/admin/communications/status', rateLimit(60, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    return res.json(getCommunicationProvidersStatus());
  });

  // 10. Internal Microservice Mesh DLQ Inspection (Requires X-Internal-Service-Token)
  app.get('/api/internal/microservices/dlq', rateLimit(30, 60_000), (req: Request, res: Response) => {
    const internalToken =
      typeof req.headers['x-internal-service-token'] === 'string'
        ? req.headers['x-internal-service-token']
        : undefined;
    const verification = verifyInternalServiceToken(internalToken);
    if (!verification.ok) {
      return res.status(401).json({
        error: {
          code: 'INTERNAL_SERVICE_UNAUTHORIZED',
          message: verification.error || 'Недействительный внутренний сервисный токен.',
        },
      });
    }
    return res.json({
      authenticatedService: verification.sourceService,
      dlqMessages: getDeadLetterQueueMessages(),
    });
  });

  // 11. Platform Backup & Restore Endpoints (Admin + 2FA Required)
  app.get('/api/admin/backups', rateLimit(30, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;
    return res.json({ backups: listPlatformBackups() });
  });

  app.post('/api/admin/backups/create', rateLimit(15, 60_000), (req: Request, res: Response) => {
    const ctx = requireAdminRole(req, res, { require2FA: true });
    if (!ctx) return;

    const note = typeof req.body?.note === 'string' ? req.body.note : undefined;
    const created = createPlatformBackup({
      actorUid: ctx.uid,
      actorEmail: ctx.email,
      note,
    });
    return res.status(201).json(created);
  });

  app.post(
    '/api/admin/backups/:backupId/verify',
    rateLimit(30, 60_000),
    (req: Request, res: Response) => {
      const ctx = requireAdminRole(req, res, { require2FA: true });
      if (!ctx) return;

      const result = verifyBackupIntegrity(String(req.params.backupId || ''));
      if (!result.ok) {
        return res.status(result.status).json({
          error: { code: result.errorCode, message: result.errorMessage },
        });
      }
      return res.json(result);
    }
  );

  app.post(
    '/api/admin/backups/:backupId/restore',
    rateLimit(10, 60_000),
    (req: Request, res: Response) => {
      const ctx = requireAdminRole(req, res, { require2FA: true });
      if (!ctx) return;

      const result = restorePlatformBackup({
        backupId: String(req.params.backupId || ''),
        actorUid: ctx.uid,
        actorEmail: ctx.email,
      });
      if (!result.ok) {
        return res.status(result.status).json({
          error: { code: result.errorCode, message: result.errorMessage },
        });
      }
      return res.json(result);
    }
  );

  // Serve static brand & flower assets with aggressive browser caching
  app.use(
    '/assets',
    express.static(path.resolve(__dirname, 'public/assets'), {
      maxAge: '30d',
      immutable: true,
    })
  );

  // Global Safe Error Handler (Masks internal stack traces & DB errors — Requirement 8)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const isBodyTooLarge =
      typeof err === 'object' &&
      err !== null &&
      'type' in err &&
      (err as { type?: string }).type === 'entity.too.large';
    if (isBodyTooLarge) {
      return res.status(413).json({
        error: {
          code: 'PAYLOAD_TOO_LARGE',
          message: 'Размер запроса превышает допустимый лимит (100 КБ).',
        },
      });
    }
    return res.status(500).json({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Внутренняя ошибка сервера. Детали скрыты политикой безопасности.',
      },
    });
  });

  return app;
}

async function startServer() {
  const app = createApp();

  // Mount Vite middleware in development or serve built dist in production
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { maxAge: '7d' }));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ZEFIRELLE Academy server running on http://0.0.0.0:${PORT}`);
  });
}

// Start HTTP listener when executed outside of test runner
if (!process.env.NODE_TEST_CONTEXT && process.env.ZEFIRELLE_TEST_MODE !== '1') {
  startServer().catch((err) => {
    console.error('Fatal server startup error:', err);
    process.exit(1);
  });
}

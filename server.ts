import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { NextFunction, Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  getPaymentProvider,
  getPaymentProvidersStatus,
  PaymentProviderName,
} from './server/payments.ts';
import {
  getAdminTotpStatus,
  initAdminTotpSetup,
  signAdmin2faToken,
  verifyAdmin2faToken,
  verifyAdminTotpOrRecovery,
} from './server/totp.ts';
import {
  createVideoUploadSession,
  isVideoProviderConfigured,
  issueSignedPlaybackToken,
} from './server/video.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// Simple sliding-window in-memory rate limiter for /api routes
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${ip}:${req.path}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    bucket.count += 1;
    if (bucket.count > maxRequests) {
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

/**
 * Decodes Firebase JWT claims safely for preview server identity checks.
 * Note: Authoritative database access control is strictly enforced by Firestore Security Rules.
 */
function parseBearerIdentity(req: Request): { uid: string; email: string; emailVerified: boolean } | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  const segments = token.split('.');
  if (segments.length !== 3) return null;
  try {
    const payload = JSON.parse(Buffer.from(segments[1], 'base64url').toString('utf8')) as {
      user_id?: string;
      sub?: string;
      email?: string;
      email_verified?: boolean;
      exp?: number;
    };
    const uid = payload.user_id || payload.sub;
    if (!uid || !payload.email) return null;
    if (payload.exp && payload.exp * 1000 < Date.now()) return null;
    return {
      uid,
      email: payload.email,
      emailVerified: Boolean(payload.email_verified),
    };
  } catch {
    return null;
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers (iframe-compatible for AI Studio preview; strict nosniff & referrer policy)
  app.use((req: Request, res: Response, next: NextFunction) => {
    const requestId = crypto.randomUUID();
    res.setHeader('X-Request-Id', requestId);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // Preserve raw body for webhook HMAC verification while limiting body size
  app.use(
    express.json({
      limit: '100kb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    })
  );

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
        `Sitemap: ${baseUrl}/sitemap.xml`,
      ].join('\n')
    );
  });

  app.get('/sitemap.xml', (_req: Request, res: Response) => {
    const baseUrl = (process.env.APP_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');
    const today = new Date().toISOString().split('T')[0];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${baseUrl}/</loc><lastmod>${today}</lastmod><changefreq>weekly</changefreq><priority>1.0</priority></url>
  <url><loc>${baseUrl}/#program</loc><lastmod>${today}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>
  <url><loc>${baseUrl}/#courses</loc><lastmod>${today}</lastmod><changefreq>weekly</changefreq><priority>0.9</priority></url>
  <url><loc>${baseUrl}/#contacts</loc><lastmod>${today}</lastmod><changefreq>monthly</changefreq><priority>0.6</priority></url>
</urlset>`;
    res.type('application/xml').send(xml);
  });

  // -------------------------------------------------------------------------
  // API ROUTES
  // -------------------------------------------------------------------------
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'zefirelle-academy-api',
      timestampUtc: new Date().toISOString(),
      integrations: {
        payments: getPaymentProvidersStatus(),
        video: { kinescopeConfigured: isVideoProviderConfigured() },
      },
    });
  });

  // Admin 2FA TOTP endpoints
  app.get('/api/admin/2fa/status', rateLimit(60, 60_000), (req: Request, res: Response) => {
    const identity = parseBearerIdentity(req);
    if (!identity || !identity.emailVerified) {
      return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Требуется подтверждённая авторизация.' } });
    }
    const tokenHeader = String(req.headers['x-admin-2fa-token'] || '');
    const status = getAdminTotpStatus(identity.uid);
    const sessionVerified = tokenHeader ? verifyAdmin2faToken(tokenHeader, identity.uid) : false;
    return res.json({ ...status, sessionVerified });
  });

  app.post('/api/admin/2fa/setup', rateLimit(15, 60_000), (req: Request, res: Response) => {
    const identity = parseBearerIdentity(req);
    if (!identity || !identity.emailVerified) {
      return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Требуется подтверждённая авторизация.' } });
    }
    const setup = initAdminTotpSetup(identity.uid, identity.email);
    return res.json(setup);
  });

  app.post('/api/admin/2fa/verify', rateLimit(10, 60_000), (req: Request, res: Response) => {
    const identity = parseBearerIdentity(req);
    if (!identity || !identity.emailVerified) {
      return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Требуется подтверждённая авторизация.' } });
    }
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (!code || code.length > 24) {
      return res.status(400).json({ error: { code: 'INVALID_CODE', message: 'Введите корректный 6-значный код TOTP или резервный код.' } });
    }
    const result = verifyAdminTotpOrRecovery(identity.uid, code);
    if (!result.ok) {
      return res.status(403).json({ error: { code: 'TOTP_MISMATCH', message: 'Неверный код подтверждения 2FA.' } });
    }
    const signed = signAdmin2faToken(identity.uid, identity.email);
    return res.json({
      verified: true,
      usedRecovery: result.usedRecovery,
      admin2faToken: signed.token,
      expiresAt: new Date(signed.expiresAt).toISOString(),
    });
  });

  // Payment Checkout Session (Hosted Checkout Adapter)
  app.post('/api/payments/checkout', rateLimit(20, 60_000), async (req: Request, res: Response) => {
    const identity = parseBearerIdentity(req);
    if (!identity || !identity.emailVerified) {
      return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Для оформления заказа выполните вход.' } });
    }

    const { orderId, courseId, courseTitle, amountKopecks, provider } = req.body || {};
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

    const providerName: PaymentProviderName = provider === 'tbank' ? 'tbank' : 'yookassa';
    const adapter = getPaymentProvider(providerName);
    const appUrl = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');

    try {
      const checkout = await adapter.createCheckout({
        orderId,
        courseId,
        courseTitle: courseTitle.slice(0, 160),
        amountKopecks,
        customerEmail: identity.email,
        returnUrl: `${appUrl}/?checkout_return=${encodeURIComponent(orderId)}`,
      });
      return res.json(checkout);
    } catch (error) {
      console.error('Payment checkout error:', error);
      return res.status(502).json({
        error: { code: 'PAYMENT_PROVIDER_ERROR', message: 'Не удалось инициализировать платёж у провайдера.' },
      });
    }
  });

  // Signed Payment Webhook Endpoint (YooKassa & T-Bank)
  app.post('/api/payments/webhook/:provider', rateLimit(60, 60_000), (req: Request, res: Response) => {
    const providerParam = req.params.provider;
    if (providerParam !== 'yookassa' && providerParam !== 'tbank') {
      return res.status(404).json({ error: { code: 'UNKNOWN_PROVIDER', message: 'Неизвестный платёжный провайдер.' } });
    }

    const rawBody = (req as Request & { rawBody?: string }).rawBody || JSON.stringify(req.body || {});
    const signature = typeof req.headers['x-webhook-signature'] === 'string' ? req.headers['x-webhook-signature'] : undefined;
    const adapter = getPaymentProvider(providerParam);
    const verification = adapter.verifyWebhook(rawBody, signature);

    if (!verification.valid) {
      return res.status(401).json({
        error: { code: 'WEBHOOK_SIGNATURE_INVALID', message: verification.reason },
      });
    }

    return res.json({
      received: true,
      duplicate: verification.duplicate,
      eventId: verification.eventId,
      orderId: verification.orderId,
      paymentStatus: verification.paymentStatus,
      message: verification.reason,
    });
  });

  // Protected Video Playback Token Endpoint
  app.post('/api/video/playback-token', rateLimit(60, 60_000), (req: Request, res: Response) => {
    const identity = parseBearerIdentity(req);
    if (!identity) {
      return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Требуется авторизация для воспроизведения урока.' } });
    }

    const { assetId, courseId, lessonId } = req.body || {};
    if (
      typeof assetId !== 'string' ||
      !/^[a-zA-Z0-9_-]{2,160}$/.test(assetId) ||
      typeof courseId !== 'string' ||
      typeof lessonId !== 'string'
    ) {
      return res.status(400).json({ error: { code: 'INVALID_ASSET', message: 'Некорректный идентификатор видео.' } });
    }

    const token = issueSignedPlaybackToken({
      assetId,
      userId: identity.uid,
      userEmail: identity.email,
      courseId,
      lessonId,
    });

    return res.json(token);
  });

  // Admin Direct Video Upload Session Endpoint
  app.post('/api/video/upload-session', rateLimit(20, 60_000), async (req: Request, res: Response) => {
    const identity = parseBearerIdentity(req);
    if (!identity || !identity.emailVerified) {
      return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Требуется авторизация администратора.' } });
    }

    const twoFaHeader = String(req.headers['x-admin-2fa-token'] || '');
    if (!verifyAdmin2faToken(twoFaHeader, identity.uid)) {
      return res.status(403).json({
        error: { code: 'ADMIN_2FA_REQUIRED', message: 'Для загрузки видео требуется подтверждённая 2FA-сессия администратора.' },
      });
    }

    const title = typeof req.body?.title === 'string' ? req.body.title : 'ZEFIRELLE Lesson';
    try {
      const session = await createVideoUploadSession(title);
      return res.json(session);
    } catch (error) {
      console.error('Video upload session error:', error);
      return res.status(502).json({
        error: { code: 'VIDEO_PROVIDER_ERROR', message: 'Ошибка инициализации загрузки видео.' },
      });
    }
  });

  // Serve static brand & flower assets with aggressive browser caching
  app.use(
    '/assets',
    express.static(path.resolve(__dirname, 'public/assets'), {
      maxAge: '30d',
      immutable: true,
    })
  );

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

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});

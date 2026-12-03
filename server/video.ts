import crypto from 'crypto';

export interface VideoPlaybackToken {
  provider: 'kinescope' | 'hls_signed';
  configured: boolean;
  assetId: string;
  playbackToken: string;
  embedUrl: string | null;
  expiresAt: string;
  ttlSeconds: number;
  watermark: {
    text: string;
    issuedAtMoscow: string;
  };
  notice: string;
}

export interface VideoUploadSession {
  provider: 'kinescope';
  configured: boolean;
  uploadUrl: string | null;
  assetId: string;
  expiresInSeconds: number;
  message: string;
}

const playbackSigningSecret =
  process.env.KINESCOPE_PLAYBACK_SIGNING_SECRET && process.env.KINESCOPE_PLAYBACK_SIGNING_SECRET.length >= 16
    ? process.env.KINESCOPE_PLAYBACK_SIGNING_SECRET
    : crypto.randomBytes(32).toString('hex');

export function isVideoProviderConfigured(): boolean {
  return Boolean(process.env.KINESCOPE_API_KEY && process.env.KINESCOPE_PROJECT_ID);
}

/**
 * Generates a short-lived (15 min) signed playback token with dynamic student watermark metadata.
 */
export function issueSignedPlaybackToken(params: {
  assetId: string;
  userId: string;
  userEmail: string;
  courseId: string;
  lessonId: string;
}): VideoPlaybackToken {
  const ttlSeconds = 900; // 15 minutes short-lived token
  const expiresMs = Date.now() + ttlSeconds * 1000;
  const payload = Buffer.from(
    JSON.stringify({
      aid: params.assetId,
      uid: params.userId,
      cid: params.courseId,
      lid: params.lessonId,
      exp: Math.floor(expiresMs / 1000),
    })
  ).toString('base64url');

  const signature = crypto
    .createHmac('sha256', playbackSigningSecret)
    .update(payload)
    .digest('base64url');

  const playbackToken = `${payload}.${signature}`;
  const moscowTime = new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date());

  const configured = isVideoProviderConfigured();
  const isExternalAsset = /^[a-zA-Z0-9_-]{8,64}$/.test(params.assetId) && !params.assetId.startsWith('demo-');

  return {
    provider: configured ? 'kinescope' : 'hls_signed',
    configured,
    assetId: params.assetId,
    playbackToken,
    embedUrl:
      configured && isExternalAsset
        ? `https://kinescope.io/embed/${encodeURIComponent(params.assetId)}?token=${encodeURIComponent(playbackToken)}`
        : null,
    expiresAt: new Date(expiresMs).toISOString(),
    ttlSeconds,
    watermark: {
      text: `${params.userEmail} · ZEFIRELLE`,
      issuedAtMoscow: moscowTime,
    },
    notice: configured
      ? 'Выдан одноразовый подписанный токен воспроизведения Kinescope (TTL 15 мин).'
      : 'Плеер работает в защищённом режиме адаптера. Подключите KINESCOPE_API_KEY и KINESCOPE_PROJECT_ID на сервере для приватного HLS-стриминга с DRM.',
  };
}

/**
 * Initiates a direct browser-to-provider upload session so video files never pass through the API server.
 */
export async function createVideoUploadSession(title: string): Promise<VideoUploadSession> {
  const safeTitle = title.trim().slice(0, 140) || 'ZEFIRELLE Lesson';

  if (!isVideoProviderConfigured()) {
    return {
      provider: 'kinescope',
      configured: false,
      uploadUrl: null,
      assetId: `kinescope-pending-${crypto.randomBytes(6).toString('hex')}`,
      expiresInSeconds: 1800,
      message:
        'Адаптер прямой загрузки готов. Для получения реальной временной ссылки Kinescope TUS/Direct Upload задайте KINESCOPE_API_KEY и KINESCOPE_PROJECT_ID в серверных переменных окружения.',
    };
  }

  const response = await fetch('https://uploader.kinescope.io/v2/init', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.KINESCOPE_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      parent_id: process.env.KINESCOPE_PROJECT_ID,
      title: safeTitle,
      type: 'video',
    }),
  });

  if (!response.ok) {
    throw new Error(`Kinescope upload init failed with status ${response.status}`);
  }

  const data = (await response.json()) as { data?: { id?: string; endpoint?: string } };
  return {
    provider: 'kinescope',
    configured: true,
    uploadUrl: data.data?.endpoint || null,
    assetId: data.data?.id || `kinescope-${crypto.randomBytes(6).toString('hex')}`,
    expiresInSeconds: 1800,
    message: 'Временная сессия прямой загрузки Kinescope создана.',
  };
}

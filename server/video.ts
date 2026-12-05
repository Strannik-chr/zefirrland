import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

/**
 * ZEFIRELLE — Stage 3 Video Storage Architecture (`VideoStorageProvider`),
 * Local Video Provider, Cloud Video Provider Adapter, and Magic-Byte Binary File Security Engine.
 *
 * Architectural Guarantees:
 * 1. `VideoStorageProvider` interface abstracts local disk storage and future external video hosting
 *    (Kinescope / Cloudflare Stream / Bunny Stream / Mux) so switching providers requires ZERO changes
 *    to course, lesson, or interactive video-editor logic.
 * 2. `LocalVideoProvider` stores video binaries in `storage/videos/` (excluded from Git via `.gitignore`)
 *    and stores only metadata & internal object keys in the database / metadata index.
 * 3. `validateUploadedFileBinary` inspects real file signatures (magic bytes), MIME types, extensions,
 *    file sizes, and blocks Path Traversal (`../`), executables (`MZ`, `ELF`, `#!`, `<?php`, `<script`),
 *    and spoofed extensions/MIME types.
 * 4. Protected streaming (`verifySignedPlaybackToken`) binds playback to `userId`, `courseId`, `lessonId`
 *    with short TTL and enforces live backend re-verification on every chunk/Range request.
 */

export type VideoProcessingStatus = 'uploading' | 'processing' | 'ready' | 'failed' | 'deleted';

export interface VideoFileRecord {
  videoId: string;
  provider: 'local' | 'cloud';
  title: string;
  originalFileName: string;
  internalFileName: string;
  storageKey: string; // e.g. 'storage/videos/vid_xxx.mp4' or 'public/assets/masterclass/stage-01.mp4'
  mimeType: string;
  detectedFormat: 'mp4' | 'webm' | 'mov';
  sizeBytes: number;
  sha256Hash: string;
  durationSeconds: number;
  processingStatus: VideoProcessingStatus;
  isPublicPreviewAsset: boolean;
  attachedLessonIds: string[];
  uploadedByUid: string;
  uploadedByEmail: string;
  createdAt: string;
  updatedAt: string;
}

export interface PlaybackTokenPayload {
  assetId: string;
  userId: string;
  courseId: string;
  lessonId: string;
  iat: number;
  exp: number;
  watermarkHash: string;
}

export interface VideoUploadInput {
  buffer: Buffer;
  originalFileName: string;
  declaredMimeType: string;
  title?: string;
  durationSeconds?: number;
  attachToLessonId?: string;
  uploadedByUid: string;
  uploadedByEmail: string;
}

export interface VideoStorageProvider {
  readonly providerName: 'local' | 'cloud';
  isConfigured(): boolean;
  uploadVideo(input: VideoUploadInput): Promise<{
    ok: boolean;
    errorCode?: string;
    errorMessage?: string;
    video?: VideoFileRecord;
  }>;
  getVideoId(videoIdOrStorageKey: string): string | null;
  getVideoMetadata(videoId: string): VideoFileRecord | null;
  getProcessingStatus(videoId: string): {
    found: boolean;
    status: VideoProcessingStatus;
    progressPercent: number;
  };
  getProtectedPlaybackUrl(params: {
    videoId: string;
    userId: string;
    userEmail: string;
    courseId: string;
    lessonId: string;
  }): {
    ok: boolean;
    error?: string;
    playbackUrl?: string;
    playbackToken?: string;
    expiresAt?: string;
    watermarkText?: string;
  };
  deleteVideo(params: {
    videoId: string;
    force?: boolean;
  }): {
    ok: boolean;
    errorCode?: string;
    errorMessage?: string;
    deletedVideoId?: string;
  };
  checkVideoAvailability(videoId: string): {
    available: boolean;
    existsOnDisk: boolean;
    status: VideoProcessingStatus;
    sizeBytes: number;
  };
  listVideos(query?: { search?: string }): VideoFileRecord[];
}

// ----------------------------------------------------------------------------
// 1. MAGIC-BYTE BINARY FILE VALIDATOR & PATH TRAVERSAL PROTECTION
// ----------------------------------------------------------------------------

export type UploadFileCategory = 'video' | 'image' | 'cover' | 'pdf' | 'other';

export interface FileBinaryValidationResult {
  ok: boolean;
  status: number;
  errorCode?: string;
  errorMessage?: string;
  detectedFormat?: string;
  detectedMimeType?: string;
  sanitizedOriginalName?: string;
  internalFileName?: string;
  safeAbsolutePath?: string;
  sha256Hash?: string;
  sizeBytes?: number;
}

const DANGEROUS_EXTENSIONS = [
  '.exe',
  '.dll',
  '.bat',
  '.cmd',
  '.sh',
  '.bash',
  '.zsh',
  '.php',
  '.phtml',
  '.pl',
  '.py',
  '.rb',
  '.jar',
  '.war',
  '.msi',
  '.vbs',
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.html',
  '.htm',
  '.shtml',
  '.svg',
  '.ps1',
  '.scr',
  '.com',
  '.elf',
  '.bin',
  '.app',
  '.dmg',
];

const CATEGORY_MAX_BYTES: Record<UploadFileCategory, number> = {
  video: 60 * 1024 * 1024, // 60 MB local ceiling per upload chunk/file
  image: 12 * 1024 * 1024, // 12 MB
  cover: 12 * 1024 * 1024, // 12 MB
  pdf: 25 * 1024 * 1024, // 25 MB
  other: 25 * 1024 * 1024, // 25 MB
};

/**
 * Inspects the first bytes of a binary buffer to determine its authentic format
 * and detect disguised executables or scripts.
 */
export function detectBinaryMagicSignature(buffer: Buffer): {
  isExecutableOrScript: boolean;
  threatReason?: string;
  format: 'mp4' | 'webm' | 'mov' | 'jpeg' | 'png' | 'webp' | 'avif' | 'pdf' | 'zip' | 'unknown';
  canonicalMime: string;
  canonicalExt: string;
} {
  if (!buffer || buffer.length < 4) {
    return {
      isExecutableOrScript: false,
      format: 'unknown',
      canonicalMime: 'application/octet-stream',
      canonicalExt: '',
    };
  }

  // 1. Check for dangerous executable & script signatures FIRST
  // Windows MZ / PE executable (`4D 5A`)
  if (buffer[0] === 0x4d && buffer[1] === 0x5a) {
    return {
      isExecutableOrScript: true,
      threatReason: 'Обнаружена сигнатура исполняемого файла Windows PE/MZ (0x4D5A).',
      format: 'unknown',
      canonicalMime: 'application/x-msdownload',
      canonicalExt: '.exe',
    };
  }

  // Linux ELF executable (`7F 45 4C 46`)
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x7f &&
    buffer[1] === 0x45 &&
    buffer[2] === 0x4c &&
    buffer[3] === 0x46
  ) {
    return {
      isExecutableOrScript: true,
      threatReason: 'Обнаружена сигнатура исполняемого бинарного файла ELF (0x7F454C46).',
      format: 'unknown',
      canonicalMime: 'application/x-executable',
      canonicalExt: '.elf',
    };
  }

  // Mach-O binary (`FE ED FA CE` / `FE ED FA CF` / `CF FA ED FE` / `CE FA ED FE`)
  if (
    buffer.length >= 4 &&
    ((buffer[0] === 0xfe && buffer[1] === 0xed && buffer[2] === 0xfa && (buffer[3] === 0xce || buffer[3] === 0xcf)) ||
      ((buffer[0] === 0xce || buffer[0] === 0xcf) && buffer[1] === 0xfa && buffer[2] === 0xed && buffer[3] === 0xfe))
  ) {
    return {
      isExecutableOrScript: true,
      threatReason: 'Обнаружена сигнатура исполняемого бинарного файла macOS Mach-O.',
      format: 'unknown',
      canonicalMime: 'application/x-mach-binary',
      canonicalExt: '.bin',
    };
  }

  // Shell script shebang (`#!` = `23 21`)
  if (buffer[0] === 0x23 && buffer[1] === 0x21) {
    return {
      isExecutableOrScript: true,
      threatReason: 'Обнаружен исполняемый shell-скрипт (#!).',
      format: 'unknown',
      canonicalMime: 'text/x-shellscript',
      canonicalExt: '.sh',
    };
  }

  // Inspect first 512 bytes as UTF-8 text for embedded scripts (`<?php`, `<script`, `<!doctype html`, `<html`, `<svg`)
  const headText = buffer.subarray(0, Math.min(buffer.length, 512)).toString('utf8').toLowerCase();
  if (
    headText.includes('<?php') ||
    headText.includes('<script') ||
    headText.includes('<!doctype html') ||
    headText.includes('<html') ||
    headText.includes('<svg') ||
    headText.includes('javascript:') ||
    headText.includes('powershell') ||
    headText.includes('cmd.exe')
  ) {
    return {
      isExecutableOrScript: true,
      threatReason: 'Обнаружен активный скрипт или HTML/PHP/SVG-код внутри загружаемого файла.',
      format: 'unknown',
      canonicalMime: 'text/html',
      canonicalExt: '.html',
    };
  }

  // 2. Check authentic media & document magic bytes
  // WebM / Matroska (`1A 45 DF A3`)
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3
  ) {
    return {
      isExecutableOrScript: false,
      format: 'webm',
      canonicalMime: 'video/webm',
      canonicalExt: '.webm',
    };
  }

  // ISO Base Media File Format (`ftyp` at bytes 4..7: MP4, MOV, AVIF)
  if (
    buffer.length >= 12 &&
    buffer[4] === 0x66 && // 'f'
    buffer[5] === 0x74 && // 't'
    buffer[6] === 0x79 && // 'y'
    buffer[7] === 0x70 // 'p'
  ) {
    const majorBrand = buffer.subarray(8, 12).toString('ascii').toLowerCase();
    if (majorBrand.startsWith('avif') || majorBrand.startsWith('avis')) {
      return {
        isExecutableOrScript: false,
        format: 'avif',
        canonicalMime: 'image/avif',
        canonicalExt: '.avif',
      };
    }
    if (majorBrand === 'qt  ') {
      return {
        isExecutableOrScript: false,
        format: 'mov',
        canonicalMime: 'video/quicktime',
        canonicalExt: '.mov',
      };
    }
    return {
      isExecutableOrScript: false,
      format: 'mp4',
      canonicalMime: 'video/mp4',
      canonicalExt: '.mp4',
    };
  }

  // PDF (`%PDF-` = `25 50 44 46 2D`)
  if (
    buffer.length >= 5 &&
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  ) {
    return {
      isExecutableOrScript: false,
      format: 'pdf',
      canonicalMime: 'application/pdf',
      canonicalExt: '.pdf',
    };
  }

  // PNG (`89 50 4E 47 0D 0A 1A 0A`)
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return {
      isExecutableOrScript: false,
      format: 'png',
      canonicalMime: 'image/png',
      canonicalExt: '.png',
    };
  }

  // JPEG (`FF D8 FF`)
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return {
      isExecutableOrScript: false,
      format: 'jpeg',
      canonicalMime: 'image/jpeg',
      canonicalExt: '.jpg',
    };
  }

  // WebP (`RIFF` at 0..3 and `WEBP` at 8..11)
  if (
    buffer.length >= 12 &&
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return {
      isExecutableOrScript: false,
      format: 'webp',
      canonicalMime: 'image/webp',
      canonicalExt: '.webp',
    };
  }

  // ZIP / XLSX (`50 4B 03 04`)
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04
  ) {
    return {
      isExecutableOrScript: false,
      format: 'zip',
      canonicalMime: 'application/zip',
      canonicalExt: '.zip',
    };
  }

  return {
    isExecutableOrScript: false,
    format: 'unknown',
    canonicalMime: 'application/octet-stream',
    canonicalExt: '',
  };
}

/**
 * Authoritative binary upload validator for Videos, Images, Covers, PDFs, and Additional Materials.
 */
export function validateUploadedFileBinary(params: {
  buffer: Buffer;
  declaredFileName: string;
  declaredMimeType: string;
  expectedCategory: UploadFileCategory;
  targetDirectory: string;
  prefix?: string;
}): FileBinaryValidationResult {
  const rawName = String(params.declaredFileName || '').trim();
  if (!rawName) {
    return {
      ok: false,
      status: 400,
      errorCode: 'FILE_NAME_REQUIRED',
      errorMessage: 'Не указано имя загружаемого файла.',
    };
  }

  // 1. Block Path Traversal & Null Bytes in filename
  if (
    rawName.includes('..') ||
    rawName.includes('/') ||
    rawName.includes('\\') ||
    rawName.includes('\0') ||
    /[\x00-\x1f]/.test(rawName)
  ) {
    return {
      ok: false,
      status: 400,
      errorCode: 'PATH_TRAVERSAL_BLOCKED',
      errorMessage: 'Запрещены символы обхода директорий (../, слэши, управляющие байты) в имени файла.',
    };
  }

  const lowerName = rawName.toLowerCase();

  // 2. Block dangerous executable or script extensions (including double extensions like `exploit.php.mp4` or `video.mp4.exe`)
  for (const badExt of DANGEROUS_EXTENSIONS) {
    if (lowerName.endsWith(badExt) || lowerName.includes(`${badExt}.`)) {
      return {
        ok: false,
        status: 415,
        errorCode: 'EXECUTABLE_FILE_FORBIDDEN',
        errorMessage: `Загрузка исполняемых файлов и скриптов (${badExt}) строго запрещена.`,
      };
    }
  }

  // 3. Validate non-empty size & category ceiling
  if (!params.buffer || !Buffer.isBuffer(params.buffer) || params.buffer.length < 16) {
    return {
      ok: false,
      status: 400,
      errorCode: 'EMPTY_OR_CORRUPT_FILE',
      errorMessage: 'Файл пуст или повреждён.',
    };
  }

  const maxBytes = CATEGORY_MAX_BYTES[params.expectedCategory] || 25 * 1024 * 1024;
  if (params.buffer.length > maxBytes) {
    return {
      ok: false,
      status: 413,
      errorCode: 'FILE_TOO_LARGE',
      errorMessage: `Размер файла превышает допустимый лимит (${Math.round(maxBytes / (1024 * 1024))} МБ).`,
    };
  }

  // 4. Inspect real magic bytes / binary signature
  const magic = detectBinaryMagicSignature(params.buffer);
  if (magic.isExecutableOrScript) {
    return {
      ok: false,
      status: 415,
      errorCode: 'MALICIOUS_BINARY_SIGNATURE',
      errorMessage: magic.threatReason || 'Обнаружена запрещённая сигнатура исполняемого файла.',
    };
  }

  if (magic.format === 'unknown') {
    return {
      ok: false,
      status: 415,
      errorCode: 'UNRECOGNIZED_MAGIC_BYTES',
      errorMessage: 'Реальная бинарная сигнатура файла (magic bytes) не соответствует поддерживаемым форматам.',
    };
  }

  // 5. Enforce category-specific allowed formats, extensions, and declared MIME consistency
  const declaredMime = String(params.declaredMimeType || '').trim().toLowerCase();

  if (params.expectedCategory === 'video') {
    if (!['mp4', 'webm', 'mov'].includes(magic.format)) {
      return {
        ok: false,
        status: 415,
        errorCode: 'INVALID_VIDEO_FORMAT',
        errorMessage: `Ожидался видеофайл (MP4, WebM, MOV), но реальный формат файла: ${magic.format}.`,
      };
    }
    if (!['.mp4', '.webm', '.mov', '.m4v'].some((ext) => lowerName.endsWith(ext))) {
      return {
        ok: false,
        status: 415,
        errorCode: 'VIDEO_EXTENSION_MISMATCH',
        errorMessage: 'Расширение видеофайла должно быть .mp4, .webm или .mov.',
      };
    }
    if (
      declaredMime &&
      !['video/mp4', 'video/webm', 'video/quicktime', 'application/octet-stream'].includes(declaredMime)
    ) {
      return {
        ok: false,
        status: 415,
        errorCode: 'VIDEO_MIME_SPOOFED',
        errorMessage: 'Заявленный MIME-тип не соответствует реальному видеоформату.',
      };
    }
  } else if (params.expectedCategory === 'image' || params.expectedCategory === 'cover') {
    if (!['jpeg', 'png', 'webp', 'avif'].includes(magic.format)) {
      return {
        ok: false,
        status: 415,
        errorCode: 'INVALID_IMAGE_FORMAT',
        errorMessage: `Ожидалось изображение (JPEG, PNG, WebP, AVIF), но реальный формат: ${magic.format}.`,
      };
    }
    if (!['.jpg', '.jpeg', '.png', '.webp', '.avif'].some((ext) => lowerName.endsWith(ext))) {
      return {
        ok: false,
        status: 415,
        errorCode: 'IMAGE_EXTENSION_MISMATCH',
        errorMessage: 'Расширение изображения не соответствует его содержимому.',
      };
    }
  } else if (params.expectedCategory === 'pdf') {
    if (magic.format !== 'pdf' || !lowerName.endsWith('.pdf')) {
      return {
        ok: false,
        status: 415,
        errorCode: 'INVALID_PDF_FORMAT',
        errorMessage: 'Файл должен являться подлинным документом PDF (сигнатура %PDF- и расширение .pdf).',
      };
    }
  } else if (params.expectedCategory === 'other') {
    if (!['pdf', 'zip', 'jpeg', 'png', 'webp', 'avif'].includes(magic.format)) {
      return {
        ok: false,
        status: 415,
        errorCode: 'UNSUPPORTED_MATERIAL_FORMAT',
        errorMessage: 'Дополнительные материалы могут быть только в форматах PDF, ZIP/XLSX или изображений.',
      };
    }
  }

  // 6. Sanitize filename & generate safe UUID storage filename inside targetDirectory
  const sanitizedOriginalName = rawName.replace(/[^a-zA-Z0-9а-яА-ЯёЁ._-]/g, '_').slice(0, 140);
  const filePrefix = params.prefix || (params.expectedCategory === 'video' ? 'vid' : 'med');
  const internalFileName = `${filePrefix}_${crypto.randomUUID().replace(/-/g, '')}${magic.canonicalExt}`;

  const resolvedBaseDir = path.resolve(params.targetDirectory);
  const safeAbsolutePath = path.resolve(resolvedBaseDir, internalFileName);
  if (!safeAbsolutePath.startsWith(resolvedBaseDir + path.sep)) {
    return {
      ok: false,
      status: 400,
      errorCode: 'PATH_CONFINEMENT_VIOLATION',
      errorMessage: 'Целевой путь сохранения выходит за пределы разрешённой директории хранилища.',
    };
  }

  const sha256Hash = crypto.createHash('sha256').update(params.buffer).digest('hex');

  return {
    ok: true,
    status: 200,
    detectedFormat: magic.format,
    detectedMimeType: magic.canonicalMime,
    sanitizedOriginalName,
    internalFileName,
    safeAbsolutePath,
    sha256Hash,
    sizeBytes: params.buffer.length,
  };
}

/**
 * Generates a compact, valid ISO-BMFF MP4 binary buffer (`ftypisom` + `moov` header)
 * useful for creating authentic local video test fixtures or fallback sample clips.
 */
export function createMinimalValidMp4Buffer(tagText = 'ZEFIRELLE_STAGE3_VIDEO'): Buffer {
  // 24-byte ftyp box: size=24 (0x00000018), 'ftyp', major_brand='isom', minor_version=512, compatible='isom','mp42'
  const ftyp = Buffer.from([
    0x00, 0x00, 0x00, 0x18,
    0x66, 0x74, 0x79, 0x70, // 'ftyp'
    0x69, 0x73, 0x6f, 0x6d, // 'isom'
    0x00, 0x00, 0x02, 0x00,
    0x69, 0x73, 0x6f, 0x6d, // 'isom'
    0x6d, 0x70, 0x34, 0x32, // 'mp42'
  ]);
  const metaPayload = Buffer.from(`ZEFIRELLE_MP4_ATOM:${tagText}`, 'utf8');
  const freeBoxSize = 8 + metaPayload.length;
  const freeHeader = Buffer.alloc(8);
  freeHeader.writeUInt32BE(freeBoxSize, 0);
  freeHeader.write('free', 4, 'ascii');
  return Buffer.concat([ftyp, freeHeader, metaPayload]);
}

// ----------------------------------------------------------------------------
// 2. PROTECTED PLAYBACK TOKENS (HMAC-SHA256)
// ----------------------------------------------------------------------------

function getVideoSigningSecret(): string {
  return (
    process.env.KINESCOPE_SIGNING_SECRET ||
    process.env.SESSION_SIGNING_SECRET ||
    'zefirelle_local_video_hmac_signing_key_2026'
  );
}

export function isVideoProviderConfigured(): boolean {
  const mode = (process.env.VIDEO_STORAGE_PROVIDER || 'local').toLowerCase();
  if (mode === 'cloud' || mode === 'kinescope') {
    return Boolean(process.env.KINESCOPE_API_TOKEN && process.env.KINESCOPE_PROJECT_ID);
  }
  return true; // LocalVideoProvider is always configured and ready
}

/**
 * Generates an HMAC-SHA256 signed playback token with short TTL (15 minutes)
 * bound to the authenticated user, course, lesson, and video asset.
 */
export function issueSignedPlaybackToken(params: {
  assetId: string;
  userId: string;
  userEmail: string;
  courseId: string;
  lessonId: string;
}): {
  token: string;
  playbackToken: string;
  expiresAt: string;
  watermarkText: string;
  hlsManifestUrl: string | null;
} {
  const signingSecret = getVideoSigningSecret();
  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = nowSec + 15 * 60; // 15 minutes TTL

  const maskedEmail = params.userEmail.replace(/(^..)(.*)(@.*$)/, '$1***$3');
  const watermarkText = `${maskedEmail} • ID:${params.userId.slice(0, 8)}`;
  const watermarkHash = crypto
    .createHash('sha256')
    .update(`${params.userId}:${params.userEmail}:${nowSec}`)
    .digest('hex')
    .slice(0, 16);

  const payload: PlaybackTokenPayload = {
    assetId: params.assetId,
    userId: params.userId,
    courseId: params.courseId,
    lessonId: params.lessonId,
    iat: nowSec,
    exp: expSec,
    watermarkHash,
  };

  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', signingSecret)
    .update(encodedPayload)
    .digest('base64url');

  const signedToken = `${encodedPayload}.${signature}`;

  // Always point to the backend-verified protected stream endpoint
  const protectedStreamUrl = `/api/v1/video/stream/${encodeURIComponent(params.assetId)}?courseId=${encodeURIComponent(params.courseId)}&lessonId=${encodeURIComponent(params.lessonId)}&playbackToken=${encodeURIComponent(signedToken)}`;

  return {
    token: signedToken,
    playbackToken: signedToken,
    expiresAt: new Date(expSec * 1000).toISOString(),
    watermarkText,
    hlsManifestUrl: protectedStreamUrl,
  };
}

/**
 * Verifies a short-lived HMAC playback token on protected video stream requests.
 */
export function verifySignedPlaybackToken(
  token: string,
  expectedAssetId?: string
): {
  ok: boolean;
  errorCode?: string;
  errorMessage?: string;
  payload?: PlaybackTokenPayload;
} {
  if (!token || typeof token !== 'string' || !token.includes('.')) {
    return {
      ok: false,
      errorCode: 'PLAYBACK_TOKEN_MISSING',
      errorMessage: 'Отсутствует защитный токен воспроизведения видео.',
    };
  }
  const parts = token.split('.');
  if (parts.length !== 2) {
    return {
      ok: false,
      errorCode: 'PLAYBACK_TOKEN_MALFORMED',
      errorMessage: 'Некорректный формат токена воспроизведения.',
    };
  }
  const [encodedPayload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getVideoSigningSecret())
    .update(encodedPayload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return {
      ok: false,
      errorCode: 'PLAYBACK_TOKEN_INVALID_SIGNATURE',
      errorMessage: 'Подпись токена воспроизведения недействительна.',
    };
  }

  try {
    const payload = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as PlaybackTokenPayload;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp <= nowSec) {
      return {
        ok: false,
        errorCode: 'PLAYBACK_TOKEN_EXPIRED',
        errorMessage: 'Срок действия защищённой ссылки на видео истёк.',
      };
    }
    if (expectedAssetId && payload.assetId !== expectedAssetId) {
      return {
        ok: false,
        errorCode: 'PLAYBACK_TOKEN_ASSET_MISMATCH',
        errorMessage: 'Токен воспроизведения выдан для другого видеофайла.',
      };
    }
    return { ok: true, payload };
  } catch {
    return {
      ok: false,
      errorCode: 'PLAYBACK_TOKEN_CORRUPT',
      errorMessage: 'Не удалось декодировать токен воспроизведения.',
    };
  }
}

// ----------------------------------------------------------------------------
// 3. LOCAL VIDEO PROVIDER (Git-excluded `storage/videos/` + persisted metadata)
// ----------------------------------------------------------------------------

const LOCAL_VIDEO_DIR = path.resolve(
  process.cwd(),
  process.env.LOCAL_VIDEO_STORAGE_DIR || 'storage/videos'
);
const LOCAL_MEDIA_DIR = path.resolve(
  process.cwd(),
  process.env.LOCAL_MEDIA_STORAGE_DIR || 'storage/media'
);
const DATA_DIR = path.resolve(process.cwd(), 'data');
const VIDEO_INDEX_FILE = path.join(
  DATA_DIR,
  process.env.ZEFIRELLE_TEST_MODE === '1'
    ? 'local_video_index_test.json'
    : 'local_video_index.json'
);

export function getLocalVideoStorageDir(): string {
  if (!fs.existsSync(LOCAL_VIDEO_DIR)) {
    fs.mkdirSync(LOCAL_VIDEO_DIR, { recursive: true });
  }
  return LOCAL_VIDEO_DIR;
}

export function getLocalMediaStorageDir(): string {
  if (!fs.existsSync(LOCAL_MEDIA_DIR)) {
    fs.mkdirSync(LOCAL_MEDIA_DIR, { recursive: true });
  }
  return LOCAL_MEDIA_DIR;
}

const SEED_MASTERCLASS_VIDEOS: Array<{
  videoId: string;
  title: string;
  originalFileName: string;
  publicRelPath: string;
  durationSeconds: number;
  attachedLessonIds: string[];
}> = [
  {
    videoId: 'mc-stage-01',
    title: 'Мастер-класс: Этап 1 — Насадка лепесток розы №123 и постановка руки',
    originalFileName: 'stage-01-flowers.mp4',
    publicRelPath: 'public/assets/masterclass/stage-01-flowers.mp4',
    durationSeconds: 840,
    attachedLessonIds: ['les_f1_inventory', 'les_intro_1'],
  },
  {
    videoId: 'mc-stage-02',
    title: 'Мастер-класс: Этап 2 — Заварная яблочная масса и контроль 48–52 °C',
    originalFileName: 'stage-02-bouquets.mp4',
    publicRelPath: 'public/assets/masterclass/stage-02-bouquets.mp4',
    durationSeconds: 1120,
    attachedLessonIds: ['les_f1_syrup', 'les_intro_2'],
  },
  {
    videoId: 'mc-stage-03',
    title: 'Мастер-класс: Этап 3 — Отсадка садовой розы и бархатных лепестков',
    originalFileName: 'stage-03-textures.mp4',
    publicRelPath: 'public/assets/masterclass/stage-03-textures.mp4',
    durationSeconds: 1380,
    attachedLessonIds: ['les_f2_rose'],
  },
  {
    videoId: 'mc-stage-04',
    title: 'Мастер-класс: Этап 4 — Многоярусный пион и фисташковая листва',
    originalFileName: 'stage-04-giftbox.mp4',
    publicRelPath: 'public/assets/masterclass/stage-04-giftbox.mp4',
    durationSeconds: 1460,
    attachedLessonIds: ['les_f2_peony', 'les_b1_hydrangea'],
  },
  {
    videoId: 'mc-stage-05',
    title: 'Мастер-класс: Этап 5 — Архитектурная сборка шляпной коробки и букета',
    originalFileName: 'stage-05-signature.mp4',
    publicRelPath: 'public/assets/masterclass/stage-05-signature.mp4',
    durationSeconds: 1290,
    attachedLessonIds: ['les_f2_hatbox', 'les_b1_frame'],
  },
];

let localVideosCache: Map<string, VideoFileRecord> | null = null;

function ensureVideoIndexLoaded(): Map<string, VideoFileRecord> {
  if (localVideosCache) return localVideosCache;
  getLocalVideoStorageDir();
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  const map = new Map<string, VideoFileRecord>();

  if (fs.existsSync(VIDEO_INDEX_FILE)) {
    try {
      const raw = JSON.parse(fs.readFileSync(VIDEO_INDEX_FILE, 'utf8')) as VideoFileRecord[];
      if (Array.isArray(raw)) {
        for (const item of raw) {
          if (item && item.videoId) {
            map.set(item.videoId, item);
          }
        }
      }
    } catch {
      // Fall through to seed defaults
    }
  }

  const nowIso = new Date().toISOString();
  for (const seed of SEED_MASTERCLASS_VIDEOS) {
    const existing = map.get(seed.videoId);
    const existingDiskOk =
      existing && fs.existsSync(path.resolve(process.cwd(), existing.storageKey));
    if (!existing || !existingDiskOk) {
      const absPath = path.resolve(process.cwd(), seed.publicRelPath);
      let sizeBytes = 2097152;
      let sha256Hash = crypto.createHash('sha256').update(seed.videoId).digest('hex');
      if (fs.existsSync(absPath)) {
        try {
          const stat = fs.statSync(absPath);
          sizeBytes = stat.size;
          const fd = fs.openSync(absPath, 'r');
          const sampleBuf = Buffer.alloc(Math.min(65536, sizeBytes));
          fs.readSync(fd, sampleBuf, 0, sampleBuf.length, 0);
          fs.closeSync(fd);
          sha256Hash = crypto
            .createHash('sha256')
            .update(sampleBuf)
            .update(`:${sizeBytes}`)
            .digest('hex');
        } catch {
          // keep fallback metadata
        }
      }
      map.set(seed.videoId, {
        videoId: seed.videoId,
        provider: 'local',
        title: seed.title,
        originalFileName: seed.originalFileName,
        internalFileName: seed.originalFileName,
        storageKey: seed.publicRelPath,
        mimeType: 'video/mp4',
        detectedFormat: 'mp4',
        sizeBytes,
        sha256Hash,
        durationSeconds: seed.durationSeconds,
        processingStatus: 'ready',
        isPublicPreviewAsset: true,
        attachedLessonIds: [...seed.attachedLessonIds],
        uploadedByUid: 'usr_seed_admin_002',
        uploadedByEmail: 'admin@zefirelle.local',
        createdAt: existing?.createdAt || nowIso,
        updatedAt: nowIso,
      });
    }
  }

  localVideosCache = map;
  persistVideoIndex();
  return map;
}

function persistVideoIndex(): void {
  if (!localVideosCache) return;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const records = Array.from(localVideosCache.values());
  fs.writeFileSync(VIDEO_INDEX_FILE, JSON.stringify(records, null, 2), 'utf8');
}

export function reloadVideoIndexFromDisk(): VideoFileRecord[] {
  localVideosCache = null;
  return Array.from(ensureVideoIndexLoaded().values());
}

export function resolveVideoAbsoluteDiskPath(record: VideoFileRecord): string | null {
  const projectRoot = path.resolve(process.cwd());
  const candidate = path.resolve(projectRoot, record.storageKey);
  const allowedVideoDir = getLocalVideoStorageDir();
  const allowedPublicDir = path.resolve(projectRoot, 'public', 'assets', 'masterclass');

  if (
    !candidate.startsWith(allowedVideoDir + path.sep) &&
    !candidate.startsWith(allowedPublicDir + path.sep)
  ) {
    return null;
  }
  if (!fs.existsSync(candidate)) {
    return null;
  }
  return candidate;
}

export class LocalVideoProvider implements VideoStorageProvider {
  readonly providerName = 'local' as const;

  isConfigured(): boolean {
    return true;
  }

  async uploadVideo(input: VideoUploadInput): Promise<{
    ok: boolean;
    errorCode?: string;
    errorMessage?: string;
    video?: VideoFileRecord;
  }> {
    const storageDir = getLocalVideoStorageDir();
    const validation = validateUploadedFileBinary({
      buffer: input.buffer,
      declaredFileName: input.originalFileName,
      declaredMimeType: input.declaredMimeType,
      expectedCategory: 'video',
      targetDirectory: storageDir,
      prefix: 'vid',
    });

    if (!validation.ok || !validation.safeAbsolutePath || !validation.internalFileName) {
      return {
        ok: false,
        errorCode: validation.errorCode || 'VIDEO_VALIDATION_FAILED',
        errorMessage: validation.errorMessage || 'Файл не прошёл проверку безопасности.',
      };
    }

    // Write verified binary to Git-excluded `storage/videos/` directory
    fs.writeFileSync(validation.safeAbsolutePath, input.buffer);

    const videoId = validation.internalFileName.replace(/\.[a-z0-9]+$/i, '');
    const relStorageKey = path
      .relative(path.resolve(process.cwd()), validation.safeAbsolutePath)
      .replace(/\\/g, '/');
    const nowIso = new Date().toISOString();

    const record: VideoFileRecord = {
      videoId,
      provider: 'local',
      title: (input.title || validation.sanitizedOriginalName || 'Видеоурок ZEFIRELLE').trim().slice(0, 180),
      originalFileName: validation.sanitizedOriginalName || input.originalFileName,
      internalFileName: validation.internalFileName,
      storageKey: relStorageKey,
      mimeType: validation.detectedMimeType || 'video/mp4',
      detectedFormat: (validation.detectedFormat as 'mp4' | 'webm' | 'mov') || 'mp4',
      sizeBytes: validation.sizeBytes || input.buffer.length,
      sha256Hash: validation.sha256Hash || '',
      durationSeconds: Math.max(1, Math.round(Number(input.durationSeconds || 300))),
      processingStatus: 'ready',
      isPublicPreviewAsset: false,
      attachedLessonIds: input.attachToLessonId ? [input.attachToLessonId] : [],
      uploadedByUid: input.uploadedByUid,
      uploadedByEmail: input.uploadedByEmail,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const index = ensureVideoIndexLoaded();
    index.set(videoId, record);
    persistVideoIndex();

    return { ok: true, video: record };
  }

  getVideoId(videoIdOrStorageKey: string): string | null {
    const clean = (videoIdOrStorageKey || '').trim();
    if (!clean) return null;
    const index = ensureVideoIndexLoaded();
    if (index.has(clean)) return clean;
    for (const rec of index.values()) {
      if (rec.storageKey === clean || rec.internalFileName === clean) {
        return rec.videoId;
      }
    }
    return null;
  }

  getVideoMetadata(videoId: string): VideoFileRecord | null {
    const index = ensureVideoIndexLoaded();
    return index.get(videoId) || null;
  }

  getProcessingStatus(videoId: string): {
    found: boolean;
    status: VideoProcessingStatus;
    progressPercent: number;
  } {
    const rec = this.getVideoMetadata(videoId);
    if (!rec) {
      return { found: false, status: 'failed', progressPercent: 0 };
    }
    return {
      found: true,
      status: rec.processingStatus,
      progressPercent: rec.processingStatus === 'ready' ? 100 : 50,
    };
  }

  getProtectedPlaybackUrl(params: {
    videoId: string;
    userId: string;
    userEmail: string;
    courseId: string;
    lessonId: string;
  }) {
    const rec = this.getVideoMetadata(params.videoId);
    if (!rec || rec.processingStatus === 'deleted') {
      return { ok: false, error: 'Видеофайл не найден в локальном хранилище.' };
    }
    const tokenBundle = issueSignedPlaybackToken({
      assetId: rec.videoId,
      userId: params.userId,
      userEmail: params.userEmail,
      courseId: params.courseId,
      lessonId: params.lessonId,
    });
    return {
      ok: true,
      playbackUrl: tokenBundle.hlsManifestUrl || undefined,
      playbackToken: tokenBundle.token,
      expiresAt: tokenBundle.expiresAt,
      watermarkText: tokenBundle.watermarkText,
    };
  }

  deleteVideo(params: {
    videoId: string;
    force?: boolean;
  }): {
    ok: boolean;
    errorCode?: string;
    errorMessage?: string;
    deletedVideoId?: string;
  } {
    const index = ensureVideoIndexLoaded();
    const rec = index.get(params.videoId);
    if (!rec) {
      return {
        ok: false,
        errorCode: 'VIDEO_NOT_FOUND',
        errorMessage: 'Видеофайл не найден.',
      };
    }

    if (rec.attachedLessonIds.length > 0 && !params.force) {
      return {
        ok: false,
        errorCode: 'VIDEO_ATTACHED_TO_LESSONS',
        errorMessage: `Видео привязано к урокам (${rec.attachedLessonIds.join(', ')}). Отвяжите видео или подтвердите принудительное удаление.`,
      };
    }

    // Never delete the 5 built-in public masterclass demo files on disk, only delete custom uploaded files in `storage/videos/`
    if (!rec.isPublicPreviewAsset) {
      const diskPath = resolveVideoAbsoluteDiskPath(rec);
      const storageDir = getLocalVideoStorageDir();
      if (diskPath && diskPath.startsWith(storageDir + path.sep) && fs.existsSync(diskPath)) {
        try {
          fs.unlinkSync(diskPath);
        } catch {
          // ignore if already removed
        }
      }
    }

    index.delete(params.videoId);
    persistVideoIndex();
    return { ok: true, deletedVideoId: params.videoId };
  }

  checkVideoAvailability(videoId: string): {
    available: boolean;
    existsOnDisk: boolean;
    status: VideoProcessingStatus;
    sizeBytes: number;
  } {
    const rec = this.getVideoMetadata(videoId);
    if (!rec) {
      return { available: false, existsOnDisk: false, status: 'deleted', sizeBytes: 0 };
    }
    const diskPath = resolveVideoAbsoluteDiskPath(rec);
    const existsOnDisk = Boolean(diskPath && fs.existsSync(diskPath));
    return {
      available: existsOnDisk && rec.processingStatus === 'ready',
      existsOnDisk,
      status: rec.processingStatus,
      sizeBytes: rec.sizeBytes,
    };
  }

  listVideos(query?: { search?: string }): VideoFileRecord[] {
    const index = ensureVideoIndexLoaded();
    const q = (query?.search || '').trim().toLowerCase();
    const all = Array.from(index.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (!q) return all;
    return all.filter(
      (v) =>
        v.title.toLowerCase().includes(q) ||
        v.originalFileName.toLowerCase().includes(q) ||
        v.videoId.toLowerCase().includes(q)
    );
  }
}

export function attachVideoToLessonInIndex(videoId: string, lessonId: string): VideoFileRecord | null {
  const index = ensureVideoIndexLoaded();
  const rec = index.get(videoId);
  if (!rec) return null;
  if (!rec.attachedLessonIds.includes(lessonId)) {
    rec.attachedLessonIds.push(lessonId);
    rec.updatedAt = new Date().toISOString();
    persistVideoIndex();
  }
  return rec;
}

// ----------------------------------------------------------------------------
// 4. CLOUD VIDEO PROVIDER (Kinescope / Signed HLS Adapter for Future Production)
// ----------------------------------------------------------------------------

export class CloudVideoProvider implements VideoStorageProvider {
  readonly providerName = 'cloud' as const;

  isConfigured(): boolean {
    return Boolean(process.env.KINESCOPE_API_TOKEN && process.env.KINESCOPE_PROJECT_ID);
  }

  async uploadVideo(input: VideoUploadInput): Promise<{
    ok: boolean;
    errorCode?: string;
    errorMessage?: string;
    video?: VideoFileRecord;
  }> {
    if (!this.isConfigured()) {
      return {
        ok: false,
        errorCode: 'CLOUD_VIDEO_PROVIDER_NOT_CONFIGURED',
        errorMessage:
          'Внешний видеохостинг (Kinescope / Cloud HLS) не настроен. Укажите KINESCOPE_API_TOKEN и KINESCOPE_PROJECT_ID или используйте LocalVideoProvider.',
      };
    }

    const res = await fetch('https://uploader.kinescope.io/v2/video', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.KINESCOPE_API_TOKEN}`,
        'X-Project-Id': String(process.env.KINESCOPE_PROJECT_ID),
        'X-Video-Title': encodeURIComponent(input.title || input.originalFileName),
        'X-File-Name': encodeURIComponent(input.originalFileName),
        'Content-Type': input.declaredMimeType || 'video/mp4',
      },
      body: new Uint8Array(input.buffer),
    });

    if (!res.ok) {
      return {
        ok: false,
        errorCode: 'CLOUD_UPLOAD_FAILED',
        errorMessage: `Ошибка загрузки во внешний видеохостинг: HTTP ${res.status}`,
      };
    }

    const data = (await res.json()) as { data?: { id?: string } };
    const cloudVideoId = data.data?.id || `kin_${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    const record: VideoFileRecord = {
      videoId: cloudVideoId,
      provider: 'cloud',
      title: input.title || input.originalFileName,
      originalFileName: input.originalFileName,
      internalFileName: `${cloudVideoId}.mp4`,
      storageKey: `kinescope://${cloudVideoId}`,
      mimeType: input.declaredMimeType || 'video/mp4',
      detectedFormat: 'mp4',
      sizeBytes: input.buffer.length,
      sha256Hash: crypto.createHash('sha256').update(input.buffer).digest('hex'),
      durationSeconds: input.durationSeconds || 300,
      processingStatus: 'processing',
      isPublicPreviewAsset: false,
      attachedLessonIds: input.attachToLessonId ? [input.attachToLessonId] : [],
      uploadedByUid: input.uploadedByUid,
      uploadedByEmail: input.uploadedByEmail,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const index = ensureVideoIndexLoaded();
    index.set(cloudVideoId, record);
    persistVideoIndex();
    return { ok: true, video: record };
  }

  getVideoId(videoIdOrStorageKey: string): string | null {
    return videoIdOrStorageKey || null;
  }

  getVideoMetadata(videoId: string): VideoFileRecord | null {
    return ensureVideoIndexLoaded().get(videoId) || null;
  }

  getProcessingStatus(videoId: string): {
    found: boolean;
    status: VideoProcessingStatus;
    progressPercent: number;
  } {
    const rec = this.getVideoMetadata(videoId);
    if (!rec) return { found: false, status: 'failed', progressPercent: 0 };
    return { found: true, status: rec.processingStatus, progressPercent: 100 };
  }

  getProtectedPlaybackUrl(params: {
    videoId: string;
    userId: string;
    userEmail: string;
    courseId: string;
    lessonId: string;
  }) {
    if (!this.isConfigured()) {
      return {
        ok: false,
        error: 'CloudVideoProvider не настроен (отсутствуют KINESCOPE_API_TOKEN / KINESCOPE_PROJECT_ID).',
      };
    }
    const tokenBundle = issueSignedPlaybackToken({
      assetId: params.videoId,
      userId: params.userId,
      userEmail: params.userEmail,
      courseId: params.courseId,
      lessonId: params.lessonId,
    });
    return {
      ok: true,
      playbackUrl: `https://kinescope.io/embed/${encodeURIComponent(params.videoId)}/master.m3u8?token=${encodeURIComponent(tokenBundle.token)}`,
      playbackToken: tokenBundle.token,
      expiresAt: tokenBundle.expiresAt,
      watermarkText: tokenBundle.watermarkText,
    };
  }

  deleteVideo(params: { videoId: string; force?: boolean }) {
    const index = ensureVideoIndexLoaded();
    if (!index.has(params.videoId)) {
      return { ok: false, errorCode: 'VIDEO_NOT_FOUND', errorMessage: 'Видео не найдено.' };
    }
    index.delete(params.videoId);
    persistVideoIndex();
    return { ok: true, deletedVideoId: params.videoId };
  }

  checkVideoAvailability(videoId: string) {
    const rec = this.getVideoMetadata(videoId);
    return {
      available: Boolean(rec && this.isConfigured()),
      existsOnDisk: false,
      status: rec?.processingStatus || 'deleted',
      sizeBytes: rec?.sizeBytes || 0,
    };
  }

  listVideos(query?: { search?: string }): VideoFileRecord[] {
    return localVideoProvider.listVideos(query);
  }
}

export const localVideoProvider = new LocalVideoProvider();
export const cloudVideoProvider = new CloudVideoProvider();

export function getActiveVideoStorageProvider(): VideoStorageProvider {
  const configuredMode = (process.env.VIDEO_STORAGE_PROVIDER || 'local').trim().toLowerCase();
  if ((configuredMode === 'cloud' || configuredMode === 'kinescope') && cloudVideoProvider.isConfigured()) {
    return cloudVideoProvider;
  }
  return localVideoProvider;
}

/**
 * Legacy helper preserved for Stage 1 / Stage 2 endpoint compatibility.
 */
export async function createVideoUploadSession(
  input:
    | string
    | {
        title: string;
        fileName?: string;
        fileSizeBytes?: number;
      }
) {
  const params =
    typeof input === 'string'
      ? { title: input, fileName: 'lesson.mp4', fileSizeBytes: 0 }
      : {
          title: input.title,
          fileName: input.fileName || 'lesson.mp4',
          fileSizeBytes: input.fileSizeBytes || 0,
        };
  const active = getActiveVideoStorageProvider();
  if (active.providerName === 'cloud' && cloudVideoProvider.isConfigured()) {
    const response = await fetch('https://uploader.kinescope.io/v2/init', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.KINESCOPE_API_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        project_id: process.env.KINESCOPE_PROJECT_ID,
        title: params.title,
        filename: params.fileName,
        filesize: params.fileSizeBytes,
      }),
    });

    if (!response.ok) {
      throw new Error(`Kinescope upload init failed with status ${response.status}`);
    }

    const data = (await response.json()) as { data?: { id?: string; endpoint?: string } };
    return {
      configured: true,
      provider: 'cloud',
      assetId: data.data?.id || '',
      uploadUrl: data.data?.endpoint || '',
      message: 'Сессия прямой загрузки в облачный видеохостинг создана.',
    };
  }

  return {
    configured: true,
    provider: 'local',
    assetId: `vid_${crypto.randomUUID().replace(/-/g, '')}`,
    uploadUrl: '/api/admin/video-provider/upload',
    message:
      'Активен LocalVideoProvider: загружайте видеофайлы напрямую через /api/admin/video-provider/upload в локальное хранилище storage/videos/.',
  };
}

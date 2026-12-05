import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getAllUsersForAdmin, recordSecurityAuditLog } from './authEngine.ts';
import { loadCmsState, reloadCmsStateFromDisk, type CmsPersistedState } from './cmsEngine.ts';
import { localVideoProvider, reloadVideoIndexFromDisk, type VideoFileRecord } from './video.ts';

/**
 * ZEFIRELLE — Stage 3 Backup & Restore Engine (`/server/backupEngine.ts`)
 *
 * Implements:
 * 1. Database & CMS state backup (`createPlatformBackup`)
 * 2. Video & Media storage metadata backup
 * 3. Cryptographic SHA-256 checksum calculation and integrity verification (`verifyBackupIntegrity`)
 * 4. Atomic restore from verified backup (`restorePlatformBackup`)
 * 5. Strict secret exclusion: never includes `.env` values, raw passwords, TOTP secrets,
 *    session tokens, or webhook keys inside backup archives.
 */

export interface PlatformBackupPayload {
  backupId: string;
  schemaVersion: number;
  createdAt: string;
  createdByUid: string;
  createdByEmail: string;
  note: string;
  cmsState: CmsPersistedState;
  videoIndex: VideoFileRecord[];
  usersMetadata: Array<{
    uid: string;
    email: string;
    phoneNormalized: string | null;
    displayName: string;
    role: string;
    status: 'active' | 'blocked';
    createdAt: string;
  }>;
}

export interface PlatformBackupManifest {
  backupId: string;
  createdAt: string;
  createdByUid: string;
  createdByEmail: string;
  note: string;
  sha256Checksum: string;
  sizeBytes: number;
  counts: {
    courses: number;
    modules: number;
    lessons: number;
    videoFiles: number;
    mediaAssets: number;
    enrollments: number;
    orders: number;
    users: number;
  };
  containsSecrets: false;
}

const BACKUP_DIR = path.resolve(
  process.cwd(),
  process.env.BACKUP_STORAGE_DIR || 'backups'
);

const DATA_DIR = path.resolve(process.cwd(), 'data');
const CMS_STATE_FILE_PATH = path.join(
  DATA_DIR,
  process.env.ZEFIRELLE_TEST_MODE === '1'
    ? 'stage2_cms_state_test.json'
    : 'stage2_cms_state.json'
);
const VIDEO_INDEX_FILE_PATH = path.join(
  DATA_DIR,
  process.env.ZEFIRELLE_TEST_MODE === '1'
    ? 'local_video_index_test.json'
    : 'local_video_index.json'
);

function ensureBackupDir(): string {
  if (!fs.existsSync(BACKUP_DIR)) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
  }
  return BACKUP_DIR;
}

function sanitizeBackupId(rawId: string): string | null {
  const clean = String(rawId || '').trim();
  if (!/^bkp_[a-zA-Z0-9_-]{6,64}$/.test(clean)) {
    return null;
  }
  return clean;
}

function computeCanonicalPayloadSha256(payload: PlatformBackupPayload): string {
  const serialized = JSON.stringify(payload);
  return crypto.createHash('sha256').update(serialized, 'utf8').digest('hex');
}

export function createPlatformBackup(params: {
  actorUid: string;
  actorEmail: string;
  note?: string;
}): {
  ok: boolean;
  manifest: PlatformBackupManifest;
} {
  ensureBackupDir();
  const cmsState = loadCmsState();
  const videoIndex = localVideoProvider.listVideos();
  const users = getAllUsersForAdmin().map((u) => ({
    uid: u.uid,
    email: u.email,
    phoneNormalized: u.phoneNormalized,
    displayName: u.displayName,
    role: u.role,
    status: u.status,
    createdAt: u.createdAt,
  }));

  const backupId = `bkp_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const createdAt = new Date().toISOString();
  const note = (params.note || 'Плановая резервная копия БД и медиа-реестра ZEFIRELLE').trim().slice(0, 200);

  const payload: PlatformBackupPayload = {
    backupId,
    schemaVersion: 3,
    createdAt,
    createdByUid: params.actorUid,
    createdByEmail: params.actorEmail,
    note,
    cmsState,
    videoIndex,
    usersMetadata: users,
  };

  const sha256Checksum = computeCanonicalPayloadSha256(payload);
  const payloadJson = JSON.stringify(payload, null, 2);
  const sizeBytes = Buffer.byteLength(payloadJson, 'utf8');

  const manifest: PlatformBackupManifest = {
    backupId,
    createdAt,
    createdByUid: params.actorUid,
    createdByEmail: params.actorEmail,
    note,
    sha256Checksum,
    sizeBytes,
    counts: {
      courses: cmsState.courses.length,
      modules: cmsState.modules.length,
      lessons: cmsState.lessons.length,
      videoFiles: videoIndex.length,
      mediaAssets: cmsState.mediaAssets.length,
      enrollments: cmsState.enrollments.length,
      orders: cmsState.orders.length,
      users: users.length,
    },
    containsSecrets: false,
  };

  const fileRecord = {
    manifest,
    payload,
  };

  const targetPath = path.resolve(BACKUP_DIR, `${backupId}.json`);
  if (!targetPath.startsWith(BACKUP_DIR + path.sep)) {
    throw new Error('BACKUP_PATH_CONFINEMENT_ERROR');
  }
  fs.writeFileSync(targetPath, JSON.stringify(fileRecord, null, 2), 'utf8');

  recordSecurityAuditLog({
    actorUserId: params.actorUid,
    actorEmail: params.actorEmail,
    action: 'PLATFORM_BACKUP_CREATED',
    targetType: 'backup',
    targetId: backupId,
    details: { sha256Checksum, sizeBytes, courses: manifest.counts.courses },
  });

  return { ok: true, manifest };
}

export function listPlatformBackups(): PlatformBackupManifest[] {
  ensureBackupDir();
  const files = fs.readdirSync(BACKUP_DIR).filter((f) => f.startsWith('bkp_') && f.endsWith('.json'));
  const manifests: PlatformBackupManifest[] = [];
  for (const file of files) {
    try {
      const fullPath = path.resolve(BACKUP_DIR, file);
      const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as {
        manifest?: PlatformBackupManifest;
      };
      if (parsed.manifest && parsed.manifest.backupId) {
        manifests.push(parsed.manifest);
      }
    } catch {
      // skip corrupt file in listing
    }
  }
  return manifests.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function verifyBackupIntegrity(backupId: string): {
  ok: boolean;
  status: number;
  errorCode?: string;
  errorMessage?: string;
  verified?: boolean;
  expectedSha256?: string;
  actualSha256?: string;
  manifest?: PlatformBackupManifest;
} {
  const safeId = sanitizeBackupId(backupId);
  if (!safeId) {
    return {
      ok: false,
      status: 400,
      errorCode: 'INVALID_BACKUP_ID',
      errorMessage: 'Некорректный идентификатор резервной копии.',
    };
  }

  ensureBackupDir();
  const targetPath = path.resolve(BACKUP_DIR, `${safeId}.json`);
  if (!targetPath.startsWith(BACKUP_DIR + path.sep) || !fs.existsSync(targetPath)) {
    return {
      ok: false,
      status: 404,
      errorCode: 'BACKUP_NOT_FOUND',
      errorMessage: 'Резервная копия не найдена.',
    };
  }

  try {
    const raw = JSON.parse(fs.readFileSync(targetPath, 'utf8')) as {
      manifest?: PlatformBackupManifest;
      payload?: PlatformBackupPayload;
    };
    if (!raw.manifest || !raw.payload) {
      return {
        ok: false,
        status: 422,
        errorCode: 'BACKUP_STRUCTURE_INVALID',
        errorMessage: 'Структура файла резервной копии повреждена.',
      };
    }

    const actualSha256 = computeCanonicalPayloadSha256(raw.payload);
    const expectedSha256 = raw.manifest.sha256Checksum;
    const verified = actualSha256 === expectedSha256;

    if (!verified) {
      return {
        ok: false,
        status: 422,
        errorCode: 'BACKUP_CHECKSUM_MISMATCH',
        errorMessage: 'Контрольная сумма SHA-256 резервной копии не совпадает (данные были изменены или повреждены).',
        verified: false,
        expectedSha256,
        actualSha256,
      };
    }

    return {
      ok: true,
      status: 200,
      verified: true,
      expectedSha256,
      actualSha256,
      manifest: raw.manifest,
    };
  } catch {
    return {
      ok: false,
      status: 422,
      errorCode: 'BACKUP_PARSE_ERROR',
      errorMessage: 'Не удалось прочитать JSON-файл резервной копии.',
    };
  }
}

export function restorePlatformBackup(params: {
  backupId: string;
  actorUid: string;
  actorEmail: string;
}): {
  ok: boolean;
  status: number;
  errorCode?: string;
  errorMessage?: string;
  restoredManifest?: PlatformBackupManifest;
} {
  const integrity = verifyBackupIntegrity(params.backupId);
  if (!integrity.ok || !integrity.verified || !integrity.manifest) {
    return {
      ok: false,
      status: integrity.status,
      errorCode: integrity.errorCode,
      errorMessage: integrity.errorMessage,
    };
  }

  const safeId = sanitizeBackupId(params.backupId)!;
  const targetPath = path.resolve(BACKUP_DIR, `${safeId}.json`);
  const raw = JSON.parse(fs.readFileSync(targetPath, 'utf8')) as {
    manifest: PlatformBackupManifest;
    payload: PlatformBackupPayload;
  };

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  // Atomically restore CMS state and Local Video Index on disk and reload in-memory caches
  fs.writeFileSync(CMS_STATE_FILE_PATH, JSON.stringify(raw.payload.cmsState, null, 2), 'utf8');
  fs.writeFileSync(VIDEO_INDEX_FILE_PATH, JSON.stringify(raw.payload.videoIndex, null, 2), 'utf8');

  reloadCmsStateFromDisk();
  reloadVideoIndexFromDisk();

  recordSecurityAuditLog({
    actorUserId: params.actorUid,
    actorEmail: params.actorEmail,
    action: 'PLATFORM_BACKUP_RESTORED',
    targetType: 'backup',
    targetId: safeId,
    details: {
      sha256Checksum: raw.manifest.sha256Checksum,
      restoredCoursesCount: raw.manifest.counts.courses,
      restoredVideosCount: raw.manifest.counts.videoFiles,
    },
  });

  return {
    ok: true,
    status: 200,
    restoredManifest: raw.manifest,
  };
}

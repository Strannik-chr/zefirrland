export type RoleType =
  | 'student'
  | 'teacher'
  | 'curator'
  | 'moderator'
  | 'manager'
  | 'admin'
  | 'superadmin';

export type CourseStatus = 'draft' | 'published' | 'archived';
export type CourseLevel = 'beginner' | 'intermediate' | 'master';
export type VideoStatus = 'pending' | 'processing' | 'ready' | 'error';
export type OrderStatus = 'pending' | 'paid' | 'failed' | 'refunded' | 'cancelled';
export type EnrollmentStatus = 'active' | 'revoked' | 'expired';
export type LessonType = 'video' | 'text' | 'pdf' | 'image';
export type LessonContentType = LessonType;

export type CourseInfoBlockType =
  | 'program'
  | 'outcomes'
  | 'requirements'
  | 'inventory'
  | 'audience'
  | 'format'
  | 'access_duration'
  | 'faq'
  | 'for_whom'
  | 'what_you_learn'
  | 'tools_and_ingredients'
  | 'included_in_course'
  | 'learning_format'
  | 'expected_results'
  | 'custom';

export interface CourseInfoBlock {
  id: string;
  courseId: string;
  blockType?: CourseInfoBlockType;
  type?: CourseInfoBlockType;
  title: string;
  content: string;
  items?: string[];
  bulletItems?: string[];
  isVisible: boolean;
  position: number;
  updatedAt?: unknown;
}

export interface VideoMarkerAttachment {
  id?: string;
  type: 'photo' | 'pdf' | 'link';
  title: string;
  name?: string;
  sizeLabel?: string;
  url: string;
}

export type VideoMarkerKind = 'chapter' | 'marker' | 'overlay_tip';

export interface VideoMarkerItem {
  id: string;
  videoId: string;
  courseId: string;
  lessonId: string;
  kind: VideoMarkerKind;
  startTimeSec: number;
  endTimeSec: number;
  overlayAppearSec?: number;
  overlayDisappearSec?: number;
  title: string;
  description: string;
  attachments: VideoMarkerAttachment[];
  position: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type MediaAssetCategory = 'video' | 'image' | 'cover' | 'pdf' | 'other';

export interface MediaAssetItem {
  id: string;
  title: string;
  fileName?: string;
  category: MediaAssetCategory;
  url: string;
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  sizeLabel?: string;
  tags?: string[];
  usedInCourseIds: string[];
  linkedCourseIds?: string[];
  uploadedBy: string;
  createdAt: string;
  updatedAt?: string;
}

export interface SupportMessageItem {
  id: string;
  ticketId: string;
  senderId: string;
  senderName: string;
  senderRole: 'student' | 'admin';
  body: string;
  createdAt: string;
}

export interface SupportTicketItem {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  subject: string;
  category: 'technical' | 'access' | 'payment' | 'recipe' | 'general';
  status: 'open' | 'answered' | 'closed';
  courseId?: string;
  courseTitle?: string;
  messages: SupportMessageItem[];
  createdAt: string;
  updatedAt: string;
}

export interface VideoTelemetryEvent {
  id: string;
  userId: string;
  courseId: string;
  lessonId: string;
  videoId: string;
  eventType: 'view_start' | 'segment_replay' | 'drop_off' | 'lesson_complete' | 'marker_click';
  markerId?: string;
  positionSec: number;
  createdAt: string;
}

export interface TrashItem {
  id: string;
  entityType: 'course' | 'module' | 'lesson' | 'media';
  entityId: string;
  title: string;
  deletedBy: string;
  deletedByEmail?: string;
  deletedAt: string;
  restoredAt?: string;
  snapshot: Record<string, unknown>;
}

export interface AdminRoleRecord {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  role: Exclude<RoleType, 'student'>;
  twoFactorRequired: boolean;
  twoFactorEnabled: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  phone?: string;
  city?: string;
  bio?: string;
  role: RoleType;
  status: 'active' | 'blocked';
  marketingConsent: boolean;
  privacyConsentVersion?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Course {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  authorName: string;
  authorTitle?: string;
  coverImage: string;
  photoGallery?: string[];
  galleryImages?: string[];
  priceKopecks: number;
  oldPriceKopecks?: number;
  isFree?: boolean;
  accessDurationDays: number;
  durationLabel?: string;
  level: CourseLevel;
  lessonsCount: number;
  modulesCount: number;
  outcomes: string[];
  materialsSummary?: string;
  sequentialProgression?: boolean;
  infoBlocks?: CourseInfoBlock[];
  status: CourseStatus;
  position: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CourseModule {
  id: string;
  courseId: string;
  courseStatus: CourseStatus;
  title: string;
  description: string;
  position: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LessonMaterial {
  id: string;
  title: string;
  format: 'PDF' | 'XLSX' | 'CHECKLIST';
  sizeLabel: string;
  storageKey: string;
  contentPreview: string;
  url?: string;
}

export interface LessonOutline {
  id: string;
  courseId: string;
  moduleId: string;
  courseStatus: CourseStatus;
  title: string;
  summary: string;
  lessonType?: LessonType;
  contentType?: LessonContentType;
  videoUrl?: string;
  durationMinutes: number;
  position: number;
  isFreePreview: boolean;
  lockUntilPreviousCompleted?: boolean;
  isPublished: boolean;
  videoStatus: VideoStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LessonContent {
  courseId: string;
  lessonId: string;
  isFreePreview: boolean;
  videoProvider: 'kinescope' | 'vimeo_private' | 'hls_signed';
  videoAssetId: string;
  videoUrl?: string;
  videoStatus: VideoStatus;
  recipeNotes: string;
  homeworkPrompt?: string;
  imageGallery?: string[];
  materials: LessonMaterial[];
  attachments?: VideoMarkerAttachment[];
  markers?: VideoMarkerItem[];
  updatedAt?: unknown;
}

export interface Order {
  id: string;
  userId: string;
  userEmail: string;
  courseId: string;
  courseTitleSnapshot: string;
  basePriceKopecks: number;
  discountKopecks: number;
  finalAmountKopecks: number;
  promoCode?: string;
  promoCodeApplied?: string;
  provider: 'yookassa' | 'tbank' | 'test_sandbox' | 'manual_admin';
  providerPaymentId?: string;
  isTestPayment?: boolean;
  isSandboxPayment?: boolean;
  status: OrderStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Enrollment {
  id: string;
  userId: string;
  userEmail: string;
  courseId: string;
  courseTitle: string;
  courseTitleSnapshot?: string;
  orderId?: string;
  status: EnrollmentStatus;
  grantedBy: string;
  grantReason?: string;
  grantedAt?: unknown;
  expiresAt?: string;
  updatedAt?: unknown;
}

export interface LessonProgress {
  id: string;
  userId: string;
  courseId: string;
  lessonId: string;
  completed: boolean;
  lastPositionSeconds: number;
  updatedAt?: unknown;
}

export interface PromoCode {
  id: string;
  code: string;
  discountPercent: number;
  maxUses: number;
  usedCount: number;
  isActive: boolean;
  active?: boolean;
  expiresAt?: string;
  applicableCourseIds?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Review {
  id: string;
  userId: string;
  courseId: string;
  courseTitle: string;
  authorName: string;
  authorCity?: string;
  rating: number;
  comment: string;
  text?: string;
  status: 'pending' | 'published' | 'rejected';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface NotificationItem {
  id: string;
  userId: string;
  title: string;
  body: string;
  category: 'access' | 'payment' | 'security' | 'academy';
  notificationKind?: 'announcement' | 'new_course' | 'lesson_update' | 'special_offer' | 'system';
  kind?: 'announcement' | 'new_course' | 'lesson_update' | 'special_offer' | 'system';
  isRead: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLog {
  id: string;
  actorId: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt?: unknown;
}

export interface LegalDocument {
  id: string;
  slug: string;
  title: string;
  version: string;
  content: string;
  requiresLawyerApproval: boolean;
  isPublic: boolean;
  updatedAt?: unknown;
}

export interface SiteSettings {
  brandName: string;
  brandSubtitle: string;
  brandTitle?: string;
  customLogoUrl?: string;
  contactEmail: string;
  contactPhone?: string;
  supportEmail?: string;
  supportPhone?: string;
  telegramHandle?: string;
  city?: string;
  paymentProviderMode: 'yookassa_sandbox' | 'tbank_sandbox' | 'manual_invoice';
  videoProviderMode: 'kinescope_adapter' | 'signed_hls';
  updatedAt?: unknown;
}

export const RBAC_PERMISSION_MATRIX: Record<
  RoleType,
  {
    labelRu: string;
    description: string;
    canAccessAdmin: boolean;
    requires2FA: boolean;
    canManageCourses: boolean;
    canManageStudents: boolean;
    canManagePayments: boolean;
    canModerateReviews: boolean;
    canManageRoles: boolean;
    canViewAuditLogs: boolean;
  }
> = {
  student: {
    labelRu: 'Ученик',
    description: 'Доступ к приобретённым курсам, личному кабинету, прогрессу и истории заказов',
    canAccessAdmin: false,
    requires2FA: false,
    canManageCourses: false,
    canManageStudents: false,
    canManagePayments: false,
    canModerateReviews: false,
    canManageRoles: false,
    canViewAuditLogs: false,
  },
  teacher: {
    labelRu: 'Преподаватель',
    description: 'Редактирование курсов, модулей, уроков и учебных материалов без доступа к финансам',
    canAccessAdmin: true,
    requires2FA: false,
    canManageCourses: true,
    canManageStudents: false,
    canManagePayments: false,
    canModerateReviews: false,
    canManageRoles: false,
    canViewAuditLogs: false,
  },
  curator: {
    labelRu: 'Куратор обучения',
    description: 'Проверка прогресса учеников, ответы на вопросы в поддержке и модерация отзывов',
    canAccessAdmin: true,
    requires2FA: false,
    canManageCourses: true,
    canManageStudents: true,
    canManagePayments: false,
    canModerateReviews: true,
    canManageRoles: false,
    canViewAuditLogs: false,
  },
  moderator: {
    labelRu: 'Модератор',
    description: 'Проверка и публикация отзывов, отправка уведомлений ученикам',
    canAccessAdmin: true,
    requires2FA: false,
    canManageCourses: false,
    canManageStudents: false,
    canManagePayments: false,
    canModerateReviews: true,
    canManageRoles: false,
    canViewAuditLogs: false,
  },
  manager: {
    labelRu: 'Менеджер',
    description: 'Просмотр учеников, статусов заказов и поддержка без административных прав',
    canAccessAdmin: true,
    requires2FA: false,
    canManageCourses: false,
    canManageStudents: true,
    canManagePayments: false,
    canModerateReviews: true,
    canManageRoles: false,
    canViewAuditLogs: false,
  },
  admin: {
    labelRu: 'Администратор',
    description: 'Полное управление курсами, заказами, возвратами, доступами, промокодами и аудитом (2FA обязательно)',
    canAccessAdmin: true,
    requires2FA: true,
    canManageCourses: true,
    canManageStudents: true,
    canManagePayments: true,
    canModerateReviews: true,
    canManageRoles: false,
    canViewAuditLogs: true,
  },
  superadmin: {
    labelRu: 'Суперадминистратор',
    description: 'Владелец платформы: управление ролями, удаление архивных курсов, полный аудит и настройки (2FA обязательно)',
    canAccessAdmin: true,
    requires2FA: true,
    canManageCourses: true,
    canManageStudents: true,
    canManagePayments: true,
    canModerateReviews: true,
    canManageRoles: true,
    canViewAuditLogs: true,
  },
};

export function formatRubles(kopecks: number): string {
  const rubles = kopecks / 100;
  return new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency: 'RUB',
    minimumFractionDigits: rubles % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(rubles);
}

export function formatMoscowDateTime(value: unknown): string {
  if (!value) return '—';
  let date: Date | null = null;
  if (value instanceof Date) {
    date = value;
  } else if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    date = (value as { toDate: () => Date }).toDate();
  } else if (typeof value === 'string' || typeof value === 'number') {
    date = new Date(value);
  }
  if (!date || Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function levelLabelRu(level: CourseLevel): string {
  if (level === 'beginner') return 'С нуля';
  if (level === 'intermediate') return 'Уверенный уровень';
  return 'Мастер-класс';
}

export function formatTimecode(secondsInput: number): string {
  const totalSec = Math.max(0, Math.floor(secondsInput || 0));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

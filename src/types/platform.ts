export type RoleType =
  | 'student'
  | 'teacher'
  | 'moderator'
  | 'manager'
  | 'admin'
  | 'superadmin';

export type CourseStatus = 'draft' | 'published' | 'archived';
export type CourseLevel = 'beginner' | 'intermediate' | 'master';
export type VideoStatus = 'pending' | 'processing' | 'ready' | 'error';
export type OrderStatus = 'pending' | 'paid' | 'failed' | 'refunded' | 'cancelled';
export type EnrollmentStatus = 'active' | 'revoked' | 'expired';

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
  priceKopecks: number;
  oldPriceKopecks?: number;
  accessDurationDays: number;
  level: CourseLevel;
  lessonsCount: number;
  modulesCount: number;
  outcomes: string[];
  materialsSummary?: string;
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
  description?: string;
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
}

export interface LessonOutline {
  id: string;
  courseId: string;
  moduleId: string;
  courseStatus: CourseStatus;
  title: string;
  summary?: string;
  durationMinutes: number;
  position: number;
  isFreePreview: boolean;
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
  videoStatus: VideoStatus;
  recipeNotes: string;
  materials: LessonMaterial[];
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
  provider: 'yookassa' | 'tbank' | 'manual_admin';
  providerPaymentId?: string;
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
  orderId?: string;
  status: EnrollmentStatus;
  grantedBy: string;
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
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Review {
  id: string;
  userId: string;
  courseId: string;
  courseTitle: string;
  authorName: string;
  rating: number;
  comment: string;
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
  customLogoUrl?: string;
  contactEmail: string;
  contactPhone?: string;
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
  } else if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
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

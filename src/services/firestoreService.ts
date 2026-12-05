import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  DEFAULT_SITE_SETTINGS,
  INITIAL_LEGAL_DOCUMENTS,
  INITIAL_SEED_COURSES,
} from '../data/brandCatalog';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  AdminRoleRecord,
  AuditLog,
  Course,
  CourseModule,
  CourseStatus,
  Enrollment,
  LegalDocument,
  LessonContent,
  LessonOutline,
  LessonProgress,
  NotificationItem,
  Order,
  OrderStatus,
  PromoCode,
  Review,
  RoleType,
  SiteSettings,
  UserProfile,
} from '../types/platform';

function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

// ============================================================================
// PUBLIC CATALOG & SITE SETTINGS
// ============================================================================

export function subscribePublishedCourses(
  onData: (courses: Course[]) => void,
  onError?: (err: Error) => void
) {
  const path = 'courses';
  const q = query(collection(db, path), where('status', '==', 'published'));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<Course, 'id'>) }))
        .sort((a, b) => (a.position ?? 99) - (b.position ?? 99));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        onError?.(e as Error);
      }
    }
  );
}

export function subscribeAllCoursesAdmin(
  onData: (courses: Course[]) => void,
  onError?: (err: Error) => void
) {
  const path = 'courses';
  return onSnapshot(
    collection(db, path),
    (snap) => {
      const items = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<Course, 'id'>) }))
        .sort((a, b) => (a.position ?? 99) - (b.position ?? 99));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        onError?.(e as Error);
      }
    }
  );
}

export async function fetchCourseCurriculum(courseId: string, isStaff: boolean): Promise<{
  modules: CourseModule[];
  lessons: LessonOutline[];
}> {
  const modPath = `courses/${courseId}/modules`;
  const lesPath = `courses/${courseId}/lessons`;
  try {
    const modQuery = isStaff
      ? collection(db, modPath)
      : query(collection(db, modPath), where('courseStatus', '==', 'published'));
    const lesQuery = isStaff
      ? collection(db, lesPath)
      : query(
          collection(db, lesPath),
          where('courseStatus', '==', 'published'),
          where('isPublished', '==', true)
        );

    const [modSnap, lesSnap] = await Promise.all([getDocs(modQuery), getDocs(lesQuery)]);
    const modules = modSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<CourseModule, 'id'>) }))
      .sort((a, b) => a.position - b.position);
    const lessons = lesSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<LessonOutline, 'id'>) }))
      .sort((a, b) => a.position - b.position);
    return { modules, lessons };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, modPath);
  }
}

export async function fetchProtectedLessonContent(
  lessonId: string
): Promise<{ content: LessonContent | null; locked: boolean }> {
  const path = `lessonContents/${lessonId}`;
  try {
    const snap = await getDoc(doc(db, 'lessonContents', lessonId));
    if (!snap.exists()) return { content: null, locked: false };
    return { content: snap.data() as LessonContent, locked: false };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient')) {
      return { content: null, locked: true };
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchPublicSettings(): Promise<SiteSettings> {
  const path = 'siteSettings/public';
  try {
    const snap = await getDoc(doc(db, 'siteSettings', 'public'));
    if (!snap.exists()) return DEFAULT_SITE_SETTINGS;
    return snap.data() as SiteSettings;
  } catch {
    return DEFAULT_SITE_SETTINGS;
  }
}

export function subscribePublishedReviews(onData: (reviews: Review[]) => void) {
  const path = 'reviews';
  const q = query(collection(db, path), where('status', '==', 'published'));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Review, 'id'>) })));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // non-blocking
      }
    }
  );
}

export async function fetchLegalDocuments(): Promise<LegalDocument[]> {
  const path = 'legalDocuments';
  try {
    const snap = await getDocs(query(collection(db, path), where('isPublic', '==', true)));
    if (snap.empty) {
      return INITIAL_LEGAL_DOCUMENTS.map((d) => ({ ...d, updatedAt: new Date() }));
    }
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LegalDocument, 'id'>) }));
  } catch {
    return INITIAL_LEGAL_DOCUMENTS.map((d) => ({ ...d, updatedAt: new Date() }));
  }
}

// ============================================================================
// STUDENT PROFILE, ENROLLMENTS, ORDERS, PROGRESS, CONSENTS
// ============================================================================

export async function syncUserProfile(params: {
  uid: string;
  email: string;
  displayName: string;
}): Promise<UserProfile> {
  const path = `users/${params.uid}`;
  try {
    const ref = doc(db, 'users', params.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const profile: UserProfile = {
      uid: params.uid,
      email: params.email.toLowerCase(),
      displayName: (params.displayName || params.email.split('@')[0] || 'Ученик').slice(0, 120),
      phone: '',
      role: 'student',
      status: 'active',
      marketingConsent: false,
      privacyConsentVersion: '1.0-draft',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, profile);
    return profile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateOwnProfile(
  uid: string,
  updates: { displayName: string; phone: string; marketingConsent: boolean }
) {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: updates.displayName.trim().slice(0, 120),
      phone: updates.phone.trim().slice(0, 32),
      marketingConsent: Boolean(updates.marketingConsent),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function recordUserConsent(uid: string, documentSlug: string, documentVersion: string) {
  const id = makeSafeId('consent');
  const path = `consents/${id}`;
  try {
    await setDoc(doc(db, 'consents', id), {
      userId: uid,
      documentSlug,
      documentVersion,
      accepted: true,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeUserEnrollments(uid: string, onData: (items: Enrollment[]) => void) {
  const path = 'enrollments';
  const q = query(collection(db, path), where('userId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Enrollment, 'id'>) })));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // handled via logging
      }
    }
  );
}

export function subscribeUserOrders(uid: string, onData: (items: Order[]) => void) {
  const path = 'orders';
  const q = query(collection(db, path), where('userId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Order, 'id'>) })));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // handled
      }
    }
  );
}

export function subscribeUserProgress(uid: string, onData: (items: LessonProgress[]) => void) {
  const path = 'lessonProgress';
  const q = query(collection(db, path), where('userId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LessonProgress, 'id'>) })));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // handled
      }
    }
  );
}

export function subscribeUserNotifications(uid: string, onData: (items: NotificationItem[]) => void) {
  const path = 'notifications';
  const q = query(collection(db, path), where('userId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<NotificationItem, 'id'>) })));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // handled
      }
    }
  );
}

export async function markNotificationRead(notificationId: string) {
  const path = `notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'notifications', notificationId), {
      isRead: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveLessonProgress(params: {
  uid?: string;
  userId?: string;
  courseId: string;
  lessonId: string;
  completed: boolean;
  lastPositionSeconds: number;
}) {
  const effectiveUid = params.uid || params.userId || '';
  const id = `${effectiveUid}_${params.lessonId}`;
  const path = `lessonProgress/${id}`;
  try {
    await setDoc(
      doc(db, 'lessonProgress', id),
      {
        userId: effectiveUid,
        courseId: params.courseId,
        lessonId: params.lessonId,
        completed: params.completed,
        lastPositionSeconds: Math.max(0, Math.floor(params.lastPositionSeconds)),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function lookupPromoCode(codeInput: string): Promise<PromoCode | null> {
  const normalized = codeInput.trim().toUpperCase();
  if (!/^[A-Z0-9_-]{2,40}$/.test(normalized)) return null;
  const path = `promoCodes/${normalized}`;
  try {
    const snap = await getDoc(doc(db, 'promoCodes', normalized));
    if (!snap.exists()) return null;
    const data = snap.data() as Omit<PromoCode, 'id'>;
    if (!data.isActive || data.usedCount >= data.maxUses) return null;
    return { id: snap.id, ...data };
  } catch {
    return null;
  }
}

export async function validateAndCalculatePromo(
  codeInput: string,
  basePriceKopecks: number
): Promise<{
  valid: boolean;
  reason?: string;
  promo?: PromoCode;
  discountKopecks: number;
  finalKopecks: number;
}> {
  const promo = await lookupPromoCode(codeInput);
  if (!promo) {
    return {
      valid: false,
      reason: 'Промокод не найден или срок его действия истёк.',
      discountKopecks: 0,
      finalKopecks: basePriceKopecks,
    };
  }
  const discountKopecks = Math.floor((basePriceKopecks * promo.discountPercent) / 100);
  const finalKopecks = Math.max(0, basePriceKopecks - discountKopecks);
  return {
    valid: true,
    promo,
    discountKopecks,
    finalKopecks,
  };
}

export async function createPendingOrder(params: {
  userId: string;
  userEmail: string;
  course: Course;
  promo?: PromoCode | null;
  provider: 'yookassa' | 'tbank';
}): Promise<{ orderId: string; finalAmountKopecks: number }> {
  const orderId = makeSafeId('ord');
  const path = `orders/${orderId}`;
  const basePriceKopecks = params.course.priceKopecks;
  const discountKopecks = params.promo
    ? Math.floor((basePriceKopecks * params.promo.discountPercent) / 100)
    : 0;
  const finalAmountKopecks = basePriceKopecks - discountKopecks;

  const payload: Record<string, unknown> = {
    userId: params.userId,
    userEmail: params.userEmail.toLowerCase(),
    courseId: params.course.id,
    courseTitleSnapshot: params.course.title.slice(0, 160),
    basePriceKopecks,
    discountKopecks,
    finalAmountKopecks,
    provider: params.provider,
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (params.promo?.code) {
    payload.promoCode = params.promo.code;
  }

  try {
    await setDoc(doc(db, 'orders', orderId), payload);
    return { orderId, finalAmountKopecks };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function createCourseOrder(params: {
  userId: string;
  userEmail: string;
  course: Course;
  amountKopecks: number;
  discountKopecks: number;
  finalAmountKopecks: number;
  promoCodeApplied?: string;
}): Promise<string> {
  const orderId = makeSafeId('ord');
  const path = `orders/${orderId}`;
  const payload: Record<string, unknown> = {
    userId: params.userId,
    userEmail: params.userEmail.toLowerCase(),
    courseId: params.course.id,
    courseTitleSnapshot: params.course.title.slice(0, 160),
    basePriceKopecks: params.amountKopecks,
    discountKopecks: params.discountKopecks,
    finalAmountKopecks: params.finalAmountKopecks,
    provider: 'yookassa',
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (params.promoCodeApplied) {
    payload.promoCode = params.promoCodeApplied;
  }
  try {
    await setDoc(doc(db, 'orders', orderId), payload);
    return orderId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function enrollInFreeCourse(params: {
  userId: string;
  userEmail: string;
  course: Course;
}) {
  const enrollmentId = `${params.userId}_${params.course.id}`;
  const path = `enrollments/${enrollmentId}`;
  try {
    await setDoc(doc(db, 'enrollments', enrollmentId), {
      userId: params.userId,
      userEmail: params.userEmail.toLowerCase(),
      courseId: params.course.id,
      courseTitle: params.course.title.slice(0, 160),
      status: 'active',
      grantedBy: 'self_free_course',
      grantedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function submitStudentReview(params: {
  userId: string;
  courseId: string;
  courseTitle: string;
  authorName: string;
  rating: number;
  comment: string;
}) {
  const reviewId = makeSafeId('rev');
  const path = `reviews/${reviewId}`;
  try {
    await setDoc(doc(db, 'reviews', reviewId), {
      userId: params.userId,
      courseId: params.courseId,
      courseTitle: params.courseTitle.slice(0, 160),
      authorName: params.authorName.trim().slice(0, 120),
      rating: Math.min(5, Math.max(1, Math.round(params.rating))),
      comment: params.comment.trim().slice(0, 1500),
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function submitCourseReview(params: {
  userId: string;
  courseId: string;
  courseTitle: string;
  authorName: string;
  authorCity?: string;
  rating: number;
  text?: string;
  comment?: string;
}) {
  return submitStudentReview({
    userId: params.userId,
    courseId: params.courseId,
    courseTitle: params.courseTitle,
    authorName: params.authorName,
    rating: params.rating,
    comment: params.text || params.comment || '',
  });
}

// ============================================================================
// ADMINISTRATIVE SERVICES & AUDIT LOGGING
// ============================================================================

export async function appendAuditLog(params: {
  actorId: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
}) {
  const id = makeSafeId('audit');
  const path = `auditLogs/${id}`;
  try {
    await setDoc(doc(db, 'auditLogs', id), {
      actorId: params.actorId,
      actorEmail: params.actorEmail.toLowerCase(),
      action: params.action.slice(0, 120),
      targetType: params.targetType.slice(0, 64),
      targetId: params.targetId.slice(0, 128),
      details: params.details.slice(0, 1000),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function sendUserNotification(params: {
  userId: string;
  title: string;
  body: string;
  category: 'access' | 'payment' | 'security' | 'academy';
}) {
  const id = makeSafeId('notif');
  const path = `notifications/${id}`;
  try {
    await setDoc(doc(db, 'notifications', id), {
      userId: params.userId,
      title: params.title.slice(0, 160),
      body: params.body.slice(0, 1000),
      category: params.category,
      isRead: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function seedInitialAcademyData(actor: { uid: string; email: string }) {
  try {
    const batch = writeBatch(db);

    for (const bundle of INITIAL_SEED_COURSES) {
      batch.set(doc(db, 'courses', bundle.course.id), {
        ...bundle.course,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      for (const mod of bundle.modules) {
        batch.set(doc(db, 'courses', bundle.course.id, 'modules', mod.id), {
          ...mod,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      for (const les of bundle.lessons) {
        batch.set(doc(db, 'courses', bundle.course.id, 'lessons', les.id), {
          ...les,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      for (const content of bundle.contents) {
        batch.set(doc(db, 'lessonContents', content.lessonId), {
          ...content,
          updatedAt: serverTimestamp(),
        });
      }
    }

    for (const legal of INITIAL_LEGAL_DOCUMENTS) {
      batch.set(doc(db, 'legalDocuments', legal.id), {
        ...legal,
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(doc(db, 'siteSettings', 'public'), {
      ...DEFAULT_SITE_SETTINGS,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();

    await appendAuditLog({
      actorId: actor.uid,
      actorEmail: actor.email,
      action: 'ACADEMY_CATALOG_SEEDED',
      targetType: 'system',
      targetId: 'initial_catalog',
      details: 'Инициализированы стартовые курсы ZEFIRELLE, модули, уроки, настройки ателье и черновики правовых документов РФ.',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'courses');
  }
}

export async function saveCourseAdmin(
  course: Omit<Course, 'createdAt' | 'updatedAt'>,
  isNew: boolean,
  actor: { uid: string; email: string }
) {
  const path = `courses/${course.id}`;
  try {
    const ref = doc(db, 'courses', course.id);
    if (isNew) {
      await setDoc(ref, {
        ...course,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        slug: course.slug,
        title: course.title,
        subtitle: course.subtitle,
        description: course.description,
        authorName: course.authorName,
        authorTitle: course.authorTitle || '',
        coverImage: course.coverImage,
        priceKopecks: course.priceKopecks,
        oldPriceKopecks: course.oldPriceKopecks ?? 0,
        accessDurationDays: course.accessDurationDays,
        level: course.level,
        lessonsCount: course.lessonsCount,
        modulesCount: course.modulesCount,
        outcomes: course.outcomes.slice(0, 10),
        materialsSummary: course.materialsSummary || '',
        status: course.status,
        position: course.position,
        updatedAt: serverTimestamp(),
      });
    }
    await appendAuditLog({
      actorId: actor.uid,
      actorEmail: actor.email,
      action: isNew ? 'COURSE_CREATED' : 'COURSE_UPDATED',
      targetType: 'course',
      targetId: course.id,
      details: `Курс «${course.title}» (${course.status}, ${course.priceKopecks} коп.)`,
    });
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function saveModuleAdmin(params: {
  courseId: string;
  courseStatus: CourseStatus;
  title: string;
  description: string;
  position: number;
  actor: { uid: string; email: string };
}) {
  const id = makeSafeId('mod');
  const path = `courses/${params.courseId}/modules/${id}`;
  try {
    await setDoc(doc(db, 'courses', params.courseId, 'modules', id), {
      courseId: params.courseId,
      courseStatus: params.courseStatus,
      title: params.title.trim().slice(0, 160),
      description: params.description.trim().slice(0, 600),
      position: params.position,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await appendAuditLog({
      actorId: params.actor.uid,
      actorEmail: params.actor.email,
      action: 'MODULE_CREATED',
      targetType: 'module',
      targetId: id,
      details: `Добавлен модуль «${params.title}» в курс ${params.courseId}`,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveLessonAdmin(params: {
  courseId: string;
  moduleId: string;
  courseStatus: CourseStatus;
  title: string;
  summary: string;
  durationMinutes: number;
  position: number;
  isFreePreview: boolean;
  videoAssetId: string;
  recipeNotes: string;
  actor: { uid: string; email: string };
}) {
  const lessonId = makeSafeId('les');
  const outlinePath = `courses/${params.courseId}/lessons/${lessonId}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'courses', params.courseId, 'lessons', lessonId), {
      courseId: params.courseId,
      moduleId: params.moduleId,
      courseStatus: params.courseStatus,
      title: params.title.trim().slice(0, 180),
      summary: params.summary.trim().slice(0, 600),
      durationMinutes: Math.max(1, Math.min(600, Math.round(params.durationMinutes))),
      position: params.position,
      isFreePreview: params.isFreePreview,
      isPublished: true,
      videoStatus: 'ready',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'lessonContents', lessonId), {
      courseId: params.courseId,
      lessonId,
      isFreePreview: params.isFreePreview,
      videoProvider: 'kinescope',
      videoAssetId: params.videoAssetId.trim() || `kinescope-${lessonId}`,
      videoStatus: 'ready',
      recipeNotes: params.recipeNotes.trim().slice(0, 12000),
      materials: [],
      updatedAt: serverTimestamp(),
    });

    await batch.commit();

    await appendAuditLog({
      actorId: params.actor.uid,
      actorEmail: params.actor.email,
      action: 'LESSON_CREATED',
      targetType: 'lesson',
      targetId: lessonId,
      details: `Добавлен урок «${params.title}» в курс ${params.courseId}`,
    });
    return lessonId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, outlinePath);
  }
}

export async function grantOrUpdateEnrollmentAdmin(params: {
  userId: string;
  userEmail: string;
  courseId: string;
  courseTitle: string;
  status: 'active' | 'revoked';
  orderId?: string;
  actor: { uid: string; email: string };
}) {
  const enrollmentId = `${params.userId}_${params.courseId}`;
  const path = `enrollments/${enrollmentId}`;
  try {
    const ref = doc(db, 'enrollments', enrollmentId);
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        status: params.status,
        orderId: params.orderId || existing.data().orderId || '',
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        userId: params.userId,
        userEmail: params.userEmail.toLowerCase(),
        courseId: params.courseId,
        courseTitle: params.courseTitle.slice(0, 160),
        orderId: params.orderId || '',
        status: params.status,
        grantedBy: params.actor.uid,
        grantedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await sendUserNotification({
      userId: params.userId,
      title:
        params.status === 'active'
          ? `Открыт доступ к курсу «${params.courseTitle}»`
          : `Доступ к курсу «${params.courseTitle}» приостановлен`,
      body:
        params.status === 'active'
          ? 'Вы можете приступить к изучению уроков и дополнительных материалов в личном кабинете ZEFIRELLE.'
          : 'Доступ был изменён администратором. Если у вас есть вопросы, свяжитесь с поддержкой ателье.',
      category: 'access',
    });

    await appendAuditLog({
      actorId: params.actor.uid,
      actorEmail: params.actor.email,
      action: params.status === 'active' ? 'ENROLLMENT_GRANTED' : 'ENROLLMENT_REVOKED',
      targetType: 'enrollment',
      targetId: enrollmentId,
      details: `${params.status === 'active' ? 'Выдан' : 'Отозван'} доступ пользователю ${params.userEmail} на курс «${params.courseTitle}»`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateOrderStatusAdmin(params: {
  order: Order;
  newStatus: OrderStatus;
  actor: { uid: string; email: string };
}) {
  const path = `orders/${params.order.id}`;
  try {
    await updateDoc(doc(db, 'orders', params.order.id), {
      status: params.newStatus,
      providerPaymentId: params.order.providerPaymentId || `verified_${Date.now()}`,
      updatedAt: serverTimestamp(),
    });

    if (params.newStatus === 'paid') {
      await grantOrUpdateEnrollmentAdmin({
        userId: params.order.userId,
        userEmail: params.order.userEmail,
        courseId: params.order.courseId,
        courseTitle: params.order.courseTitleSnapshot,
        status: 'active',
        orderId: params.order.id,
        actor: params.actor,
      });
    } else if (params.newStatus === 'refunded') {
      await grantOrUpdateEnrollmentAdmin({
        userId: params.order.userId,
        userEmail: params.order.userEmail,
        courseId: params.order.courseId,
        courseTitle: params.order.courseTitleSnapshot,
        status: 'revoked',
        orderId: params.order.id,
        actor: params.actor,
      });
    }

    await appendAuditLog({
      actorId: params.actor.uid,
      actorEmail: params.actor.email,
      action: `ORDER_STATUS_${params.newStatus.toUpperCase()}`,
      targetType: 'order',
      targetId: params.order.id,
      details: `Заказ ${params.order.id} (${params.order.userEmail}) переведён в статус ${params.newStatus}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleUserBlockAdmin(params: {
  user: UserProfile;
  actor: { uid: string; email: string };
}) {
  const nextStatus = params.user.status === 'active' ? 'blocked' : 'active';
  const path = `users/${params.user.uid}`;
  try {
    await updateDoc(doc(db, 'users', params.user.uid), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    await appendAuditLog({
      actorId: params.actor.uid,
      actorEmail: params.actor.email,
      action: nextStatus === 'blocked' ? 'USER_BLOCKED' : 'USER_UNBLOCKED',
      targetType: 'user',
      targetId: params.user.uid,
      details: `Пользователь ${params.user.email} переведён в статус ${nextStatus}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createPromoCodeAdmin(params: {
  code: string;
  discountPercent: number;
  maxUses: number;
  actor: { uid: string; email: string };
}) {
  const normalized = params.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  const path = `promoCodes/${normalized}`;
  try {
    await setDoc(doc(db, 'promoCodes', normalized), {
      code: normalized,
      discountPercent: Math.min(90, Math.max(1, Math.round(params.discountPercent))),
      maxUses: Math.max(1, Math.round(params.maxUses)),
      usedCount: 0,
      isActive: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await appendAuditLog({
      actorId: params.actor.uid,
      actorEmail: params.actor.email,
      action: 'PROMO_CREATED',
      targetType: 'promoCode',
      targetId: normalized,
      details: `Создан промокод ${normalized} (-${params.discountPercent}%, лимит ${params.maxUses})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function togglePromoActiveAdmin(promo: PromoCode, actor: { uid: string; email: string }) {
  const path = `promoCodes/${promo.id}`;
  try {
    await updateDoc(doc(db, 'promoCodes', promo.id), {
      isActive: !promo.isActive,
      updatedAt: serverTimestamp(),
    });
    await appendAuditLog({
      actorId: actor.uid,
      actorEmail: actor.email,
      action: promo.isActive ? 'PROMO_DEACTIVATED' : 'PROMO_ACTIVATED',
      targetType: 'promoCode',
      targetId: promo.id,
      details: `Промокод ${promo.code} ${promo.isActive ? 'отключён' : 'включён'}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function moderateReviewAdmin(
  review: Review,
  status: 'published' | 'rejected',
  actor: { uid: string; email: string }
) {
  const path = `reviews/${review.id}`;
  try {
    await updateDoc(doc(db, 'reviews', review.id), {
      status,
      updatedAt: serverTimestamp(),
    });
    await appendAuditLog({
      actorId: actor.uid,
      actorEmail: actor.email,
      action: status === 'published' ? 'REVIEW_PUBLISHED' : 'REVIEW_REJECTED',
      targetType: 'review',
      targetId: review.id,
      details: `Отзыв от ${review.authorName} по курсу «${review.courseTitle}»: ${status}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveLegalDocumentAdmin(
  docItem: LegalDocument,
  actor: { uid: string; email: string }
) {
  const path = `legalDocuments/${docItem.id}`;
  try {
    await setDoc(doc(db, 'legalDocuments', docItem.id), {
      slug: docItem.slug,
      title: docItem.title.trim().slice(0, 180),
      version: docItem.version.trim().slice(0, 32),
      content: docItem.content.trim().slice(0, 16000),
      requiresLawyerApproval: docItem.requiresLawyerApproval,
      isPublic: docItem.isPublic,
      updatedAt: serverTimestamp(),
    });
    await appendAuditLog({
      actorId: actor.uid,
      actorEmail: actor.email,
      action: 'LEGAL_DOC_UPDATED',
      targetType: 'legalDocument',
      targetId: docItem.id,
      details: `Обновлён правовой документ «${docItem.title}» (версия ${docItem.version})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveSiteSettingsAdmin(
  settings: SiteSettings,
  actor: { uid: string; email: string }
) {
  const path = 'siteSettings/public';
  try {
    await setDoc(doc(db, 'siteSettings', 'public'), {
      brandName: settings.brandName.trim().slice(0, 80) || 'ZEFIRELLE',
      brandSubtitle: settings.brandSubtitle.trim().slice(0, 80) || 'Zephyr Art',
      customLogoUrl: (settings.customLogoUrl || '').trim().slice(0, 500),
      contactEmail: settings.contactEmail.trim().slice(0, 254),
      contactPhone: (settings.contactPhone || '').trim().slice(0, 40),
      telegramHandle: (settings.telegramHandle || '').trim().slice(0, 80),
      city: (settings.city || '').trim().slice(0, 80),
      paymentProviderMode: settings.paymentProviderMode,
      videoProviderMode: settings.videoProviderMode,
      updatedAt: serverTimestamp(),
    });
    await appendAuditLog({
      actorId: actor.uid,
      actorEmail: actor.email,
      action: 'SITE_SETTINGS_UPDATED',
      targetType: 'siteSettings',
      targetId: 'public',
      details: 'Обновлены настройки бренда, контактов и провайдеров платформы.',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function assignStaffRoleAdmin(params: {
  targetUid: string;
  email: string;
  displayName: string;
  role: Exclude<RoleType, 'student'>;
  actor: { uid: string; email: string };
}) {
  const path = `admins/${params.targetUid}`;
  try {
    await setDoc(doc(db, 'admins', params.targetUid), {
      uid: params.targetUid,
      email: params.email.toLowerCase(),
      displayName: params.displayName.slice(0, 120),
      role: params.role,
      twoFactorRequired: params.role === 'admin' || params.role === 'superadmin',
      twoFactorEnabled: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await appendAuditLog({
      actorId: params.actor.uid,
      actorEmail: params.actor.email,
      action: 'STAFF_ROLE_ASSIGNED',
      targetType: 'admin',
      targetId: params.targetUid,
      details: `Назначена роль ${params.role} для ${params.email}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function revokeStaffRoleAdmin(targetUid: string, email: string, actor: { uid: string; email: string }) {
  const path = `admins/${targetUid}`;
  try {
    await deleteDoc(doc(db, 'admins', targetUid));
    await appendAuditLog({
      actorId: actor.uid,
      actorEmail: actor.email,
      action: 'STAFF_ROLE_REVOKED',
      targetType: 'admin',
      targetId: targetUid,
      details: `Отозваны права сотрудника для ${email}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchAdminDashboardCollections(canViewFinance: boolean, canViewAudit: boolean) {
  try {
    const [usersSnap, enrollmentsSnap, reviewsSnap, promosSnap, legalSnap] = await Promise.all([
      getDocs(query(collection(db, 'users'), limit(200))),
      getDocs(query(collection(db, 'enrollments'), limit(300))),
      getDocs(query(collection(db, 'reviews'), limit(150))),
      getDocs(query(collection(db, 'promoCodes'), limit(100))),
      getDocs(query(collection(db, 'legalDocuments'), limit(50))),
    ]);

    let orders: Order[] = [];
    if (canViewFinance) {
      const ordersSnap = await getDocs(query(collection(db, 'orders'), limit(250)));
      orders = ordersSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Order, 'id'>) }));
    }

    let auditLogs: AuditLog[] = [];
    let staffRoles: AdminRoleRecord[] = [];
    if (canViewAudit) {
      const [auditSnap, staffSnap] = await Promise.all([
        getDocs(query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(150))),
        getDocs(query(collection(db, 'admins'), limit(100))),
      ]);
      auditLogs = auditSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLog, 'id'>) }));
      staffRoles = staffSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AdminRoleRecord, 'id'>) }));
    }

    return {
      users: usersSnap.docs.map((d) => d.data() as UserProfile),
      enrollments: enrollmentsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Enrollment, 'id'>) })),
      orders,
      reviews: reviewsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Review, 'id'>) })),
      promoCodes: promosSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PromoCode, 'id'>) })),
      legalDocuments: legalSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LegalDocument, 'id'>) })),
      auditLogs,
      staffRoles,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'admin_dashboard');
  }
}

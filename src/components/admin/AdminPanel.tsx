import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BarChart3,
  Bell,
  BookOpen,
  Check,
  Clock,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  Film,
  FolderOpen,
  GripVertical,
  Home,
  Image as ImageIcon,
  KeyRound,
  Layers,
  Lock,
  LogOut,
  MessageSquare,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings,
  Shield,
  ShoppingBag,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Unlock,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../../contexts/AuthContext';
import { BRAND_IMAGES } from '../../data/brandCatalog';
import {
  assignStaffRoleAdmin,
  revokeStaffRoleAdmin,
} from '../../services/firestoreService';
import {
  AdminRoleRecord,
  AuditLog,
  Course,
  CourseInfoBlock,
  CourseInfoBlockType,
  CourseLevel,
  CourseModule,
  CourseStatus,
  Enrollment,
  formatMoscowDateTime,
  formatRubles,
  formatTimecode,
  LessonContent,
  LessonContentType,
  LessonOutline,
  LessonProgress,
  MediaAssetCategory,
  MediaAssetItem,
  NotificationItem,
  Order,
  PromoCode,
  RBAC_PERMISSION_MATRIX,
  Review,
  RoleType,
  SiteSettings,
  SupportTicketItem,
  TrashItem,
  UserProfile,
  VideoMarkerAttachment,
  VideoMarkerItem,
  VideoMarkerKind,
} from '../../types/platform';
import { BrandLogo } from '../public/BrandLogo';

export type AdminSectionId =
  | 'home'
  | 'courses'
  | 'modules_lessons'
  | 'video_editor'
  | 'media_library'
  | 'students'
  | 'orders'
  | 'payments'
  | 'promos'
  | 'reviews'
  | 'notifications'
  | 'support'
  | 'analytics'
  | 'settings'
  | 'security';

interface AdminPanelProps {
  settings: SiteSettings;
  onSettingsUpdated: (next: SiteSettings) => void;
  onBackToSite: () => void;
  onOpenCabinet: () => void;
}

const INFO_BLOCK_LABELS: Record<string, string> = {
  for_whom: 'Для кого этот курс',
  what_you_learn: 'Чему научится ученик',
  tools_and_ingredients: 'Инструменты и ингредиенты',
  included_in_course: 'Что входит в курс',
  learning_format: 'Формат обучения',
  access_duration: 'Срок доступа',
  faq: 'Частые вопросы',
  expected_results: 'Результаты после прохождения',
  program: 'О программе курса',
  outcomes: 'Чему научится ученик',
  requirements: 'Что понадобится для прохождения',
  inventory: 'Необходимый инвентарь и ингредиенты',
  audience: 'Для кого подходит этот курс',
  format: 'Формат обучения',
  custom: 'Пользовательский блок',
};

const MEDIA_CATEGORY_LABELS: Record<MediaAssetCategory, string> = {
  video: 'Видео',
  image: 'Изображения',
  cover: 'Обложки',
  pdf: 'PDF',
  other: 'Другие материалы',
};

export function AdminPanel({
  settings,
  onSettingsUpdated,
  onBackToSite,
  onOpenCabinet,
}: AdminPanelProps) {
  const {
    firebaseUser,
    profile,
    role,
    permissions,
    admin2faToken,
    activeSessions,
    loginHistory,
    updateServerProfile,
    getIdToken,
    logout,
  } = useAuth();

  const [activeTab, setActiveTab] = useState<AdminSectionId>('home');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Snapshot Data from /api/admin/snapshot
  const [courses, setCourses] = useState<Course[]>([]);
  const [modules, setModules] = useState<CourseModule[]>([]);
  const [lessons, setLessons] = useState<LessonOutline[]>([]);
  const [lessonContents, setLessonContents] = useState<Record<string, LessonContent>>({});
  const [videoMarkers, setVideoMarkers] = useState<VideoMarkerItem[]>([]);
  const [mediaAssets, setMediaAssets] = useState<MediaAssetItem[]>([]);
  const [users, setUsers] = useState<
    Array<{
      uid: string;
      email: string | null;
      phone: string | null;
      displayName: string;
      role: RoleType;
      accountStatus: 'active' | 'blocked';
      createdAt: string;
      lastLoginAt: string | null;
    }>
  >([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [progressList, setProgressList] = useState<LessonProgress[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [promoCodes, setPromoCodes] = useState<PromoCode[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [supportTickets, setSupportTickets] = useState<SupportTicketItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [trashItems, setTrashItems] = useState<TrashItem[]>([]);
  const [staffRoles, setStaffRoles] = useState<AdminRoleRecord[]>([]);

  // Analytics Summary State
  const [analyticsData, setAnalyticsData] = useState<{
    totalRegistrations: number;
    totalOrdersCount: number;
    paidOrdersCount: number;
    totalRevenueKopecks: number;
    refundedCount: number;
    activeStudentsCount: number;
    courseCompletionsCount: number;
    totalVideoViews: number;
    popularCourses: Array<{
      courseId: string;
      title: string;
      studentsCount: number;
      paidOrdersCount: number;
      revenueKopecks: number;
    }>;
    popularLessons: Array<{
      lessonId: string;
      title: string;
      courseTitle: string;
      viewsCount: number;
      completionsCount: number;
    }>;
    segmentReplays: Array<{
      markerId: string;
      label: string;
      lessonId: string;
      replaysCount: number;
    }>;
    dropOffMoments: Array<{
      lessonId: string;
      lessonTitle: string;
      averageDropOffSecond: number;
      dropOffCount: number;
    }>;
  } | null>(null);

  // Dangerous Action Confirmation Modal
  const [pendingDangerAction, setPendingDangerAction] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  // ---------------------------------------------------------------------------
  // SECTION 2: COURSE EDITOR STATE
  // ---------------------------------------------------------------------------
  const [editingCourseId, setEditingCourseId] = useState<string | null>(null);
  const [courseForm, setCourseForm] = useState({
    title: '',
    slug: '',
    subtitle: '',
    description: '',
    authorName: 'Мастера ателье ZEFIRELLE',
    authorTitle: 'Шеф-кондитер и основатель академии ZEFIRELLE',
    coverImage: BRAND_IMAGES.skillFlowers,
    galleryText: `${BRAND_IMAGES.skillFlowers}\n${BRAND_IMAGES.skillTextures}`,
    priceRubles: '18900',
    oldPriceRubles: '24500',
    isFree: false,
    accessDurationDays: '365',
    durationLabel: '6 недель · 18 часов практики',
    level: 'beginner' as CourseLevel,
    status: 'published' as CourseStatus,
    position: '1',
    sequentialProgression: true,
    outcomesText:
      'Стабильная яблочно-ягодная масса на агар-агаре\nРеалистичная отсадка роз, пионов и ранункулюсов\nСборка коммерческих букетов в шляпные коробки',
    materialsSummary: 'Планетарный миксер, сотейник с толстым дном, термометр, насадки.',
  });
  const [courseInfoBlocks, setCourseInfoBlocks] = useState<CourseInfoBlock[]>([]);
  const [newBlockForm, setNewBlockForm] = useState({
    type: 'for_whom' as CourseInfoBlockType,
    title: 'Для кого этот курс',
    content: '',
    bulletsText: '',
  });

  // ---------------------------------------------------------------------------
  // SECTION 3: MODULES & LESSONS + DRAG & DROP STATE
  // ---------------------------------------------------------------------------
  const [selectedCourseIdForCurriculum, setSelectedCourseIdForCurriculum] = useState<string>('');
  const [moduleForm, setModuleForm] = useState({
    id: '',
    title: '',
    description: '',
  });
  const [lessonForm, setLessonForm] = useState({
    id: '',
    moduleId: '',
    title: '',
    summary: '',
    contentType: 'video' as LessonContentType,
    durationMinutes: '25',
    isFreePreview: false,
    lockUntilPreviousCompleted: true,
    videoUrl: '/assets/masterclass/stage-01.mp4',
    recipeNotes: '',
    homeworkPrompt: '',
  });
  const [draggedLessonId, setDraggedLessonId] = useState<string | null>(null);
  const [draggedModuleId, setDraggedModuleId] = useState<string | null>(null);

  // ---------------------------------------------------------------------------
  // SECTION 4: VIDEO EDITOR STATE
  // ---------------------------------------------------------------------------
  const [videoEditorCourseId, setVideoEditorCourseId] = useState<string>('');
  const [videoEditorLessonId, setVideoEditorLessonId] = useState<string>('');
  const [videoUrlInput, setVideoUrlInput] = useState<string>('/assets/masterclass/stage-01.mp4');
  const adminVideoRef = useRef<HTMLVideoElement | null>(null);
  const [adminVideoCurrentSec, setAdminVideoCurrentSec] = useState<number>(0);

  const [editingMarkerId, setEditingMarkerId] = useState<string | null>(null);
  const [markerForm, setMarkerForm] = useState({
    kind: 'chapter' as VideoMarkerKind,
    startTimeSec: '0',
    endTimeSec: '15',
    title: '',
    description: '',
    overlayAppearSec: '',
    overlayDisappearSec: '',
    attachmentType: 'pdf' as 'photo' | 'pdf' | 'link',
    attachmentTitle: '',
    attachmentUrl: '',
  });

  // ---------------------------------------------------------------------------
  // SECTION 5: SHARED MEDIA LIBRARY STATE
  // ---------------------------------------------------------------------------
  const [mediaCategoryFilter, setMediaCategoryFilter] = useState<string>('all');
  const [mediaSearchQuery, setMediaSearchQuery] = useState<string>('');
  const [mediaSortBy, setMediaSortBy] = useState<'newest' | 'name' | 'size'>('newest');
  const [newMediaForm, setNewMediaForm] = useState({
    title: '',
    fileName: '',
    category: 'pdf' as MediaAssetCategory,
    mimeType: 'application/pdf',
    sizeBytes: '1850000',
    url: '/assets/docs/tehkarta-pion-zefirelle.pdf',
    tagsText: 'техкарта, зефир, рецептура',
  });
  const [linkMediaTargetCourseId, setLinkMediaTargetCourseId] = useState<string>('');

  // ---------------------------------------------------------------------------
  // SECTION 6: STUDENTS MANAGEMENT STATE
  // ---------------------------------------------------------------------------
  const [studentSearch, setStudentSearch] = useState('');
  const [selectedStudentUid, setSelectedStudentUid] = useState<string | null>(null);
  const [accessGrantCourseId, setAccessGrantCourseId] = useState<string>('');
  const [accessActionReason, setAccessActionReason] = useState<string>(
    'Индивидуальное зачисление по договору обучения ZEFIRELLE'
  );

  // ---------------------------------------------------------------------------
  // SECTION 7 & 8: ORDERS & PAYMENTS STATE
  // ---------------------------------------------------------------------------
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('all');

  // ---------------------------------------------------------------------------
  // SECTION 9: PROMO CODES STATE
  // ---------------------------------------------------------------------------
  const [promoForm, setPromoForm] = useState({
    code: '',
    discountPercent: '15',
    maxUses: '100',
    expiresAt: '2027-12-31',
    applicableCourseId: '',
  });

  // ---------------------------------------------------------------------------
  // SECTION 11: NOTIFICATIONS STATE
  // ---------------------------------------------------------------------------
  const [notifForm, setNotifForm] = useState({
    userId: 'all',
    kind: 'announcement' as NotificationItem['kind'],
    title: '',
    body: '',
  });

  // ---------------------------------------------------------------------------
  // SECTION 12: SUPPORT TICKETS STATE
  // ---------------------------------------------------------------------------
  const [supportFilter, setSupportFilter] = useState<'all' | 'open' | 'answered' | 'closed'>('all');
  const [supportSearch, setSupportSearch] = useState('');
  const [supportReplyDrafts, setSupportReplyDrafts] = useState<Record<string, string>>({});

  // ---------------------------------------------------------------------------
  // SECTION 14 & 15: SETTINGS & SECURITY STATE
  // ---------------------------------------------------------------------------
  const [settingsForm, setSettingsForm] = useState<SiteSettings>(settings);
  const [adminDisplayName, setAdminDisplayName] = useState(profile?.displayName || '');
  const [adminCurrentPassword, setAdminCurrentPassword] = useState('');
  const [adminNewPassword, setAdminNewPassword] = useState('');
  const [newStaff, setNewStaff] = useState({
    uid: '',
    email: '',
    displayName: '',
    role: 'curator' as Exclude<RoleType, 'student'>,
  });

  // ---------------------------------------------------------------------------
  // STAGE 3: LOCAL VIDEO PROVIDER, BINARY UPLOAD & BACKUP/RESTORE STATE
  // ---------------------------------------------------------------------------
  const [localVideos, setLocalVideos] = useState<
    Array<{
      videoId: string;
      title: string;
      originalFileName: string;
      storageKey: string;
      mimeType: string;
      detectedFormat: string;
      sizeBytes: number;
      sha256Hash: string;
      durationSeconds: number;
      processingStatus: string;
      isPublicPreviewAsset: boolean;
      attachedLessonIds: string[];
      createdAt: string;
      availability?: { available: boolean; existsOnDisk: boolean };
    }>
  >([]);
  const [localVideoSearch, setLocalVideoSearch] = useState('');
  const [localVideoUploadTitle, setLocalVideoUploadTitle] = useState('');
  const [localVideoUploadProgress, setLocalVideoUploadProgress] = useState<number | null>(null);
  const [inspectedVideoId, setInspectedVideoId] = useState<string | null>(null);
  const [localMediaUploadProgress, setLocalMediaUploadProgress] = useState<number | null>(null);
  const [platformBackups, setPlatformBackups] = useState<
    Array<{
      backupId: string;
      createdAt: string;
      createdByEmail: string;
      note: string;
      sha256Checksum: string;
      sizeBytes: number;
      counts: { courses: number; lessons: number; videoFiles: number; mediaAssets: number };
    }>
  >([]);
  const [backupNoteInput, setBackupNoteInput] = useState('');

  const flash = useCallback((type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 5500);
  }, []);

  const buildAdminHeaders = useCallback(async () => {
    const token = await getIdToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (token && token !== 'cookie_session') {
      headers['Authorization'] = `Bearer ${token}`;
    }
    if (admin2faToken) {
      headers['X-Admin-2FA-Token'] = admin2faToken;
    }
    return headers;
  }, [admin2faToken, getIdToken]);

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    try {
      const headers = await buildAdminHeaders();
      const [snapRes, analyticsRes, localVideosRes, backupsRes] = await Promise.all([
        fetch('/api/admin/snapshot', {
          credentials: 'include',
          headers,
        }),
        fetch('/api/admin/analytics', {
          credentials: 'include',
          headers,
        }),
        fetch('/api/admin/video-provider/videos', {
          credentials: 'include',
          headers,
        }),
        fetch('/api/admin/backups', {
          credentials: 'include',
          headers,
        }),
      ]);

      if (snapRes.ok) {
        const data = await snapRes.json();
        const loadedCourses: Course[] = data.courses || [];
        const loadedModules: CourseModule[] = data.modules || [];
        const loadedLessons: LessonOutline[] = data.lessons || [];

        setCourses(loadedCourses);
        setModules(loadedModules);
        setLessons(loadedLessons);
        setLessonContents(data.lessonContents || {});
        setVideoMarkers(data.videoMarkers || []);
        setMediaAssets(data.mediaAssets || []);
        setUsers(data.users || []);
        setEnrollments(data.enrollments || []);
        setProgressList(data.progress || []);
        setOrders(data.orders || []);
        setReviews(data.reviews || []);
        setPromoCodes(data.promoCodes || []);
        setNotifications(data.notifications || []);
        setSupportTickets(data.supportTickets || []);
        setAuditLogs(data.auditLogs || []);
        setTrashItems((data.trash || []).filter((t: TrashItem) => !t.restoredAt));
        if (data.settings) {
          setSettingsForm(data.settings);
        }

        if (loadedCourses.length > 0) {
          const defaultCid = loadedCourses[0].id;
          setSelectedCourseIdForCurriculum((prev) => prev || defaultCid);
          setVideoEditorCourseId((prev) => prev || defaultCid);
          setLinkMediaTargetCourseId((prev) => prev || defaultCid);
          setAccessGrantCourseId((prev) => prev || defaultCid);

          const firstCourseLessons = loadedLessons
            .filter((l) => l.courseId === defaultCid)
            .sort((a, b) => a.position - b.position);
          if (firstCourseLessons.length > 0) {
            setVideoEditorLessonId((prev) => prev || firstCourseLessons[0].id);
          }
        }
      }

      if (analyticsRes.ok) {
        const an = await analyticsRes.json();
        setAnalyticsData(an);
      }

      if (localVideosRes.ok) {
        const lvData = await localVideosRes.json();
        setLocalVideos(lvData.videos || []);
      }

      if (backupsRes.ok) {
        const bkData = await backupsRes.json();
        setPlatformBackups(bkData.backups || []);
      }
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Ошибка загрузки данных админ-панели');
    } finally {
      setLoading(false);
    }
  }, [buildAdminHeaders, flash]);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  // Synchronize video editor URL when selected lesson changes
  useEffect(() => {
    if (!videoEditorLessonId) return;
    const content = lessonContents[videoEditorLessonId];
    if (content?.videoUrl) {
      setVideoUrlInput(content.videoUrl);
    } else {
      setVideoUrlInput('/assets/masterclass/stage-01.mp4');
    }
  }, [lessonContents, videoEditorLessonId]);

  // ---------------------------------------------------------------------------
  // COURSE CRUD & INFO BLOCKS HANDLERS
  // ---------------------------------------------------------------------------
  const selectCourseForEdit = (course: Course | null) => {
    if (!course) {
      setEditingCourseId(null);
      setCourseForm({
        title: '',
        slug: '',
        subtitle: '',
        description: '',
        authorName: 'Мастера ателье ZEFIRELLE',
        authorTitle: 'Шеф-кондитер и основатель академии ZEFIRELLE',
        coverImage: BRAND_IMAGES.skillFlowers,
        galleryText: `${BRAND_IMAGES.skillFlowers}\n${BRAND_IMAGES.skillTextures}`,
        priceRubles: '18900',
        oldPriceRubles: '24500',
        isFree: false,
        accessDurationDays: '365',
        durationLabel: '6 недель · 18 часов практики',
        level: 'beginner',
        status: 'draft',
        position: String(courses.length + 1),
        sequentialProgression: true,
        outcomesText: '',
        materialsSummary: '',
      });
      setCourseInfoBlocks([]);
      return;
    }

    setEditingCourseId(course.id);
    setCourseForm({
      title: course.title,
      slug: course.slug,
      subtitle: course.subtitle,
      description: course.description,
      authorName: course.authorName,
      authorTitle: course.authorTitle || '',
      coverImage: course.coverImage,
      galleryText: (course.galleryImages || []).join('\n'),
      priceRubles: String(Math.round(course.priceKopecks / 100)),
      oldPriceRubles: String(Math.round((course.oldPriceKopecks || 0) / 100)),
      isFree: Boolean(course.isFree || course.priceKopecks === 0),
      accessDurationDays: String(course.accessDurationDays),
      durationLabel: course.durationLabel || '6 недель',
      level: course.level,
      status: course.status,
      position: String(course.position),
      sequentialProgression: course.sequentialProgression ?? true,
      outcomesText: (course.outcomes || []).join('\n'),
      materialsSummary: course.materialsSummary || '',
    });
    setCourseInfoBlocks(course.infoBlocks || []);
  };

  const handleSaveCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const headers = await buildAdminHeaders();
      const priceKopecks = courseForm.isFree
        ? 0
        : Math.max(0, Math.round(Number(courseForm.priceRubles || 0) * 100));
      const oldPriceKopecks = Math.max(0, Math.round(Number(courseForm.oldPriceRubles || 0) * 100));
      const galleryImages = courseForm.galleryText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const outcomes = courseForm.outcomesText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await fetch('/api/admin/courses', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          id: editingCourseId || undefined,
          slug: courseForm.slug.trim(),
          title: courseForm.title.trim(),
          subtitle: courseForm.subtitle.trim(),
          description: courseForm.description.trim(),
          authorName: courseForm.authorName.trim(),
          authorTitle: courseForm.authorTitle.trim(),
          coverImage: courseForm.coverImage.trim(),
          galleryImages,
          priceKopecks,
          oldPriceKopecks,
          isFree: courseForm.isFree,
          accessDurationDays: Number(courseForm.accessDurationDays || 0),
          durationLabel: courseForm.durationLabel.trim(),
          level: courseForm.level,
          status: courseForm.status,
          position: Number(courseForm.position || 1),
          sequentialProgression: courseForm.sequentialProgression,
          outcomes,
          materialsSummary: courseForm.materialsSummary.trim(),
          infoBlocks: courseInfoBlocks,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        flash('err', data.error?.message || 'Не удалось сохранить курс');
        return;
      }

      flash('ok', editingCourseId ? 'Курс успешно обновлён.' : 'Новый курс создан.');
      setEditingCourseId(data.course?.id || null);
      await loadSnapshot();
    } catch {
      flash('err', 'Ошибка сохранения курса.');
    }
  };

  const handleAddInfoBlockToDraft = () => {
    if (!newBlockForm.title.trim()) return;
    const nextBlock: CourseInfoBlock = {
      id: `blk_${Date.now().toString(36)}`,
      courseId: editingCourseId || 'draft',
      type: newBlockForm.type,
      title: newBlockForm.title.trim(),
      content: newBlockForm.content.trim(),
      bulletItems: newBlockForm.bulletsText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      position: courseInfoBlocks.length + 1,
      isVisible: true,
    };
    setCourseInfoBlocks((prev) => [...prev, nextBlock]);
    setNewBlockForm({
      type: 'custom',
      title: '',
      content: '',
      bulletsText: '',
    });
  };

  const handleDuplicateCourse = async (courseId: string) => {
    const headers = await buildAdminHeaders();
    const res = await fetch(`/api/admin/courses/${encodeURIComponent(courseId)}/duplicate`, {
      method: 'POST',
      credentials: 'include',
      headers,
    });
    if (res.ok) {
      flash('ok', 'Копия курса со всеми модулями, уроками и информационными блоками создана.');
      await loadSnapshot();
    } else {
      flash('err', 'Не удалось дублировать курс.');
    }
  };

  const handleDeleteCourse = (course: Course) => {
    setPendingDangerAction({
      title: `Удалить курс «${course.title}» в корзину?`,
      description:
        'Курс будет скрыт из публичного каталога и перемещён в корзину восстановления в разделе «Настройки».',
      confirmLabel: 'Переместить в корзину',
      onConfirm: async () => {
        const headers = await buildAdminHeaders();
        const res = await fetch(`/api/admin/courses/${encodeURIComponent(course.id)}`, {
          method: 'DELETE',
          credentials: 'include',
          headers,
        });
        if (res.ok) {
          flash('ok', `Курс «${course.title}» перемещён в корзину восстановления.`);
          await loadSnapshot();
        }
      },
    });
  };

  // ---------------------------------------------------------------------------
  // SECTION 3: MODULES & LESSONS + DRAG & DROP HANDLERS
  // ---------------------------------------------------------------------------
  const curriculumModules = useMemo(
    () =>
      modules
        .filter((m) => m.courseId === selectedCourseIdForCurriculum)
        .sort((a, b) => a.position - b.position),
    [modules, selectedCourseIdForCurriculum]
  );

  const curriculumLessons = useMemo(
    () =>
      lessons
        .filter((l) => l.courseId === selectedCourseIdForCurriculum)
        .sort((a, b) => a.position - b.position),
    [lessons, selectedCourseIdForCurriculum]
  );

  const handleSaveModule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCourseIdForCurriculum || !moduleForm.title.trim()) return;
    const headers = await buildAdminHeaders();
    const res = await fetch('/api/admin/modules', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({
        id: moduleForm.id || undefined,
        courseId: selectedCourseIdForCurriculum,
        title: moduleForm.title.trim(),
        description: moduleForm.description.trim(),
      }),
    });
    if (res.ok) {
      setModuleForm({ id: '', title: '', description: '' });
      flash('ok', 'Модуль сохранён.');
      await loadSnapshot();
    }
  };

  const handleDeleteModule = (mod: CourseModule) => {
    setPendingDangerAction({
      title: `Удалить модуль «${mod.title}»?`,
      description: 'Модуль и связанные уроки будут помещены в корзину восстановления.',
      confirmLabel: 'Удалить модуль',
      onConfirm: async () => {
        const headers = await buildAdminHeaders();
        await fetch(`/api/admin/modules/${encodeURIComponent(mod.id)}`, {
          method: 'DELETE',
          credentials: 'include',
          headers,
        });
        flash('ok', 'Модуль перемещён в корзину.');
        await loadSnapshot();
      },
    });
  };

  const handleSaveLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetModuleId = lessonForm.moduleId || curriculumModules[0]?.id;
    if (!selectedCourseIdForCurriculum || !targetModuleId || !lessonForm.title.trim()) return;
    const headers = await buildAdminHeaders();
    const res = await fetch('/api/admin/lessons', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({
        id: lessonForm.id || undefined,
        courseId: selectedCourseIdForCurriculum,
        moduleId: targetModuleId,
        title: lessonForm.title.trim(),
        summary: lessonForm.summary.trim(),
        contentType: lessonForm.contentType,
        durationMinutes: Number(lessonForm.durationMinutes || 20),
        isFreePreview: lessonForm.isFreePreview,
        lockUntilPreviousCompleted: lessonForm.lockUntilPreviousCompleted,
        videoUrl: lessonForm.videoUrl.trim(),
        recipeNotes: lessonForm.recipeNotes.trim(),
        homeworkPrompt: lessonForm.homeworkPrompt.trim(),
      }),
    });
    if (res.ok) {
      setLessonForm({
        id: '',
        moduleId: targetModuleId,
        title: '',
        summary: '',
        contentType: 'video',
        durationMinutes: '25',
        isFreePreview: false,
        lockUntilPreviousCompleted: true,
        videoUrl: '/assets/masterclass/stage-01.mp4',
        recipeNotes: '',
        homeworkPrompt: '',
      });
      flash('ok', 'Урок и защищённые материалы сохранены.');
      await loadSnapshot();
    }
  };

  const handleDeleteLesson = (lesson: LessonOutline) => {
    setPendingDangerAction({
      title: `Удалить урок «${lesson.title}»?`,
      description: 'Урок будет перемещён в корзину восстановления.',
      confirmLabel: 'Удалить урок',
      onConfirm: async () => {
        const headers = await buildAdminHeaders();
        await fetch(`/api/admin/lessons/${encodeURIComponent(lesson.id)}`, {
          method: 'DELETE',
          credentials: 'include',
          headers,
        });
        flash('ok', 'Урок перемещён в корзину.');
        await loadSnapshot();
      },
    });
  };

  const persistCurriculumOrder = async (
    orderedModIds: string[],
    orderedLessons: Array<{ lessonId: string; moduleId: string }>
  ) => {
    if (!selectedCourseIdForCurriculum) return;
    const headers = await buildAdminHeaders();
    const res = await fetch(
      `/api/admin/courses/${encodeURIComponent(selectedCourseIdForCurriculum)}/reorder`,
      {
        method: 'PUT',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          orderedModuleIds: orderedModIds,
          orderedLessonIds: orderedLessons,
        }),
      }
    );
    if (res.ok) {
      flash('ok', 'Новый порядок модулей и уроков сохранён в базе данных.');
      await loadSnapshot();
    }
  };

  const handleLessonDropOnTarget = async (targetLesson: LessonOutline) => {
    if (!draggedLessonId || draggedLessonId === targetLesson.id) return;
    const currentList = [...curriculumLessons];
    const draggedIndex = currentList.findIndex((l) => l.id === draggedLessonId);
    const targetIndex = currentList.findIndex((l) => l.id === targetLesson.id);
    if (draggedIndex === -1 || targetIndex === -1) return;

    const [moved] = currentList.splice(draggedIndex, 1);
    moved.moduleId = targetLesson.moduleId;
    currentList.splice(targetIndex, 0, moved);
    setDraggedLessonId(null);

    await persistCurriculumOrder(
      curriculumModules.map((m) => m.id),
      currentList.map((l) => ({ lessonId: l.id, moduleId: l.moduleId }))
    );
  };

  const handleMoveLessonStep = async (lesson: LessonOutline, direction: -1 | 1) => {
    const currentList = [...curriculumLessons];
    const idx = currentList.findIndex((l) => l.id === lesson.id);
    const swapIdx = idx + direction;
    if (idx === -1 || swapIdx < 0 || swapIdx >= currentList.length) return;
    const temp = currentList[idx];
    currentList[idx] = currentList[swapIdx];
    currentList[swapIdx] = temp;

    await persistCurriculumOrder(
      curriculumModules.map((m) => m.id),
      currentList.map((l) => ({ lessonId: l.id, moduleId: l.moduleId }))
    );
  };

  const handleModuleDropOnTarget = async (targetModule: CourseModule) => {
    if (!draggedModuleId || draggedModuleId === targetModule.id) return;
    const modList = [...curriculumModules];
    const fromIdx = modList.findIndex((m) => m.id === draggedModuleId);
    const toIdx = modList.findIndex((m) => m.id === targetModule.id);
    if (fromIdx === -1 || toIdx === -1) return;
    const [moved] = modList.splice(fromIdx, 1);
    modList.splice(toIdx, 0, moved);
    setDraggedModuleId(null);

    await persistCurriculumOrder(
      modList.map((m) => m.id),
      curriculumLessons.map((l) => ({ lessonId: l.id, moduleId: l.moduleId }))
    );
  };

  // ---------------------------------------------------------------------------
  // SECTION 4: INTERACTIVE VIDEO EDITOR HANDLERS
  // ---------------------------------------------------------------------------
  const videoEditorLessons = useMemo(
    () =>
      lessons
        .filter((l) => l.courseId === videoEditorCourseId)
        .sort((a, b) => a.position - b.position),
    [lessons, videoEditorCourseId]
  );

  const activeLessonMarkers = useMemo(
    () =>
      videoMarkers
        .filter((m) => m.lessonId === videoEditorLessonId)
        .sort((a, b) => a.position - b.position || a.startTimeSec - b.startTimeSec),
    [videoEditorLessonId, videoMarkers]
  );

  const handleUpdateLessonVideoSource = async (newVideoUrl: string, mediaAssetId?: string) => {
    if (!videoEditorLessonId || !newVideoUrl.trim()) return;
    const headers = await buildAdminHeaders();
    const res = await fetch(
      `/api/admin/video-editor/${encodeURIComponent(videoEditorLessonId)}/video`,
      {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          videoUrl: newVideoUrl.trim(),
          mediaAssetId,
        }),
      }
    );
    if (res.ok) {
      setVideoUrlInput(newVideoUrl.trim());
      flash('ok', 'Видеофайл урока обновлён.');
      await loadSnapshot();
    }
  };

  const handleLocalComputerVideoUpload = async (
    file: File,
    attachLessonId?: string
  ) => {
    setLocalVideoUploadProgress(1);
    const token = await getIdToken();

    await new Promise<void>((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/admin/video-provider/upload', true);
      xhr.withCredentials = true;
      xhr.setRequestHeader('Content-Type', file.type || 'video/mp4');
      xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
      xhr.setRequestHeader('X-Mime-Type', file.type || 'video/mp4');
      xhr.setRequestHeader(
        'X-Video-Title',
        encodeURIComponent(localVideoUploadTitle.trim() || file.name)
      );
      if (attachLessonId) {
        xhr.setRequestHeader('X-Attach-Lesson-Id', attachLessonId);
      }
      if (token && token !== 'cookie_session') {
        xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      }
      if (admin2faToken) {
        xhr.setRequestHeader('X-Admin-2FA-Token', admin2faToken);
      }

      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable) {
          const pct = Math.min(99, Math.max(1, Math.round((evt.loaded / evt.total) * 100)));
          setLocalVideoUploadProgress(pct);
        }
      };

      xhr.onload = async () => {
        setLocalVideoUploadProgress(null);
        try {
          const data = JSON.parse(xhr.responseText || '{}');
          if (xhr.status >= 200 && xhr.status < 300 && data.video) {
            setLocalVideoUploadTitle('');
            setInspectedVideoId(data.video.videoId);
            if (attachLessonId && videoEditorCourseId) {
              setVideoUrlInput(
                `/api/v1/video/stream/${data.video.videoId}?courseId=${encodeURIComponent(
                  videoEditorCourseId
                )}&lessonId=${encodeURIComponent(attachLessonId)}`
              );
            }
            flash(
              'ok',
              `Видео «${data.video.originalFileName}» (${data.video.detectedFormat.toUpperCase()}) проверено по magic bytes и сохранено в storage/videos/.`
            );
            await loadSnapshot();
          } else {
            flash('err', data.error?.message || 'Загрузка видео отклонена проверкой безопасности.');
          }
        } catch {
          flash('err', 'Ошибка обработки ответа загрузки видео.');
        }
        resolve();
      };

      xhr.onerror = () => {
        setLocalVideoUploadProgress(null);
        flash('err', 'Сетевая ошибка при загрузке видеофайла.');
        resolve();
      };

      xhr.send(file);
    });
  };

  const handleAttachLocalVideoToCurrentLesson = async (videoId: string) => {
    if (!videoEditorCourseId || !videoEditorLessonId) return;
    const headers = await buildAdminHeaders();
    const res = await fetch(
      `/api/admin/video-provider/videos/${encodeURIComponent(videoId)}/attach`,
      {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          courseId: videoEditorCourseId,
          lessonId: videoEditorLessonId,
        }),
      }
    );
    const data = await res.json();
    if (res.ok) {
      setVideoUrlInput(
        `/api/v1/video/stream/${encodeURIComponent(videoId)}?courseId=${encodeURIComponent(
          videoEditorCourseId
        )}&lessonId=${encodeURIComponent(videoEditorLessonId)}`
      );
      flash('ok', `Видео ${videoId} подключено к текущему уроку.`);
      await loadSnapshot();
    } else {
      flash('err', data.error?.message || 'Не удалось подключить видео к уроку.');
    }
  };

  const handleDeleteLocalVideo = async (videoId: string, force = false) => {
    const headers = await buildAdminHeaders();
    const res = await fetch(
      `/api/admin/video-provider/videos/${encodeURIComponent(videoId)}${force ? '?force=true' : ''}`,
      {
        method: 'DELETE',
        credentials: 'include',
        headers,
      }
    );
    const data = await res.json();
    if (res.status === 409) {
      setPendingDangerAction({
        title: `Видео ${videoId} используется в уроках. Удалить принудительно?`,
        description: data.error?.message || 'Видео привязано к урокам курса.',
        confirmLabel: 'Удалить видео принудительно',
        onConfirm: async () => {
          await handleDeleteLocalVideo(videoId, true);
        },
      });
      return;
    }
    if (res.ok) {
      if (inspectedVideoId === videoId) setInspectedVideoId(null);
      flash('ok', `Видео ${videoId} удалено из локального хранилища.`);
      await loadSnapshot();
    } else {
      flash('err', data.error?.message || 'Не удалось удалить видео.');
    }
  };

  const handleLocalBinaryMediaUpload = async (file: File, category: MediaAssetCategory) => {
    setLocalMediaUploadProgress(1);
    const token = await getIdToken();

    await new Promise<void>((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/admin/media/upload-binary', true);
      xhr.withCredentials = true;
      xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
      xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
      xhr.setRequestHeader('X-Mime-Type', file.type || 'application/octet-stream');
      xhr.setRequestHeader('X-Media-Category', category);
      xhr.setRequestHeader(
        'X-Media-Title',
        encodeURIComponent(newMediaForm.title.trim() || file.name)
      );
      if (token && token !== 'cookie_session') {
        xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      }
      if (admin2faToken) {
        xhr.setRequestHeader('X-Admin-2FA-Token', admin2faToken);
      }

      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable) {
          setLocalMediaUploadProgress(
            Math.min(99, Math.max(1, Math.round((evt.loaded / evt.total) * 100)))
          );
        }
      };

      xhr.onload = async () => {
        setLocalMediaUploadProgress(null);
        try {
          const data = JSON.parse(xhr.responseText || '{}');
          if (xhr.status >= 200 && xhr.status < 300 && data.asset) {
            flash(
              'ok',
              `Файл «${file.name}» проверен по бинарной сигнатуре (${data.fileSecurity?.detectedFormat}) и сохранён в storage/media/.`
            );
            await loadSnapshot();
          } else {
            flash('err', data.error?.message || 'Файл отклонён проверкой безопасности.');
          }
        } catch {
          flash('err', 'Ошибка обработки ответа при загрузке файла.');
        }
        resolve();
      };

      xhr.onerror = () => {
        setLocalMediaUploadProgress(null);
        flash('err', 'Сетевая ошибка при загрузке файла.');
        resolve();
      };

      xhr.send(file);
    });
  };

  const handleCreatePlatformBackup = async () => {
    const headers = await buildAdminHeaders();
    const res = await fetch('/api/admin/backups/create', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({ note: backupNoteInput.trim() || undefined }),
    });
    const data = await res.json();
    if (res.ok && data.manifest) {
      setBackupNoteInput('');
      flash(
        'ok',
        `Создана резервная копия ${data.manifest.backupId} (SHA-256: ${data.manifest.sha256Checksum.slice(0, 16)}...).`
      );
      await loadSnapshot();
    } else {
      flash('err', data.error?.message || 'Ошибка создания резервной копии.');
    }
  };

  const handleVerifyPlatformBackup = async (backupId: string) => {
    const headers = await buildAdminHeaders();
    const res = await fetch(`/api/admin/backups/${encodeURIComponent(backupId)}/verify`, {
      method: 'POST',
      credentials: 'include',
      headers,
    });
    const data = await res.json();
    if (res.ok && data.verified) {
      flash(
        'ok',
        `Целостность копии ${backupId} подтверждена (SHA-256 совпадает: ${data.actualSha256.slice(0, 16)}...).`
      );
    } else {
      flash('err', data.error?.message || 'Проверка целостности резервной копии не пройдена.');
    }
  };

  const handleRestorePlatformBackup = async (backupId: string) => {
    const headers = await buildAdminHeaders();
    const res = await fetch(`/api/admin/backups/${encodeURIComponent(backupId)}/restore`, {
      method: 'POST',
      credentials: 'include',
      headers,
    });
    const data = await res.json();
    if (res.ok) {
      flash('ok', `Данные платформы успешно восстановлены из резервной копии ${backupId}.`);
      await loadSnapshot();
    } else {
      flash('err', data.error?.message || 'Не удалось восстановить резервную копию.');
    }
  };

  const handleCapturePlayerTimecode = () => {
    const startSec = Math.max(0, Math.round(adminVideoCurrentSec));
    setMarkerForm((prev) => ({
      ...prev,
      startTimeSec: String(startSec),
      endTimeSec: String(startSec + 12),
    }));
  };

  const handleSaveVideoMarker = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!videoEditorLessonId || !videoEditorCourseId || !markerForm.title.trim()) return;
    const headers = await buildAdminHeaders();
    const attachments: VideoMarkerAttachment[] = [];
    if (markerForm.attachmentTitle.trim() && markerForm.attachmentUrl.trim()) {
      attachments.push({
        id: `att_${Date.now().toString(36)}`,
        type: markerForm.attachmentType,
        title: markerForm.attachmentTitle.trim(),
        url: markerForm.attachmentUrl.trim(),
      });
    }

    const res = await fetch('/api/admin/video-editor/markers', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({
        id: editingMarkerId || undefined,
        courseId: videoEditorCourseId,
        lessonId: videoEditorLessonId,
        kind: markerForm.kind,
        startTimeSec: Number(markerForm.startTimeSec || 0),
        endTimeSec: Number(markerForm.endTimeSec || 10),
        title: markerForm.title.trim(),
        description: markerForm.description.trim(),
        overlayAppearSec:
          markerForm.overlayAppearSec !== '' ? Number(markerForm.overlayAppearSec) : undefined,
        overlayDisappearSec:
          markerForm.overlayDisappearSec !== ''
            ? Number(markerForm.overlayDisappearSec)
            : undefined,
        attachments,
      }),
    });

    if (res.ok) {
      setEditingMarkerId(null);
      setMarkerForm({
        kind: 'chapter',
        startTimeSec: String(Math.round(adminVideoCurrentSec)),
        endTimeSec: String(Math.round(adminVideoCurrentSec) + 15),
        title: '',
        description: '',
        overlayAppearSec: '',
        overlayDisappearSec: '',
        attachmentType: 'pdf',
        attachmentTitle: '',
        attachmentUrl: '',
      });
      flash('ok', 'Тайм-код и описание этапа сохранены для видеоплеера ученика.');
      await loadSnapshot();
    }
  };

  const handleDeleteVideoMarker = async (markerId: string) => {
    const headers = await buildAdminHeaders();
    const res = await fetch(`/api/admin/video-editor/markers/${encodeURIComponent(markerId)}`, {
      method: 'DELETE',
      credentials: 'include',
      headers,
    });
    if (res.ok) {
      flash('ok', 'Метка времени удалена.');
      await loadSnapshot();
    }
  };

  // ---------------------------------------------------------------------------
  // SECTION 5: SHARED MEDIA LIBRARY HANDLERS
  // ---------------------------------------------------------------------------
  const filteredMediaAssets = useMemo(() => {
    let list = [...mediaAssets];
    if (mediaCategoryFilter !== 'all') {
      list = list.filter((a) => a.category === mediaCategoryFilter);
    }
    const q = mediaSearchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (a) =>
          a.title.toLowerCase().includes(q) ||
          (a.fileName || '').toLowerCase().includes(q) ||
          (a.tags || []).some((t) => t.toLowerCase().includes(q))
      );
    }
    if (mediaSortBy === 'name') {
      list.sort((a, b) => a.title.localeCompare(b.title));
    } else if (mediaSortBy === 'size') {
      list.sort((a, b) => b.sizeBytes - a.sizeBytes);
    } else {
      list.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    }
    return list;
  }, [mediaAssets, mediaCategoryFilter, mediaSearchQuery, mediaSortBy]);

  const totalMediaStorageBytes = useMemo(
    () => mediaAssets.reduce((acc, a) => acc + a.sizeBytes, 0),
    [mediaAssets]
  );

  const handleCreateMediaAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMediaForm.title.trim() || !newMediaForm.url.trim()) return;
    const headers = await buildAdminHeaders();
    const res = await fetch('/api/admin/media', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({
        title: newMediaForm.title.trim(),
        fileName: newMediaForm.fileName.trim() || newMediaForm.title.trim(),
        category: newMediaForm.category,
        mimeType: newMediaForm.mimeType,
        sizeBytes: Number(newMediaForm.sizeBytes || 1024000),
        url: newMediaForm.url.trim(),
        tags: newMediaForm.tagsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      }),
    });
    if (res.ok) {
      setNewMediaForm((prev) => ({ ...prev, title: '', fileName: '' }));
      flash('ok', 'Файл добавлен в общую медиатеку ZEFIRELLE.');
      await loadSnapshot();
    }
  };

  const handleLinkMediaToCourse = async (assetId: string, courseId: string) => {
    if (!courseId) return;
    const headers = await buildAdminHeaders();
    const res = await fetch(`/api/admin/media/${encodeURIComponent(assetId)}/link`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({
        courseId,
        usageType: 'attachment',
      }),
    });
    if (res.ok) {
      flash('ok', 'Файл из медиатеки прикреплён к курсу без повторной загрузки.');
      await loadSnapshot();
    }
  };

  const handleDeleteMediaAsset = async (asset: MediaAssetItem, force = false) => {
    const headers = await buildAdminHeaders();
    const url = `/api/admin/media/${encodeURIComponent(asset.id)}${force ? '?force=true' : ''}`;
    const res = await fetch(url, {
      method: 'DELETE',
      credentials: 'include',
      headers,
    });
    const data = await res.json();

    if (res.status === 409 && data.error?.code === 'MEDIA_IN_USE_BY_PUBLISHED_COURSE') {
      const titles = (data.error.publishedCourseTitles || []).join(', ');
      setPendingDangerAction({
        title: `Файл «${asset.title}» используется в опубликованном курсе!`,
        description: `Защита медиатеки заблокировала удаление, так как этот файл привязан к опубликованным курсам: ${titles}. Подтвердите принудительное открепление и удаление в корзину.`,
        confirmLabel: 'Принудительно открепить и удалить',
        onConfirm: async () => {
          await handleDeleteMediaAsset(asset, true);
        },
      });
      return;
    }

    if (res.ok) {
      flash('ok', `Файл «${asset.title}» перемещён в корзину.`);
      await loadSnapshot();
    } else {
      flash('err', data.error?.message || 'Ошибка удаления файла.');
    }
  };

  // ---------------------------------------------------------------------------
  // SECTION 6: STUDENTS MANAGEMENT HANDLERS
  // ---------------------------------------------------------------------------
  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        (u.email || '').toLowerCase().includes(q) ||
        (u.phone || '').toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q)
    );
  }, [studentSearch, users]);

  const handleStudentAccessGrantOrRevoke = async (
    userId: string,
    courseId: string,
    action: 'grant' | 'revoke'
  ) => {
    if (!accessActionReason.trim() || accessActionReason.trim().length < 3) {
      flash('err', 'Укажите причину выдачи или отзыва доступа для журнала безопасности.');
      return;
    }
    const headers = await buildAdminHeaders();
    const res = await fetch(`/api/admin/students/${encodeURIComponent(userId)}/access`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({
        courseId,
        action,
        reason: accessActionReason.trim(),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      flash('err', data.error?.message || 'Ошибка изменения доступа.');
      return;
    }
    flash(
      'ok',
      action === 'grant'
        ? 'Доступ к курсу открыт и зафиксирован в журнале аудита.'
        : 'Доступ к курсу отозван и зафиксирован в журнале аудита.'
    );
    await loadSnapshot();
  };

  const handleToggleStudentBlock = async (
    studentUid: string,
    currentStatus: 'active' | 'blocked'
  ) => {
    const nextStatus = currentStatus === 'active' ? 'blocked' : 'active';
    const headers = await buildAdminHeaders();
    const res = await fetch(`/api/admin/students/${encodeURIComponent(studentUid)}/status`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({
        status: nextStatus,
        reason: 'Решение администратора безопасности ZEFIRELLE',
      }),
    });
    if (res.ok) {
      flash(
        'ok',
        nextStatus === 'blocked'
          ? 'Аккаунт ученика заблокирован, активные сессии отозваны.'
          : 'Аккаунт ученика разблокирован.'
      );
      await loadSnapshot();
    }
  };

  // ---------------------------------------------------------------------------
  // SECTION 7 & 8: ORDERS & PAYMENTS HANDLERS
  // ---------------------------------------------------------------------------
  const handleAdminOrderStatusAttempt = async (
    order: Order,
    nextStatus: Order['status'],
    reason: string
  ) => {
    const headers = await buildAdminHeaders();
    const res = await fetch(`/api/admin/orders/${encodeURIComponent(order.id)}/status`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({ status: nextStatus, reason }),
    });
    const data = await res.json();
    if (!res.ok) {
      flash('err', data.error?.message || 'Изменение статуса платежа отклонено защитой.');
      return;
    }
    flash('ok', `Статус заказа ${order.id} обновлён на «${nextStatus}».`);
    await loadSnapshot();
  };

  const handleExportOrdersReport = (format: 'csv' | 'json') => {
    const content =
      format === 'json'
        ? JSON.stringify(orders, null, 2)
        : [
            'order_id,user_email,course_title,amount_rub,status,is_sandbox,created_at',
            ...orders.map(
              (o) =>
                `${o.id},"${o.userEmail}","${o.courseTitleSnapshot}",${Math.round(
                  o.finalAmountKopecks / 100
                )},${o.status},${Boolean(o.isSandboxPayment)},${o.createdAt}`
            ),
          ].join('\n');

    const blob = new Blob([content], {
      type: format === 'json' ? 'application/json' : 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `zefirelle-financial-report.${format}`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // ---------------------------------------------------------------------------
  // SECTION 9, 10, 11, 12, 14 HANDLERS
  // ---------------------------------------------------------------------------
  const handleCreatePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promoForm.code.trim()) return;
    const headers = await buildAdminHeaders();
    const res = await fetch('/api/admin/promos', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({
        code: promoForm.code.trim().toUpperCase(),
        discountPercent: Number(promoForm.discountPercent || 10),
        maxUses: Number(promoForm.maxUses || 100),
        expiresAt: promoForm.expiresAt
          ? new Date(promoForm.expiresAt).toISOString()
          : null,
        applicableCourseIds: promoForm.applicableCourseId
          ? [promoForm.applicableCourseId]
          : [],
      }),
    });
    if (res.ok) {
      setPromoForm({
        code: '',
        discountPercent: '15',
        maxUses: '100',
        expiresAt: '2027-12-31',
        applicableCourseId: '',
      });
      flash('ok', 'Промокод создан и активирован.');
      await loadSnapshot();
    }
  };

  const handleTogglePromo = async (promo: PromoCode) => {
    const headers = await buildAdminHeaders();
    await fetch(`/api/admin/promos/${encodeURIComponent(promo.id)}/toggle`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({ active: !promo.active }),
    });
    await loadSnapshot();
  };

  const handleModerateReview = async (
    reviewId: string,
    status: 'published' | 'rejected' | 'deleted'
  ) => {
    const headers = await buildAdminHeaders();
    await fetch(`/api/admin/reviews/${encodeURIComponent(reviewId)}/moderate`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({ status }),
    });
    flash('ok', 'Статус отзыва обновлён.');
    await loadSnapshot();
  };

  const handleSendNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!notifForm.title.trim() || !notifForm.body.trim()) return;
    const headers = await buildAdminHeaders();
    const res = await fetch('/api/admin/notifications', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify(notifForm),
    });
    if (res.ok) {
      setNotifForm((prev) => ({ ...prev, title: '', body: '' }));
      flash('ok', 'Уведомление доставлено в личные кабинеты учеников.');
      await loadSnapshot();
    }
  };

  const handleReplySupportTicketAdmin = async (ticketId: string, closeTicket = false) => {
    const body = (supportReplyDrafts[ticketId] || '').trim();
    if (!body) return;
    const headers = await buildAdminHeaders();
    const res = await fetch(
      `/api/admin/support/tickets/${encodeURIComponent(ticketId)}/reply`,
      {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ body, closeTicket }),
      }
    );
    if (res.ok) {
      setSupportReplyDrafts((prev) => ({ ...prev, [ticketId]: '' }));
      flash('ok', 'Ответ отправлен ученику.');
      await loadSnapshot();
    }
  };

  const handleSetSupportTicketStatus = async (
    ticketId: string,
    status: 'open' | 'answered' | 'closed'
  ) => {
    const headers = await buildAdminHeaders();
    await fetch(`/api/admin/support/tickets/${encodeURIComponent(ticketId)}/status`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({ status }),
    });
    await loadSnapshot();
  };

  const handleRestoreTrashItem = async (trashId: string) => {
    const headers = await buildAdminHeaders();
    const res = await fetch(`/api/admin/trash/${encodeURIComponent(trashId)}/restore`, {
      method: 'POST',
      credentials: 'include',
      headers,
    });
    if (res.ok) {
      flash('ok', 'Объект успешно восстановлен из корзины.');
      await loadSnapshot();
    }
  };

  const handleSaveSiteSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const headers = await buildAdminHeaders();
    const res = await fetch('/api/admin/settings', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify(settingsForm),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.settings) onSettingsUpdated(data.settings);
      flash('ok', 'Настройки платформы ZEFIRELLE сохранены.');
    }
  };

  const handleChangeAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const headers = await buildAdminHeaders();
    const res = await fetch('/api/v1/auth/password/change', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({
        currentPassword: adminCurrentPassword,
        newPassword: adminNewPassword,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      flash('err', data.error?.message || 'Ошибка смены пароля администратора.');
      return;
    }
    setAdminCurrentPassword('');
    setAdminNewPassword('');
    flash('ok', 'Пароль администратора обновлён.');
  };

  // ---------------------------------------------------------------------------
  // 15 SIDEBAR MENU ITEMS
  // ---------------------------------------------------------------------------
  const sidebarMenu: Array<{
    id: AdminSectionId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: 'home', label: '1. Главная', icon: Home },
    { id: 'courses', label: '2. Курсы', icon: BookOpen, badge: courses.length },
    { id: 'modules_lessons', label: '3. Модули и уроки', icon: Layers, badge: lessons.length },
    { id: 'video_editor', label: '4. Видеоредактор', icon: Film, badge: videoMarkers.length },
    { id: 'media_library', label: '5. Медиатека', icon: FolderOpen, badge: mediaAssets.length },
    { id: 'students', label: '6. Ученики', icon: Users, badge: users.length },
    { id: 'orders', label: '7. Заказы', icon: ShoppingBag, badge: orders.length },
    { id: 'payments', label: '8. Платежи', icon: CreditCard },
    { id: 'promos', label: '9. Промокоды', icon: Tag, badge: promoCodes.length },
    { id: 'reviews', label: '10. Отзывы', icon: Star, badge: reviews.length },
    { id: 'notifications', label: '11. Уведомления', icon: Bell },
    {
      id: 'support',
      label: '12. Поддержка',
      icon: MessageSquare,
      badge: supportTickets.filter((t) => t.status === 'open').length || undefined,
    },
    { id: 'analytics', label: '13. Аналитика', icon: BarChart3 },
    {
      id: 'settings',
      label: '14. Настройки',
      icon: Settings,
      badge: trashItems.length || undefined,
    },
    { id: 'security', label: '15. Безопасность', icon: Shield },
  ];

  const paidOrders = useMemo(() => orders.filter((o) => o.status === 'paid'), [orders]);
  const totalRevenueKopecks = useMemo(
    () => paidOrders.reduce((acc, o) => acc + o.finalAmountKopecks, 0),
    [paidOrders]
  );

  return (
    <div className="min-h-screen bg-[#FCF6EF] text-[#34201D] flex flex-col lg:flex-row">
      {/* 15-Section Protected Admin Sidebar */}
      <aside className="w-full lg:w-72 bg-[#351A19] text-[#F9EFE5] flex flex-col justify-between shrink-0 border-b lg:border-b-0 lg:border-r border-[#C6A16B]/20">
        <div>
          <div className="px-6 py-5 border-b border-[#C6A16B]/20">
            <button type="button" onClick={onBackToSite} className="cursor-pointer">
              <BrandLogo variant="on-dark" customLogoUrl={settings.customLogoUrl} />
            </button>
          </div>

          <div className="px-6 py-3.5 border-b border-[#C6A16B]/15 space-y-0.5">
            <p className="text-[11px] uppercase tracking-[0.16em] text-[#E2C18A]">
              Админ-панель · {RBAC_PERMISSION_MATRIX[role].labelRu}
            </p>
            <p className="text-xs text-[#F9EFE5]/70 truncate">{firebaseUser?.email}</p>
          </div>

          <nav className="p-2.5 space-y-0.5 text-xs sm:text-sm max-h-[68vh] overflow-y-auto">
            {sidebarMenu.map((item) => {
              const Icon = item.icon;
              const isCurrent = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-sm transition-colors cursor-pointer ${
                    isCurrent
                      ? 'bg-[#541426] text-[#F9EFE5] font-medium'
                      : 'text-[#F9EFE5]/78 hover:bg-[#541426]/40'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4 text-[#C6A16B] shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="text-[11px] font-semibold text-[#E2C18A] tabular-nums">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-[#C6A16B]/20 space-y-2">
          <button
            type="button"
            onClick={onOpenCabinet}
            className="w-full py-2 px-3 border border-[#C6A16B]/45 text-xs text-[#E2C18A] hover:bg-[#541426] rounded-sm cursor-pointer"
          >
            Кабинет ученика
          </button>
          <button
            type="button"
            onClick={onBackToSite}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-[#F9EFE5]/75 hover:text-[#E2C18A] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>На публичный сайт</span>
          </button>
          <button
            type="button"
            onClick={async () => {
              await logout();
              onBackToSite();
            }}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-[#E7B8B4] hover:text-[#F9EFE5] cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Выйти</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 p-5 sm:p-8 lg:p-10 max-w-7xl w-full mx-auto space-y-6">
        {feedback && (
          <div
            className={`px-4 py-3 text-sm rounded-sm border ${
              feedback.type === 'ok'
                ? 'bg-[#476A4F]/10 border-[#476A4F]/30 text-[#2E4B35]'
                : 'bg-[#8E2534]/10 border-[#8E2534]/30 text-[#8E2534]'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Confirmation Modal for Dangerous Actions */}
        {pendingDangerAction && (
          <div className="bg-[#351A19] text-[#F9EFE5] border border-[#C6A16B]/60 p-5 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-md">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.16em] text-[#E2C18A]">
                <AlertTriangle className="w-4 h-4" />
                <span>Подтверждение критического действия администратора</span>
              </div>
              <h3 className="font-editorial text-2xl">{pendingDangerAction.title}</h3>
              <p className="text-xs text-[#F9EFE5]/80 leading-relaxed">
                {pendingDangerAction.description}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  const act = pendingDangerAction;
                  setPendingDangerAction(null);
                  await act.onConfirm();
                }}
                className="px-4 py-2 bg-[#8E2534] text-[#F9EFE5] text-xs font-medium rounded-sm cursor-pointer"
              >
                {pendingDangerAction.confirmLabel}
              </button>
              <button
                type="button"
                onClick={() => setPendingDangerAction(null)}
                className="px-4 py-2 border border-[#C6A16B]/40 text-xs rounded-sm cursor-pointer"
              >
                Отмена
              </button>
            </div>
          </div>
        )}

        {/* =====================================================================
            1. ГЛАВНАЯ (DASHBOARD OVERVIEW)
        ===================================================================== */}
        {activeTab === 'home' && (
          <div className="space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#49302A]/12">
              <div>
                <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">
                  Академия ZEFIRELLE · CMS & LMS
                </p>
                <h1 className="font-editorial text-3xl sm:text-4xl text-[#34201D] mt-1">
                  Главная панель управления платформой
                </h1>
              </div>
              <button
                type="button"
                onClick={() => void loadSnapshot()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-[#49302A]/20 hover:bg-[#F7EDE3] rounded-sm cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Обновить данные</span>
              </button>
            </div>

            {/* Real Database KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm space-y-1">
                <p className="text-xs text-[#78645A]">Зарегистрировано учеников</p>
                <p className="font-editorial text-3xl text-[#34201D] tabular-nums">
                  {users.length}
                </p>
                <p className="text-[11px] text-[#476A4F]">
                  Активных зачислений: {enrollments.filter((e) => e.status === 'active').length}
                </p>
              </div>
              <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm space-y-1">
                <p className="text-xs text-[#78645A]">Продано курсов (оплачено)</p>
                <p className="font-editorial text-3xl text-[#34201D] tabular-nums">
                  {paidOrders.length}
                </p>
                <p className="text-[11px] text-[#78645A]">Всего заказов: {orders.length}</p>
              </div>
              <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm space-y-1">
                <p className="text-xs text-[#78645A]">Общая выручка (БД)</p>
                <p className="font-editorial text-3xl text-[#34201D] tabular-nums">
                  {formatRubles(totalRevenueKopecks)}
                </p>
                <p className="text-[11px] text-[#78645A]">Подтверждено транзакциями</p>
              </div>
              <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm space-y-1">
                <p className="text-xs text-[#78645A]">Курсов / Уроков / Видеометок</p>
                <p className="font-editorial text-3xl text-[#34201D] tabular-nums">
                  {courses.length} / {lessons.length} / {videoMarkers.length}
                </p>
                <p className="text-[11px] text-[#78645A]">Файлов в медиатеке: {mediaAssets.length}</p>
              </div>
            </div>

            {/* Quick Navigation Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { id: 'courses' as AdminSectionId, title: 'Управление курсами', sub: 'Инфоблоки и цены' },
                { id: 'modules_lessons' as AdminSectionId, title: 'Модули и уроки', sub: 'Drag & Drop порядок' },
                { id: 'video_editor' as AdminSectionId, title: 'Видеоредактор', sub: 'Тайм-коды и подсказки' },
                { id: 'media_library' as AdminSectionId, title: 'Общая медиатека', sub: 'Видео, PDF, обложки' },
              ].map((q) => (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setActiveTab(q.id)}
                  className="p-4 bg-[#FFF9F2] border border-[#49302A]/14 hover:border-[#541426] rounded-sm text-left transition-colors cursor-pointer"
                >
                  <p className="text-xs font-semibold text-[#541426]">{q.title}</p>
                  <p className="text-[11px] text-[#78645A] mt-0.5">{q.sub}</p>
                </button>
              ))}
            </div>

            {/* Latest Purchases, Latest Registrations & Latest Audit Actions */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm space-y-3">
                <h2 className="font-editorial text-xl text-[#34201D]">Последние покупки</h2>
                <div className="space-y-2.5">
                  {orders.slice(0, 4).map((o) => (
                    <div
                      key={o.id}
                      className="p-3 bg-[#FCF6EF] border border-[#49302A]/10 rounded-sm text-xs space-y-0.5"
                    >
                      <div className="flex justify-between font-medium">
                        <span className="truncate">{o.userEmail}</span>
                        <span className="tabular-nums text-[#541426]">
                          {formatRubles(o.finalAmountKopecks)}
                        </span>
                      </div>
                      <p className="text-[#78645A] truncate">{o.courseTitleSnapshot}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm space-y-3">
                <h2 className="font-editorial text-xl text-[#34201D]">Новые регистрации</h2>
                <div className="space-y-2.5">
                  {users.slice(0, 4).map((u) => (
                    <div
                      key={u.uid}
                      className="p-3 bg-[#FCF6EF] border border-[#49302A]/10 rounded-sm text-xs space-y-0.5"
                    >
                      <div className="flex justify-between font-medium">
                        <span>{u.displayName}</span>
                        <span className="text-[10px] uppercase text-[#A98A60]">{u.role}</span>
                      </div>
                      <p className="text-[#78645A] truncate">{u.email || u.phone}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm space-y-3">
                <h2 className="font-editorial text-xl text-[#34201D]">Последние действия (Аудит)</h2>
                <div className="space-y-2.5">
                  {auditLogs.slice(0, 4).map((log) => (
                    <div
                      key={log.id}
                      className="p-3 bg-[#FCF6EF] border border-[#49302A]/10 rounded-sm text-xs space-y-0.5"
                    >
                      <div className="font-semibold text-[#541426]">{log.action}</div>
                      <p className="text-[#78645A] line-clamp-2">{log.details}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* =====================================================================
            2. КУРСЫ (COURSE CRUD + COURSE INFORMATION BLOCKS BUILDER)
        ===================================================================== */}
        {activeTab === 'courses' && (
          <div className="space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#49302A]/12">
              <div>
                <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">
                  Управление каталогом программ
                </p>
                <h1 className="font-editorial text-3xl text-[#34201D] mt-1">
                  Курсы и информационные блоки страницы курса
                </h1>
              </div>
              <button
                type="button"
                onClick={() => selectCourseForEdit(null)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm hover:bg-[#76263B] cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Создать новый курс</span>
              </button>
            </div>

            {/* Courses Table */}
            <div className="bg-[#FFF9F2] border border-[#49302A]/14 rounded-sm overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#F7EDE3] text-xs uppercase text-[#78645A] border-b border-[#49302A]/12">
                  <tr>
                    <th className="px-4 py-3 font-medium">№</th>
                    <th className="px-4 py-3 font-medium">Название и slug</th>
                    <th className="px-4 py-3 font-medium">Стоимость</th>
                    <th className="px-4 py-3 font-medium">Уроков / Блоков</th>
                    <th className="px-4 py-3 font-medium">Статус</th>
                    <th className="px-4 py-3 font-medium text-right">Действия</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#49302A]/10">
                  {courses.map((c) => (
                    <tr key={c.id}>
                      <td className="px-4 py-3.5 text-xs tabular-nums">{c.position}</td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-[#34201D]">{c.title}</p>
                        <p className="text-xs text-[#78645A]">/{c.slug}</p>
                      </td>
                      <td className="px-4 py-3.5 tabular-nums font-medium">
                        {c.priceKopecks === 0 ? 'Бесплатно' : formatRubles(c.priceKopecks)}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#78645A] tabular-nums">
                        {c.lessonsCount} ур. · {(c.infoBlocks || []).length} инфоблоков
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        <span
                          className={`font-semibold ${
                            c.status === 'published' ? 'text-[#476A4F]' : 'text-[#A36A2A]'
                          }`}
                        >
                          {c.status === 'published'
                            ? 'Опубликован'
                            : c.status === 'draft'
                              ? 'Черновик'
                              : 'Скрыт'}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right space-x-2.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => selectCourseForEdit(c)}
                          className="text-xs text-[#541426] hover:underline cursor-pointer"
                        >
                          Редактировать
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCourseIdForCurriculum(c.id);
                            setActiveTab('modules_lessons');
                          }}
                          className="text-xs text-[#34201D] hover:underline cursor-pointer"
                        >
                          Уроки
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDuplicateCourse(c.id)}
                          className="text-xs text-[#78645A] hover:underline cursor-pointer"
                        >
                          Дублировать
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCourse(c)}
                          className="text-xs text-[#8E2534] hover:underline cursor-pointer"
                        >
                          Удалить
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Course Editor & Info Blocks Builder */}
            <form
              onSubmit={handleSaveCourse}
              className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 sm:p-7 rounded-sm space-y-6"
            >
              <div className="flex items-center justify-between border-b border-[#49302A]/10 pb-4">
                <h2 className="font-editorial text-2xl text-[#34201D]">
                  {editingCourseId
                    ? `Редактирование курса: ${courseForm.title}`
                    : 'Создание нового курса'}
                </h2>
                {editingCourseId && (
                  <span className="text-xs text-[#78645A] font-mono">ID: {editingCourseId}</span>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs text-[#78645A] mb-1">Название курса</label>
                  <input
                    required
                    value={courseForm.title}
                    onChange={(e) => setCourseForm({ ...courseForm, title: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#78645A] mb-1">URL Slug (латиница)</label>
                  <input
                    required
                    value={courseForm.slug}
                    onChange={(e) => setCourseForm({ ...courseForm, slug: e.target.value })}
                    placeholder="zefirnaya-floristika"
                    className="w-full px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs text-[#78645A] mb-1">Стоимость (₽)</label>
                  <input
                    type="number"
                    min="0"
                    disabled={courseForm.isFree}
                    value={courseForm.isFree ? '0' : courseForm.priceRubles}
                    onChange={(e) => setCourseForm({ ...courseForm, priceRubles: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#78645A] mb-1">Старая цена до скидки (₽)</label>
                  <input
                    type="number"
                    min="0"
                    value={courseForm.oldPriceRubles}
                    onChange={(e) =>
                      setCourseForm({ ...courseForm, oldPriceRubles: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#78645A] mb-1">Статус публикации</label>
                  <select
                    value={courseForm.status}
                    onChange={(e) =>
                      setCourseForm({ ...courseForm, status: e.target.value as CourseStatus })
                    }
                    className="w-full px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  >
                    <option value="draft">Черновик (не виден на сайте)</option>
                    <option value="published">Опубликован</option>
                    <option value="archived">Снят с публикации</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[#78645A] mb-1">Уровень сложности</label>
                  <select
                    value={courseForm.level}
                    onChange={(e) =>
                      setCourseForm({ ...courseForm, level: e.target.value as CourseLevel })
                    }
                    className="w-full px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  >
                    <option value="beginner">С нуля</option>
                    <option value="intermediate">Продвинутый</option>
                    <option value="master">Мастер ателье</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs text-[#78645A] mb-1">Длительность (подпись)</label>
                  <input
                    value={courseForm.durationLabel}
                    onChange={(e) =>
                      setCourseForm({ ...courseForm, durationLabel: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#78645A] mb-1">
                    Срок доступа (дней, 0 = бессрочно)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={courseForm.accessDurationDays}
                    onChange={(e) =>
                      setCourseForm({ ...courseForm, accessDurationDays: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#78645A] mb-1">Порядок отображения</label>
                  <input
                    type="number"
                    min="1"
                    value={courseForm.position}
                    onChange={(e) => setCourseForm({ ...courseForm, position: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm tabular-nums"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-6 text-xs text-[#34201D]">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={courseForm.isFree}
                    onChange={(e) => setCourseForm({ ...courseForm, isFree: e.target.checked })}
                    className="accent-[#541426]"
                  />
                  <span>Бесплатный курс (открытая запись)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={courseForm.sequentialProgression}
                    onChange={(e) =>
                      setCourseForm({ ...courseForm, sequentialProgression: e.target.checked })
                    }
                    className="accent-[#541426]"
                  />
                  <span>Последовательное открытие уроков (следующий после завершения предыдущего)</span>
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-[#78645A] mb-1">Краткое описание</label>
                  <input
                    required
                    value={courseForm.subtitle}
                    onChange={(e) => setCourseForm({ ...courseForm, subtitle: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#78645A] mb-1">URL обложки курса</label>
                  <input
                    value={courseForm.coverImage}
                    onChange={(e) => setCourseForm({ ...courseForm, coverImage: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-[#78645A] mb-1">Полное описание курса</label>
                <textarea
                  rows={3}
                  required
                  value={courseForm.description}
                  onChange={(e) => setCourseForm({ ...courseForm, description: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-[#78645A] mb-1">
                    Чему научится ученик (по одному результату на строку)
                  </label>
                  <textarea
                    rows={3}
                    value={courseForm.outcomesText}
                    onChange={(e) =>
                      setCourseForm({ ...courseForm, outcomesText: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#78645A] mb-1">
                    Галерея фотографий (URL по одному на строку)
                  </label>
                  <textarea
                    rows={3}
                    value={courseForm.galleryText}
                    onChange={(e) => setCourseForm({ ...courseForm, galleryText: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                </div>
              </div>

              {/* COURSE INFORMATION BLOCKS BUILDER */}
              <div className="pt-4 border-t border-[#49302A]/12 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-xs uppercase tracking-[0.16em] text-[#A98A60]">
                      Конструктор страницы курса
                    </p>
                    <h3 className="font-editorial text-2xl text-[#34201D]">
                      Информационные блоки курса ({courseInfoBlocks.length})
                    </h3>
                  </div>
                </div>

                {courseInfoBlocks.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {courseInfoBlocks.map((blk, idx) => (
                      <div
                        key={blk.id}
                        className="p-4 bg-[#FCF6EF] border border-[#49302A]/14 rounded-sm space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] uppercase tracking-wider text-[#541426] font-semibold">
                            #{idx + 1} · {INFO_BLOCK_LABELS[blk.type || blk.blockType || 'custom'] || blk.type || blk.blockType}
                          </span>
                          <div className="flex items-center gap-2">
                            <label className="text-[11px] flex items-center gap-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={blk.isVisible}
                                onChange={(e) => {
                                  const next = [...courseInfoBlocks];
                                  next[idx] = { ...blk, isVisible: e.target.checked };
                                  setCourseInfoBlocks(next);
                                }}
                                className="accent-[#541426]"
                              />
                              <span>Виден</span>
                            </label>
                            <button
                              type="button"
                              onClick={() =>
                                setCourseInfoBlocks((prev) => prev.filter((x) => x.id !== blk.id))
                              }
                              className="text-xs text-[#8E2534] hover:underline cursor-pointer"
                            >
                              Удалить
                            </button>
                          </div>
                        </div>
                        <input
                          value={blk.title}
                          onChange={(e) => {
                            const next = [...courseInfoBlocks];
                            next[idx] = { ...blk, title: e.target.value };
                            setCourseInfoBlocks(next);
                          }}
                          className="w-full px-2.5 py-1.5 text-xs font-semibold bg-[#FFF9F2] border border-[#49302A]/15 rounded-sm"
                        />
                        <textarea
                          rows={2}
                          value={blk.content}
                          onChange={(e) => {
                            const next = [...courseInfoBlocks];
                            next[idx] = { ...blk, content: e.target.value };
                            setCourseInfoBlocks(next);
                          }}
                          className="w-full px-2.5 py-1.5 text-xs bg-[#FFF9F2] border border-[#49302A]/15 rounded-sm"
                        />
                      </div>
                    ))}
                  </div>
                )}

                {/* Add new Course Information Block */}
                <div className="p-4 bg-[#F7EDE3] border border-[#49302A]/12 rounded-sm space-y-3">
                  <p className="text-xs font-semibold text-[#34201D]">
                    Добавить информационный блок на страницу курса
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <select
                      value={newBlockForm.type}
                      onChange={(e) => {
                        const t = e.target.value as CourseInfoBlockType;
                        setNewBlockForm({
                          ...newBlockForm,
                          type: t,
                          title: INFO_BLOCK_LABELS[t],
                        });
                      }}
                      className="px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                    >
                      {Object.entries(INFO_BLOCK_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                    <input
                      value={newBlockForm.title}
                      onChange={(e) =>
                        setNewBlockForm({ ...newBlockForm, title: e.target.value })
                      }
                      placeholder="Заголовок блока"
                      className="px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <textarea
                      rows={2}
                      value={newBlockForm.content}
                      onChange={(e) =>
                        setNewBlockForm({ ...newBlockForm, content: e.target.value })
                      }
                      placeholder="Основной текст блока..."
                      className="px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                    />
                    <textarea
                      rows={2}
                      value={newBlockForm.bulletsText}
                      onChange={(e) =>
                        setNewBlockForm({ ...newBlockForm, bulletsText: e.target.value })
                      }
                      placeholder="Пункты списка (по одному на строку)"
                      className="px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleAddInfoBlockToDraft}
                    className="px-3.5 py-2 bg-[#351A19] text-[#F9EFE5] text-xs rounded-sm hover:bg-[#541426] cursor-pointer"
                  >
                    + Добавить блок к курсу
                  </button>
                </div>
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  className="px-6 py-3 bg-[#541426] text-[#F9EFE5] text-xs font-semibold uppercase tracking-wider rounded-sm hover:bg-[#76263B] cursor-pointer"
                >
                  {editingCourseId ? 'Сохранить изменения курса' : 'Создать курс в каталоге'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* =====================================================================
            3. МОДУЛИ И УРОКИ (DRAG & DROP CURRICULUM BUILDER)
        ===================================================================== */}
        {activeTab === 'modules_lessons' && (
          <div className="space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#49302A]/12">
              <div>
                <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">
                  Структура обучения · Drag & Drop
                </p>
                <h1 className="font-editorial text-3xl text-[#34201D] mt-1">
                  Модули и уроки программы
                </h1>
              </div>

              <select
                value={selectedCourseIdForCurriculum}
                onChange={(e) => setSelectedCourseIdForCurriculum(e.target.value)}
                className="px-3.5 py-2 text-xs font-medium bg-[#FFF9F2] border border-[#49302A]/25 rounded-sm"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    Курс: {c.title}
                  </option>
                ))}
              </select>
            </div>

            {/* Two-column creation forms: Module + Lesson */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={handleSaveModule}
                className="lg:col-span-4 bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm space-y-3"
              >
                <h2 className="font-editorial text-xl text-[#34201D]">
                  {moduleForm.id ? 'Редактировать модуль' : 'Новый модуль курса'}
                </h2>
                <input
                  required
                  value={moduleForm.title}
                  onChange={(e) => setModuleForm({ ...moduleForm, title: e.target.value })}
                  placeholder="Название модуля (например: I. Химия агара)"
                  className="w-full px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                />
                <textarea
                  rows={2}
                  value={moduleForm.description}
                  onChange={(e) => setModuleForm({ ...moduleForm, description: e.target.value })}
                  placeholder="Краткое описание модуля..."
                  className="w-full px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    className="px-4 py-2 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm cursor-pointer"
                  >
                    {moduleForm.id ? 'Обновить модуль' : 'Добавить модуль'}
                  </button>
                  {moduleForm.id && (
                    <button
                      type="button"
                      onClick={() => setModuleForm({ id: '', title: '', description: '' })}
                      className="px-3 py-2 border border-[#49302A]/20 text-xs rounded-sm cursor-pointer"
                    >
                      Отмена
                    </button>
                  )}
                </div>
              </form>

              <form
                onSubmit={handleSaveLesson}
                className="lg:col-span-8 bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm space-y-3"
              >
                <h2 className="font-editorial text-xl text-[#34201D]">
                  {lessonForm.id ? 'Редактировать урок' : 'Добавить урок в модуль'}
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <select
                    value={lessonForm.moduleId || curriculumModules[0]?.id || ''}
                    onChange={(e) => setLessonForm({ ...lessonForm, moduleId: e.target.value })}
                    className="px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  >
                    {curriculumModules.map((m) => (
                      <option key={m.id} value={m.id}>
                        Модуль: {m.title}
                      </option>
                    ))}
                  </select>
                  <input
                    required
                    value={lessonForm.title}
                    onChange={(e) => setLessonForm({ ...lessonForm, title: e.target.value })}
                    placeholder="Название урока"
                    className="px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={lessonForm.contentType}
                      onChange={(e) =>
                        setLessonForm({
                          ...lessonForm,
                          contentType: e.target.value as LessonContentType,
                        })
                      }
                      className="px-2.5 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                    >
                      <option value="video">Видеоурок</option>
                      <option value="text">Текст + рецепт</option>
                      <option value="pdf">PDF-техкарта</option>
                      <option value="gallery">Галерея</option>
                      <option value="mixed">Комбинированный</option>
                    </select>
                    <input
                      type="number"
                      min="1"
                      value={lessonForm.durationMinutes}
                      onChange={(e) =>
                        setLessonForm({ ...lessonForm, durationMinutes: e.target.value })
                      }
                      placeholder="Мин"
                      className="px-2.5 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm tabular-nums"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    value={lessonForm.summary}
                    onChange={(e) => setLessonForm({ ...lessonForm, summary: e.target.value })}
                    placeholder="Краткое описание урока"
                    className="px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                  <select
                    value={lessonForm.videoUrl}
                    onChange={(e) => setLessonForm({ ...lessonForm, videoUrl: e.target.value })}
                    className="px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  >
                    <option value="/assets/masterclass/stage-01.mp4">
                      Видео Этап 01 — Насадка лепесток розы №123
                    </option>
                    <option value="/assets/masterclass/stage-02.mp4">
                      Видео Этап 02 — Отсадка пиона и ранункулюса
                    </option>
                    <option value="/assets/masterclass/stage-03.mp4">
                      Видео Этап 03 — Тонирование лепестков
                    </option>
                    <option value="/assets/masterclass/stage-04.mp4">
                      Видео Этап 04 — Стабилизация и созревание
                    </option>
                    <option value="/assets/masterclass/stage-05.mp4">
                      Видео Этап 05 — Сборка букета в коробку
                    </option>
                  </select>
                </div>

                <textarea
                  rows={2}
                  value={lessonForm.recipeNotes}
                  onChange={(e) => setLessonForm({ ...lessonForm, recipeNotes: e.target.value })}
                  placeholder="Технологическая карта и рецептурные пропорции (доступны только ученикам курса)..."
                  className="w-full px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                />

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap gap-4 text-xs">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={lessonForm.isFreePreview}
                        onChange={(e) =>
                          setLessonForm({ ...lessonForm, isFreePreview: e.target.checked })
                        }
                        className="accent-[#541426]"
                      />
                      <span>Бесплатный пробный урок</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={lessonForm.lockUntilPreviousCompleted}
                        onChange={(e) =>
                          setLessonForm({
                            ...lessonForm,
                            lockUntilPreviousCompleted: e.target.checked,
                          })
                        }
                        className="accent-[#541426]"
                      />
                      <span>Открывать после завершения предыдущего</span>
                    </label>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      className="px-4 py-2 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm cursor-pointer"
                    >
                      {lessonForm.id ? 'Сохранить урок' : 'Добавить урок'}
                    </button>
                    {lessonForm.id && (
                      <button
                        type="button"
                        onClick={() =>
                          setLessonForm((prev) => ({
                            ...prev,
                            id: '',
                            title: '',
                            summary: '',
                            recipeNotes: '',
                          }))
                        }
                        className="px-3 py-2 border border-[#49302A]/20 text-xs rounded-sm cursor-pointer"
                      >
                        Отмена
                      </button>
                    )}
                  </div>
                </div>
              </form>
            </div>

            {/* Drag & Drop Modules & Lessons List */}
            <div className="space-y-4">
              <p className="text-xs text-[#78645A]">
                Перетаскивайте модули и уроки мышью (Drag & Drop) или используйте кнопки ↑ / ↓.
                Порядок автоматически сохраняется на сервере и применяется в кабинете ученика.
              </p>

              {curriculumModules.map((mod) => {
                const modLessons = curriculumLessons.filter((l) => l.moduleId === mod.id);
                return (
                  <div
                    key={mod.id}
                    draggable
                    onDragStart={() => setDraggedModuleId(mod.id)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => void handleModuleDropOnTarget(mod)}
                    className="bg-[#FFF9F2] border border-[#49302A]/14 rounded-sm p-5 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#49302A]/10">
                      <div className="flex items-center gap-2.5">
                        <GripVertical className="w-4 h-4 text-[#A18B7C] cursor-grab" />
                        <div>
                          <span className="text-[11px] uppercase tracking-wider text-[#A98A60]">
                            Модуль #{mod.position}
                          </span>
                          <h3 className="font-editorial text-2xl text-[#34201D]">{mod.title}</h3>
                        </div>
                      </div>
                      <div className="flex items-center gap-3 text-xs">
                        <button
                          type="button"
                          onClick={() =>
                            setModuleForm({
                              id: mod.id,
                              title: mod.title,
                              description: mod.description,
                            })
                          }
                          className="text-[#541426] hover:underline cursor-pointer"
                        >
                          Изменить
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteModule(mod)}
                          className="text-[#8E2534] hover:underline cursor-pointer"
                        >
                          Удалить
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2">
                      {modLessons.map((lesson) => {
                        const content = lessonContents[lesson.id];
                        return (
                          <div
                            key={lesson.id}
                            draggable
                            onDragStart={(e) => {
                              e.stopPropagation();
                              setDraggedLessonId(lesson.id);
                            }}
                            onDragOver={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                            }}
                            onDrop={(e) => {
                              e.stopPropagation();
                              void handleLessonDropOnTarget(lesson);
                            }}
                            className="p-3.5 bg-[#FCF6EF] border border-[#49302A]/12 hover:border-[#C6A16B] rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="flex items-start gap-2.5">
                              <GripVertical className="w-4 h-4 text-[#A18B7C] mt-0.5 cursor-grab shrink-0" />
                              <div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-xs font-semibold text-[#34201D]">
                                    {lesson.position}. {lesson.title}
                                  </span>
                                  <span className="text-[10px] px-2 py-0.5 bg-[#541426]/10 text-[#541426] rounded-sm">
                                    {lesson.contentType || 'video'} · {lesson.durationMinutes} мин
                                  </span>
                                  {lesson.isFreePreview && (
                                    <span className="text-[10px] px-2 py-0.5 bg-[#476A4F]/15 text-[#476A4F] font-semibold rounded-sm">
                                      Пробный урок
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs text-[#78645A] mt-0.5">{lesson.summary}</p>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                              <button
                                type="button"
                                onClick={() => void handleMoveLessonStep(lesson, -1)}
                                className="p-1.5 border border-[#49302A]/20 rounded-sm hover:bg-[#F7EDE3] cursor-pointer"
                                title="Выше"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleMoveLessonStep(lesson, 1)}
                                className="p-1.5 border border-[#49302A]/20 rounded-sm hover:bg-[#F7EDE3] cursor-pointer"
                                title="Ниже"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setVideoEditorCourseId(lesson.courseId);
                                  setVideoEditorLessonId(lesson.id);
                                  setActiveTab('video_editor');
                                }}
                                className="px-2.5 py-1 bg-[#351A19] text-[#E2C18A] text-xs rounded-sm cursor-pointer"
                              >
                                Видеоредактор
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setLessonForm({
                                    id: lesson.id,
                                    moduleId: lesson.moduleId,
                                    title: lesson.title,
                                    summary: lesson.summary,
                                    contentType: lesson.contentType || 'video',
                                    durationMinutes: String(lesson.durationMinutes),
                                    isFreePreview: lesson.isFreePreview,
                                    lockUntilPreviousCompleted:
                                      lesson.lockUntilPreviousCompleted ?? true,
                                    videoUrl:
                                      content?.videoUrl || '/assets/masterclass/stage-01.mp4',
                                    recipeNotes: content?.recipeNotes || '',
                                    homeworkPrompt: content?.homeworkPrompt || '',
                                  })
                                }
                                className="text-xs text-[#541426] hover:underline cursor-pointer"
                              >
                                Изменить
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteLesson(lesson)}
                                className="text-xs text-[#8E2534] hover:underline cursor-pointer"
                              >
                                Удалить
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* =====================================================================
            4. ВИДЕОРЕДАКТОР (INTERACTIVE VIDEO EDITOR & TIMECODE MARKERS)
        ===================================================================== */}
        {activeTab === 'video_editor' && (
          <div className="space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#49302A]/12">
              <div>
                <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">
                  Интерактивный видеоредактор ZEFIRELLE
                </p>
                <h1 className="font-editorial text-3xl text-[#34201D] mt-1">
                  Тайм-коды, главы, всплывающие подсказки и материалы к моментам видео
                </h1>
              </div>

              <div className="flex flex-wrap gap-2">
                <select
                  value={videoEditorCourseId}
                  onChange={(e) => {
                    const nextCid = e.target.value;
                    setVideoEditorCourseId(nextCid);
                    const firstLes = lessons.find((l) => l.courseId === nextCid);
                    if (firstLes) setVideoEditorLessonId(firstLes.id);
                  }}
                  className="px-3 py-2 text-xs bg-[#FFF9F2] border border-[#49302A]/25 rounded-sm"
                >
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      Курс: {c.title}
                    </option>
                  ))}
                </select>

                <select
                  value={videoEditorLessonId}
                  onChange={(e) => setVideoEditorLessonId(e.target.value)}
                  className="px-3 py-2 text-xs bg-[#FFF9F2] border border-[#49302A]/25 rounded-sm"
                >
                  {videoEditorLessons.map((l) => (
                    <option key={l.id} value={l.id}>
                      Урок {l.position}: {l.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {/* Left Column: Live Video Preview & Video Replacement */}
              <div className="lg:col-span-7 space-y-5">
                <div className="bg-[#221110] border border-[#C6A16B]/35 rounded-sm overflow-hidden">
                  <div className="aspect-video bg-[#170B0A] relative">
                    <video
                      ref={adminVideoRef}
                      key={`${videoEditorLessonId}_${videoUrlInput}`}
                      src={videoUrlInput}
                      controls
                      playsInline
                      onTimeUpdate={(e) => setAdminVideoCurrentSec(e.currentTarget.currentTime)}
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="p-4 bg-[#351A19] text-[#F9EFE5] flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs tabular-nums">
                      Текущий тайм-код плеера:{' '}
                      <strong className="text-[#E2C18A]">
                        {formatTimecode(adminVideoCurrentSec)} (
                        {Math.round(adminVideoCurrentSec)} сек)
                      </strong>
                    </div>
                    <button
                      type="button"
                      onClick={handleCapturePlayerTimecode}
                      className="px-3.5 py-1.5 bg-[#E2C18A] text-[#351A19] text-xs font-semibold rounded-sm hover:bg-[#C6A16B] cursor-pointer"
                    >
                      Захватить текущий тайм-код в форму метки
                    </button>
                  </div>
                </div>

                {/* Local Video Provider: Upload from Computer, Progress, Search, Inspect & Attach */}
                <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] uppercase tracking-wider text-[#A98A60] font-semibold">
                        Local Video Provider (storage/videos/ · исключено из Git)
                      </p>
                      <h3 className="font-editorial text-xl text-[#34201D]">
                        Локальное видеохранилище и загрузка видео с компьютера
                      </h3>
                    </div>
                    <span className="text-xs px-2.5 py-1 bg-[#476A4F]/15 text-[#476A4F] font-semibold rounded-sm">
                      Видео в хранилище: {localVideos.length}
                    </span>
                  </div>

                  {/* Computer File Picker + Live Progress Bar */}
                  <div className="p-4 bg-[#FCF6EF] border border-[#C6A16B]/40 rounded-sm space-y-3">
                    <p className="text-xs font-semibold text-[#34201D]">
                      Загрузить новое видео с компьютера (MP4, WebM, MOV · проверка magic bytes)
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        value={localVideoUploadTitle}
                        onChange={(e) => setLocalVideoUploadTitle(e.target.value)}
                        placeholder="Название видеоурока (необязательно)"
                        className="px-3 py-2 text-xs bg-[#FFF9F2] border border-[#49302A]/20 rounded-sm"
                      />
                      <label className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm hover:bg-[#76263B] cursor-pointer">
                        <Film className="w-3.5 h-3.5" />
                        <span>Выбрать видео на компьютере и загрузить</span>
                        <input
                          type="file"
                          accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) {
                              void handleLocalComputerVideoUpload(f, videoEditorLessonId);
                              e.target.value = '';
                            }
                          }}
                        />
                      </label>
                    </div>

                    {localVideoUploadProgress !== null && (
                      <div className="space-y-1">
                        <div className="flex justify-between text-xs text-[#541426] font-semibold tabular-nums">
                          <span>Загрузка и проверка бинарной сигнатуры файла...</span>
                          <span>{localVideoUploadProgress}%</span>
                        </div>
                        <div className="h-2 bg-[#E9DDD0] rounded-sm overflow-hidden">
                          <div
                            className="h-full bg-[#541426] transition-all duration-150"
                            style={{ width: `${localVideoUploadProgress}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Search & Filter Local Videos */}
                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1">
                      <Search className="w-3.5 h-3.5 text-[#78645A] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        value={localVideoSearch}
                        onChange={(e) => setLocalVideoSearch(e.target.value)}
                        placeholder="Поиск видео по названию, имени файла или ID..."
                        className="w-full pl-8 pr-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                      />
                    </div>
                    <input
                      value={videoUrlInput}
                      onChange={(e) => setVideoUrlInput(e.target.value)}
                      placeholder="URL или поток /api/v1/video/stream/..."
                      className="flex-1 px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                    />
                    <button
                      type="button"
                      onClick={() => void handleUpdateLessonVideoSource(videoUrlInput)}
                      className="px-4 py-2 bg-[#351A19] text-[#E2C18A] text-xs font-medium rounded-sm cursor-pointer"
                    >
                      Применить URL
                    </button>
                  </div>

                  {/* Local Videos Catalog List */}
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {localVideos
                      .filter((v) => {
                        const q = localVideoSearch.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          v.title.toLowerCase().includes(q) ||
                          v.originalFileName.toLowerCase().includes(q) ||
                          v.videoId.toLowerCase().includes(q)
                        );
                      })
                      .map((vid) => (
                        <div
                          key={vid.videoId}
                          className="p-3 bg-[#FCF6EF] border border-[#49302A]/14 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
                        >
                          <div className="space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-[#34201D]">{vid.title}</span>
                              <span className="px-1.5 py-0.5 bg-[#541426]/10 text-[#541426] font-mono text-[10px] rounded-sm uppercase">
                                {vid.detectedFormat} · {(vid.sizeBytes / (1024 * 1024)).toFixed(2)} МБ
                              </span>
                              <span className="text-[10px] text-[#476A4F] font-semibold">
                                {vid.processingStatus === 'ready' ? 'Готово к стримингу' : vid.processingStatus}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#78645A] font-mono">
                              ID: {vid.videoId} · Ключ: {vid.storageKey}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setVideoUrlInput(
                                  `/api/v1/video/stream/${encodeURIComponent(vid.videoId)}?courseId=${encodeURIComponent(
                                    videoEditorCourseId
                                  )}&lessonId=${encodeURIComponent(videoEditorLessonId)}`
                                )
                              }
                              className="px-2.5 py-1 border border-[#49302A]/25 rounded-sm hover:bg-[#F7EDE3] cursor-pointer"
                            >
                              Просмотр
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleAttachLocalVideoToCurrentLesson(vid.videoId)}
                              className="px-2.5 py-1 bg-[#541426] text-[#F9EFE5] rounded-sm cursor-pointer"
                            >
                              Подключить / Заменить в уроке
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setInspectedVideoId(
                                  inspectedVideoId === vid.videoId ? null : vid.videoId
                                )
                              }
                              className="px-2.5 py-1 bg-[#351A19] text-[#E2C18A] rounded-sm cursor-pointer"
                            >
                              Инфо о файле
                            </button>
                            {!vid.isPublicPreviewAsset && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteLocalVideo(vid.videoId)}
                                className="px-2 py-1 text-[#8E2534] hover:underline cursor-pointer"
                              >
                                Удалить
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                  </div>

                  {/* Detailed File Information Inspector */}
                  {inspectedVideoId &&
                    (() => {
                      const info = localVideos.find((v) => v.videoId === inspectedVideoId);
                      if (!info) return null;
                      return (
                        <div className="p-4 bg-[#351A19] text-[#F9EFE5] rounded-sm space-y-2 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="text-[#E2C18A] font-semibold uppercase tracking-wider">
                              Паспорт видеофайла · {info.videoId}
                            </span>
                            <button
                              type="button"
                              onClick={() => setInspectedVideoId(null)}
                              className="text-[#E2C18A] hover:underline cursor-pointer"
                            >
                              Закрыть
                            </button>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[11px] text-[#E9DDD0]">
                            <div>Оригинальное имя: {info.originalFileName}</div>
                            <div>Реальный формат (magic bytes): {info.detectedFormat.toUpperCase()}</div>
                            <div>MIME-тип: {info.mimeType}</div>
                            <div>Размер: {info.sizeBytes.toLocaleString('ru-RU')} байт</div>
                            <div className="sm:col-span-2 truncate">
                              SHA-256: {info.sha256Hash}
                            </div>
                            <div className="sm:col-span-2">
                              Внутренний объект хранения: {info.storageKey}
                            </div>
                            <div className="sm:col-span-2">
                              Привязанные уроки:{' '}
                              {info.attachedLessonIds.length
                                ? info.attachedLessonIds.join(', ')
                                : 'Не привязано'}
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                </div>

                {/* List of Existing Markers for Selected Lesson */}
                <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm space-y-4">
                  <h3 className="font-editorial text-2xl text-[#34201D]">
                    Все тайм-коды и этапы этого видео ({activeLessonMarkers.length})
                  </h3>

                  {activeLessonMarkers.length === 0 ? (
                    <p className="text-xs text-[#78645A]">
                      Для этого урока пока не добавлено тайм-кодов. Используйте форму справа.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {activeLessonMarkers.map((m, idx) => (
                        <div
                          key={m.id}
                          className="p-4 bg-[#FCF6EF] border border-[#49302A]/14 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 text-xs">
                              <span className="px-2 py-0.5 bg-[#541426] text-[#F9EFE5] font-mono rounded-sm tabular-nums">
                                #{idx + 1} · {formatTimecode(m.startTimeSec)} —{' '}
                                {formatTimecode(m.endTimeSec)}
                              </span>
                              <span className="text-[11px] uppercase tracking-wider text-[#A98A60] font-semibold">
                                {m.kind === 'overlay_tip'
                                  ? 'Всплывающая подсказка поверх видео'
                                  : 'Глава / этап рецепта'}
                              </span>
                            </div>
                            <p className="text-sm font-semibold text-[#34201D]">{m.title}</p>
                            <p className="text-xs text-[#78645A]">{m.description}</p>
                            {m.attachments.length > 0 && (
                              <p className="text-[11px] text-[#541426]">
                                Прикреплён материал: {m.attachments.map((a) => a.title).join(', ')}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-2.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                if (adminVideoRef.current) {
                                  adminVideoRef.current.currentTime = m.startTimeSec;
                                  void adminVideoRef.current.play().catch(() => {});
                                }
                              }}
                              className="px-2.5 py-1 bg-[#351A19] text-[#E2C18A] text-xs rounded-sm cursor-pointer"
                            >
                              Перейти
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMarkerId(m.id);
                                setMarkerForm({
                                  kind: m.kind,
                                  startTimeSec: String(m.startTimeSec),
                                  endTimeSec: String(m.endTimeSec),
                                  title: m.title,
                                  description: m.description,
                                  overlayAppearSec:
                                    m.overlayAppearSec !== undefined
                                      ? String(m.overlayAppearSec)
                                      : '',
                                  overlayDisappearSec:
                                    m.overlayDisappearSec !== undefined
                                      ? String(m.overlayDisappearSec)
                                      : '',
                                  attachmentType: m.attachments[0]?.type || 'pdf',
                                  attachmentTitle: m.attachments[0]?.title || '',
                                  attachmentUrl: m.attachments[0]?.url || '',
                                });
                              }}
                              className="text-xs text-[#541426] hover:underline cursor-pointer"
                            >
                              Изменить
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteVideoMarker(m.id)}
                              className="text-xs text-[#8E2534] hover:underline cursor-pointer"
                            >
                              Удалить
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Create / Edit Time Marker Form */}
              <form
                onSubmit={handleSaveVideoMarker}
                className="lg:col-span-5 bg-[#FFF9F2] border border-[#C6A16B]/50 p-6 rounded-sm space-y-4"
              >
                <div className="space-y-1">
                  <p className="text-xs uppercase tracking-[0.16em] text-[#A98A60]">
                    Настройка этапа видеоурока
                  </p>
                  <h2 className="font-editorial text-2xl text-[#34201D]">
                    {editingMarkerId ? 'Редактирование метки времени' : 'Добавить метку времени'}
                  </h2>
                </div>

                <div>
                  <label className="block text-xs text-[#78645A] mb-1">Тип элемента</label>
                  <select
                    value={markerForm.kind}
                    onChange={(e) =>
                      setMarkerForm({ ...markerForm, kind: e.target.value as VideoMarkerKind })
                    }
                    className="w-full px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  >
                    <option value="chapter">Глава / Этап рецепта (в списке под видео)</option>
                    <option value="marker">Тайм-код быстрого перехода</option>
                    <option value="overlay_tip">
                      Всплывающая подсказка шефа (поверх видео по секундам)
                    </option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-[#78645A] mb-1">
                      Время начала (секунды)
                    </label>
                    <input
                      type="number"
                      min="0"
                      required
                      value={markerForm.startTimeSec}
                      onChange={(e) =>
                        setMarkerForm({ ...markerForm, startTimeSec: e.target.value })
                      }
                      className="w-full px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[#78645A] mb-1">
                      Время окончания (секунды)
                    </label>
                    <input
                      type="number"
                      min="0"
                      required
                      value={markerForm.endTimeSec}
                      onChange={(e) =>
                        setMarkerForm({ ...markerForm, endTimeSec: e.target.value })
                      }
                      className="w-full px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-[#78645A] mb-1">
                    Заголовок этапа / подсказки
                  </label>
                  <input
                    required
                    value={markerForm.title}
                    onChange={(e) => setMarkerForm({ ...markerForm, title: e.target.value })}
                    placeholder="Например: Контроль температурной нити 108 °C"
                    className="w-full px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs text-[#78645A] mb-1">
                    Подробное описание для ученика
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={markerForm.description}
                    onChange={(e) =>
                      setMarkerForm({ ...markerForm, description: e.target.value })
                    }
                    placeholder="Поясните технику движения насадки, угол наклона или температуру сиропа..."
                    className="w-full px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                </div>

                {markerForm.kind === 'overlay_tip' && (
                  <div className="grid grid-cols-2 gap-3 p-3 bg-[#F7EDE3] rounded-sm">
                    <div>
                      <label className="block text-[11px] text-[#78645A] mb-1">
                        Появление поверх видео (сек)
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={markerForm.overlayAppearSec}
                        onChange={(e) =>
                          setMarkerForm({ ...markerForm, overlayAppearSec: e.target.value })
                        }
                        placeholder={markerForm.startTimeSec}
                        className="w-full px-2.5 py-1.5 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#78645A] mb-1">
                        Исчезновение (сек)
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={markerForm.overlayDisappearSec}
                        onChange={(e) =>
                          setMarkerForm({ ...markerForm, overlayDisappearSec: e.target.value })
                        }
                        placeholder={markerForm.endTimeSec}
                        className="w-full px-2.5 py-1.5 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm tabular-nums"
                      />
                    </div>
                  </div>
                )}

                <div className="pt-3 border-t border-[#49302A]/12 space-y-2.5">
                  <p className="text-xs font-semibold text-[#34201D]">
                    Прикрепить фото, PDF или ссылку к этому моменту видео (необязательно)
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    <select
                      value={markerForm.attachmentType}
                      onChange={(e) =>
                        setMarkerForm({
                          ...markerForm,
                          attachmentType: e.target.value as 'photo' | 'pdf' | 'link',
                        })
                      }
                      className="px-2.5 py-1.5 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                    >
                      <option value="pdf">PDF</option>
                      <option value="photo">Фото</option>
                      <option value="link">Ссылка</option>
                    </select>
                    <input
                      value={markerForm.attachmentTitle}
                      onChange={(e) =>
                        setMarkerForm({ ...markerForm, attachmentTitle: e.target.value })
                      }
                      placeholder="Название файла"
                      className="col-span-2 px-2.5 py-1.5 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                    />
                  </div>
                  <input
                    value={markerForm.attachmentUrl}
                    onChange={(e) =>
                      setMarkerForm({ ...markerForm, attachmentUrl: e.target.value })
                    }
                    placeholder="URL файла или выберите из медиатеки"
                    className="w-full px-2.5 py-1.5 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                </div>

                <div className="flex gap-2 pt-2">
                  <button
                    type="submit"
                    className="flex-1 py-2.5 bg-[#541426] text-[#F9EFE5] text-xs font-semibold uppercase tracking-wider rounded-sm hover:bg-[#76263B] cursor-pointer"
                  >
                    {editingMarkerId ? 'Обновить метку времени' : 'Сохранить метку времени'}
                  </button>
                  {editingMarkerId && (
                    <button
                      type="button"
                      onClick={() => setEditingMarkerId(null)}
                      className="px-3 py-2.5 border border-[#49302A]/25 text-xs rounded-sm cursor-pointer"
                    >
                      Отмена
                    </button>
                  )}
                </div>
              </form>
            </div>
          </div>
        )}

        {/* =====================================================================
            5. МЕДИАТЕКА (SHARED MEDIA LIBRARY WITH PUBLISHED COURSE GUARD)
        ===================================================================== */}
        {activeTab === 'media_library' && (
          <div className="space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#49302A]/12">
              <div>
                <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">
                  Единое хранилище материалов
                </p>
                <h1 className="font-editorial text-3xl text-[#34201D] mt-1">
                  Общая медиатека ZEFIRELLE
                </h1>
              </div>
              <div className="text-right text-xs text-[#78645A] tabular-nums">
                Занято в хранилище:{' '}
                <strong className="text-[#34201D]">
                  {(totalMediaStorageBytes / (1024 * 1024)).toFixed(1)} МБ
                </strong>{' '}
                из 5 000 МБ
              </div>
            </div>

            {/* Upload / Register File in Shared Media Library */}
            <form
              onSubmit={handleCreateMediaAsset}
              className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h2 className="font-editorial text-xl text-[#34201D]">
                  Загрузить новый файл в медиатеку (с компьютера или по URL)
                </h2>
                <label className="inline-flex items-center gap-2 px-3 py-1.5 bg-[#351A19] text-[#E2C18A] text-xs font-medium rounded-sm cursor-pointer hover:bg-[#541426]">
                  <span>Выбрать файл на компьютере (PDF / Фото / Таблица)</span>
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,.webp,.avif,.zip,.xlsx,application/pdf,image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        void handleLocalBinaryMediaUpload(file, newMediaForm.category);
                        e.target.value = '';
                      }
                    }}
                  />
                </label>
              </div>
              {localMediaUploadProgress !== null && (
                <div className="space-y-1">
                  <div className="flex justify-between text-xs text-[#541426] font-medium">
                    <span>Проверка бинарной сигнатуры (magic bytes) и сохранение в storage/media/...</span>
                    <span>{localMediaUploadProgress}%</span>
                  </div>
                  <div className="h-2 bg-[#EADCCF] rounded-sm overflow-hidden">
                    <div
                      className="h-full bg-[#541426] transition-all duration-150"
                      style={{ width: `${localMediaUploadProgress}%` }}
                    />
                  </div>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <input
                  required
                  value={newMediaForm.title}
                  onChange={(e) => setNewMediaForm({ ...newMediaForm, title: e.target.value })}
                  placeholder="Название материала"
                  className="px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                />
                <select
                  value={newMediaForm.category}
                  onChange={(e) =>
                    setNewMediaForm({
                      ...newMediaForm,
                      category: e.target.value as MediaAssetCategory,
                    })
                  }
                  className="px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                >
                  <option value="video">Видео</option>
                  <option value="image">Изображения</option>
                  <option value="cover">Обложки</option>
                  <option value="pdf">PDF</option>
                  <option value="other">Другие материалы</option>
                </select>
                <input
                  required
                  value={newMediaForm.url}
                  onChange={(e) => setNewMediaForm({ ...newMediaForm, url: e.target.value })}
                  placeholder="URL файла"
                  className="px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                />
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm cursor-pointer"
                >
                  Добавить в медиатеку
                </button>
              </div>
            </form>

            {/* Filters, Search & Course Reuse Selector */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'all', label: 'Все файлы' },
                  { id: 'video', label: 'Видео' },
                  { id: 'image', label: 'Изображения' },
                  { id: 'cover', label: 'Обложки' },
                  { id: 'pdf', label: 'PDF' },
                  { id: 'other', label: 'Другие материалы' },
                ].map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setMediaCategoryFilter(cat.id)}
                    className={`px-3 py-1.5 text-xs rounded-sm cursor-pointer ${
                      mediaCategoryFilter === cat.id
                        ? 'bg-[#541426] text-[#F9EFE5]'
                        : 'bg-[#FFF9F2] border border-[#49302A]/15 text-[#34201D]'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap gap-2">
                <input
                  value={mediaSearchQuery}
                  onChange={(e) => setMediaSearchQuery(e.target.value)}
                  placeholder="Поиск по названию или тегам..."
                  className="px-3 py-1.5 text-xs bg-[#FFF9F2] border border-[#49302A]/20 rounded-sm"
                />
                <select
                  value={mediaSortBy}
                  onChange={(e) =>
                    setMediaSortBy(e.target.value as 'newest' | 'name' | 'size')
                  }
                  className="px-3 py-1.5 text-xs bg-[#FFF9F2] border border-[#49302A]/20 rounded-sm"
                >
                  <option value="newest">Сначала новые</option>
                  <option value="name">По алфавиту</option>
                  <option value="size">По размеру</option>
                </select>
              </div>
            </div>

            {/* Media Assets Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredMediaAssets.map((asset) => (
                <div
                  key={asset.id}
                  className="bg-[#FFF9F2] border border-[#49302A]/14 rounded-sm overflow-hidden flex flex-col justify-between"
                >
                  <div className="aspect-video bg-[#221110] relative flex items-center justify-center overflow-hidden">
                    {asset.category === 'video' ? (
                      <video
                        src={asset.url}
                        controls
                        preload="metadata"
                        className="w-full h-full object-contain"
                      />
                    ) : asset.category === 'image' || asset.category === 'cover' ? (
                      <img
                        src={asset.url}
                        alt={asset.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="text-center p-4 space-y-2 text-[#E2C18A]">
                        <FileText className="w-8 h-8 mx-auto" />
                        <p className="text-xs font-mono truncate max-w-[220px]">
                          {asset.fileName}
                        </p>
                      </div>
                    )}
                    <span className="absolute top-2 left-2 px-2 py-0.5 bg-[#351A19]/85 text-[#E2C18A] text-[10px] uppercase tracking-wider rounded-sm">
                      {MEDIA_CATEGORY_LABELS[asset.category]}
                    </span>
                  </div>

                  <div className="p-4 space-y-3">
                    <div>
                      <h3 className="text-sm font-semibold text-[#34201D]">{asset.title}</h3>
                      <p className="text-[11px] text-[#78645A] tabular-nums">
                        {asset.sizeLabel} · Используется в курсах: {asset.usedInCourseIds.length}
                      </p>
                    </div>

                    {/* Reuse file across courses without re-uploading */}
                    <div className="flex gap-1.5">
                      <select
                        value={linkMediaTargetCourseId}
                        onChange={(e) => setLinkMediaTargetCourseId(e.target.value)}
                        className="flex-1 px-2 py-1 text-[11px] bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                      >
                        {courses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.title}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          void handleLinkMediaToCourse(asset.id, linkMediaTargetCourseId)
                        }
                        className="px-2.5 py-1 bg-[#351A19] text-[#F9EFE5] text-[11px] rounded-sm cursor-pointer whitespace-nowrap"
                      >
                        Прикрепить к курсу
                      </button>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-[#49302A]/10 text-xs">
                      <a
                        href={asset.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[#541426] hover:underline"
                      >
                        Предпросмотр
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleDeleteMediaAsset(asset, false)}
                        className="text-[#8E2534] hover:underline cursor-pointer"
                      >
                        Удалить
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* =====================================================================
            6. УЧЕНИКИ (STUDENTS, PROGRESS, MANUAL ACCESS GRANT/REVOKE WITH AUDIT)
        ===================================================================== */}
        {activeTab === 'students' && (
          <div className="space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#49302A]/12">
              <div>
                <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">
                  Управление доступом и успеваемостью
                </p>
                <h1 className="font-editorial text-3xl text-[#34201D] mt-1">
                  Ученики академии ({users.length})
                </h1>
              </div>

              <div className="relative w-full sm:w-80">
                <Search className="w-4 h-4 text-[#A18B7C] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="Поиск по имени, email или телефону..."
                  className="w-full pl-9 pr-3 py-2 text-xs bg-[#FFF9F2] border border-[#49302A]/20 rounded-sm"
                />
              </div>
            </div>

            {/* Mandatory Reason Input for Manual Access Grant/Revoke */}
            <div className="bg-[#FFF9F2] border border-[#C6A16B]/45 p-4 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-[#34201D]">
                  Ручная выдача и отзыв доступа к курсам (с обязательной записью в журнал аудита)
                </p>
                <p className="text-[11px] text-[#78645A]">
                  Пароли, токены сессий и секреты авторизации скрыты на уровне backend.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <select
                  value={accessGrantCourseId}
                  onChange={(e) => setAccessGrantCourseId(e.target.value)}
                  className="px-3 py-1.5 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                >
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      Курс: {c.title}
                    </option>
                  ))}
                </select>
                <input
                  value={accessActionReason}
                  onChange={(e) => setAccessActionReason(e.target.value)}
                  placeholder="Причина для журнала аудита..."
                  className="px-3 py-1.5 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm w-64"
                />
              </div>
            </div>

            <div className="space-y-3">
              {filteredStudents.map((stu) => {
                const stuEnrollments = enrollments.filter(
                  (e) => e.userId === stu.uid && e.status === 'active'
                );
                const stuProgress = progressList.filter(
                  (p) => p.userId === stu.uid && p.completed
                );
                const stuOrders = orders.filter((o) => o.userId === stu.uid);
                const hasSelectedCourse = stuEnrollments.some(
                  (e) => e.courseId === accessGrantCourseId
                );

                return (
                  <div
                    key={stu.uid}
                    className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-[#34201D]">
                            {stu.displayName}
                          </span>
                          <span className="text-[10px] uppercase px-2 py-0.5 bg-[#541426]/10 text-[#541426] font-semibold rounded-sm">
                            {stu.role}
                          </span>
                          {stu.accountStatus === 'blocked' && (
                            <span className="text-[10px] uppercase px-2 py-0.5 bg-[#8E2534]/15 text-[#8E2534] font-semibold rounded-sm">
                              Заблокирован
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[#78645A]">
                          Email: {stu.email || '—'} · Телефон: {stu.phone || '—'} · Пройдено уроков:{' '}
                          <strong className="text-[#34201D] tabular-nums">
                            {stuProgress.length}
                          </strong>{' '}
                          · Покупок:{' '}
                          <strong className="text-[#34201D] tabular-nums">
                            {stuOrders.length}
                          </strong>
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {hasSelectedCourse ? (
                          <button
                            type="button"
                            onClick={() =>
                              void handleStudentAccessGrantOrRevoke(
                                stu.uid,
                                accessGrantCourseId,
                                'revoke'
                              )
                            }
                            className="px-3 py-1.5 border border-[#8E2534] text-[#8E2534] hover:bg-[#8E2534]/10 text-xs rounded-sm cursor-pointer"
                          >
                            Закрыть доступ к выбранному курсу
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              void handleStudentAccessGrantOrRevoke(
                                stu.uid,
                                accessGrantCourseId,
                                'grant'
                              )
                            }
                            className="px-3 py-1.5 bg-[#541426] text-[#F9EFE5] text-xs rounded-sm hover:bg-[#76263B] cursor-pointer"
                          >
                            Открыть доступ к выбранному курсу
                          </button>
                        )}

                        {stu.role === 'student' && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleToggleStudentBlock(stu.uid, stu.accountStatus)
                            }
                            className="px-3 py-1.5 border border-[#49302A]/25 text-xs rounded-sm hover:bg-[#F7EDE3] cursor-pointer"
                          >
                            {stu.accountStatus === 'active' ? 'Заблокировать' : 'Разблокировать'}
                          </button>
                        )}
                      </div>
                    </div>

                    {stuEnrollments.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-2 border-t border-[#49302A]/10">
                        {stuEnrollments.map((enr) => (
                          <span
                            key={enr.id}
                            className="px-2.5 py-1 bg-[#FCF6EF] border border-[#49302A]/15 text-xs text-[#34201D] rounded-sm"
                          >
                            Активен: {enr.courseTitleSnapshot}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* =====================================================================
            7. ЗАКАЗЫ (ORDERS LIST, FILTERS & CSV/JSON EXPORT)
        ===================================================================== */}
        {activeTab === 'orders' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#49302A]/12">
              <div>
                <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">
                  Журнал заказов
                </p>
                <h1 className="font-editorial text-3xl text-[#34201D] mt-1">
                  Заказы учеников ({orders.length})
                </h1>
              </div>

              <div className="flex flex-wrap gap-2">
                <select
                  value={orderStatusFilter}
                  onChange={(e) => setOrderStatusFilter(e.target.value)}
                  className="px-3 py-2 text-xs bg-[#FFF9F2] border border-[#49302A]/20 rounded-sm"
                >
                  <option value="all">Все статусы</option>
                  <option value="paid">Оплачен</option>
                  <option value="pending">Ожидает оплаты</option>
                  <option value="refunded">Возврат</option>
                  <option value="cancelled">Отменён</option>
                </select>
                <button
                  type="button"
                  onClick={() => handleExportOrdersReport('csv')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#49302A]/25 text-xs rounded-sm hover:bg-[#F7EDE3] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Экспорт CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExportOrdersReport('json')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#49302A]/25 text-xs rounded-sm hover:bg-[#F7EDE3] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Экспорт JSON</span>
                </button>
              </div>
            </div>

            <div className="bg-[#FFF9F2] border border-[#49302A]/14 rounded-sm overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#F7EDE3] text-xs uppercase text-[#78645A] border-b border-[#49302A]/12">
                  <tr>
                    <th className="px-4 py-3 font-medium">ID заказа</th>
                    <th className="px-4 py-3 font-medium">Ученик</th>
                    <th className="px-4 py-3 font-medium">Состав заказа</th>
                    <th className="px-4 py-3 font-medium">Сумма</th>
                    <th className="px-4 py-3 font-medium">Статус</th>
                    <th className="px-4 py-3 font-medium">Дата</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#49302A]/10">
                  {orders
                    .filter((o) => orderStatusFilter === 'all' || o.status === orderStatusFilter)
                    .map((ord) => (
                      <tr key={ord.id}>
                        <td className="px-4 py-3.5 text-xs font-mono text-[#78645A]">{ord.id}</td>
                        <td className="px-4 py-3.5 text-xs">{ord.userEmail}</td>
                        <td className="px-4 py-3.5 font-medium text-[#34201D]">
                          {ord.courseTitleSnapshot}
                        </td>
                        <td className="px-4 py-3.5 tabular-nums font-medium">
                          {formatRubles(ord.finalAmountKopecks)}
                        </td>
                        <td className="px-4 py-3.5 text-xs font-semibold">{ord.status}</td>
                        <td className="px-4 py-3.5 text-xs text-[#78645A] tabular-nums">
                          {formatMoscowDateTime(ord.createdAt)}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* =====================================================================
            8. ПЛАТЕЖИ (FINANCIAL REPORTS, SANDBOX BADGES & PROVIDER GUARD)
        ===================================================================== */}
        {activeTab === 'payments' && (
          <div className="space-y-6">
            <div className="pb-5 border-b border-[#49302A]/12">
              <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">
                Финансовый контроль и шлюзы
              </p>
              <h1 className="font-editorial text-3xl text-[#34201D] mt-1">
                Платежи, возвраты и защита целостности транзакций
              </h1>
            </div>

            <div className="p-4 bg-[#351A19] text-[#F9EFE5] border border-[#C6A16B]/45 rounded-sm text-xs leading-relaxed">
              <strong className="text-[#E2C18A]">Политика защиты платежей:</strong> Статус реального
              платежа устанавливается исключительно верифицированным HMAC-webhook от платёжного
              шлюза. Ручная подмена статуса реального платежа заблокирована на backend (код{' '}
              <code>PROVIDER_VERIFICATION_REQUIRED</code>). Тестовые платежи явно помечены бейджем{' '}
              <code>SANDBOX / ТЕСТ</code>.
            </div>

            <div className="bg-[#FFF9F2] border border-[#49302A]/14 rounded-sm overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#F7EDE3] text-xs uppercase text-[#78645A] border-b border-[#49302A]/12">
                  <tr>
                    <th className="px-4 py-3 font-medium">Транзакция</th>
                    <th className="px-4 py-3 font-medium">Режим шлюза</th>
                    <th className="px-4 py-3 font-medium">Ученик / Курс</th>
                    <th className="px-4 py-3 font-medium">Сумма</th>
                    <th className="px-4 py-3 font-medium">Статус</th>
                    <th className="px-4 py-3 font-medium text-right">Действия</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#49302A]/10">
                  {orders.map((ord) => (
                    <tr key={ord.id}>
                      <td className="px-4 py-3.5 text-xs font-mono text-[#78645A]">
                        {ord.providerPaymentId || ord.id}
                      </td>
                      <td className="px-4 py-3.5">
                        {ord.isSandboxPayment ? (
                          <span className="px-2 py-0.5 bg-[#A36A2A]/15 text-[#A36A2A] text-[10px] font-semibold uppercase rounded-sm">
                            SANDBOX / ТЕСТ
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 bg-[#476A4F]/15 text-[#476A4F] text-[10px] font-semibold uppercase rounded-sm">
                            БОЕВОЙ ШЛЮЗ (HMAC)
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        <div className="font-medium text-[#34201D]">{ord.userEmail}</div>
                        <div className="text-[#78645A]">{ord.courseTitleSnapshot}</div>
                      </td>
                      <td className="px-4 py-3.5 tabular-nums font-medium">
                        {formatRubles(ord.finalAmountKopecks)}
                      </td>
                      <td className="px-4 py-3.5 text-xs font-semibold">{ord.status}</td>
                      <td className="px-4 py-3.5 text-right space-x-2">
                        {ord.status === 'paid' && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleAdminOrderStatusAttempt(
                                ord,
                                'refunded',
                                'Оформлен возврат средств ученику'
                              )
                            }
                            className="text-xs text-[#8E2534] hover:underline cursor-pointer"
                          >
                            Оформить возврат
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* =====================================================================
            9. ПРОМОКОДЫ (PROMO CODES CRUD, EXPIRATION & COURSE BINDINGS)
        ===================================================================== */}
        {activeTab === 'promos' && (
          <div className="space-y-8">
            <div className="pb-5 border-b border-[#49302A]/12">
              <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">
                Маркетинг и привилегии
              </p>
              <h1 className="font-editorial text-3xl text-[#34201D] mt-1">
                Управление промокодами
              </h1>
            </div>

            <form
              onSubmit={handleCreatePromo}
              className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm grid grid-cols-1 sm:grid-cols-5 gap-3"
            >
              <input
                required
                value={promoForm.code}
                onChange={(e) => setPromoForm({ ...promoForm, code: e.target.value.toUpperCase() })}
                placeholder="Код (ZEFIRELLE15)"
                className="px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm font-mono"
              />
              <input
                type="number"
                min="1"
                max="95"
                value={promoForm.discountPercent}
                onChange={(e) => setPromoForm({ ...promoForm, discountPercent: e.target.value })}
                placeholder="Скидка %"
                className="px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm tabular-nums"
              />
              <input
                type="number"
                min="1"
                value={promoForm.maxUses}
                onChange={(e) => setPromoForm({ ...promoForm, maxUses: e.target.value })}
                placeholder="Лимит активаций"
                className="px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm tabular-nums"
              />
              <select
                value={promoForm.applicableCourseId}
                onChange={(e) =>
                  setPromoForm({ ...promoForm, applicableCourseId: e.target.value })
                }
                className="px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
              >
                <option value="">Действует на все курсы</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    Только: {c.title}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="px-4 py-2 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm cursor-pointer"
              >
                Создать промокод
              </button>
            </form>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {promoCodes.map((p) => (
                <div
                  key={p.id}
                  className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm flex items-center justify-between gap-4"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-bold text-[#541426]">{p.code}</span>
                      <span className="text-xs font-semibold text-[#476A4F]">
                        −{p.discountPercent}%
                      </span>
                    </div>
                    <p className="text-xs text-[#78645A] tabular-nums mt-0.5">
                      Использовано: {p.usedCount} из {p.maxUses}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleTogglePromo(p)}
                    className={`px-3 py-1.5 text-xs rounded-sm cursor-pointer ${
                      p.active
                        ? 'bg-[#476A4F]/15 text-[#476A4F]'
                        : 'bg-[#8E2534]/15 text-[#8E2534]'
                    }`}
                  >
                    {p.active ? 'Активен (Отключить)' : 'Отключён (Включить)'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* =====================================================================
            10. ОТЗЫВЫ (REVIEWS MODERATION)
        ===================================================================== */}
        {activeTab === 'reviews' && (
          <div className="space-y-6">
            <div className="pb-5 border-b border-[#49302A]/12">
              <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">
                Обратная связь учениц
              </p>
              <h1 className="font-editorial text-3xl text-[#34201D] mt-1">
                Модерация отзывов ({reviews.length})
              </h1>
            </div>

            <div className="space-y-3">
              {reviews.map((rev) => (
                <div
                  key={rev.id}
                  className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-semibold text-[#34201D]">{rev.authorName}</span>
                      <span className="text-[#78645A]">({rev.authorCity})</span>
                      <span className="text-[#C6A16B]">{'★'.repeat(rev.rating)}</span>
                      <span className="text-[10px] uppercase px-2 py-0.5 bg-[#541426]/10 text-[#541426] rounded-sm">
                        {rev.status}
                      </span>
                    </div>
                    <p className="text-xs text-[#78645A]">Курс: {rev.courseTitle}</p>
                    <p className="text-sm text-[#34201D]">«{rev.text}»</p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleModerateReview(rev.id, 'published')}
                      className="px-3 py-1.5 bg-[#476A4F] text-[#F9EFE5] text-xs rounded-sm cursor-pointer"
                    >
                      Опубликовать
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleModerateReview(rev.id, 'rejected')}
                      className="px-3 py-1.5 border border-[#49302A]/25 text-xs rounded-sm cursor-pointer"
                    >
                      Скрыть
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleModerateReview(rev.id, 'deleted')}
                      className="px-3 py-1.5 text-xs text-[#8E2534] hover:underline cursor-pointer"
                    >
                      Удалить
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* =====================================================================
            11. УВЕДОМЛЕНИЯ (SEND NOTIFICATIONS TO STUDENTS)
        ===================================================================== */}
        {activeTab === 'notifications' && (
          <div className="space-y-8 max-w-4xl">
            <div className="pb-5 border-b border-[#49302A]/12">
              <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">
                Коммуникация с учениками
              </p>
              <h1 className="font-editorial text-3xl text-[#34201D] mt-1">
                Рассылка уведомлений в личные кабинеты
              </h1>
            </div>

            <form
              onSubmit={handleSendNotification}
              className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 rounded-sm space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-[#78645A] mb-1">Получатель</label>
                  <select
                    value={notifForm.userId}
                    onChange={(e) => setNotifForm({ ...notifForm, userId: e.target.value })}
                    className="w-full px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  >
                    <option value="all">Всем ученикам академии</option>
                    {users.map((u) => (
                      <option key={u.uid} value={u.uid}>
                        {u.displayName} ({u.email || u.phone})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[#78645A] mb-1">Категория уведомления</label>
                  <select
                    value={notifForm.kind}
                    onChange={(e) =>
                      setNotifForm({
                        ...notifForm,
                        kind: e.target.value as NotificationItem['kind'],
                      })
                    }
                    className="w-full px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  >
                    <option value="announcement">Объявление ателье</option>
                    <option value="new_course">Выход нового курса</option>
                    <option value="lesson_update">Обновление уроков и техкарт</option>
                    <option value="offer">Специальное предложение</option>
                  </select>
                </div>
              </div>

              <input
                required
                value={notifForm.title}
                onChange={(e) => setNotifForm({ ...notifForm, title: e.target.value })}
                placeholder="Заголовок уведомления"
                className="w-full px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
              />
              <textarea
                rows={3}
                required
                value={notifForm.body}
                onChange={(e) => setNotifForm({ ...notifForm, body: e.target.value })}
                placeholder="Текст сообщения для учеников..."
                className="w-full px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Отправить уведомление</span>
              </button>
            </form>
          </div>
        )}

        {/* =====================================================================
            12. ПОДДЕРЖКА (SUPPORT TICKETS & CURATOR REPLIES)
        ===================================================================== */}
        {activeTab === 'support' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#49302A]/12">
              <div>
                <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">
                  Служба заботы ZEFIRELLE
                </p>
                <h1 className="font-editorial text-3xl text-[#34201D] mt-1">
                  Обращения учеников ({supportTickets.length})
                </h1>
              </div>

              <div className="flex flex-wrap gap-2">
                <input
                  value={supportSearch}
                  onChange={(e) => setSupportSearch(e.target.value)}
                  placeholder="Поиск по теме или ученику..."
                  className="px-3 py-1.5 text-xs bg-[#FFF9F2] border border-[#49302A]/20 rounded-sm"
                />
                <select
                  value={supportFilter}
                  onChange={(e) =>
                    setSupportFilter(e.target.value as 'all' | 'open' | 'answered' | 'closed')
                  }
                  className="px-3 py-1.5 text-xs bg-[#FFF9F2] border border-[#49302A]/20 rounded-sm"
                >
                  <option value="all">Все обращения</option>
                  <option value="open">Ожидают ответа</option>
                  <option value="answered">Отвеченные</option>
                  <option value="closed">Закрытые</option>
                </select>
              </div>
            </div>

            <div className="space-y-4">
              {supportTickets
                .filter((t) => supportFilter === 'all' || t.status === supportFilter)
                .filter((t) => {
                  const q = supportSearch.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    t.subject.toLowerCase().includes(q) ||
                    t.userName.toLowerCase().includes(q) ||
                    t.userEmail.toLowerCase().includes(q)
                  );
                })
                .map((ticket) => (
                  <div
                    key={ticket.id}
                    className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <span className="text-sm font-semibold text-[#34201D]">
                          {ticket.subject}
                        </span>
                        <p className="text-xs text-[#78645A]">
                          Ученик: {ticket.userName} ({ticket.userEmail})
                          {ticket.courseTitle ? ` · Курс: ${ticket.courseTitle}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] uppercase px-2 py-0.5 bg-[#541426]/10 text-[#541426] font-semibold rounded-sm">
                          {ticket.status}
                        </span>
                        {ticket.status !== 'closed' ? (
                          <button
                            type="button"
                            onClick={() => void handleSetSupportTicketStatus(ticket.id, 'closed')}
                            className="text-xs text-[#78645A] hover:underline cursor-pointer"
                          >
                            Закрыть обращение
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleSetSupportTicketStatus(ticket.id, 'open')}
                            className="text-xs text-[#541426] hover:underline cursor-pointer"
                          >
                            Переоткрыть
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2">
                      {ticket.messages.map((m) => (
                        <div
                          key={m.id}
                          className={`p-3 rounded-sm text-xs ${
                            m.senderRole === 'admin'
                              ? 'bg-[#541426]/8 border border-[#541426]/20'
                              : 'bg-[#FCF6EF] border border-[#49302A]/12'
                          }`}
                        >
                          <div className="flex justify-between text-[11px] text-[#78645A] mb-1">
                            <span className="font-semibold text-[#541426]">{m.senderName}</span>
                            <span className="tabular-nums">
                              {formatMoscowDateTime(m.createdAt)}
                            </span>
                          </div>
                          <p>{m.body}</p>
                        </div>
                      ))}
                    </div>

                    <div className="flex gap-2 pt-2">
                      <input
                        value={supportReplyDrafts[ticket.id] || ''}
                        onChange={(e) =>
                          setSupportReplyDrafts((prev) => ({
                            ...prev,
                            [ticket.id]: e.target.value,
                          }))
                        }
                        placeholder="Ответ куратора ученику..."
                        className="flex-1 px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                      />
                      <button
                        type="button"
                        onClick={() => void handleReplySupportTicketAdmin(ticket.id, false)}
                        className="px-4 py-2 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm cursor-pointer"
                      >
                        Ответить
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        )}

        {/* =====================================================================
            13. АНАЛИТИКА (REAL EVENT-DRIVEN VIDEO & FINANCIAL ANALYTICS)
        ===================================================================== */}
        {activeTab === 'analytics' && (
          <div className="space-y-8">
            <div className="pb-5 border-b border-[#49302A]/12">
              <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">
                Реальная телеметрия обучения и продаж
              </p>
              <h1 className="font-editorial text-3xl text-[#34201D] mt-1">
                Аналитика видеоуроков, повторов фрагментов и конверсий
              </h1>
            </div>

            {analyticsData && (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm">
                    <p className="text-xs text-[#78645A]">Просмотров видеоуроков</p>
                    <p className="font-editorial text-3xl text-[#34201D] tabular-nums mt-1">
                      {analyticsData.totalVideoViews}
                    </p>
                  </div>
                  <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm">
                    <p className="text-xs text-[#78645A]">Завершений уроков</p>
                    <p className="font-editorial text-3xl text-[#34201D] tabular-nums mt-1">
                      {analyticsData.courseCompletionsCount}
                    </p>
                  </div>
                  <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm">
                    <p className="text-xs text-[#78645A]">Активных учеников</p>
                    <p className="font-editorial text-3xl text-[#34201D] tabular-nums mt-1">
                      {analyticsData.activeStudentsCount}
                    </p>
                  </div>
                  <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm">
                    <p className="text-xs text-[#78645A]">Выручка по курсам</p>
                    <p className="font-editorial text-3xl text-[#34201D] tabular-nums mt-1">
                      {formatRubles(analyticsData.totalRevenueKopecks)}
                    </p>
                  </div>
                </div>

                {/* Popular Courses Chart */}
                <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 rounded-sm space-y-4">
                  <h2 className="font-editorial text-2xl text-[#34201D]">
                    Ученики и заказы по программам
                  </h2>
                  <div className="h-60 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analyticsData.popularCourses}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(73,48,42,0.1)" />
                        <XAxis dataKey="title" tick={{ fontSize: 11, fill: '#78645A' }} />
                        <YAxis tick={{ fontSize: 11, fill: '#78645A' }} />
                        <Tooltip />
                        <Bar dataKey="studentsCount" name="Ученики" fill="#541426" />
                        <Bar dataKey="paidOrdersCount" name="Оплаченные заказы" fill="#C6A16B" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Video Telemetry: Most Replayed Recipe Segments & Average Drop-Off Timestamps */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm space-y-3">
                    <h3 className="font-editorial text-xl text-[#34201D]">
                      Повторы фрагментов рецепта (Segment Replays)
                    </h3>
                    <p className="text-xs text-[#78645A]">
                      Показывает, какие тайм-коды видеоредактора ученики чаще всего пересматривают.
                    </p>
                    <div className="space-y-2">
                      {analyticsData.segmentReplays.map((seg) => (
                        <div
                          key={seg.markerId}
                          className="p-3 bg-[#FCF6EF] border border-[#49302A]/12 rounded-sm flex items-center justify-between text-xs"
                        >
                          <span className="font-medium text-[#34201D]">{seg.label}</span>
                          <span className="font-semibold text-[#541426] tabular-nums">
                            {seg.replaysCount} повторов
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm space-y-3">
                    <h3 className="font-editorial text-xl text-[#34201D]">
                      Точки остановки просмотра (Drop-off моменты)
                    </h3>
                    <p className="text-xs text-[#78645A]">
                      Средний тайм-код, на котором ученики ставят урок на паузу или закрывают плеер.
                    </p>
                    <div className="space-y-2">
                      {analyticsData.dropOffMoments.map((d) => (
                        <div
                          key={d.lessonId}
                          className="p-3 bg-[#FCF6EF] border border-[#49302A]/12 rounded-sm flex items-center justify-between text-xs"
                        >
                          <span className="font-medium text-[#34201D] truncate">
                            {d.lessonTitle}
                          </span>
                          <span className="font-mono text-[#A36A2A] tabular-nums shrink-0">
                            Средняя остановка: {formatTimecode(d.averageDropOffSecond)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* =====================================================================
            14. НАСТРОЙКИ (BRAND SETTINGS, ADMIN PROFILE & TRASH RECOVERY)
        ===================================================================== */}
        {activeTab === 'settings' && (
          <div className="space-y-8 max-w-4xl">
            <div className="pb-5 border-b border-[#49302A]/12">
              <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">
                Конфигурация платформы и восстановление данных
              </p>
              <h1 className="font-editorial text-3xl text-[#34201D] mt-1">
                Настройки платформы и корзина удалённых объектов
              </h1>
            </div>

            {/* Site Brand Settings */}
            <form
              onSubmit={handleSaveSiteSettings}
              className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 rounded-sm space-y-4"
            >
              <h2 className="font-editorial text-2xl text-[#34201D]">Реквизиты и контакты бренда</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-[#78645A] mb-1">Название бренда</label>
                  <input
                    value={settingsForm.brandTitle}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, brandTitle: e.target.value })
                    }
                    className="w-full px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#78645A] mb-1">Email поддержки</label>
                  <input
                    value={settingsForm.supportEmail}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, supportEmail: e.target.value })
                    }
                    className="w-full px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#78645A] mb-1">Телефон ателье</label>
                  <input
                    value={settingsForm.supportPhone}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, supportPhone: e.target.value })
                    }
                    className="w-full px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#78645A] mb-1">Telegram</label>
                  <input
                    value={settingsForm.telegramHandle}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, telegramHandle: e.target.value })
                    }
                    className="w-full px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="px-5 py-2.5 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm cursor-pointer"
              >
                Сохранить настройки бренда
              </button>
            </form>

            {/* Admin Profile & Password Change */}
            <form
              onSubmit={handleChangeAdminPassword}
              className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 rounded-sm space-y-4"
            >
              <h2 className="font-editorial text-2xl text-[#34201D]">
                Профиль и смена пароля администратора
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  value={adminDisplayName}
                  onChange={(e) => setAdminDisplayName(e.target.value)}
                  onBlur={() => void updateServerProfile({ displayName: adminDisplayName })}
                  placeholder="Имя администратора"
                  className="px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                />
                <input
                  type="password"
                  required
                  value={adminCurrentPassword}
                  onChange={(e) => setAdminCurrentPassword(e.target.value)}
                  placeholder="Текущий пароль"
                  className="px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={adminNewPassword}
                  onChange={(e) => setAdminNewPassword(e.target.value)}
                  placeholder="Новый пароль"
                  className="px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 bg-[#351A19] text-[#F9EFE5] text-xs rounded-sm cursor-pointer"
              >
                Обновить пароль администратора
              </button>
            </form>

            {/* Trash Recovery Section */}
            <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 rounded-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-editorial text-2xl text-[#34201D]">
                    Корзина восстановления удалённых курсов, уроков и файлов ({trashItems.length})
                  </h2>
                  <p className="text-xs text-[#78645A]">
                    Защита от случайного удаления: любой удалённый объект можно восстановить в один
                    клик.
                  </p>
                </div>
              </div>

              {trashItems.length === 0 ? (
                <p className="text-xs text-[#78645A]">Корзина пуста.</p>
              ) : (
                <div className="space-y-2.5">
                  {trashItems.map((item) => (
                    <div
                      key={item.id}
                      className="p-3.5 bg-[#FCF6EF] border border-[#49302A]/12 rounded-sm flex items-center justify-between gap-3"
                    >
                      <div>
                        <span className="text-[10px] uppercase px-2 py-0.5 bg-[#541426]/10 text-[#541426] font-semibold rounded-sm">
                          {item.entityType}
                        </span>
                        <span className="text-xs font-semibold text-[#34201D] ml-2">
                          {item.title}
                        </span>
                        <p className="text-[11px] text-[#78645A] tabular-nums mt-0.5">
                          Удалено: {formatMoscowDateTime(item.deletedAt)} · {item.deletedByEmail}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRestoreTrashItem(item.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#476A4F] text-[#F9EFE5] text-xs rounded-sm cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Восстановить</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Stage 3: Platform Backup & Restore Engine with SHA-256 Integrity Verification */}
            <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 rounded-sm space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-editorial text-2xl text-[#34201D]">
                    Резервное копирование БД и реестра файлов ({platformBackups.length})
                  </h2>
                  <p className="text-xs text-[#78645A]">
                    Создание снимков состояния платформы с проверкой контрольной суммы SHA-256 (без
                    секретов и ключей окружения).
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  value={backupNoteInput}
                  onChange={(e) => setBackupNoteInput(e.target.value)}
                  placeholder="Комментарий к резервной копии (например: Перед обновлением курса)"
                  className="flex-1 px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                />
                <button
                  type="button"
                  onClick={() => void handleCreatePlatformBackup()}
                  className="px-4 py-2 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm cursor-pointer"
                >
                  Создать резервную копию (SHA-256)
                </button>
              </div>

              {platformBackups.length > 0 && (
                <div className="space-y-2.5">
                  {platformBackups.slice(0, 8).map((bkp) => (
                    <div
                      key={bkp.backupId}
                      className="p-3.5 bg-[#FCF6EF] border border-[#49302A]/12 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-semibold text-[#541426]">
                            {bkp.backupId}
                          </span>
                          <span className="text-[#34201D] font-medium">{bkp.note}</span>
                        </div>
                        <p className="text-[11px] text-[#78645A] font-mono">
                          SHA-256: {bkp.sha256Checksum.slice(0, 24)}... · Курсов:{' '}
                          {bkp.counts.courses} · Уроков: {bkp.counts.lessons} · Видео:{' '}
                          {bkp.counts.videoFiles}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleVerifyPlatformBackup(bkp.backupId)}
                          className="px-3 py-1.5 border border-[#49302A]/25 rounded-sm hover:bg-[#F7EDE3] cursor-pointer"
                        >
                          Проверить целостность
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRestorePlatformBackup(bkp.backupId)}
                          className="px-3 py-1.5 bg-[#476A4F] text-[#F9EFE5] rounded-sm cursor-pointer"
                        >
                          Восстановить
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* =====================================================================
            15. БЕЗОПАСНОСТЬ (2FA, SESSIONS, AUDIT LOGS & RBAC STAFF ROLES)
        ===================================================================== */}
        {activeTab === 'security' && (
          <div className="space-y-8">
            <div className="pb-5 border-b border-[#49302A]/12">
              <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">
                Безопасность административной панели
              </p>
              <h1 className="font-editorial text-3xl text-[#34201D] mt-1">
                2FA TOTP, активные сессии, роли сотрудников и неизменяемый журнал аудита
              </h1>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm space-y-3">
                <h2 className="font-editorial text-xl text-[#34201D]">
                  Статус двухфакторной аутентификации (2FA TOTP)
                </h2>
                <p className="text-xs text-[#78645A] leading-relaxed">
                  Доступ к административной панели защищён серверной проверкой TOTP (RFC 6238) и
                  сессионным токеном <code>X-Admin-2FA-Token</code>.
                </p>
                <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-[#476A4F]/15 text-[#476A4F] text-xs font-semibold rounded-sm">
                  <Check className="w-4 h-4" />
                  <span>2FA TOTP активна и подтверждена в текущей сессии</span>
                </div>
              </div>

              <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm space-y-3">
                <h2 className="font-editorial text-xl text-[#34201D]">
                  Активные сессии администратора ({activeSessions.length})
                </h2>
                <div className="space-y-2">
                  {activeSessions.slice(0, 3).map((ses) => (
                    <div
                      key={ses.sessionId}
                      className="p-2.5 bg-[#FCF6EF] border border-[#49302A]/12 rounded-sm text-xs flex justify-between"
                    >
                      <span>{ses.deviceLabel}</span>
                      <span className="font-mono text-[#78645A]">{ses.ipAddressMasked}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Immutable Admin Audit Log */}
            <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 rounded-sm space-y-4">
              <h2 className="font-editorial text-2xl text-[#34201D]">
                Журнал действий администратора (Audit Log · {auditLogs.length})
              </h2>
              <div className="overflow-x-auto border border-[#49302A]/12 rounded-sm">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F7EDE3] text-[#78645A] border-b border-[#49302A]/12">
                    <tr>
                      <th className="px-3.5 py-2.5 font-medium">Действие</th>
                      <th className="px-3.5 py-2.5 font-medium">Администратор</th>
                      <th className="px-3.5 py-2.5 font-medium">Объект</th>
                      <th className="px-3.5 py-2.5 font-medium">Подробности</th>
                      <th className="px-3.5 py-2.5 font-medium">Время (МСК)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#49302A]/10">
                    {auditLogs.slice(0, 25).map((log) => (
                      <tr key={log.id}>
                        <td className="px-3.5 py-2.5 font-mono font-semibold text-[#541426]">
                          {log.action}
                        </td>
                        <td className="px-3.5 py-2.5">{log.actorEmail}</td>
                        <td className="px-3.5 py-2.5 font-mono text-[#78645A]">
                          {log.targetType}:{log.targetId}
                        </td>
                        <td className="px-3.5 py-2.5 text-[#34201D]">{log.details}</td>
                        <td className="px-3.5 py-2.5 text-[#78645A] tabular-nums">
                          {formatMoscowDateTime(log.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

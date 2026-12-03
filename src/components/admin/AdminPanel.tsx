import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  Check,
  Database,
  FileText,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Shield,
  ShoppingBag,
  Tag,
  Upload,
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
  createPromoCodeAdmin,
  fetchAdminDashboardCollections,
  fetchCourseCurriculum,
  grantOrUpdateEnrollmentAdmin,
  moderateReviewAdmin,
  revokeStaffRoleAdmin,
  saveCourseAdmin,
  saveLegalDocumentAdmin,
  saveLessonAdmin,
  saveModuleAdmin,
  saveSiteSettingsAdmin,
  seedInitialAcademyData,
  subscribeAllCoursesAdmin,
  togglePromoActiveAdmin,
  toggleUserBlockAdmin,
  updateOrderStatusAdmin,
} from '../../services/firestoreService';
import {
  AdminRoleRecord,
  AuditLog,
  Course,
  CourseLevel,
  CourseModule,
  CourseStatus,
  Enrollment,
  formatMoscowDateTime,
  formatRubles,
  LegalDocument,
  LessonOutline,
  Order,
  PromoCode,
  RBAC_PERMISSION_MATRIX,
  Review,
  RoleType,
  SiteSettings,
  UserProfile,
} from '../../types/platform';
import { BrandLogo } from '../public/BrandLogo';

type AdminTab =
  | 'overview'
  | 'courses'
  | 'students'
  | 'orders'
  | 'marketing'
  | 'security';

interface AdminPanelProps {
  settings: SiteSettings;
  onSettingsUpdated: (next: SiteSettings) => void;
  onBackToSite: () => void;
  onOpenCabinet: () => void;
}

export function AdminPanel({
  settings,
  onSettingsUpdated,
  onBackToSite,
  onOpenCabinet,
}: AdminPanelProps) {
  const { firebaseUser, role, permissions, admin2faToken, getIdToken, logout } = useAuth();
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [courses, setCourses] = useState<Course[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [promoCodes, setPromoCodes] = useState<PromoCode[]>([]);
  const [legalDocuments, setLegalDocuments] = useState<LegalDocument[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [staffRoles, setStaffRoles] = useState<AdminRoleRecord[]>([]);

  // Course Editor State
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);
  const [courseForm, setCourseForm] = useState({
    title: '',
    slug: '',
    subtitle: '',
    description: '',
    authorName: 'Мастера ателье ZEFIRELLE',
    coverImage: BRAND_IMAGES.skillFlowers,
    priceRubles: '18900',
    accessDurationDays: '365',
    level: 'beginner' as CourseLevel,
    status: 'draft' as CourseStatus,
    outcomesText: '',
    materialsSummary: '',
  });
  const [curriculumCourseId, setCurriculumCourseId] = useState<string | null>(null);
  const [currModules, setCurrModules] = useState<CourseModule[]>([]);
  const [currLessons, setCurrLessons] = useState<LessonOutline[]>([]);
  const [newModuleTitle, setNewModuleTitle] = useState('');
  const [newLessonForm, setNewLessonForm] = useState({
    moduleId: '',
    title: '',
    summary: '',
    durationMinutes: '25',
    isFreePreview: false,
    videoAssetId: '',
    recipeNotes: '',
  });
  const [uploadSessionMsg, setUploadSessionMsg] = useState<string | null>(null);

  // Student search & manual access grant
  const [studentQuery, setStudentQuery] = useState('');
  const [grantCourseMap, setGrantCourseMap] = useState<Record<string, string>>({});

  // Order filter
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('all');

  // Promo creation
  const [newPromo, setNewPromo] = useState({ code: '', discountPercent: '10', maxUses: '100' });

  // Staff assignment
  const [newStaff, setNewStaff] = useState({
    uid: '',
    email: '',
    displayName: '',
    role: 'manager' as Exclude<RoleType, 'student'>,
  });

  // Legal doc editor
  const [selectedLegalId, setSelectedLegalId] = useState<string>('');
  const [legalDraft, setLegalDraft] = useState<LegalDocument | null>(null);

  // Site settings form
  const [settingsForm, setSettingsForm] = useState<SiteSettings>(settings);

  const actor = useMemo(
    () => ({
      uid: firebaseUser?.uid || 'unknown',
      email: firebaseUser?.email || 'unknown@zefirelle.ru',
    }),
    [firebaseUser]
  );

  const flash = useCallback((type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 5000);
  }, []);

  const loadCollections = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchAdminDashboardCollections(
        permissions.canManagePayments || permissions.canManageStudents,
        permissions.canViewAuditLogs
      );
      setUsers(data.users);
      setEnrollments(data.enrollments);
      setOrders(data.orders);
      setReviews(data.reviews);
      setPromoCodes(data.promoCodes);
      setLegalDocuments(data.legalDocuments);
      setAuditLogs(data.auditLogs);
      setStaffRoles(data.staffRoles);
      if (data.legalDocuments.length > 0 && !selectedLegalId) {
        setSelectedLegalId(data.legalDocuments[0].id);
        setLegalDraft(data.legalDocuments[0]);
      }
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Ошибка загрузки данных админ-панели');
    } finally {
      setLoading(false);
    }
  }, [flash, permissions.canManagePayments, permissions.canManageStudents, permissions.canViewAuditLogs, selectedLegalId]);

  useEffect(() => {
    const unsubCourses = subscribeAllCoursesAdmin(setCourses);
    void loadCollections();
    return () => unsubCourses();
  }, [loadCollections]);

  useEffect(() => {
    setSettingsForm(settings);
  }, [settings]);

  const loadCurriculum = useCallback(async (courseId: string) => {
    setCurriculumCourseId(courseId);
    const res = await fetchCourseCurriculum(courseId, true);
    setCurrModules(res.modules);
    setCurrLessons(res.lessons);
    if (res.modules.length > 0) {
      setNewLessonForm((prev) => ({ ...prev, moduleId: res.modules[0].id }));
    }
  }, []);

  // Analytics metrics
  const paidOrders = useMemo(() => orders.filter((o) => o.status === 'paid'), [orders]);
  const totalRevenueKopecks = useMemo(
    () => paidOrders.reduce((acc, o) => acc + o.finalAmountKopecks, 0),
    [paidOrders]
  );
  const activeEnrollmentsCount = useMemo(
    () => enrollments.filter((e) => e.status === 'active').length,
    [enrollments]
  );

  const revenueChartData = useMemo(() => {
    const map = new Map<string, { name: string; revenueRub: number; students: number }>();
    for (const c of courses) {
      map.set(c.id, {
        name: c.title.length > 22 ? `${c.title.slice(0, 22)}…` : c.title,
        revenueRub: 0,
        students: 0,
      });
    }
    for (const o of paidOrders) {
      const entry = map.get(o.courseId);
      if (entry) entry.revenueRub += Math.round(o.finalAmountKopecks / 100);
    }
    for (const e of enrollments) {
      if (e.status === 'active') {
        const entry = map.get(e.courseId);
        if (entry) entry.students += 1;
      }
    }
    return Array.from(map.values());
  }, [courses, enrollments, paidOrders]);

  // Handlers
  const handleSeedAcademy = async () => {
    try {
      await seedInitialAcademyData(actor);
      await loadCollections();
      flash('ok', 'Стартовые курсы ZEFIRELLE, уроки, настройки и шаблоны документов РФ созданы в Firestore.');
    } catch {
      flash('err', 'Не удалось выполнить инициализацию каталога.');
    }
  };

  const openCourseForEdit = (c: Course | null) => {
    setEditingCourse(c);
    if (c) {
      setCourseForm({
        title: c.title,
        slug: c.slug,
        subtitle: c.subtitle,
        description: c.description,
        authorName: c.authorName,
        coverImage: c.coverImage,
        priceRubles: String(Math.round(c.priceKopecks / 100)),
        accessDurationDays: String(c.accessDurationDays),
        level: c.level,
        status: c.status,
        outcomesText: c.outcomes.join('\n'),
        materialsSummary: c.materialsSummary || '',
      });
    } else {
      setCourseForm({
        title: '',
        slug: '',
        subtitle: '',
        description: '',
        authorName: 'Мастера ателье ZEFIRELLE',
        coverImage: BRAND_IMAGES.skillFlowers,
        priceRubles: '18900',
        accessDurationDays: '365',
        level: 'beginner',
        status: 'draft',
        outcomesText: '',
        materialsSummary: '',
      });
    }
  };

  const handleSaveCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSlug =
      courseForm.slug
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '-') || `course-${Date.now()}`;
    const priceKopecks = Math.max(0, Math.round(Number(courseForm.priceRubles || 0) * 100));
    const outcomes = courseForm.outcomesText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10);

    try {
      await saveCourseAdmin(
        {
          id: editingCourse?.id || `course_${Date.now().toString(36)}`,
          slug: cleanSlug,
          title: courseForm.title.trim(),
          subtitle: courseForm.subtitle.trim(),
          description: courseForm.description.trim(),
          authorName: courseForm.authorName.trim(),
          authorTitle: editingCourse?.authorTitle || 'Кондитерская академия ZEFIRELLE',
          coverImage: courseForm.coverImage.trim() || BRAND_IMAGES.skillFlowers,
          priceKopecks,
          oldPriceKopecks: editingCourse?.oldPriceKopecks ?? 0,
          accessDurationDays: Math.max(0, Math.round(Number(courseForm.accessDurationDays || 0))),
          level: courseForm.level,
          lessonsCount: editingCourse?.lessonsCount ?? 0,
          modulesCount: editingCourse?.modulesCount ?? 0,
          outcomes,
          materialsSummary: courseForm.materialsSummary.trim(),
          status: courseForm.status,
          position: editingCourse?.position ?? courses.length + 1,
        },
        !editingCourse,
        actor
      );
      flash('ok', editingCourse ? 'Курс обновлён и записан в аудит.' : 'Новый курс создан.');
      setEditingCourse(null);
      await loadCollections();
    } catch {
      flash('err', 'Проверьте заполнение полей (название, описание от 10 символов, slug латиницей).');
    }
  };

  const handleAddModule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!curriculumCourseId || !newModuleTitle.trim()) return;
    const targetCourse = courses.find((c) => c.id === curriculumCourseId);
    if (!targetCourse) return;
    await saveModuleAdmin({
      courseId: curriculumCourseId,
      courseStatus: targetCourse.status,
      title: newModuleTitle,
      description: '',
      position: currModules.length + 1,
      actor,
    });
    setNewModuleTitle('');
    await loadCurriculum(curriculumCourseId);
    flash('ok', 'Модуль добавлен.');
  };

  const handleAddLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!curriculumCourseId || !newLessonForm.moduleId || !newLessonForm.title.trim()) return;
    const targetCourse = courses.find((c) => c.id === curriculumCourseId);
    if (!targetCourse) return;
    await saveLessonAdmin({
      courseId: curriculumCourseId,
      moduleId: newLessonForm.moduleId,
      courseStatus: targetCourse.status,
      title: newLessonForm.title,
      summary: newLessonForm.summary,
      durationMinutes: Number(newLessonForm.durationMinutes || 20),
      position: currLessons.length + 1,
      isFreePreview: newLessonForm.isFreePreview,
      videoAssetId: newLessonForm.videoAssetId,
      recipeNotes: newLessonForm.recipeNotes,
      actor,
    });
    setNewLessonForm((prev) => ({
      ...prev,
      title: '',
      summary: '',
      videoAssetId: '',
      recipeNotes: '',
    }));
    await loadCurriculum(curriculumCourseId);
    flash('ok', 'Урок и защищённая технологическая карта добавлены.');
  };

  const handleInitVideoUpload = async () => {
    setUploadSessionMsg(null);
    const idToken = await getIdToken();
    const resp = await fetch('/api/video/upload-session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        ...(admin2faToken ? { 'X-Admin-2FA-Token': admin2faToken } : {}),
      },
      body: JSON.stringify({ title: newLessonForm.title || 'ZEFIRELLE Lesson Video' }),
    });
    const data = (await resp.json()) as {
      assetId?: string;
      message?: string;
      error?: { message?: string };
    };
    if (!resp.ok) {
      setUploadSessionMsg(data.error?.message || 'Ошибка сессии загрузки видео.');
      return;
    }
    if (data.assetId) {
      setNewLessonForm((prev) => ({ ...prev, videoAssetId: data.assetId! }));
    }
    setUploadSessionMsg(data.message || 'Сессия загрузки создана.');
  };

  const handleGrantStudentAccess = async (student: UserProfile) => {
    const courseId = grantCourseMap[student.uid] || courses[0]?.id;
    const course = courses.find((c) => c.id === courseId);
    if (!course) return;
    await grantOrUpdateEnrollmentAdmin({
      userId: student.uid,
      userEmail: student.email,
      courseId: course.id,
      courseTitle: course.title,
      status: 'active',
      actor,
    });
    await loadCollections();
    flash('ok', `Выдан доступ к курсу «${course.title}» для ${student.email}. Действие записано в журнал аудита.`);
  };

  const handleCreatePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPromo.code.trim()) return;
    await createPromoCodeAdmin({
      code: newPromo.code,
      discountPercent: Number(newPromo.discountPercent || 10),
      maxUses: Number(newPromo.maxUses || 100),
      actor,
    });
    setNewPromo({ code: '', discountPercent: '10', maxUses: '100' });
    await loadCollections();
    flash('ok', 'Промокод создан.');
  };

  const handleAssignStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStaff.uid.trim() || !newStaff.email.trim()) return;
    await assignStaffRoleAdmin({
      targetUid: newStaff.uid.trim(),
      email: newStaff.email.trim(),
      displayName: newStaff.displayName.trim() || newStaff.email.split('@')[0],
      role: newStaff.role,
      actor,
    });
    setNewStaff({ uid: '', email: '', displayName: '', role: 'manager' });
    await loadCollections();
    flash('ok', 'Роль сотрудника назначена и зафиксирована в аудите.');
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveSiteSettingsAdmin(settingsForm, actor);
    onSettingsUpdated(settingsForm);
    flash('ok', 'Настройки бренда и провайдеров сохранены.');
  };

  const filteredUsers = useMemo(() => {
    const q = studentQuery.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) => u.email.toLowerCase().includes(q) || u.displayName.toLowerCase().includes(q)
    );
  }, [studentQuery, users]);

  const filteredOrders = useMemo(() => {
    if (orderStatusFilter === 'all') return orders;
    return orders.filter((o) => o.status === orderStatusFilter);
  }, [orderStatusFilter, orders]);

  return (
    <div className="min-h-screen bg-[#FCF6EF] text-[#34201D] flex flex-col lg:flex-row">
      {/* Admin Navigation Sidebar */}
      <aside className="w-full lg:w-64 bg-[#351A19] text-[#F9EFE5] flex flex-col justify-between shrink-0 border-b lg:border-b-0 lg:border-r border-[#C6A16B]/20">
        <div>
          <div className="px-6 py-5 border-b border-[#C6A16B]/20">
            <button type="button" onClick={onBackToSite} className="cursor-pointer">
              <BrandLogo variant="on-dark" customLogoUrl={settings.customLogoUrl} />
            </button>
          </div>

          <div className="px-6 py-4 border-b border-[#C6A16B]/15 space-y-1">
            <p className="text-[11px] uppercase tracking-[0.16em] text-[#E2C18A]">
              Панель управления · {RBAC_PERMISSION_MATRIX[role].labelRu}
            </p>
            <p className="text-xs text-[#F9EFE5]/70 truncate">{firebaseUser?.email}</p>
          </div>

          <nav className="p-3 space-y-1 text-sm">
            {[
              { id: 'overview' as AdminTab, label: 'Обзор и аналитика', icon: BarChart3, show: true },
              {
                id: 'courses' as AdminTab,
                label: 'Курсы и уроки',
                icon: BookOpen,
                show: permissions.canManageCourses,
              },
              {
                id: 'students' as AdminTab,
                label: 'Ученики и доступы',
                icon: Users,
                show: permissions.canManageStudents,
              },
              {
                id: 'orders' as AdminTab,
                label: 'Продажи и возвраты',
                icon: ShoppingBag,
                show: permissions.canManagePayments,
              },
              {
                id: 'marketing' as AdminTab,
                label: 'Промокоды и отзывы',
                icon: Tag,
                show: permissions.canModerateReviews || permissions.canManagePayments,
              },
              {
                id: 'security' as AdminTab,
                label: 'Роли, аудит, настройки',
                icon: Shield,
                show: permissions.canViewAuditLogs,
              },
            ]
              .filter((t) => t.show)
              .map((tab) => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-sm transition-colors cursor-pointer ${
                      activeTab === tab.id
                        ? 'bg-[#541426] text-[#F9EFE5]'
                        : 'text-[#F9EFE5]/78 hover:bg-[#541426]/40'
                    }`}
                  >
                    <Icon className="w-4 h-4 text-[#C6A16B]" />
                    <span>{tab.label}</span>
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
            className="w-full flex items-center gap-2 px-3 py-2 text-xs text-[#F9EFE5]/75 hover:text-[#E2C18A] cursor-pointer"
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
            className="w-full flex items-center gap-2 px-3 py-2 text-xs text-[#E7B8B4] hover:text-[#F9EFE5] cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Выйти</span>
          </button>
        </div>
      </aside>

      {/* Admin Main Content */}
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

        {/* =================================================================
            TAB 1: OVERVIEW & ANALYTICS
        ================================================================= */}
        {activeTab === 'overview' && (
          <div className="space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#49302A]/12">
              <div>
                <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">
                  Академия ZEFIRELLE
                </p>
                <h1 className="font-editorial text-3xl sm:text-4xl text-[#34201D] mt-1">
                  Обзор платформы и финансовая аналитика
                </h1>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void loadCollections()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-[#49302A]/20 hover:bg-[#F7EDE3] rounded-sm cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Обновить</span>
                </button>
                {courses.length === 0 && (
                  <button
                    type="button"
                    onClick={handleSeedAcademy}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-[#541426] text-[#F9EFE5] text-xs font-medium hover:bg-[#76263B] rounded-sm cursor-pointer"
                  >
                    <Database className="w-3.5 h-3.5" />
                    <span>Инициализировать стартовые курсы ZEFIRELLE</span>
                  </button>
                )}
              </div>
            </div>

            {/* KPI Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm space-y-1">
                <p className="text-xs text-[#78645A]">Выручка (оплаченные заказы)</p>
                <p className="font-editorial text-3xl text-[#34201D] tabular-nums">
                  {formatRubles(totalRevenueKopecks)}
                </p>
              </div>
              <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm space-y-1">
                <p className="text-xs text-[#78645A]">Оплаченных заказов / всего</p>
                <p className="font-editorial text-3xl text-[#34201D] tabular-nums">
                  {paidOrders.length} / {orders.length}
                </p>
              </div>
              <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm space-y-1">
                <p className="text-xs text-[#78645A]">Учеников / активных доступов</p>
                <p className="font-editorial text-3xl text-[#34201D] tabular-nums">
                  {users.length} / {activeEnrollmentsCount}
                </p>
              </div>
              <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm space-y-1">
                <p className="text-xs text-[#78645A]">Опубликованных программ</p>
                <p className="font-editorial text-3xl text-[#34201D] tabular-nums">
                  {courses.filter((c) => c.status === 'published').length} / {courses.length}
                </p>
              </div>
            </div>

            {/* Chart */}
            <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 rounded-sm space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-editorial text-2xl text-[#34201D]">
                  Активность и выручка по курсам (₽)
                </h2>
                {courses.length === 0 && (
                  <span className="text-xs text-[#A36A2A]">
                    Нажмите «Инициализировать стартовые курсы ZEFIRELLE» выше
                  </span>
                )}
              </div>
              {revenueChartData.length > 0 ? (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={revenueChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(73,48,42,0.1)" />
                      <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#78645A' }} />
                      <YAxis tick={{ fontSize: 12, fill: '#78645A' }} />
                      <Tooltip />
                      <Bar dataKey="revenueRub" name="Выручка (₽)" fill="#541426" radius={[2, 2, 0, 0]} />
                      <Bar dataKey="students" name="Активные ученики" fill="#C6A16B" radius={[2, 2, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="text-sm text-[#78645A] py-8 text-center">
                  Данные появятся после публикации курсов и оформления первых заказов.
                </p>
              )}
            </div>
          </div>
        )}

        {/* =================================================================
            TAB 2: COURSES, MODULES & LESSONS MANAGEMENT
        ================================================================= */}
        {activeTab === 'courses' && (
          <div className="space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#49302A]/12">
              <div>
                <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">Каталог LMS</p>
                <h1 className="font-editorial text-3xl text-[#34201D] mt-1">
                  Управление курсами, модулями и уроками
                </h1>
              </div>
              <div className="flex flex-wrap gap-2">
                {courses.length === 0 && (
                  <button
                    type="button"
                    onClick={handleSeedAcademy}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-[#541426] text-[#541426] hover:bg-[#541426] hover:text-[#F9EFE5] rounded-sm cursor-pointer"
                  >
                    <Database className="w-3.5 h-3.5" />
                    <span>Заполнить стартовые курсы</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openCourseForEdit(null)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#541426] text-[#F9EFE5] text-xs font-medium hover:bg-[#76263B] rounded-sm cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Создать курс</span>
                </button>
              </div>
            </div>

            {/* Courses Table */}
            <div className="bg-[#FFF9F2] border border-[#49302A]/14 rounded-sm overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#F7EDE3] text-xs uppercase text-[#78645A] border-b border-[#49302A]/12">
                  <tr>
                    <th className="px-5 py-3 font-medium">Название</th>
                    <th className="px-5 py-3 font-medium">Стоимость</th>
                    <th className="px-5 py-3 font-medium">Статус</th>
                    <th className="px-5 py-3 font-medium text-right">Действия</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#49302A]/10">
                  {courses.map((c) => (
                    <tr key={c.id}>
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-[#34201D]">{c.title}</p>
                        <p className="text-xs text-[#78645A]">/{c.slug}</p>
                      </td>
                      <td className="px-5 py-3.5 tabular-nums font-medium">
                        {c.priceKopecks === 0 ? 'Бесплатно' : formatRubles(c.priceKopecks)}
                      </td>
                      <td className="px-5 py-3.5 text-xs">
                        <span
                          className={
                            c.status === 'published'
                              ? 'text-[#476A4F] font-semibold'
                              : 'text-[#A36A2A] font-medium'
                          }
                        >
                          {c.status === 'published'
                            ? 'Опубликован'
                            : c.status === 'draft'
                              ? 'Черновик'
                              : 'Архив'}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right space-x-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openCourseForEdit(c)}
                          className="text-xs text-[#541426] hover:underline cursor-pointer"
                        >
                          Редактировать
                        </button>
                        <button
                          type="button"
                          onClick={() => void loadCurriculum(c.id)}
                          className="text-xs text-[#49302A] hover:underline cursor-pointer"
                        >
                          Модули и уроки
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Course Create / Edit Form */}
            <form
              onSubmit={handleSaveCourse}
              className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 rounded-sm space-y-5"
            >
              <h2 className="font-editorial text-2xl text-[#34201D]">
                {editingCourse ? `Редактирование: ${editingCourse.title}` : 'Создание нового курса'}
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-[#78645A] mb-1">Название курса</label>
                  <input
                    required
                    value={courseForm.title}
                    onChange={(e) => setCourseForm({ ...courseForm, title: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#78645A] mb-1">URL-slug (латиница)</label>
                  <input
                    required
                    value={courseForm.slug}
                    onChange={(e) => setCourseForm({ ...courseForm, slug: e.target.value })}
                    placeholder="avtorskie-cvety"
                    className="w-full px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#78645A] mb-1">Стоимость (₽)</label>
                  <input
                    type="number"
                    min="0"
                    value={courseForm.priceRubles}
                    onChange={(e) => setCourseForm({ ...courseForm, priceRubles: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm tabular-nums"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-[#78645A] mb-1">Статус</label>
                    <select
                      value={courseForm.status}
                      onChange={(e) =>
                        setCourseForm({ ...courseForm, status: e.target.value as CourseStatus })
                      }
                      className="w-full px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                    >
                      <option value="draft">Черновик</option>
                      <option value="published">Опубликован</option>
                      <option value="archived">Архив</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-[#78645A] mb-1">Уровень</label>
                    <select
                      value={courseForm.level}
                      onChange={(e) =>
                        setCourseForm({ ...courseForm, level: e.target.value as CourseLevel })
                      }
                      className="w-full px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                    >
                      <option value="beginner">С нуля</option>
                      <option value="intermediate">Уверенный</option>
                      <option value="master">Мастер</option>
                    </select>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs text-[#78645A] mb-1">Краткий подзаголовок</label>
                <input
                  required
                  value={courseForm.subtitle}
                  onChange={(e) => setCourseForm({ ...courseForm, subtitle: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                />
              </div>

              <div>
                <label className="block text-xs text-[#78645A] mb-1">Подробное описание</label>
                <textarea
                  required
                  rows={3}
                  value={courseForm.description}
                  onChange={(e) => setCourseForm({ ...courseForm, description: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-[#78645A] mb-1">
                    Результаты обучения (по одному на строку)
                  </label>
                  <textarea
                    rows={3}
                    value={courseForm.outcomesText}
                    onChange={(e) => setCourseForm({ ...courseForm, outcomesText: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#78645A] mb-1">Обложка (URL)</label>
                  <input
                    value={courseForm.coverImage}
                    onChange={(e) => setCourseForm({ ...courseForm, coverImage: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                  <label className="block text-xs text-[#78645A] mt-3 mb-1">Срок доступа (дней, 0 = бессрочно)</label>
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
              </div>

              <button
                type="submit"
                className="px-6 py-2.5 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm hover:bg-[#76263B] cursor-pointer"
              >
                {editingCourse ? 'Сохранить курс' : 'Создать курс'}
              </button>
            </form>

            {/* Curriculum Builder for Selected Course */}
            {curriculumCourseId && (
              <div className="bg-[#FFF9F2] border border-[#C6A16B]/50 p-6 rounded-sm space-y-6">
                <h3 className="font-editorial text-2xl text-[#34201D]">
                  Модули и уроки курса: {courses.find((c) => c.id === curriculumCourseId)?.title}
                </h3>

                <form onSubmit={handleAddModule} className="flex gap-2">
                  <input
                    value={newModuleTitle}
                    onChange={(e) => setNewModuleTitle(e.target.value)}
                    placeholder="Название нового модуля..."
                    className="flex-1 px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm cursor-pointer whitespace-nowrap"
                  >
                    Добавить модуль
                  </button>
                </form>

                {currModules.length > 0 && (
                  <form onSubmit={handleAddLesson} className="space-y-3 pt-4 border-t border-[#49302A]/12">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#A98A60]">
                      Добавить урок и защищённый контент
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <select
                        value={newLessonForm.moduleId}
                        onChange={(e) =>
                          setNewLessonForm({ ...newLessonForm, moduleId: e.target.value })
                        }
                        className="px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                      >
                        {currModules.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.title}
                          </option>
                        ))}
                      </select>
                      <input
                        required
                        value={newLessonForm.title}
                        onChange={(e) =>
                          setNewLessonForm({ ...newLessonForm, title: e.target.value })
                        }
                        placeholder="Название урока"
                        className="px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                      />
                      <input
                        type="number"
                        min="1"
                        value={newLessonForm.durationMinutes}
                        onChange={(e) =>
                          setNewLessonForm({ ...newLessonForm, durationMinutes: e.target.value })
                        }
                        placeholder="Длительность (мин)"
                        className="px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm tabular-nums"
                      />
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        value={newLessonForm.videoAssetId}
                        onChange={(e) =>
                          setNewLessonForm({ ...newLessonForm, videoAssetId: e.target.value })
                        }
                        placeholder="Kinescope Video Asset ID"
                        className="flex-1 px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                      />
                      <button
                        type="button"
                        onClick={handleInitVideoUpload}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-[#541426]/40 text-[#541426] hover:bg-[#F7EDE3] rounded-sm whitespace-nowrap cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Создать сессию прямой загрузки Kinescope</span>
                      </button>
                    </div>
                    {uploadSessionMsg && (
                      <p className="text-xs text-[#49302A] bg-[#F7EDE3] p-2.5 rounded-sm">
                        {uploadSessionMsg}
                      </p>
                    )}

                    <textarea
                      rows={3}
                      value={newLessonForm.recipeNotes}
                      onChange={(e) =>
                        setNewLessonForm({ ...newLessonForm, recipeNotes: e.target.value })
                      }
                      placeholder="Технологическая карта, граммовки и конспект урока..."
                      className="w-full px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                    />

                    <div className="flex items-center justify-between gap-4">
                      <label className="inline-flex items-center gap-2 text-xs text-[#49302A] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={newLessonForm.isFreePreview}
                          onChange={(e) =>
                            setNewLessonForm({ ...newLessonForm, isFreePreview: e.target.checked })
                          }
                          className="accent-[#541426]"
                        />
                        <span>Открытый бесплатный урок (Free Preview)</span>
                      </label>
                      <button
                        type="submit"
                        className="px-5 py-2 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm cursor-pointer"
                      >
                        Сохранить урок
                      </button>
                    </div>
                  </form>
                )}

                <div className="text-xs text-[#78645A]">
                  Всего модулей: <span className="tabular-nums font-semibold">{currModules.length}</span> ·
                  Уроков: <span className="tabular-nums font-semibold">{currLessons.length}</span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* =================================================================
            TAB 3: STUDENTS & MANUAL ACCESS MANAGEMENT
        ================================================================= */}
        {activeTab === 'students' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#49302A]/12">
              <div>
                <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">Ученики</p>
                <h1 className="font-editorial text-3xl text-[#34201D] mt-1">
                  Управление учениками и доступами
                </h1>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-[#A18B7C] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={studentQuery}
                  onChange={(e) => setStudentQuery(e.target.value)}
                  placeholder="Поиск по имени или email..."
                  className="w-full pl-9 pr-3 py-2 text-sm bg-[#FFF9F2] border border-[#49302A]/20 rounded-sm"
                />
              </div>
            </div>

            <div className="space-y-4">
              {filteredUsers.map((student) => {
                const studentEnrollments = enrollments.filter((e) => e.userId === student.uid);
                return (
                  <div
                    key={student.uid}
                    className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm space-y-4"
                  >
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div>
                        <p className="font-medium text-[#34201D]">{student.displayName}</p>
                        <p className="text-xs text-[#78645A]">
                          {student.email} · Роль: {student.role} · Статус:{' '}
                          <span
                            className={
                              student.status === 'active'
                                ? 'text-[#476A4F] font-semibold'
                                : 'text-[#8E2534] font-semibold'
                            }
                          >
                            {student.status === 'active' ? 'Активен' : 'Заблокирован'}
                          </span>
                        </p>
                      </div>

                      {permissions.canManagePayments && (
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={grantCourseMap[student.uid] || courses[0]?.id || ''}
                            onChange={(e) =>
                              setGrantCourseMap((prev) => ({
                                ...prev,
                                [student.uid]: e.target.value,
                              }))
                            }
                            className="px-2.5 py-1.5 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm max-w-[220px]"
                          >
                            {courses.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.title}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => void handleGrantStudentAccess(student)}
                            className="px-3 py-1.5 bg-[#541426] text-[#F9EFE5] text-xs rounded-sm hover:bg-[#76263B] cursor-pointer"
                          >
                            Выдать доступ
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await toggleUserBlockAdmin({ user: student, actor });
                              await loadCollections();
                              flash('ok', `Статус пользователя ${student.email} изменён.`);
                            }}
                            className="px-3 py-1.5 border border-[#8E2534]/40 text-[#8E2534] text-xs rounded-sm hover:bg-[#8E2534]/10 cursor-pointer"
                          >
                            {student.status === 'active' ? 'Заблокировать' : 'Разблокировать'}
                          </button>
                        </div>
                      )}
                    </div>

                    {studentEnrollments.length > 0 && (
                      <div className="pt-3 border-t border-[#49302A]/10 flex flex-wrap gap-3 text-xs">
                        {studentEnrollments.map((enr) => (
                          <div
                            key={enr.id}
                            className="flex items-center gap-2 bg-[#FCF6EF] border border-[#49302A]/14 px-3 py-1.5 rounded-sm"
                          >
                            <span>{enr.courseTitle}</span>
                            <span
                              className={
                                enr.status === 'active' ? 'text-[#476A4F] font-semibold' : 'text-[#8E2534]'
                              }
                            >
                              ({enr.status === 'active' ? 'Активен' : 'Отозван'})
                            </span>
                            {permissions.canManagePayments && enr.status === 'active' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await grantOrUpdateEnrollmentAdmin({
                                    userId: enr.userId,
                                    userEmail: enr.userEmail,
                                    courseId: enr.courseId,
                                    courseTitle: enr.courseTitle,
                                    status: 'revoked',
                                    orderId: enr.orderId,
                                    actor,
                                  });
                                  await loadCollections();
                                  flash('ok', 'Доступ отозван и записан в аудит.');
                                }}
                                className="text-[#8E2534] hover:underline ml-1 cursor-pointer"
                              >
                                Отозвать
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* =================================================================
            TAB 4: ORDERS, PAYMENTS & REFUNDS
        ================================================================= */}
        {activeTab === 'orders' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#49302A]/12">
              <div>
                <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">Коммерция</p>
                <h1 className="font-editorial text-3xl text-[#34201D] mt-1">
                  Заказы, платежи и возвраты
                </h1>
              </div>
              <div className="flex items-center gap-1 p-1 bg-[#F7EDE3] border border-[#49302A]/12 rounded-sm">
                {[
                  { id: 'all', label: 'Все' },
                  { id: 'pending', label: 'Ожидают' },
                  { id: 'paid', label: 'Оплачены' },
                  { id: 'refunded', label: 'Возвраты' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setOrderStatusFilter(f.id)}
                    className={`px-3 py-1.5 text-xs rounded-sm transition-colors cursor-pointer ${
                      orderStatusFilter === f.id
                        ? 'bg-[#541426] text-[#F9EFE5]'
                        : 'text-[#78645A] hover:text-[#34201D]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredOrders.length === 0 ? (
              <p className="text-sm text-[#78645A] bg-[#FFF9F2] border border-[#49302A]/14 p-8 rounded-sm">
                Заказов в выбранной категории пока нет.
              </p>
            ) : (
              <div className="bg-[#FFF9F2] border border-[#49302A]/14 rounded-sm overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#F7EDE3] text-xs uppercase text-[#78645A] border-b border-[#49302A]/12">
                    <tr>
                      <th className="px-4 py-3 font-medium">ID / Дата</th>
                      <th className="px-4 py-3 font-medium">Ученик</th>
                      <th className="px-4 py-3 font-medium">Курс</th>
                      <th className="px-4 py-3 font-medium">Сумма</th>
                      <th className="px-4 py-3 font-medium">Статус</th>
                      <th className="px-4 py-3 font-medium text-right">Операции</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#49302A]/10">
                    {filteredOrders.map((ord) => (
                      <tr key={ord.id}>
                        <td className="px-4 py-3.5 text-xs text-[#78645A] tabular-nums">
                          <div className="font-mono text-[#34201D]">{ord.id}</div>
                          <div>{formatMoscowDateTime(ord.createdAt)}</div>
                        </td>
                        <td className="px-4 py-3.5 text-xs">{ord.userEmail}</td>
                        <td className="px-4 py-3.5 text-xs font-medium">{ord.courseTitleSnapshot}</td>
                        <td className="px-4 py-3.5 tabular-nums font-medium">
                          {formatRubles(ord.finalAmountKopecks)}
                        </td>
                        <td className="px-4 py-3.5 text-xs font-semibold">{ord.status}</td>
                        <td className="px-4 py-3.5 text-right space-x-2 whitespace-nowrap">
                          {ord.status === 'pending' && (
                            <button
                              type="button"
                              onClick={async () => {
                                await updateOrderStatusAdmin({
                                  order: ord,
                                  newStatus: 'paid',
                                  actor,
                                });
                                await loadCollections();
                                flash('ok', `Заказ ${ord.id} подтверждён, доступ открыт.`);
                              }}
                              className="px-2.5 py-1.5 bg-[#476A4F] text-[#F9EFE5] text-xs rounded-sm cursor-pointer"
                            >
                              Подтвердить оплату
                            </button>
                          )}
                          {ord.status === 'paid' && (
                            <button
                              type="button"
                              onClick={async () => {
                                await updateOrderStatusAdmin({
                                  order: ord,
                                  newStatus: 'refunded',
                                  actor,
                                });
                                await loadCollections();
                                flash('ok', `Оформлен возврат по заказу ${ord.id}, доступ отозван.`);
                              }}
                              className="px-2.5 py-1.5 border border-[#8E2534]/45 text-[#8E2534] text-xs rounded-sm cursor-pointer"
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
            )}
          </div>
        )}

        {/* =================================================================
            TAB 5: PROMO CODES & REVIEW MODERATION
        ================================================================= */}
        {activeTab === 'marketing' && (
          <div className="space-y-8">
            <div className="pb-5 border-b border-[#49302A]/12">
              <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">Модерация и акции</p>
              <h1 className="font-editorial text-3xl text-[#34201D] mt-1">
                Промокоды и отзывы учеников
              </h1>
            </div>

            {permissions.canManagePayments && (
              <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 rounded-sm space-y-5">
                <h2 className="font-editorial text-2xl">Промокоды</h2>
                <form onSubmit={handleCreatePromo} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <input
                    required
                    value={newPromo.code}
                    onChange={(e) => setNewPromo({ ...newPromo, code: e.target.value.toUpperCase() })}
                    placeholder="ZEFIRELLE15"
                    className="px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                  <input
                    type="number"
                    min="1"
                    max="90"
                    value={newPromo.discountPercent}
                    onChange={(e) => setNewPromo({ ...newPromo, discountPercent: e.target.value })}
                    placeholder="Скидка %"
                    className="px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm tabular-nums"
                  />
                  <input
                    type="number"
                    min="1"
                    value={newPromo.maxUses}
                    onChange={(e) => setNewPromo({ ...newPromo, maxUses: e.target.value })}
                    placeholder="Лимит использований"
                    className="px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm tabular-nums"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm cursor-pointer"
                  >
                    Создать промокод
                  </button>
                </form>

                <div className="divide-y divide-[#49302A]/10">
                  {promoCodes.map((p) => (
                    <div key={p.id} className="py-3 flex items-center justify-between text-sm">
                      <div>
                        <span className="font-mono font-semibold text-[#541426]">{p.code}</span>
                        <span className="text-xs text-[#78645A] ml-3 tabular-nums">
                          -{p.discountPercent}% · Использовано: {p.usedCount} / {p.maxUses}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await togglePromoActiveAdmin(p, actor);
                          await loadCollections();
                        }}
                        className="text-xs text-[#541426] hover:underline cursor-pointer"
                      >
                        {p.isActive ? 'Отключить' : 'Включить'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 rounded-sm space-y-4">
              <h2 className="font-editorial text-2xl">Модерация отзывов</h2>
              {reviews.length === 0 ? (
                <p className="text-sm text-[#78645A]">
                  Отзывов на проверке пока нет. Ученики могут отправлять отзывы из личного кабинета.
                </p>
              ) : (
                <div className="space-y-3">
                  {reviews.map((rev) => (
                    <div
                      key={rev.id}
                      className="p-4 border border-[#49302A]/12 bg-[#FCF6EF] rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="space-y-1">
                        <p className="text-sm font-medium">
                          {rev.authorName} · {rev.courseTitle} ({rev.rating}/5)
                        </p>
                        <p className="text-sm text-[#49302A]">{rev.comment}</p>
                        <p className="text-xs text-[#78645A]">Статус: {rev.status}</p>
                      </div>
                      <div className="flex gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            await moderateReviewAdmin(rev, 'published', actor);
                            await loadCollections();
                            flash('ok', 'Отзыв опубликован на сайте.');
                          }}
                          className="px-3 py-1.5 bg-[#476A4F] text-[#F9EFE5] text-xs rounded-sm cursor-pointer"
                        >
                          Опубликовать
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await moderateReviewAdmin(rev, 'rejected', actor);
                            await loadCollections();
                            flash('ok', 'Отзыв отклонён.');
                          }}
                          className="px-3 py-1.5 border border-[#8E2534]/40 text-[#8E2534] text-xs rounded-sm cursor-pointer"
                        >
                          Отклонить
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* =================================================================
            TAB 6: RBAC, AUDIT LOGS, LEGAL DOCS & BRAND SETTINGS
        ================================================================= */}
        {activeTab === 'security' && (
          <div className="space-y-8">
            <div className="pb-5 border-b border-[#49302A]/12">
              <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">
                Безопасность, соответствие РФ и бренд
              </p>
              <h1 className="font-editorial text-3xl text-[#34201D] mt-1">
                Роли RBAC, аудит, юридические документы и настройки
              </h1>
            </div>

            {/* Brand & Integrations Settings */}
            <form
              onSubmit={handleSaveSettings}
              className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 rounded-sm space-y-4"
            >
              <div className="flex items-center gap-2 text-xs uppercase tracking-[0.16em] text-[#A98A60]">
                <Settings className="w-4 h-4" />
                <span>Настройки бренда и провайдеров</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-[#78645A] mb-1">
                    URL оригинального логотипа ZEFIRELLE (если загружен на хостинг)
                  </label>
                  <input
                    value={settingsForm.customLogoUrl || ''}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, customLogoUrl: e.target.value })
                    }
                    placeholder="/assets/zefirelle-logo.svg"
                    className="w-full px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#78645A] mb-1">Контактный Email</label>
                  <input
                    required
                    value={settingsForm.contactEmail}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, contactEmail: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#78645A] mb-1">Телефон ателье</label>
                  <input
                    value={settingsForm.contactPhone || ''}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, contactPhone: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#78645A] mb-1">Telegram</label>
                  <input
                    value={settingsForm.telegramHandle || ''}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, telegramHandle: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Сохранить настройки ателье</span>
              </button>
            </form>

            {/* Legal Documents Versioned Editor */}
            {legalDraft && (
              <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 rounded-sm space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs uppercase tracking-[0.16em] text-[#A98A60]">
                    <FileText className="w-4 h-4" />
                    <span>Юридические документы (152-ФЗ / 54-ФЗ)</span>
                  </div>
                  <select
                    value={selectedLegalId}
                    onChange={(e) => {
                      setSelectedLegalId(e.target.value);
                      const found = legalDocuments.find((d) => d.id === e.target.value);
                      if (found) setLegalDraft(found);
                    }}
                    className="px-3 py-1.5 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  >
                    {legalDocuments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title} (v{d.version})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    value={legalDraft.title}
                    onChange={(e) => setLegalDraft({ ...legalDraft, title: e.target.value })}
                    className="sm:col-span-2 px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                  <input
                    value={legalDraft.version}
                    onChange={(e) => setLegalDraft({ ...legalDraft, version: e.target.value })}
                    placeholder="Версия"
                    className="px-3 py-2 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                </div>

                <textarea
                  rows={6}
                  value={legalDraft.content}
                  onChange={(e) => setLegalDraft({ ...legalDraft, content: e.target.value })}
                  className="w-full p-3 text-xs leading-relaxed bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                />

                <button
                  type="button"
                  onClick={async () => {
                    await saveLegalDocumentAdmin(legalDraft, actor);
                    await loadCollections();
                    flash('ok', `Документ «${legalDraft.title}» (v${legalDraft.version}) сохранён.`);
                  }}
                  className="px-5 py-2 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm cursor-pointer"
                >
                  Сохранить версию документа
                </button>
              </div>
            )}

            {/* RBAC Matrix & Staff Role Assignment */}
            <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 rounded-sm space-y-5">
              <h2 className="font-editorial text-2xl">Матрица разрешений RBAC</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F7EDE3] text-[#78645A] border-b border-[#49302A]/12">
                    <tr>
                      <th className="px-3 py-2.5">Роль</th>
                      <th className="px-3 py-2.5">2FA</th>
                      <th className="px-3 py-2.5">Курсы</th>
                      <th className="px-3 py-2.5">Ученики</th>
                      <th className="px-3 py-2.5">Финансы</th>
                      <th className="px-3 py-2.5">Аудит</th>
                      <th className="px-3 py-2.5">Роли</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#49302A]/10">
                    {(Object.keys(RBAC_PERMISSION_MATRIX) as RoleType[]).map((rk) => {
                      const p = RBAC_PERMISSION_MATRIX[rk];
                      return (
                        <tr key={rk}>
                          <td className="px-3 py-2.5 font-medium text-[#34201D]">{p.labelRu}</td>
                          <td className="px-3 py-2.5">{p.requires2FA ? 'Обязательно' : '—'}</td>
                          <td className="px-3 py-2.5">{p.canManageCourses ? 'Да' : '—'}</td>
                          <td className="px-3 py-2.5">{p.canManageStudents ? 'Да' : '—'}</td>
                          <td className="px-3 py-2.5">{p.canManagePayments ? 'Да' : '—'}</td>
                          <td className="px-3 py-2.5">{p.canViewAuditLogs ? 'Да' : '—'}</td>
                          <td className="px-3 py-2.5">{p.canManageRoles ? 'Да' : '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {permissions.canManageRoles && (
                <div className="pt-4 border-t border-[#49302A]/12 space-y-4">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#A98A60]">
                    Назначение роли сотруднику (только Суперадминистратор)
                  </p>
                  <form onSubmit={handleAssignStaff} className="grid grid-cols-1 md:grid-cols-5 gap-2.5">
                    <input
                      required
                      value={newStaff.uid}
                      onChange={(e) => setNewStaff({ ...newStaff, uid: e.target.value })}
                      placeholder="Firebase UID"
                      className="px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                    />
                    <input
                      required
                      type="email"
                      value={newStaff.email}
                      onChange={(e) => setNewStaff({ ...newStaff, email: e.target.value })}
                      placeholder="Email"
                      className="px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                    />
                    <input
                      value={newStaff.displayName}
                      onChange={(e) => setNewStaff({ ...newStaff, displayName: e.target.value })}
                      placeholder="Имя"
                      className="px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                    />
                    <select
                      value={newStaff.role}
                      onChange={(e) =>
                        setNewStaff({
                          ...newStaff,
                          role: e.target.value as Exclude<RoleType, 'student'>,
                        })
                      }
                      className="px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                    >
                      <option value="teacher">Преподаватель</option>
                      <option value="moderator">Модератор</option>
                      <option value="manager">Менеджер</option>
                      <option value="admin">Администратор</option>
                      <option value="superadmin">Суперадминистратор</option>
                    </select>
                    <button
                      type="submit"
                      className="px-4 py-2 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm cursor-pointer"
                    >
                      Назначить
                    </button>
                  </form>

                  {staffRoles.length > 0 && (
                    <div className="space-y-2 pt-2">
                      {staffRoles.map((st) => (
                        <div
                          key={st.id}
                          className="flex items-center justify-between text-xs bg-[#FCF6EF] px-3.5 py-2 border border-[#49302A]/12 rounded-sm"
                        >
                          <span>
                            {st.displayName} ({st.email}) — <strong>{st.role}</strong>
                          </span>
                          <button
                            type="button"
                            onClick={async () => {
                              await revokeStaffRoleAdmin(st.uid, st.email, actor);
                              await loadCollections();
                            }}
                            className="text-[#8E2534] hover:underline cursor-pointer"
                          >
                            Отозвать
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Immutable Audit Log */}
            <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 rounded-sm space-y-4">
              <h2 className="font-editorial text-2xl">Неизменяемый журнал аудита (Audit Log)</h2>
              {loading ? (
                <div className="h-24 bg-[#EAD9C9]/40 animate-pulse rounded-sm" />
              ) : auditLogs.length === 0 ? (
                <p className="text-sm text-[#78645A]">Записи аудита появятся после первых административных операций.</p>
              ) : (
                <div className="overflow-x-auto max-h-80 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F7EDE3] text-[#78645A] sticky top-0">
                      <tr>
                        <th className="px-3 py-2">Время (МСК)</th>
                        <th className="px-3 py-2">Инициатор</th>
                        <th className="px-3 py-2">Событие</th>
                        <th className="px-3 py-2">Детали</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#49302A]/10">
                      {auditLogs.map((log) => (
                        <tr key={log.id}>
                          <td className="px-3 py-2.5 whitespace-nowrap tabular-nums text-[#78645A]">
                            {formatMoscowDateTime(log.createdAt)}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">{log.actorEmail}</td>
                          <td className="px-3 py-2.5 font-mono text-[#541426] whitespace-nowrap">
                            {log.action}
                          </td>
                          <td className="px-3 py-2.5 text-[#49302A]">{log.details}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

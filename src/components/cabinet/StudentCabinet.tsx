import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Bell,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Home,
  KeyRound,
  Laptop,
  Link2,
  LogOut,
  Mail,
  MessageSquare,
  Phone,
  Play,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  markNotificationRead,
  subscribeUserNotifications,
  subscribeUserOrders,
  subscribeUserProgress,
  updateOwnProfile,
} from '../../services/firestoreService';
import {
  Course,
  Enrollment,
  formatMoscowDateTime,
  formatRubles,
  formatTimecode,
  LessonOutline,
  LessonProgress,
  NotificationItem,
  Order,
  SiteSettings,
  SupportTicketItem,
} from '../../types/platform';
import { BrandLogo } from '../public/BrandLogo';
import { CoursePlayer } from './CoursePlayer';

export type CabinetSectionId =
  | 'home'
  | 'courses'
  | 'continue'
  | 'progress'
  | 'completed'
  | 'notifications'
  | 'orders'
  | 'profile'
  | 'security'
  | 'settings';

interface StudentCabinetProps {
  courses: Course[];
  enrollments: Enrollment[];
  settings: SiteSettings;
  initialCourseId?: string | null;
  initialLessonId?: string | null;
  onBackToSite: () => void;
  onOpenAdmin: () => void;
  onSelectCourseStorefront: (course: Course) => void;
}

const ORDER_STATUS_LABEL: Record<string, { label: string; tone: string }> = {
  pending: { label: 'Ожидает оплаты', tone: 'text-[#A36A2A]' },
  paid: { label: 'Оплачен', tone: 'text-[#476A4F]' },
  failed: { label: 'Не оплачен', tone: 'text-[#8E2534]' },
  refunded: { label: 'Возврат средств', tone: 'text-[#78645A]' },
  cancelled: { label: 'Отменён', tone: 'text-[#78645A]' },
};

const PROVIDER_LABELS: Record<string, string> = {
  email: 'Email и пароль',
  phone: 'Телефон (SMS OTP)',
  google: 'Google OAuth 2.0',
  yandex: 'Яндекс ID',
  totp_2fa: '2FA TOTP',
};

const NOTIFICATION_KIND_LABEL: Record<string, string> = {
  announcement: 'Объявление ателье',
  new_course: 'Новый курс',
  lesson_update: 'Обновление урока',
  offer: 'Специальное предложение',
  support_reply: 'Ответ поддержки',
  system: 'Системное уведомление',
};

export function StudentCabinet({
  courses,
  enrollments,
  settings,
  initialCourseId,
  initialLessonId,
  onBackToSite,
  onOpenAdmin,
  onSelectCourseStorefront,
}: StudentCabinetProps) {
  const {
    firebaseUser,
    profile,
    permissions,
    linkedIdentities,
    activeSessions,
    loginHistory,
    sendLinkPhoneOtp,
    confirmLinkPhoneOtp,
    sendLinkEmailToken,
    confirmLinkEmailToken,
    linkOAuthProvider,
    revokeDeviceSession,
    revokeAllSessions,
    updateServerProfile,
    getIdToken,
    logout,
    refreshProfile,
  } = useAuth();

  const [activeTab, setActiveTab] = useState<CabinetSectionId>(
    initialCourseId ? 'courses' : 'home'
  );
  const [activeCourseId, setActiveCourseId] = useState<string | null>(initialCourseId || null);
  const [activeLessonId, setActiveLessonId] = useState<string | undefined>(
    initialLessonId || undefined
  );

  const [firestoreOrders, setFirestoreOrders] = useState<Order[]>([]);
  const [firestoreProgress, setFirestoreProgress] = useState<LessonProgress[]>([]);
  const [firestoreNotifications, setFirestoreNotifications] = useState<NotificationItem[]>([]);

  const [serverCourses, setServerCourses] = useState<Course[]>([]);
  const [serverLessons, setServerLessons] = useState<LessonOutline[]>([]);
  const [serverOrders, setServerOrders] = useState<Order[]>([]);
  const [serverEnrollments, setServerEnrollments] = useState<Enrollment[]>([]);
  const [serverProgress, setServerProgress] = useState<LessonProgress[]>([]);
  const [serverNotifications, setServerNotifications] = useState<NotificationItem[]>([]);
  const [supportTickets, setSupportTickets] = useState<SupportTicketItem[]>([]);

  // Profile form state
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [city, setCity] = useState(profile?.city || 'Москва');
  const [bio, setBio] = useState(profile?.bio || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [marketingConsent, setMarketingConsent] = useState(Boolean(profile?.marketingConsent));
  const [profileSaved, setProfileSaved] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordFeedback, setPasswordFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  // Account Linking States
  const [linkPhoneInput, setLinkPhoneInput] = useState('');
  const [linkPhoneCode, setLinkPhoneCode] = useState('');
  const [linkPhoneOtpSent, setLinkPhoneOtpSent] = useState(false);
  const [linkEmailInput, setLinkEmailInput] = useState('');
  const [linkEmailPassword, setLinkEmailPassword] = useState('');
  const [linkEmailToken, setLinkEmailToken] = useState('');
  const [linkEmailTokenSent, setLinkEmailTokenSent] = useState(false);
  const [linkingFeedback, setLinkingFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
    devCode?: string;
  } | null>(null);

  // Settings & Support ticket form
  const [prefAutoplayNext, setPrefAutoplayNext] = useState(true);
  const [prefShowOverlayTips, setPrefShowOverlayTips] = useState(true);
  const [prefEmailDigest, setPrefEmailDigest] = useState(true);
  const [prefSavedMsg, setPrefSavedMsg] = useState<string | null>(null);

  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketCourseId, setTicketCourseId] = useState('');
  const [ticketMessage, setTicketMessage] = useState('');
  const [ticketReplyDrafts, setTicketReplyDrafts] = useState<Record<string, string>>({});
  const [ticketFeedback, setTicketFeedback] = useState<string | null>(null);

  useEffect(() => {
    setDisplayName(profile?.displayName || firebaseUser?.displayName || '');
    setCity(profile?.city || 'Москва');
    setBio(profile?.bio || '');
    setPhone(profile?.phone || '');
    setMarketingConsent(Boolean(profile?.marketingConsent));
  }, [profile, firebaseUser]);

  const fetchServerCabinetData = useCallback(async () => {
    if (!firebaseUser) return;
    try {
      const token = await getIdToken();
      const headers: Record<string, string> = {};
      if (token && token !== 'cookie_session') {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const [overviewRes, ordersRes, progRes] = await Promise.all([
        fetch('/api/v1/cabinet/overview', {
          credentials: 'include',
          headers,
        }),
        fetch(`/api/v1/orders/${encodeURIComponent(firebaseUser.uid)}`, {
          credentials: 'include',
          headers,
        }),
        fetch('/api/v1/learning/progress', {
          credentials: 'include',
          headers,
        }),
      ]);

      if (overviewRes.ok) {
        const ov = (await overviewRes.json()) as {
          courses?: Course[];
          lessons?: LessonOutline[];
          enrollments?: Enrollment[];
          progress?: LessonProgress[];
          orders?: Order[];
          notifications?: NotificationItem[];
          tickets?: SupportTicketItem[];
        };
        if (ov.courses) setServerCourses(ov.courses);
        if (ov.lessons) setServerLessons(ov.lessons);
        if (ov.enrollments) setServerEnrollments(ov.enrollments);
        if (ov.progress) setServerProgress(ov.progress);
        if (ov.orders) setServerOrders(ov.orders);
        if (ov.notifications) setServerNotifications(ov.notifications);
        if (ov.tickets) setSupportTickets(ov.tickets);
        return;
      }

      if (ordersRes.ok) {
        const ordData = (await ordersRes.json()) as {
          orders?: Order[];
          enrollments?: Enrollment[];
        };
        setServerOrders(ordData.orders || []);
        setServerEnrollments(ordData.enrollments || []);
      }

      if (progRes.ok) {
        const progData = (await progRes.json()) as {
          progress?: LessonProgress[];
          notifications?: NotificationItem[];
        };
        setServerProgress(progData.progress || []);
        setServerNotifications(progData.notifications || []);
      }
    } catch {
      // Ignore network errors
    }
  }, [firebaseUser, getIdToken]);

  useEffect(() => {
    if (!firebaseUser) return;
    void fetchServerCabinetData();
    const unsubOrders = subscribeUserOrders(firebaseUser.uid, setFirestoreOrders);
    const unsubProg = subscribeUserProgress(firebaseUser.uid, setFirestoreProgress);
    const unsubNotif = subscribeUserNotifications(firebaseUser.uid, setFirestoreNotifications);
    return () => {
      unsubOrders();
      unsubProg();
      unsubNotif();
    };
  }, [fetchServerCabinetData, firebaseUser]);

  useEffect(() => {
    if (initialCourseId) {
      setActiveCourseId(initialCourseId);
      setActiveLessonId(initialLessonId || undefined);
      setActiveTab('courses');
    }
  }, [initialCourseId, initialLessonId]);

  const mergedCourses = useMemo(() => {
    const map = new Map<string, Course>();
    for (const c of courses) map.set(c.id, c);
    for (const c of serverCourses) map.set(c.id, c);
    return Array.from(map.values()).sort((a, b) => a.position - b.position);
  }, [courses, serverCourses]);

  const combinedEnrollments = useMemo(() => {
    const map = new Map<string, Enrollment>();
    for (const e of enrollments) map.set(`${e.userId}_${e.courseId}`, e);
    for (const e of serverEnrollments) map.set(`${e.userId}_${e.courseId}`, e);
    return Array.from(map.values());
  }, [enrollments, serverEnrollments]);

  const orders = useMemo(() => {
    const map = new Map<string, Order>();
    for (const o of firestoreOrders) map.set(o.id, o);
    for (const o of serverOrders) map.set(o.id, o);
    return Array.from(map.values());
  }, [firestoreOrders, serverOrders]);

  const progressItems = useMemo(() => {
    const map = new Map<string, LessonProgress>();
    for (const p of firestoreProgress) map.set(p.lessonId, p);
    for (const p of serverProgress) map.set(p.lessonId, p);
    return Array.from(map.values());
  }, [firestoreProgress, serverProgress]);

  const notifications = useMemo(() => {
    const map = new Map<string, NotificationItem>();
    for (const n of firestoreNotifications) map.set(n.id, n);
    for (const n of serverNotifications) map.set(n.id, n);
    return Array.from(map.values());
  }, [firestoreNotifications, serverNotifications]);

  const activeEnrollmentSet = useMemo(
    () =>
      new Set(combinedEnrollments.filter((e) => e.status === 'active').map((e) => e.courseId)),
    [combinedEnrollments]
  );

  const progressMap = useMemo(() => {
    const map: Record<string, LessonProgress> = {};
    for (const p of progressItems) map[p.lessonId] = p;
    return map;
  }, [progressItems]);

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const activeCourse = mergedCourses.find((c) => c.id === activeCourseId) || null;
  const enrolledCourses = mergedCourses.filter((c) => activeEnrollmentSet.has(c.id));

  // Build enriched lesson list for "Continue learning" and "Completed lessons"
  const enrolledLessonsWithMeta = useMemo(() => {
    return serverLessons
      .filter((l) => activeEnrollmentSet.has(l.courseId))
      .map((lesson) => {
        const courseObj = mergedCourses.find((c) => c.id === lesson.courseId);
        const prog = progressMap[lesson.id];
        return {
          lesson,
          course: courseObj,
          progress: prog,
          completed: Boolean(prog?.completed),
          lastPositionSeconds: prog?.lastPositionSeconds || 0,
        };
      });
  }, [activeEnrollmentSet, mergedCourses, progressMap, serverLessons]);

  const continueLearningItems = useMemo(() => {
    const inProgress = enrolledLessonsWithMeta.filter(
      (item) => !item.completed && item.lastPositionSeconds > 0
    );
    const nextUnstarted = enrolledLessonsWithMeta.filter(
      (item) => !item.completed && item.lastPositionSeconds === 0
    );
    return [...inProgress, ...nextUnstarted];
  }, [enrolledLessonsWithMeta]);

  const completedLessonItems = useMemo(
    () => enrolledLessonsWithMeta.filter((item) => item.completed),
    [enrolledLessonsWithMeta]
  );

  const openCoursePlayerAtLesson = (courseId: string, lessonId?: string) => {
    setActiveCourseId(courseId);
    setActiveLessonId(lessonId);
    setActiveTab('courses');
  };

  const handleMarkNotificationRead = async (notificationId: string) => {
    try {
      const token = await getIdToken();
      const headers: Record<string, string> = {};
      if (token && token !== 'cookie_session') {
        headers['Authorization'] = `Bearer ${token}`;
      }
      await fetch(`/api/v1/cabinet/notifications/${encodeURIComponent(notificationId)}/read`, {
        method: 'POST',
        credentials: 'include',
        headers,
      });
    } catch {
      // Fallback
    }
    try {
      await markNotificationRead(notificationId);
    } catch {
      // Secondary
    }
    await fetchServerCabinetData();
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setProfileSaved(false);
    setProfileError(null);

    const serverRes = await updateServerProfile({ displayName, city, bio });
    if (!serverRes.ok) {
      setProfileError(serverRes.error || 'Не удалось обновить профиль.');
      return;
    }

    try {
      await updateOwnProfile(firebaseUser.uid, { displayName, phone, marketingConsent });
    } catch {
      // Secondary
    }
    await refreshProfile();
    setProfileSaved(true);
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordFeedback(null);
    try {
      const token = await getIdToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token && token !== 'cookie_session') {
        headers['Authorization'] = `Bearer ${token}`;
      }
      const res = await fetch('/api/v1/auth/password/change', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: { message?: string } };
      if (!res.ok) {
        setPasswordFeedback({
          type: 'err',
          text: data.error?.message || 'Не удалось изменить пароль.',
        });
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setPasswordFeedback({
        type: 'ok',
        text: 'Пароль успешно обновлён. Остальные сессии отозваны.',
      });
    } catch {
      setPasswordFeedback({ type: 'err', text: 'Ошибка соединения с сервером безопасности.' });
    }
  };

  const handleCreateSupportTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setTicketFeedback(null);
    if (!ticketSubject.trim() || !ticketMessage.trim()) return;
    try {
      const token = await getIdToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token && token !== 'cookie_session') {
        headers['Authorization'] = `Bearer ${token}`;
      }
      const res = await fetch('/api/v1/support/tickets', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          subject: ticketSubject.trim(),
          courseId: ticketCourseId || undefined,
          message: ticketMessage.trim(),
        }),
      });
      if (res.ok) {
        setTicketSubject('');
        setTicketMessage('');
        setTicketFeedback('Обращение отправлено кураторам ателье ZEFIRELLE.');
        await fetchServerCabinetData();
      }
    } catch {
      setTicketFeedback('Не удалось отправить обращение.');
    }
  };

  const handleReplySupportTicket = async (ticketId: string) => {
    const body = (ticketReplyDrafts[ticketId] || '').trim();
    if (!body) return;
    try {
      const token = await getIdToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token && token !== 'cookie_session') {
        headers['Authorization'] = `Bearer ${token}`;
      }
      const res = await fetch(
        `/api/v1/support/tickets/${encodeURIComponent(ticketId)}/reply`,
        {
          method: 'POST',
          credentials: 'include',
          headers,
          body: JSON.stringify({ body }),
        }
      );
      if (res.ok) {
        setTicketReplyDrafts((prev) => ({ ...prev, [ticketId]: '' }));
        await fetchServerCabinetData();
      }
    } catch {
      // Ignore
    }
  };

  const handleRequestLinkPhoneOtp = async () => {
    setLinkingFeedback(null);
    const res = await sendLinkPhoneOtp(linkPhoneInput);
    if (!res.ok) {
      setLinkingFeedback({ type: 'err', text: res.error || 'Ошибка отправки SMS-кода.' });
      return;
    }
    setLinkPhoneOtpSent(true);
    if (res.devOtpCode) {
      setLinkPhoneCode(res.devOtpCode);
    }
    setLinkingFeedback({
      type: 'ok',
      text: 'Одноразовый SMS-код отправлен для подтверждения привязки телефона.',
      devCode: res.devOtpCode,
    });
  };

  const handleVerifyLinkPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    setLinkingFeedback(null);
    const res = await confirmLinkPhoneOtp({
      phone: linkPhoneInput,
      code: linkPhoneCode,
    });
    if (!res.ok) {
      setLinkingFeedback({ type: 'err', text: res.error || 'Не удалось привязать телефон.' });
      return;
    }
    setLinkPhoneOtpSent(false);
    setLinkPhoneCode('');
    setLinkingFeedback({
      type: 'ok',
      text: 'Номер телефона успешно подтверждён и привязан к аккаунту.',
    });
  };

  const handleRequestLinkEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setLinkingFeedback(null);
    const res = await sendLinkEmailToken({
      email: linkEmailInput,
      currentPassword: linkEmailPassword,
    });
    if (!res.ok) {
      setLinkingFeedback({ type: 'err', text: res.error || 'Ошибка запроса привязки email.' });
      return;
    }
    setLinkEmailTokenSent(true);
    if (res.devLinkToken) {
      setLinkEmailToken(res.devLinkToken);
    }
    setLinkingFeedback({
      type: 'ok',
      text: 'На указанный email отправлен одноразовый токен подтверждения.',
      devCode: res.devLinkToken,
    });
  };

  const handleVerifyLinkEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setLinkingFeedback(null);
    const res = await confirmLinkEmailToken(linkEmailToken);
    if (!res.ok) {
      setLinkingFeedback({ type: 'err', text: res.error || 'Не удалось подтвердить email.' });
      return;
    }
    setLinkEmailTokenSent(false);
    setLinkEmailPassword('');
    setLinkEmailToken('');
    setLinkingFeedback({
      type: 'ok',
      text: 'Email успешно подтверждён и привязан к аккаунту.',
    });
  };

  const handleLinkOAuth = async (provider: 'google' | 'yandex') => {
    setLinkingFeedback(null);
    const res = await linkOAuthProvider(provider);
    if (!res.ok) {
      setLinkingFeedback({
        type: 'err',
        text:
          res.error ||
          `Не удалось привязать ${provider === 'google' ? 'Google' : 'Яндекс ID'}.`,
      });
      return;
    }
    setLinkingFeedback({
      type: 'ok',
      text: `Аккаунт ${provider === 'google' ? 'Google' : 'Яндекс ID'} успешно привязан.`,
    });
  };

  const navItems: Array<{
    id: CabinetSectionId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: 'home', label: 'Главная', icon: Home },
    { id: 'courses', label: 'Мои курсы', icon: BookOpen, badge: enrolledCourses.length },
    {
      id: 'continue',
      label: 'Продолжить обучение',
      icon: Play,
      badge: continueLearningItems.filter((x) => x.lastPositionSeconds > 0).length || undefined,
    },
    { id: 'progress', label: 'Прогресс обучения', icon: BarChart3 },
    {
      id: 'completed',
      label: 'Завершённые уроки',
      icon: CheckCircle2,
      badge: completedLessonItems.length || undefined,
    },
    { id: 'notifications', label: 'Уведомления', icon: Bell, badge: unreadCount || undefined },
    { id: 'orders', label: 'История покупок', icon: CreditCard },
    { id: 'profile', label: 'Профиль', icon: UserIcon },
    { id: 'security', label: 'Безопасность', icon: ShieldCheck },
    { id: 'settings', label: 'Настройки', icon: Settings },
  ];

  return (
    <div className="min-h-screen bg-[#FCF6EF] text-[#34201D] flex flex-col lg:flex-row">
      {/* Warm Functional 10-Section LMS Sidebar */}
      <aside className="w-full lg:w-68 bg-[#351A19] text-[#F9EFE5] flex flex-col justify-between shrink-0 border-b lg:border-b-0 lg:border-r border-[#C6A16B]/20">
        <div>
          <div className="px-6 py-5 border-b border-[#C6A16B]/20 flex items-center justify-between">
            <button type="button" onClick={onBackToSite} className="cursor-pointer">
              <BrandLogo variant="on-dark" customLogoUrl={settings.customLogoUrl} />
            </button>
          </div>

          <div className="px-6 py-4 border-b border-[#C6A16B]/15">
            <p className="text-[11px] uppercase tracking-[0.16em] text-[#C6A16B]">
              Кабинет ученика
            </p>
            <p className="text-sm font-medium text-[#F9EFE5] truncate mt-1">
              {profile?.displayName || firebaseUser?.email}
            </p>
            <p className="text-xs text-[#F9EFE5]/60 truncate">{firebaseUser?.email}</p>
          </div>

          <nav className="p-3 space-y-0.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isCurrent = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    if (item.id !== 'courses') {
                      setActiveCourseId(null);
                    }
                  }}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 text-xs sm:text-sm rounded-sm transition-colors cursor-pointer ${
                    isCurrent
                      ? 'bg-[#541426] text-[#F9EFE5] font-medium'
                      : 'text-[#F9EFE5]/78 hover:bg-[#541426]/40'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="w-4 h-4 text-[#C6A16B]" />
                    <span>{item.label}</span>
                  </span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="text-xs font-semibold text-[#E2C18A] tabular-nums">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-[#C6A16B]/20 space-y-2">
          {permissions.canAccessAdmin && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="w-full py-2.5 px-3 bg-[#E2C18A] text-[#351A19] text-xs font-semibold rounded-sm hover:bg-[#C6A16B] transition-colors cursor-pointer"
            >
              Перейти в админ-панель
            </button>
          )}
          <button
            type="button"
            onClick={onBackToSite}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs text-[#F9EFE5]/75 hover:text-[#E2C18A] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>На сайт ателье</span>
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
            <span>Выйти из аккаунта</span>
          </button>
        </div>
      </aside>

      {/* Main Student Content Viewport */}
      <main className="flex-1 p-5 sm:p-8 lg:p-10 max-w-6xl w-full mx-auto">
        {/* Course Video Player View when a course is opened */}
        {activeTab === 'courses' && activeCourse ? (
          <CoursePlayer
            course={activeCourse}
            initialLessonId={activeLessonId}
            isEnrolled={activeEnrollmentSet.has(activeCourse.id)}
            progressMap={progressMap}
            onBack={() => setActiveCourseId(null)}
            onOpenCourseCheckout={onSelectCourseStorefront}
            onProgressUpdated={() => void fetchServerCabinetData()}
          />
        ) : activeTab === 'home' ? (
          /* =================================================================
             1. ГЛАВНАЯ (OVERVIEW DASHBOARD)
          ================================================================= */
          <div className="space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#49302A]/12">
              <div>
                <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">
                  Академия ZEFIRELLE
                </p>
                <h1 className="font-editorial text-3xl sm:text-4xl text-[#34201D] mt-1">
                  Добро пожаловать, {profile?.displayName || firebaseUser?.email}
                </h1>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('courses')}
                className="px-4 py-2.5 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm hover:bg-[#76263B] cursor-pointer"
              >
                Открыть мои курсы
              </button>
            </div>

            {/* KPI Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm space-y-1">
                <p className="text-xs text-[#78645A]">Доступных курсов</p>
                <p className="font-editorial text-3xl text-[#34201D] tabular-nums">
                  {enrolledCourses.length}
                </p>
              </div>
              <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm space-y-1">
                <p className="text-xs text-[#78645A]">Завершено уроков</p>
                <p className="font-editorial text-3xl text-[#34201D] tabular-nums">
                  {completedLessonItems.length}
                </p>
              </div>
              <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm space-y-1">
                <p className="text-xs text-[#78645A]">Уроков в процессе</p>
                <p className="font-editorial text-3xl text-[#34201D] tabular-nums">
                  {continueLearningItems.filter((i) => i.lastPositionSeconds > 0).length}
                </p>
              </div>
              <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm space-y-1">
                <p className="text-xs text-[#78645A]">Новых уведомлений</p>
                <p className="font-editorial text-3xl text-[#34201D] tabular-nums">
                  {unreadCount}
                </p>
              </div>
            </div>

            {/* Quick Resume Card */}
            {continueLearningItems.length > 0 && (
              <div className="bg-[#351A19] text-[#F9EFE5] border border-[#C6A16B]/40 p-6 sm:p-7 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-5">
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-2 text-[11px] uppercase tracking-[0.18em] text-[#E2C18A]">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Продолжить с последнего просмотренного места</span>
                  </div>
                  <h2 className="font-editorial text-2xl sm:text-3xl text-[#F9EFE5]">
                    {continueLearningItems[0].lesson.title}
                  </h2>
                  <p className="text-xs text-[#F9EFE5]/75">
                    Курс: {continueLearningItems[0].course?.title} ·{' '}
                    {continueLearningItems[0].lastPositionSeconds > 0
                      ? `Остановились на ${formatTimecode(
                          continueLearningItems[0].lastPositionSeconds
                        )}`
                      : 'Готов к просмотру'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    openCoursePlayerAtLesson(
                      continueLearningItems[0].lesson.courseId,
                      continueLearningItems[0].lesson.id
                    )
                  }
                  className="px-5 py-3 bg-[#E2C18A] text-[#351A19] text-xs font-semibold uppercase tracking-wider rounded-sm hover:bg-[#C6A16B] inline-flex items-center gap-2 shrink-0 cursor-pointer"
                >
                  <Play className="w-4 h-4" />
                  <span>Продолжить урок</span>
                </button>
              </div>
            )}

            {/* Two-column quick view: Active courses & Latest notifications */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 bg-[#FFF9F2] border border-[#49302A]/14 p-6 rounded-sm space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-editorial text-2xl text-[#34201D]">Мои активные курсы</h3>
                  <button
                    type="button"
                    onClick={() => setActiveTab('courses')}
                    className="text-xs text-[#541426] hover:underline cursor-pointer"
                  >
                    Все курсы
                  </button>
                </div>
                {enrolledCourses.length === 0 ? (
                  <p className="text-xs text-[#78645A]">
                    У вас пока нет активных курсов. Перейдите в каталог, чтобы выбрать программу.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {enrolledCourses.map((c) => {
                      const doneCount = progressItems.filter(
                        (p) => p.courseId === c.id && p.completed
                      ).length;
                      const pct =
                        c.lessonsCount > 0
                          ? Math.min(100, Math.round((doneCount / c.lessonsCount) * 100))
                          : 0;
                      return (
                        <div
                          key={c.id}
                          className="p-4 bg-[#FCF6EF] border border-[#49302A]/12 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="space-y-1">
                            <p className="text-sm font-semibold text-[#34201D]">{c.title}</p>
                            <p className="text-xs text-[#78645A] tabular-nums">
                              Пройдено {doneCount} из {c.lessonsCount} уроков ({pct}%)
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => openCoursePlayerAtLesson(c.id)}
                            className="px-3.5 py-2 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm hover:bg-[#76263B] cursor-pointer self-start sm:self-center"
                          >
                            Открыть
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="lg:col-span-5 bg-[#FFF9F2] border border-[#49302A]/14 p-6 rounded-sm space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-editorial text-2xl text-[#34201D]">Последние уведомления</h3>
                  <button
                    type="button"
                    onClick={() => setActiveTab('notifications')}
                    className="text-xs text-[#541426] hover:underline cursor-pointer"
                  >
                    Все ({notifications.length})
                  </button>
                </div>
                <div className="space-y-2.5">
                  {notifications.slice(0, 3).map((n) => (
                    <div
                      key={n.id}
                      className="p-3.5 bg-[#FCF6EF] border border-[#49302A]/12 rounded-sm space-y-1"
                    >
                      <p className="text-xs font-semibold text-[#34201D]">{n.title}</p>
                      <p className="text-xs text-[#78645A] line-clamp-2">{n.body}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : activeTab === 'courses' ? (
          /* =================================================================
             2. МОИ КУРСЫ
          ================================================================= */
          <div className="space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#49302A]/12">
              <div>
                <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">Обучение</p>
                <h1 className="font-editorial text-3xl sm:text-4xl text-[#34201D] mt-1">
                  Мои программы обучения
                </h1>
              </div>
              <button
                type="button"
                onClick={onBackToSite}
                className="px-4 py-2 text-xs font-medium border border-[#49302A]/25 hover:bg-[#F7EDE3] rounded-sm whitespace-nowrap cursor-pointer"
              >
                Каталог всех программ
              </button>
            </div>

            {enrolledCourses.length === 0 ? (
              <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-10 rounded-sm space-y-4">
                <h2 className="font-editorial text-2xl text-[#34201D]">
                  У вас пока нет активных курсов
                </h2>
                <p className="text-sm text-[#78645A] max-w-lg leading-relaxed">
                  Вы можете начать с бесплатного открытого знакомства с ателье ZEFIRELLE или выбрать
                  полную программу по зефирной флористике в каталоге.
                </p>
                <div className="flex flex-wrap gap-3 pt-2">
                  {mergedCourses.slice(0, 2).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => onSelectCourseStorefront(c)}
                      className="px-4 py-2.5 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm hover:bg-[#76263B] cursor-pointer"
                    >
                      {c.priceKopecks === 0 ? `Открыть: ${c.title}` : `Программа: ${c.title}`}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {enrolledCourses.map((course) => {
                  const doneInCourse = progressItems.filter(
                    (p) => p.courseId === course.id && p.completed
                  ).length;
                  const pct =
                    course.lessonsCount > 0
                      ? Math.min(100, Math.round((doneInCourse / course.lessonsCount) * 100))
                      : 0;
                  return (
                    <article
                      key={course.id}
                      className="bg-[#FFF9F2] border border-[#49302A]/14 rounded-sm overflow-hidden flex flex-col justify-between"
                    >
                      <div className="aspect-[16/9] bg-[#EAD9C9] overflow-hidden">
                        <img
                          src={course.coverImage}
                          alt={course.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="p-6 space-y-4">
                        <h3 className="font-editorial text-2xl text-[#34201D] leading-snug">
                          {course.title}
                        </h3>
                        <p className="text-xs text-[#78645A] line-clamp-2">{course.subtitle}</p>
                        <div className="space-y-1.5">
                          <div className="flex justify-between text-xs text-[#78645A]">
                            <span>Завершено уроков</span>
                            <span className="font-medium text-[#34201D] tabular-nums">
                              {doneInCourse} / {course.lessonsCount} ({pct}%)
                            </span>
                          </div>
                          <div className="h-1.5 bg-[#EAD9C9] rounded-full overflow-hidden">
                            <div className="h-full bg-[#541426]" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => openCoursePlayerAtLesson(course.id)}
                          className="w-full py-2.5 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm hover:bg-[#76263B] inline-flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>
                            {doneInCourse > 0 ? 'Продолжить обучение' : 'Начать обучение'}
                          </span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        ) : activeTab === 'continue' ? (
          /* =================================================================
             3. ПРОДОЛЖИТЬ ОБУЧЕНИЕ (RESUME FROM SAVED TIMESTAMP)
          ================================================================= */
          <div className="space-y-6">
            <div className="pb-5 border-b border-[#49302A]/12">
              <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">
                Точки остановки видеоплеера
              </p>
              <h1 className="font-editorial text-3xl text-[#34201D] mt-1">
                Продолжить обучение с последнего места
              </h1>
            </div>

            {continueLearningItems.length === 0 ? (
              <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-8 rounded-sm space-y-3">
                <p className="text-sm text-[#34201D] font-medium">
                  Все доступные уроки уже завершены или курсы ещё не выбраны.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('courses')}
                  className="px-4 py-2 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm cursor-pointer"
                >
                  Перейти к моим курсам
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {continueLearningItems.map(({ lesson, course, lastPositionSeconds }) => (
                  <div
                    key={lesson.id}
                    className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="text-xs text-[#A98A60] font-medium">
                        {course?.title || 'Программа ZEFIRELLE'}
                      </div>
                      <h3 className="font-editorial text-2xl text-[#34201D]">{lesson.title}</h3>
                      <p className="text-xs text-[#78645A]">{lesson.summary}</p>
                      <div className="inline-flex items-center gap-3 text-xs text-[#541426] font-medium pt-1 tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" />
                          <span>Длительность: {lesson.durationMinutes} мин</span>
                        </span>
                        {lastPositionSeconds > 0 && (
                          <span className="px-2 py-0.5 bg-[#541426]/10 rounded-sm">
                            Сохранённая позиция: {formatTimecode(lastPositionSeconds)}
                          </span>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => openCoursePlayerAtLesson(lesson.courseId, lesson.id)}
                      className="px-4 py-2.5 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm hover:bg-[#76263B] inline-flex items-center gap-2 shrink-0 self-start sm:self-center cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>
                        {lastPositionSeconds > 0
                          ? `Продолжить с ${formatTimecode(lastPositionSeconds)}`
                          : 'Начать просмотр'}
                      </span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : activeTab === 'progress' ? (
          /* =================================================================
             4. ПРОГРЕСС ОБУЧЕНИЯ
          ================================================================= */
          <div className="space-y-6">
            <div className="pb-5 border-b border-[#49302A]/12">
              <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">
                Статистика освоения программ
              </p>
              <h1 className="font-editorial text-3xl text-[#34201D] mt-1">Прогресс обучения</h1>
            </div>

            {enrolledCourses.length === 0 ? (
              <p className="text-sm text-[#78645A] bg-[#FFF9F2] border border-[#49302A]/14 p-8 rounded-sm">
                У вас пока нет активных программ для расчёта прогресса.
              </p>
            ) : (
              <div className="space-y-5">
                {enrolledCourses.map((course) => {
                  const courseLessons = serverLessons.filter((l) => l.courseId === course.id);
                  const completedInCourse = courseLessons.filter(
                    (l) => progressMap[l.id]?.completed
                  );
                  const totalCount = courseLessons.length || course.lessonsCount || 1;
                  const pct = Math.min(
                    100,
                    Math.round((completedInCourse.length / totalCount) * 100)
                  );

                  return (
                    <div
                      key={course.id}
                      className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 rounded-sm space-y-4"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <h2 className="font-editorial text-2xl text-[#34201D]">{course.title}</h2>
                          <p className="text-xs text-[#78645A]">
                            Завершено {completedInCourse.length} из {totalCount} уроков
                          </p>
                        </div>
                        <span className="font-editorial text-3xl text-[#541426] tabular-nums">
                          {pct}%
                        </span>
                      </div>

                      <div className="h-2 bg-[#EAD9C9] rounded-full overflow-hidden">
                        <div className="h-full bg-[#541426]" style={{ width: `${pct}%` }} />
                      </div>

                      {courseLessons.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
                          {courseLessons.map((lesson) => {
                            const prog = progressMap[lesson.id];
                            const done = Boolean(prog?.completed);
                            return (
                              <button
                                key={lesson.id}
                                type="button"
                                onClick={() => openCoursePlayerAtLesson(course.id, lesson.id)}
                                className="p-3 bg-[#FCF6EF] border border-[#49302A]/12 hover:border-[#541426] rounded-sm flex items-center justify-between gap-3 text-left cursor-pointer"
                              >
                                <div className="min-w-0">
                                  <p className="text-xs font-medium text-[#34201D] truncate">
                                    {lesson.title}
                                  </p>
                                  <p className="text-[11px] text-[#78645A] tabular-nums">
                                    {done
                                      ? 'Завершён'
                                      : prog?.lastPositionSeconds
                                        ? `Просмотрено до ${formatTimecode(
                                            prog.lastPositionSeconds
                                          )}`
                                        : 'Не начат'}
                                  </p>
                                </div>
                                {done ? (
                                  <CheckCircle2 className="w-4 h-4 text-[#476A4F] shrink-0" />
                                ) : (
                                  <Play className="w-3.5 h-3.5 text-[#541426] shrink-0" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : activeTab === 'completed' ? (
          /* =================================================================
             5. ЗАВЕРШЁННЫЕ УРОКИ
          ================================================================= */
          <div className="space-y-6">
            <div className="pb-5 border-b border-[#49302A]/12">
              <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">
                Архив освоенных техник
              </p>
              <h1 className="font-editorial text-3xl text-[#34201D] mt-1">Завершённые уроки</h1>
            </div>

            {completedLessonItems.length === 0 ? (
              <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-8 rounded-sm space-y-3">
                <p className="text-sm text-[#78645A]">
                  Вы ещё не отметили ни одного урока завершённым. После просмотра видеоурока нажмите
                  «Отметить урок пройденным» в плеере.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('courses')}
                  className="px-4 py-2 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm cursor-pointer"
                >
                  Перейти к урокам
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {completedLessonItems.map(({ lesson, course, progress }) => (
                  <div
                    key={lesson.id}
                    className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="inline-flex items-center gap-2 text-xs text-[#476A4F] font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Урок успешно пройден · {course?.title}</span>
                      </div>
                      <h3 className="font-editorial text-2xl text-[#34201D]">{lesson.title}</h3>
                      <p className="text-xs text-[#78645A]">{lesson.summary}</p>
                      {Boolean(progress?.updatedAt) && (
                        <p className="text-[11px] text-[#A18B7C] tabular-nums">
                          Дата завершения: {formatMoscowDateTime(progress.updatedAt)} МСК
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => openCoursePlayerAtLesson(lesson.courseId, lesson.id)}
                      className="px-4 py-2 border border-[#541426] text-[#541426] hover:bg-[#541426] hover:text-[#F9EFE5] text-xs font-medium rounded-sm shrink-0 self-start sm:self-center cursor-pointer"
                    >
                      Пересмотреть урок и техкарту
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : activeTab === 'notifications' ? (
          /* =================================================================
             6. УВЕДОМЛЕНИЯ
          ================================================================= */
          <div className="space-y-6">
            <div className="pb-5 border-b border-[#49302A]/12">
              <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">События аккаунта</p>
              <h1 className="font-editorial text-3xl text-[#34201D] mt-1">Уведомления</h1>
            </div>

            {notifications.length === 0 ? (
              <p className="text-sm text-[#78645A] bg-[#FFF9F2] border border-[#49302A]/14 p-8 rounded-sm">
                Новых уведомлений пока нет.
              </p>
            ) : (
              <div className="space-y-3">
                {notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`p-5 border rounded-sm flex items-start justify-between gap-4 ${
                      n.isRead
                        ? 'bg-[#FFF9F2] border-[#49302A]/12'
                        : 'bg-[#F7EDE3] border-[#C6A16B]/55'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 bg-[#541426]/10 text-[#541426] font-semibold rounded-sm">
                          {NOTIFICATION_KIND_LABEL[n.kind || 'system'] || 'Уведомление'}
                        </span>
                        {!n.isRead && (
                          <span className="text-[10px] font-semibold text-[#A36A2A]">Новое</span>
                        )}
                      </div>
                      <p className="text-sm font-semibold text-[#34201D] pt-0.5">{n.title}</p>
                      <p className="text-sm text-[#78645A] leading-relaxed">{n.body}</p>
                      <p className="text-[11px] text-[#A18B7C] tabular-nums">
                        {formatMoscowDateTime(n.createdAt)} МСК
                      </p>
                    </div>
                    {!n.isRead && (
                      <button
                        type="button"
                        onClick={() => void handleMarkNotificationRead(n.id)}
                        className="text-xs text-[#541426] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Прочитано
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : activeTab === 'orders' ? (
          /* =================================================================
             7. ИСТОРИЯ ПОКУПОК
          ================================================================= */
          <div className="space-y-6">
            <div className="pb-5 border-b border-[#49302A]/12">
              <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">История операций</p>
              <h1 className="font-editorial text-3xl text-[#34201D] mt-1">История покупок</h1>
            </div>

            {orders.length === 0 ? (
              <p className="text-sm text-[#78645A] bg-[#FFF9F2] border border-[#49302A]/14 p-8 rounded-sm">
                У вас пока нет оформленных заказов.
              </p>
            ) : (
              <div className="bg-[#FFF9F2] border border-[#49302A]/14 rounded-sm overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#F7EDE3] text-xs uppercase tracking-wider text-[#78645A] border-b border-[#49302A]/12">
                    <tr>
                      <th className="px-5 py-3.5 font-medium">Заказ</th>
                      <th className="px-5 py-3.5 font-medium">Программа</th>
                      <th className="px-5 py-3.5 font-medium">Сумма</th>
                      <th className="px-5 py-3.5 font-medium">Промокод</th>
                      <th className="px-5 py-3.5 font-medium">Статус</th>
                      <th className="px-5 py-3.5 font-medium">Дата (МСК)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#49302A]/10">
                    {orders.map((ord) => {
                      const st = ORDER_STATUS_LABEL[ord.status] || {
                        label: ord.status,
                        tone: 'text-[#49302A]',
                      };
                      return (
                        <tr key={ord.id}>
                          <td className="px-5 py-4 text-xs text-[#78645A] tabular-nums">
                            {ord.id}
                          </td>
                          <td className="px-5 py-4 font-medium text-[#34201D]">
                            {ord.courseTitleSnapshot}
                          </td>
                          <td className="px-5 py-4 tabular-nums font-medium">
                            {formatRubles(ord.finalAmountKopecks)}
                          </td>
                          <td className="px-5 py-4 text-xs text-[#78645A]">
                            {ord.promoCodeApplied || '—'}
                          </td>
                          <td className={`px-5 py-4 text-xs font-semibold ${st.tone}`}>
                            {st.label}
                          </td>
                          <td className="px-5 py-4 text-xs text-[#78645A] tabular-nums">
                            {formatMoscowDateTime(ord.createdAt)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : activeTab === 'profile' ? (
          /* =================================================================
             8. ПРОФИЛЬ
          ================================================================= */
          <div className="space-y-8 max-w-3xl">
            <div className="pb-5 border-b border-[#49302A]/12">
              <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">Личные данные</p>
              <h1 className="font-editorial text-3xl text-[#34201D] mt-1">Профиль ученика</h1>
            </div>

            <form
              onSubmit={handleSaveProfile}
              className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 sm:p-7 rounded-sm space-y-5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="prof-email" className="block text-xs text-[#78645A]">
                    Основная электронная почта
                  </label>
                  <input
                    id="prof-email"
                    type="email"
                    disabled
                    value={firebaseUser?.email || ''}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F7EDE3] border border-[#49302A]/15 rounded-sm text-[#78645A]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="prof-name" className="block text-xs text-[#78645A]">
                    Имя и фамилия
                  </label>
                  <input
                    id="prof-name"
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm text-[#34201D]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="prof-city" className="block text-xs text-[#78645A]">
                    Город
                  </label>
                  <input
                    id="prof-city"
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm text-[#34201D]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="prof-phone" className="block text-xs text-[#78645A]">
                    Контактный телефон
                  </label>
                  <input
                    id="prof-phone"
                    type="tel"
                    disabled
                    value={phone || 'Привяжите в разделе «Безопасность»'}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F7EDE3] border border-[#49302A]/15 rounded-sm text-[#78645A]"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="prof-bio" className="block text-xs text-[#78645A]">
                  О себе и кондитерском опыте
                </label>
                <textarea
                  id="prof-bio"
                  rows={3}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Расскажите, какие цветы или десерты вы создаёте..."
                  className="w-full px-3.5 py-2.5 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm text-[#34201D]"
                />
              </div>

              <label className="flex items-start gap-2.5 text-xs text-[#78645A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={marketingConsent}
                  onChange={(e) => setMarketingConsent(e.target.checked)}
                  className="mt-0.5 accent-[#541426]"
                />
                <span>
                  Согласие на получение информационных писем о новых коллекциях и мастер-классах
                  ZEFIRELLE (можно отозвать в любой момент)
                </span>
              </label>

              {profileError && <p className="text-xs text-[#8E2534]">{profileError}</p>}

              <div className="flex items-center gap-4 pt-1">
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm hover:bg-[#76263B] cursor-pointer"
                >
                  Сохранить изменения
                </button>
                {profileSaved && (
                  <span className="inline-flex items-center gap-1.5 text-xs text-[#476A4F]">
                    <Check className="w-4 h-4" /> Данные профиля сохранены
                  </span>
                )}
              </div>
            </form>
          </div>
        ) : activeTab === 'security' ? (
          /* =================================================================
             9. БЕЗОПАСНОСТЬ (PASSWORD, LINKED IDENTITIES, SESSIONS, LOGIN LOG)
          ================================================================= */
          <div className="space-y-8 max-w-4xl">
            <div className="pb-5 border-b border-[#49302A]/12">
              <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">
                Защита учётной записи
              </p>
              <h1 className="font-editorial text-3xl text-[#34201D] mt-1">
                Безопасность, способы входа и активные сессии
              </h1>
            </div>

            {/* Password Change Card */}
            <form
              onSubmit={handleChangePassword}
              className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 sm:p-7 rounded-sm space-y-4"
            >
              <div className="flex items-center gap-2 text-xs uppercase tracking-[0.16em] text-[#A98A60]">
                <KeyRound className="w-4 h-4 text-[#541426]" />
                <span>Смена пароля</span>
              </div>
              <h2 className="font-editorial text-2xl text-[#34201D]">Обновить пароль аккаунта</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-[#78645A] mb-1">Текущий пароль</label>
                  <input
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="w-full px-3.5 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#78645A] mb-1">
                    Новый пароль (мин. 8 символов, буквы и цифры)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full px-3.5 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                </div>
              </div>
              {passwordFeedback && (
                <p
                  className={`text-xs ${
                    passwordFeedback.type === 'ok' ? 'text-[#476A4F]' : 'text-[#8E2534]'
                  }`}
                >
                  {passwordFeedback.text}
                </p>
              )}
              <button
                type="submit"
                className="px-4 py-2 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm hover:bg-[#76263B] cursor-pointer"
              >
                Обновить пароль
              </button>
            </form>

            {/* Account Linking (Phone, Email, Google, Yandex ID) */}
            <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 sm:p-7 rounded-sm space-y-6">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs uppercase tracking-[0.16em] text-[#A98A60]">
                  <Link2 className="w-4 h-4 text-[#541426]" />
                  <span>Привязанные способы входа</span>
                </div>
                <h2 className="font-editorial text-2xl text-[#34201D]">
                  Единый аккаунт без дублирования профилей
                </h2>
                <p className="text-xs text-[#78645A] leading-relaxed">
                  Привяжите телефон, электронную почту, Google и Яндекс ID к вашему профилю.
                  Автоматическое слияние без подтверждения владения обоими способами заблокировано
                  политикой безопасности.
                </p>
              </div>

              {linkingFeedback && (
                <div
                  className={`p-3 rounded-sm text-xs border ${
                    linkingFeedback.type === 'ok'
                      ? 'bg-[#476A4F]/10 border-[#476A4F]/25 text-[#476A4F]'
                      : 'bg-[#8E2534]/10 border-[#8E2534]/25 text-[#8E2534]'
                  }`}
                >
                  <p>{linkingFeedback.text}</p>
                  {linkingFeedback.devCode && (
                    <p className="font-mono text-[11px] text-[#34201D] mt-1">
                      Код подтверждения:{' '}
                      <strong className="select-all text-[#541426]">
                        {linkingFeedback.devCode}
                      </strong>
                    </p>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {linkedIdentities.map((idn) => (
                  <div
                    key={idn.id}
                    className="p-3.5 bg-[#FCF6EF] border border-[#49302A]/14 rounded-sm flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#34201D]">
                        {PROVIDER_LABELS[idn.provider] || idn.provider}
                      </p>
                      <p className="text-xs text-[#78645A] truncate">{idn.providerSubject}</p>
                    </div>
                    <span className="px-2 py-0.5 bg-[#476A4F]/12 text-[#476A4F] text-[10px] font-semibold rounded-sm shrink-0">
                      Привязан
                    </span>
                  </div>
                ))}
              </div>

              <div className="pt-4 border-t border-[#49302A]/10 grid grid-cols-1 md:grid-cols-2 gap-6">
                <form onSubmit={handleVerifyLinkPhone} className="space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#34201D]">
                    <Phone className="w-3.5 h-3.5 text-[#541426]" />
                    <span>Привязать или обновить телефон (SMS OTP)</span>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="tel"
                      value={linkPhoneInput}
                      onChange={(e) => setLinkPhoneInput(e.target.value)}
                      placeholder="+79991234567"
                      className="flex-1 px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                    />
                    <button
                      type="button"
                      onClick={handleRequestLinkPhoneOtp}
                      disabled={!linkPhoneInput.trim()}
                      className="px-3 py-2 bg-[#351A19] text-[#F9EFE5] text-xs rounded-sm hover:bg-[#541426] cursor-pointer disabled:opacity-50"
                    >
                      Выслать SMS
                    </button>
                  </div>
                  {linkPhoneOtpSent && (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        required
                        maxLength={6}
                        value={linkPhoneCode}
                        onChange={(e) => setLinkPhoneCode(e.target.value)}
                        placeholder="6-значный код"
                        className="flex-1 px-3 py-2 text-xs font-mono bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                      />
                      <button
                        type="submit"
                        className="px-3 py-2 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm cursor-pointer"
                      >
                        Подтвердить
                      </button>
                    </div>
                  )}
                </form>

                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#34201D]">
                    <Mail className="w-3.5 h-3.5 text-[#541426]" />
                    <span>Привязать новый Email (с проверкой пароля)</span>
                  </div>
                  {!linkEmailTokenSent ? (
                    <form onSubmit={handleRequestLinkEmail} className="space-y-2">
                      <input
                        type="email"
                        required
                        value={linkEmailInput}
                        onChange={(e) => setLinkEmailInput(e.target.value)}
                        placeholder="Новый email"
                        className="w-full px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                      />
                      <div className="flex gap-2">
                        <input
                          type="password"
                          required
                          value={linkEmailPassword}
                          onChange={(e) => setLinkEmailPassword(e.target.value)}
                          placeholder="Текущий пароль аккаунта"
                          className="flex-1 px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                        />
                        <button
                          type="submit"
                          className="px-3 py-2 bg-[#351A19] text-[#F9EFE5] text-xs rounded-sm hover:bg-[#541426] cursor-pointer"
                        >
                          Выслать токен
                        </button>
                      </div>
                    </form>
                  ) : (
                    <form onSubmit={handleVerifyLinkEmail} className="flex gap-2">
                      <input
                        type="text"
                        required
                        value={linkEmailToken}
                        onChange={(e) => setLinkEmailToken(e.target.value)}
                        placeholder="Одноразовый токен из письма"
                        className="flex-1 px-3 py-2 text-xs font-mono bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                      />
                      <button
                        type="submit"
                        className="px-3 py-2 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm cursor-pointer"
                      >
                        Подтвердить
                      </button>
                    </form>
                  )}
                </div>
              </div>

              <div className="pt-4 border-t border-[#49302A]/10 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => void handleLinkOAuth('google')}
                  className="px-4 py-2 bg-[#FCF6EF] hover:bg-[#F7EDE3] border border-[#49302A]/25 text-xs font-medium text-[#34201D] rounded-sm cursor-pointer"
                >
                  Привязать Google OAuth
                </button>
                <button
                  type="button"
                  onClick={() => void handleLinkOAuth('yandex')}
                  className="px-4 py-2 bg-[#FCF6EF] hover:bg-[#F7EDE3] border border-[#49302A]/25 text-xs font-medium text-[#34201D] rounded-sm cursor-pointer"
                >
                  Привязать Яндекс ID
                </button>
              </div>
            </div>

            {/* Active Sessions & Login History */}
            <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 sm:p-7 rounded-sm space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs uppercase tracking-[0.16em] text-[#A98A60]">
                    <Laptop className="w-4 h-4 text-[#476A4F]" />
                    <span>Активные сессии и устройства</span>
                  </div>
                  <h2 className="font-editorial text-2xl text-[#34201D] mt-1">
                    Контроль подключённых устройств
                  </h2>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void revokeAllSessions(true)}
                    className="px-3 py-2 border border-[#49302A]/25 hover:bg-[#F7EDE3] text-xs text-[#34201D] rounded-sm cursor-pointer"
                  >
                    Завершить другие сессии
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await revokeAllSessions(false);
                      onBackToSite();
                    }}
                    className="px-3 py-2 bg-[#8E2534] hover:bg-[#76263B] text-[#F9EFE5] text-xs font-medium rounded-sm cursor-pointer"
                  >
                    Выйти на всех устройствах
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                {activeSessions.map((ses) => (
                  <div
                    key={ses.sessionId}
                    className="p-4 bg-[#FCF6EF] border border-[#49302A]/14 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-[#34201D]">
                          {ses.deviceLabel}
                        </span>
                        {ses.isCurrent && (
                          <span className="px-2 py-0.5 bg-[#476A4F]/15 text-[#476A4F] text-[10px] font-semibold rounded-sm">
                            Текущая сессия
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#78645A] tabular-nums">
                        IP: {ses.ipAddressMasked} · Последняя активность:{' '}
                        {formatMoscowDateTime(ses.lastActiveAt)} МСК
                      </p>
                    </div>
                    {!ses.isCurrent && (
                      <button
                        type="button"
                        onClick={() => void revokeDeviceSession(ses.sessionId)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#8E2534]/30 text-[#8E2534] hover:bg-[#8E2534]/10 text-xs rounded-sm cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Завершить сессию</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {loginHistory.length > 0 && (
                <div className="pt-4 border-t border-[#49302A]/10 space-y-2.5">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#78645A]">
                    История входов в аккаунт
                  </p>
                  <div className="overflow-x-auto border border-[#49302A]/12 rounded-sm">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#F7EDE3] text-[#78645A] border-b border-[#49302A]/12">
                        <tr>
                          <th className="px-3.5 py-2.5 font-medium">Способ</th>
                          <th className="px-3.5 py-2.5 font-medium">Устройство</th>
                          <th className="px-3.5 py-2.5 font-medium">IP</th>
                          <th className="px-3.5 py-2.5 font-medium">Статус</th>
                          <th className="px-3.5 py-2.5 font-medium">Время (МСК)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#49302A]/10">
                        {loginHistory.slice(0, 10).map((item) => (
                          <tr key={item.id}>
                            <td className="px-3.5 py-2.5 font-medium text-[#34201D]">
                              {PROVIDER_LABELS[item.authMethod] || item.authMethod}
                            </td>
                            <td className="px-3.5 py-2.5 text-[#78645A]">{item.deviceLabel}</td>
                            <td className="px-3.5 py-2.5 font-mono text-[#78645A]">
                              {item.ipAddressMasked}
                            </td>
                            <td className="px-3.5 py-2.5">
                              {item.outcome === 'success' ? (
                                <span className="text-[#476A4F] font-semibold">Успешно</span>
                              ) : (
                                <span className="text-[#8E2534] font-semibold">Отклонено</span>
                              )}
                            </td>
                            <td className="px-3.5 py-2.5 text-[#78645A] tabular-nums">
                              {formatMoscowDateTime(item.createdAt)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          /* =================================================================
             10. НАСТРОЙКИ И ПОДДЕРЖКА АТЕЛЬЕ
          ================================================================= */
          <div className="space-y-8 max-w-4xl">
            <div className="pb-5 border-b border-[#49302A]/12">
              <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">
                Параметры обучения и связь с куратором
              </p>
              <h1 className="font-editorial text-3xl text-[#34201D] mt-1">
                Настройки кабинета и обращения в поддержку
              </h1>
            </div>

            {/* Learning Preferences */}
            <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 rounded-sm space-y-4">
              <h2 className="font-editorial text-2xl text-[#34201D]">Параметры видеоплеера</h2>
              <div className="space-y-3 text-xs text-[#34201D]">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prefAutoplayNext}
                    onChange={(e) => setPrefAutoplayNext(e.target.checked)}
                    className="accent-[#541426]"
                  />
                  <span>Автоматически сохранять секунду остановки при паузе видео</span>
                </label>
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prefShowOverlayTips}
                    onChange={(e) => setPrefShowOverlayTips(e.target.checked)}
                    className="accent-[#541426]"
                  />
                  <span>Показывать всплывающие технологические подсказки шефа поверх видео</span>
                </label>
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prefEmailDigest}
                    onChange={(e) => setPrefEmailDigest(e.target.checked)}
                    className="accent-[#541426]"
                  />
                  <span>Уведомлять об ответах кураторов и новых техкартах в кабинете</span>
                </label>
              </div>
              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setPrefSavedMsg('Настройки обучения сохранены.');
                    setTimeout(() => setPrefSavedMsg(null), 3500);
                  }}
                  className="px-4 py-2 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm cursor-pointer"
                >
                  Сохранить настройки
                </button>
                {prefSavedMsg && <span className="text-xs text-[#476A4F]">{prefSavedMsg}</span>}
              </div>
            </div>

            {/* Support Tickets Section */}
            <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 rounded-sm space-y-6">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs uppercase tracking-[0.16em] text-[#A98A60]">
                  <MessageSquare className="w-4 h-4 text-[#541426]" />
                  <span>Служба заботы и кураторы ZEFIRELLE</span>
                </div>
                <h2 className="font-editorial text-2xl text-[#34201D]">
                  Задать вопрос куратору или службе поддержки
                </h2>
              </div>

              <form onSubmit={handleCreateSupportTicket} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    value={ticketSubject}
                    onChange={(e) => setTicketSubject(e.target.value)}
                    placeholder="Тема вопроса (например: Плотность сиропа на агаре)"
                    className="px-3.5 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  />
                  <select
                    value={ticketCourseId}
                    onChange={(e) => setTicketCourseId(e.target.value)}
                    className="px-3.5 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                  >
                    <option value="">Общий вопрос по обучению</option>
                    {enrolledCourses.map((c) => (
                      <option key={c.id} value={c.id}>
                        Курс: {c.title}
                      </option>
                    ))}
                  </select>
                </div>
                <textarea
                  rows={3}
                  required
                  value={ticketMessage}
                  onChange={(e) => setTicketMessage(e.target.value)}
                  placeholder="Опишите ваш вопрос по рецептуре, доступу или материалам..."
                  className="w-full px-3.5 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                />
                {ticketFeedback && <p className="text-xs text-[#476A4F]">{ticketFeedback}</p>}
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-4 py-2 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm hover:bg-[#76263B] cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Отправить обращение</span>
                </button>
              </form>

              {supportTickets.length > 0 && (
                <div className="space-y-4 pt-4 border-t border-[#49302A]/12">
                  <h3 className="font-editorial text-xl text-[#34201D]">
                    История ваших обращений ({supportTickets.length})
                  </h3>
                  {supportTickets.map((ticket) => (
                    <div
                      key={ticket.id}
                      className="p-4 bg-[#FCF6EF] border border-[#49302A]/14 rounded-sm space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <span className="text-xs font-semibold text-[#34201D]">
                            {ticket.subject}
                          </span>
                          {ticket.courseTitle && (
                            <span className="text-xs text-[#78645A]"> · {ticket.courseTitle}</span>
                          )}
                        </div>
                        <span
                          className={`text-[10px] font-semibold uppercase px-2 py-0.5 rounded-sm ${
                            ticket.status === 'answered'
                              ? 'bg-[#476A4F]/15 text-[#476A4F]'
                              : ticket.status === 'closed'
                                ? 'bg-[#49302A]/10 text-[#78645A]'
                                : 'bg-[#A36A2A]/15 text-[#A36A2A]'
                          }`}
                        >
                          {ticket.status === 'answered'
                            ? 'Получен ответ'
                            : ticket.status === 'closed'
                              ? 'Закрыто'
                              : 'В работе'}
                        </span>
                      </div>

                      <div className="space-y-2">
                        {ticket.messages.map((msg) => (
                          <div
                            key={msg.id}
                            className={`p-3 rounded-sm text-xs ${
                              msg.senderRole === 'admin'
                                ? 'bg-[#541426]/8 border border-[#541426]/20 text-[#34201D]'
                                : 'bg-[#FFF9F2] border border-[#49302A]/10 text-[#34201D]'
                            }`}
                          >
                            <div className="flex justify-between text-[11px] text-[#78645A] mb-1">
                              <span className="font-semibold text-[#541426]">{msg.senderName}</span>
                              <span className="tabular-nums">
                                {formatMoscowDateTime(msg.createdAt)}
                              </span>
                            </div>
                            <p className="leading-relaxed">{msg.body}</p>
                          </div>
                        ))}
                      </div>

                      {ticket.status !== 'closed' && (
                        <div className="flex gap-2 pt-1">
                          <input
                            type="text"
                            value={ticketReplyDrafts[ticket.id] || ''}
                            onChange={(e) =>
                              setTicketReplyDrafts((prev) => ({
                                ...prev,
                                [ticket.id]: e.target.value,
                              }))
                            }
                            placeholder="Написать ответ в диалог..."
                            className="flex-1 px-3 py-1.5 text-xs bg-[#FFF9F2] border border-[#49302A]/20 rounded-sm"
                          />
                          <button
                            type="button"
                            onClick={() => void handleReplySupportTicket(ticket.id)}
                            className="px-3 py-1.5 bg-[#351A19] text-[#F9EFE5] text-xs rounded-sm cursor-pointer"
                          >
                            Ответить
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

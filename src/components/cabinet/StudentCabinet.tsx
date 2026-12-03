import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BookOpen,
  Check,
  CreditCard,
  LogOut,
  Play,
  ShieldCheck,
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
  LessonProgress,
  NotificationItem,
  Order,
  SiteSettings,
} from '../../types/platform';
import { BrandLogo } from '../public/BrandLogo';
import { CoursePlayer } from './CoursePlayer';

type CabinetTab = 'courses' | 'orders' | 'notifications' | 'profile';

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
  const { firebaseUser, profile, permissions, logout, refreshProfile } = useAuth();
  const [activeTab, setActiveTab] = useState<CabinetTab>('courses');
  const [activeCourseId, setActiveCourseId] = useState<string | null>(initialCourseId || null);
  const [activeLessonId, setActiveLessonId] = useState<string | undefined>(initialLessonId || undefined);

  const [orders, setOrders] = useState<Order[]>([]);
  const [progressItems, setProgressItems] = useState<LessonProgress[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [marketingConsent, setMarketingConsent] = useState(Boolean(profile?.marketingConsent));
  const [profileSaved, setProfileSaved] = useState(false);

  useEffect(() => {
    setDisplayName(profile?.displayName || firebaseUser?.displayName || '');
    setPhone(profile?.phone || '');
    setMarketingConsent(Boolean(profile?.marketingConsent));
  }, [profile, firebaseUser]);

  useEffect(() => {
    if (!firebaseUser) return;
    const unsubOrders = subscribeUserOrders(firebaseUser.uid, setOrders);
    const unsubProg = subscribeUserProgress(firebaseUser.uid, setProgressItems);
    const unsubNotif = subscribeUserNotifications(firebaseUser.uid, setNotifications);
    return () => {
      unsubOrders();
      unsubProg();
      unsubNotif();
    };
  }, [firebaseUser]);

  useEffect(() => {
    if (initialCourseId) {
      setActiveCourseId(initialCourseId);
      setActiveLessonId(initialLessonId || undefined);
      setActiveTab('courses');
    }
  }, [initialCourseId, initialLessonId]);

  const activeEnrollmentSet = useMemo(
    () => new Set(enrollments.filter((e) => e.status === 'active').map((e) => e.courseId)),
    [enrollments]
  );

  const progressMap = useMemo(() => {
    const map: Record<string, LessonProgress> = {};
    for (const p of progressItems) map[p.lessonId] = p;
    return map;
  }, [progressItems]);

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const activeCourse = courses.find((c) => c.id === activeCourseId) || null;
  const enrolledCourses = courses.filter((c) => activeEnrollmentSet.has(c.id));

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setProfileSaved(false);
    await updateOwnProfile(firebaseUser.uid, { displayName, phone, marketingConsent });
    await refreshProfile();
    setProfileSaved(true);
  };

  return (
    <div className="min-h-screen bg-[#FCF6EF] text-[#34201D] flex flex-col lg:flex-row">
      {/* Warm Functional LMS Sidebar */}
      <aside className="w-full lg:w-64 bg-[#351A19] text-[#F9EFE5] flex flex-col justify-between shrink-0 border-b lg:border-b-0 lg:border-r border-[#C6A16B]/20">
        <div>
          <div className="px-6 py-5 border-b border-[#C6A16B]/20 flex items-center justify-between">
            <button type="button" onClick={onBackToSite} className="cursor-pointer">
              <BrandLogo variant="on-dark" customLogoUrl={settings.customLogoUrl} />
            </button>
          </div>

          <div className="px-6 py-4 border-b border-[#C6A16B]/15">
            <p className="text-[11px] uppercase tracking-[0.16em] text-[#C6A16B]">Личный кабинет</p>
            <p className="text-sm font-medium text-[#F9EFE5] truncate mt-1">
              {profile?.displayName || firebaseUser?.email}
            </p>
            <p className="text-xs text-[#F9EFE5]/60 truncate">{firebaseUser?.email}</p>
          </div>

          <nav className="p-3 space-y-1">
            <button
              type="button"
              onClick={() => {
                setActiveTab('courses');
                setActiveCourseId(null);
              }}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm rounded-sm transition-colors cursor-pointer ${
                activeTab === 'courses'
                  ? 'bg-[#541426] text-[#F9EFE5]'
                  : 'text-[#F9EFE5]/78 hover:bg-[#541426]/40'
              }`}
            >
              <BookOpen className="w-4 h-4 text-[#C6A16B]" />
              <span>Мои курсы</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('orders');
                setActiveCourseId(null);
              }}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm rounded-sm transition-colors cursor-pointer ${
                activeTab === 'orders'
                  ? 'bg-[#541426] text-[#F9EFE5]'
                  : 'text-[#F9EFE5]/78 hover:bg-[#541426]/40'
              }`}
            >
              <CreditCard className="w-4 h-4 text-[#C6A16B]" />
              <span>Покупки и платежи</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('notifications');
                setActiveCourseId(null);
              }}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 text-sm rounded-sm transition-colors cursor-pointer ${
                activeTab === 'notifications'
                  ? 'bg-[#541426] text-[#F9EFE5]'
                  : 'text-[#F9EFE5]/78 hover:bg-[#541426]/40'
              }`}
            >
              <span className="flex items-center gap-3">
                <Bell className="w-4 h-4 text-[#C6A16B]" />
                <span>Уведомления</span>
              </span>
              {unreadCount > 0 && (
                <span className="text-xs font-semibold text-[#E2C18A] tabular-nums">{unreadCount}</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('profile');
                setActiveCourseId(null);
              }}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm rounded-sm transition-colors cursor-pointer ${
                activeTab === 'profile'
                  ? 'bg-[#541426] text-[#F9EFE5]'
                  : 'text-[#F9EFE5]/78 hover:bg-[#541426]/40'
              }`}
            >
              <UserIcon className="w-4 h-4 text-[#C6A16B]" />
              <span>Профиль и защита</span>
            </button>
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
        {activeTab === 'courses' && activeCourse ? (
          <CoursePlayer
            course={activeCourse}
            initialLessonId={activeLessonId}
            isEnrolled={activeEnrollmentSet.has(activeCourse.id)}
            progressMap={progressMap}
            onBack={() => setActiveCourseId(null)}
            onOpenCourseCheckout={onSelectCourseStorefront}
          />
        ) : activeTab === 'courses' ? (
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
                  {courses.slice(0, 2).map((c) => (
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
                          onClick={() => setActiveCourseId(course.id)}
                          className="w-full py-2.5 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm hover:bg-[#76263B] inline-flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>{doneInCourse > 0 ? 'Продолжить обучение' : 'Начать обучение'}</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        ) : activeTab === 'orders' ? (
          <div className="space-y-6">
            <div className="pb-5 border-b border-[#49302A]/12">
              <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">История операций</p>
              <h1 className="font-editorial text-3xl text-[#34201D] mt-1">Покупки и платежи</h1>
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
                          <td className="px-5 py-4 text-xs text-[#78645A] tabular-nums">{ord.id}</td>
                          <td className="px-5 py-4 font-medium text-[#34201D]">
                            {ord.courseTitleSnapshot}
                          </td>
                          <td className="px-5 py-4 tabular-nums font-medium">
                            {formatRubles(ord.finalAmountKopecks)}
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
        ) : activeTab === 'notifications' ? (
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
                      <p className="text-sm font-semibold text-[#34201D]">{n.title}</p>
                      <p className="text-sm text-[#78645A] leading-relaxed">{n.body}</p>
                      <p className="text-[11px] text-[#A18B7C] tabular-nums">
                        {formatMoscowDateTime(n.createdAt)} МСК
                      </p>
                    </div>
                    {!n.isRead && (
                      <button
                        type="button"
                        onClick={() => void markNotificationRead(n.id)}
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
        ) : (
          <div className="space-y-8 max-w-2xl">
            <div className="pb-5 border-b border-[#49302A]/12">
              <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">Учётная запись</p>
              <h1 className="font-editorial text-3xl text-[#34201D] mt-1">
                Профиль и безопасность
              </h1>
            </div>

            <form
              onSubmit={handleSaveProfile}
              className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 sm:p-7 rounded-sm space-y-5"
            >
              <div className="space-y-1.5">
                <label htmlFor="prof-email" className="block text-xs text-[#78645A]">
                  Электронная почта (подтверждена провайдером входа)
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
                <label htmlFor="prof-phone" className="block text-xs text-[#78645A]">
                  Телефон (необязательно)
                </label>
                <input
                  id="prof-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+7 (999) 000-00-00"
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

              <div className="flex items-center gap-4 pt-2">
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm hover:bg-[#76263B] cursor-pointer"
                >
                  Сохранить изменения
                </button>
                {profileSaved && (
                  <span className="inline-flex items-center gap-1.5 text-xs text-[#476A4F]">
                    <Check className="w-4 h-4" /> Данные обновлены
                  </span>
                )}
              </div>
            </form>

            <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 rounded-sm space-y-3">
              <div className="flex items-center gap-2 text-xs uppercase tracking-[0.16em] text-[#A98A60]">
                <ShieldCheck className="w-4 h-4 text-[#476A4F]" />
                <span>Активная сессия</span>
              </div>
              <p className="text-sm text-[#49302A] leading-relaxed">
                Статус почты:{' '}
                <span className="font-semibold">
                  {firebaseUser?.emailVerified ? 'Подтверждена' : 'Ожидает подтверждения'}
                </span>
                . Доступ к вашим данным и истории платежей изолирован правилами безопасности базы
                данных.
              </p>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

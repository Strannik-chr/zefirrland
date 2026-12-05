import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Clock,
  Lock,
  Play,
  ShieldCheck,
  Sparkles,
  Tag,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  createCourseOrder,
  enrollInFreeCourse,
  fetchCourseCurriculum,
  validateAndCalculatePromo,
} from '../../services/firestoreService';
import {
  Course,
  CourseInfoBlock,
  CourseModule,
  formatRubles,
  LegalDocument,
  LessonOutline,
  Review,
} from '../../types/platform';

interface CourseDetailViewProps {
  course: Course;
  reviews: Review[];
  legalDocuments: LegalDocument[];
  isEnrolled: boolean;
  onBack: () => void;
  onOpenAuth: () => void;
  onOpenCabinetCourse: (courseId: string, lessonId?: string) => void;
  onOpenLegalDoc: (doc: LegalDocument) => void;
  onOpenPaymentReturn?: (mode: 'success' | 'error', orderId: string) => void;
}

const LEVEL_LABELS: Record<Course['level'], string> = {
  beginner: 'С нуля · базовый уровень',
  intermediate: 'Продвинутая флористика',
  master: 'Мастер ателье',
};

export function CourseDetailView({
  course,
  reviews,
  legalDocuments,
  isEnrolled,
  onBack,
  onOpenAuth,
  onOpenCabinetCourse,
  onOpenLegalDoc,
  onOpenPaymentReturn,
}: CourseDetailViewProps) {
  const { firebaseUser, profile, getIdToken } = useAuth();
  const [modules, setModules] = useState<CourseModule[]>([]);
  const [lessons, setLessons] = useState<LessonOutline[]>([]);
  const [infoBlocks, setInfoBlocks] = useState<CourseInfoBlock[]>(course.infoBlocks || []);
  const [galleryImages, setGalleryImages] = useState<string[]>(course.galleryImages || []);
  const [loadingCurriculum, setLoadingCurriculum] = useState(true);

  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<{
    code: string;
    discountPercent: number;
    discountKopecks: number;
    finalKopecks: number;
  } | null>(null);
  const [promoError, setPromoError] = useState<string | null>(null);

  const [agreedToOffer, setAgreedToOffer] = useState(true);
  const [agreedToPd, setAgreedToPd] = useState(true);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutFeedback, setCheckoutFeedback] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    setLoadingCurriculum(true);

    (async () => {
      try {
        const res = await fetch(`/api/v1/cms/courses/${encodeURIComponent(course.id)}`);
        if (res.ok) {
          const data = (await res.json()) as {
            course?: Course;
            modules?: CourseModule[];
            lessons?: LessonOutline[];
          };
          if (mounted && data.modules && data.lessons) {
            setModules(data.modules);
            setLessons(data.lessons);
            setInfoBlocks(
              (data.course?.infoBlocks || course.infoBlocks || [])
                .filter((b) => b.isVisible)
                .sort((a, b) => a.position - b.position)
            );
            setGalleryImages(data.course?.galleryImages || course.galleryImages || []);
            setLoadingCurriculum(false);
            return;
          }
        }
      } catch {
        // Fallback to local/Firestore service
      }

      const fallback = await fetchCourseCurriculum(course.id, false);
      if (!mounted) return;
      setModules(fallback.modules);
      setLessons(fallback.lessons);
      setInfoBlocks((course.infoBlocks || []).filter((b) => b.isVisible));
      setGalleryImages(course.galleryImages || []);
      setLoadingCurriculum(false);
    })();

    return () => {
      mounted = false;
    };
  }, [course.galleryImages, course.id, course.infoBlocks]);

  const handleApplyPromo = async () => {
    setPromoError(null);
    if (!promoInput.trim()) return;

    try {
      const res = await fetch('/api/v1/promos/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: promoInput.trim(),
          courseId: course.id,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          code: string;
          discountPercent: number;
          discountKopecks: number;
          finalKopecks: number;
        };
        setAppliedPromo(data);
        return;
      }
      const errData = (await res.json()) as { error?: { message?: string } };
      if (errData?.error?.message) {
        setAppliedPromo(null);
        setPromoError(errData.error.message);
        return;
      }
    } catch {
      // Fallback to Firestore promo validator
    }

    const res = await validateAndCalculatePromo(promoInput, course.priceKopecks);
    if (!res.valid || !res.promo) {
      setAppliedPromo(null);
      setPromoError(res.reason || 'Промокод не найден');
      return;
    }
    setAppliedPromo({
      code: res.promo.code,
      discountPercent: res.promo.discountPercent,
      discountKopecks: res.discountKopecks,
      finalKopecks: res.finalKopecks,
    });
  };

  const handlePrimaryEnrollment = async () => {
    if (!firebaseUser) {
      onOpenAuth();
      return;
    }
    if (isEnrolled) {
      onOpenCabinetCourse(course.id);
      return;
    }
    if (!agreedToOffer || !agreedToPd) {
      setCheckoutFeedback(
        'Для оформления необходимы согласия с Публичной офертой и Политикой обработки ПДн.'
      );
      return;
    }

    setCheckoutBusy(true);
    setCheckoutFeedback(null);
    try {
      const idToken = await getIdToken();
      const authHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      if (idToken && idToken !== 'cookie_session') {
        authHeaders['Authorization'] = `Bearer ${idToken}`;
      }

      if (course.priceKopecks === 0 || course.isFree) {
        await fetch('/api/v1/cabinet/enroll-free', {
          method: 'POST',
          credentials: 'include',
          headers: authHeaders,
          body: JSON.stringify({ courseId: course.id }),
        }).catch(() => {});

        await enrollInFreeCourse({
          userId: firebaseUser.uid,
          userEmail: firebaseUser.email || profile?.email || '',
          course,
        }).catch(() => {});

        onOpenCabinetCourse(course.id);
        return;
      }

      const finalAmount = appliedPromo ? appliedPromo.finalKopecks : course.priceKopecks;
      const discountAmount = appliedPromo ? appliedPromo.discountKopecks : 0;

      const orderId = await createCourseOrder({
        userId: firebaseUser.uid,
        userEmail: firebaseUser.email || profile?.email || '',
        course,
        amountKopecks: course.priceKopecks,
        discountKopecks: discountAmount,
        finalAmountKopecks: finalAmount,
        promoCodeApplied: appliedPromo?.code,
      });

      const resp = await fetch('/api/payments/create-session', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders,
        body: JSON.stringify({
          orderId,
          courseId: course.id,
          courseTitle: course.title,
          promoCode: appliedPromo?.code,
          returnUrl: window.location.origin,
        }),
      });

      const sessionData = (await resp.json()) as {
        mode?: string;
        confirmationUrl?: string;
        message?: string;
        error?: { message?: string };
      };

      if (!resp.ok) {
        setCheckoutFeedback(
          sessionData.error?.message ||
            'Заказ зарегистрирован в личном кабинете. Ожидается подключение боевого шлюза ЮKassa / CloudPayments.'
        );
        return;
      }

      if (sessionData.mode === 'live' && sessionData.confirmationUrl) {
        window.location.assign(sessionData.confirmationUrl);
        return;
      }

      if (onOpenPaymentReturn) {
        onOpenPaymentReturn('success', orderId);
        return;
      }

      setCheckoutFeedback(
        sessionData.message ||
          `Заказ №${orderId.slice(0, 8)} создан и сохранён в разделе «История покупок» личного кабинета.`
      );
    } catch {
      setCheckoutFeedback('Не удалось инициировать платёжную сессию. Повторите попытку.');
    } finally {
      setCheckoutBusy(false);
    }
  };

  const offerDoc = legalDocuments.find((d) => d.slug === 'public-offer');
  const pdDoc = legalDocuments.find((d) => d.slug === 'privacy-policy');
  const courseReviews = reviews.filter(
    (r) => r.courseId === course.id && r.status === 'published'
  );
  const displayPriceKopecks = appliedPromo ? appliedPromo.finalKopecks : course.priceKopecks;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 space-y-14">
      {/* Breadcrumb Back */}
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.18em] text-[#78645A] hover:text-[#541426] transition-colors cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Вернуться к каталогу программ</span>
      </button>

      {/* Course Hero Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        <div className="lg:col-span-7 space-y-6">
          <div className="inline-flex items-center gap-2 px-3 py-1 bg-[#541426]/8 border border-[#541426]/20 text-[#541426] text-xs font-medium rounded-sm">
            <Sparkles className="w-3.5 h-3.5" />
            <span>{LEVEL_LABELS[course.level]}</span>
          </div>

          <h1 className="font-editorial text-4xl sm:text-5xl text-[#34201D] leading-[1.08]">
            {course.title}
          </h1>

          <p className="text-base sm:text-lg text-[#5E4942] leading-relaxed">{course.subtitle}</p>

          <p className="text-sm text-[#78645A] leading-relaxed">{course.description}</p>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2 border-y border-[#49302A]/12 py-5">
            <div>
              <div className="text-xs text-[#78645A]">Модулей</div>
              <div className="font-editorial text-2xl text-[#34201D] tabular-nums">
                {course.modulesCount}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#78645A]">Видеоуроков</div>
              <div className="font-editorial text-2xl text-[#34201D] tabular-nums">
                {course.lessonsCount}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#78645A]">Длительность</div>
              <div className="font-editorial text-2xl text-[#34201D] tabular-nums">
                {course.durationLabel ||
                  (course.accessDurationDays === 0
                    ? 'Бессрочно'
                    : `${course.accessDurationDays} дней`)}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#78645A]">Преподаватель</div>
              <div className="text-sm font-medium text-[#34201D] mt-1">{course.authorName}</div>
            </div>
          </div>

          {/* Learning Outcomes */}
          <div className="space-y-3">
            <h2 className="font-editorial text-2xl text-[#34201D]">Чему вы научитесь на курсе</h2>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {course.outcomes.map((outcome) => (
                <li
                  key={outcome}
                  className="flex items-start gap-2.5 text-sm text-[#49302A] bg-[#FFF9F2] border border-[#49302A]/10 p-3.5 rounded-sm"
                >
                  <Check className="w-4 h-4 text-[#541426] shrink-0 mt-0.5" />
                  <span>{outcome}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Dynamic Course Information Blocks managed from Admin Panel */}
          {infoBlocks.length > 0 && (
            <div className="space-y-4 pt-4">
              <div className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">
                Подробная информация о программе
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {infoBlocks.map((block) => (
                  <article
                    key={block.id}
                    className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm space-y-2.5"
                  >
                    <h3 className="font-editorial text-xl text-[#34201D]">{block.title}</h3>
                    {block.content && (
                      <p className="text-xs text-[#5E4942] leading-relaxed">{block.content}</p>
                    )}
                    {block.bulletItems && block.bulletItems.length > 0 && (
                      <ul className="space-y-1.5 pt-1">
                        {block.bulletItems.map((item) => (
                          <li
                            key={item}
                            className="flex items-start gap-2 text-xs text-[#49302A]"
                          >
                            <span className="w-1.5 h-1.5 rounded-full bg-[#C6A16B] mt-1.5 shrink-0" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </article>
                ))}
              </div>
            </div>
          )}

          {/* Photo Gallery */}
          {galleryImages.length > 0 && (
            <div className="space-y-3 pt-2">
              <div className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">
                Галерея работ и текстур курса
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {galleryImages.map((imgUrl, idx) => (
                  <div
                    key={`${imgUrl}_${idx}`}
                    className="aspect-[4/3] bg-[#EAD9C9] rounded-sm overflow-hidden border border-[#49302A]/12"
                  >
                    <img
                      src={imgUrl}
                      alt={`${course.title} фото ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Sticky Enrollment & Checkout Card */}
        <aside className="lg:col-span-5 bg-[#FFF9F2] border border-[#C6A16B]/45 rounded-sm p-6 sm:p-7 space-y-6 shadow-sm">
          <div className="aspect-[16/10] rounded-sm overflow-hidden bg-[#EAD9C9]">
            <img
              src={course.coverImage}
              alt={course.title}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>

          <div className="space-y-1">
            <div className="text-xs uppercase tracking-[0.16em] text-[#A98A60]">
              Стоимость участия
            </div>
            <div className="flex items-baseline gap-3">
              <span className="font-editorial text-4xl text-[#34201D] tabular-nums">
                {displayPriceKopecks === 0 ? 'Бесплатно' : formatRubles(displayPriceKopecks)}
              </span>
              {course.oldPriceKopecks && course.oldPriceKopecks > displayPriceKopecks ? (
                <span className="text-sm text-[#A18B7C] line-through tabular-nums">
                  {formatRubles(course.oldPriceKopecks)}
                </span>
              ) : null}
            </div>
          </div>

          {course.priceKopecks > 0 && !isEnrolled && (
            <div className="space-y-2 pt-2 border-t border-[#49302A]/10">
              <label
                htmlFor="promo-code-input"
                className="block text-xs text-[#78645A] font-medium"
              >
                Промокод ателье
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Tag className="w-3.5 h-3.5 text-[#A18B7C] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="promo-code-input"
                    type="text"
                    value={promoInput}
                    onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                    placeholder="Например: ZEFIRELLE10"
                    className="w-full pl-8 pr-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm text-[#34201D] focus:outline-none focus:border-[#541426]"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleApplyPromo}
                  className="px-3.5 py-2 text-xs font-medium border border-[#541426] text-[#541426] hover:bg-[#541426] hover:text-[#F9EFE5] transition-colors rounded-sm cursor-pointer"
                >
                  Применить
                </button>
              </div>
              {appliedPromo && (
                <p className="text-xs text-[#476A4F]">
                  Промокод {appliedPromo.code} активирован: скидка −{appliedPromo.discountPercent}%
                  ({formatRubles(appliedPromo.discountKopecks)})
                </p>
              )}
              {promoError && <p className="text-xs text-[#8E2534]">{promoError}</p>}
            </div>
          )}

          {!isEnrolled && (
            <div className="space-y-2.5 text-xs text-[#78645A]">
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={agreedToOffer}
                  onChange={(e) => setAgreedToOffer(e.target.checked)}
                  className="mt-0.5 accent-[#541426]"
                />
                <span>
                  Принимаю условия{' '}
                  {offerDoc ? (
                    <button
                      type="button"
                      onClick={() => onOpenLegalDoc(offerDoc)}
                      className="underline text-[#541426] hover:text-[#34201D] cursor-pointer"
                    >
                      Публичной оферты
                    </button>
                  ) : (
                    'Публичной оферты'
                  )}
                </span>
              </label>

              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={agreedToPd}
                  onChange={(e) => setAgreedToPd(e.target.checked)}
                  className="mt-0.5 accent-[#541426]"
                />
                <span>
                  Даю согласие на обработку персональных данных согласно{' '}
                  {pdDoc ? (
                    <button
                      type="button"
                      onClick={() => onOpenLegalDoc(pdDoc)}
                      className="underline text-[#541426] hover:text-[#34201D] cursor-pointer"
                    >
                      Политике ПДн (152-ФЗ)
                    </button>
                  ) : (
                    'Политике 152-ФЗ'
                  )}
                </span>
              </label>
            </div>
          )}

          {checkoutFeedback && (
            <div className="p-3.5 bg-[#541426]/8 border border-[#541426]/25 rounded-sm text-xs text-[#541426] leading-relaxed">
              {checkoutFeedback}
            </div>
          )}

          <button
            type="button"
            disabled={checkoutBusy}
            onClick={handlePrimaryEnrollment}
            className="w-full py-3.5 px-5 bg-[#541426] text-[#F9EFE5] text-xs font-semibold uppercase tracking-[0.16em] rounded-sm hover:bg-[#76263B] transition-colors disabled:opacity-60 cursor-pointer"
          >
            {isEnrolled
              ? 'Перейти к обучению в кабинете'
              : course.priceKopecks === 0
                ? 'Получить бесплатный доступ'
                : checkoutBusy
                  ? 'Оформление заказа...'
                  : 'Оформить участие в программе'}
          </button>

          <div className="flex items-center justify-between text-[11px] text-[#78645A] pt-2 border-t border-[#49302A]/10">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#476A4F]" />
              <span>Фискальный чек 54-ФЗ</span>
            </span>
            <span>Карты РФ · СБП · Рассрочка</span>
          </div>
        </aside>
      </div>

      {/* Curriculum Accordion / Module & Lesson Breakdown */}
      <section className="space-y-6 pt-6 border-t border-[#49302A]/12">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">
              Структура обучения
            </p>
            <h2 className="font-editorial text-3xl text-[#34201D] mt-1">
              Модули и уроки программы
            </h2>
          </div>
          <p className="text-xs text-[#78645A]">
            Уроки с пометкой «Открытый урок» доступны для предпросмотра после входа в кабинет.
          </p>
        </div>

        {loadingCurriculum ? (
          <div className="text-sm text-[#78645A] py-8">Загрузка учебной программы...</div>
        ) : (
          <div className="space-y-4">
            {modules.map((mod, modIndex) => {
              const moduleLessons = lessons.filter((l) => l.moduleId === mod.id);
              return (
                <div
                  key={mod.id}
                  className="bg-[#FFF9F2] border border-[#49302A]/14 rounded-sm p-6 space-y-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#49302A]/10">
                    <div>
                      <span className="text-[11px] uppercase tracking-[0.16em] text-[#A98A60] tabular-nums">
                        Модуль 0{modIndex + 1}
                      </span>
                      <h3 className="font-editorial text-2xl text-[#34201D]">{mod.title}</h3>
                    </div>
                    <span className="text-xs text-[#78645A] tabular-nums">
                      {moduleLessons.length} ур.
                    </span>
                  </div>

                  {mod.description && <p className="text-xs text-[#78645A]">{mod.description}</p>}

                  <div className="divide-y divide-[#49302A]/10">
                    {moduleLessons.map((lesson) => {
                      const canOpen = isEnrolled || lesson.isFreePreview;
                      return (
                        <div
                          key={lesson.id}
                          className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-2.5">
                              <span className="text-sm font-medium text-[#34201D]">
                                {lesson.title}
                              </span>
                              {lesson.isFreePreview && (
                                <span className="px-2 py-0.5 text-[10px] uppercase tracking-wider bg-[#476A4F]/12 text-[#476A4F] font-semibold rounded-sm">
                                  Открытый урок
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-[#78645A]">{lesson.summary}</p>
                          </div>

                          <div className="flex items-center gap-4 shrink-0">
                            <span className="inline-flex items-center gap-1 text-xs text-[#78645A] tabular-nums">
                              <Clock className="w-3.5 h-3.5" />
                              <span>{lesson.durationMinutes} мин</span>
                            </span>

                            {canOpen ? (
                              <button
                                type="button"
                                onClick={() =>
                                  firebaseUser
                                    ? onOpenCabinetCourse(course.id, lesson.id)
                                    : onOpenAuth()
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#541426] text-[#F9EFE5] rounded-sm hover:bg-[#76263B] transition-colors cursor-pointer"
                              >
                                <Play className="w-3 h-3" />
                                <span>Смотреть урок</span>
                              </button>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-xs text-[#A18B7C]">
                                <Lock className="w-3.5 h-3.5" />
                                <span>В полном курсе</span>
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Course Verified Student Reviews */}
      {courseReviews.length > 0 && (
        <section className="space-y-5 pt-6 border-t border-[#49302A]/12">
          <h2 className="font-editorial text-3xl text-[#34201D]">Отзывы учениц программы</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {courseReviews.map((rev) => (
              <div
                key={rev.id}
                className="bg-[#FFF9F2] border border-[#49302A]/14 p-5 rounded-sm space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <div className="text-sm font-semibold text-[#34201D]">{rev.authorName}</div>
                  <div className="text-xs text-[#C6A16B]">{'★'.repeat(rev.rating)}</div>
                </div>
                <p className="text-xs text-[#5E4942] leading-relaxed">«{rev.text}»</p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

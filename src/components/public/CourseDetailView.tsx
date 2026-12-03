import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Clock,
  FileText,
  Lock,
  Play,
  ShieldCheck,
  Tag,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { INITIAL_SEED_COURSES } from '../../data/brandCatalog';
import {
  createPendingOrder,
  enrollInFreeCourse,
  fetchCourseCurriculum,
  lookupPromoCode,
  recordUserConsent,
} from '../../services/firestoreService';
import {
  Course,
  CourseModule,
  formatRubles,
  LegalDocument,
  LessonOutline,
  levelLabelRu,
  PromoCode,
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
}

export function CourseDetailView({
  course,
  reviews,
  legalDocuments,
  isEnrolled,
  onBack,
  onOpenAuth,
  onOpenCabinetCourse,
  onOpenLegalDoc,
}: CourseDetailViewProps) {
  const { firebaseUser, permissions, getIdToken } = useAuth();
  const [modules, setModules] = useState<CourseModule[]>([]);
  const [lessons, setLessons] = useState<LessonOutline[]>([]);
  const [loadingSyllabus, setLoadingSyllabus] = useState(true);

  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<PromoCode | null>(null);
  const [promoMessage, setPromoMessage] = useState<string | null>(null);

  const [provider, setProvider] = useState<'yookassa' | 'tbank'>('yookassa');
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false);
  const [acceptedOffer, setAcceptedOffer] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [checkoutNotice, setCheckoutNotice] = useState<{
    orderId: string;
    message: string;
    checkoutUrl: string | null;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoadingSyllabus(true);
    fetchCourseCurriculum(course.id, permissions.canAccessAdmin)
      .then((res) => {
        if (!active) return;
        if (res.modules.length > 0) {
          setModules(res.modules);
          setLessons(res.lessons);
        } else {
          // Graceful fallback to initial bundle preview if admin has not seeded Firestore yet
          const fallback = INITIAL_SEED_COURSES.find((b) => b.course.id === course.id);
          if (fallback) {
            setModules(fallback.modules);
            setLessons(fallback.lessons);
          }
        }
      })
      .catch(() => {
        const fallback = INITIAL_SEED_COURSES.find((b) => b.course.id === course.id);
        if (active && fallback) {
          setModules(fallback.modules);
          setLessons(fallback.lessons);
        }
      })
      .finally(() => {
        if (active) setLoadingSyllabus(false);
      });
    return () => {
      active = false;
    };
  }, [course.id, permissions.canAccessAdmin]);

  const basePrice = course.priceKopecks;
  const discountKopecks = appliedPromo
    ? Math.floor((basePrice * appliedPromo.discountPercent) / 100)
    : 0;
  const finalPrice = basePrice - discountKopecks;

  const courseReviews = reviews.filter((r) => r.courseId === course.id);

  const handleApplyPromo = async () => {
    setPromoMessage(null);
    if (!firebaseUser) {
      setPromoMessage('Войдите в аккаунт для проверки промокода.');
      return;
    }
    const found = await lookupPromoCode(promoInput);
    if (!found) {
      setAppliedPromo(null);
      setPromoMessage('Промокод не найден или срок его действия истёк.');
      return;
    }
    setAppliedPromo(found);
    setPromoMessage(`Применена скидка ${found.discountPercent}% (${found.code}).`);
  };

  const handlePurchaseOrEnroll = async () => {
    setErrorMsg(null);
    setCheckoutNotice(null);

    if (!firebaseUser) {
      onOpenAuth();
      return;
    }
    if (!acceptedPrivacy || !acceptedOffer) {
      setErrorMsg('Подтвердите согласие на обработку персональных данных и условия публичной оферты.');
      return;
    }

    setSubmitting(true);
    try {
      await Promise.all([
        recordUserConsent(firebaseUser.uid, 'privacy-policy', '1.0-draft'),
        recordUserConsent(firebaseUser.uid, 'public-offer', '1.0-draft'),
      ]);

      if (course.priceKopecks === 0) {
        await enrollInFreeCourse({
          userId: firebaseUser.uid,
          userEmail: firebaseUser.email || '',
          course,
        });
        onOpenCabinetCourse(course.id);
        return;
      }

      const { orderId, finalAmountKopecks } = await createPendingOrder({
        userId: firebaseUser.uid,
        userEmail: firebaseUser.email || '',
        course,
        promo: appliedPromo,
        provider,
      });

      const idToken = await getIdToken();
      const resp = await fetch('/api/payments/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({
          orderId,
          courseId: course.id,
          courseTitle: course.title,
          amountKopecks: finalAmountKopecks,
          provider,
        }),
      });

      const data = (await resp.json()) as {
        checkoutUrl?: string | null;
        message?: string;
        error?: { message?: string };
      };

      if (!resp.ok) {
        throw new Error(data.error?.message || 'Ошибка создания платёжной сессии.');
      }

      setCheckoutNotice({
        orderId,
        checkoutUrl: data.checkoutUrl || null,
        message:
          data.message ||
          'Заказ создан. После подтверждения оплаты платёжным сервером доступ откроется в личном кабинете.',
      });
    } catch (error) {
      console.error('Checkout error:', error);
      setErrorMsg(
        'Не удалось оформить заказ. Убедитесь, что курс опубликован в базе данных (администратор может инициализировать каталог в панели управления).'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FCF6EF] text-[#34201D] pt-24 pb-24">
      <div className="max-w-7xl mx-auto px-5 sm:px-8">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-[13px] text-[#78645A] hover:text-[#541426] transition-colors mb-8 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Вернуться к каталогу ателье</span>
        </button>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
          {/* Left Content Column */}
          <div className="lg:col-span-8 space-y-12">
            {/* Editorial Course Header */}
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-2 text-[12px] text-[#A98A60] uppercase tracking-[0.16em]">
                <span>{levelLabelRu(course.level)}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{course.modulesCount} модулей</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{course.lessonsCount} уроков</span>
              </div>

              <h1 className="font-editorial text-[clamp(2.2rem,4vw,3.3rem)] leading-[1.08] font-normal text-[#34201D]">
                {course.title}
              </h1>

              <p className="text-[17px] leading-[1.65] text-[#78645A]">{course.subtitle}</p>

              <div className="overflow-hidden rounded-[2px] border border-[#49302A]/14 aspect-[16/10] bg-[#EAD9C9]">
                <img
                  src={course.coverImage}
                  alt={course.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover object-center"
                />
              </div>
            </div>

            {/* Description & Outcomes */}
            <div className="space-y-6 pt-2">
              <h2 className="font-editorial text-3xl text-[#34201D]">О программе курса</h2>
              <p className="text-[15px] leading-[1.78] text-[#49302A] whitespace-pre-line">
                {course.description}
              </p>

              {course.outcomes.length > 0 && (
                <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-7 rounded-sm space-y-4">
                  <h3 className="font-editorial text-2xl text-[#34201D]">
                    Результаты обучения
                  </h3>
                  <ul className="space-y-3">
                    {course.outcomes.map((item) => (
                      <li key={item} className="flex items-start gap-3 text-[14px] leading-relaxed text-[#49302A]">
                        <Check className="w-4 h-4 text-[#A98A60] shrink-0 mt-1" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {course.materialsSummary && (
                <div className="flex items-start gap-3.5 p-5 border border-[#49302A]/14 bg-[#F7EDE3]/70 rounded-sm">
                  <FileText className="w-5 h-5 text-[#541426] shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="text-[13px] font-semibold text-[#34201D]">
                      Дополнительные материалы и технологические карты
                    </p>
                    <p className="text-[14px] text-[#78645A] leading-relaxed">
                      {course.materialsSummary}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Syllabus Modules & Lessons */}
            <div className="space-y-6">
              <h2 className="font-editorial text-3xl text-[#34201D]">Программа и модули</h2>

              {loadingSyllabus ? (
                <div className="space-y-3">
                  <div className="h-20 bg-[#EAD9C9]/45 rounded-sm animate-pulse" />
                  <div className="h-20 bg-[#EAD9C9]/45 rounded-sm animate-pulse" />
                </div>
              ) : (
                <div className="space-y-5">
                  {modules.map((mod) => {
                    const modLessons = lessons.filter((l) => l.moduleId === mod.id);
                    return (
                      <div
                        key={mod.id}
                        className="border border-[#49302A]/14 bg-[#FFF9F2] rounded-sm overflow-hidden"
                      >
                        <div className="px-6 py-5 border-b border-[#49302A]/10 bg-[#F7EDE3]/60">
                          <h3 className="font-editorial text-2xl text-[#34201D]">{mod.title}</h3>
                          {mod.description && (
                            <p className="text-[13px] text-[#78645A] mt-1">{mod.description}</p>
                          )}
                        </div>
                        <ul className="divide-y divide-[#49302A]/10">
                          {modLessons.map((les) => {
                            const canPreview = les.isFreePreview || isEnrolled;
                            return (
                              <li
                                key={les.id}
                                className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                              >
                                <div className="space-y-0.5">
                                  <div className="flex items-center gap-2.5">
                                    {canPreview ? (
                                      <Play className="w-3.5 h-3.5 text-[#541426] shrink-0" />
                                    ) : (
                                      <Lock className="w-3.5 h-3.5 text-[#A18B7C] shrink-0" />
                                    )}
                                    <span className="text-[14px] font-medium text-[#34201D]">
                                      {les.title}
                                    </span>
                                  </div>
                                  {les.summary && (
                                    <p className="text-[13px] text-[#78645A] pl-6">{les.summary}</p>
                                  )}
                                </div>
                                <div className="flex items-center gap-4 pl-6 sm:pl-0 shrink-0">
                                  <span className="text-[12px] text-[#78645A] tabular-nums">
                                    {les.durationMinutes} мин
                                  </span>
                                  {canPreview && (
                                    <button
                                      type="button"
                                      onClick={() => onOpenCabinetCourse(course.id, les.id)}
                                      className="text-[12px] font-medium text-[#541426] hover:underline whitespace-nowrap cursor-pointer"
                                    >
                                      {isEnrolled ? 'Открыть урок' : 'Открытый урок'}
                                    </button>
                                  )}
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Author & Verified Course Reviews */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-[#49302A]/12">
              <div className="space-y-2">
                <p className="text-[11px] tracking-[0.18em] uppercase text-[#A98A60]">Автор программы</p>
                <h3 className="font-editorial text-2xl text-[#34201D]">{course.authorName}</h3>
                {course.authorTitle && (
                  <p className="text-[14px] text-[#78645A]">{course.authorTitle}</p>
                )}
              </div>
              <div className="space-y-2">
                <p className="text-[11px] tracking-[0.18em] uppercase text-[#A98A60]">Отзывы по курсу</p>
                {courseReviews.length === 0 ? (
                  <p className="text-[14px] text-[#78645A]">
                    Отзывы появятся после завершения курса первыми учениками и проверки модератором.
                  </p>
                ) : (
                  <p className="text-[14px] text-[#34201D] tabular-nums">
                    Опубликовано проверенных отзывов: {courseReviews.length}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Right Sticky Purchase / Access Module */}
          <aside className="lg:col-span-4 lg:sticky lg:top-24">
            <div className="bg-[#FFF9F2] border border-[#49302A]/16 p-7 rounded-sm space-y-6">
              <div className="space-y-1">
                <p className="text-[11px] tracking-[0.2em] uppercase text-[#A98A60]">
                  {isEnrolled ? 'Доступ открыт' : 'Условия участия'}
                </p>
                <div className="flex items-baseline gap-3">
                  <span className="font-editorial text-[36px] leading-none text-[#34201D] tabular-nums">
                    {finalPrice === 0 ? 'Бесплатно' : formatRubles(finalPrice)}
                  </span>
                  {discountKopecks > 0 && (
                    <span className="text-sm text-[#A18B7C] line-through tabular-nums">
                      {formatRubles(basePrice)}
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-2.5 text-[13px] text-[#49302A] border-y border-[#49302A]/10 py-4">
                <div className="flex items-center justify-between">
                  <span className="text-[#78645A] inline-flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#A98A60]" /> Срок доступа
                  </span>
                  <span className="font-medium tabular-nums">
                    {course.accessDurationDays === 0
                      ? 'Бессрочно'
                      : `${course.accessDurationDays} дней`}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#78645A]">Уровень</span>
                  <span className="font-medium">{levelLabelRu(course.level)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#78645A]">Защита платежа</span>
                  <span className="font-medium inline-flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#476A4F]" /> 54-ФЗ / Hosted
                  </span>
                </div>
              </div>

              {isEnrolled ? (
                <button
                  type="button"
                  onClick={() => onOpenCabinetCourse(course.id)}
                  className="w-full py-3.5 bg-[#541426] text-[#F9EFE5] text-sm font-medium hover:bg-[#76263B] transition-colors rounded-sm cursor-pointer"
                >
                  Перейти к обучению в кабинете
                </button>
              ) : (
                <div className="space-y-4">
                  {/* Promo Code Input for Paid Courses */}
                  {course.priceKopecks > 0 && (
                    <div className="space-y-2">
                      <label htmlFor="promo-code" className="block text-[12px] text-[#78645A]">
                        Промокод (если есть)
                      </label>
                      <div className="flex gap-2">
                        <div className="relative flex-1">
                          <Tag className="w-3.5 h-3.5 text-[#A18B7C] absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            id="promo-code"
                            type="text"
                            value={promoInput}
                            onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                            placeholder="ZEFIRELLE10"
                            className="w-full pl-8 pr-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm text-[#34201D]"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={handleApplyPromo}
                          className="px-3.5 py-2 text-xs font-medium border border-[#49302A]/25 hover:bg-[#F7EDE3] rounded-sm whitespace-nowrap cursor-pointer"
                        >
                          Применить
                        </button>
                      </div>
                      {promoMessage && (
                        <p className="text-[12px] text-[#541426]">{promoMessage}</p>
                      )}
                    </div>
                  )}

                  {/* Payment Provider Selector */}
                  {course.priceKopecks > 0 && (
                    <div className="space-y-1.5">
                      <span className="block text-[12px] text-[#78645A]">Платёжный шлюз (РФ)</span>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setProvider('yookassa')}
                          className={`py-2 px-3 text-xs font-medium rounded-sm border transition-colors cursor-pointer ${
                            provider === 'yookassa'
                              ? 'bg-[#541426] text-[#F9EFE5] border-[#541426]'
                              : 'bg-[#FCF6EF] text-[#49302A] border-[#49302A]/20 hover:bg-[#F7EDE3]'
                          }`}
                        >
                          ЮKassa
                        </button>
                        <button
                          type="button"
                          onClick={() => setProvider('tbank')}
                          className={`py-2 px-3 text-xs font-medium rounded-sm border transition-colors cursor-pointer ${
                            provider === 'tbank'
                              ? 'bg-[#541426] text-[#F9EFE5] border-[#541426]'
                              : 'bg-[#FCF6EF] text-[#49302A] border-[#49302A]/20 hover:bg-[#F7EDE3]'
                          }`}
                        >
                          Т-Банк
                        </button>
                      </div>
                    </div>
                  )}

                  {/* 152-FZ Legal Consents */}
                  <div className="space-y-2.5 text-[12px] text-[#78645A]">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={acceptedPrivacy}
                        onChange={(e) => setAcceptedPrivacy(e.target.checked)}
                        className="mt-0.5 accent-[#541426]"
                      />
                      <span>
                        Согласен(на) с{' '}
                        <button
                          type="button"
                          onClick={() => {
                            const doc = legalDocuments.find((d) => d.slug === 'privacy-policy');
                            if (doc) onOpenLegalDoc(doc);
                          }}
                          className="text-[#541426] underline cursor-pointer"
                        >
                          Политикой обработки ПДн (152-ФЗ)
                        </button>
                      </span>
                    </label>
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={acceptedOffer}
                        onChange={(e) => setAcceptedOffer(e.target.checked)}
                        className="mt-0.5 accent-[#541426]"
                      />
                      <span>
                        Принимаю условия{' '}
                        <button
                          type="button"
                          onClick={() => {
                            const doc = legalDocuments.find((d) => d.slug === 'public-offer');
                            if (doc) onOpenLegalDoc(doc);
                          }}
                          className="text-[#541426] underline cursor-pointer"
                        >
                          Публичной оферты и возврата
                        </button>
                      </span>
                    </label>
                  </div>

                  {errorMsg && (
                    <p className="text-[12px] text-[#8E2534] bg-[#8E2534]/8 border border-[#8E2534]/20 p-3 rounded-sm">
                      {errorMsg}
                    </p>
                  )}

                  {checkoutNotice && (
                    <div className="text-[12px] text-[#34201D] bg-[#F7EDE3] border border-[#C6A16B]/50 p-3.5 rounded-sm space-y-2">
                      <p className="font-semibold">
                        Заказ № <span className="tabular-nums">{checkoutNotice.orderId}</span> создан (pending)
                      </p>
                      <p className="text-[#78645A] leading-relaxed">{checkoutNotice.message}</p>
                      {checkoutNotice.checkoutUrl &&
                        /^https:\/\//i.test(checkoutNotice.checkoutUrl) && (
                          <a
                            href={checkoutNotice.checkoutUrl}
                            rel="noopener noreferrer"
                            className="inline-block mt-1 text-[#541426] font-semibold underline"
                          >
                            Перейти на защищённую страницу оплаты
                          </a>
                        )}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handlePurchaseOrEnroll}
                    className="w-full py-3.5 bg-[#541426] text-[#F9EFE5] text-sm font-medium hover:bg-[#76263B] disabled:opacity-50 transition-colors rounded-sm cursor-pointer"
                  >
                    {submitting
                      ? 'Оформление...'
                      : !firebaseUser
                        ? 'Войти для участия в программе'
                        : course.priceKopecks === 0
                          ? 'Открыть бесплатный доступ'
                          : 'Перейти к оплате программы'}
                  </button>

                  <p className="text-[11px] leading-relaxed text-[#A18B7C]">
                    Данные банковских карт не передаются и не хранятся на серверах ZEFIRELLE.
                    Доступ открывается только после серверного подтверждения платежа.
                  </p>
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}

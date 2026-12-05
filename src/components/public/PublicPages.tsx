import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileText,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Star,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { BRAND_IMAGES, FAQ_ITEMS } from '../../data/brandCatalog';
import {
  Course,
  CourseLevel,
  formatRubles,
  LegalDocument,
  levelLabelRu,
  Review,
  SiteSettings,
} from '../../types/platform';

export type PublicPageId =
  | 'home'
  | 'courses'
  | 'course'
  | 'about-chef'
  | 'reviews'
  | 'faq'
  | 'contacts'
  | 'privacy'
  | 'offer'
  | 'payment-success'
  | 'payment-error';

// ============================================================================
// 1. КАТАЛОГ КУРСОВ (/courses)
// ============================================================================
export function CoursesCatalogPage({
  courses,
  enrolledCourseIds,
  onSelectCourse,
  onNavigateHome,
}: {
  courses: Course[];
  enrolledCourseIds: Set<string>;
  onSelectCourse: (course: Course) => void;
  onNavigateHome: () => void;
}) {
  const [levelFilter, setLevelFilter] = useState<'all' | CourseLevel>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const filtered = courses.filter((c) => {
    if (levelFilter !== 'all' && c.level !== levelFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      return (
        c.title.toLowerCase().includes(q) ||
        c.subtitle.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="min-h-screen bg-[#FCF6EF] text-[#34201D] pt-28 pb-24">
      <div className="max-w-7xl mx-auto px-5 sm:px-8 space-y-12">
        <div className="space-y-4">
          <button
            type="button"
            onClick={onNavigateHome}
            className="inline-flex items-center gap-2 text-[13px] text-[#78645A] hover:text-[#541426] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>На главную страницу ателье</span>
          </button>

          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 border-b border-[#49302A]/12 pb-8">
            <div className="space-y-2 max-w-2xl">
              <p className="text-[12px] tracking-[0.22em] uppercase text-[#A98A60]">
                Каталог образовательных программ
              </p>
              <h1 className="font-editorial text-[clamp(2.3rem,4.2vw,3.5rem)] leading-[1.06] font-normal">
                Курсы зефирной флористики ZEFIRELLE
              </h1>
              <p className="text-[15px] text-[#78645A] leading-relaxed">
                От базовой физики яблочно-ягодного пюре и постановки руки до многоярусных шляпных
                коробок и коммерческой упаковки.
              </p>
            </div>

            <div className="relative w-full lg:w-80">
              <Search className="w-4 h-4 text-[#A18B7C] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Поиск по названию или технике..."
                className="w-full pl-10 pr-4 py-2.5 text-sm bg-[#FFF9F2] border border-[#49302A]/20 rounded-sm text-[#34201D]"
              />
            </div>
          </div>

          {/* Level Filter Bar */}
          <div className="flex flex-wrap items-center gap-2 pt-2">
            {(
              [
                { id: 'all', label: 'Все программы' },
                { id: 'beginner', label: 'С нуля' },
                { id: 'intermediate', label: 'Уверенный уровень' },
                { id: 'master', label: 'Мастерский курс' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setLevelFilter(tab.id)}
                className={`px-4 py-2 text-xs font-medium rounded-sm border transition-colors cursor-pointer ${
                  levelFilter === tab.id
                    ? 'bg-[#541426] text-[#F9EFE5] border-[#541426]'
                    : 'bg-[#FFF9F2] text-[#49302A] border-[#49302A]/16 hover:bg-[#F7EDE3]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-12 rounded-sm text-center space-y-3">
            <p className="font-editorial text-2xl text-[#34201D]">
              По выбранным параметрам программы не найдены
            </p>
            <button
              type="button"
              onClick={() => {
                setLevelFilter('all');
                setSearchQuery('');
              }}
              className="px-4 py-2 text-xs font-medium bg-[#541426] text-[#F9EFE5] rounded-sm cursor-pointer"
            >
              Сбросить фильтр
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            {filtered.map((course) => {
              const isEnrolled = enrolledCourseIds.has(course.id);
              return (
                <article
                  key={course.id}
                  className="bg-[#FFF9F2] border border-[#49302A]/14 rounded-sm overflow-hidden flex flex-col justify-between transition-transform duration-300 hover:-translate-y-0.5"
                >
                  <div>
                    <button
                      type="button"
                      onClick={() => onSelectCourse(course)}
                      className="block w-full text-left overflow-hidden aspect-[4/3] bg-[#EAD9C9] cursor-pointer group"
                    >
                      <img
                        src={course.coverImage || BRAND_IMAGES.skillFlowers}
                        alt={course.title}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover object-center transition-transform duration-700 group-hover:scale-[1.04]"
                      />
                    </button>

                    <div className="p-6 sm:p-7 space-y-4">
                      <div className="flex items-center gap-2 text-[12px] text-[#78645A]">
                        <span>{levelLabelRu(course.level)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{course.modulesCount} мод.</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{course.lessonsCount} уроков</span>
                      </div>

                      <h2 className="font-editorial text-[26px] leading-[1.18] text-[#34201D]">
                        <button
                          type="button"
                          onClick={() => onSelectCourse(course)}
                          className="text-left hover:text-[#541426] transition-colors cursor-pointer"
                        >
                          {course.title}
                        </button>
                      </h2>

                      <p className="text-[14px] leading-[1.65] text-[#78645A]">{course.subtitle}</p>
                    </div>
                  </div>

                  <div className="px-6 sm:px-7 pb-7 pt-4 border-t border-[#49302A]/10 flex items-end justify-between gap-4">
                    <div>
                      <span className="block text-[11px] tracking-[0.14em] uppercase text-[#A18B7C]">
                        {course.priceKopecks === 0 ? 'Открытый доступ' : 'Стоимость программы'}
                      </span>
                      <div className="flex items-baseline gap-2.5 mt-0.5">
                        <span className="font-editorial text-[28px] leading-none text-[#34201D] tabular-nums">
                          {course.priceKopecks === 0 ? 'Бесплатно' : formatRubles(course.priceKopecks)}
                        </span>
                        {course.oldPriceKopecks && course.oldPriceKopecks > course.priceKopecks ? (
                          <span className="text-[13px] text-[#A18B7C] line-through tabular-nums">
                            {formatRubles(course.oldPriceKopecks)}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onSelectCourse(course)}
                      className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#541426] text-[#F9EFE5] text-[13px] font-medium hover:bg-[#76263B] transition-colors rounded-sm whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <span>{isEnrolled ? 'К обучению' : 'Программа курса'}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// 2. СТРАНИЦА О КОНДИТЕРЕ И АТЕЛЬЕ (/about-chef)
// ============================================================================
export function AboutChefPage({
  onExploreCourses,
  onNavigateHome,
}: {
  onExploreCourses: () => void;
  onNavigateHome: () => void;
}) {
  return (
    <div className="min-h-screen bg-[#F7EDE3] text-[#34201D] pt-28 pb-24">
      <div className="max-w-7xl mx-auto px-5 sm:px-8 space-y-16">
        <button
          type="button"
          onClick={onNavigateHome}
          className="inline-flex items-center gap-2 text-[13px] text-[#78645A] hover:text-[#541426] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>На главную страницу</span>
        </button>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-6 space-y-6">
            <div className="flex items-center gap-2.5">
              <Sparkles className="w-4 h-4 text-[#A98A60]" />
              <p className="text-[12px] tracking-[0.22em] uppercase text-[#A98A60]">
                Автор методики и шеф-кондитер ZEFIRELLE
              </p>
            </div>
            <h1 className="font-editorial text-[clamp(2.4rem,4.3vw,3.6rem)] leading-[1.08] font-normal">
              Ботаническая точность и классическая рецептура без компромиссов
            </h1>
            <p className="text-[15px] leading-[1.8] text-[#49302A]">
              Академия ZEFIRELLE выросла из действующего кондитерского ателье, где каждый букет
              создаётся вручную из уваренного фруктово-ягодного пюре на агар-агаре. Наша задача —
              передать ученикам не просто набор рецептов, а инженерное понимание физики зефирной
              массы: баланса сухих веществ, кислотности и температурной кривой сиропа.
            </p>
            <p className="text-[15px] leading-[1.8] text-[#78645A]">
              Мы отказались от масляных кремов и синтетических красителей. Каждый лепесток пиона,
              ранункулюса, гортензии или садовой розы в программах ZEFIRELLE сохраняет нежную
              текстуру классического яблочно-ягодного зефира и держит форму в букете без
              искусственных стабилизаторов.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-[#49302A]/12">
              <div className="bg-[#FFF9F2] border border-[#49302A]/12 p-4 rounded-sm">
                <p className="font-editorial text-3xl text-[#541426]">100%</p>
                <p className="text-xs text-[#78645A] mt-1">Натуральное фруктовое и ягодное пюре</p>
              </div>
              <div className="bg-[#FFF9F2] border border-[#49302A]/12 p-4 rounded-sm">
                <p className="font-editorial text-3xl text-[#541426]">4К Макро</p>
                <p className="text-xs text-[#78645A] mt-1">Детальная съёмка угла наклона насадки</p>
              </div>
              <div className="bg-[#FFF9F2] border border-[#49302A]/12 p-4 rounded-sm">
                <p className="font-editorial text-3xl text-[#541426]">Техкарты</p>
                <p className="text-xs text-[#78645A] mt-1">Проверенные граммовки для миксеров любой мощности</p>
              </div>
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={onExploreCourses}
                className="inline-flex items-center gap-2.5 px-6 py-3.5 bg-[#541426] text-[#F9EFE5] text-sm font-medium hover:bg-[#76263B] transition-colors rounded-sm cursor-pointer"
              >
                <span>Перейти к образовательным программам</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="overflow-hidden rounded-[2px] border border-[#49302A]/14 bg-[#FFF9F2] aspect-[3/4]">
              <img
                src={BRAND_IMAGES.heroBouquet}
                alt="Авторский букет шеф-кондитера ZEFIRELLE"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="space-y-6 sm:mt-10">
              <div className="overflow-hidden rounded-[2px] border border-[#49302A]/14 bg-[#FFF9F2] aspect-[4/3]">
                <img
                  src={BRAND_IMAGES.skillSignature}
                  alt="Фарфоровая подача композиции ZEFIRELLE"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="bg-[#351A19] text-[#F9EFE5] p-6 rounded-sm border border-[#C6A16B]/30 space-y-2">
                <Award className="w-5 h-5 text-[#D2AE79]" />
                <h2 className="font-editorial text-2xl">Стандарт ателье</h2>
                <p className="text-xs leading-relaxed text-[#F9EFE5]/80">
                  Каждая технологическая карта протестирована при различной влажности воздуха и
                  содержит таблицу коррекции для планетарных и ручных миксеров.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 3. СТРАНИЦА ОТЗЫВОВ (/reviews)
// ============================================================================
export function ReviewsPage({
  reviews,
  courses,
  onOpenCabinet,
  onExploreCourses,
  onNavigateHome,
}: {
  reviews: Review[];
  courses: Course[];
  onOpenCabinet: () => void;
  onExploreCourses: () => void;
  onNavigateHome: () => void;
}) {
  const [selectedCourseId, setSelectedCourseId] = useState<string>('all');

  const filtered =
    selectedCourseId === 'all'
      ? reviews
      : reviews.filter((r) => r.courseId === selectedCourseId);

  return (
    <div className="min-h-screen bg-[#FCF6EF] text-[#34201D] pt-28 pb-24">
      <div className="max-w-7xl mx-auto px-5 sm:px-8 space-y-10">
        <button
          type="button"
          onClick={onNavigateHome}
          className="inline-flex items-center gap-2 text-[13px] text-[#78645A] hover:text-[#541426] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>На главную страницу</span>
        </button>

        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 border-b border-[#49302A]/12 pb-8">
          <div className="space-y-2 max-w-2xl">
            <p className="text-[12px] tracking-[0.22em] uppercase text-[#A98A60]">
              Проверенная обратная связь
            </p>
            <h1 className="font-editorial text-[clamp(2.3rem,4vw,3.4rem)] leading-[1.08] font-normal">
              Отзывы выпускников академии ZEFIRELLE
            </h1>
            <p className="text-[15px] text-[#78645A] leading-relaxed">
              Мы публикуем исключительно верифицированные отзывы учеников, прошедших обучение в
              личном кабинете.
            </p>
          </div>

          <button
            type="button"
            onClick={onOpenCabinet}
            className="px-5 py-2.5 bg-[#541426] text-[#F9EFE5] text-xs font-medium hover:bg-[#76263B] rounded-sm whitespace-nowrap self-start lg:self-auto cursor-pointer"
          >
            Оставить отзыв в личном кабинете
          </button>
        </div>

        {/* Course filter */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSelectedCourseId('all')}
            className={`px-3.5 py-1.5 text-xs rounded-sm border cursor-pointer ${
              selectedCourseId === 'all'
                ? 'bg-[#541426] text-[#F9EFE5] border-[#541426]'
                : 'bg-[#FFF9F2] text-[#49302A] border-[#49302A]/16'
            }`}
          >
            Все программы ({reviews.length})
          </button>
          {courses.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setSelectedCourseId(c.id)}
              className={`px-3.5 py-1.5 text-xs rounded-sm border cursor-pointer ${
                selectedCourseId === c.id
                  ? 'bg-[#541426] text-[#F9EFE5] border-[#541426]'
                  : 'bg-[#FFF9F2] text-[#49302A] border-[#49302A]/16'
              }`}
            >
              {c.title}
            </button>
          ))}
        </div>

        {filtered.length === 0 ? (
          <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-10 rounded-sm flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <h2 className="font-editorial text-2xl text-[#34201D]">
                Политика честных отзывов ZEFIRELLE
              </h2>
              <p className="text-[14px] leading-[1.7] text-[#78645A]">
                В этом разделе отображаются только реальные отзывы учеников с активным доступом к
                программе после модерации куратором. Вымышленные отзывы на платформе запрещены.
              </p>
            </div>
            <button
              type="button"
              onClick={onExploreCourses}
              className="px-5 py-2.5 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm whitespace-nowrap cursor-pointer"
            >
              Выбрать программу обучения
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filtered.map((rev) => (
              <article
                key={rev.id}
                className="bg-[#FFF9F2] border border-[#49302A]/14 p-7 rounded-sm flex flex-col justify-between gap-5"
              >
                <div className="space-y-4">
                  <div className="flex items-center gap-1 text-[#C6A16B]">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Star
                        key={i}
                        className={`w-4 h-4 ${i < rev.rating ? 'fill-[#C6A16B]' : 'text-[#EAD9C9]'}`}
                      />
                    ))}
                  </div>
                  <p className="text-[14px] leading-[1.7] text-[#34201D]">{rev.comment}</p>
                </div>
                <div className="pt-4 border-t border-[#49302A]/10">
                  <p className="font-medium text-[14px] text-[#34201D]">{rev.authorName}</p>
                  <p className="text-[12px] text-[#78645A] mt-0.5">{rev.courseTitle}</p>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// 4. СТРАНИЦА FAQ (/faq)
// ============================================================================
export function FaqPage({
  onExploreCourses,
  onNavigateHome,
}: {
  onExploreCourses: () => void;
  onNavigateHome: () => void;
}) {
  const [openIdx, setOpenIdx] = useState<number | null>(0);

  return (
    <div className="min-h-screen bg-[#F7EDE3] text-[#34201D] pt-28 pb-24">
      <div className="max-w-4xl mx-auto px-5 sm:px-8 space-y-10">
        <button
          type="button"
          onClick={onNavigateHome}
          className="inline-flex items-center gap-2 text-[13px] text-[#78645A] hover:text-[#541426] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>На главную страницу</span>
        </button>

        <div className="space-y-3 border-b border-[#49302A]/12 pb-8">
          <p className="text-[12px] tracking-[0.22em] uppercase text-[#A98A60]">
            База знаний для абитуриентов
          </p>
          <h1 className="font-editorial text-[clamp(2.3rem,4vw,3.3rem)] leading-[1.08] font-normal">
            Частые вопросы об обучении, инвентаре и оплате
          </h1>
          <p className="text-[15px] text-[#78645A] leading-relaxed">
            Подробные ответы о необходимом оборудовании, доступе к видеоурокам и документах РФ.
          </p>
        </div>

        <div className="divide-y divide-[#49302A]/14 border-y border-[#49302A]/14 bg-[#FFF9F2] px-6 sm:px-8 rounded-sm">
          {FAQ_ITEMS.map((item, idx) => {
            const isOpen = openIdx === idx;
            return (
              <div key={item.q} className="py-5">
                <button
                  type="button"
                  onClick={() => setOpenIdx(isOpen ? null : idx)}
                  className="w-full flex items-center justify-between gap-4 text-left cursor-pointer"
                  aria-expanded={isOpen}
                >
                  <span className="font-editorial text-[22px] leading-snug text-[#34201D]">
                    {item.q}
                  </span>
                  <ChevronDown
                    className={`w-5 h-5 text-[#A98A60] shrink-0 transition-transform duration-200 ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <p className="mt-3 text-[15px] leading-[1.72] text-[#78645A]">{item.a}</p>
                )}
              </div>
            );
          })}
        </div>

        <div className="bg-[#351A19] text-[#F9EFE5] p-7 rounded-sm border border-[#C6A16B]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-editorial text-2xl">Готовы начать с бесплатного вводного урока?</h2>
            <p className="text-xs text-[#F9EFE5]/75">
              Познакомьтесь с подачей материала и списком инвентаря без оплаты.
            </p>
          </div>
          <button
            type="button"
            onClick={onExploreCourses}
            className="px-5 py-2.5 bg-[#D2AE79] text-[#2E1614] text-xs font-semibold rounded-sm whitespace-nowrap cursor-pointer"
          >
            Открыть каталог курсов
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 5. СТРАНИЦА КОНТАКТОВ (/contacts)
// ============================================================================
export function ContactsPage({
  settings,
  onNavigateHome,
}: {
  settings: SiteSettings;
  onNavigateHome: () => void;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [topic, setTopic] = useState('Вопрос по выбору программы');
  const [message, setMessage] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!name.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || message.trim().length < 10) {
      setFormError('Пожалуйста, укажите ваше имя, корректный email и сообщение (не менее 10 символов).');
      return;
    }
    setSubmitted(true);
  };

  return (
    <div className="min-h-screen bg-[#FCF6EF] text-[#34201D] pt-28 pb-24">
      <div className="max-w-7xl mx-auto px-5 sm:px-8 space-y-12">
        <button
          type="button"
          onClick={onNavigateHome}
          className="inline-flex items-center gap-2 text-[13px] text-[#78645A] hover:text-[#541426] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>На главную страницу</span>
        </button>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
          <div className="lg:col-span-5 space-y-6">
            <p className="text-[12px] tracking-[0.22em] uppercase text-[#A98A60]">
              Связь с кураторами и ателье
            </p>
            <h1 className="font-editorial text-[clamp(2.3rem,4vw,3.3rem)] leading-[1.08] font-normal">
              Контакты академии ZEFIRELLE
            </h1>
            <p className="text-[15px] leading-[1.75] text-[#78645A]">
              Служба заботы об учениках помогает подобрать программу по вашему текущему опыту и
              мощности миксера, а также отвечает на вопросы по корпоративному обучению.
            </p>

            <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 rounded-sm space-y-4 text-sm">
              <div className="flex items-center gap-3">
                <Mail className="w-4 h-4 text-[#541426] shrink-0" />
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-[#A18B7C]">Электронная почта</p>
                  <p className="font-medium text-[#34201D]">{settings.contactEmail}</p>
                </div>
              </div>
              {settings.contactPhone && (
                <div className="flex items-center gap-3">
                  <Phone className="w-4 h-4 text-[#541426] shrink-0" />
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-[#A18B7C]">Телефон ателье</p>
                    <p className="font-medium text-[#34201D] tabular-nums">{settings.contactPhone}</p>
                  </div>
                </div>
              )}
              {settings.telegramHandle && (
                <div className="flex items-center gap-3">
                  <Send className="w-4 h-4 text-[#541426] shrink-0" />
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-[#A18B7C]">Telegram поддержки</p>
                    <p className="font-medium text-[#34201D]">{settings.telegramHandle}</p>
                  </div>
                </div>
              )}
              {settings.city && (
                <div className="flex items-center gap-3">
                  <MapPin className="w-4 h-4 text-[#541426] shrink-0" />
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-[#A18B7C]">Город</p>
                    <p className="font-medium text-[#34201D]">{settings.city}</p>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-7">
            <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-7 sm:p-9 rounded-sm">
              <h2 className="font-editorial text-2xl text-[#34201D] mb-2">
                Написать куратору академии
              </h2>
              <p className="text-xs text-[#78645A] mb-6">
                Среднее время ответа в рабочие часы (10:00–19:00 МСК) — до 45 минут.
              </p>

              {submitted ? (
                <div className="p-6 bg-[#476A4F]/10 border border-[#476A4F]/30 rounded-sm space-y-2">
                  <div className="flex items-center gap-2 text-[#476A4F] font-medium text-sm">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Ваше обращение зарегистрировано</span>
                  </div>
                  <p className="text-xs text-[#49302A] leading-relaxed">
                    Спасибо, {name}. Ответ куратора академии будет направлен на адрес {email}.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSubmitted(false);
                      setMessage('');
                    }}
                    className="text-xs text-[#541426] underline pt-2 cursor-pointer"
                  >
                    Отправить ещё одно сообщение
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="contact-name" className="block text-xs text-[#78645A] mb-1">
                        Ваше имя
                      </label>
                      <input
                        id="contact-name"
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Елена"
                        className="w-full px-3.5 py-2.5 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="contact-email" className="block text-xs text-[#78645A] mb-1">
                        Электронная почта
                      </label>
                      <input
                        id="contact-email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="elena@example.ru"
                        className="w-full px-3.5 py-2.5 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="contact-topic" className="block text-xs text-[#78645A] mb-1">
                      Тема обращения
                    </label>
                    <select
                      id="contact-topic"
                      value={topic}
                      onChange={(e) => setTopic(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                    >
                      <option value="Вопрос по выбору программы">Вопрос по выбору программы</option>
                      <option value="Консультация по инвентарю и миксеру">Консультация по инвентарю и миксеру</option>
                      <option value="Вопрос по оплате и документам">Вопрос по оплате и документам</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="contact-msg" className="block text-xs text-[#78645A] mb-1">
                      Сообщение
                    </label>
                    <textarea
                      id="contact-msg"
                      rows={4}
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      placeholder="Расскажите о вашем опыте или задайте вопрос..."
                      className="w-full px-3.5 py-2.5 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                    />
                  </div>

                  {formError && (
                    <p className="text-xs text-[#8E2534] bg-[#8E2534]/10 p-3 rounded-sm">
                      {formError}
                    </p>
                  )}

                  <button
                    type="submit"
                    className="px-6 py-3 bg-[#541426] text-[#F9EFE5] text-xs font-medium hover:bg-[#76263B] transition-colors rounded-sm cursor-pointer"
                  >
                    Отправить обращение
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 6. СТРАНИЦА ПРАВОВЫХ ДОКУМЕНТОВ (/privacy и /offer)
// ============================================================================
export function LegalDocumentPage({
  document,
  allDocuments,
  onSelectDocumentSlug,
  onNavigateHome,
}: {
  document: LegalDocument;
  allDocuments: LegalDocument[];
  onSelectDocumentSlug: (slug: string) => void;
  onNavigateHome: () => void;
}) {
  return (
    <div className="min-h-screen bg-[#FCF6EF] text-[#34201D] pt-28 pb-24">
      <div className="max-w-4xl mx-auto px-5 sm:px-8 space-y-8">
        <button
          type="button"
          onClick={onNavigateHome}
          className="inline-flex items-center gap-2 text-[13px] text-[#78645A] hover:text-[#541426] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>На главную страницу</span>
        </button>

        <div className="flex flex-wrap gap-2">
          {allDocuments.map((docItem) => (
            <button
              key={docItem.id}
              type="button"
              onClick={() => onSelectDocumentSlug(docItem.slug)}
              className={`px-3.5 py-1.5 text-xs rounded-sm border cursor-pointer ${
                docItem.id === document.id
                  ? 'bg-[#541426] text-[#F9EFE5] border-[#541426]'
                  : 'bg-[#FFF9F2] text-[#49302A] border-[#49302A]/16'
              }`}
            >
              {docItem.title.replace(/\s*\(.*?\)\s*/g, '')}
            </button>
          ))}
        </div>

        <article className="bg-[#FFF9F2] border border-[#49302A]/16 p-7 sm:p-10 rounded-sm space-y-6">
          <div className="flex items-start justify-between gap-4 border-b border-[#49302A]/12 pb-5">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 text-xs text-[#A98A60] uppercase tracking-wider">
                <FileText className="w-3.5 h-3.5" />
                <span>Правовая документация РФ · Версия {document.version}</span>
              </div>
              <h1 className="font-editorial text-3xl text-[#34201D]">{document.title}</h1>
            </div>
          </div>

          <div className="text-[14px] leading-[1.8] text-[#34201D] whitespace-pre-line">
            {document.content}
          </div>
        </article>
      </div>
    </div>
  );
}

// ============================================================================
// 7. СТРАНИЦЫ СТАТУСА ОПЛАТЫ (/payment/success и /payment/error)
//    CRITICAL SECURITY RULE: Never grants course access on URL redirect alone!
// ============================================================================
export function PaymentStatusPage({
  mode,
  orderId,
  onOpenCabinet,
  onExploreCourses,
  onNavigateHome,
}: {
  mode: 'success' | 'error';
  orderId: string | null;
  onOpenCabinet: () => void;
  onExploreCourses: () => void;
  onNavigateHome: () => void;
}) {
  const { firebaseUser, getIdToken } = useAuth();
  const [verifying, setVerifying] = useState(false);
  const [serverStatus, setServerStatus] = useState<{
    orderId: string;
    status: string;
    enrollmentGranted: boolean;
    courseTitle?: string;
    securityNote: string;
  } | null>(null);

  const checkOrderStatus = async () => {
    if (!orderId || !firebaseUser) return;
    setVerifying(true);
    try {
      const token = await getIdToken();
      const res = await fetch(`/api/payments/verify-return/${encodeURIComponent(orderId)}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) {
        const data = await res.json();
        setServerStatus(data);
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setVerifying(false);
    }
  };

  useEffect(() => {
    void checkOrderStatus();
  }, [orderId, firebaseUser]);

  return (
    <div className="min-h-screen bg-[#FCF6EF] text-[#34201D] pt-28 pb-24">
      <div className="max-w-2xl mx-auto px-5 sm:px-8">
        <div className="bg-[#FFF9F2] border border-[#49302A]/16 p-8 sm:p-10 rounded-sm space-y-6">
          {mode === 'success' ? (
            <>
              <div className="flex items-center gap-3 text-[#476A4F]">
                <ShieldCheck className="w-7 h-7 shrink-0" />
                <div>
                  <p className="text-[11px] uppercase tracking-[0.2em] text-[#A98A60]">
                    Платёжный шлюз ZEFIRELLE
                  </p>
                  <h1 className="font-editorial text-3xl text-[#34201D]">
                    Возврат со страницы оплаты
                  </h1>
                </div>
              </div>

              <div className="bg-[#F7EDE3] border border-[#C6A16B]/40 p-4 rounded-sm space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[#78645A]">Номер заказа:</span>
                  <span className="font-mono font-semibold text-[#34201D]">
                    {orderId || 'Не указан'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#78645A]">Статус серверного webhook:</span>
                  <span className="font-semibold text-[#541426]">
                    {verifying
                      ? 'Проверка...'
                      : serverStatus?.status === 'paid'
                        ? 'Оплата подтверждена (paid)'
                        : 'Ожидается подписанный webhook провайдера'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#78645A]">Доступ в Enrollment Service:</span>
                  <span className="font-semibold">
                    {serverStatus?.enrollmentGranted ? 'Активен' : 'Ожидание события RabbitMQ Saga'}
                  </span>
                </div>
              </div>

              <div className="flex items-start gap-2.5 text-xs text-[#78645A] leading-relaxed">
                <Clock className="w-4 h-4 text-[#A98A60] shrink-0 mt-0.5" />
                <p>
                  В целях безопасности доступ к курсу никогда не открывается простым переходом по
                  ссылке возврата. Enrollment Service активирует уроки только после криптографической
                  проверки серверного уведомления (webhook) от ЮKassa или Т-Банка.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={onOpenCabinet}
                  className="px-5 py-3 bg-[#541426] text-[#F9EFE5] text-xs font-medium hover:bg-[#76263B] rounded-sm cursor-pointer"
                >
                  Перейти в личный кабинет ученика
                </button>
                {orderId && (
                  <button
                    type="button"
                    onClick={() => void checkOrderStatus()}
                    className="inline-flex items-center gap-1.5 px-4 py-3 border border-[#49302A]/20 text-xs font-medium hover:bg-[#F7EDE3] rounded-sm cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`} />
                    <span>Обновить статус заказа</span>
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-3 text-[#8E2534]">
                <AlertTriangle className="w-7 h-7 shrink-0" />
                <div>
                  <p className="text-[11px] uppercase tracking-[0.2em] text-[#8E2534]">
                    Платёжная транзакция прервана
                  </p>
                  <h1 className="font-editorial text-3xl text-[#34201D]">
                    Оплата не была завершена
                  </h1>
                </div>
              </div>

              <p className="text-sm text-[#78645A] leading-relaxed">
                Платёжный шлюз сообщил об отмене или ошибке проведения транзакции
                {orderId ? ` по заказу № ${orderId}` : ''}. Средства не были списаны, либо операция
                отклонена банком-эмитентом.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={onExploreCourses}
                  className="px-5 py-3 bg-[#541426] text-[#F9EFE5] text-xs font-medium hover:bg-[#76263B] rounded-sm cursor-pointer"
                >
                  Вернуться к выбору курса и повторить оплату
                </button>
                <button
                  type="button"
                  onClick={onNavigateHome}
                  className="px-4 py-3 border border-[#49302A]/20 text-xs font-medium hover:bg-[#F7EDE3] rounded-sm cursor-pointer"
                >
                  На главную
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

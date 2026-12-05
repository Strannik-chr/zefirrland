import React, { useState } from 'react';
import { ArrowRight, ChevronDown, Mail, MapPin, Phone, Send, Star } from 'lucide-react';
import {
  BRAND_IMAGES,
  FAQ_ITEMS,
} from '../../data/brandCatalog';
import {
  Course,
  formatRubles,
  LegalDocument,
  levelLabelRu,
  Review,
  SiteSettings,
} from '../../types/platform';
import { BrandLogo } from './BrandLogo';
import { InteractiveMasterclassSection } from './InteractiveMasterclassSection';
import { PublicPageId } from './PublicPages';

interface AtelierSectionsProps {
  courses: Course[];
  reviews: Review[];
  legalDocuments: LegalDocument[];
  settings: SiteSettings;
  enrolledCourseIds: Set<string>;
  onSelectCourse: (course: Course) => void;
  onOpenLegalDoc: (doc: LegalDocument) => void;
  onOpenAuth: () => void;
  onNavigatePage?: (page: PublicPageId) => void;
}

export function AtelierSections({
  courses,
  reviews,
  legalDocuments,
  settings,
  enrolledCourseIds,
  onSelectCourse,
  onOpenLegalDoc,
  onOpenAuth,
  onNavigatePage,
}: AtelierSectionsProps) {
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  return (
    <>
      {/* =====================================================================
          SECTION 1: ЧЕМУ ВЫ НАУЧИТЕСЬ (Interactive Masterclass with Piping Bag)
      ===================================================================== */}
      <InteractiveMasterclassSection />

      {/* =====================================================================
          SECTION 2: О ПРОГРАММЕ И ФИЛОСОФИИ АТЕЛЬЕ (Deep Burgundy Signature Band)
      ===================================================================== */}
      <section id="about" className="bg-[#351A19] text-[#F9EFE5] py-20 md:py-28">
        <div className="max-w-7xl mx-auto px-5 sm:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="relative z-20 lg:col-span-5 space-y-6">
              <p className="text-[12px] tracking-[0.22em] uppercase text-[#C6A16B]">
                О программе ZEFIRELLE
              </p>
              <h2 className="font-editorial text-[clamp(2.1rem,3.6vw,3.1rem)] leading-[1.1] font-normal">
                Кондитерское ателье,
                <span className="block italic text-[#E7B8B4]">
                  переданное в точном методе
                </span>
              </h2>
              <p className="text-[15px] leading-[1.75] text-[#F9EFE5]/80">
                ZEFIRELLE объединяет европейскую эстетику кондитерского ателье и дисциплинированную
                образовательную систему. Каждый урок разбит на чёткие технологические этапы:
                рецептура, температурный контроль, постановка кисти и сборка композиции.
              </p>
              <p className="text-[15px] leading-[1.75] text-[#F9EFE5]/75">
                Внутри платформы работает полноценный личный кабинет ученика с последовательным
                прохождением модулей, технологическими картами, сохранением прогресса и защищённым
                доступом ко всем учебным материалам.
              </p>
            </div>

            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-6">
              <div className="border border-[#C6A16B]/30 bg-[#541426]/35 p-7 rounded-sm space-y-3">
                <p className="relative z-20 text-[11px] tracking-[0.2em] uppercase text-[#E2C18A]">Технология</p>
                <h3 className="relative z-20 font-editorial text-2xl text-[#F9EFE5]">
                  Стабильная масса с первого раза
                </h3>
                <p className="relative z-20 text-[14px] leading-relaxed text-[#F9EFE5]/75">
                  Подробные температурные ориентиры для сиропа, пюре и агар-агара позволяют получать
                  плотный, но невесомый лепесток даже в домашних условиях.
                </p>
              </div>

              <div className="border border-[#C6A16B]/30 bg-[#541426]/35 p-7 rounded-sm space-y-3">
                <p className="relative z-20 text-[11px] tracking-[0.2em] uppercase text-[#E2C18A]">Колористика</p>
                <h3 className="relative z-20 font-editorial text-2xl text-[#F9EFE5]">
                  Благородные природные оттенки
                </h3>
                <p className="relative z-20 text-[14px] leading-relaxed text-[#F9EFE5]/75">
                  Никаких искусственных кислотных цветов — работа с пудровыми, сливочными,
                  сиреневыми и фисташковыми полутонами на базе натуральных ягод.
                </p>
              </div>

              <div className="border border-[#C6A16B]/30 bg-[#541426]/35 p-7 rounded-sm space-y-3">
                <p className="relative z-20 text-[11px] tracking-[0.2em] uppercase text-[#E2C18A]">Формат</p>
                <h3 className="relative z-20 font-editorial text-2xl text-[#F9EFE5]">
                  Удобный личный кабинет LMS
                </h3>
                <p className="relative z-20 text-[14px] leading-relaxed text-[#F9EFE5]/75">
                  Видеоуроки высокой чёткости с макросъёмкой постановки насадки, PDF-рецептуры,
                  калькулятор себестоимости и отметка прогресса по каждому уроку.
                </p>
              </div>

              <div className="border border-[#C6A16B]/30 bg-[#541426]/35 p-7 rounded-sm space-y-3">
                <p className="relative z-20 text-[11px] tracking-[0.2em] uppercase text-[#E2C18A]">Результат</p>
                <h3 className="relative z-20 font-editorial text-2xl text-[#F9EFE5]">
                  Готовая подарочная коллекция
                </h3>
                <p className="relative z-20 text-[14px] leading-relaxed text-[#F9EFE5]/75">
                  Вы не просто учите отдельные цветы, а собираете законченные букеты и шляпные
                  коробки, готовые к вручению или приёму коммерческих заказов.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          SECTION 3: ОБРАЗОВАТЕЛЬНЫЕ ПРОГРАММЫ (Atelier Course Catalog)
      ===================================================================== */}
      <section id="courses" className="bg-[#FCF6EF] text-[#34201D] py-20 md:py-28">
        <div className="max-w-7xl mx-auto px-5 sm:px-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-14">
            <div className="relative z-20 space-y-3 max-w-2xl">
              <p className="text-[12px] tracking-[0.22em] uppercase text-[#A98A60]">
                Образовательные программы
              </p>
              <h2 className="font-editorial text-[clamp(2.2rem,3.8vw,3.2rem)] leading-[1.08] font-normal">
                Курсы академии ZEFIRELLE
              </h2>
              <p className="text-[15px] text-[#78645A] leading-relaxed">
                Выберите программу, соответствующую вашему уровню и творческой задаче. Каждая
                страница курса содержит подробный состав модулей и открытые вводные уроки.
              </p>
            </div>
          </div>

          {courses.length === 0 ? (
            <div className="border border-[#49302A]/15 bg-[#FFF9F2] p-12 text-center rounded-sm space-y-3">
              <p className="relative z-20 font-editorial text-2xl text-[#34201D]">
                Каталог программ готовится к публикации
              </p>
              <p className="relative z-20 text-sm text-[#78645A] max-w-md mx-auto">
                Администратор академии может опубликовать курсы или выполнить первичную
                инициализацию программ в панели управления.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
              {courses.map((course) => {
                const isEnrolled = enrolledCourseIds.has(course.id);
                return (
                  <article
                    key={course.id}
                    className="bg-[#FFF9F2] border border-[#49302A]/14 rounded-sm overflow-hidden flex flex-col justify-between transition-shadow duration-300 hover:shadow-[0_12px_30px_rgba(52,32,29,0.08)]"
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

                      <div className="relative z-20 p-6 sm:p-7 space-y-4">
                        <div className="flex items-center gap-2 text-[12px] text-[#78645A]">
                          <span>{levelLabelRu(course.level)}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{course.modulesCount} мод.</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{course.lessonsCount} уроков</span>
                        </div>

                        <h3 className="font-editorial text-[26px] leading-[1.18] text-[#34201D]">
                          <button
                            type="button"
                            onClick={() => onSelectCourse(course)}
                            className="text-left hover:text-[#541426] transition-colors cursor-pointer"
                          >
                            {course.title}
                          </button>
                        </h3>

                        <p className="text-[14px] leading-[1.65] text-[#78645A] line-clamp-3">
                          {course.subtitle}
                        </p>
                      </div>
                    </div>

                    <div className="relative z-20 px-6 sm:px-7 pb-7 pt-4 border-t border-[#49302A]/10 flex items-end justify-between gap-4">
                      <div>
                        <span className="block text-[11px] tracking-[0.14em] uppercase text-[#A18B7C]">
                          {course.priceKopecks === 0 ? 'Открытый доступ' : 'Стоимость программы'}
                        </span>
                        <div className="flex items-baseline gap-2.5 mt-0.5">
                          <span className="font-editorial text-[28px] leading-none text-[#34201D] tabular-nums">
                            {course.priceKopecks === 0
                              ? 'Бесплатно'
                              : formatRubles(course.priceKopecks)}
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
                        <span>{isEnrolled ? 'К обучению' : 'Подробнее'}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* =====================================================================
          SECTION 4: РАБОТЫ УЧЕНИКОВ И ГАЛЕРЕЯ АТЕЛЬЕ (Zero Fabricated Photos)
      ===================================================================== */}
      <section id="works" className="bg-[#F7EDE3] text-[#34201D] py-20 md:py-28 border-t border-[#49302A]/10">
        <div className="max-w-7xl mx-auto px-5 sm:px-8">
          <div className="relative z-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-end mb-14">
            <div className="lg:col-span-7 space-y-3">
              <p className="text-[12px] tracking-[0.22em] uppercase text-[#A98A60]">
                Эстетика работ
              </p>
              <h2 className="font-editorial text-[clamp(2.2rem,3.8vw,3.2rem)] leading-[1.08] font-normal">
                Работы ателье и будущие проекты учеников
              </h2>
            </div>
            <div className="lg:col-span-5">
              <p className="text-[14px] leading-[1.7] text-[#78645A]">
                Мы принципиально не публикуем вымышленные портфолио. Ниже представлены эталонные
                композиции программы ZEFIRELLE; реальные работы выпускников добавляются кураторами
                академии после проверки домашних заданий.
              </p>
            </div>
          </div>

          {/* Asymmetric Editorial Gallery */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-stretch">
            <div className="md:col-span-5 overflow-hidden rounded-[2px] border border-[#49302A]/12 bg-[#FFF9F2] aspect-[3/4] md:aspect-auto">
              <img
                src={BRAND_IMAGES.heroBouquet}
                alt="Эталонная подарочная шляпная коробка ZEFIRELLE"
                loading="lazy"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>

            <div className="md:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-6">
              <div className="overflow-hidden rounded-[2px] border border-[#49302A]/12 bg-[#FFF9F2] aspect-[4/3]">
                <img
                  src={BRAND_IMAGES.skillGiftbox}
                  alt="Подарочные наборы из зефирных роз"
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="overflow-hidden rounded-[2px] border border-[#49302A]/12 bg-[#FFF9F2] aspect-[4/3]">
                <img
                  src={BRAND_IMAGES.skillSignature}
                  alt="Авторская композиция на фарфоровой вазе"
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="sm:col-span-2 border border-[#49302A]/14 bg-[#FFF9F2] p-7 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-5">
                <div className="relative z-20 space-y-1.5 max-w-lg">
                  <p className="text-[12px] tracking-[0.16em] uppercase text-[#A98A60]">
                    Витрина выпускников
                  </p>
                  <h3 className="font-editorial text-2xl text-[#34201D]">
                    Место для вашей первой авторской коллекции
                  </h3>
                  <p className="text-[14px] text-[#78645A]">
                    После прохождения модулей ученики делятся фотографиями готовых букетов и
                    подарочных коробок, которые проходят кураторский отбор для публикации в галерее.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="relative z-20 px-5 py-2.5 border border-[#541426] text-[#541426] hover:bg-[#541426] hover:text-[#F9EFE5] text-[13px] font-medium transition-colors rounded-sm whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Перейти к обучению
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          SECTION 5: ОТЗЫВЫ (Strict No-Fake-Reviews Policy)
      ===================================================================== */}
      <section id="reviews" className="bg-[#FCF6EF] text-[#34201D] py-20 md:py-28 border-t border-[#49302A]/10">
        <div className="max-w-7xl mx-auto px-5 sm:px-8">
          <div className="relative z-20 max-w-2xl space-y-3 mb-12">
            <p className="text-[12px] tracking-[0.22em] uppercase text-[#A98A60]">
              Обратная связь
            </p>
            <h2 className="font-editorial text-[clamp(2.2rem,3.6vw,3.1rem)] leading-[1.08] font-normal">
              Отзывы учеников академии
            </h2>
          </div>

          {reviews.length === 0 ? (
            <div className="border border-[#49302A]/14 bg-[#FFF9F2] p-8 sm:p-10 rounded-sm flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div className="relative z-20 space-y-2 max-w-2xl">
                <h3 className="font-editorial text-2xl text-[#34201D]">
                  Раздел открыт для реальных отзывов учеников
                </h3>
                <p className="text-[14px] leading-[1.7] text-[#78645A]">
                  ZEFIRELLE не размещает вымышленные комментарии. Оставить отзыв могут только
                  ученики с подтверждённым доступом к курсу прямо из личного кабинета; перед
                  публикацией отзыв проходит модерацию в административной панели.
                </p>
              </div>
              <a
                href="#courses"
                className="relative z-20 px-5 py-2.5 bg-[#541426] text-[#F9EFE5] text-[13px] font-medium hover:bg-[#76263B] transition-colors rounded-sm whitespace-nowrap shrink-0 text-center"
              >
                Выбрать программу
              </a>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {reviews.map((rev) => (
                <article
                  key={rev.id}
                  className="bg-[#FFF9F2] border border-[#49302A]/14 p-7 rounded-sm flex flex-col justify-between gap-5"
                >
                  <div className="relative z-20 space-y-4">
                    <div className="flex items-center gap-1 text-[#C6A16B]" aria-label={`Оценка ${rev.rating} из 5`}>
                      {Array.from({ length: 5 }).map((_, i) => (
                        <Star
                          key={i}
                          className={`w-4 h-4 ${i < rev.rating ? 'fill-[#C6A16B]' : 'text-[#EAD9C9]'}`}
                        />
                      ))}
                    </div>
                    <p className="text-[14px] leading-[1.7] text-[#34201D]">{rev.comment}</p>
                  </div>
                  <div className="relative z-20 pt-4 border-t border-[#49302A]/10">
                    <p className="font-medium text-[14px] text-[#34201D]">{rev.authorName}</p>
                    <p className="text-[12px] text-[#78645A] mt-0.5">{rev.courseTitle}</p>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* =====================================================================
          SECTION 6: FAQ
      ===================================================================== */}
      <section id="faq" className="bg-[#F7EDE3] text-[#34201D] py-20 md:py-24 border-t border-[#49302A]/10">
        <div className="relative z-20 max-w-4xl mx-auto px-5 sm:px-8">
          <div className="space-y-3 mb-12">
            <p className="text-[12px] tracking-[0.22em] uppercase text-[#A98A60]">
              Вопросы и ответы
            </p>
            <h2 className="font-editorial text-[clamp(2rem,3.4vw,2.9rem)] leading-[1.1] font-normal">
              Частые вопросы об обучении
            </h2>
          </div>

          <div className="divide-y divide-[#49302A]/14 border-y border-[#49302A]/14">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q} className="py-5">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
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
                    <p className="mt-3 text-[15px] leading-[1.7] text-[#78645A] max-w-3xl">
                      {item.a}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* =====================================================================
          SECTION 7: КОНТАКТЫ & FOOTER
      ===================================================================== */}
      <footer id="contacts" className="bg-[#351A19] text-[#F9EFE5] pt-20 pb-12 border-t border-[#C6A16B]/25">
        <div className="relative z-20 max-w-7xl mx-auto px-5 sm:px-8">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-12 pb-16 border-b border-[#C6A16B]/20">
            <div className="md:col-span-5 space-y-5">
              <BrandLogo
                variant="on-dark"
                size="footer"
                customLogoUrl={settings.customLogoUrl}
                showSubtitle
              />
              <p className="text-[14px] leading-[1.75] text-[#F9EFE5]/72 max-w-sm">
                Премиальное кондитерское ателье и образовательная академия зефирной флористики.
                Натуральные рецептуры, авторская техника и системное онлайн-обучение.
              </p>
            </div>

            <div className="md:col-span-3 space-y-3">
              <p className="text-[11px] tracking-[0.2em] uppercase text-[#C6A16B]">Страницы академии</p>
              <ul className="space-y-2.5 text-[14px] text-[#F9EFE5]/80">
                <li>
                  <button
                    type="button"
                    onClick={() => onNavigatePage?.('home')}
                    className="hover:text-[#E2C18A] transition-colors cursor-pointer"
                  >
                    Главная страница
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => onNavigatePage?.('courses')}
                    className="hover:text-[#E2C18A] transition-colors cursor-pointer"
                  >
                    Каталог курсов
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => onNavigatePage?.('about-chef')}
                    className="hover:text-[#E2C18A] transition-colors cursor-pointer"
                  >
                    О шеф-кондитере
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => onNavigatePage?.('reviews')}
                    className="hover:text-[#E2C18A] transition-colors cursor-pointer"
                  >
                    Отзывы учеников
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => onNavigatePage?.('faq')}
                    className="hover:text-[#E2C18A] transition-colors cursor-pointer"
                  >
                    Вопросы и ответы (FAQ)
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => onNavigatePage?.('contacts')}
                    className="hover:text-[#E2C18A] transition-colors cursor-pointer"
                  >
                    Контакты ателье
                  </button>
                </li>
              </ul>
            </div>

            <div className="md:col-span-4 space-y-3">
              <p className="text-[11px] tracking-[0.2em] uppercase text-[#C6A16B]">Контакты ателье</p>
              <ul className="space-y-3 text-[14px] text-[#F9EFE5]/80">
                <li className="flex items-center gap-2.5">
                  <Mail className="w-4 h-4 text-[#C6A16B] shrink-0" />
                  <span>{settings.contactEmail}</span>
                </li>
                {settings.contactPhone && (
                  <li className="flex items-center gap-2.5">
                    <Phone className="w-4 h-4 text-[#C6A16B] shrink-0" />
                    <span className="tabular-nums">{settings.contactPhone}</span>
                  </li>
                )}
                {settings.telegramHandle && (
                  <li className="flex items-center gap-2.5">
                    <Send className="w-4 h-4 text-[#C6A16B] shrink-0" />
                    <span>{settings.telegramHandle}</span>
                  </li>
                )}
                {settings.city && (
                  <li className="flex items-center gap-2.5">
                    <MapPin className="w-4 h-4 text-[#C6A16B] shrink-0" />
                    <span>{settings.city}</span>
                  </li>
                )}
              </ul>
            </div>
          </div>

          {/* Legal Documents & Copyright Row */}
          <div className="pt-8 flex flex-col lg:flex-row lg:items-center justify-between gap-5 text-[12px] text-[#F9EFE5]/60">
            <p>© {new Date().getFullYear()} ZEFIRELLE — Zephyr Art. Все права защищены.</p>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <button
                type="button"
                onClick={() => onNavigatePage?.('privacy')}
                className="hover:text-[#E2C18A] transition-colors cursor-pointer text-left"
              >
                Политика конфиденциальности (152-ФЗ)
              </button>
              <button
                type="button"
                onClick={() => onNavigatePage?.('offer')}
                className="hover:text-[#E2C18A] transition-colors cursor-pointer text-left"
              >
                Публичная оферта
              </button>
              {legalDocuments
                .filter((d) => d.slug !== 'privacy-policy' && d.slug !== 'public-offer')
                .map((docItem) => (
                  <button
                    key={docItem.id}
                    type="button"
                    onClick={() => onOpenLegalDoc(docItem)}
                    className="hover:text-[#E2C18A] transition-colors cursor-pointer text-left"
                  >
                    {docItem.title.replace(/\s*\(.*?\)\s*/g, '')}
                  </button>
                ))}
            </div>
          </div>
        </div>
      </footer>
    </>
  );
}

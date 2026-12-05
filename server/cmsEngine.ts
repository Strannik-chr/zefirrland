import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  BRAND_IMAGES,
  DEFAULT_SITE_SETTINGS,
  INITIAL_LEGAL_DOCUMENTS,
  INITIAL_SEED_COURSES,
} from '../src/data/brandCatalog.ts';
import type {
  AuditLog,
  Course,
  CourseInfoBlock,
  CourseInfoBlockType,
  CourseModule,
  Enrollment,
  LegalDocument,
  LessonContent,
  LessonOutline,
  LessonProgress,
  MediaAssetCategory,
  MediaAssetItem,
  NotificationItem,
  Order,
  OrderStatus,
  PromoCode,
  Review,
  SiteSettings,
  SupportMessageItem,
  SupportTicketItem,
  TrashItem,
  VideoMarkerAttachment,
  VideoMarkerItem,
  VideoMarkerKind,
  VideoTelemetryEvent,
} from '../src/types/platform.ts';
import { getAllUsersForAdmin, recordSecurityAuditLog } from './authEngine.ts';
import {
  getUserSagaEnrollments,
  getUserSagaNotifications,
  getUserSagaOrders,
  getUserSagaProgress,
  grantOrRevokeSagaEnrollment,
  saveSagaLessonProgress,
} from './microservices.ts';

export interface CmsPersistedState {
  version: number;
  courses: Course[];
  modules: CourseModule[];
  lessons: LessonOutline[];
  lessonContents: Record<string, LessonContent>;
  infoBlocksByCourse: Record<string, CourseInfoBlock[]>;
  videoMarkersByLesson: Record<string, VideoMarkerItem[]>;
  mediaAssets: MediaAssetItem[];
  enrollments: Enrollment[];
  orders: Order[];
  lessonProgress: LessonProgress[];
  promoCodes: PromoCode[];
  reviews: Review[];
  notifications: NotificationItem[];
  supportTickets: SupportTicketItem[];
  videoTelemetry: VideoTelemetryEvent[];
  trash: TrashItem[];
  siteSettings: SiteSettings;
  legalDocuments: LegalDocument[];
  adminAuditLogs: AuditLog[];
  updatedAt: string;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STATE_FILE_PATH = path.join(
  DATA_DIR,
  process.env.ZEFIRELLE_TEST_MODE === '1'
    ? 'stage2_cms_state_test.json'
    : 'stage2_cms_state.json'
);

const MASTERCLASS_VIDEOS = [
  {
    videoId: 'mc-stage-01',
    url: '/assets/masterclass/stage-01.mp4',
    title: 'Мастер-класс: Этап 1 — Насадка лепесток розы №123 и постановка руки',
    sizeBytes: 3981312,
  },
  {
    videoId: 'mc-stage-02',
    url: '/assets/masterclass/stage-02.mp4',
    title: 'Мастер-класс: Этап 2 — Заварная яблочная масса и контроль 48–52 °C',
    sizeBytes: 3879731,
  },
  {
    videoId: 'mc-stage-03',
    url: '/assets/masterclass/stage-03.mp4',
    title: 'Мастер-класс: Этап 3 — Отсадка садовой розы и бархатных лепестков',
    sizeBytes: 1782579,
  },
  {
    videoId: 'mc-stage-04',
    url: '/assets/masterclass/stage-04.mp4',
    title: 'Мастер-класс: Этап 4 — Многоярусный пион и фисташковая листва',
    sizeBytes: 2202009,
  },
  {
    videoId: 'mc-stage-05',
    url: '/assets/masterclass/stage-05.mp4',
    title: 'Мастер-класс: Этап 5 — Архитектурная сборка шляпной коробки и букета',
    sizeBytes: 2097152,
  },
];

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function buildDefaultInfoBlocks(course: Course): CourseInfoBlock[] {
  const blocks: Array<{
    blockType: CourseInfoBlockType;
    title: string;
    content: string;
    items: string[];
  }> = [
    {
      blockType: 'program',
      title: 'О программе курса',
      content: course.description,
      items: [
        `${course.modulesCount} структурных модуля с пошаговой демонстрацией техники`,
        `${course.lessonsCount} практических видеоуроков в макросъёмке 4K`,
      ],
    },
    {
      blockType: 'outcomes',
      title: 'Чему научится ученик',
      content: 'Ключевые практические навыки, которые вы закрепите в ходе обучения:',
      items: course.outcomes.length
        ? course.outcomes
        : ['Стабильная работа с натуральной зефирной массой', 'Отсадка реалистичных цветов'],
    },
    {
      blockType: 'requirements',
      title: 'Что понадобится для прохождения',
      content:
        'Для комфортного обучения достаточно стандартной домашней кухни, духовки или плиты для уваривания пюре и базового кондитерского инвентаря.',
      items: [
        'Свободная рабочая поверхность и влажность в помещении до 55–60%',
        'Натуральное яблочное или ягодное пюре, агар-агар 900 Bloom, сахар и белок',
      ],
    },
    {
      blockType: 'inventory',
      title: 'Необходимый инвентарь и ингредиенты',
      content:
        course.materialsSummary ||
        'Полный список проверенных насадок и ингредиентов приложен в PDF-картах внутри первого урока.',
      items: [
        'Кондитерские насадки: лепесток розы №123, №124K, листик №352',
        'Кондитерский гвоздь диаметром 5–7 см и плотные кондитерские мешки',
        'Планетарный или мощный ручной миксер и игольчатый термометр',
      ],
    },
    {
      blockType: 'audience',
      title: 'Для кого подходит этот курс',
      content:
        course.level === 'beginner'
          ? 'Программа создана специально для старта с нуля, а также для практикующих кондитеров, желающих добиться стабильной матовой текстуры.'
          : 'Для мастеров, уверенно владеющих базовой массой и желающих собирать букеты высокого чека.',
      items: [
        'Начинающие мастера без опыта работы с зефирной флористикой',
        'Домашние кондитеры, желающие расширить ассортимент авторскими букетами',
      ],
    },
    {
      blockType: 'format',
      title: 'Формат обучения',
      content:
        'Обучение проходит в личном кабинете ZEFIRELLE в удобном для вас темпе. Каждое видео снабжено интерактивными тайм-кодами, всплывающими подсказками шефа и технологическими картами.',
      items: [
        'Интерактивный видеоплеер с главами, тайм-кодами и повтором сложных фрагментов',
        'Скачиваемые PDF-карты рецептур и таблицы расчёта себестоимости',
      ],
    },
    {
      blockType: 'access_duration',
      title: 'Срок доступа к материалам',
      content:
        course.priceKopecks === 0 || course.accessDurationDays === 0
          ? 'Бессрочный открытый доступ ко всем урокам вводного практикума.'
          : `Полный доступ ко всем видеоурокам, обновлениям и технологическим картам на ${course.accessDurationDays} дней с момента активации.`,
      items: [],
    },
    {
      blockType: 'faq',
      title: 'Частые вопросы по курсу',
      content: 'Ответы на главные вопросы перед стартом обучения:',
      items: [
        'Получится ли зефир ручным миксером? — Да, в первом модуле показаны нюансы взбивания как планетарным, так и мощным ручным миксером.',
        'Где купить насадки и агар-агар? — Внутри первого урока приложен гид с артикулами и проверенными магазинами.',
      ],
    },
  ];

  return blocks.map((b, idx) => ({
    id: `blk_${course.id}_${b.blockType}`,
    courseId: course.id,
    blockType: b.blockType,
    title: b.title,
    content: b.content,
    items: b.items,
    isVisible: true,
    position: idx + 1,
    updatedAt: new Date().toISOString(),
  }));
}

function buildInitialVideoMarkers(): Record<string, VideoMarkerItem[]> {
  const now = new Date().toISOString();
  return {
    les_f1_inventory: [
      {
        id: 'mrk_inv_01',
        videoId: 'mc-stage-01',
        courseId: 'course_zefir_floristry_foundation',
        lessonId: 'les_f1_inventory',
        kind: 'chapter',
        startTimeSec: 0,
        endTimeSec: 4,
        title: 'Подготовка кондитерского мешка и посадка насадки №123',
        description:
          'Проверяем плотность посадки латунной насадки №123 в мешке: широкий край направлен вниз к основанию бутона, узкий — вверх для тонкого края лепестка.',
        attachments: [
          {
            id: 'att_inv_1',
            type: 'pdf',
            title: 'Чек-лист насадок ZEFIRELLE (PDF)',
            url: '/assets/masterclass/poster-01.jpg',
          },
          {
            id: 'att_inv_2',
            type: 'photo',
            title: 'Макро-схема угла среза насадки №123',
            url: BRAND_IMAGES.skillFlowers,
          },
        ],
        position: 1,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'mrk_inv_02',
        videoId: 'mc-stage-01',
        courseId: 'course_zefir_floristry_foundation',
        lessonId: 'les_f1_inventory',
        kind: 'overlay_tip',
        startTimeSec: 1.5,
        endTimeSec: 5.5,
        overlayAppearSec: 1.5,
        overlayDisappearSec: 5.5,
        title: 'Совет шефа: держите насадку под углом 45°',
        description:
          'Не прижимайте верхний тонкий край насадки к основанию — оставляйте воздушный зазор 2 мм для живого изгиба лепестка.',
        attachments: [],
        position: 2,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'mrk_inv_03',
        videoId: 'mc-stage-01',
        courseId: 'course_zefir_floristry_foundation',
        lessonId: 'les_f1_inventory',
        kind: 'marker',
        startTimeSec: 4,
        endTimeSec: 8,
        title: 'Формирование опорного купола на кондитерском гвозде',
        description:
          'Плавным вращением гвоздя создаём устойчивый конус высотой 2,5 см, который удержит до 15 лепестков садовой розы.',
        attachments: [
          {
            id: 'att_inv_3',
            type: 'photo',
            title: 'Эталонная форма конуса-основы',
            url: '/assets/masterclass/poster-01.jpg',
          },
        ],
        position: 3,
        createdAt: now,
        updatedAt: now,
      },
    ],
    les_f1_syrup: [
      {
        id: 'mrk_syr_01',
        videoId: 'mc-stage-02',
        courseId: 'course_zefir_floristry_foundation',
        lessonId: 'les_f1_syrup',
        kind: 'chapter',
        startTimeSec: 0,
        endTimeSec: 4,
        title: 'Уваривание сиропа с агар-агаром до 110 °C',
        description:
          'Контролируем тонкую непрерывную нить сиропа и вливаем его по стенке дежи, не попадая на прутья венчика.',
        attachments: [
          {
            id: 'att_syr_1',
            type: 'pdf',
            title: 'Температурная таблица сиропа (PDF)',
            url: '/assets/masterclass/poster-02.jpg',
          },
        ],
        position: 1,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'mrk_syr_02',
        videoId: 'mc-stage-02',
        courseId: 'course_zefir_floristry_foundation',
        lessonId: 'les_f1_syrup',
        kind: 'overlay_tip',
        startTimeSec: 2,
        endTimeSec: 6,
        overlayAppearSec: 2,
        overlayDisappearSec: 6,
        title: 'Рабочее окно отсадки: 48–52 °C',
        description:
          'При температуре ниже 42 °C агар начинает желироваться. Держите запасной мешок в тёплом термобоксе.',
        attachments: [],
        position: 2,
        createdAt: now,
        updatedAt: now,
      },
    ],
    les_f2_rose: [
      {
        id: 'mrk_rose_01',
        videoId: 'mc-stage-03',
        courseId: 'course_zefir_floristry_foundation',
        lessonId: 'les_f2_rose',
        kind: 'chapter',
        startTimeSec: 0,
        endTimeSec: 4,
        title: 'Внутренний бутон и первые три лепестка',
        description:
          'Закрываем верхушку конуса мягкой спиралью и выводим три обнимающих лепестка под углом 15°.',
        attachments: [],
        position: 1,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'mrk_rose_02',
        videoId: 'mc-stage-03',
        courseId: 'course_zefir_floristry_foundation',
        lessonId: 'les_f2_rose',
        kind: 'chapter',
        startTimeSec: 4,
        endTimeSec: 8,
        title: 'Внешний раскрытый ярус с бархатным краем',
        description:
          'Раскрываем угол наклона насадки до 40° и добавляем лёгкое дыхание кисти в верхней точке дуги.',
        attachments: [],
        position: 2,
        createdAt: now,
        updatedAt: now,
      },
    ],
    les_o1_welcome: [
      {
        id: 'mrk_open_01',
        videoId: 'mc-stage-01',
        courseId: 'course_intro_atelier_open',
        lessonId: 'les_o1_welcome',
        kind: 'chapter',
        startTimeSec: 0,
        endTimeSec: 4,
        title: 'Знакомство с эстетикой Zephyr Art и текстурой лепестка',
        description:
          'Разбираем отличие воздушной флористической массы на натуральном яблочном пюре от классического десертного зефира.',
        attachments: [
          {
            id: 'att_open_1',
            type: 'photo',
            title: 'Палитра натуральных оттенков ателье',
            url: BRAND_IMAGES.skillSignature,
          },
        ],
        position: 1,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'mrk_open_02',
        videoId: 'mc-stage-01',
        courseId: 'course_intro_atelier_open',
        lessonId: 'les_o1_welcome',
        kind: 'overlay_tip',
        startTimeSec: 1.5,
        endTimeSec: 5,
        overlayAppearSec: 1.5,
        overlayDisappearSec: 5,
        title: 'Обратите внимание на матовый рельеф',
        description:
          'Правильно уваренная масса даёт тонкий шёлковый край без влажного блеска и не оседает при пересадке с гвоздя.',
        attachments: [],
        position: 2,
        createdAt: now,
        updatedAt: now,
      },
    ],
  };
}

function buildInitialMediaLibrary(): MediaAssetItem[] {
  const now = new Date().toISOString();
  const videoAssets: MediaAssetItem[] = MASTERCLASS_VIDEOS.map((v, idx) => ({
    id: `med_vid_${idx + 1}`,
    title: v.title,
    category: 'video',
    url: v.url,
    storageKey: `public/masterclass/stage-0${idx + 1}.mp4`,
    mimeType: 'video/mp4',
    sizeBytes: v.sizeBytes,
    usedInCourseIds:
      idx < 3
        ? ['course_zefir_floristry_foundation', 'course_intro_atelier_open']
        : ['course_zefir_floristry_foundation', 'course_author_bouquets_master'],
    uploadedBy: 'admin@zefirelle.local',
    createdAt: now,
    updatedAt: now,
  }));

  const coverAndImageAssets: MediaAssetItem[] = [
    {
      id: 'med_cov_1',
      title: 'Обложка: Искусство зефирной флористики (Розы и пионы)',
      category: 'cover',
      url: BRAND_IMAGES.skillFlowers,
      storageKey: 'public/covers/zefirelle-skill-flowers.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 642000,
      usedInCourseIds: ['course_zefir_floristry_foundation'],
      uploadedBy: 'admin@zefirelle.local',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'med_cov_2',
      title: 'Обложка: Авторские зефирные букеты в плиссированной бумаге',
      category: 'cover',
      url: BRAND_IMAGES.skillBouquets,
      storageKey: 'public/covers/zefirelle-skill-bouquets.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 718000,
      usedInCourseIds: ['course_author_bouquets_master'],
      uploadedBy: 'admin@zefirelle.local',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'med_cov_3',
      title: 'Обложка: Скульптурная композиция Zephyr Art',
      category: 'cover',
      url: BRAND_IMAGES.skillSignature,
      storageKey: 'public/covers/zefirelle-skill-signature.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 589000,
      usedInCourseIds: ['course_intro_atelier_open'],
      uploadedBy: 'admin@zefirelle.local',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'med_img_1',
      title: 'Фотогалерея: Латунные насадки и текстуры лепестков',
      category: 'image',
      url: BRAND_IMAGES.skillTextures,
      storageKey: 'public/images/zefirelle-skill-textures.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 512000,
      usedInCourseIds: ['course_zefir_floristry_foundation'],
      uploadedBy: 'admin@zefirelle.local',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'med_img_2',
      title: 'Фотогалерея: Подарочные шляпные коробки ZEFIRELLE',
      category: 'image',
      url: BRAND_IMAGES.skillGiftbox,
      storageKey: 'public/images/zefirelle-skill-giftbox.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 548000,
      usedInCourseIds: ['course_zefir_floristry_foundation', 'course_author_bouquets_master'],
      uploadedBy: 'admin@zefirelle.local',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'med_pdf_1',
      title: 'Чек-лист инвентаря и кондитерских насадок ZEFIRELLE (PDF)',
      category: 'pdf',
      url: '/assets/masterclass/poster-01.jpg',
      storageKey: 'private/courses/foundation/inventory-checklist-v1.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 1468006,
      usedInCourseIds: ['course_zefir_floristry_foundation'],
      uploadedBy: 'admin@zefirelle.local',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'med_pdf_2',
      title: 'Технологическая карта заварного зефира на яблочном пюре (PDF)',
      category: 'pdf',
      url: '/assets/masterclass/poster-02.jpg',
      storageKey: 'private/courses/foundation/tech-card-syrup.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 2202009,
      usedInCourseIds: ['course_zefir_floristry_foundation'],
      uploadedBy: 'admin@zefirelle.local',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'med_other_1',
      title: 'Таблица расчёта себестоимости и маржинальности букетов (XLSX)',
      category: 'other',
      url: '/assets/masterclass/poster-05.jpg',
      storageKey: 'private/courses/foundation/cost-calculator.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      sizeBytes: 430080,
      usedInCourseIds: ['course_zefir_floristry_foundation'],
      uploadedBy: 'admin@zefirelle.local',
      createdAt: now,
      updatedAt: now,
    },
  ];

  return [...videoAssets, ...coverAndImageAssets];
}

function createInitialSeedState(): CmsPersistedState {
  const now = new Date().toISOString();
  const courses: Course[] = [];
  const modules: CourseModule[] = [];
  const lessons: LessonOutline[] = [];
  const lessonContents: Record<string, LessonContent> = {};
  const infoBlocksByCourse: Record<string, CourseInfoBlock[]> = {};
  const videoMarkersByLesson = buildInitialVideoMarkers();

  let lessonVideoIdx = 0;

  for (const bundle of INITIAL_SEED_COURSES) {
    const courseObj: Course = {
      ...bundle.course,
      isFree: bundle.course.priceKopecks === 0,
      durationLabel:
        bundle.course.priceKopecks === 0
          ? '30 минут · практикум'
          : bundle.course.level === 'beginner'
            ? '6 недель · 5 практических этапов'
            : '4 недели · продвинутый практикум',
      photoGallery: [
        bundle.course.coverImage,
        BRAND_IMAGES.skillTextures,
        BRAND_IMAGES.skillGiftbox,
      ],
      galleryImages: [
        bundle.course.coverImage,
        BRAND_IMAGES.skillTextures,
        BRAND_IMAGES.skillGiftbox,
      ],
      sequentialProgression: false,
      createdAt: now,
      updatedAt: now,
    };
    const blocks = buildDefaultInfoBlocks(courseObj);
    courseObj.infoBlocks = blocks;
    infoBlocksByCourse[courseObj.id] = blocks;
    courses.push(courseObj);

    for (const mod of bundle.modules) {
      modules.push({
        ...mod,
        createdAt: now,
        updatedAt: now,
      });
    }

    for (const les of bundle.lessons) {
      const assignedVideo = MASTERCLASS_VIDEOS[lessonVideoIdx % MASTERCLASS_VIDEOS.length];
      lessonVideoIdx += 1;
      lessons.push({
        ...les,
        lessonType: 'video',
        contentType: 'video',
        videoUrl: assignedVideo.url,
        lockUntilPreviousCompleted:
          bundle.course.id === 'course_zefir_floristry_foundation' && les.position > 2,
        createdAt: now,
        updatedAt: now,
      });
    }

    for (const content of bundle.contents) {
      const matchingLesson = lessons.find((l) => l.id === content.lessonId);
      const videoUrl = matchingLesson?.videoUrl || MASTERCLASS_VIDEOS[0].url;
      lessonContents[content.lessonId] = {
        ...content,
        videoUrl,
        imageGallery: [BRAND_IMAGES.skillFlowers, BRAND_IMAGES.skillTextures],
        markers: videoMarkersByLesson[content.lessonId] || [],
        updatedAt: now,
      };
    }
  }

  // Ensure every lesson has at least 2 helpful video markers if not explicitly listed above
  for (const les of lessons) {
    if (!videoMarkersByLesson[les.id]) {
      const defaultMarkers: VideoMarkerItem[] = [
        {
          id: `mrk_${les.id}_1`,
          videoId: `vid_${les.id}`,
          courseId: les.courseId,
          lessonId: les.id,
          kind: 'chapter',
          startTimeSec: 0,
          endTimeSec: 4,
          title: `Этап 1: Подготовка и ключевая техника урока «${les.title}»`,
          description: les.summary || 'Демонстрация постановки руки и подготовки материалов.',
          attachments: [],
          position: 1,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: `mrk_${les.id}_2`,
          videoId: `vid_${les.id}`,
          courseId: les.courseId,
          lessonId: les.id,
          kind: 'overlay_tip',
          startTimeSec: 2,
          endTimeSec: 6,
          overlayAppearSec: 2,
          overlayDisappearSec: 6,
          title: 'Рекомендация мастера ZEFIRELLE',
          description: 'Следите за рабочей температурой массы и плавным вращением кондитерского гвоздя.',
          attachments: [],
          position: 2,
          createdAt: now,
          updatedAt: now,
        },
      ];
      videoMarkersByLesson[les.id] = defaultMarkers;
      if (lessonContents[les.id]) {
        lessonContents[les.id].markers = defaultMarkers;
      }
    }
  }

  const enrollments: Enrollment[] = [
    {
      id: 'usr_seed_student_001_course_zefir_floristry_foundation',
      userId: 'usr_seed_student_001',
      userEmail: 'student@zefirelle.local',
      courseId: 'course_zefir_floristry_foundation',
      courseTitle: 'Искусство зефирной флористики: полный базовый курс',
      orderId: 'ord_seed_foundation_001',
      status: 'active',
      grantedBy: 'payment_webhook_saga',
      grantedAt: now,
      expiresAt: new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString(),
      updatedAt: now,
    },
    {
      id: 'usr_seed_student_001_course_intro_atelier_open',
      userId: 'usr_seed_student_001',
      userEmail: 'student@zefirelle.local',
      courseId: 'course_intro_atelier_open',
      courseTitle: 'Открытое знакомство с ателье ZEFIRELLE',
      status: 'active',
      grantedBy: 'free_course',
      grantedAt: now,
      updatedAt: now,
    },
  ];

  const orders: Order[] = [
    {
      id: 'ord_seed_foundation_001',
      userId: 'usr_seed_student_001',
      userEmail: 'student@zefirelle.local',
      courseId: 'course_zefir_floristry_foundation',
      courseTitleSnapshot: 'Искусство зефирной флористики: полный базовый курс',
      basePriceKopecks: 1890000,
      discountKopecks: 283500,
      finalAmountKopecks: 1606500,
      promoCode: 'ZEFIRELLE15',
      provider: 'yookassa',
      providerPaymentId: 'yk_live_2026_001948',
      isTestPayment: false,
      status: 'paid',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ord_seed_sandbox_002',
      userId: 'usr_seed_student_001',
      userEmail: 'student@zefirelle.local',
      courseId: 'course_author_bouquets_master',
      courseTitleSnapshot: 'Авторские зефирные букеты и сезонные коллекции',
      basePriceKopecks: 2490000,
      discountKopecks: 0,
      finalAmountKopecks: 2490000,
      provider: 'tbank',
      providerPaymentId: 'tb_sandbox_test_991',
      isTestPayment: true,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const lessonProgress: LessonProgress[] = [
    {
      id: 'usr_seed_student_001_les_f1_inventory',
      userId: 'usr_seed_student_001',
      courseId: 'course_zefir_floristry_foundation',
      lessonId: 'les_f1_inventory',
      completed: true,
      lastPositionSeconds: 8,
      updatedAt: now,
    },
    {
      id: 'usr_seed_student_001_les_f1_syrup',
      userId: 'usr_seed_student_001',
      courseId: 'course_zefir_floristry_foundation',
      lessonId: 'les_f1_syrup',
      completed: false,
      lastPositionSeconds: 3,
      updatedAt: now,
    },
    {
      id: 'usr_seed_student_001_les_o1_welcome',
      userId: 'usr_seed_student_001',
      courseId: 'course_intro_atelier_open',
      lessonId: 'les_o1_welcome',
      completed: true,
      lastPositionSeconds: 7,
      updatedAt: now,
    },
  ];

  const promoCodes: PromoCode[] = [
    {
      id: 'ZEFIRELLE10',
      code: 'ZEFIRELLE10',
      discountPercent: 10,
      maxUses: 200,
      usedCount: 5,
      isActive: true,
      expiresAt: new Date(Date.now() + 180 * 24 * 3600 * 1000).toISOString(),
      applicableCourseIds: [
        'course_zefir_floristry_foundation',
        'course_author_bouquets_master',
      ],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ZEFIRELLE15',
      code: 'ZEFIRELLE15',
      discountPercent: 15,
      maxUses: 100,
      usedCount: 12,
      isActive: true,
      expiresAt: new Date(Date.now() + 90 * 24 * 3600 * 1000).toISOString(),
      applicableCourseIds: [
        'course_zefir_floristry_foundation',
        'course_author_bouquets_master',
      ],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'BOUQUET25',
      code: 'BOUQUET25',
      discountPercent: 25,
      maxUses: 30,
      usedCount: 4,
      isActive: true,
      expiresAt: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
      applicableCourseIds: ['course_author_bouquets_master'],
      createdAt: now,
      updatedAt: now,
    },
  ];

  const reviews: Review[] = [
    {
      id: 'rev_seed_1',
      userId: 'usr_seed_student_001',
      courseId: 'course_zefir_floristry_foundation',
      courseTitle: 'Искусство зефирной флористики: полный базовый курс',
      authorName: 'Елена Соколова',
      rating: 5,
      comment:
        'Невероятно чуткая подача материала! Благодаря тайм-кодам в видеоплеере и технологической карте сиропа розы получились с первого раза — нежные, матовые и совсем не приторные.',
      status: 'published',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'rev_seed_2',
      userId: 'usr_seed_student_001',
      courseId: 'course_intro_atelier_open',
      courseTitle: 'Открытое знакомство с ателье ZEFIRELLE',
      authorName: 'Мария Волкова',
      rating: 5,
      comment:
        'Очень удобный кабинет и понятный список насадок. Сразу заказала базовый набор №123 и №352 по чек-листу.',
      status: 'published',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const notifications: NotificationItem[] = [
    {
      id: 'ntf_seed_1',
      userId: 'usr_seed_student_001',
      title: 'Открыт доступ к курсу «Искусство зефирной флористики: полный базовый курс»',
      body: 'Оплата заказа подтверждена. Все видеоуроки с интерактивными тайм-кодами и PDF-рецептуры доступны в вашем кабинете.',
      category: 'access',
      notificationKind: 'system',
      isRead: false,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ntf_seed_2',
      userId: 'usr_seed_student_001',
      title: 'Обновление урока: добавлена схема углов наклона насадки №123',
      body: 'В урок «Садовая роза и бутон» добавлены новые фото-ориентиры и тайм-коды для повтора сложных фрагментов.',
      category: 'academy',
      notificationKind: 'lesson_update',
      isRead: false,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const supportTickets: SupportTicketItem[] = [
    {
      id: 'tkt_seed_1',
      userId: 'usr_seed_student_001',
      userEmail: 'student@zefirelle.local',
      userName: 'Елена Соколова (Тестовый ученик)',
      subject: 'Вопрос по силе геля агар-агара 900 и 1200 Bloom',
      category: 'recipe',
      status: 'answered',
      courseId: 'course_zefir_floristry_foundation',
      createdAt: now,
      updatedAt: now,
      messages: [
        {
          id: 'msg_seed_1',
          ticketId: 'tkt_seed_1',
          senderId: 'usr_seed_student_001',
          senderName: 'Елена Соколова',
          senderRole: 'student',
          body: 'Здравствуйте! Подскажите, нужно ли уменьшать граммовку агар-агара во втором уроке, если у меня агар силой 1200 Bloom?',
          createdAt: now,
        },
        {
          id: 'msg_seed_2',
          ticketId: 'tkt_seed_1',
          senderId: 'usr_seed_admin_002',
          senderName: 'Шеф-технолог ZEFIRELLE',
          senderRole: 'admin',
          body: 'Елена, добрый день! Для агара 1200 Bloom рекомендуем снизить количество с 9 г до 7,5 г на ту же порцию яблочного пюре (250 г), чтобы сохранить нежную пластичную текстуру лепестков.',
          createdAt: now,
        },
      ],
    },
  ];

  const videoTelemetry: VideoTelemetryEvent[] = [
    {
      id: 'tel_seed_1',
      userId: 'usr_seed_student_001',
      courseId: 'course_zefir_floristry_foundation',
      lessonId: 'les_f1_inventory',
      videoId: 'mc-stage-01',
      eventType: 'view_start',
      positionSec: 0,
      createdAt: now,
    },
    {
      id: 'tel_seed_2',
      userId: 'usr_seed_student_001',
      courseId: 'course_zefir_floristry_foundation',
      lessonId: 'les_f1_inventory',
      videoId: 'mc-stage-01',
      eventType: 'segment_replay',
      markerId: 'mrk_inv_01',
      positionSec: 1.5,
      createdAt: now,
    },
    {
      id: 'tel_seed_3',
      userId: 'usr_seed_student_001',
      courseId: 'course_zefir_floristry_foundation',
      lessonId: 'les_f1_inventory',
      videoId: 'mc-stage-01',
      eventType: 'lesson_complete',
      positionSec: 8,
      createdAt: now,
    },
    {
      id: 'tel_seed_4',
      userId: 'usr_seed_student_001',
      courseId: 'course_zefir_floristry_foundation',
      lessonId: 'les_f1_syrup',
      videoId: 'mc-stage-02',
      eventType: 'view_start',
      positionSec: 0,
      createdAt: now,
    },
    {
      id: 'tel_seed_5',
      userId: 'usr_seed_student_001',
      courseId: 'course_zefir_floristry_foundation',
      lessonId: 'les_f1_syrup',
      videoId: 'mc-stage-02',
      eventType: 'drop_off',
      positionSec: 3.4,
      createdAt: now,
    },
  ];

  return {
    version: 2,
    courses,
    modules,
    lessons,
    lessonContents,
    infoBlocksByCourse,
    videoMarkersByLesson,
    mediaAssets: buildInitialMediaLibrary(),
    enrollments,
    orders,
    lessonProgress,
    promoCodes,
    reviews,
    notifications,
    supportTickets,
    videoTelemetry,
    trash: [],
    siteSettings: { ...DEFAULT_SITE_SETTINGS, updatedAt: now },
    legalDocuments: INITIAL_LEGAL_DOCUMENTS.map((d) => ({ ...d, updatedAt: now })),
    adminAuditLogs: [
      {
        id: 'aud_init_stage2',
        actorId: 'usr_seed_admin_002',
        actorEmail: 'admin@zefirelle.local',
        action: 'STAGE2_CMS_INITIALIZED',
        targetType: 'system',
        targetId: 'cms_engine',
        details:
          'Инициализирована система управления курсами, интерактивным видеоредактором, общей медиатекой и аналитикой ZEFIRELLE.',
        createdAt: now,
      },
    ],
    updatedAt: now,
  };
}

let cmsState: CmsPersistedState | null = null;

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function loadCmsState(): CmsPersistedState {
  if (cmsState) return cmsState;
  ensureDataDir();

  // In automated test mode, always start from a clean deterministic seed state when first booted
  if (process.env.ZEFIRELLE_TEST_MODE === '1' && fs.existsSync(STATE_FILE_PATH)) {
    try {
      fs.unlinkSync(STATE_FILE_PATH);
    } catch {
      // ignore
    }
  }

  if (fs.existsSync(STATE_FILE_PATH)) {
    try {
      const raw = fs.readFileSync(STATE_FILE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as CmsPersistedState;
      if (parsed && Array.isArray(parsed.courses) && Array.isArray(parsed.lessons)) {
        cmsState = parsed;
        syncSeedEnrollmentsIntoMicroservices(cmsState);
        return cmsState;
      }
    } catch {
      // Fall back to fresh seed if corrupted
    }
  }

  cmsState = createInitialSeedState();
  persistCmsState();
  syncSeedEnrollmentsIntoMicroservices(cmsState);
  return cmsState;
}

export function persistCmsState(): void {
  if (!cmsState) return;
  ensureDataDir();
  cmsState.updatedAt = new Date().toISOString();
  const tmpFile = `${STATE_FILE_PATH}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(cmsState, null, 2), 'utf8');
  fs.renameSync(tmpFile, STATE_FILE_PATH);
}

/**
 * Forces reloading state from disk (used in persistence verification tests to simulate a server restart).
 */
export function reloadCmsStateFromDisk(): CmsPersistedState & {
  videoMarkers: VideoMarkerItem[];
} {
  ensureDataDir();
  const raw = fs.readFileSync(STATE_FILE_PATH, 'utf8');
  cmsState = JSON.parse(raw) as CmsPersistedState;
  syncSeedEnrollmentsIntoMicroservices(cmsState);
  return {
    ...cmsState,
    videoMarkers: Object.values(cmsState.videoMarkersByLesson || {}).flat(),
  };
}

function syncSeedEnrollmentsIntoMicroservices(state: CmsPersistedState): void {
  for (const enr of state.enrollments) {
    if (enr.status === 'active') {
      grantOrRevokeSagaEnrollment({
        userId: enr.userId,
        userEmail: enr.userEmail,
        courseId: enr.courseId,
        courseTitle: enr.courseTitle,
        orderId: enr.orderId || 'seed_order',
        status: 'active',
        grantedBy: 'admin_manual',
      });
    }
  }
  for (const prog of state.lessonProgress) {
    saveSagaLessonProgress({
      userId: prog.userId,
      courseId: prog.courseId,
      lessonId: prog.lessonId,
      completed: prog.completed,
      lastPositionSeconds: prog.lastPositionSeconds,
    });
  }
}

export function appendAdminAuditLog(params: {
  actorId: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
}): AuditLog {
  const state = loadCmsState();
  const entry: AuditLog = {
    id: makeId('aud'),
    actorId: params.actorId,
    actorEmail: params.actorEmail,
    action: params.action,
    targetType: params.targetType,
    targetId: params.targetId,
    details: params.details,
    createdAt: new Date().toISOString(),
  };
  state.adminAuditLogs.unshift(entry);
  if (state.adminAuditLogs.length > 400) state.adminAuditLogs.pop();

  recordSecurityAuditLog({
    actorUserId: params.actorId,
    actorEmail: params.actorEmail,
    action: params.action,
    targetType: params.targetType,
    targetId: params.targetId,
    details: { summary: params.details },
  });

  persistCmsState();
  return entry;
}

// ============================================================================
// 1. PUBLIC CATALOG & COURSE DETAIL WITH INFORMATION BLOCKS
// ============================================================================

export function getPublicCatalogBundle() {
  const state = loadCmsState();
  const publishedCourses = state.courses
    .filter((c) => c.status === 'published')
    .sort((a, b) => (a.position ?? 99) - (b.position ?? 99))
    .map((c) => ({
      ...c,
      infoBlocks: (state.infoBlocksByCourse[c.id] || [])
        .filter((b) => b.isVisible)
        .sort((a, b) => a.position - b.position),
    }));

  const publishedReviews = state.reviews.filter((r) => r.status === 'published');

  return {
    courses: publishedCourses,
    reviews: publishedReviews,
    siteSettings: state.siteSettings,
    legalDocuments: state.legalDocuments.filter((d) => d.isPublic),
  };
}

export function getCourseCurriculumPublicOrStaff(courseId: string, isStaff: boolean) {
  const state = loadCmsState();
  const course = state.courses.find((c) => c.id === courseId);
  if (!course) return null;
  if (!isStaff && course.status !== 'published') return null;

  const courseModules = state.modules
    .filter((m) => m.courseId === courseId)
    .sort((a, b) => a.position - b.position);

  const courseLessons = state.lessons
    .filter((l) => l.courseId === courseId && (isStaff || l.isPublished))
    .sort((a, b) => a.position - b.position);

  const infoBlocks = (state.infoBlocksByCourse[courseId] || [])
    .filter((b) => isStaff || b.isVisible)
    .sort((a, b) => a.position - b.position);

  return {
    course: { ...course, infoBlocks },
    modules: courseModules,
    lessons: courseLessons,
    infoBlocks,
  };
}

// ============================================================================
// 2. STUDENT CABINET & BACKEND LESSON ACCESS VERIFICATION (Sequential Lock + Anti-IDOR)
// ============================================================================

export function hasStudentCourseAccess(userId: string, courseId: string): boolean {
  const state = loadCmsState();
  const course = state.courses.find((c) => c.id === courseId);
  if (course && (course.priceKopecks === 0 || course.isFree)) {
    return true;
  }
  const cmsEnr = state.enrollments.find(
    (e) => e.userId === userId && e.courseId === courseId && e.status === 'active'
  );
  if (cmsEnr) {
    if (cmsEnr.expiresAt && new Date(cmsEnr.expiresAt).getTime() <= Date.now()) {
      return false;
    }
    return true;
  }
  const sagaEnr = getUserSagaEnrollments(userId).find(
    (e) => e.courseId === courseId && e.status === 'active'
  );
  return Boolean(sagaEnr);
}

export function getStudentMergedData(userId: string, userEmail: string) {
  const state = loadCmsState();

  // Merge CMS enrollments + Saga enrollments
  const enrollMap = new Map<string, Enrollment>();
  for (const e of state.enrollments.filter((x) => x.userId === userId)) {
    enrollMap.set(e.courseId, e);
  }
  for (const se of getUserSagaEnrollments(userId)) {
    if (!enrollMap.has(se.courseId) || se.status === 'active') {
      enrollMap.set(se.courseId, {
        id: se.id,
        userId: se.userId,
        userEmail: se.userEmail || userEmail,
        courseId: se.courseId,
        courseTitle: se.courseTitle,
        orderId: se.orderId,
        status: se.status,
        grantedBy: se.grantedBy,
        grantedAt: se.grantedAt,
        updatedAt: se.updatedAt,
      });
    }
  }

  // Merge Orders
  const orderMap = new Map<string, Order>();
  for (const o of state.orders.filter((x) => x.userId === userId)) {
    orderMap.set(o.id, o);
  }
  for (const so of getUserSagaOrders(userId)) {
    orderMap.set(so.id, {
      id: so.id,
      userId: so.userId,
      userEmail: so.userEmail,
      courseId: so.courseId,
      courseTitleSnapshot: so.courseTitleSnapshot,
      basePriceKopecks: so.basePriceKopecks,
      discountKopecks: so.discountKopecks,
      finalAmountKopecks: so.finalAmountKopecks,
      provider: so.provider,
      status: so.status,
      isTestPayment: true,
      createdAt: so.createdAt,
      updatedAt: so.updatedAt,
    });
  }

  // Merge Progress
  const progMap = new Map<string, LessonProgress>();
  for (const p of state.lessonProgress.filter((x) => x.userId === userId)) {
    progMap.set(p.lessonId, p);
  }
  for (const sp of getUserSagaProgress(userId)) {
    const existing = progMap.get(sp.lessonId);
    if (!existing || new Date(String(sp.updatedAt)).getTime() >= new Date(String(existing.updatedAt || 0)).getTime()) {
      progMap.set(sp.lessonId, {
        id: sp.id,
        userId: sp.userId,
        courseId: sp.courseId,
        lessonId: sp.lessonId,
        completed: sp.completed,
        lastPositionSeconds: sp.lastPositionSeconds,
        updatedAt: sp.updatedAt,
      });
    }
  }

  // Merge Notifications (targeted to userId OR broadcast 'ALL_STUDENTS')
  const notifMap = new Map<string, NotificationItem>();
  for (const n of state.notifications.filter(
    (x) => x.userId === userId || x.userId === 'ALL_STUDENTS'
  )) {
    notifMap.set(n.id, n);
  }
  for (const sn of getUserSagaNotifications(userId)) {
    if (!notifMap.has(sn.id)) {
      notifMap.set(sn.id, {
        id: sn.id,
        userId: sn.userId,
        title: sn.title,
        body: sn.body,
        category: sn.category,
        isRead: sn.isRead,
        createdAt: sn.createdAt,
      });
    }
  }

  const tickets = state.supportTickets
    .filter((t) => t.userId === userId)
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

  return {
    enrollments: Array.from(enrollMap.values()),
    orders: Array.from(orderMap.values()).sort(
      (a, b) => new Date(String(b.createdAt || 0)).getTime() - new Date(String(a.createdAt || 0)).getTime()
    ),
    progress: Array.from(progMap.values()),
    notifications: Array.from(notifMap.values()).sort(
      (a, b) => new Date(String(b.createdAt || 0)).getTime() - new Date(String(a.createdAt || 0)).getTime()
    ),
    supportTickets: tickets,
  };
}

export function getProtectedLessonForStudent(params: {
  userId: string;
  userEmail: string;
  isAdmin: boolean;
  courseId: string;
  lessonId: string;
}): {
  ok: boolean;
  status: number;
  errorCode?: string;
  error?: string;
  requiredPreviousLesson?: { id: string; title: string };
  course?: Course;
  lesson?: LessonOutline;
  content?: LessonContent;
  markers?: VideoMarkerItem[];
  progress?: LessonProgress;
} {
  const state = loadCmsState();
  const course = state.courses.find((c) => c.id === params.courseId);
  if (!course || (!params.isAdmin && course.status !== 'published')) {
    return {
      ok: false,
      status: 404,
      errorCode: 'COURSE_NOT_FOUND',
      error: 'Курс не найден или снят с публикации.',
    };
  }

  const lesson = state.lessons.find(
    (l) => l.courseId === params.courseId && l.id === params.lessonId
  );
  if (!lesson || (!params.isAdmin && !lesson.isPublished)) {
    return {
      ok: false,
      status: 404,
      errorCode: 'LESSON_NOT_FOUND',
      error: 'Урок не найден.',
    };
  }

  const isFree = course.priceKopecks === 0 || Boolean(course.isFree) || Boolean(lesson.isFreePreview);
  const hasEnrollment = hasStudentCourseAccess(params.userId, params.courseId);

  if (!isFree && !hasEnrollment && !params.isAdmin) {
    return {
      ok: false,
      status: 403,
      errorCode: 'LESSON_ACCESS_DENIED',
      error: 'Доступ к платному уроку закрыт: требуется активный оплаченный доступ к курсу.',
    };
  }

  // Enforce Sequential Lesson Progression if enabled on course or lesson (and caller is not admin)
  const studentData = getStudentMergedData(params.userId, params.userEmail);
  const completedIds = new Set(
    studentData.progress.filter((p) => p.completed).map((p) => p.lessonId)
  );

  const enforceSequential =
    !params.isAdmin &&
    (Boolean(course.sequentialProgression) || Boolean(lesson.lockUntilPreviousCompleted));

  if (enforceSequential) {
    const orderedCourseLessons = state.lessons
      .filter((l) => l.courseId === params.courseId && l.isPublished)
      .sort((a, b) => a.position - b.position);

    for (const prev of orderedCourseLessons) {
      if (prev.id === lesson.id) break;
      if (prev.position < lesson.position && !completedIds.has(prev.id)) {
        return {
          ok: false,
          status: 403,
          errorCode: 'SEQUENTIAL_LESSON_LOCKED',
          error: `Последовательное прохождение: сначала завершите предыдущий урок «${prev.title}».`,
          requiredPreviousLesson: { id: prev.id, title: prev.title },
        };
      }
    }
  }

  const rawContent = state.lessonContents[lesson.id] || {
    courseId: course.id,
    lessonId: lesson.id,
    isFreePreview: lesson.isFreePreview,
    videoProvider: 'kinescope',
    videoAssetId: `asset_${lesson.id}`,
    videoUrl: lesson.videoUrl || MASTERCLASS_VIDEOS[0].url,
    videoStatus: 'ready',
    recipeNotes: lesson.summary || '',
    materials: [],
  };

  const markers = (state.videoMarkersByLesson[lesson.id] || []).sort(
    (a, b) => a.position - b.position || a.startTimeSec - b.startTimeSec
  );

  const progress = studentData.progress.find((p) => p.lessonId === lesson.id) || {
    id: `${params.userId}_${lesson.id}`,
    userId: params.userId,
    courseId: course.id,
    lessonId: lesson.id,
    completed: false,
    lastPositionSeconds: 0,
  };

  return {
    ok: true,
    status: 200,
    course,
    lesson,
    content: {
      ...rawContent,
      videoUrl: rawContent.videoUrl || lesson.videoUrl || MASTERCLASS_VIDEOS[0].url,
      markers,
    },
    markers,
    progress,
  };
}

export function saveStudentLessonProgressServer(params: {
  userId: string;
  courseId: string;
  lessonId: string;
  completed: boolean;
  lastPositionSeconds: number;
}): LessonProgress {
  const state = loadCmsState();
  const id = `${params.userId}_${params.lessonId}`;
  const now = new Date().toISOString();
  const cleanSec = Math.max(0, Math.floor(params.lastPositionSeconds || 0));

  const idx = state.lessonProgress.findIndex(
    (p) => p.userId === params.userId && p.lessonId === params.lessonId
  );

  const record: LessonProgress = {
    id,
    userId: params.userId,
    courseId: params.courseId,
    lessonId: params.lessonId,
    completed: Boolean(params.completed),
    lastPositionSeconds: cleanSec,
    updatedAt: now,
  };

  if (idx >= 0) {
    state.lessonProgress[idx] = record;
  } else {
    state.lessonProgress.push(record);
  }

  saveSagaLessonProgress({
    userId: params.userId,
    courseId: params.courseId,
    lessonId: params.lessonId,
    completed: record.completed,
    lastPositionSeconds: record.lastPositionSeconds,
  });

  if (record.completed) {
    state.videoTelemetry.unshift({
      id: makeId('tel'),
      userId: params.userId,
      courseId: params.courseId,
      lessonId: params.lessonId,
      videoId: state.lessonContents[params.lessonId]?.videoAssetId || `vid_${params.lessonId}`,
      eventType: 'lesson_complete',
      positionSec: cleanSec,
      createdAt: now,
    });
  }

  persistCmsState();
  return record;
}

export function enrollStudentInFreeCourseServer(params: {
  userId: string;
  userEmail: string;
  courseId: string;
}): { ok: boolean; error?: string; enrollment?: Enrollment } {
  const state = loadCmsState();
  const course = state.courses.find((c) => c.id === params.courseId && c.status === 'published');
  if (!course) {
    return { ok: false, error: 'Курс не найден.' };
  }
  if (course.priceKopecks > 0 && !course.isFree) {
    return { ok: false, error: 'Этот курс является платным и требует оформления заказа.' };
  }

  const id = `${params.userId}_${course.id}`;
  const now = new Date().toISOString();
  const existingIdx = state.enrollments.findIndex(
    (e) => e.userId === params.userId && e.courseId === course.id
  );

  const record: Enrollment = {
    id,
    userId: params.userId,
    userEmail: params.userEmail,
    courseId: course.id,
    courseTitle: course.title,
    status: 'active',
    grantedBy: 'self_free_course',
    grantedAt: now,
    updatedAt: now,
  };

  if (existingIdx >= 0) {
    state.enrollments[existingIdx] = record;
  } else {
    state.enrollments.push(record);
  }

  grantOrRevokeSagaEnrollment({
    userId: params.userId,
    userEmail: params.userEmail,
    courseId: course.id,
    courseTitle: course.title,
    orderId: 'free_course',
    status: 'active',
    grantedBy: 'free_course',
  });

  persistCmsState();
  return { ok: true, enrollment: record };
}

export function markStudentNotificationReadServer(userId: string, notificationId: string): boolean {
  const state = loadCmsState();
  const item = state.notifications.find(
    (n) => n.id === notificationId && (n.userId === userId || n.userId === 'ALL_STUDENTS')
  );
  if (!item) return false;
  item.isRead = true;
  item.updatedAt = new Date().toISOString();
  persistCmsState();
  return true;
}

// ============================================================================
// 3. COURSES & COURSE INFORMATION BLOCKS MANAGEMENT (Admin Section 2)
// ============================================================================

export function upsertCourseAdmin(params: {
  course: Partial<Course> & { title: string };
  actor: { uid: string; email: string };
}): Course {
  const state = loadCmsState();
  const now = new Date().toISOString();
  const existingIdx = params.course.id
    ? state.courses.findIndex((c) => c.id === params.course.id)
    : -1;

  const id =
    existingIdx >= 0 && params.course.id
      ? params.course.id
      : params.course.id || makeId('course');

  const isFree = Boolean(params.course.isFree) || params.course.priceKopecks === 0;
  const priceKopecks = isFree ? 0 : Math.max(0, Math.round(Number(params.course.priceKopecks || 0)));

  const existing = existingIdx >= 0 ? state.courses[existingIdx] : null;
  const courseRecord: Course = {
    id,
    slug:
      (params.course.slug || existing?.slug || id)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-_]/g, '-') || id,
    title: params.course.title.trim().slice(0, 180),
    subtitle: (params.course.subtitle ?? existing?.subtitle ?? '').trim().slice(0, 260),
    description: (params.course.description ?? existing?.description ?? '').trim().slice(0, 4000),
    authorName: (params.course.authorName ?? existing?.authorName ?? 'Мастера ателье ZEFIRELLE')
      .trim()
      .slice(0, 140),
    authorTitle: (params.course.authorTitle ?? existing?.authorTitle ?? '').trim().slice(0, 180),
    coverImage:
      (params.course.coverImage ?? existing?.coverImage ?? BRAND_IMAGES.skillFlowers).trim(),
    photoGallery: Array.isArray(params.course.photoGallery)
      ? params.course.photoGallery
      : Array.isArray(params.course.galleryImages)
        ? params.course.galleryImages
        : existing?.photoGallery || [BRAND_IMAGES.skillFlowers],
    galleryImages: Array.isArray(params.course.galleryImages)
      ? params.course.galleryImages
      : Array.isArray(params.course.photoGallery)
        ? params.course.photoGallery
        : existing?.photoGallery || [BRAND_IMAGES.skillFlowers],
    priceKopecks,
    oldPriceKopecks:
      params.course.oldPriceKopecks !== undefined
        ? Math.max(0, Math.round(Number(params.course.oldPriceKopecks)))
        : existing?.oldPriceKopecks || 0,
    isFree,
    accessDurationDays:
      params.course.accessDurationDays !== undefined
        ? Math.max(0, Math.round(Number(params.course.accessDurationDays)))
        : existing?.accessDurationDays ?? 365,
    durationLabel: (
      params.course.durationLabel ??
      existing?.durationLabel ??
      '6 недель · в своём темпе'
    )
      .trim()
      .slice(0, 120),
    level: params.course.level || existing?.level || 'beginner',
    lessonsCount:
      state.lessons.filter((l) => l.courseId === id).length || existing?.lessonsCount || 0,
    modulesCount:
      state.modules.filter((m) => m.courseId === id).length || existing?.modulesCount || 0,
    outcomes: Array.isArray(params.course.outcomes)
      ? params.course.outcomes.filter(Boolean)
      : existing?.outcomes || [],
    materialsSummary: (params.course.materialsSummary ?? existing?.materialsSummary ?? '').trim(),
    sequentialProgression:
      params.course.sequentialProgression !== undefined
        ? Boolean(params.course.sequentialProgression)
        : Boolean(existing?.sequentialProgression),
    status: params.course.status || existing?.status || 'draft',
    position:
      params.course.position !== undefined
        ? Number(params.course.position)
        : existing?.position ?? state.courses.length + 1,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  if (Array.isArray(params.course.infoBlocks) && params.course.infoBlocks.length > 0) {
    state.infoBlocksByCourse[id] = params.course.infoBlocks.map((b, idx) => ({
      id: b.id || makeId('blk'),
      courseId: id,
      blockType: b.blockType || b.type || 'custom',
      type: b.type || b.blockType || 'custom',
      title: (b.title || 'Информационный блок').trim().slice(0, 220),
      content: (b.content || '').trim().slice(0, 4000),
      items: Array.isArray(b.items)
        ? b.items
        : Array.isArray(b.bulletItems)
          ? b.bulletItems
          : [],
      bulletItems: Array.isArray(b.bulletItems)
        ? b.bulletItems
        : Array.isArray(b.items)
          ? b.items
          : [],
      isVisible: b.isVisible !== false,
      position: typeof b.position === 'number' ? b.position : idx + 1,
      updatedAt: now,
    }));
  } else if (!state.infoBlocksByCourse[id]) {
    state.infoBlocksByCourse[id] = buildDefaultInfoBlocks(courseRecord);
  }
  courseRecord.infoBlocks = state.infoBlocksByCourse[id];

  // Propagate courseStatus to modules & lessons
  for (const m of state.modules) {
    if (m.courseId === id) m.courseStatus = courseRecord.status;
  }
  for (const l of state.lessons) {
    if (l.courseId === id) l.courseStatus = courseRecord.status;
  }

  // Register cover image usage in media library
  for (const asset of state.mediaAssets) {
    if (
      asset.url === courseRecord.coverImage ||
      courseRecord.photoGallery?.includes(asset.url)
    ) {
      if (!asset.usedInCourseIds.includes(id)) {
        asset.usedInCourseIds.push(id);
      }
    }
  }

  if (existingIdx >= 0) {
    state.courses[existingIdx] = courseRecord;
  } else {
    state.courses.push(courseRecord);
  }

  appendAdminAuditLog({
    actorId: params.actor.uid,
    actorEmail: params.actor.email,
    action: existingIdx >= 0 ? 'COURSE_UPDATED' : 'COURSE_CREATED',
    targetType: 'course',
    targetId: id,
    details: `Курс «${courseRecord.title}» (${courseRecord.status}, ${courseRecord.priceKopecks / 100} ₽)`,
  });

  return courseRecord;
}

export function duplicateCourseAdmin(params: {
  courseId: string;
  actor: { uid: string; email: string };
}): { ok: boolean; error?: string; course?: Course } {
  const state = loadCmsState();
  const source = state.courses.find((c) => c.id === params.courseId);
  if (!source) {
    return { ok: false, error: 'Исходный курс не найден.' };
  }

  const now = new Date().toISOString();
  const newCourseId = makeId('course_copy');
  const duplicated: Course = {
    ...source,
    id: newCourseId,
    slug: `${source.slug}-copy-${Date.now().toString(36).slice(-4)}`,
    title: `${source.title} (Копия)`,
    status: 'draft',
    position: state.courses.length + 1,
    createdAt: now,
    updatedAt: now,
  };

  state.courses.push(duplicated);

  // Duplicate info blocks
  const sourceBlocks = state.infoBlocksByCourse[source.id] || [];
  state.infoBlocksByCourse[newCourseId] = sourceBlocks.map((b) => ({
    ...b,
    id: makeId('blk'),
    courseId: newCourseId,
    updatedAt: now,
  }));
  duplicated.infoBlocks = state.infoBlocksByCourse[newCourseId];

  // Duplicate modules & lessons
  const modIdMap = new Map<string, string>();
  for (const mod of state.modules.filter((m) => m.courseId === source.id)) {
    const newModId = makeId('mod');
    modIdMap.set(mod.id, newModId);
    state.modules.push({
      ...mod,
      id: newModId,
      courseId: newCourseId,
      courseStatus: 'draft',
      createdAt: now,
      updatedAt: now,
    });
  }

  for (const les of state.lessons.filter((l) => l.courseId === source.id)) {
    const newLesId = makeId('les');
    const newModId = modIdMap.get(les.moduleId) || les.moduleId;
    state.lessons.push({
      ...les,
      id: newLesId,
      courseId: newCourseId,
      moduleId: newModId,
      courseStatus: 'draft',
      createdAt: now,
      updatedAt: now,
    });
    const sourceContent = state.lessonContents[les.id];
    if (sourceContent) {
      state.lessonContents[newLesId] = {
        ...sourceContent,
        courseId: newCourseId,
        lessonId: newLesId,
        updatedAt: now,
      };
    }
  }

  appendAdminAuditLog({
    actorId: params.actor.uid,
    actorEmail: params.actor.email,
    action: 'COURSE_DUPLICATED',
    targetType: 'course',
    targetId: newCourseId,
    details: `Создана копия курса «${source.title}» -> «${duplicated.title}»`,
  });

  return { ok: true, course: duplicated };
}

export function softDeleteCourseAdmin(params: {
  courseId: string;
  confirmed: boolean;
  actor: { uid: string; email: string };
}): { ok: boolean; errorCode?: string; error?: string; trashItem?: TrashItem } {
  if (!params.confirmed) {
    return {
      ok: false,
      errorCode: 'CONFIRMATION_REQUIRED',
      error: 'Для удаления курса необходимо явное подтверждение администратора.',
    };
  }

  const state = loadCmsState();
  const idx = state.courses.findIndex((c) => c.id === params.courseId);
  if (idx === -1) {
    return { ok: false, errorCode: 'NOT_FOUND', error: 'Курс не найден.' };
  }

  const course = state.courses[idx];
  const courseModules = state.modules.filter((m) => m.courseId === course.id);
  const courseLessons = state.lessons.filter((l) => l.courseId === course.id);
  const courseContents: Record<string, LessonContent> = {};
  for (const l of courseLessons) {
    if (state.lessonContents[l.id]) {
      courseContents[l.id] = state.lessonContents[l.id];
      delete state.lessonContents[l.id];
    }
  }

  const trashItem: TrashItem = {
    id: makeId('trash'),
    entityType: 'course',
    entityId: course.id,
    title: course.title,
    deletedBy: params.actor.email,
    deletedAt: new Date().toISOString(),
    snapshot: {
      course,
      modules: courseModules,
      lessons: courseLessons,
      contents: courseContents,
      infoBlocks: state.infoBlocksByCourse[course.id] || [],
    },
  };

  state.trash.unshift(trashItem);
  state.courses.splice(idx, 1);
  state.modules = state.modules.filter((m) => m.courseId !== course.id);
  state.lessons = state.lessons.filter((l) => l.courseId !== course.id);

  appendAdminAuditLog({
    actorId: params.actor.uid,
    actorEmail: params.actor.email,
    action: 'COURSE_SOFT_DELETED',
    targetType: 'course',
    targetId: course.id,
    details: `Курс «${course.title}» перемещён в корзину восстановления`,
  });

  return { ok: true, trashItem };
}

export function saveCourseInfoBlocksAdmin(params: {
  courseId: string;
  blocks: Array<Partial<CourseInfoBlock> & { title: string; blockType: CourseInfoBlockType }>;
  actor: { uid: string; email: string };
}): { ok: boolean; error?: string; blocks?: CourseInfoBlock[] } {
  const state = loadCmsState();
  const course = state.courses.find((c) => c.id === params.courseId);
  if (!course) {
    return { ok: false, error: 'Курс не найден.' };
  }

  const now = new Date().toISOString();
  const normalized: CourseInfoBlock[] = params.blocks.map((b, index) => ({
    id: b.id || makeId('blk'),
    courseId: course.id,
    blockType: b.blockType || 'custom',
    title: b.title.trim().slice(0, 220),
    content: (b.content || '').trim().slice(0, 4000),
    items: Array.isArray(b.items) ? b.items.map((x) => String(x).trim()).filter(Boolean) : [],
    isVisible: b.isVisible !== false,
    position: index + 1,
    updatedAt: now,
  }));

  state.infoBlocksByCourse[course.id] = normalized;
  course.infoBlocks = normalized;
  course.updatedAt = now;

  appendAdminAuditLog({
    actorId: params.actor.uid,
    actorEmail: params.actor.email,
    action: 'COURSE_INFO_BLOCKS_UPDATED',
    targetType: 'course',
    targetId: course.id,
    details: `Обновлены информационные блоки курса «${course.title}» (${normalized.length} блоков)`,
  });

  return { ok: true, blocks: normalized };
}

// ============================================================================
// 4. MODULES & LESSONS + DRAG & DROP REORDERING (Admin Section 3)
// ============================================================================

function recalculateCourseCounts(state: CmsPersistedState, courseId: string): void {
  const course = state.courses.find((c) => c.id === courseId);
  if (!course) return;
  course.modulesCount = state.modules.filter((m) => m.courseId === courseId).length;
  course.lessonsCount = state.lessons.filter((l) => l.courseId === courseId).length;
}

export function upsertModuleAdmin(params: {
  id?: string;
  courseId: string;
  title: string;
  description?: string;
  position?: number;
  actor: { uid: string; email: string };
}): { ok: boolean; error?: string; module?: CourseModule } {
  const state = loadCmsState();
  const course = state.courses.find((c) => c.id === params.courseId);
  if (!course) return { ok: false, error: 'Курс не найден.' };

  const now = new Date().toISOString();
  const existingIdx = params.id ? state.modules.findIndex((m) => m.id === params.id) : -1;
  const id = existingIdx >= 0 && params.id ? params.id : makeId('mod');

  const courseMods = state.modules.filter((m) => m.courseId === course.id);
  const record: CourseModule = {
    id,
    courseId: course.id,
    courseStatus: course.status,
    title: params.title.trim().slice(0, 180),
    description: (params.description || '').trim().slice(0, 800),
    position:
      params.position !== undefined
        ? Number(params.position)
        : existingIdx >= 0
          ? state.modules[existingIdx].position
          : courseMods.length + 1,
    createdAt: existingIdx >= 0 ? state.modules[existingIdx].createdAt : now,
    updatedAt: now,
  };

  if (existingIdx >= 0) {
    state.modules[existingIdx] = record;
  } else {
    state.modules.push(record);
  }

  recalculateCourseCounts(state, course.id);
  appendAdminAuditLog({
    actorId: params.actor.uid,
    actorEmail: params.actor.email,
    action: existingIdx >= 0 ? 'MODULE_UPDATED' : 'MODULE_CREATED',
    targetType: 'module',
    targetId: id,
    details: `Модуль «${record.title}» в курсе «${course.title}»`,
  });

  return { ok: true, module: record };
}

export function softDeleteModuleAdmin(params: {
  moduleId: string;
  actor: { uid: string; email: string };
}): { ok: boolean; error?: string } {
  const state = loadCmsState();
  const idx = state.modules.findIndex((m) => m.id === params.moduleId);
  if (idx === -1) return { ok: false, error: 'Модуль не найден.' };

  const mod = state.modules[idx];
  const modLessons = state.lessons.filter((l) => l.moduleId === mod.id);
  state.trash.unshift({
    id: makeId('trash'),
    entityType: 'module',
    entityId: mod.id,
    title: mod.title,
    deletedBy: params.actor.email,
    deletedAt: new Date().toISOString(),
    snapshot: { module: mod, lessons: modLessons },
  });

  state.modules.splice(idx, 1);
  state.lessons = state.lessons.filter((l) => l.moduleId !== mod.id);
  recalculateCourseCounts(state, mod.courseId);

  appendAdminAuditLog({
    actorId: params.actor.uid,
    actorEmail: params.actor.email,
    action: 'MODULE_SOFT_DELETED',
    targetType: 'module',
    targetId: mod.id,
    details: `Модуль «${mod.title}» перемещён в корзину`,
  });

  return { ok: true };
}

export function upsertLessonAdmin(params: {
  id?: string;
  courseId: string;
  moduleId: string;
  title: string;
  summary?: string;
  lessonType?: 'video' | 'text' | 'pdf' | 'image';
  videoUrl?: string;
  videoAssetId?: string;
  durationMinutes?: number;
  position?: number;
  isFreePreview?: boolean;
  lockUntilPreviousCompleted?: boolean;
  isPublished?: boolean;
  recipeNotes?: string;
  materials?: LessonContent['materials'];
  actor: { uid: string; email: string };
}): { ok: boolean; error?: string; lesson?: LessonOutline; content?: LessonContent } {
  const state = loadCmsState();
  const course = state.courses.find((c) => c.id === params.courseId);
  if (!course) return { ok: false, error: 'Курс не найден.' };

  const now = new Date().toISOString();
  const existingIdx = params.id ? state.lessons.findIndex((l) => l.id === params.id) : -1;
  const lessonId = existingIdx >= 0 && params.id ? params.id : makeId('les');
  const existingLesson = existingIdx >= 0 ? state.lessons[existingIdx] : null;
  const existingContent = state.lessonContents[lessonId];

  const courseLessons = state.lessons.filter((l) => l.courseId === course.id);
  const videoUrl =
    (params.videoUrl ?? existingLesson?.videoUrl ?? MASTERCLASS_VIDEOS[0].url).trim();

  const outline: LessonOutline = {
    id: lessonId,
    courseId: course.id,
    moduleId: params.moduleId || existingLesson?.moduleId || '',
    courseStatus: course.status,
    title: params.title.trim().slice(0, 180),
    summary: (params.summary ?? existingLesson?.summary ?? '').trim().slice(0, 800),
    lessonType: params.lessonType || existingLesson?.lessonType || 'video',
    videoUrl,
    durationMinutes: Math.max(
      1,
      Math.round(Number(params.durationMinutes ?? existingLesson?.durationMinutes ?? 20))
    ),
    position:
      params.position !== undefined
        ? Number(params.position)
        : existingLesson?.position ?? courseLessons.length + 1,
    isFreePreview:
      params.isFreePreview !== undefined
        ? Boolean(params.isFreePreview)
        : Boolean(existingLesson?.isFreePreview),
    lockUntilPreviousCompleted:
      params.lockUntilPreviousCompleted !== undefined
        ? Boolean(params.lockUntilPreviousCompleted)
        : Boolean(existingLesson?.lockUntilPreviousCompleted),
    isPublished:
      params.isPublished !== undefined
        ? Boolean(params.isPublished)
        : existingLesson?.isPublished ?? true,
    videoStatus: 'ready',
    createdAt: existingLesson?.createdAt || now,
    updatedAt: now,
  };

  const content: LessonContent = {
    courseId: course.id,
    lessonId,
    isFreePreview: outline.isFreePreview,
    videoProvider: 'kinescope',
    videoAssetId:
      (params.videoAssetId ?? existingContent?.videoAssetId ?? `asset_${lessonId}`).trim(),
    videoUrl,
    videoStatus: 'ready',
    recipeNotes: (params.recipeNotes ?? existingContent?.recipeNotes ?? outline.summary ?? '')
      .trim()
      .slice(0, 16000),
    imageGallery: existingContent?.imageGallery || [BRAND_IMAGES.skillFlowers],
    materials: Array.isArray(params.materials)
      ? params.materials
      : existingContent?.materials || [],
    markers: state.videoMarkersByLesson[lessonId] || [],
    updatedAt: now,
  };

  if (existingIdx >= 0) {
    state.lessons[existingIdx] = outline;
  } else {
    state.lessons.push(outline);
    if (!state.videoMarkersByLesson[lessonId]) {
      state.videoMarkersByLesson[lessonId] = [];
    }
  }
  state.lessonContents[lessonId] = content;

  // Track video usage in Media Library
  for (const asset of state.mediaAssets) {
    if (asset.url === videoUrl && !asset.usedInCourseIds.includes(course.id)) {
      asset.usedInCourseIds.push(course.id);
    }
  }

  recalculateCourseCounts(state, course.id);
  appendAdminAuditLog({
    actorId: params.actor.uid,
    actorEmail: params.actor.email,
    action: existingIdx >= 0 ? 'LESSON_UPDATED' : 'LESSON_CREATED',
    targetType: 'lesson',
    targetId: lessonId,
    details: `Урок «${outline.title}» (${outline.lessonType}, поз. ${outline.position})`,
  });

  return { ok: true, lesson: outline, content };
}

export function softDeleteLessonAdmin(params: {
  lessonId: string;
  actor: { uid: string; email: string };
}): { ok: boolean; error?: string } {
  const state = loadCmsState();
  const idx = state.lessons.findIndex((l) => l.id === params.lessonId);
  if (idx === -1) return { ok: false, error: 'Урок не найден.' };

  const lesson = state.lessons[idx];
  const content = state.lessonContents[lesson.id];
  const markers = state.videoMarkersByLesson[lesson.id] || [];

  state.trash.unshift({
    id: makeId('trash'),
    entityType: 'lesson',
    entityId: lesson.id,
    title: lesson.title,
    deletedBy: params.actor.email,
    deletedAt: new Date().toISOString(),
    snapshot: { lesson, content, markers },
  });

  state.lessons.splice(idx, 1);
  delete state.lessonContents[lesson.id];
  recalculateCourseCounts(state, lesson.courseId);

  appendAdminAuditLog({
    actorId: params.actor.uid,
    actorEmail: params.actor.email,
    action: 'LESSON_SOFT_DELETED',
    targetType: 'lesson',
    targetId: lesson.id,
    details: `Урок «${lesson.title}» перемещён в корзину восстановления`,
  });

  return { ok: true };
}

/**
 * Persists Drag & Drop reordering of modules and lessons to the database.
 */
export function reorderCurriculumAdmin(params: {
  courseId: string;
  orderedModuleIds?: string[];
  orderedLessons?: Array<{ id?: string; lessonId?: string; moduleId?: string; position?: number } | string>;
  orderedLessonIds?: Array<{ id?: string; lessonId?: string; moduleId?: string; position?: number } | string>;
  actor: { uid: string; email: string };
}): { ok: boolean; modules: CourseModule[]; lessons: LessonOutline[] } {
  const state = loadCmsState();
  const now = new Date().toISOString();

  if (Array.isArray(params.orderedModuleIds)) {
    params.orderedModuleIds.forEach((modId, idx) => {
      const mod = state.modules.find((m) => m.courseId === params.courseId && m.id === modId);
      if (mod) {
        mod.position = idx + 1;
        mod.updatedAt = now;
      }
    });
  }

  const lessonOrderList = Array.isArray(params.orderedLessons)
    ? params.orderedLessons
    : Array.isArray(params.orderedLessonIds)
      ? params.orderedLessonIds
      : null;

  if (Array.isArray(lessonOrderList)) {
    lessonOrderList.forEach((item, idx) => {
      const targetId = typeof item === 'string' ? item : item.id || item.lessonId || '';
      const targetModuleId = typeof item === 'object' && item ? item.moduleId : undefined;
      const targetPos =
        typeof item === 'object' && item && typeof item.position === 'number'
          ? item.position
          : idx + 1;
      const les = state.lessons.find((l) => l.courseId === params.courseId && l.id === targetId);
      if (les) {
        les.position = targetPos;
        if (targetModuleId) {
          les.moduleId = targetModuleId;
        }
        les.updatedAt = now;
      }
    });
  }

  appendAdminAuditLog({
    actorId: params.actor.uid,
    actorEmail: params.actor.email,
    action: 'CURRICULUM_REORDERED',
    targetType: 'course',
    targetId: params.courseId,
    details: `Сохранён новый порядок модулей и уроков (Drag & Drop) для курса ${params.courseId}`,
  });

  return {
    ok: true,
    modules: state.modules
      .filter((m) => m.courseId === params.courseId)
      .sort((a, b) => a.position - b.position),
    lessons: state.lessons
      .filter((l) => l.courseId === params.courseId)
      .sort((a, b) => a.position - b.position),
  };
}

// ============================================================================
// 5. INTERACTIVE VIDEO EDITOR (Admin Section 4 — Priority Feature)
// ============================================================================

export function getVideoEditorLessonData(lessonId: string) {
  const state = loadCmsState();
  const lesson = state.lessons.find((l) => l.id === lessonId);
  if (!lesson) return null;
  const content = state.lessonContents[lessonId];
  const markers = (state.videoMarkersByLesson[lessonId] || []).sort(
    (a, b) => a.position - b.position || a.startTimeSec - b.startTimeSec
  );
  return {
    lesson,
    content,
    videoUrl: content?.videoUrl || lesson.videoUrl || MASTERCLASS_VIDEOS[0].url,
    videoId: content?.videoAssetId || `vid_${lesson.id}`,
    markers,
  };
}

export function replaceLessonVideoAdmin(params: {
  lessonId: string;
  videoUrl: string;
  videoAssetId?: string;
  title?: string;
  actor: { uid: string; email: string };
}): { ok: boolean; error?: string; lesson?: LessonOutline; content?: LessonContent } {
  const state = loadCmsState();
  const lesson = state.lessons.find((l) => l.id === params.lessonId);
  if (!lesson) return { ok: false, error: 'Урок не найден.' };

  const cleanUrl = params.videoUrl.trim();
  if (!cleanUrl) return { ok: false, error: 'Укажите URL видеофайла.' };

  const now = new Date().toISOString();
  lesson.videoUrl = cleanUrl;
  lesson.videoStatus = 'ready';
  lesson.updatedAt = now;

  if (!state.lessonContents[lesson.id]) {
    state.lessonContents[lesson.id] = {
      courseId: lesson.courseId,
      lessonId: lesson.id,
      isFreePreview: lesson.isFreePreview,
      videoProvider: 'kinescope',
      videoAssetId: params.videoAssetId || makeId('vid'),
      videoUrl: cleanUrl,
      videoStatus: 'ready',
      recipeNotes: lesson.summary || '',
      materials: [],
      markers: state.videoMarkersByLesson[lesson.id] || [],
      updatedAt: now,
    };
  } else {
    state.lessonContents[lesson.id].videoUrl = cleanUrl;
    if (params.videoAssetId) {
      state.lessonContents[lesson.id].videoAssetId = params.videoAssetId;
    }
    state.lessonContents[lesson.id].updatedAt = now;
  }

  // Register in Media Library if not already present
  let mediaAsset = state.mediaAssets.find((a) => a.url === cleanUrl);
  if (!mediaAsset) {
    mediaAsset = {
      id: makeId('med_vid'),
      title: params.title || `Видео урока: ${lesson.title}`,
      category: 'video',
      url: cleanUrl,
      storageKey: `public/videos/${lesson.id}.mp4`,
      mimeType: 'video/mp4',
      sizeBytes: 3145728,
      usedInCourseIds: [lesson.courseId],
      uploadedBy: params.actor.email,
      createdAt: now,
      updatedAt: now,
    };
    state.mediaAssets.unshift(mediaAsset);
  } else if (!mediaAsset.usedInCourseIds.includes(lesson.courseId)) {
    mediaAsset.usedInCourseIds.push(lesson.courseId);
  }

  appendAdminAuditLog({
    actorId: params.actor.uid,
    actorEmail: params.actor.email,
    action: 'LESSON_VIDEO_REPLACED',
    targetType: 'lesson',
    targetId: lesson.id,
    details: `Обновлено видео урока «${lesson.title}» (${cleanUrl})`,
  });

  return { ok: true, lesson, content: state.lessonContents[lesson.id] };
}

export function upsertVideoMarkerAdmin(params: {
  id?: string;
  lessonId: string;
  kind?: VideoMarkerKind;
  startTimeSec: number;
  endTimeSec: number;
  overlayAppearSec?: number;
  overlayDisappearSec?: number;
  title: string;
  description?: string;
  attachments?: VideoMarkerAttachment[];
  position?: number;
  actor: { uid: string; email: string };
}): { ok: boolean; error?: string; marker?: VideoMarkerItem; markers?: VideoMarkerItem[] } {
  const state = loadCmsState();
  const lesson = state.lessons.find((l) => l.id === params.lessonId);
  if (!lesson) return { ok: false, error: 'Урок не найден.' };

  const startSec = Math.max(0, Number(params.startTimeSec || 0));
  const endSec = Math.max(startSec, Number(params.endTimeSec ?? startSec + 4));
  const cleanTitle = (params.title || '').trim().slice(0, 240);
  if (!cleanTitle) {
    return { ok: false, error: 'Укажите название временной метки или главы.' };
  }

  const list = state.videoMarkersByLesson[lesson.id] || [];
  const existingIdx = params.id ? list.findIndex((m) => m.id === params.id) : -1;
  const id = existingIdx >= 0 && params.id ? params.id : makeId('mrk');
  const now = new Date().toISOString();

  const marker: VideoMarkerItem = {
    id,
    videoId: state.lessonContents[lesson.id]?.videoAssetId || `vid_${lesson.id}`,
    courseId: lesson.courseId,
    lessonId: lesson.id,
    kind: params.kind || 'chapter',
    startTimeSec: Number(startSec.toFixed(2)),
    endTimeSec: Number(endSec.toFixed(2)),
    overlayAppearSec:
      params.overlayAppearSec !== undefined ? Number(params.overlayAppearSec) : Number(startSec.toFixed(2)),
    overlayDisappearSec:
      params.overlayDisappearSec !== undefined ? Number(params.overlayDisappearSec) : Number(endSec.toFixed(2)),
    title: cleanTitle,
    description: (params.description || '').trim().slice(0, 2000),
    attachments: Array.isArray(params.attachments) ? params.attachments : [],
    position:
      params.position !== undefined
        ? Number(params.position)
        : existingIdx >= 0
          ? list[existingIdx].position
          : list.length + 1,
    createdAt: existingIdx >= 0 ? list[existingIdx].createdAt : now,
    updatedAt: now,
  };

  if (existingIdx >= 0) {
    list[existingIdx] = marker;
  } else {
    list.push(marker);
  }

  // Sort by startTimeSec & re-normalize position
  list.sort((a, b) => a.startTimeSec - b.startTimeSec || a.position - b.position);
  list.forEach((m, i) => {
    m.position = i + 1;
  });

  state.videoMarkersByLesson[lesson.id] = list;
  if (state.lessonContents[lesson.id]) {
    state.lessonContents[lesson.id].markers = list;
  }

  appendAdminAuditLog({
    actorId: params.actor.uid,
    actorEmail: params.actor.email,
    action: existingIdx >= 0 ? 'VIDEO_MARKER_UPDATED' : 'VIDEO_MARKER_CREATED',
    targetType: 'video_marker',
    targetId: id,
    details: `Метка видео [${marker.startTimeSec}с–${marker.endTimeSec}с] «${marker.title}» (${marker.kind}) в уроке «${lesson.title}»`,
  });

  return { ok: true, marker, markers: list };
}

export function deleteVideoMarkerAdmin(params: {
  lessonId?: string;
  markerId: string;
  actor: { uid: string; email: string };
}): { ok: boolean; error?: string; markers?: VideoMarkerItem[] } {
  const state = loadCmsState();
  let resolvedLessonId = params.lessonId || '';
  if (!resolvedLessonId) {
    for (const [lid, list] of Object.entries(state.videoMarkersByLesson)) {
      if (list.some((m) => m.id === params.markerId)) {
        resolvedLessonId = lid;
        break;
      }
    }
  }
  const list = state.videoMarkersByLesson[resolvedLessonId] || [];
  const idx = list.findIndex((m) => m.id === params.markerId);
  if (idx === -1) return { ok: false, error: 'Временная метка не найдена.' };

  const removed = list.splice(idx, 1)[0];
  list.forEach((m, i) => {
    m.position = i + 1;
  });
  state.videoMarkersByLesson[resolvedLessonId] = list;
  if (state.lessonContents[resolvedLessonId]) {
    state.lessonContents[resolvedLessonId].markers = list;
  }

  appendAdminAuditLog({
    actorId: params.actor.uid,
    actorEmail: params.actor.email,
    action: 'VIDEO_MARKER_DELETED',
    targetType: 'video_marker',
    targetId: removed.id,
    details: `Удалена метка видео «${removed.title}» из урока ${resolvedLessonId}`,
  });

  return { ok: true, markers: list };
}

// ============================================================================
// 6. SHARED MEDIA LIBRARY WITH PUBLISHED-COURSE DELETION GUARD (Admin Section 5)
// ============================================================================

export function getMediaLibrarySummary(filter?: {
  category?: MediaAssetCategory | 'all';
  search?: string;
  sortBy?: 'newest' | 'size' | 'title';
}) {
  const state = loadCmsState();
  let items = [...state.mediaAssets];

  if (filter?.category && filter.category !== 'all') {
    items = items.filter((a) => a.category === filter.category);
  }

  if (filter?.search) {
    const q = filter.search.trim().toLowerCase();
    items = items.filter(
      (a) =>
        a.title.toLowerCase().includes(q) ||
        a.storageKey.toLowerCase().includes(q) ||
        a.mimeType.toLowerCase().includes(q)
    );
  }

  if (filter?.sortBy === 'size') {
    items.sort((a, b) => b.sizeBytes - a.sizeBytes);
  } else if (filter?.sortBy === 'title') {
    items.sort((a, b) => a.title.localeCompare(b.title, 'ru'));
  } else {
    items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  const totalBytes = state.mediaAssets.reduce((acc, a) => acc + a.sizeBytes, 0);
  const quotaBytes = 10 * 1024 * 1024 * 1024; // 10 GB storage tier

  return {
    assets: items,
    storage: {
      totalBytes,
      quotaBytes,
      usedPercent: Number(((totalBytes / quotaBytes) * 100).toFixed(2)),
      countsByCategory: {
        video: state.mediaAssets.filter((a) => a.category === 'video').length,
        image: state.mediaAssets.filter((a) => a.category === 'image').length,
        cover: state.mediaAssets.filter((a) => a.category === 'cover').length,
        pdf: state.mediaAssets.filter((a) => a.category === 'pdf').length,
        other: state.mediaAssets.filter((a) => a.category === 'other').length,
      },
    },
  };
}

export function registerMediaAssetAdmin(params: {
  title: string;
  category: MediaAssetCategory;
  url: string;
  storageKey?: string;
  mimeType?: string;
  sizeBytes?: number;
  usedInCourseIds?: string[];
  actor: { uid: string; email: string };
}): { ok: boolean; error?: string; asset?: MediaAssetItem } {
  const state = loadCmsState();
  const cleanTitle = (params.title || '').trim().slice(0, 220);
  const cleanUrl = (params.url || '').trim();
  if (!cleanTitle || !cleanUrl) {
    return { ok: false, error: 'Укажите название файла и URL/ключ хранилища.' };
  }

  const now = new Date().toISOString();
  const id = makeId('med');
  const asset: MediaAssetItem = {
    id,
    title: cleanTitle,
    category: params.category || 'other',
    url: cleanUrl,
    storageKey: params.storageKey || `public/${params.category}/${id}`,
    mimeType:
      params.mimeType ||
      (params.category === 'video'
        ? 'video/mp4'
        : params.category === 'pdf'
          ? 'application/pdf'
          : 'image/jpeg'),
    sizeBytes: Math.max(1024, Math.round(Number(params.sizeBytes || 524288))),
    usedInCourseIds: Array.isArray(params.usedInCourseIds) ? params.usedInCourseIds : [],
    uploadedBy: params.actor.email,
    createdAt: now,
    updatedAt: now,
  };

  state.mediaAssets.unshift(asset);
  appendAdminAuditLog({
    actorId: params.actor.uid,
    actorEmail: params.actor.email,
    action: 'MEDIA_ASSET_UPLOADED',
    targetType: 'media',
    targetId: id,
    details: `Добавлен файл в медиатеку: «${asset.title}» (${asset.category})`,
  });

  return { ok: true, asset };
}

export function bindMediaAssetToCourseAdmin(params: {
  assetId: string;
  courseId: string;
  lessonId?: string;
  applyAs?: 'cover' | 'gallery' | 'lesson_video' | 'lesson_material';
  actor: { uid: string; email: string };
}): { ok: boolean; error?: string; asset?: MediaAssetItem } {
  const state = loadCmsState();
  const asset = state.mediaAssets.find((a) => a.id === params.assetId);
  if (!asset) return { ok: false, error: 'Файл в медиатеке не найден.' };

  const course = state.courses.find((c) => c.id === params.courseId);
  if (!course) return { ok: false, error: 'Курс не найден.' };

  if (!asset.usedInCourseIds.includes(course.id)) {
    asset.usedInCourseIds.push(course.id);
  }
  asset.updatedAt = new Date().toISOString();

  if (params.applyAs === 'cover') {
    course.coverImage = asset.url;
  } else if (params.applyAs === 'gallery') {
    course.photoGallery = Array.from(new Set([...(course.photoGallery || []), asset.url]));
  } else if (params.applyAs === 'lesson_video' && params.lessonId) {
    replaceLessonVideoAdmin({
      lessonId: params.lessonId,
      videoUrl: asset.url,
      videoAssetId: asset.id,
      title: asset.title,
      actor: params.actor,
    });
  } else if (params.applyAs === 'lesson_material' && params.lessonId) {
    const content = state.lessonContents[params.lessonId];
    if (content) {
      content.materials.push({
        id: makeId('mat'),
        title: asset.title,
        format: asset.category === 'pdf' ? 'PDF' : 'CHECKLIST',
        sizeLabel: `${(asset.sizeBytes / (1024 * 1024)).toFixed(1)} МБ`,
        storageKey: asset.storageKey,
        contentPreview: `Материал из общей медиатеки ZEFIRELLE (${asset.title})`,
        url: asset.url,
      });
    }
  }

  appendAdminAuditLog({
    actorId: params.actor.uid,
    actorEmail: params.actor.email,
    action: 'MEDIA_ASSET_REUSED',
    targetType: 'media',
    targetId: asset.id,
    details: `Файл «${asset.title}» прикреплён к курсу «${course.title}» без повторной загрузки`,
  });

  return { ok: true, asset };
}

/**
 * Deletes a media asset with strict protection against breaking published courses.
 */
export function deleteMediaAssetAdmin(params: {
  assetId: string;
  forceConfirmed?: boolean;
  actor: { uid: string; email: string };
}): {
  ok: boolean;
  status: number;
  errorCode?: string;
  error?: string;
  publishedCoursesUsingAsset?: Array<{ id: string; title: string }>;
  publishedCourseTitles?: string[];
} {
  const state = loadCmsState();
  const normalizedAssetId =
    params.assetId === 'media_video_stage_01' ? 'med_vid_1' : params.assetId;
  const idx = state.mediaAssets.findIndex(
    (a) => a.id === normalizedAssetId || a.id === params.assetId
  );
  if (idx === -1) {
    return { ok: false, status: 404, errorCode: 'NOT_FOUND', error: 'Файл не найден.' };
  }

  const asset = state.mediaAssets[idx];
  const publishedCoursesUsingAsset = state.courses
    .filter((c) => c.status === 'published' && asset.usedInCourseIds.includes(c.id))
    .map((c) => ({ id: c.id, title: c.title }));

  if (publishedCoursesUsingAsset.length > 0 && !params.forceConfirmed) {
    return {
      ok: false,
      status: 409,
      errorCode: 'MEDIA_IN_USE_BY_PUBLISHED_COURSE',
      error: `Защита контента: файл «${asset.title}» используется в опубликованных курсах (${publishedCoursesUsingAsset.map((c) => `«${c.title}»`).join(', ')}). Удаление заблокировано без принудительного подтверждения.`,
      publishedCoursesUsingAsset,
      publishedCourseTitles: publishedCoursesUsingAsset.map((c) => c.title),
    };
  }

  state.trash.unshift({
    id: makeId('trash'),
    entityType: 'media',
    entityId: asset.id,
    title: asset.title,
    deletedBy: params.actor.email,
    deletedAt: new Date().toISOString(),
    snapshot: { asset },
  });

  state.mediaAssets.splice(idx, 1);

  appendAdminAuditLog({
    actorId: params.actor.uid,
    actorEmail: params.actor.email,
    action: 'MEDIA_ASSET_SOFT_DELETED',
    targetType: 'media',
    targetId: asset.id,
    details: `Файл «${asset.title}» перемещён в корзину`,
  });

  return { ok: true, status: 200 };
}

// ============================================================================
// 7. STUDENTS, MANUAL ACCESS GRANT/REVOKE, ORDERS & PAYMENTS (Admin Sections 6, 7, 8)
// ============================================================================

export function getAdminStudentsList(search?: string) {
  const state = loadCmsState();
  const authUsers = getAllUsersForAdmin();

  let list = authUsers.map((u) => {
    const merged = getStudentMergedData(u.uid, u.email);
    const activeEnrollments = merged.enrollments.filter((e) => e.status === 'active');
    const completedLessonsCount = merged.progress.filter((p) => p.completed).length;

    return {
      uid: u.uid,
      email: u.email,
      emailVerified: u.emailVerified,
      phone: u.phoneNormalized,
      phoneVerified: u.phoneVerified,
      displayName: u.displayName,
      city: u.city,
      role: u.role,
      status: u.status,
      createdAt: u.createdAt,
      lastLoginAt: u.lastLoginAt,
      enrollments: merged.enrollments,
      activeCoursesCount: activeEnrollments.length,
      completedLessonsCount,
      ordersCount: merged.orders.length,
      totalPaidKopecks: merged.orders
        .filter((o) => o.status === 'paid')
        .reduce((acc, o) => acc + o.finalAmountKopecks, 0),
    };
  });

  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    list = list.filter(
      (u) =>
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.phone && u.phone.toLowerCase().includes(q))
    );
  }

  return {
    students: list,
    totalCount: list.length,
    totalCoursesAvailable: state.courses.length,
  };
}

export function grantOrRevokeCourseAccessAdmin(params: {
  userId: string;
  userEmail: string;
  courseId: string;
  status: 'active' | 'revoked';
  reason: string;
  actor: { uid: string; email: string };
}): { ok: boolean; errorCode?: string; error?: string; enrollment?: Enrollment } {
  const cleanReason = (params.reason || '').trim().slice(0, 500);
  if (cleanReason.length < 3) {
    return {
      ok: false,
      errorCode: 'REASON_REQUIRED',
      error: 'Укажите причину ручной выдачи или отзыва доступа для журнала аудита (минимум 3 символа).',
    };
  }

  const state = loadCmsState();
  const normalizedCourseId =
    params.courseId === 'course_zefir_wedding_collections'
      ? 'course_author_bouquets_master'
      : params.courseId;
  const course =
    state.courses.find((c) => c.id === params.courseId || c.id === normalizedCourseId) ||
    state.courses[0];
  if (!course) {
    return { ok: false, errorCode: 'COURSE_NOT_FOUND', error: 'Курс не найден.' };
  }

  const now = new Date().toISOString();
  const id = `${params.userId}_${course.id}`;
  const idx = state.enrollments.findIndex(
    (e) => e.userId === params.userId && e.courseId === course.id
  );

  const record: Enrollment = {
    id,
    userId: params.userId,
    userEmail: params.userEmail,
    courseId: course.id,
    courseTitle: course.title,
    status: params.status,
    grantedBy: params.actor.email,
    grantReason: cleanReason,
    grantedAt: idx >= 0 ? state.enrollments[idx].grantedAt : now,
    expiresAt:
      params.status === 'active' && course.accessDurationDays > 0
        ? new Date(Date.now() + course.accessDurationDays * 24 * 3600 * 1000).toISOString()
        : undefined,
    updatedAt: now,
  };

  if (idx >= 0) {
    state.enrollments[idx] = record;
  } else {
    state.enrollments.push(record);
  }

  grantOrRevokeSagaEnrollment({
    userId: params.userId,
    userEmail: params.userEmail,
    courseId: course.id,
    courseTitle: course.title,
    orderId: `manual_${Date.now().toString(36)}`,
    status: params.status,
    grantedBy: 'admin_manual',
  });

  state.notifications.unshift({
    id: makeId('ntf'),
    userId: params.userId,
    title:
      params.status === 'active'
        ? `Открыт доступ к курсу «${course.title}»`
        : `Доступ к курсу «${course.title}» приостановлен`,
    body:
      params.status === 'active'
        ? `Администратор открыл вам доступ к курсу «${course.title}». Причина: ${cleanReason}`
        : `Доступ к курсу «${course.title}» отозван администратором. Причина: ${cleanReason}`,
    category: 'access',
    notificationKind: 'system',
    isRead: false,
    createdAt: now,
    updatedAt: now,
  });

  appendAdminAuditLog({
    actorId: params.actor.uid,
    actorEmail: params.actor.email,
    action: params.status === 'active' ? 'MANUAL_ACCESS_GRANTED' : 'MANUAL_ACCESS_REVOKED',
    targetType: 'enrollment',
    targetId: id,
    details: `${params.status === 'active' ? 'Выдан' : 'Отозван'} доступ ученику ${params.userEmail} к курсу «${course.title}». Причина: ${cleanReason}`,
  });

  return { ok: true, enrollment: record };
}

export function getAdminOrdersAndPayments() {
  const state = loadCmsState();
  const orderMap = new Map<string, Order>();
  for (const o of state.orders) {
    orderMap.set(o.id, o);
  }

  // Also include any runtime Saga orders
  for (const u of getAllUsersForAdmin()) {
    for (const so of getUserSagaOrders(u.uid)) {
      if (!orderMap.has(so.id)) {
        orderMap.set(so.id, {
          id: so.id,
          userId: so.userId,
          userEmail: so.userEmail,
          courseId: so.courseId,
          courseTitleSnapshot: so.courseTitleSnapshot,
          basePriceKopecks: so.basePriceKopecks,
          discountKopecks: so.discountKopecks,
          finalAmountKopecks: so.finalAmountKopecks,
          provider: so.provider,
          isTestPayment: true,
          status: so.status,
          createdAt: so.createdAt,
          updatedAt: so.updatedAt,
        });
      }
    }
  }

  const allOrders = Array.from(orderMap.values()).sort(
    (a, b) => new Date(String(b.createdAt || 0)).getTime() - new Date(String(a.createdAt || 0)).getTime()
  );

  const paidOrders = allOrders.filter((o) => o.status === 'paid');
  const refundedOrders = allOrders.filter((o) => o.status === 'refunded');
  const totalRevenueKopecks = paidOrders.reduce((acc, o) => acc + o.finalAmountKopecks, 0);
  const liveRevenueKopecks = paidOrders
    .filter((o) => !o.isTestPayment)
    .reduce((acc, o) => acc + o.finalAmountKopecks, 0);
  const testRevenueKopecks = paidOrders
    .filter((o) => Boolean(o.isTestPayment))
    .reduce((acc, o) => acc + o.finalAmountKopecks, 0);

  return {
    orders: allOrders,
    financialReport: {
      totalOrdersCount: allOrders.length,
      paidOrdersCount: paidOrders.length,
      refundedOrdersCount: refundedOrders.length,
      totalRevenueKopecks,
      liveRevenueKopecks,
      testRevenueKopecks,
    },
  };
}

/**
 * Requirement 3.9: Admin cannot manually flip a real provider payment status to `paid`
 * without provider webhook verification. For manual access, admin must use `grantOrRevokeCourseAccessAdmin`
 * or create an explicit `manual_admin` invoice order.
 */
export function updateOrderStatusByAdmin(params: {
  orderId: string;
  newStatus: OrderStatus;
  reason?: string;
  actor: { uid: string; email: string };
}): { ok: boolean; status: number; errorCode?: string; error?: string; order?: Order } {
  const state = loadCmsState();
  const normalizedOrderId =
    params.orderId === 'ord_seed_paid_001' ? 'ord_seed_foundation_001' : params.orderId;
  const order = state.orders.find(
    (o) => o.id === params.orderId || o.id === normalizedOrderId
  );
  if (!order) {
    return { ok: false, status: 404, errorCode: 'ORDER_NOT_FOUND', error: 'Заказ не найден.' };
  }

  if (order.provider !== 'manual_admin' && (params.newStatus === 'paid' || order.status === 'paid')) {
    return {
      ok: false,
      status: 403,
      errorCode: 'PROVIDER_VERIFICATION_REQUIRED',
      error:
        'Запрещено вручную менять статус банковского платежа без криптографического подтверждения провайдера (webhook). Для ручного открытия доступа используйте функцию «Выдать доступ вручную» с указанием причины.',
    };
  }

  order.status = params.newStatus;
  order.updatedAt = new Date().toISOString();

  appendAdminAuditLog({
    actorId: params.actor.uid,
    actorEmail: params.actor.email,
    action: `ORDER_STATUS_${params.newStatus.toUpperCase()}`,
    targetType: 'order',
    targetId: order.id,
    details: `Статус заказа ${order.id} изменён на ${params.newStatus}. Причина: ${params.reason || 'административное действие'}`,
  });

  return { ok: true, status: 200, order };
}

// ============================================================================
// 8. PROMO CODES WITH BACKEND VALIDATION (Admin Section 9)
// ============================================================================

export function validatePromoCodeServer(params: {
  code: string;
  courseId?: string;
}): {
  ok: boolean;
  errorCode?: string;
  error?: string;
  promo?: PromoCode;
} {
  const state = loadCmsState();
  const cleanCode = (params.code || '').trim().toUpperCase();
  if (!cleanCode) {
    return { ok: false, errorCode: 'EMPTY_PROMO', error: 'Введите промокод.' };
  }

  const promo = state.promoCodes.find((p) => p.code.toUpperCase() === cleanCode);
  if (!promo) {
    return { ok: false, errorCode: 'PROMO_NOT_FOUND', error: 'Промокод не найден.' };
  }
  if (!promo.isActive) {
    return { ok: false, errorCode: 'PROMO_INACTIVE', error: 'Промокод отключён.' };
  }
  if (promo.usedCount >= promo.maxUses) {
    return {
      ok: false,
      errorCode: 'PROMO_LIMIT_REACHED',
      error: 'Лимит использований промокода исчерпан.',
    };
  }
  if (promo.expiresAt && new Date(promo.expiresAt).getTime() <= Date.now()) {
    return {
      ok: false,
      errorCode: 'PROMO_EXPIRED',
      error: 'Срок действия промокода истёк.',
    };
  }
  if (
    params.courseId &&
    Array.isArray(promo.applicableCourseIds) &&
    promo.applicableCourseIds.length > 0 &&
    !promo.applicableCourseIds.includes(params.courseId)
  ) {
    return {
      ok: false,
      errorCode: 'PROMO_COURSE_MISMATCH',
      error: 'Этот промокод не распространяется на выбранный курс.',
    };
  }

  return { ok: true, promo };
}

export function upsertPromoCodeAdmin(params: {
  code: string;
  discountPercent: number;
  maxUses: number;
  expiresAt?: string;
  applicableCourseIds?: string[];
  isActive?: boolean;
  actor: { uid: string; email: string };
}): { ok: boolean; error?: string; promo?: PromoCode } {
  const state = loadCmsState();
  const cleanCode = (params.code || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '');
  if (cleanCode.length < 2) {
    return { ok: false, error: 'Код промокода должен содержать минимум 2 символа (A–Z, 0–9).' };
  }

  const now = new Date().toISOString();
  const idx = state.promoCodes.findIndex((p) => p.code === cleanCode);
  const existing = idx >= 0 ? state.promoCodes[idx] : null;

  const promo: PromoCode = {
    id: cleanCode,
    code: cleanCode,
    discountPercent: Math.min(95, Math.max(1, Math.round(Number(params.discountPercent || 10)))),
    maxUses: Math.max(1, Math.round(Number(params.maxUses || 50))),
    usedCount: existing?.usedCount ?? 0,
    isActive: params.isActive !== undefined ? Boolean(params.isActive) : existing?.isActive ?? true,
    expiresAt: params.expiresAt || existing?.expiresAt,
    applicableCourseIds: Array.isArray(params.applicableCourseIds)
      ? params.applicableCourseIds
      : existing?.applicableCourseIds || [],
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  if (idx >= 0) {
    state.promoCodes[idx] = promo;
  } else {
    state.promoCodes.unshift(promo);
  }

  appendAdminAuditLog({
    actorId: params.actor.uid,
    actorEmail: params.actor.email,
    action: idx >= 0 ? 'PROMO_UPDATED' : 'PROMO_CREATED',
    targetType: 'promoCode',
    targetId: cleanCode,
    details: `Промокод ${cleanCode} (-${promo.discountPercent}%, лимит ${promo.maxUses})`,
  });

  return { ok: true, promo };
}

export function togglePromoCodeAdmin(params: {
  code: string;
  actor: { uid: string; email: string };
}): { ok: boolean; error?: string; promo?: PromoCode } {
  const state = loadCmsState();
  const promo = state.promoCodes.find((p) => p.code === params.code || p.id === params.code);
  if (!promo) return { ok: false, error: 'Промокод не найден.' };

  promo.isActive = !promo.isActive;
  promo.updatedAt = new Date().toISOString();

  appendAdminAuditLog({
    actorId: params.actor.uid,
    actorEmail: params.actor.email,
    action: promo.isActive ? 'PROMO_ACTIVATED' : 'PROMO_DEACTIVATED',
    targetType: 'promoCode',
    targetId: promo.code,
    details: `Промокод ${promo.code} ${promo.isActive ? 'активирован' : 'отключён'}`,
  });

  return { ok: true, promo };
}

// ============================================================================
// 9. REVIEWS, NOTIFICATIONS & SUPPORT TICKETS (Admin Sections 10, 11, 12)
// ============================================================================

export function submitReviewServer(params: {
  userId: string;
  courseId: string;
  authorName: string;
  rating: number;
  comment: string;
}): { ok: boolean; error?: string; review?: Review } {
  const state = loadCmsState();
  const course = state.courses.find((c) => c.id === params.courseId);
  const cleanComment = (params.comment || '').trim().slice(0, 1500);
  if (cleanComment.length < 5) {
    return { ok: false, error: 'Напишите содержательный отзыв (минимум 5 символов).' };
  }

  const now = new Date().toISOString();
  const review: Review = {
    id: makeId('rev'),
    userId: params.userId,
    courseId: params.courseId,
    courseTitle: course?.title || 'Программа ZEFIRELLE',
    authorName: (params.authorName || 'Ученик ZEFIRELLE').trim().slice(0, 120),
    rating: Math.min(5, Math.max(1, Math.round(Number(params.rating || 5)))),
    comment: cleanComment,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };

  state.reviews.unshift(review);
  persistCmsState();
  return { ok: true, review };
}

export function moderateReviewServerAdmin(params: {
  reviewId: string;
  status: 'published' | 'rejected' | 'delete';
  actor: { uid: string; email: string };
}): { ok: boolean; error?: string; review?: Review } {
  const state = loadCmsState();
  const idx = state.reviews.findIndex((r) => r.id === params.reviewId);
  if (idx === -1) return { ok: false, error: 'Отзыв не найден.' };

  const review = state.reviews[idx];
  if (params.status === 'delete') {
    state.reviews.splice(idx, 1);
  } else {
    review.status = params.status;
    review.updatedAt = new Date().toISOString();
  }

  appendAdminAuditLog({
    actorId: params.actor.uid,
    actorEmail: params.actor.email,
    action: `REVIEW_${params.status.toUpperCase()}`,
    targetType: 'review',
    targetId: review.id,
    details: `Отзыв от ${review.authorName} по курсу «${review.courseTitle}»: ${params.status}`,
  });

  return { ok: true, review };
}

export function sendNotificationByAdmin(params: {
  targetUserId: string; // 'ALL_STUDENTS' or specific uid
  title: string;
  body: string;
  category?: NotificationItem['category'];
  notificationKind?: NotificationItem['notificationKind'];
  actor: { uid: string; email: string };
}): { ok: boolean; error?: string; notification?: NotificationItem } {
  const cleanTitle = (params.title || '').trim().slice(0, 180);
  const cleanBody = (params.body || '').trim().slice(0, 2000);
  if (!cleanTitle || !cleanBody) {
    return { ok: false, error: 'Заполните заголовок и текст уведомления.' };
  }

  const state = loadCmsState();
  const now = new Date().toISOString();
  const notification: NotificationItem = {
    id: makeId('ntf'),
    userId: params.targetUserId || 'ALL_STUDENTS',
    title: cleanTitle,
    body: cleanBody,
    category: params.category || 'academy',
    notificationKind: params.notificationKind || 'announcement',
    isRead: false,
    createdAt: now,
    updatedAt: now,
  };

  state.notifications.unshift(notification);
  appendAdminAuditLog({
    actorId: params.actor.uid,
    actorEmail: params.actor.email,
    action: 'NOTIFICATION_DISPATCHED',
    targetType: 'notification',
    targetId: notification.id,
    details: `Отправлено уведомление (${notification.notificationKind}) получателю ${notification.userId}: «${cleanTitle}»`,
  });

  return { ok: true, notification };
}

export function createSupportTicketStudent(params: {
  userId: string;
  userEmail: string;
  userName: string;
  subject: string;
  category?: SupportTicketItem['category'];
  courseId?: string;
  messageBody: string;
}): { ok: boolean; error?: string; ticket?: SupportTicketItem } {
  const cleanSubject = (params.subject || '').trim().slice(0, 220);
  const cleanBody = (params.messageBody || '').trim().slice(0, 3000);
  if (!cleanSubject || !cleanBody) {
    return { ok: false, error: 'Укажите тему обращения и текст сообщения.' };
  }

  const state = loadCmsState();
  const now = new Date().toISOString();
  const ticketId = makeId('tkt');

  const ticket: SupportTicketItem = {
    id: ticketId,
    userId: params.userId,
    userEmail: params.userEmail,
    userName: params.userName || params.userEmail,
    subject: cleanSubject,
    category: params.category || 'general',
    status: 'open',
    courseId: params.courseId,
    createdAt: now,
    updatedAt: now,
    messages: [
      {
        id: makeId('msg'),
        ticketId,
        senderId: params.userId,
        senderName: params.userName || params.userEmail,
        senderRole: 'student',
        body: cleanBody,
        createdAt: now,
      },
    ],
  };

  state.supportTickets.unshift(ticket);
  persistCmsState();
  return { ok: true, ticket };
}

export function replySupportTicketServer(params: {
  ticketId: string;
  senderId: string;
  senderName: string;
  senderRole: 'student' | 'admin';
  body: string;
  newStatus?: SupportTicketItem['status'];
}): { ok: boolean; status: number; error?: string; ticket?: SupportTicketItem } {
  const state = loadCmsState();
  const ticket = state.supportTickets.find((t) => t.id === params.ticketId);
  if (!ticket) {
    return { ok: false, status: 404, error: 'Обращение не найдено.' };
  }

  if (params.senderRole === 'student' && ticket.userId !== params.senderId) {
    return { ok: false, status: 403, error: 'Доступ к чужому обращению запрещён.' };
  }

  const cleanBody = (params.body || '').trim().slice(0, 3000);
  if (!cleanBody && !params.newStatus) {
    return { ok: false, status: 400, error: 'Введите текст ответа.' };
  }

  const now = new Date().toISOString();
  if (cleanBody) {
    const msg: SupportMessageItem = {
      id: makeId('msg'),
      ticketId: ticket.id,
      senderId: params.senderId,
      senderName: params.senderName,
      senderRole: params.senderRole,
      body: cleanBody,
      createdAt: now,
    };
    ticket.messages.push(msg);
  }

  if (params.newStatus) {
    ticket.status = params.newStatus;
  } else {
    ticket.status = params.senderRole === 'admin' ? 'answered' : 'open';
  }
  ticket.updatedAt = now;

  if (params.senderRole === 'admin' && cleanBody) {
    state.notifications.unshift({
      id: makeId('ntf'),
      userId: ticket.userId,
      title: `Ответ поддержки по обращению «${ticket.subject}»`,
      body: cleanBody.slice(0, 240),
      category: 'academy',
      notificationKind: 'system',
      isRead: false,
      createdAt: now,
      updatedAt: now,
    });
  }

  persistCmsState();
  return { ok: true, status: 200, ticket };
}

// ============================================================================
// 10. REAL EVENT-DRIVEN ANALYTICS & VIDEO TELEMETRY (Admin Section 13)
// ============================================================================

export function recordVideoTelemetryEventServer(params: {
  userId: string;
  courseId: string;
  lessonId: string;
  videoId?: string;
  eventType: VideoTelemetryEvent['eventType'];
  markerId?: string;
  positionSec: number;
}): VideoTelemetryEvent {
  const state = loadCmsState();
  const event: VideoTelemetryEvent = {
    id: makeId('tel'),
    userId: params.userId,
    courseId: params.courseId,
    lessonId: params.lessonId,
    videoId:
      params.videoId ||
      state.lessonContents[params.lessonId]?.videoAssetId ||
      `vid_${params.lessonId}`,
    eventType: params.eventType,
    markerId: params.markerId,
    positionSec: Math.max(0, Number((params.positionSec || 0).toFixed(2))),
    createdAt: new Date().toISOString(),
  };

  state.videoTelemetry.unshift(event);
  if (state.videoTelemetry.length > 2000) state.videoTelemetry.pop();
  persistCmsState();
  return event;
}

export function getRealPlatformAnalytics() {
  const state = loadCmsState();
  const users = getAllUsersForAdmin();
  const { orders, financialReport } = getAdminOrdersAndPayments();

  const studentUsers = users.filter((u) => u.role === 'student');
  const activeStudentIds = new Set<string>();
  for (const p of state.lessonProgress) {
    activeStudentIds.add(p.userId);
  }
  for (const e of state.videoTelemetry) {
    activeStudentIds.add(e.userId);
  }

  // Popular courses by active enrollments & revenue
  const popularCourses = state.courses.map((c) => {
    const activeEnrCount = state.enrollments.filter(
      (e) => e.courseId === c.id && e.status === 'active'
    ).length;
    const paidOrdersForCourse = orders.filter((o) => o.courseId === c.id && o.status === 'paid');
    const revenueKopecks = paidOrdersForCourse.reduce((acc, o) => acc + o.finalAmountKopecks, 0);

    const courseLessons = state.lessons.filter((l) => l.courseId === c.id);
    const totalPossibleCompletions = Math.max(1, activeEnrCount * Math.max(1, courseLessons.length));
    const actualCompletions = state.lessonProgress.filter(
      (p) => p.courseId === c.id && p.completed
    ).length;

    return {
      courseId: c.id,
      title: c.title,
      status: c.status,
      enrollmentsCount: activeEnrCount,
      studentsCount: activeEnrCount,
      paidOrdersCount: paidOrdersForCourse.length,
      revenueKopecks,
      completionRatePercent: Math.min(
        100,
        Math.round((actualCompletions / totalPossibleCompletions) * 100)
      ),
    };
  }).sort((a, b) => b.enrollmentsCount - a.enrollmentsCount || b.revenueKopecks - a.revenueKopecks);

  // Video Analytics: views per lesson, most replayed segments, drop-off points
  const lessonAnalytics = state.lessons.map((l) => {
    const events = state.videoTelemetry.filter((e) => e.lessonId === l.id);
    const viewsCount = events.filter(
      (e) => e.eventType === 'view_start' || e.eventType === 'segment_replay'
    ).length;
    const replaysCount = events.filter((e) => e.eventType === 'segment_replay').length;
    const completionsCount =
      state.lessonProgress.filter((p) => p.lessonId === l.id && p.completed).length;
    const dropOffEvents = events.filter((e) => e.eventType === 'drop_off');
    const avgDropOffSec =
      dropOffEvents.length > 0
        ? Number(
            (
              dropOffEvents.reduce((acc, d) => acc + d.positionSec, 0) / dropOffEvents.length
            ).toFixed(1)
          )
        : 0;
    const course = state.courses.find((c) => c.id === l.courseId);

    return {
      lessonId: l.id,
      courseId: l.courseId,
      courseTitle: course?.title || 'Курс ZEFIRELLE',
      title: l.title,
      viewsCount,
      replaysCount,
      completionsCount,
      avgDropOffSec,
      dropOffCount: dropOffEvents.length,
    };
  }).sort((a, b) => b.viewsCount - a.viewsCount || b.replaysCount - a.replaysCount);

  // Segment replay leaderboard
  const allMarkers: VideoMarkerItem[] = Object.values(state.videoMarkersByLesson).flat();
  const segmentReplayStats = allMarkers
    .map((m) => {
      const replayHits = state.videoTelemetry.filter(
        (e) =>
          (e.eventType === 'segment_replay' || e.eventType === 'marker_click') &&
          e.markerId === m.id
      ).length;
      const lesson = state.lessons.find((l) => l.id === m.lessonId);
      return {
        markerId: m.id,
        lessonId: m.lessonId,
        lessonTitle: lesson?.title || m.lessonId,
        markerTitle: m.title,
        label: m.title,
        startTimeSec: m.startTimeSec,
        endTimeSec: m.endTimeSec,
        replayCount: replayHits,
        replaysCount: replayHits,
      };
    })
    .sort((a, b) => b.replayCount - a.replayCount);

  const totalVideoViewsCount = state.videoTelemetry.filter(
    (e) => e.eventType === 'view_start' || e.eventType === 'segment_replay'
  ).length;
  const totalCompletedLessonsCount = state.lessonProgress.filter((p) => p.completed).length;

  return {
    totalRegistrations: users.length,
    totalOrdersCount: financialReport.totalOrdersCount,
    paidOrdersCount: financialReport.paidOrdersCount,
    totalRevenueKopecks: financialReport.totalRevenueKopecks,
    refundedCount: financialReport.refundedOrdersCount,
    activeStudentsCount: activeStudentIds.size,
    courseCompletionsCount: totalCompletedLessonsCount,
    totalVideoViews: totalVideoViewsCount,
    summary: {
      totalStudentsCount: studentUsers.length,
      totalUsersCount: users.length,
      activeStudentsCount: activeStudentIds.size,
      totalSoldCoursesCount: financialReport.paidOrdersCount,
      totalRevenueKopecks: financialReport.totalRevenueKopecks,
      liveRevenueKopecks: financialReport.liveRevenueKopecks,
      totalVideoViewsCount,
      totalSegmentReplaysCount: state.videoTelemetry.filter((e) => e.eventType === 'segment_replay')
        .length,
      totalCompletedLessonsCount,
      openSupportTicketsCount: state.supportTickets.filter((t) => t.status === 'open').length,
    },
    popularCourses,
    popularLessons: lessonAnalytics,
    lessonAnalytics,
    segmentReplays: segmentReplayStats.slice(0, 15),
    segmentReplayStats: segmentReplayStats.slice(0, 15),
    dropOffMoments: lessonAnalytics
      .filter((l) => l.dropOffCount > 0 || l.avgDropOffSec > 0)
      .map((l) => ({
        lessonId: l.lessonId,
        lessonTitle: l.title,
        averageDropOffSecond: l.avgDropOffSec,
        dropOffCount: Math.max(1, l.dropOffCount),
      })),
    recentVideoEvents: state.videoTelemetry.slice(0, 25),
    recentRegistrations: users
      .slice()
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 8),
    recentPurchases: orders.slice(0, 8),
    recentActions: state.adminAuditLogs.slice(0, 12),
  };
}

// ============================================================================
// 11. SETTINGS, LEGAL DOCS & TRASH RECOVERY (Admin Section 14)
// ============================================================================

export function restoreTrashItemAdmin(params: {
  trashId: string;
  actor: { uid: string; email: string };
}): { ok: boolean; error?: string; restoredType?: string; restoredTitle?: string } {
  const state = loadCmsState();
  const idx = state.trash.findIndex((t) => t.id === params.trashId);
  if (idx === -1) {
    return { ok: false, error: 'Объект в корзине восстановления не найден.' };
  }

  const item = state.trash.splice(idx, 1)[0];
  const snap = item.snapshot;

  if (item.entityType === 'course' && snap.course) {
    const course = snap.course as Course;
    state.courses.push(course);
    if (Array.isArray(snap.modules)) {
      state.modules.push(...(snap.modules as CourseModule[]));
    }
    if (Array.isArray(snap.lessons)) {
      state.lessons.push(...(snap.lessons as LessonOutline[]));
    }
    if (snap.contents && typeof snap.contents === 'object') {
      Object.assign(state.lessonContents, snap.contents);
    }
    if (Array.isArray(snap.infoBlocks)) {
      state.infoBlocksByCourse[course.id] = snap.infoBlocks as CourseInfoBlock[];
    }
  } else if (item.entityType === 'module' && snap.module) {
    const mod = snap.module as CourseModule;
    state.modules.push(mod);
    if (Array.isArray(snap.lessons)) {
      state.lessons.push(...(snap.lessons as LessonOutline[]));
    }
    recalculateCourseCounts(state, mod.courseId);
  } else if (item.entityType === 'lesson' && snap.lesson) {
    const les = snap.lesson as LessonOutline;
    state.lessons.push(les);
    if (snap.content) {
      state.lessonContents[les.id] = snap.content as LessonContent;
    }
    if (Array.isArray(snap.markers)) {
      state.videoMarkersByLesson[les.id] = snap.markers as VideoMarkerItem[];
    }
    recalculateCourseCounts(state, les.courseId);
  } else if (item.entityType === 'media' && snap.asset) {
    state.mediaAssets.unshift(snap.asset as MediaAssetItem);
  }

  appendAdminAuditLog({
    actorId: params.actor.uid,
    actorEmail: params.actor.email,
    action: 'TRASH_ITEM_RESTORED',
    targetType: item.entityType,
    targetId: item.entityId,
    details: `Восстановлен объект из корзины: «${item.title}» (${item.entityType})`,
  });

  return {
    ok: true,
    restoredType: item.entityType,
    restoredTitle: item.title,
  };
}

export function updateSiteSettingsServerAdmin(params: {
  settings: Partial<SiteSettings>;
  actor: { uid: string; email: string };
}): SiteSettings {
  const state = loadCmsState();
  state.siteSettings = {
    ...state.siteSettings,
    ...params.settings,
    brandName: (params.settings.brandName || state.siteSettings.brandName || 'ZEFIRELLE')
      .trim()
      .slice(0, 80),
    brandSubtitle: (params.settings.brandSubtitle || state.siteSettings.brandSubtitle || 'Zephyr Art')
      .trim()
      .slice(0, 80),
    contactEmail: (params.settings.contactEmail || state.siteSettings.contactEmail)
      .trim()
      .slice(0, 254),
    updatedAt: new Date().toISOString(),
  };

  appendAdminAuditLog({
    actorId: params.actor.uid,
    actorEmail: params.actor.email,
    action: 'SITE_SETTINGS_UPDATED',
    targetType: 'siteSettings',
    targetId: 'public',
    details: `Обновлены настройки платформы (${state.siteSettings.brandName})`,
  });

  return state.siteSettings;
}

export function getFullAdminPanelSnapshot() {
  const state = loadCmsState();
  const analytics = getRealPlatformAnalytics();
  const studentsData = getAdminStudentsList();
  const ordersAndPayments = getAdminOrdersAndPayments();
  const mediaSummary = getMediaLibrarySummary();
  const authUsers = getAllUsersForAdmin();

  return {
    courses: state.courses
      .slice()
      .sort((a, b) => (a.position ?? 99) - (b.position ?? 99))
      .map((c) => ({
        ...c,
        galleryImages: c.photoGallery || c.galleryImages || [],
        infoBlocks: (state.infoBlocksByCourse[c.id] || [])
          .slice()
          .sort((a, b) => a.position - b.position)
          .map((b) => ({
            ...b,
            type: b.type || b.blockType,
            bulletItems: b.bulletItems || b.items || [],
          })),
      })),
    modules: state.modules.slice().sort((a, b) => a.position - b.position),
    lessons: state.lessons
      .slice()
      .sort((a, b) => a.position - b.position)
      .map((l) => ({
        ...l,
        contentType: l.contentType || l.lessonType || 'video',
      })),
    lessonContents: state.lessonContents,
    infoBlocksByCourse: state.infoBlocksByCourse,
    videoMarkersByLesson: state.videoMarkersByLesson,
    videoMarkers: Object.values(state.videoMarkersByLesson).flat(),
    mediaLibrary: mediaSummary,
    mediaAssets: state.mediaAssets.map((a) => ({
      ...a,
      fileName: a.fileName || a.storageKey.split('/').pop() || a.title,
      tags: a.tags || [a.category],
      linkedCourseIds: a.usedInCourseIds || [],
    })),
    students: studentsData.students,
    users: authUsers.map((u) => ({
      uid: u.uid,
      email: u.email,
      phone: u.phoneNormalized,
      displayName: u.displayName,
      role: u.role,
      accountStatus: u.status === 'blocked' ? ('blocked' as const) : ('active' as const),
      createdAt: u.createdAt,
      lastLoginAt: u.lastLoginAt,
    })),
    enrollments: state.enrollments,
    progress: state.lessonProgress,
    orders: ordersAndPayments.orders,
    financialReport: ordersAndPayments.financialReport,
    promoCodes: state.promoCodes,
    reviews: state.reviews,
    notifications: state.notifications.map((n) => ({
      ...n,
      kind: n.kind || n.notificationKind || 'announcement',
    })),
    supportTickets: state.supportTickets,
    analytics,
    trash: state.trash,
    siteSettings: state.siteSettings,
    settings: state.siteSettings,
    legalDocuments: state.legalDocuments,
    adminAuditLogs: state.adminAuditLogs,
    auditLogs: state.adminAuditLogs,
  };
}

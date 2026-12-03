import { Course, CourseModule, LegalDocument, LessonContent, LessonOutline, SiteSettings } from '../types/platform';

export const BRAND_IMAGES = {
  originalLogo: '/assets/aistudio/________________ZEFIRELLE___________4010da08.png',
  heroBackground: '/assets/aistudio/zefirelle_clean_background_2048x701_8e8a0138.webp',
  heroBouquet: '/src/assets/images/zefirelle_hero_bouquet_1796232157342.jpg',
  skillFlowers: '/src/assets/images/zefirelle_skill_flowers_1796232050133.jpg',
  skillBouquets: '/src/assets/images/zefirelle_skill_bouquets_1796232051851.jpg',
  skillTextures: '/src/assets/images/zefirelle_skill_textures_1796232157888.jpg',
  skillGiftbox: '/src/assets/images/zefirelle_skill_giftbox_1796232049730.jpg',
  skillSignature: '/src/assets/images/zefirelle_skill_signature_1796232106182.jpg',
};

export interface SkillPillar {
  index: string;
  title: string;
  description: string;
  image: string;
  alt: string;
}

export const LEARNING_PILLARS: SkillPillar[] = [
  {
    index: '01',
    title: 'Создавать зефирные цветы любой сложности',
    description:
      'Постановка руки, работа с кондитерскими насадками, температура стабилизации массы и натуральное окрашивание для живой фактуры роз, пионов и ранункулюсов.',
    image: BRAND_IMAGES.skillFlowers,
    alt: 'Зефирные розы и пионы пудрово-розового и сливочного оттенков на керамическом блюде',
  },
  {
    index: '02',
    title: 'Собирать авторские букеты и композиции',
    description:
      'Флористический баланс, архитектурная сборка каркаса, колористика пастельных букетов и надёжная фиксация каждого цветка без потери нежности.',
    image: BRAND_IMAGES.skillBouquets,
    alt: 'Авторский букет из зефирных цветов в плиссированной кремовой бумаге с золотистой лентой',
  },
  {
    index: '03',
    title: 'Работать с различными формами и текстурами',
    description:
      'Гортензии, тюльпаны, анемоны, резная фисташковая листва и бархатистая сахарная вуаль — владение профессиональными насадками и многослойной пластикой.',
    image: BRAND_IMAGES.skillTextures,
    alt: 'Зефирные гортензии, тюльпаны и лепестки рядом с латунными кондитерскими насадками',
  },
  {
    index: '04',
    title: 'Оформлять подарочные наборы и десерты',
    description:
      'Премиальная упаковка в шляпные коробки и шкатулки, подбор тишью и лент, правила хранения и деликатной транспортировки готовых коллекций.',
    image: BRAND_IMAGES.skillGiftbox,
    alt: 'Подарочные наборы из зефирных роз в бордовой и кремовой упаковке ателье',
  },
  {
    index: '05',
    title: 'Создавать уникальные авторские работы',
    description:
      'Разработка собственного почерка, сезонных коллекций и скульптурных десертных композиций уровня европейского кондитерского ателье.',
    image: BRAND_IMAGES.skillSignature,
    alt: 'Скульптурная авторская композиция из зефирных цветов на фарфоровой вазе в ателье',
  },
];

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  brandName: 'ZEFIRELLE',
  brandSubtitle: 'Zephyr Art',
  customLogoUrl: BRAND_IMAGES.originalLogo,
  contactEmail: 'atelier@zefirelle.ru',
  contactPhone: '+7 (495) 000-00-00',
  telegramHandle: '@zefirelle_atelier',
  city: 'Москва · Онлайн-академия по всему миру',
  paymentProviderMode: 'yookassa_sandbox',
  videoProviderMode: 'kinescope_adapter',
};

export interface SeedCourseBundle {
  course: Omit<Course, 'createdAt' | 'updatedAt'>;
  modules: Omit<CourseModule, 'createdAt' | 'updatedAt'>[];
  lessons: Omit<LessonOutline, 'createdAt' | 'updatedAt'>[];
  contents: Omit<LessonContent, 'updatedAt'>[];
}

export const INITIAL_SEED_COURSES: SeedCourseBundle[] = [
  {
    course: {
      id: 'course_zefir_floristry_foundation',
      slug: 'iskusstvo-zefirnoy-floristiki',
      title: 'Искусство зефирной флористики: полный базовый курс',
      subtitle: 'От стабильной заварной массы на натуральном пюре до первых подарочных шляпных коробок',
      description:
        'Флагманская программа кондитерской академии ZEFIRELLE для тех, кто хочет освоить зефирную флористику системно и без компромиссов в эстетике. Вы изучите физику агар-агара, научитесь работать с тремя базовыми ягодными и фруктовыми пюре, поставите руку для отсадки семи видов цветов и соберёте две готовые подарочные композиции.',
      authorName: 'Мастера ателье ZEFIRELLE',
      authorTitle: 'Основатели кондитерского ателье и образовательной академии Zephyr Art',
      coverImage: BRAND_IMAGES.skillFlowers,
      priceKopecks: 1890000,
      oldPriceKopecks: 2450000,
      accessDurationDays: 365,
      level: 'beginner',
      lessonsCount: 5,
      modulesCount: 2,
      outcomes: [
        'Стабильная зефирная масса с нежной матовой текстурой без липкости и кристаллизации',
        'Уверенная отсадка садовой розы, пышного пиона, ранункулюса, тюльпана и листвы',
        'Натуральное пастельное окрашивание в благородной палитре пудры, пыльной розы и фисташки',
        'Сборка и премиальное оформление подарочной шляпной коробки с расчётом себестоимости',
      ],
      materialsSummary:
        'Технологические карты рецептур (PDF), таблица пересчёта ингредиентов и себестоимости (XLSX), гид по насадкам и натуральным красителям.',
      status: 'published',
      position: 1,
    },
    modules: [
      {
        id: 'mod_foundation_1',
        courseId: 'course_zefir_floristry_foundation',
        courseStatus: 'published',
        title: 'Модуль 1. Технология идеальной зефирной массы и инвентарь',
        description: 'Подготовка рабочего места, подбор агар-агара, уваривание яблочно-ягодного пюре и контроль температурного окна.',
        position: 1,
      },
      {
        id: 'mod_foundation_2',
        courseId: 'course_zefir_floristry_foundation',
        courseStatus: 'published',
        title: 'Модуль 2. Постановка руки, цветы и подарочная композиция',
        description: 'Пошаговая отсадка садовых роз, пионов и фисташковой листвы, стабилизация и оформление шляпной коробки.',
        position: 2,
      },
    ],
    lessons: [
      {
        id: 'les_f1_inventory',
        courseId: 'course_zefir_floristry_foundation',
        moduleId: 'mod_foundation_1',
        courseStatus: 'published',
        title: 'Инвентарь, насадки и натуральные ингредиенты ателье',
        summary: 'Обзор латунных и стальных насадок, кондитерского гвоздя, миксера и требований к пюре.',
        durationMinutes: 18,
        position: 1,
        isFreePreview: true,
        isPublished: true,
        videoStatus: 'ready',
      },
      {
        id: 'les_f1_syrup',
        courseId: 'course_zefir_floristry_foundation',
        moduleId: 'mod_foundation_1',
        courseStatus: 'published',
        title: 'Авторская рецептура заварной зефирной массы на яблочном пюре',
        summary: 'Точный температурный режим сиропа, признаки готовности белка и работа в тёплом окне 48–52 °C.',
        durationMinutes: 34,
        position: 2,
        isFreePreview: false,
        isPublished: true,
        videoStatus: 'ready',
      },
      {
        id: 'les_f2_rose',
        courseId: 'course_zefir_floristry_foundation',
        moduleId: 'mod_foundation_2',
        courseStatus: 'published',
        title: 'Садовая роза и бутон: пластика лепестков и окрашивание',
        summary: 'Угол наклона насадки №123, создание воздушного центра и деликатное тонирование сухими пигментами.',
        durationMinutes: 42,
        position: 3,
        isFreePreview: false,
        isPublished: true,
        videoStatus: 'ready',
      },
      {
        id: 'les_f2_peony',
        courseId: 'course_zefir_floristry_foundation',
        moduleId: 'mod_foundation_2',
        courseStatus: 'published',
        title: 'Пышный пион и фисташковая листва',
        summary: 'Многоярусная сборка лепестков, текстура тычинок и натуральная палитра зелени.',
        durationMinutes: 38,
        position: 4,
        isFreePreview: false,
        isPublished: true,
        videoStatus: 'ready',
      },
      {
        id: 'les_f2_hatbox',
        courseId: 'course_zefir_floristry_foundation',
        moduleId: 'mod_foundation_2',
        courseStatus: 'published',
        title: 'Сборка и оформление подарочной шляпной коробки ZEFIRELLE',
        summary: 'Композиционный ритм, работа с тишью, защита от влаги и стандарты вручения клиенту.',
        durationMinutes: 29,
        position: 5,
        isFreePreview: false,
        isPublished: true,
        videoStatus: 'ready',
      },
    ],
    contents: [
      {
        courseId: 'course_zefir_floristry_foundation',
        lessonId: 'les_f1_inventory',
        isFreePreview: true,
        videoProvider: 'kinescope',
        videoAssetId: 'demo-zefirelle-intro-01',
        videoStatus: 'ready',
        recipeNotes:
          'Базовый набор ателье ZEFIRELLE:\n1. Кондитерские насадки: лепесток розы №123 и №124К, листик №352, закрытая звезда для основы бутона.\n2. Планетарный миксер мощностью от 1000 Вт и термометр-щуп с точностью 0.5 °C.\n3. Агар-агар силой геля 900–1200 Bloom (хранить в герметичной таре без доступа влаги).\n4. Натуральное уваренное яблочное пюре сорта Антоновка или Гренни Смит (сухой остаток не ниже 18%).',
        materials: [
          {
            id: 'mat_1',
            title: 'Чек-лист инвентаря и насадок ZEFIRELLE',
            format: 'PDF',
            sizeLabel: '1.4 МБ',
            storageKey: 'private/courses/foundation/inventory-checklist-v1.pdf',
            contentPreview:
              'Список проверенных насадок (123, 124K, 104, 352), рекомендации по диаметру кондитерского гвоздя (7 см) и выбор пищевого агар-агара 900 Bloom.',
          },
        ],
      },
      {
        courseId: 'course_zefir_floristry_foundation',
        lessonId: 'les_f1_syrup',
        isFreePreview: false,
        videoProvider: 'kinescope',
        videoAssetId: 'demo-zefirelle-syrup-02',
        videoStatus: 'ready',
        recipeNotes:
          'Пропорции базовой заварной массы (выход ~18 крупных цветов):\n• Уваренное яблочное пюре — 250 г\n• Альбумин / свежий белок — 70 г\n• Сахар в белок — 100 г\n• Вода питьевая — 140 г\n• Агар-агар 900 Bloom — 9 г\n• Сахар в сироп — 320 г\n• Глюкозный сироп — 40 г\n\nКлючевой ориентир: вливайте сироп при 110 °C тонкой струйкой по стенке дежи, сохраняя рабочую температуру отсадки не ниже 46 °C.',
        materials: [
          {
            id: 'mat_2',
            title: 'Технологическая карта заварного зефира',
            format: 'PDF',
            sizeLabel: '2.1 МБ',
            storageKey: 'private/courses/foundation/tech-card-syrup.pdf',
            contentPreview:
              'Пошаговая технологическая карта с графиком температур, исправлением 6 частых ошибок и рекомендациями по влажности помещения (до 55%).',
          },
        ],
      },
      {
        courseId: 'course_zefir_floristry_foundation',
        lessonId: 'les_f2_rose',
        isFreePreview: false,
        videoProvider: 'kinescope',
        videoAssetId: 'demo-zefirelle-rose-03',
        videoStatus: 'ready',
        recipeNotes:
          'Техника садовой розы ZEFIRELLE:\n1. Сформируйте устойчивый конус-основу высотой 2,5 см.\n2. Первые 3 лепестка плотно охватывают бутон под углом 15°.\n3. Последующие два ряда (5 и 7 лепестков) раскрывайте под углом 35–45° с лёгким волнообразным движением кисти.\n4. Оставьте цветы стабилизироваться при комнатной температуре 12–16 часов, затем припудрите тончайшим слоем кукурузного крахмала и сахарной пудры (1:2).',
        materials: [
          {
            id: 'mat_3',
            title: 'Схема углов наклона насадки для садовой розы',
            format: 'PDF',
            sizeLabel: '1.8 МБ',
            storageKey: 'private/courses/foundation/rose-angles-guide.pdf',
            contentPreview: 'Иллюстрированная памятка расположения лепестков и палитра смешивания натуральных красителей.',
          },
        ],
      },
      {
        courseId: 'course_zefir_floristry_foundation',
        lessonId: 'les_f2_peony',
        isFreePreview: false,
        videoProvider: 'kinescope',
        videoAssetId: 'demo-zefirelle-peony-04',
        videoStatus: 'ready',
        recipeNotes:
          'Для пышного пиона используйте контрастный оттенок внутренней розетки (сливочный или нежно-розовый) и мягкий градиент к внешним лепесткам. Фисташковую листву отсаживайте непосредственно перед упаковкой или отдельными сегментами.',
        materials: [],
      },
      {
        courseId: 'course_zefir_floristry_foundation',
        lessonId: 'les_f2_hatbox',
        isFreePreview: false,
        videoProvider: 'kinescope',
        videoAssetId: 'demo-zefirelle-hatbox-05',
        videoStatus: 'ready',
        recipeNotes:
          'Шляпная коробка диаметром 20 см выстилается двойным слоем кремового тишью и пищевой пергаментной подложкой. Крупные пионы формируют опорный треугольник, розы и бутоны заполняют воздушные интервалы.',
        materials: [
          {
            id: 'mat_4',
            title: 'Таблица расчёта себестоимости подарочного набора',
            format: 'XLSX',
            sizeLabel: '420 КБ',
            storageKey: 'private/courses/foundation/cost-calculator.xlsx',
            contentPreview: 'Калькулятор ингредиентов, упаковки, амортизации и маржинальности готовых наборов.',
          },
        ],
      },
    ],
  },
  {
    course: {
      id: 'course_author_bouquets_master',
      slug: 'avtorskie-zefirnye-bukety',
      title: 'Авторские зефирные букеты и сезонные коллекции',
      subtitle: 'Флористическая архитектура букетов, редкие цветы и премиальная упаковка на заказ',
      description:
        'Продвинутая программа для мастеров, готовых выходить на уровень авторских букетов высокого чека. Вы освоите сборку объёмных и каскадных букетов на надёжном каркасе, сложные цветы (гортензия, анемон, ранункулюс, сирень) и стандарты съёмки и презентации коллекций.',
      authorName: 'Мастера ателье ZEFIRELLE',
      authorTitle: 'Арт-дирекция и ведущие технологи ZEFIRELLE',
      coverImage: BRAND_IMAGES.skillBouquets,
      priceKopecks: 2490000,
      oldPriceKopecks: 2990000,
      accessDurationDays: 365,
      level: 'intermediate',
      lessonsCount: 3,
      modulesCount: 1,
      outcomes: [
        'Профессиональная сборка устойчивого букетного каркаса для транспортировки до 6 часов',
        'Создание гортензии, анемона с тёмной сердцевиной и многослойного ранункулюса',
        'Плиссированная и многослойная европейская упаковка в оттенках крема, бордо и шампань',
      ],
      materialsSummary: 'Схемы каркасов (PDF), колористические карты сезонных коллекций, чек-лист фотосъёмки изделий.',
      status: 'published',
      position: 2,
    },
    modules: [
      {
        id: 'mod_bouquet_1',
        courseId: 'course_author_bouquets_master',
        courseStatus: 'published',
        title: 'Модуль 1. Флористика букета, сложные текстуры и упаковка',
        description: 'Каркас, сложные ботанические формы и композиционная сборка букета в плиссированную бумагу.',
        position: 1,
      },
    ],
    lessons: [
      {
        id: 'les_b1_frame',
        courseId: 'course_author_bouquets_master',
        moduleId: 'mod_bouquet_1',
        courseStatus: 'published',
        title: 'Архитектура и гигиеничный каркас букета',
        summary: 'Подбор шпажек, пищевая изоляция, балансировка веса и посадка цветов под углом.',
        durationMinutes: 26,
        position: 1,
        isFreePreview: true,
        isPublished: true,
        videoStatus: 'ready',
      },
      {
        id: 'les_b1_hydrangea',
        courseId: 'course_author_bouquets_master',
        moduleId: 'mod_bouquet_1',
        courseStatus: 'published',
        title: 'Гортензия, ранункулюс и анемон с акварельным переходом',
        summary: 'Многоцветное наполнение мешка и тонкая проработка сердцевины цветка.',
        durationMinutes: 46,
        position: 2,
        isFreePreview: false,
        isPublished: true,
        videoStatus: 'ready',
      },
      {
        id: 'les_b1_wrap',
        courseId: 'course_author_bouquets_master',
        moduleId: 'mod_bouquet_1',
        courseStatus: 'published',
        title: 'Европейская упаковка букета и стандарты передачи заказчику',
        summary: 'Работа с плиссированной бумагой, шёлковыми лентами и защитным куполом.',
        durationMinutes: 31,
        position: 3,
        isFreePreview: false,
        isPublished: true,
        videoStatus: 'ready',
      },
    ],
    contents: [
      {
        courseId: 'course_author_bouquets_master',
        lessonId: 'les_b1_frame',
        isFreePreview: true,
        videoProvider: 'kinescope',
        videoAssetId: 'demo-zefirelle-bouquet-01',
        videoStatus: 'ready',
        recipeNotes:
          'Каркас собирается из пищевых бамбуковых шпажек с обязательной пергаментной манжетой. Все элементы, соприкасающиеся с зефиром, имеют сертификат для контакта с пищевыми продуктами.',
        materials: [],
      },
      {
        courseId: 'course_author_bouquets_master',
        lessonId: 'les_b1_hydrangea',
        isFreePreview: false,
        videoProvider: 'kinescope',
        videoAssetId: 'demo-zefirelle-bouquet-02',
        videoStatus: 'ready',
        recipeNotes:
          'Для акварельного перехода в один мешок укладываются две полосы массы (крем + пыльная сирень). Отсадка соцветий гортензии выполняется по полусфере с нахлёстом.',
        materials: [],
      },
      {
        courseId: 'course_author_bouquets_master',
        lessonId: 'les_b1_wrap',
        isFreePreview: false,
        videoProvider: 'kinescope',
        videoAssetId: 'demo-zefirelle-bouquet-03',
        videoStatus: 'ready',
        recipeNotes:
          'Финальная упаковка подчёркивает воздушность букета: слои плиссированной бумаги выстраиваются ступенчато, оставляя естественный контур цветов открытым.',
        materials: [],
      },
    ],
  },
  {
    course: {
      id: 'course_intro_atelier_open',
      slug: 'vvodnyy-urok-zefirelle',
      title: 'Открытое знакомство с ателье ZEFIRELLE',
      subtitle: 'Бесплатный вводный практикум по натуральному зефиру и основам зефирной флористики',
      description:
        'Открытая вводная программа академии, позволяющая познакомиться с подачей уроков, устройством личного кабинета и ключевыми принципами работы с натуральными ягодными пюре без искусственных стабилизаторов.',
      authorName: 'Мастера ателье ZEFIRELLE',
      authorTitle: 'Кондитерская академия Zephyr Art',
      coverImage: BRAND_IMAGES.skillSignature,
      priceKopecks: 0,
      accessDurationDays: 0,
      level: 'beginner',
      lessonsCount: 2,
      modulesCount: 1,
      outcomes: [
        'Понимание отличий классического зефира от флористической массы',
        'Список базовых инструментов для комфортного старта дома',
      ],
      materialsSummary: 'Стартовая памятка ученика (PDF).',
      status: 'published',
      position: 3,
    },
    modules: [
      {
        id: 'mod_open_1',
        courseId: 'course_intro_atelier_open',
        courseStatus: 'published',
        title: 'Модуль 1. Введение в искусство Zephyr Art',
        description: 'Знакомство с философией натуральных ингредиентов и первыми шагами в флористике.',
        position: 1,
      },
    ],
    lessons: [
      {
        id: 'les_o1_welcome',
        courseId: 'course_intro_atelier_open',
        moduleId: 'mod_open_1',
        courseStatus: 'published',
        title: 'Философия ZEFIRELLE и секрет нежной текстуры',
        summary: 'Почему натуральный яблочный пектин и точная температура решают 80% результата.',
        durationMinutes: 14,
        position: 1,
        isFreePreview: true,
        isPublished: true,
        videoStatus: 'ready',
      },
      {
        id: 'les_o1_checklist',
        courseId: 'course_intro_atelier_open',
        moduleId: 'mod_open_1',
        courseStatus: 'published',
        title: 'Как организовать домашнее кондитерское рабочее пространство',
        summary: 'Влажность, освещение, хранение насадок и план первых тренировок.',
        durationMinutes: 16,
        position: 2,
        isFreePreview: true,
        isPublished: true,
        videoStatus: 'ready',
      },
    ],
    contents: [
      {
        courseId: 'course_intro_atelier_open',
        lessonId: 'les_o1_welcome',
        isFreePreview: true,
        videoProvider: 'kinescope',
        videoAssetId: 'demo-zefirelle-open-01',
        videoStatus: 'ready',
        recipeNotes:
          'Добро пожаловать в академию ZEFIRELLE! В этом вводном уроке мы разбираем, как добиться матовой бархатистой поверхности лепестков без избыточной сладости.',
        materials: [
          {
            id: 'mat_open_1',
            title: 'Стартовый гид ученика ZEFIRELLE',
            format: 'PDF',
            sizeLabel: '980 КБ',
            storageKey: 'private/courses/open/starter-guide.pdf',
            contentPreview: 'Базовая терминология, пропорции влажности и план тренировок на первую неделю.',
          },
        ],
      },
      {
        courseId: 'course_intro_atelier_open',
        lessonId: 'les_o1_checklist',
        isFreePreview: true,
        videoProvider: 'kinescope',
        videoAssetId: 'demo-zefirelle-open-02',
        videoStatus: 'ready',
        recipeNotes:
          'Перед началом работы подготовьте все насадки в мешках и заранее отмерьте ингредиенты. Темп работы с агар-агаром не допускает пауз после 42 °C.',
        materials: [],
      },
    ],
  },
];

export const INITIAL_LEGAL_DOCUMENTS: Omit<LegalDocument, 'updatedAt'>[] = [
  {
    id: 'privacy-policy',
    slug: 'privacy-policy',
    title: 'Политика обработки персональных данных (152-ФЗ)',
    version: '1.0-draft',
    requiresLawyerApproval: true,
    isPublic: true,
    content:
      '[ПРОЕКТ ДОКУМЕНТА — ТРЕБУЕТ ВНЕСЕНИЯ РЕКВИЗИТОВ ПРОДАВЦА И ПРОВЕРКИ ЮРИСТОМ ДО КОММЕРЧЕСКОГО ЗАПУСКА]\n\n1. Общие положения\nНастоящая Политика обработки персональных данных составлена в соответствии с требованиями Федерального закона от 27.07.2006 № 152-ФЗ «О персональных данных» и определяет порядок обработки и меры обеспечения безопасности персональных данных пользователей образовательной платформы ZEFIRELLE — Zephyr Art.\n\n2. Оператор персональных данных\n[УКАЗАТЬ: ИП / ООО / Самозанятый, ИНН, ОГРНИП/ОГРН, юридический адрес, email для обращений субъектов ПДн].\n\n3. Состав обрабатываемых данных\nФИО, адрес электронной почты, номер телефона (по желанию), история заказов, прогресс обучения, технические данные сессий.\n\n4. Локализация баз данных\nВ соответствии с ч. 5 ст. 18 152-ФЗ первичный сбор, запись, систематизация и хранение персональных данных граждан РФ при коммерческом запуске должны обеспечиваться с использованием баз данных, находящихся на территории Российской Федерации.\n\n5. Права субъекта ПДн\nПользователь вправе отозвать согласие, запросить уточнение или удаление персональных данных, направив обращение на официальный контактный адрес Оператора.',
  },
  {
    id: 'public-offer',
    slug: 'public-offer',
    title: 'Публичная оферта на оказание информационно-образовательных услуг',
    version: '1.0-draft',
    requiresLawyerApproval: true,
    isPublic: true,
    content:
      '[ПРОЕКТ ДОКУМЕНТА — ТРЕБУЕТ ВНЕСЕНИЯ РЕКВИЗИТОВ И ЮРИДИЧЕСКОЙ ПРОВЕРКИ]\n\n1. Предмет оферты\nИсполнитель [УКАЗАТЬ РЕКВИЗИТЫ] предоставляет Заказчику дистанционный доступ к авторским видеоурокам и методическим материалам академии ZEFIRELLE в личном кабинете на условиях выбранной программы.\n\n2. Порядок оплаты и фискализация (54-ФЗ)\nОплата осуществляется безналичным способом через платёжный шлюз (ЮKassa / Т-Банк). Кассовый чек направляется на электронную почту Заказчика в соответствии с 54-ФЗ. Доступ открывается автоматически после подтверждения платежа сервером.\n\n3. Интеллектуальная собственность\nВсе видеоматериалы, рецептуры и технологические карты являются объектами авторского права ZEFIRELLE. Передача доступа третьим лицам и копирование материалов запрещены.',
  },
  {
    id: 'refund-policy',
    slug: 'refund-policy',
    title: 'Условия возврата денежных средств',
    version: '1.0-draft',
    requiresLawyerApproval: true,
    isPublic: true,
    content:
      '[ПРОЕКТ ДОКУМЕНТА — ТРЕБУЕТ ПРОВЕРКИ ЮРИСТОМ]\n\nВозврат денежных средств осуществляется в соответствии с Законом РФ «О защите прав потребителей» (ст. 32) и Гражданским кодексом РФ на основании письменного заявления Заказчика на платёжный метод, использованный при оплате, за вычетом фактически понесённых расходов и стоимости предоставленных материалов. Срок рассмотрения заявления — до 10 календарных дней.',
  },
  {
    id: 'user-agreement',
    slug: 'user-agreement',
    title: 'Пользовательское соглашение и правила личного кабинета',
    version: '1.0-draft',
    requiresLawyerApproval: true,
    isPublic: true,
    content:
      '[ПРОЕКТ ДОКУМЕНТА — ТРЕБУЕТ ПРОВЕРКИ ЮРИСТОМ]\n\nРегистрируясь на платформе ZEFIRELLE, пользователь обязуется обеспечивать конфиденциальность учётных данных, не передавать доступ третьим лицам и соблюдать права на интеллектуальную собственность ателье.',
  },
];

export const FAQ_ITEMS = [
  {
    q: 'Подойдёт ли обучение новичкам без кондитерского опыта?',
    a: 'Да. Базовая программа выстроена пошагово: от выбора яблок, агар-агара и инвентаря до уверенной постановки руки и сборки первой подарочной композиции.',
  },
  {
    q: 'Как происходит доступ к урокам после оплаты?',
    a: 'После подтверждения оплаты платёжным сервером доступ к курсу и всем дополнительным материалам открывается автоматически в вашем личном кабинете ZEFIRELLE.',
  },
  {
    q: 'Нужно ли дорогостоящее профессиональное оборудование?',
    a: 'Для старта достаточно домашней кухни, планетарного миксера (или мощного ручного миксера на начальном этапе), термометра и базового набора из 4–5 кондитерских насадок.',
  },
  {
    q: 'Из каких ингредиентов готовятся зефирные цветы?',
    a: 'В рецептурах ZEFIRELLE используются исключительно натуральные фруктовые и ягодные пюре, агар-агар, качественный белок и деликатные пищевые пигменты без химических стабилизаторов.',
  },
  {
    q: 'Как защищены видеоуроки и личные данные?',
    a: 'Доступ к каждому платному уроку проверяется на сервере по действующей записи зачисления, видеопоток выдаётся по короткоживущим подписанным токенам, а персональные данные изолированы от других пользователей.',
  },
];

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from 'lucide-react';

export interface MasterclassStage {
  index: number;
  code: string;
  title: string;
  description: string;
  techniqueNote: string;
  nozzleLabel: string;
  videoWebm: string;
  videoMp4: string;
  originalVideoPath: string;
  posterUrl: string;
  posterAlt: string;
}

export const MASTERCLASS_STAGES: MasterclassStage[] = [
  {
    index: 0,
    code: '01',
    title: 'Создавать зефирные цветы любой сложности',
    description:
      'Освойте профессиональную технику работы с кондитерским мешком и насадками. Научитесь создавать реалистичные зефирные розы, пионы, ранункулюсы и другие цветы, контролировать форму лепестков, текстуру и оттенки.',
    techniqueNote: 'Постановка угла наклона насадки и послойное раскрытие бутона',
    nozzleLabel: 'Насадка лепесток розы №123',
    videoWebm: '/assets/masterclass/stage-01-flowers.webm',
    videoMp4: '/assets/masterclass/stage-01-flowers.mp4',
    originalVideoPath: '/assets/aistudio/copy_A5F4FB35-489D-454B-BC1A-24761A398E20_7829dac2.MOV',
    posterUrl: '/assets/masterclass/poster-01-flowers.webp',
    posterAlt: 'Отсадка лепестков зефирной розы кондитерским мешком с металлической насадкой',
  },
  {
    index: 1,
    code: '02',
    title: 'Собирать авторские букеты и композиции',
    description:
      'Научитесь сочетать цветы, работать с объёмом и цветовой гармонией, создавать сбалансированные композиции и собирать из отдельных элементов полноценные авторские букеты.',
    techniqueNote: 'Архитектура каркаса, баланс крупных соцветий и европейская упаковка',
    nozzleLabel: 'Флористическая сборка и баланс',
    videoWebm: '/assets/masterclass/stage-02-bouquets.webm',
    videoMp4: '/assets/masterclass/stage-02-bouquets.mp4',
    originalVideoPath: '/assets/aistudio/ScreenRecording_12-03-2026_20-14-43_1_2580b9e5.mov',
    posterUrl: '/assets/masterclass/poster-02-bouquets.webp',
    posterAlt: 'Сборка и упаковка авторского букета из зефирных цветов в кремовую бумагу с лентой',
  },
  {
    index: 2,
    code: '03',
    title: 'Работать с различными формами и текстурами',
    description:
      'Освойте разнообразные техники отсадки, профессиональные насадки и способы создания необычных форм. Научитесь делать гортензии, тюльпаны, анемоны, декоративную листву и другие элементы.',
    techniqueNote: 'Двухцветное наполнение мешка, рельефные лепестки гортензии, тюльпана и анемона',
    nozzleLabel: 'Насадки №104, №124K и тюльпан',
    videoWebm: '/assets/masterclass/stage-03-textures.webm',
    videoMp4: '/assets/masterclass/stage-03-textures.mp4',
    originalVideoPath: '/assets/aistudio/a_Create_a_premium_pho__1__480d2e71.mp4',
    posterUrl: '/assets/masterclass/poster-03-textures.webp',
    posterAlt: 'Отсадка двухцветной зефирной гортензии, тюльпана и анемона',
  },
  {
    index: 3,
    code: '04',
    title: 'Оформлять подарочные наборы и десерты',
    description:
      'Изучите принципы эстетичной подачи готовых изделий. Научитесь оформлять подарочные коробки, подбирать упаковку, работать с декоративными элементами и создавать законченный премиальный вид.',
    techniqueNote: 'Композиционная укладка в подарочный бокс, фиксация и работа с атласной лентой',
    nozzleLabel: 'Подарочная подача ателье',
    videoWebm: '/assets/masterclass/stage-04-giftbox.webm',
    videoMp4: '/assets/masterclass/stage-04-giftbox.mp4',
    originalVideoPath: '/assets/aistudio/copy_B48E46D8-E9F5-4E12-80AE-4A12BE3CD492_73fa123b.MOV',
    posterUrl: '/assets/masterclass/poster-04-giftbox.webp',
    posterAlt: 'Оформление подарочной коробки с зефирными розами и пионами',
  },
  {
    index: 4,
    code: '05',
    title: 'Создавать уникальные авторские работы',
    description:
      'Объедините освоенные техники и создавайте собственные художественные композиции. Научитесь экспериментировать с формами, оттенками и объёмом, разрабатывать авторский стиль и создавать уникальные кондитерские работы.',
    techniqueNote: 'Синтез всех техник: авторская палитра, сложная ботаника и коммерческая коллекция',
    nozzleLabel: 'Авторский почерк мастера',
    videoWebm: '/assets/masterclass/stage-05-signature.webm',
    videoMp4: '/assets/masterclass/stage-05-signature.mp4',
    originalVideoPath: '/assets/masterclass/stage-05-signature.mp4',
    posterUrl: '/assets/masterclass/poster-05-signature.webp',
    posterAlt: 'Авторская коллекция зефирных цветов: гортензия, тюльпан, анемон и подарочная подача',
  },
];

/**
 * Realistic SVG illustration of a pastry piping bag (кондитерский мешок)
 * filled with blush-cream zephyr mass and fitted with a polished metallic nozzle.
 * Supports distinct visual states: default, hovered, grabbed/dragging.
 */
function VirtualPipingBagGraphic({
  isDragging,
  isHovered,
  tiltDeg,
}: {
  isDragging: boolean;
  isHovered: boolean;
  tiltDeg: number;
}) {
  return (
    <div
      className="relative select-none"
      style={{
        transform: `translateY(${isDragging ? '-5px' : isHovered ? '-2px' : '0px'}) rotate(${tiltDeg}deg)`,
        transition: isDragging
          ? 'transform 50ms linear'
          : 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)',
      }}
    >
      {/* Subtle gold aura around the bag on hover or active drag */}
      <div
        className={`pointer-events-none absolute inset-x-1 top-2 bottom-4 rounded-full blur-md transition-opacity duration-200 ${
          isDragging
            ? 'bg-[#C6A16B]/40 opacity-100'
            : isHovered
            ? 'bg-[#C6A16B]/25 opacity-100'
            : 'opacity-0'
        }`}
      />

      {/* Contact shadow on the track surface */}
      <div
        className={`pointer-events-none mx-auto w-8 h-1.5 rounded-full bg-[#34201D]/25 blur-[2px] transition-all duration-200 ${
          isDragging ? 'opacity-20 scale-90 translate-y-1' : 'opacity-30 scale-100'
        }`}
      />

      <svg
        width="58"
        height="72"
        viewBox="0 0 68 86"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className={`-mt-1.5 transition-shadow duration-200 ${
          isDragging
            ? 'drop-shadow-[0_12px_18px_rgba(52,32,29,0.32)]'
            : isHovered
            ? 'drop-shadow-[0_9px_14px_rgba(52,32,29,0.26)]'
            : 'drop-shadow-[0_6px_11px_rgba(52,32,29,0.20)]'
        }`}
      >
        <defs>
          <linearGradient id="zefBagBody" x1="12" y1="10" x2="54" y2="54" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFDF9" />
            <stop offset="38%" stopColor="#F8E5E2" />
            <stop offset="76%" stopColor="#EBC5C1" />
            <stop offset="100%" stopColor="#CFA09B" />
          </linearGradient>

          <linearGradient id="zefBagHighlight" x1="22" y1="12" x2="36" y2="52" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.9" />
            <stop offset="60%" stopColor="#FFF7F5" stopOpacity="0.38" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>

          <linearGradient id="zefBagCuff" x1="18" y1="2" x2="50" y2="16" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFF9F3" />
            <stop offset="55%" stopColor="#EAD6C5" />
            <stop offset="100%" stopColor="#C8AE97" />
          </linearGradient>

          <linearGradient id="zefGoldRing" x1="23" y1="50" x2="45" y2="56" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#E8CFA0" />
            <stop offset="45%" stopColor="#C6A16B" />
            <stop offset="80%" stopColor="#94713E" />
            <stop offset="100%" stopColor="#DFC28F" />
          </linearGradient>

          <linearGradient id="zefSteelNozzle" x1="25" y1="55" x2="43" y2="77" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F5F5F7" />
            <stop offset="22%" stopColor="#FFFFFF" />
            <stop offset="48%" stopColor="#B8BEC6" />
            <stop offset="72%" stopColor="#6E747C" />
            <stop offset="90%" stopColor="#D6DCE2" />
            <stop offset="100%" stopColor="#8F969E" />
          </linearGradient>

          <radialGradient id="zefRoseDrop" cx="50%" cy="40%" r="60%">
            <stop offset="0%" stopColor="#FFF6F5" />
            <stop offset="65%" stopColor="#E9B3B0" />
            <stop offset="100%" stopColor="#B56576" />
          </radialGradient>
        </defs>

        {/* Twisted top fabric tail of the pastry bag */}
        <path
          d="M22 11C19 6 21 2 26 3C29 3.6 31 6 34 6C37 6 39 2.5 43 3C47 3.5 48 7.5 45 11.5C42 14 25 14 22 11Z"
          fill="url(#zefBagCuff)"
          stroke="#7A5B4B"
          strokeWidth="0.9"
        />
        <path
          d="M27 4.5C29 7.5 31 9.5 33.5 11M40 4.5C38.5 7.5 36.5 9.5 35 11"
          stroke="#8E6E5D"
          strokeWidth="0.8"
          strokeLinecap="round"
          opacity="0.55"
        />

        {/* Burgundy silk tie ribbon around the bag neck */}
        <rect
          x="21.5"
          y="10.5"
          width="25"
          height="3.6"
          rx="1.8"
          fill="#541426"
          stroke="#C6A16B"
          strokeWidth="0.7"
        />

        {/* Main conical pastry bag body */}
        <path
          d="M15 17C14 14.8 16.5 13 21 13H47C51.5 13 54 14.8 53 17L43.5 51.5H24.5L15 17Z"
          fill="url(#zefBagBody)"
          stroke={isDragging || isHovered ? '#541426' : '#7A5650'}
          strokeWidth={isDragging || isHovered ? '1.4' : '1.1'}
          strokeLinejoin="round"
        />

        {/* 3D volume highlight along the left-center of the bag */}
        <path
          d="M20 15.5H31L28.5 49.5H25.8L20 15.5Z"
          fill="url(#zefBagHighlight)"
        />

        {/* Tactile grip ribs on the pastry bag */}
        <path
          d="M21 24H31M22.5 31H33M24 38H34"
          stroke="#541426"
          strokeWidth="0.8"
          strokeLinecap="round"
          opacity="0.24"
        />

        {/* ZEFIRELLE gold atelier monogram emblem on the pastry bag */}
        <circle
          cx="34"
          cy="30"
          r="6.2"
          fill="#541426"
          stroke="#C6A16B"
          strokeWidth="0.9"
        />
        <text
          x="34"
          y="32.6"
          textAnchor="middle"
          fill="#F9EFE5"
          fontSize="7.5"
          fontFamily="Cormorant Garamond, Georgia, serif"
          fontWeight="600"
        >
          Z
        </text>

        {/* Gold coupler collar connecting bag to metal nozzle */}
        <path
          d="M23.8 50.5H44.2L43 55.2H25L23.8 50.5Z"
          fill="url(#zefGoldRing)"
          stroke="#6E5028"
          strokeWidth="0.9"
        />

        {/* Metallic stainless steel conical nozzle (#123) */}
        <path
          d="M25.3 55.2H42.7L37.4 74.5C37.1 75.5 36.2 76.1 35.1 76.1H32.9C31.8 76.1 30.9 75.5 30.6 74.5L25.3 55.2Z"
          fill="url(#zefSteelNozzle)"
          stroke="#4A5058"
          strokeWidth="1"
          strokeLinejoin="round"
        />

        {/* Specular metallic reflection streak on nozzle */}
        <path
          d="M28.2 56.5L32.1 74.2"
          stroke="#FFFFFF"
          strokeWidth="1.6"
          strokeLinecap="round"
          opacity="0.85"
        />

        {/* Characteristic narrow petal slit at nozzle tip */}
        <path
          d="M32.4 71.5L35.4 75.6"
          stroke="#2E3238"
          strokeWidth="1.1"
          strokeLinecap="round"
        />

        {/* Delicate zephyr cream swirl emerging from the nozzle tip */}
        <path
          d="M34 76.2C31.3 76.2 29.5 78.2 30.2 80.5C30.8 82.5 33 83.6 35 83.2C37.2 82.7 38.4 80.6 37.5 78.6C36.8 77 35.4 76.2 34 76.2Z"
          fill="url(#zefRoseDrop)"
          stroke="#8D4A56"
          strokeWidth="0.8"
        />
      </svg>
    </div>
  );
}

export function InteractiveMasterclassSection() {
  const [activeStageIndex, setActiveStageIndex] = useState<number>(0);
  // Visual position of the piping bag along the track [0..1]
  const [bagProgress, setBagProgress] = useState<number>(0);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isBagHovered, setIsBagHovered] = useState<boolean>(false);
  const [dragTiltDeg, setDragTiltDeg] = useState<number>(-6);

  // Lazy video management state
  const [isSectionNearViewport, setIsSectionNearViewport] = useState<boolean>(false);
  const [loadedStages, setLoadedStages] = useState<Set<number>>(() => new Set([0]));
  const [readyStages, setReadyStages] = useState<Set<number>>(() => new Set());
  const [preloadingStage, setPreloadingStage] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [videoErrorStage, setVideoErrorStage] = useState<number | null>(null);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(false);
  const [hasInteractedWithBag, setHasInteractedWithBag] = useState<boolean>(false);

  const sectionRef = useRef<HTMLElement | null>(null);
  const trackZoneRef = useRef<HTMLDivElement | null>(null);
  const trackLineRef = useRef<HTMLDivElement | null>(null);
  const videoRefs = useRef<(HTMLVideoElement | null)[]>([]);

  // Mutable refs for rock-solid pointer drag tracking across the entire window
  const isDraggingRef = useRef<boolean>(false);
  const activePointerIdRef = useRef<number | null>(null);
  const lastPointerXRef = useRef<number | null>(null);
  const grabOffsetPxRef = useRef<number>(0);
  const latestProgressRef = useRef<number>(0);
  const playbackRequestIdRef = useRef<number>(0);
  const switchDebounceTimerRef = useRef<number | null>(null);
  const preloadTimerRef = useRef<number | null>(null);

  // Detect prefers-reduced-motion
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mediaQuery.matches);
    const onChange = (event: MediaQueryListEvent) => {
      setPrefersReducedMotion(event.matches);
    };
    mediaQuery.addEventListener('change', onChange);
    return () => mediaQuery.removeEventListener('change', onChange);
  }, []);

  // Observe when section enters or approaches viewport so initial load stays fast
  useEffect(() => {
    const node = sectionRef.current;
    if (!node) return;
    if (typeof IntersectionObserver === 'undefined') {
      setIsSectionNearViewport(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setIsSectionNearViewport(true);
          }
        }
      },
      { rootMargin: '320px 0px', threshold: 0.05 }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Ensure active stage is marked as loaded when section is near viewport
  useEffect(() => {
    if (!isSectionNearViewport) return;
    setLoadedStages((prev) => {
      if (prev.has(activeStageIndex)) return prev;
      const next = new Set(prev);
      next.add(activeStageIndex);
      return next;
    });
  }, [activeStageIndex, isSectionNearViewport]);

  // Preload the next stage video in idle time once current stage video is ready
  const scheduleNextStagePreload = useCallback((currentIdx: number) => {
    if (preloadTimerRef.current) {
      window.clearTimeout(preloadTimerRef.current);
    }
    const nextIdx = currentIdx + 1;
    if (nextIdx >= MASTERCLASS_STAGES.length) return;

    preloadTimerRef.current = window.setTimeout(() => {
      setPreloadingStage(nextIdx);
      setLoadedStages((prev) => {
        if (prev.has(nextIdx)) return prev;
        const next = new Set(prev);
        next.add(nextIdx);
        return next;
      });
    }, 450);
  }, []);

  // Coordinate exclusive playback of activeStageIndex and pause all other 4 videos
  useEffect(() => {
    if (!isSectionNearViewport) return;

    const requestId = ++playbackRequestIdRef.current;

    // Immediately pause all non-active videos so two videos NEVER play simultaneously
    videoRefs.current.forEach((videoEl, idx) => {
      if (!videoEl) return;
      if (idx !== activeStageIndex && !videoEl.paused) {
        videoEl.pause();
      }
    });

    if (switchDebounceTimerRef.current) {
      window.clearTimeout(switchDebounceTimerRef.current);
    }

    const delayMs = isDragging ? 90 : 0;

    switchDebounceTimerRef.current = window.setTimeout(() => {
      if (requestId !== playbackRequestIdRef.current) return;
      const activeVideo = videoRefs.current[activeStageIndex];
      if (!activeVideo) return;

      setVideoErrorStage((prev) => (prev === activeStageIndex ? null : prev));

      if (prefersReducedMotion || !isPlaying) {
        activeVideo.pause();
        return;
      }

      const playPromise = activeVideo.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => {
            if (requestId !== playbackRequestIdRef.current) {
              activeVideo.pause();
            }
          })
          .catch(() => {
            // Autoplay or interrupted load: keep poster visible without console noise
          });
      }
    }, delayMs);

    return () => {
      if (switchDebounceTimerRef.current) {
        window.clearTimeout(switchDebounceTimerRef.current);
      }
    };
  }, [activeStageIndex, isDragging, isPlaying, isSectionNearViewport, prefersReducedMotion, loadedStages]);

  // Select a specific stage index (0..4) and snap piping bag to its node
  const selectStage = useCallback((nextIndex: number) => {
    const clamped = Math.max(0, Math.min(MASTERCLASS_STAGES.length - 1, nextIndex));
    const snappedProgress = clamped / (MASTERCLASS_STAGES.length - 1);
    latestProgressRef.current = snappedProgress;
    setActiveStageIndex(clamped);
    setBagProgress(snappedProgress);
    setDragTiltDeg(-6);
    setLoadedStages((prev) => {
      if (prev.has(clamped)) return prev;
      const next = new Set(prev);
      next.add(clamped);
      return next;
    });
  }, []);

  // Convert clientX coordinate (accounting for grabOffsetPxRef) to normalized track progress [0..1]
  const clientXToProgress = useCallback((clientX: number): number => {
    const railEl = trackLineRef.current || trackZoneRef.current;
    if (!railEl) return 0;
    const rect = railEl.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    const effectiveX = clientX - grabOffsetPxRef.current;
    const raw = (effectiveX - rect.left) / rect.width;
    return Math.max(0, Math.min(1, raw));
  }, []);

  // Apply progress during drag: move piping bag continuously and activate nearest stage
  const updateDragAtClientX = useCallback(
    (clientX: number) => {
      const prevX = lastPointerXRef.current ?? clientX;
      const deltaX = clientX - prevX;
      lastPointerXRef.current = clientX;

      const nextTilt = Math.max(-18, Math.min(14, -6 + deltaX * 0.45));
      setDragTiltDeg(nextTilt);

      const nextProgress = clientXToProgress(clientX);
      latestProgressRef.current = nextProgress;
      setBagProgress(nextProgress);

      const nearestStage = Math.round(nextProgress * (MASTERCLASS_STAGES.length - 1));
      setActiveStageIndex((prevStage) => {
        if (prevStage !== nearestStage) {
          setLoadedStages((prevLoaded) => {
            if (prevLoaded.has(nearestStage)) return prevLoaded;
            const next = new Set(prevLoaded);
            next.add(nearestStage);
            return next;
          });
        }
        return nearestStage;
      });
    },
    [clientXToProgress]
  );

  // Snap piping bag to nearest point when drag finishes or is cancelled
  const commitDragEnd = useCallback((clientX?: number) => {
    if (!isDraggingRef.current) return;

    const zoneEl = trackZoneRef.current;
    if (zoneEl && activePointerIdRef.current !== null) {
      try {
        if (zoneEl.hasPointerCapture(activePointerIdRef.current)) {
          zoneEl.releasePointerCapture(activePointerIdRef.current);
        }
      } catch {
        // Ignore release capture errors
      }
    }

    const finalProgress =
      typeof clientX === 'number' ? clientXToProgress(clientX) : latestProgressRef.current;
    const snappedStage = Math.round(finalProgress * (MASTERCLASS_STAGES.length - 1));
    const snappedProgress = snappedStage / (MASTERCLASS_STAGES.length - 1);

    isDraggingRef.current = false;
    activePointerIdRef.current = null;
    lastPointerXRef.current = null;
    grabOffsetPxRef.current = 0;
    latestProgressRef.current = snappedProgress;

    setIsDragging(false);
    setDragTiltDeg(-6);
    setActiveStageIndex(snappedStage);
    setBagProgress(snappedProgress);
    setLoadedStages((prev) => {
      if (prev.has(snappedStage)) return prev;
      const next = new Set(prev);
      next.add(snappedStage);
      return next;
    });
  }, [clientXToProgress]);

  // Global window pointermove / pointerup / pointercancel / blur listeners while dragging
  useEffect(() => {
    if (!isDragging) return;

    const onWindowPointerMove = (event: PointerEvent) => {
      if (!isDraggingRef.current) return;
      if (
        activePointerIdRef.current !== null &&
        event.pointerId !== activePointerIdRef.current
      ) {
        return;
      }
      event.preventDefault();
      updateDragAtClientX(event.clientX);
    };

    const onWindowPointerUp = (event: PointerEvent) => {
      if (!isDraggingRef.current) return;
      if (
        activePointerIdRef.current !== null &&
        event.pointerId !== activePointerIdRef.current
      ) {
        return;
      }
      commitDragEnd(event.clientX);
    };

    const onWindowPointerCancel = () => {
      commitDragEnd();
    };

    const onWindowBlur = () => {
      commitDragEnd();
    };

    window.addEventListener('pointermove', onWindowPointerMove, { passive: false });
    window.addEventListener('pointerup', onWindowPointerUp);
    window.addEventListener('pointercancel', onWindowPointerCancel);
    window.addEventListener('blur', onWindowBlur);

    return () => {
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerCancel);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [commitDragEnd, isDragging, updateDragAtClientX]);

  // Start dragging from either the piping bag itself or anywhere along the track zone
  const startPointerDrag = useCallback(
    (event: React.PointerEvent<HTMLElement>, fromBagHandle = false) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      event.preventDefault();
      event.stopPropagation();

      const railEl = trackLineRef.current || trackZoneRef.current;
      if (fromBagHandle && railEl) {
        const rect = railEl.getBoundingClientRect();
        const currentBagCenterX = rect.left + latestProgressRef.current * rect.width;
        const offset = event.clientX - currentBagCenterX;
        // Clamp offset to half of the bag handle width (40px)
        grabOffsetPxRef.current = Math.max(-40, Math.min(40, offset));
      } else {
        grabOffsetPxRef.current = 0;
      }

      const zoneEl = trackZoneRef.current;
      if (zoneEl) {
        try {
          zoneEl.setPointerCapture(event.pointerId);
        } catch {
          // Window listeners still handle pointer tracking if capture is unavailable
        }
      }

      isDraggingRef.current = true;
      activePointerIdRef.current = event.pointerId;
      lastPointerXRef.current = event.clientX;
      setIsDragging(true);
      setHasInteractedWithBag(true);

      if (!fromBagHandle) {
        updateDragAtClientX(event.clientX);
      }
    },
    [updateDragAtClientX]
  );

  const handleZonePointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!isDraggingRef.current) return;
      if (
        activePointerIdRef.current !== null &&
        event.pointerId !== activePointerIdRef.current
      ) {
        return;
      }
      event.preventDefault();
      updateDragAtClientX(event.clientX);
    },
    [updateDragAtClientX]
  );

  const handleZonePointerUp = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!isDraggingRef.current) return;
      commitDragEnd(event.clientX);
    },
    [commitDragEnd]
  );

  // Keyboard navigation on the interactive piping bag slider
  const handleSliderKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
        event.preventDefault();
        setHasInteractedWithBag(true);
        selectStage(activeStageIndex + 1);
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
        event.preventDefault();
        setHasInteractedWithBag(true);
        selectStage(activeStageIndex - 1);
      } else if (event.key === 'Home') {
        event.preventDefault();
        setHasInteractedWithBag(true);
        selectStage(0);
      } else if (event.key === 'End') {
        event.preventDefault();
        setHasInteractedWithBag(true);
        selectStage(MASTERCLASS_STAGES.length - 1);
      } else if (/^[1-5]$/.test(event.key)) {
        event.preventDefault();
        setHasInteractedWithBag(true);
        selectStage(Number(event.key) - 1);
      }
    },
    [activeStageIndex, selectStage]
  );

  const togglePlayPause = useCallback(() => {
    const activeVideo = videoRefs.current[activeStageIndex];
    if (!activeVideo) return;
    if (activeVideo.paused) {
      setIsPlaying(true);
      activeVideo.play().catch(() => {});
    } else {
      setIsPlaying(false);
      activeVideo.pause();
    }
  }, [activeStageIndex]);

  const replayCurrentStage = useCallback(() => {
    const activeVideo = videoRefs.current[activeStageIndex];
    if (!activeVideo) return;
    activeVideo.currentTime = 0;
    setIsPlaying(true);
    activeVideo.play().catch(() => {});
  }, [activeStageIndex]);

  const currentStage = MASTERCLASS_STAGES[activeStageIndex];

  return (
    <section
      id="learn"
      ref={sectionRef}
      aria-labelledby="masterclass-heading"
      className="relative z-20 bg-[#F7EDE3] text-[#34201D] py-12 md:py-16 lg:py-20 border-b border-[#49302A]/10 overflow-hidden"
    >
      {/* Subtle architectural background gradient */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-[#EAD9C9]/45 to-transparent"
      />

      <div className="relative max-w-7xl mx-auto px-5 sm:px-8">
        {/* Section Heading Above the Unified Two-Column Block */}
        <div className="mb-7 md:mb-8 space-y-2">
          <div className="flex items-center gap-2.5">
            <span className="text-[#C6A16B] text-xs" aria-hidden="true">
              ✦
            </span>
            <p className="font-editorial text-[13px] tracking-[0.22em] uppercase text-[#A98A60]">
              Интерактивный мастер-класс
            </p>
          </div>
          <h2
            id="masterclass-heading"
            className="font-editorial text-[clamp(2rem,3.1vw,2.85rem)] leading-[1.06] font-normal text-[#34201D]"
          >
            Чему вы <span className="italic font-light text-[#541426]">научитесь</span>
          </h2>
          <div className="w-32 h-px bg-gradient-to-r from-[#C6A16B]/80 to-transparent" />
        </div>

        {/* =====================================================================
            EQUAL-HEIGHT TWO-COLUMN BLOCK (Uncropped 16:9 Video sets exact height)
        ===================================================================== */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 lg:gap-6 items-stretch">
          {/* =================================================================
              LEFT COLUMN (md:col-span-5): Compact Info Card + Piping Bag Track Card
              Matches the uncropped 16:9 Video height 1:1 on desktop
          ================================================================= */}
          <div className="md:col-span-5 flex flex-col justify-between gap-3.5 h-full">
            {/* 1. Compact Stage Information Block */}
            <div className="flex-1 flex flex-col justify-between bg-[#FFF9F2] border border-[#49302A]/14 rounded-sm px-5 py-4 shadow-[0_10px_28px_rgba(52,32,29,0.05)]">
              <div className="flex items-center justify-between gap-3 pb-2.5 mb-2.5 border-b border-[#49302A]/10">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center px-2 py-0.5 rounded-sm bg-[#541426] text-[#F9EFE5] text-[10.5px] font-semibold tracking-[0.18em] uppercase tabular-nums">
                    ЭТАП {currentStage.code}
                  </span>
                  <span className="text-[11.5px] text-[#A98A60] tabular-nums">
                    из 05
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setHasInteractedWithBag(true);
                      selectStage(activeStageIndex - 1);
                    }}
                    disabled={activeStageIndex === 0}
                    aria-label="Предыдущий этап обучения"
                    className="inline-flex items-center justify-center w-7 h-7 rounded-sm border border-[#49302A]/20 bg-[#FCF6EF] text-[#34201D] hover:border-[#541426] hover:text-[#541426] disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#541426]"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHasInteractedWithBag(true);
                      selectStage(activeStageIndex + 1);
                    }}
                    disabled={activeStageIndex === MASTERCLASS_STAGES.length - 1}
                    aria-label="Следующий этап обучения"
                    className="inline-flex items-center justify-center w-7 h-7 rounded-sm border border-[#49302A]/20 bg-[#FCF6EF] text-[#34201D] hover:border-[#541426] hover:text-[#541426] disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#541426]"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Stacked CSS Grid ensures constant height across all 5 stages */}
              <div className="grid grid-cols-1 my-auto" aria-live="polite" aria-atomic="true">
                {MASTERCLASS_STAGES.map((stage) => {
                  const isActive = stage.index === activeStageIndex;
                  return (
                    <div
                      key={stage.code}
                      aria-hidden={!isActive}
                      className={`col-start-1 row-start-1 transition-all duration-300 ease-out ${
                        isActive
                          ? 'opacity-100 translate-y-0 pointer-events-auto'
                          : 'opacity-0 translate-y-1 pointer-events-none select-none'
                      }`}
                    >
                      <div className="flex items-baseline gap-2.5 mb-1.5">
                        <span
                          aria-hidden="true"
                          className="font-editorial text-2xl leading-none text-[#C6A16B] tabular-nums shrink-0"
                        >
                          {stage.code}
                        </span>
                        <h3 className="font-editorial text-[20px] lg:text-[22px] leading-[1.15] text-[#34201D]">
                          {stage.title}
                        </h3>
                      </div>
                      <p className="text-[12.5px] lg:text-[13.5px] leading-[1.55] text-[#6E584F]">
                        {stage.description}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 2. Compact Interactive Horizontal 5-Point Track with Draggable Piping Bag */}
            <div className="shrink-0 bg-[#FFF9F2] border border-[#49302A]/14 rounded-sm px-5 pt-3 pb-3.5 shadow-[0_10px_28px_rgba(52,32,29,0.05)] select-none">
              <div className="flex items-center justify-between gap-2 mb-0.5 text-[11px] text-[#78645A]">
                <span className="font-medium text-[#541426] truncate">
                  {isDragging
                    ? `Перемещение: Этап ${currentStage.code}`
                    : hasInteractedWithBag
                    ? 'Перетаскивайте мешок или выбирайте точку этапа'
                    : 'Захватите кондитерский мешок и проведите по дорожке →'}
                </span>
                <span className="text-[10.5px] tracking-[0.12em] uppercase text-[#A98A60] tabular-nums shrink-0">
                  01 — 05
                </span>
              </div>

              {/* Unified Interactive Drag Zone covering both the Piping Bag and the 5-Point Track */}
              <div
                ref={trackZoneRef}
                role="slider"
                tabIndex={0}
                data-testid="masterclass-piping-track"
                aria-label="Интерактивная дорожка с кондитерским мешком. Зажмите и перетащите кондитерский мешок вдоль пяти точек этапов."
                aria-valuemin={1}
                aria-valuemax={MASTERCLASS_STAGES.length}
                aria-valuenow={activeStageIndex + 1}
                aria-valuetext={`Этап ${currentStage.code}: ${currentStage.title}`}
                onPointerDown={(e) => startPointerDrag(e, false)}
                onPointerMove={handleZonePointerMove}
                onPointerUp={handleZonePointerUp}
                onPointerCancel={() => commitDragEnd()}
                onKeyDown={handleSliderKeyDown}
                style={{ touchAction: 'none' }}
                className={`relative pt-[58px] pb-1.5 px-3.5 rounded-sm select-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#541426] ${
                  isDragging ? 'cursor-grabbing' : 'cursor-grab'
                }`}
              >
                {/* Horizontal Track Rail (inner coordinate reference for 0%..100%) */}
                <div ref={trackLineRef} className="relative h-6 flex items-center">
                  {/* Unfilled Base Track Line */}
                  <div className="relative w-full h-2 rounded-full bg-[#EAD9C9] border border-[#49302A]/15 overflow-hidden">
                    {/* Piped Cream & Burgundy Progress Fill */}
                    <div
                      className="h-full w-full origin-left bg-gradient-to-r from-[#541426] via-[#8F354C] to-[#C6A16B]"
                      style={{
                        transform: `scaleX(${bagProgress})`,
                        transition: isDragging
                          ? 'none'
                          : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
                      }}
                    />
                  </div>

                  {/* 5 Stage Nodes Along the Rail */}
                  {MASTERCLASS_STAGES.map((stage) => {
                    const nodeRatio = stage.index / (MASTERCLASS_STAGES.length - 1);
                    const isCompleted = stage.index < activeStageIndex;
                    const isCurrent = stage.index === activeStageIndex;

                    return (
                      <button
                        key={stage.code}
                        type="button"
                        data-testid={`masterclass-point-${stage.code}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setHasInteractedWithBag(true);
                          selectStage(stage.index);
                        }}
                        aria-label={`Этап ${stage.code}: ${stage.title}`}
                        aria-current={isCurrent ? 'step' : undefined}
                        style={{ left: `${nodeRatio * 100}%`, touchAction: 'none' }}
                        className="group absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-full cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#541426] z-10"
                      >
                        <span
                          className={`absolute rounded-full transition-transform duration-200 ${
                            isCurrent
                              ? 'w-7 h-7 bg-[#541426]/14 border border-[#C6A16B] scale-100'
                              : 'w-6 h-6 bg-[#C6A16B]/0 group-hover:bg-[#C6A16B]/20 scale-75 group-hover:scale-100'
                          }`}
                        />
                        <span
                          className={`relative flex items-center justify-center rounded-full transition-all duration-200 ${
                            isCurrent
                              ? 'w-3.5 h-3.5 bg-[#541426] border-2 border-[#E2C18A] shadow-[0_0_0_2.5px_rgba(84,20,38,0.16)] scale-110'
                              : isCompleted
                              ? 'w-3 h-3 bg-[#8F354C] border border-[#C6A16B]'
                              : 'w-3 h-3 bg-[#FFF9F2] border-2 border-[#B99E8B] group-hover:border-[#541426]'
                          }`}
                        >
                          {(isCompleted || isCurrent) && (
                            <span className="w-1 h-1 rounded-full bg-[#FFF9F2]" />
                          )}
                        </span>
                      </button>
                    );
                  })}

                  {/* Interactive Draggable Virtual Confectionery Piping Bag Handle (z-30, Large Hit Target) */}
                  <div
                    data-testid="virtual-piping-bag"
                    role="presentation"
                    onPointerEnter={() => setIsBagHovered(true)}
                    onPointerLeave={() => setIsBagHovered(false)}
                    onPointerDown={(e) => startPointerDrag(e, true)}
                    style={{
                      left: `${bagProgress * 100}%`,
                      touchAction: 'none',
                      transition: isDragging
                        ? 'none'
                        : 'left 260ms cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                    className={`pointer-events-auto absolute -top-[58px] -translate-x-1/2 z-30 w-16 h-20 flex flex-col items-center justify-end select-none ${
                      isDragging ? 'cursor-grabbing' : 'cursor-grab'
                    }`}
                  >
                    <VirtualPipingBagGraphic
                      isDragging={isDragging}
                      isHovered={isBagHovered}
                      tiltDeg={dragTiltDeg}
                    />
                  </div>
                </div>
              </div>

              {/* 5 Compact Stage Point Buttons Below the Track */}
              <div className="mt-1 grid grid-cols-5 gap-1 px-1">
                {MASTERCLASS_STAGES.map((stage) => {
                  const isCurrent = stage.index === activeStageIndex;
                  const isCompleted = stage.index < activeStageIndex;

                  return (
                    <button
                      key={stage.code}
                      type="button"
                      onClick={() => {
                        setHasInteractedWithBag(true);
                        selectStage(stage.index);
                      }}
                      className={`py-1 px-1 rounded-sm text-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#541426] ${
                        isCurrent
                          ? 'bg-[#541426] text-[#F9EFE5] font-semibold'
                          : isCompleted
                          ? 'bg-[#541426]/[0.07] text-[#541426] font-medium hover:bg-[#541426]/15'
                          : 'text-[#8C776B] hover:bg-[#49302A]/[0.06] hover:text-[#34201D]'
                      }`}
                    >
                      <span className="block text-[10.5px] tracking-[0.14em] uppercase tabular-nums">
                        {stage.code}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* =================================================================
              RIGHT COLUMN (md:col-span-7): Full Uncropped 16:9 Masterclass Video
              Uses aspect-video + object-contain so zero pixels of the video are cropped,
              while its height matches the Left Column 1:1
          ================================================================= */}
          <div className="md:col-span-7 flex">
            <div className="relative w-full aspect-video overflow-hidden rounded-sm border border-[#49302A]/18 bg-[#EAE0D2] shadow-[0_16px_42px_rgba(52,32,29,0.11)]">
              {MASTERCLASS_STAGES.map((stage) => {
                const isActive = stage.index === activeStageIndex;
                const isLoaded = isSectionNearViewport && loadedStages.has(stage.index);
                const isReady = readyStages.has(stage.index);
                const isPreloading = preloadingStage === stage.index;

                return (
                  <div
                    key={stage.code}
                    aria-hidden={!isActive}
                    className={`absolute inset-0 transition-opacity duration-500 ease-out ${
                      isActive ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none'
                    }`}
                  >
                    {/* High-resolution WebP Poster Layer (full uncropped 16:9 frame) */}
                    <img
                      src={stage.posterUrl}
                      alt={stage.posterAlt}
                      loading={stage.index === 0 ? 'eager' : 'lazy'}
                      referrerPolicy="no-referrer"
                      className="absolute inset-0 w-full h-full object-contain bg-[#EAE0D2] select-none"
                    />

                    {/* Lazy-loaded HTML5 Video (full uncropped 16:9 frame) */}
                    <video
                      ref={(el) => {
                        videoRefs.current[stage.index] = el;
                      }}
                      poster={stage.posterUrl}
                      preload={
                        isActive
                          ? 'auto'
                          : isPreloading
                          ? 'metadata'
                          : 'none'
                      }
                      muted
                      playsInline
                      loop
                      onLoadedData={() => {
                        setReadyStages((prev) => {
                          if (prev.has(stage.index)) return prev;
                          const next = new Set(prev);
                          next.add(stage.index);
                          return next;
                        });
                        if (stage.index === activeStageIndex) {
                          scheduleNextStagePreload(stage.index);
                        }
                      }}
                      onCanPlay={() => {
                        setReadyStages((prev) => {
                          if (prev.has(stage.index)) return prev;
                          const next = new Set(prev);
                          next.add(stage.index);
                          return next;
                        });
                      }}
                      onError={() => {
                        if (stage.index === activeStageIndex) {
                          setVideoErrorStage(stage.index);
                        }
                      }}
                      className={`relative w-full h-full object-contain bg-[#EAE0D2] transition-opacity duration-300 ${
                        isReady ? 'opacity-100' : 'opacity-0'
                      }`}
                    >
                      {isLoaded && (
                        <>
                          <source src={stage.videoWebm} type="video/webm" />
                          <source src={stage.videoMp4} type="video/mp4" />
                        </>
                      )}
                    </video>
                  </div>
                );
              })}

              {/* Top-Left Stage Indicator Badge */}
              <div className="pointer-events-none absolute top-3.5 left-3.5 z-20 flex items-center gap-2 px-3 py-1.5 rounded-sm bg-[#351A19]/80 text-[#F9EFE5] backdrop-blur-[2px] border border-[#C6A16B]/35">
                <span className="text-[11px] tracking-[0.18em] uppercase text-[#E2C18A] tabular-nums">
                  Этап {currentStage.code}
                </span>
                <span aria-hidden="true" className="text-[#C6A16B]/60">
                  ·
                </span>
                <span className="text-[12px] font-medium text-[#F9EFE5] truncate max-w-[190px] sm:max-w-xs">
                  {currentStage.nozzleLabel}
                </span>
              </div>

              {/* Bottom-Right Accessible Video Playback Controls */}
              <div className="absolute bottom-3.5 right-3.5 z-20 flex items-center gap-2">
                <button
                  type="button"
                  onClick={togglePlayPause}
                  aria-label={isPlaying ? 'Приостановить видео этапа' : 'Воспроизвести видео этапа'}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-[#351A19]/80 hover:bg-[#541426] text-[#F9EFE5] text-[12px] border border-[#C6A16B]/35 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E2C18A]"
                >
                  {isPlaying && !prefersReducedMotion ? (
                    <>
                      <Pause className="w-3.5 h-3.5 text-[#E2C18A]" />
                      <span className="hidden sm:inline">Пауза</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5 text-[#E2C18A]" />
                      <span className="hidden sm:inline">Смотреть</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={replayCurrentStage}
                  aria-label="Повторить видео текущего этапа с начала"
                  className="inline-flex items-center justify-center w-8 h-8 rounded-sm bg-[#351A19]/80 hover:bg-[#541426] text-[#F9EFE5] border border-[#C6A16B]/35 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E2C18A]"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-[#E2C18A]" />
                </button>
              </div>

              {/* Graceful Retry Notice if Video Playback Encounters a Network Issue */}
              {videoErrorStage === activeStageIndex && (
                <div className="absolute inset-x-4 bottom-14 z-20 mx-auto max-w-md rounded-sm bg-[#351A19]/90 text-[#F9EFE5] px-4 py-2.5 border border-[#C6A16B]/40 flex items-center justify-between gap-4 text-xs">
                  <span>Показан стоп-кадр этапа. Проверьте соединение для видеопотока.</span>
                  <button
                    type="button"
                    onClick={() => {
                      setVideoErrorStage(null);
                      const el = videoRefs.current[activeStageIndex];
                      if (el) {
                        el.load();
                        el.play().catch(() => {});
                      }
                    }}
                    className="px-2.5 py-1 bg-[#C6A16B] text-[#351A19] font-medium rounded-sm shrink-0 cursor-pointer"
                  >
                    Повторить
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

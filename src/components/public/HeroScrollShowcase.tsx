import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { BRAND_IMAGES } from '../../data/brandCatalog';

gsap.registerPlugin(ScrollTrigger);

interface HeroScrollShowcaseProps {
  onExploreCourses?: () => void;
}

const HERO_ADVANTAGES = [
  'Пошаговое обучение',
  'Авторские техники и рецептуры',
  'Натуральные ингредиенты',
];

export function HeroScrollShowcase({}: HeroScrollShowcaseProps) {
  const heroSectionRef = useRef<HTMLElement>(null);
  const transitionStageRef = useRef<HTMLDivElement>(null);
  const centerRoseRef = useRef<HTMLDivElement>(null);
  const orbitRingRef = useRef<SVGCircleElement>(null);
  const petalLeftRef = useRef<HTMLDivElement>(null);
  const petalRightRef = useRef<HTMLDivElement>(null);
  const petalTopRef = useRef<HTMLDivElement>(null);
  const stageCaptionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      // Gentle entrance of hero editorial text
      gsap.from('.hero-reveal', {
        y: 16,
        opacity: 0,
        duration: 0.95,
        stagger: 0.11,
        ease: 'power3.out',
      });

      // Botanical Scroll Transition Bridge: deep chocolate-burgundy -> warm cream
      if (transitionStageRef.current) {
        const tl = gsap.timeline({
          scrollTrigger: {
            trigger: transitionStageRef.current,
            start: 'top 88%',
            end: 'bottom 25%',
            scrub: 0.85,
          },
        });

        if (centerRoseRef.current) {
          tl.fromTo(
            centerRoseRef.current,
            { y: 54, scale: 0.78, rotate: -12, opacity: 0.3 },
            { y: -20, scale: 1.03, rotate: 10, opacity: 1, ease: 'none' },
            0
          );
        }

        if (orbitRingRef.current) {
          const length = 942;
          tl.fromTo(
            orbitRingRef.current,
            { strokeDashoffset: length, rotate: -35, transformOrigin: '50% 50%' },
            { strokeDashoffset: 0, rotate: 45, ease: 'none' },
            0.05
          );
        }

        if (petalLeftRef.current) {
          tl.fromTo(
            petalLeftRef.current,
            { x: 40, y: 30, rotate: -25, opacity: 0.1 },
            { x: -120, y: -55, rotate: -62, opacity: 0.85, ease: 'none' },
            0
          );
        }

        if (petalRightRef.current) {
          tl.fromTo(
            petalRightRef.current,
            { x: -40, y: 20, rotate: 20, opacity: 0.1 },
            { x: 130, y: -40, rotate: 68, opacity: 0.85, ease: 'none' },
            0
          );
        }

        if (petalTopRef.current) {
          tl.fromTo(
            petalTopRef.current,
            { x: 0, y: 40, rotate: 0, opacity: 0.15 },
            { x: 35, y: -95, rotate: 38, opacity: 0.75, ease: 'none' },
            0.05
          );
        }

        if (stageCaptionRef.current) {
          tl.fromTo(
            stageCaptionRef.current,
            { y: 24, opacity: 0 },
            { y: 0, opacity: 1, ease: 'none' },
            0.25
          );
        }
      }
    }, heroSectionRef);

    return () => ctx.revert();
  }, []);

  return (
    <section id="hero" ref={heroSectionRef} className="relative overflow-hidden bg-[#402824]">
      {/* Top Studio Header Backdrop Strip so the menu bar sits above the original 2048x701 canvas */}
      <div className="h-[104px] sm:h-[126px] lg:h-[144px] bg-[#3A221E]" />

      {/* =====================================================================
          MAIN HERO STAGE — Native 2048x701 Proportions for Razor-Sharp Quality
      ===================================================================== */}
      <div className="relative w-full max-w-[2048px] mx-auto overflow-hidden bg-[#402824] lg:aspect-[2048/701] flex items-center">
        {/* Unscaled 1:1 Original Bouquet Photography (2048x701) */}
        <div className="absolute inset-0 pointer-events-none select-none overflow-hidden">
          <img
            src={BRAND_IMAGES.heroBackground}
            width={2048}
            height={701}
            fetchPriority="high"
            decoding="sync"
            alt="Букет из зефирных цветов ручной работы ZEFIRELLE в шляпной коробке с атласной лентой на шёлковой драпировке"
            className="w-full h-full object-cover lg:object-contain object-right"
          />

          {/* Seamless blend on the left edge and top edge into the warm chocolate backdrop */}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-[#3D2521] via-[#3D2521]/45 lg:via-transparent to-transparent"
          />
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-12 bg-gradient-to-b from-[#3A221E] to-transparent"
          />
        </div>

        {/* Left Editorial Typography Block — Positioned directly inside the left canvas space (z-20 above z-[15] flowers) */}
        <div className="relative z-20 w-full max-w-[1440px] mx-auto px-5 sm:px-9 lg:px-14 py-12 sm:py-16 lg:py-8">
          <div className="max-w-[600px] xl:max-w-[650px]">
            {/* Eyebrow + Hairline Golden Rule */}
            <div className="hero-reveal mb-4 sm:mb-5">
              <p className="font-editorial text-[13px] sm:text-[15px] tracking-[0.22em] uppercase text-[#DFBE8F] font-normal">
                КОНДИТЕРСКАЯ АКАДЕМИЯ ZEFIRELLE
              </p>
              <div className="mt-2.5 w-48 sm:w-60 h-px bg-gradient-to-r from-[#D2AE79]/85 via-[#D2AE79]/40 to-transparent" />
            </div>

            {/* Two-Line Editorial Didone/Antiqua Headline with Italic Second Line */}
            <h1 className="hero-reveal font-editorial text-[#F7EDE3] font-normal tracking-[-0.01em] leading-[1.02]">
              <span className="block text-[clamp(2.65rem,4.7vw,4.65rem)]">
                Искусство
              </span>
              <span className="block italic font-light text-[clamp(2.55rem,4.5vw,4.5rem)] text-[#F5E8DC] mt-0.5">
                зефирной флористики
              </span>
            </h1>

            {/* Subtitle + Hairline Golden Rule */}
            <div className="hero-reveal mt-4 sm:mt-5 max-w-[520px]">
              <p className="font-editorial text-[18px] sm:text-[21px] leading-[1.4] text-[#F3E5D8]/92 font-normal">
                Обучение созданию авторских зефирных цветов, букетов и десертных композиций с нуля до
                профессионального уровня.
              </p>
              <div className="mt-4 sm:mt-5 w-64 sm:w-80 h-px bg-gradient-to-r from-[#D2AE79]/70 via-[#D2AE79]/30 to-transparent" />
            </div>

            {/* 3 Golden Four-Point Star Bullet Advantages */}
            <ul className="hero-reveal mt-5 sm:mt-6 space-y-2.5 sm:space-y-3">
              {HERO_ADVANTAGES.map((item) => (
                <li
                  key={item}
                  className="flex items-center gap-3 font-editorial text-[18px] sm:text-[20px] text-[#F7EDE3]/95 tracking-[0.01em]"
                >
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    aria-hidden="true"
                    className="w-3.5 h-3.5 text-[#DFBE8F] shrink-0 drop-shadow-[0_0_8px_rgba(223,190,143,0.45)]"
                  >
                    <path
                      d="M12 1.5L14.6 9.4L22.5 12L14.6 14.6L12 22.5L9.4 14.6L1.5 12L9.4 9.4L12 1.5Z"
                      fill="currentColor"
                    />
                  </svg>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {/* =====================================================================
          SCROLL-DRIVEN BOTANICAL TRANSITION BRIDGE: Chocolate-Burgundy -> Cream
      ===================================================================== */}
      <div
        ref={transitionStageRef}
        className="relative py-20 md:py-28 px-5 sm:px-8 overflow-hidden"
        style={{
          background:
            'linear-gradient(180deg, #402824 0%, #541F27 28%, #C89B96 64%, #EAD9C9 85%, #F7EDE3 100%)',
        }}
      >
        <div className="max-w-5xl mx-auto relative flex flex-col items-center justify-center min-h-[300px] md:min-h-[360px]">
          <div
            ref={petalLeftRef}
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-1/2 -ml-16 -mt-12 will-change-transform"
          >
            <svg width="78" height="92" viewBox="0 0 78 92" fill="none">
              <path
                d="M39 4C18 19 6 44 12 68C18 88 41 91 56 76C72 60 66 26 39 4Z"
                fill="#E7B8B4"
                fillOpacity="0.82"
              />
              <path
                d="M39 10C35 34 32 58 38 80"
                stroke="#F9EFE5"
                strokeOpacity="0.45"
                strokeWidth="1"
              />
            </svg>
          </div>

          <div
            ref={petalRightRef}
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-1/2 ml-4 -mt-8 will-change-transform"
          >
            <svg width="72" height="84" viewBox="0 0 72 84" fill="none">
              <path
                d="M36 4C57 18 66 42 58 64C50 82 28 82 14 66C2 52 12 22 36 4Z"
                fill="#C98D91"
                fillOpacity="0.78"
              />
              <path
                d="M36 12C39 33 41 53 35 72"
                stroke="#FCF6EF"
                strokeOpacity="0.4"
                strokeWidth="1"
              />
            </svg>
          </div>

          <div
            ref={petalTopRef}
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-1/2 -ml-8 -mt-20 will-change-transform"
          >
            <svg width="56" height="68" viewBox="0 0 56 68" fill="none">
              <path
                d="M28 3C13 15 5 35 11 52C17 65 36 66 45 53C54 40 48 18 28 3Z"
                fill="#A9B58A"
                fillOpacity="0.65"
              />
            </svg>
          </div>

          <div className="relative flex items-center justify-center">
            <svg
              width="300"
              height="300"
              viewBox="0 0 324 324"
              fill="none"
              aria-hidden="true"
              className="w-[240px] h-[240px] sm:w-[300px] sm:h-[300px]"
            >
              <circle
                cx="162"
                cy="162"
                r="150"
                stroke="#C6A16B"
                strokeOpacity="0.28"
                strokeWidth="1"
              />
              <circle
                ref={orbitRingRef}
                cx="162"
                cy="162"
                r="150"
                stroke="#E2C18A"
                strokeWidth="1.25"
                strokeDasharray="942"
                strokeDashoffset="0"
                strokeLinecap="round"
              />
            </svg>

            <div
              ref={centerRoseRef}
              className="absolute w-[172px] h-[172px] sm:w-[216px] sm:h-[216px] rounded-full overflow-hidden border border-[#E2C18A]/75 shadow-[0_24px_60px_rgba(53,26,25,0.28)] will-change-transform"
            >
              <img
                src={BRAND_IMAGES.skillFlowers}
                alt="Розовая зефирная роза ручной работы в центре композиции"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover object-center scale-110"
              />
            </div>
          </div>

          <div ref={stageCaptionRef} className="relative z-20 mt-9 text-center max-w-xl space-y-2">
            <p className="text-[11px] tracking-[0.26em] uppercase text-[#541426]">
              От каждого лепестка — к целостной композиции
            </p>
            <p className="font-editorial italic text-2xl sm:text-3xl text-[#34201D]">
              Воздушная пластика натурального зефира, доведённая до ювелирной точности
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

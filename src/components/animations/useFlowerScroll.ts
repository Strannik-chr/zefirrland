import { useEffect, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { AtelierSectionId, FlowerPlacementConfig } from './flower-config';

gsap.registerPlugin(ScrollTrigger);

interface UseFlowerScrollOptions {
  placements: FlowerPlacementConfig[];
  elementRefs: React.MutableRefObject<Record<string, HTMLDivElement | null>>;
}

interface UseFlowerScrollResult {
  isMobile: boolean;
  reducedMotion: boolean;
  loadedSections: Set<AtelierSectionId>;
}

/**
 * Scroll-synchronized flower animation hook built on GSAP Context + ScrollTrigger.
 * - Zero React re-renders during scroll: GSAP mutates transform & opacity directly on DOM nodes.
 * - Uses IntersectionObserver with a 650px rootMargin to progressively mount WebP images
 *   just before the user reaches each section, preventing upfront network bursts.
 * - Automatically toggles `will-change: transform, opacity` ONLY while a section's
 *   ScrollTrigger is active, releasing GPU memory immediately when out of view.
 */
export function useFlowerScroll({
  placements,
  elementRefs,
}: UseFlowerScrollOptions): UseFlowerScrollResult {
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [reducedMotion, setReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );
  const [loadedSections, setLoadedSections] = useState<Set<AtelierSectionId>>(
    () => new Set<AtelierSectionId>(['hero', 'learn'])
  );

  // Track responsive viewport & prefers-reduced-motion changes
  useEffect(() => {
    let resizeTimer: ReturnType<typeof setTimeout> | null = null;

    const handleResize = () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        const nextMobile = window.innerWidth < 768;
        setIsMobile((prev) => (prev !== nextMobile ? nextMobile : prev));
        ScrollTrigger.refresh();
      }, 150);
    };

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleMotionChange = (e: MediaQueryListEvent) => {
      setReducedMotion(e.matches);
    };

    window.addEventListener('resize', handleResize, { passive: true });
    motionQuery.addEventListener('change', handleMotionChange);

    return () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      window.removeEventListener('resize', handleResize);
      motionQuery.removeEventListener('change', handleMotionChange);
    };
  }, []);

  // Progressive section asset loader (650px ahead of viewport)
  useEffect(() => {
    const sectionIds: AtelierSectionId[] = [
      'hero',
      'learn',
      'about',
      'courses',
      'works',
      'reviews',
      'faq',
      'contacts',
    ];

    if (typeof IntersectionObserver === 'undefined') {
      setLoadedSections(new Set(sectionIds));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const newlyVisible: AtelierSectionId[] = [];
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const id = entry.target.id as AtelierSectionId;
            if (id) newlyVisible.push(id);
          }
        }
        if (newlyVisible.length > 0) {
          setLoadedSections((prev) => {
            let changed = false;
            const next = new Set(prev);
            for (const id of newlyVisible) {
              if (!next.has(id)) {
                next.add(id);
                changed = true;
              }
            }
            return changed ? next : prev;
          });
        }
      },
      { rootMargin: '650px 0px 650px 0px', threshold: 0.01 }
    );

    for (const id of sectionIds) {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    }

    return () => observer.disconnect();
  }, []);

  // GSAP ScrollTrigger timelines per section (0% -> 25% -> 50% -> 75% -> 100%)
  useEffect(() => {
    if (reducedMotion) return;

    const ctx = gsap.context(() => {
      const bySection = new Map<AtelierSectionId, FlowerPlacementConfig[]>();
      for (const item of placements) {
        if (isMobile && !item.showOnMobile) continue;
        const list = bySection.get(item.sectionId) || [];
        list.push(item);
        bySection.set(item.sectionId, list);
      }

      bySection.forEach((sectionPlacements, sectionId) => {
        const triggerEl = document.getElementById(sectionId);
        if (!triggerEl) return;

        const activeNodes = sectionPlacements
          .map((p) => elementRefs.current[p.id])
          .filter((n): n is HTMLDivElement => Boolean(n));

        if (activeNodes.length === 0) return;

        const tl = gsap.timeline({
          scrollTrigger: {
            trigger: triggerEl,
            start: sectionId === 'hero' ? 'top top' : 'top 88%',
            end: sectionId === 'contacts' ? 'bottom bottom' : 'bottom 12%',
            scrub: 0.9,
            fastScrollEnd: true,
            onToggle: (self) => {
              const wc = self.isActive ? 'transform, opacity' : 'auto';
              for (const node of activeNodes) {
                node.style.willChange = wc;
              }
            },
          },
        });

        sectionPlacements.forEach((p, idx) => {
          const node = elementRefs.current[p.id];
          if (!node) return;

          const staggerOffset = idx * 0.04;

          // Ensure clean starting state (0% scroll progress)
          gsap.set(node, {
            x: p.motion.enterX,
            y: p.motion.enterY,
            scale: p.motion.enterScale,
            rotation: p.motion.enterRotate,
            opacity: 0,
            force3D: true,
          });

          // Phase 1 (0% -> 28%): Gently emerge and bloom from periphery
          tl.to(
            node,
            {
              x: p.motion.midX * 0.5,
              y: p.motion.midY * 0.5,
              scale: (p.motion.enterScale + p.motion.midScale) * 0.5,
              rotation: (p.motion.enterRotate + p.motion.midRotate) * 0.5,
              opacity: p.peakOpacity * 0.78,
              duration: 0.28,
              ease: 'power1.out',
            },
            staggerOffset
          );

          // Phase 2 (28% -> 56%): Reach full sculptural scale and depth
          tl.to(
            node,
            {
              x: p.motion.midX,
              y: p.motion.midY,
              scale: p.motion.midScale,
              rotation: p.motion.midRotate,
              opacity: p.peakOpacity,
              duration: 0.28,
              ease: 'sine.inOut',
            },
            staggerOffset + 0.28
          );

          // Phase 3 (56% -> 78%): Subtle parallax drift & rotation while reading section
          tl.to(
            node,
            {
              x: (p.motion.midX + p.motion.exitX) * 0.5,
              y: (p.motion.midY + p.motion.exitY) * 0.5,
              scale: (p.motion.midScale + p.motion.exitScale) * 0.5,
              rotation: (p.motion.midRotate + p.motion.exitRotate) * 0.5,
              opacity: p.peakOpacity * 0.85,
              duration: 0.22,
              ease: 'none',
            },
            staggerOffset + 0.56
          );

          // Phase 4 (78% -> 100%): Dissolve smoothly into the next section
          tl.to(
            node,
            {
              x: p.motion.exitX,
              y: p.motion.exitY,
              scale: p.motion.exitScale,
              rotation: p.motion.exitRotate,
              opacity: sectionId === 'contacts' ? p.peakOpacity * 0.55 : 0,
              duration: 0.22,
              ease: 'power1.in',
            },
            staggerOffset + 0.78
          );
        });
      });
    });

    return () => {
      ctx.revert();
    };
  }, [placements, isMobile, reducedMotion, elementRefs]);

  return {
    isMobile,
    reducedMotion,
    loadedSections,
  };
}

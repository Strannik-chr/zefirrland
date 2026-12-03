import React, { useMemo, useRef } from 'react';
import { FLOWER_STAGE_PLACEMENTS } from './flower-config';
import { FlowerElement } from './FlowerElement';
import { useFlowerScroll } from './useFlowerScroll';

/**
 * ZEFIRELLE — Standalone Scroll-Activated Botanical Animation Layer.
 * - Mounted as an isolated, non-interactive (`pointer-events-none`) viewport overlay
 *   so it never alters existing layout, typography, cards, or navigation.
 * - Zero backend requests on scroll; all assets are static transparent WebPs served with
 *   progressive IntersectionObserver loading.
 */
export function FlowerAnimationLayer() {
  const elementRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const { isMobile, reducedMotion, loadedSections } = useFlowerScroll({
    placements: FLOWER_STAGE_PLACEMENTS,
    elementRefs,
  });

  const activePlacements = useMemo(
    () =>
      FLOWER_STAGE_PLACEMENTS.filter((placement) =>
        isMobile ? placement.showOnMobile : true
      ),
    [isMobile]
  );

  // Under prefers-reduced-motion, show only a calm, minimal subset of static accents
  const renderedPlacements = useMemo(
    () =>
      reducedMotion
        ? activePlacements.filter((_, index) => index % 3 === 0)
        : activePlacements,
    [activePlacements, reducedMotion]
  );

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none select-none fixed inset-0 z-[15] overflow-hidden"
    >
      {renderedPlacements.map((placement) => (
        <FlowerElement
          key={placement.id}
          ref={(node) => {
            elementRefs.current[placement.id] = node;
          }}
          placement={placement}
          isMobile={isMobile}
          shouldLoad={
            Boolean(placement.priorityLoad) || loadedSections.has(placement.sectionId)
          }
          reducedMotion={reducedMotion}
        />
      ))}
    </div>
  );
}

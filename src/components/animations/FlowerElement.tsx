import React, { forwardRef } from 'react';
import { FLOWER_ASSET_CATALOG, FlowerPlacementConfig } from './flower-config';

interface FlowerElementProps {
  placement: FlowerPlacementConfig;
  isMobile: boolean;
  shouldLoad: boolean;
  reducedMotion: boolean;
}

/**
 * Pure GPU-composited decorative flower element.
 * - Never triggers React state updates during scroll (animated directly via GSAP refs).
 * - Explicit intrinsic width & height attributes eliminate Cumulative Layout Shift (CLS).
 * - Lazy-hydrated only when its target section is near or inside the viewport.
 */
export const FlowerElement = forwardRef<HTMLDivElement, FlowerElementProps>(
  function FlowerElement({ placement, isMobile, shouldLoad, reducedMotion }, ref) {
    const asset = FLOWER_ASSET_CATALOG[placement.assetId];
    if (!asset) return null;

    const displayWidth = isMobile ? placement.mobileWidth : placement.desktopWidth;
    const aspectRatio = asset.height / asset.width;
    const displayHeight = Math.round(displayWidth * aspectRatio);

    return (
      <div
        ref={ref}
        data-flower-id={placement.id}
        data-flower-section={placement.sectionId}
        aria-hidden="true"
        style={{
          top: placement.position.top,
          bottom: placement.position.bottom,
          left: placement.position.left,
          right: placement.position.right,
          width: `${displayWidth}px`,
          height: `${displayHeight}px`,
          opacity: reducedMotion ? placement.peakOpacity * 0.65 : 0,
          transform: reducedMotion
            ? 'translate3d(0px, 0px, 0px) scale(0.95)'
            : `translate3d(${placement.motion.enterX}px, ${placement.motion.enterY}px, 0px) scale(${placement.motion.enterScale}) rotate(${placement.motion.enterRotate}deg)`,
        }}
        className="pointer-events-none select-none fixed z-[15]"
      >
        {shouldLoad && (
          <img
            src={asset.src}
            alt=""
            width={asset.width}
            height={asset.height}
            loading={placement.priorityLoad ? 'eager' : 'lazy'}
            decoding="async"
            draggable={false}
            className="w-full h-full object-contain drop-shadow-[0_14px_28px_rgba(32,14,13,0.18)]"
          />
        )}
      </div>
    );
  }
);

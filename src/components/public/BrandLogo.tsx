import React from 'react';
import { BRAND_IMAGES } from '../../data/brandCatalog';

interface BrandLogoProps {
  variant?: 'on-dark' | 'on-light';
  customLogoUrl?: string;
  showSubtitle?: boolean;
  size?: 'header' | 'header-scrolled' | 'footer' | 'compact';
  className?: string;
}

export function BrandLogo({
  customLogoUrl,
  size = 'compact',
  className = '',
}: BrandLogoProps) {
  const resolvedLogoUrl =
    customLogoUrl && /^https?:\/\/|^\//.test(customLogoUrl)
      ? customLogoUrl
      : BRAND_IMAGES.originalLogo;

  const sizeClasses =
    size === 'header'
      ? 'h-[78px] sm:h-[98px] lg:h-[118px] w-auto'
      : size === 'header-scrolled'
        ? 'h-[44px] sm:h-[52px] lg:h-[58px] w-auto'
        : size === 'footer'
          ? 'h-[96px] sm:h-[116px] w-auto'
          : 'h-12 sm:h-14 w-auto';

  return (
    <span className={`inline-flex items-center shrink-0 select-none ${className}`}>
      <img
        src={resolvedLogoUrl}
        alt="ZEFIRELLE — Zephyr Art"
        referrerPolicy="no-referrer"
        className={`${sizeClasses} object-contain drop-shadow-[0_4px_16px_rgba(24,10,9,0.35)] transition-all duration-300`}
      />
    </span>
  );
}

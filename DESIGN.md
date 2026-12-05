# ZEFIRELLE — Zephyr Art Design System (`DESIGN.md`)

## Product
- **Name**: ZEFIRELLE — Zephyr Art
- **Category**: Luxury Digital Confectionery Atelier & Commercial Educational LMS Academy
- **Audience**: Aspiring and professional pastry artisans learning zephyr floristry, bouquets, and dessert presentation; academy owner/administrators managing courses, enrollments, orders, and compliance.
- **Primary workflows**:
  1. Editorial Atelier Storefront (Brand discovery, GSAP ScrollTrigger floral reveal, 5 core craft pillars, course catalog & detailed syllabus pages, legal transparency).
  2. Student Learning Portal (My courses, modular lesson workspace, video player with protected playback token, downloadable recipe sheets, completion progress, orders & notifications, security profile).
  3. Protected Admin Console (RBAC + mandatory TOTP 2FA verification gate, course/module/lesson CRUD, student & enrollment management, order & refund management, promo codes, review moderation, audit log, Russian legal documents & brand settings).
- **Brand personality**: Aristocratic European patisserie atelier — calm, tactile, botanical, sculptural, trustworthy. Never an aggressive online-school funnel or generic SaaS template.

## Stack
- **Framework**: React 19 + TypeScript + Vite 8 + Express server (`server.ts`)
- **Database & Auth**: Firebase Auth + Cloud Firestore (with full production PostgreSQL SQL migrations & Go modular monolith reference docs for standalone self-hosting)
- **Styling**: Tailwind CSS v4 with approved ZEFIRELLE semantic CSS tokens
- **Icons**: `lucide-react` (affordance-only)
- **Animation**: `gsap` + `ScrollTrigger` (scroll-driven Hero floral petal separation & burgundy-to-cream transition, respecting `prefers-reduced-motion`)
- **Charts**: `recharts` (Admin revenue & enrollment analytics)

## Visual Direction
- **Public Atelier**: High-contrast editorial luxury balancing deep burgundy-chocolate (`#351A19` / `#541426`) Hero & signature sections with warm cream (`#F7EDE3` / `#FCF6EF`) educational and gallery spaces, restrained muted metallic gold (`#C6A16B`) hairlines, and natural pastel photography (powder pink, dusty rose, muted lilac, pistachio).
- **Student Portal & Admin Console**: Calm, warm-ivory structured workspace (`#FCF6EF` canvas, `#FFF9F2` cards, `#34201D` ink, `#541426` primary actions, subtle `rgba(73,48,42,0.14)` 1px borders) — distinctly functional yet unmistakably ZEFIRELLE.

## Tokens
- **Colors**: Defined verbatim in `src/index.css` from approved ZEFIRELLE brand palette (`--brand-burgundy`, `--brand-burgundy-dark`, `--color-cream`, `--color-gold`, `--text-on-dark`, `--text-primary`, etc.).
- **Typography**:
  - Editorial Display & Headings: `Cormorant Garamond` (Regular, Medium, SemiBold, Italic; full Cyrillic)
  - Body, Navigation & LMS UI: `Manrope` (Regular 400, Medium 500, SemiBold 600; full Cyrillic; `tabular-nums` for prices, metrics, timestamps)
- **Spacing & Radius**:
  - Generous section rhythm (`py-20` to `py-28`), crisp architectural editorial corners (`rounded-sm` / `rounded-md` on editorial photos, `rounded-lg` on workspace panels — never bubbly `rounded-3xl` candy cards).
- **Motion**:
  - ScrollTrigger `scrub: 0.8` for Hero floral bouquet lift, floating petal layers, rotating pink rose focus, golden orbital ring, and smooth burgundy-to-cream background transition.
  - Micro-interactions `<= 200ms` using `cubic-bezier(0.16, 1, 0.3, 1)`; compositor properties (`transform`, `opacity`) only.

## Decisions
- **Date**: 2026-12-03
- **Decision**: Preserve original ZEFIRELLE gold emblem, chocolate/burgundy Hero composition, and 3-layer scroll-driven WebP flower animation (`FlowerAnimationLayer`), while expanding the public site to 11 dedicated routes (`/`, `/courses`, `/courses/:slug`, `/about-chef`, `/reviews`, `/faq`, `/contacts`, `/privacy`, `/offer`, `/payment/success`, `/payment/error`), adding resume-position playback and signed S3 material links in `CoursePlayer`, adding dangerous-action confirmation and S3 media validation in `AdminPanel`, and removing all hardcoded administrator emails from client code.
- **Reason**: Combines luxury confectionery editorial identity with a 12-service Go microservice architecture, strict Database-per-Service isolation, and RabbitMQ Transactional Outbox Saga security.
- **Date**: 2026-12-04
- **Decision**: Implement `InteractiveMasterclassSection` (`src/components/public/InteractiveMasterclassSection.tsx`) for the «Чему вы научитесь» (`#learn`) section featuring a Pointer Events virtual pastry piping bag (`VirtualPipingBagGraphic`) along a 5-stage horizontal track, paired with 5 WebM/MP4 optimized videos and WebP posters (`public/assets/masterclass/stage-01..05`), `IntersectionObserver` lazy loading, single-active-video playback enforcement, and idle next-stage prefetching.

## Non-goals
- No neon colors, blue/purple gradients, fake countdown timers, aggressive sales popups, pill badge clusters, fake reviews, fabricated student photos, or generic SaaS templates.

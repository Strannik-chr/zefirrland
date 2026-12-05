import React, { useEffect, useState } from 'react';
import { Menu, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { SiteSettings } from '../../types/platform';
import { BrandLogo } from './BrandLogo';
import { PublicPageId } from './PublicPages';

interface PublicHeaderProps {
  settings: SiteSettings;
  activePage: PublicPageId;
  onNavigatePage: (page: PublicPageId) => void;
  onOpenAuth: () => void;
  onOpenCabinet: () => void;
  onOpenAdmin: () => void;
  isSubPage?: boolean;
}

const NAV_ITEMS: Array<{ page: PublicPageId; href: string; label: string }> = [
  { page: 'home', href: '/', label: 'Главная' },
  { page: 'courses', href: '/courses', label: 'Каталог курсов' },
  { page: 'about-chef', href: '/about-chef', label: 'О кондитере' },
  { page: 'reviews', href: '/reviews', label: 'Отзывы' },
  { page: 'faq', href: '/faq', label: 'FAQ' },
  { page: 'contacts', href: '/contacts', label: 'Контакты' },
];

export function PublicHeader({
  settings,
  activePage,
  onNavigatePage,
  onOpenAuth,
  onOpenCabinet,
  onOpenAdmin,
  isSubPage = false,
}: PublicHeaderProps) {
  const { firebaseUser, permissions } = useAuth();
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 32);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const isCompact = scrolled || isSubPage;

  const handleNavClick = (e: React.MouseEvent, page: PublicPageId) => {
    e.preventDefault();
    setMobileOpen(false);
    onNavigatePage(page);
  };

  return (
    <header
      className={`fixed top-0 inset-x-0 z-40 transition-all duration-300 ${
        isCompact
          ? 'bg-[#351D1B]/95 backdrop-blur-md border-b border-[#C6A16B]/25 py-1.5 shadow-[0_8px_24px_rgba(20,9,8,0.45)]'
          : 'bg-gradient-to-b from-[#2B1513]/75 via-[#2B1513]/30 to-transparent py-3.5 md:py-4'
      }`}
    >
      <div className="max-w-[1440px] mx-auto px-5 sm:px-9 lg:px-14 flex items-center justify-between gap-6">
        {/* Left: Original Golden ZEFIRELLE Emblem + Vertical Golden Hairline Separator */}
        <div className="flex items-center gap-6 lg:gap-8 shrink-0">
          <button
            type="button"
            onClick={() => onNavigatePage('home')}
            className="cursor-pointer focus-visible:outline-[#C6A16B] transition-opacity hover:opacity-95"
            aria-label="ZEFIRELLE — На главную"
          >
            <BrandLogo
              variant="on-dark"
              size={isCompact ? 'header-scrolled' : 'header'}
              customLogoUrl={settings.customLogoUrl}
            />
          </button>

          {/* Thin Vertical Golden Divider after Logo */}
          <div
            aria-hidden="true"
            className={`hidden lg:block w-px bg-gradient-to-b from-transparent via-[#D2AE79]/65 to-transparent transition-all duration-300 ${
              isCompact ? 'h-9' : 'h-16'
            }`}
          />
        </div>

        {/* Center: Clean Editorial Navigation */}
        <nav
          aria-label="Основная навигация"
          className="hidden lg:flex items-center justify-center gap-7 xl:gap-9 text-[16px] xl:text-[17px] font-editorial tracking-[0.03em] text-[#F7EDE3]/92"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activePage === item.page;
            return (
              <a
                key={item.page}
                href={item.href}
                onClick={(e) => handleNavClick(e, item.page)}
                className={`py-1 whitespace-nowrap shrink-0 hover:text-[#E5C48F] transition-colors relative after:content-[''] after:absolute after:left-0 after:bottom-0 after:h-px after:bg-[#D2AE79] after:transition-all after:duration-300 ${
                  isActive ? 'text-[#E5C48F] after:w-full' : 'after:w-0 hover:after:w-full'
                }`}
              >
                {item.label}
              </a>
            );
          })}
        </nav>

        {/* Right: Outlined Golden «Войти» Button + Mobile Menu Trigger */}
        <div className="flex items-center gap-4 shrink-0">
          {firebaseUser ? (
            <button
              type="button"
              onClick={permissions.canAccessAdmin ? onOpenAdmin : onOpenCabinet}
              className={`hidden sm:inline-flex items-center justify-center font-editorial tracking-[0.05em] text-[#F7EDE3] border border-[#D2AE79]/80 bg-[#3B211E]/55 hover:bg-[#D2AE79] hover:text-[#2E1614] transition-all duration-300 rounded-[3px] whitespace-nowrap shrink-0 cursor-pointer shadow-[inset_0_0_12px_rgba(210,174,121,0.12)] ${
                isCompact ? 'px-5 py-1.5 text-[14px]' : 'px-7 py-2 text-[15px]'
              }`}
            >
              {permissions.canAccessAdmin ? 'Управление' : 'Кабинет'}
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className={`hidden sm:inline-flex items-center justify-center font-editorial tracking-[0.05em] text-[#F7EDE3] border border-[#D2AE79]/85 bg-[#3B211E]/40 hover:bg-[#D2AE79] hover:text-[#2E1614] transition-all duration-300 rounded-[3px] whitespace-nowrap shrink-0 cursor-pointer shadow-[inset_0_0_14px_rgba(210,174,121,0.14)] ${
                isCompact ? 'px-6 py-1.5 text-[14px]' : 'px-8 py-2 text-[16px]'
              }`}
            >
              Войти
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            className="lg:hidden inline-flex items-center justify-center w-10 h-10 text-[#F7EDE3] hover:text-[#E5C48F] border border-[#D2AE79]/40 rounded-[3px] cursor-pointer"
            aria-label={mobileOpen ? 'Закрыть меню' : 'Открыть меню'}
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div className="lg:hidden bg-[#311A18]/98 backdrop-blur-md border-t border-[#C6A16B]/30 px-6 py-6 space-y-5 mt-2">
          <nav className="flex flex-col gap-1 font-editorial text-xl">
            {NAV_ITEMS.map((item) => (
              <a
                key={item.page}
                href={item.href}
                onClick={(e) => handleNavClick(e, item.page)}
                className="py-3 text-[#F7EDE3]/92 hover:text-[#E5C48F] border-b border-[#C6A16B]/15"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="flex flex-col gap-3 pt-2">
            {firebaseUser ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    onOpenCabinet();
                  }}
                  className="w-full py-3 bg-[#D2AE79] text-[#2E1614] text-base font-editorial font-semibold tracking-wide rounded-[3px] cursor-pointer"
                >
                  Личный кабинет ученика
                </button>
                {permissions.canAccessAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileOpen(false);
                      onOpenAdmin();
                    }}
                    className="w-full py-3 border border-[#D2AE79]/70 text-[#F7EDE3] text-base font-editorial rounded-[3px] cursor-pointer"
                  >
                    Административная панель
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  onOpenAuth();
                }}
                className="w-full py-3 border border-[#D2AE79]/85 text-[#F7EDE3] hover:bg-[#D2AE79] hover:text-[#2E1614] text-base font-editorial tracking-wide rounded-[3px] cursor-pointer transition-colors"
              >
                Войти
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}

import React from 'react';
import { ShieldCheck, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { BrandLogo } from './BrandLogo';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  customLogoUrl?: string;
}

export function AuthModal({ isOpen, onClose, customLogoUrl }: AuthModalProps) {
  const { signInWithGoogle, authError } = useAuth();

  if (!isOpen) return null;

  const handleGoogleLogin = async () => {
    await signInWithGoogle();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#351A19]/75 backdrop-blur-xs flex items-center justify-center p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="bg-[#FFF9F2] text-[#34201D] border border-[#C6A16B]/45 max-w-md w-full p-8 rounded-sm relative space-y-6">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-5 right-5 w-9 h-9 inline-flex items-center justify-center text-[#78645A] hover:text-[#34201D] cursor-pointer"
          aria-label="Закрыть окно входа"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="space-y-3">
          <BrandLogo variant="on-light" customLogoUrl={customLogoUrl} showSubtitle />
          <h2 id="auth-modal-title" className="font-editorial text-3xl text-[#34201D] pt-2">
            Вход в академию ZEFIRELLE
          </h2>
          <p className="text-[14px] text-[#78645A] leading-relaxed">
            Войдите для доступа к личному кабинету ученика, видеоурокам, прогрессу обучения и
            истории заказов.
          </p>
        </div>

        {authError && (
          <p className="text-[13px] text-[#8E2534] bg-[#8E2534]/8 border border-[#8E2534]/20 p-3 rounded-sm">
            {authError}
          </p>
        )}

        <button
          type="button"
          onClick={handleGoogleLogin}
          className="w-full py-3.5 px-5 bg-[#541426] hover:bg-[#76263B] text-[#F9EFE5] text-sm font-medium rounded-sm transition-colors flex items-center justify-center gap-3 cursor-pointer"
        >
          <span>Войти через Google аккаунт</span>
        </button>

        <div className="pt-3 border-t border-[#49302A]/12 flex items-start gap-2.5 text-[12px] text-[#78645A]">
          <ShieldCheck className="w-4 h-4 text-[#476A4F] shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            Авторизация использует подтверждённую сессию Firebase Auth без хранения паролей в
            LocalStorage. Для администраторов после входа активируется обязательная проверка 2FA
            (TOTP).
          </p>
        </div>
      </div>
    </div>
  );
}

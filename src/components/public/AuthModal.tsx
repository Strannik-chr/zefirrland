import React, { useState } from 'react';
import { Check, KeyRound, Mail, Phone, ShieldCheck, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { BrandLogo } from './BrandLogo';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  customLogoUrl?: string;
}

type AuthTab = 'email' | 'phone';
type AuthMode = 'login' | 'register' | 'reset';

export function AuthModal({ isOpen, onClose, customLogoUrl }: AuthModalProps) {
  const {
    signInWithGoogle,
    signInWithYandex,
    registerWithEmail,
    loginWithEmail,
    verifyEmailToken,
    resendEmailVerification,
    requestPasswordReset,
    confirmPasswordReset,
    sendPhoneOtp,
    registerWithPhone,
    loginWithPhone,
    authError,
    clearAuthError,
  } = useAuth();

  const [activeTab, setActiveTab] = useState<AuthTab>('email');
  const [mode, setMode] = useState<AuthMode>('login');
  const [submitting, setSubmitting] = useState(false);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [devOutboxCode, setDevOutboxCode] = useState<string | null>(null);

  // Email fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [emailVerifyToken, setEmailVerifyToken] = useState('');
  const [showEmailVerifyStep, setShowEmailVerifyStep] = useState(false);

  // Password reset fields
  const [resetTokenSent, setResetTokenSent] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Phone fields
  const [phone, setPhone] = useState('');
  const [phoneOtpSent, setPhoneOtpSent] = useState(false);
  const [phoneOtpCode, setPhoneOtpCode] = useState('');
  const [phonePassword, setPhonePassword] = useState('');
  const [phoneDisplayName, setPhoneDisplayName] = useState('');

  if (!isOpen) return null;

  const resetMessages = () => {
    clearAuthError();
    setInfoMessage(null);
    setDevOutboxCode(null);
  };

  const handleGoogleLogin = async () => {
    resetMessages();
    setSubmitting(true);
    const ok = await signInWithGoogle();
    setSubmitting(false);
    if (ok) onClose();
  };

  const handleYandexLogin = async () => {
    resetMessages();
    setSubmitting(true);
    const ok = await signInWithYandex();
    setSubmitting(false);
    if (ok) onClose();
  };

  const handleEmailLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setSubmitting(true);
    const res = await loginWithEmail({ email, password });
    setSubmitting(false);
    if (res.ok) {
      onClose();
    }
  };

  const handleEmailRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setSubmitting(true);
    const res = await registerWithEmail({ email, password, displayName });
    setSubmitting(false);
    if (res.ok) {
      if (res.devVerificationToken) {
        setDevOutboxCode(res.devVerificationToken);
        setEmailVerifyToken(res.devVerificationToken);
      }
      setShowEmailVerifyStep(true);
      setInfoMessage(
        'Аккаунт создан. На вашу почту отправлен одноразовый токен подтверждения (действует 30 минут).'
      );
    }
  };

  const handleConfirmEmailToken = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setSubmitting(true);
    const res = await verifyEmailToken(emailVerifyToken);
    setSubmitting(false);
    if (res.ok) {
      setShowEmailVerifyStep(false);
      onClose();
    }
  };

  const handleResendEmailVerification = async () => {
    resetMessages();
    const res = await resendEmailVerification(email);
    if (res.ok) {
      if (res.devVerificationToken) {
        setDevOutboxCode(res.devVerificationToken);
        setEmailVerifyToken(res.devVerificationToken);
      }
      setInfoMessage('Повторное письмо с одноразовым токеном отправлено.');
    }
  };

  const handleForgotPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setSubmitting(true);
    const res = await requestPasswordReset(email);
    setSubmitting(false);
    if (res.ok) {
      setResetTokenSent(true);
      if (res.devResetToken) {
        setDevOutboxCode(res.devResetToken);
        setResetToken(res.devResetToken);
      }
      setInfoMessage(
        'Если аккаунт существует, одноразовый токен восстановления пароля отправлен на почту (срок действия — 15 минут).'
      );
    }
  };

  const handleConfirmPasswordResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setSubmitting(true);
    const res = await confirmPasswordReset({ token: resetToken, newPassword });
    setSubmitting(false);
    if (res.ok) {
      setResetTokenSent(false);
      setMode('login');
      setPassword('');
      setInfoMessage(
        'Пароль успешно изменён. Все прежние активные сессии завершены. Войдите с новым паролем.'
      );
    }
  };

  const handleSendPhoneOtp = async () => {
    resetMessages();
    setSubmitting(true);
    const res = await sendPhoneOtp({ phone, purpose: 'register' });
    setSubmitting(false);
    if (res.ok) {
      setPhoneOtpSent(true);
      if (res.devOtpCode) {
        setDevOutboxCode(res.devOtpCode);
        setPhoneOtpCode(res.devOtpCode);
      }
      setInfoMessage(
        `Одноразовый SMS-код отправлен на ${res.phoneMasked || phone}. Срок действия — 5 минут (макс. 5 попыток).`
      );
    }
  };

  const handlePhoneRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setSubmitting(true);
    const res = await registerWithPhone({
      phone,
      code: phoneOtpCode,
      password: phonePassword,
      displayName: phoneDisplayName,
    });
    setSubmitting(false);
    if (res.ok) {
      onClose();
    }
  };

  const handlePhoneLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setSubmitting(true);
    const res = await loginWithPhone({ phone, password: phonePassword });
    setSubmitting(false);
    if (res.ok) {
      onClose();
    }
  };

  const fillTestCredentials = (preset: 'student' | 'admin') => {
    resetMessages();
    setActiveTab('email');
    setMode('login');
    setShowEmailVerifyStep(false);
    if (preset === 'student') {
      setEmail('student@zefirelle.local');
      setPassword('Student_Test_2026!');
      setPhone('+79990000001');
      setPhonePassword('Student_Test_2026!');
    } else {
      setEmail('admin@zefirelle.local');
      setPassword('Admin_Test_2026!');
      setPhone('+79990000002');
      setPhonePassword('Admin_Test_2026!');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#351A19]/75 backdrop-blur-xs flex items-center justify-center p-4 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="bg-[#FFF9F2] text-[#34201D] border border-[#C6A16B]/45 max-w-lg w-full p-6 sm:p-8 rounded-sm relative space-y-5 my-auto">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-5 right-5 w-9 h-9 inline-flex items-center justify-center text-[#78645A] hover:text-[#34201D] cursor-pointer"
          aria-label="Закрыть окно входа"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="space-y-2">
          <BrandLogo variant="on-light" customLogoUrl={customLogoUrl} showSubtitle />
          <h2 id="auth-modal-title" className="font-editorial text-2xl sm:text-3xl text-[#34201D] pt-1">
            {mode === 'register'
              ? 'Регистрация в академии ZEFIRELLE'
              : mode === 'reset'
                ? 'Восстановление доступа'
                : 'Вход в академию ZEFIRELLE'}
          </h2>
          <p className="text-[13px] text-[#78645A] leading-relaxed">
            Выберите удобный способ авторизации: по электронной почте, по номеру телефона (SMS-код),
            через Google или Яндекс ID.
          </p>
        </div>

        {/* Method Switcher: Email vs Phone */}
        <div className="grid grid-cols-2 gap-2 p-1 bg-[#F7EDE3] border border-[#49302A]/12 rounded-sm">
          <button
            type="button"
            onClick={() => {
              resetMessages();
              setActiveTab('email');
              setShowEmailVerifyStep(false);
            }}
            className={`py-2 px-3 text-xs font-medium rounded-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
              activeTab === 'email'
                ? 'bg-[#541426] text-[#F9EFE5]'
                : 'text-[#49302A] hover:bg-[#EAD9C9]/60'
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            <span>По Email</span>
          </button>
          <button
            type="button"
            onClick={() => {
              resetMessages();
              setActiveTab('phone');
              if (mode === 'reset') setMode('login');
            }}
            className={`py-2 px-3 text-xs font-medium rounded-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
              activeTab === 'phone'
                ? 'bg-[#541426] text-[#F9EFE5]'
                : 'text-[#49302A] hover:bg-[#EAD9C9]/60'
            }`}
          >
            <Phone className="w-3.5 h-3.5" />
            <span>По телефону (SMS)</span>
          </button>
        </div>

        {/* Mode Tabs: Login / Register */}
        {!showEmailVerifyStep && (
          <div className="flex items-center gap-4 border-b border-[#49302A]/12 pb-2 text-xs">
            <button
              type="button"
              onClick={() => {
                resetMessages();
                setMode('login');
              }}
              className={`pb-1 font-medium cursor-pointer ${
                mode === 'login'
                  ? 'text-[#541426] border-b-2 border-[#541426]'
                  : 'text-[#78645A] hover:text-[#34201D]'
              }`}
            >
              Вход в аккаунт
            </button>
            <button
              type="button"
              onClick={() => {
                resetMessages();
                setMode('register');
              }}
              className={`pb-1 font-medium cursor-pointer ${
                mode === 'register'
                  ? 'text-[#541426] border-b-2 border-[#541426]'
                  : 'text-[#78645A] hover:text-[#34201D]'
              }`}
            >
              Создать аккаунт
            </button>
            {activeTab === 'email' && (
              <button
                type="button"
                onClick={() => {
                  resetMessages();
                  setMode('reset');
                  setResetTokenSent(false);
                }}
                className={`pb-1 font-medium ml-auto cursor-pointer ${
                  mode === 'reset'
                    ? 'text-[#541426] border-b-2 border-[#541426]'
                    : 'text-[#78645A] hover:text-[#34201D]'
                }`}
              >
                Забыли пароль?
              </button>
            )}
          </div>
        )}

        {authError && (
          <p className="text-[12px] text-[#8E2534] bg-[#8E2534]/8 border border-[#8E2534]/20 p-3 rounded-sm">
            {authError}
          </p>
        )}

        {infoMessage && (
          <div className="text-[12px] text-[#476A4F] bg-[#476A4F]/10 border border-[#476A4F]/25 p-3 rounded-sm space-y-1">
            <p>{infoMessage}</p>
            {devOutboxCode && (
              <p className="font-mono text-[11px] text-[#34201D] pt-1">
                [Dev Mock Provider] Одноразовый код/токен:{' '}
                <strong className="select-all text-[#541426]">{devOutboxCode}</strong>
              </p>
            )}
          </div>
        )}

        {/* 1. EMAIL AUTHENTICATION WORKFLOWS */}
        {activeTab === 'email' && showEmailVerifyStep ? (
          <form onSubmit={handleConfirmEmailToken} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="verify-email-tok" className="block text-xs text-[#78645A]">
                Одноразовый токен подтверждения из письма
              </label>
              <input
                id="verify-email-tok"
                type="text"
                required
                value={emailVerifyToken}
                onChange={(e) => setEmailVerifyToken(e.target.value)}
                placeholder="Вставьте одноразовый токен"
                className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#FCF6EF] border border-[#49302A]/25 rounded-sm text-[#34201D]"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 py-3 px-4 bg-[#541426] hover:bg-[#76263B] text-[#F9EFE5] text-xs font-medium rounded-sm cursor-pointer"
              >
                Подтвердить почту и войти в кабинет
              </button>
              <button
                type="button"
                onClick={handleResendEmailVerification}
                className="py-3 px-3 border border-[#49302A]/25 text-xs text-[#49302A] hover:bg-[#F7EDE3] rounded-sm cursor-pointer"
              >
                Отправить письмо повторно
              </button>
            </div>
          </form>
        ) : activeTab === 'email' && mode === 'login' ? (
          <form onSubmit={handleEmailLoginSubmit} className="space-y-3.5">
            <div className="space-y-1">
              <label htmlFor="auth-email" className="block text-xs text-[#78645A]">
                Электронная почта
              </label>
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full px-3.5 py-2.5 text-sm bg-[#FCF6EF] border border-[#49302A]/25 rounded-sm text-[#34201D]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="auth-password" className="block text-xs text-[#78645A]">
                Пароль
              </label>
              <input
                id="auth-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Не менее 8 символов"
                className="w-full px-3.5 py-2.5 text-sm bg-[#FCF6EF] border border-[#49302A]/25 rounded-sm text-[#34201D]"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 bg-[#541426] hover:bg-[#76263B] text-[#F9EFE5] text-sm font-medium rounded-sm transition-colors disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Выполняется вход...' : 'Войти по Email'}
            </button>
          </form>
        ) : activeTab === 'email' && mode === 'register' ? (
          <form onSubmit={handleEmailRegisterSubmit} className="space-y-3.5">
            <div className="space-y-1">
              <label htmlFor="reg-name" className="block text-xs text-[#78645A]">
                Ваше имя и фамилия
              </label>
              <input
                id="reg-name"
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Елена Соколова"
                className="w-full px-3.5 py-2.5 text-sm bg-[#FCF6EF] border border-[#49302A]/25 rounded-sm text-[#34201D]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="reg-email" className="block text-xs text-[#78645A]">
                Электронная почта
              </label>
              <input
                id="reg-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full px-3.5 py-2.5 text-sm bg-[#FCF6EF] border border-[#49302A]/25 rounded-sm text-[#34201D]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="reg-password" className="block text-xs text-[#78645A]">
                Создайте пароль (Argon2id, мин. 8 символов)
              </label>
              <input
                id="reg-password"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Минимум 8 символов"
                className="w-full px-3.5 py-2.5 text-sm bg-[#FCF6EF] border border-[#49302A]/25 rounded-sm text-[#34201D]"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 bg-[#541426] hover:bg-[#76263B] text-[#F9EFE5] text-sm font-medium rounded-sm transition-colors disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Регистрация...' : 'Зарегистрироваться по Email'}
            </button>
          </form>
        ) : activeTab === 'email' && mode === 'reset' ? (
          !resetTokenSent ? (
            <form onSubmit={handleForgotPasswordSubmit} className="space-y-3.5">
              <div className="space-y-1">
                <label htmlFor="reset-email" className="block text-xs text-[#78645A]">
                  Укажите email вашей учётной записи
                </label>
                <input
                  id="reset-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#FCF6EF] border border-[#49302A]/25 rounded-sm text-[#34201D]"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 bg-[#541426] hover:bg-[#76263B] text-[#F9EFE5] text-sm font-medium rounded-sm transition-colors cursor-pointer"
              >
                Отправить одноразовый токен восстановления
              </button>
            </form>
          ) : (
            <form onSubmit={handleConfirmPasswordResetSubmit} className="space-y-3.5">
              <div className="space-y-1">
                <label htmlFor="reset-token" className="block text-xs text-[#78645A]">
                  Одноразовый токен восстановления
                </label>
                <input
                  id="reset-token"
                  type="text"
                  required
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  placeholder="Одноразовый токен из письма"
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#FCF6EF] border border-[#49302A]/25 rounded-sm text-[#34201D]"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="reset-new-pwd" className="block text-xs text-[#78645A]">
                  Новый пароль (мин. 8 символов)
                </label>
                <input
                  id="reset-new-pwd"
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Новый надёжный пароль"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#FCF6EF] border border-[#49302A]/25 rounded-sm text-[#34201D]"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 bg-[#541426] hover:bg-[#76263B] text-[#F9EFE5] text-sm font-medium rounded-sm transition-colors cursor-pointer"
              >
                Сохранить новый пароль и завершить старые сессии
              </button>
            </form>
          )
        ) : null}

        {/* 2. PHONE OTP REGISTRATION & LOGIN WORKFLOWS */}
        {activeTab === 'phone' && mode === 'login' && (
          <form onSubmit={handlePhoneLoginSubmit} className="space-y-3.5">
            <div className="space-y-1">
              <label htmlFor="phone-login-num" className="block text-xs text-[#78645A]">
                Номер телефона
              </label>
              <input
                id="phone-login-num"
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+79990000001"
                className="w-full px-3.5 py-2.5 text-sm bg-[#FCF6EF] border border-[#49302A]/25 rounded-sm text-[#34201D]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="phone-login-pwd" className="block text-xs text-[#78645A]">
                Пароль
              </label>
              <input
                id="phone-login-pwd"
                type="password"
                required
                value={phonePassword}
                onChange={(e) => setPhonePassword(e.target.value)}
                placeholder="Ваш пароль"
                className="w-full px-3.5 py-2.5 text-sm bg-[#FCF6EF] border border-[#49302A]/25 rounded-sm text-[#34201D]"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 bg-[#541426] hover:bg-[#76263B] text-[#F9EFE5] text-sm font-medium rounded-sm transition-colors cursor-pointer"
            >
              {submitting ? 'Выполняется вход...' : 'Войти по номеру телефона'}
            </button>
          </form>
        )}

        {activeTab === 'phone' && mode === 'register' && (
          <form onSubmit={handlePhoneRegisterSubmit} className="space-y-3.5">
            <div className="space-y-1">
              <label htmlFor="phone-reg-name" className="block text-xs text-[#78645A]">
                Имя и фамилия
              </label>
              <input
                id="phone-reg-name"
                type="text"
                value={phoneDisplayName}
                onChange={(e) => setPhoneDisplayName(e.target.value)}
                placeholder="Анна Флорист"
                className="w-full px-3.5 py-2.5 text-sm bg-[#FCF6EF] border border-[#49302A]/25 rounded-sm text-[#34201D]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="phone-reg-num" className="block text-xs text-[#78645A]">
                Номер телефона (формат +7...)
              </label>
              <div className="flex gap-2">
                <input
                  id="phone-reg-num"
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+79991234567"
                  className="flex-1 px-3.5 py-2.5 text-sm bg-[#FCF6EF] border border-[#49302A]/25 rounded-sm text-[#34201D]"
                />
                <button
                  type="button"
                  onClick={handleSendPhoneOtp}
                  disabled={submitting || !phone.trim()}
                  className="px-3.5 py-2.5 bg-[#351A19] text-[#F9EFE5] text-xs font-medium rounded-sm hover:bg-[#541426] whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  {phoneOtpSent ? 'Отправить код повторно' : 'Получить SMS-код'}
                </button>
              </div>
            </div>

            {phoneOtpSent && (
              <>
                <div className="space-y-1">
                  <label htmlFor="phone-reg-otp" className="block text-xs text-[#78645A]">
                    Одноразовый 6-значный код из SMS
                  </label>
                  <input
                    id="phone-reg-otp"
                    type="text"
                    required
                    maxLength={6}
                    value={phoneOtpCode}
                    onChange={(e) => setPhoneOtpCode(e.target.value)}
                    placeholder="000000"
                    className="w-full px-3.5 py-2.5 text-sm font-mono tracking-widest bg-[#FCF6EF] border border-[#49302A]/25 rounded-sm text-[#34201D]"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="phone-reg-pwd" className="block text-xs text-[#78645A]">
                    Создайте пароль (мин. 8 символов)
                  </label>
                  <input
                    id="phone-reg-pwd"
                    type="password"
                    required
                    minLength={8}
                    value={phonePassword}
                    onChange={(e) => setPhonePassword(e.target.value)}
                    placeholder="Минимум 8 символов"
                    className="w-full px-3.5 py-2.5 text-sm bg-[#FCF6EF] border border-[#49302A]/25 rounded-sm text-[#34201D]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-3 bg-[#541426] hover:bg-[#76263B] text-[#F9EFE5] text-sm font-medium rounded-sm transition-colors cursor-pointer"
                >
                  Подтвердить телефон и создать аккаунт
                </button>
              </>
            )}
          </form>
        )}

        {/* 3 & 4. OAUTH 2.0 / OIDC PROVIDERS: GOOGLE & YANDEX ID */}
        <div className="pt-2 border-t border-[#49302A]/12 space-y-2.5">
          <p className="text-[11px] uppercase tracking-[0.14em] text-[#A98A60] text-center">
            Быстрый вход через внешние провайдеры (OAuth 2.0 + PKCE)
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={submitting}
              className="py-2.5 px-4 bg-[#FCF6EF] hover:bg-[#F7EDE3] text-[#34201D] border border-[#49302A]/25 text-xs font-medium rounded-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <span className="w-2 h-2 rounded-full bg-[#541426]" />
              <span>Войти через Google</span>
            </button>
            <button
              type="button"
              onClick={handleYandexLogin}
              disabled={submitting}
              className="py-2.5 px-4 bg-[#FCF6EF] hover:bg-[#F7EDE3] text-[#34201D] border border-[#49302A]/25 text-xs font-medium rounded-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <span className="w-2 h-2 rounded-full bg-[#C6A16B]" />
              <span>Войти через Яндекс ID</span>
            </button>
          </div>
        </div>

        {/* DEV/TEST QUICK FILL FOR SEEDED ACCOUNTS (Non-Production Only) */}
        {import.meta.env.MODE !== 'production' && (
          <div className="p-3 bg-[#F7EDE3] border border-[#C6A16B]/40 rounded-sm space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#541426]">
                Тестовые аккаунты (Dev / Test Mode)
              </span>
              <KeyRound className="w-3.5 h-3.5 text-[#A98A60]" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => fillTestCredentials('student')}
                className="px-2.5 py-1.5 bg-[#FFF9F2] hover:bg-[#EAD9C9]/60 border border-[#49302A]/20 text-[11px] text-[#34201D] rounded-sm text-left cursor-pointer"
              >
                <span className="font-semibold block">Ученик (Student)</span>
                <span className="text-[10px] text-[#78645A]">student@zefirelle.local</span>
              </button>
              <button
                type="button"
                onClick={() => fillTestCredentials('admin')}
                className="px-2.5 py-1.5 bg-[#FFF9F2] hover:bg-[#EAD9C9]/60 border border-[#49302A]/20 text-[11px] text-[#34201D] rounded-sm text-left cursor-pointer"
              >
                <span className="font-semibold block">Админ (Admin + 2FA)</span>
                <span className="text-[10px] text-[#78645A]">admin@zefirelle.local</span>
              </button>
            </div>
          </div>
        )}

        <div className="pt-2 border-t border-[#49302A]/12 flex items-start gap-2.5 text-[11px] text-[#78645A]">
          <ShieldCheck className="w-4 h-4 text-[#476A4F] shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            Пароли хешируются по стандарту Argon2id. Сессии защищены серверными HttpOnly cookies и
            CSRF-токенами без хранения секретов в LocalStorage. Для администраторов обязательна
            проверка 2FA (TOTP).
          </p>
        </div>
      </div>
    </div>
  );
}

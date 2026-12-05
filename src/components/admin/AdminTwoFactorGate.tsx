import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, RefreshCw, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';

interface AdminTwoFactorGateProps {
  onVerified: () => void;
  onCancel: () => void;
}

interface SetupPayload {
  alreadyEnrolled: boolean;
  secret?: string;
  secretMasked?: string;
  otpauthUri?: string | null;
  recoveryCodes: string[];
  resetCompleted?: boolean;
}

export function AdminTwoFactorGate({ onVerified, onCancel }: AdminTwoFactorGateProps) {
  const { firebaseUser, getIdToken, csrfToken, setAdmin2faToken, refreshSessionsAndSecurity } =
    useAuth();
  const [setupData, setSetupData] = useState<SetupPayload | null>(null);
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const buildHeaders = useCallback(async () => {
    const idToken = await getIdToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (idToken && idToken !== 'cookie_session') {
      headers['Authorization'] = `Bearer ${idToken}`;
    }
    if (csrfToken) {
      headers['X-CSRF-Token'] = csrfToken;
    }
    return headers;
  }, [csrfToken, getIdToken]);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const headers = await buildHeaders();
        const resp = await fetch('/api/admin/2fa/setup', {
          method: 'POST',
          credentials: 'include',
          headers,
        });
        if (!resp.ok) throw new Error('Не удалось инициализировать 2FA.');
        const data = (await resp.json()) as SetupPayload;
        if (active) setSetupData(data);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Ошибка 2FA');
      } finally {
        if (active) setLoading(false);
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [buildHeaders]);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    setSubmitting(true);
    try {
      const headers = await buildHeaders();
      const resp = await fetch('/api/admin/2fa/verify', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ code: code.trim() }),
      });
      const data = (await resp.json()) as {
        verified?: boolean;
        admin2faToken?: string;
        error?: { message?: string };
      };
      if (!resp.ok || !data.admin2faToken) {
        setError(data.error?.message || 'Неверный код TOTP или резервный код.');
        return;
      }
      setAdmin2faToken(data.admin2faToken);
      await refreshSessionsAndSecurity();
      onVerified();
    } catch {
      setError('Ошибка проверки кода 2FA.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetAndReEnroll = async () => {
    if (!code.trim()) {
      setError('Для безопасного перевыпуска 2FA введите текущий код TOTP или резервный код в поле ниже.');
      return;
    }
    setError(null);
    setInfoMsg(null);
    setResetting(true);
    try {
      const headers = await buildHeaders();
      const resp = await fetch('/api/admin/2fa/reset', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ code: code.trim() }),
      });
      const data = (await resp.json()) as SetupPayload & { error?: { message?: string } };
      if (!resp.ok) {
        setError(data.error?.message || 'Не удалось перевыпустить секрет 2FA.');
        return;
      }
      setSetupData(data);
      setCode('');
      setInfoMsg(
        'Старый секрет 2FA аннулирован. Сохраните новый ключ TOTP и новые одноразовые резервные коды, затем подтвердите вход.'
      );
    } catch {
      setError('Ошибка перевыпуска 2FA.');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#351A19] text-[#F9EFE5] flex items-center justify-center p-5">
      <div className="max-w-lg w-full bg-[#FFF9F2] text-[#34201D] border border-[#C6A16B]/50 p-7 sm:p-9 rounded-sm space-y-6">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-1.5 text-xs text-[#78645A] hover:text-[#541426] cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Вернуться назад</span>
        </button>

        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.18em] text-[#A98A60]">
            <ShieldCheck className="w-4 h-4 text-[#541426]" />
            <span>Обязательная защита администратора · 2FA TOTP</span>
          </div>
          <h1 className="font-editorial text-3xl text-[#34201D]">
            Двухфакторная проверка доступа
          </h1>
          <p className="text-sm text-[#78645A] leading-relaxed">
            Учётная запись <span className="font-medium text-[#34201D]">{firebaseUser?.email}</span>{' '}
            обладает административными правами. Подтвердите вход 6-значным кодом из приложения
            аутентификатора (Google Authenticator / Яндекс Ключ) или одним из резервных кодов.
          </p>
        </div>

        {loading ? (
          <div className="h-32 bg-[#EAD9C9]/45 rounded-sm animate-pulse" />
        ) : (
          <>
            {setupData && (!setupData.alreadyEnrolled || setupData.resetCompleted) && setupData.secret && (
              <div className="space-y-4 bg-[#FCF6EF] border border-[#49302A]/14 p-5 rounded-sm">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-[#34201D]">
                    {setupData.resetCompleted
                      ? 'Новый ключ TOTP после перевыпуска 2FA'
                      : 'Первичная настройка TOTP (RFC 6238)'}
                  </p>
                  <p className="text-xs text-[#78645A]">
                    Добавьте ключ вручную в приложение аутентификатора:
                  </p>
                  <code className="block mt-2 px-3 py-2 bg-[#FFF9F2] border border-[#C6A16B]/45 text-xs font-mono tracking-wider text-[#541426] break-all select-all">
                    {setupData.secret}
                  </code>
                </div>

                {setupData.recoveryCodes.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-[#49302A]/10">
                    <p className="text-xs font-semibold text-[#34201D]">
                      Одноразовые резервные коды (сохраните в надёжном месте):
                    </p>
                    <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px] text-[#49302A]">
                      {setupData.recoveryCodes.map((rc) => (
                        <span
                          key={rc}
                          className="px-2 py-1 bg-[#FFF9F2] border border-[#49302A]/12 text-center select-all"
                        >
                          {rc}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {import.meta.env.MODE !== 'production' &&
              firebaseUser?.email === 'admin@zefirelle.local' && (
                <div className="p-3.5 bg-[#F7EDE3] border border-[#C6A16B]/45 rounded-sm text-xs space-y-1">
                  <p className="font-semibold text-[#541426]">
                    [Dev / Test Mode] Тестовый администратор (admin@zefirelle.local)
                  </p>
                  <p className="text-[#49302A]">
                    Резервные одноразовые коды для входа:{' '}
                    <code className="font-mono font-semibold select-all">ADMIN-REC1</code>,{' '}
                    <code className="font-mono font-semibold select-all">ADMIN-REC2</code>,{' '}
                    <code className="font-mono font-semibold select-all">ADMIN-REC3</code>
                  </p>
                </div>
              )}

            <form onSubmit={handleVerify} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="totp-code" className="block text-xs text-[#78645A]">
                  6-значный код TOTP или одноразовый резервный код
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#A18B7C] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="totp-code"
                    type="text"
                    required
                    autoComplete="one-time-code"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="000000 или XXXX-XXXX"
                    className="w-full pl-10 pr-4 py-3 text-sm font-mono tracking-widest bg-[#FCF6EF] border border-[#49302A]/25 rounded-sm text-[#34201D]"
                  />
                </div>
              </div>

              {error && (
                <p className="text-xs text-[#8E2534] bg-[#8E2534]/8 border border-[#8E2534]/20 p-3 rounded-sm">
                  {error}
                </p>
              )}

              {infoMsg && (
                <p className="text-xs text-[#476A4F] bg-[#476A4F]/10 border border-[#476A4F]/25 p-3 rounded-sm">
                  {infoMsg}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 bg-[#541426] hover:bg-[#76263B] text-[#F9EFE5] text-sm font-medium rounded-sm transition-colors disabled:opacity-50 cursor-pointer"
              >
                {submitting ? 'Проверка...' : 'Подтвердить и открыть панель управления'}
              </button>

              <div className="pt-2 border-t border-[#49302A]/12 flex items-center justify-between">
                <span className="text-[11px] text-[#78645A]">
                  Нужно сменить устройство аутентификатора?
                </span>
                <button
                  type="button"
                  disabled={resetting}
                  onClick={() => void handleResetAndReEnroll()}
                  className="inline-flex items-center gap-1.5 text-xs text-[#541426] hover:underline cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Сбросить и перевыпустить 2FA</span>
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

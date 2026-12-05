# ZEFIRELLE — Этап 1. Полная система авторизации и безопасности

Документация по архитектуре аутентификации, управлению серверными сессиями, разграничению прав доступа (RBAC), защите от IDOR и двухфакторной защите администратора (2FA TOTP).

---

## 1. Реализованные способы регистрации и входа

1. **По номеру телефона (`/api/v1/auth/phone/*`)**
   - Нормализация номера в международный формат **E.164** (`+79990000001`).
   - Отправка одноразового 6-значного SMS-кода (`POST /api/v1/auth/phone/send-code`):
     - Срок действия кода: **5 минут**.
     - Лимит попыток ввода: **5 попыток** (при превышении код аннулируется и включается блокировка).
     - Ограничение частоты повторной отправки (cooldown 60 секунд).
     - Одноразовое использование: после успешной проверки код немедленно помечается использованным (`usedAt`) и не может быть применён повторно.
   - Создание пароля с хешированием **Argon2id** (RFC 9106 PHC: `$argon2id$v=19$m=19456,t=2,p=1$...`) и вход по связке телефон + пароль.

2. **По электронной почте (`/api/v1/auth/email/*` и `/api/v1/auth/password/*`)**
   - Регистрация с проверкой формата email и хешированием пароля через **Argon2id**.
   - Выпуск криптостойкого одноразового токена подтверждения почты (хранится только SHA-256 хеш токена, срок жизни — 30 минут).
   - Повторная отправка письма подтверждения (`POST /api/v1/auth/email/resend`).
   - Восстановление пароля (`POST /api/v1/auth/password/forgot` и `POST /api/v1/auth/password/reset`):
     - Одноразовый токен со сроком жизни **15 минут**.
     - При успешной смене пароля **автоматически аннулируются все активные сессии** пользователя на всех устройствах.

3. **Вход через Google OAuth 2.0 / OpenID Connect (`/api/v1/auth/oauth/google/*`)**
   - Серверная генерация и хранение параметров `state`, `nonce` и **PKCE (`S256`)**.
   - Обмен authorization code на сервере и проверка `id_token` (`iss`, `aud`, `nonce`, `exp`, `email_verified === true`).

4. **Вход через Яндекс ID (`/api/v1/auth/oauth/yandex/*`)**
   - Официальный OAuth 2.0 поток Яндекс ID (`https://oauth.yandex.ru/authorize`, `https://oauth.yandex.ru/token`, `https://login.yandex.ru/info`) с проверкой `state`, **PKCE (`S256`)**, идентификатора пользователя и подтверждённого email.

---

## 2. Связывание способов входа и защита от захвата аккаунта (Anti-Takeover)

- Таблица и сервис `user_identities` позволяют привязать к одному аккаунту **телефон, email, Google и Яндекс ID**.
- **Защита от Account Takeover**: автоматическое объединение аккаунтов только по совпадению неподтверждённого email или при первичном входе через внешний OAuth-провайдер **строго запрещено** (`409 ACCOUNT_LINK_VERIFICATION_REQUIRED`).
- Для привязки нового способа входа пользователь должен быть авторизован в текущем аккаунте и подтвердить владение новым способом (`/api/v1/auth/link/phone/*`, `/api/v1/auth/link/email/*`, `/api/v1/auth/link/oauth/:provider/url`).

---

## 3. Серверные сессии, роли (Deny-by-Default) и защита от IDOR

- **Сессии**:
  - Выпускаются сервером и передаются в защищённом cookie `zefirelle_sid` (`HttpOnly; Secure; SameSite=None; Partitioned`) + поддерживаются в оперативной памяти React (`Authorization: Bearer`) с обязательной проверкой `X-CSRF-Token` для cookie-мутаций.
  - Токены сессий и 2FA **никогда не сохраняются в `localStorage` или `sessionStorage`**.
  - Поддерживается ротация идентификатора сессии (`POST /api/v1/auth/sessions/rotate`), просмотр активных устройств и истории входов (`GET /api/v1/auth/sessions`), завершение отдельного устройства (`DELETE /api/v1/auth/sessions/:sessionId`) и выход со всех устройств (`POST /api/v1/auth/sessions/revoke-all`).
- **Запрет авторизации через URL**:
  - Любой запрос к `/api/*`, содержащий `?token=`, `?sid=`, `?session=` или `?adminToken=` в URL, немедленно отклоняется с кодом `401 URL_AUTH_FORBIDDEN`. Передача ссылки на админ-панель другому человеку никогда не даёт доступа.
- **Защита от Mass Assignment и IDOR**:
  - Публичная регистрация всегда назначает роль `student`. Попытка передать `role`, `isAdmin`, `permissions` при регистрации или обновлении профиля отклоняется с `403 MASS_ASSIGNMENT_FORBIDDEN`.
  - Доступ к профилю (`/api/v1/users/:userId/profile`), заказам (`/api/v1/orders/:userId`), урокам (`/api/v1/courses/:courseId/lessons/:lessonId`), видеотокенам (`/api/video/playback-token`) и приватным файлам S3 (`/api/media/presign-download`) проверяет принадлежность ресурса и серверный статус оплаты курса.

---

## 4. Двухфакторная защита администратора (2FA TOTP)

- Для роли `admin` / `superadmin` обязательна проверка **TOTP (RFC 6238)** перед доступом к админ-панели и административным API.
- Реализована защита от повторного использования одного и того же TOTP-кода в пределах 30-секундного окна (`TOTP_REPLAY_BLOCKED`), блокировка после 5 неверных попыток, одноразовые резервные коды (`XXXX-XXXX`) и безопасный перевыпуск секрета (`POST /api/admin/2fa/reset`).

---

## 5. Тестовые аккаунты для разработки и тестирования (Dev / Test Mode)

> **Важно:** Сид-скрипт `scripts/seed-test-accounts.ts` (`npm run seed:test-accounts`) и тестовые аккаунты работают **только** при `NODE_ENV !== 'production'`. В production их создание блокируется на уровне кода.

| Роль | Email | Телефон | Пароль | Дополнительно |
| :--- | :--- | :--- | :--- | :--- |
| **Ученик (Student)** | `student@zefirelle.local` | `+79990000001` | `Student_Test_2026!` | Предзаполненный профиль, доступ к вводному курсу и прогресс урока |
| **Администратор (Admin)** | `admin@zefirelle.local` | `+79990000002` | `Admin_Test_2026!` | TOTP Secret: `JBSWY3DPEHPK3PXPZEFIRELLE2026ADM`, резервные коды: `ADMIN-REC1` .. `ADMIN-REC4` |

---

## 6. Что необходимо подключить вручную для Production-окружения

В файле `.env.example` описаны переменные окружения для подключения реальных внешних провайдеров в production:

1. **Google OAuth 2.0 (`GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`)**
   - В Google Cloud Console (Credentials -> OAuth 2.0 Client IDs) добавьте Authorized redirect URIs:
     - `https://ais-dev-qhj64ojsksvib7bhjybqnz-714114527255.europe-west3.run.app/api/v1/auth/oauth/google/callback`
     - `https://ais-pre-qhj64ojsksvib7bhjybqnz-714114527255.europe-west3.run.app/api/v1/auth/oauth/google/callback`
2. **Яндекс ID OAuth (`YANDEX_OAUTH_CLIENT_ID`, `YANDEX_OAUTH_CLIENT_SECRET`)**
   - В кабинете Яндекс OAuth (`https://oauth.yandex.ru/`) укажите Callback URL:
     - `https://ais-dev-qhj64ojsksvib7bhjybqnz-714114527255.europe-west3.run.app/api/v1/auth/oauth/yandex/callback`
     - `https://ais-pre-qhj64ojsksvib7bhjybqnz-714114527255.europe-west3.run.app/api/v1/auth/oauth/yandex/callback`
3. **SMS-провайдер (`SMS_PROVIDER_API_KEY`, `SMS_PROVIDER_SENDER`)** и **SMTP-сервер (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_FROM`)** для доставки реальных SMS-кодов и писем в production.

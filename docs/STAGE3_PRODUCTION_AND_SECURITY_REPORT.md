# ZEFIRELLE — ЭТАП 3: ОТЧЁТ О РЕАЛИЗАЦИИ ВИДЕОХРАНИЛИЩА, ИНТЕГРАЦИЙ, ФИНАЛЬНОЙ БЕЗОПАСНОСТИ И 12 СЦЕНАРИЕВ ТЕСТИРОВАНИЯ

## 1. ЧТО РЕАЛИЗОВАНО В РАМКАХ ЭТАПА 3

1. **Полноценный Local Video Provider (`server/video.ts`) и локальное хранилище вне Git (`storage/videos/`, `storage/media/`)**:
   - Реализован выбор и загрузка видеофайлов с компьютера администратора с живым прогресс-баром (`XMLHttpRequest upload.onprogress`), предпросмотром в видеоплеере, подключением и заменой видео в уроке, поиском по каталогу видео, удалением (с защитой от удаления видео, подключённого к урокам) и детальным паспортом файла (`videoId`, реальный формат по magic bytes, MIME-тип, размер, SHA-256 контрольная сумма, внутренний ключ хранения `storage/videos/...`, список привязанных уроков).
   - Директории `storage/`, `storage/videos/`, `storage/media/`, `data/*.json` и `backups/` строго исключены из Git через `.gitignore`.
   - Крупные бинарные видеофайлы не хранятся в PostgreSQL — в базе/реестре хранятся только метаданные, SHA-256 хэш и ссылка на внутренний объект хранения (`storageKey`).

2. **Архитектура будущего видеохостинга (`VideoStorageProvider` Interface в `server/video.ts`)**:
   - Единый контракт `VideoStorageProvider`:
     - `uploadVideo(...)`
     - `createUploadSession(...)`
     - `replaceVideo(...)`
     - `deleteVideo(...)`
     - `getVideoMetadata(videoId)`
     - `listVideos(filter)`
     - `getPlaybackSource(...)`
     - `getProcessingStatus(videoId)`
     - `checkVideoAvailability(videoId)`
   - Реализованы два провайдера:
     - `LocalVideoProvider` (активен сейчас по умолчанию, `VIDEO_STORAGE_PROVIDER=local`).
     - `CloudVideoProvider` (Kinescope / Signed HLS + DRM адаптер, активируется переключением `VIDEO_STORAGE_PROVIDER=cloud` и заданием `KINESCOPE_API_TOKEN`, `KINESCOPE_PROJECT_ID`, `KINESCOPE_SIGNING_SECRET` без переписывания курсов, уроков и интерактивного видеоредактора).

3. **Криптографическая и бинарная защита загрузки файлов (`detectBinaryMagicSignature` + `validateUploadedFileBinary` в `server/video.ts`)**:
   - Проверка **реальных бинарных сигнатур (magic bytes)** первых байтов файла:
     - MP4 / MOV / AVIF: ISO-BMFF `ftyp` (`isom`, `mp41`, `mp42`, `avc1`, `iso2`, `M4V `, `qt  `, `avif`).
     - WebM: Matroska EBML `1A 45 DF A3`.
     - PDF: `%PDF-` (`25 50 44 46 2D`).
     - JPEG: `FF D8 FF`.
     - PNG: `89 50 4E 47 0D 0A 1A 0A`.
     - WebP: `RIFF....WEBP`.
     - ZIP / XLSX: `50 4B 03 04`.
   - Жёсткая блокировка исполняемых файлов и скриптов даже при поддельном расширении (`.mp4`, `.pdf`, `.jpg`) и поддельном `Content-Type`:
     - Windows PE / EXE / DLL (`MZ` `4D 5A`), Linux ELF (`7F 45 4C 46`), macOS Mach-O (`FE ED FA CE`/`CF`), shell-скрипты (`#!`), PHP (`<?php`), HTML/JS/SVG (`<script`, `<!doctype html`, `<html`, `<svg`, `javascript:`, `powershell`, `cmd.exe`).
   - Блокировка Path Traversal (`../`, `..\`, `/`, `\`, null-байты) и каноническая проверка `safeAbsolutePath.startsWith(resolvedTargetDir + path.sep)`.
   - Генерация безопасных внутренних серверных имён (`vid_<timestamp>_<random>.mp4`, `med_<timestamp>_<random>.pdf`).

4. **Защита видео и закрытых материалов от прямого доступа (`GET /api/v1/video/stream/:videoId`, `GET /api/v1/media/private/:fileName`)**:
   - Видеоуроки и закрытые PDF/материалы не раздаются как публичная статика без проверки прав.
   - На каждом запросе к `/api/v1/video/stream/:videoId` (включая HTTP `Range: bytes=...` запросы `206 Partial Content`) сервер проверяет:
     1. Валидную серверную сессию ИЛИ краткоживущий HMAC-SHA256 `playbackToken` (TTL 15 минут).
     2. Активный статус аккаунта ученика в реальном времени (`user.status === 'active'`) — если администратор заблокировал аккаунт, даже ранее выданный `playbackToken` мгновенно получает `403 ACCOUNT_BLOCKED`.
     3. Активный доступ ученика к курсу (`hasStudentCourseAccess`) и выполнение последовательного прохождения уроков (`getProtectedLessonForStudent`) — если администратор отозвал доступ или оформлен возврат, видеопоток мгновенно блокируется (`403 LESSON_ACCESS_DENIED`).

5. **Архитектура Email и SMS (`server/communications.ts`)**:
   - Интерфейс `EmailProvider`:
     - `MockEmailProvider` (для локальной разработки и автотестов; автоматически отключается при `NODE_ENV=production`).
     - `SmtpEmailProvider` (готовый production-адаптер для SMTP / Postmark / SendGrid / Yandex 360 через `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`).
     - Поддерживаются шаблоны: подтверждение регистрации, восстановление пароля, подтверждение покупки, уведомление об обновлении курса, системные уведомления.
   - Интерфейс `SmsProvider`:
     - `MockSmsProvider` (для локальной разработки; автоматически отключается при `NODE_ENV=production`).
     - `HttpGatewaySmsProvider` (готовый адаптер для SMS.ru / Aero / Twilio через `SMS_API_KEY`, `SMS_PROVIDER_URL`, `SMS_SENDER_ID`).
     - Поддерживаются сценарии: подтверждение телефона, одноразовые OTP-коды, проверка номера, восстановление доступа.

6. **Интеграция и защита OAuth Google и Yandex (`server/authEngine.ts`, `server.ts`)**:
   - Одноразовый криптографический `state` с TTL 10 минут, `nonce`, строгая проверка `redirect_uri`, проверка подтверждённого email провайдера и защита от автоматического слияния аккаунтов без подтверждения владения.
   - Корректная обработка отказа пользователя в окне провайдера (`error=access_denied` -> `400 OAUTH_ACCESS_DENIED`), истёкшего `state`, поддельного `state` и повторного использования callback.

7. **Архитектура платежей: `TestPaymentProvider` + `YooKassaAdapter` + `TBankAdapter` (`server/payments.ts`)**:
   - Реализован `TestPaymentProvider` (`test_sandbox`, строго отключён при `NODE_ENV=production`) для полного цикла тестирования без реальных списаний:
     - Создание заказа (`pending`).
     - Проверка, что фронтенд-редирект `/payment/success` (`GET /api/payments/verify-return/:orderId`) **никогда** не открывает доступ к курсу.
     - Генерация и проверка HMAC-SHA256 подписанных тестовых webhook-событий (`POST /api/payments/test-sandbox/trigger`): `succeeded`, `failed`, `canceled`, `refunded`.
     - Строгая идемпотентность: повторный webhook с тем же `eventId` возвращает `duplicate: true` и не дублирует доступ или уведомления.

8. **12 микросервисов, Outbox, Retry, DLQ и внутренняя сервисная авторизация (`server/microservices.ts`)**:
   - Все 12 сервисов изолированы без прямых SQL-запросов в чужие таблицы (`crossServiceSqlJoinsAllowed: false`).
   - Межсервисная аутентификация через HMAC-SHA256 токен `X-Internal-Service-Token` (`issueInternalServiceToken`, `verifyInternalServiceToken`).
   - Защищённый внутренний эндпоинт `GET /api/internal/microservices/dlq` для инспекции Dead Letter Queue.

9. **Система резервного копирования и восстановления (`server/backupEngine.ts`)**:
   - Создание резервных копий (`POST /api/admin/backups/create`) с расчётом канонической контрольной суммы SHA-256 (`sha256Checksum`) и гарантией отсутствия секретов (`containsSecrets: false`).
   - Проверка целостности резервной копии (`POST /api/admin/backups/:backupId/verify`) с обнаружением любых повреждений или модификаций файла.
   - Атомарное восстановление состояния курсов, модулей, уроков, тайм-кодов, медиатеки и реестра локальных видео (`POST /api/admin/backups/:backupId/restore`) с записью в журнал аудита.

---

## 2. РЕЗУЛЬТАТЫ 12 ОБЯЗАТЕЛЬНЫХ СЦЕНАРИЕВ БЕЗОПАСНОСТИ И ТЕСТИРОВАНИЯ (`npm test`)

Все 28 автоматизированных E2E-тестов в `/tests/platform.test.ts` (включая все 12 обязательных сценариев) выполнены успешно (`pass 28, fail 0`):

| № | Обязательный сценарий | Ожидаемый результат | Фактический результат (Тест в `tests/platform.test.ts`) |
|---|---|---|---|
| **1** | **Копирование ссылки администратора**: открытие URL админ-панели или передача `?token=...` в URL на другом устройстве | Доступ к админ-панели не предоставляется (`401`/`403`) | **ПРОЙДЕН** (Тест 12: `URL_AUTH_FORBIDDEN`, `FORBIDDEN_ADMIN_ONLY`) |
| **2** | **Подмена ID пользователя (IDOR)**: ученик A меняет ID в URL профиля на ID ученика B (`/api/v1/users/:userB/profile`) | Чужой профиль не открывается (`403 FORBIDDEN_IDOR`) | **ПРОЙДЕН** (Тест 11a/11b) |
| **3** | **Прямой запрос к административному API**: ученик вызывает `/api/admin/*` | Сервер возвращает `403 FORBIDDEN_ADMIN_ONLY` | **ПРОЙДЕН** (Тест 12b) |
| **4** | **Подмена ID заказа (IDOR)**: ученик пытается открыть или проверить заказ другого ученика | Чужой заказ не открывается (`403 FORBIDDEN_ORDER_ACCESS`) | **ПРОЙДЕН** (Тест 11c/11d) |
| **5** | **Попытка открыть неоплаченный урок**: ученик без покупки запрашивает закрытый урок или подделывает `isFreePreview: true` | Доступ запрещён (`403 LESSON_ACCESS_DENIED`) | **ПРОЙДЕН** (Тест 9a/9b/9c) |
| **6** | **Прямая ссылка на защищённое видео**: попытка открыть `/api/v1/video/stream/:videoId` без авторизации, без покупки курса или после отзыва доступа | Видео не открывается (`401`/`403`), даже с ранее выданным `playbackToken` после отзыва доступа | **ПРОЙДЕН** (Тест 23) |
| **7** | **Попытка изменить роль через запрос (Mass Assignment)**: отправка `role: "admin"` при регистрации или `PATCH` профиля | Роль не меняется, возвращается `403 MASS_ASSIGNMENT_FORBIDDEN` | **ПРОЙДЕН** (Тест 1a и Тест 11e) |
| **8** | **Повторный webhook оплаты**: один и тот же webhook отправляется несколько раз | Заказ не дублируется (`duplicate: true`), доступ выдаётся один раз | **ПРОЙДЕН** (Тест 10 и Тест 26e) |
| **9** | **Выход из аккаунта**: после `POST /api/v1/auth/logout` старый токен сессии используется повторно | Старый токен недействителен (`401 SESSION_NOT_FOUND` / `SESSION_REVOKED`) | **ПРОЙДЕН** (Тест 14b) |
| **10** | **Блокировка пользователя администратором**: администратор блокирует ученика (`status: 'blocked'`) | Активная сессия и доступ к защищённому видеопотоку немедленно прекращаются (`403 ACCOUNT_BLOCKED`) | **ПРОЙДЕН** (Тест 24) |
| **11** | **Загрузка опасного файла**: загрузка Windows EXE (`MZ`) под видом `.mp4`, Linux ELF под видом `.pdf`, PHP/JS-скрипта под видом `.jpg` и Path Traversal `../../etc/passwd.mp4` | Файлы отклоняются по проверке magic bytes и пути (`415 MALICIOUS_BINARY_SIGNATURE`, `400 PATH_TRAVERSAL_BLOCKED`) | **ПРОЙДЕН** (Тест 25) |
| **12** | **Перезапуск системы и восстановление из резервной копии**: перезагрузка состояния с диска (`reloadCmsStateFromDisk`, `reloadVideoIndexFromDisk`) и восстановление из SHA-256 бэкапа | Курсы, уроки, профили, загруженные видеофайлы и прогресс полностью сохраняются | **ПРОЙДЕН** (Тест 21 и Тест 28) |

---

## 3. РАЗДЕЛЕНИЕ НА ЛОКАЛЬНО ПРОВЕРЕННОЕ И ТРЕБУЮЩЕЕ ВНЕШНИХ КЛЮЧЕЙ В PRODUCTION

### Проверено и полностью работает локально:
- Полный цикл `LocalVideoProvider` (загрузка MP4/WebM/MOV с компьютера, проверка magic bytes, сохранение в `storage/videos/`, поиск, предпросмотр, привязка/замена в уроке, HTTP Range-стриминг `206 Partial Content`, защита от прямых ссылок и мгновенный отзыв доступа).
- Загрузка бинарных файлов в общую медиатеку (`storage/media/`) с проверкой magic bytes (PDF, JPEG, PNG, WebP, AVIF, ZIP/XLSX) и блокировкой замаскированных `.exe`/`.elf`/`.php`/`.sh` и Path Traversal.
- Полный цикл `TestPaymentProvider` (`test_sandbox`) с подписанными HMAC-SHA256 webhook-событиями (`succeeded`, `failed`, `canceled`, `refunded`), идемпотентностью и RabbitMQ Outbox Saga.
- `MockEmailProvider` и `MockSmsProvider` с журналом отправленных писем и SMS-кодов.
- Создание, SHA-256 верификация и восстановление резервных копий платформы (`backups/`).

### Требует внешних ключей при выводе в Production (архитектурные адаптеры уже реализованы):
- **Облачный видеохостинг (`CloudVideoProvider` / Kinescope)**: требует `VIDEO_STORAGE_PROVIDER=cloud`, `KINESCOPE_API_TOKEN`, `KINESCOPE_PROJECT_ID`, `KINESCOPE_SIGNING_SECRET`.
- **Боевые платежи YooKassa / Т-Банк**: требуют `YOOKASSA_SHOP_ID`, `YOOKASSA_SECRET_KEY`, `YOOKASSA_WEBHOOK_SECRET` или `TBANK_TERMINAL_KEY`, `TBANK_PASSWORD`, `TBANK_WEBHOOK_SECRET`.
- **Боевой SMTP и SMS-шлюз**: требуют `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` и `SMS_API_KEY`, `SMS_PROVIDER_URL`.
- **Внешний OAuth Google и Yandex**: требуют зарегистрированных в Google Cloud Console / Yandex OAuth `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `YANDEX_CLIENT_ID`, `YANDEX_CLIENT_SECRET`.

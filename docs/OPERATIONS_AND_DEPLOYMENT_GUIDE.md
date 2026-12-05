# ZEFIRELLE — РУКОВОДСТВО ПО ЭКСПЛУАТАЦИИ, ИНТЕГРАЦИЯМ И БЕЗОПАСНОСТИ (OPERATIONS & DEPLOYMENT GUIDE)

Данная документация описывает запуск проекта, работу с локальным и облачным видеохранилищем, подключение внешних провайдеров (Email, SMS, OAuth, платежи), резервное копирование и чек-лист перевода платформы ZEFIRELLE в production.

---

## 1. КАК ЗАПУСТИТЬ ПРОЕКТ И АВТОТЕСТЫ

### Локальный запуск (Development):
```bash
npm install
npm run dev
```
Сервер запускается на порту `3000` (`http://localhost:3000`).

### Запуск полного набора автоматизированных E2E-тестов (28 тестов + 12 сценариев безопасности):
```bash
npm test
```

### Сборка и запуск Production-версии:
```bash
npm run build
NODE_ENV=production npm start
```

---

## 2. КАК РАБОТАЕТ LOCAL VIDEO PROVIDER И ХРАНИЛИЩЕ ФАЙЛОВ

1. **Где хранятся файлы**:
   - Видеофайлы уроков сохраняются в локальную директорию `storage/videos/` (настраивается через `LOCAL_VIDEO_STORAGE_DIR`).
   - Закрытые файлы медиатеки (PDF-техкарты, таблицы, обложки) сохраняются в `storage/media/` (настраивается через `LOCAL_MEDIA_STORAGE_DIR`).
   - Метаданные видеореестра хранятся в `data/local_video_index.json`.
   - Все эти директории добавлены в `.gitignore`, поэтому тяжёлые видеофайлы и пользовательские данные никогда не попадают в репозиторий GitHub и не раздувают БД PostgreSQL.

2. **Как загрузить и подключить видео к уроку в админ-панели**:
   - Войдите в админ-панель (с подтверждением TOTP 2FA) и откройте раздел **«4. Видеоредактор»**.
   - В блоке **«Local Video Provider — Загрузка и управление видеофайлами (storage/videos/)»**:
     - Укажите название видео (необязательно), выберите, нужно ли сразу привязать видео к текущему выбранному уроку, и нажмите **«Выбрать видео на компьютере»** (`.mp4`, `.webm`, `.mov`).
     - Во время загрузки отображается живой индикатор прогресса в процентах.
     - Сервер проверяет реальные **magic bytes** файла (сигнатуру `ftyp` или EBML `1A 45 DF A3`), вычисляет SHA-256 хэш и сохраняет файл под безопасным внутренним именем.
     - В таблице локального видеохранилища доступны кнопки:
       - **«Предпросмотр»** — загружает видео в плеер редактора через защищённый потоковый маршрут `/api/v1/video/stream/:videoId` с поддержкой перемотки (`HTTP Range`).
       - **«Подключить к уроку»** — привязывает или заменяет видео в текущем уроке без потери существующих тайм-кодов и глав.
       - **«Паспорт файла»** — открывает детальную карточку объекта (`videoId`, реальный формат, MIME-тип, размер, SHA-256, `storageKey`, список привязанных уроков).
       - **«Удалить»** — удаляет видеофайл с диска (если видео привязано к уроку, сервер блокирует случайное удаление кодом `409 VIDEO_ATTACHED_TO_LESSONS`).

---

## 3. КАК ПОДКЛЮЧИТЬ БУДУЩИЙ ОБЛАЧНЫЙ ВИДЕОХОСТИНГ (`CloudVideoProvider`)

Когда платформа будет готова к переходу на облачный видеохостинг (Kinescope / Signed HLS CDN):
1. В файле `.env` переключите провайдер:
   ```env
   VIDEO_STORAGE_PROVIDER=cloud
   KINESCOPE_API_TOKEN=ваш_токен_kinescope
   KINESCOPE_PROJECT_ID=ваш_project_id
   KINESCOPE_SIGNING_SECRET=секрет_подписи_hls_токенов
   ```
2. Перезапустите сервер.
3. Поскольку вся логика курсов, уроков и интерактивного видеоредактора работает через единый интерфейс `VideoStorageProvider` (`getActiveVideoStorageProvider()` в `server/video.ts`), переписывать курсы, уроки или тайм-коды не потребуется.

---

## 4. КАК ПОДКЛЮЧИТЬ EMAIL (SMTP) И SMS-ШЛЮЗ

В локальном режиме (`NODE_ENV !== 'production'`) по умолчанию работают `MockEmailProvider` и `MockSmsProvider`. Для переключения на реальную отправку в `.env` укажите:

### Email (SMTP / Postmark / SendGrid / Yandex 360):
```env
SMTP_HOST=smtp.yandex.ru
SMTP_PORT=465
SMTP_USER=noreply@zefirelle.ru
SMTP_PASS=ваш_пароль_приложения_smtp
SMTP_FROM="ZEFIRELLE Academy <noreply@zefirelle.ru>"
```
Как только `SMTP_HOST`, `SMTP_USER` и `SMTP_PASS` заданы, `getActiveEmailProvider()` автоматически переключается на `SmtpEmailProvider`.

### SMS-шлюз (SMS.ru / Aero / Twilio):
```env
SMS_PROVIDER_URL=https://sms.ru/sms/send
SMS_API_KEY=ваш_ключ_sms_шлюза
SMS_SENDER_ID=ZEFIRELLE
```
Как только `SMS_PROVIDER_URL` и `SMS_API_KEY` заданы, `getActiveSmsProvider()` автоматически переключается на `HttpGatewaySmsProvider`.

---

## 5. КАК ПОДКЛЮЧИТЬ GOOGLE OAUTH И YANDEX OAUTH

1. Создайте OAuth-приложения в Google Cloud Console и Яндекс OAuth.
2. Зарегистрируйте разрешённые Callback URL:
   - `https://ваш-домен.ru/api/v1/auth/oauth/google/callback`
   - `https://ваш-домен.ru/api/v1/auth/oauth/yandex/callback`
3. Пропишите ключи в `.env` (только на backend, никогда не передавайте `CLIENT_SECRET` во frontend):
   ```env
   GOOGLE_CLIENT_ID=...
   GOOGLE_CLIENT_SECRET=...
   GOOGLE_REDIRECT_URI=https://ваш-домен.ru/api/v1/auth/oauth/google/callback

   YANDEX_CLIENT_ID=...
   YANDEX_CLIENT_SECRET=...
   YANDEX_REDIRECT_URI=https://ваш-домен.ru/api/v1/auth/oauth/yandex/callback
   ```

---

## 6. КАК ПОДКЛЮЧИТЬ БОЕВЫЕ ПЛАТЕЖИ (YOOKASSA / Т-БАНК)

В режиме разработки доступен `TestPaymentProvider` (`provider: 'test_sandbox'`), позволяющий тестировать успешную оплату, ошибку, отмену, возврат и дублирующиеся webhook-события через `POST /api/payments/test-sandbox/trigger`. В `NODE_ENV=production` тестовый шлюз автоматически блокируется (`403 TEST_PAYMENT_DISABLED_IN_PROD`).

Для боевого приёма платежей укажите в `.env`:

### ЮKassa (YooKassa):
```env
YOOKASSA_SHOP_ID=ваш_shop_id
YOOKASSA_SECRET_KEY=ваш_secret_key
YOOKASSA_WEBHOOK_SECRET=секрет_проверки_hmac_webhook
```
URL для регистрации webhook в личном кабинете ЮKassa: `https://ваш-домен.ru/api/payments/webhook/yookassa`.

### Т-Банк (T-Bank Acquiring):
```env
TBANK_TERMINAL_KEY=ваш_terminal_key
TBANK_PASSWORD=ваш_пароль_терминала
TBANK_WEBHOOK_SECRET=секрет_проверки_hmac_webhook
```
URL для регистрации webhook в Т-Банк: `https://ваш-домен.ru/api/payments/webhook/tbank`.

---

## 7. РЕЗЕРВНОЕ КОПИРОВАНИЕ И ВОССТАНОВЛЕНИЕ (`backups/`)

Управление резервными копиями доступно в админ-панели (**«14. Настройки» -> «Резервное копирование и восстановление платформы»**) или через защищённые API:
- **Создать резервную копию**: `POST /api/admin/backups/create` (сохраняет состояние курсов, модулей, уроков, тайм-кодов, медиатеки, реестра видео и метаданных пользователей в `backups/bkp_<id>.json` с расчётом SHA-256 контрольной суммы; секреты и ключи `.env` в бэкап никогда не включаются).
- **Проверить целостность (SHA-256)**: `POST /api/admin/backups/:backupId/verify` (пересчитывает SHA-256 полезной нагрузки и сверяет с манифестом).
- **Восстановить состояние**: `POST /api/admin/backups/:backupId/restore` (выполняет предварительную проверку SHA-256, атомарно восстанавливает файлы состояния и перезагружает серверные индексы в памяти).

---

## 8. ЧЕК-ЛИСТ БЕЗОПАСНОСТИ ПЕРЕД ЗАПУСКОМ В PRODUCTION

- [ ] Установить `NODE_ENV=production`.
- [ ] Сгенерировать криптографически стойкие случайные секреты (минимум 32 байта) для `SESSION_SIGNING_SECRET`, `CSRF_SIGNING_SECRET`, `ADMIN_2FA_SIGNING_SECRET`, `INTERNAL_SERVICE_SECRET`.
- [ ] Убедиться, что тестовые аккаунты `student@zefirelle.local` и `admin@zefirelle.local` отключены (автоматически блокируются при `NODE_ENV=production`).
- [ ] Настроить регулярное копирование директорий `storage/videos/`, `storage/media/` и `backups/` на внешний защищённый том или S3-совместимое объектное хранилище с шифрованием.
- [ ] Проверить, что `.env`, `storage/`, `data/*.json` и `backups/` отсутствуют в индексе Git (`git status --ignored`).

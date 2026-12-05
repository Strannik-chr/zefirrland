# ZEFIRELLE — Премиальная образовательная платформа кондитерского искусства и зефирной флористики

**ZEFIRELLE (Zephyr Art)** — производственная образовательная платформа (LMS) и цифровое кондитерское ателье, спроектированное на базе микросервисной архитектуры (**Go 1.23 + PostgreSQL Database-per-Service + RabbitMQ Event-Driven Saga + Redis + S3 + OpenTelemetry**) и фронтенда **React 19 + TypeScript + Tailwind CSS 4**.

---

## 1. Архитектура и ключевые особенности

### Визуальная система (Premium Editorial)
- Сохранена оригинальная бренд-айдентика **ZEFIRELLE**: золотой герб-логотип, фирменный бордово-шоколадный фон Hero, трёхслойная scroll-driven композиция из 60+ WebP-цветов (`FlowerAnimationLayer`), палитра тёплого шоколада (`#351A19`), бордового вина (`#541426`), сливочного крема (`#F7EDE3`) и сусального золота (`#C6A16B`).
- Реализованы все 11 публичных маршрутов:
  - `/` — Главная страница ателье
  - `/courses` — Каталог образовательных программ с фильтрацией по уровню и поиском
  - `/courses/:slug` — Страница курса с учебным планом, открытыми уроками и модулем оплаты
  - `/about-chef` — Страница о шеф-кондитере и стандартах ателье
  - `/reviews` — Верифицированные отзывы учеников (политика нулевых вымышленных отзывов)
  - `/faq` — Частые вопросы об обучении, инвентаре и документах
  - `/contacts` — Контакты ателье и форма обращения к кураторам
  - `/privacy` — Политика обработки персональных данных (152-ФЗ)
  - `/offer` — Публичная оферта и условия возврата (54-ФЗ)
  - `/payment/success` и `/payment/error` — Страницы возврата с платёжного шлюза (проверяют статус заказа строго через серверный API `/api/payments/verify-return/:orderId`, никогда не открывая доступ простым редиректом).

### 12 Микросервисов (Go 1.23) и строгая изоляция БД (Database-per-Service)
В директории `/services` реализованы 12 независимых Go-сервисов, каждый из которых владеет собственной схемой и выделенной ролью PostgreSQL (`infrastructure/postgres/002_microservices_isolation.sql`):

| № | Сервис | Порт | Схема PostgreSQL | Пользователь БД | Назначение |
|---|--------|------|------------------|-----------------|------------|
| 1 | `api-gateway` | `8080` | `stateless_edge` | — | Единая точка входа, проверка JWT, Rate Limiting, заголовки безопасности и трассировка `X-Trace-Id` |
| 2 | `auth-service` | `8081` | `auth_db` | `svc_auth` | Регистрация, вход, выпуск JWT/Refresh-сессий, TOTP 2FA администраторов |
| 3 | `user-service` | `8082` | `user_db` | `svc_user` | Профили учеников, согласия 152-ФЗ |
| 4 | `course-service` | `8083` | `course_db` | `svc_course` | Каталог курсов, модули, структура уроков и верифицированные отзывы |
| 5 | `learning-service` | `8084` | `learning_db` | `svc_learning` | Прогресс прохождения уроков и сохранение позиции видео (`lastPositionSeconds`) |
| 6 | `order-service` | `8085` | `order_db` | `svc_order` | Создание заказов, промокоды, `order_db.outbox_events` |
| 7 | `payment-service` | `8086` | `payment_db` | `svc_payment` | Шлюз ЮKassa / Т-Банк, верификация HMAC-SHA256 webhook, возвраты (`createRefund`), `payment_db.outbox_events` |
| 8 | `enrollment-service` | `8087` | `enrollment_db` | `svc_enrollment` | Идемпотентная выдача и отзыв доступа к курсам (`enrollment_db.inbox_events`) |
| 9 | `video-service` | `8088` | `video_db` | `svc_video` | Выпуск короткоживущих подписанных токенов воспроизведения Kinescope и динамических водяных знаков |
| 10 | `media-service` | `8089` | `media_db` | `svc_media` | Валидация файлов (MIME, расширение, magic bytes, размер) и выпуск Presigned S3 URL |
| 11 | `notification-service` | `8090` | `notification_db` | `svc_notification` | Идемпотентная доставка in-app и email-уведомлений (`notification_db.inbox_events`) |
| 12 | `admin-service` | `8091` | `admin_db` | `svc_admin` | Управление платформой, RBAC, неизменяемый журнал аудита (`audit_logs`) |

> **Запрет межсервисных SQL JOIN:** На уровне PostgreSQL (`002_microservices_isolation.sql`) выполнено `REVOKE ALL ON SCHEMA ... FROM PUBLIC`, поэтому ни один сервис физически не может выполнить `SELECT` или `JOIN` к таблицам другого сервиса. Взаимодействие происходит только через REST API и события RabbitMQ.

---

## 2. Пошаговая инструкция запуска на macOS (Apple Silicon M1/M2/M3/M4)

Все Docker-образы (`Dockerfile.services`, `Dockerfile.web`, `postgres:16.4-alpine`, `redis:7.4-alpine`, `rabbitmq:3.13-management-alpine`, `minio/minio`) поддерживают архитектуру **`linux/arm64` (Apple Silicon)** и **`linux/amd64`**.

### Шаг 1. Установка необходимых инструментов на macOS
1. Установите **Docker Desktop for Mac (Apple Silicon)** или **OrbStack**:
   ```bash
   brew install --cask orbstack
   # либо: brew install --cask docker
   ```
2. Для локальной разработки без Docker установите **Node.js 22 LTS** и **Go 1.23+**:
   ```bash
   brew install node@22 go
   ```

### Шаг 2. Настройка переменных окружения
Скопируйте шаблон `.env.example` в `.env`:
```bash
cp .env.example .env
```
По умолчанию в `.env.example` уже заданы безопасные локальные параметры для Docker Compose. В публичном коде отсутствуют захардкоженные пароли, ключи или email администраторов. Для назначения первого суперадминистратора задайте `SUPERADMIN_EMAIL` или `SUPERADMIN_BOOTSTRAP_PASSCODE` в `.env`, либо активируйте роль владельца при первом запуске в разделе «Профиль и защита» личного кабинета.

### Шаг 3. Полный запуск микросервисного кластера через Docker Compose
Из корня репозитория выполните:
```bash
docker compose up --build -d
```
Эта команда автоматически поднимет:
- **PostgreSQL 16** (порт `5432`) и применит миграции `001_initial_schema.sql` и `002_microservices_isolation.sql`
- **Redis 7.4** (порт `6379`)
- **RabbitMQ 3.13** с топологией очередей и DLQ `infrastructure/rabbitmq/definitions.json` (AMQP порт `5672`, UI управления `http://localhost:15672`)
- **MinIO S3** (API порт `9000`, консоль `http://localhost:9001`)
- **Все 12 Go-микросервисов** (`api-gateway` на `http://localhost:8080`, `auth-service`..`admin-service` на портах `8081`–`8091`)
- **Web-приложение ZEFIRELLE** на `http://localhost:3000`

Проверка состояния кластера:
```bash
docker compose ps
curl http://localhost:3000/api/health
curl http://localhost:3000/api/v1/cluster/status
```

### Шаг 4. Локальный запуск в режиме разработки (Hot Reload)
```bash
npm install
npm run dev
```
Откройте в браузере: `http://localhost:3000`.

### Шаг 5. Запуск автоматических тестов, проверки типов и сборки
```bash
# 1. Запуск E2E и интеграционных тестов (13 тестовых сьютов / 14 сценариев безопасности и Saga)
npm test

# 2. Проверка типов TypeScript
npm run lint

# 3. Продакшен-сборка фронтенда
npm run build
```

---

## 3. Резервное копирование и восстановление (Backup & Restore)

### Создание резервной копии всех изолированных схем PostgreSQL
```bash
docker exec -t zefirelle-postgres pg_dump -U zefirelle_admin -d zefirelle_platform -F c -f /tmp/zefirelle_backup.dump
docker cp zefirelle-postgres:/tmp/zefirelle_backup.dump ./zefirelle_backup_$(date +%Y%m%d).dump
```

### Восстановление базы данных из резервной копии
```bash
docker cp ./zefirelle_backup_YYYYMMDD.dump zefirelle-postgres:/tmp/restore.dump
docker exec -t zefirelle-postgres pg_restore -U zefirelle_admin -d zefirelle_platform --clean --if-exists /tmp/restore.dump
```

---

## 4. Документация проекта
- [`docs/architecture/SYSTEM_ARCHITECTURE.md`](docs/architecture/SYSTEM_ARCHITECTURE.md) — Подробная схема 12 микросервисов, схема владения данными, RabbitMQ Outbox Saga, API-контракты и ADR.
- [`docs/SECURITY_AND_STRIDE.md`](docs/SECURITY_AND_STRIDE.md) — Модель угроз STRIDE, защита платежей, видео, файлов и RBAC.
- [`docs/RF_COMPLIANCE_AND_HOSTING.md`](docs/RF_COMPLIANCE_AND_HOSTING.md) — Соответствие 152-ФЗ, 54-ФЗ и топология хостинга в РФ (Selectel / Yandex Cloud).
- [`DESIGN.md`](DESIGN.md) — Дизайн-система ZEFIRELLE (цветовые токены, типографика, правила анимации).

# ZEFIRELLE — Системная и микросервисная архитектура

## 1. Архитектурное решение по фронтенд-стеку (ADR-001)

### Контекст
Техническое задание допускает использование Next.js (App Router) либо сохранение существующего фронтенд-стека при наличии документированного обоснования стоимости и рисков миграции:
> *«Если существующий frontend использует другие технологии, сначала оцени стоимость и риски миграции. Не переписывай его без необходимости, но конечная архитектура должна соответствовать выбранному стеку либо иметь документированное обоснование отклонения.»*

### Решение
Сохранён и модернизирован стек **React 19 + TypeScript 5.8 + Vite 8 + Tailwind CSS 4** в связке с серверным шлюзом (`server.ts` / Go `api-gateway`), синхронизированной URL-маршрутизацией History API и серверной отдачей SEO-метаданных (`robots.txt`, `sitemap.xml`, JSON-LD `Organization` и `EducationalOrganization`).

### Обоснование
1. **Нулевой риск потери оригинальной анимации и визуальной идентичности:** В проекте уже отлажена сложная трёхслойная scroll-driven система из 60+ WebP-цветов (`FlowerAnimationLayer.tsx` и `useFlowerScroll.ts`) с кастомной физикой `requestAnimationFrame`. Полная перезапись на Next.js App Router создала бы риск регрессии гидратации и потери плавности анимаций.
2. **Совместимость со средой исполнения и контейнеризацией:** Текущая конфигурация собирается за ~2.5 секунды в статический бандл с поддержкой Brotli/Gzip и обслуживается через Nginx / API Gateway.

---

## 2. Схема микросервисной архитектуры и владения данными (Database-per-Service)

Платформа разделена на **12 микросервисов** на **Go 1.23 (Gin)**. Каждый сервис имеет собственную изолированную схему PostgreSQL и собственного пользователя БД (`infrastructure/postgres/002_microservices_isolation.sql`):

```
                    ┌──────────────────────────────────────────┐
                    │         Клиент (Браузер / Mobile)        │
                    └────────────────────┬─────────────────────┘
                                         │ HTTPS (TLS 1.3)
                                         ▼
                    ┌──────────────────────────────────────────┐
                    │       1. API Gateway (:8080 / :3000)     │
                    │  Rate Limit · JWT Check · X-Trace-Id     │
                    └──────┬─────────────┬──────────────┬──────┘
                           │             │              │
       ┌───────────────────┘             │              └───────────────────┐
       ▼                                 ▼                                  ▼
┌──────────────────┐           ┌──────────────────┐               ┌──────────────────┐
│ 2. Auth Service  │           │ 4. Course Service│               │ 6. Order Service │
│ :8081 (auth_db)  │           │ :8083 (course_db)│               │ :8085 (order_db) │
└────────┬─────────┘           └──────────────────┘               └────────┬─────────┘
         │                                                                 │
         ▼                                                                 ▼
┌──────────────────┐           ┌──────────────────┐               ┌──────────────────┐
│ 3. User Service  │           │5.Learning Service│               │7.Payment Service │
│ :8082 (user_db)  │           │:8084(learning_db)│               │:8086 (payment_db)│
└──────────────────┘           └──────────────────┘               └────────┬─────────┘
                                                                           │
                                                   Transactional Outbox    │
                                                                           ▼
                                                        ┌────────────────────────────────────┐
                                                        │   RabbitMQ (zefirelle.events)      │
                                                        │   + Dead Letter Exchange (.dlx)    │
                                                        └──────┬──────────────────────┬──────┘
                                                               │                      │
                                      ┌────────────────────────┘                      └───────────────────────┐
                                      ▼                                                                       ▼
                            ┌───────────────────────┐                                              ┌───────────────────────┐
                            │ 8. Enrollment Service │────── Outbox: enrollment.granted/revoked ───▶│11.Notification Service│
                            │ :8087 (enrollment_db) │                                              │:8090 (notification_db)│
                            └───────────────────────┘                                              └───────────────────────┘
```

Дополнительные специализированные сервисы:
- **9. Video Service (`:8088`, `video_db`)** — проверка доступа в `enrollment-service` и генерация 15-минутных HMAC-токенов воспроизведения Kinescope с динамическим водяным знаком (`email + UID + МСК`).
- **10. Media Service (`:8089`, `media_db`)** — проверка MIME-типа, расширения, сигнатуры `magic bytes`, размера файла (до 10 МБ изображения, до 25 МБ PDF) и выпуск Presigned S3 URL.
- **12. Admin Service (`:8091`, `admin_db`)** — проверка TOTP 2FA администратора, управление настройками и запись в неизменяемый `admin_db.audit_logs`.

---

## 3. Асинхронная Saga покупки курса (Transactional Outbox + Idempotent Consumers)

1. **Создание заказа (`Order Service`):**
   - Ученик инициирует покупку курса (`POST /api/payments/checkout`).
   - `order-service` создаёт заказ в статусе `pending` и в той же транзакции записывает событие `order.created` в `order_db.outbox_events`.
2. **Оплата на стороне провайдера (`Payment Service`):**
   - `payment-service` создаёт платёжную сессию в ЮKassa или Т-Банке и возвращает `checkoutUrl`.
   - При возврате пользователя на `/payment/success?orderId=...` фронтенд вызывает `GET /api/payments/verify-return/:orderId`. **Этот эндпоинт работает строго в режиме чтения и никогда не выдаёт доступ к курсу.**
3. **Подтверждение оплаты через подписанный серверный Webhook:**
   - Платёжный провайдер отправляет `POST /api/payments/webhook/:provider` с заголовком `X-Webhook-Signature`.
   - `payment-service` проверяет HMAC-SHA256 по сырому телу запроса (`rawBody`). При неверной подписи возвращается `401 WEBHOOK_SIGNATURE_INVALID`.
   - При валидной подписи и отсутствии дубликата `eventId` событие `payment.succeeded` сохраняется в `payment_db.outbox_events` и публикуется в RabbitMQ (`zefirelle.events`).
4. **Идемпотентная выдача доступа (`Enrollment Service`):**
   - `enrollment-service` читает сообщение из очереди `enrollment.payment_events.q`, проверяет `eventId` в таблице `enrollment_db.inbox_events` и создаёт запись с детерминированным ключом `${userId}_${courseId}` в статусе `active`.
   - Публикует событие `enrollment.granted` в `zefirelle.events`.
5. **Уведомление ученика (`Notification Service`):**
   - `notification-service` идемпотентно обрабатывает `enrollment.granted` через `notification_db.inbox_events` и отправляет уведомление ученику.
6. **Возврат средств (`Refund Compensation Saga`):**
   - При вызове `POST /api/payments/refund` администратором с подтверждённой 2FA-сессией `payment-service` оформляет возврат у провайдера и публикует `payment.refunded`.
   - `order-service` переводит заказ в статус `refunded`, а `enrollment-service` автоматически переводит доступ в статус `revoked`.

---

## 4. Документация ключевых API-маршрутов

| Метод и путь | Доступ | Описание |
|--------------|--------|----------|
| `GET /api/health` | Public | Статус API Gateway, платёжных и видео-интеграций |
| `GET /api/v1/cluster/status` | Public | Топология 12 микросервисов, статистика RabbitMQ Outbox/DLQ и спаны OpenTelemetry |
| `POST /api/v1/auth/register` | Public | Регистрация пользователя (`scrypt` хеширование + событие `auth.user_registered`) |
| `POST /api/v1/auth/login` | Public | Аутентификация пользователя с защитой от timing-атак |
| `POST /api/v1/auth/logout` | Auth | Завершение сессии и отзыв токена |
| `GET /api/auth/role-status` | Auth | Серверная проверка роли сотрудника без хардкода email в клиентском коде |
| `POST /api/auth/claim-superadmin` | Auth | Первичная инициализация роли владельца по серверному паролю |
| `POST /api/payments/checkout` | Auth | Создание заказа (`pending`) и платёжной сессии ЮKassa / Т-Банк (защита от повторной оплаты `409 ORDER_ALREADY_PAID`) |
| `GET /api/payments/verify-return/:orderId` | Auth (IDOR-safe) | Безопасная read-only проверка статуса заказа для `/payment/success` |
| `POST /api/payments/webhook/:provider` | Webhook HMAC | Приём подписанных уведомлений ЮKassa/Т-Банк и запуск RabbitMQ Outbox Saga |
| `POST /api/payments/refund` | Admin + 2FA | Возврат средств и автоматический отзыв доступа к курсу через Saga |
| `GET /api/v1/orders/:userId` | Auth (IDOR-safe) | Получение заказов и доступов пользователя (строгая защита от IDOR `403`) |
| `POST /api/v1/learning/progress` | Auth | Сохранение завершения урока и секундной позиции видео `lastPositionSeconds` |
| `POST /api/video/playback-token` | Auth + Enrollment | Выпуск 15-минутного токена воспроизведения Kinescope и водяного знака |
| `POST /api/media/presign-upload` | Admin + 2FA | Валидация файла (MIME, расширение, magic bytes, размер) и выпуск Presigned S3 PUT URL |
| `POST /api/media/presign-download` | Auth + Enrollment | Выпуск 10-минутной подписанной ссылки на скачивание защищённых материалов из S3 |

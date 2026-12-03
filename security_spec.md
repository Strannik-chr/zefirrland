# ZEFIRELLE Security Specification (Phase 0 — Payload-First Security TDD)

## 1. Core Data Invariants
1. **PII Isolation**: User profiles (`users/{uid}`) contain email and phone and are strictly readable only by the owning user or authorized staff.
2. **No Self-Privilege Escalation**: A registering student can only create `users/{uid}` with `role == "student"` and `status == "active"`, and can never write to `admins/{uid}` or modify their own `role`/`status`.
3. **Paid Content Isolation**: `lessonContents/{lessonId}` (private video IDs, recipe notes, downloadable files) can only be read by staff, if `isFreePreview == true`, or if an active enrollment exists at `enrollments/{uid}_{courseId}` with `status == "active"`.
4. **Price Tampering Prevention**: Client-created `orders/{orderId}` must start in `status == "pending"`, reference an existing `courses/{courseId}`, and match the server-stored `priceKopecks` (`basePriceKopecks == course.priceKopecks` and `finalAmountKopecks == basePriceKopecks - discountKopecks`).
5. **No Client-Forged Paid Enrollments**: Students cannot create `enrollments/{uid}_{courseId}` for paid courses (`priceKopecks > 0`); enrollments are issued exclusively by verified staff/payment confirmation.
6. **Immutable Audit & Consents**: `auditLogs` and `consents` forbid all updates and deletions once created.
7. **Terminal Order State Locking**: Orders in `refunded` status cannot be modified by non-superadmin actors.
8. **Temporal Integrity & Path Hardening**: Every single-document operation validates `isValidId()` (`^[a-zA-Z0-9_-]+$`, <= 128 chars), every string enforces `.size()`, and `createdAt`/`updatedAt` must equal `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Privilege Escalation on Signup**: Student creates `/users/uidA` with `{ role: "superadmin", status: "active" }`.
2. **Role Mutation on Profile Update**: Student updates `/users/uidA` changing `{ role: "admin" }`.
3. **Cross-User PII Read (IDOR)**: Student A reads `/users/uidB`.
4. **Unpaid Lesson Content Bypass**: Unenrolled student reads `/lessonContents/lesson_paid_1`.
5. **Price Tampering Order**: Student creates `/orders/ord_1` with `basePriceKopecks: 100` for a course costing `1890000` kopecks.
6. **Self-Paid Order Forgery**: Student creates `/orders/ord_2` with `status: "paid"`.
7. **Forged Paid Enrollment**: Student creates `/enrollments/uidA_course1` for a paid course directly.
8. **Shadow Field Injection**: Student updates `/users/uidA` adding ghost field `{ isVip: true }`.
9. **Spoofed Unverified Admin Email**: Attacker with `email: "vahabxhshshbs9555@gmail.com"` and `email_verified: false` attempts to write `/courses/c1`.
10. **Audit Log Tampering**: Admin attempts to delete or update `/auditLogs/log_1`.
11. **Unenrolled Progress Write**: Student A creates `/lessonProgress/uidA_lesson_paid_1` without active enrollment.
12. **Resource Poisoning ID**: Attacker attempts to write `/orders/` with a 1500-char ID or invalid characters `../admin`.

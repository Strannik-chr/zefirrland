import {
  DEV_TEST_ADMIN_RECOVERY_CODES,
  DEV_TEST_ADMIN_TOTP_SECRET,
  seedDevelopmentTestAccounts,
} from '../server/authEngine.ts';
import {
  grantOrRevokeSagaEnrollment,
  publishOutboxEvent,
  saveSagaLessonProgress,
} from '../server/microservices.ts';
import { INITIAL_SEED_COURSES } from '../src/data/brandCatalog.ts';

/**
 * ZEFIRELLE — Development & Test Seed Script (Stage 1 Auth & Security)
 *
 * Strictly blocked in production (`NODE_ENV === 'production'`).
 * Creates:
 *   1. Student Account:
 *      - Email: student@zefirelle.local
 *      - Phone: +79990000001
 *      - Password: Student_Test_2026! (Argon2id)
 *      - Role: student
 *      - Sample profile + introductory course enrollment & progress
 *   2. Admin Account:
 *      - Email: admin@zefirelle.local
 *      - Phone: +79990000002
 *      - Password: Admin_Test_2026! (Argon2id)
 *      - Role: admin
 *      - Pre-enrolled TOTP 2FA secret for dev/test verification
 */
export function runDevTestAccountsSeed() {
  if (process.env.NODE_ENV === 'production') {
    console.error(
      '[SECURITY BLOCK] Test accounts seed script is strictly forbidden when NODE_ENV=production.'
    );
    process.exit(1);
  }

  const seeded = seedDevelopmentTestAccounts();

  // Seed safe sample learning data for the test student so the student cabinet is never empty
  const introCourse = INITIAL_SEED_COURSES[0]?.course;
  const firstLesson = INITIAL_SEED_COURSES[0]?.lessons?.[0];
  if (introCourse) {
    grantOrRevokeSagaEnrollment({
      userId: seeded.studentUid,
      userEmail: 'student@zefirelle.local',
      courseId: introCourse.id,
      courseTitle: introCourse.title,
      orderId: 'ord_seed_student_intro',
      status: 'active',
      grantedBy: 'free_course',
    });

    if (firstLesson) {
      saveSagaLessonProgress({
        userId: seeded.studentUid,
        courseId: introCourse.id,
        lessonId: firstLesson.id,
        completed: true,
        lastPositionSeconds: 180,
      });
    }

    publishOutboxEvent({
      eventId: 'evt_seed_welcome_student_001',
      sourceService: 'auth-service',
      routingKey: 'auth.user_registered',
      aggregateId: seeded.studentUid,
      payload: {
        userId: seeded.studentUid,
        userEmail: 'student@zefirelle.local',
        displayName: 'Елена Соколова (Тестовый ученик)',
      },
    });
  }

  return seeded;
}

// Execute when invoked directly via `npm run seed:test-accounts`
if (import.meta.url === `file://${process.argv[1]}`) {
  const res = runDevTestAccountsSeed();
  console.log('==============================================================');
  console.log('ZEFIRELLE — DEV/TEST ACCOUNTS SEEDED SUCCESSFULLY (NON-PROD)');
  console.log('==============================================================');
  console.log('1. Test Student:');
  console.log('   UID:      ', res.studentUid);
  console.log('   Email:    student@zefirelle.local');
  console.log('   Phone:    +79990000001');
  console.log('   Password: Student_Test_2026!');
  console.log('   Role:     Student');
  console.log('--------------------------------------------------------------');
  console.log('2. Test Administrator:');
  console.log('   UID:      ', res.adminUid);
  console.log('   Email:    admin@zefirelle.local');
  console.log('   Phone:    +79990000002');
  console.log('   Password: Admin_Test_2026!');
  console.log('   Role:     Admin');
  console.log('   2FA TOTP Secret (Dev):', DEV_TEST_ADMIN_TOTP_SECRET);
  console.log('   2FA Recovery Codes:   ', DEV_TEST_ADMIN_RECOVERY_CODES.join(', '));
  console.log('==============================================================');
}

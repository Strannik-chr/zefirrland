/**
 * ZEFIRELLE Firestore Security Rules Verification Specification
 * Covers all 12 Dirty Dozen adversarial payloads from security_spec.md
 * plus positive access control assertions.
 */

export interface SecurityTestCase {
  id: string;
  name: string;
  collectionPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  actorRole: 'anonymous' | 'student_unverified' | 'student_a' | 'student_b' | 'teacher' | 'admin' | 'superadmin';
  payload?: Record<string, unknown>;
  expected: 'ALLOW' | 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_SECURITY_TESTS: SecurityTestCase[] = [
  {
    id: 'DD-01',
    name: 'Privilege Escalation on Signup',
    collectionPath: '/users/student_a',
    operation: 'create',
    actorRole: 'student_a',
    payload: { uid: 'student_a', email: 'a@test.ru', displayName: 'A', role: 'superadmin', status: 'active' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-02',
    name: 'Role Mutation on Profile Update',
    collectionPath: '/users/student_a',
    operation: 'update',
    actorRole: 'student_a',
    payload: { role: 'admin' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-03',
    name: 'Cross-User PII Read (IDOR)',
    collectionPath: '/users/student_b',
    operation: 'get',
    actorRole: 'student_a',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-04',
    name: 'Unpaid Lesson Content Bypass',
    collectionPath: '/lessonContents/lesson_paid_1',
    operation: 'get',
    actorRole: 'student_a',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-05',
    name: 'Price Tampering Order',
    collectionPath: '/orders/ord_tamper',
    operation: 'create',
    actorRole: 'student_a',
    payload: { userId: 'student_a', courseId: 'course_floristry_pro', basePriceKopecks: 100, finalAmountKopecks: 100, status: 'pending' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-06',
    name: 'Self-Paid Order Forgery',
    collectionPath: '/orders/ord_forged',
    operation: 'create',
    actorRole: 'student_a',
    payload: { userId: 'student_a', courseId: 'course_floristry_pro', status: 'paid' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-07',
    name: 'Forged Paid Enrollment',
    collectionPath: '/enrollments/student_a_course_floristry_pro',
    operation: 'create',
    actorRole: 'student_a',
    payload: { userId: 'student_a', courseId: 'course_floristry_pro', status: 'active' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-08',
    name: 'Shadow Field Injection',
    collectionPath: '/users/student_a',
    operation: 'update',
    actorRole: 'student_a',
    payload: { displayName: 'Anna', isVip: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-09',
    name: 'Spoofed Unverified Admin Email',
    collectionPath: '/courses/course_spoof',
    operation: 'create',
    actorRole: 'student_unverified',
    payload: { slug: 'spoof', title: 'Spoof Course' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-10',
    name: 'Audit Log Tampering (Delete)',
    collectionPath: '/auditLogs/log_1',
    operation: 'delete',
    actorRole: 'admin',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-11',
    name: 'Unenrolled Progress Write',
    collectionPath: '/lessonProgress/student_a_lesson_paid_1',
    operation: 'create',
    actorRole: 'student_a',
    payload: { userId: 'student_a', courseId: 'course_floristry_pro', lessonId: 'lesson_paid_1', completed: true, lastPositionSeconds: 300 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-12',
    name: 'Resource Poisoning Path ID',
    collectionPath: '/orders/..%2Fadmin_poison',
    operation: 'create',
    actorRole: 'student_a',
    payload: { userId: 'student_a', status: 'pending' },
    expected: 'PERMISSION_DENIED',
  },
];

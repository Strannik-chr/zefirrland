import React, { useEffect, useMemo, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AdminPanel } from './components/admin/AdminPanel';
import { AdminTwoFactorGate } from './components/admin/AdminTwoFactorGate';
import { FlowerAnimationLayer } from './components/animations/FlowerAnimationLayer';
import { StudentCabinet } from './components/cabinet/StudentCabinet';
import { AtelierSections } from './components/public/AtelierSections';
import { AuthModal } from './components/public/AuthModal';
import { CourseDetailView } from './components/public/CourseDetailView';
import { HeroScrollShowcase } from './components/public/HeroScrollShowcase';
import { LegalDocModal } from './components/public/LegalDocModal';
import { PublicHeader } from './components/public/PublicHeader';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import {
  DEFAULT_SITE_SETTINGS,
  INITIAL_LEGAL_DOCUMENTS,
  INITIAL_SEED_COURSES,
} from './data/brandCatalog';
import {
  fetchLegalDocuments,
  fetchPublicSettings,
  subscribePublishedCourses,
  subscribePublishedReviews,
  subscribeUserEnrollments,
} from './services/firestoreService';
import { Course, Enrollment, LegalDocument, Review, SiteSettings } from './types/platform';

type AppView = 'home' | 'course' | 'cabinet' | 'admin';

function ZefirellePlatformApp() {
  const { firebaseUser, permissions, admin2faToken } = useAuth();

  const [view, setView] = useState<AppView>('home');
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [cabinetCourseId, setCabinetCourseId] = useState<string | null>(null);
  const [cabinetLessonId, setCabinetLessonId] = useState<string | null>(null);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [activeLegalDoc, setActiveLegalDoc] = useState<LegalDocument | null>(null);

  const [firestoreCourses, setFirestoreCourses] = useState<Course[]>([]);
  const [coursesLoaded, setCoursesLoaded] = useState(false);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [settings, setSettings] = useState<SiteSettings>(DEFAULT_SITE_SETTINGS);
  const [legalDocuments, setLegalDocuments] = useState<LegalDocument[]>(
    INITIAL_LEGAL_DOCUMENTS.map((d) => ({ ...d, updatedAt: new Date() }))
  );

  // Public catalog, reviews, settings & legal templates
  useEffect(() => {
    const unsubCourses = subscribePublishedCourses(
      (items) => {
        setFirestoreCourses(items);
        setCoursesLoaded(true);
      },
      () => setCoursesLoaded(true)
    );
    const unsubReviews = subscribePublishedReviews(setReviews);
    void fetchPublicSettings().then(setSettings);
    void fetchLegalDocuments().then(setLegalDocuments);

    return () => {
      unsubCourses();
      unsubReviews();
    };
  }, []);

  // Student enrollments subscription (strictly authenticated)
  useEffect(() => {
    if (!firebaseUser) {
      setEnrollments([]);
      return;
    }
    return subscribeUserEnrollments(firebaseUser.uid, setEnrollments);
  }, [firebaseUser]);

  // Show Firestore catalog when populated, or graceful initial ZEFIRELLE catalog preview before admin runs 1-click seed
  const visibleCourses = useMemo<Course[]>(() => {
    if (firestoreCourses.length > 0) return firestoreCourses;
    if (!coursesLoaded) return INITIAL_SEED_COURSES.map((b) => ({ ...b.course }));
    return INITIAL_SEED_COURSES.map((b) => ({ ...b.course }));
  }, [coursesLoaded, firestoreCourses]);

  const enrolledCourseIds = useMemo(
    () => new Set(enrollments.filter((e) => e.status === 'active').map((e) => e.courseId)),
    [enrollments]
  );

  const selectedCourse = useMemo(
    () => visibleCourses.find((c) => c.id === selectedCourseId) || null,
    [selectedCourseId, visibleCourses]
  );

  const navigateHome = () => {
    setView('home');
    setSelectedCourseId(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openCoursePage = (course: Course) => {
    setSelectedCourseId(course.id);
    setView('course');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openCabinet = (courseId?: string, lessonId?: string) => {
    if (!firebaseUser) {
      setAuthModalOpen(true);
      return;
    }
    setCabinetCourseId(courseId || null);
    setCabinetLessonId(lessonId || null);
    setView('cabinet');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openAdmin = () => {
    if (!firebaseUser) {
      setAuthModalOpen(true);
      return;
    }
    if (!permissions.canAccessAdmin) {
      setView('cabinet');
      return;
    }
    setView('admin');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Protected Admin Panel with mandatory TOTP 2FA gate for admin / superadmin
  if (view === 'admin' && firebaseUser && permissions.canAccessAdmin) {
    if (permissions.requires2FA && !admin2faToken) {
      return (
        <AdminTwoFactorGate
          onVerified={() => setView('admin')}
          onCancel={() => setView('cabinet')}
        />
      );
    }
    return (
      <AdminPanel
        settings={settings}
        onSettingsUpdated={setSettings}
        onBackToSite={navigateHome}
        onOpenCabinet={() => openCabinet()}
      />
    );
  }

  // Student Learning Portal
  if (view === 'cabinet' && firebaseUser) {
    return (
      <StudentCabinet
        courses={visibleCourses}
        enrollments={enrollments}
        settings={settings}
        initialCourseId={cabinetCourseId}
        initialLessonId={cabinetLessonId}
        onBackToSite={navigateHome}
        onOpenAdmin={openAdmin}
        onSelectCourseStorefront={openCoursePage}
      />
    );
  }

  // Public Digital Atelier + Course Detail Page
  return (
    <div className="min-h-screen bg-[#F7EDE3] text-[#34201D]">
      <PublicHeader
        settings={settings}
        onNavigateHome={navigateHome}
        onOpenAuth={() => setAuthModalOpen(true)}
        onOpenCabinet={() => openCabinet()}
        onOpenAdmin={openAdmin}
        isSubPage={view === 'course'}
      />

      {view === 'course' && selectedCourse ? (
        <CourseDetailView
          course={selectedCourse}
          reviews={reviews}
          legalDocuments={legalDocuments}
          isEnrolled={enrolledCourseIds.has(selectedCourse.id)}
          onBack={navigateHome}
          onOpenAuth={() => setAuthModalOpen(true)}
          onOpenCabinetCourse={(cid, lid) => openCabinet(cid, lid)}
          onOpenLegalDoc={setActiveLegalDoc}
        />
      ) : (
        <main className="relative">
          <FlowerAnimationLayer />
          <HeroScrollShowcase
            onExploreCourses={() => {
              document.getElementById('courses')?.scrollIntoView({ behavior: 'smooth' });
            }}
          />
          <AtelierSections
            courses={visibleCourses}
            reviews={reviews}
            legalDocuments={legalDocuments}
            settings={settings}
            enrolledCourseIds={enrolledCourseIds}
            onSelectCourse={openCoursePage}
            onOpenLegalDoc={setActiveLegalDoc}
            onOpenAuth={() => (firebaseUser ? openCabinet() : setAuthModalOpen(true))}
          />
        </main>
      )}

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        customLogoUrl={settings.customLogoUrl}
      />

      <LegalDocModal
        document={activeLegalDoc}
        onClose={() => setActiveLegalDoc(null)}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <ZefirellePlatformApp />
      </AuthProvider>
    </ErrorBoundary>
  );
}

import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
import {
  AboutChefPage,
  ContactsPage,
  CoursesCatalogPage,
  FaqPage,
  LegalDocumentPage,
  PaymentStatusPage,
  PublicPageId,
  ReviewsPage,
} from './components/public/PublicPages';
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

type AppView = PublicPageId | 'cabinet' | 'admin';

function resolveInitialUrlView(): {
  view: AppView;
  courseSlugOrId: string | null;
  orderId: string | null;
} {
  if (typeof window === 'undefined') {
    return { view: 'home', courseSlugOrId: null, orderId: null };
  }
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(window.location.search);
  const orderId = params.get('orderId') || params.get('checkout_return');

  if (path === '/courses') return { view: 'courses', courseSlugOrId: null, orderId };
  if (path.startsWith('/courses/')) {
    return { view: 'course', courseSlugOrId: decodeURIComponent(path.slice('/courses/'.length)), orderId };
  }
  if (path === '/about-chef') return { view: 'about-chef', courseSlugOrId: null, orderId };
  if (path === '/reviews') return { view: 'reviews', courseSlugOrId: null, orderId };
  if (path === '/faq') return { view: 'faq', courseSlugOrId: null, orderId };
  if (path === '/contacts') return { view: 'contacts', courseSlugOrId: null, orderId };
  if (path === '/privacy') return { view: 'privacy', courseSlugOrId: null, orderId };
  if (path === '/offer') return { view: 'offer', courseSlugOrId: null, orderId };
  if (path === '/payment/success' || params.get('checkout_return')) {
    return { view: 'payment-success', courseSlugOrId: null, orderId };
  }
  if (path === '/payment/error') return { view: 'payment-error', courseSlugOrId: null, orderId };
  return { view: 'home', courseSlugOrId: null, orderId };
}

function ZefirellePlatformApp() {
  const { firebaseUser, permissions, admin2faToken } = useAuth();
  const initialRoute = useMemo(() => resolveInitialUrlView(), []);

  const [view, setView] = useState<AppView>(initialRoute.view);
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(initialRoute.courseSlugOrId);
  const [paymentReturnOrderId, setPaymentReturnOrderId] = useState<string | null>(initialRoute.orderId);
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

  const syncBrowserUrl = useCallback((nextPath: string) => {
    try {
      if (typeof window !== 'undefined' && window.location.pathname !== nextPath) {
        window.history.pushState({}, '', nextPath);
      }
    } catch {
      // Ignore history API restrictions in sandboxed environments
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const parsed = resolveInitialUrlView();
      setView(parsed.view);
      setSelectedCourseId(parsed.courseSlugOrId);
      setPaymentReturnOrderId(parsed.orderId);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const [serverCourses, setServerCourses] = useState<Course[]>([]);
  const [serverReviews, setServerReviews] = useState<Review[]>([]);

  const refreshPublicCmsCatalog = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/cms/catalog');
      if (res.ok) {
        const data = (await res.json()) as {
          courses?: Course[];
          reviews?: Review[];
          settings?: SiteSettings;
        };
        if (data.courses) setServerCourses(data.courses);
        if (data.reviews) setServerReviews(data.reviews);
        if (data.settings) setSettings(data.settings);
        setCoursesLoaded(true);
      }
    } catch {
      // Fallback to Firestore / initial seed
    }
  }, []);

  // Public catalog, reviews, settings & legal templates
  useEffect(() => {
    void refreshPublicCmsCatalog();
    const unsubCourses = subscribePublishedCourses(
      (items) => {
        setFirestoreCourses(items);
        setCoursesLoaded(true);
      },
      () => setCoursesLoaded(true)
    );
    const unsubReviews = subscribePublishedReviews(setReviews);
    void fetchPublicSettings().then((s) => {
      setSettings((prev) => ({ ...prev, ...s }));
    });
    void fetchLegalDocuments().then(setLegalDocuments);

    return () => {
      unsubCourses();
      unsubReviews();
    };
  }, [refreshPublicCmsCatalog]);

  // Refresh public catalog whenever switching back from Admin Panel
  useEffect(() => {
    if (view !== 'admin') {
      void refreshPublicCmsCatalog();
    }
  }, [refreshPublicCmsCatalog, view]);

  // Student enrollments subscription (strictly authenticated)
  useEffect(() => {
    if (!firebaseUser) {
      setEnrollments([]);
      return;
    }
    return subscribeUserEnrollments(firebaseUser.uid, setEnrollments);
  }, [firebaseUser]);

  // Show Stage 2 CMS catalog first, fallback to Firestore or initial seed
  const visibleCourses = useMemo<Course[]>(() => {
    if (serverCourses.length > 0) return serverCourses;
    if (firestoreCourses.length > 0) return firestoreCourses;
    if (!coursesLoaded) return INITIAL_SEED_COURSES.map((b) => ({ ...b.course }));
    return INITIAL_SEED_COURSES.map((b) => ({ ...b.course }));
  }, [coursesLoaded, firestoreCourses, serverCourses]);

  const combinedReviews = useMemo<Review[]>(() => {
    if (serverReviews.length > 0) return serverReviews;
    return reviews;
  }, [reviews, serverReviews]);

  const enrolledCourseIds = useMemo(
    () => new Set(enrollments.filter((e) => e.status === 'active').map((e) => e.courseId)),
    [enrollments]
  );

  const selectedCourse = useMemo(
    () =>
      visibleCourses.find(
        (c) => c.id === selectedCourseId || c.slug === selectedCourseId
      ) || visibleCourses[0] || null,
    [selectedCourseId, visibleCourses]
  );

  const navigateToPublicPage = useCallback(
    (page: PublicPageId) => {
      setView(page);
      const pathMap: Record<PublicPageId, string> = {
        home: '/',
        courses: '/courses',
        course: selectedCourse ? `/courses/${selectedCourse.slug}` : '/courses',
        'about-chef': '/about-chef',
        reviews: '/reviews',
        faq: '/faq',
        contacts: '/contacts',
        privacy: '/privacy',
        offer: '/offer',
        'payment-success': '/payment/success',
        'payment-error': '/payment/error',
      };
      syncBrowserUrl(pathMap[page] || '/');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [selectedCourse, syncBrowserUrl]
  );

  const navigateHome = useCallback(() => {
    navigateToPublicPage('home');
  }, [navigateToPublicPage]);

  const openCoursePage = useCallback(
    (course: Course) => {
      setSelectedCourseId(course.id);
      setView('course');
      syncBrowserUrl(`/courses/${course.slug || course.id}`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [syncBrowserUrl]
  );

  const openPaymentReturn = useCallback(
    (mode: 'success' | 'error', orderId: string) => {
      setPaymentReturnOrderId(orderId);
      const nextView: PublicPageId = mode === 'success' ? 'payment-success' : 'payment-error';
      setView(nextView);
      syncBrowserUrl(`/payment/${mode}?orderId=${encodeURIComponent(orderId)}`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [syncBrowserUrl]
  );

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

  const activePublicPage: PublicPageId =
    view === 'cabinet' || view === 'admin' ? 'home' : view;

  const privacyDoc =
    legalDocuments.find((d) => d.slug === 'privacy-policy') || legalDocuments[0];
  const offerDoc =
    legalDocuments.find((d) => d.slug === 'public-offer') || legalDocuments[0];

  // Public Digital Atelier + All 11 Dedicated Public Routes
  return (
    <div className="min-h-screen bg-[#F7EDE3] text-[#34201D]">
      <PublicHeader
        settings={settings}
        activePage={activePublicPage}
        onNavigatePage={navigateToPublicPage}
        onOpenAuth={() => setAuthModalOpen(true)}
        onOpenCabinet={() => openCabinet()}
        onOpenAdmin={openAdmin}
        isSubPage={activePublicPage !== 'home'}
      />

      {activePublicPage === 'course' && selectedCourse ? (
        <CourseDetailView
          course={selectedCourse}
          reviews={combinedReviews}
          legalDocuments={legalDocuments}
          isEnrolled={enrolledCourseIds.has(selectedCourse.id)}
          onBack={() => navigateToPublicPage('courses')}
          onOpenAuth={() => setAuthModalOpen(true)}
          onOpenCabinetCourse={(cid, lid) => openCabinet(cid, lid)}
          onOpenLegalDoc={setActiveLegalDoc}
          onOpenPaymentReturn={openPaymentReturn}
        />
      ) : activePublicPage === 'courses' ? (
        <CoursesCatalogPage
          courses={visibleCourses}
          enrolledCourseIds={enrolledCourseIds}
          onSelectCourse={openCoursePage}
          onNavigateHome={navigateHome}
        />
      ) : activePublicPage === 'about-chef' ? (
        <AboutChefPage
          onExploreCourses={() => navigateToPublicPage('courses')}
          onNavigateHome={navigateHome}
        />
      ) : activePublicPage === 'reviews' ? (
        <ReviewsPage
          reviews={combinedReviews}
          courses={visibleCourses}
          onOpenCabinet={() => openCabinet()}
          onExploreCourses={() => navigateToPublicPage('courses')}
          onNavigateHome={navigateHome}
        />
      ) : activePublicPage === 'faq' ? (
        <FaqPage
          onExploreCourses={() => navigateToPublicPage('courses')}
          onNavigateHome={navigateHome}
        />
      ) : activePublicPage === 'contacts' ? (
        <ContactsPage
          settings={settings}
          onNavigateHome={navigateHome}
        />
      ) : activePublicPage === 'privacy' && privacyDoc ? (
        <LegalDocumentPage
          document={privacyDoc}
          allDocuments={legalDocuments}
          onSelectDocumentSlug={(slug) =>
            navigateToPublicPage(slug === 'public-offer' ? 'offer' : 'privacy')
          }
          onNavigateHome={navigateHome}
        />
      ) : activePublicPage === 'offer' && offerDoc ? (
        <LegalDocumentPage
          document={offerDoc}
          allDocuments={legalDocuments}
          onSelectDocumentSlug={(slug) =>
            navigateToPublicPage(slug === 'privacy-policy' ? 'privacy' : 'offer')
          }
          onNavigateHome={navigateHome}
        />
      ) : activePublicPage === 'payment-success' ? (
        <PaymentStatusPage
          mode="success"
          orderId={paymentReturnOrderId}
          onOpenCabinet={() => openCabinet()}
          onExploreCourses={() => navigateToPublicPage('courses')}
          onNavigateHome={navigateHome}
        />
      ) : activePublicPage === 'payment-error' ? (
        <PaymentStatusPage
          mode="error"
          orderId={paymentReturnOrderId}
          onOpenCabinet={() => openCabinet()}
          onExploreCourses={() => navigateToPublicPage('courses')}
          onNavigateHome={navigateHome}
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
            reviews={combinedReviews}
            legalDocuments={legalDocuments}
            settings={settings}
            enrolledCourseIds={enrolledCourseIds}
            onSelectCourse={openCoursePage}
            onOpenLegalDoc={setActiveLegalDoc}
            onOpenAuth={() => (firebaseUser ? openCabinet() : setAuthModalOpen(true))}
            onNavigatePage={navigateToPublicPage}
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

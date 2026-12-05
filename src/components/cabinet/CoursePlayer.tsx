import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Lock,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Star,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  fetchCourseCurriculum,
  fetchProtectedLessonContent,
  saveLessonProgress,
  submitCourseReview,
} from '../../services/firestoreService';
import {
  Course,
  CourseModule,
  formatTimecode,
  LessonContent,
  LessonOutline,
  LessonProgress,
  VideoMarkerItem,
} from '../../types/platform';

interface CoursePlayerProps {
  course: Course;
  initialLessonId?: string;
  isEnrolled: boolean;
  progressMap: Record<string, LessonProgress>;
  onBack: () => void;
  onOpenCourseCheckout: (course: Course) => void;
  onProgressUpdated?: () => void;
}

export function CoursePlayer({
  course,
  initialLessonId,
  isEnrolled,
  progressMap,
  onBack,
  onOpenCourseCheckout,
  onProgressUpdated,
}: CoursePlayerProps) {
  const { firebaseUser, profile, getIdToken } = useAuth();
  const [modules, setModules] = useState<CourseModule[]>([]);
  const [lessons, setLessons] = useState<LessonOutline[]>([]);
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(initialLessonId || null);

  const [lessonContent, setLessonContent] = useState<LessonContent | null>(null);
  const [videoMarkers, setVideoMarkers] = useState<VideoMarkerItem[]>([]);
  const [activeMarkerId, setActiveMarkerId] = useState<string | null>(null);
  const [segmentReplayEndSec, setSegmentReplayEndSec] = useState<number | null>(null);

  const [loadingCurriculum, setLoadingCurriculum] = useState(true);
  const [loadingLesson, setLoadingLesson] = useState(false);
  const [accessDeniedMsg, setAccessDeniedMsg] = useState<string | null>(null);
  const [lockedPreviousLesson, setLockedPreviousLesson] = useState<{
    id: string;
    title: string;
  } | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const viewRecordedRef = useRef<string | null>(null);

  const [reviewRating, setReviewRating] = useState(5);
  const [reviewText, setReviewText] = useState('');
  const [reviewCity, setReviewCity] = useState(profile?.city || 'Москва');
  const [reviewSubmitted, setReviewSubmitted] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const recordVideoTelemetry = useCallback(
    async (
      eventType: 'view_start' | 'segment_replay' | 'drop_off' | 'lesson_complete' | 'marker_click',
      extra?: {
        markerId?: string;
        segmentLabel?: string;
        positionSeconds?: number;
        durationWatchedSeconds?: number;
      }
    ) => {
      if (!selectedLessonId) return;
      try {
        const token = await getIdToken();
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (token && token !== 'cookie_session') {
          headers['Authorization'] = `Bearer ${token}`;
        }
        await fetch('/api/v1/analytics/video-event', {
          method: 'POST',
          credentials: 'include',
          headers,
          body: JSON.stringify({
            courseId: course.id,
            lessonId: selectedLessonId,
            videoId: lessonContent?.videoAssetId || `vid_${selectedLessonId}`,
            eventType,
            markerId: extra?.markerId,
            segmentLabel: extra?.segmentLabel,
            positionSeconds: extra?.positionSeconds ?? Math.round(currentTimeSec),
            durationWatchedSeconds: extra?.durationWatchedSeconds ?? Math.round(currentTimeSec),
          }),
        });
      } catch {
        // Non-blocking telemetry
      }
    },
    [course.id, currentTimeSec, getIdToken, lessonContent?.videoAssetId, selectedLessonId]
  );

  // Load modules & lesson outlines from Stage 2 CMS backend (with fallback)
  useEffect(() => {
    let mounted = true;
    setLoadingCurriculum(true);

    (async () => {
      try {
        const res = await fetch(`/api/v1/cms/courses/${encodeURIComponent(course.id)}`);
        if (res.ok) {
          const data = (await res.json()) as {
            modules?: CourseModule[];
            lessons?: LessonOutline[];
          };
          if (mounted && data.modules && data.lessons) {
            setModules(data.modules);
            setLessons(data.lessons);
            if (!selectedLessonId && data.lessons.length > 0) {
              setSelectedLessonId(data.lessons[0].id);
            }
            setLoadingCurriculum(false);
            return;
          }
        }
      } catch {
        // Fallback to local/Firestore service
      }

      const fallback = await fetchCourseCurriculum(course.id, true);
      if (!mounted) return;
      setModules(fallback.modules);
      setLessons(fallback.lessons);
      if (!selectedLessonId && fallback.lessons.length > 0) {
        setSelectedLessonId(fallback.lessons[0].id);
      }
      setLoadingCurriculum(false);
    })();

    return () => {
      mounted = false;
    };
  }, [course.id, selectedLessonId]);

  const selectedLesson = useMemo(
    () => lessons.find((l) => l.id === selectedLessonId) || null,
    [lessons, selectedLessonId]
  );

  // Backend lesson access check + load protected content & video editor markers
  useEffect(() => {
    if (!selectedLesson) return;
    let mounted = true;
    setLoadingLesson(true);
    setAccessDeniedMsg(null);
    setLockedPreviousLesson(null);
    setSegmentReplayEndSec(null);

    (async () => {
      try {
        const idToken = await getIdToken();
        const headers: Record<string, string> = {};
        if (idToken && idToken !== 'cookie_session') {
          headers['Authorization'] = `Bearer ${idToken}`;
        }

        const res = await fetch(
          `/api/v1/courses/${encodeURIComponent(course.id)}/lessons/${encodeURIComponent(
            selectedLesson.id
          )}`,
          {
            credentials: 'include',
            headers,
          }
        );

        const payload = (await res.json()) as {
          ok?: boolean;
          content?: LessonContent | null;
          markers?: VideoMarkerItem[];
          progress?: LessonProgress | null;
          error?: {
            code?: string;
            message?: string;
            requiredLessonId?: string;
            requiredLessonTitle?: string;
          };
        };

        if (!mounted) return;

        if (!res.ok) {
          setLessonContent(null);
          setVideoMarkers([]);
          if (payload.error?.code === 'SEQUENTIAL_LESSON_LOCKED') {
            setLockedPreviousLesson({
              id: payload.error.requiredLessonId || '',
              title: payload.error.requiredLessonTitle || 'Предыдущий урок',
            });
            setAccessDeniedMsg(
              payload.error.message ||
                'Последовательное прохождение: сначала завершите предыдущий урок.'
            );
          } else {
            setAccessDeniedMsg(
              payload.error?.message ||
                'Доступ к материалам урока открывается после приобретения полного курса.'
            );
          }
          setLoadingLesson(false);
          return;
        }

        setLessonContent(payload.content || null);
        const sortedMarkers = (payload.markers || []).sort(
          (a, b) => a.position - b.position || a.startTimeSec - b.startTimeSec
        );
        setVideoMarkers(sortedMarkers);
        setActiveMarkerId(sortedMarkers[0]?.id || null);
        setLoadingLesson(false);
      } catch {
        // Fallback if backend route unreachable
        const fallbackRes = await fetchProtectedLessonContent(selectedLesson.id);
        if (!mounted) return;
        setLessonContent(fallbackRes.content);
        setVideoMarkers([]);
        setLoadingLesson(false);
      }
    })();

    return () => {
      mounted = false;
    };
  }, [course.id, getIdToken, selectedLesson]);

  const currentLessonProgress = selectedLesson ? progressMap[selectedLesson.id] : undefined;
  const isCompleted = Boolean(currentLessonProgress?.completed);
  const savedSeconds = currentLessonProgress?.lastPositionSeconds || 0;

  // Seek video to saved position when loaded
  const handleLoadedMetadata = () => {
    const vid = videoRef.current;
    if (!vid) return;
    setDurationSec(vid.duration || 0);
    if (savedSeconds > 0 && savedSeconds < (vid.duration || 9999) - 2) {
      vid.currentTime = savedSeconds;
      setCurrentTimeSec(savedSeconds);
    }
  };

  // Track current playback time, active marker, and segment replay bounds
  const handleTimeUpdate = () => {
    const vid = videoRef.current;
    if (!vid) return;
    const nowSec = vid.currentTime;
    setCurrentTimeSec(nowSec);

    if (segmentReplayEndSec !== null && nowSec >= segmentReplayEndSec) {
      vid.pause();
      setIsPlaying(false);
      setSegmentReplayEndSec(null);
    }

    // Automatically highlight marker matching current time
    const matching = videoMarkers.find(
      (m) =>
        m.kind !== 'overlay_tip' &&
        nowSec >= m.startTimeSec &&
        nowSec <= Math.max(m.endTimeSec, m.startTimeSec + 1)
    );
    if (matching && matching.id !== activeMarkerId) {
      setActiveMarkerId(matching.id);
    }
  };

  const handleJumpToMarker = (marker: VideoMarkerItem) => {
    setActiveMarkerId(marker.id);
    setSegmentReplayEndSec(null);
    const vid = videoRef.current;
    if (vid) {
      vid.currentTime = marker.startTimeSec;
      setCurrentTimeSec(marker.startTimeSec);
      void vid.play().catch(() => {});
      setIsPlaying(true);
    }
    void recordVideoTelemetry('marker_click', {
      markerId: marker.id,
      segmentLabel: marker.title,
      positionSeconds: marker.startTimeSec,
    });
  };

  const handleReplayActiveSegment = (marker: VideoMarkerItem) => {
    setActiveMarkerId(marker.id);
    const endBound =
      marker.endTimeSec > marker.startTimeSec ? marker.endTimeSec : marker.startTimeSec + 12;
    setSegmentReplayEndSec(endBound);
    const vid = videoRef.current;
    if (vid) {
      vid.currentTime = marker.startTimeSec;
      setCurrentTimeSec(marker.startTimeSec);
      void vid.play().catch(() => {});
      setIsPlaying(true);
    }
    void recordVideoTelemetry('segment_replay', {
      markerId: marker.id,
      segmentLabel: marker.title,
      positionSeconds: marker.startTimeSec,
    });
  };

  const persistProgressToServer = async (completedFlag: boolean, positionSeconds: number) => {
    if (!firebaseUser || !selectedLesson) return;
    try {
      const token = await getIdToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token && token !== 'cookie_session') {
        headers['Authorization'] = `Bearer ${token}`;
      }
      await fetch('/api/v1/learning/progress', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          courseId: course.id,
          lessonId: selectedLesson.id,
          completed: completedFlag,
          lastPositionSeconds: Math.max(0, Math.round(positionSeconds)),
        }),
      });
    } catch {
      // Fallback
    }
    try {
      await saveLessonProgress({
        userId: firebaseUser.uid,
        courseId: course.id,
        lessonId: selectedLesson.id,
        completed: completedFlag,
        lastPositionSeconds: Math.max(0, Math.round(positionSeconds)),
      });
    } catch {
      // Firestore secondary
    }
    onProgressUpdated?.();
  };

  const handleToggleComplete = async () => {
    if (!selectedLesson) return;
    const nextCompleted = !isCompleted;
    await persistProgressToServer(nextCompleted, currentTimeSec || savedSeconds);
    if (nextCompleted) {
      void recordVideoTelemetry('lesson_complete', {
        positionSeconds: Math.round(currentTimeSec || savedSeconds),
      });
    }
  };

  const handleSaveCurrentTimestamp = async () => {
    await persistProgressToServer(isCompleted, currentTimeSec);
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setReviewError(null);
    if (reviewText.trim().length < 15) {
      setReviewError('Пожалуйста, напишите отзыв длиной не менее 15 символов.');
      return;
    }
    try {
      const token = await getIdToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token && token !== 'cookie_session') {
        headers['Authorization'] = `Bearer ${token}`;
      }
      const res = await fetch('/api/v1/reviews', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          courseId: course.id,
          rating: reviewRating,
          text: reviewText.trim(),
          authorCity: reviewCity.trim() || 'Москва',
        }),
      });
      if (!res.ok) {
        await submitCourseReview({
          courseId: course.id,
          courseTitle: course.title,
          userId: firebaseUser.uid,
          authorName: profile?.displayName || firebaseUser.email || 'Ученица ZEFIRELLE',
          authorCity: reviewCity.trim(),
          rating: reviewRating,
          text: reviewText.trim(),
        });
      }
      setReviewSubmitted(true);
      setReviewText('');
    } catch {
      setReviewError('Не удалось отправить отзыв. Проверьте подключение.');
    }
  };

  // Active timed overlay tips shown directly on top of the video player
  const activeOverlayTips = useMemo(
    () =>
      videoMarkers.filter((m) => {
        if (m.kind !== 'overlay_tip') return false;
        const start = m.overlayAppearSec ?? m.startTimeSec;
        const end = m.overlayDisappearSec ?? Math.max(m.endTimeSec, start + 5);
        return currentTimeSec >= start && currentTimeSec <= end;
      }),
    [currentTimeSec, videoMarkers]
  );

  const selectedMarker = useMemo(
    () => videoMarkers.find((m) => m.id === activeMarkerId) || videoMarkers[0] || null,
    [activeMarkerId, videoMarkers]
  );

  // Determine whether a lesson in the sidebar is locked due to sequential progression
  const isLessonSequentiallyLocked = useCallback(
    (lesson: LessonOutline, index: number) => {
      if (lesson.isFreePreview) return false;
      if (!course.sequentialProgression && !lesson.lockUntilPreviousCompleted) return false;
      if (index === 0) return false;
      const prevLesson = lessons[index - 1];
      if (!prevLesson) return false;
      return !progressMap[prevLesson.id]?.completed;
    },
    [course.sequentialProgression, lessons, progressMap]
  );

  const completedCount = lessons.filter((l) => progressMap[l.id]?.completed).length;
  const completionPct =
    lessons.length > 0 ? Math.min(100, Math.round((completedCount / lessons.length) * 100)) : 0;

  const videoSourceUrl =
    lessonContent?.videoUrl || '/assets/masterclass/stage-01.mp4';

  return (
    <div className="space-y-8">
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#49302A]/12">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.16em] text-[#78645A] hover:text-[#541426] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Назад к программам</span>
          </button>
          <h1 className="font-editorial text-2xl sm:text-3xl text-[#34201D]">{course.title}</h1>
        </div>

        <div className="flex items-center gap-4">
          <div className="text-right">
            <div className="text-xs text-[#78645A]">Прогресс освоения курса</div>
            <div className="text-sm font-semibold text-[#34201D] tabular-nums">
              {completedCount} из {lessons.length} уроков ({completionPct}%)
            </div>
          </div>
          <div className="w-28 h-2 bg-[#EAD9C9] rounded-full overflow-hidden">
            <div
              className="h-full bg-[#541426] transition-all duration-300"
              style={{ width: `${completionPct}%` }}
            />
          </div>
        </div>
      </div>

      {loadingCurriculum ? (
        <div className="py-16 text-center text-sm text-[#78645A]">
          Загрузка расписания модулей и уроков...
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Curriculum Sidebar */}
          <aside className="lg:col-span-4 bg-[#FFF9F2] border border-[#49302A]/14 rounded-sm p-5 space-y-6">
            <div className="flex items-center justify-between">
              <div className="text-xs uppercase tracking-[0.18em] text-[#A98A60]">
                Программа курса
              </div>
              {course.sequentialProgression && (
                <span className="text-[10px] px-2 py-0.5 bg-[#541426]/10 text-[#541426] font-medium rounded-sm">
                  Последовательный доступ
                </span>
              )}
            </div>

            {modules.map((mod) => {
              const modLessons = lessons.filter((l) => l.moduleId === mod.id);
              return (
                <div key={mod.id} className="space-y-2.5">
                  <div className="text-xs font-semibold text-[#49302A] uppercase tracking-wider">
                    {mod.title}
                  </div>
                  <div className="space-y-1.5">
                    {modLessons.map((lesson) => {
                      const globalIdx = lessons.findIndex((x) => x.id === lesson.id);
                      const isDone = Boolean(progressMap[lesson.id]?.completed);
                      const isSelected = lesson.id === selectedLessonId;
                      const seqLocked = isLessonSequentiallyLocked(lesson, globalIdx);
                      const canWatch = (isEnrolled || lesson.isFreePreview) && !seqLocked;

                      return (
                        <button
                          key={lesson.id}
                          type="button"
                          onClick={() => setSelectedLessonId(lesson.id)}
                          className={`w-full text-left p-3 rounded-sm border transition-all flex items-start justify-between gap-3 cursor-pointer ${
                            isSelected
                              ? 'bg-[#541426] text-[#F9EFE5] border-[#541426]'
                              : 'bg-[#FCF6EF] text-[#34201D] border-[#49302A]/10 hover:border-[#C6A16B]'
                          }`}
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-1.5">
                              <div className="text-xs font-medium leading-snug">{lesson.title}</div>
                            </div>
                            <div
                              className={`text-[11px] flex items-center gap-2 tabular-nums ${
                                isSelected ? 'text-[#E2C18A]' : 'text-[#78645A]'
                              }`}
                            >
                              <span>{lesson.durationMinutes} мин</span>
                              {lesson.isFreePreview && (
                                <span className="underline">Открытый урок</span>
                              )}
                              {progressMap[lesson.id]?.lastPositionSeconds ? (
                                <span>
                                  · {formatTimecode(progressMap[lesson.id].lastPositionSeconds)}
                                </span>
                              ) : null}
                            </div>
                          </div>

                          <div className="shrink-0 mt-0.5">
                            {isDone ? (
                              <CheckCircle2
                                className={`w-4 h-4 ${
                                  isSelected ? 'text-[#E2C18A]' : 'text-[#476A4F]'
                                }`}
                              />
                            ) : canWatch ? (
                              <Play
                                className={`w-4 h-4 ${
                                  isSelected ? 'text-[#F9EFE5]' : 'text-[#541426]'
                                }`}
                              />
                            ) : (
                              <Lock
                                className={`w-4 h-4 ${
                                  isSelected ? 'text-[#E2C18A]' : 'text-[#A18B7C]'
                                }`}
                              />
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </aside>

          {/* Main Video Player + Interactive Video Markers + Technological Card */}
          <div className="lg:col-span-8 space-y-6">
            {selectedLesson ? (
              <div className="bg-[#FFF9F2] border border-[#49302A]/14 rounded-sm overflow-hidden">
                {/* Video Stage */}
                <div className="aspect-video bg-[#221110] relative flex flex-col justify-between overflow-hidden">
                  {loadingLesson ? (
                    <div className="m-auto text-sm text-[#E2C18A]">
                      Проверка доступа на сервере и загрузка интерактивных меток видео...
                    </div>
                  ) : accessDeniedMsg ? (
                    <div className="m-auto max-w-md text-center space-y-4 p-6">
                      <Lock className="w-8 h-8 text-[#C6A16B] mx-auto" />
                      <h3 className="font-editorial text-2xl text-[#F9EFE5]">
                        {lockedPreviousLesson
                          ? 'Последовательное открытие уроков'
                          : 'Урок доступен ученикам полного курса'}
                      </h3>
                      <p className="text-xs text-[#F9EFE5]/80 leading-relaxed">{accessDeniedMsg}</p>
                      {lockedPreviousLesson && lockedPreviousLesson.id ? (
                        <button
                          type="button"
                          onClick={() => setSelectedLessonId(lockedPreviousLesson.id)}
                          className="px-5 py-2.5 bg-[#E2C18A] text-[#351A19] text-xs font-semibold tracking-wider uppercase rounded-sm hover:bg-[#C6A16B] transition-colors cursor-pointer"
                        >
                          Перейти к уроку «{lockedPreviousLesson.title}»
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onOpenCourseCheckout(course)}
                          className="px-5 py-2.5 bg-[#E2C18A] text-[#351A19] text-xs font-semibold tracking-wider uppercase rounded-sm hover:bg-[#C6A16B] transition-colors cursor-pointer"
                        >
                          Приобрести доступ к программе
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      <video
                        ref={videoRef}
                        key={`${selectedLesson.id}_${videoSourceUrl}`}
                        src={videoSourceUrl}
                        controls
                        playsInline
                        preload="metadata"
                        onLoadedMetadata={handleLoadedMetadata}
                        onTimeUpdate={handleTimeUpdate}
                        onPlay={() => {
                          setIsPlaying(true);
                          if (viewRecordedRef.current !== selectedLesson.id) {
                            viewRecordedRef.current = selectedLesson.id;
                            void recordVideoTelemetry('view_start', {
                              positionSeconds: Math.round(currentTimeSec),
                            });
                          }
                        }}
                        onPause={() => {
                          setIsPlaying(false);
                          void persistProgressToServer(isCompleted, currentTimeSec);
                        }}
                        className="w-full h-full object-contain bg-[#1A0D0C]"
                      />

                      {/* Top Watermark & Security Badge */}
                      <div className="pointer-events-none absolute top-3 left-3 right-3 flex items-center justify-between text-[11px] text-[#F9EFE5]/75 z-10">
                        <span className="inline-flex items-center gap-1.5 bg-[#221110]/75 backdrop-blur-xs px-2.5 py-1 rounded-sm border border-[#C6A16B]/25">
                          <ShieldCheck className="w-3.5 h-3.5 text-[#C6A16B]" />
                          <span>ZEFIRELLE Protected Stream</span>
                        </span>
                        <span className="font-mono bg-[#221110]/65 px-2.5 py-1 rounded-sm border border-[#C6A16B]/20">
                          {profile?.email || firebaseUser?.email}
                        </span>
                      </div>

                      {/* Timed Overlay Tips from Admin Video Editor */}
                      {activeOverlayTips.length > 0 && (
                        <div className="pointer-events-none absolute bottom-14 left-4 right-4 z-20 flex flex-col gap-2">
                          {activeOverlayTips.map((tip) => (
                            <div
                              key={tip.id}
                              className="bg-[#351A19]/92 text-[#F9EFE5] border border-[#E2C18A]/60 px-4 py-3 rounded-sm shadow-lg max-w-xl"
                            >
                              <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.16em] text-[#E2C18A]">
                                <Sparkles className="w-3.5 h-3.5" />
                                <span>Совет шефа · {formatTimecode(tip.startTimeSec)}</span>
                              </div>
                              <p className="text-xs font-semibold mt-0.5">{tip.title}</p>
                              <p className="text-xs text-[#F9EFE5]/85 leading-relaxed mt-0.5">
                                {tip.description}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* INTERACTIVE VIDEO CHAPTERS & MARKERS TIMELINE */}
                {!accessDeniedMsg && videoMarkers.length > 0 && (
                  <div className="bg-[#351A19] text-[#F9EFE5] p-5 sm:p-6 border-t border-[#C6A16B]/25 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <p className="text-[10px] uppercase tracking-[0.18em] text-[#E2C18A]">
                          Интерактивная навигация по видеоуроку
                        </p>
                        <h3 className="font-editorial text-xl text-[#F9EFE5]">
                          Тайм-коды, этапы рецепта и повтор сложных фрагментов
                        </h3>
                      </div>
                      <div className="text-xs text-[#E2C18A] tabular-nums">
                        Текущее время: {formatTimecode(currentTimeSec)}
                        {durationSec > 0 ? ` / ${formatTimecode(durationSec)}` : ''}
                      </div>
                    </div>

                    {/* Visual Timeline Strip with Marker Dots */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {videoMarkers.map((marker, idx) => {
                        const isActive = selectedMarker?.id === marker.id;
                        return (
                          <button
                            key={marker.id}
                            type="button"
                            onClick={() => handleJumpToMarker(marker)}
                            className={`text-left p-3 rounded-sm border transition-all cursor-pointer ${
                              isActive
                                ? 'bg-[#541426] border-[#E2C18A] text-[#F9EFE5]'
                                : 'bg-[#261211] border-[#C6A16B]/25 text-[#F9EFE5]/80 hover:border-[#C6A16B]'
                            }`}
                          >
                            <div className="flex items-center justify-between text-[11px] text-[#E2C18A] tabular-nums">
                              <span className="font-semibold">
                                Этап {String(idx + 1).padStart(2, '0')} ·{' '}
                                {formatTimecode(marker.startTimeSec)}
                              </span>
                              <span>
                                {marker.kind === 'overlay_tip' ? 'Подсказка' : 'Глава'}
                              </span>
                            </div>
                            <p className="text-xs font-medium mt-1 line-clamp-1">{marker.title}</p>
                          </button>
                        );
                      })}
                    </div>

                    {/* Active Marker Detail Card + Segment Replay + Attached Materials */}
                    {selectedMarker && (
                      <div className="bg-[#261211] border border-[#C6A16B]/30 p-4 rounded-sm space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                            <div className="text-[11px] text-[#E2C18A] tabular-nums">
                              Фрагмент {formatTimecode(selectedMarker.startTimeSec)} —{' '}
                              {formatTimecode(selectedMarker.endTimeSec)}
                            </div>
                            <h4 className="font-editorial text-xl text-[#F9EFE5] mt-0.5">
                              {selectedMarker.title}
                            </h4>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => handleJumpToMarker(selectedMarker)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#541426] hover:bg-[#76263B] text-[#F9EFE5] text-xs rounded-sm cursor-pointer"
                            >
                              <Play className="w-3.5 h-3.5" />
                              <span>Перейти к моменту</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReplayActiveSegment(selectedMarker)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#E2C18A]/50 text-[#E2C18A] hover:bg-[#E2C18A]/10 text-xs rounded-sm cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Повторить фрагмент</span>
                            </button>
                          </div>
                        </div>

                        <p className="text-xs text-[#F9EFE5]/85 leading-relaxed">
                          {selectedMarker.description}
                        </p>

                        {selectedMarker.attachments && selectedMarker.attachments.length > 0 && (
                          <div className="pt-2 border-t border-[#C6A16B]/20 flex flex-wrap gap-2">
                            {selectedMarker.attachments.map((att) => (
                              <a
                                key={att.id}
                                href={att.url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#351A19] border border-[#C6A16B]/35 text-xs text-[#E2C18A] hover:bg-[#541426] rounded-sm"
                              >
                                {att.type === 'photo' ? (
                                  <ImageIcon className="w-3.5 h-3.5" />
                                ) : att.type === 'pdf' ? (
                                  <FileText className="w-3.5 h-3.5" />
                                ) : (
                                  <ExternalLink className="w-3.5 h-3.5" />
                                )}
                                <span>{att.title}</span>
                              </a>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Lesson Details, Progress Controls & Protected Technological Card */}
                <div className="p-6 sm:p-8 space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#49302A]/12">
                    <div>
                      <h2 className="font-editorial text-2xl text-[#34201D]">
                        {selectedLesson.title}
                      </h2>
                      <p className="text-sm text-[#78645A] mt-1">{selectedLesson.summary}</p>
                    </div>

                    {(isEnrolled || selectedLesson.isFreePreview) && !accessDeniedMsg && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={handleSaveCurrentTimestamp}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2.5 border border-[#49302A]/25 text-xs text-[#34201D] hover:bg-[#F7EDE3] rounded-sm cursor-pointer"
                        >
                          <Bookmark className="w-3.5 h-3.5 text-[#541426]" />
                          <span>Сохранить место ({formatTimecode(currentTimeSec)})</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleToggleComplete}
                          className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-sm transition-colors cursor-pointer ${
                            isCompleted
                              ? 'bg-[#476A4F]/15 text-[#476A4F] border border-[#476A4F]/30'
                              : 'bg-[#541426] text-[#F9EFE5] hover:bg-[#76263B]'
                          }`}
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>{isCompleted ? 'Урок пройден' : 'Отметить урок пройденным'}</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Protected Recipe Notes & PDF Materials */}
                  {lessonContent ? (
                    <div className="space-y-5">
                      <div className="flex items-center gap-2 text-xs uppercase tracking-[0.16em] text-[#A98A60]">
                        <FileText className="w-4 h-4 text-[#541426]" />
                        <span>Технологическая карта и рецептурные пропорции</span>
                      </div>
                      <div className="bg-[#FCF6EF] border border-[#C6A16B]/35 p-5 rounded-sm text-sm text-[#34201D] leading-relaxed whitespace-pre-line">
                        {lessonContent.recipeNotes}
                      </div>

                      {lessonContent.homeworkPrompt && (
                        <div className="bg-[#F7EDE3] border border-[#49302A]/15 p-4 rounded-sm space-y-1">
                          <div className="text-xs font-semibold text-[#541426]">
                            Практическое задание к уроку
                          </div>
                          <p className="text-xs text-[#49302A] leading-relaxed">
                            {lessonContent.homeworkPrompt}
                          </p>
                        </div>
                      )}

                      {lessonContent.attachments && lessonContent.attachments.length > 0 && (
                        <div className="space-y-2">
                          <div className="text-xs font-semibold uppercase tracking-wider text-[#78645A]">
                            Дополнительные материалы и PDF-карты
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {lessonContent.attachments.map((att, index) => (
                              <a
                                key={`${att.name}_${index}`}
                                href={att.url}
                                target="_blank"
                                rel="noreferrer"
                                className="p-3.5 bg-[#FCF6EF] border border-[#49302A]/15 hover:border-[#541426] rounded-sm flex items-center justify-between gap-3 transition-colors"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <FileText className="w-4 h-4 text-[#541426] shrink-0" />
                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold text-[#34201D] truncate">
                                      {att.name}
                                    </p>
                                    <p className="text-[11px] text-[#78645A]">{att.sizeLabel}</p>
                                  </div>
                                </div>
                                <span className="text-xs text-[#541426] font-medium shrink-0">
                                  Открыть PDF
                                </span>
                              </a>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}

            {/* Course Review Submission Box (for enrolled students) */}
            {isEnrolled && (
              <form
                onSubmit={handleReviewSubmit}
                className="bg-[#FFF9F2] border border-[#49302A]/14 rounded-sm p-6 space-y-4"
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-editorial text-xl text-[#34201D]">
                    Поделитесь впечатлением о курсе
                  </h3>
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setReviewRating(star)}
                        className="p-1 cursor-pointer"
                        aria-label={`Оценка ${star}`}
                      >
                        <Star
                          className={`w-4 h-4 ${
                            star <= reviewRating
                              ? 'fill-[#C6A16B] text-[#C6A16B]'
                              : 'text-[#C6A16B]/40'
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                </div>

                {reviewSubmitted ? (
                  <p className="text-xs text-[#476A4F] bg-[#476A4F]/10 p-3 rounded-sm">
                    Спасибо! Ваш отзыв передан кураторам ателье ZEFIRELLE на модерацию.
                  </p>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <input
                        type="text"
                        value={reviewCity}
                        onChange={(e) => setReviewCity(e.target.value)}
                        placeholder="Ваш город"
                        className="px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                      />
                      <input
                        type="text"
                        value={reviewText}
                        onChange={(e) => setReviewText(e.target.value)}
                        placeholder="Расскажите о ваших зефирных букетах и результатах обучения..."
                        className="sm:col-span-2 px-3 py-2 text-xs bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm"
                      />
                    </div>
                    {reviewError && <p className="text-xs text-[#8E2534]">{reviewError}</p>}
                    <button
                      type="submit"
                      className="px-4 py-2 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm hover:bg-[#76263B] cursor-pointer"
                    >
                      Отправить отзыв
                    </button>
                  </>
                )}
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

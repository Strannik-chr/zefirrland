import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Circle,
  Download,
  FileText,
  Lock,
  Play,
  Shield,
  Star,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { INITIAL_SEED_COURSES } from '../../data/brandCatalog';
import {
  fetchCourseCurriculum,
  fetchProtectedLessonContent,
  saveLessonProgress,
  submitStudentReview,
} from '../../services/firestoreService';
import {
  Course,
  CourseModule,
  LessonContent,
  LessonOutline,
  LessonProgress,
} from '../../types/platform';

interface CoursePlayerProps {
  course: Course;
  initialLessonId?: string;
  isEnrolled: boolean;
  progressMap: Record<string, LessonProgress>;
  onBack: () => void;
  onOpenCourseCheckout: (course: Course) => void;
}

interface PlaybackTokenInfo {
  provider: string;
  configured: boolean;
  embedUrl: string | null;
  expiresAt: string;
  watermark: { text: string; issuedAtMoscow: string };
  notice: string;
}

export function CoursePlayer({
  course,
  initialLessonId,
  isEnrolled,
  progressMap,
  onBack,
  onOpenCourseCheckout,
}: CoursePlayerProps) {
  const { firebaseUser, profile, permissions, getIdToken } = useAuth();
  const [modules, setModules] = useState<CourseModule[]>([]);
  const [lessons, setLessons] = useState<LessonOutline[]>([]);
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(initialLessonId || null);

  const [lessonContent, setLessonContent] = useState<LessonContent | null>(null);
  const [contentLocked, setContentLocked] = useState(false);
  const [loadingLesson, setLoadingLesson] = useState(true);
  const [playbackInfo, setPlaybackInfo] = useState<PlaybackTokenInfo | null>(null);
  const [savingProgress, setSavingProgress] = useState(false);

  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewSent, setReviewSent] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [activeMaterialId, setActiveMaterialId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchCourseCurriculum(course.id, permissions.canAccessAdmin)
      .then((res) => {
        if (!active) return;
        let modList = res.modules;
        let lesList = res.lessons;
        if (modList.length === 0) {
          const fallback = INITIAL_SEED_COURSES.find((b) => b.course.id === course.id);
          if (fallback) {
            modList = fallback.modules;
            lesList = fallback.lessons;
          }
        }
        setModules(modList);
        setLessons(lesList);
        if (!initialLessonId && lesList.length > 0) {
          const firstIncomplete = lesList.find((l) => !progressMap[l.id]?.completed);
          setSelectedLessonId((firstIncomplete || lesList[0]).id);
        }
      })
      .catch(() => {
        const fallback = INITIAL_SEED_COURSES.find((b) => b.course.id === course.id);
        if (active && fallback) {
          setModules(fallback.modules);
          setLessons(fallback.lessons);
          if (!initialLessonId && fallback.lessons.length > 0) {
            setSelectedLessonId(fallback.lessons[0].id);
          }
        }
      });
    return () => {
      active = false;
    };
  }, [course.id, initialLessonId, permissions.canAccessAdmin]);

  const activeLesson = lessons.find((l) => l.id === selectedLessonId) || lessons[0] || null;

  useEffect(() => {
    if (!activeLesson) return;
    let active = true;
    setLoadingLesson(true);
    setContentLocked(false);
    setPlaybackInfo(null);
    setActiveMaterialId(null);

    const loadContent = async () => {
      const result = await fetchProtectedLessonContent(activeLesson.id);
      if (!active) return;

      if (result.locked) {
        setLessonContent(null);
        setContentLocked(true);
        setLoadingLesson(false);
        return;
      }

      let content = result.content;
      // Only allow fallback preview if lesson is genuinely marked free preview and not yet seeded in Firestore
      if (!content && activeLesson.isFreePreview) {
        const seedBundle = INITIAL_SEED_COURSES.find((b) => b.course.id === course.id);
        const seedContent = seedBundle?.contents.find((c) => c.lessonId === activeLesson.id);
        if (seedContent) content = seedContent;
      }

      if (!content && !isEnrolled && !permissions.canAccessAdmin && !activeLesson.isFreePreview) {
        setContentLocked(true);
        setLessonContent(null);
        setLoadingLesson(false);
        return;
      }

      setLessonContent(content);

      if (content && firebaseUser) {
        try {
          const idToken = await getIdToken();
          const resp = await fetch('/api/video/playback-token', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
            },
            body: JSON.stringify({
              assetId: content.videoAssetId || 'demo-asset',
              courseId: course.id,
              lessonId: activeLesson.id,
            }),
          });
          if (resp.ok && active) {
            const tokenData = (await resp.json()) as PlaybackTokenInfo;
            setPlaybackInfo(tokenData);
          }
        } catch {
          // non-fatal playback notice fallback
        }
      }
      if (active) setLoadingLesson(false);
    };

    void loadContent();
    return () => {
      active = false;
    };
  }, [activeLesson?.id, course.id, firebaseUser, getIdToken, isEnrolled, permissions.canAccessAdmin]);

  const completedCount = lessons.filter((l) => progressMap[l.id]?.completed).length;
  const completionPct = lessons.length > 0 ? Math.round((completedCount / lessons.length) * 100) : 0;
  const currentCompleted = activeLesson ? Boolean(progressMap[activeLesson.id]?.completed) : false;

  const handleToggleCompleted = async () => {
    if (!firebaseUser || !activeLesson || (!isEnrolled && !permissions.canAccessAdmin)) return;
    setSavingProgress(true);
    try {
      await saveLessonProgress({
        uid: firebaseUser.uid,
        courseId: course.id,
        lessonId: activeLesson.id,
        completed: !currentCompleted,
        lastPositionSeconds: currentCompleted ? 0 : activeLesson.durationMinutes * 60,
      });
    } finally {
      setSavingProgress(false);
    }
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setReviewError(null);
    if (!firebaseUser || !isEnrolled) return;
    if (reviewComment.trim().length < 10) {
      setReviewError('Напишите, пожалуйста, развёрнутый отзыв (минимум 10 символов).');
      return;
    }
    try {
      await submitStudentReview({
        userId: firebaseUser.uid,
        courseId: course.id,
        courseTitle: course.title,
        authorName: profile?.displayName || firebaseUser.displayName || 'Ученик ZEFIRELLE',
        rating: reviewRating,
        comment: reviewComment,
      });
      setReviewSent(true);
      setReviewComment('');
    } catch {
      setReviewError('Не удалось отправить отзыв. Проверьте активный доступ к курсу.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Breadcrumb & Course Completion Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#49302A]/12">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs text-[#78645A] hover:text-[#541426] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>К списку моих курсов</span>
          </button>
          <h2 className="font-editorial text-2xl sm:text-3xl text-[#34201D]">{course.title}</h2>
        </div>

        <div className="w-full sm:w-56 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[#78645A]">
            <span>Прогресс курса</span>
            <span className="font-semibold text-[#34201D] tabular-nums">
              {completedCount} / {lessons.length} ({completionPct}%)
            </span>
          </div>
          <div className="h-1.5 w-full bg-[#EAD9C9] rounded-full overflow-hidden">
            <div
              className="h-full bg-[#541426] transition-all duration-300"
              style={{ width: `${completionPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Main Split Learning Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-7 items-start">
        {/* Left: Video Player + Recipe Notes + Materials */}
        <div className="xl:col-span-8 space-y-6">
          {loadingLesson ? (
            <div className="aspect-video bg-[#EAD9C9]/45 rounded-sm animate-pulse" />
          ) : contentLocked ? (
            <div className="bg-[#351A19] text-[#F9EFE5] p-10 sm:p-14 rounded-sm text-center space-y-5 border border-[#C6A16B]/30">
              <Lock className="w-9 h-9 text-[#E2C18A] mx-auto" />
              <div className="space-y-2 max-w-md mx-auto">
                <h3 className="font-editorial text-3xl">Урок защищён контролем доступа</h3>
                <p className="text-sm text-[#F9EFE5]/75 leading-relaxed">
                  Доступ к видео и технологической карте этого урока открывается на сервере только
                  после подтверждённой оплаты программы.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenCourseCheckout(course)}
                className="px-6 py-3 bg-[#E2C18A] text-[#351A19] text-sm font-semibold rounded-sm hover:bg-[#C6A16B] transition-colors cursor-pointer"
              >
                Перейти к оформлению доступа
              </button>
            </div>
          ) : (
            <>
              {/* Protected Video Stage */}
              <div className="bg-[#231011] rounded-sm overflow-hidden border border-[#49302A]/25 relative">
                {playbackInfo?.embedUrl && /^https:\/\//i.test(playbackInfo.embedUrl) ? (
                  <div className="aspect-video w-full relative">
                    <iframe
                      src={playbackInfo.embedUrl}
                      title={activeLesson?.title || 'Видеоурок ZEFIRELLE'}
                      className="w-full h-full border-0"
                      allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
                      allowFullScreen
                    />
                  </div>
                ) : (
                  <div className="aspect-video w-full relative flex flex-col items-center justify-center p-8 text-center text-[#F9EFE5] bg-gradient-to-br from-[#351A19] via-[#4A1726] to-[#240F10]">
                    <div className="w-16 h-16 rounded-full border border-[#E2C18A]/60 flex items-center justify-center mb-4 bg-[#351A19]/60">
                      <Play className="w-6 h-6 text-[#E2C18A] ml-0.5" />
                    </div>
                    <p className="text-[11px] tracking-[0.22em] uppercase text-[#C6A16B] mb-2">
                      Защищённый видеопоток · {lessonContent?.videoProvider || 'kinescope'}
                    </p>
                    <h3 className="font-editorial text-2xl sm:text-3xl max-w-xl">
                      {activeLesson?.title}
                    </h3>
                    <p className="text-xs text-[#F9EFE5]/70 max-w-md mt-3 leading-relaxed">
                      {playbackInfo?.notice ||
                        'Воспроизведение работает через внешний приватный видеопровайдер (Kinescope) по короткоживущему подписанному токену.'}
                    </p>
                    <div className="mt-5 flex flex-wrap items-center justify-center gap-3 text-[11px] text-[#E2C18A]/85">
                      <span>Asset ID: {lessonContent?.videoAssetId || '—'}</span>
                      <span aria-hidden="true">·</span>
                      <span>Статус видео: {lessonContent?.videoStatus || 'ready'}</span>
                    </div>
                  </div>
                )}

                {/* Dynamic Student Watermark Overlay */}
                {playbackInfo?.watermark && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute top-3 right-3 px-2.5 py-1 bg-[#351A19]/65 text-[10px] tracking-wide text-[#F9EFE5]/60 rounded-[2px] select-none"
                  >
                    {playbackInfo.watermark.text} · {playbackInfo.watermark.issuedAtMoscow} МСК
                  </div>
                )}
              </div>

              {/* Lesson Title & Completion Action */}
              {activeLesson && (
                <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs text-[#78645A]">
                      <span>Урок {activeLesson.position}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{activeLesson.durationMinutes} мин</span>
                      {activeLesson.isFreePreview && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#476A4F] font-medium">Открытый просмотр</span>
                        </>
                      )}
                    </div>
                    <h3 className="font-editorial text-2xl text-[#34201D]">{activeLesson.title}</h3>
                  </div>

                  {(isEnrolled || permissions.canAccessAdmin) && (
                    <button
                      type="button"
                      disabled={savingProgress}
                      onClick={handleToggleCompleted}
                      className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        currentCompleted
                          ? 'bg-[#476A4F] text-[#F9EFE5] hover:bg-[#3A5741]'
                          : 'bg-[#541426] text-[#F9EFE5] hover:bg-[#76263B]'
                      }`}
                    >
                      {currentCompleted ? (
                        <>
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Урок завершён</span>
                        </>
                      ) : (
                        <>
                          <Circle className="w-4 h-4" />
                          <span>Отметить завершённым</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              )}

              {/* Recipe Notes & Technological Card */}
              {lessonContent?.recipeNotes && (
                <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 sm:p-7 rounded-sm space-y-3">
                  <div className="flex items-center gap-2 text-xs uppercase tracking-[0.16em] text-[#A98A60]">
                    <BookOpen className="w-4 h-4" />
                    <span>Технологическая карта и конспект урока</span>
                  </div>
                  <div className="text-[14px] leading-[1.8] text-[#34201D] whitespace-pre-line">
                    {lessonContent.recipeNotes}
                  </div>
                </div>
              )}

              {/* Downloadable Protected Materials */}
              {lessonContent && lessonContent.materials.length > 0 && (
                <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 rounded-sm space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs uppercase tracking-[0.16em] text-[#A98A60]">
                      <FileText className="w-4 h-4" />
                      <span>Дополнительные материалы урока</span>
                    </div>
                    <span className="text-[11px] text-[#78645A] inline-flex items-center gap-1">
                      <Shield className="w-3.5 h-3.5 text-[#476A4F]" /> Private S3 / Подписанный доступ
                    </span>
                  </div>
                  <div className="space-y-3">
                    {lessonContent.materials.map((mat) => {
                      const expanded = activeMaterialId === mat.id;
                      return (
                        <div
                          key={mat.id}
                          className="border border-[#49302A]/12 bg-[#FCF6EF] p-4 rounded-sm space-y-2.5"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div>
                              <p className="text-sm font-medium text-[#34201D]">{mat.title}</p>
                              <p className="text-xs text-[#78645A] mt-0.5 tabular-nums">
                                {mat.format} · {mat.sizeLabel}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setActiveMaterialId(expanded ? null : mat.id)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-[#541426]/35 text-[#541426] hover:bg-[#541426] hover:text-[#F9EFE5] rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>{expanded ? 'Скрыть конспект' : 'Открыть материал'}</span>
                            </button>
                          </div>
                          {expanded && (
                            <p className="text-xs leading-relaxed text-[#49302A] pt-2 border-t border-[#49302A]/10">
                              {mat.contentPreview}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Verified Graduate Review Form (Enrolled Students Only) */}
              {isEnrolled && (
                <div className="bg-[#FFF9F2] border border-[#49302A]/14 p-6 rounded-sm space-y-4">
                  <h4 className="font-editorial text-2xl text-[#34201D]">
                    Оставить отзыв о программе
                  </h4>
                  {reviewSent ? (
                    <p className="text-sm text-[#476A4F]">
                      Спасибо! Ваш отзыв отправлен на модерацию и появится на сайте после проверки
                      администратором.
                    </p>
                  ) : (
                    <form onSubmit={handleReviewSubmit} className="space-y-4">
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-[#78645A]">Оценка:</span>
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            key={star}
                            type="button"
                            onClick={() => setReviewRating(star)}
                            className="p-1 cursor-pointer"
                            aria-label={`Поставить ${star}`}
                          >
                            <Star
                              className={`w-5 h-5 ${
                                star <= reviewRating
                                  ? 'fill-[#C6A16B] text-[#C6A16B]'
                                  : 'text-[#EAD9C9]'
                              }`}
                            />
                          </button>
                        ))}
                      </div>
                      <textarea
                        rows={3}
                        value={reviewComment}
                        onChange={(e) => setReviewComment(e.target.value)}
                        placeholder="Поделитесь впечатлениями о рецептурах, технике и результате..."
                        className="w-full p-3 text-sm bg-[#FCF6EF] border border-[#49302A]/20 rounded-sm text-[#34201D]"
                      />
                      {reviewError && <p className="text-xs text-[#8E2534]">{reviewError}</p>}
                      <button
                        type="submit"
                        className="px-5 py-2.5 bg-[#541426] text-[#F9EFE5] text-xs font-medium rounded-sm hover:bg-[#76263B] cursor-pointer"
                      >
                        Отправить на модерацию
                      </button>
                    </form>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Right: Course Modules & Lessons Navigation */}
        <aside className="xl:col-span-4 bg-[#FFF9F2] border border-[#49302A]/14 rounded-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-[#49302A]/12 bg-[#F7EDE3]/70">
            <p className="text-xs uppercase tracking-[0.16em] text-[#A98A60]">Содержание курса</p>
          </div>
          <div className="divide-y divide-[#49302A]/12 max-h-[680px] overflow-y-auto">
            {modules.map((mod) => {
              const modLessons = lessons.filter((l) => l.moduleId === mod.id);
              return (
                <div key={mod.id}>
                  <div className="px-5 py-3 bg-[#FCF6EF] text-xs font-semibold text-[#49302A]">
                    {mod.title}
                  </div>
                  <ul>
                    {modLessons.map((les) => {
                      const isCurrent = activeLesson?.id === les.id;
                      const done = Boolean(progressMap[les.id]?.completed);
                      const accessible = isEnrolled || permissions.canAccessAdmin || les.isFreePreview;
                      return (
                        <li key={les.id}>
                          <button
                            type="button"
                            onClick={() => setSelectedLessonId(les.id)}
                            className={`w-full text-left px-5 py-3.5 flex items-start gap-3 transition-colors border-t border-[#49302A]/8 cursor-pointer ${
                              isCurrent
                                ? 'bg-[#541426]/10 text-[#34201D]'
                                : 'hover:bg-[#F7EDE3]/70 text-[#49302A]'
                            }`}
                          >
                            <span className="mt-0.5 shrink-0">
                              {done ? (
                                <CheckCircle2 className="w-4 h-4 text-[#476A4F]" />
                              ) : accessible ? (
                                <Play className="w-3.5 h-3.5 text-[#541426]" />
                              ) : (
                                <Lock className="w-3.5 h-3.5 text-[#A18B7C]" />
                              )}
                            </span>
                            <span className="flex-1 min-w-0">
                              <span className="block text-[13px] font-medium leading-snug">
                                {les.title}
                              </span>
                              <span className="block text-[11px] text-[#78645A] mt-1 tabular-nums">
                                {les.durationMinutes} мин
                                {les.isFreePreview && !isEnrolled ? ' · Открытый урок' : ''}
                              </span>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </div>
        </aside>
      </div>
    </div>
  );
}

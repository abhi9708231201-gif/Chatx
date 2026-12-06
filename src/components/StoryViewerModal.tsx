import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Ban,
  ChevronLeft,
  ChevronRight,
  Eye,
  Flag,
  Loader2,
  MoreVertical,
  Pause,
  Play,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { api, fetchAuthorizedMediaUrl } from '../lib/api';
import type { PublicUser, SocialStoryItem, StoryTrayGroup, StoryViewerItem } from '../types';
import { formatShortTime } from './HomeScreen';
import { UserAvatar } from './SecureMedia';
import { ReportContentModal } from './SocialComposers';
import { FounderBadge, VerifiedBadge } from './VerificationBadge';

interface StoryViewerModalProps {
  groups: StoryTrayGroup[];
  initialGroupIndex: number;
  currentUserId: string;
  onClose: () => void;
  onViewProfile: (userId: string) => void;
  onStoriesChanged: () => void;
}

export function StoryViewerModal({
  groups,
  initialGroupIndex,
  currentUserId,
  onClose,
  onViewProfile,
  onStoriesChanged,
}: StoryViewerModalProps) {
  const [groupIdx, setGroupIdx] = useState(
    Math.max(0, Math.min(groups.length - 1, initialGroupIndex))
  );
  const [storyIdx, setStoryIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [progress, setProgress] = useState(0);
  const [mediaUrl, setMediaUrl] = useState('');
  const [loadingMedia, setLoadingMedia] = useState(true);
  const [mediaErr, setMediaErr] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Private viewers sheet (strictly available ONLY to story owner)
  const [showViewers, setShowViewers] = useState(false);
  const [loadingViewers, setLoadingViewers] = useState(false);
  const [viewers, setViewers] = useState<StoryViewerItem[]>([]);
  const [viewersErr, setViewersErr] = useState<string | null>(null);

  const [reportTarget, setReportTarget] = useState<{ storyId: string; author: PublicUser } | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const viewedIdsRef = useRef<Set<string>>(new Set());

  const activeGroup = groups[groupIdx] ?? null;
  const activeStory: SocialStoryItem | null = activeGroup?.stories[storyIdx] ?? null;
  const isOwner = Boolean(activeStory && activeStory.authorId === currentUserId);

  const goNext = useCallback(() => {
    if (!activeGroup) {
      onClose();
      return;
    }
    if (storyIdx + 1 < activeGroup.stories.length) {
      setStoryIdx((i) => i + 1);
      setProgress(0);
      return;
    }
    if (groupIdx + 1 < groups.length) {
      setGroupIdx((g) => g + 1);
      setStoryIdx(0);
      setProgress(0);
      return;
    }
    onClose();
  }, [activeGroup, storyIdx, groupIdx, groups.length, onClose]);

  const goPrev = useCallback(() => {
    if (storyIdx > 0) {
      setStoryIdx((i) => i - 1);
      setProgress(0);
      return;
    }
    if (groupIdx > 0) {
      const prevGroup = groups[groupIdx - 1];
      setGroupIdx((g) => g - 1);
      setStoryIdx(Math.max(0, prevGroup.stories.length - 1));
      setProgress(0);
    }
  }, [storyIdx, groupIdx, groups]);

  // Load authorized media blob and record private view
  useEffect(() => {
    if (!activeStory) return;
    let alive = true;
    setLoadingMedia(true);
    setMediaErr(false);
    setMediaUrl('');
    setProgress(0);
    setShowViewers(false);
    setShowMenu(false);

    fetchAuthorizedMediaUrl(activeStory.mediaUrl)
      .then((url) => {
        if (!alive) return;
        setMediaUrl(url);
        setLoadingMedia(false);
      })
      .catch(() => {
        if (!alive) return;
        setMediaErr(true);
        setLoadingMedia(false);
      });

    if (activeStory.authorId !== currentUserId && !viewedIdsRef.current.has(activeStory.id)) {
      viewedIdsRef.current.add(activeStory.id);
      api
        .markStoryViewed(activeStory.id)
        .then(() => {
          onStoriesChanged();
        })
        .catch(() => {});
    }

    return () => {
      alive = false;
    };
  }, [activeStory?.id, activeStory?.mediaUrl, activeStory?.authorId, currentUserId, onStoriesChanged]);

  // Image story progress timer
  useEffect(() => {
    if (!activeStory || loadingMedia || mediaErr || paused || showViewers || showMenu || reportTarget) {
      return;
    }
    if (activeStory.mediaType === 'video') {
      return;
    }
    const durationMs = Math.max(3000, (activeStory.durationSeconds || 5) * 1000);
    const intervalMs = 60;
    const step = (intervalMs / durationMs) * 100;
    const timer = window.setInterval(() => {
      setProgress((prev) => {
        if (prev + step >= 100) {
          window.clearInterval(timer);
          goNext();
          return 100;
        }
        return prev + step;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [activeStory, loadingMedia, mediaErr, paused, showViewers, showMenu, reportTarget, goNext]);

  // Video play/pause sync
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !activeStory || activeStory.mediaType !== 'video') return;
    if (paused || showViewers || showMenu || reportTarget) {
      v.pause();
    } else {
      v.play().catch(() => {});
    }
  }, [paused, showViewers, showMenu, reportTarget, activeStory, mediaUrl]);

  const handleOpenViewers = async () => {
    if (!activeStory || !isOwner) return;
    setShowViewers(true);
    setLoadingViewers(true);
    setViewersErr(null);
    try {
      const res = await api.getStoryViews(activeStory.id);
      setViewers(res.viewers);
    } catch (err) {
      setViewersErr(err instanceof Error ? err.message : 'Unable to load viewers.');
    } finally {
      setLoadingViewers(false);
    }
  };

  const handleDeleteStory = async () => {
    if (!activeStory || deleting) return;
    setDeleting(true);
    setShowMenu(false);
    try {
      await api.deleteSocialStory(activeStory.id);
      onStoriesChanged();
      onClose();
    } catch {
      setDeleting(false);
    }
  };

  const handleBlockAuthor = async () => {
    if (!activeGroup || isOwner) return;
    setShowMenu(false);
    await api.blockUser(activeGroup.author.id).catch(() => {});
    onStoriesChanged();
    onClose();
  };

  if (!activeGroup || !activeStory) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 bg-[#050508] flex flex-col items-center justify-center select-none">
      <div className="relative w-full h-full sm:max-w-[440px] sm:max-h-[820px] sm:rounded-3xl overflow-hidden bg-[#0E0D14] sm:border sm:border-white/[0.1] flex flex-col">
        {/* Top segmented progress bars */}
        <div className="relative z-20 px-3 pt-3 pb-2 bg-gradient-to-b from-black/80 via-black/45 to-transparent space-y-2.5">
          <div className="flex items-center gap-1">
            {activeGroup.stories.map((s, idx) => {
              const pct = idx < storyIdx ? 100 : idx === storyIdx ? progress : 0;
              return (
                <div key={s.id} className="flex-1 h-[3px] rounded-full bg-white/25 overflow-hidden">
                  <div
                    className="h-full bg-[#9670FF] transition-all duration-75"
                    style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                  />
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onViewProfile(activeGroup.author.id);
              }}
              className="flex items-center gap-2.5 min-w-0 text-left"
            >
              <UserAvatar
                src={activeGroup.author.avatarUrl}
                name={activeGroup.author.displayName}
                size="sm"
                shape="circle"
              />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white truncate flex items-center gap-1">
                  <span className="truncate">{activeGroup.author.displayName}</span>
                  {activeGroup.author.isVerified && <VerifiedBadge size="xs" />}
                  {activeGroup.author.isFounder && <FounderBadge compact />}
                </div>
                <div className="text-[11px] text-white/70">
                  @{activeGroup.author.username} · {formatShortTime(activeStory.createdAt)}
                </div>
              </div>
            </button>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                aria-label={paused ? 'Resume story' : 'Pause story'}
                className="w-9 h-9 rounded-full bg-black/40 hover:bg-black/65 text-white flex items-center justify-center"
              >
                {paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
              </button>

              {activeStory.mediaType === 'video' && (
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  aria-label={muted ? 'Unmute video' : 'Mute video'}
                  className="w-9 h-9 rounded-full bg-black/40 hover:bg-black/65 text-white flex items-center justify-center"
                >
                  {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
              )}

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowMenu((v) => !v)}
                  aria-label="Story options"
                  className="w-9 h-9 rounded-full bg-black/40 hover:bg-black/65 text-white flex items-center justify-center"
                >
                  <MoreVertical className="w-4 h-4" />
                </button>

                {showMenu && (
                  <div className="absolute right-0 top-10 z-30 w-44 rounded-2xl bg-[#17151F] border border-white/[0.12] shadow-2xl p-1.5 space-y-1">
                    {(isOwner || activeStory.canDelete) && (
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={handleDeleteStory}
                        className="w-full min-h-[40px] px-3 rounded-xl text-left text-xs font-medium text-red-300 hover:bg-red-500/15 flex items-center gap-2"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete Story
                      </button>
                    )}
                    {!isOwner && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setShowMenu(false);
                            setReportTarget({ storyId: activeStory.id, author: activeGroup.author });
                          }}
                          className="w-full min-h-[40px] px-3 rounded-xl text-left text-xs font-medium text-zinc-200 hover:bg-white/[0.07] flex items-center gap-2"
                        >
                          <Flag className="w-3.5 h-3.5 text-amber-400" />
                          Report Story
                        </button>
                        <button
                          type="button"
                          onClick={handleBlockAuthor}
                          className="w-full min-h-[40px] px-3 rounded-xl text-left text-xs font-medium text-red-300 hover:bg-red-500/15 flex items-center gap-2"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          Block @{activeGroup.author.username}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close story viewer"
                className="w-9 h-9 rounded-full bg-black/40 hover:bg-black/65 text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Media Viewport */}
        <div className="relative flex-1 flex items-center justify-center bg-black overflow-hidden">
          {loadingMedia ? (
            <Loader2 className="w-7 h-7 animate-spin text-[#9670FF]" />
          ) : mediaErr || !mediaUrl ? (
            <div className="text-xs text-[#A09CB0] px-6 text-center">Unable to load this story.</div>
          ) : activeStory.mediaType === 'video' ? (
            <video
              ref={videoRef}
              src={mediaUrl}
              autoPlay
              playsInline
              muted={muted}
              onTimeUpdate={(e) => {
                const v = e.currentTarget;
                if (v.duration > 0) {
                  setProgress((v.currentTime / v.duration) * 100);
                }
              }}
              onEnded={goNext}
              className="w-full h-full object-contain"
            />
          ) : (
            <img
              src={mediaUrl}
              alt={activeStory.caption || 'Story'}
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain"
            />
          )}

          {/* Tap left / right zones */}
          <button
            type="button"
            onClick={goPrev}
            aria-label="Previous story"
            className="absolute inset-y-0 left-0 w-1/3 z-10 focus:outline-none"
          />
          <button
            type="button"
            onClick={goNext}
            aria-label="Next story"
            className="absolute inset-y-0 right-0 w-2/3 z-10 focus:outline-none"
          />

          {/* Subtle Desktop Prev/Next Chevrons */}
          {(groupIdx > 0 || storyIdx > 0) && (
            <button
              type="button"
              onClick={goPrev}
              aria-label="Previous"
              className="hidden sm:flex absolute left-2 top-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-full bg-black/50 hover:bg-black/75 text-white items-center justify-center"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={goNext}
            aria-label="Next"
            className="hidden sm:flex absolute right-2 top-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-full bg-black/50 hover:bg-black/75 text-white items-center justify-center"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Bottom Caption + Private Story Views (Owner Only) */}
        {(activeStory.caption || isOwner) && (
          <div className="relative z-20 px-4 py-3 bg-gradient-to-t from-black/90 via-black/70 to-transparent space-y-2.5">
            {activeStory.caption && (
              <p className="text-sm text-white text-center leading-relaxed break-words">
                {activeStory.caption}
              </p>
            )}
            {isOwner && (
              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={handleOpenViewers}
                  className="min-h-[40px] px-3.5 rounded-xl bg-white/[0.1] hover:bg-white/[0.16] text-xs font-semibold text-white flex items-center gap-2"
                >
                  <Eye className="w-4 h-4 text-[#9670FF]" />
                  <span className="tabular-nums">
                    {activeStory.viewsCount ?? 0} {(activeStory.viewsCount ?? 0) === 1 ? 'view' : 'views'}
                  </span>
                </button>
                <span className="text-[11px] text-white/60">Private to you</span>
              </div>
            )}
          </div>
        )}

        {/* Private Viewers Sheet (Owner Only) */}
        {showViewers && isOwner && (
          <div className="absolute inset-x-0 bottom-0 z-30 rounded-t-3xl bg-[#17151F] border-t border-white/[0.12] p-5 max-h-[65%] flex flex-col space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-[#9670FF]" />
                <h3 className="text-sm font-bold text-white">Story Viewers</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowViewers(false)}
                aria-label="Close viewers list"
                className="min-w-[36px] min-h-[36px] rounded-xl bg-white/[0.06] flex items-center justify-center text-zinc-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {loadingViewers ? (
              <div className="py-8 flex items-center justify-center text-xs text-[#A09CB0] gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-[#9670FF]" />
                Loading viewers…
              </div>
            ) : viewersErr ? (
              <div className="py-6 text-center text-xs text-red-300">{viewersErr}</div>
            ) : viewers.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#A09CB0]">No one has viewed this story yet.</div>
            ) : (
              <div className="overflow-y-auto divide-y divide-white/[0.06]">
                {viewers.map((v) => (
                  <button
                    key={v.user.id}
                    type="button"
                    onClick={() => {
                      onClose();
                      onViewProfile(v.user.id);
                    }}
                    className="w-full py-2.5 px-1 flex items-center justify-between gap-3 hover:bg-white/[0.04] rounded-xl text-left"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <UserAvatar src={v.user.avatarUrl} name={v.user.displayName} size="sm" shape="circle" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate flex items-center gap-1">
                          <span className="truncate">{v.user.displayName}</span>
                          {v.user.isVerified && <VerifiedBadge size="xs" />}
                        </div>
                        <div className="text-[11px] text-[#A09CB0] truncate">@{v.user.username}</div>
                      </div>
                    </div>
                    <span className="text-[11px] text-[#8A869B] shrink-0">{formatShortTime(v.viewedAt)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {reportTarget && (
        <ReportContentModal
          targetType="story"
          targetId={reportTarget.storyId}
          targetUserId={reportTarget.author.id}
          targetUsername={reportTarget.author.username}
          onClose={() => setReportTarget(null)}
          onSubmitted={(blocked) => {
            if (blocked) {
              onStoriesChanged();
              onClose();
            }
          }}
        />
      )}
    </div>
  );
}

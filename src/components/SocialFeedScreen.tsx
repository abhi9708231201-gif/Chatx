import { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  Camera,
  Flag,
  Globe,
  Heart,
  ImagePlus,
  Loader2,
  Lock,
  MessageCircle,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Share2,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import type { PublicUser, SelfUser, SocialPostItem, StoryTrayGroup } from '../types';
import { formatShortTime } from './HomeScreen';
import { PostDetailModal, SharePostSheet } from './PostDetailModal';
import { SecureMedia } from './SecureMedia';
import { CreatePostModal, CreateStoryModal, ReportContentModal, StoryRingAvatar } from './SocialComposers';
import { StoryViewerModal } from './StoryViewerModal';
import { FounderBadge, VerifiedBadge } from './VerificationBadge';

interface SocialFeedScreenProps {
  currentUser: SelfUser;
  friends: PublicUser[];
  syncTick: number;
  onViewProfile: (userId: string) => void;
  onFriendsOrDataChanged: () => Promise<void> | void;
}

export function SocialFeedScreen({
  currentUser,
  friends,
  syncTick,
  onViewProfile,
  onFriendsOrDataChanged,
}: SocialFeedScreenProps) {
  const [posts, setPosts] = useState<SocialPostItem[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [stories, setStories] = useState<StoryTrayGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [showPostComposer, setShowPostComposer] = useState(false);
  const [showStoryComposer, setShowStoryComposer] = useState(false);
  const [storyViewerIndex, setStoryViewerIndex] = useState<number | null>(null);
  const [selectedPost, setSelectedPost] = useState<SocialPostItem | null>(null);
  const [sharePost, setSharePost] = useState<SocialPostItem | null>(null);
  const [openMenuPostId, setOpenMenuPostId] = useState<string | null>(null);
  const [reportPost, setReportPost] = useState<SocialPostItem | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  const loadFeedAndStories = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    setError(null);
    try {
      const [feedRes, storiesRes] = await Promise.all([api.getSocialFeed(), api.getSocialStories()]);
      setPosts(feedRes.posts);
      setHasMore(feedRes.hasMore);
      setStories(storiesRes.groups);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load CHATX Feed.');
    } finally {
      if (showSpinner) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFeedAndStories(true);
  }, [loadFeedAndStories]);

  useEffect(() => {
    if (syncTick > 0) {
      void loadFeedAndStories(false);
    }
  }, [syncTick, loadFeedAndStories]);

  const handleLoadMore = async () => {
    if (!hasMore || loadingMore || posts.length === 0) return;
    setLoadingMore(true);
    try {
      const oldest = posts[posts.length - 1].createdAt;
      const res = await api.getSocialFeed(oldest);
      setPosts((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...res.posts.filter((p) => !seen.has(p.id))];
      });
      setHasMore(res.hasMore);
    } finally {
      setLoadingMore(false);
    }
  };

  const handleToggleLike = async (post: SocialPostItem) => {
    setPosts((prev) =>
      prev.map((p) =>
        p.id === post.id
          ? { ...p, isLikedByMe: !p.isLikedByMe, likesCount: Math.max(0, p.likesCount + (p.isLikedByMe ? -1 : 1)) }
          : p
      )
    );
    try {
      const res = await api.toggleSocialPostLike(post.id);
      setPosts((prev) =>
        prev.map((p) => (p.id === post.id ? { ...p, isLikedByMe: res.liked, likesCount: res.likesCount } : p))
      );
    } catch {
      void loadFeedAndStories(false);
    }
  };

  const handleDeletePost = async (postId: string) => {
    setOpenMenuPostId(null);
    try {
      await api.deleteSocialPost(postId);
      setPosts((prev) => prev.filter((p) => p.id !== postId));
      showToast('Post deleted.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to delete post.');
    }
  };

  const handleBlockAuthor = async (author: PublicUser) => {
    setOpenMenuPostId(null);
    try {
      await api.blockUser(author.id);
      setPosts((prev) => prev.filter((p) => p.authorId !== author.id));
      setStories((prev) => prev.filter((g) => g.author.id !== author.id));
      await onFriendsOrDataChanged();
      showToast(`Blocked @${author.username}.`);
    } catch {
      showToast('Unable to block user.');
    }
  };

  const myStoryGroupIdx = stories.findIndex((g) => g.isSelf);
  const myStoryGroup = myStoryGroupIdx >= 0 ? stories[myStoryGroupIdx] : null;

  return (
    <div className="flex flex-col h-full bg-[#09090D]">
      {/* Sticky Header */}
      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 px-4 sm:px-6 h-14 bg-[#09090D]/90 backdrop-blur-md border-b border-white/[0.06] shrink-0">
        <div>
          <h1 className="text-lg font-bold tracking-tight text-white">Feed</h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadFeedAndStories(false)}
            aria-label="Refresh feed"
            className="min-w-[40px] min-h-[40px] rounded-xl bg-white/[0.05] hover:bg-white/[0.09] text-zinc-300 flex items-center justify-center transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setShowStoryComposer(true)}
            className="min-h-[40px] px-3 rounded-xl bg-[#17151F] hover:bg-[#1E1B29] border border-white/[0.09] text-xs font-semibold text-white flex items-center gap-1.5"
          >
            <Camera className="w-3.5 h-3.5 text-[#9670FF]" />
            Story
          </button>
          <button
            type="button"
            onClick={() => setShowPostComposer(true)}
            className="min-h-[40px] px-3.5 rounded-xl bg-[#9670FF] hover:bg-[#8459FC] text-xs font-semibold text-white flex items-center gap-1.5 shadow-lg shadow-[#9670FF]/20"
          >
            <ImagePlus className="w-3.5 h-3.5" />
            Post
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 pb-28 lg:pb-10">
        <div className="max-w-xl mx-auto space-y-5">
          {toast && (
            <div className="rounded-2xl bg-[#17151F] border border-[#9670FF]/40 px-4 py-2.5 text-xs font-medium text-white shadow-lg">
              {toast}
            </div>
          )}

          {/* Horizontal Stories Tray */}
          <section
            aria-label="Stories"
            className="rounded-3xl bg-[#17151F] border border-white/[0.07] p-4"
          >
            <div className="flex items-center gap-3.5 overflow-x-auto pb-1">
              {/* Current user story slot */}
              <div className="flex flex-col items-center gap-1.5 shrink-0 w-16">
                <div className="relative">
                  <StoryRingAvatar
                    src={currentUser.avatarUrl}
                    name={currentUser.displayName}
                    size="md"
                    hasActiveStory={Boolean(myStoryGroup)}
                    hasUnviewedStory={false}
                    onClick={() => {
                      if (myStoryGroupIdx >= 0) {
                        setStoryViewerIndex(myStoryGroupIdx);
                      } else {
                        setShowStoryComposer(true);
                      }
                    }}
                    ariaLabel={myStoryGroup ? 'View your active story' : 'Add to your story'}
                  />
                  <button
                    type="button"
                    onClick={() => setShowStoryComposer(true)}
                    aria-label="Add new story"
                    className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-[#9670FF] hover:bg-[#8459FC] border-2 border-[#17151F] text-white flex items-center justify-center shadow"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
                <span className="text-[11px] font-medium text-zinc-200 truncate w-full text-center">
                  Your Story
                </span>
              </div>

              {stories
                .map((g, idx) => ({ g, idx }))
                .filter(({ g }) => !g.isSelf)
                .map(({ g, idx }) => (
                  <button
                    key={g.author.id}
                    type="button"
                    onClick={() => setStoryViewerIndex(idx)}
                    className="flex flex-col items-center gap-1.5 shrink-0 w-16 group text-center focus:outline-none"
                  >
                    <StoryRingAvatar
                      src={g.author.avatarUrl}
                      name={g.author.displayName}
                      size="md"
                      hasActiveStory
                      hasUnviewedStory={g.hasUnviewed}
                    />
                    <span className="text-[11px] font-medium text-zinc-300 group-hover:text-white truncate w-full">
                      {g.author.displayName.split(' ')[0]}
                    </span>
                  </button>
                ))}
            </div>
          </section>

          {/* Chronological Posts */}
          {loading ? (
            <div className="space-y-4">
              {[1, 2].map((i) => (
                <div
                  key={i}
                  className="rounded-3xl bg-[#17151F] border border-white/[0.06] p-4 space-y-3 animate-pulse"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-white/[0.07]" />
                    <div className="space-y-1.5">
                      <div className="h-3.5 w-28 rounded bg-white/[0.07]" />
                      <div className="h-3 w-20 rounded bg-white/[0.05]" />
                    </div>
                  </div>
                  <div className="h-64 rounded-2xl bg-white/[0.05]" />
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="rounded-3xl bg-[#17151F] border border-red-500/25 p-6 text-center space-y-3">
              <div className="text-sm font-semibold text-white">Couldn&apos;t load feed</div>
              <p className="text-xs text-[#A09CB0]">{error}</p>
              <button
                type="button"
                onClick={() => void loadFeedAndStories(true)}
                className="min-h-[42px] px-4 rounded-xl bg-[#9670FF] text-xs font-semibold text-white"
              >
                Try Again
              </button>
            </div>
          ) : posts.length === 0 ? (
            <div className="rounded-3xl bg-[#17151F] border border-white/[0.07] p-8 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-[#9670FF]/15 border border-[#9670FF]/30 flex items-center justify-center text-[#9670FF] mx-auto">
                <ImagePlus className="w-6 h-6" />
              </div>
              <h2 className="text-base font-bold text-white">Your CHATX Feed is ready</h2>
              <p className="text-xs text-[#A09CB0] max-w-xs mx-auto leading-relaxed">
                Share a photo moment or post a 24-hour story for your friends and community.
              </p>
              <button
                type="button"
                onClick={() => setShowPostComposer(true)}
                className="min-h-[44px] px-5 rounded-2xl bg-[#9670FF] hover:bg-[#8459FC] text-xs font-semibold text-white inline-flex items-center gap-2"
              >
                <ImagePlus className="w-4 h-4" />
                Create First Post
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {posts.map((post) => {
                const authorStoryIdx = stories.findIndex((g) => g.author.id === post.authorId);
                return (
                  <article
                    key={post.id}
                    className="rounded-3xl bg-[#17151F] border border-white/[0.07] overflow-hidden"
                  >
                    {/* Post Author Header */}
                    <div className="flex items-center justify-between gap-3 px-4 pt-4 pb-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <StoryRingAvatar
                          src={post.author.avatarUrl}
                          name={post.author.displayName}
                          size="sm"
                          hasActiveStory={post.author.hasActiveStory}
                          hasUnviewedStory={post.author.hasUnviewedStory}
                          onClick={() => {
                            if (authorStoryIdx >= 0) {
                              setStoryViewerIndex(authorStoryIdx);
                            } else {
                              onViewProfile(post.authorId);
                            }
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => onViewProfile(post.authorId)}
                          className="min-w-0 text-left"
                        >
                          <div className="text-sm font-semibold text-white truncate flex items-center gap-1.5">
                            <span className="truncate hover:underline">{post.author.displayName}</span>
                            {post.author.isVerified && <VerifiedBadge size="xs" />}
                            {post.author.isFounder && <FounderBadge compact />}
                          </div>
                          <div className="text-[11px] text-[#A09CB0] flex items-center gap-1.5">
                            <span>@{post.author.username}</span>
                            <span>·</span>
                            <span>{formatShortTime(post.createdAt)}</span>
                            {post.visibility === 'friends' ? (
                              <Lock className="w-3 h-3 text-[#9670FF]" aria-label="Friends only" />
                            ) : (
                              <Globe className="w-3 h-3 text-[#8A869B]" aria-label="Public" />
                            )}
                          </div>
                        </button>
                      </div>

                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => setOpenMenuPostId((cur) => (cur === post.id ? null : post.id))}
                          aria-label="Post options"
                          className="min-w-[38px] min-h-[38px] rounded-xl hover:bg-white/[0.06] flex items-center justify-center text-zinc-400 hover:text-white"
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>

                        {openMenuPostId === post.id && (
                          <>
                            <div
                              className="fixed inset-0 z-10"
                              aria-hidden="true"
                              onClick={() => setOpenMenuPostId(null)}
                            />
                            <div className="absolute right-0 top-10 z-20 w-44 rounded-2xl bg-[#0E0D14] border border-white/[0.12] shadow-2xl p-1.5 space-y-1">
                              {post.canDelete && (
                                <button
                                  type="button"
                                  onClick={() => void handleDeletePost(post.id)}
                                  className="w-full min-h-[38px] px-3 rounded-xl text-left text-xs font-medium text-red-300 hover:bg-red-500/15 flex items-center gap-2"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  Delete Post
                                </button>
                              )}
                              {post.authorId !== currentUser.id && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuPostId(null);
                                      setReportPost(post);
                                    }}
                                    className="w-full min-h-[38px] px-3 rounded-xl text-left text-xs font-medium text-zinc-200 hover:bg-white/[0.06] flex items-center gap-2"
                                  >
                                    <Flag className="w-3.5 h-3.5 text-amber-400" />
                                    Report Post
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleBlockAuthor(post.author)}
                                    className="w-full min-h-[38px] px-3 rounded-xl text-left text-xs font-medium text-red-300 hover:bg-red-500/15 flex items-center gap-2"
                                  >
                                    <Ban className="w-3.5 h-3.5" />
                                    Block @{post.author.username}
                                  </button>
                                </>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Photo */}
                    <div className="px-4">
                      <div className="rounded-2xl overflow-hidden bg-[#09090D] border border-white/[0.06] flex items-center justify-center">
                        <SecureMedia
                          mediaUrl={post.mediaUrl}
                          mediaName={post.mediaName}
                          mediaSize={post.mediaSize}
                          kind="image"
                          onImageClick={() => setSelectedPost(post)}
                        />
                      </div>
                    </div>

                    {/* Caption */}
                    {post.caption && (
                      <p className="px-4 pt-3 text-sm text-zinc-100 leading-relaxed whitespace-pre-wrap break-words">
                        {post.caption}
                      </p>
                    )}

                    {/* Like / Comment / Share Footer */}
                    <div className="flex items-center gap-2 px-4 py-3.5">
                      <button
                        type="button"
                        onClick={() => void handleToggleLike(post)}
                        className={`min-h-[40px] px-3.5 rounded-2xl border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                          post.isLikedByMe
                            ? 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                            : 'bg-[#09090D] border-white/[0.08] text-zinc-300 hover:text-white'
                        }`}
                      >
                        <Heart className={`w-4 h-4 ${post.isLikedByMe ? 'fill-rose-400 text-rose-400' : ''}`} />
                        <span className="tabular-nums">{post.likesCount}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSelectedPost(post)}
                        className="min-h-[40px] px-3.5 rounded-2xl bg-[#09090D] hover:bg-white/[0.05] border border-white/[0.08] text-xs font-semibold text-zinc-300 hover:text-white flex items-center gap-1.5 transition-colors"
                      >
                        <MessageCircle className="w-4 h-4 text-[#9670FF]" />
                        <span className="tabular-nums">{post.commentsCount}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSharePost(post)}
                        className="min-h-[40px] px-3.5 rounded-2xl bg-[#09090D] hover:bg-white/[0.05] border border-white/[0.08] text-xs font-semibold text-zinc-300 hover:text-white flex items-center gap-1.5 transition-colors"
                      >
                        <Share2 className="w-4 h-4 text-[#9670FF]" />
                        <span className="tabular-nums">{post.sharesCount}</span>
                      </button>
                    </div>
                  </article>
                );
              })}

              {hasMore && (
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={handleLoadMore}
                  className="w-full min-h-[44px] rounded-2xl bg-[#17151F] hover:bg-[#1E1B29] border border-white/[0.08] text-xs font-semibold text-zinc-200 flex items-center justify-center gap-2"
                >
                  {loadingMore && <Loader2 className="w-4 h-4 animate-spin text-[#9670FF]" />}
                  {loadingMore ? 'Loading…' : 'Load earlier posts'}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {showPostComposer && (
        <CreatePostModal
          currentUser={currentUser}
          onClose={() => setShowPostComposer(false)}
          onCreated={(created) => {
            setShowPostComposer(false);
            setPosts((prev) => [created, ...prev]);
            showToast('Post published.');
          }}
        />
      )}

      {showStoryComposer && (
        <CreateStoryModal
          currentUser={currentUser}
          onClose={() => setShowStoryComposer(false)}
          onCreated={() => {
            setShowStoryComposer(false);
            void loadFeedAndStories(false);
            showToast('Story shared (expires in 24h).');
          }}
        />
      )}

      {storyViewerIndex !== null && stories.length > 0 && (
        <StoryViewerModal
          groups={stories}
          initialGroupIndex={storyViewerIndex}
          currentUserId={currentUser.id}
          onClose={() => setStoryViewerIndex(null)}
          onViewProfile={onViewProfile}
          onStoriesChanged={() => void loadFeedAndStories(false)}
        />
      )}

      {selectedPost && (
        <PostDetailModal
          postId={selectedPost.id}
          initialPost={selectedPost}
          currentUserId={currentUser.id}
          friends={friends}
          onClose={() => setSelectedPost(null)}
          onViewProfile={onViewProfile}
          onPostUpdated={(updated) => {
            setPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
          }}
          onPostDeleted={(deletedId) => {
            setPosts((prev) => prev.filter((p) => p.id !== deletedId));
            showToast('Post deleted.');
          }}
          onUserBlocked={(blockedId) => {
            setPosts((prev) => prev.filter((p) => p.authorId !== blockedId));
            setStories((prev) => prev.filter((g) => g.author.id !== blockedId));
            void onFriendsOrDataChanged();
          }}
        />
      )}

      {sharePost && (
        <SharePostSheet
          post={sharePost}
          friends={friends}
          onClose={() => setSharePost(null)}
          onShared={(sharesCount, feedbackText) => {
            setPosts((prev) =>
              prev.map((p) => (p.id === sharePost.id ? { ...p, sharesCount } : p))
            );
            showToast(feedbackText);
          }}
        />
      )}

      {reportPost && (
        <ReportContentModal
          targetType="post"
          targetId={reportPost.id}
          targetUserId={reportPost.authorId}
          targetUsername={reportPost.author.username}
          onClose={() => setReportPost(null)}
          onSubmitted={(blocked) => {
            if (blocked) {
              setPosts((prev) => prev.filter((p) => p.authorId !== reportPost.authorId));
              setStories((prev) => prev.filter((g) => g.author.id !== reportPost.authorId));
              void onFriendsOrDataChanged();
            }
          }}
        />
      )}
    </div>
  );
}

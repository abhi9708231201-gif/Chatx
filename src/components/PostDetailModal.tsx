import { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  Check,
  Copy,
  Flag,
  Globe,
  Heart,
  Loader2,
  Lock,
  MessageCircle,
  MoreVertical,
  Send,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import type { PublicUser, SocialCommentItem, SocialPostItem } from '../types';
import { formatShortTime } from './HomeScreen';
import { SecureMedia, UserAvatar } from './SecureMedia';
import { ReportContentModal, StoryRingAvatar } from './SocialComposers';
import { FounderBadge, VerifiedBadge } from './VerificationBadge';

interface SharePostSheetProps {
  post: SocialPostItem;
  friends: PublicUser[];
  onClose: () => void;
  onShared: (sharesCount: number, feedbackText: string) => void;
}

export function SharePostSheet({ post, friends, onClose, onShared }: SharePostSheetProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleCopy = async () => {
    setBusyId('copy');
    setError(null);
    const text = post.caption
      ? `@${post.author.username} on CHATX: "${post.caption}"`
      : `Photo post by @${post.author.username} on CHATX`;
    try {
      await navigator.clipboard.writeText(text).catch(() => {});
      const res = await api.shareSocialPost(post.id, { mode: 'copy' });
      onShared(res.sharesCount, 'Post summary copied.');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to share post.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSendToFriend = async (friend: PublicUser) => {
    setBusyId(friend.id);
    setError(null);
    try {
      const res = await api.shareSocialPost(post.id, { mode: 'chat', friendId: friend.id });
      onShared(res.sharesCount, `Shared in chat with ${friend.displayName}.`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to share with this friend.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[#17151F] border border-white/[0.1] p-5 space-y-4 max-h-[80vh] flex flex-col shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Share2 className="w-4 h-4 text-[#9670FF]" />
            <h3 className="text-base font-bold text-white">Share Post</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share sheet"
            className="min-w-[38px] min-h-[38px] rounded-xl bg-white/[0.06] hover:bg-white/[0.1] flex items-center justify-center text-zinc-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <button
          type="button"
          disabled={busyId !== null}
          onClick={handleCopy}
          className="w-full min-h-[46px] px-4 rounded-2xl bg-[#09090D] hover:bg-white/[0.05] border border-white/[0.08] flex items-center justify-between text-xs font-semibold text-white transition-colors"
        >
          <span className="flex items-center gap-2.5">
            <Copy className="w-4 h-4 text-[#9670FF]" />
            Copy Post Caption &amp; Handle
          </span>
          {busyId === 'copy' && <Loader2 className="w-4 h-4 animate-spin text-[#9670FF]" />}
        </button>

        {error && (
          <div className="rounded-xl bg-red-500/10 border border-red-500/25 px-3 py-2 text-xs text-red-200">
            {error}
          </div>
        )}

        <div className="text-[11px] font-medium uppercase tracking-wider text-[#8A869B]">
          Send to a Friend in CHATX
        </div>

        {friends.length === 0 ? (
          <div className="py-6 text-center text-xs text-[#A09CB0] rounded-2xl bg-[#09090D] border border-white/[0.06]">
            Add friends to share posts directly into a private chat.
          </div>
        ) : (
          <div className="overflow-y-auto divide-y divide-white/[0.06] -mx-1 px-1">
            {friends.map((f) => (
              <div key={f.id} className="flex items-center justify-between gap-3 py-2.5 px-1">
                <div className="flex items-center gap-2.5 min-w-0">
                  <UserAvatar src={f.avatarUrl} name={f.displayName} size="sm" shape="circle" isOnline={f.isOnline} showPresence />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate flex items-center gap-1">
                      <span className="truncate">{f.displayName}</span>
                      {f.isVerified && <VerifiedBadge size="xs" />}
                    </div>
                    <div className="text-[11px] text-[#A09CB0] truncate">@{f.username}</div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => handleSendToFriend(f)}
                  className="min-h-[36px] px-3.5 rounded-xl bg-[#9670FF] hover:bg-[#8459FC] disabled:opacity-50 text-xs font-semibold text-white flex items-center gap-1.5 shrink-0"
                >
                  {busyId === f.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3 h-3" />}
                  Send
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface PostDetailModalProps {
  postId: string;
  initialPost?: SocialPostItem | null;
  currentUserId: string;
  friends: PublicUser[];
  onClose: () => void;
  onViewProfile: (userId: string) => void;
  onPostUpdated: (post: SocialPostItem) => void;
  onPostDeleted: (postId: string) => void;
  onUserBlocked?: (userId: string) => void;
}

export function PostDetailModal({
  postId,
  initialPost = null,
  currentUserId,
  friends,
  onClose,
  onViewProfile,
  onPostUpdated,
  onPostDeleted,
  onUserBlocked,
}: PostDetailModalProps) {
  const [post, setPost] = useState<SocialPostItem | null>(initialPost);
  const [comments, setComments] = useState<SocialCommentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [commentText, setCommentText] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [likeBusy, setLikeBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [showShareSheet, setShowShareSheet] = useState(false);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<{
    type: 'post' | 'comment';
    id: string;
    userId?: string;
    username?: string;
  } | null>(null);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getSocialPostDetail(postId);
      setPost(res.post);
      setComments(res.comments);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load post.');
    } finally {
      setLoading(false);
    }
  }, [postId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handleToggleLike = async () => {
    if (!post || likeBusy) return;
    setLikeBusy(true);
    try {
      const res = await api.toggleSocialPostLike(post.id);
      const updated = { ...post, isLikedByMe: res.liked, likesCount: res.likesCount };
      setPost(updated);
      onPostUpdated(updated);
    } finally {
      setLikeBusy(false);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!post || submittingComment) return;
    const trimmed = commentText.trim();
    if (!trimmed) return;
    setSubmittingComment(true);
    try {
      const res = await api.addSocialPostComment(post.id, trimmed);
      setComments((prev) => [...prev, res.comment]);
      setCommentText('');
      const updated = { ...post, commentsCount: res.commentsCount };
      setPost(updated);
      onPostUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to post comment.');
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    if (!post) return;
    try {
      const res = await api.deleteSocialComment(commentId);
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      const updated = { ...post, commentsCount: res.commentsCount };
      setPost(updated);
      onPostUpdated(updated);
    } catch {
      // ignore
    }
  };

  const handleDeletePost = async () => {
    if (!post || deleting) return;
    setDeleting(true);
    try {
      await api.deleteSocialPost(post.id);
      onPostDeleted(post.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete post.');
      setDeleting(false);
    }
  };

  const handleBlockAuthor = async () => {
    if (!post) return;
    setShowMenu(false);
    await api.blockUser(post.author.id).catch(() => {});
    onUserBlocked?.(post.author.id);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-2xl rounded-t-3xl sm:rounded-3xl bg-[#17151F] border border-white/[0.1] max-h-[94dvh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 h-14 border-b border-white/[0.07] shrink-0">
          {post ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onViewProfile(post.author.id);
              }}
              className="flex items-center gap-2.5 min-w-0 text-left"
            >
              <StoryRingAvatar
                src={post.author.avatarUrl}
                name={post.author.displayName}
                size="sm"
                hasActiveStory={post.author.hasActiveStory}
                hasUnviewedStory={post.author.hasUnviewedStory}
              />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-white truncate flex items-center gap-1.5">
                  <span className="truncate">{post.author.displayName}</span>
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
              </div>
            </button>
          ) : (
            <span className="text-sm font-semibold text-white">Post</span>
          )}

          <div className="flex items-center gap-1.5">
            {post && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowMenu((v) => !v)}
                  aria-label="Post options"
                  className="min-w-[38px] min-h-[38px] rounded-xl hover:bg-white/[0.08] flex items-center justify-center text-zinc-300"
                >
                  <MoreVertical className="w-4 h-4" />
                </button>
                {showMenu && (
                  <div className="absolute right-0 top-10 z-30 w-44 rounded-2xl bg-[#0E0D14] border border-white/[0.12] shadow-2xl p-1.5 space-y-1">
                    {post.canDelete && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowMenu(false);
                          setConfirmDelete(true);
                        }}
                        className="w-full min-h-[38px] px-3 rounded-xl text-left text-xs font-medium text-red-300 hover:bg-red-500/15 flex items-center gap-2"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete Post
                      </button>
                    )}
                    {post.authorId !== currentUserId && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setShowMenu(false);
                            setReportTarget({
                              type: 'post',
                              id: post.id,
                              userId: post.author.id,
                              username: post.author.username,
                            });
                          }}
                          className="w-full min-h-[38px] px-3 rounded-xl text-left text-xs font-medium text-zinc-200 hover:bg-white/[0.06] flex items-center gap-2"
                        >
                          <Flag className="w-3.5 h-3.5 text-amber-400" />
                          Report Post
                        </button>
                        <button
                          type="button"
                          onClick={handleBlockAuthor}
                          className="w-full min-h-[38px] px-3 rounded-xl text-left text-xs font-medium text-red-300 hover:bg-red-500/15 flex items-center gap-2"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          Block @{post.author.username}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close post detail"
              className="min-w-[38px] min-h-[38px] rounded-xl bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-zinc-300"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {loading && !post ? (
            <div className="py-12 flex items-center justify-center text-xs text-[#A09CB0] gap-2">
              <Loader2 className="w-5 h-5 animate-spin text-[#9670FF]" />
              Loading post…
            </div>
          ) : error && !post ? (
            <div className="py-10 text-center space-y-2">
              <div className="text-sm font-semibold text-white">Post Unavailable</div>
              <p className="text-xs text-[#A09CB0]">{error}</p>
            </div>
          ) : (
            post && (
              <>
                {confirmDelete && (
                  <div className="rounded-2xl bg-red-500/10 border border-red-500/30 p-3.5 flex items-center justify-between gap-3">
                    <span className="text-xs text-red-200 font-medium">
                      Permanently delete this post from CHATX?
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={() => setConfirmDelete(false)}
                        className="px-3 py-1.5 rounded-xl bg-white/[0.08] text-xs text-zinc-200"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={handleDeletePost}
                        className="px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-500 text-xs font-semibold text-white flex items-center gap-1"
                      >
                        {deleting && <Loader2 className="w-3 h-3 animate-spin" />}
                        Delete
                      </button>
                    </div>
                  </div>
                )}

                <div className="rounded-2xl overflow-hidden bg-[#09090D] border border-white/[0.07] flex items-center justify-center">
                  <SecureMedia
                    mediaUrl={post.mediaUrl}
                    mediaName={post.mediaName}
                    mediaSize={post.mediaSize}
                    kind="image"
                  />
                </div>

                {post.caption && (
                  <p className="text-sm text-zinc-100 leading-relaxed whitespace-pre-wrap break-words">
                    {post.caption}
                  </p>
                )}

                {/* Actions bar */}
                <div className="flex items-center gap-2 pt-1 pb-2 border-b border-white/[0.07]">
                  <button
                    type="button"
                    disabled={likeBusy}
                    onClick={handleToggleLike}
                    className={`min-h-[42px] px-3.5 rounded-2xl border text-xs font-semibold flex items-center gap-2 transition-colors ${
                      post.isLikedByMe
                        ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                        : 'bg-[#09090D] border-white/[0.08] text-zinc-300 hover:text-white'
                    }`}
                  >
                    <Heart className={`w-4 h-4 ${post.isLikedByMe ? 'fill-rose-400 text-rose-400' : ''}`} />
                    <span className="tabular-nums">{post.likesCount}</span>
                  </button>

                  <div className="min-h-[42px] px-3.5 rounded-2xl bg-[#09090D] border border-white/[0.08] text-xs font-semibold text-zinc-300 flex items-center gap-2">
                    <MessageCircle className="w-4 h-4 text-[#9670FF]" />
                    <span className="tabular-nums">{post.commentsCount}</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowShareSheet(true)}
                    className="min-h-[42px] px-3.5 rounded-2xl bg-[#09090D] hover:bg-white/[0.05] border border-white/[0.08] text-xs font-semibold text-zinc-300 hover:text-white flex items-center gap-2 transition-colors"
                  >
                    <Share2 className="w-4 h-4 text-[#9670FF]" />
                    <span className="tabular-nums">{post.sharesCount}</span>
                  </button>

                  {shareNote && (
                    <span className="ml-auto text-[11px] text-emerald-300 flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" />
                      {shareNote}
                    </span>
                  )}
                </div>

                {/* Comments */}
                <div className="space-y-3">
                  <div className="text-xs font-semibold text-[#A09CB0]">
                    Comments ({comments.length})
                  </div>

                  {comments.length === 0 ? (
                    <div className="py-5 text-center text-xs text-[#8A869B]">
                      No comments yet. Start the conversation below.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {comments.map((c) => (
                        <div
                          key={c.id}
                          className="rounded-2xl bg-[#09090D] border border-white/[0.06] px-3.5 py-2.5 flex items-start justify-between gap-2.5"
                        >
                          <div className="flex items-start gap-2.5 min-w-0">
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onViewProfile(c.author.id);
                              }}
                              className="shrink-0 mt-0.5"
                            >
                              <UserAvatar
                                src={c.author.avatarUrl}
                                name={c.author.displayName}
                                size="xs"
                                shape="circle"
                              />
                            </button>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onClose();
                                    onViewProfile(c.author.id);
                                  }}
                                  className="text-xs font-semibold text-white hover:underline"
                                >
                                  {c.author.displayName}
                                </button>
                                {c.author.isVerified && <VerifiedBadge size="xs" />}
                                <span className="text-[11px] text-[#8A869B]">
                                  {formatShortTime(c.createdAt)}
                                </span>
                              </div>
                              <p className="text-xs text-zinc-200 mt-1 leading-relaxed break-words">
                                {c.content}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {c.canDelete && (
                              <button
                                type="button"
                                onClick={() => handleDeleteComment(c.id)}
                                aria-label="Delete comment"
                                className="p-1.5 rounded-lg text-[#8A869B] hover:text-red-300 hover:bg-red-500/10"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {c.authorId !== currentUserId && (
                              <button
                                type="button"
                                onClick={() =>
                                  setReportTarget({
                                    type: 'comment',
                                    id: c.id,
                                    userId: c.author.id,
                                    username: c.author.username,
                                  })
                                }
                                aria-label="Report comment"
                                className="p-1.5 rounded-lg text-[#8A869B] hover:text-amber-300 hover:bg-amber-500/10"
                              >
                                <Flag className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )
          )}
        </div>

        {/* Add Comment Input */}
        {post && (
          <form
            onSubmit={handleAddComment}
            className="p-3 sm:px-5 border-t border-white/[0.07] bg-[#13111A] flex items-center gap-2 shrink-0"
          >
            <input
              type="text"
              maxLength={500}
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder="Write a comment…"
              className="flex-1 h-11 rounded-2xl bg-[#09090D] border border-white/[0.1] px-3.5 text-sm text-white placeholder:text-[#8A869B] focus:outline-none focus:border-[#9670FF]"
            />
            <button
              type="submit"
              disabled={!commentText.trim() || submittingComment}
              className="min-w-[44px] h-11 px-4 rounded-2xl bg-[#9670FF] hover:bg-[#8459FC] disabled:opacity-45 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              {submittingComment ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            </button>
          </form>
        )}
      </div>

      {showShareSheet && post && (
        <SharePostSheet
          post={post}
          friends={friends}
          onClose={() => setShowShareSheet(false)}
          onShared={(sharesCount, feedbackText) => {
            const updated = { ...post, sharesCount };
            setPost(updated);
            onPostUpdated(updated);
            setShareNote(feedbackText);
            setTimeout(() => setShareNote(null), 2600);
          }}
        />
      )}

      {reportTarget && (
        <ReportContentModal
          targetType={reportTarget.type}
          targetId={reportTarget.id}
          targetUserId={reportTarget.userId}
          targetUsername={reportTarget.username}
          onClose={() => setReportTarget(null)}
          onSubmitted={(blocked) => {
            if (blocked && reportTarget.userId) {
              onUserBlocked?.(reportTarget.userId);
              onClose();
            }
          }}
        />
      )}
    </div>
  );
}

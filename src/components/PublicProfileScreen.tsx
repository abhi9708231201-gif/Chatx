import { useCallback, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  Ban,
  Check,
  ChevronRight,
  Clock,
  Copy,
  Flag,
  Grid3X3,
  Loader2,
  Lock,
  MessageSquare,
  MoreVertical,
  ShieldOff,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  PREMIUM_THEMES,
  type PublicProfileFriendItem,
  type PublicUser,
  type PublicUserProfile,
  type SocialPostItem,
  type StoryTrayGroup,
} from '../types';
import { formatShortTime } from './HomeScreen';
import { PostDetailModal } from './PostDetailModal';
import { UserAvatar } from './SecureMedia';
import { ProfilePhotoGrid, ReportContentModal } from './SocialComposers';
import { StoryViewerModal } from './StoryViewerModal';
import { FounderBadge, VerifiedBadge } from './VerificationBadge';

interface PublicProfileScreenProps {
  targetUserId: string;
  currentUserId: string;
  friends: PublicUser[];
  syncTick: number;
  onBack: () => void;
  onSelectUser: (userId: string) => void;
  onOpenChat: (peerId: string) => Promise<void> | void;
  onEditSelfProfile: () => void;
  onFriendsChanged: () => Promise<void>;
}

export function PublicProfileScreen({
  targetUserId,
  currentUserId,
  friends,
  syncTick,
  onBack,
  onSelectUser,
  onOpenChat,
  onEditSelfProfile,
  onFriendsChanged,
}: PublicProfileScreenProps) {
  const [profile, setProfile] = useState<PublicUserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [openingChat, setOpeningChat] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [showSafetyMenu, setShowSafetyMenu] = useState(false);

  // Clickable Friends List modal state
  const [showFriendsModal, setShowFriendsModal] = useState(false);
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [friendsList, setFriendsList] = useState<PublicProfileFriendItem[]>([]);
  const [friendsError, setFriendsError] = useState<string | null>(null);

  // Profile Gallery & Stories & Reporting state
  const [activeSubTab, setActiveSubTab] = useState<'overview' | 'posts'>('overview');
  const [posts, setPosts] = useState<SocialPostItem[]>([]);
  const [postsLoading, setPostsLoading] = useState(false);
  const [canViewPosts, setCanViewPosts] = useState(true);
  const [selectedPost, setSelectedPost] = useState<SocialPostItem | null>(null);
  const [storyGroups, setStoryGroups] = useState<StoryTrayGroup[] | null>(null);
  const [showReportUser, setShowReportUser] = useState(false);

  const loadUserPosts = useCallback(async () => {
    setPostsLoading(true);
    try {
      const res = await api.getUserPosts(targetUserId);
      setPosts(res.posts);
      setCanViewPosts(res.canViewPosts);
    } catch {
      setPosts([]);
    } finally {
      setPostsLoading(false);
    }
  }, [targetUserId]);

  const loadProfile = useCallback(async (showSpinner = false) => {
    if (showSpinner) {
      setLoading(true);
      setLoadError(null);
    }
    try {
      const res = await api.getUserProfile(targetUserId);
      setProfile(res.profile);
      setCanViewPosts(res.profile.canViewPosts);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load user profile.');
    } finally {
      if (showSpinner) {
        setLoading(false);
      }
    }
  }, [targetUserId]);

  useEffect(() => {
    setProfile(null);
    setFeedback(null);
    setShowSafetyMenu(false);
    setShowFriendsModal(false);
    setFriendsList([]);
    setFriendsError(null);
    setActiveSubTab('overview');
    setPosts([]);
    setSelectedPost(null);
    setStoryGroups(null);
    setShowReportUser(false);
    void loadProfile(true);
    void loadUserPosts();
  }, [targetUserId, loadProfile, loadUserPosts]);

  // Refresh cleanly whenever real-time friend/profile events happen
  useEffect(() => {
    if (syncTick > 0) {
      void loadProfile(false);
      void loadUserPosts();
    }
  }, [syncTick, loadProfile, loadUserPosts]);

  const handleOpenProfileStory = async () => {
    if (!profile || !profile.hasActiveStory) return;
    try {
      const res = await api.getUserStories(profile.id);
      if (res.stories.length === 0) return;
      setStoryGroups([
        {
          author: res.author,
          stories: res.stories,
          hasUnviewed: profile.hasUnviewedStory,
          isSelf: profile.isSelf,
          latestCreatedAt: res.stories[res.stories.length - 1].createdAt,
        },
      ]);
    } catch {
      // ignore if story just expired
    }
  };

  const handleOpenFriendsList = async () => {
    if (!profile) return;
    setShowFriendsModal(true);
    setFriendsError(null);

    if (!profile.canViewFriendsList) {
      setFriendsList([]);
      setFriendsLoading(false);
      setFriendsError(
        profile.isBlockedByMe
          ? 'Unblock this user to inspect their profile.'
          : profile.friendsListVisibility === 'friends'
          ? `Only approved friends can view @${profile.username}'s friends list.`
          : `@${profile.username} keeps their friends list private.`
      );
      return;
    }

    setFriendsLoading(true);
    try {
      const res = await api.getUserFriends(profile.id);
      setFriendsList(res.friends);
    } catch (err) {
      setFriendsList([]);
      setFriendsError(err instanceof Error ? err.message : 'Unable to load friends list.');
    } finally {
      setFriendsLoading(false);
    }
  };

  const handleSendFriendRequest = async () => {
    if (!profile || actionBusy) return;
    setActionBusy(true);
    setFeedback(null);
    try {
      const res = await api.sendFriendRequest(profile.id);
      if (res.status === 'accepted') {
        setFeedback({ type: 'ok', text: `You and ${profile.displayName} are now friends.` });
      } else {
        setFeedback({ type: 'ok', text: 'Friend request sent.' });
      }
      await Promise.all([loadProfile(false), onFriendsChanged()]);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to send friend request.' });
      await loadProfile(false);
    } finally {
      setActionBusy(false);
    }
  };

  const handleRespondRequest = async (requestId: string, action: 'accept' | 'reject' | 'cancel') => {
    if (!profile || actionBusy) return;
    setActionBusy(true);
    setFeedback(null);
    try {
      await api.respondFriendRequest(requestId, action);
      if (action === 'accept') {
        setFeedback({ type: 'ok', text: `Friend request accepted. You can now message ${profile.displayName}.` });
      } else if (action === 'cancel') {
        setFeedback({ type: 'ok', text: 'Friend request cancelled.' });
      } else {
        setFeedback({ type: 'ok', text: 'Friend request declined.' });
      }
      await Promise.all([loadProfile(false), onFriendsChanged()]);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to complete action.' });
      await loadProfile(false);
    } finally {
      setActionBusy(false);
    }
  };

  const handleMessageClick = async () => {
    if (!profile || openingChat) return;
    setOpeningChat(true);
    setFeedback(null);
    try {
      await onOpenChat(profile.id);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to open chat.' });
    } finally {
      setOpeningChat(false);
    }
  };

  const handleRemoveFriend = async () => {
    if (!profile || actionBusy) return;
    setShowSafetyMenu(false);
    setActionBusy(true);
    setFeedback(null);
    try {
      await api.removeFriend(profile.id);
      setFeedback({ type: 'ok', text: `Removed ${profile.displayName} from your friends.` });
      await Promise.all([loadProfile(false), onFriendsChanged()]);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to remove friend.' });
    } finally {
      setActionBusy(false);
    }
  };

  const handleBlockToggle = async () => {
    if (!profile || actionBusy) return;
    setShowSafetyMenu(false);
    setActionBusy(true);
    setFeedback(null);
    try {
      if (profile.isBlockedByMe) {
        await api.unblockUser(profile.id);
        setFeedback({ type: 'ok', text: `Unblocked ${profile.displayName}.` });
      } else {
        await api.blockUser(profile.id);
        setFeedback({ type: 'ok', text: `Blocked ${profile.displayName}.` });
      }
      await Promise.all([loadProfile(false), onFriendsChanged()]);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to update block status.' });
    } finally {
      setActionBusy(false);
    }
  };

  const themeObj =
    (profile &&
      PREMIUM_THEMES.find((t) => t.id === (profile.isVerified ? profile.profileTheme : 'default'))) ||
    PREMIUM_THEMES[0];

  return (
    <div className="fixed inset-0 z-40 bg-[#09090D] flex flex-col">
      {/* Minimalist Sticky Header */}
      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 px-4 sm:px-6 h-14 bg-[#09090D]/90 backdrop-blur-md border-b border-white/[0.06] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Go back"
            className="min-w-[44px] min-h-[44px] -ml-2 rounded-xl flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/[0.06] active:scale-[0.96] transition-all"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <span className="text-sm font-semibold text-white truncate">
            {profile ? `@${profile.username}` : 'Profile'}
          </span>
        </div>

        {profile && !profile.isSelf && (
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowSafetyMenu((v) => !v)}
              aria-label="Profile options"
              className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/[0.06] transition-colors"
            >
              <MoreVertical className="w-5 h-5" />
            </button>

            {showSafetyMenu && (
              <>
                <div
                  className="fixed inset-0 z-20"
                  aria-hidden="true"
                  onClick={() => setShowSafetyMenu(false)}
                />
                <div className="absolute right-0 top-12 z-30 w-52 rounded-2xl bg-[#17151F] border border-white/[0.1] shadow-2xl p-1.5 space-y-1">
                  {profile.isFriend && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={handleRemoveFriend}
                      className="w-full min-h-[42px] px-3 rounded-xl text-left text-xs font-medium text-zinc-200 hover:bg-white/[0.06] flex items-center gap-2.5 transition-colors"
                    >
                      <UserMinus className="w-4 h-4 text-zinc-400" />
                      Remove Friend
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setShowSafetyMenu(false);
                      setShowReportUser(true);
                    }}
                    className="w-full min-h-[42px] px-3 rounded-xl text-left text-xs font-medium text-zinc-200 hover:bg-white/[0.06] flex items-center gap-2.5 transition-colors"
                  >
                    <Flag className="w-4 h-4 text-amber-400" />
                    Report User
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={handleBlockToggle}
                    className={`w-full min-h-[42px] px-3 rounded-xl text-left text-xs font-medium flex items-center gap-2.5 transition-colors ${
                      profile.isBlockedByMe
                        ? 'text-zinc-200 hover:bg-white/[0.06]'
                        : 'text-red-300 hover:bg-red-500/15'
                    }`}
                  >
                    {profile.isBlockedByMe ? (
                      <>
                        <ShieldOff className="w-4 h-4 text-[#9670FF]" />
                        Unblock User
                      </>
                    ) : (
                      <>
                        <Ban className="w-4 h-4 text-red-400" />
                        Block User
                      </>
                    )}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </header>

      {/* Main Profile Body */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-7">
        {loading ? (
          <div className="max-w-lg mx-auto pt-8 flex flex-col items-center space-y-5 animate-pulse">
            <div className="w-28 h-28 rounded-full bg-[#17151F] border border-white/[0.06]" />
            <div className="space-y-2.5 flex flex-col items-center">
              <div className="h-6 w-44 rounded-lg bg-[#17151F]" />
              <div className="h-4 w-32 rounded-lg bg-[#17151F]" />
            </div>
            <div className="h-11 w-36 rounded-2xl bg-[#17151F]" />
            <div className="w-full h-24 rounded-2xl bg-[#17151F]" />
            <div className="w-full h-12 rounded-2xl bg-[#17151F]" />
          </div>
        ) : loadError || !profile ? (
          <div className="max-w-md mx-auto pt-12 text-center space-y-4">
            <div className="w-14 h-14 rounded-full bg-[#17151F] border border-white/[0.08] flex items-center justify-center text-[#9670FF] mx-auto">
              <Users className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-bold text-white">Profile Unavailable</h2>
            <p className="text-sm text-[#A09CB0] leading-relaxed">
              {loadError || 'This profile could not be loaded.'}
            </p>
            <button
              type="button"
              onClick={onBack}
              className="min-h-[44px] px-5 rounded-2xl bg-[#17151F] hover:bg-[#1E1B29] border border-white/[0.09] text-sm font-semibold text-white transition-colors"
            >
              Return Back
            </button>
          </div>
        ) : (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="max-w-lg mx-auto w-full flex flex-col items-center text-center space-y-6 pb-8"
          >
            {/* 1. Circular Profile Picture with Story Ring */}
            <div className="relative">
              <button
                type="button"
                disabled={!profile.hasActiveStory}
                onClick={handleOpenProfileStory}
                aria-label={profile.hasActiveStory ? `View ${profile.displayName}'s story` : undefined}
                className={`rounded-full p-1 transition-all ${
                  profile.hasUnviewedStory
                    ? 'bg-gradient-to-tr from-[#9670FF] via-fuchsia-500 to-violet-300 p-[3px] shadow-[0_0_24px_-4px_rgba(150,112,255,0.7)] cursor-pointer active:scale-[0.97]'
                    : profile.hasActiveStory
                    ? 'ring-2 ring-white/30 ring-offset-4 ring-offset-[#09090D] cursor-pointer active:scale-[0.97]'
                    : profile.isVerified && themeObj.id !== 'default'
                    ? themeObj.avatarRingClass
                    : profile.isVerified
                    ? 'ring-2 ring-[#9670FF]/60 ring-offset-4 ring-offset-[#09090D]'
                    : 'ring-1 ring-white/[0.14]'
                } ${!profile.hasActiveStory ? 'cursor-default' : ''}`}
              >
                <div className={profile.hasUnviewedStory ? 'rounded-full bg-[#09090D] p-[3px]' : ''}>
                  <UserAvatar
                    src={profile.avatarUrl}
                    name={profile.displayName}
                    size="xxl"
                    shape="circle"
                    isOnline={profile.isOnline}
                    showPresence={!profile.isBlockedByMe}
                  />
                </div>
              </button>
            </div>

            {/* 2. User Information */}
            <div className="space-y-1.5 min-w-0 max-w-full">
              <div className="flex items-center justify-center gap-2 flex-wrap">
                <h1 className="text-2xl font-bold tracking-tight text-white break-words">
                  {profile.displayName}
                </h1>
                {profile.isVerified && <VerifiedBadge size="md" />}
                {profile.isFounder && <FounderBadge />}
              </div>

              <div className="flex items-center justify-center gap-2 flex-wrap text-sm">
                <span className={profile.isVerified ? 'text-sky-300 font-medium' : 'text-[#A09CB0]'}>
                  @{profile.username}
                </span>
                <span className="text-white/20" aria-hidden="true">
                  ·
                </span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(profile.chatxId).catch(() => {});
                    setCopiedId(true);
                    setTimeout(() => setCopiedId(false), 1800);
                  }}
                  title="Copy CHATX ID"
                  className="inline-flex items-center gap-1.5 font-mono text-xs text-[#A09CB0] hover:text-white transition-colors py-0.5"
                >
                  <span>{profile.chatxId}</span>
                  {copiedId ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3 h-3 opacity-70" />
                  )}
                </button>
              </div>

              {!profile.isBlockedByMe && (profile.isOnline || profile.lastSeenAt) && (
                <div className="pt-0.5 text-xs text-[#8A869B]">
                  {profile.isOnline ? (
                    <span className="text-emerald-400 font-medium">Online now</span>
                  ) : (
                    <span>Last active {formatShortTime(profile.lastSeenAt)}</span>
                  )}
                </div>
              )}
            </div>

            {/* 3. Clickable Friends Count */}
            <button
              type="button"
              onClick={handleOpenFriendsList}
              className="min-h-[46px] px-5 py-2.5 rounded-2xl bg-[#17151F] hover:bg-[#1E1B29] border border-white/[0.08] hover:border-[#9670FF]/45 inline-flex items-center gap-3 active:scale-[0.98] transition-all"
            >
              <Users className="w-4 h-4 text-[#9670FF] shrink-0" />
              <span className="text-base font-bold text-white tabular-nums">{profile.friendsCount}</span>
              <span className="text-sm font-medium text-[#A09CB0]">
                {profile.friendsCount === 1 ? 'Friend' : 'Friends'}
              </span>
              {!profile.canViewFriendsList ? (
                <Lock className="w-3.5 h-3.5 text-[#8A869B]" aria-label="Friends list restricted" />
              ) : (
                <ChevronRight className="w-4 h-4 text-[#8A869B]" />
              )}
            </button>

            {/* 4. Multi-line Bio */}
            <div className="w-full rounded-2xl bg-[#17151F] border border-white/[0.07] p-4 sm:p-5 text-left">
              <div className="text-[11px] font-medium uppercase tracking-wider text-[#8A869B] mb-1.5">
                Bio
              </div>
              {profile.isBlockedByMe ? (
                <p className="text-sm text-[#8A869B]">You have blocked this user.</p>
              ) : profile.bio ? (
                <p className="text-sm text-zinc-200 leading-relaxed whitespace-pre-wrap break-words">
                  {profile.bio}
                </p>
              ) : (
                <p className="text-sm text-[#8A869B]">No bio added yet.</p>
              )}
            </div>

            {feedback && (
              <div
                className={`w-full rounded-2xl px-4 py-3 text-xs border text-left ${
                  feedback.type === 'ok'
                    ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-200'
                    : 'bg-red-500/10 border-red-500/25 text-red-200'
                }`}
              >
                {feedback.text}
              </div>
            )}

            {/* 5. Primary Action Button (+ Add Friend -> Request Sent -> Message) */}
            <div className="w-full space-y-2.5 pt-1">
              {profile.isSelf ? (
                <button
                  type="button"
                  onClick={onEditSelfProfile}
                  className="w-full min-h-[50px] rounded-2xl bg-[#17151F] hover:bg-[#1E1B29] border border-white/[0.1] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
                >
                  Edit Your Profile
                </button>
              ) : profile.isBlockedByMe ? (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={handleBlockToggle}
                  className="w-full min-h-[50px] rounded-2xl bg-[#17151F] hover:bg-[#1E1B29] border border-white/[0.12] disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all"
                >
                  {actionBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldOff className="w-4 h-4 text-[#9670FF]" />}
                  Unblock User
                </button>
              ) : profile.isFriend ? (
                <button
                  type="button"
                  disabled={openingChat}
                  onClick={handleMessageClick}
                  className="w-full min-h-[52px] rounded-2xl bg-[#9670FF] hover:bg-[#8459FC] disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-lg shadow-[#9670FF]/20 active:scale-[0.99] transition-all"
                >
                  {openingChat ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <MessageSquare className="w-4 h-4" />
                  )}
                  Message
                </button>
              ) : profile.incomingRequestId ? (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleRespondRequest(profile.incomingRequestId!, 'accept')}
                    className="w-full min-h-[52px] rounded-2xl bg-[#9670FF] hover:bg-[#8459FC] disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-lg shadow-[#9670FF]/20 active:scale-[0.99] transition-all"
                  >
                    {actionBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                    Accept Friend Request
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleRespondRequest(profile.incomingRequestId!, 'reject')}
                    className="w-full min-h-[44px] rounded-2xl bg-[#17151F] hover:bg-[#1E1B29] border border-white/[0.08] disabled:opacity-50 text-zinc-300 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                    Decline Request
                  </button>
                </div>
              ) : profile.outgoingRequestId ? (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled
                    className="w-full min-h-[52px] rounded-2xl bg-[#17151F] border border-[#9670FF]/45 text-[#B89EFF] text-sm font-semibold flex items-center justify-center gap-2 cursor-default"
                  >
                    <Clock className="w-4 h-4" />
                    Request Sent
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleRespondRequest(profile.outgoingRequestId!, 'cancel')}
                    className="w-full min-h-[44px] rounded-2xl bg-white/[0.04] hover:bg-red-500/15 border border-white/[0.07] hover:border-red-500/30 disabled:opacity-50 text-zinc-300 hover:text-red-200 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
                  >
                    {actionBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <X className="w-3.5 h-3.5" />}
                    Cancel Pending Request
                  </button>
                </div>
              ) : !profile.acceptsRequests ? (
                <div className="w-full min-h-[50px] rounded-2xl bg-[#17151F] border border-white/[0.07] text-[#8A869B] text-xs font-medium flex items-center justify-center gap-2 px-4">
                  <Lock className="w-3.5 h-3.5" />
                  This user is not accepting friend requests right now
                </div>
              ) : (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={handleSendFriendRequest}
                  className="w-full min-h-[52px] rounded-2xl bg-[#9670FF] hover:bg-[#8459FC] disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-lg shadow-[#9670FF]/20 active:scale-[0.99] transition-all"
                >
                  {actionBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <UserPlus className="w-4 h-4" />
                  )}
                  + Add Friend
                </button>
              )}
            </div>

            {/* Segmented Tabs: Overview | Posts (3-column gallery) */}
            {!profile.isBlockedByMe && (
              <div className="w-full space-y-4 pt-2">
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#17151F] border border-white/[0.07]">
                  <button
                    type="button"
                    onClick={() => setActiveSubTab('overview')}
                    className={`min-h-[42px] rounded-xl text-xs font-semibold transition-colors ${
                      activeSubTab === 'overview'
                        ? 'bg-[#9670FF] text-white shadow'
                        : 'text-[#A09CB0] hover:text-white'
                    }`}
                  >
                    Overview
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveSubTab('posts')}
                    className={`min-h-[42px] rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                      activeSubTab === 'posts'
                        ? 'bg-[#9670FF] text-white shadow'
                        : 'text-[#A09CB0] hover:text-white'
                    }`}
                  >
                    <Grid3X3 className="w-3.5 h-3.5" />
                    <span>Posts</span>
                    <span className="tabular-nums opacity-85">({profile.postsCount})</span>
                  </button>
                </div>

                {activeSubTab === 'overview' ? (
                  <div className="rounded-2xl bg-[#17151F] border border-white/[0.07] p-4 flex items-center justify-between text-left text-xs text-[#A09CB0]">
                    <span>
                      Account visibility:{' '}
                      <strong className="text-white">
                        {profile.accountPrivacy === 'private' ? 'Private (Friends Only)' : 'Public'}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveSubTab('posts')}
                      className="text-[#9670FF] hover:underline font-semibold"
                    >
                      View gallery →
                    </button>
                  </div>
                ) : (
                  <ProfilePhotoGrid
                    posts={posts}
                    loading={postsLoading}
                    lockedMessage={
                      !canViewPosts
                        ? `Add @${profile.username} as a friend to view their posts and photo gallery.`
                        : null
                    }
                    emptyTitle="No posts yet"
                    emptySubtitle={`@${profile.username} hasn't shared any photos yet.`}
                    onSelectPost={(p) => setSelectedPost(p)}
                  />
                )}
              </div>
            )}
          </motion.div>
        )}
      </div>

      {/* Clickable Friends List Sheet / Modal (Subject to Privacy Settings) */}
      {showFriendsModal && profile && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[#17151F] border border-white/[0.09] p-5 space-y-4 max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-white truncate">
                  {profile.displayName}&apos;s Friends
                </h3>
                <p className="text-xs text-[#A09CB0] tabular-nums">
                  {profile.friendsCount} {profile.friendsCount === 1 ? 'friend' : 'friends'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowFriendsModal(false)}
                aria-label="Close friends list"
                className="min-w-[40px] min-h-[40px] rounded-xl bg-white/[0.06] hover:bg-white/[0.1] flex items-center justify-center text-zinc-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {friendsLoading ? (
              <div className="py-10 flex flex-col items-center justify-center gap-2 text-xs text-[#A09CB0]">
                <Loader2 className="w-5 h-5 animate-spin text-[#9670FF]" />
                Loading friends…
              </div>
            ) : friendsError ? (
              <div className="py-8 px-4 text-center space-y-2.5 rounded-2xl bg-[#09090D] border border-white/[0.06]">
                <Lock className="w-6 h-6 text-[#9670FF] mx-auto" />
                <div className="text-sm font-semibold text-white">Friends List Private</div>
                <p className="text-xs text-[#A09CB0] leading-relaxed">{friendsError}</p>
              </div>
            ) : friendsList.length === 0 ? (
              <div className="py-8 px-4 text-center space-y-2 rounded-2xl bg-[#09090D] border border-white/[0.06]">
                <Users className="w-6 h-6 text-[#9670FF] mx-auto" />
                <div className="text-sm font-semibold text-white">No friends yet</div>
                <p className="text-xs text-[#A09CB0]">
                  @{profile.username} hasn&apos;t added any friends yet.
                </p>
              </div>
            ) : (
              <div className="overflow-y-auto divide-y divide-white/[0.06] -mx-1 px-1">
                {friendsList.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setShowFriendsModal(false);
                      onSelectUser(f.id);
                    }}
                    className="w-full flex items-center justify-between gap-3 py-3 px-2 rounded-xl hover:bg-white/[0.04] text-left transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <UserAvatar
                        src={f.avatarUrl}
                        name={f.displayName}
                        size="md"
                        shape="circle"
                        isOnline={f.isOnline}
                        showPresence
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white truncate flex items-center gap-1.5">
                          <span className="truncate">{f.displayName}</span>
                          {f.isVerified && <VerifiedBadge size="xs" />}
                          {f.isFounder && <FounderBadge compact />}
                        </div>
                        <div className="text-xs text-[#A09CB0] truncate">
                          @{f.username}
                          {f.isFriendWithViewer ? ' · Friend' : ''}
                        </div>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[#8A869B] shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {selectedPost && (
        <PostDetailModal
          postId={selectedPost.id}
          initialPost={selectedPost}
          currentUserId={currentUserId}
          friends={friends}
          onClose={() => setSelectedPost(null)}
          onViewProfile={(uid) => {
            setSelectedPost(null);
            if (uid !== targetUserId) onSelectUser(uid);
          }}
          onPostUpdated={(updated) => {
            setPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
          }}
          onPostDeleted={(deletedId) => {
            setPosts((prev) => prev.filter((p) => p.id !== deletedId));
            void loadProfile(false);
          }}
          onUserBlocked={() => {
            void onFriendsChanged();
            void loadProfile(false);
          }}
        />
      )}

      {storyGroups && storyGroups.length > 0 && (
        <StoryViewerModal
          groups={storyGroups}
          initialGroupIndex={0}
          currentUserId={currentUserId}
          onClose={() => setStoryGroups(null)}
          onViewProfile={(uid) => {
            setStoryGroups(null);
            if (uid !== targetUserId) onSelectUser(uid);
          }}
          onStoriesChanged={() => void loadProfile(false)}
        />
      )}

      {showReportUser && profile && (
        <ReportContentModal
          targetType="user"
          targetId={profile.id}
          targetUserId={profile.id}
          targetUsername={profile.username}
          onClose={() => setShowReportUser(false)}
          onSubmitted={(blocked) => {
            if (blocked) {
              void Promise.all([loadProfile(false), onFriendsChanged()]);
            }
          }}
        />
      )}
    </div>
  );
}

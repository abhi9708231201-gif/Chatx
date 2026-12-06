import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Bell,
  Check,
  ChevronRight,
  Compass,
  Copy,
  Megaphone,
  MessageSquare,
  MessageSquarePlus,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  Timer,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  CHATX_EMBLEM,
  type AnnouncementItem,
  type ConversationSummary,
  type FriendRequestItem,
  type MainTab,
  type MessageItem,
  type PublicUser,
  type SearchUserResult,
  type SelfUser,
} from '../types';
import { UserAvatar } from './SecureMedia';
import { FounderBadge, VerifiedBadge } from './VerificationBadge';

interface HomeScreenProps {
  user: SelfUser;
  conversations: ConversationSummary[];
  friends: PublicUser[];
  incomingRequests: FriendRequestItem[];
  announcements: AnnouncementItem[];
  loadingData: boolean;
  activeConversationId: string | null;
  onOpenChat: (peerId: string) => void;
  onViewProfile: (userId: string) => void;
  onNavigateTab: (tab: MainTab) => void;
  onTogglePin: (conversationId: string, currentlyPinned: boolean) => Promise<void>;
  onMarkAnnouncementRead: (announcementId: string) => Promise<void>;
  onRefreshHome: () => Promise<void>;
}

export function formatMessagePreview(msg: MessageItem | null): string {
  if (!msg) return 'Say hello to start your conversation';
  if (msg.deletedForAll) return 'Message deleted';
  switch (msg.type) {
    case 'image': {
      const label = msg.mediaQuality === 'hd' ? 'HD Photo' : 'Photo';
      return msg.content ? `${label}: ${msg.content}` : `Shared ${msg.mediaQuality === 'hd' ? 'an HD' : 'a'} photo`;
    }
    case 'video':
      return msg.content ? `Video: ${msg.content}` : 'Shared a video';
    case 'voice':
      return 'Voice message';
    case 'file':
      return msg.mediaName ? `File: ${msg.mediaName}` : 'Shared a document';
    case 'sticker':
      return 'Sent a sticker';
    default:
      return msg.content;
  }
}

export function formatShortTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function formatFullDate(iso?: string | null): string {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function HomeScreen({
  user,
  conversations,
  friends,
  incomingRequests,
  announcements,
  loadingData,
  activeConversationId,
  onOpenChat,
  onViewProfile,
  onNavigateTab,
  onTogglePin,
  onMarkAnnouncementRead,
  onRefreshHome,
}: HomeScreenProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [directoryResults, setDirectoryResults] = useState<SearchUserResult[]>([]);
  const [searchingDirectory, setSearchingDirectory] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [selectedAnnouncement, setSelectedAnnouncement] = useState<AnnouncementItem | null>(null);
  const [pinBusyId, setPinBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!showSearch || trimmed.length < 2) {
      setDirectoryResults([]);
      setSearchingDirectory(false);
      return;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      setSearchingDirectory(true);
      try {
        const res = await api.searchUsers(trimmed);
        if (active) setDirectoryResults(res.users);
      } catch {
        if (active) setDirectoryResults([]);
      } finally {
        if (active) setSearchingDirectory(false);
      }
    }, 220);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [searchQuery, showSearch]);

  // Pull-to-refresh mobile touch state
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const pullStartYRef = useRef<number | null>(null);
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const q = searchQuery.trim().toLowerCase();
  const filteredFriends = q
    ? friends.filter((f) => f.displayName.toLowerCase().includes(q) || f.username.toLowerCase().includes(q))
    : friends;

  // Sort friends so real online friends appear first
  const sortedFriends = [...filteredFriends].sort((a, b) => Number(b.isOnline) - Number(a.isOnline));
  const onlineFriendsCount = friends.filter((f) => f.isOnline).length;

  const sortByLatestMsg = (a: ConversationSummary, b: ConversationSummary) => {
    const aTime = a.lastMessage?.createdAt ?? a.updatedAt;
    const bTime = b.lastMessage?.createdAt ?? b.updatedAt;
    return bTime.localeCompare(aTime);
  };

  const filteredConversations = (
    q
      ? conversations.filter(
          (c) =>
            c.peer.displayName.toLowerCase().includes(q) ||
            c.peer.username.toLowerCase().includes(q) ||
            formatMessagePreview(c.lastMessage).toLowerCase().includes(q)
        )
      : conversations
  )
    .slice()
    .sort(sortByLatestMsg);

  const pinnedConversations = filteredConversations.filter((c) => Boolean(c.isPinned));
  const recentConversations = filteredConversations.filter((c) => !c.isPinned);

  const unreadConversations = conversations.filter((c) => c.unreadCount > 0);
  const totalUnreadMessages = unreadConversations.reduce((sum, c) => sum + c.unreadCount, 0);
  const unreadAnnouncements = announcements.filter((a) => !a.isRead);
  const totalNotifications = totalUnreadMessages + incomingRequests.length + unreadAnnouncements.length;

  const firstName = user.displayName.trim().split(/\s+/)[0] || user.displayName;
  const isOwnerAdmin = user.role === 'super_admin' && user.isFounder;

  const triggerRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await onRefreshHome();
    } finally {
      setRefreshing(false);
      setPullDistance(0);
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const el = scrollContainerRef.current;
    if (!el || el.scrollTop > 2 || refreshing) return;
    pullStartYRef.current = e.touches[0].clientY;
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (pullStartYRef.current === null || refreshing) return;
    const delta = e.touches[0].clientY - pullStartYRef.current;
    if (delta > 0 && delta < 110) {
      setPullDistance(Math.round(delta * 0.55));
    }
  };

  const handleTouchEnd = () => {
    if (pullStartYRef.current === null) return;
    pullStartYRef.current = null;
    if (pullDistance >= 42) {
      void triggerRefresh();
    } else {
      setPullDistance(0);
    }
  };

  const handlePinClick = async (conv: ConversationSummary) => {
    if (pinBusyId) return;
    setPinBusyId(conv.id);
    try {
      await onTogglePin(conv.id, Boolean(conv.isPinned));
    } finally {
      setPinBusyId(null);
    }
  };

  const handleOpenAnnouncement = (ann: AnnouncementItem) => {
    setSelectedAnnouncement(ann);
    if (!ann.isRead) {
      onMarkAnnouncementRead(ann.id).catch(() => {});
    }
  };

  const renderConversationRow = (conv: ConversationSummary) => {
    const isActive = conv.id === activeConversationId;
    const isPinned = Boolean(conv.isPinned);
    return (
      <div
        key={conv.id}
        className={`flex items-center gap-2 pr-2 transition-colors ${
          isActive ? 'bg-[#9670FF]/12' : 'hover:bg-white/[0.03]'
        }`}
      >
        <button
          type="button"
          onClick={() => onOpenChat(conv.peer.id)}
          className="flex-1 min-w-0 flex items-center gap-3.5 py-3.5 pl-4 pr-1 text-left min-h-[68px] active:scale-[0.99] transition-transform"
        >
          <UserAvatar
            src={conv.peer.avatarUrl}
            name={conv.peer.displayName}
            size="md"
            isOnline={conv.peer.isOnline}
            showPresence
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 flex items-center gap-1.5">
                <span className="text-sm font-semibold text-white truncate">@{conv.peer.username}</span>
                {conv.peer.isVerified && <VerifiedBadge size="xs" />}
                {conv.peer.isFounder && <FounderBadge compact />}
                {conv.disappearingSeconds > 0 && (
                  <Timer className="w-3.5 h-3.5 text-[#9670FF] shrink-0" aria-label="Disappearing messages on" />
                )}
              </div>
              <span className="text-xs text-[#8A869B] tabular-nums shrink-0">
                {formatShortTime(conv.lastMessage?.createdAt ?? conv.updatedAt)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 mt-1">
              <span
                className={`text-xs truncate ${
                  conv.unreadCount > 0 ? 'text-zinc-200 font-medium' : 'text-[#A09CB0]'
                }`}
              >
                {conv.lastMessage?.senderId === user.id ? 'You: ' : ''}
                {formatMessagePreview(conv.lastMessage)}
              </span>
              {conv.unreadCount > 0 && (
                <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#9670FF] text-white text-[11px] font-semibold flex items-center justify-center tabular-nums shrink-0">
                  {conv.unreadCount}
                </span>
              )}
            </div>
          </div>
        </button>

        <button
          type="button"
          disabled={pinBusyId === conv.id}
          onClick={() => handlePinClick(conv)}
          aria-label={isPinned ? `Unpin chat with @${conv.peer.username}` : `Pin chat with @${conv.peer.username}`}
          title={isPinned ? 'Unpin conversation' : 'Pin conversation'}
          className={`min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center transition-colors shrink-0 ${
            isPinned
              ? 'text-[#9670FF] hover:bg-[#9670FF]/15'
              : 'text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06]'
          }`}
        >
          {isPinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
        </button>
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full bg-[#09090D]">
      {/* Premium Sticky Header */}
      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 px-4 sm:px-5 h-14 bg-[#09090D]/90 backdrop-blur-md border-b border-white/[0.06] shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src={CHATX_EMBLEM}
            alt="CHATX logo"
            referrerPolicy="no-referrer"
            className="w-8 h-8 rounded-xl object-cover border border-[#9670FF]/35 shrink-0"
          />
          <span className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0">CHATX</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              setShowSearch((v) => !v);
              setShowNotifications(false);
            }}
            aria-label="Search friends and conversations"
            className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition-all active:scale-[0.96] ${
              showSearch ? 'bg-[#9670FF]/20 text-[#9670FF]' : 'text-zinc-300 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <Search className="w-[19px] h-[19px]" />
          </button>

          <button
            type="button"
            onClick={() => {
              setShowNotifications((v) => !v);
              setShowSearch(false);
            }}
            aria-label="Open notifications"
            className={`relative min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition-all active:scale-[0.96] ${
              showNotifications
                ? 'bg-[#9670FF]/20 text-[#9670FF]'
                : 'text-zinc-300 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <Bell className="w-[19px] h-[19px]" />
            {totalNotifications > 0 && (
              <span className="absolute top-2 right-2 min-w-[16px] h-4 px-1 rounded-full bg-[#9670FF] text-white text-[10px] font-bold flex items-center justify-center tabular-nums ring-2 ring-[#09090D]">
                {totalNotifications > 99 ? '99+' : totalNotifications}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('profile')}
            aria-label="Open your profile"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-white/[0.06] active:scale-[0.96] transition-all"
          >
            <UserAvatar src={user.avatarUrl} name={user.displayName} size="xs" />
          </button>
        </div>
      </header>

      {/* Expandable Live Search Bar + People Results */}
      {showSearch && (
        <div className="px-4 sm:px-5 py-2.5 border-b border-white/[0.06] bg-[#12101A] space-y-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-[#8A869B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search people, chats, or @username…"
              autoFocus
              className="w-full h-10 rounded-xl bg-[#09090D] border border-white/[0.09] pl-10 pr-9 text-sm text-white placeholder:text-[#8A869B] focus:outline-none focus:border-[#9670FF]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-1 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-zinc-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {searchQuery.trim().length >= 2 && (
            <div className="rounded-2xl bg-[#09090D] border border-white/[0.07] max-h-60 overflow-y-auto divide-y divide-white/[0.06]">
              {searchingDirectory ? (
                <div className="px-3.5 py-3 text-xs text-[#A09CB0]">Searching CHATX users…</div>
              ) : directoryResults.length === 0 ? (
                <div className="px-3.5 py-3 text-xs text-[#8A869B]">No users found matching &ldquo;{searchQuery.trim()}&rdquo;.</div>
              ) : (
                directoryResults.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => {
                      setShowSearch(false);
                      onViewProfile(u.id);
                    }}
                    className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-white/[0.04] text-left transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <UserAvatar src={u.avatarUrl} name={u.displayName} size="sm" shape="circle" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate flex items-center gap-1.5">
                          <span className="truncate">{u.displayName}</span>
                          {u.isVerified && <VerifiedBadge size="xs" />}
                          {u.isFounder && <FounderBadge compact />}
                        </div>
                        <div className="text-[11px] text-[#A09CB0] truncate">
                          @{u.username}
                          {u.isFriend ? ' · Friend' : u.outgoingRequestId ? ' · Request Sent' : ''}
                        </div>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[#8A869B] shrink-0" />
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {/* Main Scrollable Home Content */}
      <div
        ref={scrollContainerRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className="flex-1 overflow-y-auto px-4 sm:px-5 py-5 space-y-6 pb-24 lg:pb-8"
      >
        {/* Pull-to-refresh subtle indicator */}
        {(pullDistance > 8 || refreshing) && (
          <div className="flex items-center justify-center gap-2 text-xs text-[#B89EFF] py-1">
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Refreshing…' : pullDistance >= 42 ? 'Release to refresh' : 'Pull to refresh'}</span>
          </div>
        )}

        {/* Welcome Section */}
        <motion.section
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="space-y-3"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="w-8 h-[2px] rounded-full bg-[#9670FF] mb-2" />
              <h1 className="text-2xl font-bold tracking-tight text-white [text-wrap:balance] leading-snug">
                Welcome back, {firstName}
              </h1>
              <p className="text-sm text-[#A09CB0]">
                {totalUnreadMessages > 0
                  ? `${totalUnreadMessages} unread ${totalUnreadMessages === 1 ? 'message' : 'messages'} waiting for you.`
                  : 'Your conversations are waiting.'}
              </p>
            </div>

            <button
              type="button"
              onClick={triggerRefresh}
              disabled={refreshing}
              aria-label="Refresh home"
              className="min-w-[40px] min-h-[40px] rounded-xl bg-[#17151F] border border-white/[0.06] hover:border-[#9670FF]/40 text-[#A09CB0] hover:text-white flex items-center justify-center shrink-0 active:scale-[0.96] transition-all"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-[#9670FF]' : ''}`} />
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 pt-0.5 text-xs text-[#A09CB0]">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-mono text-[#B89EFF] truncate">{user.chatxId}</span>
              <span aria-hidden="true">·</span>
              <span className={user.isVerified ? 'text-sky-300 truncate' : 'truncate'}>@{user.username}</span>
              {user.isVerified && <VerifiedBadge size="xs" />}
              {user.isFounder && <FounderBadge compact />}
            </div>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(user.chatxId).catch(() => {});
                setCopiedId(true);
                setTimeout(() => setCopiedId(false), 1800);
              }}
              className="inline-flex items-center gap-1 text-xs font-medium text-zinc-300 hover:text-white transition-colors shrink-0"
            >
              {copiedId ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedId ? 'Copied' : 'Copy ID'}
            </button>
          </div>
        </motion.section>

        {/* Pending Friend Requests Callout (only when real pending requests exist) */}
        {incomingRequests.length > 0 && (
          <button
            type="button"
            onClick={() => onNavigateTab('friends')}
            className="w-full text-left rounded-2xl bg-[#17151F] hover:bg-[#1C1A26] border border-[#9670FF]/30 p-3.5 flex items-center justify-between gap-3 active:scale-[0.99] transition-all"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#9670FF]/18 flex items-center justify-center text-[#B89EFF] shrink-0">
                <UserCheck className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-white">
                  {incomingRequests.length} friend {incomingRequests.length === 1 ? 'request' : 'requests'}
                </div>
                <div className="text-xs text-[#A09CB0] truncate">
                  From @{incomingRequests[0].user.username}
                  {incomingRequests.length > 1 ? ` and ${incomingRequests.length - 1} more` : ''}
                </div>
              </div>
            </div>
            <span className="text-xs font-semibold text-[#9670FF] shrink-0">Review</span>
          </button>
        )}

        {/* Online Friends Horizontal Strip */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">
              Online Friends{' '}
              {friends.length > 0 && (
                <span className="text-xs font-normal text-[#A09CB0] tabular-nums">
                  · {onlineFriendsCount} online
                </span>
              )}
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('friends')}
              className="text-xs font-medium text-[#9670FF] hover:text-[#B89EFF] min-h-[32px] px-1 flex items-center gap-1 transition-colors"
            >
              See all
            </button>
          </div>

          {loadingData ? (
            <div className="flex items-center gap-3 overflow-hidden">
              {[1, 2, 3, 4].map((idx) => (
                <div key={idx} className="flex flex-col items-center gap-2 min-w-[70px] animate-pulse">
                  <div className="w-12 h-12 rounded-2xl bg-[#17151F]" />
                  <div className="w-12 h-2.5 rounded bg-[#17151F]" />
                </div>
              ))}
            </div>
          ) : sortedFriends.length === 0 ? (
            <div className="rounded-2xl bg-[#17151F] border border-white/[0.06] p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#9670FF]/15 flex items-center justify-center text-[#9670FF] shrink-0">
                  <UserPlus className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white">Add Friends</div>
                  <div className="text-xs text-[#A09CB0] truncate">
                    {friends.length === 0
                      ? 'Find approved friends by username or CHATX ID'
                      : 'No friends match your search'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('friends')}
                className="min-h-[38px] px-3.5 rounded-xl bg-[#9670FF] hover:bg-[#8459FC] active:scale-[0.97] text-white text-xs font-semibold shrink-0 transition-all whitespace-nowrap"
              >
                Add Friends
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar scroll-smooth snap-x pb-1 -mx-1 px-1">
              {sortedFriends.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onViewProfile(f.id)}
                  className="snap-start flex flex-col items-center gap-1.5 min-w-[72px] max-w-[78px] p-2 rounded-2xl bg-[#17151F]/70 hover:bg-[#17151F] border border-white/[0.05] hover:border-[#9670FF]/35 active:scale-[0.97] transition-all shrink-0"
                >
                  <UserAvatar src={f.avatarUrl} name={f.displayName} size="md" isOnline={f.isOnline} showPresence />
                  <span className="text-[11px] font-medium text-zinc-200 truncate w-full text-center flex items-center justify-center gap-1">
                    <span className="truncate">@{f.username}</span>
                    {f.isVerified && <VerifiedBadge size="xs" />}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Pinned Conversations */}
        {!loadingData && pinnedConversations.length > 0 && (
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white flex items-center gap-1.5">
                <Pin className="w-3.5 h-3.5 text-[#9670FF]" />
                Pinned Conversations
                <span className="text-xs font-normal text-[#A09CB0] tabular-nums">
                  · {pinnedConversations.length}
                </span>
              </h2>
            </div>

            <div className="rounded-2xl bg-[#17151F] border border-[#9670FF]/20 divide-y divide-white/[0.06] overflow-hidden">
              {pinnedConversations.map(renderConversationRow)}
            </div>
          </section>
        )}

        {/* Recent Messages */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">Recent Messages</h2>
            <button
              type="button"
              onClick={() => onNavigateTab('chats')}
              className="text-xs font-medium text-[#9670FF] hover:text-[#B89EFF] min-h-[32px] px-1 flex items-center gap-1 transition-colors"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              All Chats
            </button>
          </div>

          {loadingData ? (
            <div className="rounded-2xl bg-[#17151F] border border-white/[0.06] divide-y divide-white/[0.06]">
              {[1, 2, 3].map((idx) => (
                <div key={idx} className="flex items-center gap-3.5 p-4 animate-pulse">
                  <div className="w-11 h-11 rounded-2xl bg-white/[0.07] shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3.5 w-32 rounded bg-white/[0.09]" />
                    <div className="h-3 w-48 rounded bg-white/[0.05]" />
                  </div>
                </div>
              ))}
            </div>
          ) : recentConversations.length === 0 && pinnedConversations.length === 0 ? (
            <div className="rounded-2xl bg-[#17151F] border border-white/[0.06] p-6 text-center space-y-3">
              <div className="w-11 h-11 rounded-2xl bg-[#9670FF]/15 border border-[#9670FF]/25 flex items-center justify-center text-[#9670FF] mx-auto">
                {friends.length === 0 ? <Users className="w-5 h-5" /> : <MessageSquare className="w-5 h-5" />}
              </div>
              <div className="text-sm font-semibold text-white">
                {q
                  ? 'No matching conversations'
                  : friends.length === 0
                  ? 'Your inbox is ready'
                  : 'Start your first conversation'}
              </div>
              <p className="text-xs text-[#A09CB0] max-w-xs mx-auto leading-relaxed">
                {q
                  ? 'Try searching by another username or message phrase.'
                  : friends.length === 0
                  ? 'Add approved friends using their username or CHATX ID to begin messaging privately.'
                  : 'Select a friend above or start a chat from your approved friends list.'}
              </p>
              {!q && (
                <button
                  type="button"
                  onClick={() => {
                    if (friends.length > 0) {
                      onOpenChat(friends[0].id);
                    } else {
                      onNavigateTab('friends');
                    }
                  }}
                  className="inline-flex items-center justify-center min-h-[40px] px-4 rounded-xl bg-[#9670FF] hover:bg-[#8459FC] active:scale-[0.98] text-white text-xs font-semibold gap-1.5 transition-all"
                >
                  {friends.length > 0 ? 'Start Chat' : 'Find Friends'}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ) : recentConversations.length === 0 ? (
            <div className="rounded-2xl bg-[#17151F]/60 border border-white/[0.05] px-4 py-3 text-xs text-[#A09CB0]">
              All active conversations are pinned above.
            </div>
          ) : (
            <div className="rounded-2xl bg-[#17151F] border border-white/[0.06] divide-y divide-white/[0.06] overflow-hidden">
              {recentConversations.map(renderConversationRow)}
            </div>
          )}
        </section>

        {/* CHATX Official Updates (real admin-published announcements only) */}
        {!loadingData && (announcements.length > 0 || isOwnerAdmin) && (
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white flex items-center gap-1.5">
                <Megaphone className="w-3.5 h-3.5 text-[#9670FF]" />
                CHATX Official Updates
              </h2>
              {isOwnerAdmin && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('admin')}
                  className="text-xs font-medium text-[#9670FF] hover:text-[#B89EFF] transition-colors"
                >
                  Manage Updates
                </button>
              )}
            </div>

            {announcements.length === 0 ? (
              <div className="rounded-2xl bg-[#17151F] border border-white/[0.06] p-4 flex items-center justify-between gap-3">
                <span className="text-xs text-[#A09CB0]">No official updates published yet.</span>
                <button
                  type="button"
                  onClick={() => onNavigateTab('admin')}
                  className="min-h-[36px] px-3 rounded-xl bg-[#9670FF]/20 hover:bg-[#9670FF]/30 text-[#B89EFF] text-xs font-semibold shrink-0"
                >
                  Publish Update
                </button>
              </div>
            ) : (
              <div className="rounded-2xl bg-[#17151F] border border-white/[0.06] divide-y divide-white/[0.06] overflow-hidden">
                {announcements.slice(0, 3).map((ann) => (
                  <button
                    key={ann.id}
                    type="button"
                    onClick={() => handleOpenAnnouncement(ann)}
                    className="w-full text-left p-4 hover:bg-white/[0.03] active:scale-[0.99] transition-all space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-sm font-semibold truncate ${
                          ann.isRead ? 'text-zinc-200' : 'text-white'
                        }`}
                      >
                        {ann.title}
                      </span>
                      <span className="text-[11px] text-[#8A869B] tabular-nums shrink-0">
                        {formatFullDate(ann.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs text-[#A09CB0] line-clamp-2 leading-relaxed">{ann.body}</p>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Challenge Zone Signature Card */}
        <section>
          <div className="rounded-2xl bg-[#17151F] border border-[#9670FF]/30 p-5 flex items-center justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 text-xs font-medium text-[#9670FF]">
                <Compass className="w-4 h-4 shrink-0" />
                <span>Featured Experience</span>
              </div>
              <h2 className="text-base font-bold text-white tracking-tight">Challenge Zone</h2>
              <p className="text-xs text-[#A09CB0] leading-relaxed">
                Complete privacy milestones and spark new conversations with friends.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('challenges')}
              className="min-h-[42px] px-4 rounded-xl bg-[#9670FF] hover:bg-[#8459FC] active:scale-[0.97] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-all whitespace-nowrap"
            >
              Explore
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>
      </div>

      {/* Real Notifications Sheet */}
      {showNotifications && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[#17151F] border border-white/[0.08] p-5 space-y-4 max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-base font-bold text-white">Notifications</h3>
              <button
                type="button"
                onClick={() => setShowNotifications(false)}
                aria-label="Close notifications"
                className="min-w-[36px] min-h-[36px] rounded-xl bg-white/[0.06] hover:bg-white/[0.1] flex items-center justify-center text-zinc-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {totalNotifications === 0 && announcements.length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <Bell className="w-6 h-6 text-[#9670FF] mx-auto" />
                <div className="text-sm font-semibold text-white">You are all caught up</div>
                <p className="text-xs text-[#A09CB0]">
                  New messages, friend requests, and official updates will appear here.
                </p>
              </div>
            ) : (
              <div className="overflow-y-auto divide-y divide-white/[0.06] -mx-1 px-1">
                {incomingRequests.map((req) => (
                  <button
                    key={req.requestId}
                    type="button"
                    onClick={() => {
                      setShowNotifications(false);
                      onNavigateTab('friends');
                    }}
                    className="w-full flex items-center gap-3 py-3 text-left hover:bg-white/[0.04] rounded-xl px-2 transition-colors"
                  >
                    <UserAvatar src={req.user.avatarUrl} name={req.user.displayName} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-white truncate">
                        Friend request from @{req.user.username}
                      </div>
                      <div className="text-[11px] text-[#A09CB0]">{formatShortTime(req.createdAt)}</div>
                    </div>
                    <span className="text-xs font-medium text-[#9670FF] shrink-0">Review</span>
                  </button>
                ))}

                {unreadConversations.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setShowNotifications(false);
                      onOpenChat(c.peer.id);
                    }}
                    className="w-full flex items-center gap-3 py-3 text-left hover:bg-white/[0.04] rounded-xl px-2 transition-colors"
                  >
                    <UserAvatar src={c.peer.avatarUrl} name={c.peer.displayName} size="sm" isOnline={c.peer.isOnline} showPresence />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-white truncate">
                        @{c.peer.username} · {c.unreadCount} unread
                      </div>
                      <div className="text-[11px] text-[#A09CB0] truncate">{formatMessagePreview(c.lastMessage)}</div>
                    </div>
                    <span className="text-[11px] text-[#8A869B] tabular-nums shrink-0">
                      {formatShortTime(c.lastMessage?.createdAt ?? c.updatedAt)}
                    </span>
                  </button>
                ))}

                {announcements.slice(0, 3).map((ann) => (
                  <button
                    key={ann.id}
                    type="button"
                    onClick={() => {
                      setShowNotifications(false);
                      handleOpenAnnouncement(ann);
                    }}
                    className="w-full flex items-center gap-3 py-3 text-left hover:bg-white/[0.04] rounded-xl px-2 transition-colors"
                  >
                    <div className="w-9 h-9 rounded-xl bg-[#9670FF]/18 flex items-center justify-center text-[#9670FF] shrink-0">
                      <Megaphone className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-white truncate">{ann.title}</div>
                      <div className="text-[11px] text-[#A09CB0] truncate">{formatFullDate(ann.createdAt)}</div>
                    </div>
                    {!ann.isRead && <span className="w-2 h-2 rounded-full bg-[#9670FF] shrink-0" />}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Full Official Announcement Modal */}
      {selectedAnnouncement && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-[#17151F] border border-white/[0.09] p-6 space-y-4 max-h-[82vh] flex flex-col">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="text-xs font-medium text-[#9670FF]">
                  CHATX Official Update · {formatFullDate(selectedAnnouncement.createdAt)}
                </div>
                <h3 className="text-lg font-bold text-white leading-snug">{selectedAnnouncement.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAnnouncement(null)}
                aria-label="Close announcement"
                className="min-w-[36px] min-h-[36px] rounded-xl bg-white/[0.06] hover:bg-white/[0.1] flex items-center justify-center text-zinc-300 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto rounded-2xl bg-[#09090D] border border-white/[0.06] p-4 text-sm text-zinc-200 leading-relaxed whitespace-pre-wrap">
              {selectedAnnouncement.body}
            </div>

            <div className="flex items-center justify-between pt-1">
              <div className="flex items-center gap-2 text-xs text-[#A09CB0]">
                <UserAvatar
                  src={selectedAnnouncement.author.avatarUrl}
                  name={selectedAnnouncement.author.displayName}
                  size="xs"
                />
                <span>@{selectedAnnouncement.author.username}</span>
                {selectedAnnouncement.author.isFounder && <FounderBadge compact />}
              </div>
              <button
                type="button"
                onClick={() => setSelectedAnnouncement(null)}
                className="h-10 px-4 rounded-xl bg-[#9670FF] hover:bg-[#8459FC] text-white text-xs font-semibold transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

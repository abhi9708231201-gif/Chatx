import { useEffect, useState } from 'react';
import { Check, MessageSquare, Search, UserPlus, Users, X } from 'lucide-react';
import { api } from '../lib/api';
import { type FriendRequestItem, type PublicUser, type SearchUserResult, type SelfUser } from '../types';
import { UserAvatar } from './SecureMedia';
import { FounderBadge, VerifiedBadge } from './VerificationBadge';

interface FriendsScreenProps {
  currentUser: SelfUser;
  friends: PublicUser[];
  incomingRequests: FriendRequestItem[];
  outgoingRequests: FriendRequestItem[];
  onRefreshFriends: () => Promise<void>;
  onOpenChat: (peerId: string) => void;
  onViewProfile: (userId: string) => void;
}

export function FriendsScreen({
  currentUser,
  friends,
  incomingRequests,
  outgoingRequests,
  onRefreshFriends,
  onOpenChat,
  onViewProfile,
}: FriendsScreenProps) {
  const [subTab, setSubTab] = useState<'friends' | 'requests' | 'discover'>(
    incomingRequests.length > 0 ? 'requests' : 'friends'
  );
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState<SearchUserResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    const q = searchTerm.trim();
    if (q.length < 2) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await api.searchUsers(q);
        setSearchResults(res.users);
      } catch {
        setSearchResults([]);
      } finally {
        setSearching(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const handleSendRequest = async (targetUserId: string) => {
    setBusyId(targetUserId);
    setFeedback(null);
    try {
      const res = await api.sendFriendRequest(targetUserId);
      setFeedback({
        type: 'ok',
        text: res.status === 'accepted' ? 'Friend request accepted.' : 'Friend request sent.',
      });
      await onRefreshFriends();
      const refreshed = await api.searchUsers(searchTerm.trim());
      setSearchResults(refreshed.users);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to send request.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleRespond = async (requestId: string, action: 'accept' | 'reject' | 'cancel') => {
    setBusyId(requestId);
    setFeedback(null);
    try {
      await api.respondFriendRequest(requestId, action);
      await onRefreshFriends();
      if (searchTerm.trim().length >= 2) {
        const refreshed = await api.searchUsers(searchTerm.trim());
        setSearchResults(refreshed.users);
      }
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Action failed.' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex flex-col h-full">
      <header className="sticky top-0 z-20 px-4 sm:px-5 pt-3.5 pb-3 bg-[#07070A]/90 backdrop-blur-md border-b border-white/[0.06] space-y-3 shrink-0">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-lg font-bold tracking-tight text-white">Friends</h1>
          <span className="text-xs font-mono text-zinc-400">ID: {currentUser.chatxId}</span>
        </div>

        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#101016] border border-white/[0.07]">
          <button
            type="button"
            onClick={() => setSubTab('friends')}
            className={`min-h-[38px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              subTab === 'friends' ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            Friends ({friends.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('requests')}
            className={`min-h-[38px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              subTab === 'requests' ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            Requests ({incomingRequests.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('discover')}
            className={`min-h-[38px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              subTab === 'discover' ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            Find Users
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4 pb-24 lg:pb-6">
        {feedback && (
          <div
            className={`rounded-xl px-4 py-2.5 text-xs border ${
              feedback.type === 'ok'
                ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-200'
                : 'bg-red-500/10 border-red-500/25 text-red-200'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {subTab === 'discover' && (
          <div className="space-y-4">
            <div className="relative">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search by @username or CHATX ID (CX-…)"
                className="w-full h-11 rounded-xl bg-[#101016] border border-white/10 pl-10 pr-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
              />
            </div>

            {searchTerm.trim().length < 2 ? (
              <div className="rounded-2xl bg-[#101016] border border-white/[0.07] p-6 text-center space-y-2">
                <Search className="w-6 h-6 text-violet-400 mx-auto" />
                <div className="text-sm font-semibold text-white">Find people privately</div>
                <p className="text-xs text-zinc-400 max-w-xs mx-auto leading-relaxed">
                  Type at least 2 characters of someone&apos;s username or their exact CHATX ID to send a friend request.
                </p>
              </div>
            ) : searching ? (
              <div className="text-xs text-zinc-400 py-4 text-center">Searching directory…</div>
            ) : searchResults.length === 0 ? (
              <div className="text-xs text-zinc-400 py-6 text-center">No matching users found.</div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {searchResults.map((u) => (
                  <div key={u.id} className="flex items-center justify-between gap-3 py-3">
                    <button
                      type="button"
                      onClick={() => onViewProfile(u.id)}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left rounded-xl py-1 -my-1 px-1 -mx-1 hover:bg-white/[0.04] transition-colors"
                    >
                      <UserAvatar src={u.avatarUrl} name={u.displayName} size="md" shape="circle" />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white truncate flex items-center gap-1.5">
                          <span className="truncate">{u.displayName}</span>
                          {u.isVerified && <VerifiedBadge size="xs" />}
                          {u.isFounder && <FounderBadge compact />}
                        </div>
                        <div className="text-xs text-zinc-400 truncate font-mono">
                          <span className={u.isVerified ? 'text-sky-300 font-sans font-medium' : ''}>@{u.username}</span> ·{' '}
                          {u.chatxId}
                        </div>
                      </div>
                    </button>

                    <div className="shrink-0">
                      {u.isFriend ? (
                        <button
                          type="button"
                          onClick={() => onOpenChat(u.id)}
                          className="h-10 px-3.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center gap-1.5"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          Chat
                        </button>
                      ) : u.incomingRequestId ? (
                        <button
                          type="button"
                          disabled={busyId === u.incomingRequestId}
                          onClick={() => handleRespond(u.incomingRequestId!, 'accept')}
                          className="h-10 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                        >
                          Accept
                        </button>
                      ) : u.outgoingRequestId ? (
                        <button
                          type="button"
                          disabled={busyId === u.outgoingRequestId}
                          onClick={() => handleRespond(u.outgoingRequestId!, 'cancel')}
                          className="h-10 px-3.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300 text-xs font-medium"
                        >
                          Requested
                        </button>
                      ) : u.isBlocked ? (
                        <span className="text-xs text-zinc-500">Blocked</span>
                      ) : !u.acceptsRequests ? (
                        <span className="text-xs text-zinc-500">Private</span>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === u.id}
                          onClick={() => handleSendRequest(u.id)}
                          className="h-10 px-3.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          Add
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {subTab === 'requests' && (
          <div className="space-y-6">
            <section className="space-y-2">
              <h2 className="text-xs font-semibold text-zinc-400">Incoming Requests</h2>
              {incomingRequests.length === 0 ? (
                <div className="rounded-2xl bg-[#101016] border border-white/[0.07] p-5 text-xs text-zinc-400 text-center">
                  No incoming friend requests.
                </div>
              ) : (
                <div className="divide-y divide-white/[0.06]">
                  {incomingRequests.map((req) => (
                    <div key={req.requestId} className="flex items-center justify-between gap-3 py-3">
                      <button
                        type="button"
                        onClick={() => onViewProfile(req.user.id)}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left rounded-xl py-1 -my-1 px-1 -mx-1 hover:bg-white/[0.04] transition-colors"
                      >
                        <UserAvatar src={req.user.avatarUrl} name={req.user.displayName} size="md" shape="circle" />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-white truncate flex items-center gap-1.5">
                            <span className="truncate">{req.user.displayName}</span>
                            {req.user.isVerified && <VerifiedBadge size="xs" />}
                          </div>
                          <div className="text-xs text-zinc-400 truncate">
                            <span className={req.user.isVerified ? 'text-sky-300 font-medium' : ''}>
                              @{req.user.username}
                            </span>{' '}
                            · <span className="font-mono">{req.user.chatxId}</span>
                          </div>
                        </div>
                      </button>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          aria-label="Accept request"
                          disabled={busyId === req.requestId}
                          onClick={() => handleRespond(req.requestId, 'accept')}
                          className="min-w-[44px] min-h-[44px] px-3 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center justify-center gap-1"
                        >
                          <Check className="w-4 h-4" />
                          <span className="hidden sm:inline">Accept</span>
                        </button>
                        <button
                          type="button"
                          aria-label="Reject request"
                          disabled={busyId === req.requestId}
                          onClick={() => handleRespond(req.requestId, 'reject')}
                          className="min-w-[44px] min-h-[44px] rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300 flex items-center justify-center"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {outgoingRequests.length > 0 && (
              <section className="space-y-2">
                <h2 className="text-xs font-semibold text-zinc-400">Sent Requests</h2>
                <div className="divide-y divide-white/[0.06]">
                  {outgoingRequests.map((req) => (
                    <div key={req.requestId} className="flex items-center justify-between gap-3 py-3">
                      <button
                        type="button"
                        onClick={() => onViewProfile(req.user.id)}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left rounded-xl py-1 -my-1 px-1 -mx-1 hover:bg-white/[0.04] transition-colors"
                      >
                        <UserAvatar src={req.user.avatarUrl} name={req.user.displayName} size="sm" shape="circle" />
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-white truncate">{req.user.displayName}</div>
                          <div className="text-xs text-zinc-400 truncate">@{req.user.username}</div>
                        </div>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === req.requestId}
                        onClick={() => handleRespond(req.requestId, 'cancel')}
                        className="h-9 px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-300"
                      >
                        Cancel
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {subTab === 'friends' && (
          <div>
            {friends.length === 0 ? (
              <div className="rounded-2xl bg-[#101016] border border-white/[0.07] p-6 text-center space-y-3">
                <div className="w-11 h-11 rounded-2xl bg-violet-600/15 border border-violet-500/20 flex items-center justify-center text-violet-300 mx-auto">
                  <Users className="w-5 h-5" />
                </div>
                <div className="text-sm font-semibold text-white">No approved friends yet</div>
                <p className="text-xs text-zinc-400 max-w-xs mx-auto leading-relaxed">
                  Switch to Find Users to search by username or CHATX ID and send a friend request.
                </p>
                <button
                  type="button"
                  onClick={() => setSubTab('discover')}
                  className="inline-flex items-center justify-center h-10 px-4 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold"
                >
                  Find Users
                </button>
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {friends.map((f) => (
                  <div key={f.id} className="flex items-center justify-between gap-3 py-3">
                    <button
                      type="button"
                      onClick={() => onViewProfile(f.id)}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left rounded-xl py-1 -my-1 px-1 -mx-1 hover:bg-white/[0.04] transition-colors"
                    >
                      <UserAvatar
                        src={f.avatarUrl}
                        name={f.displayName}
                        size="md"
                        isOnline={f.isOnline}
                        showPresence
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white truncate flex items-center gap-1.5">
                          <span className="truncate">{f.displayName}</span>
                          {f.isVerified && <VerifiedBadge size="xs" />}
                          {f.isFounder && <FounderBadge compact />}
                        </div>
                        <div className="text-xs text-zinc-400 truncate">
                          <span className={f.isVerified ? 'text-sky-300 font-medium' : ''}>@{f.username}</span> ·{' '}
                          {f.isOnline ? 'Online' : 'Offline'}
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenChat(f.id)}
                      className="min-h-[44px] px-3.5 rounded-xl bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/30 text-violet-200 text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      Message
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

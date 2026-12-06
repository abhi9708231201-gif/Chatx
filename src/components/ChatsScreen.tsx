import { useState } from 'react';
import { MessageSquare, Pin, PinOff, Search, Timer } from 'lucide-react';
import type { ConversationSummary, MainTab, SelfUser } from '../types';
import { formatMessagePreview, formatShortTime } from './HomeScreen';
import { UserAvatar } from './SecureMedia';
import { FounderBadge, VerifiedBadge } from './VerificationBadge';

interface ChatsScreenProps {
  user: SelfUser;
  conversations: ConversationSummary[];
  activeConversationId: string | null;
  onOpenChat: (peerId: string) => void;
  onNavigateTab: (tab: MainTab) => void;
  onTogglePin: (conversationId: string, currentlyPinned: boolean) => Promise<void>;
}

export function ChatsScreen({
  user,
  conversations,
  activeConversationId,
  onOpenChat,
  onNavigateTab,
  onTogglePin,
}: ChatsScreenProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [pinBusyId, setPinBusyId] = useState<string | null>(null);

  const filtered = conversations
    .filter((conv) => {
      if (filter === 'unread' && conv.unreadCount === 0) return false;
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return (
        conv.peer.displayName.toLowerCase().includes(q) ||
        conv.peer.username.toLowerCase().includes(q) ||
        formatMessagePreview(conv.lastMessage).toLowerCase().includes(q)
      );
    })
    .slice()
    .sort((a, b) => {
      if (Boolean(a.isPinned) !== Boolean(b.isPinned)) {
        return a.isPinned ? -1 : 1;
      }
      const aTime = a.lastMessage?.createdAt ?? a.updatedAt;
      const bTime = b.lastMessage?.createdAt ?? b.updatedAt;
      return bTime.localeCompare(aTime);
    });

  return (
    <div className="flex flex-col h-full bg-[#09090D]">
      <header className="sticky top-0 z-20 px-4 sm:px-5 pt-3.5 pb-3 bg-[#09090D]/90 backdrop-blur-md border-b border-white/[0.06] space-y-3 shrink-0">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-lg font-bold tracking-tight text-white">Chats</h1>
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#17151F] border border-white/[0.07]">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                filter === 'all' ? 'bg-[#9670FF] text-white' : 'text-[#A09CB0] hover:text-white'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setFilter('unread')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                filter === 'unread' ? 'bg-[#9670FF] text-white' : 'text-[#A09CB0] hover:text-white'
              }`}
            >
              Unread
            </button>
          </div>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-[#8A869B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search messages or friends…"
            className="w-full h-10 rounded-xl bg-[#17151F] border border-white/[0.08] pl-10 pr-3.5 text-sm text-white placeholder:text-[#8A869B] focus:outline-none focus:border-[#9670FF]"
          />
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-3 sm:px-4 py-3 pb-24 lg:pb-6">
        {filtered.length === 0 ? (
          <div className="rounded-2xl bg-[#17151F] border border-white/[0.07] p-6 mt-4 text-center space-y-3">
            <div className="w-11 h-11 rounded-2xl bg-[#9670FF]/15 border border-[#9670FF]/25 flex items-center justify-center text-[#9670FF] mx-auto">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div className="text-sm font-semibold text-white">
              {filter === 'unread' ? 'No unread conversations' : 'No conversations found'}
            </div>
            <p className="text-xs text-[#A09CB0] max-w-xs mx-auto">
              Start a private conversation from your approved friends list.
            </p>
            <button
              type="button"
              onClick={() => onNavigateTab('friends')}
              className="inline-flex items-center justify-center h-10 px-4 rounded-xl bg-[#9670FF] hover:bg-[#8459FC] text-white text-xs font-semibold transition-colors"
            >
              Open Friends
            </button>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {filtered.map((conv) => {
              const isActive = conv.id === activeConversationId;
              const isPinned = Boolean(conv.isPinned);
              return (
                <div
                  key={conv.id}
                  className={`flex items-center gap-1 rounded-2xl transition-colors ${
                    isActive ? 'bg-[#9670FF]/15' : 'hover:bg-white/[0.04]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onOpenChat(conv.peer.id)}
                    className="flex-1 min-w-0 flex items-center gap-3.5 py-3.5 pl-3 pr-1 text-left min-h-[68px]"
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
                        <span className="text-sm font-semibold text-white truncate flex items-center gap-1.5">
                          {isPinned && <Pin className="w-3 h-3 text-[#9670FF] shrink-0" />}
                          <span className="truncate">{conv.peer.displayName}</span>
                          {conv.peer.isVerified && <VerifiedBadge size="xs" />}
                          {conv.peer.isFounder && <FounderBadge compact />}
                          {conv.disappearingSeconds > 0 && <Timer className="w-3.5 h-3.5 text-[#9670FF] shrink-0" />}
                        </span>
                        <span className="text-xs text-[#8A869B] tabular-nums shrink-0">
                          {formatShortTime(conv.lastMessage?.createdAt ?? conv.updatedAt)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <span className="text-xs text-[#A09CB0] truncate">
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
                    onClick={async () => {
                      setPinBusyId(conv.id);
                      try {
                        await onTogglePin(conv.id, isPinned);
                      } finally {
                        setPinBusyId(null);
                      }
                    }}
                    aria-label={isPinned ? 'Unpin conversation' : 'Pin conversation'}
                    className={`min-w-[38px] min-h-[38px] mr-1 rounded-xl flex items-center justify-center transition-colors shrink-0 ${
                      isPinned ? 'text-[#9670FF] hover:bg-[#9670FF]/15' : 'text-zinc-500 hover:text-zinc-200'
                    }`}
                  >
                    {isPinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

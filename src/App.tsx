import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { BadgeCheck, Compass, Crown, Home, MessageSquare, Settings, Shield, User, Users } from 'lucide-react';
import { AboutScreen } from './components/AboutScreen';
import { AuthScreen, SplashScreen } from './components/AuthScreens';
import { ChallengeZoneScreen } from './components/ChallengeZoneScreen';
import { ChatScreen } from './components/ChatScreen';
import { ChatsScreen } from './components/ChatsScreen';
import { EmailOtpScreen } from './components/EmailOtpScreen';
import { FriendsScreen } from './components/FriendsScreen';
import { HomeScreen } from './components/HomeScreen';
import { LiquidGlassNav } from './components/LiquidGlassNav';
import { OwnerAdminDashboard } from './components/OwnerAdminDashboard';
import { PremiumScreen } from './components/PremiumScreen';
import { OfflineIndicator } from './components/PWAInstallButton';
import { ProfileScreen, SettingsScreen } from './components/ProfileAndSettings';
import { PublicProfileScreen } from './components/PublicProfileScreen';
import { SocialFeedScreen } from './components/SocialFeedScreen';
import { UserAvatar } from './components/SecureMedia';
import { FounderBadge, VerifiedBadge } from './components/VerificationBadge';
import { signOut } from 'firebase/auth';
import { api, getAuthToken, setAuthToken, setSessionExpiredHandler } from './lib/api';
import { generateSessionKeyPair } from './lib/crypto';
import { firebaseAuth } from './lib/firebase';
import {
  CHATX_EMBLEM,
  type AnnouncementItem,
  type BlockedUserItem,
  type ConversationSummary,
  type FriendRequestItem,
  type MainTab,
  type MessageItem,
  type PublicUser,
  type SelfUser,
} from './types';

export default function App() {
  const [booting, setBooting] = useState(true);
  const [loadingHomeData, setLoadingHomeData] = useState(true);
  const [user, setUser] = useState<SelfUser | null>(null);
  const [activeTab, setActiveTab] = useState<MainTab>('home');

  const [friends, setFriends] = useState<PublicUser[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<FriendRequestItem[]>([]);
  const [outgoingRequests, setOutgoingRequests] = useState<FriendRequestItem[]>([]);
  const [blockedUsers, setBlockedUsers] = useState<BlockedUserItem[]>([]);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);

  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [activeMessages, setActiveMessages] = useState<MessageItem[]>([]);
  const [typingByConversation, setTypingByConversation] = useState<Record<string, boolean>>({});
  const [profileStack, setProfileStack] = useState<string[]>([]);
  const [profileSyncTick, setProfileSyncTick] = useState(0);

  const [wsEpoch, setWsEpoch] = useState(0);
  const wsRef = useRef<WebSocket | null>(null);
  const activeConvIdRef = useRef<string | null>(null);
  activeConvIdRef.current = activeConversationId;

  useEffect(() => {
    let mounted = true;
    const minSplash = new Promise((r) => setTimeout(r, 450));

    const restoreSession = async () => {
      const kp = await generateSessionKeyPair().catch(() => null);
      const pubJwk = kp?.publicKeyJwk ?? null;
      try {
        return await api.refresh(pubJwk);
      } catch {
        // Retry once on transient startup/network error before falling back to login
        await new Promise((r) => setTimeout(r, 450));
        return await api.refresh(pubJwk).catch(() => null);
      }
    };

    Promise.all([restoreSession(), minSplash])
      .then(([restored]) => {
        if (!mounted) return;
        if (restored?.user) {
          setUser(restored.user);
        } else {
          setAuthToken(null);
          setUser(null);
        }
      })
      .finally(() => {
        if (mounted) setBooting(false);
      });

    return () => {
      mounted = false;
    };
  }, []);

  const refreshFriends = useCallback(async () => {
    const data = await api.getFriendsData();
    setFriends(data.friends);
    setIncomingRequests(data.incomingRequests);
    setOutgoingRequests(data.outgoingRequests);
    setBlockedUsers(data.blockedUsers);
  }, []);

  const refreshConversations = useCallback(async () => {
    const data = await api.getConversations();
    setConversations(data.conversations);
  }, []);

  const refreshAnnouncements = useCallback(async () => {
    const data = await api.getAnnouncements().catch(() => ({ announcements: [] as AnnouncementItem[] }));
    setAnnouncements(data.announcements);
  }, []);

  const loadAllUserData = useCallback(async () => {
    try {
      await Promise.all([refreshFriends(), refreshConversations(), refreshAnnouncements()]);
    } finally {
      setLoadingHomeData(false);
    }
  }, [refreshFriends, refreshConversations, refreshAnnouncements]);

  const userId = user?.id ?? null;
  const isEmailVerified = Boolean(user?.emailVerified);

  // Keep short-lived access token fresh proactively & when returning to the PWA/Android Chrome tab
  useEffect(() => {
    if (!userId) return;
    const resetLocalSession = () => {
      wsRef.current?.close();
      wsRef.current = null;
      setAuthToken(null);
      setUser(null);
      setActiveConversationId(null);
      setActiveMessages([]);
      setConversations([]);
      setFriends([]);
      setIncomingRequests([]);
      setOutgoingRequests([]);
      setBlockedUsers([]);
      setAnnouncements([]);
      setProfileStack([]);
      setLoadingHomeData(true);
      setActiveTab('home');
    };
    setSessionExpiredHandler(resetLocalSession);

    const refreshInterval = window.setInterval(() => {
      api.refresh().catch(() => {});
    }, 10 * 60 * 1000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        api.refresh().catch(() => {});
        if (!wsRef.current || wsRef.current.readyState === WebSocket.CLOSED) {
          setWsEpoch((n) => n + 1);
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      setSessionExpiredHandler(null);
      window.clearInterval(refreshInterval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [userId]);

  // Connect WebSocket only when user is signed in AND email-verified
  useEffect(() => {
    if (!userId || !isEmailVerified) return;
    let closedByUser = false;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    const connect = async () => {
      if (closedByUser) return;
      let token = getAuthToken();
      if (!token) {
        const refreshed = await api.refresh().catch(() => null);
        token = refreshed?.token ?? null;
      }
      if (!token || closedByUser) return;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
        const latestToken = getAuthToken();
        if (!latestToken) {
          ws.close();
          return;
        }
        ws.send(JSON.stringify({ type: 'auth', token: latestToken }));
        loadAllUserData().catch(() => {});
        if (activeConvIdRef.current) {
          api
            .getMessages(activeConvIdRef.current)
            .then((res) => setActiveMessages(res.messages))
            .catch(() => {});
        }
      };

      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data) as Record<string, unknown>;
          const type = payload.type;

          if (type === 'auth:error') {
            api
              .refresh()
              .then((res) => {
                if (!res) {
                  setAuthToken(null);
                  setUser(null);
                }
              })
              .catch(() => {});
            return;
          }

          if (type === 'message:new') {
            const msg = payload.message as MessageItem;
            if (activeConvIdRef.current === msg.conversationId) {
              setActiveMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
              if (msg.senderId !== userId) {
                api.markRead(msg.conversationId).catch(() => {});
              }
            }
            refreshConversations().catch(() => {});
          } else if (type === 'message:read') {
            const convId = payload.conversationId as string;
            const readAt = payload.readAt as string;
            if (activeConvIdRef.current === convId) {
              setActiveMessages((prev) =>
                prev.map((m) => (m.senderId === userId && !m.readAt ? { ...m, readAt } : m))
              );
            }
            refreshConversations().catch(() => {});
          } else if (type === 'message:deleted') {
            const convId = payload.conversationId as string;
            const msgId = payload.messageId as string;
            const scope = payload.scope as string;
            if (activeConvIdRef.current === convId) {
              if (scope === 'me') {
                setActiveMessages((prev) => prev.filter((m) => m.id !== msgId));
              } else {
                setActiveMessages((prev) =>
                  prev.map((m) =>
                    m.id === msgId ? { ...m, deletedForAll: true, content: '', mediaUrl: null } : m
                  )
                );
              }
            }
            refreshConversations().catch(() => {});
          } else if (type === 'message:expired') {
            const convId = payload.conversationId as string;
            const msgId = payload.messageId as string;
            if (activeConvIdRef.current === convId) {
              setActiveMessages((prev) => prev.filter((m) => m.id !== msgId));
            }
            refreshConversations().catch(() => {});
          } else if (type === 'typing:update') {
            const convId = payload.conversationId as string;
            const isTyping = Boolean(payload.isTyping);
            setTypingByConversation((prev) => ({ ...prev, [convId]: isTyping }));
          } else if (type === 'presence:update') {
            const targetId = payload.userId as string;
            const isOnline = Boolean(payload.isOnline);
            const lastSeenAt = (payload.lastSeenAt as string | null) ?? null;
            setFriends((prev) =>
              prev.map((f) => (f.id === targetId ? { ...f, isOnline, lastSeenAt } : f))
            );
            setConversations((prev) =>
              prev.map((c) =>
                c.peer.id === targetId ? { ...c, peer: { ...c.peer, isOnline, lastSeenAt } } : c
              )
            );
          } else if (type === 'profile:update') {
            const targetId = payload.userId as string;
            const avatarUrl = payload.avatarUrl as string;
            const displayName = payload.displayName as string;
            const username = payload.username as string;
            const bio = payload.bio as string;
            const isFounder = Boolean(payload.isFounder);
            const isVerified = Boolean(payload.isVerified);
            const profileTheme = (payload.profileTheme as PublicUser['profileTheme']) || 'default';
            setFriends((prev) =>
              prev.map((f) =>
                f.id === targetId
                  ? { ...f, avatarUrl, displayName, username, bio, isFounder, isVerified, profileTheme }
                  : f
              )
            );
            setConversations((prev) =>
              prev.map((c) =>
                c.peer.id === targetId
                  ? {
                      ...c,
                      peer: { ...c.peer, avatarUrl, displayName, username, bio, isFounder, isVerified, profileTheme },
                    }
                  : c
              )
            );
            setProfileSyncTick((t) => t + 1);
          } else if (type === 'self:profile_update') {
            const nextSelf = payload.user as SelfUser | undefined;
            if (nextSelf && typeof nextSelf.emailVerified === 'boolean') {
              setUser(nextSelf);
            }
          } else if (type === 'friend:request' || type === 'friend:accepted' || type === 'friend:removed') {
            refreshFriends().catch(() => {});
            refreshConversations().catch(() => {});
            setProfileSyncTick((t) => t + 1);
          } else if (type === 'announcement:update') {
            refreshAnnouncements().catch(() => {});
          } else if (type === 'conversation:settings') {
            const convId = payload.conversationId as string;
            const disappearingSeconds = Number(payload.disappearingSeconds ?? 0);
            setConversations((prev) =>
              prev.map((c) => (c.id === convId ? { ...c, disappearingSeconds } : c))
            );
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        if (closedByUser) return;
        const delay = Math.min(1000 * 2 ** attempt, 10000);
        attempt += 1;
        reconnectTimer = window.setTimeout(connect, delay);
      };
    };

    connect();
    return () => {
      closedByUser = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [userId, isEmailVerified, wsEpoch, loadAllUserData, refreshFriends, refreshConversations, refreshAnnouncements]);

  const openPublicProfile = useCallback((targetId: string) => {
    setProfileStack((prev) => (prev[prev.length - 1] === targetId ? prev : [...prev, targetId]));
  }, []);

  const closePublicProfile = useCallback(() => {
    setProfileStack((prev) => prev.slice(0, -1));
  }, []);

  const handleOpenChat = async (peerId: string) => {
    const res = await api.openConversation(peerId);
    const convId = res.conversation.id;
    setProfileStack([]);
    setActiveTab((prev) => (prev === 'home' || prev === 'chats' || prev === 'friends' ? prev : 'chats'));
    setActiveConversationId(convId);
    const msgsRes = await api.getMessages(convId);
    setActiveMessages(msgsRes.messages);
    await api.markRead(convId);
    await refreshConversations();
  };

  const handleSendMessage = async (payload: {
    type: MessageItem['type'];
    content?: string;
    mediaUrl?: string | null;
    mediaName?: string | null;
    mediaMime?: string | null;
    mediaSize?: number | null;
    mediaQuality?: MessageItem['mediaQuality'];
    mediaWidth?: number | null;
    mediaHeight?: number | null;
    replyToId?: string | null;
    forwardedFrom?: string | null;
  }) => {
    if (!activeConversationId) return;
    const res = await api.sendMessage(activeConversationId, payload);
    setActiveMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
    await refreshConversations();
  };

  const handleDeleteMessage = async (messageId: string, scope: 'me' | 'everyone') => {
    await api.deleteMessage(messageId, scope);
    if (scope === 'me') {
      setActiveMessages((prev) => prev.filter((m) => m.id !== messageId));
    } else {
      setActiveMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, deletedForAll: true, content: '', mediaUrl: null } : m))
      );
    }
    await refreshConversations();
  };

  const handleTypingChange = (isTyping: boolean) => {
    if (!activeConversationId || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(
      JSON.stringify({
        type: 'typing',
        conversationId: activeConversationId,
        isTyping,
      })
    );
  };

  const handleDisappearingChange = async (seconds: number) => {
    if (!activeConversationId) return;
    await api.setDisappearingTimer(activeConversationId, seconds);
    setConversations((prev) =>
      prev.map((c) => (c.id === activeConversationId ? { ...c, disappearingSeconds: seconds } : c))
    );
  };

  const handleForwardMessage = async (targetFriendId: string, msg: MessageItem) => {
    const convRes = await api.openConversation(targetFriendId);
    await api.sendMessage(convRes.conversation.id, {
      type: msg.type,
      content: msg.content,
      mediaUrl: msg.mediaUrl,
      mediaName: msg.mediaName,
      mediaMime: msg.mediaMime,
      mediaSize: msg.mediaSize,
      mediaQuality: msg.mediaQuality ?? null,
      mediaWidth: msg.mediaWidth ?? null,
      mediaHeight: msg.mediaHeight ?? null,
      forwardedFrom: activeConversation?.peer.displayName ?? 'Friend',
    });
    await refreshConversations();
  };

  const handleBlockPeer = async (peerId: string) => {
    await api.blockUser(peerId);
    setActiveConversationId(null);
    setActiveMessages([]);
    await loadAllUserData();
  };

  const handleTogglePin = async (conversationId: string, currentlyPinned: boolean) => {
    const res = currentlyPinned
      ? await api.unpinConversation(conversationId)
      : await api.pinConversation(conversationId);
    setConversations((prev) =>
      prev.map((c) =>
        c.id === conversationId ? { ...c, isPinned: res.isPinned, pinnedAt: res.pinnedAt } : c
      )
    );
  };

  const handleMarkAnnouncementRead = async (announcementId: string) => {
    setAnnouncements((prev) =>
      prev.map((a) => (announcementId === 'all' || a.id === announcementId ? { ...a, isRead: true } : a))
    );
    await api.markAnnouncementRead(announcementId).catch(() => {});
  };

  const handleSendPromptToFriend = async (peerId: string, promptText: string) => {
    const convRes = await api.openConversation(peerId);
    const convId = convRes.conversation.id;
    await api.sendMessage(convId, { type: 'text', content: promptText });
    setActiveConversationId(convId);
    const msgsRes = await api.getMessages(convId);
    setActiveMessages(msgsRes.messages);
    await api.markRead(convId);
    await refreshConversations();
  };

  const handleLogout = async () => {
    try {
      await Promise.all([api.logout(), signOut(firebaseAuth).catch(() => {})]);
    } catch {
      // Proceed with local sign-out even if offline
    }
    wsRef.current?.close();
    wsRef.current = null;
    setAuthToken(null);
    setUser(null);
    setActiveConversationId(null);
    setActiveMessages([]);
    setConversations([]);
    setFriends([]);
    setIncomingRequests([]);
    setOutgoingRequests([]);
    setBlockedUsers([]);
    setAnnouncements([]);
    setProfileStack([]);
    setLoadingHomeData(true);
    setActiveTab('home');
  };

  if (booting) {
    return <SplashScreen statusText="Checking saved session…" />;
  }

  if (!user) {
    return (
      <>
        <OfflineIndicator />
        <AuthScreen
          onAuthenticated={(loggedInUser) => {
            if (loggedInUser) {
              setUser(loggedInUser);
            }
          }}
        />
      </>
    );
  }

  if (!user?.emailVerified) {
    return (
      <>
        <OfflineIndicator />
        <EmailOtpScreen
          user={user}
          onVerified={(verifiedUser) => {
            if (verifiedUser) {
              setUser(verifiedUser);
            }
          }}
          onLogout={handleLogout}
        />
      </>
    );
  }

  const activeConversation = conversations.find((c) => c.id === activeConversationId) ?? null;
  const totalUnread = conversations.reduce((sum, c) => sum + c.unreadCount, 0);

  const navItems: { id: MainTab; label: string; icon: typeof Home; badge?: number }[] = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'feed', label: 'Feed', icon: Compass },
    { id: 'friends', label: 'Friends', icon: Users, badge: incomingRequests.length },
    { id: 'chats', label: 'Chats', icon: MessageSquare, badge: totalUnread },
    { id: 'profile', label: 'Profile', icon: User },
  ];

  const renderMiddlePane = () => {
    switch (activeTab) {
      case 'home':
        return (
          <HomeScreen
            user={user}
            conversations={conversations}
            friends={friends}
            incomingRequests={incomingRequests}
            announcements={announcements}
            loadingData={loadingHomeData}
            activeConversationId={activeConversationId}
            onOpenChat={handleOpenChat}
            onViewProfile={openPublicProfile}
            onNavigateTab={setActiveTab}
            onTogglePin={handleTogglePin}
            onMarkAnnouncementRead={handleMarkAnnouncementRead}
            onRefreshHome={loadAllUserData}
          />
        );
      case 'feed':
        return (
          <SocialFeedScreen
            currentUser={user}
            friends={friends}
            syncTick={profileSyncTick}
            onViewProfile={openPublicProfile}
            onFriendsOrDataChanged={loadAllUserData}
          />
        );
      case 'chats':
        return (
          <ChatsScreen
            user={user}
            conversations={conversations}
            activeConversationId={activeConversationId}
            onOpenChat={handleOpenChat}
            onNavigateTab={setActiveTab}
            onTogglePin={handleTogglePin}
          />
        );
      case 'friends':
        return (
          <FriendsScreen
            currentUser={user}
            friends={friends}
            incomingRequests={incomingRequests}
            outgoingRequests={outgoingRequests}
            onRefreshFriends={refreshFriends}
            onOpenChat={handleOpenChat}
            onViewProfile={openPublicProfile}
          />
        );
      case 'challenges':
        return (
          <ChallengeZoneScreen
            friends={friends}
            onBack={() => setActiveTab('home')}
            onNavigateTab={setActiveTab}
            onSendPromptToFriend={handleSendPromptToFriend}
          />
        );
      case 'profile':
        return (
          <ProfileScreen
            user={user}
            friends={friends}
            onUserUpdated={setUser}
            onNavigateTab={setActiveTab}
            onViewProfile={openPublicProfile}
            onLogout={handleLogout}
          />
        );
      case 'settings':
        return (
          <SettingsScreen
            user={user}
            blockedUsers={blockedUsers}
            onUserUpdated={setUser}
            onRefreshFriends={loadAllUserData}
            onOpenPremium={() => setActiveTab('premium')}
            onOpenAdmin={user.role === 'super_admin' && user.isFounder ? () => setActiveTab('admin') : undefined}
            onOpenAbout={() => setActiveTab('about')}
            onLogout={handleLogout}
          />
        );
      case 'premium':
        return (
          <PremiumScreen
            user={user}
            onUserUpdated={setUser}
            onOpenProfileThemes={() => setActiveTab('profile')}
            onOpenOwnerAdmin={user.role === 'super_admin' && user.isFounder ? () => setActiveTab('admin') : undefined}
            onBack={() => setActiveTab('profile')}
          />
        );
      case 'admin':
        if (user.role !== 'super_admin' || !user.isFounder) {
          return (
            <HomeScreen
              user={user}
              conversations={conversations}
              friends={friends}
              incomingRequests={incomingRequests}
              announcements={announcements}
              loadingData={loadingHomeData}
              activeConversationId={activeConversationId}
              onOpenChat={handleOpenChat}
              onViewProfile={openPublicProfile}
              onNavigateTab={setActiveTab}
              onTogglePin={handleTogglePin}
              onMarkAnnouncementRead={handleMarkAnnouncementRead}
              onRefreshHome={loadAllUserData}
            />
          );
        }
        return <OwnerAdminDashboard user={user} onBack={() => setActiveTab('profile')} />;
      case 'about':
        return <AboutScreen onBack={() => setActiveTab('settings')} />;
    }
  };

  return (
    <div className="h-[100dvh] w-full bg-[#09090D] text-[#F5F4F8] flex overflow-hidden">
      <OfflineIndicator />
      {/* Desktop Left Navigation Rail */}
      <aside className="hidden lg:flex flex-col w-20 xl:w-56 bg-[#0E0D14] border-r border-white/[0.06] shrink-0 py-5 px-3 justify-between">
        <div className="space-y-6">
          <div className="flex items-center gap-3 px-2">
            <img
              src={CHATX_EMBLEM}
              alt="CHATX"
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-xl object-cover border border-violet-500/30 shrink-0"
            />
            <span className="hidden xl:block text-lg font-bold tracking-tight text-white">CHATX</span>
          </div>

          <nav className="space-y-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full min-h-[44px] rounded-xl px-3 flex items-center justify-center xl:justify-between gap-3 transition-colors ${
                    active
                      ? 'bg-violet-600 text-white font-semibold'
                      : 'text-zinc-400 hover:text-white hover:bg-white/[0.05]'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="w-5 h-5 shrink-0" />
                    <span className="hidden xl:inline text-sm">{item.label}</span>
                  </span>
                  {item.badge ? (
                    <span
                      className={`hidden xl:inline-flex min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-semibold items-center justify-center tabular-nums ${
                        active ? 'bg-white/20 text-white' : 'bg-violet-600 text-white'
                      }`}
                    >
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setActiveTab('premium')}
              className={`w-full min-h-[44px] rounded-xl px-3 flex items-center justify-center xl:justify-start gap-3 transition-colors ${
                activeTab === 'premium'
                  ? 'bg-sky-600 text-white font-semibold'
                  : 'text-zinc-400 hover:text-white hover:bg-white/[0.05]'
              }`}
            >
              <BadgeCheck className={`w-5 h-5 shrink-0 ${activeTab === 'premium' ? 'text-white' : 'text-sky-400'}`} />
              <span className="hidden xl:inline text-sm">Premium</span>
            </button>

            {user.role === 'super_admin' && user.isFounder && (
              <button
                type="button"
                onClick={() => setActiveTab('admin')}
                className={`w-full min-h-[44px] rounded-xl px-3 flex items-center justify-center xl:justify-start gap-3 transition-colors ${
                  activeTab === 'admin'
                    ? 'bg-amber-600 text-white font-semibold'
                    : 'text-zinc-400 hover:text-white hover:bg-white/[0.05]'
                }`}
              >
                <Crown className={`w-5 h-5 shrink-0 ${activeTab === 'admin' ? 'text-white' : 'text-amber-300'}`} />
                <span className="hidden xl:inline text-sm">Owner Admin</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className={`w-full min-h-[44px] rounded-xl px-3 flex items-center justify-center xl:justify-start gap-3 transition-colors ${
                activeTab === 'settings' || activeTab === 'about'
                  ? 'bg-violet-600 text-white font-semibold'
                  : 'text-zinc-400 hover:text-white hover:bg-white/[0.05]'
              }`}
            >
              <Settings className="w-5 h-5 shrink-0" />
              <span className="hidden xl:inline text-sm">Settings</span>
            </button>
          </nav>
        </div>

        <button
          type="button"
          onClick={() => setActiveTab('profile')}
          className="flex items-center gap-3 p-2 rounded-2xl hover:bg-white/[0.05] transition-colors text-left"
        >
          <UserAvatar src={user.avatarUrl} name={user.displayName} size="sm" isOnline showPresence />
          <div className="hidden xl:block min-w-0">
            <div className="text-xs font-semibold text-white truncate flex items-center gap-1">
              <span className="truncate">{user.displayName}</span>
              {user.isVerified && <VerifiedBadge size="xs" />}
              {user.isFounder && <FounderBadge compact />}
            </div>
            <div className="text-[11px] text-zinc-400 font-mono truncate">{user.chatxId}</div>
          </div>
        </button>
      </aside>

      {/* Mobile: Active Chat takes full screen; Desktop: Middle List Pane + Right Chat Viewport */}
      <div
        className={`flex-1 flex flex-col min-w-0 h-full ${
          activeConversation ? 'hidden lg:flex' : 'flex'
        } ${
          activeTab === 'profile' ||
          activeTab === 'feed' ||
          activeTab === 'settings' ||
          activeTab === 'about' ||
          activeTab === 'premium' ||
          activeTab === 'admin' ||
          activeTab === 'challenges'
            ? 'lg:flex-1'
            : 'lg:w-[390px] xl:w-[420px] lg:flex-none lg:border-r lg:border-white/[0.06]'
        }`}
      >
        <motion.div
          key={activeTab}
          initial={{ opacity: 0.72, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          className="h-full flex flex-col min-h-0"
        >
          {renderMiddlePane()}
        </motion.div>
      </div>

      {/* Right Chat Viewport (Desktop always visible when not on full-width tabs; Mobile visible when conversation active) */}
      {(activeConversation ||
        (activeTab !== 'profile' &&
          activeTab !== 'feed' &&
          activeTab !== 'settings' &&
          activeTab !== 'about' &&
          activeTab !== 'premium' &&
          activeTab !== 'admin' &&
          activeTab !== 'challenges')) && (
        <main
          className={`flex-1 min-w-0 h-full ${
            activeConversation ? 'flex flex-col' : 'hidden lg:flex lg:flex-col'
          }`}
        >
          {activeConversation ? (
            <ChatScreen
              currentUser={user}
              conversationId={activeConversation.id}
              peer={activeConversation.peer}
              disappearingSeconds={activeConversation.disappearingSeconds}
              messages={activeMessages}
              isPeerTyping={Boolean(typingByConversation[activeConversation.id])}
              friends={friends}
              onBack={() => {
                setActiveConversationId(null);
                setActiveMessages([]);
              }}
              onSendMessage={handleSendMessage}
              onDeleteMessage={handleDeleteMessage}
              onTypingChange={handleTypingChange}
              onDisappearingChange={handleDisappearingChange}
              onForwardMessage={handleForwardMessage}
              onBlockPeer={handleBlockPeer}
              onViewPeerProfile={openPublicProfile}
            />
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center px-8 bg-[#09090D]">
              <div className="w-16 h-16 rounded-3xl bg-[#17151F] border border-white/[0.08] flex items-center justify-center text-[#9670FF] mb-5">
                <Shield className="w-7 h-7" />
              </div>
              <h2 className="text-xl font-bold text-white">Private Conversations. Real Connections.</h2>
              <p className="text-sm text-[#A09CB0] mt-2 max-w-md leading-relaxed">
                Select a conversation on the left or open Friends to connect with someone using their username or CHATX ID.
              </p>
            </div>
          )}
        </main>
      )}

      {/* Mobile Floating Liquid Glass Bottom Navigation Bar (hidden inside active ChatScreen) */}
      {!activeConversation && (
        <LiquidGlassNav items={navItems} activeTab={activeTab} onSelectTab={setActiveTab} />
      )}

      {/* Dedicated Public User Profile Screen */}
      {profileStack.length > 0 && (
        <PublicProfileScreen
          targetUserId={profileStack[profileStack.length - 1]}
          currentUserId={user.id}
          friends={friends}
          syncTick={profileSyncTick}
          onBack={closePublicProfile}
          onSelectUser={openPublicProfile}
          onOpenChat={handleOpenChat}
          onEditSelfProfile={() => {
            setProfileStack([]);
            setActiveTab('profile');
          }}
          onFriendsChanged={loadAllUserData}
        />
      )}
    </div>
  );
}

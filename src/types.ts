export const CHATX_EMBLEM = '/src/assets/images/chatx_emblem_1796319413633.jpg';

export const STUDIO_AVATARS = [
  {
    id: 'aurora',
    label: 'Aurora Sphere',
    url: '/src/assets/images/avatar_aurora_1796319414634.jpg',
  },
  {
    id: 'prism',
    label: 'Smoked Prism',
    url: '/src/assets/images/avatar_prism_1796319414427.jpg',
  },
  {
    id: 'wave',
    label: 'Basalt Wave',
    url: '/src/assets/images/avatar_wave_1796319413738.jpg',
  },
  {
    id: 'monolith',
    label: 'Violet Monolith',
    url: '/src/assets/images/avatar_monolith_1796319415652.jpg',
  },
];

export type ProfileThemeId = 'default' | 'royal_sapphire' | 'amethyst_aurora' | 'midnight_gold' | 'cyber_iris';

export type SubscriptionPlanId = 'monthly' | 'yearly';

export interface PremiumPlanInfo {
  id: SubscriptionPlanId;
  name: string;
  priceInr: number;
  amountPaise: number;
  durationDays: number;
  billingLabel: string;
  savingsNote?: string;
}

export interface SubscriptionSummary {
  id: string;
  plan: SubscriptionPlanId;
  status: 'active' | 'expired' | 'cancelled';
  autoRenew: boolean;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  cancelledAt: string | null;
}

export type PaymentStatusCode = 'pending' | 'verified' | 'failed';
export type PaymentStatusLabel = 'Pending' | 'Successful' | 'Failed';

export interface UpiPaymentConfig {
  upiId: string;
  receiverName: string;
}

export interface PaymentHistoryItem {
  id: string;
  orderReference: string;
  plan: SubscriptionPlanId;
  amountInr: number;
  currency: string;
  paymentMethod: string;
  upiId: string;
  receiverName: string;
  gatewayProvider: string;
  gatewayOrderId: string;
  gatewayPaymentId: string | null;
  status: PaymentStatusCode;
  statusLabel: PaymentStatusLabel;
  upiUri: string | null;
  reviewNote: string;
  createdAt: string;
  verifiedAt: string | null;
}

export interface AdminPaymentOrderItem extends PaymentHistoryItem {
  user: PublicUser & { email: string; accountStatus: AccountStatus };
}

export interface AdminPaymentsSummary {
  totalOrders: number;
  pendingCount: number;
  successfulCount: number;
  failedCount: number;
  totalRevenueInr: number;
}

export type UserRole = 'super_admin' | 'user';
export type AccountStatus = 'active' | 'suspended';
export type VerificationAccessSource = 'founder' | 'founder_grant' | 'paid' | 'none';
export type VerificationRequestStatus = 'pending' | 'approved' | 'rejected';

export interface FounderGrantItem {
  user: PublicUser;
  note: string;
  grantedAt: string;
}

export interface VerificationRequestItem {
  id: string;
  userId: string;
  reason: string;
  status: VerificationRequestStatus;
  reviewNote: string;
  createdAt: string;
  reviewedAt: string | null;
}

export interface AdminVerificationRequestItem extends VerificationRequestItem {
  user: PublicUser & { email: string; accountStatus: AccountStatus };
}

export interface AdminUserRecord extends PublicUser {
  email: string;
  role: UserRole;
  accountStatus: AccountStatus;
  accessSource: VerificationAccessSource;
  hasPaidSubscription: boolean;
  hasFounderGrant: boolean;
  subscription: SubscriptionSummary | null;
  createdAt: string;
}

export interface AdminOverviewStats {
  totalUsers: number;
  verifiedUsers: number;
  paidVerifiedUsers: number;
  freeVerifiedUsers: number;
  ownerCount: number;
  pendingRequests: number;
  pendingPayments: number;
  suspendedUsers: number;
  totalConversations: number;
  totalMessages: number;
  totalMediaFiles: number;
  activeSessions: number;
}

export interface AdminAuditLogItem {
  id: string;
  actorId: string;
  actorName: string;
  actorUsername: string;
  action: string;
  targetUserId: string | null;
  targetName: string | null;
  targetUsername: string | null;
  details: string;
  ipAddress: string;
  createdAt: string;
}

export interface OtpStatusInfo {
  emailMasked: string;
  expiresAt: string | null;
  resendAvailableAt: string | null;
  attemptsUsed: number;
  attemptsRemaining: number;
  maxAttempts: number;
  lockedByAttempts: boolean;
  expired: boolean;
}

export type RecoveryChannel = 'email' | 'sms';

export interface RecoveryCapabilities {
  emailAvailable: boolean;
  firebaseEmailResetAvailable?: boolean;
  smsAvailable: boolean;
}

export interface RecoveryChallengeStatus {
  channel: RecoveryChannel;
  expiresAt: string;
  resendAvailableAt: string;
  attemptsUsed: number;
  attemptsRemaining: number;
  maxAttempts: number;
  lockedByAttempts: boolean;
  expired: boolean;
}

export interface SelfUser {
  id: string;
  chatxId: string;
  username: string;
  displayName: string;
  email: string;
  phone: string | null;
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  avatarUrl: string;
  bio: string;
  showOnlineStatus: boolean;
  friendRequestPolicy: 'everyone' | 'nobody';
  friendsListVisibility: FriendsListVisibility;
  accountPrivacy: AccountPrivacy;
  publicKeyJwk: string | null;
  role: UserRole;
  accountStatus: AccountStatus;
  isFounder: boolean;
  isVerified: boolean;
  accessSource: VerificationAccessSource;
  profileTheme: ProfileThemeId;
  subscription: SubscriptionSummary | null;
  lastSeenAt: string;
  createdAt: string;
}

export type FriendsListVisibility = 'everyone' | 'friends' | 'nobody';
export type AccountPrivacy = 'public' | 'private';
export type SocialVisibility = 'public' | 'friends';

export interface PublicUser {
  id: string;
  chatxId: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  bio: string;
  publicKeyJwk: string | null;
  isFounder: boolean;
  isVerified: boolean;
  profileTheme: ProfileThemeId;
  isOnline: boolean;
  lastSeenAt: string | null;
}

export interface SearchUserResult extends PublicUser {
  isFriend: boolean;
  isBlocked: boolean;
  acceptsRequests: boolean;
  outgoingRequestId: string | null;
  incomingRequestId: string | null;
}

export interface PublicUserProfile extends PublicUser {
  isSelf: boolean;
  isFriend: boolean;
  isBlockedByMe: boolean;
  acceptsRequests: boolean;
  outgoingRequestId: string | null;
  incomingRequestId: string | null;
  friendsCount: number;
  canViewFriendsList: boolean;
  friendsListVisibility: FriendsListVisibility;
  accountPrivacy: AccountPrivacy;
  postsCount: number;
  canViewPosts: boolean;
  hasActiveStory: boolean;
  hasUnviewedStory: boolean;
  joinedAt: string;
}

export interface SocialPostAuthor extends PublicUser {
  hasActiveStory?: boolean;
  hasUnviewedStory?: boolean;
}

export interface SocialPostItem {
  id: string;
  authorId: string;
  author: SocialPostAuthor;
  mediaUrl: string;
  mediaName: string | null;
  mediaMime: string | null;
  mediaSize: number | null;
  mediaWidth: number | null;
  mediaHeight: number | null;
  caption: string;
  visibility: SocialVisibility;
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  isLikedByMe: boolean;
  canDelete: boolean;
  createdAt: string;
}

export interface SocialCommentItem {
  id: string;
  postId: string;
  authorId: string;
  author: PublicUser;
  content: string;
  canDelete: boolean;
  createdAt: string;
}

export interface StoryViewerItem {
  user: PublicUser;
  viewedAt: string;
}

export interface SocialStoryItem {
  id: string;
  authorId: string;
  mediaUrl: string;
  mediaType: 'image' | 'video';
  mediaMime: string | null;
  mediaSize: number | null;
  durationSeconds: number;
  caption: string;
  visibility: SocialVisibility;
  isViewedByMe: boolean;
  viewsCount: number | null;
  canDelete: boolean;
  createdAt: string;
  expiresAt: string;
}

export interface StoryTrayGroup {
  author: PublicUser;
  stories: SocialStoryItem[];
  hasUnviewed: boolean;
  isSelf: boolean;
  latestCreatedAt: string;
}

export type SocialReportTargetType = 'post' | 'story' | 'comment' | 'user';

export interface PublicProfileFriendItem extends PublicUser {
  isFriendWithViewer: boolean;
}

export interface FriendRequestItem {
  requestId: string;
  createdAt: string;
  user: PublicUser;
}

export interface BlockedUserItem {
  blockedAt: string;
  user: PublicUser;
}

export type MessageType = 'text' | 'image' | 'video' | 'file' | 'voice' | 'sticker';
export type MediaQuality = 'standard' | 'hd';

export interface ReplyPreview {
  id: string;
  senderId: string;
  type: MessageType;
  content: string;
  mediaName?: string | null;
  mediaQuality?: MediaQuality | null;
  deletedForAll: boolean;
}

export interface MessageItem {
  id: string;
  conversationId: string;
  senderId: string;
  type: MessageType;
  content: string;
  mediaUrl: string | null;
  mediaName: string | null;
  mediaMime: string | null;
  mediaSize: number | null;
  mediaQuality?: MediaQuality | null;
  mediaWidth?: number | null;
  mediaHeight?: number | null;
  replyToId: string | null;
  replyPreview: ReplyPreview | null;
  forwardedFrom: string | null;
  isEncrypted: boolean;
  iv: string | null;
  ciphertext: string | null;
  expiresAt: string | null;
  readAt: string | null;
  deletedForAll: boolean;
  createdAt: string;
}

export interface ConversationSummary {
  id: string;
  peer: PublicUser;
  disappearingSeconds: number;
  unreadCount: number;
  lastMessage: MessageItem | null;
  isPinned?: boolean;
  pinnedAt?: string | null;
  updatedAt: string;
}

export type AnnouncementCategory = 'update' | 'feature' | 'security' | 'maintenance';

export interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  category: AnnouncementCategory;
  createdAt: string;
  isRead: boolean;
  author: {
    id: string;
    displayName: string;
    username: string;
    avatarUrl: string;
    isFounder: boolean;
  };
}

export interface ChallengeItem {
  key: string;
  title: string;
  description: string;
  actionLabel: string;
  actionTab: 'home' | 'chats' | 'friends' | 'profile';
  promptText: string | null;
  completed: boolean;
  completedAt: string | null;
}

export type MainTab = 'home' | 'feed' | 'chats' | 'friends' | 'profile' | 'settings' | 'about' | 'premium' | 'admin' | 'challenges';

export const PREMIUM_THEMES: {
  id: ProfileThemeId;
  label: string;
  description: string;
  cardClass: string;
  avatarRingClass: string;
  swatchClass: string;
  premiumOnly: boolean;
}[] = [
  {
    id: 'default',
    label: 'Obsidian',
    description: 'Classic CHATX minimal dark finish',
    cardClass: 'bg-[#101016] border-white/[0.08]',
    avatarRingClass: '',
    swatchClass: 'from-zinc-800 to-[#0B0B10]',
    premiumOnly: false,
  },
  {
    id: 'royal_sapphire',
    label: 'Verified Sapphire',
    description: 'Deep cobalt sheen with verified blue accent border',
    cardClass: 'bg-gradient-to-br from-[#0F172A] via-[#101018] to-[#0B1220] border-sky-500/35 shadow-[0_0_30px_-12px_rgba(56,189,248,0.4)]',
    avatarRingClass: 'ring-2 ring-sky-400/70 ring-offset-2 ring-offset-[#07070A]',
    swatchClass: 'from-sky-500 to-indigo-700',
    premiumOnly: true,
  },
  {
    id: 'amethyst_aurora',
    label: 'Amethyst Aurora',
    description: 'Rich obsidian-violet finish with luminous edge',
    cardClass: 'bg-gradient-to-br from-[#1B1030] via-[#101018] to-[#120B24] border-violet-400/40 shadow-[0_0_30px_-12px_rgba(139,92,246,0.45)]',
    avatarRingClass: 'ring-2 ring-violet-400/75 ring-offset-2 ring-offset-[#07070A]',
    swatchClass: 'from-violet-500 to-fuchsia-700',
    premiumOnly: true,
  },
  {
    id: 'midnight_gold',
    label: 'Midnight Champagne',
    description: 'Dark titanium glass with warm champagne highlights',
    cardClass: 'bg-gradient-to-br from-[#1C170F] via-[#101016] to-[#14110B] border-amber-400/35 shadow-[0_0_30px_-12px_rgba(251,191,36,0.3)]',
    avatarRingClass: 'ring-2 ring-amber-400/70 ring-offset-2 ring-offset-[#07070A]',
    swatchClass: 'from-amber-400 to-stone-700',
    premiumOnly: true,
  },
  {
    id: 'cyber_iris',
    label: 'Iris Spectrum',
    description: 'Cool indigo-cyan perimeter glow',
    cardClass: 'bg-gradient-to-br from-[#0D1A26] via-[#10101A] to-[#16102A] border-cyan-400/35 shadow-[0_0_30px_-12px_rgba(34,211,238,0.35)]',
    avatarRingClass: 'ring-2 ring-cyan-400/70 ring-offset-2 ring-offset-[#07070A]',
    swatchClass: 'from-cyan-400 to-violet-600',
    premiumOnly: true,
  },
];

export const DISAPPEARING_OPTIONS = [
  { seconds: 0, label: 'Off' },
  { seconds: 30, label: '30 seconds' },
  { seconds: 300, label: '5 minutes' },
  { seconds: 3600, label: '1 hour' },
  { seconds: 86400, label: '24 hours' },
];

export const EMOJI_PALETTE = [
  '😀', '😅', '😊', '😍', '🥳', '😎', '🤔', '😴',
  '👍', '🙌', '👏', '🔥', '💜', '✨', '⚡', '🎯',
  '🚀', '🎉', '🫶', '🤝', '🔒', '🛡️', '👀', '💬',
];

export const STICKER_PACK = [
  { id: 'sticker:wave', label: 'Hey!', glyph: '👋', accent: 'from-violet-600 to-indigo-600' },
  { id: 'sticker:lock', label: 'Private', glyph: '🔐', accent: 'from-purple-600 to-fuchsia-600' },
  { id: 'sticker:spark', label: 'On Point', glyph: '⚡', accent: 'from-indigo-500 to-violet-600' },
  { id: 'sticker:heart', label: 'Respect', glyph: '💜', accent: 'from-violet-500 to-purple-700' },
  { id: 'sticker:rocket', label: 'Shipped', glyph: '🚀', accent: 'from-fuchsia-600 to-violet-700' },
  { id: 'sticker:check', label: 'Verified', glyph: '✓', accent: 'from-emerald-600 to-teal-700' },
];

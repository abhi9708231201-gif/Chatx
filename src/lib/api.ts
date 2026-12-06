import type {
  AccountStatus,
  AdminAuditLogItem,
  AdminOverviewStats,
  AdminPaymentOrderItem,
  AdminPaymentsSummary,
  AdminUserRecord,
  AdminVerificationRequestItem,
  AnnouncementCategory,
  AnnouncementItem,
  BlockedUserItem,
  ChallengeItem,
  ConversationSummary,
  FounderGrantItem,
  FriendRequestItem,
  MediaQuality,
  MessageItem,
  MessageType,
  OtpStatusInfo,
  PaymentHistoryItem,
  PremiumPlanInfo,
  PublicProfileFriendItem,
  PublicUser,
  PublicUserProfile,
  RecoveryCapabilities,
  RecoveryChallengeStatus,
  RecoveryChannel,
  SearchUserResult,
  SelfUser,
  SocialCommentItem,
  SocialPostItem,
  SocialReportTargetType,
  SocialStoryItem,
  SocialVisibility,
  StoryTrayGroup,
  StoryViewerItem,
  SubscriptionPlanId,
  UpiPaymentConfig,
  VerificationAccessSource,
  VerificationRequestItem,
} from '../types';

export class ApiError extends Error {
  status: number;
  code?: string;
  retryAfterSeconds?: number;
  otpStatus?: OtpStatusInfo;
  challenge?: RecoveryChallengeStatus;

  constructor(
    message: string,
    opts: {
      status: number;
      code?: string;
      retryAfterSeconds?: number;
      otpStatus?: OtpStatusInfo;
      challenge?: RecoveryChallengeStatus;
    }
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = opts.status;
    this.code = opts.code;
    this.retryAfterSeconds = opts.retryAfterSeconds;
    this.otpStatus = opts.otpStatus;
    this.challenge = opts.challenge;
  }
}

let inMemoryToken: string | null = null;
const mediaBlobCache = new Map<string, string>();
let activeRefreshPromise: Promise<{ token: string; user: SelfUser } | null> | null = null;
let onSessionExpiredHandler: (() => void) | null = null;

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
  if (!token) {
    for (const url of mediaBlobCache.values()) {
      URL.revokeObjectURL(url);
    }
    mediaBlobCache.clear();
  }
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export function setSessionExpiredHandler(handler: (() => void) | null) {
  onSessionExpiredHandler = handler;
}

export async function refreshAuthSession(
  publicKeyJwk?: string | null
): Promise<{ token: string; user: SelfUser } | null> {
  if (activeRefreshPromise) return activeRefreshPromise;

  activeRefreshPromise = (async () => {
    const res = await fetch('/api/auth/refresh', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'CHATX-Client',
      },
      body: JSON.stringify(publicKeyJwk ? { publicKeyJwk } : {}),
    });

    if (res.status === 401 || res.status === 403) {
      setAuthToken(null);
      return null;
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.token || !data?.user) {
      throw new Error(typeof data?.error === 'string' ? data.error : `Refresh failed (${res.status})`);
    }

    setAuthToken(data.token);
    return { token: data.token as string, user: data.user as SelfUser };
  })();

  try {
    return await activeRefreshPromise;
  } finally {
    activeRefreshPromise = null;
  }
}

const SKIP_AUTO_REFRESH_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/register/precheck',
  '/api/auth/reset-password',
  '/api/auth/recovery/capabilities',
  '/api/auth/recovery/request',
  '/api/auth/recovery/resend',
  '/api/auth/recovery/verify-otp',
  '/api/auth/recovery/reset-password',
  '/api/auth/refresh',
  '/api/auth/logout',
]);

async function apiRequest<T>(path: string, init: RequestInit = {}, allowRetry = true): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Requested-With', 'CHATX-Client');
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  const res = await fetch(path, { ...init, headers, credentials: 'same-origin' });

  if (res.status === 401 && allowRetry && !SKIP_AUTO_REFRESH_PATHS.has(path)) {
    const refreshed = await refreshAuthSession().catch(() => null);
    if (refreshed?.token) {
      return apiRequest<T>(path, init, false);
    }
    onSessionExpiredHandler?.();
  }

  const rawText = await res.text().catch(() => '');
  let parsed: unknown = null;
  if (rawText.trim().length > 0) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }
  }
  const data =
    parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : ({} as Record<string, unknown>);

  if (!res.ok) {
    throw new ApiError(
      typeof data.error === 'string' ? data.error : `Request failed (${res.status})`,
      {
        status: res.status,
        code: typeof data.code === 'string' ? data.code : undefined,
        retryAfterSeconds: typeof data.retryAfterSeconds === 'number' ? data.retryAfterSeconds : undefined,
        otpStatus: data.otpStatus as OtpStatusInfo | undefined,
        challenge: data.challenge as RecoveryChallengeStatus | undefined,
      }
    );
  }

  if (res.status !== 204 && parsed === null) {
    throw new ApiError('Unexpected response from CHATX server. Please refresh and try again.', {
      status: res.status,
      code: 'INVALID_JSON_RESPONSE',
    });
  }

  return data as T;
}

export async function fetchAuthorizedMediaUrl(mediaPath: string, allowRetry = true): Promise<string> {
  const cached = mediaBlobCache.get(mediaPath);
  if (cached) return cached;
  const headers = new Headers();
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  const res = await fetch(mediaPath, { headers, credentials: 'same-origin' });
  if (res.status === 401 && allowRetry) {
    const refreshed = await refreshAuthSession().catch(() => null);
    if (refreshed?.token) {
      return fetchAuthorizedMediaUrl(mediaPath, false);
    }
  }
  if (!res.ok) throw new Error('Unable to load media');
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  mediaBlobCache.set(mediaPath, objectUrl);
  return objectUrl;
}

export async function downloadAuthorizedMedia(
  mediaPath: string,
  fileName?: string | null,
  allowRetry = true
): Promise<void> {
  const headers = new Headers();
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  const separator = mediaPath.includes('?') ? '&' : '?';
  const res = await fetch(`${mediaPath}${separator}download=1`, { headers, credentials: 'same-origin' });
  if (res.status === 401 && allowRetry) {
    const refreshed = await refreshAuthSession().catch(() => null);
    if (refreshed?.token) {
      return downloadAuthorizedMedia(mediaPath, fileName, false);
    }
  }
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(typeof errData?.error === 'string' ? errData.error : 'Unable to download media');
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = fileName || 'chatx-photo';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  }
}

export const api = {
  health: () => apiRequest<{ ok: boolean }>('/api/health'),

  registerPrecheck: (payload: {
    displayName: string;
    username: string;
    email: string;
    phone?: string;
    password: string;
  }) =>
    apiRequest<{ ok: boolean }>('/api/auth/register/precheck', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  register: (payload: {
    displayName: string;
    username: string;
    email: string;
    phone?: string;
    password: string;
    avatarUrl?: string;
    publicKeyJwk?: string | null;
    rememberMe?: boolean;
    firebaseIdToken: string;
  }) =>
    apiRequest<{ token: string; user: SelfUser; recoveryKey: string; otpStatus: OtpStatusInfo | null }>(
      '/api/auth/register',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  verifyFirebaseEmail: (firebaseIdToken: string) =>
    apiRequest<{ verified: boolean; message: string; user: SelfUser }>('/api/auth/firebase/verify-email', {
      method: 'POST',
      body: JSON.stringify({ firebaseIdToken }),
    }),

  linkFirebaseUid: (firebaseIdToken: string) =>
    apiRequest<{ ok: boolean; user: SelfUser }>('/api/auth/firebase/link', {
      method: 'POST',
      body: JSON.stringify({ firebaseIdToken }),
    }),

  getOtpStatus: () =>
    apiRequest<{ verified: boolean; otpStatus: OtpStatusInfo | null }>('/api/auth/otp/status'),

  verifyEmailOtp: (code: string) =>
    apiRequest<{ verified: boolean; message: string; user: SelfUser }>('/api/auth/otp/verify', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),

  resendEmailOtp: () =>
    apiRequest<{ ok: boolean; message: string; otpStatus: OtpStatusInfo }>('/api/auth/otp/resend', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  getRecoveryCapabilities: () =>
    apiRequest<RecoveryCapabilities>('/api/auth/recovery/capabilities'),

  requestPasswordRecovery: (contact: string, channel: RecoveryChannel) =>
    apiRequest<{
      ok: boolean;
      challengeToken: string;
      challenge: RecoveryChallengeStatus;
      message: string;
    }>('/api/auth/recovery/request', {
      method: 'POST',
      body: JSON.stringify({ contact, channel }),
    }),

  resendPasswordRecoveryOtp: (challengeToken: string) =>
    apiRequest<{
      ok: boolean;
      challengeToken: string;
      challenge: RecoveryChallengeStatus;
      message: string;
    }>('/api/auth/recovery/resend', {
      method: 'POST',
      body: JSON.stringify({ challengeToken }),
    }),

  verifyPasswordRecoveryOtp: (challengeToken: string, code: string) =>
    apiRequest<{
      verified: boolean;
      resetToken: string;
      expiresInSeconds: number;
      message: string;
    }>('/api/auth/recovery/verify-otp', {
      method: 'POST',
      body: JSON.stringify({ challengeToken, code }),
    }),

  completePasswordRecovery: (payload: { resetToken: string; newPassword: string; confirmPassword: string }) =>
    apiRequest<{ ok: boolean; message: string }>('/api/auth/recovery/reset-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: {
    identifier: string;
    password: string;
    publicKeyJwk?: string | null;
    rememberMe?: boolean;
    firebaseIdToken?: string;
  }) =>
    apiRequest<{ token: string; user: SelfUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  refresh: (publicKeyJwk?: string | null) => refreshAuthSession(publicKeyJwk),

  logout: () =>
    apiRequest<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  resetPassword: (payload: { email: string; recoveryKey: string; newPassword: string }) =>
    apiRequest<{ ok: boolean; newRecoveryKey: string }>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getMe: () => apiRequest<{ user: SelfUser }>('/api/auth/me'),

  updateProfile: (
    payload: Partial<
      Pick<
        SelfUser,
        | 'displayName'
        | 'username'
        | 'phone'
        | 'bio'
        | 'avatarUrl'
        | 'showOnlineStatus'
        | 'friendRequestPolicy'
        | 'friendsListVisibility'
        | 'accountPrivacy'
        | 'publicKeyJwk'
        | 'profileTheme'
      >
    >
  ) =>
    apiRequest<{ user: SelfUser }>('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getPremiumStatus: () =>
    apiRequest<{
      plans: PremiumPlanInfo[];
      gatewayConfigured: boolean;
      provider: string;
      upiConfig: UpiPaymentConfig;
      user: SelfUser;
      recentPayments: PaymentHistoryItem[];
    }>('/api/premium/status'),

  initiateUpiPayment: (plan: SubscriptionPlanId) =>
    apiRequest<{
      payment: PaymentHistoryItem;
      upiConfig: UpiPaymentConfig;
    }>('/api/premium/upi/initiate', {
      method: 'POST',
      body: JSON.stringify({ plan }),
    }),

  createPremiumOrder: (plan: SubscriptionPlanId) =>
    apiRequest<{
      orderId: string;
      orderReference: string;
      gatewayOrderId: string;
      amountPaise: number;
      currency: string;
      keyId: string;
      plan: SubscriptionPlanId;
      prefill: { name: string; email: string };
    }>('/api/premium/create-order', {
      method: 'POST',
      body: JSON.stringify({ plan }),
    }),

  verifyPremiumPayment: (payload: {
    orderId: string;
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }) =>
    apiRequest<{ user: SelfUser }>('/api/premium/verify', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  cancelPremiumRenewal: (immediate = false) =>
    apiRequest<{ user: SelfUser }>('/api/premium/cancel-renewal', {
      method: 'POST',
      body: JSON.stringify({ immediate }),
    }),

  getFounderGrants: () => apiRequest<{ grants: FounderGrantItem[] }>('/api/founder/grants'),

  searchFounderUsers: (q: string) =>
    apiRequest<{
      users: (PublicUser & {
        accessSource: VerificationAccessSource;
        hasPaidSubscription: boolean;
        hasFounderGrant: boolean;
      })[];
    }>(`/api/founder/users?q=${encodeURIComponent(q)}`),

  grantFounderVerification: (targetUserId: string, note?: string) =>
    apiRequest<{ grant: FounderGrantItem }>('/api/founder/grants', {
      method: 'POST',
      body: JSON.stringify({ targetUserId, note }),
    }),

  revokeFounderVerification: (targetUserId: string) =>
    apiRequest<{ ok: boolean }>(`/api/founder/grants/${encodeURIComponent(targetUserId)}`, {
      method: 'DELETE',
    }),

  getMyVerificationRequest: () =>
    apiRequest<{ request: VerificationRequestItem | null }>('/api/verification/my-request'),

  submitVerificationRequest: (reason: string) =>
    apiRequest<{ request: VerificationRequestItem }>('/api/verification/request', {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  getAdminOverview: () => apiRequest<{ stats: AdminOverviewStats }>('/api/admin/overview'),

  getAdminUsers: (q = '', filter = 'all') =>
    apiRequest<{ users: AdminUserRecord[] }>(
      `/api/admin/users?q=${encodeURIComponent(q)}&filter=${encodeURIComponent(filter)}`
    ),

  adminGrantVerification: (targetUserId: string, note?: string) =>
    apiRequest<{ user: AdminUserRecord }>(`/api/admin/users/${encodeURIComponent(targetUserId)}/verify`, {
      method: 'POST',
      body: JSON.stringify({ note }),
    }),

  adminRemoveVerification: (targetUserId: string) =>
    apiRequest<{ user: AdminUserRecord }>(`/api/admin/users/${encodeURIComponent(targetUserId)}/verify`, {
      method: 'DELETE',
    }),

  adminUpdateUserStatus: (targetUserId: string, status: AccountStatus) =>
    apiRequest<{ user: AdminUserRecord }>(`/api/admin/users/${encodeURIComponent(targetUserId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  getAdminVerificationRequests: (status = 'all') =>
    apiRequest<{ requests: AdminVerificationRequestItem[] }>(
      `/api/admin/verification-requests?status=${encodeURIComponent(status)}`
    ),

  reviewVerificationRequest: (requestId: string, decision: 'approve' | 'reject', reviewNote?: string) =>
    apiRequest<{ request: VerificationRequestItem }>(
      `/api/admin/verification-requests/${encodeURIComponent(requestId)}/review`,
      {
        method: 'POST',
        body: JSON.stringify({ decision, reviewNote }),
      }
    ),

  getAdminAuditLogs: () => apiRequest<{ logs: AdminAuditLogItem[] }>('/api/admin/audit-logs'),

  getAdminPayments: (status = 'all', q = '') =>
    apiRequest<{ summary: AdminPaymentsSummary; payments: AdminPaymentOrderItem[] }>(
      `/api/admin/payments?status=${encodeURIComponent(status)}&q=${encodeURIComponent(q)}`
    ),

  checkAdminPaymentGateway: (orderId: string) =>
    apiRequest<{ payment: PaymentHistoryItem; gatewayPaymentsFound: number }>(
      `/api/admin/payments/${encodeURIComponent(orderId)}/check-gateway`,
      { method: 'POST', body: JSON.stringify({}) }
    ),

  reviewAdminPayment: (orderId: string, decision: 'approve' | 'reject', reviewNote?: string) =>
    apiRequest<{ payment: PaymentHistoryItem }>(`/api/admin/payments/${encodeURIComponent(orderId)}/review`, {
      method: 'POST',
      body: JSON.stringify({ decision, reviewNote }),
    }),

  uploadAvatar: async (blob: Blob, mimeType: string) => {
    const base64Data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Failed to read cropped image'));
      reader.readAsDataURL(blob);
    });
    return apiRequest<{ user: SelfUser }>('/api/profile/avatar', {
      method: 'POST',
      body: JSON.stringify({ mimeType, base64Data }),
    });
  },

  removeAvatar: () =>
    apiRequest<{ user: SelfUser }>('/api/profile/avatar', {
      method: 'DELETE',
    }),

  regenerateRecoveryKey: () =>
    apiRequest<{ recoveryKey: string }>('/api/profile/regenerate-recovery-key', {
      method: 'POST',
    }),

  searchUsers: (q: string) => apiRequest<{ users: SearchUserResult[] }>(`/api/users/search?q=${encodeURIComponent(q)}`),

  getUserProfile: (targetUserId: string) =>
    apiRequest<{ profile: PublicUserProfile }>(`/api/users/${encodeURIComponent(targetUserId)}/profile`),

  getUserFriends: (targetUserId: string) =>
    apiRequest<{ friends: PublicProfileFriendItem[]; friendsCount: number }>(
      `/api/users/${encodeURIComponent(targetUserId)}/friends`
    ),

  getSocialFeed: (before?: string) =>
    apiRequest<{ posts: SocialPostItem[]; hasMore: boolean }>(
      `/api/social/feed${before ? `?before=${encodeURIComponent(before)}` : ''}`
    ),

  getUserPosts: (targetUserId: string) =>
    apiRequest<{ posts: SocialPostItem[]; canViewPosts: boolean; accountPrivacy: string }>(
      `/api/social/users/${encodeURIComponent(targetUserId)}/posts`
    ),

  createSocialPost: (payload: {
    mediaUrl: string;
    mediaName?: string | null;
    mediaMime?: string | null;
    mediaSize?: number | null;
    mediaWidth?: number | null;
    mediaHeight?: number | null;
    caption?: string;
    visibility?: SocialVisibility;
  }) =>
    apiRequest<{ post: SocialPostItem }>('/api/social/posts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getSocialPostDetail: (postId: string) =>
    apiRequest<{ post: SocialPostItem; comments: SocialCommentItem[] }>(
      `/api/social/posts/${encodeURIComponent(postId)}`
    ),

  deleteSocialPost: (postId: string) =>
    apiRequest<{ ok: boolean }>(`/api/social/posts/${encodeURIComponent(postId)}`, {
      method: 'DELETE',
    }),

  toggleSocialPostLike: (postId: string) =>
    apiRequest<{ liked: boolean; likesCount: number }>(
      `/api/social/posts/${encodeURIComponent(postId)}/like`,
      { method: 'POST', body: JSON.stringify({}) }
    ),

  getSocialPostComments: (postId: string) =>
    apiRequest<{ comments: SocialCommentItem[] }>(`/api/social/posts/${encodeURIComponent(postId)}/comments`),

  addSocialPostComment: (postId: string, content: string) =>
    apiRequest<{ comment: SocialCommentItem; commentsCount: number }>(
      `/api/social/posts/${encodeURIComponent(postId)}/comments`,
      { method: 'POST', body: JSON.stringify({ content }) }
    ),

  deleteSocialComment: (commentId: string) =>
    apiRequest<{ ok: boolean; commentsCount: number }>(`/api/social/comments/${encodeURIComponent(commentId)}`, {
      method: 'DELETE',
    }),

  shareSocialPost: (postId: string, payload: { mode: 'copy' } | { mode: 'chat'; friendId: string }) =>
    apiRequest<{ ok: boolean; sharesCount: number }>(
      `/api/social/posts/${encodeURIComponent(postId)}/share`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  getSocialStories: () => apiRequest<{ groups: StoryTrayGroup[] }>('/api/social/stories'),

  getUserStories: (targetUserId: string) =>
    apiRequest<{ author: SocialPostItem['author']; stories: SocialStoryItem[] }>(
      `/api/social/users/${encodeURIComponent(targetUserId)}/stories`
    ),

  createSocialStory: (payload: {
    mediaUrl: string;
    mediaType: 'image' | 'video';
    mediaMime?: string | null;
    mediaSize?: number | null;
    durationSeconds?: number;
    caption?: string;
    visibility?: SocialVisibility;
  }) =>
    apiRequest<{ story: SocialStoryItem }>('/api/social/stories', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  markStoryViewed: (storyId: string) =>
    apiRequest<{ ok: boolean }>(`/api/social/stories/${encodeURIComponent(storyId)}/view`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  getStoryViews: (storyId: string) =>
    apiRequest<{ viewsCount: number; viewers: StoryViewerItem[] }>(
      `/api/social/stories/${encodeURIComponent(storyId)}/views`
    ),

  deleteSocialStory: (storyId: string) =>
    apiRequest<{ ok: boolean }>(`/api/social/stories/${encodeURIComponent(storyId)}`, {
      method: 'DELETE',
    }),

  reportSocialContent: (payload: {
    targetType: SocialReportTargetType;
    targetId: string;
    reason: string;
    details?: string;
  }) =>
    apiRequest<{ ok: boolean; reportId: string }>('/api/social/reports', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getFriendsData: () =>
    apiRequest<{
      friends: PublicUser[];
      incomingRequests: FriendRequestItem[];
      outgoingRequests: FriendRequestItem[];
      blockedUsers: BlockedUserItem[];
    }>('/api/friends'),

  sendFriendRequest: (targetUserId: string) =>
    apiRequest<{ status: string; requestId?: string }>('/api/friends/request', {
      method: 'POST',
      body: JSON.stringify({ targetUserId }),
    }),

  respondFriendRequest: (requestId: string, action: 'accept' | 'reject' | 'cancel') =>
    apiRequest<{ ok: boolean }>(`/api/friends/requests/${encodeURIComponent(requestId)}/respond`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    }),

  removeFriend: (friendId: string) =>
    apiRequest<{ ok: boolean }>(`/api/friends/${encodeURIComponent(friendId)}`, {
      method: 'DELETE',
    }),

  blockUser: (targetId: string) =>
    apiRequest<{ ok: boolean }>(`/api/blocks/${encodeURIComponent(targetId)}`, {
      method: 'POST',
    }),

  unblockUser: (targetId: string) =>
    apiRequest<{ ok: boolean }>(`/api/blocks/${encodeURIComponent(targetId)}`, {
      method: 'DELETE',
    }),

  getConversations: () => apiRequest<{ conversations: ConversationSummary[] }>('/api/conversations'),

  pinConversation: (conversationId: string) =>
    apiRequest<{ ok: boolean; isPinned: boolean; pinnedAt: string | null }>(
      `/api/conversations/${encodeURIComponent(conversationId)}/pin`,
      { method: 'POST', body: JSON.stringify({}) }
    ),

  unpinConversation: (conversationId: string) =>
    apiRequest<{ ok: boolean; isPinned: boolean; pinnedAt: string | null }>(
      `/api/conversations/${encodeURIComponent(conversationId)}/pin`,
      { method: 'DELETE' }
    ),

  getAnnouncements: () => apiRequest<{ announcements: AnnouncementItem[] }>('/api/announcements'),

  markAnnouncementRead: (announcementId: string) =>
    apiRequest<{ ok: boolean }>(`/api/announcements/${encodeURIComponent(announcementId)}/read`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  createAdminAnnouncement: (payload: { title: string; body: string; category: AnnouncementCategory }) =>
    apiRequest<{ announcement: AnnouncementItem }>('/api/admin/announcements', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteAdminAnnouncement: (announcementId: string) =>
    apiRequest<{ ok: boolean }>(`/api/admin/announcements/${encodeURIComponent(announcementId)}`, {
      method: 'DELETE',
    }),

  getChallenges: () =>
    apiRequest<{ challenges: ChallengeItem[]; completedCount: number; totalCount: number }>('/api/challenges'),

  completeChallenge: (challengeKey: string) =>
    apiRequest<{ ok: boolean; completedAt: string }>(
      `/api/challenges/${encodeURIComponent(challengeKey)}/complete`,
      { method: 'POST', body: JSON.stringify({}) }
    ),

  openConversation: (peerId: string) =>
    apiRequest<{
      conversation: {
        id: string;
        peer: PublicUser;
        disappearingSeconds: number;
        updatedAt: string;
      };
    }>('/api/conversations/open', {
      method: 'POST',
      body: JSON.stringify({ peerId }),
    }),

  setDisappearingTimer: (conversationId: string, seconds: number) =>
    apiRequest<{ ok: boolean; disappearingSeconds: number }>(
      `/api/conversations/${encodeURIComponent(conversationId)}/disappearing`,
      {
        method: 'PATCH',
        body: JSON.stringify({ seconds }),
      }
    ),

  getMessages: (conversationId: string) =>
    apiRequest<{ messages: MessageItem[] }>(`/api/conversations/${encodeURIComponent(conversationId)}/messages`),

  sendMessage: (
    conversationId: string,
    payload: {
      type: MessageType;
      content?: string;
      mediaUrl?: string | null;
      mediaName?: string | null;
      mediaMime?: string | null;
      mediaSize?: number | null;
      mediaQuality?: MediaQuality | null;
      mediaWidth?: number | null;
      mediaHeight?: number | null;
      replyToId?: string | null;
      forwardedFrom?: string | null;
    }
  ) =>
    apiRequest<{ message: MessageItem }>(`/api/conversations/${encodeURIComponent(conversationId)}/messages`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  markRead: (conversationId: string) =>
    apiRequest<{ ok: boolean }>(`/api/conversations/${encodeURIComponent(conversationId)}/read`, {
      method: 'POST',
    }),

  deleteMessage: (messageId: string, scope: 'me' | 'everyone') =>
    apiRequest<{ ok: boolean }>(`/api/messages/${encodeURIComponent(messageId)}?scope=${scope}`, {
      method: 'DELETE',
    }),

  uploadMedia: async (file: File | Blob, fileName: string, mimeType: string) => {
    const base64Data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsDataURL(file);
    });
    return apiRequest<{
      mediaUrl: string;
      mediaName: string;
      mediaMime: string;
      mediaSize: number;
      mediaQuality: MediaQuality;
      mediaWidth: number | null;
      mediaHeight: number | null;
      category: 'image' | 'video' | 'voice' | 'file';
    }>('/api/media', {
      method: 'POST',
      body: JSON.stringify({ fileName, mimeType, base64Data }),
    });
  },

  uploadMediaWithProgress: async (
    file: Blob | File,
    options: {
      fileName: string;
      mimeType: string;
      quality?: MediaQuality;
      width?: number | null;
      height?: number | null;
      onProgress?: (percent: number) => void;
      onAbortHandle?: (abortFn: () => void) => void;
    },
    allowRetry = true
  ): Promise<{
    mediaUrl: string;
    mediaName: string;
    mediaMime: string;
    mediaSize: number;
    mediaQuality: MediaQuality;
    mediaWidth: number | null;
    mediaHeight: number | null;
    category: 'image' | 'video' | 'voice' | 'file';
  }> => {
    const runXhr = () =>
      new Promise<{
        status: number;
        data: Record<string, unknown>;
      }>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        options.onAbortHandle?.(() => xhr.abort());
        xhr.open('POST', '/api/media/upload', true);
        xhr.withCredentials = true;
        xhr.timeout = 120_000;

        xhr.setRequestHeader('Content-Type', options.mimeType || 'application/octet-stream');
        xhr.setRequestHeader('X-File-Name', encodeURIComponent(options.fileName || 'upload'));
        xhr.setRequestHeader('X-Requested-With', 'CHATX-Client');
        if (options.quality) {
          xhr.setRequestHeader('X-Media-Quality', options.quality);
        }
        if (typeof options.width === 'number' && options.width > 0) {
          xhr.setRequestHeader('X-Media-Width', String(Math.round(options.width)));
        }
        if (typeof options.height === 'number' && options.height > 0) {
          xhr.setRequestHeader('X-Media-Height', String(Math.round(options.height)));
        }
        if (inMemoryToken) {
          xhr.setRequestHeader('Authorization', `Bearer ${inMemoryToken}`);
        }

        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && ev.total > 0) {
            const pct = Math.min(99, Math.round((ev.loaded / ev.total) * 100));
            options.onProgress?.(pct);
          }
        };

        xhr.onload = () => {
          let parsed: Record<string, unknown> = {};
          try {
            parsed = JSON.parse(xhr.responseText || '{}') as Record<string, unknown>;
          } catch {
            parsed = {};
          }
          resolve({ status: xhr.status, data: parsed });
        };

        xhr.onerror = () => reject(new Error('Network error while uploading. Check your connection and retry.'));
        xhr.ontimeout = () => reject(new Error('Upload timed out. Please retry.'));
        xhr.onabort = () => reject(new Error('Upload cancelled.'));

        xhr.send(file);
      });

    const { status, data } = await runXhr();
    if (status === 401 && allowRetry) {
      const refreshed = await refreshAuthSession().catch(() => null);
      if (refreshed?.token) {
        return api.uploadMediaWithProgress(file, options, false);
      }
      onSessionExpiredHandler?.();
    }

    if (status < 200 || status >= 300) {
      throw new Error(typeof data.error === 'string' ? data.error : `Upload failed (${status})`);
    }

    options.onProgress?.(100);
    return data as {
      mediaUrl: string;
      mediaName: string;
      mediaMime: string;
      mediaSize: number;
      mediaQuality: MediaQuality;
      mediaWidth: number | null;
      mediaHeight: number | null;
      category: 'image' | 'video' | 'voice' | 'file';
    };
  },
};

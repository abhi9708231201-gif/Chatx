import { useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  Camera,
  Check,
  ChevronRight,
  Code2,
  Copy,
  Crown,
  Globe,
  Grid3X3,
  ImagePlus,
  Info,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Palette,
  Save,
  Settings,
  Shield,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  Users,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  CHATX_EMBLEM,
  PREMIUM_THEMES,
  STUDIO_AVATARS,
  type AccountPrivacy,
  type BlockedUserItem,
  type FriendsListVisibility,
  type MainTab,
  type ProfileThemeId,
  type PublicUser,
  type SelfUser,
  type SocialPostItem,
} from '../types';
import { ALLOWED_AVATAR_TYPES, AvatarEditorModal, MAX_RAW_AVATAR_BYTES } from './AvatarEditorModal';
import { PostDetailModal } from './PostDetailModal';
import { PWAInstallButton } from './PWAInstallButton';
import { UserAvatar } from './SecureMedia';
import { CreatePostModal, ProfilePhotoGrid } from './SocialComposers';
import { FounderBadge, VerifiedBadge } from './VerificationBadge';

interface ProfileScreenProps {
  user: SelfUser;
  friends?: PublicUser[];
  onUserUpdated: (user: SelfUser) => void;
  onNavigateTab: (tab: MainTab) => void;
  onViewProfile?: (userId: string) => void;
  onLogout: () => void;
}

export function ProfileScreen({
  user,
  friends = [],
  onUserUpdated,
  onNavigateTab,
  onViewProfile,
  onLogout,
}: ProfileScreenProps) {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [username, setUsername] = useState(user.username);
  const [phone, setPhone] = useState(user.phone ?? '');
  const [bio, setBio] = useState(user.bio);
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl);
  const [saving, setSaving] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [status, setStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [editorState, setEditorState] = useState<{ mode: 'gallery' | 'camera'; imageSrc?: string | null } | null>(null);
  const [profileSubTab, setProfileSubTab] = useState<'details' | 'posts'>('details');
  const [myPosts, setMyPosts] = useState<SocialPostItem[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [showCreatePost, setShowCreatePost] = useState(false);
  const [selectedPost, setSelectedPost] = useState<SocialPostItem | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setAvatarUrl(user.avatarUrl);
    setDisplayName(user.displayName);
    setUsername(user.username);
    setPhone(user.phone ?? '');
    setBio(user.bio);
  }, [user.avatarUrl, user.displayName, user.username, user.phone, user.bio]);

  useEffect(() => {
    let active = true;
    setLoadingPosts(true);
    api
      .getUserPosts(user.id)
      .then((res) => {
        if (active) setMyPosts(res.posts);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingPosts(false);
      });
    return () => {
      active = false;
    };
  }, [user.id]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatus(null);
    try {
      const res = await api.updateProfile({
        displayName,
        username,
        phone: phone.trim() || null,
        bio,
        avatarUrl,
      });
      onUserUpdated(res.user);
      setStatus({ type: 'ok', text: 'Profile updated.' });
    } catch (err) {
      setStatus({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save profile.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSelectGalleryFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setStatus(null);
    if (!ALLOWED_AVATAR_TYPES.includes(file.type)) {
      setStatus({ type: 'err', text: 'Unsupported image format. Please choose a JPG, PNG, or WebP file.' });
      return;
    }
    if (file.size === 0 || file.size > MAX_RAW_AVATAR_BYTES) {
      setStatus({ type: 'err', text: 'Image file is too large. Maximum allowed size is 10 MB.' });
      return;
    }
    const url = URL.createObjectURL(file);
    setEditorState({ mode: 'gallery', imageSrc: url });
  };

  const handleSaveCroppedAvatar = async (blob: Blob, mimeType: string) => {
    setAvatarBusy(true);
    setStatus(null);
    try {
      const res = await api.uploadAvatar(blob, mimeType);
      setAvatarUrl(res.user.avatarUrl);
      onUserUpdated(res.user);
      setStatus({ type: 'ok', text: 'Profile picture updated and synced.' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to upload profile picture.';
      setStatus({ type: 'err', text: msg });
      throw err;
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleRemovePhoto = async () => {
    setAvatarBusy(true);
    setStatus(null);
    try {
      const res = await api.removeAvatar();
      setAvatarUrl(res.user.avatarUrl);
      onUserUpdated(res.user);
      setStatus({ type: 'ok', text: 'Profile picture reset to default CHATX avatar.' });
    } catch (err) {
      setStatus({ type: 'err', text: err instanceof Error ? err.message : 'Unable to remove profile picture.' });
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleSelectPreset = async (presetUrl: string) => {
    setAvatarBusy(true);
    setStatus(null);
    try {
      setAvatarUrl(presetUrl);
      const res = await api.updateProfile({ avatarUrl: presetUrl });
      onUserUpdated(res.user);
      setStatus({ type: 'ok', text: 'Profile avatar updated.' });
    } catch (err) {
      setAvatarUrl(user.avatarUrl);
      setStatus({ type: 'err', text: err instanceof Error ? err.message : 'Unable to update avatar.' });
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleSelectTheme = async (themeId: ProfileThemeId, premiumOnly: boolean) => {
    if (premiumOnly && !user.isVerified) {
      onNavigateTab('premium');
      return;
    }
    setAvatarBusy(true);
    setStatus(null);
    try {
      const res = await api.updateProfile({ profileTheme: themeId });
      onUserUpdated(res.user);
      setStatus({ type: 'ok', text: 'Profile theme updated.' });
    } catch (err) {
      setStatus({ type: 'err', text: err instanceof Error ? err.message : 'Unable to update theme.' });
    } finally {
      setAvatarBusy(false);
    }
  };

  const isDefaultAvatar = avatarUrl === CHATX_EMBLEM;
  const activeTheme =
    PREMIUM_THEMES.find((t) => t.id === (user.isVerified ? user.profileTheme : 'default')) || PREMIUM_THEMES[0];

  return (
    <div className="flex flex-col h-full">
      <header className="sticky top-0 z-20 flex items-center justify-between px-4 sm:px-5 h-14 bg-[#07070A]/90 backdrop-blur-md border-b border-white/[0.06] shrink-0">
        <h1 className="text-lg font-bold tracking-tight text-white">Profile</h1>
        <div className="flex items-center gap-2">
          {user.role === 'super_admin' && user.isFounder && (
            <button
              type="button"
              onClick={() => onNavigateTab('admin')}
              className="min-h-[40px] px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/30 text-xs font-semibold text-amber-200 flex items-center gap-1.5"
            >
              <Crown className="w-3.5 h-3.5 text-amber-300" />
              <span className="hidden sm:inline">Owner Admin</span>
              <span className="sm:hidden">Admin</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigateTab('premium')}
            className="min-h-[40px] px-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/25 text-xs font-semibold text-sky-200 flex items-center gap-1.5"
          >
            <VerifiedBadge size="xs" />
            {user.isFounder ? 'Founder Console' : user.isVerified ? 'Premium Active' : 'Get Verified'}
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('settings')}
            className="min-h-[40px] px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-xs font-medium text-zinc-200 flex items-center gap-1.5"
          >
            <Settings className="w-4 h-4 text-violet-400" />
            <span className="hidden sm:inline">Settings</span>
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-6 pb-24 lg:pb-8 max-w-2xl">
        {/* Identity Overview */}
        <div className={`rounded-3xl border p-5 space-y-4 transition-all ${activeTheme.cardClass}`}>
          <div className="flex flex-col sm:flex-row sm:items-center gap-5">
            <div className={`relative self-start rounded-2xl ${activeTheme.avatarRingClass}`}>
              <UserAvatar src={avatarUrl} name={displayName} size="xl" />
              {avatarBusy && (
                <div className="absolute inset-0 rounded-2xl bg-black/70 flex items-center justify-center">
                  <Loader2 className="w-5 h-5 animate-spin text-violet-400" />
                </div>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleSelectGalleryFile}
                className="hidden"
              />
            </div>

            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-xl font-bold text-white truncate">{user.displayName}</h2>
                {user.isVerified && <VerifiedBadge size="md" />}
                {user.isFounder && <FounderBadge />}
              </div>
              <div className="text-sm text-zinc-400">
                <span className={user.isVerified ? 'text-sky-300 font-medium' : ''}>@{user.username}</span> ·{' '}
                {user.email}
              </div>
              <div className="flex items-center gap-2 pt-1">
                <span className="font-mono text-xs text-violet-300">CHATX ID: {user.chatxId}</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(user.chatxId).catch(() => {});
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1800);
                  }}
                  className="text-xs text-zinc-300 hover:text-white flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.06]"
                >
                  {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          </div>

          {/* Photo Action Controls */}
          <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-white/[0.06]">
            <button
              type="button"
              disabled={avatarBusy}
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[40px] px-3.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload Photo
            </button>
            <button
              type="button"
              disabled={avatarBusy}
              onClick={() => setEditorState({ mode: 'camera' })}
              className="min-h-[40px] px-3.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-50 text-zinc-200 text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <Camera className="w-3.5 h-3.5 text-violet-400" />
              Take Photo
            </button>
            {!isDefaultAvatar && (
              <button
                type="button"
                disabled={avatarBusy}
                onClick={handleRemovePhoto}
                className="min-h-[40px] px-3.5 rounded-xl bg-white/[0.04] hover:bg-red-500/15 disabled:opacity-50 text-zinc-300 hover:text-red-200 text-xs font-medium flex items-center gap-1.5 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove Photo
              </button>
            )}
          </div>

          {!user.isVerified && (
            <div className="pt-3 border-t border-white/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <VerifiedBadge size="md" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white">Get Verified on CHATX</div>
                  <div className="text-[11px] text-zinc-400">
                    Blue verified badge &amp; exclusive profile themes · ₹49/mo or ₹399/yr via UPI
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('premium')}
                className="min-h-[40px] px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5 shrink-0 transition-colors"
              >
                <BadgeCheck className="w-4 h-4" />
                Get Verified
              </button>
            </div>
          )}
        </div>

        {/* Profile Details vs Posts 3-Column Gallery Tab Switcher */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#101016] border border-white/[0.08]">
          <button
            type="button"
            onClick={() => setProfileSubTab('details')}
            className={`min-h-[42px] rounded-xl text-xs font-semibold transition-colors ${
              profileSubTab === 'details'
                ? 'bg-violet-600 text-white shadow'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            Edit Profile
          </button>
          <button
            type="button"
            onClick={() => setProfileSubTab('posts')}
            className={`min-h-[42px] rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              profileSubTab === 'posts'
                ? 'bg-violet-600 text-white shadow'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Grid3X3 className="w-3.5 h-3.5" />
            <span>Posts</span>
            <span className="tabular-nums opacity-85">({myPosts.length})</span>
          </button>
        </div>

        {profileSubTab === 'posts' ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="text-xs font-medium text-zinc-400">
                Your 3-column photo gallery ({myPosts.length})
              </div>
              <button
                type="button"
                onClick={() => setShowCreatePost(true)}
                className="min-h-[40px] px-3.5 rounded-xl bg-[#9670FF] hover:bg-[#8459FC] text-xs font-semibold text-white flex items-center gap-1.5"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                New Post
              </button>
            </div>
            <ProfilePhotoGrid
              posts={myPosts}
              loading={loadingPosts}
              emptyTitle="Share your first photo"
              emptySubtitle="Photos you post appear here in a 3-column gallery and on the CHATX Feed."
              onSelectPost={(p) => setSelectedPost(p)}
              onCreatePost={() => setShowCreatePost(true)}
            />
          </div>
        ) : (
          <>

        {/* Exclusive Profile Themes */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-medium text-zinc-400 flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5 text-violet-400" />
              Profile Themes
            </label>
            {!user.isVerified && (
              <button
                type="button"
                onClick={() => onNavigateTab('premium')}
                className="text-xs font-semibold text-sky-300 hover:text-sky-200"
              >
                Unlock with Premium →
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            {PREMIUM_THEMES.map((t) => {
              const selected = activeTheme.id === t.id;
              const locked = t.premiumOnly && !user.isVerified;
              return (
                <button
                  key={t.id}
                  type="button"
                  disabled={avatarBusy}
                  onClick={() => handleSelectTheme(t.id, t.premiumOnly)}
                  className={`relative rounded-2xl p-2.5 text-left border transition-all ${
                    selected
                      ? 'border-sky-400 bg-[#141422]'
                      : 'border-white/[0.08] bg-[#101016] hover:border-white/20'
                  }`}
                >
                  <div className={`h-8 rounded-xl bg-gradient-to-br ${t.swatchClass} border border-white/10 mb-2 flex items-center justify-end p-1.5`}>
                    {locked && <Lock className="w-3 h-3 text-white/80" />}
                    {selected && <Check className="w-3 h-3 text-white" />}
                  </div>
                  <div className="text-[11px] font-semibold text-white truncate">{t.label}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Default & Studio Avatar Presets */}
        <div>
          <label className="block text-xs font-medium text-zinc-400 mb-2.5">Default &amp; Studio Avatars</label>
          <div className="grid grid-cols-5 gap-2.5 max-w-md">
            <button
              type="button"
              disabled={avatarBusy}
              onClick={() => handleSelectPreset(CHATX_EMBLEM)}
              title="Default CHATX Avatar"
              className={`rounded-2xl overflow-hidden aspect-square border-2 transition-all ${
                avatarUrl === CHATX_EMBLEM ? 'border-violet-500' : 'border-white/10 opacity-70 hover:opacity-100'
              }`}
            >
              <img
                src={CHATX_EMBLEM}
                alt="Default CHATX Avatar"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </button>
            {STUDIO_AVATARS.map((av) => (
              <button
                key={av.id}
                type="button"
                disabled={avatarBusy}
                onClick={() => handleSelectPreset(av.url)}
                title={av.label}
                className={`rounded-2xl overflow-hidden aspect-square border-2 transition-all ${
                  avatarUrl === av.url ? 'border-violet-500' : 'border-white/10 opacity-70 hover:opacity-100'
                }`}
              >
                <img src={av.url} alt={av.label} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
              </button>
            ))}
          </div>
        </div>

        {status && (
          <div
            className={`rounded-xl px-4 py-3 text-xs border ${
              status.type === 'ok'
                ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-200'
                : 'bg-red-500/10 border-red-500/25 text-red-200'
            }`}
          >
            {status.text}
          </div>
        )}

        {/* Edit Profile Form */}
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1.5">Display Name</label>
              <input
                type="text"
                required
                maxLength={40}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full h-11 rounded-xl bg-[#101016] border border-white/10 px-3.5 text-sm text-white focus:outline-none focus:border-violet-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1.5">Username</label>
              <input
                type="text"
                required
                maxLength={24}
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, ''))}
                className="w-full h-11 rounded-xl bg-[#101016] border border-white/10 px-3.5 text-sm text-white focus:outline-none focus:border-violet-500"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-zinc-300">Recovery Phone</label>
              <span className="text-[11px] text-zinc-500">Optional · International format (e.g. +919876543210)</span>
            </div>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+919876543210"
              className="w-full h-11 rounded-xl bg-[#101016] border border-white/10 px-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-zinc-300">Short Bio</label>
              <span className="text-[11px] text-zinc-500 tabular-nums">{bio.length}/160</span>
            </div>
            <textarea
              rows={3}
              maxLength={160}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Write a short bio for your friends…"
              className="w-full rounded-xl bg-[#101016] border border-white/10 p-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500 resize-none"
            />
          </div>

          <div className="flex items-center gap-3 pt-1">
            <button
              type="submit"
              disabled={saving}
              className="h-11 px-5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-sm font-semibold flex items-center gap-2 transition-colors"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Saving…' : 'Save Changes'}
            </button>

            <button
              type="button"
              onClick={onLogout}
              className="h-11 px-4 rounded-xl bg-white/[0.06] hover:bg-red-500/20 text-zinc-200 hover:text-red-200 text-sm font-medium flex items-center gap-2 transition-colors ml-auto"
            >
              <LogOut className="w-4 h-4" />
              Log Out
            </button>
          </div>
        </form>
          </>
        )}
      </div>

      {editorState && (
        <AvatarEditorModal
          initialMode={editorState.mode}
          initialImageSrc={editorState.imageSrc}
          onClose={() => {
            if (editorState.imageSrc?.startsWith('blob:')) {
              URL.revokeObjectURL(editorState.imageSrc);
            }
            setEditorState(null);
          }}
          onSaveCropped={handleSaveCroppedAvatar}
        />
      )}

      {showCreatePost && (
        <CreatePostModal
          currentUser={user}
          onClose={() => setShowCreatePost(false)}
          onCreated={(created) => {
            setShowCreatePost(false);
            setMyPosts((prev) => [created, ...prev]);
            setStatus({ type: 'ok', text: 'Photo post published.' });
          }}
        />
      )}

      {selectedPost && (
        <PostDetailModal
          postId={selectedPost.id}
          initialPost={selectedPost}
          currentUserId={user.id}
          friends={friends}
          onClose={() => setSelectedPost(null)}
          onViewProfile={(uid) => {
            setSelectedPost(null);
            if (uid !== user.id) onViewProfile?.(uid);
          }}
          onPostUpdated={(updated) => {
            setMyPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
          }}
          onPostDeleted={(deletedId) => {
            setMyPosts((prev) => prev.filter((p) => p.id !== deletedId));
            setStatus({ type: 'ok', text: 'Post deleted.' });
          }}
        />
      )}
    </div>
  );
}

interface SettingsScreenProps {
  user: SelfUser;
  blockedUsers: BlockedUserItem[];
  onUserUpdated: (user: SelfUser) => void;
  onRefreshFriends: () => Promise<void>;
  onOpenPremium: () => void;
  onOpenAdmin?: () => void;
  onOpenAbout: () => void;
  onLogout: () => void;
}

export function SettingsScreen({
  user,
  blockedUsers,
  onUserUpdated,
  onRefreshFriends,
  onOpenPremium,
  onOpenAdmin,
  onOpenAbout,
  onLogout,
}: SettingsScreenProps) {
  const [saving, setSaving] = useState(false);
  const [newRecoveryKey, setNewRecoveryKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [showSpec, setShowSpec] = useState(false);

  const toggleOnlineStatus = async () => {
    setSaving(true);
    try {
      const res = await api.updateProfile({ showOnlineStatus: !user.showOnlineStatus });
      onUserUpdated(res.user);
    } finally {
      setSaving(false);
    }
  };

  const changeFriendPolicy = async (policy: 'everyone' | 'nobody') => {
    setSaving(true);
    try {
      const res = await api.updateProfile({ friendRequestPolicy: policy });
      onUserUpdated(res.user);
    } finally {
      setSaving(false);
    }
  };

  const changeFriendsVisibility = async (visibility: FriendsListVisibility) => {
    setSaving(true);
    try {
      const res = await api.updateProfile({ friendsListVisibility: visibility });
      onUserUpdated(res.user);
    } finally {
      setSaving(false);
    }
  };

  const changeAccountPrivacy = async (privacy: AccountPrivacy) => {
    setSaving(true);
    try {
      const res = await api.updateProfile({ accountPrivacy: privacy });
      onUserUpdated(res.user);
    } finally {
      setSaving(false);
    }
  };

  const handleUnblock = async (targetId: string) => {
    await api.unblockUser(targetId);
    await onRefreshFriends();
  };

  const handleRegenerateKey = async () => {
    const res = await api.regenerateRecoveryKey();
    setNewRecoveryKey(res.recoveryKey);
  };

  return (
    <div className="flex flex-col h-full">
      <header className="sticky top-0 z-20 flex items-center justify-between px-4 sm:px-5 h-14 bg-[#07070A]/90 backdrop-blur-md border-b border-white/[0.06] shrink-0">
        <h1 className="text-lg font-bold tracking-tight text-white">Privacy & Security</h1>
      </header>

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-6 pb-24 lg:pb-8 max-w-2xl">
        <PWAInstallButton variant="card" />

        {/* Privacy Controls */}
        <section className="rounded-3xl bg-[#101016] border border-white/[0.08] divide-y divide-white/[0.06]">
          <div className="p-5 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-white">Show Online & Last Seen Status</div>
              <p className="text-xs text-zinc-400 mt-1">
                When turned off, approved friends cannot see when you are online or your last-seen timestamp.
              </p>
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={toggleOnlineStatus}
              role="switch"
              aria-checked={user.showOnlineStatus}
              className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${
                user.showOnlineStatus ? 'bg-violet-600' : 'bg-zinc-700'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                  user.showOnlineStatus ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <UserCheck className="w-4 h-4 text-violet-400" />
              Who can send you friend requests
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={saving}
                onClick={() => changeFriendPolicy('everyone')}
                className={`h-11 rounded-xl text-xs font-semibold border transition-colors ${
                  user.friendRequestPolicy === 'everyone'
                    ? 'bg-violet-600/20 border-violet-500 text-white'
                    : 'bg-[#07070A] border-white/10 text-zinc-400 hover:text-white'
                }`}
              >
                Anyone with ID or Username
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => changeFriendPolicy('nobody')}
                className={`h-11 rounded-xl text-xs font-semibold border transition-colors ${
                  user.friendRequestPolicy === 'nobody'
                    ? 'bg-violet-600/20 border-violet-500 text-white'
                    : 'bg-[#07070A] border-white/10 text-zinc-400 hover:text-white'
                }`}
              >
                Nobody (Pause Requests)
              </button>
            </div>
          </div>

          <div className="p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Users className="w-4 h-4 text-violet-400" />
              Who can view your friends list
            </div>
            <p className="text-xs text-zinc-400">
              Controls who can tap your friends count on your public profile to see your friends list.
            </p>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'everyone', label: 'Everyone' },
                  { id: 'friends', label: 'Friends Only' },
                  { id: 'nobody', label: 'Only Me' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={saving}
                  onClick={() => changeFriendsVisibility(opt.id)}
                  className={`h-11 rounded-xl text-xs font-semibold border transition-colors ${
                    user.friendsListVisibility === opt.id
                      ? 'bg-violet-600/20 border-violet-500 text-white'
                      : 'bg-[#07070A] border-white/10 text-zinc-400 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Lock className="w-4 h-4 text-violet-400" />
              Account Privacy (Posts &amp; Stories)
            </div>
            <p className="text-xs text-zinc-400">
              When Private, only approved CHATX friends can view your posts, stories, and uploaded media.
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={saving}
                onClick={() => changeAccountPrivacy('public')}
                className={`h-11 rounded-xl text-xs font-semibold border flex items-center justify-center gap-2 transition-colors ${
                  user.accountPrivacy === 'public'
                    ? 'bg-violet-600/20 border-violet-500 text-white'
                    : 'bg-[#07070A] border-white/10 text-zinc-400 hover:text-white'
                }`}
              >
                <Globe className="w-4 h-4" />
                Public Account
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => changeAccountPrivacy('private')}
                className={`h-11 rounded-xl text-xs font-semibold border flex items-center justify-center gap-2 transition-colors ${
                  user.accountPrivacy === 'private'
                    ? 'bg-violet-600/20 border-violet-500 text-white'
                    : 'bg-[#07070A] border-white/10 text-zinc-400 hover:text-white'
                }`}
              >
                <Lock className="w-4 h-4" />
                Private (Friends Only)
              </button>
            </div>
          </div>
        </section>

        {/* Blocked Users */}
        <section className="rounded-3xl bg-[#101016] border border-white/[0.08] p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Shield className="w-4 h-4 text-violet-400" />
            Blocked Users ({blockedUsers.length})
          </div>
          {blockedUsers.length === 0 ? (
            <p className="text-xs text-zinc-400">You have not blocked any accounts.</p>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {blockedUsers.map((b) => (
                <div key={b.user.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <UserAvatar src={b.user.avatarUrl} name={b.user.displayName} size="sm" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-white truncate">{b.user.displayName}</div>
                      <div className="text-xs text-zinc-400 truncate">@{b.user.username}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleUnblock(b.user.id)}
                    className="h-9 px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-zinc-200"
                  >
                    Unblock
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Recovery Key & Open-Source Verification Protocol */}
        <section className="rounded-3xl bg-[#101016] border border-white/[0.08] p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <KeyRound className="w-4 h-4 text-violet-400" />
              Account Recovery Key
            </div>
            <button
              type="button"
              onClick={handleRegenerateKey}
              className="h-9 px-3.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-zinc-200"
            >
              Regenerate Key
            </button>
          </div>
          <p className="text-xs text-zinc-400 leading-relaxed">
            Your recovery key lets you reset your password offline from external email providers. Regenerating invalidates
            your previous key.
          </p>
          {newRecoveryKey && (
            <div className="rounded-2xl bg-[#07070A] border border-violet-500/30 p-3.5 flex items-center justify-between gap-3">
              <code className="font-mono text-xs text-violet-200 select-all">{newRecoveryKey}</code>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(newRecoveryKey).catch(() => {});
                  setCopiedKey(true);
                  setTimeout(() => setCopiedKey(false), 1800);
                }}
                className="text-xs text-zinc-300 hover:text-white flex items-center gap-1"
              >
                {copiedKey ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey ? 'Copied' : 'Copy'}
              </button>
            </div>
          )}

          <div className="pt-2 border-t border-white/[0.06]">
            <button
              type="button"
              onClick={() => setShowSpec((v) => !v)}
              className="w-full flex items-center justify-between text-left py-2 text-sm font-semibold text-white"
            >
              <span className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-violet-400" />
                Open-Source Verification Protocol
              </span>
              <Code2 className="w-4 h-4 text-zinc-400" />
            </button>
            {showSpec && (
              <div className="mt-2 rounded-2xl bg-[#07070A] border border-white/[0.07] p-4 space-y-2 text-xs text-zinc-300 leading-relaxed">
                <div>
                  <span className="text-zinc-400">Session Identity Key:</span> WebCrypto ECDH P-256 public key
                  fingerprint verified per conversation via SHA-256 Safety Numbers.
                </div>
                <div>
                  <span className="text-zinc-400">Transport & Storage:</span> Passwords and recovery keys are salted and
                  hashed with <code className="font-mono text-violet-300">scrypt</code>. API sessions use HMAC-SHA256
                  bearer tokens kept strictly in memory.
                </div>
                <div>
                  <span className="text-zinc-400">Transparency Notice:</span> Standard server-relayed messages and
                  attachments are access-controlled to approved friends and stored on the CHATX server to support multi-device
                  history and disappearing message purging. Always compare Safety Numbers in chat before trusting a peer
                  identity key.
                </div>
              </div>
            )}
          </div>
        </section>

        {/* CHATX Premium Verification */}
        <button
          type="button"
          onClick={onOpenPremium}
          className="w-full rounded-3xl bg-[#101016] hover:bg-[#15151E] border border-sky-400/25 p-5 flex items-center justify-between gap-4 text-left transition-colors"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-300 shrink-0">
              <BadgeCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-semibold text-white">CHATX Premium</span>
                {user.isVerified && <VerifiedBadge size="xs" />}
                {user.isFounder && <FounderBadge compact />}
              </div>
              <p className="text-xs text-zinc-400 mt-0.5 truncate">
                {user.isFounder
                  ? 'Founder Verification Console & permanent free badge'
                  : user.isVerified
                  ? 'Verified badge & exclusive profile themes active'
                  : 'Blue verified badge & themes · ₹49/mo or ₹399/yr'}
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />
        </button>

        {/* Owner Admin Dashboard (strictly visible for super_admin Owner account only) */}
        {user.role === 'super_admin' && user.isFounder && onOpenAdmin && (
          <button
            type="button"
            onClick={onOpenAdmin}
            className="w-full rounded-3xl bg-[#101016] hover:bg-[#15151E] border border-amber-400/30 p-5 flex items-center justify-between gap-4 text-left transition-colors"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-300 shrink-0">
                <Crown className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-white">Owner Admin Dashboard</span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-200 border border-amber-400/25">
                    super_admin
                  </span>
                </div>
                <p className="text-xs text-zinc-400 mt-0.5 truncate">
                  User management, verification requests, app stats &amp; audit logs
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />
          </button>
        )}

        {/* About CHATX */}
        <button
          type="button"
          onClick={onOpenAbout}
          className="w-full rounded-3xl bg-[#101016] hover:bg-[#15151E] border border-white/[0.08] p-5 flex items-center justify-between gap-4 text-left transition-colors"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-violet-600/20 border border-violet-500/30 flex items-center justify-center text-violet-300 shrink-0">
              <Info className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-white">About CHATX</div>
              <p className="text-xs text-zinc-400 mt-0.5 truncate">
                Story, vision &amp; creator · Created by Abhishek
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />
        </button>

        <button
          type="button"
          onClick={onLogout}
          className="w-full h-12 rounded-2xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 text-red-200 text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
        >
          <LogOut className="w-4 h-4" />
          Sign Out of CHATX
        </button>
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import {
  Ban,
  Camera,
  Check,
  Film,
  Flag,
  Globe,
  Heart,
  ImagePlus,
  Loader2,
  Lock,
  MessageCircle,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { api, fetchAuthorizedMediaUrl } from '../lib/api';
import { formatPhotoFileSize, inspectPhotoFile, optimizePhotoForStandard } from '../lib/imageProcessor';
import type {
  SelfUser,
  SocialPostItem,
  SocialReportTargetType,
  SocialStoryItem,
  SocialVisibility,
} from '../types';
import { UserAvatar } from './SecureMedia';

interface StoryRingAvatarProps {
  src: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'xxl';
  shape?: 'rounded' | 'circle';
  isOnline?: boolean;
  showPresence?: boolean;
  hasActiveStory?: boolean;
  hasUnviewedStory?: boolean;
  onClick?: () => void;
  ariaLabel?: string;
}

export function StoryRingAvatar({
  src,
  name,
  size = 'md',
  shape = 'circle',
  isOnline = false,
  showPresence = false,
  hasActiveStory = false,
  hasUnviewedStory = false,
  onClick,
  ariaLabel,
}: StoryRingAvatarProps) {
  const radiusClass = shape === 'circle' ? 'rounded-full' : 'rounded-2xl';
  const ringClass = hasUnviewedStory
    ? 'bg-gradient-to-tr from-[#9670FF] via-fuchsia-500 to-violet-300 p-[2.5px] shadow-[0_0_16px_-4px_rgba(150,112,255,0.65)]'
    : hasActiveStory
    ? 'bg-white/25 p-[2px]'
    : '';

  const inner = (
    <div className={`${radiusClass} ${ringClass} inline-flex items-center justify-center shrink-0 transition-transform`}>
      <div className={`${radiusClass} ${hasActiveStory ? 'bg-[#09090D] p-[2px]' : ''}`}>
        <UserAvatar
          src={src}
          name={name}
          size={size}
          shape={shape}
          isOnline={isOnline}
          showPresence={showPresence}
        />
      </div>
    </div>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel || `View ${name}'s story`}
        className="inline-flex items-center justify-center shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9670FF] active:scale-[0.96] transition-transform"
      >
        {inner}
      </button>
    );
  }
  return inner;
}

interface CreatePostModalProps {
  currentUser: SelfUser;
  onClose: () => void;
  onCreated: (post: SocialPostItem) => void;
}

export function CreatePostModal({ currentUser, onClose, onCreated }: CreatePostModalProps) {
  const isPrivateAccount = currentUser.accountPrivacy === 'private';
  const [caption, setCaption] = useState('');
  const [visibility, setVisibility] = useState<SocialVisibility>(isPrivateAccount ? 'friends' : 'public');
  const [preparing, setPreparing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    url: string;
    blob: Blob;
    fileName: string;
    mimeType: string;
    width: number;
    height: number;
    originalSize: number;
    optimizedSize: number;
    wasCompressed: boolean;
  } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (preview?.url) URL.revokeObjectURL(preview.url);
    };
  }, [preview]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setPreparing(true);
    try {
      const inspected = await inspectPhotoFile(file);
      try {
        const optimized = await optimizePhotoForStandard(inspected);
        const optUrl = URL.createObjectURL(optimized.blob);
        URL.revokeObjectURL(inspected.previewUrl);
        if (preview?.url) URL.revokeObjectURL(preview.url);
        setPreview({
          url: optUrl,
          blob: optimized.blob,
          fileName: optimized.fileName,
          mimeType: optimized.mimeType,
          width: optimized.width,
          height: optimized.height,
          originalSize: inspected.sizeBytes,
          optimizedSize: optimized.sizeBytes,
          wasCompressed: optimized.wasCompressed,
        });
      } catch (innerErr) {
        URL.revokeObjectURL(inspected.previewUrl);
        throw innerErr;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process image.');
    } finally {
      setPreparing(false);
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!preview || uploading) return;
    setUploading(true);
    setUploadPct(0);
    setError(null);
    try {
      const uploaded = await api.uploadMediaWithProgress(preview.blob, {
        fileName: preview.fileName,
        mimeType: preview.mimeType,
        quality: 'standard',
        width: preview.width,
        height: preview.height,
        onProgress: (pct) => setUploadPct(pct),
      });
      const created = await api.createSocialPost({
        mediaUrl: uploaded.mediaUrl,
        mediaName: uploaded.mediaName,
        mediaMime: uploaded.mediaMime,
        mediaSize: uploaded.mediaSize,
        mediaWidth: uploaded.mediaWidth,
        mediaHeight: uploaded.mediaHeight,
        caption: caption.trim(),
        visibility: isPrivateAccount ? 'friends' : visibility,
      });
      onCreated(created.post);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish post.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-[#17151F] border border-white/[0.1] max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-5 h-14 border-b border-white/[0.07] shrink-0">
          <h2 className="text-base font-bold text-white">New Photo Post</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close post composer"
            className="min-w-[40px] min-h-[40px] rounded-xl bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-zinc-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handlePublish} className="flex-1 overflow-y-auto p-5 space-y-4">
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleFileChange}
            className="hidden"
          />

          {!preview ? (
            <button
              type="button"
              disabled={preparing}
              onClick={() => fileRef.current?.click()}
              className="w-full h-56 rounded-2xl border-2 border-dashed border-white/[0.14] hover:border-[#9670FF]/60 bg-[#09090D] flex flex-col items-center justify-center gap-3 p-6 text-center transition-colors"
            >
              {preparing ? (
                <>
                  <Loader2 className="w-8 h-8 animate-spin text-[#9670FF]" />
                  <div className="text-sm font-medium text-white">Optimizing photo…</div>
                </>
              ) : (
                <>
                  <div className="w-12 h-12 rounded-2xl bg-[#9670FF]/15 border border-[#9670FF]/30 flex items-center justify-center text-[#9670FF]">
                    <ImagePlus className="w-6 h-6" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-white">Choose a photo to share</div>
                    <div className="text-xs text-[#A09CB0] mt-1">
                      JPG, PNG, or WebP · Automatically compressed for fast, crisp viewing
                    </div>
                  </div>
                </>
              )}
            </button>
          ) : (
            <div className="space-y-2">
              <div className="relative rounded-2xl overflow-hidden bg-[#09090D] border border-white/[0.08] max-h-72 flex items-center justify-center">
                <img src={preview.url} alt="Post preview" className="max-h-72 w-auto object-contain" />
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileRef.current?.click()}
                  className="absolute bottom-3 right-3 min-h-[36px] px-3 rounded-xl bg-black/75 hover:bg-black/90 border border-white/15 text-xs font-medium text-white flex items-center gap-1.5 backdrop-blur-md"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Replace
                </button>
              </div>
              <div className="text-[11px] text-[#A09CB0] flex items-center justify-between px-1 tabular-nums">
                <span>
                  {preview.width} × {preview.height}
                </span>
                <span>
                  {preview.wasCompressed
                    ? `Optimized ${formatPhotoFileSize(preview.originalSize)} → ${formatPhotoFileSize(preview.optimizedSize)}`
                    : formatPhotoFileSize(preview.optimizedSize)}
                </span>
              </div>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-zinc-300">Caption</label>
              <span className="text-[11px] text-[#8A869B] tabular-nums">{caption.length}/1200</span>
            </div>
            <textarea
              rows={3}
              maxLength={1200}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Write a caption for your post…"
              className="w-full rounded-2xl bg-[#09090D] border border-white/[0.1] p-3.5 text-sm text-white placeholder:text-[#8A869B] focus:outline-none focus:border-[#9670FF] resize-none"
            />
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-zinc-300">Who can see this post</label>
            {isPrivateAccount ? (
              <div className="rounded-2xl bg-[#09090D] border border-white/[0.08] px-3.5 py-2.5 text-xs text-[#A09CB0] flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#9670FF] shrink-0" />
                Your account is Private — posts are visible to approved Friends only.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setVisibility('public')}
                  className={`min-h-[44px] rounded-2xl px-3 border text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                    visibility === 'public'
                      ? 'bg-[#9670FF]/20 border-[#9670FF] text-white'
                      : 'bg-[#09090D] border-white/[0.08] text-[#A09CB0] hover:text-white'
                  }`}
                >
                  <Globe className="w-4 h-4" />
                  Public
                </button>
                <button
                  type="button"
                  onClick={() => setVisibility('friends')}
                  className={`min-h-[44px] rounded-2xl px-3 border text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                    visibility === 'friends'
                      ? 'bg-[#9670FF]/20 border-[#9670FF] text-white'
                      : 'bg-[#09090D] border-white/[0.08] text-[#A09CB0] hover:text-white'
                  }`}
                >
                  <Users className="w-4 h-4" />
                  Friends Only
                </button>
              </div>
            )}
          </div>

          {error && (
            <div className="rounded-2xl bg-red-500/10 border border-red-500/25 px-3.5 py-2.5 text-xs text-red-200">
              {error}
            </div>
          )}

          {uploading && (
            <div className="space-y-1.5">
              <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className="h-full bg-[#9670FF] transition-all duration-150"
                  style={{ width: `${Math.max(8, uploadPct)}%` }}
                />
              </div>
              <div className="text-[11px] text-[#A09CB0] text-right tabular-nums">Uploading {uploadPct}%</div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              disabled={uploading}
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-2xl bg-white/[0.06] hover:bg-white/[0.1] text-xs font-semibold text-zinc-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!preview || uploading || preparing}
              className="min-h-[44px] px-5 rounded-2xl bg-[#9670FF] hover:bg-[#8459FC] disabled:opacity-50 text-xs font-semibold text-white flex items-center gap-2"
            >
              {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              {uploading ? 'Publishing…' : 'Share Post'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface CreateStoryModalProps {
  currentUser: SelfUser;
  onClose: () => void;
  onCreated: (story: SocialStoryItem) => void;
}

const MAX_STORY_VIDEO_BYTES = 25 * 1024 * 1024;
const MAX_STORY_VIDEO_SECONDS = 30;

export function CreateStoryModal({ currentUser, onClose, onCreated }: CreateStoryModalProps) {
  const isPrivateAccount = currentUser.accountPrivacy === 'private';
  const [caption, setCaption] = useState('');
  const [visibility, setVisibility] = useState<SocialVisibility>(isPrivateAccount ? 'friends' : 'public');
  const [preparing, setPreparing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [media, setMedia] = useState<{
    kind: 'image' | 'video';
    url: string;
    blob: Blob;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    durationSeconds: number;
    width?: number;
    height?: number;
  } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (media?.url) URL.revokeObjectURL(media.url);
    };
  }, [media]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setPreparing(true);

    try {
      const rawMime = (file.type || '').split(';')[0].trim().toLowerCase();
      const lower = file.name.toLowerCase();
      const isVideo =
        rawMime === 'video/mp4' ||
        rawMime === 'video/webm' ||
        lower.endsWith('.mp4') ||
        lower.endsWith('.webm');

      if (isVideo) {
        const resolvedVideoMime =
          rawMime === 'video/webm' || lower.endsWith('.webm') ? 'video/webm' : 'video/mp4';
        if (file.size === 0 || file.size > MAX_STORY_VIDEO_BYTES) {
          throw new Error('Story videos must be between 1 byte and 25 MB.');
        }
        const videoUrl = URL.createObjectURL(file);
        try {
          const duration = await new Promise<number>((resolve, reject) => {
            const v = document.createElement('video');
            v.preload = 'metadata';
            v.onloadedmetadata = () => resolve(v.duration);
            v.onerror = () => reject(new Error('Could not read video metadata. Please select a valid MP4 or WebM clip.'));
            v.src = videoUrl;
          });
          if (!Number.isFinite(duration) || duration <= 0) {
            throw new Error('Invalid video duration.');
          }
          if (duration > MAX_STORY_VIDEO_SECONDS + 0.5) {
            throw new Error(`Story videos can be up to ${MAX_STORY_VIDEO_SECONDS} seconds long.`);
          }
          if (media?.url) URL.revokeObjectURL(media.url);
          setMedia({
            kind: 'video',
            url: videoUrl,
            blob: file,
            fileName: file.name || `story.${resolvedVideoMime === 'video/webm' ? 'webm' : 'mp4'}`,
            mimeType: resolvedVideoMime,
            sizeBytes: file.size,
            durationSeconds: Math.max(3, Math.min(30, Math.round(duration))),
          });
        } catch (err) {
          URL.revokeObjectURL(videoUrl);
          throw err;
        }
      } else {
        const inspected = await inspectPhotoFile(file);
        try {
          const optimized = await optimizePhotoForStandard(inspected);
          const optUrl = URL.createObjectURL(optimized.blob);
          URL.revokeObjectURL(inspected.previewUrl);
          if (media?.url) URL.revokeObjectURL(media.url);
          setMedia({
            kind: 'image',
            url: optUrl,
            blob: optimized.blob,
            fileName: optimized.fileName,
            mimeType: optimized.mimeType,
            sizeBytes: optimized.sizeBytes,
            durationSeconds: 5,
            width: optimized.width,
            height: optimized.height,
          });
        } catch (err) {
          URL.revokeObjectURL(inspected.previewUrl);
          throw err;
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to prepare story media.');
    } finally {
      setPreparing(false);
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!media || uploading) return;
    setUploading(true);
    setUploadPct(0);
    setError(null);

    try {
      const uploaded = await api.uploadMediaWithProgress(media.blob, {
        fileName: media.fileName,
        mimeType: media.mimeType,
        quality: 'standard',
        width: media.width,
        height: media.height,
        onProgress: (pct) => setUploadPct(pct),
      });
      const res = await api.createSocialStory({
        mediaUrl: uploaded.mediaUrl,
        mediaType: media.kind,
        mediaMime: uploaded.mediaMime,
        mediaSize: uploaded.mediaSize,
        durationSeconds: media.durationSeconds,
        caption: caption.trim(),
        visibility: isPrivateAccount ? 'friends' : visibility,
      });
      onCreated(res.story);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to post story.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-[#17151F] border border-white/[0.1] max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-5 h-14 border-b border-white/[0.07] shrink-0">
          <div>
            <h2 className="text-base font-bold text-white">Add to Story</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close story composer"
            className="min-w-[40px] min-h-[40px] rounded-xl bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-zinc-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handlePublish} className="flex-1 overflow-y-auto p-5 space-y-4">
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
            onChange={handleFileChange}
            className="hidden"
          />

          {!media ? (
            <button
              type="button"
              disabled={preparing}
              onClick={() => fileRef.current?.click()}
              className="w-full h-56 rounded-2xl border-2 border-dashed border-white/[0.14] hover:border-[#9670FF]/60 bg-[#09090D] flex flex-col items-center justify-center gap-3 p-6 text-center transition-colors"
            >
              {preparing ? (
                <>
                  <Loader2 className="w-8 h-8 animate-spin text-[#9670FF]" />
                  <div className="text-sm font-medium text-white">Preparing story media…</div>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-2">
                    <div className="w-11 h-11 rounded-2xl bg-[#9670FF]/15 border border-[#9670FF]/30 flex items-center justify-center text-[#9670FF]">
                      <Camera className="w-5 h-5" />
                    </div>
                    <div className="w-11 h-11 rounded-2xl bg-[#9670FF]/15 border border-[#9670FF]/30 flex items-center justify-center text-[#9670FF]">
                      <Film className="w-5 h-5" />
                    </div>
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-white">Select a Photo or Short Video</div>
                    <div className="text-xs text-[#A09CB0] mt-1">
                      JPG/PNG/WebP photo or MP4/WebM clip (up to 30s, 25 MB) · Disappears after 24h
                    </div>
                  </div>
                </>
              )}
            </button>
          ) : (
            <div className="space-y-2">
              <div className="relative rounded-2xl overflow-hidden bg-[#09090D] border border-white/[0.08] max-h-72 flex items-center justify-center">
                {media.kind === 'video' ? (
                  <video src={media.url} controls muted playsInline className="max-h-72 w-auto" />
                ) : (
                  <img src={media.url} alt="Story preview" className="max-h-72 w-auto object-contain" />
                )}
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileRef.current?.click()}
                  className="absolute bottom-3 right-3 min-h-[36px] px-3 rounded-xl bg-black/75 hover:bg-black/90 border border-white/15 text-xs font-medium text-white flex items-center gap-1.5 backdrop-blur-md"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Replace
                </button>
              </div>
              <div className="text-[11px] text-[#A09CB0] flex items-center justify-between px-1 tabular-nums">
                <span>{media.kind === 'video' ? `Video · ${media.durationSeconds}s` : 'Photo · Auto-expires in 24h'}</span>
                <span>{formatPhotoFileSize(media.sizeBytes)}</span>
              </div>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-zinc-300">Story Caption (Optional)</label>
              <span className="text-[11px] text-[#8A869B] tabular-nums">{caption.length}/300</span>
            </div>
            <input
              type="text"
              maxLength={300}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Add a short note…"
              className="w-full h-11 rounded-2xl bg-[#09090D] border border-white/[0.1] px-3.5 text-sm text-white placeholder:text-[#8A869B] focus:outline-none focus:border-[#9670FF]"
            />
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-zinc-300">Story Audience</label>
            {isPrivateAccount ? (
              <div className="rounded-2xl bg-[#09090D] border border-white/[0.08] px-3.5 py-2.5 text-xs text-[#A09CB0] flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#9670FF] shrink-0" />
                Private account active — only approved Friends can view your story.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setVisibility('public')}
                  className={`min-h-[44px] rounded-2xl px-3 border text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                    visibility === 'public'
                      ? 'bg-[#9670FF]/20 border-[#9670FF] text-white'
                      : 'bg-[#09090D] border-white/[0.08] text-[#A09CB0] hover:text-white'
                  }`}
                >
                  <Globe className="w-4 h-4" />
                  Public
                </button>
                <button
                  type="button"
                  onClick={() => setVisibility('friends')}
                  className={`min-h-[44px] rounded-2xl px-3 border text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                    visibility === 'friends'
                      ? 'bg-[#9670FF]/20 border-[#9670FF] text-white'
                      : 'bg-[#09090D] border-white/[0.08] text-[#A09CB0] hover:text-white'
                  }`}
                >
                  <Users className="w-4 h-4" />
                  Friends Only
                </button>
              </div>
            )}
          </div>

          {error && (
            <div className="rounded-2xl bg-red-500/10 border border-red-500/25 px-3.5 py-2.5 text-xs text-red-200">
              {error}
            </div>
          )}

          {uploading && (
            <div className="space-y-1.5">
              <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className="h-full bg-[#9670FF] transition-all duration-150"
                  style={{ width: `${Math.max(8, uploadPct)}%` }}
                />
              </div>
              <div className="text-[11px] text-[#A09CB0] text-right tabular-nums">Uploading {uploadPct}%</div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              disabled={uploading}
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-2xl bg-white/[0.06] hover:bg-white/[0.1] text-xs font-semibold text-zinc-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!media || uploading || preparing}
              className="min-h-[44px] px-5 rounded-2xl bg-[#9670FF] hover:bg-[#8459FC] disabled:opacity-50 text-xs font-semibold text-white flex items-center gap-2"
            >
              {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              {uploading ? 'Posting…' : 'Share Story'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface ReportContentModalProps {
  targetType: SocialReportTargetType;
  targetId: string;
  targetUserId?: string;
  targetUsername?: string;
  onClose: () => void;
  onSubmitted?: (blockedUser: boolean) => void;
}

const REPORT_REASONS = [
  'Spam or misleading',
  'Harassment or hate speech',
  'Inappropriate or explicit media',
  'Impersonation',
  'Safety concern or other',
];

export function ReportContentModal({
  targetType,
  targetId,
  targetUserId,
  targetUsername,
  onClose,
  onSubmitted,
}: ReportContentModalProps) {
  const [reason, setReason] = useState(REPORT_REASONS[0]);
  const [details, setDetails] = useState('');
  const [alsoBlock, setAlsoBlock] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await api.reportSocialContent({
        targetType,
        targetId,
        reason,
        details: details.trim() || undefined,
      });
      if (alsoBlock && targetUserId) {
        await api.blockUser(targetUserId).catch(() => {});
      }
      setDone(true);
      setTimeout(() => {
        onSubmitted?.(alsoBlock && Boolean(targetUserId));
        onClose();
      }, 950);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit report.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[#17151F] border border-white/[0.1] p-5 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Flag className="w-4 h-4 text-amber-400" />
            <h3 className="text-base font-bold text-white">Report {targetType}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report modal"
            className="min-w-[38px] min-h-[38px] rounded-xl bg-white/[0.06] hover:bg-white/[0.1] flex items-center justify-center text-zinc-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {done ? (
          <div className="py-6 text-center space-y-2">
            <div className="w-11 h-11 rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 mx-auto">
              <Check className="w-5 h-5" />
            </div>
            <div className="text-sm font-semibold text-white">Report submitted</div>
            <p className="text-xs text-[#A09CB0]">
              Thank you for helping keep CHATX safe.{alsoBlock && targetUsername ? ` @${targetUsername} has also been blocked.` : ''}
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div className="space-y-1.5">
              {REPORT_REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setReason(r)}
                  className={`w-full min-h-[42px] px-3.5 rounded-xl border text-left text-xs font-medium flex items-center justify-between transition-colors ${
                    reason === r
                      ? 'bg-[#9670FF]/20 border-[#9670FF] text-white'
                      : 'bg-[#09090D] border-white/[0.08] text-zinc-300 hover:border-white/20'
                  }`}
                >
                  <span>{r}</span>
                  {reason === r && <Check className="w-3.5 h-3.5 text-[#9670FF]" />}
                </button>
              ))}
            </div>

            <textarea
              rows={2}
              maxLength={500}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Optional context for moderation…"
              className="w-full rounded-xl bg-[#09090D] border border-white/[0.1] p-3 text-xs text-white placeholder:text-[#8A869B] focus:outline-none focus:border-[#9670FF] resize-none"
            />

            {targetUserId && (
              <label className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-[#09090D] border border-white/[0.08] cursor-pointer">
                <input
                  type="checkbox"
                  checked={alsoBlock}
                  onChange={(e) => setAlsoBlock(e.target.checked)}
                  className="accent-[#9670FF] w-4 h-4 rounded"
                />
                <Ban className="w-4 h-4 text-red-400 shrink-0" />
                <span className="text-xs text-zinc-200">
                  Also block {targetUsername ? `@${targetUsername}` : 'this user'}
                </span>
              </label>
            )}

            {error && (
              <div className="rounded-xl bg-red-500/10 border border-red-500/25 px-3 py-2 text-xs text-red-200">
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] px-4 rounded-xl bg-white/[0.06] text-xs font-semibold text-zinc-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[42px] px-4 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-50 text-xs font-semibold text-white flex items-center gap-1.5"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Submit Report
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

interface ProfilePhotoGridProps {
  posts: SocialPostItem[];
  loading?: boolean;
  lockedMessage?: string | null;
  emptyTitle?: string;
  emptySubtitle?: string;
  onSelectPost: (post: SocialPostItem) => void;
  onCreatePost?: () => void;
}

export function ProfilePhotoGrid({
  posts,
  loading = false,
  lockedMessage = null,
  emptyTitle = 'No posts yet',
  emptySubtitle = 'Photos shared here will appear in a 3-column gallery.',
  onSelectPost,
  onCreatePost,
}: ProfilePhotoGridProps) {
  if (loading) {
    return (
      <div className="grid grid-cols-3 gap-1.5">
        {[1, 2, 3, 4, 5, 6].map((n) => (
          <div key={n} className="aspect-square rounded-xl bg-[#17151F] border border-white/[0.06] animate-pulse" />
        ))}
      </div>
    );
  }

  if (lockedMessage) {
    return (
      <div className="rounded-3xl bg-[#17151F] border border-white/[0.07] p-8 text-center space-y-2.5">
        <div className="w-12 h-12 rounded-2xl bg-[#09090D] border border-white/[0.08] flex items-center justify-center text-[#9670FF] mx-auto">
          <Lock className="w-5 h-5" />
        </div>
        <div className="text-sm font-bold text-white">This Account is Private</div>
        <p className="text-xs text-[#A09CB0] max-w-xs mx-auto leading-relaxed">{lockedMessage}</p>
      </div>
    );
  }

  if (posts.length === 0) {
    return (
      <div className="rounded-3xl bg-[#17151F] border border-white/[0.07] p-8 text-center space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-[#9670FF]/15 border border-[#9670FF]/30 flex items-center justify-center text-[#9670FF] mx-auto">
          <ImagePlus className="w-5 h-5" />
        </div>
        <div className="text-sm font-bold text-white">{emptyTitle}</div>
        <p className="text-xs text-[#A09CB0] max-w-xs mx-auto leading-relaxed">{emptySubtitle}</p>
        {onCreatePost && (
          <button
            type="button"
            onClick={onCreatePost}
            className="min-h-[42px] px-4 rounded-xl bg-[#9670FF] hover:bg-[#8459FC] text-xs font-semibold text-white inline-flex items-center gap-1.5"
          >
            <ImagePlus className="w-3.5 h-3.5" />
            Share First Photo
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-3 gap-1 sm:gap-1.5">
      {posts.map((post) => (
        <GalleryTile key={post.id} post={post} onClick={() => onSelectPost(post)} />
      ))}
    </div>
  );
}

function GalleryTile({ post, onClick }: { post: SocialPostItem; onClick: () => void }) {
  const [src, setSrc] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    setFailed(false);
    fetchAuthorizedMediaUrl(post.mediaUrl)
      .then((u) => {
        if (alive) setSrc(u);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [post.mediaUrl]);

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={post.caption ? `View post: ${post.caption.slice(0, 40)}` : 'View photo post'}
      className="group relative aspect-square rounded-xl overflow-hidden bg-[#17151F] border border-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9670FF]"
    >
      {!failed && src ? (
        <img
          src={src}
          alt={post.caption || 'Photo post'}
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center text-[11px] text-[#8A869B]">
          {failed ? 'Unavailable' : ''}
        </div>
      )}
      <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-3 text-white text-xs font-semibold">
        <span className="inline-flex items-center gap-1 tabular-nums">
          <Heart className="w-3.5 h-3.5 fill-white" />
          {post.likesCount}
        </span>
        <span className="inline-flex items-center gap-1 tabular-nums">
          <MessageCircle className="w-3.5 h-3.5 fill-white" />
          {post.commentsCount}
        </span>
      </div>
    </button>
  );
}


import { useEffect, useRef, useState } from 'react';
import { Download, FileText, Pause, Play, Volume2 } from 'lucide-react';
import { fetchAuthorizedMediaUrl } from '../lib/api';

interface UserAvatarProps {
  src: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'xxl';
  shape?: 'rounded' | 'circle';
  isOnline?: boolean;
  showPresence?: boolean;
}

const SIZE_CLASSES: Record<NonNullable<UserAvatarProps['size']>, string> = {
  xs: 'w-7 h-7 text-xs',
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-14 h-14 text-base',
  xl: 'w-20 h-20 text-xl',
  xxl: 'w-28 h-28 text-2xl',
};

export function UserAvatar({
  src,
  name,
  size = 'md',
  shape = 'rounded',
  isOnline = false,
  showPresence = false,
}: UserAvatarProps) {
  const isProtectedPath = src.startsWith('/api/media/') || src.startsWith('/api/avatars/');
  const [resolvedSrc, setResolvedSrc] = useState<string>(isProtectedPath ? '' : src);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    if (!src) {
      setResolvedSrc('');
      return;
    }
    if (src.startsWith('/api/media/') || src.startsWith('/api/avatars/')) {
      setResolvedSrc('');
      fetchAuthorizedMediaUrl(src)
        .then((url) => {
          if (active) setResolvedSrc(url);
        })
        .catch(() => {
          if (active) setFailed(true);
        });
    } else {
      setResolvedSrc(src);
    }
    return () => {
      active = false;
    };
  }, [src]);

  const initials = (name || '?')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  const radiusClass = shape === 'circle' ? 'rounded-full' : 'rounded-2xl';
  const dotPositionClass = shape === 'circle' ? 'bottom-0.5 right-0.5' : '-bottom-0.5 -right-0.5';

  return (
    <div className={`relative shrink-0 ${SIZE_CLASSES[size]}`}>
      {!failed && resolvedSrc ? (
        <img
          src={resolvedSrc}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={`w-full h-full ${radiusClass} object-cover bg-[#171722] border border-white/10`}
        />
      ) : (
        <div
          className={`w-full h-full ${radiusClass} bg-gradient-to-br from-violet-900/70 to-[#171722] border border-white/10 flex items-center justify-center font-semibold text-violet-200 select-none`}
        >
          {initials}
        </div>
      )}
      {showPresence && isOnline && (
        <span
          aria-label="Online"
          className={`absolute ${dotPositionClass} w-3.5 h-3.5 rounded-full bg-emerald-400 border-2 border-[#09090D]`}
        />
      )}
    </div>
  );
}

interface SecureMediaProps {
  mediaUrl: string;
  mediaName?: string | null;
  mediaSize?: number | null;
  mediaQuality?: 'standard' | 'hd' | null;
  mediaWidth?: number | null;
  mediaHeight?: number | null;
  kind: 'image' | 'video' | 'voice' | 'file';
  isOwn?: boolean;
  onImageClick?: (objectUrl: string) => void;
}

function formatBytes(bytes?: number | null) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function SecureMedia({
  mediaUrl,
  mediaName,
  mediaSize,
  mediaQuality,
  kind,
  isOwn = false,
  onImageClick,
}: SecureMediaProps) {
  const [objectUrl, setObjectUrl] = useState<string>('');
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    setError(false);
    fetchAuthorizedMediaUrl(mediaUrl)
      .then((url) => {
        if (active) setObjectUrl(url);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [mediaUrl]);

  if (error) {
    return (
      <div className="rounded-xl bg-black/30 border border-white/10 px-3 py-2 text-xs text-zinc-400">
        Media unavailable
      </div>
    );
  }

  if (!objectUrl) {
    return (
      <div className="rounded-xl bg-white/[0.04] border border-white/10 px-4 py-3 text-xs text-zinc-400">
        Loading attachment…
      </div>
    );
  }

  if (kind === 'image') {
    return (
      <button
        type="button"
        onClick={() => onImageClick?.(objectUrl)}
        className="relative block rounded-xl overflow-hidden border border-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 group/img"
      >
        <img
          src={objectUrl}
          alt={mediaName || 'Shared image'}
          referrerPolicy="no-referrer"
          className="max-h-72 max-w-full w-auto object-cover group-hover/img:opacity-95 transition-opacity"
        />
        {mediaQuality === 'hd' && (
          <span
            aria-label="HD quality photo"
            className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-md bg-black/75 backdrop-blur-md border border-violet-400/50 px-1.5 py-0.5 text-[10px] font-bold tracking-wider uppercase text-violet-200 shadow-sm"
          >
            HD
          </span>
        )}
      </button>
    );
  }

  if (kind === 'video') {
    return (
      <video
        src={objectUrl}
        controls
        playsInline
        className="max-h-72 max-w-full rounded-xl border border-white/10 bg-black"
      />
    );
  }

  if (kind === 'voice') {
    return <VoiceNotePlayer src={objectUrl} isOwn={isOwn} />;
  }

  return (
    <a
      href={objectUrl}
      download={mediaName || 'attachment'}
      className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 border transition-colors min-h-[44px] ${
        isOwn
          ? 'bg-black/25 border-white/15 hover:bg-black/35 text-white'
          : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.08] text-zinc-100'
      }`}
    >
      <div className="w-9 h-9 rounded-lg bg-violet-500/20 flex items-center justify-center shrink-0 text-violet-300">
        <FileText className="w-4 h-4" />
      </div>
      <div className="min-w-0 flex-1 text-left">
        <div className="text-xs font-medium truncate">{mediaName || 'Document'}</div>
        {mediaSize ? <div className="text-[11px] text-zinc-400 tabular-nums">{formatBytes(mediaSize)}</div> : null}
      </div>
      <Download className="w-4 h-4 shrink-0 text-zinc-300" />
    </a>
  );
}

function VoiceNotePlayer({ src, isOwn }: { src: string; isOwn: boolean }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
    } else {
      audio.play().catch(() => {});
    }
  };

  const formatTime = (sec: number) => {
    if (!Number.isFinite(sec) || sec <= 0) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <div
      className={`flex items-center gap-3 rounded-xl px-3 py-2 min-w-[210px] border ${
        isOwn ? 'bg-black/25 border-white/15' : 'bg-white/[0.04] border-white/10'
      }`}
    >
      <audio
        ref={audioRef}
        src={src}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setProgress(0);
        }}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
        onTimeUpdate={(e) => {
          const d = e.currentTarget.duration;
          if (d > 0) setProgress((e.currentTarget.currentTime / d) * 100);
        }}
      />
      <button
        type="button"
        onClick={togglePlay}
        aria-label={playing ? 'Pause voice message' : 'Play voice message'}
        className="w-9 h-9 min-h-[36px] min-w-[36px] rounded-full bg-violet-600 hover:bg-violet-500 text-white flex items-center justify-center shrink-0 transition-colors"
      >
        {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
      </button>
      <div className="flex-1 min-w-0">
        <div className="h-1.5 w-full rounded-full bg-white/15 overflow-hidden">
          <div className="h-full bg-violet-400 transition-all duration-100" style={{ width: `${progress}%` }} />
        </div>
        <div className="flex items-center justify-between mt-1 text-[11px] text-zinc-300 tabular-nums">
          <span className="flex items-center gap-1">
            <Volume2 className="w-3 h-3 text-violet-300" />
            Voice
          </span>
          <span>{formatTime(duration)}</span>
        </div>
      </div>
    </div>
  );
}

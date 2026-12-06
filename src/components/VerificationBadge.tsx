import { Crown } from 'lucide-react';

interface VerifiedBadgeProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const BADGE_SIZES = {
  xs: 'w-3.5 h-3.5',
  sm: 'w-4 h-4',
  md: 'w-[18px] h-[18px]',
  lg: 'w-5 h-5',
};

export function VerifiedBadge({ size = 'sm', className = '' }: VerifiedBadgeProps) {
  return (
    <span
      title="CHATX Premium Verified"
      aria-label="CHATX Premium Verified"
      className={`inline-flex items-center justify-center shrink-0 align-middle ${className}`}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={BADGE_SIZES[size]}
        aria-hidden="true"
      >
        <path
          d="M12 2L14.6 4.1L17.9 3.6L19.1 6.7L22 8.4L21.1 11.6L22.5 14.6L20.1 16.9L19.8 20.2L16.5 20.8L14.3 23.2L12 21.7L9.7 23.2L7.5 20.8L4.2 20.2L3.9 16.9L1.5 14.6L2.9 11.6L2 8.4L4.9 6.7L6.1 3.6L9.4 4.1L12 2Z"
          fill="#2563EB"
        />
        <path
          d="M12 3.2L14.3 5.1L17.3 4.6L18.4 7.4L21 8.9L20.2 11.8L21.4 14.5L19.3 16.6L19 19.5L16.1 20.1L14.1 22.2L12 20.9L9.9 22.2L7.9 20.1L5 19.5L4.7 16.6L2.6 14.5L3.8 11.8L3 8.9L5.6 7.4L6.7 4.6L9.7 5.1L12 3.2Z"
          fill="#3897F0"
        />
        <path
          d="M8.6 12.2L10.9 14.5L15.6 9.6"
          stroke="#FFFFFF"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

interface FounderBadgeProps {
  compact?: boolean;
  className?: string;
}

export function FounderBadge({ compact = false, className = '' }: FounderBadgeProps) {
  if (compact) {
    return (
      <span
        title="Founder & Creator of CHATX"
        aria-label="Founder & Creator of CHATX"
        className={`inline-flex items-center justify-center w-4 h-4 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-300 shrink-0 align-middle ${className}`}
      >
        <Crown className="w-2.5 h-2.5" />
      </span>
    );
  }

  return (
    <span
      title="Founder & Creator of CHATX · Permanent Free Identity"
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-gradient-to-r from-amber-500/20 via-violet-500/20 to-amber-500/15 border border-amber-400/35 text-[11px] font-semibold text-amber-200 shrink-0 ${className}`}
    >
      <Crown className="w-3 h-3 text-amber-300" />
      Founder
    </span>
  );
}

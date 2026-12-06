import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { sendPasswordResetEmail } from 'firebase/auth';
import { ApiError, api } from '../lib/api';
import { firebaseAuth, formatFirebaseAuthError } from '../lib/firebase';
import {
  CHATX_EMBLEM,
  type RecoveryCapabilities,
  type RecoveryChallengeStatus,
  type RecoveryChannel,
} from '../types';

interface ForgotPasswordScreenProps {
  initialIdentifier?: string;
  onBackToLogin: () => void;
  onUseBackupKey?: () => void;
}

type RecoveryStep = 'contact' | 'otp' | 'password' | 'success' | 'firebase_sent';

function formatSeconds(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function evaluatePasswordRules(pw: string) {
  return {
    length: pw.length >= 8 && pw.length <= 128,
    lower: /[a-z]/.test(pw),
    upper: /[A-Z]/.test(pw),
    digit: /[0-9]/.test(pw),
    special: /[^A-Za-z0-9]/.test(pw),
  };
}

export function ForgotPasswordScreen({
  initialIdentifier = '',
  onBackToLogin,
  onUseBackupKey,
}: ForgotPasswordScreenProps) {
  const [step, setStep] = useState<RecoveryStep>('contact');

  // Step 1: Contact & Delivery Channel
  const [contact, setContact] = useState(initialIdentifier.includes('@') || initialIdentifier.startsWith('+') ? initialIdentifier : '');
  const [channel, setChannel] = useState<RecoveryChannel>('email');
  const [capabilities, setCapabilities] = useState<RecoveryCapabilities>({
    emailAvailable: true,
    smsAvailable: false,
  });
  const [capsLoaded, setCapsLoaded] = useState(false);

  // Step 2: OTP Verification
  const [challengeToken, setChallengeToken] = useState('');
  const [challenge, setChallenge] = useState<RecoveryChallengeStatus | null>(null);
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const otpRefs = useRef<(HTMLInputElement | null)[]>([]);

  // Step 3: Reset Password
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);

  // Step 4: Success redirect countdown
  const [redirectSeconds, setRedirectSeconds] = useState(4);

  // UI state
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<'expired' | 'invalid' | 'locked' | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getRecoveryCapabilities()
      .then((caps) => {
        if (!active) return;
        setCapabilities(caps);
        if (!caps.emailAvailable && caps.smsAvailable) {
          setChannel('sms');
        }
        setCapsLoaded(true);
      })
      .catch(() => {
        if (active) setCapsLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (step !== 'otp') return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [step]);

  useEffect(() => {
    if (step === 'otp') {
      window.setTimeout(() => otpRefs.current[0]?.focus(), 60);
    }
  }, [step]);

  useEffect(() => {
    if (step !== 'success') return;
    setRedirectSeconds(4);
    const interval = window.setInterval(() => {
      setRedirectSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(interval);
          onBackToLogin();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [step, onBackToLogin]);

  const handleContactChange = (val: string) => {
    setContact(val);
    setErrorMsg(null);
    const trimmed = val.trim();
    if (trimmed.startsWith('+') && capabilities.smsAvailable) {
      setChannel('sms');
    } else if (trimmed.includes('@') && capabilities.emailAvailable) {
      setChannel('email');
    }
  };

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setErrorMsg(null);
    setErrorKind(null);
    setNoticeMsg(null);

    const trimmed = contact.trim();
    if (!trimmed) {
      setErrorMsg('Please enter your registered email address or phone number.');
      return;
    }

    setLoading(true);
    try {
      if (channel === 'email' && !capabilities.emailAvailable && capabilities.firebaseEmailResetAvailable) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
          setErrorMsg('Please enter a valid registered email address for email reset.');
          return;
        }
        await sendPasswordResetEmail(firebaseAuth, trimmed.toLowerCase());
        setNoticeMsg(
          `If an account is linked with ${trimmed.toLowerCase()}, a password reset link has been sent to that inbox.`
        );
        setStep('firebase_sent');
        return;
      }

      const res = await api.requestPasswordRecovery(trimmed, channel);
      setChallengeToken(res.challengeToken);
      setChallenge(res.challenge);
      setDigits(['', '', '', '', '', '']);
      setNoticeMsg(res.message);
      setNowMs(Date.now());
      setStep('otp');
    } catch (err) {
      setErrorMsg(formatFirebaseAuthError(err, 'Unable to start account recovery.'));
    } finally {
      setLoading(false);
    }
  };

  const expiresInSeconds = challenge?.expiresAt
    ? Math.max(0, Math.ceil((new Date(challenge.expiresAt).getTime() - nowMs) / 1000))
    : 0;
  const isExpired = Boolean(challenge && (challenge.expired || expiresInSeconds <= 0));
  const isLocked = Boolean(challenge?.lockedByAttempts);
  const cooldownSeconds = challenge?.resendAvailableAt
    ? Math.max(0, Math.ceil((new Date(challenge.resendAvailableAt).getTime() - nowMs) / 1000))
    : 0;

  const otpCode = digits.join('');

  const handleDigitChange = (index: number, rawValue: string) => {
    if (loading) return;
    const cleaned = rawValue.replace(/\D/g, '');
    if (!cleaned) {
      setDigits((prev) => {
        const next = [...prev];
        next[index] = '';
        return next;
      });
      return;
    }
    if (cleaned.length > 1) {
      const next = ['', '', '', '', '', ''];
      const slice = cleaned.slice(0, 6);
      for (let i = 0; i < slice.length; i++) {
        next[i] = slice[i];
      }
      setDigits(next);
      otpRefs.current[Math.min(slice.length, 5)]?.focus();
      setErrorMsg(null);
      setErrorKind(null);
      return;
    }
    setDigits((prev) => {
      const next = [...prev];
      next[index] = cleaned;
      return next;
    });
    setErrorMsg(null);
    setErrorKind(null);
    if (index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      e.preventDefault();
      setDigits((prev) => {
        const next = [...prev];
        next[index - 1] = '';
        return next;
      });
      otpRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault();
      otpRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      e.preventDefault();
      otpRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    if (loading) return;
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < pasted.length; i++) {
      next[i] = pasted[i];
    }
    setDigits(next);
    setErrorMsg(null);
    setErrorKind(null);
    otpRefs.current[Math.min(pasted.length, 5)]?.focus();
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setErrorMsg(null);
    setErrorKind(null);
    setNoticeMsg(null);

    if (isExpired) {
      setErrorKind('expired');
      setErrorMsg('This recovery code has expired after 5 minutes. Please request a new 6-digit code.');
      return;
    }
    if (isLocked) {
      setErrorKind('locked');
      setErrorMsg('Maximum incorrect attempts reached. Please request a new 6-digit code.');
      return;
    }
    if (!/^\d{6}$/.test(otpCode)) {
      setErrorKind('invalid');
      setErrorMsg('Please enter all 6 digits of your recovery code.');
      return;
    }

    setLoading(true);
    try {
      const res = await api.verifyPasswordRecoveryOtp(challengeToken, otpCode);
      setResetToken(res.resetToken);
      setNewPassword('');
      setConfirmPassword('');
      setErrorMsg(null);
      setNoticeMsg(null);
      setStep('password');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.challenge) {
          setChallenge(err.challenge);
        }
        if (err.code === 'OTP_EXPIRED') {
          setErrorKind('expired');
        } else if (err.code === 'OTP_MAX_ATTEMPTS' || err.code === 'RECOVERY_RATE_LIMITED') {
          setErrorKind('locked');
        } else {
          setErrorKind('invalid');
        }
        setErrorMsg(err.message);
      } else {
        setErrorKind('invalid');
        setErrorMsg(err instanceof Error ? err.message : 'Unable to verify recovery code.');
      }
      setDigits(['', '', '', '', '', '']);
      window.setTimeout(() => otpRefs.current[0]?.focus(), 40);
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (resending || cooldownSeconds > 0) return;
    setErrorMsg(null);
    setErrorKind(null);
    setNoticeMsg(null);
    setResending(true);
    try {
      const res = await api.resendPasswordRecoveryOtp(challengeToken);
      setChallengeToken(res.challengeToken);
      setChallenge(res.challenge);
      setDigits(['', '', '', '', '', '']);
      setNowMs(Date.now());
      setNoticeMsg(res.message);
      window.setTimeout(() => otpRefs.current[0]?.focus(), 40);
    } catch (err) {
      if (err instanceof ApiError && err.challenge) {
        setChallenge(err.challenge);
      }
      setErrorKind('invalid');
      setErrorMsg(err instanceof Error ? err.message : 'Unable to resend recovery code.');
    } finally {
      setResending(false);
    }
  };

  const rules = evaluatePasswordRules(newPassword);
  const passedRulesCount = Object.values(rules).filter(Boolean).length;
  const allRulesPassed = passedRulesCount === 5;
  const passwordsMatch = newPassword.length > 0 && newPassword === confirmPassword;

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setErrorMsg(null);

    if (!allRulesPassed) {
      setErrorMsg('Please meet all password strength requirements before continuing.');
      return;
    }
    if (!passwordsMatch) {
      setErrorMsg('Passwords do not match. Please enter the same password in both fields.');
      return;
    }

    setLoading(true);
    try {
      await api.completePasswordRecovery({
        resetToken,
        newPassword,
        confirmPassword,
      });
      setResetToken('');
      setNewPassword('');
      setConfirmPassword('');
      setStep('success');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update password. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const attemptsRemaining = challenge?.attemptsRemaining ?? 5;
  const maxAttempts = challenge?.maxAttempts ?? 5;
  const activeChannel = challenge?.channel ?? channel;

  return (
    <div className="min-h-screen bg-[#07070A] flex flex-col items-center justify-center p-4 sm:p-8">
      <motion.div
        key={step}
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-md rounded-3xl bg-[#101016] border border-white/[0.09] p-6 sm:p-8 shadow-2xl shadow-violet-950/30"
      >
        {/* Top brand bar */}
        <div className="flex items-center justify-between gap-3 mb-6">
          <div className="flex items-center gap-3">
            <img
              src={CHATX_EMBLEM}
              alt="CHATX"
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-xl object-cover border border-violet-500/30"
            />
            <div>
              <div className="text-sm font-bold text-white tracking-tight">CHATX</div>
              <div className="text-[11px] text-zinc-400">Account Recovery</div>
            </div>
          </div>

          {step !== 'success' && (
            <button
              type="button"
              onClick={onBackToLogin}
              className="min-h-[36px] px-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-xs font-medium text-zinc-300 hover:text-white flex items-center gap-1.5 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Sign In
            </button>
          )}
        </div>

        {/* Step progress strip */}
        {step !== 'success' && (
          <div className="grid grid-cols-3 gap-1.5 mb-6">
            {[
              { id: 'contact', label: '1. Locate' },
              { id: 'otp', label: '2. Verify OTP' },
              { id: 'password', label: '3. New Password' },
            ].map((item, idx) => {
              const stepOrder = step === 'contact' ? 0 : step === 'otp' ? 1 : 2;
              const isDone = idx < stepOrder;
              const isActive = idx === stepOrder;
              return (
                <div key={item.id} className="space-y-1.5">
                  <div
                    className={`h-1.5 rounded-full transition-colors ${
                      isDone ? 'bg-emerald-500' : isActive ? 'bg-violet-500' : 'bg-white/10'
                    }`}
                  />
                  <div
                    className={`text-[10px] font-medium ${
                      isActive ? 'text-violet-300' : isDone ? 'text-emerald-300' : 'text-zinc-500'
                    }`}
                  >
                    {item.label}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* STEP 1: Enter Email or Phone + Choose OTP Channel */}
        {step === 'contact' && (
          <div>
            <h1 className="text-2xl font-bold text-white tracking-tight">Reset your password</h1>
            <p className="text-sm text-zinc-400 mt-2 leading-relaxed">
              Enter your registered email address or phone number. We will send a 6-digit verification code if an
              account matches.
            </p>

            {errorMsg && (
              <div className="mt-4 rounded-2xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-sm text-red-200 flex items-start gap-2.5">
                <AlertCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <form onSubmit={handleRequestOtp} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Registered Email or Phone Number
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={contact}
                  onChange={(e) => handleContactChange(e.target.value)}
                  placeholder="alex@domain.com or +919876543210"
                  className="w-full h-11 rounded-xl bg-[#07070A] border border-white/10 px-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                />
                <p className="text-[11px] text-zinc-500 mt-1.5">
                  For phone recovery, include your country code (for example, +91 or +1).
                </p>
              </div>

              {/* Delivery channel selector (Email OTP / SMS OTP) */}
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-2">
                  Verification Delivery Method
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={!capabilities.emailAvailable && !capabilities.firebaseEmailResetAvailable}
                    onClick={() => {
                      setChannel('email');
                      setErrorMsg(null);
                    }}
                    className={`min-h-[48px] rounded-2xl border px-3 py-2.5 text-left flex items-center gap-2.5 transition-all ${
                      channel === 'email' && (capabilities.emailAvailable || capabilities.firebaseEmailResetAvailable)
                        ? 'bg-violet-600/20 border-violet-500 text-white'
                        : 'bg-[#07070A] border-white/10 text-zinc-400 hover:text-white disabled:opacity-45 disabled:cursor-not-allowed'
                    }`}
                  >
                    <Mail
                      className={`w-4 h-4 shrink-0 ${
                        channel === 'email' && (capabilities.emailAvailable || capabilities.firebaseEmailResetAvailable)
                          ? 'text-violet-300'
                          : 'text-zinc-500'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold">
                        {!capabilities.emailAvailable && capabilities.firebaseEmailResetAvailable
                          ? 'Email Reset Link'
                          : 'Email OTP'}
                      </div>
                      <div className="text-[10px] text-zinc-400 truncate">
                        {capabilities.emailAvailable
                          ? '6-digit email code'
                          : capabilities.firebaseEmailResetAvailable
                          ? 'Reset link via email'
                          : 'Unavailable'}
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={!capabilities.smsAvailable}
                    onClick={() => {
                      setChannel('sms');
                      setErrorMsg(null);
                    }}
                    className={`min-h-[48px] rounded-2xl border px-3 py-2.5 text-left flex items-center gap-2.5 transition-all ${
                      channel === 'sms' && capabilities.smsAvailable
                        ? 'bg-violet-600/20 border-violet-500 text-white'
                        : 'bg-[#07070A] border-white/10 text-zinc-400 hover:text-white disabled:opacity-45 disabled:cursor-not-allowed'
                    }`}
                  >
                    <MessageSquare
                      className={`w-4 h-4 shrink-0 ${
                        channel === 'sms' && capabilities.smsAvailable ? 'text-violet-300' : 'text-zinc-500'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold">SMS OTP</div>
                      <div className="text-[10px] text-zinc-400 truncate">
                        {capabilities.smsAvailable ? '6-digit SMS code' : capsLoaded ? 'Not configured' : 'Checking…'}
                      </div>
                    </div>
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={
                  loading ||
                  (!capabilities.emailAvailable && !capabilities.firebaseEmailResetAvailable && !capabilities.smsAvailable)
                }
                className="w-full h-12 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
              >
                {loading
                  ? 'Sending…'
                  : channel === 'email' && !capabilities.emailAvailable && capabilities.firebaseEmailResetAvailable
                  ? 'Send Password Reset Link'
                  : `Send 6-Digit ${channel === 'sms' ? 'SMS' : 'Email'} OTP`}
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            {onUseBackupKey && (
              <div className="mt-5 pt-4 border-t border-white/[0.07] text-center">
                <button
                  type="button"
                  onClick={onUseBackupKey}
                  className="text-xs text-zinc-400 hover:text-violet-300 inline-flex items-center gap-1.5 transition-colors"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Use offline Backup Recovery Key instead
                </button>
              </div>
            )}
          </div>
        )}

        {/* STEP 2: 6-Digit OTP Verification */}
        {step === 'otp' && (
          <div>
            <h1 className="text-2xl font-bold text-white tracking-tight">Enter 6-digit recovery code</h1>
            <p className="text-sm text-zinc-400 mt-2 leading-relaxed">
              Enter the verification code sent via{' '}
              <span className="text-violet-300 font-medium">{activeChannel === 'sms' ? 'SMS' : 'Email'}</span>. Codes
              expire after 5 minutes.
            </p>

            {/* Expiry + Attempts Strip */}
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <div
                className={`rounded-2xl border px-3.5 py-2.5 flex items-center gap-2.5 ${
                  isExpired
                    ? 'bg-amber-500/10 border-amber-500/25 text-amber-200'
                    : 'bg-[#07070A] border-white/[0.07] text-zinc-200'
                }`}
              >
                <Clock className={`w-4 h-4 shrink-0 ${isExpired ? 'text-amber-400' : 'text-violet-400'}`} />
                <div className="min-w-0">
                  <div className="text-[10px] uppercase tracking-wider text-zinc-400">Code Expiry</div>
                  <div className="text-xs font-semibold tabular-nums">
                    {isExpired ? 'Expired' : formatSeconds(expiresInSeconds)}
                  </div>
                </div>
              </div>

              <div
                className={`rounded-2xl border px-3.5 py-2.5 flex items-center gap-2.5 ${
                  isLocked || attemptsRemaining <= 1
                    ? 'bg-red-500/10 border-red-500/25 text-red-200'
                    : 'bg-[#07070A] border-white/[0.07] text-zinc-200'
                }`}
              >
                <ShieldCheck
                  className={`w-4 h-4 shrink-0 ${
                    isLocked || attemptsRemaining <= 1 ? 'text-red-400' : 'text-violet-400'
                  }`}
                />
                <div className="min-w-0">
                  <div className="text-[10px] uppercase tracking-wider text-zinc-400">Attempts Left</div>
                  <div className="text-xs font-semibold tabular-nums">
                    {attemptsRemaining} / {maxAttempts}
                  </div>
                </div>
              </div>
            </div>

            {errorMsg && (
              <div
                className={`mt-4 rounded-2xl border px-4 py-3 text-sm flex items-start gap-2.5 ${
                  errorKind === 'expired'
                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                    : 'bg-red-500/10 border-red-500/30 text-red-200'
                }`}
              >
                <AlertCircle
                  className={`w-5 h-5 shrink-0 mt-0.5 ${errorKind === 'expired' ? 'text-amber-400' : 'text-red-400'}`}
                />
                <span>{errorMsg}</span>
              </div>
            )}

            {noticeMsg && !errorMsg && (
              <div className="mt-4 rounded-2xl bg-violet-500/12 border border-violet-500/30 px-4 py-3 text-xs text-violet-200 leading-relaxed">
                {noticeMsg}
              </div>
            )}

            <form onSubmit={handleVerifyOtp} className="mt-5">
              <label className="block text-xs font-medium text-zinc-300 mb-2.5">6-Digit Verification Code</label>
              <div className="grid grid-cols-6 gap-2 sm:gap-2.5">
                {digits.map((digit, index) => (
                  <input
                    key={index}
                    ref={(el) => {
                      otpRefs.current[index] = el;
                    }}
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete={index === 0 ? 'one-time-code' : 'off'}
                    maxLength={6}
                    disabled={loading}
                    aria-label={`Recovery code digit ${index + 1}`}
                    value={digit}
                    onChange={(e) => handleDigitChange(index, e.target.value)}
                    onKeyDown={(e) => handleOtpKeyDown(index, e)}
                    onPaste={handleOtpPaste}
                    className="h-12 sm:h-14 w-full rounded-xl bg-[#07070A] border border-white/15 text-center font-mono text-xl font-bold text-white focus:outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/25 disabled:opacity-50 transition-all"
                  />
                ))}
              </div>

              <button
                type="submit"
                disabled={loading || otpCode.length < 6 || isExpired || isLocked}
                className="mt-5 w-full h-12 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-45 disabled:cursor-not-allowed text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
              >
                {loading ? 'Verifying Code…' : 'Verify Code'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            <div className="mt-5 pt-4 border-t border-white/[0.07] flex flex-col gap-2.5">
              <button
                type="button"
                onClick={handleResendOtp}
                disabled={resending || cooldownSeconds > 0}
                className="w-full min-h-[44px] rounded-xl bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-50 disabled:cursor-not-allowed border border-white/10 text-zinc-200 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${resending ? 'animate-spin text-violet-400' : 'text-violet-400'}`} />
                {resending
                  ? 'Sending new code…'
                  : cooldownSeconds > 0
                  ? `Resend available in ${cooldownSeconds}s`
                  : 'Resend 6-digit code'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setStep('contact');
                  setErrorMsg(null);
                  setNoticeMsg(null);
                }}
                className="w-full min-h-[38px] rounded-xl text-xs text-zinc-400 hover:text-white transition-colors"
              >
                Try a different email or phone number
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: Create & Confirm New Password (only reachable with verified resetToken) */}
        {step === 'password' && (
          <div>
            <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-300 mb-4">
              <Lock className="w-5 h-5" />
            </div>
            <h1 className="text-2xl font-bold text-white tracking-tight">Create a new password</h1>
            <p className="text-sm text-zinc-400 mt-1.5 leading-relaxed">
              Your code is verified. Set a strong new password for your existing CHATX account.
            </p>

            {errorMsg && (
              <div className="mt-4 rounded-2xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-sm text-red-200 flex items-start gap-2.5">
                <AlertCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <form onSubmit={handleResetPassword} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">New Password</label>
                <div className="relative">
                  <input
                    type={showNewPw ? 'text' : 'password'}
                    required
                    autoFocus
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      setErrorMsg(null);
                    }}
                    placeholder="Create a strong password"
                    className="w-full h-11 rounded-xl bg-[#07070A] border border-white/10 pl-3.5 pr-11 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPw((v) => !v)}
                    aria-label={showNewPw ? 'Hide password' : 'Show password'}
                    className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-zinc-400 hover:text-white"
                  >
                    {showNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {/* Live strength bar */}
                <div className="mt-2.5 flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((bar) => (
                    <div
                      key={bar}
                      className={`h-1 flex-1 rounded-full transition-colors ${
                        passedRulesCount >= bar
                          ? passedRulesCount === 5
                            ? 'bg-emerald-500'
                            : passedRulesCount >= 3
                            ? 'bg-violet-500'
                            : 'bg-amber-500'
                          : 'bg-white/10'
                      }`}
                    />
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">Confirm New Password</label>
                <div className="relative">
                  <input
                    type={showConfirmPw ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      setErrorMsg(null);
                    }}
                    placeholder="Re-enter your new password"
                    className="w-full h-11 rounded-xl bg-[#07070A] border border-white/10 pl-3.5 pr-11 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPw((v) => !v)}
                    aria-label={showConfirmPw ? 'Hide confirmation password' : 'Show confirmation password'}
                    className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-zinc-400 hover:text-white"
                  >
                    {showConfirmPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Password Strength Checklist */}
              <div className="rounded-2xl bg-[#07070A] border border-white/[0.07] p-3.5 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
                {[
                  { ok: rules.length, label: '8+ characters' },
                  { ok: rules.upper, label: 'Uppercase (A–Z)' },
                  { ok: rules.lower, label: 'Lowercase (a–z)' },
                  { ok: rules.digit, label: 'Number (0–9)' },
                  { ok: rules.special, label: 'Special symbol' },
                  { ok: passwordsMatch, label: 'Passwords match' },
                ].map((item) => (
                  <div
                    key={item.label}
                    className={`flex items-center gap-1.5 ${item.ok ? 'text-emerald-300' : 'text-zinc-500'}`}
                  >
                    <Check className={`w-3.5 h-3.5 shrink-0 ${item.ok ? 'text-emerald-400' : 'text-zinc-600'}`} />
                    <span>{item.label}</span>
                  </div>
                ))}
              </div>

              <button
                type="submit"
                disabled={loading || !allRulesPassed || !passwordsMatch}
                className="w-full h-12 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-45 disabled:cursor-not-allowed text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
              >
                {loading ? 'Updating Password…' : 'Update Password'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          </div>
        )}

        {/* STEP 4: Success Confirmation & Redirect to Login */}
        {step === 'success' && (
          <div className="text-center py-2">
            <div className="w-16 h-16 rounded-3xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 mx-auto mb-5">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h1 className="text-2xl font-bold text-white tracking-tight">Password reset complete</h1>
            <p className="text-sm text-zinc-400 mt-2.5 leading-relaxed">
              Your CHATX account password has been securely updated and all older sessions have been signed out. All your
              chats, friends, and profile settings remain preserved.
            </p>

            <button
              type="button"
              onClick={onBackToLogin}
              className="mt-6 w-full h-12 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
            >
              Sign In Now ({redirectSeconds}s)
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Firebase Password Reset Email Sent */}
        {step === 'firebase_sent' && (
          <div className="text-center py-2">
            <div className="w-16 h-16 rounded-3xl bg-violet-500/15 border border-violet-500/30 flex items-center justify-center text-violet-300 mx-auto mb-5">
              <Mail className="w-8 h-8" />
            </div>
            <h1 className="text-2xl font-bold text-white tracking-tight">Check your email inbox</h1>
            <p className="text-sm text-zinc-400 mt-2.5 leading-relaxed">
              {noticeMsg || 'Open the password reset link in your email to choose a new password, then return here to sign in.'}
            </p>

            <button
              type="button"
              onClick={onBackToLogin}
              className="mt-6 w-full h-12 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
            >
              Back to Sign In
              <ArrowRight className="w-4 h-4" />
            </button>

            {onUseBackupKey && (
              <div className="mt-4">
                <button
                  type="button"
                  onClick={onUseBackupKey}
                  className="text-xs text-zinc-400 hover:text-violet-300 inline-flex items-center gap-1.5 transition-colors"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Use offline Backup Recovery Key instead
                </button>
              </div>
            )}
          </div>
        )}
      </motion.div>
    </div>
  );
}

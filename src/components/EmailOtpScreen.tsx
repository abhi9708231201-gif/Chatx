import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  LogOut,
  MailCheck,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  signInWithEmailAndPassword,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import { api } from '../lib/api';
import { firebaseAuth, formatFirebaseAuthError } from '../lib/firebase';
import { CHATX_EMBLEM, type OtpStatusInfo, type SelfUser } from '../types';

interface EmailOtpScreenProps {
  user: SelfUser;
  initialOtpStatus?: OtpStatusInfo | null;
  onVerified: (verifiedUser: SelfUser) => void;
  onLogout: () => Promise<void> | void;
}

export function EmailOtpScreen({
  user,
  onVerified,
  onLogout,
}: EmailOtpScreenProps) {
  const targetEmail = (user?.email ?? '').trim().toLowerCase();

  const [fbReady, setFbReady] = useState(false);
  const [fbUser, setFbUser] = useState<FirebaseUser | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(30);

  const [checking, setChecking] = useState(false);
  const [resending, setResending] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [syncPassword, setSyncPassword] = useState('');
  const [showSyncPassword, setShowSyncPassword] = useState(false);
  const [syncingSession, setSyncingSession] = useState(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const onVerifiedRef = useRef(onVerified);
  onVerifiedRef.current = onVerified;
  const checkingRef = useRef(false);
  const verifiedDoneRef = useRef(false);

  const matchingFbUser =
    fbUser && fbUser.email && fbUser.email.trim().toLowerCase() === targetEmail ? fbUser : null;

  useEffect(() => {
    const unsub = onAuthStateChanged(firebaseAuth, (current) => {
      setFbUser(current);
      setFbReady(true);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const id = window.setInterval(() => {
      setCooldownSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [cooldownSeconds]);

  const checkVerification = useCallback(
    async (silent = false) => {
      if (checkingRef.current || verifiedDoneRef.current) return;
      const activeUser = firebaseAuth.currentUser;
      const matches =
        activeUser && activeUser.email && activeUser.email.trim().toLowerCase() === targetEmail
          ? activeUser
          : null;

      if (!matches) {
        if (!silent) {
          setErrorMsg('Please confirm your CHATX password below to check or resend your verification link.');
        }
        return;
      }

      checkingRef.current = true;
      if (!silent) {
        setChecking(true);
        setErrorMsg(null);
        setInfoMsg(null);
      }

      try {
        await matches.reload();
        if (!matches.emailVerified) {
          if (!silent) {
            setErrorMsg(
              'Your email is not verified yet. Open the verification email in your inbox (check Spam/Promotions too), click the link, then tap "I\'ve Verified — Continue".'
            );
          }
          return;
        }

        const idToken = await matches.getIdToken(true);
        const res = await api.verifyFirebaseEmail(idToken);
        const verifiedUser = res?.user ?? null;
        if (!res?.verified || !verifiedUser || !verifiedUser.emailVerified) {
          throw new Error('Verification could not be confirmed for your account. Please try again.');
        }

        verifiedDoneRef.current = true;
        setErrorMsg(null);
        setSuccessMsg(res.message || 'Email verified successfully!');
        window.setTimeout(() => {
          onVerifiedRef.current(verifiedUser);
        }, 700);
      } catch (err) {
        if (!silent) {
          setErrorMsg(formatFirebaseAuthError(err, 'Unable to check verification status right now.'));
        }
      } finally {
        checkingRef.current = false;
        if (!silent) {
          setChecking(false);
        }
      }
    },
    [targetEmail]
  );

  // Automatically check verification when returning from inbox tab / app or every 4s while open
  useEffect(() => {
    if (!fbReady || !matchingFbUser || verifiedDoneRef.current) return;

    void checkVerification(true);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void checkVerification(true);
      }
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void checkVerification(true);
      }
    }, 4500);

    return () => {
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.clearInterval(interval);
    };
  }, [fbReady, matchingFbUser, checkVerification]);

  const handleResendLink = async () => {
    if (resending || cooldownSeconds > 0 || verifiedDoneRef.current) return;
    if (!matchingFbUser) {
      setErrorMsg('Please enter your CHATX password below to send a fresh verification link.');
      return;
    }

    setErrorMsg(null);
    setInfoMsg(null);
    setResending(true);
    try {
      await matchingFbUser.reload().catch(() => {});
      if (matchingFbUser.emailVerified) {
        await checkVerification(false);
        return;
      }
      await sendEmailVerification(matchingFbUser);
      setCooldownSeconds(60);
      setInfoMsg(
        `A fresh verification link has been sent to ${user?.email ?? 'your email'}. Please check your inbox and Spam/Promotions folder.`
      );
    } catch (err) {
      setErrorMsg(formatFirebaseAuthError(err, 'Unable to send verification email right now.'));
    } finally {
      setResending(false);
    }
  };

  const handleSyncFirebaseSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (syncingSession || !syncPassword || !targetEmail) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setSyncingSession(true);

    try {
      let signedFbUser: FirebaseUser;
      try {
        const cred = await signInWithEmailAndPassword(firebaseAuth, targetEmail, syncPassword);
        signedFbUser = cred.user;
      } catch (signInErr) {
        const errCode = typeof (signInErr as { code?: unknown })?.code === 'string'
          ? (signInErr as { code: string }).code
          : '';
        if (errCode === 'auth/user-not-found' || errCode === 'auth/invalid-credential') {
          // Verify CHATX SQLite password first before provisioning Firebase link user for a pre-Firebase account
          await api.login({ identifier: targetEmail, password: syncPassword });
          try {
            const created = await createUserWithEmailAndPassword(firebaseAuth, targetEmail, syncPassword);
            signedFbUser = created.user;
            if (user.displayName) {
              await updateProfile(signedFbUser, { displayName: user.displayName }).catch(() => {});
            }
          } catch (createErr) {
            const createCode = typeof (createErr as { code?: unknown })?.code === 'string'
              ? (createErr as { code: string }).code
              : '';
            if (createCode === 'auth/email-already-in-use') {
              throw new Error('Verification account already exists with a different password. Use Forgot Password if needed.');
            }
            throw createErr;
          }
        } else {
          throw signInErr;
        }
      }

      await signedFbUser.reload().catch(() => {});
      const idToken = await signedFbUser.getIdToken(true);
      await api.linkFirebaseUid(idToken).catch(() => {});
      setFbUser(signedFbUser);
      setSyncPassword('');

      if (signedFbUser.emailVerified) {
        await checkVerification(false);
      } else {
        await sendEmailVerification(signedFbUser);
        setCooldownSeconds(60);
        setInfoMsg(`Verification link sent to ${user.email}. Click the link in your inbox, then tap Continue.`);
      }
    } catch (err) {
      setErrorMsg(formatFirebaseAuthError(err, 'Unable to start email verification. Please verify your password.'));
    } finally {
      setSyncingSession(false);
    }
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await onLogout();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#07070A] flex flex-col items-center justify-center p-4 sm:p-8">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-md rounded-3xl bg-[#101016] border border-white/[0.09] p-6 sm:p-8 shadow-2xl shadow-violet-950/30"
      >
        {/* Header */}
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
              <div className="text-[11px] text-zinc-400">Account Verification</div>
            </div>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-violet-600/15 border border-violet-500/30 flex items-center justify-center text-violet-300">
            <MailCheck className="w-5 h-5" />
          </div>
        </div>

        <h1 className="text-2xl font-bold text-white tracking-tight">Verify your email address</h1>
        <p className="text-sm text-zinc-400 mt-2 leading-relaxed">
          We sent a verification link to{' '}
          <span className="text-violet-300 font-medium break-all">{user?.email ?? 'your email address'}</span>. Open
          your inbox, click the verification link, and return here to unlock CHATX.
        </p>

        {/* Steps strip */}
        <div className="mt-5 rounded-2xl bg-[#07070A] border border-white/[0.07] p-4 space-y-2.5 text-xs text-zinc-300">
          <div className="flex items-center gap-2.5">
            <span className="w-5 h-5 rounded-full bg-violet-600/25 border border-violet-500/40 text-violet-200 font-semibold flex items-center justify-center shrink-0 text-[11px]">
              1
            </span>
            <span>Open the verification email sent to your inbox (or Spam/Promotions).</span>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="w-5 h-5 rounded-full bg-violet-600/25 border border-violet-500/40 text-violet-200 font-semibold flex items-center justify-center shrink-0 text-[11px]">
              2
            </span>
            <span>Tap the confirmation link inside the email.</span>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="w-5 h-5 rounded-full bg-violet-600/25 border border-violet-500/40 text-violet-200 font-semibold flex items-center justify-center shrink-0 text-[11px]">
              3
            </span>
            <span>Come back here and tap &ldquo;I&apos;ve Verified — Continue&rdquo;.</span>
          </div>
        </div>

        {/* Status Feedback Banners */}
        {successMsg && (
          <div className="mt-4 rounded-2xl bg-emerald-500/12 border border-emerald-500/30 px-4 py-3 text-sm text-emerald-200 flex items-start gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        )}

        {errorMsg && !successMsg && (
          <div className="mt-4 rounded-2xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-sm text-red-200 flex items-start gap-2.5">
            <AlertCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {infoMsg && !errorMsg && !successMsg && (
          <div className="mt-4 rounded-2xl bg-violet-500/12 border border-violet-500/30 px-4 py-3 text-xs text-violet-200 leading-relaxed">
            {infoMsg}
          </div>
        )}

        {!fbReady ? (
          <div className="mt-6 rounded-2xl bg-[#07070A] border border-white/[0.07] px-4 py-4 text-xs text-zinc-400 flex items-center justify-center gap-2">
            <RefreshCw className="w-4 h-4 animate-spin text-violet-400" />
            <span>Checking verification session…</span>
          </div>
        ) : matchingFbUser ? (
          <div className="mt-6 space-y-3">
            <button
              type="button"
              onClick={() => void checkVerification(false)}
              disabled={checking || Boolean(successMsg)}
              className="w-full h-12 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
            >
              {checking ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  Checking Verification…
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  I&apos;ve Verified — Continue
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleResendLink()}
              disabled={resending || cooldownSeconds > 0 || Boolean(successMsg)}
              className="w-full min-h-[44px] rounded-xl bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-50 disabled:cursor-not-allowed border border-white/10 text-zinc-200 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${resending ? 'animate-spin text-violet-400' : 'text-violet-400'}`} />
              {resending
                ? 'Sending Verification Link…'
                : cooldownSeconds > 0
                ? `Resend Link in ${cooldownSeconds}s`
                : 'Resend Verification Link'}
            </button>
          </div>
        ) : (
          <form onSubmit={handleSyncFirebaseSession} className="mt-5 space-y-3">
            <div className="rounded-2xl bg-violet-500/10 border border-violet-500/25 px-3.5 py-2.5 text-xs text-violet-200 leading-relaxed flex items-start gap-2">
              <Lock className="w-4 h-4 text-violet-400 shrink-0 mt-0.5" />
              <span>Enter your CHATX password to send or confirm your email verification link on this device.</span>
            </div>
            <div className="relative">
              <input
                type={showSyncPassword ? 'text' : 'password'}
                required
                value={syncPassword}
                onChange={(e) => setSyncPassword(e.target.value)}
                placeholder="Enter your CHATX password"
                className="w-full h-11 rounded-xl bg-[#07070A] border border-white/10 pl-3.5 pr-11 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
              />
              <button
                type="button"
                onClick={() => setShowSyncPassword((v) => !v)}
                aria-label={showSyncPassword ? 'Hide password' : 'Show password'}
                className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-zinc-400 hover:text-white"
              >
                {showSyncPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <button
              type="submit"
              disabled={syncingSession || !syncPassword}
              className="w-full h-12 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
            >
              {syncingSession ? 'Sending Verification Link…' : 'Send / Check Verification Link'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}

        {/* Sign out controls */}
        <div className="mt-5 pt-5 border-t border-white/[0.07]">
          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut || Boolean(successMsg)}
            className="w-full min-h-[40px] rounded-xl text-xs text-zinc-400 hover:text-white flex items-center justify-center gap-1.5 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            {signingOut ? 'Signing out…' : 'Use a different email or sign out'}
          </button>
        </div>
      </motion.div>
    </div>
  );
}

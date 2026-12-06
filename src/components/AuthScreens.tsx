import { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Check, Copy, Eye, EyeOff, KeyRound, Lock, ShieldCheck, UserPlus } from 'lucide-react';
import {
  createUserWithEmailAndPassword,
  deleteUser,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import { ApiError, api, setAuthToken } from '../lib/api';
import { generateSessionKeyPair } from '../lib/crypto';
import { firebaseAuth, formatFirebaseAuthError } from '../lib/firebase';
import { CHATX_EMBLEM, STUDIO_AVATARS, type OtpStatusInfo, type SelfUser } from '../types';
import { EmailOtpScreen } from './EmailOtpScreen';
import { ForgotPasswordScreen } from './ForgotPasswordScreen';
import { PWAInstallButton } from './PWAInstallButton';

export function SplashScreen({ statusText = 'Restoring your session…' }: { statusText?: string }) {
  return (
    <div className="min-h-screen bg-[#07070A] flex flex-col items-center justify-center px-6">
      <motion.div
        initial={{ opacity: 0, scale: 0.92 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
        className="flex flex-col items-center text-center"
      >
        <div className="w-24 h-24 rounded-3xl overflow-hidden border border-violet-500/25 shadow-2xl shadow-violet-950/50 mb-6 bg-[#101016]">
          <img
            src={CHATX_EMBLEM}
            alt="CHATX emblem"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
        <h1 className="text-3xl font-bold tracking-tight text-white">CHATX</h1>
        <p className="text-sm text-zinc-400 mt-2">Private Conversations. Real Connections.</p>
        <div className="mt-8 w-36 h-1 rounded-full bg-white/10 overflow-hidden">
          <motion.div
            initial={{ x: '-100%' }}
            animate={{ x: '100%' }}
            transition={{ repeat: Infinity, duration: 1.1, ease: 'easeInOut' }}
            className="w-1/2 h-full bg-violet-500 rounded-full"
          />
        </div>
        <p className="text-xs text-zinc-500 mt-3">{statusText}</p>
      </motion.div>
    </div>
  );
}

interface AuthScreenProps {
  onAuthenticated: (user: SelfUser, privateKey: CryptoKey | null) => void;
}

type AuthMode = 'login' | 'signup' | 'forgot';

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [identifier, setIdentifier] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [selectedAvatar, setSelectedAvatar] = useState(CHATX_EMBLEM);
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [showOtpRecovery, setShowOtpRecovery] = useState(false);

  // Forgot password fields
  const [resetEmail, setResetEmail] = useState('');
  const [recoveryInput, setRecoveryInput] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [resetDoneMsg, setResetDoneMsg] = useState<string | null>(null);

  // Post-signup Email verification before Backup Recovery Key
  const [pendingOtp, setPendingOtp] = useState<{
    recoveryKey: string;
    user: SelfUser;
    otpStatus: OtpStatusInfo | null;
    privateKey: CryptoKey | null;
  } | null>(null);

  // Post-verification 1-time recovery key handoff
  const [pendingRecovery, setPendingRecovery] = useState<{
    recoveryKey: string;
    user: SelfUser;
    privateKey: CryptoKey | null;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const kp = await generateSessionKeyPair();
      const cleanIdent = identifier.trim().toLowerCase();
      let res: { token: string; user: SelfUser } | null = null;

      try {
        res = await api.login({
          identifier,
          password,
          publicKeyJwk: kp?.publicKeyJwk ?? null,
          rememberMe,
        });
      } catch (loginErr) {
        // Support accounts whose password was reset via Firebase email link
        if (loginErr instanceof ApiError && loginErr.status === 401 && cleanIdent.includes('@')) {
          const fbCred = await signInWithEmailAndPassword(firebaseAuth, cleanIdent, password).catch(() => null);
          if (fbCred?.user?.emailVerified) {
            const fbToken = await fbCred.user.getIdToken(true);
            res = await api.login({
              identifier,
              password,
              publicKeyJwk: kp?.publicKeyJwk ?? null,
              rememberMe,
              firebaseIdToken: fbToken,
            });
          } else {
            throw loginErr;
          }
        } else {
          throw loginErr;
        }
      }

      if (res?.token) {
        setAuthToken(res.token);
      }

      let signedInUser: SelfUser | null = res?.user ?? null;
      if (!signedInUser && res?.token) {
        const meRes = await api.getMe().catch(() => null);
        signedInUser = meRes?.user ?? null;
      }
      if (!signedInUser) {
        setAuthToken(null);
        setError('Sign in succeeded, but your account profile could not be loaded. Please try again.');
        return;
      }

      // If this user is still unverified, ensure a Firebase Auth verification session is active for EmailOtpScreen
      if (!signedInUser.emailVerified && signedInUser.email) {
        const currentEmail = firebaseAuth.currentUser?.email?.trim().toLowerCase();
        if (currentEmail !== signedInUser.email.trim().toLowerCase()) {
          try {
            const cred = await signInWithEmailAndPassword(firebaseAuth, signedInUser.email.trim().toLowerCase(), password);
            if (cred.user.emailVerified) {
              const fbToken = await cred.user.getIdToken(true);
              const verifiedRes = await api.verifyFirebaseEmail(fbToken).catch(() => null);
              if (verifiedRes?.user) {
                signedInUser = verifiedRes.user;
              }
            }
          } catch {
            // EmailOtpScreen also provides an inline sync prompt if Firebase login wasn't created yet
          }
        }
      }

      onAuthenticated(signedInUser, kp?.privateKey ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    let createdFreshFbUser: FirebaseUser | null = null;
    try {
      const cleanEmail = email.trim().toLowerCase();
      const trimmedPhone = phone.trim();

      // 1. Validate inputs, IP limits, and SQLite uniqueness first (prevents orphan Firebase users)
      await api.registerPrecheck({
        displayName,
        username,
        email: cleanEmail,
        ...(trimmedPhone ? { phone: trimmedPhone } : {}),
        password,
      });

      // 2. Create or resume Firebase Auth user and send built-in Firebase verification link
      let fbUser: FirebaseUser;
      try {
        const cred = await createUserWithEmailAndPassword(firebaseAuth, cleanEmail, password);
        fbUser = cred.user;
        createdFreshFbUser = cred.user;
        if (displayName.trim()) {
          await updateProfile(fbUser, { displayName: displayName.trim() }).catch(() => {});
        }
      } catch (fbCreateErr) {
        const code = typeof (fbCreateErr as { code?: unknown })?.code === 'string'
          ? (fbCreateErr as { code: string }).code
          : '';
        if (code === 'auth/email-already-in-use') {
          try {
            const existingCred = await signInWithEmailAndPassword(firebaseAuth, cleanEmail, password);
            fbUser = existingCred.user;
          } catch {
            throw new Error(
              'An account or pending verification already exists for this email. Try signing in or using Forgot Password.'
            );
          }
        } else {
          throw fbCreateErr;
        }
      }

      if (!fbUser.emailVerified) {
        await sendEmailVerification(fbUser);
      }

      const firebaseIdToken = await fbUser.getIdToken(true);
      const kp = await generateSessionKeyPair();

      // 3. Create SQLite CHATX account linked with verified Firebase UID
      const res = await api.register({
        displayName,
        username,
        email: cleanEmail,
        ...(trimmedPhone ? { phone: trimmedPhone } : {}),
        password,
        avatarUrl: selectedAvatar,
        publicKeyJwk: kp?.publicKeyJwk ?? null,
        rememberMe: true,
        firebaseIdToken,
      });

      // Registration persisted safely in SQLite — do not delete Firebase user on subsequent UI steps
      createdFreshFbUser = null;

      if (res?.token) {
        setAuthToken(res.token);
      }

      let createdUser: SelfUser | null = res?.user ?? null;
      if (!createdUser && res?.token) {
        const meRes = await api.getMe().catch(() => null);
        createdUser = meRes?.user ?? null;
      }
      if (!createdUser) {
        const refreshed = await api.refresh(kp?.publicKeyJwk ?? null).catch(() => null);
        if (refreshed?.token) {
          setAuthToken(refreshed.token);
        }
        createdUser = refreshed?.user ?? null;
      }

      if (!createdUser) {
        setAuthToken(null);
        setError('Unable to load your new account profile after registration. Please try signing in.');
        return;
      }

      if (!Boolean(createdUser.emailVerified)) {
        setPendingOtp({
          recoveryKey: res?.recoveryKey ?? '',
          user: createdUser,
          otpStatus: res?.otpStatus ?? null,
          privateKey: kp?.privateKey ?? null,
        });
      } else {
        setPendingRecovery({
          recoveryKey: res?.recoveryKey ?? '',
          user: createdUser,
          privateKey: kp?.privateKey ?? null,
        });
      }
    } catch (err) {
      if (createdFreshFbUser) {
        await deleteUser(createdFreshFbUser).catch(() => {});
      }
      setError(formatFirebaseAuthError(err, 'Account creation failed.'));
    } finally {
      setLoading(false);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResetDoneMsg(null);
    setLoading(true);
    try {
      const res = await api.resetPassword({
        email: resetEmail,
        recoveryKey: recoveryInput,
        newPassword,
      });
      setResetDoneMsg(
        `Password updated. Your new backup recovery key is: ${res.newRecoveryKey}. Save it before signing in.`
      );
      setRecoveryInput('');
      setNewPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setLoading(false);
    }
  };

  if (showOtpRecovery) {
    return (
      <ForgotPasswordScreen
        initialIdentifier={identifier}
        onBackToLogin={() => {
          setShowOtpRecovery(false);
          setMode('login');
          setPassword('');
          setError(null);
          setResetDoneMsg(null);
        }}
        onUseBackupKey={() => {
          setShowOtpRecovery(false);
          setMode('forgot');
          setError(null);
          setResetDoneMsg(null);
        }}
      />
    );
  }

  if (pendingOtp && pendingOtp.user) {
    return (
      <EmailOtpScreen
        user={pendingOtp.user}
        initialOtpStatus={pendingOtp.otpStatus}
        onVerified={(verifiedUser) => {
          if (!verifiedUser || !verifiedUser.emailVerified) {
            setError('Email verification could not be confirmed. Please try verifying again.');
            return;
          }
          setPendingRecovery({
            recoveryKey: pendingOtp.recoveryKey,
            user: verifiedUser,
            privateKey: pendingOtp.privateKey,
          });
          setPendingOtp(null);
        }}
        onLogout={async () => {
          try {
            await Promise.all([api.logout(), signOut(firebaseAuth).catch(() => {})]);
          } catch {
            // ignore
          }
          setAuthToken(null);
          setPendingOtp(null);
        }}
      />
    );
  }

  if (pendingRecovery && pendingRecovery.user) {
    return (
      <div className="min-h-screen bg-[#07070A] flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-md rounded-3xl bg-[#101016] border border-white/10 p-6 sm:p-8">
          <div className="w-12 h-12 rounded-2xl bg-violet-600/20 border border-violet-500/30 flex items-center justify-center text-violet-300 mb-5">
            <KeyRound className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-bold text-white">Save your Backup Recovery Key</h2>
          <p className="text-sm text-zinc-400 mt-2 leading-relaxed">
            Keep this one-time key safe. You will need it alongside your email if you ever reset your password. Your
            unique CHATX ID is <span className="font-mono text-violet-300">{pendingRecovery.user?.chatxId ?? ''}</span>.
          </p>

          <div className="mt-5 rounded-2xl bg-[#07070A] border border-white/10 p-4 flex items-center justify-between gap-3">
            <code className="font-mono text-sm sm:text-base text-violet-200 tracking-wider select-all">
              {pendingRecovery.recoveryKey}
            </code>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(pendingRecovery.recoveryKey).catch(() => {});
                setCopiedKey(true);
                setTimeout(() => setCopiedKey(false), 1800);
              }}
              className="min-h-[40px] min-w-[40px] px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 text-xs font-medium flex items-center gap-1.5 transition-colors shrink-0"
            >
              {copiedKey ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              {copiedKey ? 'Copied' : 'Copy'}
            </button>
          </div>

          <button
            type="button"
            onClick={() => onAuthenticated(pendingRecovery.user, pendingRecovery.privateKey)}
            className="mt-6 w-full h-12 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
          >
            Continue to CHATX
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#07070A] flex flex-col items-center justify-center p-4 sm:p-8 lg:p-12">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
        {/* Left editorial brand panel */}
        <div className="lg:col-span-6 space-y-6">
          <div className="flex items-center gap-4">
            <img
              src={CHATX_EMBLEM}
              alt="CHATX emblem"
              referrerPolicy="no-referrer"
              className="w-14 h-14 rounded-2xl object-cover border border-violet-500/30"
            />
            <div>
              <div className="text-2xl font-bold tracking-tight text-white">CHATX</div>
              <div className="text-sm text-zinc-400">Private Conversations. Real Connections.</div>
            </div>
          </div>

          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white leading-tight [text-wrap:balance]">
            Direct, private messaging built without noise.
          </h1>
          <p className="text-base text-zinc-400 leading-relaxed max-w-lg">
            Connect strictly with approved friends via unique CHATX IDs. Share messages, voice notes, images, and
            documents with disappearing timers and transparent cryptographic verification.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div className="rounded-2xl bg-[#101016] border border-white/[0.07] p-4">
              <div className="flex items-center gap-2.5 text-sm font-semibold text-white">
                <Lock className="w-4 h-4 text-violet-400 shrink-0" />
                Approved Circles Only
              </div>
              <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
                No unsolicited DMs or feeds. Only accepted friends can start private conversations.
              </p>
            </div>
            <div className="rounded-2xl bg-[#101016] border border-white/[0.07] p-4">
              <div className="flex items-center gap-2.5 text-sm font-semibold text-white">
                <ShieldCheck className="w-4 h-4 text-violet-400 shrink-0" />
                Open Verification
              </div>
              <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
                Inspect peer ECDH key fingerprints and configure disappearing timers per conversation.
              </p>
            </div>
          </div>

          <PWAInstallButton variant="card" />
        </div>

        {/* Right authentication card */}
        <div className="lg:col-span-6">
          <div className="rounded-3xl bg-[#101016] border border-white/[0.08] p-6 sm:p-8">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#07070A] border border-white/[0.06] mb-6">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                  setResetDoneMsg(null);
                }}
                className={`flex-1 min-h-[40px] rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  mode === 'login' ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError(null);
                  setResetDoneMsg(null);
                }}
                className={`flex-1 min-h-[40px] rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  mode === 'signup' ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                Create Account
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('forgot');
                  setError(null);
                  setResetDoneMsg(null);
                }}
                className={`flex-1 min-h-[40px] rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  mode === 'forgot' ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                Reset
              </button>
            </div>

            {error && (
              <div className="mb-4 rounded-xl bg-red-500/10 border border-red-500/25 px-4 py-3 text-sm text-red-200">
                {error}
              </div>
            )}

            {resetDoneMsg && (
              <div className="mb-4 rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-4 py-3 text-sm text-emerald-200 select-all">
                {resetDoneMsg}
              </div>
            )}

            {mode === 'login' && (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">Email or Username</label>
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="alex_v or alex@example.com"
                    className="w-full h-11 rounded-xl bg-[#07070A] border border-white/10 px-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">Password</label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full h-11 rounded-xl bg-[#07070A] border border-white/10 pl-3.5 pr-11 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-zinc-400 hover:text-white"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <div className="mt-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setResetDoneMsg(null);
                        setShowOtpRecovery(true);
                      }}
                      className="text-xs font-medium text-violet-400 hover:text-violet-300 transition-colors"
                    >
                      Forgot Password?
                    </button>
                  </div>
                </div>

                <label className="flex items-center justify-between gap-3 py-1 cursor-pointer select-none">
                  <span className="flex items-center gap-2.5 text-xs text-zinc-300">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="w-4 h-4 rounded border-white/20 bg-[#07070A] accent-violet-600 cursor-pointer"
                    />
                    <span>Keep me signed in on this device</span>
                  </span>
                  <span className="text-[11px] text-zinc-500">30 days</span>
                </label>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-12 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors mt-2"
                >
                  {loading ? 'Signing in…' : 'Sign In'}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            )}

            {mode === 'signup' && (
              <form onSubmit={handleSignup} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-2">Choose Avatar</label>
                  <div className="grid grid-cols-5 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setSelectedAvatar(CHATX_EMBLEM)}
                      title="Default CHATX Avatar"
                      className={`relative rounded-2xl overflow-hidden aspect-square border-2 transition-all ${
                        selectedAvatar === CHATX_EMBLEM
                          ? 'border-violet-500 scale-[1.03]'
                          : 'border-white/10 opacity-70 hover:opacity-100'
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
                        onClick={() => setSelectedAvatar(av.url)}
                        className={`relative rounded-2xl overflow-hidden aspect-square border-2 transition-all ${
                          selectedAvatar === av.url
                            ? 'border-violet-500 scale-[1.03]'
                            : 'border-white/10 opacity-70 hover:opacity-100'
                        }`}
                      >
                        <img
                          src={av.url}
                          alt={av.label}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-1.5">Display Name</label>
                    <input
                      type="text"
                      required
                      maxLength={40}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Alex Mercer"
                      className="w-full h-11 rounded-xl bg-[#07070A] border border-white/10 px-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-1.5">Unique Username</label>
                    <input
                      type="text"
                      required
                      maxLength={24}
                      value={username}
                      onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, ''))}
                      placeholder="alex_mercer"
                      className="w-full h-11 rounded-xl bg-[#07070A] border border-white/10 px-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">Email Address</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="alex@domain.com"
                    className="w-full h-11 rounded-xl bg-[#07070A] border border-white/10 px-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-zinc-300">Recovery Phone</label>
                    <span className="text-[11px] text-zinc-500">Optional · For SMS recovery</span>
                  </div>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+919876543210"
                    className="w-full h-11 rounded-xl bg-[#07070A] border border-white/10 px-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">Password (8+ characters)</label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Create a strong password"
                      className="w-full h-11 rounded-xl bg-[#07070A] border border-white/10 pl-3.5 pr-11 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-zinc-400 hover:text-white"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-12 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
                >
                  <UserPlus className="w-4 h-4" />
                  {loading ? 'Creating Account…' : 'Create CHATX Account'}
                </button>
              </form>
            )}

            {mode === 'forgot' && (
              <form onSubmit={handleForgot} className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Verify your email and one-time Backup Recovery Key, or{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setResetDoneMsg(null);
                        setShowOtpRecovery(true);
                      }}
                      className="text-violet-400 hover:text-violet-300 underline underline-offset-2"
                    >
                      recover via Email / SMS OTP
                    </button>
                    .
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">Account Email</label>
                  <input
                    type="email"
                    required
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    placeholder="alex@domain.com"
                    className="w-full h-11 rounded-xl bg-[#07070A] border border-white/10 px-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">Backup Recovery Key</label>
                  <input
                    type="text"
                    required
                    value={recoveryInput}
                    onChange={(e) => setRecoveryInput(e.target.value.toUpperCase())}
                    placeholder="XXXX-XXXX-XXXX-XXXX"
                    className="w-full h-11 rounded-xl bg-[#07070A] border border-white/10 px-3.5 text-sm font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">New Password</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="8+ characters"
                    className="w-full h-11 rounded-xl bg-[#07070A] border border-white/10 px-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-12 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
                >
                  {loading ? 'Resetting…' : 'Reset Password'}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>

      <footer className="mt-8 text-center text-xs text-zinc-500">
        Created by <span className="text-zinc-300 font-medium">Abhishek</span>
      </footer>
    </div>
  );
}

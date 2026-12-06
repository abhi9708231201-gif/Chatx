import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowLeft,
  BadgeCheck,
  Check,
  Clock,
  Copy,
  Crown,
  ExternalLink,
  Headphones,
  Loader2,
  Palette,
  QrCode,
  RefreshCw,
  Search,
  Send,
  Shield,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  PREMIUM_THEMES,
  type FounderGrantItem,
  type PaymentHistoryItem,
  type PremiumPlanInfo,
  type PublicUser,
  type SelfUser,
  type SubscriptionPlanId,
  type UpiPaymentConfig,
  type VerificationAccessSource,
  type VerificationRequestItem,
} from '../types';
import { UserAvatar } from './SecureMedia';
import { FounderBadge, VerifiedBadge } from './VerificationBadge';

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on: (event: string, cb: (resp: Record<string, unknown>) => void) => void;
    };
  }
}

function loadRazorpayCheckoutScript(): Promise<boolean> {
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-razorpay-checkout="1"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.Razorpay)), { once: true });
      existing.addEventListener('error', () => resolve(false), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.dataset.razorpayCheckout = '1';
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

interface PremiumScreenProps {
  user: SelfUser;
  onUserUpdated: (user: SelfUser) => void;
  onOpenProfileThemes: () => void;
  onOpenOwnerAdmin?: () => void;
  onBack: () => void;
}

function formatDate(iso?: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
}

export function PremiumScreen({ user, onUserUpdated, onOpenProfileThemes, onOpenOwnerAdmin, onBack }: PremiumScreenProps) {
  const [plans, setPlans] = useState<PremiumPlanInfo[]>([
    { id: 'monthly', name: 'Monthly Verification', priceInr: 49, amountPaise: 4900, durationDays: 30, billingLabel: '₹49 / month' },
    {
      id: 'yearly',
      name: 'Yearly Verification',
      priceInr: 399,
      amountPaise: 39900,
      durationDays: 365,
      billingLabel: '₹399 / year',
      savingsNote: 'Save 32%',
    },
  ]);
  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlanId>('yearly');
  const [gatewayConfigured, setGatewayConfigured] = useState<boolean>(false);
  const [upiConfig, setUpiConfig] = useState<UpiPaymentConfig>({
    upiId: 'abhishek1262@fam',
    receiverName: 'CHATX Owner',
  });
  const [activeUpiOrderId, setActiveUpiOrderId] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [recentPayments, setRecentPayments] = useState<PaymentHistoryItem[]>([]);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [busyAction, setBusyAction] = useState(false);
  const [upiBusy, setUpiBusy] = useState(false);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Verification request state for regular unverified users
  const [myRequest, setMyRequest] = useState<VerificationRequestItem | null>(null);
  const [requestReason, setRequestReason] = useState('');
  const [submittingRequest, setSubmittingRequest] = useState(false);

  // Founder Admin Control state (only fetched & rendered when user.role === 'super_admin' && user.isFounder)
  const [grants, setGrants] = useState<FounderGrantItem[]>([]);
  const [founderSearch, setFounderSearch] = useState('');
  const [founderUsers, setFounderUsers] = useState<
    (PublicUser & { accessSource: VerificationAccessSource; hasPaidSubscription: boolean; hasFounderGrant: boolean })[]
  >([]);
  const [grantNote, setGrantNote] = useState('');
  const [founderBusyId, setFounderBusyId] = useState<string | null>(null);

  const refreshStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const [res, reqRes] = await Promise.all([
        api.getPremiumStatus(),
        !user.isFounder ? api.getMyVerificationRequest().catch(() => ({ request: null })) : Promise.resolve({ request: null }),
      ]);
      setPlans(res.plans);
      setGatewayConfigured(res.gatewayConfigured);
      if (res.upiConfig) {
        setUpiConfig(res.upiConfig);
      }
      setRecentPayments(res.recentPayments);
      setMyRequest(reqRes.request);
      onUserUpdated(res.user);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load subscription status.' });
    } finally {
      setLoadingStatus(false);
    }
  }, [onUserUpdated, user.isFounder]);

  const refreshFounderConsole = useCallback(async () => {
    if (!user.isFounder || user.role !== 'super_admin') return;
    try {
      const [grantsRes, usersRes] = await Promise.all([
        api.getFounderGrants(),
        api.searchFounderUsers(founderSearch.trim()),
      ]);
      setGrants(grantsRes.grants);
      setFounderUsers(usersRes.users);
    } catch {
      // Backend enforces authorization strictly
    }
  }, [user.isFounder, user.role, founderSearch]);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    if (!user.isFounder || user.role !== 'super_admin') return;
    const t = setTimeout(() => {
      refreshFounderConsole();
    }, 200);
    return () => clearTimeout(t);
  }, [user.isFounder, user.role, founderSearch, refreshFounderConsole]);

  const activeUpiPayment =
    recentPayments.find((p) => p.id === activeUpiOrderId) ||
    recentPayments.find((p) => p.gatewayProvider === 'upi_direct' && p.status === 'pending') ||
    null;

  useEffect(() => {
    let cancelled = false;
    if (!activeUpiPayment?.upiUri) {
      setQrDataUrl(null);
      return;
    }
    QRCode.toDataURL(activeUpiPayment.upiUri, {
      width: 220,
      margin: 2,
      color: { dark: '#07070A', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeUpiPayment?.upiUri]);

  const handleCopyText = (key: string, value: string) => {
    navigator.clipboard.writeText(value).catch(() => {});
    setCopiedField(key);
    window.setTimeout(() => setCopiedField(null), 1800);
  };

  const handleInitiateUpi = async () => {
    setFeedback(null);
    setUpiBusy(true);
    try {
      const res = await api.initiateUpiPayment(selectedPlan);
      setUpiConfig(res.upiConfig);
      setActiveUpiOrderId(res.payment.id);
      setRecentPayments((prev) => [res.payment, ...prev.filter((p) => p.id !== res.payment.id)]);
      setFeedback({
        type: 'ok',
        text: `UPI payment order ${res.payment.orderReference} created (Pending). Complete payment to ${res.upiConfig.upiId} — your badge activates only after verification.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to initiate UPI payment.' });
    } finally {
      setUpiBusy(false);
    }
  };

  const handleSubmitVerificationRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSubmittingRequest(true);
    try {
      const res = await api.submitVerificationRequest(requestReason);
      setMyRequest(res.request);
      setRequestReason('');
      setFeedback({ type: 'ok', text: 'Verification request sent for CHATX Owner review.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to submit verification request.',
      });
    } finally {
      setSubmittingRequest(false);
    }
  };

  const handleSubscribe = async () => {
    setFeedback(null);
    setBusyAction(true);
    try {
      const order = await api.createPremiumOrder(selectedPlan);
      const loaded = await loadRazorpayCheckoutScript();
      if (!loaded || !window.Razorpay) {
        throw new Error('Could not load Razorpay Checkout. Check your network connection and try again.');
      }

      const rzp = new window.Razorpay({
        key: order.keyId,
        amount: order.amountPaise,
        currency: order.currency,
        name: 'CHATX Premium',
        description: selectedPlan === 'yearly' ? 'Yearly Verification (₹399)' : 'Monthly Verification (₹49)',
        order_id: order.gatewayOrderId,
        prefill: order.prefill,
        theme: { color: '#7C3AED' },
        modal: {
          ondismiss: () => {
            setBusyAction(false);
          },
        },
        handler: async (response: Record<string, unknown>) => {
          try {
            const verifyRes = await api.verifyPremiumPayment({
              orderId: order.orderId,
              razorpayOrderId: String(response.razorpay_order_id || ''),
              razorpayPaymentId: String(response.razorpay_payment_id || ''),
              razorpaySignature: String(response.razorpay_signature || ''),
            });
            onUserUpdated(verifyRes.user);
            setFeedback({
              type: 'ok',
              text: 'Payment verified on server. Your CHATX Premium blue badge and themes are now active!',
            });
            await refreshStatus();
          } catch (err) {
            setFeedback({
              type: 'err',
              text: err instanceof Error ? err.message : 'Server payment verification failed.',
            });
          } finally {
            setBusyAction(false);
          }
        },
      });

      rzp.on('payment.failed', (resp: Record<string, unknown>) => {
        const errObj = resp?.error as { description?: string } | undefined;
        setFeedback({
          type: 'err',
          text: errObj?.description || 'Payment did not complete. No badge was granted.',
        });
        setBusyAction(false);
      });

      rzp.open();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to start checkout.' });
      setBusyAction(false);
    }
  };

  const handleCancelRenewal = async (immediate: boolean) => {
    setFeedback(null);
    setBusyAction(true);
    try {
      const res = await api.cancelPremiumRenewal(immediate);
      onUserUpdated(res.user);
      setConfirmCancelOpen(false);
      setFeedback({
        type: 'ok',
        text: immediate
          ? 'Subscription cancelled immediately and paid badge removed.'
          : 'Auto-renewal cancelled. Your verification badge remains active until the end of the current period.',
      });
      await refreshStatus();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to cancel renewal.' });
    } finally {
      setBusyAction(false);
    }
  };

  const handleGrantFree = async (targetUserId: string) => {
    setFounderBusyId(targetUserId);
    setFeedback(null);
    try {
      await api.grantFounderVerification(targetUserId, grantNote.trim() || 'Complimentary Founder verification');
      setGrantNote('');
      setFeedback({ type: 'ok', text: 'Granted complimentary CHATX Premium verification.' });
      await refreshFounderConsole();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to grant access.' });
    } finally {
      setFounderBusyId(null);
    }
  };

  const handleRevokeFree = async (targetUserId: string) => {
    setFounderBusyId(targetUserId);
    setFeedback(null);
    try {
      await api.revokeFounderVerification(targetUserId);
      setFeedback({ type: 'ok', text: 'Revoked Founder-granted free verification.' });
      await refreshFounderConsole();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to revoke access.' });
    } finally {
      setFounderBusyId(null);
    }
  };

  const sub = user.subscription;
  const activePaid = Boolean(sub && sub.status === 'active');

  return (
    <div className="flex flex-col h-full">
      <header className="sticky top-0 z-20 flex items-center gap-3 px-4 sm:px-5 h-14 bg-[#07070A]/90 backdrop-blur-md border-b border-white/[0.06] shrink-0">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="min-w-[44px] min-h-[44px] -ml-2 rounded-xl flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/[0.06] transition-colors"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex items-center gap-2">
          <h1 className="text-lg font-bold tracking-tight text-white">CHATX Premium</h1>
          <VerifiedBadge size="md" />
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-6 pb-24 lg:pb-10 max-w-3xl">
        {feedback && (
          <div
            className={`rounded-2xl px-4 py-3 text-xs border ${
              feedback.type === 'ok'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                : 'bg-red-500/10 border-red-500/30 text-red-200'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Current Status Banner */}
        <section className="relative overflow-hidden rounded-3xl bg-[#101016] border border-white/[0.08] p-5 sm:p-6 space-y-4">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -right-24 w-64 h-64 rounded-full bg-sky-500/10 blur-3xl"
          />

          <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <UserAvatar src={user.avatarUrl} name={user.displayName} size="lg" />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-base font-bold text-white truncate">{user.displayName}</span>
                  {user.isVerified && <VerifiedBadge size="md" />}
                  {user.isFounder && <FounderBadge />}
                </div>
                <div className={`text-xs mt-0.5 ${user.isVerified ? 'text-sky-300 font-medium' : 'text-zinc-400'}`}>
                  @{user.username} · <span className="font-mono text-zinc-500">{user.chatxId}</span>
                </div>
              </div>
            </div>

            {user.isVerified && (
              <button
                type="button"
                onClick={onOpenProfileThemes}
                className="h-10 px-3.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-white flex items-center gap-1.5 shrink-0 self-start sm:self-center"
              >
                <Palette className="w-3.5 h-3.5 text-violet-400" />
                Customize Theme
              </button>
            )}
          </div>

          <div className="relative pt-4 border-t border-white/[0.07] text-xs space-y-2">
            {loadingStatus ? (
              <div className="flex items-center gap-2 text-zinc-400">
                <Loader2 className="w-4 h-4 animate-spin text-violet-400" />
                Checking verification status…
              </div>
            ) : user.isFounder ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-2xl bg-amber-500/10 border border-amber-400/25 p-3.5 text-amber-100">
                <div className="flex items-center gap-2">
                  <Crown className="w-4 h-4 text-amber-300 shrink-0" />
                  <span>
                    <strong>Founder Account:</strong> Permanent free verification badge and exclusive profile themes
                    enabled. Separate from paid subscribers.
                  </span>
                </div>
              </div>
            ) : user.accessSource === 'founder_grant' ? (
              <div className="flex items-center gap-2.5 rounded-2xl bg-sky-500/10 border border-sky-400/25 p-3.5 text-sky-100">
                <BadgeCheck className="w-4 h-4 text-sky-400 shrink-0" />
                <span>
                  <strong>Complimentary Founder Verification Active:</strong> Free verification granted by the CHATX
                  Founder. Remains active until revoked by the Founder.
                </span>
              </div>
            ) : activePaid && sub ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-2xl bg-[#07070A] border border-white/[0.06] p-3.5">
                  <div>
                    <div className="text-[11px] text-zinc-500">Current Plan</div>
                    <div className="font-semibold text-white mt-0.5 capitalize">
                      {sub.plan} ({sub.plan === 'yearly' ? '₹399/yr' : '₹49/mo'})
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-zinc-500">{sub.autoRenew ? 'Renews / Expires' : 'Expires On'}</div>
                    <div className="font-semibold text-white mt-0.5">{formatDate(sub.currentPeriodEnd)}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-zinc-500">Renewal Status</div>
                    <div className={`font-semibold mt-0.5 ${sub.autoRenew ? 'text-emerald-300' : 'text-amber-300'}`}>
                      {sub.autoRenew ? 'Active · Auto-renew on' : 'Renewal cancelled'}
                    </div>
                  </div>
                </div>

                {!confirmCancelOpen ? (
                  <div className="flex flex-wrap items-center gap-2.5">
                    {sub.autoRenew && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => setConfirmCancelOpen(true)}
                        className="h-9 px-3.5 rounded-xl bg-white/[0.06] hover:bg-red-500/15 text-zinc-200 hover:text-red-200 text-xs font-medium transition-colors"
                      >
                        Cancel Renewal
                      </button>
                    )}
                    {!sub.autoRenew && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => setConfirmCancelOpen(true)}
                        className="h-9 px-3.5 rounded-xl bg-white/[0.06] hover:bg-red-500/15 text-zinc-300 hover:text-red-200 text-xs font-medium transition-colors"
                      >
                        Cancel Subscription Immediately
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="rounded-2xl bg-red-500/10 border border-red-500/25 p-3.5 space-y-3">
                    <p className="text-xs text-red-100">
                      Cancel renewal to keep your badge until {formatDate(sub.currentPeriodEnd)}, or cancel immediately
                      to remove the verified badge now.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      {sub.autoRenew && (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => handleCancelRenewal(false)}
                          className="h-9 px-3 rounded-xl bg-white/[0.1] hover:bg-white/[0.15] text-white text-xs font-semibold"
                        >
                          Cancel Renewal at Period End
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => handleCancelRenewal(true)}
                        className="h-9 px-3 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold"
                      >
                        Cancel Immediately
                      </button>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => setConfirmCancelOpen(false)}
                        className="h-9 px-3 rounded-xl text-zinc-300 hover:text-white text-xs"
                      >
                        Keep Plan
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3 rounded-2xl bg-[#07070A] border border-white/[0.06] p-3.5">
                <span className="text-zinc-300">
                  {sub?.status === 'expired'
                    ? `Your previous ${sub.plan} verification expired on ${formatDate(sub.currentPeriodEnd)}.`
                    : sub?.status === 'cancelled'
                    ? 'Your subscription was cancelled.'
                    : 'Standard account — upgrade below to unlock the blue verified badge and exclusive themes.'}
                </span>
              </div>
            )}
          </div>
        </section>

        {/* Founder Admin Control Console (strictly visible & authorized for Owner super_admin account only) */}
        {user.isFounder && user.role === 'super_admin' && (
          <section className="rounded-3xl bg-[#101016] border border-amber-400/25 p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Crown className="w-4 h-4 text-amber-300" />
                  <h2 className="text-base font-bold text-white">Founder Verification Console</h2>
                </div>
                <p className="text-xs text-zinc-400 mt-1">
                  Grant complimentary CHATX Premium verification to selected users or revoke free access anytime. Paid
                  subscribers remain completely separate.
                </p>
              </div>
              {onOpenOwnerAdmin && (
                <button
                  type="button"
                  onClick={onOpenOwnerAdmin}
                  className="h-10 px-3.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0 self-start sm:self-center transition-colors"
                >
                  <Shield className="w-3.5 h-3.5" />
                  Open Owner Dashboard
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="relative">
                <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={founderSearch}
                  onChange={(e) => setFounderSearch(e.target.value)}
                  placeholder="Search user by @username, name, or CX-ID"
                  className="w-full h-11 rounded-xl bg-[#07070A] border border-white/10 pl-10 pr-3.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-amber-400"
                />
              </div>
              <input
                type="text"
                maxLength={120}
                value={grantNote}
                onChange={(e) => setGrantNote(e.target.value)}
                placeholder="Optional note (e.g., Early supporter)"
                className="w-full h-11 rounded-xl bg-[#07070A] border border-white/10 px-3.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-amber-400"
              />
            </div>

            {/* Searchable Users List */}
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-zinc-400">Select User to Grant or Revoke</h3>
              {founderUsers.length === 0 ? (
                <div className="rounded-2xl bg-[#07070A] border border-white/[0.06] p-4 text-xs text-zinc-500 text-center">
                  No matching users found.
                </div>
              ) : (
                <div className="divide-y divide-white/[0.06] rounded-2xl bg-[#07070A] border border-white/[0.06] px-3.5">
                  {founderUsers.slice(0, 8).map((u) => (
                    <div key={u.id} className="flex items-center justify-between gap-3 py-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <UserAvatar src={u.avatarUrl} name={u.displayName} size="sm" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-semibold text-white truncate">{u.displayName}</span>
                            {u.isVerified && <VerifiedBadge size="xs" />}
                          </div>
                          <div className="text-[11px] text-zinc-400 truncate">
                            @{u.username} · {u.chatxId}
                            {u.hasPaidSubscription ? ' · Paid Plan' : ''}
                          </div>
                        </div>
                      </div>

                      {u.hasFounderGrant ? (
                        <button
                          type="button"
                          disabled={founderBusyId === u.id}
                          onClick={() => handleRevokeFree(u.id)}
                          className="h-9 px-3 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/25 text-red-200 text-xs font-medium flex items-center gap-1.5 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Revoke
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={founderBusyId === u.id}
                          onClick={() => handleGrantFree(u.id)}
                          className="h-9 px-3 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/35 text-amber-100 text-xs font-semibold flex items-center gap-1.5 shrink-0"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          Grant Free
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Active Founder Grants */}
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-zinc-400">
                Users With Founder-Granted Free Access ({grants.length})
              </h3>
              {grants.length === 0 ? (
                <div className="rounded-2xl bg-[#07070A] border border-white/[0.06] p-4 text-xs text-zinc-500">
                  You have not granted complimentary verification to any user yet.
                </div>
              ) : (
                <div className="divide-y divide-white/[0.06] rounded-2xl bg-[#07070A] border border-white/[0.06] px-3.5">
                  {grants.map((g) => (
                    <div key={g.user.id} className="flex items-center justify-between gap-3 py-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <UserAvatar src={g.user.avatarUrl} name={g.user.displayName} size="sm" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-semibold text-white truncate">{g.user.displayName}</span>
                            <VerifiedBadge size="xs" />
                          </div>
                          <div className="text-[11px] text-zinc-400 truncate">
                            @{g.user.username} · Granted {formatDate(g.grantedAt)}
                            {g.note ? ` · ${g.note}` : ''}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={founderBusyId === g.user.id}
                        onClick={() => handleRevokeFree(g.user.id)}
                        className="h-9 px-3 rounded-xl bg-white/[0.06] hover:bg-red-500/20 text-zinc-200 hover:text-red-200 text-xs font-medium flex items-center gap-1 shrink-0"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Revoke
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* Subscription Plans & UPI Payment Flow */}
        {!user.isFounder && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-white">Choose Verification Plan</h2>
              <span className="text-xs text-zinc-400">
                Pay via UPI (<span className="font-mono text-violet-300">{upiConfig.upiId}</span>)
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {plans.map((plan) => {
                const selected = selectedPlan === plan.id;
                return (
                  <button
                    key={plan.id}
                    type="button"
                    onClick={() => setSelectedPlan(plan.id)}
                    className={`text-left rounded-3xl p-5 border-2 transition-all ${
                      selected
                        ? 'bg-[#131320] border-violet-500 shadow-[0_0_24px_-10px_rgba(124,58,237,0.5)]'
                        : 'bg-[#101016] border-white/[0.08] hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-white">{plan.name}</span>
                      {plan.savingsNote && (
                        <span className="text-[11px] font-semibold text-emerald-300">{plan.savingsNote}</span>
                      )}
                    </div>
                    <div className="mt-3 flex items-baseline gap-1.5">
                      <span className="text-3xl font-extrabold text-white tracking-tight">₹{plan.priceInr}</span>
                      <span className="text-xs text-zinc-400">
                        / {plan.id === 'yearly' ? 'year' : 'month'}
                      </span>
                    </div>
                    <div className="text-xs text-zinc-400 mt-2">
                      {plan.durationDays} days of verified status &amp; exclusive themes
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Payment Actions: Official UPI Payment + Optional Instant Razorpay Gateway */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                disabled={upiBusy || busyAction || loadingStatus}
                onClick={handleInitiateUpi}
                className={`h-12 rounded-2xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
                  !gatewayConfigured ? 'sm:col-span-2' : ''
                }`}
              >
                {upiBusy ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Generating UPI Order…
                  </>
                ) : (
                  <>
                    <QrCode className="w-4 h-4" />
                    {activePaid
                      ? `Extend via UPI · ₹${selectedPlan === 'yearly' ? 399 : 49}`
                      : `Pay via UPI · ₹${selectedPlan === 'yearly' ? 399 : 49}`}
                  </>
                )}
              </button>

              {gatewayConfigured && (
                <button
                  type="button"
                  disabled={busyAction || upiBusy || loadingStatus}
                  onClick={handleSubscribe}
                  className="h-12 rounded-2xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 disabled:opacity-50 text-sky-100 text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                >
                  {busyAction ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Verifying Checkout…
                    </>
                  ) : (
                    <>
                      <BadgeCheck className="w-4 h-4 text-sky-300" />
                      Instant Gateway · ₹{selectedPlan === 'yearly' ? 399 : 49}
                    </>
                  )}
                </button>
              )}
            </div>

            {/* Active UPI Payment Order Instructions, QR & Live Status */}
            {activeUpiPayment && (
              <div className="rounded-3xl bg-[#101016] border border-violet-500/35 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-white flex items-center gap-2">
                      <Smartphone className="w-4 h-4 text-violet-400" />
                      UPI Payment Order
                    </div>
                    <div className="text-[11px] text-zinc-400 mt-0.5">
                      Created {formatDate(activeUpiPayment.createdAt)} · {activeUpiPayment.plan} plan
                    </div>
                  </div>

                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-semibold border ${
                      activeUpiPayment.status === 'verified'
                        ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-200'
                        : activeUpiPayment.status === 'failed'
                        ? 'bg-red-500/15 border-red-500/35 text-red-200'
                        : 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                    }`}
                  >
                    {activeUpiPayment.status === 'verified' ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : activeUpiPayment.status === 'failed' ? (
                      <XCircle className="w-3.5 h-3.5" />
                    ) : (
                      <Clock className="w-3.5 h-3.5" />
                    )}
                    Status: {activeUpiPayment.statusLabel}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-[auto_1fr] gap-4 items-center">
                  {qrDataUrl && activeUpiPayment.status === 'pending' && (
                    <div className="bg-white p-2.5 rounded-2xl w-fit mx-auto sm:mx-0 shrink-0">
                      <img
                        src={qrDataUrl}
                        alt={`UPI QR for ${activeUpiPayment.orderReference}`}
                        className="w-36 h-36 block"
                      />
                    </div>
                  )}

                  <div className="space-y-2.5 text-xs min-w-0">
                    <div className="rounded-2xl bg-[#07070A] border border-white/[0.07] p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-zinc-400">Receiver</span>
                        <span className="font-semibold text-white">{activeUpiPayment.receiverName}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-zinc-400">UPI ID</span>
                        <div className="flex items-center gap-1.5 min-w-0">
                          <code className="font-mono text-violet-200 truncate">{activeUpiPayment.upiId}</code>
                          <button
                            type="button"
                            onClick={() => handleCopyText('upiId', activeUpiPayment.upiId)}
                            className="px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-zinc-200 flex items-center gap-1 shrink-0"
                          >
                            {copiedField === 'upiId' ? (
                              <Check className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            {copiedField === 'upiId' ? 'Copied' : 'Copy'}
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-zinc-400">Amount</span>
                        <span className="font-bold text-white">₹{activeUpiPayment.amountInr.toFixed(2)} INR</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-zinc-400">Order Reference</span>
                        <div className="flex items-center gap-1.5 min-w-0">
                          <code className="font-mono text-sky-300 truncate">{activeUpiPayment.orderReference}</code>
                          <button
                            type="button"
                            onClick={() => handleCopyText('ref', activeUpiPayment.orderReference)}
                            className="px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-zinc-200 flex items-center gap-1 shrink-0"
                          >
                            {copiedField === 'ref' ? (
                              <Check className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            {copiedField === 'ref' ? 'Copied' : 'Copy'}
                          </button>
                        </div>
                      </div>
                    </div>

                    {activeUpiPayment.status === 'pending' && (
                      <div className="space-y-2">
                        <ol className="list-decimal list-inside space-y-1 text-[11px] text-zinc-300 leading-relaxed">
                          <li>
                            Scan the QR code or tap <strong>Open UPI App</strong> to pay{' '}
                            <strong>₹{activeUpiPayment.amountInr}</strong> to{' '}
                            <code className="font-mono text-violet-200">{activeUpiPayment.upiId}</code>.
                          </li>
                          <li>
                            Include order reference{' '}
                            <code className="font-mono text-sky-300">{activeUpiPayment.orderReference}</code> in the UPI
                            payment note.
                          </li>
                          <li>
                            Verification badges are never granted automatically on link clicks — your badge activates
                            once the payment is independently verified.
                          </li>
                        </ol>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {activeUpiPayment.upiUri && (
                            <a
                              href={activeUpiPayment.upiUri}
                              className="h-9 px-3.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              Open UPI App
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={refreshStatus}
                            disabled={loadingStatus}
                            className="h-9 px-3.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] text-zinc-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${loadingStatus ? 'animate-spin' : ''}`} />
                            Check Status
                          </button>
                        </div>
                      </div>
                    )}

                    {activeUpiPayment.status === 'failed' && activeUpiPayment.reviewNote && (
                      <div className="rounded-xl bg-red-500/10 border border-red-500/25 p-2.5 text-[11px] text-red-200">
                        {activeUpiPayment.reviewNote}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Request Owner Review for Free Verification (only for unverified non-owner users) */}
            {!user.isVerified && (
              <div className="rounded-3xl bg-[#101016] border border-white/[0.08] p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-white">Request Free Verification Review</h3>
                  <span className="text-[11px] text-zinc-400">Reviewed by CHATX Owner</span>
                </div>

                {myRequest?.status === 'pending' ? (
                  <div className="rounded-2xl bg-violet-500/10 border border-violet-500/25 p-3.5 flex items-start gap-2.5 text-xs text-violet-100">
                    <Clock className="w-4 h-4 text-violet-300 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold">Request Pending Owner Review</div>
                      <p className="text-zinc-300 mt-0.5">
                        Submitted on {formatDate(myRequest.createdAt)}
                        {myRequest.reason ? ` · "${myRequest.reason}"` : ''}
                      </p>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleSubmitVerificationRequest} className="space-y-3">
                    {myRequest?.status === 'rejected' && (
                      <div className="rounded-2xl bg-red-500/10 border border-red-500/25 p-3 text-xs text-red-200">
                        Previous request was declined on {formatDate(myRequest.reviewedAt)}
                        {myRequest.reviewNote ? ` — "${myRequest.reviewNote}"` : '.'}
                      </div>
                    )}
                    <p className="text-xs text-zinc-400">
                      Only the CHATX Owner can approve complimentary verification. Share why your account should be
                      verified or subscribe above for instant verified status.
                    </p>
                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <input
                        type="text"
                        maxLength={300}
                        value={requestReason}
                        onChange={(e) => setRequestReason(e.target.value)}
                        placeholder="Optional note for the CHATX Owner (e.g., Creator / Community)"
                        className="flex-1 h-11 rounded-xl bg-[#07070A] border border-white/10 px-3.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                      />
                      <button
                        type="submit"
                        disabled={submittingRequest}
                        className="h-11 px-4 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shrink-0 transition-colors"
                      >
                        {submittingRequest ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                        Request Review
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </section>
        )}

        {/* Premium Benefits Breakdown */}
        <section className="space-y-3">
          <h2 className="text-base font-bold text-white">CHATX Premium Benefits</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-2xl bg-[#101016] border border-white/[0.07] p-4 flex items-start gap-3">
              <VerifiedBadge size="md" className="mt-0.5" />
              <div>
                <div className="text-sm font-semibold text-white">Blue Verified Badge</div>
                <p className="text-xs text-zinc-400 mt-1">
                  Displayed beside your username across Home, Chats, Friends, Search, and conversation headers.
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-[#101016] border border-white/[0.07] p-4 flex items-start gap-3">
              <Sparkles className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-semibold text-white">Premium Profile Styling</div>
                <p className="text-xs text-zinc-400 mt-1">
                  Elevated profile card sheen, subtle accent perimeter, and luminous avatar ring.
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-[#101016] border border-white/[0.07] p-4 flex items-start gap-3">
              <Palette className="w-4 h-4 text-violet-400 shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-semibold text-white">Exclusive Profile Themes</div>
                <p className="text-xs text-zinc-400 mt-1">
                  Unlock {PREMIUM_THEMES.filter((t) => t.premiumOnly).length} curated dark themes including Verified
                  Sapphire and Midnight Champagne.
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-[#101016] border border-white/[0.07] p-4 flex items-start gap-3">
              <Check className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-semibold text-white">Premium Username Appearance</div>
                <p className="text-xs text-zinc-400 mt-1">
                  Distinct luminous <span className="text-sky-300 font-medium">@username</span> typography in profiles
                  and discovery lists.
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-[#101016] border border-white/[0.07] p-4 flex items-start gap-3 sm:col-span-2">
              <Headphones className="w-4 h-4 text-violet-400 shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-semibold text-white">Future Priority Support</div>
                <p className="text-xs text-zinc-400 mt-1">
                  Verified subscribers receive priority handling for account assistance and feature feedback.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Recent Payments */}
        {recentPayments.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-base font-bold text-white">Payment History</h2>
            <div className="divide-y divide-white/[0.06] rounded-2xl bg-[#101016] border border-white/[0.07] px-4">
              {recentPayments.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-3 py-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-white capitalize">
                      CHATX Premium ({p.plan}) · ₹{p.amountInr}
                    </div>
                    <div className="text-zinc-400 font-mono mt-0.5 truncate">
                      Ref: {p.orderReference} · UPI: {p.upiId}
                    </div>
                    {p.reviewNote && <div className="text-[11px] text-zinc-500 mt-0.5">{p.reviewNote}</div>}
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`font-semibold ${
                        p.status === 'verified'
                          ? 'text-emerald-300'
                          : p.status === 'failed'
                          ? 'text-red-300'
                          : 'text-amber-300'
                      }`}
                    >
                      {p.statusLabel}
                    </div>
                    <div className="text-zinc-500 mt-0.5">{formatDate(p.verifiedAt || p.createdAt)}</div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Security & Fairness Transparency */}
        <section className="rounded-2xl bg-[#0B0B10] border border-white/[0.06] p-4 flex items-start gap-3 text-xs text-zinc-400 leading-relaxed">
          <ShieldCheck className="w-4 h-4 text-violet-400 shrink-0 mt-0.5" />
          <div>
            CHATX never collects or stores card or banking credentials, and never grants verification badges based on
            screenshots or unverified payment claims. Every UPI order ({upiConfig.upiId}) is verified through server-side
            gateway webhooks or independent CHATX Owner confirmation before activating your badge.
          </div>
        </section>
      </div>
    </div>
  );
}

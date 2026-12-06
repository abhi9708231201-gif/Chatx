import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  BadgeCheck,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Crown,
  Database,
  FileClock,
  Image as ImageIcon,
  IndianRupee,
  Loader2,
  Megaphone,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { api } from '../lib/api';
import type {
  AdminAuditLogItem,
  AdminOverviewStats,
  AdminPaymentOrderItem,
  AdminPaymentsSummary,
  AdminUserRecord,
  AdminVerificationRequestItem,
  AnnouncementCategory,
  AnnouncementItem,
  SelfUser,
} from '../types';
import { UserAvatar } from './SecureMedia';
import { FounderBadge, VerifiedBadge } from './VerificationBadge';

type DashboardTab = 'overview' | 'payments' | 'users' | 'verified' | 'updates' | 'audit';
type UserFilter = 'all' | 'verified' | 'unverified' | 'paid' | 'free' | 'suspended';
type PaymentFilter = 'all' | 'pending' | 'verified' | 'failed';

interface OwnerAdminDashboardProps {
  user: SelfUser;
  onBack: () => void;
}

function formatShortDate(iso?: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
}

function formatDateTime(iso?: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatActionLabel(action: string) {
  return action.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function OwnerAdminDashboard({ user, onBack }: OwnerAdminDashboardProps) {
  const isAuthorizedOwner = user.role === 'super_admin' && user.isFounder;

  const [tab, setTab] = useState<DashboardTab>('overview');
  const [stats, setStats] = useState<AdminOverviewStats | null>(null);
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [requests, setRequests] = useState<AdminVerificationRequestItem[]>([]);
  const [payments, setPayments] = useState<AdminPaymentOrderItem[]>([]);
  const [paymentsSummary, setPaymentsSummary] = useState<AdminPaymentsSummary | null>(null);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogItem[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annCategory, setAnnCategory] = useState<AnnouncementCategory>('update');

  const [searchQuery, setSearchQuery] = useState('');
  const [userFilter, setUserFilter] = useState<UserFilter>('all');
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>('all');
  const [paymentSearch, setPaymentSearch] = useState('');
  const [paymentNotes, setPaymentNotes] = useState<Record<string, string>>({});
  const [grantNote, setGrantNote] = useState('');
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});

  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadOverviewAndRequests = useCallback(async () => {
    if (!isAuthorizedOwner) return;
    try {
      const [ovRes, reqRes, logRes, annRes] = await Promise.all([
        api.getAdminOverview(),
        api.getAdminVerificationRequests('all'),
        api.getAdminAuditLogs(),
        api.getAnnouncements(),
      ]);
      setStats(ovRes.stats);
      setRequests(reqRes.requests);
      setAuditLogs(logRes.logs);
      setAnnouncements(annRes.announcements);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load Owner Admin overview.',
      });
    }
  }, [isAuthorizedOwner]);

  const loadPayments = useCallback(async () => {
    if (!isAuthorizedOwner) return;
    try {
      const res = await api.getAdminPayments(paymentFilter, paymentSearch.trim());
      setPayments(res.payments);
      setPaymentsSummary(res.summary);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load payment records.',
      });
    }
  }, [isAuthorizedOwner, paymentFilter, paymentSearch]);

  const loadUsers = useCallback(async () => {
    if (!isAuthorizedOwner) return;
    try {
      const effectiveFilter = tab === 'verified' ? 'verified' : userFilter;
      const res = await api.getAdminUsers(searchQuery.trim(), effectiveFilter);
      setUsers(res.users);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load users.',
      });
    }
  }, [isAuthorizedOwner, searchQuery, userFilter, tab]);

  const refreshAll = useCallback(async () => {
    if (!isAuthorizedOwner) return;
    setLoading(true);
    await Promise.all([loadOverviewAndRequests(), loadUsers(), loadPayments()]);
    setLoading(false);
  }, [isAuthorizedOwner, loadOverviewAndRequests, loadUsers, loadPayments]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    if (!isAuthorizedOwner) return;
    const t = setTimeout(() => {
      loadUsers();
    }, 180);
    return () => clearTimeout(t);
  }, [isAuthorizedOwner, searchQuery, userFilter, tab, loadUsers]);

  useEffect(() => {
    if (!isAuthorizedOwner) return;
    const t = setTimeout(() => {
      loadPayments();
    }, 180);
    return () => clearTimeout(t);
  }, [isAuthorizedOwner, paymentFilter, paymentSearch, loadPayments]);

  if (!isAuthorizedOwner) {
    return null;
  }

  const handleGrantVerification = async (target: AdminUserRecord) => {
    setBusyKey(`verify:${target.id}`);
    setFeedback(null);
    try {
      await api.adminGrantVerification(target.id, grantNote.trim() || undefined);
      setGrantNote('');
      setFeedback({ type: 'ok', text: `Granted free verification badge to @${target.username}.` });
      await refreshAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to grant verification.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRemoveVerification = async (target: AdminUserRecord) => {
    setBusyKey(`unverify:${target.id}`);
    setFeedback(null);
    try {
      await api.adminRemoveVerification(target.id);
      setFeedback({ type: 'ok', text: `Removed verification badge from @${target.username}.` });
      await refreshAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to remove verification.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleSuspend = async (target: AdminUserRecord) => {
    const nextStatus = target.accountStatus === 'suspended' ? 'active' : 'suspended';
    setBusyKey(`status:${target.id}`);
    setFeedback(null);
    try {
      await api.adminUpdateUserStatus(target.id, nextStatus);
      setFeedback({
        type: 'ok',
        text:
          nextStatus === 'suspended'
            ? `Suspended @${target.username} and revoked active sessions.`
            : `Reactivated @${target.username}.`,
      });
      await refreshAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to update account status.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleReviewRequest = async (reqItem: AdminVerificationRequestItem, decision: 'approve' | 'reject') => {
    setBusyKey(`req:${reqItem.id}`);
    setFeedback(null);
    try {
      const note = (reviewNotes[reqItem.id] || '').trim();
      await api.reviewVerificationRequest(reqItem.id, decision, note || undefined);
      setFeedback({
        type: 'ok',
        text:
          decision === 'approve'
            ? `Approved verification request and granted badge to @${reqItem.user.username}.`
            : `Declined verification request from @${reqItem.user.username}.`,
      });
      await refreshAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to review request.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleReviewPayment = async (order: AdminPaymentOrderItem, decision: 'approve' | 'reject') => {
    setBusyKey(`pay:${order.id}`);
    setFeedback(null);
    try {
      const note = (paymentNotes[order.id] || '').trim();
      await api.reviewAdminPayment(order.id, decision, note || undefined);
      setFeedback({
        type: 'ok',
        text:
          decision === 'approve'
            ? `Payment ${order.orderReference} verified and blue badge granted to @${order.user.username}.`
            : `Payment ${order.orderReference} marked as Failed.`,
      });
      await refreshAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to review payment.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleCheckGatewayPayment = async (order: AdminPaymentOrderItem) => {
    setBusyKey(`gw:${order.id}`);
    setFeedback(null);
    try {
      const res = await api.checkAdminPaymentGateway(order.id);
      setFeedback({
        type: res.payment.status === 'verified' ? 'ok' : 'err',
        text:
          res.payment.status === 'verified'
            ? `Gateway confirmed payment ${res.payment.orderReference} and activated verification.`
            : `Gateway status for ${res.payment.orderReference}: ${res.payment.statusLabel} (${res.gatewayPaymentsFound} attempt(s) found).`,
      });
      await refreshAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to check gateway status.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handlePublishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyKey('ann:publish');
    setFeedback(null);
    try {
      await api.createAdminAnnouncement({
        title: annTitle.trim(),
        body: annBody.trim(),
        category: annCategory,
      });
      setAnnTitle('');
      setAnnBody('');
      setFeedback({ type: 'ok', text: 'Official CHATX update published for all users.' });
      await refreshAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to publish update.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteAnnouncement = async (id: string) => {
    setBusyKey(`ann:${id}`);
    setFeedback(null);
    try {
      await api.deleteAdminAnnouncement(id);
      setFeedback({ type: 'ok', text: 'Official update removed.' });
      await refreshAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to delete update.' });
    } finally {
      setBusyKey(null);
    }
  };

  const pendingRequests = requests.filter((r) => r.status === 'pending');

  return (
    <div className="flex flex-col h-full">
      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 px-4 sm:px-5 h-14 bg-[#07070A]/90 backdrop-blur-md border-b border-white/[0.06] shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="min-w-[44px] min-h-[44px] -ml-2 rounded-xl flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/[0.06] transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2 min-w-0">
            <Crown className="w-4 h-4 text-amber-300 shrink-0" />
            <h1 className="text-base sm:text-lg font-bold tracking-tight text-white truncate">
              Owner Admin Dashboard
            </h1>
            <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/30 text-[10px] font-mono font-semibold text-amber-200">
              super_admin
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={refreshAll}
          disabled={loading}
          className="h-9 px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-zinc-200 flex items-center gap-1.5 shrink-0 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-violet-400 ${loading ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      </header>

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-6 pb-24 lg:pb-10 max-w-4xl">
        {/* Protected Role Banner */}
        <section className="rounded-3xl bg-gradient-to-br from-[#161124] via-[#101016] to-[#131018] border border-amber-400/25 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <UserAvatar src={user.avatarUrl} name={user.displayName} size="md" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-sm sm:text-base font-bold text-white truncate">{user.displayName}</span>
                <VerifiedBadge size="sm" />
                <FounderBadge />
              </div>
              <div className="text-xs text-zinc-400 truncate mt-0.5">
                @{user.username} · {user.email} · Role: <span className="font-mono text-amber-200">super_admin</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-emerald-200 bg-emerald-500/10 border border-emerald-500/25 rounded-xl px-3 py-2 shrink-0 self-start sm:self-center">
            <ShieldCheck className="w-4 h-4 text-emerald-300 shrink-0" />
            <span>Server RBAC &amp; Audit Protected</span>
          </div>
        </section>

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

        {/* Section Navigation */}
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 p-1.5 rounded-2xl bg-[#101016] border border-white/[0.07]">
          {[
            { id: 'overview' as const, label: 'Overview', badge: pendingRequests.length || undefined },
            { id: 'payments' as const, label: 'Payments', badge: stats?.pendingPayments || undefined },
            { id: 'users' as const, label: 'Users', badge: stats?.totalUsers },
            { id: 'verified' as const, label: 'Verified', badge: stats?.verifiedUsers },
            { id: 'updates' as const, label: 'Updates', badge: announcements.length || undefined },
            { id: 'audit' as const, label: 'Audit Log', badge: undefined },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`h-10 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                tab === item.id
                  ? 'bg-violet-600 text-white'
                  : 'text-zinc-400 hover:text-white hover:bg-white/[0.05]'
              }`}
            >
              <span>{item.label}</span>
              {typeof item.badge === 'number' && item.badge > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] tabular-nums ${
                    tab === item.id ? 'bg-white/20 text-white' : 'bg-white/[0.07] text-zinc-300'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* OVERVIEW & REQUESTS TAB */}
        {tab === 'overview' && (
          <div className="space-y-6">
            {/* Primary Stats Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-2xl bg-[#101016] border border-white/[0.08] p-4">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>Registered Users</span>
                  <Users className="w-4 h-4 text-violet-400" />
                </div>
                <div className="text-2xl font-extrabold text-white mt-2 tabular-nums">
                  {stats?.totalUsers ?? '—'}
                </div>
                <div className="text-[11px] text-zinc-500 mt-1">
                  {stats?.suspendedUsers ? `${stats.suspendedUsers} suspended` : 'All active'}
                </div>
              </div>

              <div className="rounded-2xl bg-[#101016] border border-white/[0.08] p-4">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>Verified Users</span>
                  <BadgeCheck className="w-4 h-4 text-sky-400" />
                </div>
                <div className="text-2xl font-extrabold text-white mt-2 tabular-nums">
                  {stats?.verifiedUsers ?? '—'}
                </div>
                <div className="text-[11px] text-zinc-400 mt-1">
                  {stats ? `${stats.freeVerifiedUsers} free · ${stats.paidVerifiedUsers} paid` : '—'}
                </div>
              </div>

              <div className="rounded-2xl bg-[#101016] border border-white/[0.08] p-4">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>Pending Requests</span>
                  <Clock className="w-4 h-4 text-amber-300" />
                </div>
                <div className="text-2xl font-extrabold text-white mt-2 tabular-nums">
                  {stats?.pendingRequests ?? '—'}
                </div>
                <div className="text-[11px] text-zinc-500 mt-1">Awaiting Owner review</div>
              </div>

              <div className="rounded-2xl bg-[#101016] border border-white/[0.08] p-4">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>Active Sessions</span>
                  <Activity className="w-4 h-4 text-emerald-400" />
                </div>
                <div className="text-2xl font-extrabold text-white mt-2 tabular-nums">
                  {stats?.activeSessions ?? '—'}
                </div>
                <div className="text-[11px] text-zinc-500 mt-1">Authenticated devices</div>
              </div>
            </div>

            {/* App Statistics */}
            <section className="rounded-3xl bg-[#101016] border border-white/[0.08] p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-violet-400" />
                <h2 className="text-sm font-bold text-white">App Statistics</h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-2xl bg-[#07070A] border border-white/[0.06] p-3.5 flex items-center justify-between">
                  <div>
                    <div className="text-[11px] text-zinc-500">Conversations</div>
                    <div className="text-lg font-bold text-white tabular-nums mt-0.5">
                      {stats?.totalConversations ?? 0}
                    </div>
                  </div>
                  <Users className="w-4 h-4 text-zinc-500" />
                </div>

                <div className="rounded-2xl bg-[#07070A] border border-white/[0.06] p-3.5 flex items-center justify-between">
                  <div>
                    <div className="text-[11px] text-zinc-500">Total Messages</div>
                    <div className="text-lg font-bold text-white tabular-nums mt-0.5">
                      {stats?.totalMessages ?? 0}
                    </div>
                  </div>
                  <MessageSquare className="w-4 h-4 text-zinc-500" />
                </div>

                <div className="rounded-2xl bg-[#07070A] border border-white/[0.06] p-3.5 flex items-center justify-between">
                  <div>
                    <div className="text-[11px] text-zinc-500">Stored Media Files</div>
                    <div className="text-lg font-bold text-white tabular-nums mt-0.5">
                      {stats?.totalMediaFiles ?? 0}
                    </div>
                  </div>
                  <ImageIcon className="w-4 h-4 text-zinc-500" />
                </div>
              </div>
            </section>

            {/* Verification Requests Queue */}
            <section className="rounded-3xl bg-[#101016] border border-white/[0.08] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BadgeCheck className="w-4 h-4 text-sky-400" />
                  <h2 className="text-sm font-bold text-white">
                    Verification Requests ({pendingRequests.length} pending)
                  </h2>
                </div>
                <span className="text-[11px] text-zinc-400">Owner approval only</span>
              </div>

              {requests.length === 0 ? (
                <div className="rounded-2xl bg-[#07070A] border border-white/[0.06] p-5 text-xs text-zinc-500 text-center">
                  No verification requests submitted yet.
                </div>
              ) : (
                <div className="space-y-3">
                  {requests.map((reqItem) => {
                    const isPending = reqItem.status === 'pending';
                    const isBusy = busyKey === `req:${reqItem.id}`;
                    return (
                      <div
                        key={reqItem.id}
                        className="rounded-2xl bg-[#07070A] border border-white/[0.07] p-4 space-y-3"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <UserAvatar src={reqItem.user.avatarUrl} name={reqItem.user.displayName} size="sm" />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs font-semibold text-white truncate">
                                  {reqItem.user.displayName}
                                </span>
                                {reqItem.user.isVerified && <VerifiedBadge size="xs" />}
                              </div>
                              <div className="text-[11px] text-zinc-400 truncate">
                                @{reqItem.user.username} · {reqItem.user.email} · {formatShortDate(reqItem.createdAt)}
                              </div>
                            </div>
                          </div>

                          <span
                            className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg self-start sm:self-center capitalize ${
                              reqItem.status === 'pending'
                                ? 'bg-amber-500/15 text-amber-200 border border-amber-400/25'
                                : reqItem.status === 'approved'
                                ? 'bg-emerald-500/15 text-emerald-200 border border-emerald-400/25'
                                : 'bg-red-500/15 text-red-200 border border-red-400/25'
                            }`}
                          >
                            {reqItem.status}
                          </span>
                        </div>

                        {reqItem.reason && (
                          <div className="text-xs text-zinc-300 bg-[#101016] rounded-xl px-3 py-2 border border-white/[0.05]">
                            &ldquo;{reqItem.reason}&rdquo;
                          </div>
                        )}

                        {isPending ? (
                          <div className="flex flex-col sm:flex-row gap-2 pt-1">
                            <input
                              type="text"
                              maxLength={200}
                              value={reviewNotes[reqItem.id] || ''}
                              onChange={(e) =>
                                setReviewNotes((prev) => ({ ...prev, [reqItem.id]: e.target.value }))
                              }
                              placeholder="Optional review note"
                              className="flex-1 h-9 rounded-xl bg-[#101016] border border-white/10 px-3 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                            />
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleReviewRequest(reqItem, 'approve')}
                                className="h-9 px-3 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5"
                              >
                                {isBusy ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Check className="w-3.5 h-3.5" />
                                )}
                                Approve Free
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleReviewRequest(reqItem, 'reject')}
                                className="h-9 px-3 rounded-xl bg-white/[0.06] hover:bg-red-500/20 disabled:opacity-50 text-zinc-200 hover:text-red-200 text-xs font-medium flex items-center gap-1.5"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                Reject
                              </button>
                            </div>
                          </div>
                        ) : (
                          reqItem.reviewNote && (
                            <div className="text-[11px] text-zinc-400">
                              Owner note: {reqItem.reviewNote} · {formatDateTime(reqItem.reviewedAt)}
                            </div>
                          )
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* USER MANAGEMENT & VERIFIED USERS TABS */}
        {(tab === 'users' || tab === 'verified') && (
          <section className="rounded-3xl bg-[#101016] border border-white/[0.08] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-white">
                  {tab === 'verified' ? 'Verified Accounts' : 'User & Verification Management'}
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  {tab === 'verified'
                    ? 'Inspect paid subscribers, Owner free grants, and the protected Owner account.'
                    : 'Search registered users, grant or remove verification badges, and manage account access.'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="relative">
                <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by @username, name, email, or CX-ID"
                  className="w-full h-11 rounded-xl bg-[#07070A] border border-white/10 pl-10 pr-3.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                />
              </div>
              <input
                type="text"
                maxLength={120}
                value={grantNote}
                onChange={(e) => setGrantNote(e.target.value)}
                placeholder="Optional note when granting free badge"
                className="w-full h-11 rounded-xl bg-[#07070A] border border-white/10 px-3.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
              />
            </div>

            {tab === 'users' && (
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'verified', label: 'Verified' },
                    { id: 'unverified', label: 'Unverified' },
                    { id: 'free', label: 'Free Access' },
                    { id: 'paid', label: 'Paid Plans' },
                    { id: 'suspended', label: 'Suspended' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setUserFilter(f.id)}
                    className={`h-8 px-3 rounded-lg text-xs font-medium transition-colors ${
                      userFilter === f.id
                        ? 'bg-violet-600/25 border border-violet-500/50 text-violet-100'
                        : 'bg-[#07070A] border border-white/[0.07] text-zinc-400 hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            )}

            {users.length === 0 ? (
              <div className="rounded-2xl bg-[#07070A] border border-white/[0.06] p-6 text-xs text-zinc-500 text-center">
                No matching accounts found.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06] rounded-2xl bg-[#07070A] border border-white/[0.07] px-4">
                {users.map((u) => {
                  const isOwner = u.role === 'super_admin';
                  const isSuspended = u.accountStatus === 'suspended';
                  const busyVerify = busyKey === `verify:${u.id}`;
                  const busyUnverify = busyKey === `unverify:${u.id}`;
                  const busyStatus = busyKey === `status:${u.id}`;

                  return (
                    <div
                      key={u.id}
                      className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <UserAvatar src={u.avatarUrl} name={u.displayName} size="sm" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-semibold text-white truncate">{u.displayName}</span>
                            {u.isVerified && <VerifiedBadge size="xs" />}
                            {u.isFounder && <FounderBadge compact />}
                            {isSuspended && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-red-500/20 text-red-200 border border-red-500/30">
                                Suspended
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-zinc-400 truncate mt-0.5">
                            @{u.username} · {u.email} · <span className="font-mono">{u.chatxId}</span>
                          </div>
                          <div className="text-[11px] text-zinc-500 mt-0.5">
                            Access:{' '}
                            <span className="text-zinc-300">
                              {u.accessSource === 'founder'
                                ? 'Owner (Permanent Free)'
                                : u.accessSource === 'founder_grant'
                                ? 'Free (Owner Grant)'
                                : u.accessSource === 'paid'
                                ? `Paid (${u.subscription?.plan ?? 'active'})`
                                : 'Standard'}
                            </span>{' '}
                            · Joined {formatShortDate(u.createdAt)}
                          </div>
                        </div>
                      </div>

                      {isOwner ? (
                        <div className="flex items-center gap-1.5 text-[11px] text-amber-200 bg-amber-500/10 border border-amber-400/25 px-3 py-1.5 rounded-xl shrink-0 self-start sm:self-center">
                          <ShieldAlert className="w-3.5 h-3.5 text-amber-300" />
                          Protected Owner
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {!u.hasFounderGrant && (
                            <button
                              type="button"
                              disabled={busyVerify}
                              onClick={() => handleGrantVerification(u)}
                              className="h-9 px-3 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/30 text-sky-100 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                            >
                              {busyVerify ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <UserCheck className="w-3.5 h-3.5" />
                              )}
                              Grant Free
                            </button>
                          )}

                          {u.isVerified && (
                            <button
                              type="button"
                              disabled={busyUnverify}
                              onClick={() => handleRemoveVerification(u)}
                              className="h-9 px-3 rounded-xl bg-white/[0.06] hover:bg-red-500/20 text-zinc-200 hover:text-red-200 text-xs font-medium flex items-center gap-1.5 transition-colors"
                            >
                              {busyUnverify ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <XCircle className="w-3.5 h-3.5" />
                              )}
                              Remove Badge
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={busyStatus}
                            onClick={() => handleToggleSuspend(u)}
                            className={`h-9 px-3 rounded-xl text-xs font-medium flex items-center gap-1.5 transition-colors ${
                              isSuspended
                                ? 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-500/30'
                                : 'bg-red-500/10 hover:bg-red-500/20 text-red-200 border border-red-500/25'
                            }`}
                          >
                            {busyStatus ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : isSuspended ? (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            ) : (
                              <Ban className="w-3.5 h-3.5" />
                            )}
                            {isSuspended ? 'Reactivate' : 'Suspend'}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* PAYMENTS TAB (UPI Payment Verification Requests & History) */}
        {tab === 'payments' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-2xl bg-[#101016] border border-white/[0.08] p-4">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>Pending Orders</span>
                  <Clock className="w-4 h-4 text-amber-300" />
                </div>
                <div className="text-2xl font-extrabold text-white mt-2 tabular-nums">
                  {paymentsSummary?.pendingCount ?? 0}
                </div>
              </div>

              <div className="rounded-2xl bg-[#101016] border border-white/[0.08] p-4">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>Successful</span>
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                </div>
                <div className="text-2xl font-extrabold text-white mt-2 tabular-nums">
                  {paymentsSummary?.successfulCount ?? 0}
                </div>
              </div>

              <div className="rounded-2xl bg-[#101016] border border-white/[0.08] p-4">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>Failed</span>
                  <XCircle className="w-4 h-4 text-red-400" />
                </div>
                <div className="text-2xl font-extrabold text-white mt-2 tabular-nums">
                  {paymentsSummary?.failedCount ?? 0}
                </div>
              </div>

              <div className="rounded-2xl bg-[#101016] border border-white/[0.08] p-4">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>Verified Revenue</span>
                  <IndianRupee className="w-4 h-4 text-violet-400" />
                </div>
                <div className="text-2xl font-extrabold text-white mt-2 tabular-nums">
                  ₹{paymentsSummary?.totalRevenueInr ?? 0}
                </div>
              </div>
            </div>

            <section className="rounded-3xl bg-[#101016] border border-white/[0.08] p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-white">UPI Verification Payment Requests &amp; History</h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Verify incoming UPI settlements (abhishek1262@fam) independently before approving a badge.
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={paymentSearch}
                    onChange={(e) => setPaymentSearch(e.target.value)}
                    placeholder="Search by order reference (CXV-...), @username, or email"
                    className="w-full h-10 rounded-xl bg-[#07070A] border border-white/10 pl-10 pr-3.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'pending', label: 'Pending' },
                      { id: 'verified', label: 'Successful' },
                      { id: 'failed', label: 'Failed' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setPaymentFilter(f.id)}
                      className={`h-10 px-3 rounded-xl text-xs font-medium transition-colors ${
                        paymentFilter === f.id
                          ? 'bg-violet-600/25 border border-violet-500/50 text-violet-100'
                          : 'bg-[#07070A] border border-white/[0.07] text-zinc-400 hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {payments.length === 0 ? (
                <div className="rounded-2xl bg-[#07070A] border border-white/[0.06] p-6 text-xs text-zinc-500 text-center">
                  No matching payment records found.
                </div>
              ) : (
                <div className="space-y-3">
                  {payments.map((p) => {
                    const isPending = p.status === 'pending';
                    const busyPay = busyKey === `pay:${p.id}`;
                    const busyGw = busyKey === `gw:${p.id}`;
                    return (
                      <div key={p.id} className="rounded-2xl bg-[#07070A] border border-white/[0.07] p-4 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <UserAvatar src={p.user.avatarUrl} name={p.user.displayName} size="sm" />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs font-semibold text-white truncate">{p.user.displayName}</span>
                                {p.user.isVerified && <VerifiedBadge size="xs" />}
                                <span className="text-[11px] font-bold text-violet-200">
                                  · ₹{p.amountInr} ({p.plan})
                                </span>
                              </div>
                              <div className="text-[11px] text-zinc-400 truncate mt-0.5">
                                @{p.user.username} · {p.user.email} · {formatDateTime(p.createdAt)}
                              </div>
                              <div className="text-[11px] font-mono text-zinc-400 truncate mt-0.5">
                                Ref: <span className="text-sky-300">{p.orderReference}</span> · UPI: {p.upiId} (
                                {p.gatewayProvider === 'razorpay' ? 'Razorpay UPI' : 'Direct UPI'})
                              </div>
                            </div>
                          </div>

                          <span
                            className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg self-start sm:self-center ${
                              p.status === 'verified'
                                ? 'bg-emerald-500/15 text-emerald-200 border border-emerald-400/25'
                                : p.status === 'failed'
                                ? 'bg-red-500/15 text-red-200 border border-red-400/25'
                                : 'bg-amber-500/15 text-amber-200 border border-amber-400/25'
                            }`}
                          >
                            {p.statusLabel}
                          </span>
                        </div>

                        {isPending ? (
                          <div className="flex flex-col sm:flex-row gap-2 pt-1">
                            <input
                              type="text"
                              maxLength={200}
                              value={paymentNotes[p.id] || ''}
                              onChange={(e) =>
                                setPaymentNotes((prev) => ({ ...prev, [p.id]: e.target.value }))
                              }
                              placeholder="Optional confirmation note (e.g., Settled in bank / FamPay)"
                              className="flex-1 h-9 rounded-xl bg-[#101016] border border-white/10 px-3 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                            />
                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {p.gatewayProvider === 'razorpay' && (
                                <button
                                  type="button"
                                  disabled={busyGw || busyPay}
                                  onClick={() => handleCheckGatewayPayment(p)}
                                  className="h-9 px-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-sky-100 text-xs font-medium flex items-center gap-1.5"
                                >
                                  {busyGw ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <RefreshCw className="w-3.5 h-3.5" />
                                  )}
                                  Check Gateway
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={busyPay || busyGw}
                                onClick={() => handleReviewPayment(p, 'approve')}
                                className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5"
                              >
                                {busyPay ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Check className="w-3.5 h-3.5" />
                                )}
                                Approve &amp; Verify
                              </button>
                              <button
                                type="button"
                                disabled={busyPay || busyGw}
                                onClick={() => handleReviewPayment(p, 'reject')}
                                className="h-9 px-3 rounded-xl bg-white/[0.06] hover:bg-red-500/20 disabled:opacity-50 text-zinc-200 hover:text-red-200 text-xs font-medium flex items-center gap-1.5"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                Mark Failed
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="text-[11px] text-zinc-400 flex flex-wrap items-center justify-between gap-2">
                            <span>{p.reviewNote || 'Processed'}</span>
                            {p.gatewayPaymentId && <span className="font-mono">Tx: {p.gatewayPaymentId}</span>}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* OFFICIAL UPDATES / ANNOUNCEMENTS TAB */}
        {tab === 'updates' && (
          <div className="space-y-5">
            <section className="rounded-3xl bg-[#101016] border border-white/[0.08] p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Megaphone className="w-4 h-4 text-violet-400" />
                <h2 className="text-sm font-bold text-white">Publish Official CHATX Update</h2>
              </div>

              <form onSubmit={handlePublishAnnouncement} className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-zinc-300 mb-1.5">Title</label>
                    <input
                      type="text"
                      required
                      minLength={3}
                      maxLength={100}
                      value={annTitle}
                      onChange={(e) => setAnnTitle(e.target.value)}
                      placeholder="New CHATX Experience & Features"
                      className="w-full h-10 rounded-xl bg-[#07070A] border border-white/10 px-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-1.5">Category</label>
                    <select
                      value={annCategory}
                      onChange={(e) => setAnnCategory(e.target.value as AnnouncementCategory)}
                      className="w-full h-10 rounded-xl bg-[#07070A] border border-white/10 px-3 text-sm text-white focus:outline-none focus:border-violet-500"
                    >
                      <option value="update">Update</option>
                      <option value="feature">Feature</option>
                      <option value="security">Security</option>
                      <option value="maintenance">Maintenance</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">Message</label>
                  <textarea
                    rows={4}
                    required
                    minLength={5}
                    maxLength={2000}
                    value={annBody}
                    onChange={(e) => setAnnBody(e.target.value)}
                    placeholder="Share official release notes, security notices, or platform updates with all CHATX users…"
                    className="w-full rounded-xl bg-[#07070A] border border-white/10 p-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500 resize-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={busyKey === 'ann:publish'}
                  className="h-10 px-4 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  {busyKey === 'ann:publish' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  Publish for All Users
                </button>
              </form>
            </section>

            <section className="rounded-3xl bg-[#101016] border border-white/[0.08] p-5 space-y-3">
              <h2 className="text-sm font-bold text-white">Published Official Updates ({announcements.length})</h2>
              {announcements.length === 0 ? (
                <div className="rounded-2xl bg-[#07070A] border border-white/[0.06] p-6 text-xs text-zinc-500 text-center">
                  No official announcements published yet.
                </div>
              ) : (
                <div className="divide-y divide-white/[0.06] rounded-2xl bg-[#07070A] border border-white/[0.07] px-4">
                  {announcements.map((ann) => (
                    <div key={ann.id} className="py-3.5 flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="text-sm font-semibold text-white">{ann.title}</div>
                        <p className="text-xs text-zinc-400 leading-relaxed whitespace-pre-wrap">{ann.body}</p>
                        <div className="text-[11px] text-zinc-500 tabular-nums">
                          {ann.category} · {formatDateTime(ann.createdAt)}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busyKey === `ann:${ann.id}`}
                        onClick={() => handleDeleteAnnouncement(ann.id)}
                        aria-label="Delete announcement"
                        className="min-w-[36px] min-h-[36px] rounded-xl bg-white/[0.05] hover:bg-red-500/20 text-zinc-400 hover:text-red-200 flex items-center justify-center shrink-0 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* AUDIT LOG TAB */}
        {tab === 'audit' && (
          <section className="rounded-3xl bg-[#101016] border border-white/[0.08] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileClock className="w-4 h-4 text-violet-400" />
                <h2 className="text-sm font-bold text-white">Administrative Audit Log</h2>
              </div>
              <span className="text-[11px] text-zinc-400">Immutable server log</span>
            </div>

            {auditLogs.length === 0 ? (
              <div className="rounded-2xl bg-[#07070A] border border-white/[0.06] p-6 text-xs text-zinc-500 text-center">
                No administrative actions recorded yet.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06] rounded-2xl bg-[#07070A] border border-white/[0.07] px-4">
                {auditLogs.map((log) => (
                  <div key={log.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-violet-200">
                          {formatActionLabel(log.action)}
                        </span>
                        {log.targetUsername && (
                          <span className="text-[11px] font-mono text-zinc-400">@{log.targetUsername}</span>
                        )}
                      </div>
                      <p className="text-xs text-zinc-300">{log.details}</p>
                    </div>
                    <div className="text-[11px] text-zinc-500 shrink-0 sm:text-right">
                      <div>{formatDateTime(log.createdAt)}</div>
                      {log.ipAddress && <div className="font-mono text-[10px]">{log.ipAddress}</div>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

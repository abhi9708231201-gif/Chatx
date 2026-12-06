import { useCallback, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, ArrowRight, CheckCircle2, Compass, Send, Sparkles, Users } from 'lucide-react';
import { api } from '../lib/api';
import type { ChallengeItem, MainTab, PublicUser } from '../types';
import { UserAvatar } from './SecureMedia';
import { VerifiedBadge } from './VerificationBadge';

interface ChallengeZoneScreenProps {
  friends: PublicUser[];
  onBack: () => void;
  onNavigateTab: (tab: MainTab) => void;
  onSendPromptToFriend: (peerId: string, promptText: string) => Promise<void>;
}

export function ChallengeZoneScreen({
  friends,
  onBack,
  onNavigateTab,
  onSendPromptToFriend,
}: ChallengeZoneScreenProps) {
  const [challenges, setChallenges] = useState<ChallengeItem[]>([]);
  const [completedCount, setCompletedCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [promptTarget, setPromptTarget] = useState<ChallengeItem | null>(null);
  const [sendingPeerId, setSendingPeerId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadChallenges = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await api.getChallenges();
      setChallenges(res.challenges);
      setCompletedCount(res.completedCount);
      setTotalCount(res.totalCount);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load Challenge Zone right now.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadChallenges();
  }, [loadChallenges]);

  const handleAction = (challenge: ChallengeItem) => {
    if (challenge.promptText) {
      setPromptTarget(challenge);
      return;
    }
    onNavigateTab(challenge.actionTab);
  };

  const handleSendSpark = async (peerId: string) => {
    if (!promptTarget?.promptText) return;
    setSendingPeerId(peerId);
    setErrorMsg(null);
    try {
      await api.completeChallenge(promptTarget.key);
      await onSendPromptToFriend(peerId, promptTarget.promptText);
      setPromptTarget(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send prompt to friend.');
    } finally {
      setSendingPeerId(null);
    }
  };

  const progressPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  return (
    <div className="flex flex-col h-full bg-[#09090D]">
      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 px-4 sm:px-5 h-14 bg-[#09090D]/90 backdrop-blur-md border-b border-white/[0.06] shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to home"
            className="min-w-[44px] min-h-[44px] -ml-2 rounded-xl flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/[0.06] active:scale-[0.96] transition-all"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="text-lg font-bold tracking-tight text-white truncate">Challenge Zone</h1>
        </div>
        {!loading && totalCount > 0 && (
          <span className="text-xs font-medium text-[#B89EFF] tabular-nums shrink-0">
            {completedCount} of {totalCount} done
          </span>
        )}
      </header>

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-5 pb-24 lg:pb-8 max-w-2xl">
        {/* Hero Overview Card */}
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="rounded-3xl bg-[#17151F] border border-[#9670FF]/25 p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-medium text-[#9670FF]">
                <Compass className="w-4 h-4" />
                <span>CHATX Experience</span>
              </div>
              <h2 className="text-xl font-bold tracking-tight text-white">Conversation &amp; Privacy Milestones</h2>
              <p className="text-sm text-[#A09CB0] leading-relaxed">
                Unlock more out of your private circle by exploring CHATX features and sparking real conversations with
                friends.
              </p>
            </div>
          </div>

          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between text-xs text-[#A09CB0] tabular-nums">
              <span>Your progress</span>
              <span className="text-white font-semibold">{progressPct}%</span>
            </div>
            <div className="h-2 rounded-full bg-white/[0.07] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#9670FF] transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        </motion.section>

        {errorMsg && (
          <div className="rounded-2xl bg-red-500/10 border border-red-500/25 px-4 py-3 text-xs text-red-200">
            {errorMsg}
          </div>
        )}

        {/* Challenge Cards */}
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="rounded-2xl bg-[#17151F] border border-white/[0.06] p-4 animate-pulse space-y-2.5"
              >
                <div className="h-4 w-44 rounded bg-white/10" />
                <div className="h-3 w-full rounded bg-white/[0.06]" />
                <div className="h-3 w-2/3 rounded bg-white/[0.06]" />
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-3">
            {challenges.map((c, idx) => (
              <motion.div
                key={c.key}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18, delay: idx * 0.03 }}
                className={`rounded-2xl bg-[#17151F] border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
                  c.completed ? 'border-emerald-500/25' : 'border-white/[0.07]'
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    {c.completed ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <Sparkles className="w-4 h-4 text-[#9670FF] shrink-0" />
                    )}
                    <h3 className="text-sm font-semibold text-white">{c.title}</h3>
                  </div>
                  <p className="text-xs text-[#A09CB0] leading-relaxed pl-6">{c.description}</p>
                </div>

                {c.completed ? (
                  <span className="self-start sm:self-center text-xs font-medium text-emerald-300 shrink-0 pl-6 sm:pl-0">
                    Completed
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleAction(c)}
                    className="self-start sm:self-center min-h-[40px] px-4 rounded-xl bg-[#9670FF] hover:bg-[#8459FC] active:scale-[0.98] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-all whitespace-nowrap ml-6 sm:ml-0"
                  >
                    {c.actionLabel}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </motion.div>
            ))}
          </div>
        )}
      </div>

      {/* Friend Picker Modal for Conversation Prompt Challenge */}
      {promptTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[#17151F] border border-white/[0.09] p-5 sm:p-6 space-y-4 max-h-[82vh] flex flex-col">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-base font-bold text-white">Send Conversation Spark</h3>
              <button
                type="button"
                onClick={() => setPromptTarget(null)}
                className="min-h-[36px] px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-xs font-medium text-zinc-200"
              >
                Close
              </button>
            </div>

            <div className="rounded-2xl bg-[#09090D] border border-white/[0.07] p-3.5 text-xs text-zinc-200 leading-relaxed">
              “{promptTarget.promptText}”
            </div>

            {friends.length === 0 ? (
              <div className="py-6 text-center space-y-3">
                <Users className="w-6 h-6 text-[#9670FF] mx-auto" />
                <p className="text-xs text-[#A09CB0]">Add an approved friend first to send a conversation spark.</p>
                <button
                  type="button"
                  onClick={() => {
                    setPromptTarget(null);
                    onNavigateTab('friends');
                  }}
                  className="min-h-[40px] px-4 rounded-xl bg-[#9670FF] text-white text-xs font-semibold"
                >
                  Add Friends
                </button>
              </div>
            ) : (
              <div className="overflow-y-auto divide-y divide-white/[0.06] -mx-1 px-1">
                {friends.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    disabled={Boolean(sendingPeerId)}
                    onClick={() => handleSendSpark(f.id)}
                    className="w-full flex items-center justify-between gap-3 py-3 px-2 rounded-xl hover:bg-white/[0.05] text-left transition-colors min-h-[56px]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <UserAvatar src={f.avatarUrl} name={f.displayName} size="sm" isOnline={f.isOnline} showPresence />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white truncate flex items-center gap-1.5">
                          <span className="truncate">{f.displayName}</span>
                          {f.isVerified && <VerifiedBadge size="xs" />}
                        </div>
                        <div className="text-xs text-[#A09CB0] truncate">@{f.username}</div>
                      </div>
                    </div>
                    <span className="min-h-[34px] px-3 rounded-xl bg-[#9670FF]/20 text-[#B89EFF] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0">
                      <Send className="w-3.5 h-3.5" />
                      {sendingPeerId === f.id ? 'Sending…' : 'Send'}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

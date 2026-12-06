import { ArrowLeft, Eye, Lock, ShieldCheck, Sparkles } from 'lucide-react';
import { CHATX_EMBLEM } from '../types';
import { FounderBadge } from './VerificationBadge';

interface AboutScreenProps {
  onBack: () => void;
}

export function AboutScreen({ onBack }: AboutScreenProps) {
  return (
    <div className="flex flex-col h-full">
      <header className="sticky top-0 z-20 flex items-center gap-3 px-4 sm:px-5 h-14 bg-[#07070A]/90 backdrop-blur-md border-b border-white/[0.06] shrink-0">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to settings"
          className="min-w-[44px] min-h-[44px] -ml-2 rounded-xl flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/[0.06] transition-colors"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-lg font-bold tracking-tight text-white">About CHATX</h1>
      </header>

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6 space-y-8 pb-24 lg:pb-10 max-w-2xl">
        {/* Brand Identity */}
        <section className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-2xl overflow-hidden border border-violet-500/30 bg-[#101016] shrink-0">
            <img
              src={CHATX_EMBLEM}
              alt="CHATX emblem"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="min-w-0">
            <h2 className="text-2xl font-bold tracking-tight text-white">CHATX</h2>
            <p className="text-sm text-zinc-400 mt-0.5">Private Conversations. Real Connections.</p>
          </div>
        </section>

        {/* Founder & Creator Card */}
        <section className="relative overflow-hidden rounded-3xl bg-[#101016] border border-white/[0.08] p-6 sm:p-7">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-20 -right-20 w-56 h-56 rounded-full bg-violet-600/15 blur-3xl"
          />

          <div className="relative flex flex-col sm:flex-row sm:items-center gap-5">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-violet-600/30 to-[#171722] border border-violet-500/30 flex items-center justify-center shrink-0">
              <span className="text-2xl font-bold tracking-tight text-violet-200 select-none">A</span>
            </div>

            <div className="min-w-0 space-y-1">
              <div className="text-xs font-medium text-violet-400">Created by Abhishek</div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-xl font-bold tracking-tight text-white">Abhishek</h3>
                <FounderBadge />
              </div>
              <p className="text-sm text-zinc-400">Founder &amp; Creator of CHATX</p>
            </div>
          </div>

          <div className="relative mt-5 pt-5 border-t border-white/[0.07]">
            <p className="text-sm text-zinc-300 leading-relaxed">
              Abhishek created CHATX with a single goal: to strip away the noise of modern social platforms and return
              digital messaging to quiet, intentional, private human connection.
            </p>
          </div>
        </section>

        {/* The Story */}
        <section className="space-y-3 pt-2 border-t border-white/[0.06]">
          <h3 className="text-base font-bold text-white">The Story Behind CHATX</h3>
          <p className="text-sm text-zinc-400 leading-relaxed">
            Most messaging apps today feel less like private rooms and more like crowded public squares—filled with
            feeds, games, algorithmic prompts, and unsolicited outreach. CHATX began from a simple observation: when
            people want to talk with the friends who actually matter, they deserve a space built solely for
            conversation.
          </p>
          <p className="text-sm text-zinc-400 leading-relaxed">
            Every design choice in CHATX—from its calm obsidian interface and focused navigation to its strict
            approved-friends boundary—was crafted to make communication feel personal, fast, and respectful of your
            attention.
          </p>
        </section>

        {/* The Vision & Principles */}
        <section className="space-y-4 pt-2 border-t border-white/[0.06]">
          <h3 className="text-base font-bold text-white">Our Vision</h3>
          <p className="text-sm text-zinc-400 leading-relaxed">
            To build a transparent, lightweight private messaging platform where privacy controls are clear, connections
            are earned by mutual consent, and nothing competes with the conversation itself.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-1">
            <div className="rounded-2xl bg-[#101016] border border-white/[0.07] p-4 space-y-1.5">
              <Lock className="w-4 h-4 text-violet-400" />
              <div className="text-sm font-semibold text-white">Consent First</div>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Conversations exist only between mutually approved friends.
              </p>
            </div>

            <div className="rounded-2xl bg-[#101016] border border-white/[0.07] p-4 space-y-1.5">
              <ShieldCheck className="w-4 h-4 text-violet-400" />
              <div className="text-sm font-semibold text-white">Transparent Trust</div>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Inspectable key fingerprints and honest security boundaries.
              </p>
            </div>

            <div className="rounded-2xl bg-[#101016] border border-white/[0.07] p-4 space-y-1.5">
              <Sparkles className="w-4 h-4 text-violet-400" />
              <div className="text-sm font-semibold text-white">Pure Focus</div>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Zero feeds, zero games, and zero clutter in your inbox.
              </p>
            </div>
          </div>
        </section>

        <footer className="pt-4 border-t border-white/[0.06] flex items-center justify-between text-xs text-zinc-500">
          <span>CHATX · Created by Abhishek</span>
          <span className="flex items-center gap-1.5">
            <Eye className="w-3.5 h-3.5 text-violet-400/80" />
            Privacy-first messaging
          </span>
        </footer>
      </div>
    </div>
  );
}

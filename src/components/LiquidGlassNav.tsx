import { motion } from 'motion/react';
import type { Home } from 'lucide-react';
import type { MainTab } from '../types';

export interface BottomNavItem {
  id: MainTab;
  label: string;
  icon: typeof Home;
  badge?: number;
}

interface LiquidGlassNavProps {
  items: BottomNavItem[];
  activeTab: MainTab;
  onSelectTab: (tab: MainTab) => void;
}

export function LiquidGlassNav({ items, activeTab, onSelectTab }: LiquidGlassNavProps) {
  return (
    <div
      className="lg:hidden fixed bottom-0 left-0 right-0 z-30 px-3 sm:px-5 pt-1 pb-[max(0.75rem,env(safe-area-inset-bottom))] pointer-events-none"
    >
      <nav
        aria-label="Primary navigation"
        className="pointer-events-auto relative w-full max-w-[430px] mx-auto rounded-full p-1.5 overflow-hidden bg-[linear-gradient(135deg,rgba(28,24,42,0.74)_0%,rgba(14,13,22,0.64)_52%,rgba(26,20,44,0.74)_100%)] backdrop-blur-2xl backdrop-saturate-150 border border-white/[0.15] shadow-[0_16px_40px_-10px_rgba(0,0,0,0.88),0_4px_20px_-4px_rgba(150,112,255,0.22),inset_0_1px_0.5px_rgba(255,255,255,0.24),inset_0_-1px_1px_rgba(150,112,255,0.14)]"
      >
        {/* Top specular glass rim reflection */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-6 top-[1px] h-[1px] rounded-full bg-gradient-to-r from-transparent via-white/40 to-transparent"
        />
        {/* Subtle ambient vertical refraction sheen */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-full bg-gradient-to-b from-white/[0.08] via-transparent to-[#9670FF]/[0.06]"
        />

        <div className={`relative grid ${items.length >= 5 ? 'grid-cols-5' : 'grid-cols-4'} items-center gap-0.5`}>
          {items.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`group relative h-[52px] min-h-[44px] min-w-0 rounded-full flex flex-col items-center justify-center gap-1 px-1 select-none active:scale-[0.95] transition-transform duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9670FF]/80 ${
                  active ? 'text-white' : 'text-[#C2BDD4] hover:text-white'
                }`}
              >
                {active && (
                  <motion.div
                    layoutId="chatx-liquid-glass-bubble"
                    transition={{ type: 'spring', stiffness: 390, damping: 30, mass: 0.82 }}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-full bg-[linear-gradient(160deg,rgba(170,140,255,0.34)_0%,rgba(150,112,255,0.18)_50%,rgba(116,78,232,0.26)_100%)] border border-[#D4C4FF]/35 shadow-[0_6px_18px_-4px_rgba(150,112,255,0.45),0_2px_6px_rgba(0,0,0,0.45),inset_0_1.5px_1px_rgba(255,255,255,0.44),inset_0_-1px_2px_rgba(150,112,255,0.32)] backdrop-blur-md"
                  >
                    {/* Curved inner glass highlight lens */}
                    <span className="pointer-events-none absolute inset-x-3 top-[2px] h-[10px] rounded-full bg-gradient-to-b from-white/30 to-transparent" />
                  </motion.div>
                )}

                <div className="relative z-10 flex items-center justify-center">
                  <Icon
                    strokeWidth={active ? 2.25 : 1.85}
                    className={`w-[19px] h-[19px] sm:w-[20px] sm:h-[20px] transition-transform duration-200 ${
                      active ? 'scale-[1.06] drop-shadow-[0_1px_6px_rgba(150,112,255,0.55)]' : ''
                    }`}
                  />
                  {item.badge ? (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-[#9670FF] text-white text-[10px] font-bold flex items-center justify-center tabular-nums shadow-[0_2px_6px_rgba(0,0,0,0.5)] ring-[1.5px] ring-[#14121F]">
                      {item.badge > 99 ? '99+' : item.badge}
                    </span>
                  ) : null}
                </div>

                <span
                  className={`relative z-10 text-[10.5px] sm:text-[11px] leading-none tracking-tight truncate max-w-full transition-colors ${
                    active ? 'font-semibold text-white' : 'font-medium text-[#B9B4CA] group-hover:text-white'
                  }`}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

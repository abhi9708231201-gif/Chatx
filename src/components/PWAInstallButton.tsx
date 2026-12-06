import { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'card';
}

export function PWAInstallButton({ variant = 'compact' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (variant === 'card') {
    return (
      <>
        <div className="rounded-3xl bg-[#101016] border border-violet-500/25 p-5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Smartphone className="w-4 h-4 text-violet-400 shrink-0" />
              Install CHATX App
            </div>
            <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
              {isInstallable
                ? 'Install CHATX to your device home screen for full-screen standalone launch.'
                : 'Add CHATX to your Android or iPhone home screen directly from your browser.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => (isInstallable ? install() : setShowGuide(true))}
            className="h-10 px-4 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Install
          </button>
        </div>
        {showGuide && <InstallGuideModal isIOS={isIOS} onClose={() => setShowGuide(false)} />}
      </>
    );
  }

  if (!isInstallable && !isIOS) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => (isInstallable ? install() : setShowGuide(true))}
        aria-label="Install CHATX app"
        className="h-9 px-3 rounded-xl bg-violet-600/20 hover:bg-violet-600/35 border border-violet-500/35 text-violet-200 text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors whitespace-nowrap"
      >
        <Download className="w-3.5 h-3.5" />
        <span>Install</span>
      </button>

      {showGuide && <InstallGuideModal isIOS={isIOS} onClose={() => setShowGuide(false)} />}
    </>
  );
}

function InstallGuideModal({ isIOS, onClose }: { isIOS: boolean; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl bg-[#14141D] border border-white/10 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-white">Install CHATX on Your Device</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close install instructions"
            className="min-w-[36px] min-h-[36px] rounded-xl bg-white/[0.06] flex items-center justify-center text-zinc-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isIOS ? (
          <ol className="text-xs text-zinc-300 space-y-2 leading-relaxed list-decimal list-inside">
            <li>Tap the <span className="font-semibold text-white">Share</span> button in Safari&apos;s toolbar.</li>
            <li>Scroll down and tap <span className="font-semibold text-white">Add to Home Screen</span>.</li>
            <li>Tap <span className="font-semibold text-white">Add</span> to launch CHATX full-screen.</li>
          </ol>
        ) : (
          <ol className="text-xs text-zinc-300 space-y-2 leading-relaxed list-decimal list-inside">
            <li>Open this page in <span className="font-semibold text-white">Chrome</span> or <span className="font-semibold text-white">Edge</span> (outside any embedded preview frame).</li>
            <li>Tap the browser menu (<span className="font-semibold text-white">⋮</span>) or the install icon in the address bar.</li>
            <li>Select <span className="font-semibold text-white">Install app</span> or <span className="font-semibold text-white">Add to Home screen</span>.</li>
          </ol>
        )}

        <button
          type="button"
          onClick={onClose}
          className="w-full h-11 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold transition-colors"
        >
          Got it
        </button>
      </div>
    </div>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed top-3 left-1/2 -translate-x-1/2 z-50 rounded-xl bg-amber-500/95 text-black px-3.5 py-2 text-xs font-semibold shadow-xl flex items-center gap-2 whitespace-nowrap"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Offline — Cached interface active</span>
    </div>
  );
}

import { useState } from 'react';
import { Download } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[#141414] text-[#F2F0EB] hover:bg-[#E63222] transition-colors whitespace-nowrap shrink-0"
        aria-label="Install app"
      >
        <Download className="w-3.5 h-3.5" />
        Install
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-[#141414]/25 text-[#141414] hover:border-[#141414] transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          Install
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#141414]/50 p-4"
            onClick={() => setShowIOSGuide(false)}
            role="dialog"
            aria-modal="true"
            aria-label="Install instructions"
          >
            <div
              className="w-full max-w-sm bg-[#F2F0EB] border border-[#141414] p-6 text-[#141414]"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="font-display text-2xl font-bold tracking-tight">Install NO MARGIN</h3>
              <p className="mt-2 text-sm text-[#65625C] leading-relaxed">
                1. Tap the <strong className="text-[#141414]">Share</strong> button in Safari.
                <br />
                2. Scroll down and tap{' '}
                <strong className="text-[#141414]">Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full py-2 bg-[#141414] text-[#F2F0EB] text-xs font-semibold hover:bg-[#2A2A2A] transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}

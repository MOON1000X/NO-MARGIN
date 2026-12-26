import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import {
  buildShameSummaryText,
  formatDuration,
  getTiltLabel,
  getWorstGate,
} from '../game/stats';
import { DIFFICULTIES, Difficulty, DifficultyStats } from '../game/types';

interface RageQuitModalProps {
  difficulty: Difficulty;
  stats: DifficultyStats;
  lastGate: number;
  lastRunTimeSec: number;
  onRetry: () => void;
  onOpenStats: () => void;
  onTitle: () => void;
}

export function RageQuitModal({
  difficulty,
  stats,
  lastGate,
  lastRunTimeSec,
  onRetry,
  onOpenStats,
  onTitle,
}: RageQuitModalProps) {
  const [copied, setCopied] = useState(false);
  const cfg = DIFFICULTIES[difficulty];
  const worst = getWorstGate(stats);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(buildShameSummaryText(cfg.label, stats, true));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#141414]/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Rage Quit Receipt"
    >
      <div className="w-full max-w-md bg-[#F2F0EB] border border-[#141414] text-[#141414]">
        <div className="px-6 py-5 border-b border-dashed border-[#141414]/30">
          <div className="text-xs font-mono-num text-[#E63222] font-semibold">
            Rage Quit #{stats.rageQuits} · {cfg.label}
          </div>
          <h2 className="font-display text-4xl font-extrabold tracking-tight mt-1">
            Quit logged.
          </h2>
          <p className="text-sm text-[#65625C] mt-1">
            Walked away at Gate {lastGate} after {formatDuration(lastRunTimeSec)}.
          </p>
        </div>

        <div className="px-6 py-4 space-y-2.5 text-sm font-mono-num border-b border-dashed border-[#141414]/30">
          <div className="flex justify-between">
            <span className="text-[#65625C]">Attempts</span>
            <span className="font-semibold">{stats.attempts}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#65625C]">Deaths</span>
            <span className="font-semibold">{stats.deaths}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#65625C]">Time wasted</span>
            <span className="font-semibold">{formatDuration(stats.totalTimeSec)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#65625C]">Best gate</span>
            <span className="font-semibold">{stats.bestGate}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#65625C]">Fastest death</span>
            <span className="font-semibold">
              {stats.fastestDeathSec !== null ? formatDuration(stats.fastestDeathSec) : '—'}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#65625C]">Chokes near best</span>
            <span className="font-semibold">{stats.chokesNearBest}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#65625C]">Tilt level</span>
            <span className="font-semibold text-[#E63222]">
              {stats.currentTilt}% ({getTiltLabel(stats.currentTilt)})
            </span>
          </div>
          {worst && (
            <div className="flex justify-between pt-2 border-t border-[#141414]/10">
              <span className="text-[#65625C]">Wall of shame</span>
              <span className="font-semibold text-[#E63222]">
                Gate {worst.gate} ({worst.deaths} deaths)
              </span>
            </div>
          )}
        </div>

        <div className="px-6 py-4 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onRetry}
            className="w-full py-2.5 bg-[#141414] text-[#F2F0EB] text-sm font-semibold hover:bg-[#2A2A2A] transition-colors whitespace-nowrap"
          >
            Back In
          </button>
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="flex-1 flex items-center justify-center gap-1.5 py-2 border border-[#141414]/25 text-xs font-medium hover:border-[#141414] transition-colors whitespace-nowrap"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy Receipt'}
            </button>
            <button
              type="button"
              onClick={onOpenStats}
              className="flex-1 py-2 border border-[#141414]/25 text-xs font-medium hover:border-[#141414] transition-colors whitespace-nowrap"
            >
              Full Stats
            </button>
            <button
              type="button"
              onClick={onTitle}
              className="flex-1 py-2 border border-[#141414]/25 text-xs font-medium text-[#65625C] hover:text-[#141414] hover:border-[#141414] transition-colors whitespace-nowrap"
            >
              Menu
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

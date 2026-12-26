import { useState } from 'react';
import { Check, Copy, RotateCcw, X } from 'lucide-react';
import {
  buildShameSummaryText,
  formatDuration,
  getAverageSurvival,
  getTiltLabel,
  getWorstGate,
} from '../game/stats';
import { DIFFICULTIES, Difficulty, DifficultyStats } from '../game/types';

interface StatsModalProps {
  difficulty: Difficulty;
  stats: DifficultyStats;
  onSelectDifficulty: (d: Difficulty) => void;
  onClear: () => void;
  onClose: () => void;
}

export function StatsModal({
  difficulty,
  stats,
  onSelectDifficulty,
  onClear,
  onClose,
}: StatsModalProps) {
  const [copied, setCopied] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const cfg = DIFFICULTIES[difficulty];
  const worst = getWorstGate(stats);
  const avgSurvival = getAverageSurvival(stats);

  // Prepare gate histogram data (up to top 16 recorded gates)
  const gateEntries = Object.entries(stats.gateDeaths)
    .map(([g, count]) => ({ gate: Number(g), count }))
    .sort((a, b) => a.gate - b.gate);
  const maxGateDeaths = Math.max(1, ...gateEntries.map((e) => e.count));

  // Prepare recent runs sparkline (last 20)
  const recent = stats.recentRuns.slice(-20);
  const sparkMaxGate = Math.max(3, stats.bestGate, ...recent.map((r) => r.gate));

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(buildShameSummaryText(cfg.label, stats, false));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#141414]/45 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Rage Statistics"
    >
      <div
        className="w-full max-w-2xl bg-[#F2F0EB] border border-[#141414] text-[#141414] max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-[#141414]/15">
          <div className="flex items-center gap-4 min-w-0">
            <h2 className="font-display text-2xl font-bold tracking-tight whitespace-nowrap">
              Rage Statistics
            </h2>
            <div className="flex items-center border border-[#141414]/20 bg-[#EAE7E0] p-0.5">
              {(['hard', 'brutal', 'sadistic'] as Difficulty[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => {
                    setConfirmClear(false);
                    onSelectDifficulty(d);
                  }}
                  className={`px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    difficulty === d
                      ? 'bg-[#141414] text-[#F2F0EB]'
                      : 'text-[#65625C] hover:text-[#141414]'
                  }`}
                >
                  {DIFFICULTIES[d].label}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[#141414] hover:bg-[#141414]/10 transition-colors shrink-0"
            aria-label="Close statistics"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="overflow-y-auto px-6 py-5 space-y-6">
          {/* Primary 4 KPI Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-5 border-b border-[#141414]/15">
            <div>
              <div className="text-xs text-[#65625C]">Total deaths</div>
              <div className="font-display text-3xl font-bold tabular-nums mt-0.5">
                {stats.deaths}
              </div>
              <div className="text-xs text-[#65625C] font-mono-num">
                {stats.attempts} attempts
              </div>
            </div>
            <div>
              <div className="text-xs text-[#65625C]">Time wasted</div>
              <div className="font-display text-3xl font-bold tabular-nums mt-0.5">
                {formatDuration(stats.totalTimeSec)}
              </div>
              <div className="text-xs text-[#65625C] font-mono-num">
                Avg {formatDuration(avgSurvival)}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#65625C]">Rage quits</div>
              <div className="font-display text-3xl font-bold tabular-nums mt-0.5 text-[#E63222]">
                {stats.rageQuits}
              </div>
              <div className="text-xs text-[#65625C] font-mono-num">
                {stats.abandons} closed tab
              </div>
            </div>
            <div>
              <div className="text-xs text-[#65625C]">Fastest death</div>
              <div className="font-display text-3xl font-bold tabular-nums mt-0.5">
                {stats.fastestDeathSec !== null ? formatDuration(stats.fastestDeathSec) : '—'}
              </div>
              <div className="text-xs text-[#65625C] font-mono-num">
                Best gate {stats.bestGate}
              </div>
            </div>
          </div>

          {/* Tilt Index */}
          <div className="space-y-2 pb-5 border-b border-[#141414]/15">
            <div className="flex items-baseline justify-between gap-4">
              <div className="text-sm font-medium">
                Tilt index · {getTiltLabel(stats.currentTilt)}
              </div>
              <div className="font-mono-num text-sm font-semibold">
                {stats.currentTilt}%
                <span className="text-[#65625C] font-normal"> / peak {stats.peakTilt}%</span>
              </div>
            </div>
            <div className="w-full h-2 bg-[#141414]/10 relative">
              <div
                className="h-full transition-all duration-200"
                style={{
                  width: `${stats.currentTilt}%`,
                  backgroundColor: stats.currentTilt >= 52 ? '#E63222' : '#141414',
                }}
              />
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#65625C] font-mono-num pt-1">
              <span>Chokes near best: {stats.chokesNearBest}</span>
              <span aria-hidden="true">·</span>
              <span>Near misses (≤6px): {stats.nearMissCount}</span>
              <span aria-hidden="true">·</span>
              <span>Longest Gate 1 streak: {stats.longestGate1ClearStreak}</span>
            </div>
          </div>

          {/* Deaths by Gate Histogram */}
          <div className="space-y-2.5 pb-5 border-b border-[#141414]/15">
            <div className="flex items-baseline justify-between gap-4">
              <div className="text-sm font-medium">Deaths by gate</div>
              {worst ? (
                <div className="text-xs font-mono-num text-[#E63222]">
                  Wall of shame: Gate {worst.gate} ({worst.deaths})
                </div>
              ) : (
                <div className="text-xs text-[#65625C]">No deaths logged</div>
              )}
            </div>

            {gateEntries.length > 0 ? (
              <div className="w-full overflow-x-auto">
                <svg
                  viewBox={`0 0 ${Math.max(360, gateEntries.length * 36)} 110`}
                  className="w-full h-28"
                  role="img"
                  aria-label="Deaths per gate histogram"
                >
                  <line
                    x1="0"
                    y1="88"
                    x2={Math.max(360, gateEntries.length * 36)}
                    y2="88"
                    stroke="rgba(20,20,20,0.2)"
                    strokeWidth="1"
                  />
                  {gateEntries.map((entry, idx) => {
                    const barW = 22;
                    const x = idx * 36 + 10;
                    const h = Math.max(4, (entry.count / maxGateDeaths) * 68);
                    const y = 88 - h;
                    const isWorst = worst !== null && entry.gate === worst.gate;
                    return (
                      <g key={entry.gate}>
                        <rect
                          x={x}
                          y={y}
                          width={barW}
                          height={h}
                          fill={isWorst ? '#E63222' : '#141414'}
                        />
                        <text
                          x={x + barW * 0.5}
                          y={y - 4}
                          textAnchor="middle"
                          fontSize="9"
                          fontFamily="IBM Plex Mono, monospace"
                          fill={isWorst ? '#E63222' : '#141414'}
                        >
                          {entry.count}
                        </text>
                        <text
                          x={x + barW * 0.5}
                          y={102}
                          textAnchor="middle"
                          fontSize="9"
                          fontFamily="IBM Plex Mono, monospace"
                          fill="#65625C"
                        >
                          {entry.gate}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            ) : (
              <div className="h-16 flex items-center justify-center border border-dashed border-[#141414]/20 text-xs text-[#65625C]">
                Play a run to populate your failure heatmap.
              </div>
            )}
          </div>

          {/* Recent Attempts Sparkline */}
          <div className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-4">
              <div className="text-sm font-medium">Last {recent.length || 0} attempts</div>
              <div className="text-xs text-[#65625C] font-mono-num">
                Red dots mark rage quits
              </div>
            </div>
            {recent.length >= 2 ? (
              <svg
                viewBox="0 0 480 86"
                className="w-full h-20"
                role="img"
                aria-label="Recent attempts gate sparkline"
              >
                {/* Best reference line */}
                {stats.bestGate > 0 && (
                  <>
                    <line
                      x1="8"
                      y1={74 - (stats.bestGate / sparkMaxGate) * 60}
                      x2="472"
                      y2={74 - (stats.bestGate / sparkMaxGate) * 60}
                      stroke="rgba(230,50,34,0.4)"
                      strokeDasharray="4 4"
                      strokeWidth="1"
                    />
                    <text
                      x="472"
                      y={Math.max(10, 74 - (stats.bestGate / sparkMaxGate) * 60 - 4)}
                      textAnchor="end"
                      fontSize="9"
                      fontFamily="IBM Plex Mono, monospace"
                      fill="#E63222"
                    >
                      PB {stats.bestGate}
                    </text>
                  </>
                )}
                <polyline
                  fill="none"
                  stroke="#141414"
                  strokeWidth="1.5"
                  points={recent
                    .map((r, i) => {
                      const x = 12 + (i / Math.max(1, recent.length - 1)) * 456;
                      const y = 74 - (r.gate / sparkMaxGate) * 60;
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(' ')}
                />
                {recent.map((r, i) => {
                  const x = 12 + (i / Math.max(1, recent.length - 1)) * 456;
                  const y = 74 - (r.gate / sparkMaxGate) * 60;
                  return (
                    <circle
                      key={`${r.timestamp}-${i}`}
                      cx={x}
                      cy={y}
                      r={r.rageQuit ? 4 : r.isNewBest ? 3.5 : 2.2}
                      fill={r.rageQuit ? '#E63222' : '#141414'}
                    />
                  );
                })}
                <line x1="8" y1="74" x2="472" y2="74" stroke="rgba(20,20,20,0.16)" strokeWidth="1" />
              </svg>
            ) : (
              <div className="h-14 flex items-center justify-center border border-dashed border-[#141414]/20 text-xs text-[#65625C]">
                Complete at least 2 attempts to see your tilt curve.
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-t border-[#141414]/15 bg-[#EAE7E0]">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#141414]/25 bg-[#F2F0EB] text-[#141414] hover:border-[#141414] transition-colors whitespace-nowrap shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy Stats'}
            </button>
            {!confirmClear ? (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#65625C] hover:text-[#E63222] transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset {cfg.label}
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-[#E63222]">Clear all?</span>
                <button
                  type="button"
                  onClick={() => {
                    onClear();
                    setConfirmClear(false);
                  }}
                  className="px-2.5 py-1 text-xs font-medium bg-[#E63222] text-[#F2F0EB] whitespace-nowrap shrink-0"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="px-2 py-1 text-xs font-medium text-[#65625C] hover:text-[#141414] whitespace-nowrap shrink-0"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-semibold bg-[#141414] text-[#F2F0EB] hover:bg-[#2A2A2A] transition-colors whitespace-nowrap shrink-0"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

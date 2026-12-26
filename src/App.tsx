import { useEffect, useRef, useState } from 'react';
import { BarChart2, Flag, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { PWAInstallButton } from './components/PWAInstallButton';
import { RageQuitModal } from './components/RageQuitModal';
import { StatsModal } from './components/StatsModal';
import { GameEngine } from './game/engine';
import { formatDuration } from './game/stats';
import { DIFFICULTIES, Difficulty, HudSnapshot } from './game/types';

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const lastEscRef = useRef<number>(0);

  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [statsOpen, setStatsOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = new GameEngine(canvas, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;
    engine.start();

    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    engineRef.current?.setModalOpen(statsOpen);
  }, [statsOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (statsOpen) {
        if (e.code === 'Escape') setStatsOpen(false);
        return;
      }
      const engine = engineRef.current;
      if (!engine || !hud) return;

      if (e.repeat && (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW')) {
        return;
      }

      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        if (hud.state === 'TITLE') {
          engine.startRun();
        } else if (hud.state === 'PLAYING') {
          engine.jumpInput();
        } else if (hud.state === 'DEAD') {
          engine.retry(false);
        } else if (hud.state === 'RAGE_QUIT') {
          engine.startRun();
        }
        return;
      }

      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'ArrowDown' || e.code === 'KeyS') {
        e.preventDefault();
        if (hud.state === 'PLAYING') {
          engine.setSlam(true);
        }
        return;
      }

      if (e.code === 'KeyR') {
        if (hud.state === 'PLAYING' || hud.state === 'DEAD' || hud.state === 'RAGE_QUIT') {
          e.preventDefault();
          engine.retry(true);
        }
        return;
      }

      if (e.code === 'KeyM') {
        engine.toggleMute();
        return;
      }

      if (e.code === 'KeyQ' && (hud.state === 'PLAYING' || hud.state === 'DEAD')) {
        engine.triggerRageQuit();
        return;
      }

      if (e.code === 'Escape' && hud.state === 'PLAYING') {
        const now = performance.now();
        if (now - lastEscRef.current < 1200) {
          engine.triggerRageQuit();
          lastEscRef.current = 0;
        } else {
          lastEscRef.current = now;
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (
        e.code === 'ShiftLeft' ||
        e.code === 'ShiftRight' ||
        e.code === 'ArrowDown' ||
        e.code === 'KeyS'
      ) {
        engineRef.current?.setSlam(false);
      }
    };

    const onBlur = () => {
      engineRef.current?.setSlam(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [hud, statsOpen]);

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (statsOpen) return;
    const engine = engineRef.current;
    if (!engine || !hud) return;
    if (e.button === 2) {
      engine.setSlam(true);
      return;
    }
    if (hud.state === 'PLAYING') {
      engine.jumpInput();
    } else if (hud.state === 'DEAD') {
      engine.retry(false);
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 2) {
      engineRef.current?.setSlam(false);
    }
  };

  const cfg = hud ? DIFFICULTIES[hud.difficulty] : DIFFICULTIES.brutal;
  const isPlaying = hud?.state === 'PLAYING';
  const isDead = hud?.state === 'DEAD';
  const isTitle = !hud || hud.state === 'TITLE';

  return (
    <div
      className="relative w-full h-full overflow-hidden bg-[#F2F0EB] text-[#141414] select-none"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Full-Viewport Precision Canvas */}
      <canvas
        ref={canvasRef}
        onPointerDown={handleCanvasPointerDown}
        onPointerUp={handleCanvasPointerUp}
        className="block w-full h-full touch-none"
      />

      {/* Minimal Single-Row Top Bar (52px high, never covers play corridor) */}
      <header className="fixed top-0 inset-x-0 z-20 h-[52px] flex items-center justify-between gap-4 px-4 sm:px-6 bg-[#F2F0EB]/95 border-b border-[#141414]/15">
        <button
          type="button"
          onClick={() => engineRef.current?.returnToTitle()}
          className="font-display text-xl font-extrabold tracking-tight text-[#141414] whitespace-nowrap shrink-0 hover:opacity-75 transition-opacity"
        >
          NO MARGIN
        </button>

        {/* Clean Unboxed Tabular Metrics */}
        {hud && (
          <div className="hidden sm:flex items-center gap-2.5 text-xs font-mono-num text-[#65625C] whitespace-nowrap">
            <span>
              Gate <strong className="text-[#141414] font-semibold">{hud.gate}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Best <strong className="text-[#141414] font-semibold">{hud.bestGate}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Attempts <strong className="text-[#141414] font-semibold">{hud.attempts}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span className={hud.tilt >= 52 ? 'text-[#E63222] font-medium' : ''}>
              Tilt {hud.tilt}%
            </span>
          </div>
        )}

        {/* Right Functional Actions */}
        <div className="flex items-center gap-2 shrink-0">
          {!isOnline && (
            <span className="hidden md:inline text-xs font-mono-num text-[#65625C] whitespace-nowrap shrink-0">
              Offline
            </span>
          )}
          <PWAInstallButton />
          {hud && (isPlaying || isDead) && (
            <button
              type="button"
              onClick={() => engineRef.current?.triggerRageQuit()}
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#E63222] border border-[#E63222]/35 hover:bg-[#E63222] hover:text-[#F2F0EB] transition-colors whitespace-nowrap shrink-0"
            >
              <Flag className="w-3.5 h-3.5" />
              Give Up
            </button>
          )}
          <button
            type="button"
            onClick={() => setStatsOpen(true)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#141414] border border-[#141414]/20 hover:border-[#141414] transition-colors whitespace-nowrap shrink-0"
            aria-label="Open rage statistics"
          >
            <BarChart2 className="w-3.5 h-3.5" />
            Stats
          </button>
          <button
            type="button"
            onClick={() => engineRef.current?.toggleMute()}
            className="p-1.5 text-[#141414] border border-[#141414]/20 hover:border-[#141414] transition-colors shrink-0"
            aria-label={hud?.muted ? 'Unmute sound' : 'Mute sound'}
          >
            {hud?.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </header>

      {/* Mobile Compact Counter Strip (only during active run) */}
      {hud && isPlaying && (
        <div className="sm:hidden fixed top-[58px] left-4 right-4 z-10 flex items-center justify-between text-xs font-mono-num text-[#65625C] pointer-events-none">
          <span>
            Gate <strong className="text-[#141414]">{hud.gate}</strong> · Best {hud.bestGate}
          </span>
          <span className={hud.tilt >= 52 ? 'text-[#E63222] font-semibold' : ''}>
            Tilt {hud.tilt}%
          </span>
        </div>
      )}

      {/* Title Overlay — Stark Editorial Lockup directly over live animated drafting canvas */}
      {isTitle && (
        <div className="fixed inset-0 z-10 flex flex-col items-center justify-center px-6 pt-12 pointer-events-none">
          <div className="flex flex-col items-center text-center max-w-lg pointer-events-auto">
            {hud?.abandonNotice && (
              <button
                type="button"
                onClick={() => engineRef.current?.dismissAbandonNotice()}
                className="mb-3 text-xs font-mono-num text-[#E63222] border-b border-[#E63222]/40 pb-0.5 hover:opacity-80"
              >
                Mid-run tab close logged as rage quit (+18% tilt)
              </button>
            )}

            <h1 className="font-display text-6xl sm:text-7xl md:text-8xl font-extrabold tracking-tight leading-[0.9] text-[#141414]">
              NO MARGIN
            </h1>
            <p className="mt-3 text-sm sm:text-base text-[#65625C] max-w-sm">
              One ball. Razor timing. Every pixel counts.
            </p>

            {/* Difficulty Segmented Control */}
            <div className="mt-7 flex items-center border border-[#141414]/25 bg-[#F2F0EB] p-1">
              {(['hard', 'brutal', 'sadistic'] as Difficulty[]).map((d) => {
                const active = (hud?.difficulty ?? 'brutal') === d;
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => engineRef.current?.setDifficulty(d)}
                    className={`px-4 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[#141414] text-[#F2F0EB]'
                        : 'text-[#65625C] hover:text-[#141414]'
                    }`}
                  >
                    {DIFFICULTIES[d].label}
                  </button>
                );
              })}
            </div>
            <div className="mt-2 text-xs text-[#65625C]">{cfg.tagline}</div>

            {/* Single Dominant CTA */}
            <button
              type="button"
              onClick={() => engineRef.current?.startRun()}
              className="mt-6 px-12 py-3.5 bg-[#141414] text-[#F2F0EB] font-display text-2xl font-bold tracking-wide hover:bg-[#E63222] transition-colors whitespace-nowrap"
            >
              Play
            </button>

            {/* Controls Key */}
            <div className="mt-6 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs font-mono-num text-[#65625C]">
              <span>Space / Click: Jump</span>
              <span aria-hidden="true">·</span>
              <span>Shift / S / Right-Click: Slam</span>
              <span aria-hidden="true">·</span>
              <span>R: Retry</span>
            </div>

            {/* Returning Player Quiet Summary */}
            {hud && hud.attempts > 0 && (
              <div className="mt-5 pt-4 border-t border-[#141414]/15 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs font-mono-num text-[#141414]">
                <span>Best: Gate {hud.bestGate}</span>
                <span aria-hidden="true" className="text-[#65625C]">·</span>
                <span>{hud.deaths} deaths</span>
                <span aria-hidden="true" className="text-[#65625C]">·</span>
                <span className={hud.rageQuits > 0 ? 'text-[#E63222]' : ''}>
                  {hud.rageQuits} rage quits
                </span>
                <span aria-hidden="true" className="text-[#65625C]">·</span>
                <span>{formatDuration(hud.totalTimeSec)} lost</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Non-Blocking Bottom Death Strip (keeps exact collision mark visible) */}
      {hud && isDead && hud.postMortem && (
        <div className="fixed bottom-4 left-4 right-4 z-20 flex justify-center pointer-events-none">
          <div className="pointer-events-auto w-full max-w-2xl bg-[#F2F0EB]/95 border border-[#141414] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <div
                className={`font-display text-2xl font-bold leading-none ${
                  hud.postMortem.isNewBest ? 'text-[#141414]' : 'text-[#E63222]'
                }`}
              >
                {hud.postMortem.headline}
              </div>
              <div className="mt-1 text-xs font-mono-num text-[#65625C] truncate">
                {hud.postMortem.detail} · Tilt {hud.postMortem.tiltAfter}% ({hud.postMortem.tiltLabel})
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => engineRef.current?.retry(true)}
                className="flex items-center gap-1.5 px-4 py-2 bg-[#141414] text-[#F2F0EB] text-xs font-semibold hover:bg-[#E63222] transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Retry (Space)
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.triggerRageQuit()}
                className="px-3 py-2 border border-[#E63222]/40 text-[#E63222] text-xs font-medium hover:bg-[#E63222] hover:text-[#F2F0EB] transition-colors whitespace-nowrap shrink-0"
              >
                Give Up
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Touch Slam Control (only visible on coarse pointers / mobile while actively playing) */}
      {isPlaying && (
        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            engineRef.current?.setSlam(true);
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            engineRef.current?.setSlam(false);
          }}
          onPointerLeave={() => engineRef.current?.setSlam(false)}
          onPointerCancel={() => engineRef.current?.setSlam(false)}
          className="md:hidden fixed bottom-5 right-5 z-20 px-4 py-3 border border-[#141414] bg-[#F2F0EB]/90 text-[#141414] active:bg-[#E63222] active:text-[#F2F0EB] active:border-[#E63222] text-xs font-mono-num font-semibold touch-none whitespace-nowrap"
        >
          Slam
        </button>
      )}

      {/* Rage Quit Receipt */}
      {hud && hud.state === 'RAGE_QUIT' && (
        <RageQuitModal
          difficulty={hud.difficulty}
          stats={hud.stats}
          lastGate={hud.gate}
          lastRunTimeSec={hud.runTimeSec}
          onRetry={() => engineRef.current?.startRun()}
          onOpenStats={() => setStatsOpen(true)}
          onTitle={() => engineRef.current?.returnToTitle()}
        />
      )}

      {/* Full Rage Statistics Panel */}
      {hud && statsOpen && (
        <StatsModal
          difficulty={hud.difficulty}
          stats={hud.stats}
          onSelectDifficulty={(d) => engineRef.current?.setDifficulty(d)}
          onClear={() => engineRef.current?.clearCurrentDifficultyStats()}
          onClose={() => setStatsOpen(false)}
        />
      )}
    </div>
  );
}

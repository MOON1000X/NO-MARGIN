import {
  AllStatsStorage,
  Difficulty,
  DifficultyStats,
  GhostFrame,
  PostMortem,
  RunSummary,
} from './types';

const STORAGE_KEY = 'nomargin_stats_v1';
const ABANDON_KEY = 'nomargin_active_run_v1';
const MAX_MARKERS = 80;
const MAX_RECENT = 24;

export function createEmptyDifficultyStats(): DifficultyStats {
  return {
    bestGate: 0,
    bestDistance: 0,
    attempts: 0,
    deaths: 0,
    rageQuits: 0,
    abandons: 0,
    totalTimeSec: 0,
    fastestDeathSec: null,
    chokesNearBest: 0,
    nearMissCount: 0,
    peakTilt: 0,
    currentTilt: 0,
    consecutiveQuickDeaths: 0,
    lastDeathGate: null,
    sameGateStreak: 0,
    longestGate1ClearStreak: 0,
    currentGate1ClearStreak: 0,
    gateDeaths: {},
    recentRuns: [],
    deathMarkers: [],
    bestGhost: [],
    bestGhostX: 0,
    lastRunCause: '',
  };
}

export function loadAllStats(): AllStatsStorage {
  const fallback: AllStatsStorage = {
    hard: createEmptyDifficultyStats(),
    brutal: createEmptyDifficultyStats(),
    sadistic: createEmptyDifficultyStats(),
    muted: false,
    lastDifficulty: 'brutal',
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<AllStatsStorage>;
    return {
      hard: { ...createEmptyDifficultyStats(), ...(parsed.hard ?? {}) },
      brutal: { ...createEmptyDifficultyStats(), ...(parsed.brutal ?? {}) },
      sadistic: { ...createEmptyDifficultyStats(), ...(parsed.sadistic ?? {}) },
      muted: Boolean(parsed.muted),
      lastDifficulty:
        parsed.lastDifficulty === 'hard' ||
        parsed.lastDifficulty === 'brutal' ||
        parsed.lastDifficulty === 'sadistic'
          ? parsed.lastDifficulty
          : 'brutal',
    };
  } catch {
    return fallback;
  }
}

export function saveAllStats(data: AllStatsStorage): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Storage full or unavailable
  }
}

export function markActiveRunFlag(difficulty: Difficulty, gate: number, durationSec: number): void {
  try {
    localStorage.setItem(
      ABANDON_KEY,
      JSON.stringify({ difficulty, gate, durationSec, ts: Date.now() })
    );
  } catch {
    // ignore
  }
}

export function clearActiveRunFlag(): void {
  try {
    localStorage.removeItem(ABANDON_KEY);
  } catch {
    // ignore
  }
}

export function consumeAbandonedRun(stats: AllStatsStorage): boolean {
  try {
    const raw = localStorage.getItem(ABANDON_KEY);
    if (!raw) return false;
    localStorage.removeItem(ABANDON_KEY);
    const data = JSON.parse(raw) as { difficulty?: Difficulty; gate?: number; durationSec?: number };
    if (data && data.difficulty && (data.durationSec ?? 0) >= 0.8) {
      const target = stats[data.difficulty];
      target.abandons += 1;
      target.rageQuits += 1;
      target.totalTimeSec += Math.min(data.durationSec ?? 0, 600);
      target.currentTilt = Math.min(100, Math.round(target.currentTilt + 18));
      target.peakTilt = Math.max(target.peakTilt, target.currentTilt);
      saveAllStats(stats);
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

export function getTiltLabel(tilt: number): string {
  if (tilt < 15) return 'Composed';
  if (tilt < 32) return 'Irritated';
  if (tilt < 52) return 'Frustrated';
  if (tilt < 72) return 'Tilting';
  if (tilt < 88) return 'Boiling';
  return 'Meltdown';
}

export function getWorstGate(stats: DifficultyStats): { gate: number; deaths: number } | null {
  let worstGate = -1;
  let worstCount = 0;
  for (const [k, count] of Object.entries(stats.gateDeaths)) {
    const g = Number(k);
    if (count > worstCount) {
      worstCount = count;
      worstGate = g;
    }
  }
  if (worstGate < 0) return null;
  return { gate: worstGate, deaths: worstCount };
}

export function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0.0s';
  if (sec < 60) return `${sec.toFixed(sec < 10 ? 2 : 1)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  if (m < 60) return `${m}m ${s.toString().padStart(2, '0')}s`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  return `${h}h ${remM}m`;
}

export function getAverageSurvival(stats: DifficultyStats): number {
  const count = stats.deaths + stats.rageQuits;
  if (count === 0) return 0;
  return stats.totalTimeSec / count;
}

export interface RecordDeathInput {
  gate: number;
  distance: number;
  durationSec: number;
  cause: string;
  missPx: number | null;
  deathX: number;
  deathY: number;
  peakIps: number;
  ghostFrames: GhostFrame[];
}

export function recordDeath(stats: DifficultyStats, input: RecordDeathInput): PostMortem {
  const prevBest = stats.bestGate;
  stats.deaths += 1;
  stats.totalTimeSec += input.durationSec;

  const isNewBest = input.gate > prevBest && input.gate > 0;
  const isNewDistanceBest = input.distance > stats.bestDistance;

  if (isNewBest) {
    stats.bestGate = input.gate;
  }
  if (isNewDistanceBest || isNewBest) {
    stats.bestDistance = Math.max(stats.bestDistance, input.distance);
    stats.bestGhost = input.ghostFrames;
    stats.bestGhostX = input.deathX;
  }

  const isFastestDeath =
    stats.fastestDeathSec === null
      ? input.durationSec > 0
      : input.durationSec < stats.fastestDeathSec;
  if (isFastestDeath && input.durationSec > 0) {
    stats.fastestDeathSec = input.durationSec;
  }

  // Gate 0 deaths count on gate 1 if they hit the first obstacle, else 0 for floor/ceiling before gate 1
  const bucketGate = input.gate === 0 ? 1 : input.gate + 1;
  stats.gateDeaths[bucketGate] = (stats.gateDeaths[bucketGate] ?? 0) + 1;

  // Same gate streak
  if (stats.lastDeathGate === bucketGate) {
    stats.sameGateStreak += 1;
  } else {
    stats.lastDeathGate = bucketGate;
    stats.sameGateStreak = 1;
  }

  // Gate 1 clear streak
  if (input.gate >= 1) {
    stats.currentGate1ClearStreak += 1;
    stats.longestGate1ClearStreak = Math.max(
      stats.longestGate1ClearStreak,
      stats.currentGate1ClearStreak
    );
  } else {
    stats.currentGate1ClearStreak = 0;
  }

  // Choke detection: died within 1–2 gates of personal best (when best >= 3)
  const isChoke = !isNewBest && prevBest >= 3 && input.gate >= prevBest - 2 && input.gate < prevBest;
  if (isChoke) {
    stats.chokesNearBest += 1;
  }

  if (input.missPx !== null && input.missPx <= 6) {
    stats.nearMissCount += 1;
  }

  // Quick death tracker
  if (input.durationSec < 2.6) {
    stats.consecutiveQuickDeaths += 1;
  } else {
    stats.consecutiveQuickDeaths = Math.max(0, stats.consecutiveQuickDeaths - 1);
  }

  // Transparent, deterministic Tilt Index calculation (0-100)
  let delta = 4;
  if (input.durationSec < 1.5) delta += 7;
  else if (input.durationSec < 2.8) delta += 4;
  if (stats.consecutiveQuickDeaths >= 3) delta += Math.min(10, stats.consecutiveQuickDeaths * 1.5);
  if (isChoke) delta += 14;
  if (stats.sameGateStreak >= 3) delta += 7;
  if (input.missPx !== null && input.missPx <= 4) delta += 6;
  if (input.peakIps >= 8) delta += 5;
  if (isNewBest) delta -= 16; // Brief relief when beating your best

  stats.currentTilt = Math.max(0, Math.min(100, Math.round(stats.currentTilt * 0.94 + delta)));
  stats.peakTilt = Math.max(stats.peakTilt, stats.currentTilt);

  stats.lastRunCause = input.cause;

  // Store world death marker
  stats.deathMarkers.push({
    x: input.deathX,
    y: input.deathY,
    gate: bucketGate,
    isChoke,
    age: 0,
  });
  if (stats.deathMarkers.length > MAX_MARKERS) {
    stats.deathMarkers.splice(0, stats.deathMarkers.length - MAX_MARKERS);
  }

  // Record recent run
  const summary: RunSummary = {
    gate: input.gate,
    distance: input.distance,
    durationSec: input.durationSec,
    cause: input.cause,
    missPx: input.missPx,
    peakIps: input.peakIps,
    isChoke,
    isNewBest,
    isFastestDeath,
    timestamp: Date.now(),
    rageQuit: false,
  };
  stats.recentRuns.push(summary);
  if (stats.recentRuns.length > MAX_RECENT) {
    stats.recentRuns.splice(0, stats.recentRuns.length - MAX_RECENT);
  }

  // Craft sharp post-mortem copy strictly tied to real data
  const sameGateDeaths = stats.gateDeaths[bucketGate] ?? 1;
  let headline = `Gate ${input.gate}`;
  if (isNewBest) {
    headline = `New best: Gate ${input.gate}`;
  } else if (isChoke) {
    const gap = prevBest - input.gate;
    headline = `Choked ${gap === 1 ? '1 gate' : `${gap} gates`} from best`;
  } else if (stats.sameGateStreak >= 3) {
    headline = `Stuck at Gate ${bucketGate} (${stats.sameGateStreak} in a row)`;
  } else if (isFastestDeath && stats.deaths > 1) {
    headline = `New fastest death: ${formatDuration(input.durationSec)}`;
  }

  const detailParts: string[] = [];
  if (input.missPx !== null && input.missPx > 0 && input.missPx <= 12) {
    detailParts.push(`Missed by ${Math.round(input.missPx)}px`);
  } else {
    detailParts.push(input.cause);
  }
  if (sameGateDeaths >= 2 && !isNewBest) {
    detailParts.push(`${sameGateDeaths} deaths on Gate ${bucketGate}`);
  }
  if (input.peakIps >= 8.5) {
    detailParts.push(`Panic spam: ${input.peakIps.toFixed(1)} taps/s`);
  } else {
    detailParts.push(`${formatDuration(input.durationSec)} survived`);
  }

  return {
    gate: input.gate,
    distance: input.distance,
    durationSec: input.durationSec,
    headline,
    detail: detailParts.join(' · '),
    cause: input.cause,
    missPx: input.missPx,
    isNewBest,
    isChoke,
    isFastestDeath,
    tiltAfter: stats.currentTilt,
    tiltLabel: getTiltLabel(stats.currentTilt),
    sameGateDeaths,
    peakIps: input.peakIps,
  };
}

export function recordRageQuit(
  stats: DifficultyStats,
  gate: number,
  distance: number,
  durationSec: number,
  peakIps: number
): void {
  stats.rageQuits += 1;
  stats.totalTimeSec += durationSec;
  stats.currentTilt = Math.min(100, Math.round(Math.max(stats.currentTilt, 28) + 22));
  stats.peakTilt = Math.max(stats.peakTilt, stats.currentTilt);
  stats.lastRunCause = 'Abandoned mid-run';

  stats.recentRuns.push({
    gate,
    distance,
    durationSec,
    cause: 'Rage quit',
    missPx: null,
    peakIps,
    isChoke: false,
    isNewBest: false,
    isFastestDeath: false,
    timestamp: Date.now(),
    rageQuit: true,
  });
  if (stats.recentRuns.length > MAX_RECENT) {
    stats.recentRuns.splice(0, stats.recentRuns.length - MAX_RECENT);
  }
}

export function buildShameSummaryText(
  difficultyLabel: string,
  stats: DifficultyStats,
  quitMode: boolean
): string {
  const worst = getWorstGate(stats);
  const avg = getAverageSurvival(stats);
  const lines = [
    quitMode ? `NO MARGIN — RAGE QUIT RECEIPT (${difficultyLabel})` : `NO MARGIN — STATS (${difficultyLabel})`,
    `Best Gate: ${stats.bestGate}`,
    `Attempts: ${stats.attempts} | Deaths: ${stats.deaths} | Rage Quits: ${stats.rageQuits}`,
    `Time Wasted: ${formatDuration(stats.totalTimeSec)} | Avg Survival: ${formatDuration(avg)}`,
    `Fastest Death: ${stats.fastestDeathSec !== null ? formatDuration(stats.fastestDeathSec) : '—'}`,
    `Chokes Near Best: ${stats.chokesNearBest} | Near Misses (≤6px): ${stats.nearMissCount}`,
    `Tilt: ${stats.currentTilt}% (${getTiltLabel(stats.currentTilt)}) | Peak: ${stats.peakTilt}%`,
    worst ? `Wall of Shame: Gate ${worst.gate} (${worst.deaths} deaths)` : '',
  ].filter(Boolean);
  return lines.join('\n');
}

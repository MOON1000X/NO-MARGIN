export type GameState = 'TITLE' | 'PLAYING' | 'DEAD' | 'RAGE_QUIT';

export type Difficulty = 'hard' | 'brutal' | 'sadistic';

export interface DifficultyConfig {
  id: Difficulty;
  label: string;
  tagline: string;
  baseSpeed: number;
  maxSpeed: number;
  speedPerGate: number;
  gravity: number;
  jumpVel: number;
  slamVel: number;
  startGap: number;
  minGap: number;
  gapShrinkPerGate: number;
  baseSpacing: number;
  minSpacing: number;
  spacingShrinkPerGate: number;
  movingSpeedMul: number;
}

export const WORLD_H = 540;
export const RAIL_TOP = 32;
export const RAIL_BOTTOM = 508;
export const PLAY_H = RAIL_BOTTOM - RAIL_TOP;
export const BALL_R = 11;
export const HIT_R = 9.8; // Honest slightly-forgiving collision radius
export const PLAYER_SCREEN_X_RATIO = 0.24;

export const DIFFICULTIES: Record<Difficulty, DifficultyConfig> = {
  hard: {
    id: 'hard',
    label: 'Hard',
    tagline: 'Unforgiving timing. Fair margins.',
    baseSpeed: 310,
    maxSpeed: 500,
    speedPerGate: 6.5,
    gravity: 1680,
    jumpVel: -480,
    slamVel: 740,
    startGap: 118,
    minGap: 72,
    gapShrinkPerGate: 1.9,
    baseSpacing: 365,
    minSpacing: 270,
    spacingShrinkPerGate: 3.2,
    movingSpeedMul: 0.9,
  },
  brutal: {
    id: 'brutal',
    label: 'Brutal',
    tagline: 'Razor slits. Zero hesitation.',
    baseSpeed: 365,
    maxSpeed: 590,
    speedPerGate: 8.0,
    gravity: 1920,
    jumpVel: -522,
    slamVel: 820,
    startGap: 98,
    minGap: 58,
    gapShrinkPerGate: 1.7,
    baseSpacing: 332,
    minSpacing: 242,
    spacingShrinkPerGate: 3.0,
    movingSpeedMul: 1.15,
  },
  sadistic: {
    id: 'sadistic',
    label: 'Sadistic',
    tagline: 'Designed to break wrists.',
    baseSpeed: 420,
    maxSpeed: 680,
    speedPerGate: 9.5,
    gravity: 2180,
    jumpVel: -562,
    slamVel: 910,
    startGap: 84,
    minGap: 48,
    gapShrinkPerGate: 1.45,
    baseSpacing: 300,
    minSpacing: 218,
    spacingShrinkPerGate: 2.7,
    movingSpeedMul: 1.38,
  },
};

export type ObstacleKind =
  | 'slit'
  | 'shutter'
  | 'piston'
  | 'crossbar'
  | 'pulse'
  | 'needle'
  | 'bait'
  | 'zigzag';

export interface Obstacle {
  id: number;
  gateNumber: number;
  kind: ObstacleKind;
  x: number;
  width: number;
  baseCenterY: number;
  gap: number;
  passed: boolean;
  // Motion parameters
  amp: number;
  freq: number;
  phase: number;
  // Crossbar specific
  rotSpeed: number;
  barLength: number;
  barThickness: number;
  // Pulse specific
  pulsePeriod: number;
  pulseOpenRatio: number;
  // Bait specific
  triggerX: number;
  baitShift: number;
  triggered: boolean;
  baitCurrentOffset: number;
  // Zigzag second wall
  secondX?: number;
  secondCenterY?: number;
  secondGap?: number;
  // Seeded visual marker
  scoreX: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
  lethalEdge?: 'bottom' | 'top' | 'left' | 'right' | 'all';
}

export interface RotatedBar {
  cx: number;
  cy: number;
  length: number;
  thickness: number;
  angle: number;
}

export interface GhostFrame {
  t: number;
  x: number;
  y: number;
}

export interface DeathMarker {
  x: number;
  y: number;
  gate: number;
  isChoke: boolean;
  age: number;
}

export interface RunSummary {
  gate: number;
  distance: number;
  durationSec: number;
  cause: string;
  missPx: number | null;
  peakIps: number;
  isChoke: boolean;
  isNewBest: boolean;
  isFastestDeath: boolean;
  timestamp: number;
  rageQuit: boolean;
}

export interface DifficultyStats {
  bestGate: number;
  bestDistance: number;
  attempts: number;
  deaths: number;
  rageQuits: number;
  abandons: number;
  totalTimeSec: number;
  fastestDeathSec: number | null;
  chokesNearBest: number;
  nearMissCount: number;
  peakTilt: number;
  currentTilt: number;
  consecutiveQuickDeaths: number;
  lastDeathGate: number | null;
  sameGateStreak: number;
  longestGate1ClearStreak: number;
  currentGate1ClearStreak: number;
  gateDeaths: Record<number, number>;
  recentRuns: RunSummary[];
  deathMarkers: DeathMarker[];
  bestGhost: GhostFrame[];
  bestGhostX: number;
  lastRunCause: string;
}

export interface PostMortem {
  gate: number;
  distance: number;
  durationSec: number;
  headline: string;
  detail: string;
  cause: string;
  missPx: number | null;
  isNewBest: boolean;
  isChoke: boolean;
  isFastestDeath: boolean;
  tiltAfter: number;
  tiltLabel: string;
  sameGateDeaths: number;
  peakIps: number;
}

export interface HudSnapshot {
  state: GameState;
  difficulty: Difficulty;
  gate: number;
  bestGate: number;
  attempts: number;
  deaths: number;
  rageQuits: number;
  totalTimeSec: number;
  runTimeSec: number;
  tilt: number;
  tiltLabel: string;
  speedPct: number;
  slamming: boolean;
  muted: boolean;
  postMortem: PostMortem | null;
  stats: DifficultyStats;
  abandonNotice: boolean;
}

export interface AllStatsStorage {
  hard: DifficultyStats;
  brutal: DifficultyStats;
  sadistic: DifficultyStats;
  muted: boolean;
  lastDifficulty: Difficulty;
}

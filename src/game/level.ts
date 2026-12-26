import {
  DifficultyConfig,
  Obstacle,
  ObstacleKind,
  PLAY_H,
  RAIL_BOTTOM,
  RAIL_TOP,
  Rect,
  RotatedBar,
} from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

// Fast deterministic-ish PRNG per run option or Math.random
function pickKind(gateNumber: number): ObstacleKind {
  // First 2 gates teach timing quickly without cheap tricks
  if (gateNumber === 1) return 'slit';
  if (gateNumber === 2) return 'shutter';
  if (gateNumber === 3) return 'piston';

  const pool: ObstacleKind[] = ['slit', 'shutter', 'piston'];
  if (gateNumber >= 4) pool.push('crossbar', 'pulse');
  if (gateNumber >= 5) pool.push('zigzag', 'bait');
  if (gateNumber >= 7) pool.push('needle');

  // Weight toward cruel dynamic obstacles as gates climb
  const idx = Math.floor(Math.random() * pool.length);
  return pool[idx];
}

export function createObstacle(
  id: number,
  gateNumber: number,
  x: number,
  prevCenterY: number,
  cfg: DifficultyConfig,
  currentSpeed: number
): Obstacle {
  const kind = pickKind(gateNumber);
  const rawGap = Math.max(cfg.minGap, cfg.startGap - (gateNumber - 1) * cfg.gapShrinkPerGate);
  const gap =
    kind === 'needle'
      ? Math.max(cfg.minGap + 8, rawGap * 1.08)
      : kind === 'crossbar'
      ? Math.max(cfg.minGap + 24, rawGap * 1.55)
      : kind === 'zigzag'
      ? Math.max(cfg.minGap + 6, rawGap * 1.05)
      : rawGap;

  const margin = gap * 0.5 + 34;
  const minY = RAIL_TOP + margin;
  const maxY = RAIL_BOTTOM - margin;

  // Keep consecutive vertical swings brutal yet physically reachable
  const maxJumpSwing = clamp(PLAY_H * 0.44 + (currentSpeed < 420 ? 30 : 0), 140, 235);
  let targetY = prevCenterY + (Math.random() * 2 - 1) * maxJumpSwing;
  // Bias away from dead center so players can't coast lazily
  if (Math.abs(targetY - prevCenterY) < 48) {
    targetY += targetY > (RAIL_TOP + RAIL_BOTTOM) * 0.5 ? -85 : 85;
  }
  const baseCenterY = clamp(targetY, minY, maxY);

  let width = 34;
  if (kind === 'needle') width = clamp(210 + gateNumber * 4, 210, 285);
  else if (kind === 'piston') width = 42;
  else if (kind === 'crossbar') width = 30;
  else if (kind === 'pulse') width = 38;
  else if (kind === 'bait') width = 34;
  else if (kind === 'zigzag') width = 30;

  const m = cfg.movingSpeedMul;
  const difficultyScale = 1 + Math.min(0.85, gateNumber * 0.032);

  const obs: Obstacle = {
    id,
    gateNumber,
    kind,
    x,
    width,
    baseCenterY,
    gap,
    passed: false,
    amp: 0,
    freq: 0,
    phase: Math.random() * Math.PI * 2,
    rotSpeed: 0,
    barLength: 0,
    barThickness: 12,
    pulsePeriod: 0,
    pulseOpenRatio: 0.55,
    triggerX: x - 145,
    baitShift: 0,
    triggered: false,
    baitCurrentOffset: 0,
    scoreX: x + width,
  };

  if (kind === 'shutter') {
    const safeHeadroom = Math.min(
      Math.max(0, baseCenterY - minY),
      Math.max(0, maxY - baseCenterY)
    );
    obs.amp = Math.max(38, Math.min(82, safeHeadroom + 18));
    obs.freq = (1.9 + Math.min(1.1, gateNumber * 0.04)) * m;
  } else if (kind === 'piston') {
    obs.freq = (1.45 + Math.min(0.85, gateNumber * 0.035)) * m;
    obs.amp = gap * 0.36;
  } else if (kind === 'crossbar') {
    obs.barLength = Math.min(gap * 1.18, 178);
    obs.barThickness = 11;
    obs.rotSpeed = (Math.random() > 0.5 ? 1 : -1) * (2.6 + Math.min(1.9, gateNumber * 0.07)) * m;
  } else if (kind === 'pulse') {
    obs.pulsePeriod = clamp(1.45 / (m * (0.9 + difficultyScale * 0.1)), 0.72, 1.55);
    obs.pulseOpenRatio = clamp(0.54 - gateNumber * 0.008, 0.38, 0.56);
  } else if (kind === 'bait') {
    const roomUp = baseCenterY - minY;
    const roomDown = maxY - baseCenterY;
    const shiftMag = clamp(gap * 0.88, 52, 92);
    if (roomUp > roomDown) {
      obs.baitShift = -Math.min(shiftMag, Math.max(40, roomUp));
    } else {
      obs.baitShift = Math.min(shiftMag, Math.max(40, roomDown));
    }
    obs.triggerX = x - clamp(currentSpeed * 0.34, 118, 165);
  } else if (kind === 'zigzag') {
    const secondOffset = clamp(currentSpeed * 0.31, 108, 148);
    obs.secondX = x + width + secondOffset;
    const deltaY = baseCenterY > (RAIL_TOP + RAIL_BOTTOM) * 0.5 ? -1 : 1;
    const step = clamp(gap * 1.15 + 36, 95, 165);
    obs.secondCenterY = clamp(baseCenterY + deltaY * step, minY, maxY);
    obs.secondGap = gap;
    obs.scoreX = obs.secondX + width;
  }

  return obs;
}

export function getObstacleEffectiveState(
  obs: Obstacle,
  simTime: number
): {
  rects: Rect[];
  bars: RotatedBar[];
  centerY: number;
  pulseState?: { open: boolean; progress: number };
  pistonRatio?: number;
} {
  const rects: Rect[] = [];
  const bars: RotatedBar[] = [];
  let centerY = obs.baseCenterY;
  let pulseState: { open: boolean; progress: number } | undefined;
  let pistonRatio: number | undefined;

  if (obs.kind === 'slit' || obs.kind === 'needle') {
    const topH = Math.max(0, centerY - obs.gap * 0.5 - RAIL_TOP);
    const botY = centerY + obs.gap * 0.5;
    const botH = Math.max(0, RAIL_BOTTOM - botY);
    rects.push({ x: obs.x, y: RAIL_TOP, w: obs.width, h: topH, lethalEdge: 'bottom' });
    rects.push({ x: obs.x, y: botY, w: obs.width, h: botH, lethalEdge: 'top' });
  } else if (obs.kind === 'shutter') {
    centerY = obs.baseCenterY + Math.sin(simTime * obs.freq + obs.phase) * obs.amp;
    centerY = clamp(centerY, RAIL_TOP + obs.gap * 0.5 + 16, RAIL_BOTTOM - obs.gap * 0.5 - 16);
    const topH = Math.max(0, centerY - obs.gap * 0.5 - RAIL_TOP);
    const botY = centerY + obs.gap * 0.5;
    const botH = Math.max(0, RAIL_BOTTOM - botY);
    rects.push({ x: obs.x, y: RAIL_TOP, w: obs.width, h: topH, lethalEdge: 'bottom' });
    rects.push({ x: obs.x, y: botY, w: obs.width, h: botH, lethalEdge: 'top' });
  } else if (obs.kind === 'piston') {
    // Smooth open, sharp snap-shut waveform (telegraphed)
    const raw = (simTime * obs.freq + obs.phase / (Math.PI * 2)) % 1;
    let closeRatio = 0;
    if (raw < 0.58) {
      closeRatio = 0; // Wide open
    } else if (raw < 0.7) {
      // Tension pull-in
      closeRatio = Math.pow((raw - 0.58) / 0.12, 2.2) * 0.85;
    } else if (raw < 0.84) {
      closeRatio = 0.85; // Shut hold
    } else {
      // Re-open smoothly
      closeRatio = 0.85 * (1 - (raw - 0.84) / 0.16);
    }
    pistonRatio = closeRatio;
    const currentGap = Math.max(12, obs.gap - closeRatio * obs.gap * 0.88);
    const topH = Math.max(0, centerY - currentGap * 0.5 - RAIL_TOP);
    const botY = centerY + currentGap * 0.5;
    const botH = Math.max(0, RAIL_BOTTOM - botY);
    rects.push({ x: obs.x, y: RAIL_TOP, w: obs.width, h: topH, lethalEdge: 'bottom' });
    rects.push({ x: obs.x, y: botY, w: obs.width, h: botH, lethalEdge: 'top' });
  } else if (obs.kind === 'crossbar') {
    const topH = Math.max(0, centerY - obs.gap * 0.5 - RAIL_TOP);
    const botY = centerY + obs.gap * 0.5;
    const botH = Math.max(0, RAIL_BOTTOM - botY);
    rects.push({ x: obs.x, y: RAIL_TOP, w: obs.width, h: topH, lethalEdge: 'bottom' });
    rects.push({ x: obs.x, y: botY, w: obs.width, h: botH, lethalEdge: 'top' });
    bars.push({
      cx: obs.x + obs.width * 0.5,
      cy: centerY,
      length: obs.barLength,
      thickness: obs.barThickness,
      angle: simTime * obs.rotSpeed + obs.phase,
    });
  } else if (obs.kind === 'pulse') {
    const topH = Math.max(0, centerY - obs.gap * 0.5 - RAIL_TOP);
    const botY = centerY + obs.gap * 0.5;
    const botH = Math.max(0, RAIL_BOTTOM - botY);
    rects.push({ x: obs.x, y: RAIL_TOP, w: obs.width, h: topH, lethalEdge: 'bottom' });
    rects.push({ x: obs.x, y: botY, w: obs.width, h: botH, lethalEdge: 'top' });

    const cyc = ((simTime / obs.pulsePeriod) + obs.phase / (Math.PI * 2)) % 1;
    const open = cyc < obs.pulseOpenRatio;
    const progress = open
      ? cyc / obs.pulseOpenRatio
      : (cyc - obs.pulseOpenRatio) / (1 - obs.pulseOpenRatio);
    pulseState = { open, progress };

    if (!open) {
      // Closed laser/ink shutter across the gap
      rects.push({
        x: obs.x + obs.width * 0.5 - 5,
        y: centerY - obs.gap * 0.5,
        w: 10,
        h: obs.gap,
        lethalEdge: 'all',
      });
    }
  } else if (obs.kind === 'bait') {
    centerY = obs.baseCenterY + obs.baitCurrentOffset;
    const topH = Math.max(0, centerY - obs.gap * 0.5 - RAIL_TOP);
    const botY = centerY + obs.gap * 0.5;
    const botH = Math.max(0, RAIL_BOTTOM - botY);
    rects.push({ x: obs.x, y: RAIL_TOP, w: obs.width, h: topH, lethalEdge: 'bottom' });
    rects.push({ x: obs.x, y: botY, w: obs.width, h: botH, lethalEdge: 'top' });
  } else if (obs.kind === 'zigzag') {
    const topH = Math.max(0, centerY - obs.gap * 0.5 - RAIL_TOP);
    const botY = centerY + obs.gap * 0.5;
    const botH = Math.max(0, RAIL_BOTTOM - botY);
    rects.push({ x: obs.x, y: RAIL_TOP, w: obs.width, h: topH, lethalEdge: 'bottom' });
    rects.push({ x: obs.x, y: botY, w: obs.width, h: botH, lethalEdge: 'top' });

    if (obs.secondX !== undefined && obs.secondCenterY !== undefined && obs.secondGap !== undefined) {
      const sTopH = Math.max(0, obs.secondCenterY - obs.secondGap * 0.5 - RAIL_TOP);
      const sBotY = obs.secondCenterY + obs.secondGap * 0.5;
      const sBotH = Math.max(0, RAIL_BOTTOM - sBotY);
      rects.push({ x: obs.secondX, y: RAIL_TOP, w: obs.width, h: sTopH, lethalEdge: 'bottom' });
      rects.push({ x: obs.secondX, y: sBotY, w: obs.width, h: sBotH, lethalEdge: 'top' });
    }
  }

  return { rects, bars, centerY, pulseState, pistonRatio };
}

export interface CollisionHit {
  hitX: number;
  hitY: number;
  cause: string;
  missPx: number | null;
}

export function circleIntersectsRect(
  cx: number,
  cy: number,
  r: number,
  rect: Rect
): { hit: boolean; nx: number; ny: number; penetration: number } {
  const closestX = clamp(cx, rect.x, rect.x + rect.w);
  const closestY = clamp(cy, rect.y, rect.y + rect.h);
  const dx = cx - closestX;
  const dy = cy - closestY;
  const distSq = dx * dx + dy * dy;
  if (distSq >= r * r) {
    return { hit: false, nx: closestX, ny: closestY, penetration: 0 };
  }
  const dist = Math.sqrt(distSq);
  return { hit: true, nx: closestX, ny: closestY, penetration: r - dist };
}

export function circleIntersectsRotatedBar(
  cx: number,
  cy: number,
  r: number,
  bar: RotatedBar
): { hit: boolean; nx: number; ny: number; penetration: number } {
  // Transform circle center into bar's local unrotated space
  const cos = Math.cos(-bar.angle);
  const sin = Math.sin(-bar.angle);
  const dx = cx - bar.cx;
  const dy = cy - bar.cy;
  const localX = dx * cos - dy * sin;
  const localY = dx * sin + dy * cos;

  const halfL = bar.length * 0.5;
  const halfT = bar.thickness * 0.5;
  const closestLocalX = clamp(localX, -halfL, halfL);
  const closestLocalY = clamp(localY, -halfT, halfT);

  const ldx = localX - closestLocalX;
  const ldy = localY - closestLocalY;
  const distSq = ldx * ldx + ldy * ldy;
  if (distSq >= r * r) {
    return { hit: false, nx: bar.cx, ny: bar.cy, penetration: 0 };
  }

  // Transform closest point back to world
  const wCos = Math.cos(bar.angle);
  const wSin = Math.sin(bar.angle);
  const nx = bar.cx + closestLocalX * wCos - closestLocalY * wSin;
  const ny = bar.cy + closestLocalX * wSin + closestLocalY * wCos;
  return { hit: true, nx, ny, penetration: r - Math.sqrt(distSq) };
}

export function getObstacleLabel(kind: ObstacleKind): string {
  switch (kind) {
    case 'slit':
      return 'wall';
    case 'shutter':
      return 'moving shutter';
    case 'piston':
      return 'crusher jaw';
    case 'crossbar':
      return 'spinning bar';
    case 'pulse':
      return 'pulse gate';
    case 'needle':
      return 'needle tunnel';
    case 'bait':
      return 'trap gate';
    case 'zigzag':
      return 'zigzag funnel';
  }
}

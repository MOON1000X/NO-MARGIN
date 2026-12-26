import { sound } from './audio';
import {
  circleIntersectsRect,
  circleIntersectsRotatedBar,
  createObstacle,
  getObstacleEffectiveState,
  getObstacleLabel,
} from './level';
import {
  clearActiveRunFlag,
  consumeAbandonedRun,
  createEmptyDifficultyStats,
  getTiltLabel,
  loadAllStats,
  markActiveRunFlag,
  recordDeath,
  recordRageQuit,
  saveAllStats,
} from './stats';
import {
  AllStatsStorage,
  BALL_R,
  DIFFICULTIES,
  Difficulty,
  GameState,
  GhostFrame,
  HIT_R,
  HudSnapshot,
  Obstacle,
  PLAYER_SCREEN_X_RATIO,
  PostMortem,
  RAIL_BOTTOM,
  RAIL_TOP,
  WORLD_H,
} from './types';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vrot: number;
  life: number;
  maxLife: number;
  color: string;
}

interface TrailPoint {
  x: number;
  y: number;
  slam: boolean;
}

interface ImpactMark {
  x: number;
  y: number;
  hitX: number;
  hitY: number;
  age: number;
}

const FIXED_DT = 1 / 120;
const RETRY_LOCKOUT_MS = 230;
const R_RETRY_LOCKOUT_MS = 90;

export class GameEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private onSnapshot: (snap: HudSnapshot) => void;

  private rafId: number | null = null;
  private lastTs = 0;
  private accumulator = 0;
  private simTime = 0;

  // Responsive viewport scaling
  private viewW = 1280;
  private viewH = 720;
  private scale = 1;
  private offsetY = 0;
  private logicalW = 960;

  // Persistent stats
  private allStats: AllStatsStorage;
  private difficulty: Difficulty;
  private abandonNotice = false;

  // Game state
  private state: GameState = 'TITLE';
  private paused = false; // When stats modal is open on TITLE/DEAD
  private obstacles: Obstacle[] = [];
  private nextObsId = 1;
  private nextGateNumber = 1;
  private lastObsCenterY = WORLD_H * 0.5;
  private lastObsRightX = 0;

  // Player state
  private px = 140;
  private py = WORLD_H * 0.5;
  private pvx = 360;
  private pvy = 0;
  private slamming = false;
  private jumpSquash = 0;
  private gate = 0;
  private distance = 0;
  private runTimeSec = 0;
  private crossedBestLine = false;
  private bestFlashAge = 99;
  private bestLineX = 0;

  // Juice / FX
  private camX = 0;
  private shakeTimer = 0;
  private shakeIntensity = 0;
  private hitstopTimer = 0;
  private particles: Particle[] = [];
  private trail: TrailPoint[] = [];
  private impact: ImpactMark | null = null;
  private deathTimestampMs = 0;
  private postMortem: PostMortem | null = null;

  // Input spam tracking
  private inputTimestamps: number[] = [];
  private peakIps = 0;

  // Ghost recording
  private ghostFrames: GhostFrame[] = [];
  private ghostRecordTimer = 0;

  // Title demo AI cooldown
  private demoJumpCd = 0;
  private demoResetTimer = 0;

  // Throttle HUD updates during active run
  private hudEmitTimer = 0;
  private flagUpdateTimer = 0;

  // Bound handlers
  private handleResizeBound: () => void;
  private handleVisibilityBound: () => void;
  private handlePageHideBound: () => void;

  constructor(canvas: HTMLCanvasElement, onSnapshot: (snap: HudSnapshot) => void) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not initialize 2D canvas context');
    }
    this.ctx = context;
    this.onSnapshot = onSnapshot;

    this.allStats = loadAllStats();
    this.difficulty = this.allStats.lastDifficulty;
    sound.setMuted(this.allStats.muted);

    this.abandonNotice = consumeAbandonedRun(this.allStats);

    this.handleResizeBound = this.handleResize.bind(this);
    this.handleVisibilityBound = this.handleVisibility.bind(this);
    this.handlePageHideBound = this.handlePageHide.bind(this);

    window.addEventListener('resize', this.handleResizeBound);
    document.addEventListener('visibilitychange', this.handleVisibilityBound);
    window.addEventListener('pagehide', this.handlePageHideBound);

    this.handleResize();
    this.resetWorld(true);
    this.emitSnapshot();
  }

  public start(): void {
    if (this.rafId !== null) return;
    this.lastTs = performance.now();
    const tick = (now: number) => {
      const rawDt = (now - this.lastTs) / 1000;
      this.lastTs = now;
      const frameDt = Math.min(rawDt, 0.05);

      this.update(frameDt);
      this.render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('resize', this.handleResizeBound);
    document.removeEventListener('visibilitychange', this.handleVisibilityBound);
    window.removeEventListener('pagehide', this.handlePageHideBound);
  }

  public setModalOpen(open: boolean): void {
    this.paused = open;
  }

  public dismissAbandonNotice(): void {
    if (this.abandonNotice) {
      this.abandonNotice = false;
      this.emitSnapshot();
    }
  }

  public setDifficulty(diff: Difficulty): void {
    if (this.difficulty === diff && this.state === 'TITLE') return;
    this.difficulty = diff;
    this.allStats.lastDifficulty = diff;
    saveAllStats(this.allStats);
    sound.playRetryTick();
    if (this.state === 'TITLE' || this.state === 'DEAD' || this.state === 'RAGE_QUIT') {
      this.resetWorld(this.state === 'TITLE');
    }
    this.emitSnapshot();
  }

  public toggleMute(): void {
    this.allStats.muted = !this.allStats.muted;
    sound.setMuted(this.allStats.muted);
    saveAllStats(this.allStats);
    if (!this.allStats.muted) sound.playRetryTick();
    this.emitSnapshot();
  }

  public startRun(): void {
    sound.unlock();
    this.abandonNotice = false;
    this.state = 'PLAYING';
    this.postMortem = null;
    this.allStats[this.difficulty].attempts += 1;
    saveAllStats(this.allStats);
    this.resetWorld(false);
    // Give a gentle initial hop so run feels crisp right on frame 1
    this.triggerJumpInternal(false);
    markActiveRunFlag(this.difficulty, 0, 0);
    this.emitSnapshot();
  }

  public retry(viaHotkey = false): void {
    if (this.state === 'DEAD') {
      const elapsed = performance.now() - this.deathTimestampMs;
      const minLock = viaHotkey ? R_RETRY_LOCKOUT_MS : RETRY_LOCKOUT_MS;
      if (elapsed < minLock) return;
    }
    sound.playRetryTick();
    this.startRun();
  }

  public returnToTitle(): void {
    clearActiveRunFlag();
    this.state = 'TITLE';
    this.postMortem = null;
    this.resetWorld(true);
    this.emitSnapshot();
  }

  public triggerRageQuit(): void {
    if (this.state !== 'PLAYING' && this.state !== 'DEAD') return;
    sound.unlock();
    sound.playRageQuit();
    clearActiveRunFlag();
    if (this.state === 'PLAYING') {
      recordRageQuit(
        this.allStats[this.difficulty],
        this.gate,
        Math.round(this.distance),
        this.runTimeSec,
        this.peakIps
      );
    } else {
      // Quitting right after dying also counts as a rage quit (without double-adding run duration)
      const s = this.allStats[this.difficulty];
      s.rageQuits += 1;
      s.currentTilt = Math.min(100, Math.round(Math.max(s.currentTilt, 24) + 18));
      s.peakTilt = Math.max(s.peakTilt, s.currentTilt);
      if (s.recentRuns.length > 0) {
        s.recentRuns[s.recentRuns.length - 1].rageQuit = true;
      }
    }
    saveAllStats(this.allStats);
    this.state = 'RAGE_QUIT';
    this.slamming = false;
    this.emitSnapshot();
  }

  public clearCurrentDifficultyStats(): void {
    this.allStats[this.difficulty] = createEmptyDifficultyStats();
    saveAllStats(this.allStats);
    this.postMortem = null;
    this.bestLineX = 0;
    this.emitSnapshot();
  }

  public jumpInput(): void {
    sound.unlock();
    if (this.paused) return;
    if (this.state === 'TITLE') {
      return;
    }
    if (this.state === 'DEAD') {
      this.retry(false);
      return;
    }
    if (this.state === 'PLAYING') {
      this.triggerJumpInternal(true);
    }
  }

  public setSlam(active: boolean): void {
    if (this.state !== 'PLAYING') {
      this.slamming = false;
      return;
    }
    if (active && !this.slamming) {
      sound.unlock();
      sound.playSlam();
      const cfg = DIFFICULTIES[this.difficulty];
      this.pvy = Math.max(this.pvy, cfg.slamVel * 0.72);
      this.jumpSquash = -0.32;
    }
    this.slamming = active;
  }

  private triggerJumpInternal(trackSpam: boolean): void {
    const cfg = DIFFICULTIES[this.difficulty];
    this.slamming = false;
    this.pvy = cfg.jumpVel;
    this.jumpSquash = 0.28;
    sound.playJump();

    // Small crisp launch dust puff
    for (let i = 0; i < 4; i++) {
      this.particles.push({
        x: this.px - 2,
        y: this.py + BALL_R * 0.8,
        vx: -this.pvx * (0.18 + Math.random() * 0.22) + (Math.random() - 0.5) * 40,
        vy: 30 + Math.random() * 75,
        size: 2.5 + Math.random() * 2.5,
        rot: Math.random() * Math.PI,
        vrot: (Math.random() - 0.5) * 10,
        life: 0.22 + Math.random() * 0.14,
        maxLife: 0.36,
        color: '#141414',
      });
    }

    if (trackSpam) {
      const now = performance.now();
      this.inputTimestamps.push(now);
      const cutoff = now - 1000;
      while (this.inputTimestamps.length > 0 && this.inputTimestamps[0] < cutoff) {
        this.inputTimestamps.shift();
      }
      if (this.inputTimestamps.length > this.peakIps) {
        this.peakIps = this.inputTimestamps.length;
      }
    }
  }

  private resetWorld(isDemo: boolean): void {
    const cfg = DIFFICULTIES[this.difficulty];
    this.obstacles = [];
    this.nextObsId = 1;
    this.nextGateNumber = 1;
    this.lastObsCenterY = WORLD_H * 0.5;
    this.px = 140;
    this.py = WORLD_H * 0.5 - (isDemo ? 0 : 12);
    this.pvx = cfg.baseSpeed;
    this.pvy = 0;
    this.slamming = false;
    this.jumpSquash = 0;
    this.gate = 0;
    this.distance = 0;
    this.runTimeSec = 0;
    this.crossedBestLine = false;
    this.bestFlashAge = 99;
    this.bestLineX = isDemo ? 0 : this.allStats[this.difficulty].bestGhostX;
    this.camX = this.px - this.logicalW * PLAYER_SCREEN_X_RATIO;
    this.particles = [];
    this.trail = [];
    this.impact = null;
    this.shakeTimer = 0;
    this.hitstopTimer = 0;
    this.inputTimestamps = [];
    this.peakIps = 0;
    this.ghostFrames = [];
    this.ghostRecordTimer = 0;
    this.demoJumpCd = 0;
    this.demoResetTimer = 0;
    this.hudEmitTimer = 0;
    this.flagUpdateTimer = 0;

    // Give enough breathing room before Gate 1 to visually read it
    this.lastObsRightX = this.px + (isDemo ? 280 : 410);
    this.ensureObstaclesAhead();
  }

  private ensureObstaclesAhead(): void {
    const cfg = DIFFICULTIES[this.difficulty];
    const horizon = this.camX + this.logicalW + 520;
    while (this.lastObsRightX < horizon) {
      const spacing = Math.max(
        cfg.minSpacing,
        cfg.baseSpacing - (this.nextGateNumber - 1) * cfg.spacingShrinkPerGate
      );
      const x = this.lastObsRightX + (this.nextGateNumber === 1 ? 0 : spacing);
      const obs = createObstacle(
        this.nextObsId++,
        this.nextGateNumber++,
        x,
        this.lastObsCenterY,
        cfg,
        this.pvx
      );
      this.obstacles.push(obs);
      this.lastObsCenterY =
        obs.secondCenterY !== undefined ? obs.secondCenterY : obs.baseCenterY;
      this.lastObsRightX = obs.scoreX;
    }

    // Prune passed obstacles well behind camera
    const cullX = this.camX - 360;
    while (this.obstacles.length > 0 && this.obstacles[0].scoreX < cullX) {
      this.obstacles.shift();
    }
  }

  private handleResize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.viewW = w;
    this.viewH = h;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Reserve clean top bar height (52px) so gameplay is never occluded
    const topBarReserve = 52;
    const availH = Math.max(240, h - topBarReserve);
    this.scale = Math.min(availH / WORLD_H, Math.max(0.65, w / 680));
    // Ensure vertical fit always
    this.scale = Math.min(this.scale, availH / WORLD_H);
    this.offsetY = topBarReserve + (availH - WORLD_H * this.scale) * 0.5;
    this.logicalW = w / this.scale;
    this.camX = this.px - this.logicalW * PLAYER_SCREEN_X_RATIO;
  }

  private handleVisibility(): void {
    if (document.visibilityState === 'hidden' && this.state === 'PLAYING' && this.runTimeSec >= 0.8) {
      markActiveRunFlag(this.difficulty, this.gate, this.runTimeSec);
    }
  }

  private handlePageHide(): void {
    if (this.state === 'PLAYING' && this.runTimeSec >= 0.8) {
      markActiveRunFlag(this.difficulty, this.gate, this.runTimeSec);
    }
  }

  private update(dt: number): void {
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    }
    this.bestFlashAge += dt;
    if (this.impact) {
      this.impact.age += dt;
    }

    // Update particles even on hitstop/dead for juicy shatter
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += 1200 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      return;
    }

    if (this.state === 'DEAD' || this.state === 'RAGE_QUIT') {
      this.simTime += dt * 0.15; // Slow eerie background drift after death
      return;
    }

    this.accumulator += dt;
    while (this.accumulator >= FIXED_DT) {
      const died = this.stepPhysics(FIXED_DT);
      this.accumulator -= FIXED_DT;
      if (died) break;
    }

    if (this.state === 'PLAYING') {
      this.hudEmitTimer += dt;
      if (this.hudEmitTimer >= 0.08) {
        this.hudEmitTimer = 0;
        this.emitSnapshot();
      }
      this.flagUpdateTimer += dt;
      if (this.flagUpdateTimer >= 1.2) {
        this.flagUpdateTimer = 0;
        markActiveRunFlag(this.difficulty, this.gate, this.runTimeSec);
      }
    }
  }

  private stepPhysics(dt: number): boolean {
    const cfg = DIFFICULTIES[this.difficulty];
    this.simTime += dt;

    if (this.state === 'TITLE') {
      this.stepDemoAutopilot(dt, cfg.baseSpeed * 0.88);
    }

    const targetSpeed = Math.min(cfg.maxSpeed, cfg.baseSpeed + this.gate * cfg.speedPerGate);
    this.pvx += (targetSpeed - this.pvx) * Math.min(1, dt * 6);

    const grav = this.slamming ? cfg.gravity * 3.1 : cfg.gravity;
    this.pvy += grav * dt;
    if (this.slamming && this.pvy > cfg.slamVel) {
      this.pvy = cfg.slamVel;
    } else if (!this.slamming && this.pvy > 760) {
      this.pvy = 760;
    }

    this.px += this.pvx * dt;
    this.py += this.pvy * dt;
    this.jumpSquash *= Math.pow(0.001, dt);

    if (this.state === 'PLAYING') {
      this.runTimeSec += dt;
      this.distance = Math.max(0, (this.px - 140) / 10);

      // Record ghost frame every 45ms
      this.ghostRecordTimer += dt;
      if (this.ghostRecordTimer >= 0.045) {
        this.ghostRecordTimer = 0;
        if (this.ghostFrames.length < 1800) {
          this.ghostFrames.push({
            t: this.runTimeSec,
            x: Math.round(this.px),
            y: Math.round(this.py),
          });
        }
      }

      // Best-line cross check
      if (
        !this.crossedBestLine &&
        this.bestLineX > 200 &&
        this.px >= this.bestLineX &&
        this.allStats[this.difficulty].bestGate > 0
      ) {
        this.crossedBestLine = true;
        this.bestFlashAge = 0;
        sound.playNewBest();
      }
    }

    this.camX = this.px - this.logicalW * PLAYER_SCREEN_X_RATIO;

    // Trail
    this.trail.push({ x: this.px, y: this.py, slam: this.slamming });
    if (this.trail.length > 26) {
      this.trail.shift();
    }

    // Update bait gates trigger & snap animation
    for (const obs of this.obstacles) {
      if (obs.kind === 'bait') {
        if (!obs.triggered && this.px >= obs.triggerX) {
          obs.triggered = true;
          if (this.state === 'PLAYING') {
            sound.playBaitSnap();
          }
        }
        if (obs.triggered) {
          obs.baitCurrentOffset += (obs.baitShift - obs.baitCurrentOffset) * Math.min(1, dt * 18);
        }
      }
    }

    // Spawn ahead & prune behind
    this.ensureObstaclesAhead();

    // Gate pass check
    for (const obs of this.obstacles) {
      if (!obs.passed && this.px > obs.scoreX + BALL_R * 0.5) {
        obs.passed = true;
        if (this.state === 'PLAYING') {
          this.gate = obs.gateNumber;
          const best = this.allStats[this.difficulty].bestGate;
          const nearBest = best >= 3 && this.gate >= best - 2;
          sound.playGatePass(this.gate, nearBest);
          this.emitSnapshot();
        }
      }
    }

    // Collision check
    if (this.state === 'TITLE') {
      // Keep demo alive smoothly
      if (this.py < RAIL_TOP + BALL_R + 4) {
        this.py = RAIL_TOP + BALL_R + 4;
        this.pvy = Math.abs(this.pvy) * 0.3;
      } else if (this.py > RAIL_BOTTOM - BALL_R - 4) {
        this.py = RAIL_BOTTOM - BALL_R - 4;
        this.pvy = cfg.jumpVel * 0.85;
      }
      this.demoResetTimer += dt;
      if (this.demoResetTimer > 45) {
        this.resetWorld(true);
      }
      return false;
    }

    // Floor & ceiling rails
    if (this.py - HIT_R <= RAIL_TOP) {
      this.handleCollision(this.px, RAIL_TOP, 'Hit ceiling rail', null);
      return true;
    }
    if (this.py + HIT_R >= RAIL_BOTTOM) {
      this.handleCollision(this.px, RAIL_BOTTOM, 'Hit floor rail', null);
      return true;
    }

    // Obstacles
    for (const obs of this.obstacles) {
      if (obs.x > this.px + 120 || obs.scoreX < this.px - 120) continue;
      const eff = getObstacleEffectiveState(obs, this.simTime);

      for (const rect of eff.rects) {
        const res = circleIntersectsRect(this.px, this.py, HIT_R, rect);
        if (res.hit) {
          const missPx = res.penetration > 0 ? Math.max(1, Math.min(18, res.penetration)) : 1;
          const label = getObstacleLabel(obs.kind);
          const side =
            rect.lethalEdge === 'bottom'
              ? 'upper'
              : rect.lethalEdge === 'top'
              ? 'lower'
              : 'closed';
          this.handleCollision(res.nx, res.ny, `Clipped ${side} ${label}`, missPx);
          return true;
        }
      }

      for (const bar of eff.bars) {
        const res = circleIntersectsRotatedBar(this.px, this.py, HIT_R, bar);
        if (res.hit) {
          const missPx = Math.max(1, Math.min(18, res.penetration));
          this.handleCollision(res.nx, res.ny, 'Hit spinning bar', missPx);
          return true;
        }
      }
    }
    return false;
  }

  private stepDemoAutopilot(dt: number, _speed: number): void {
    this.demoJumpCd = Math.max(0, this.demoJumpCd - dt);
    let targetY = WORLD_H * 0.5;
    for (const obs of this.obstacles) {
      if (obs.scoreX >= this.px - 8) {
        const eff = getObstacleEffectiveState(obs, this.simTime);
        targetY = eff.centerY;
        break;
      }
    }
    if (this.py > targetY + 14 && this.pvy > -40 && this.demoJumpCd <= 0) {
      const cfg = DIFFICULTIES[this.difficulty];
      this.pvy = cfg.jumpVel * 0.92;
      this.jumpSquash = 0.22;
      this.demoJumpCd = 0.19;
    }
  }

  private handleCollision(hitX: number, hitY: number, cause: string, missPx: number | null): void {
    this.state = 'DEAD';
    this.slamming = false;
    this.deathTimestampMs = performance.now();
    this.hitstopTimer = 0.115;
    this.shakeTimer = 0.28;
    this.shakeIntensity = 9;
    this.impact = {
      x: this.px,
      y: this.py,
      hitX,
      hitY,
      age: 0,
    };

    sound.playDeath();
    clearActiveRunFlag();

    // Crisp monochrome + vermilion shard burst
    for (let i = 0; i < 20; i++) {
      const ang = (Math.PI * 2 * i) / 20 + (Math.random() - 0.5) * 0.3;
      const spd = 110 + Math.random() * 340;
      this.particles.push({
        x: this.px,
        y: this.py,
        vx: Math.cos(ang) * spd + this.pvx * 0.18,
        vy: Math.sin(ang) * spd - 60,
        size: 3 + Math.random() * 5,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 16,
        life: 0.42 + Math.random() * 0.38,
        maxLife: 0.8,
        color: i % 3 === 0 ? '#E63222' : '#141414',
      });
    }

    const s = this.allStats[this.difficulty];
    this.postMortem = recordDeath(s, {
      gate: this.gate,
      distance: Math.round(this.distance),
      durationSec: this.runTimeSec,
      cause,
      missPx,
      deathX: Math.round(this.px),
      deathY: Math.round(this.py),
      peakIps: this.peakIps,
      ghostFrames: this.ghostFrames,
    });
    saveAllStats(this.allStats);
    this.emitSnapshot();
  }

  private render(): void {
    const ctx = this.ctx;
    const w = this.viewW;
    const h = this.viewH;

    // 60% Paper drafting field
    ctx.fillStyle = '#F2F0EB';
    ctx.fillRect(0, 0, w, h);

    // Subtle micro-shake on death
    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeTimer > 0) {
      const mag = (this.shakeTimer / 0.28) * this.shakeIntensity;
      shakeX = (Math.random() * 2 - 1) * mag;
      shakeY = (Math.random() * 2 - 1) * mag;
    }

    ctx.save();
    ctx.translate(shakeX, this.offsetY + shakeY);
    ctx.scale(this.scale, this.scale);

    // Background technical millimeter grid
    this.renderDraftingGrid(ctx);

    // Subtle surface strip outside rails (crisp framing on tall displays)
    ctx.fillStyle = '#EAE7E0';
    ctx.fillRect(-40, -400, this.logicalW + 80, RAIL_TOP + 400);
    ctx.fillRect(-40, RAIL_BOTTOM, this.logicalW + 80, 600);

    // Death graveyard markers (psychological warfare)
    if (this.state !== 'TITLE') {
      this.renderDeathGraveyard(ctx);
    }

    // Personal best vertical hairline flag
    if (this.state !== 'TITLE' && this.bestLineX > 200 && this.allStats[this.difficulty].bestGate > 0) {
      const sx = this.bestLineX - this.camX;
      if (sx > -40 && sx < this.logicalW + 40) {
        ctx.save();
        ctx.strokeStyle = 'rgba(230, 50, 34, 0.55)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.moveTo(sx, RAIL_TOP);
        ctx.lineTo(sx, RAIL_BOTTOM);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#E63222';
        ctx.font = '600 11px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`BEST ${this.allStats[this.difficulty].bestGate}`, sx, RAIL_TOP - 8);
        ctx.restore();
      }
    }

    // Personal best ghost runner
    if (this.state === 'PLAYING' || this.state === 'DEAD') {
      this.renderBestGhost(ctx);
    }

    // Obstacles
    this.renderObstacles(ctx);

    // Top & bottom obsidian rails with razor vermilion lethal edge
    ctx.fillStyle = '#141414';
    ctx.fillRect(-40, RAIL_TOP - 10, this.logicalW + 80, 10);
    ctx.fillRect(-40, RAIL_BOTTOM, this.logicalW + 80, 10);
    ctx.fillStyle = '#E63222';
    ctx.fillRect(-40, RAIL_TOP, this.logicalW + 80, 2);
    ctx.fillRect(-40, RAIL_BOTTOM - 2, this.logicalW + 80, 2);

    // Gate stencil numbers on top rail
    this.renderGateNumbers(ctx);

    // Player trail + ball
    this.renderTrail(ctx);
    if (this.state !== 'DEAD') {
      this.renderPlayerBall(ctx);
    }

    // Particles
    for (const p of this.particles) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x - this.camX, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size * 0.5, -p.size * 0.5, p.size, p.size);
      ctx.restore();
    }

    // Exact collision impact ring on death
    if (this.impact && this.state === 'DEAD') {
      this.renderImpactMark(ctx, this.impact);
    }

    ctx.restore();

    // Subtle new-best hairline edge flash
    if (this.bestFlashAge < 0.45) {
      const alpha = (1 - this.bestFlashAge / 0.45) * 0.16;
      ctx.fillStyle = `rgba(230, 50, 34, ${alpha.toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
    }

    // Mild wash on title screen so title typography reads effortlessly
    if (this.state === 'TITLE') {
      ctx.fillStyle = 'rgba(242, 240, 235, 0.58)';
      ctx.fillRect(0, 0, w, h);
    }
  }

  private renderDraftingGrid(ctx: CanvasRenderingContext2D): void {
    const minor = 27;
    const major = minor * 5;
    const scrollX = this.camX * 0.35;

    ctx.beginPath();
    ctx.strokeStyle = 'rgba(20, 20, 20, 0.042)';
    ctx.lineWidth = 1;
    const startMinorX = -(scrollX % minor);
    for (let x = startMinorX; x < this.logicalW; x += minor) {
      const rx = Math.round(x) + 0.5;
      ctx.moveTo(rx, RAIL_TOP);
      ctx.lineTo(rx, RAIL_BOTTOM);
    }
    for (let y = RAIL_TOP; y <= RAIL_BOTTOM; y += minor) {
      const ry = Math.round(y) + 0.5;
      ctx.moveTo(0, ry);
      ctx.lineTo(this.logicalW, ry);
    }
    ctx.stroke();

    ctx.beginPath();
    ctx.strokeStyle = 'rgba(20, 20, 20, 0.08)';
    const startMajorX = -(scrollX % major);
    for (let x = startMajorX; x < this.logicalW; x += major) {
      const rx = Math.round(x) + 0.5;
      ctx.moveTo(rx, RAIL_TOP);
      ctx.lineTo(rx, RAIL_BOTTOM);
    }
    ctx.stroke();
  }

  private renderDeathGraveyard(ctx: CanvasRenderingContext2D): void {
    const markers = this.allStats[this.difficulty].deathMarkers;
    if (markers.length === 0) return;

    for (const m of markers) {
      const sx = m.x - this.camX;
      if (sx < -20 || sx > this.logicalW + 20) continue;
      ctx.save();
      ctx.strokeStyle = m.isChoke ? 'rgba(230, 50, 34, 0.72)' : 'rgba(20, 20, 20, 0.32)';
      ctx.lineWidth = m.isChoke ? 2 : 1.5;
      const r = m.isChoke ? 6 : 4.5;
      ctx.beginPath();
      ctx.moveTo(sx - r, m.y - r);
      ctx.lineTo(sx + r, m.y + r);
      ctx.moveTo(sx + r, m.y - r);
      ctx.lineTo(sx - r, m.y + r);
      ctx.stroke();
      ctx.restore();
    }
  }

  private renderBestGhost(ctx: CanvasRenderingContext2D): void {
    const ghost = this.allStats[this.difficulty].bestGhost;
    if (!ghost || ghost.length < 2) return;

    // Sample ghost at current runTimeSec
    const idx = Math.floor(this.runTimeSec / 0.045);
    if (idx >= ghost.length) return;
    const g = ghost[idx];
    const gx = g.x - this.camX;
    if (gx < -40 || gx > this.logicalW + 40) return;

    ctx.save();
    ctx.strokeStyle = 'rgba(20, 20, 20, 0.28)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.arc(gx, g.y, BALL_R, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(20, 20, 20, 0.38)';
    ctx.font = '500 9px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('PB', gx, g.y - BALL_R - 5);
    ctx.restore();
  }

  private renderObstacles(ctx: CanvasRenderingContext2D): void {
    for (const obs of this.obstacles) {
      if (obs.scoreX < this.camX - 80 || obs.triggerX > this.camX + this.logicalW + 80) continue;
      const eff = getObstacleEffectiveState(obs, this.simTime);

      // Telegraph guides behind monoliths
      if (obs.kind === 'shutter') {
        const cx = obs.x + obs.width * 0.5 - this.camX;
        ctx.strokeStyle = 'rgba(20, 20, 20, 0.16)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(cx, RAIL_TOP);
        ctx.lineTo(cx, RAIL_BOTTOM);
        ctx.stroke();
      } else if (obs.kind === 'bait' && !obs.triggered) {
        const tx = obs.triggerX - this.camX;
        ctx.save();
        ctx.strokeStyle = 'rgba(230, 50, 34, 0.45)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(tx, RAIL_TOP + 2);
        ctx.lineTo(tx, RAIL_BOTTOM - 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // Tiny directional arrow pointing which way the gate will snap
        const ox = obs.x + obs.width * 0.5 - this.camX;
        const dir = obs.baitShift < 0 ? -1 : 1;
        const ay = eff.centerY + dir * (obs.gap * 0.5 - 12);
        ctx.fillStyle = '#E63222';
        ctx.beginPath();
        ctx.moveTo(ox, ay + dir * 7);
        ctx.lineTo(ox - 6, ay - dir * 2);
        ctx.lineTo(ox + 6, ay - dir * 2);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // Draw solid obstacle rects
      for (const rect of eff.rects) {
        const sx = rect.x - this.camX;
        ctx.fillStyle = rect.lethalEdge === 'all' ? '#E63222' : '#141414';
        ctx.fillRect(sx, rect.y, rect.w, rect.h);

        // Razor vermilion bevels on lethal edges
        if (rect.h > 2) {
          ctx.fillStyle = '#E63222';
          if (rect.lethalEdge === 'bottom') {
            ctx.fillRect(sx, rect.y + rect.h - 3, rect.w, 3);
          } else if (rect.lethalEdge === 'top') {
            ctx.fillRect(sx, rect.y, rect.w, 3);
          }
        }
      }

      // Pulse timing progress bar right along the frame
      if (obs.kind === 'pulse' && eff.pulseState) {
        const sx = obs.x + obs.width * 0.5 - this.camX;
        const barH = 44;
        const barY = RAIL_TOP + 14;
        ctx.fillStyle = '#EAE7E0';
        ctx.fillRect(sx - 3, barY, 6, barH);
        ctx.fillStyle = eff.pulseState.open ? '#141414' : '#E63222';
        const fillH = Math.max(0, barH * (1 - eff.pulseState.progress));
        ctx.fillRect(sx - 3, barY + (barH - fillH), 6, fillH);
      }

      // Piston mechanical tension lines
      if (obs.kind === 'piston' && eff.pistonRatio !== undefined) {
        const sx = obs.x + obs.width * 0.5 - this.camX;
        const warn = eff.pistonRatio > 0.05;
        ctx.strokeStyle = warn ? '#E63222' : 'rgba(20, 20, 20, 0.25)';
        ctx.lineWidth = warn ? 2 : 1;
        ctx.beginPath();
        ctx.moveTo(sx - 6, eff.centerY);
        ctx.lineTo(sx + 6, eff.centerY);
        ctx.stroke();
      }

      // Rotating crossbars
      for (const bar of eff.bars) {
        ctx.save();
        ctx.translate(bar.cx - this.camX, bar.cy);
        ctx.rotate(bar.angle);
        ctx.fillStyle = '#141414';
        ctx.fillRect(-bar.length * 0.5, -bar.thickness * 0.5, bar.length, bar.thickness);
        // Vermilion lethal tip caps
        ctx.fillStyle = '#E63222';
        ctx.fillRect(-bar.length * 0.5, -bar.thickness * 0.5, 8, bar.thickness);
        ctx.fillRect(bar.length * 0.5 - 8, -bar.thickness * 0.5, 8, bar.thickness);
        // Center pivot pin
        ctx.fillStyle = '#F2F0EB';
        ctx.beginPath();
        ctx.arc(0, 0, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  private renderGateNumbers(ctx: CanvasRenderingContext2D): void {
    ctx.font = '600 10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    for (const obs of this.obstacles) {
      const cx = obs.x + obs.width * 0.5 - this.camX;
      if (cx < -30 || cx > this.logicalW + 30) continue;
      ctx.fillStyle = obs.passed ? 'rgba(20, 20, 20, 0.35)' : '#141414';
      ctx.fillText(String(obs.gateNumber).padStart(2, '0'), cx, RAIL_TOP - 15);
    }
  }

  private renderTrail(ctx: CanvasRenderingContext2D): void {
    if (this.trail.length < 2) return;
    for (let i = 1; i < this.trail.length; i++) {
      const t0 = this.trail[i - 1];
      const t1 = this.trail[i];
      const ratio = i / this.trail.length;
      ctx.strokeStyle = t1.slam
        ? `rgba(230, 50, 34, ${(ratio * 0.55).toFixed(3)})`
        : `rgba(20, 20, 20, ${(ratio * 0.24).toFixed(3)})`;
      ctx.lineWidth = Math.max(1, ratio * BALL_R * 1.1);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(t0.x - this.camX, t0.y);
      ctx.lineTo(t1.x - this.camX, t1.y);
      ctx.stroke();
    }
  }

  private renderPlayerBall(ctx: CanvasRenderingContext2D): void {
    const sx = this.px - this.camX;
    const sy = this.py;

    ctx.save();
    ctx.translate(sx, sy);

    // Subtle velocity squash & stretch
    const stretchX = 1 + this.jumpSquash * 0.36;
    const stretchY = 1 - this.jumpSquash * 0.32;
    ctx.scale(stretchX, stretchY);

    ctx.fillStyle = this.slamming ? '#E63222' : '#141414';
    ctx.beginPath();
    ctx.arc(0, 0, BALL_R, 0, Math.PI * 2);
    ctx.fill();

    // Inner precision crosshair ring
    ctx.strokeStyle = '#F2F0EB';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, BALL_R * 0.44, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }

  private renderImpactMark(ctx: CanvasRenderingContext2D, mark: ImpactMark): void {
    const hx = mark.hitX - this.camX;
    const hy = mark.hitY;
    const t = Math.min(1, mark.age / 0.35);
    const ringR = 10 + t * 28;

    ctx.save();
    ctx.strokeStyle = '#E63222';
    ctx.lineWidth = 2;
    ctx.globalAlpha = Math.max(0.35, 1 - t * 0.55);
    ctx.beginPath();
    ctx.arc(hx, hy, ringR, 0, Math.PI * 2);
    ctx.stroke();

    // Crisp crosshair
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(hx - 14, hy);
    ctx.lineTo(hx + 14, hy);
    ctx.moveTo(hx, hy - 14);
    ctx.lineTo(hx, hy + 14);
    ctx.stroke();
    ctx.restore();
  }

  private emitSnapshot(): void {
    const cfg = DIFFICULTIES[this.difficulty];
    const s = this.allStats[this.difficulty];
    const speedPct = Math.round((this.pvx / cfg.baseSpeed) * 100);
    this.onSnapshot({
      state: this.state,
      difficulty: this.difficulty,
      gate: this.gate,
      bestGate: s.bestGate,
      attempts: s.attempts,
      deaths: s.deaths,
      rageQuits: s.rageQuits,
      totalTimeSec: s.totalTimeSec + (this.state === 'PLAYING' ? this.runTimeSec : 0),
      runTimeSec: this.runTimeSec,
      tilt: s.currentTilt,
      tiltLabel: getTiltLabel(s.currentTilt),
      speedPct,
      slamming: this.slamming,
      muted: this.allStats.muted,
      postMortem: this.postMortem,
      stats: { ...s },
      abandonNotice: this.abandonNotice,
    });
  }
}

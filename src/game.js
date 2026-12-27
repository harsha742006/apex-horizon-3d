// Stage 5C — Core Race State Machine, Bulletproof Guardrail Wall Solver & Progression
// Manages Endless Horizon (checkpoints + infinite origin-safe streaming),
// Grand Horizon Cup (6 stages, Top-3 podium gating & livery unlocks),
// Quick Race, Out-of-Bounds auto-reset with ghost i-frames, and run telemetry!

import { clamp } from './core/math.js';
import { CUP_STAGES, applyCupResult } from './config/modes.js';
import { storage } from './core/storage.js';

export class RaceSessionController {
  constructor(save) {
    this.save = save;
    this.mode = 'endless';     // 'endless' | 'cup' | 'quick'
    this.cupStageIdx = 0;
    this.targetDistanceM = 0;  // 0 = infinite
    this.timeLeft = 40;
    this.elapsedSec = 0;
    this.distanceM = 0;
    this.nextCheckpointM = 650;
    this.checkpointsCleared = 0;
    this.finished = false;
    this.outcome = null;       // 'finish' | 'timeout' | null
    this.lastRank = 9;
    this.overtakes = 0;
    this.topSpeedKmh = 0;
    this.driftMeters = 0;
    this.draftSeconds = 0;
    this.bestSplitSec = null;
    this.lastCheckpointTime = 0;
    this.ghostTimer = 0;       // brief i-frames after road auto-reset
    this.continueUsed = false;
    this.weatherSurvived = new Set(['summer']);
    this.newlyUnlocked = { stage: null, liveries: [] };
  }

  start({ mode = 'endless', cupStageIdx = 0, quickDistanceM = 2400 } = {}) {
    this.mode = mode;
    this.cupStageIdx = clamp(cupStageIdx, 0, CUP_STAGES.length - 1);
    this.elapsedSec = 0;
    this.distanceM = 0;
    this.checkpointsCleared = 0;
    this.finished = false;
    this.outcome = null;
    this.lastRank = 9;
    this.overtakes = 0;
    this.topSpeedKmh = 0;
    this.driftMeters = 0;
    this.draftSeconds = 0;
    this.bestSplitSec = null;
    this.lastCheckpointTime = 0;
    this.ghostTimer = 0;
    this.continueUsed = false;
    this.weatherSurvived = new Set();
    this.newlyUnlocked = { stage: null, liveries: [] };

    if (mode === 'endless') {
      this.targetDistanceM = 0;
      this.timeLeft = 40;
      this.nextCheckpointM = 650;
    } else if (mode === 'cup') {
      const st = CUP_STAGES[this.cupStageIdx];
      this.targetDistanceM = st.distanceM;
      this.timeLeft = st.timeLimitSec;
      this.nextCheckpointM = 999999;
    } else {
      this.targetDistanceM = quickDistanceM;
      this.timeLeft = 95;
      this.nextCheckpointM = 999999;
    }
  }

  // Bulletproof guardrail & hillside containment solver:
  // Cancels ALL outward velocity perpendicular to the highway, deflects yaw smoothly
  // along road tangent, keeps Y locked to road deck, and triggers sparks/bump!
  // Returns { hitBarrier, side, forceReset }
  enforceTrackBounds(car, rq) {
    const barrierHalf = rq.halfWidth + 0.95; // steel rail inside the visible posts!
    const absLat = Math.abs(rq.lateral);

    // Extreme safety fallback: if car somehow ever escaped way off-track, instant clean reset!
    if (absLat > rq.halfWidth + 6.5 || !Number.isFinite(car.position[0]) || !Number.isFinite(car.position[1])) {
      const roadYaw = Math.atan2(-rq.tangent[0], -rq.tangent[2]);
      car.reset([rq.centerX, rq.centerY, rq.centerZ], roadYaw);
      car.forwardSpeed = 12;
      this.ghostTimer = 2.0;
      return { hitBarrier: true, side: Math.sign(rq.lateral || 1), forceReset: true };
    }

    if (absLat > barrierHalf) {
      const side = Math.sign(rq.lateral || 1);
      // 1. Clamp XZ strictly inside the highway deck (zero clipping into buildings or mountains!)
      const safeLat = side * (barrierHalf - 0.14);
      car.position[0] = rq.centerX + rq.right[0] * safeLat;
      car.position[2] = rq.centerZ + rq.right[2] * safeLat;
      car.position[1] = rq.roadY;

      // 2. Cancel outward lateral velocity & deflect gently along highway tangent
      const roadYaw = Math.atan2(-rq.tangent[0], -rq.tangent[2]);
      let yawErr = roadYaw - car.yaw;
      while (yawErr > Math.PI) yawErr -= Math.PI * 2;
      while (yawErr < -Math.PI) yawErr += Math.PI * 2;
      car.yaw += yawErr * 0.42;
      car.yawRate *= 0.25;
      car.lateralSpeed = -side * Math.max(0.8, Math.abs(car.lateralSpeed) * 0.22);
      car.forwardSpeed *= 0.93;
      car.velocity[0] = -Math.sin(car.yaw) * car.forwardSpeed;
      car.velocity[2] = -Math.cos(car.yaw) * car.forwardSpeed;
      car.velocity[1] = 0;
      car.grounded = true;

      return { hitBarrier: true, side, forceReset: false };
    }

    return { hitBarrier: false, side: 0, forceReset: false };
  }

  grantContinueBonus() {
    if (this.continueUsed || this.mode !== 'endless') return false;
    this.continueUsed = true;
    this.timeLeft = 28;
    this.finished = false;
    this.outcome = null;
    this.ghostTimer = 2.0;
    return true;
  }

  update(dt, car, rank, weather, onEvent = () => {}) {
    if (this.finished) return this.getSummary(rank);

    this.elapsedSec += dt;
    this.timeLeft = Math.max(0, this.timeLeft - dt);
    this.ghostTimer = Math.max(0, this.ghostTimer - dt);
    this.weatherSurvived.add(weather);

    const newDist = Math.max(this.distanceM, Math.max(0, -car.position[2]));
    const dDist = newDist - this.distanceM;
    this.distanceM = newDist;

    if (car.speedKmh > this.topSpeedKmh) this.topSpeedKmh = car.speedKmh;
    if (car.isDrifting) this.driftMeters += dDist;
    if (car.draftFactor > 0.15) this.draftSeconds += dt;

    if (rank < this.lastRank) {
      this.overtakes += this.lastRank - rank;
      onEvent('overtake', { rank });
    }
    this.lastRank = rank;

    // Endless Horizon checkpoints
    if (this.mode === 'endless' && this.distanceM >= this.nextCheckpointM) {
      const split = this.elapsedSec - this.lastCheckpointTime;
      if (this.bestSplitSec === null || split < this.bestSplitSec) this.bestSplitSec = split;
      this.lastCheckpointTime = this.elapsedSec;
      this.checkpointsCleared++;
      const bonus = Math.max(15, 22 - Math.floor(this.checkpointsCleared / 3));
      this.timeLeft += bonus;
      this.nextCheckpointM += 650;
      onEvent('checkpoint', { bonus, count: this.checkpointsCleared });
    }

    // Cup / Quick finish line
    if (this.targetDistanceM > 0 && this.distanceM >= this.targetDistanceM) {
      this._finalize('finish', rank, weather);
      onEvent('finish', this.getSummary(rank));
    } else if (this.timeLeft <= 0) {
      this._finalize('timeout', rank, weather);
      onEvent('timeout', this.getSummary(rank));
    }

    return this.getSummary(rank);
  }

  _finalize(outcome, rank, weather) {
    this.finished = true;
    this.outcome = outcome;
    this.save.totalRaces = (this.save.totalRaces || 0) + 1;
    const distKm = Number((this.distanceM / 1000).toFixed(2));
    if (distKm > (this.save.bestDistanceKm || 0)) this.save.bestDistanceKm = distKm;
    if (this.topSpeedKmh > (this.save.bestSpeedKmh || 0)) this.save.bestSpeedKmh = Math.round(this.topSpeedKmh);
    this.save.weatherRecords[weather] = Math.max(this.save.weatherRecords[weather] || 0, distKm);

    if (this.mode === 'cup' && outcome === 'finish') {
      const res = applyCupResult(this.save, this.cupStageIdx, rank);
      this.newlyUnlocked = { stage: res.newlyUnlockedStage, liveries: res.unlockedLiveries };
    } else if (rank <= 3 && outcome === 'finish') {
      this.save.podiums = (this.save.podiums || 0) + 1;
      if (rank === 1) this.save.wins = (this.save.wins || 0) + 1;
    }
    storage.save(this.save);
  }

  getSummary(rank) {
    return {
      mode: this.mode,
      rank,
      outcome: this.outcome,
      finished: this.finished,
      timeLeft: this.timeLeft,
      elapsedSec: this.elapsedSec,
      distanceM: this.distanceM,
      distanceKm: this.distanceM / 1000,
      targetDistanceM: this.targetDistanceM,
      checkpointsCleared: this.checkpointsCleared,
      topSpeedKmh: Math.round(this.topSpeedKmh),
      avgSpeedKmh: this.elapsedSec > 1 ? Math.round((this.distanceM / this.elapsedSec) * 3.6) : 0,
      driftMeters: Math.round(this.driftMeters),
      draftSeconds: Number(this.draftSeconds.toFixed(1)),
      overtakes: this.overtakes,
      bestSplitSec: this.bestSplitSec,
      weatherSurvived: Array.from(this.weatherSurvived),
      newlyUnlocked: this.newlyUnlocked,
      canContinue: this.mode === 'endless' && this.outcome === 'timeout' && !this.continueUsed,
    };
  }
}

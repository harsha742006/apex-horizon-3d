// Systems #7, #8 & Weather Precipitation — Zero-GC Pooled Particle System
// Handles:
//   - Tire smoke / dust (Summer), water spray roostertails (Rain), thick powder plumes (Snow)
//   - Dual exhaust nitrous shock flames & shift-bang backfire pops
//   - Contact metal scrape sparks
//   - World-space falling Rain streaks & swirling Snowflakes around camera

import { quatBasis } from '../core/math.js';
import { WHEEL_MOUNTS } from '../entities/car.js';

export const MAX_PARTICLES = 900;
const FLOAT_STRIDE = 8; // [x,y,z, r,g,b,a, size]

export class PooledVFXSystem {
  constructor() {
    this.max = MAX_PARTICLES;
    this.pos = new Float32Array(this.max * 3);
    this.vel = new Float32Array(this.max * 3);
    this.col = new Float32Array(this.max * 4);
    this.life = new Float32Array(this.max);
    this.maxLife = new Float32Array(this.max);
    this.size = new Float32Array(this.max);
    this.cursor = 0;
    this.activeCount = 0;
    this.gpuData = new Float32Array(this.max * FLOAT_STRIDE);

    // Separate deterministic weather drop pool (zero GC!)
    this.weatherDrops = 420;
    this.dropPos = new Float32Array(this.weatherDrops * 3);
    for (let i = 0; i < this.weatherDrops; i++) {
      this.dropPos[i * 3] = (Math.random() - 0.5) * 48;
      this.dropPos[i * 3 + 1] = Math.random() * 22;
      this.dropPos[i * 3 + 2] = (Math.random() - 0.5) * 48;
    }
  }

  emit(x, y, z, vx, vy, vz, r, g, b, a, size, life) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.col[i * 4] = r; this.col[i * 4 + 1] = g; this.col[i * 4 + 2] = b; this.col[i * 4 + 3] = a;
    this.size[i] = size;
    this.life[i] = life;
    this.maxLife[i] = life;
  }

  emitFromCar(car, physics, rainW, snowW) {
    const b = quatBasis(car.quaternion);
    const speed = Math.abs(physics.speedKmh || 0);

    // Dual Exhaust Nitrous Shock Flames & Shift-Bang Backfire Pops (System #8)
    if (physics.nitroActive || physics.shiftBang) {
      const cyan = physics.nitroActive;
      for (const ex of [-0.36, 0.36]) {
        const px = car.position[0] + b.right[0] * ex - b.forward[0] * 2.38 + b.up[0] * 0.34;
        const py = car.position[1] + b.right[1] * ex - b.forward[1] * 2.38 + b.up[1] * 0.34;
        const pz = car.position[2] + b.right[2] * ex - b.forward[2] * 2.38 + b.up[2] * 0.34;
        this.emit(
          px, py, pz,
          -b.forward[0] * (cyan ? 9 : 6) + (Math.random() - 0.5) * 0.8,
          -b.forward[1] * 2 + 0.4,
          -b.forward[2] * (cyan ? 9 : 6) + (Math.random() - 0.5) * 0.8,
          cyan ? 0.15 : 1.0,
          cyan ? 0.96 : 0.62,
          cyan ? 1.0 : 0.14,
          0.95,
          cyan ? 0.72 : 0.55,
          cyan ? 0.14 : 0.09
        );
      }
    }

    // 4-Wheel Weather Spray / Drift Smoke / Snow Roostertails (System #7)
    if (speed > 28 && (physics.isDrifting || rainW > 0.25 || snowW > 0.25)) {
      for (let i = 0; i < 4; i++) {
        if (!physics.isDrifting && i < 2 && Math.random() > 0.45) continue;
        const w = WHEEL_MOUNTS[i];
        const px = car.position[0] + b.right[0] * w.x + b.forward[0] * (-w.z) + b.up[0] * 0.15;
        const py = car.position[1] + 0.16;
        const pz = car.position[2] + b.right[2] * w.x + b.forward[2] * (-w.z) + b.up[2] * 0.15;

        if (rainW > 0.35) {
          this.emit(px, py, pz, (Math.random() - 0.5) * 1.4, 1.4 + Math.random() * 1.5, -b.forward[2] * 2.5, 0.76, 0.86, 0.96, 0.42, 0.85, 0.36);
        } else if (snowW > 0.35) {
          this.emit(px, py, pz, (Math.random() - 0.5) * 1.8, 1.6 + Math.random() * 1.8, -b.forward[2] * 2.2, 0.94, 0.97, 1.0, 0.55, 1.05, 0.52);
        } else {
          this.emit(px, py, pz, (Math.random() - 0.5) * 1.1, 0.9 + Math.random() * 0.9, -b.forward[2] * 1.0, 0.88, 0.88, 0.86, 0.38, 0.95, 0.48);
        }
      }
    }
  }

  updateAndPack(dt, camPos, rainW, snowW) {
    let outIdx = 0;
    const g = this.gpuData;
    let alive = 0;

    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) continue;
      alive++;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const fade = this.life[i] / this.maxLife[i];
      g[outIdx++] = this.pos[i * 3];
      g[outIdx++] = this.pos[i * 3 + 1];
      g[outIdx++] = this.pos[i * 3 + 2];
      g[outIdx++] = this.col[i * 4];
      g[outIdx++] = this.col[i * 4 + 1];
      g[outIdx++] = this.col[i * 4 + 2];
      g[outIdx++] = this.col[i * 4 + 3] * fade;
      g[outIdx++] = this.size[i] * (0.75 + (1 - fade) * 0.75);
    }

    // Add world-space falling Rain / Snow precipitation around camera
    const precip = Math.max(rainW, snowW);
    if (precip > 0.05) {
      const isSnow = snowW > rainW;
      const count = Math.floor(this.weatherDrops * precip);
      for (let i = 0; i < count; i++) {
        if (outIdx + FLOAT_STRIDE > g.length) break;
        const k = i * 3;
        this.dropPos[k + 1] -= dt * (isSnow ? 3.2 : 24.0);
        this.dropPos[k] += dt * (isSnow ? Math.sin(i + this.dropPos[k + 1] * 0.5) * 1.4 : -1.8);
        if (this.dropPos[k + 1] < -2) {
          this.dropPos[k + 1] = 20;
          this.dropPos[k] = (Math.random() - 0.5) * 44;
          this.dropPos[k + 2] = (Math.random() - 0.5) * 44;
        }
        g[outIdx++] = camPos[0] + this.dropPos[k];
        g[outIdx++] = Math.max(0.2, camPos[1] - 3 + this.dropPos[k + 1]);
        g[outIdx++] = camPos[2] + this.dropPos[k + 2];
        g[outIdx++] = isSnow ? 0.94 : 0.72;
        g[outIdx++] = isSnow ? 0.97 : 0.84;
        g[outIdx++] = 1.0;
        g[outIdx++] = isSnow ? 0.88 * snowW : 0.62 * rainW;
        g[outIdx++] = isSnow ? 0.30 : 0.20;
      }
    }

    this.activeCount = alive;
    return outIdx / FLOAT_STRIDE;
  }
}

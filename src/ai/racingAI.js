// Stage 5B — Human-Like 8-Bot Racing AI
// Spline look-ahead pursuit, weather-adapted braking, side-by-side overtaking,
// active slipstream drafting, nitrous deployment, occasional micro-slides,
// fair zero-teleport pacing, and full visual/mechanical car sync!

import { clamp, damp, quatFromUpForward, quatFromYawPitchRoll, quatMultiply, quatNormalize, quatSlerp } from '../core/math.js';
import { getRivalWeatherSkill } from '../config/rivals.js';
import { syncRivalPacket } from '../entities/rivals.js';

export class RacingAIController {
  constructor(rivals) {
    this.rivals = rivals || [];
    this.weather = 'summer';
  }

  setWeather(weather) {
    this.weather = weather;
    for (const r of this.rivals) {
      r.weatherSkill = getRivalWeatherSkill(r.cfg, weather);
    }
  }

  update(dt, road, playerPos, playerSpeedMs, vfx = null, rainW = 0, snowW = 0) {
    const stepDt = clamp(dt, 0.001, 0.05);
    const weatherGrip = this.weather === 'snow' ? 0.64 : this.weather === 'rain' ? 0.84 : 1.0;

    // Track active world positions for clean collision avoidance & overtaking spacing
    const allCars = [
      { id: 'player', x: playerPos[0], z: playerPos[2], lateral: null, speed: playerSpeedMs },
      ...this.rivals.map((r) => ({ id: r.cfg.id, x: r.mesh.position[0], z: r.mesh.position[2], lateral: r.lateral, speed: r.speedMs })),
    ];

    for (let i = 0; i < this.rivals.length; i++) {
      const r = this.rivals[i];
      const traits = r.cfg.traits;
      const skill = r.weatherSkill;

      // Sample current & look-ahead road frames
      const curQ = road.queryClosest(r.mesh.position[0], r.mesh.position[2]);
      const lookZ = curQ.centerZ - clamp(22 + r.speedMs * 0.65, 22, 62);
      const lookQ = road.queryClosest(curQ.centerX, lookZ);
      const baseYaw = Math.atan2(-curQ.tangent[0], -curQ.tangent[2]);

      // Target apex line bias + occasional smooth lane shifts
      r.laneTimer -= stepDt;
      if (r.laneTimer <= 0) {
        r.laneTimer = 1.8 + ((i * 7 + Math.floor(r.s * 0.1)) % 5) * 0.65;
        const curveBias = clamp(-lookQ.curvature * 420, -4.5, 4.5);
        const apexOffset = traits.apexBias * Math.sign(lookQ.curvature || 1) * 2.2;
        const spread = ((i % 3) - 1) * 2.4;
        r.targetLateral = clamp(curveBias + apexOffset + spread * 0.65, -curQ.halfWidth + 2.1, curQ.halfWidth - 2.1);
      }

      // Collision avoidance, side-by-side overtaking & drafting check
      let draftBonus = 0;
      for (let j = 0; j < allCars.length; j++) {
        const other = allCars[j];
        if (other.id === r.cfg.id) continue;
        const dz = r.mesh.position[2] - other.z; // >0 means other is ahead
        const dx = r.mesh.position[0] - other.x;
        if (dz > 2.5 && dz < 16 && Math.abs(dx) < 2.6) {
          // Tuck in to draft briefly, then steer smoothly around slower traffic!
          draftBonus = Math.max(draftBonus, traits.draftAffinity * 0.08);
          if (dz < 11.5) {
            const dodgeDir = dx >= 0 ? 1 : -1;
            r.targetLateral = clamp(r.targetLateral + dodgeDir * 3.4 * stepDt * 3.0, -curQ.halfWidth + 2.0, curQ.halfWidth - 2.0);
          }
        }
        // Anti-stacking soft side spacing
        if (Math.abs(dz) < 5.2 && Math.abs(dx) < 2.35) {
          const push = dx >= 0 ? 1 : -1;
          r.lateral = clamp(r.lateral + push * 2.4 * stepDt, -curQ.halfWidth + 1.8, curQ.halfWidth - 1.8);
        }
      }

      // Occasional realistic micro-slide mistake on sharp wet/icy bends
      if (Math.abs(lookQ.curvature) > 0.005 && weatherGrip < 0.9 && r.mistakeTimer <= 0) {
        if (Math.random() < traits.mistakeChance * stepDt * 0.6) {
          r.mistakeTimer = 0.7;
        }
      }
      if (r.mistakeTimer > 0) r.mistakeTimer = Math.max(0, r.mistakeTimer - stepDt);

      // Weather-adapted corner speed target (matched cleanly to player torque/aero — zero unfair jumps!)
      const maxStraightMs = (56 + skill * 22) * (0.88 + weatherGrip * 0.14) * (1 + draftBonus);
      const curveAbs = Math.max(Math.abs(curQ.curvature), Math.abs(lookQ.curvature));
      const cornerFactor = clamp(1.0 - (curveAbs * 62) / Math.max(0.58, weatherGrip) * (1.15 - traits.brakeAggression * 0.25), 0.56, 1.0);
      let targetSpeed = maxStraightMs * cornerFactor;
      if (r.mistakeTimer > 0) targetSpeed *= 0.84;

      // Nitrous burst on straightaways!
      const straightEnough = curveAbs < 0.0022;
      r.nitroActive = r.speedMs > 24 && straightEnough && r.nitro > 25 && (Math.sin(r.s * 0.015 + i * 2.1) > (1.0 - traits.nitroCadence));
      if (r.nitroActive) {
        targetSpeed *= 1.12;
        r.nitro = Math.max(0, r.nitro - 24 * stepDt);
      } else {
        r.nitro = Math.min(100, r.nitro + 8.5 * stepDt);
      }

      // Smooth longitudinal accel matching player car off the line (fair wheel-to-wheel launches!)
      const accelRate = r.nitroActive ? 14.5 : 8.6 * (0.85 + skill * 0.22);
      const brakeRate = 24 * weatherGrip;
      if (r.speedMs < targetSpeed) {
        r.throttle = 1;
        r.brake = 0;
        r.speedMs = Math.min(targetSpeed, r.speedMs + accelRate * stepDt);
      } else {
        r.throttle = 0;
        r.brake = clamp((r.speedMs - targetSpeed) / 14, 0.15, 1);
        r.speedMs = Math.max(targetSpeed, r.speedMs - brakeRate * r.brake * stepDt);
      }

      // Smooth lateral pursuit along curved road frame
      const latDelta = r.targetLateral - r.lateral;
      r.lateral = damp(r.lateral, r.targetLateral, r.mistakeTimer > 0 ? 1.4 : 3.2, stepDt);
      r.lateral = clamp(r.lateral, -curQ.halfWidth + 1.7, curQ.halfWidth - 1.7);
      r.steer = clamp(latDelta * 0.16, -0.52, 0.52);

      // Advance world position along road tangent (-Z progression)
      r.s += r.speedMs * stepDt;
      const nextZ = r.mesh.position[2] - r.speedMs * stepDt;
      const nq = road.queryClosest(curQ.centerX + curQ.right[0] * r.lateral, nextZ);
      const wx = nq.centerX + nq.right[0] * r.lateral;
      const wy = nq.roadY;
      const wz = nq.centerZ + nq.right[2] * r.lateral;

      // Sync realistic Quaternion chassis orientation aligned to road slope/bank + body roll!
      const headingYaw = baseYaw + r.steer * 0.35;
      const bodyRoll = clamp(-r.steer * (r.speedMs / 55) * 0.12, -0.10, 0.10);
      const bodyPitch = r.brake > 0.2 ? -0.045 : r.nitroActive ? 0.04 : 0.015;
      const surfQ = quatFromUpForward([0, 0, 0, 1], nq.normal, [-Math.sin(headingYaw), 0, -Math.cos(headingYaw)]);
      const tiltQ = quatFromYawPitchRoll([0, 0, 0, 1], 0, bodyPitch, bodyRoll);
      const targetQ = quatNormalize([0, 0, 0, 1], quatMultiply([0, 0, 0, 1], surfQ, tiltQ));

      const m = r.mesh;
      m.position = [wx, wy, wz];
      quatSlerp(m.quaternion, m.quaternion, targetQ, 1 - Math.exp(-12 * stepDt));
      m.steerAngle = damp(m.steerAngle, r.steer, 8, stepDt);
      m.braking = r.brake > 0.18;
      m.reversing = false;
      m.headlights = true;
      m.rearWingAngle = damp(m.rearWingAngle, m.braking ? 0.38 : r.cfg.baseWingPitch, 8, stepDt);
      if (this.weather === 'rain' || this.weather === 'snow') {
        m.wipersPhase = (m.wipersPhase + (this.weather === 'rain' ? 6.0 : 3.0) * stepDt) % (Math.PI * 2);
      }

      for (let wi = 0; wi < 4; wi++) {
        m.wheelSpin[wi] = (m.wheelSpin[wi] + (r.speedMs / 0.33) * stepDt) % (Math.PI * 2);
        m.brakeGlow[wi] = clamp(m.brakeGlow[wi] + (m.braking ? 0.85 : -0.35) * stepDt, 0, 1);
      }

      // Emit rival VFX into shared pooled particle ring buffer!
      if (vfx && Math.abs(wz - playerPos[2]) < 140) {
        vfx.emitFromCar(m, {
          speedKmh: r.speedMs * 3.6,
          isDrifting: r.mistakeTimer > 0 || Math.abs(r.steer) > 0.32,
          nitroActive: r.nitroActive,
          shiftBang: false,
        }, rainW, snowW);
      }

      syncRivalPacket(r);
    }
  }
}

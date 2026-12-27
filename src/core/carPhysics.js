// Authentic Car Physics Core:
// - Pacejka-inspired lateral & longitudinal tire grip curve (combined traction circle)
// - Dynamic weight transfer (acceleration squat, brake dive, cornering body roll)
// - 4-wheel independent spring-damper suspension height solver
// - 6-speed gearbox + R, RPM/torque curve, redline rev-limiter bounce, turbo spool & Nitrous
// - Weather-reactive grip & hydroplane puddle impulses (Summer / Rain / Snow)
// - Slipstream drafting drag reduction & Assisted vs. Realistic driver assists (ABS/TCS/Stability)

import {
  clamp,
  damp,
  quatIdentity,
  quatFromYawPitchRoll,
  quatFromUpForward,
  quatMultiply,
  quatSlerp,
  quatBasis,
  quatNormalize,
} from './math.js';

export const WEATHER_PHYSICS = {
  summer: {
    id: 'summer',
    label: 'DRY',
    muLateral: 1.18,
    muLongitudinal: 1.12,
    rollingResist: 0.015,
    aeroDragMult: 1.0,
    offroadMu: 0.68,
    puddleStrength: 0,
    icePatchMu: 1.0,
  },
  rain: {
    id: 'rain',
    label: 'WET',
    muLateral: 0.86,
    muLongitudinal: 0.82,
    rollingResist: 0.022,
    aeroDragMult: 1.04,
    offroadMu: 0.52,
    puddleStrength: 1.0,
    icePatchMu: 0.92,
  },
  snow: {
    id: 'snow',
    label: 'ICE',
    muLateral: 0.60,
    muLongitudinal: 0.58,
    rollingResist: 0.030,
    aeroDragMult: 1.06,
    offroadMu: 0.44,
    puddleStrength: 0.25,
    icePatchMu: 0.68,
  },
};

export const DEFAULT_CAR_SPEC = {
  mass: 1380,            // kg
  wheelbase: 2.68,       // m
  trackWidth: 1.62,      // m
  cgHeight: 0.52,        // m
  wheelRadius: 0.34,     // m
  restSpringLen: 0.32,   // m
  springStiffness: 42000,// N/m per corner
  damperC: 4600,         // Ns/m per corner (near critical damping)
  aeroDragCoeff: 0.34,   // Cd*A proxy (realistic clean-air balance + crisp drafting slingshot)
  downforceCoeff: 0.90,  // N / (m/s)^2
  peakTorqueNm: 720,     // Peak engine torque
  idleRpm: 1100,
  redlineRpm: 8400,
  finalDrive: 3.42,
  gearRatios: [0, 3.35, 2.28, 1.66, 1.28, 1.02, 0.84], // index 0 unused; 1..6 forward
  reverseRatio: -3.20,
  maxSteerRad: 0.56,     // ~32 deg low-speed front wheel lock
  brakeForceMax: 16500,  // N total braking
  nitroForce: 6800,      // N surge
  nitroDrainPerSec: 30,
  nitroRegenPerSec: 6.5,
  topSpeedMs: 97.5,      // ~351 km/h aerodynamic/rev ceiling
};

// Pacejka-inspired Magic Formula curve: D * sin(C * atan(B * x - E * (B * x - atan(B * x))))
export function pacejkaForce(slip, B = 8.5, C = 1.65, D = 1.0, E = 0.25) {
  const bx = B * slip;
  return D * Math.sin(C * Math.atan(bx - E * (bx - Math.atan(bx))));
}

// Normalized engine torque curve vs RPM (0..1.0+)
export function engineTorqueCurve(rpm, idleRpm = 1100, redlineRpm = 8400) {
  const t = clamp((rpm - idleRpm) / (redlineRpm - idleRpm), 0, 1.05);
  // Broad modern twin-turbo band peaking around 4500–6500 RPM with slight taper near redline.
  const rise = Math.min(1, 0.42 + t * 1.15);
  const plateau = Math.exp(-Math.pow((t - 0.62) / 0.52, 2));
  const dropoff = t > 0.96 ? clamp(1 - (t - 0.96) * 4.5, 0.35, 1) : 1;
  return clamp((0.35 * rise + 0.65 * plateau) * dropoff, 0.28, 1.02);
}

export class CarPhysics {
  constructor(spec = {}) {
    this.spec = { ...DEFAULT_CAR_SPEC, ...spec };
    this.reset();
  }

  reset(pos = [0, 0, 0], yaw = 0) {
    this.position = [pos[0], pos[1], pos[2]];
    this.velocity = [0, 0, 0]; // World-space m/s
    this.yaw = yaw;
    this.yawRate = 0;          // rad/s
    this.pitch = 0;            // Chassis weight-transfer pitch (+ nose up squat, - nose down dive)
    this.roll = 0;             // Chassis body roll (+ lean right)
    this.pitchVel = 0;
    this.rollVel = 0;
    this.quaternion = quatFromYawPitchRoll(quatIdentity(), yaw, 0, 0);
    this.surfaceQuat = quatIdentity();

    this.forwardSpeed = 0;     // Local forward m/s (-Z)
    this.lateralSpeed = 0;     // Local right m/s (+X)
    this.speedKmh = 0;
    this.slipAngle = 0;        // rad
    this.isDrifting = false;
    this.isBraking = false;
    this.isReversing = false;

    this.steerAngle = 0;       // Actual front wheel angle rad
    this.longAccel = 0;        // m/s^2
    this.latAccel = 0;         // m/s^2
    this.weightTransferPitch = 0; // + squat rear, - dive nose (radians target)
    this.weightTransferRoll = 0;  // + roll right (radians target)

    // 4-wheel state: [FL, FR, RL, RR]
    this.wheelCompression = [0.5, 0.5, 0.5, 0.5]; // 0 = full droop, 1 = full bump
    this.wheelCompressionVel = [0, 0, 0, 0];
    this.wheelLoad = [0.25, 0.25, 0.25, 0.25];    // normalized fraction summing to ~1
    this.wheelSpinAngle = [0, 0, 0, 0];           // rad
    this.wheelSlip = [0, 0, 0, 0];
    this.brakeGlow = [0, 0, 0, 0];                // 0..1 rotor heat

    // Powertrain
    this.gear = 1;             // -1 = R, 1..6 forward
    this.rpm = this.spec.idleRpm;
    this.turboBoost = 0;       // 0..1 spool
    this.revLimiterCut = 0;    // s
    this.shiftCooldown = 0;    // s
    this.shiftBangTimer = 0;   // s (drives exhaust pop VFX/audio!)
    this.nitro = 100;          // 0..100
    this.nitroActive = false;

    // Aero / Draft / Weather feedback
    this.draftFactor = 0;      // 0..1
    this.hydroplaneTimer = 0;  // s
    this.hydroplanePull = 0;   // lateral impulse direction
    this.wipersPhase = 0;      // rad
    this.rearWingAngle = 0;    // rad (airbrake pitches up on heavy brake)
    this.activeGrip = WEATHER_PHYSICS.summer.muLateral;
    this.onOffroad = false;
    this.onIce = false;
    this.grounded = true;
    this.airTime = 0;
  }

  step(dt, input, env = {}, assists = {}) {
    const stepDt = clamp(dt, 0.0005, 0.05);
    const s = this.spec;
    const weatherId = env.weather || 'summer';
    const wp = WEATHER_PHYSICS[weatherId] || WEATHER_PHYSICS.summer;
    const mode = assists.realismMode === 'realistic' ? 'realistic' : 'assisted';
    const absOn = assists.abs !== undefined ? assists.abs : mode === 'assisted';
    const tcsOn = assists.tcs !== undefined ? assists.tcs : mode === 'assisted';
    const stabilityOn = assists.stability !== undefined ? assists.stability : mode === 'assisted';
    const manualGear = Boolean(assists.manualGear);

    const surfaceNormal = env.surfaceNormal || [0, 1, 0];
    const groundY = env.groundY !== undefined ? env.groundY : 0;
    const offroad = Boolean(env.offroad);
    const icePatch = Boolean(env.icePatch);
    const puddleHit = env.puddleImpulse || 0; // -1..+1 asymmetric water pull when hitting puddle
    const draft = clamp(env.draftFactor || 0, 0, 1);

    this.onOffroad = offroad;
    this.onIce = icePatch;
    this.draftFactor = draft;

    // Input extraction
    let throttle = clamp(input.throttle || 0, 0, 1);
    let brake = clamp(input.brake || 0, 0, 1);
    const steerCmd = clamp(input.steer || 0, -1, 1);
    const handbrake = Boolean(input.handbrake);
    const wantNitro = Boolean(input.nitro);

    // Trigger asymmetric hydroplane splash/yaw impulse when hitting a rain puddle at speed
    if (Math.abs(puddleHit) > 0.01 && this.forwardSpeed > 18 && wp.puddleStrength > 0) {
      this.hydroplaneTimer = Math.max(this.hydroplaneTimer, 0.42 * wp.puddleStrength);
      this.hydroplanePull = clamp(puddleHit, -1, 1);
    }
    if (this.hydroplaneTimer > 0) {
      this.hydroplaneTimer = Math.max(0, this.hydroplaneTimer - stepDt);
    }

    // Current surface friction coefficients (dry > wet > snow > ice)
    const hydroFactor = this.hydroplaneTimer > 0 ? 0.56 : 1.0;
    const iceFactor = icePatch ? wp.icePatchMu : 1.0;
    const offroadFactor = offroad ? wp.offroadMu : 1.0;
    const muLatBase = wp.muLateral * hydroFactor * iceFactor * offroadFactor;
    const muLongBase = wp.muLongitudinal * hydroFactor * iceFactor * offroadFactor;
    this.activeGrip = muLatBase;

    // ------------------------------------------------------------------
    // Steering angle with nonlinear highway precision, speed-sensitive lock & smooth centering
    // ------------------------------------------------------------------
    const speedAbs = Math.abs(this.forwardSpeed);
    const shapedSteer = Math.sign(steerCmd) * Math.pow(Math.abs(steerCmd), mode === 'assisted' ? 1.32 : 1.18);
    // Gentle counter-steer bias in Assisted mode keeps drifts cinematic and controllable on keys/touch.
    const counterSteerAssist = (mode === 'assisted' && this.grounded && speedAbs > 14 && Math.abs(this.slipAngle) > 0.14 && Math.abs(steerCmd) < 0.25)
      ? clamp(-this.slipAngle * 0.42, -0.35, 0.35)
      : 0;
    const speedSteerScale = 1 / (1 + speedAbs * 0.024);
    const targetSteer = clamp(shapedSteer + counterSteerAssist, -1, 1) * s.maxSteerRad * clamp(speedSteerScale, 0.28, 1.0);
    const steerRate = Math.abs(steerCmd) > Math.abs(this.steerAngle / s.maxSteerRad)
      ? (mode === 'assisted' ? 6.8 : 5.6)
      : (mode === 'assisted' ? 9.4 : 7.4);
    this.steerAngle = damp(this.steerAngle, targetSteer, steerRate, stepDt);

    // ------------------------------------------------------------------
    // Transmission (Auto / Manual 1..6 + R) & RPM / Torque Curve
    // ------------------------------------------------------------------
    if (this.shiftCooldown > 0) this.shiftCooldown = Math.max(0, this.shiftCooldown - stepDt);
    if (this.shiftBangTimer > 0) this.shiftBangTimer = Math.max(0, this.shiftBangTimer - stepDt);
    if (this.revLimiterCut > 0) this.revLimiterCut = Math.max(0, this.revLimiterCut - stepDt);

    if (manualGear) {
      if (input.shiftUp && this.shiftCooldown <= 0 && this.gear < 6) {
        this.gear = this.gear === -1 ? 1 : this.gear + 1;
        this.shiftCooldown = 0.2;
        if (this.rpm > s.redlineRpm * 0.72) this.shiftBangTimer = 0.18;
      } else if (input.shiftDown && this.shiftCooldown <= 0 && this.gear > -1) {
        this.gear = this.gear === 1 ? (speedAbs < 6 ? -1 : 1) : this.gear - 1;
        this.shiftCooldown = 0.2;
        this.shiftBangTimer = 0.16;
      }
    } else {
      // Smart automatic reverse switching when nearly stopped & holding brake
      if (brake > 0.2 && this.forwardSpeed < 2.2 && throttle < 0.1) {
        this.gear = -1;
      } else if (throttle > 0.15 && this.gear === -1 && this.forwardSpeed > -1.5) {
        this.gear = 1;
      }
    }

    this.isReversing = this.gear === -1;
    const activeRatio = this.gear === -1 ? Math.abs(s.reverseRatio) : s.gearRatios[clamp(this.gear, 1, 6)];
    const wheelOmega = Math.max(0, (this.isReversing ? -this.forwardSpeed : this.forwardSpeed) / s.wheelRadius);
    const wheelDrivenRpm = (wheelOmega * 60 / (Math.PI * 2)) * activeRatio * s.finalDrive;
    const targetRpm = Math.max(s.idleRpm + throttle * 950, wheelDrivenRpm);
    const rpmLambda = this.shiftCooldown > 0 ? 22 : 16; // Crisp clutch engagement during shifts
    this.rpm = damp(this.rpm, clamp(targetRpm, s.idleRpm, s.redlineRpm + 260), rpmLambda, stepDt);

    // Automatic gear shifts matched to torque bands
    if (!manualGear && this.gear >= 1 && this.shiftCooldown <= 0) {
      const upshiftRpm = throttle > 0.7 ? s.redlineRpm * 0.93 : s.redlineRpm * 0.76;
      const downshiftRpm = s.redlineRpm * 0.44;
      if (this.gear < 6 && this.rpm >= upshiftRpm && this.forwardSpeed > 6) {
        this.gear += 1;
        this.shiftCooldown = 0.24;
        this.shiftBangTimer = 0.18;
      } else if (this.gear > 1 && this.rpm <= downshiftRpm) {
        this.gear -= 1;
        this.shiftCooldown = 0.22;
      }
    }

    // Rev-limiter bounce at redline
    if (this.rpm >= s.redlineRpm && this.gear === 6 && throttle > 0.5) {
      this.revLimiterCut = 0.08;
      this.rpm = s.redlineRpm - 180;
    }

    // Turbo spool & Nitrous boost
    const targetBoost = throttle > 0.3 ? clamp((this.rpm - 2600) / 4200, 0, 1) * throttle : 0;
    this.turboBoost = damp(this.turboBoost, targetBoost, targetBoost > this.turboBoost ? 3.8 : 7.5, stepDt);

    this.nitroActive = wantNitro && this.nitro > 2 && !this.isReversing && throttle > 0.05;
    if (this.nitroActive) {
      this.nitro = Math.max(0, this.nitro - s.nitroDrainPerSec * stepDt);
    } else {
      const driftRegen = this.isDrifting ? 14 : 0;
      const draftRegen = draft * 12;
      this.nitro = Math.min(100, this.nitro + (s.nitroRegenPerSec + driftRegen + draftRegen) * stepDt);
    }

    // ------------------------------------------------------------------
    // Longitudinal Forces (Engine Drive, Brake, Aero Drag, Downforce, Draft)
    // ------------------------------------------------------------------
    const torqueMult = engineTorqueCurve(this.rpm, s.idleRpm, s.redlineRpm);
    const revCutMult = this.revLimiterCut > 0 ? 0.15 : 1.0;
    const boostMult = 1 + this.turboBoost * 0.18;
    const effectiveThrottle = this.isReversing ? brake : throttle;
    const effectiveBrake = this.isReversing ? throttle : brake;

    let driveForce = 0;
    if (effectiveThrottle > 0.01) {
      const engineTorque = s.peakTorqueNm * torqueMult * boostMult * revCutMult * effectiveThrottle;
      driveForce = (engineTorque * activeRatio * s.finalDrive * 0.91) / s.wheelRadius;
      if (this.isReversing) driveForce = -Math.min(driveForce, 9500);
    }
    if (this.nitroActive) {
      driveForce += s.nitroForce;
    }

    // Downforce increases vertical tire load at speed (real traction scaling!)
    const downforce = s.downforceCoeff * speedAbs * speedAbs;
    const totalNormalLoad = s.mass * 9.81 + downforce;

    // Combined traction-circle tire longitudinal cap (smoothed low-speed slip blend)
    const rawSlipAngle = speedAbs > 1.5
      ? Math.atan2(this.lateralSpeed, Math.max(2.5, speedAbs))
      : 0;
    this.slipAngle = damp(this.slipAngle, rawSlipAngle, 14, stepDt);
    const slipAngleApprox = this.slipAngle;
    const latDemand = clamp(Math.abs(slipAngleApprox) / 0.35, 0, 1);
    const availableLongCap = totalNormalLoad * muLongBase * Math.sqrt(Math.max(0.28, 1 - 0.55 * latDemand * latDemand));

    // Traction Control System (TCS) modulates wheelspin gently in low grip
    if (tcsOn && Math.abs(driveForce) > availableLongCap * 0.98) {
      driveForce = Math.sign(driveForce) * availableLongCap * 0.96;
    } else {
      driveForce = clamp(driveForce, -availableLongCap, availableLongCap);
    }

    // Braking & ABS
    let brakeForce = 0;
    this.isBraking = effectiveBrake > 0.05 && speedAbs > 0.8 && !this.isReversing;
    if (this.isBraking || handbrake) {
      const rawBrake = s.brakeForceMax * Math.max(effectiveBrake, handbrake ? 0.65 : 0);
      const brakeCap = totalNormalLoad * muLongBase * (absOn ? 1.02 : 0.88);
      brakeForce = -Math.sign(this.forwardSpeed || 1) * Math.min(rawBrake, brakeCap);
    }

    // Slipstream drafting lowers aerodynamic drag up to 36% for exhilarating slingshot overtakes!
    const effectiveDragMult = wp.aeroDragMult * (1 - draft * 0.36);
    const aeroDrag = -Math.sign(this.forwardSpeed) * s.aeroDragCoeff * effectiveDragMult * this.forwardSpeed * this.forwardSpeed;
    const rollingDrag = -this.forwardSpeed * totalNormalLoad * wp.rollingResist * 0.05;

    // Gravity along chassis forward slope
    const forwardVec = quatBasis(this.quaternion).forward;
    const slopeGravity = -s.mass * 9.81 * clamp(forwardVec[1], -0.45, 0.45) * 0.55;

    const netLongForce = this.grounded
      ? (driveForce + brakeForce + aeroDrag + rollingDrag + slopeGravity)
      : aeroDrag * 0.7;

    this.longAccel = netLongForce / s.mass;
    this.forwardSpeed += this.longAccel * stepDt;

    // Soft top-speed ceiling (higher with nitrous + drafting!)
    const maxForward = s.topSpeedMs * (this.nitroActive ? 1.12 : 1.0) * (1 + draft * 0.08);
    this.forwardSpeed = clamp(this.forwardSpeed, -18, maxForward);
    if (Math.abs(this.forwardSpeed) < 0.12 && effectiveThrottle < 0.05 && effectiveBrake > 0.05) {
      this.forwardSpeed = 0;
    }

    // ------------------------------------------------------------------
    // Pacejka Lateral Tire Grip, Cornering Yaw & Hydroplane Pull
    // ------------------------------------------------------------------
    const frontSlip = speedAbs > 1.2
      ? this.steerAngle - Math.atan2(this.lateralSpeed + this.yawRate * s.wheelbase * 0.5, Math.max(2.0, speedAbs))
      : 0;
    const rearSlip = speedAbs > 1.2
      ? -Math.atan2(this.lateralSpeed - this.yawRate * s.wheelbase * 0.5, Math.max(2.0, speedAbs))
      : 0;

    // Combined traction circle reduces lateral grip while heavily accelerating/braking
    const longUsage = clamp(Math.abs(driveForce + brakeForce) / Math.max(1, totalNormalLoad * muLongBase), 0, 1);
    const latCircleFactor = Math.sqrt(Math.max(0.26, 1 - 0.58 * longUsage * longUsage));

    const handbrakeRearMult = handbrake ? 0.46 : 1.0;
    const frontNormLoad = totalNormalLoad * clamp(0.5 - this.weightTransferPitch * 2.2, 0.34, 0.68);
    const rearNormLoad = totalNormalLoad - frontNormLoad;

    const frontLatForce = pacejkaForce(frontSlip, 7.6, 1.55, muLatBase * latCircleFactor, 0.2) * frontNormLoad;
    const rearLatForce = pacejkaForce(rearSlip, 8.2, 1.60, muLatBase * latCircleFactor * handbrakeRearMult, 0.25) * rearNormLoad;

    // Hydroplane puddle asymmetric tug
    const hydroForce = this.hydroplaneTimer > 0
      ? this.hydroplanePull * s.mass * 5.8 * (this.hydroplaneTimer / 0.42)
      : 0;

    const totalLatForce = this.grounded ? (frontLatForce + rearLatForce + hydroForce) : 0;
    this.latAccel = totalLatForce / s.mass;

    if (this.grounded) {
      // Bicycle-model rotational yaw moment with angular damping
      const yawInertia = s.mass * 2.15;
      const yawTorque = frontLatForce * (s.wheelbase * 0.48) - rearLatForce * (s.wheelbase * 0.52) + hydroForce * 0.35;
      const yawDamp = stabilityOn ? 4.4 : 2.1;
      this.yawRate += ((yawTorque / yawInertia) - this.yawRate * yawDamp * 0.6) * stepDt;

      // Subtle low-speed steer kinesthetics so parking/turn-in feels crisp
      if (speedAbs > 0.4 && speedAbs < 16) {
        const kinYaw = (this.forwardSpeed / s.wheelbase) * Math.tan(this.steerAngle);
        this.yawRate = damp(this.yawRate, kinYaw, 6.0, stepDt);
      }

      // Stability assist tames snap-oversteer while preserving fun controllable drifts
      if (stabilityOn && !handbrake && Math.abs(this.slipAngle) > 0.36) {
        this.lateralSpeed = damp(this.lateralSpeed, 0, 2.8, stepDt);
      }

      this.lateralSpeed += (this.latAccel - this.yawRate * this.forwardSpeed) * stepDt;
      if (speedAbs < 0.8 && Math.abs(steerCmd) < 0.05) {
        this.lateralSpeed = damp(this.lateralSpeed, 0, 8.0, stepDt);
      }
      this.lateralSpeed = clamp(this.lateralSpeed, -28, 28);
      this.yaw += this.yawRate * stepDt;
    }

    this.isDrifting = this.grounded && speedAbs > 12 && (Math.abs(this.slipAngle) > 0.16 || (handbrake && Math.abs(steerCmd) > 0.25));

    // Convert local forward/lateral velocity to world-space velocity
    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);
    // Forward (-Z rotated by yaw around +Y) = (-sinY, 0, -cosY); Right (+X rotated) = (cosY, 0, -sinY)
    this.velocity[0] = -sinY * this.forwardSpeed + cosY * this.lateralSpeed;
    this.velocity[2] = -cosY * this.forwardSpeed - sinY * this.lateralSpeed;

    // Vertical gravity & ground contact
    this.position[0] += this.velocity[0] * stepDt;
    this.position[2] += this.velocity[2] * stepDt;
    this.velocity[1] -= 9.81 * stepDt;
    this.position[1] += this.velocity[1] * stepDt;

    if (this.position[1] <= groundY) {
      if (!this.grounded && this.velocity[1] < -3.0) {
        // Compress all 4 corners on landing!
        const impact = clamp(-this.velocity[1] * 0.12, 0.1, 0.48);
        for (let i = 0; i < 4; i++) {
          this.wheelCompression[i] = clamp(this.wheelCompression[i] + impact, 0, 1);
        }
      }
      this.position[1] = groundY;
      this.velocity[1] = 0;
      this.grounded = true;
      this.airTime = 0;
    } else {
      this.grounded = false;
      this.airTime += stepDt;
    }

    // ------------------------------------------------------------------
    // Dynamic Weight Transfer (Squat on accel, Dive on brake, Roll on turn)
    // ------------------------------------------------------------------
    // Positive weightTransferPitch = rear squat / nose UP (+pitch).
    // Negative weightTransferPitch = nose DIVE / rear UP (-pitch).
    this.weightTransferPitch = clamp((this.longAccel * s.cgHeight) / (s.wheelbase * 9.81) * 0.24, -0.075, 0.068);
    // Positive latAccel (turning right) rolls chassis slightly left/right visibly.
    this.weightTransferRoll = clamp((-this.latAccel * s.cgHeight) / (s.trackWidth * 9.81) * 0.34, -0.105, 0.105);

    // Near-critically damped 2nd-order spring for crisp chassis pitch/roll (zero pogo-stick bounce)
    const springK = 34.0;
    const dampD = 11.4; // damping ratio ζ ≈ 0.98 (tight, grounded GT feel)
    this.pitchVel += ((this.weightTransferPitch - this.pitch) * springK - this.pitchVel * dampD) * stepDt;
    this.pitch = clamp(this.pitch + this.pitchVel * stepDt, -0.11, 0.11);

    this.rollVel += ((this.weightTransferRoll - this.roll) * springK - this.rollVel * dampD) * stepDt;
    this.roll = clamp(this.roll + this.rollVel * stepDt, -0.14, 0.14);

    // Defensive NaN guard for absolute physics stability
    if (!Number.isFinite(this.forwardSpeed)) this.forwardSpeed = 0;
    if (!Number.isFinite(this.lateralSpeed)) this.lateralSpeed = 0;
    if (!Number.isFinite(this.yaw)) this.yaw = 0;
    if (!Number.isFinite(this.yawRate)) this.yawRate = 0;

    // 4-wheel suspension spring-damper height & normalized load transfer
    const targetComp = [
      clamp(0.5 - this.pitch * 3.2 - this.roll * 2.8, 0.08, 0.96), // FL
      clamp(0.5 - this.pitch * 3.2 + this.roll * 2.8, 0.08, 0.96), // FR
      clamp(0.5 + this.pitch * 3.2 - this.roll * 2.8, 0.08, 0.96), // RL
      clamp(0.5 + this.pitch * 3.2 + this.roll * 2.8, 0.08, 0.96), // RR
    ];
    const bumpOffset = env.wheelOffsets || [0, 0, 0, 0];
    let loadSum = 0;
    for (let i = 0; i < 4; i++) {
      const target = clamp(targetComp[i] + bumpOffset[i], 0.05, 0.98);
      const accel = (target - this.wheelCompression[i]) * 110 - this.wheelCompressionVel[i] * 17.5;
      this.wheelCompressionVel[i] += accel * stepDt;
      this.wheelCompression[i] = clamp(this.wheelCompression[i] + this.wheelCompressionVel[i] * stepDt, 0, 1);
      this.wheelLoad[i] = Math.max(0.05, this.wheelCompression[i]);
      loadSum += this.wheelLoad[i];

      // Spin angle & brake rotor glow
      this.wheelSpinAngle[i] = (this.wheelSpinAngle[i] + (this.forwardSpeed / s.wheelRadius) * stepDt) % (Math.PI * 2);
      const slipVal = i < 2 ? Math.abs(frontSlip) : Math.abs(rearSlip);
      this.wheelSlip[i] = clamp(slipVal + (handbrake && i >= 2 ? 0.65 : 0), 0, 1.5);
      const heatRate = (this.isBraking || (handbrake && i >= 2)) ? clamp(speedAbs / 55, 0.25, 1.2) * (i < 2 ? 1.15 : 0.72) : -0.32;
      this.brakeGlow[i] = clamp(this.brakeGlow[i] + heatRate * stepDt * 0.95, 0, 1);
    }
    for (let i = 0; i < 4; i++) this.wheelLoad[i] /= loadSum;

    // Active rear wing airbrake & Rain/Snow windshield wipers
    const targetWing = this.isBraking && speedAbs > 18 ? 0.42 : clamp(speedAbs / 120, 0, 0.14);
    this.rearWingAngle = damp(this.rearWingAngle, targetWing, 9.0, stepDt);
    if (weatherId === 'rain' || weatherId === 'snow') {
      const wiperSpeed = weatherId === 'rain' ? 6.2 : 3.2;
      this.wipersPhase = (this.wipersPhase + wiperSpeed * stepDt) % (Math.PI * 2);
    }

    // Quaternion chassis orientation aligned to road normal + weight transfer pitch/roll!
    const headingFwd = [-sinY, 0, -cosY];
    quatFromUpForward(this.surfaceQuat, surfaceNormal, headingFwd);
    const localTilt = quatFromYawPitchRoll([0, 0, 0, 1], 0, this.pitch, this.roll);
    const targetQuat = quatMultiply([0, 0, 0, 1], this.surfaceQuat, localTilt);
    quatNormalize(targetQuat, targetQuat);
    quatSlerp(this.quaternion, this.quaternion, targetQuat, 1 - Math.exp(-18 * stepDt));
    quatNormalize(this.quaternion, this.quaternion);

    this.speedKmh = Math.abs(this.forwardSpeed) * 3.6;
    return this.getTelemetry();
  }

  getTelemetry() {
    return {
      position: [...this.position],
      velocity: [...this.velocity],
      quaternion: [...this.quaternion],
      speedMs: this.forwardSpeed,
      speedKmh: this.speedKmh,
      gear: this.gear,
      rpm: Math.round(this.rpm),
      shiftLight: this.rpm >= this.spec.redlineRpm * 0.88,
      turboBoost: this.turboBoost,
      nitro: this.nitro,
      nitroActive: this.nitroActive,
      steerAngle: this.steerAngle,
      slipAngle: this.slipAngle,
      isDrifting: this.isDrifting,
      isBraking: this.isBraking,
      pitch: this.pitch,
      roll: this.roll,
      weightTransferPitch: this.weightTransferPitch,
      weightTransferRoll: this.weightTransferRoll,
      wheelCompression: [...this.wheelCompression],
      wheelLoad: [...this.wheelLoad],
      wheelSpinAngle: [...this.wheelSpinAngle],
      brakeGlow: [...this.brakeGlow],
      rearWingAngle: this.rearWingAngle,
      wipersPhase: this.wipersPhase,
      draftFactor: this.draftFactor,
      hydroplaneActive: this.hydroplaneTimer > 0,
      shiftBang: this.shiftBangTimer > 0,
      activeGrip: this.activeGrip,
      grounded: this.grounded,
    };
  }
}

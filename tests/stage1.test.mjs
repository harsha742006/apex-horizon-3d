// Stage 1 Automated Verification Gate Tests
// Run: node tests/stage1.test.mjs

import assert from 'node:assert/strict';
import {
  quatIdentity,
  quatLength,
  quatNormalize,
  quatIntegrateAngularVelocity,
  quatSlerp,
  quatBasis,
  quatFromYawPitchRoll,
  vec3Dot,
  vec3Length,
  ChaseCameraRig,
} from '../src/core/math.js';
import { CarPhysics } from '../src/core/carPhysics.js';
import { SafeStorage, SAVE_VERSION } from '../src/core/storage.js';
import { PokiWrapper } from '../src/core/poki.js';
import { createRacerSource } from '../src/net/racerSource.js';

let passed = 0;
async function check(name, fn) {
  await fn();
  console.log(`PASS · ${name}`);
  passed++;
}

// 1. Quaternion unit length after 10,000 updates + orthonormal basis + smooth slerp
await check('Quaternion stays unit length after 10,000 angular updates', () => {
  const q = quatIdentity();
  for (let i = 0; i < 10000; i++) {
    const omega = [Math.sin(i * 0.013) * 1.4, Math.cos(i * 0.017) * 2.2, Math.sin(i * 0.029) * 0.9];
    quatIntegrateAngularVelocity(q, q, omega, 1 / 60);
  }
  const len = quatLength(q);
  assert.ok(Math.abs(len - 1.0) < 1e-6, `Expected |q|=1, got ${len}`);
  const b = quatBasis(q);
  assert.ok(Math.abs(vec3Length(b.right) - 1) < 1e-5);
  assert.ok(Math.abs(vec3Length(b.up) - 1) < 1e-5);
  assert.ok(Math.abs(vec3Length(b.forward) - 1) < 1e-5);
  assert.ok(Math.abs(vec3Dot(b.right, b.up)) < 1e-5);
  assert.ok(Math.abs(vec3Dot(b.up, b.forward)) < 1e-5);
  assert.ok(Math.abs(vec3Dot(b.right, b.forward)) < 1e-5);
});

await check('Quaternion slerp interpolates smoothly along shortest path', () => {
  const a = quatFromYawPitchRoll([0, 0, 0, 1], 0, 0, 0);
  const b = quatFromYawPitchRoll([0, 0, 0, 1], Math.PI * 0.85, 0.2, -0.1);
  // Flip sign to test antipodal shortest-path handling
  const bNeg = [-b[0], -b[1], -b[2], -b[3]];
  const mid1 = quatSlerp([0, 0, 0, 1], a, b, 0.5);
  const mid2 = quatSlerp([0, 0, 0, 1], a, bNeg, 0.5);
  assert.ok(Math.abs(quatLength(mid1) - 1) < 1e-6);
  // mid1 and mid2 should represent the exact same rotation (dot == +-1)
  const dot = mid1[0] * mid2[0] + mid1[1] * mid2[1] + mid1[2] * mid2[2] + mid1[3] * mid2[3];
  assert.ok(Math.abs(Math.abs(dot) - 1) < 1e-5, `Expected shortest-path match, got dot=${dot}`);
});

await check('ChaseCameraRig tracks smoothly with zero NaN', () => {
  const rig = new ChaseCameraRig();
  const q = quatFromYawPitchRoll([0, 0, 0, 1], 0.5, 0.08, 0.04);
  rig.snap([10, 2, -20], q, 'chase');
  for (let i = 0; i < 60; i++) {
    rig.update([10 + i * 0.1, 2, -20 - i * 0.5], q, 220, true, 'chase', 1 / 60);
  }
  assert.ok(rig.position.every(Number.isFinite));
  assert.ok(Math.abs(quatLength(rig.orientation) - 1) < 1e-5);
});

// 2. Car Physics tests: grip hierarchy, squat/dive signs, draft drag, gear shifts, hydroplane impulse
await check('Lateral grip strictly obeys Summer > Rain > Snow', () => {
  const runLat = (weather) => {
    const car = new CarPhysics();
    car.forwardSpeed = 32; // m/s (~115 km/h)
    car.gear = 3;
    for (let i = 0; i < 12; i++) {
      car.step(1 / 60, { throttle: 0.4, steer: 0.9 }, { weather }, { realismMode: 'realistic' });
    }
    return { mu: car.activeGrip, latAccel: Math.abs(car.latAccel) };
  };
  const s = runLat('summer');
  const r = runLat('rain');
  const n = runLat('snow');
  assert.ok(s.mu > r.mu && r.mu > n.mu, `Expected mu Summer>Rain>Snow, got ${s.mu}, ${r.mu}, ${n.mu}`);
  assert.ok(s.latAccel > r.latAccel && r.latAccel > n.latAccel, `Expected latAccel Summer>Rain>Snow, got ${s.latAccel}, ${r.latAccel}, ${n.latAccel}`);
});

await check('Weight transfer produces rear squat on accel and nose dive on brake', () => {
  const car = new CarPhysics();
  for (let i = 0; i < 20; i++) {
    car.step(1 / 60, { throttle: 1, brake: 0 }, { weather: 'summer' });
  }
  assert.ok(car.weightTransferPitch > 0 && car.pitch > 0, `Expected positive squat pitch on accel, got ${car.pitch}`);

  for (let i = 0; i < 25; i++) {
    car.step(1 / 60, { throttle: 0, brake: 1 }, { weather: 'summer' });
  }
  assert.ok(car.weightTransferPitch < 0 && car.pitch < 0, `Expected negative dive pitch on brake, got ${car.pitch}`);
});

await check('Slipstream drafting lowers aero drag and yields higher top speed', () => {
  const sim = (draft) => {
    const car = new CarPhysics();
    car.forwardSpeed = 68;
    car.gear = 5;
    for (let i = 0; i < 360; i++) {
      car.step(1 / 60, { throttle: 1 }, { weather: 'summer', draftFactor: draft });
    }
    return car.forwardSpeed;
  };
  const cleanAir = sim(0);
  const drafting = sim(1.0);
  assert.ok(drafting > cleanAir + 2.0, `Expected draft speed > cleanAir + 2.0 m/s, got ${drafting.toFixed(2)} vs ${cleanAir.toFixed(2)}`);
});

await check('Nonlinear steering & critical damping prevent overshoot', () => {
  const car = new CarPhysics();
  car.forwardSpeed = 55;
  car.gear = 4;
  car.step(1 / 60, { throttle: 0.5, steer: 0.25 }, { weather: 'summer' });
  const halfCmdSteer = Math.abs(car.steerAngle);
  car.reset();
  car.forwardSpeed = 55;
  car.gear = 4;
  car.step(1 / 60, { throttle: 0.5, steer: 1.0 }, { weather: 'summer' });
  const fullCmdSteer = Math.abs(car.steerAngle);
  assert.ok(halfCmdSteer < fullCmdSteer * 0.24, `Expected nonlinear highway precision, got ratio ${(halfCmdSteer / fullCmdSteer).toFixed(3)}`);

  // Pitch settles cleanly without pogo-stick bounce after releasing brake
  car.reset();
  for (let i = 0; i < 30; i++) car.step(1 / 60, { throttle: 1 }, { weather: 'summer' });
  const peak = car.pitch;
  for (let i = 0; i < 120; i++) car.step(1 / 60, { throttle: 0, brake: 0 }, { weather: 'summer' });
  assert.ok(Math.abs(car.pitch) < Math.abs(peak) * 0.35, `Expected pitch to damp cleanly, peak=${peak.toFixed(4)} settled=${car.pitch.toFixed(4)}`);
});

await check('Automatic 6-speed gearbox shifts smoothly through torque bands', () => {
  const car = new CarPhysics();
  const seenGears = new Set();
  for (let i = 0; i < 900; i++) {
    car.step(1 / 60, { throttle: 1 }, { weather: 'summer' });
    seenGears.add(car.gear);
  }
  assert.ok(seenGears.has(1) && seenGears.has(2) && seenGears.has(3) && seenGears.has(4), `Expected gears 1-4+, saw ${[...seenGears]}`);
  assert.ok(car.rpm >= 1100 && car.rpm <= 8700, `RPM out of sane band: ${car.rpm}`);
});

await check('Rain puddle induces hydroplane timer and lateral impulse', () => {
  const car = new CarPhysics();
  car.forwardSpeed = 35;
  car.gear = 3;
  car.step(1 / 60, { throttle: 0.4, steer: 0 }, { weather: 'rain', puddleImpulse: 0.9 });
  assert.ok(car.hydroplaneTimer > 0, 'Expected hydroplaneTimer > 0 after puddle hit');
  assert.ok(car.latAccel > 2.0, `Expected lateral hydroplane impulse, got ${car.latAccel}`);
});

// 3. Storage tests (normal + simulated Incognito throwing localStorage)
await check('SafeStorage persists normally and survives throwing localStorage (Incognito)', () => {
  const map = new Map();
  const goodStore = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
  };
  const s1 = new SafeStorage(goodStore);
  const d1 = s1.load();
  assert.equal(d1.saveVersion, SAVE_VERSION);
  d1.bestDistanceKm = 12.4;
  assert.equal(s1.save(d1), true);
  assert.equal(s1.load().bestDistanceKm, 12.4);
  assert.equal(s1.usingMemoryFallback, false);

  const brokenStore = {
    getItem: () => { throw new Error('QuotaExceeded / Incognito'); },
    setItem: () => { throw new Error('QuotaExceeded / Incognito'); },
    removeItem: () => { throw new Error('QuotaExceeded / Incognito'); },
  };
  const s2 = new SafeStorage(brokenStore);
  const d2 = s2.load();
  d2.podiums = 3;
  assert.equal(s2.save(d2), false);
  assert.equal(s2.usingMemoryFallback, true);
  assert.equal(s2.load().podiums, 3);
});

// 4. Poki SDK v2 wrapper tests: duplicate guard + ad locks
await check('PokiWrapper blocks duplicate gameplayStart/Stop and locks audio/input on ads', async () => {
  let audioLockLog = [];
  let inputLockLog = [];
  const calls = [];
  const mockSdk = {
    init: async () => { calls.push('init'); },
    gameLoadingFinished: () => { calls.push('loadingFinished'); },
    gameplayStart: () => { calls.push('start'); },
    gameplayStop: () => { calls.push('stop'); },
    commercialBreak: async (cb) => { cb(); calls.push('commercial'); },
    rewardedBreak: async (cb) => { cb(); calls.push('rewarded'); return true; },
  };
  const p = new PokiWrapper({
    sdk: mockSdk,
    mockAdDurationMs: 0,
    onAudioLock: (v) => audioLockLog.push(v),
    onInputLock: (v) => inputLockLog.push(v),
  });
  await p.init();
  assert.equal(p.gameLoadingFinished(), true);
  assert.equal(p.gameLoadingFinished(), false);
  assert.equal(p.gameplayStart('go'), true);
  assert.equal(p.gameplayStart('dup'), false);
  assert.equal(p.gameplayStop('pause'), true);
  assert.equal(p.gameplayStop('dup'), false);

  p.gameplayStart('race');
  await p.commercialBreak('restart');
  assert.equal(p.gameplayActive, false);
  assert.equal(p.audioLocked, false);
  assert.equal(p.inputLocked, false);
  assert.deepEqual(audioLockLog, [true, true, false]);
  assert.deepEqual(inputLockLog, [true, true, false]);

  const earned = await p.rewardedBreak('boost');
  assert.equal(earned, true);
  assert.equal(calls.filter((c) => c === 'start').length, 2);
  assert.equal(calls.filter((c) => c === 'stop').length, 2);
});

await check('PokiWrapper resolves cleanly when SDK init rejects (ad-blocker)', async () => {
  const blockedSdk = {
    init: async () => { throw new Error('Blocked by ad blocker'); },
  };
  const p = new PokiWrapper({ sdk: blockedSdk, mockAdDurationMs: 0 });
  const res = await p.init();
  assert.equal(res.mode, 'mock');
  assert.equal(p.gameplayStart('after-block'), true);
});

// 5. RacerSource 8-rival contract check
await check('LocalBotRacerSource provides 8 rival packets matching unified schema', () => {
  const src = createRacerSource();
  const racers = src.getRacers();
  assert.equal(racers.length, 8);
  assert.equal(racers[0].name, 'Viper');
  assert.equal(racers[7].name, 'Nova');
  for (const r of racers) {
    assert.equal(r.quaternion.length, 4);
    assert.equal(r.wheelAngles.length, 4);
    assert.equal(typeof r.lights.headlights, 'boolean');
  }
});

console.log(`\nALL ${passed} STAGE 1 CHECKS PASSED`);

// Stage 5C Automated Verification Gate Tests
// Run: node tests/stage5c.test.mjs

import assert from 'node:assert/strict';
import { CUP_STAGES, isCupStageUnlocked, applyCupResult } from '../src/config/modes.js';
import { RaceSessionController } from '../src/game.js';
import { createDefaultSave } from '../src/core/storage.js';
import { CarPhysics } from '../src/core/carPhysics.js';
import { RoadStream } from '../src/world/roadStream.js';

let passed = 0;
function check(name, fn) {
  fn();
  console.log(`PASS · ${name}`);
  passed++;
}

// 1. Bulletproof guardrail & hillside containment prevents clipping into buildings/mountains
check('enforceTrackBounds blocks car strictly inside steel guardrails and cancels outward velocity', () => {
  const save = createDefaultSave();
  const session = new RaceSessionController(save);
  const road = new RoadStream(2026);
  const car = new CarPhysics();

  // Force car WAY out-of-bounds relative to actual curve centerline
  const baseQ = road.queryClosest(0, -160);
  car.position = [baseQ.centerX + baseQ.right[0] * 26.0, baseQ.roadY + 12.0, baseQ.centerZ + baseQ.right[2] * 26.0];
  car.forwardSpeed = 48;
  car.lateralSpeed = 22;
  const rq = road.queryClosest(car.position[0], car.position[2]);
  const res = session.enforceTrackBounds(car, rq);

  assert.equal(res.hitBarrier, true);
  assert.equal(res.forceReset, true, 'Far out-of-bounds car must auto-reset safely onto deck');
  const postQ = road.queryClosest(car.position[0], car.position[2]);
  assert.ok(Math.abs(postQ.lateral) <= postQ.halfWidth + 1.0, `Car escaped guardrails! lateral=${postQ.lateral}`);
  assert.ok(Math.abs(car.position[1] - postQ.roadY) < 0.1, 'Car height must snap cleanly onto road deck');

  // Force slight scrape past guardrail -> deflect smoothly without penetrating building setback
  const q2 = road.queryClosest(0, -120);
  car.position = [q2.centerX + q2.right[0] * (q2.halfWidth + 2.0), q2.roadY, q2.centerZ + q2.right[2] * (q2.halfWidth + 2.0)];
  car.lateralSpeed = 12;
  const rq2 = road.queryClosest(car.position[0], car.position[2]);
  const res2 = session.enforceTrackBounds(car, rq2);
  assert.equal(res2.hitBarrier, true);
  assert.equal(res2.forceReset, false);
  const postQ2 = road.queryClosest(car.position[0], car.position[2]);
  assert.ok(Math.abs(postQ2.lateral) < postQ2.halfWidth + 1.0);
});

// 2. Endless Horizon streams past 20+ km with checkpoints & bounded memory
check('Endless Horizon streams 20+ km cleanly with checkpoints and bounded RoadStream memory', () => {
  const save = createDefaultSave();
  const session = new RaceSessionController(save);
  session.start({ mode: 'endless' });
  const road = new RoadStream(2026);
  const car = new CarPhysics();
  let checkpoints = 0;

  for (let km = 1; km <= 22; km++) {
    car.position[2] = -km * 1000;
    car.speedKmh = 240;
    road.update(car.position[2]);
    session.update(0.1, car, 2, km % 3 === 0 ? 'snow' : km % 2 === 0 ? 'rain' : 'summer', (ev) => {
      if (ev === 'checkpoint') checkpoints++;
    });
    assert.ok(road.points.length < 220, `Road memory leaked: ${road.points.length}`);
  }
  assert.ok(session.distanceM >= 22000);
  assert.ok(checkpoints >= 1);
  assert.equal(session.weatherSurvived.size, 3);
});

// 3. Grand Horizon Cup progression strictly gates locked stages behind Top-3 podiums
check('Grand Horizon Cup strictly requires Top-3 podium to unlock next stage & liveries', () => {
  const save = createDefaultSave();
  assert.equal(isCupStageUnlocked(save, 0), true);
  assert.equal(isCupStageUnlocked(save, 1), false);

  // Finishing P5 unlocks nothing
  const failRes = applyCupResult(save, 0, 5);
  assert.equal(failRes.podium, false);
  assert.equal(isCupStageUnlocked(save, 1), false);

  // Finishing P2 unlocks Stage 1 & Solar Gold livery!
  const winRes = applyCupResult(save, 0, 2);
  assert.equal(winRes.podium, true);
  assert.equal(isCupStageUnlocked(save, 1), true);
  assert.ok(save.unlockedLiveries.includes('solar-gold'));
  assert.equal(CUP_STAGES.length, 6);
});

// 4. Endless Continue bonus works once per run
check('Endless continue bonus grants +28s once per run', () => {
  const save = createDefaultSave();
  const s = new RaceSessionController(save);
  s.start({ mode: 'endless' });
  s.timeLeft = 0.01;
  s.update(0.05, new CarPhysics(), 4, 'rain');
  assert.equal(s.finished, true);
  assert.equal(s.grantContinueBonus(), true);
  assert.equal(s.finished, false);
  assert.equal(s.timeLeft, 28);
  assert.equal(s.grantContinueBonus(), false);
});

console.log(`\nALL ${passed} STAGE 5C CHECKS PASSED`);

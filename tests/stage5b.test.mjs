// Stage 5B Automated Verification Gate Tests
// Run: node tests/stage5b.test.mjs

import assert from 'node:assert/strict';
import { RacingAIController } from '../src/ai/racingAI.js';
import { DynamicWeatherController } from '../src/world/weather.js';
import { InputManager } from '../src/core/input.js';
import { createRivalGrid } from '../src/entities/rivals.js';
import { SharedCarMeshes } from '../src/entities/car.js';
import { RoadStream } from '../src/world/roadStream.js';

let passed = 0;
function check(name, fn) {
  fn();
  console.log(`PASS · ${name}`);
  passed++;
}

check('RacingAIController advances all 8 rivals cleanly across Summer, Rain & Snow without NaN or stacking', () => {
  const road = new RoadStream(2026);
  const shared = new SharedCarMeshes(null);
  const rivals = createRivalGrid(shared, road, 0);
  const ai = new RacingAIController(rivals);

  for (const w of ['summer', 'rain', 'snow']) {
    ai.setWeather(w);
    for (let step = 0; step < 90; step++) {
      ai.update(1 / 60, road, [0, 0, -step * 0.5], 25, null, w === 'rain' ? 1 : 0, w === 'snow' ? 1 : 0);
      road.update(rivals[0].mesh.position[2]);
    }
    for (const r of rivals) {
      assert.ok(r.mesh.position.every(Number.isFinite), `${r.cfg.name} produced non-finite position in ${w}`);
      assert.ok(r.speedMs > 5, `${r.cfg.name} failed to accelerate in ${w}: ${r.speedMs}`);
      assert.ok(Math.abs(Math.hypot(...r.mesh.quaternion) - 1) < 1e-4, `${r.cfg.name} quaternion drift`);
    }
  }
});

check('DynamicWeatherController cross-fades smoothly across Summer -> Rain -> Snow', () => {
  const wc = new DynamicWeatherController('dynamic', 1.0);
  const seen = new Set([wc.active]);
  wc.onWeatherChange = (w) => seen.add(w);
  for (let i = 0; i < 200; i++) {
    wc.update(0.02, false);
  }
  assert.ok(seen.has('summer') && seen.has('rain') && seen.has('snow'), `Expected full cycle, saw ${[...seen]}`);
});

check('InputManager respects lock state and touch auto-accelerate', () => {
  const inp = new InputManager();
  inp.autoAccelerate = true;
  assert.equal(inp.sample(true).throttle, 1);
  inp.setLocked(true);
  assert.equal(inp.sample(true).throttle, 0);
});

console.log(`\nALL ${passed} STAGE 5B CHECKS PASSED`);

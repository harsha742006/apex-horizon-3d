// Stage 5A Automated Verification Gate Tests
// Run: node tests/stage5a.test.mjs

import assert from 'node:assert/strict';
import { RIVAL_CONFIGS, getRivalWeatherSkill } from '../src/config/rivals.js';
import { createRivalGrid, syncRivalPacket } from '../src/entities/rivals.js';
import { SharedCarMeshes } from '../src/entities/car.js';
import { RoadStream } from '../src/world/roadStream.js';

let passed = 0;
function check(name, fn) {
  fn();
  console.log(`PASS · ${name}`);
  passed++;
}

check('RIVAL_CONFIGS defines 8 unique named rivals (#02 Viper -> #09 Nova) with distinct traits', () => {
  assert.equal(RIVAL_CONFIGS.length, 8);
  const names = new Set(RIVAL_CONFIGS.map((r) => r.name));
  const numbers = new Set(RIVAL_CONFIGS.map((r) => r.number));
  const colors = new Set(RIVAL_CONFIGS.map((r) => r.primary));
  assert.equal(names.size, 8);
  assert.equal(numbers.size, 8);
  assert.equal(colors.size, 8);
  assert.equal(RIVAL_CONFIGS[0].name, 'Viper');
  assert.equal(RIVAL_CONFIGS[7].name, 'Nova');
});

check('Weather specialists excel in their signature conditions', () => {
  const frostbite = RIVAL_CONFIGS.find((r) => r.name === 'Frostbite');
  const monsoon = RIVAL_CONFIGS.find((r) => r.name === 'Monsoon');
  const solstice = RIVAL_CONFIGS.find((r) => r.name === 'Solstice');
  assert.ok(getRivalWeatherSkill(frostbite, 'snow') > getRivalWeatherSkill(frostbite, 'summer'));
  assert.ok(getRivalWeatherSkill(monsoon, 'rain') > getRivalWeatherSkill(monsoon, 'summer'));
  assert.ok(getRivalWeatherSkill(solstice, 'summer') > getRivalWeatherSkill(solstice, 'snow'));
});

check('All 8 rivals share identical hero SharedCarMeshes pool and emit valid telemetry packets', () => {
  const shared = new SharedCarMeshes(null);
  const road = new RoadStream(2026);
  const grid = createRivalGrid(shared, road, 0);
  assert.equal(grid.length, 8);
  for (const r of grid) {
    assert.equal(r.mesh.meshes, shared, `${r.cfg.name} must share exact hero mesh pool`);
    const pkt = syncRivalPacket(r);
    assert.equal(pkt.position.length, 3);
    assert.equal(pkt.quaternion.length, 4);
    assert.equal(pkt.wheelAngles.length, 4);
    assert.equal(typeof pkt.lights.headlights, 'boolean');
  }
});

console.log(`\nALL ${passed} STAGE 5A CHECKS PASSED`);

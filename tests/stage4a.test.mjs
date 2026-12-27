// Stage 4A Automated Verification Gate Tests
// Run: node tests/stage4a.test.mjs

import assert from 'node:assert/strict';
import { SharedCarMeshes, createRaceCar, WHEEL_MOUNTS } from '../src/entities/car.js';
import { CAR_VS, CAR_FS } from '../src/shaders/car.glsl.js';
import { RIVAL_ROSTER_SEED } from '../src/net/racerSource.js';

let passed = 0;
function check(name, fn) {
  fn();
  console.log(`PASS · ${name}`);
  passed++;
}

check('SharedCarMeshes generates valid sculpted multi-part geometry buffers once', () => {
  const shared = new SharedCarMeshes(null);
  assert.ok(shared.chassisData.vertexCount > 300, `Expected rich sculpted chassis, got ${shared.chassisData.vertexCount} verts`);
  assert.ok(shared.wheelData.vertexCount > 80, 'Expected multi-spoke wheel + rotor geometry');
  assert.ok(shared.wingData.vertexCount >= 24, 'Expected rear wing airbrake geometry');
  assert.ok(shared.wiperData.vertexCount >= 24, 'Expected windshield wiper geometry');
  assert.ok(shared.caliperData.vertexCount >= 24, 'Expected brake caliper geometry');

  for (const data of [shared.chassisData, shared.wheelData, shared.wingData, shared.wiperData, shared.caliperData]) {
    for (let i = 0; i < data.vertices.length; i++) {
      assert.ok(Number.isFinite(data.vertices[i]), `Non-finite vertex attribute at ${i}`);
    }
  }
});

check('Player + all 8 Rivals share identical hero buffers (zero duplicated geometry)', () => {
  const shared = new SharedCarMeshes(null);
  const player = createRaceCar(shared, { id: 'player', number: '01', name: 'YOU', primary: '#e11d48', secondary: '#ffffff', accent: '#facc15' });
  const rivals = RIVAL_ROSTER_SEED.map((r) => createRaceCar(shared, r));
  assert.equal(rivals.length, 8);
  const grid = [player, ...rivals];
  for (const car of grid) {
    assert.equal(car.meshes, shared, `${car.name} must reuse shared hero geometry pool`);
    assert.equal(car.meshes.chassisData, shared.chassisData);
    assert.equal(car.wheelSpin.length, 4);
    assert.equal(car.brakeGlow.length, 4);
    assert.equal(WHEEL_MOUNTS.length, 4);
  }
});

check('CAR_VS / CAR_FS declare #version 300 es, balanced braces & all PBR material channels', () => {
  for (const [name, src] of [['CAR_VS', CAR_VS], ['CAR_FS', CAR_FS]]) {
    assert.ok(src.trimStart().startsWith('#version 300 es'), `${name} missing version header`);
    assert.ok(src.includes('void main()'), `${name} missing main()`);
    const open = (src.match(/\{/g) || []).length;
    const close = (src.match(/\}/g) || []).length;
    assert.equal(open, close, `${name} unbalanced braces`);
  }
  assert.ok(CAR_FS.includes('uCarbonAlbedo') && CAR_FS.includes('uCarWear') && CAR_FS.includes('uBrakeGlow'), 'Missing PBR car uniforms');
});

console.log(`\nALL ${passed} STAGE 4A CHECKS PASSED`);

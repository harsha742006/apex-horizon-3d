// Stage 4B Automated Verification Gate Tests
// Run: node tests/stage4b.test.mjs

import assert from 'node:assert/strict';
import { sampleEnvRadiance } from '../src/rendering/ibl.js';
import { PooledVFXSystem, MAX_PARTICLES } from '../src/vfx/tireVfx.js';
import { POST_VS, BRIGHT_FS, BLUR_FS, COMPOSITE_FS } from '../src/shaders/colorGrade.glsl.js';
import { PARTICLE_VS, PARTICLE_FS } from '../src/shaders/particles.glsl.js';
import { CAR_FS } from '../src/shaders/car.glsl.js';

let passed = 0;
function check(name, fn) {
  fn();
  console.log(`PASS · ${name}`);
  passed++;
}

check('Procedural IBL radiance shifts clearly across Summer, Rain, and Snow', () => {
  const s = sampleEnvRadiance(0, 0.7, -0.7, [0.4, 0.6, -0.7], 0, 0);
  const r = sampleEnvRadiance(0, 0.7, -0.7, [0.4, 0.6, -0.7], 1, 0);
  const n = sampleEnvRadiance(0, 0.7, -0.7, [0.4, 0.6, -0.7], 0, 1);
  // Summer sky zenith is brighter blue than moody Rain storm
  assert.ok(s[2] > r[2] + 0.15, `Expected Summer blue > Rain blue, got ${s[2]} vs ${r[2]}`);
  // Snow sky luminance is noticeably brighter than overcast Rain
  assert.ok((n[0] + n[1] + n[2]) > (r[0] + r[1] + r[2]) + 0.3, 'Expected Snow radiance > Rain radiance');
});

check('PooledVFXSystem emits nitrous flames, weather tire spray & precipitation with zero leaks', () => {
  const vfx = new PooledVFXSystem();
  const fakeCar = { position: [0, 0, 0], quaternion: [0, 0, 0, 1] };
  const fakePhys = { speedKmh: 160, isDrifting: true, nitroActive: true, shiftBang: false };
  vfx.emitFromCar(fakeCar, fakePhys, 1, 0);
  const countRain = vfx.updateAndPack(0.016, [0, 2, 6], 1, 0);
  assert.ok(vfx.activeCount > 0, 'Expected active tire/exhaust particles');
  assert.ok(countRain > vfx.activeCount, 'Expected falling rain drops packed alongside car particles');
  assert.ok(countRain <= MAX_PARTICLES, 'Buffer must never overflow MAX_PARTICLES');

  // Stress-emit 2000 particles to prove ring buffer wraps cleanly without growing memory
  for (let i = 0; i < 2000; i++) vfx.emit(0, 0, 0, 0, 1, 0, 1, 1, 1, 1, 0.5, 0.5);
  assert.equal(vfx.pos.length, MAX_PARTICLES * 3);
});

check('Stage 4B GLSL ES 3.00 shaders declare version header, balanced braces & ACES/bloom/IBL', () => {
  for (const [name, src] of [['POST_VS', POST_VS], ['BRIGHT_FS', BRIGHT_FS], ['BLUR_FS', BLUR_FS], ['COMPOSITE_FS', COMPOSITE_FS], ['PARTICLE_VS', PARTICLE_VS], ['PARTICLE_FS', PARTICLE_FS]]) {
    assert.ok(src.trimStart().startsWith('#version 300 es'), `${name} missing version header`);
    assert.ok(src.includes('void main()'), `${name} missing main()`);
    const open = (src.match(/\{/g) || []).length;
    const close = (src.match(/\}/g) || []).length;
    assert.equal(open, close, `${name} unbalanced braces`);
  }
  assert.ok(COMPOSITE_FS.includes('acesFilm') && COMPOSITE_FS.includes('uBloomStrength') && COMPOSITE_FS.includes('uSpeedWarp'), 'Missing ACES / bloom / speed warp');
  assert.ok(CAR_FS.includes('samplerCube uEnvMap'), 'Car shader missing cubemap IBL binding');
});

console.log(`\nALL ${passed} STAGE 4B CHECKS PASSED`);

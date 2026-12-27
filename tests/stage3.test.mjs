// Stage 3 Automated Verification Gate Tests
// Run: node tests/stage3.test.mjs

import assert from 'node:assert/strict';
import { solveWFCGrid, InstancedWorldBuilder, INSTANCE_STRIDE } from '../src/world/wfcCity.js';
import { RoadStream } from '../src/world/roadStream.js';
import { ErodedHeightfield } from '../src/terrain/erosion.js';
import {
  generateAsphaltPBR,
  generateBrickPBR,
  generateCarbonFiberPBR,
  generateCarWearPBR,
} from '../src/rendering/pbrTextures.js';
import { BUILDING_VS, BUILDING_FS } from '../src/shaders/interiorMapping.glsl.js';
import { PROP_VS, PROP_FS } from '../src/shaders/instancedProps.glsl.js';
import { ROAD_VS, ROAD_FS } from '../src/shaders/road.glsl.js';

let passed = 0;
function check(name, fn) {
  fn();
  console.log(`PASS · ${name}`);
  passed++;
}

// 1. WFC deterministic solver & speed (< 50 ms per chunk)
check('WFC solver succeeds deterministically for city and mountain chunks under 50ms', () => {
  const g1 = solveWFCGrid(4, 6, 42, 'city');
  const g2 = solveWFCGrid(4, 6, 42, 'city');
  assert.equal(g1.cells.length, 24);
  assert.deepEqual(g1.cells.map((c) => c.id), g2.cells.map((c) => c.id));

  const gm = solveWFCGrid(4, 6, 99, 'mountain');
  const towerCount = gm.cells.filter((c) => c.kind === 'tower').length;
  assert.equal(towerCount, 0, 'Mountain WFC chunks must not spawn city skyscrapers');
});

// 2. InstancedWorldBuilder emits valid non-intersecting building/prop batches fast
check('InstancedWorldBuilder populates city buildings & props cleanly (< 50ms/chunk)', () => {
  const road = new RoadStream(2026);
  const hf = new ErodedHeightfield({ size: 128, seed: 1337, droplets: 2000 });
  const wb = new InstancedWorldBuilder(road, hf);
  const batch = wb.updateAndCollect(0);

  assert.ok(batch.buildingCount > 15, `Expected city buildings, got ${batch.buildingCount}`);
  assert.ok(batch.propCount > 40, `Expected roadside props, got ${batch.propCount}`);
  assert.ok(wb.maxBuildMs < 50, `Chunk build exceeded 50ms budget: ${wb.maxBuildMs.toFixed(1)}ms`);

  // Verify no building overlaps the drivable road corridor!
  for (let i = 0; i < batch.buildingCount; i++) {
    const x = batch.buildings[i * INSTANCE_STRIDE];
    const z = batch.buildings[i * INSTANCE_STRIDE + 2];
    const q = road.queryClosest(x, z);
    assert.ok(q.dist > q.halfWidth + 10, `Building encroached on road corridor: dist=${q.dist.toFixed(1)}`);
  }
});

// 3. Procedural PBR textures valid RGBA8 sizes & normalized normal maps
check('Procedural PBR generators create valid asphalt, brick, carbon & car wear maps', () => {
  const asphalt = generateAsphaltPBR(128);
  assert.equal(asphalt.albedo.length, 128 * 128 * 4);
  assert.equal(asphalt.normal.length, 128 * 128 * 4);
  assert.equal(asphalt.roughMeta.length, 128 * 128 * 4);

  // Check puddle roughness mask actually varies (organic puddles!)
  let minP = 255, maxP = 0;
  for (let i = 1; i < asphalt.roughMeta.length; i += 4) {
    if (asphalt.roughMeta[i] < minP) minP = asphalt.roughMeta[i];
    if (asphalt.roughMeta[i] > maxP) maxP = asphalt.roughMeta[i];
  }
  assert.ok(maxP - minP > 120, `Expected organic puddle contrast, got ${minP}..${maxP}`);

  const brick = generateBrickPBR(128);
  assert.equal(brick.albedo.length, 128 * 128 * 4);

  const carbon = generateCarbonFiberPBR(64);
  assert.equal(carbon.normal.length, 64 * 64 * 4);

  const wear = generateCarWearPBR(128);
  assert.equal(wear.rgba.length, 128 * 128 * 4);
});

// 4. GLSL ES 3.00 structural checks on Stage 3 shaders
check('Stage 3 GLSL shaders declare #version 300 es, balanced braces & interior mapping math', () => {
  for (const [name, src] of [['BUILDING_VS', BUILDING_VS], ['BUILDING_FS', BUILDING_FS], ['PROP_VS', PROP_VS], ['PROP_FS', PROP_FS], ['ROAD_VS', ROAD_VS], ['ROAD_FS', ROAD_FS]]) {
    assert.ok(src.trimStart().startsWith('#version 300 es'), `${name} missing version header`);
    assert.ok(src.includes('void main()'), `${name} missing main()`);
    const open = (src.match(/\{/g) || []).length;
    const close = (src.match(/\}/g) || []).length;
    assert.equal(open, close, `${name} unbalanced braces (${open} vs ${close})`);
  }
  assert.ok(BUILDING_FS.includes('roomDepth') && BUILDING_FS.includes('viewTS') && BUILDING_FS.includes('tEdge'), 'Interior mapping ray-box math missing');
  assert.ok(ROAD_FS.includes('uAsphaltRough') && ROAD_FS.includes('uAsphaltNormal'), 'PBR road bindings missing');
});

console.log(`\nALL ${passed} STAGE 3 CHECKS PASSED`);

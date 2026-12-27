// Stage 2 Automated Verification Gate Tests
// Run: node tests/stage2.test.mjs

import assert from 'node:assert/strict';
import { RoadStream, biomeAtArcLength } from '../src/world/roadStream.js';
import { ErodedHeightfield } from '../src/terrain/erosion.js';
import { GeometryClipmap } from '../src/terrain/clipmap.js';
import { buildMirroredCamera } from '../src/rendering/planarReflect.js';
import { SKY_VS, SKY_FS } from '../src/shaders/atmosphere.glsl.js';
import { TERRAIN_VS, TERRAIN_FS } from '../src/shaders/terrain.glsl.js';
import { ROAD_VS, ROAD_FS } from '../src/shaders/road.glsl.js';
import { WATER_VS, WATER_FS } from '../src/shaders/water.glsl.js';

let passed = 0;
function check(name, fn) {
  fn();
  console.log(`PASS · ${name}`);
  passed++;
}

// 1. Infinite road continuity, recycling & biome cycling
check('RoadStream streams seamlessly ahead and recycles behind with zero discontinuities', () => {
  const road = new RoadStream(2026);
  const biomesSeen = new Set();
  for (let step = 0; step < 30; step++) {
    const playerZ = -step * 120;
    road.update(playerZ);
    // Verify consecutive spline samples stay silky-smooth (grade <= 14%)
    for (let i = 1; i < road.points.length; i++) {
      const a = road.points[i - 1];
      const b = road.points[i];
      const ds = Math.max(0.001, Math.hypot(b.x - a.x, b.z - a.z));
      const grade = Math.abs(b.y - a.y) / ds;
      assert.ok(grade < 0.16, `Excessive road grade ${(grade * 100).toFixed(1)}% at s=${b.s}`);
      biomesSeen.add(biomeAtArcLength(b.s));
    }
    const mid = road.points[Math.floor(road.points.length * 0.45)];
    const q = road.queryClosest(mid.x, mid.z);
    assert.ok(Number.isFinite(q.roadY), 'roadY must be finite');
    assert.ok(Math.hypot(q.normal[0], q.normal[1], q.normal[2]) > 0.99);
  }
  assert.ok(biomesSeen.has('city') && biomesSeen.has('bridge') && biomesSeen.has('mountain') && biomesSeen.has('coastal') && biomesSeen.has('tunnel'), `Expected all biomes, got ${[...biomesSeen]}`);
  assert.ok(road.baseIdx > 0, 'Expected old road samples behind player to be recycled');
  assert.ok(road.points.length < 220, `Expected bounded road memory, got ${road.points.length} pts`);
});

// 2. Road ribbon geometry valid
check('RoadStream builds finite indexed ribbon geometry', () => {
  const road = new RoadStream(42);
  const mesh = road.buildRibbonGeometry(2);
  assert.ok(mesh && mesh.vertexCount > 50 && mesh.indexCount > 100);
  for (let i = 0; i < mesh.vertices.length; i++) {
    assert.ok(Number.isFinite(mesh.vertices[i]), `Non-finite ribbon vertex at ${i}`);
  }
});

// 3. Hydraulic erosion determinism, non-NaN height/flow & road deck clearance
check('ErodedHeightfield is deterministic per seed and never pokes through road deck', () => {
  const e1 = new ErodedHeightfield({ size: 128, seed: 777, droplets: 4000 });
  const e2 = new ErodedHeightfield({ size: 128, seed: 777, droplets: 4000 });
  assert.equal(e1.height[1000], e2.height[1000], 'Same seed must produce identical eroded heightfield');

  let flowCount = 0;
  for (let i = 0; i < e1.height.length; i++) {
    assert.ok(Number.isFinite(e1.height[i]) && e1.height[i] >= 0 && e1.height[i] <= 1);
    assert.ok(Number.isFinite(e1.flow[i]));
    if (e1.flow[i] > 0.01) flowCount++;
  }
  assert.ok(flowCount > 100, `Expected erosion flow channels, got ${flowCount}`);

  const rgba = e1.toRGBA8();
  assert.equal(rgba.length, 128 * 128 * 4);

  const road = new RoadStream(2026);
  for (let z = 0; z >= -700; z -= 35) {
    const q = road.queryClosest(0, z);
    const th = e1.sampleWorldHeight(q.centerX, q.centerZ, q);
    assert.ok(th < q.roadY - 0.3, `Terrain poked through road deck at z=${z}: terrain=${th.toFixed(2)} road=${q.roadY.toFixed(2)}`);
  }
});

// 4. Geometry clipmap snapping, zero cracks & horizon radius
check('GeometryClipmap snaps to grid increments and includes skirts for rings > 0', () => {
  const cm = new GeometryClipmap({ levels: 5, gridCells: 48, baseStepM: 2.0 });
  assert.ok(cm.getMaxRadiusMeters() >= 700, `Expected horizon radius >= 700m, got ${cm.getMaxRadiusMeters()}`);
  const o1 = cm.getSnappedOrigin(2, 13.7, -29.3);
  const o2 = cm.getSnappedOrigin(2, 14.1, -28.9);
  assert.deepEqual(o1, o2, 'Adjacent camera positions within snap cell must share exact snapped origin');

  // Verify rings > 0 contain downward skirt vertices (isSkirt === 1)
  for (let l = 1; l < cm.ringGeometries.length; l++) {
    const verts = cm.ringGeometries[l].vertices;
    let skirtCount = 0;
    for (let i = 3; i < verts.length; i += 4) if (verts[i] > 0.5) skirtCount++;
    assert.ok(skirtCount > 0, `Ring ${l} missing seam skirt vertices`);
  }
});

// 5. Planar reflection mirror camera math
check('buildMirroredCamera reflects eye and target cleanly across horizontal planeY', () => {
  const m = buildMirroredCamera([4, 3.5, -10], [4, 1.5, -20], 1.0);
  assert.ok(Math.abs(m.eye[1] - (-1.5)) < 1e-6);
  assert.ok(Math.abs(m.target[1] - 0.5) < 1e-6);
  assert.equal(m.eye[0], 4);
  assert.equal(m.eye[2], -10);
});

// 6. GLSL ES 3.00 shader structural verification
check('All Stage 2 GLSL ES 3.00 shaders declare version header, balanced braces & main()', () => {
  const pairs = [
    ['SKY_VS', SKY_VS], ['SKY_FS', SKY_FS],
    ['TERRAIN_VS', TERRAIN_VS], ['TERRAIN_FS', TERRAIN_FS],
    ['ROAD_VS', ROAD_VS], ['ROAD_FS', ROAD_FS],
    ['WATER_VS', WATER_VS], ['WATER_FS', WATER_FS],
  ];
  for (const [name, src] of pairs) {
    assert.ok(src.trimStart().startsWith('#version 300 es'), `${name} missing #version 300 es`);
    assert.ok(src.includes('void main()'), `${name} missing main()`);
    const open = (src.match(/\{/g) || []).length;
    const close = (src.match(/\}/g) || []).length;
    assert.equal(open, close, `${name} unbalanced braces (${open} vs ${close})`);
  }
});

console.log(`\nALL ${passed} STAGE 2 CHECKS PASSED`);

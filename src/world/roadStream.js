// Deterministic Infinite Catmull-Rom Road Spline Corridor
// Cycles smoothly through City Straightaways -> Bridges/Tunnels -> Mountain Switchbacks -> Coastal Bays.
// Provides fast O(log N) / cached CPU height, normal, bank, surface-type, puddle, and biome queries for all 9 cars.

import { clamp, lerp, smoothstep, vec3Normalize, vec3Cross } from '../core/math.js';

export const ROAD_DEFAULTS = {
  segmentStepM: 12,       // meters between spline control samples
  halfWidth: 8.5,         // drivable asphalt half-width (17m 4-lane grand highway)
  shoulderWidth: 2.6,     // rumble curb + gravel/snow shoulder each side
  chunkSamples: 32,       // samples per streamed chunk
  preloadAheadM: 900,     // meters generated ahead of player
  keepBehindM: 260,       // meters retained behind player before recycling
};

function seededRand(seed) {
  let s = (Math.imul(seed | 0, 1664525) + 1013904223) >>> 0;
  s ^= s >>> 15;
  s = Math.imul(s, 0x2c1b3c6d) >>> 0;
  s ^= s >>> 12;
  return (s >>> 0) / 4294967296;
}

// Evaluate Catmull-Rom 1D value between p1 and p2
function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (
    (2 * p1) +
    (-p0 + p2) * t +
    (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
    (-p0 + 3 * p1 - 3 * p2 + p3) * t3
  );
}

// Biome zones repeat cleanly every 2400 m (city -> bridge -> mountain -> coastal -> tunnel -> city).
export function biomeAtArcLength(s) {
  const cycle = ((s % 2400) + 2400) % 2400;
  if (cycle < 720) return 'city';
  if (cycle < 1020) return 'bridge';
  if (cycle < 1760) return 'mountain';
  if (cycle < 2140) return 'coastal';
  return 'tunnel';
}

export class RoadStream {
  constructor(seed = 2026) {
    this.seed = seed | 0;
    this.step = ROAD_DEFAULTS.segmentStepM;
    this.halfWidth = ROAD_DEFAULTS.halfWidth;
    this.shoulderWidth = ROAD_DEFAULTS.shoulderWidth;
    this.points = [];     // { idx, s, x, y, z, tx, ty, tz, rx, ry, rz, nx, ny, nz, bank, curvature, biome, width, hasPuddle, puddleX, puddleR, hasIce }
    this.baseIdx = 0;
    this.nextIdx = 0;
    this.cursorX = 0;
    this.cursorY = 0;
    this.cursorZ = 48; // Start road 48m behind spawn so chase camera sits over continuous asphalt!
    this.cursorYaw = 0;   // heading radians (0 = -Z)
    this.lastQueryIdx = 0;
    this._generateTo(0, ROAD_DEFAULTS.preloadAheadM);
  }

  reset(seed = this.seed) {
    this.seed = seed | 0;
    this.points = [];
    this.baseIdx = 0;
    this.nextIdx = 0;
    this.cursorX = 0;
    this.cursorY = 0;
    this.cursorZ = 48; // Start road 48m behind spawn so chase camera sits over continuous asphalt!
    this.cursorYaw = 0;
    this.lastQueryIdx = 0;
    this._generateTo(0, ROAD_DEFAULTS.preloadAheadM);
  }

  _curvatureForIndex(idx) {
    const s = idx * this.step;
    const biome = biomeAtArcLength(s);
    const wave1 = Math.sin(s * 0.0042 + this.seed * 0.17);
    const wave2 = Math.sin(s * 0.0115 + 1.3 + this.seed * 0.09);

    if (idx < 10) return 0; // clean straight starting grid
    if (biome === 'city') {
      return (wave1 * 0.0022 + wave2 * 0.0008);
    }
    if (biome === 'bridge') {
      return wave1 * 0.0014;
    }
    if (biome === 'mountain') {
      // Dramatic sweeping switchbacks!
      return (wave1 * 0.0085 + wave2 * 0.0052);
    }
    if (biome === 'coastal') {
      return wave1 * 0.0048 + wave2 * 0.0018;
    }
    // tunnel
    return wave1 * 0.0025;
  }

  _elevationForIndex(idx) {
    const s = idx * this.step;
    const gridBlend = smoothstep(10, 24, idx);
    if (gridBlend <= 0) return 0;
    const cycle = ((s % 2400) + 2400) % 2400;
    const bridgeRise = smoothstep(660, 860, cycle) * (1 - smoothstep(940, 1140, cycle)) * 8.5;
    const mountainClimb = smoothstep(960, 1460, cycle) * (1 - smoothstep(1580, 2060, cycle)) * 26;
    const mountainRipple = Math.sin(s * 0.009) * (smoothstep(1060, 1260, cycle) * (1 - smoothstep(1620, 1840, cycle))) * 2.6;
    const cityRoll = Math.sin(s * 0.005) * 1.4 * (cycle < 720 ? 1 : 0.2);
    return (1.2 + bridgeRise + mountainClimb + mountainRipple + cityRoll) * gridBlend;
  }

  _pushNextSample() {
    const idx = this.nextIdx++;
    const s = idx * this.step;
    const biome = biomeAtArcLength(s);
    const curv = this._curvatureForIndex(idx);

    if (idx > 0) {
      // Clamp heading swing so the infinite highway curves dramatically while staying clean & readable!
      const targetYaw = clamp(this.cursorYaw + curv * this.step, -0.60, 0.60);
      this.cursorYaw = idx > 10 ? targetYaw * 0.985 : 0;
      const fwdX = -Math.sin(this.cursorYaw);
      const fwdZ = -Math.cos(this.cursorYaw);
      this.cursorX += fwdX * this.step;
      this.cursorZ += fwdZ * this.step;
    }
    this.cursorY = this._elevationForIndex(idx);

    // Deterministic bank angle proportional to curvature (feels amazing in mountain switchbacks!)
    const maxBank = biome === 'mountain' ? 0.14 : 0.06;
    const bank = clamp(-curv * 14.5, -maxBank, maxBank);

    // Puddles (rain) and ice patches (snow) deterministically seeded per sample
    const r1 = seededRand(this.seed ^ (idx * 7919));
    const r2 = seededRand((this.seed + 91) ^ (idx * 3571));
    const hasPuddle = idx > 14 && r1 > 0.80 && biome !== 'tunnel';
    const hasIce = idx > 14 && biome === 'mountain' && r2 > 0.74;

    const pt = {
      idx,
      s,
      x: this.cursorX,
      y: this.cursorY,
      z: this.cursorZ,
      yaw: this.cursorYaw,
      tx: 0, ty: 0, tz: -1,
      rx: 1, ry: 0, rz: 0,
      nx: 0, ny: 1, nz: 0,
      bank,
      curvature: curv,
      biome,
      halfWidth: this.halfWidth,
      hasPuddle,
      puddleOffset: (r2 - 0.5) * this.halfWidth * 1.15,
      puddleRadius: 2.2 + r1 * 2.4,
      hasIce,
    };

    this.points.push(pt);
    if (this.points.length >= 2) {
      this._recomputeFrame(this.points.length - 2);
      this._recomputeFrame(this.points.length - 1);
    }
  }

  _recomputeFrame(localIdx) {
    const p = this.points[localIdx];
    const prev = this.points[Math.max(0, localIdx - 1)];
    const next = this.points[Math.min(this.points.length - 1, localIdx + 1)];
    const tangent = vec3Normalize([0, 0, 0], [next.x - prev.x, next.y - prev.y, next.z - prev.z]);
    const rightFlat = vec3Normalize([0, 0, 0], vec3Cross([0, 0, 0], tangent, [0, 1, 0]));
    const upFlat = vec3Normalize([0, 0, 0], vec3Cross([0, 0, 0], rightFlat, tangent));

    // Apply banking roll around forward tangent
    const cb = Math.cos(p.bank);
    const sb = Math.sin(p.bank);
    p.tx = tangent[0]; p.ty = tangent[1]; p.tz = tangent[2];
    p.rx = rightFlat[0] * cb + upFlat[0] * sb;
    p.ry = rightFlat[1] * cb + upFlat[1] * sb;
    p.rz = rightFlat[2] * cb + upFlat[2] * sb;
    p.nx = upFlat[0] * cb - rightFlat[0] * sb;
    p.ny = upFlat[1] * cb - rightFlat[1] * sb;
    p.nz = upFlat[2] * cb - rightFlat[2] * sb;
  }

  _generateTo(playerZ, aheadM) {
    const targetZ = playerZ - aheadM;
    while (this.points.length === 0 || this.cursorZ > targetZ) {
      this._pushNextSample();
      if (this.points.length > 4000) break; // safety guard
    }
  }

  update(playerZ) {
    this._generateTo(playerZ, ROAD_DEFAULTS.preloadAheadM);
    // Recycle points well behind player
    const recycleZ = playerZ + ROAD_DEFAULTS.keepBehindM;
    let drop = 0;
    while (drop < this.points.length - 40 && this.points[drop].z > recycleZ) {
      drop++;
    }
    if (drop > 16) {
      this.points.splice(0, drop);
      this.baseIdx += drop;
      this.lastQueryIdx = Math.max(0, this.lastQueryIdx - drop);
    }
  }

  // Smooth Catmull-Rom interpolation at arbitrary continuous arc-length index fIdx
  sampleAtFloatIndex(fIdx) {
    const local = fIdx - this.baseIdx;
    const i1 = clamp(Math.floor(local), 0, this.points.length - 1);
    const t = clamp(local - i1, 0, 1);
    const i0 = Math.max(0, i1 - 1);
    const i2 = Math.min(this.points.length - 1, i1 + 1);
    const i3 = Math.min(this.points.length - 1, i1 + 2);
    const p0 = this.points[i0], p1 = this.points[i1], p2 = this.points[i2], p3 = this.points[i3];

    const x = catmullRom(p0.x, p1.x, p2.x, p3.x, t);
    const y = catmullRom(p0.y, p1.y, p2.y, p3.y, t);
    const z = catmullRom(p0.z, p1.z, p2.z, p3.z, t);
    const normal = vec3Normalize([0, 0, 0], [
      lerp(p1.nx, p2.nx, t),
      lerp(p1.ny, p2.ny, t),
      lerp(p1.nz, p2.nz, t),
    ]);
    const right = vec3Normalize([0, 0, 0], [
      lerp(p1.rx, p2.rx, t),
      lerp(p1.ry, p2.ry, t),
      lerp(p1.rz, p2.rz, t),
    ]);
    const tangent = vec3Normalize([0, 0, 0], [
      lerp(p1.tx, p2.tx, t),
      lerp(p1.ty, p2.ty, t),
      lerp(p1.tz, p2.tz, t),
    ]);

    return {
      x, y, z,
      s: lerp(p1.s, p2.s, t),
      bank: lerp(p1.bank, p2.bank, t),
      curvature: lerp(p1.curvature, p2.curvature, t),
      biome: p1.biome,
      halfWidth: p1.halfWidth,
      normal,
      right,
      tangent,
      hasPuddle: p1.hasPuddle,
      puddleOffset: p1.puddleOffset,
      puddleRadius: p1.puddleRadius,
      hasIce: p1.hasIce,
    };
  }

  // Fast closest-point query for terrain flattening and 9-car surface/puddle physics!
  queryClosest(worldX, worldZ) {
    const n = this.points.length;
    if (n === 0) {
      return { dist: 999, lateral: 0, roadY: 0, normal: [0, 1, 0], right: [1, 0, 0], tangent: [0, 0, -1], biome: 'city', offroad: true, onShoulder: false, puddleImpulse: 0, icePatch: false, s: 0, halfWidth: this.halfWidth };
    }

    // Binary search along monotonically decreasing Z for O(log N) speed
    let lo = 0, hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.points[mid].z > worldZ) lo = mid + 1;
      else hi = mid;
    }

    const start = Math.max(0, lo - 4);
    const end = Math.min(n - 1, lo + 4);
    let bestIdx = lo;
    let bestD2 = Infinity;
    for (let i = start; i <= end; i++) {
      const p = this.points[i];
      const dx = worldX - p.x;
      const dz = worldZ - p.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestIdx = i;
      }
    }

    // Refine fraction along nearest segment
    const p = this.points[bestIdx];
    const relX = worldX - p.x;
    const relZ = worldZ - p.z;
    const forwardProj = relX * p.tx + relZ * p.tz;
    const fIdx = clamp(this.baseIdx + bestIdx + clamp(forwardProj / this.step, -1, 1), this.baseIdx, this.baseIdx + n - 1);
    const sample = this.sampleAtFloatIndex(fIdx);

    const dx = worldX - sample.x;
    const dz = worldZ - sample.z;
    const lateral = dx * sample.right[0] + dz * sample.right[2];
    const absLat = Math.abs(lateral);
    const offroad = absLat > sample.halfWidth + this.shoulderWidth * 0.4;
    const onShoulder = absLat > sample.halfWidth && !offroad;
    const dist = Math.hypot(dx, dz);

    let puddleImpulse = 0;
    if (sample.hasPuddle && Math.abs(lateral - sample.puddleOffset) < sample.puddleRadius) {
      puddleImpulse = lateral >= sample.puddleOffset ? 0.85 : -0.85;
    }

    return {
      dist,
      lateral,
      roadY: sample.y + (sample.right[1] * clamp(lateral, -sample.halfWidth, sample.halfWidth)),
      centerY: sample.y,
      centerX: sample.x,
      centerZ: sample.z,
      normal: sample.normal,
      right: sample.right,
      tangent: sample.tangent,
      biome: sample.biome,
      offroad,
      onShoulder,
      puddleImpulse,
      icePatch: sample.hasIce && absLat < sample.halfWidth,
      s: sample.s,
      halfWidth: sample.halfWidth,
      curvature: sample.curvature,
      bank: sample.bank,
    };
  }

  // Build GPU ribbon mesh buffers (interleaved position, normal, uv, surfaceMask)
  buildRibbonGeometry(subdivisions = 2) {
    const n = this.points.length;
    if (n < 2) return null;

    const totalRows = (n - 1) * subdivisions + 1;
    // 4 verts per row: [leftShoulderOuter, leftAsphalt, rightAsphalt, rightShoulderOuter]
    // Actually 2 clean outer verts covering asphalt + shoulders with UV u in [-1.30, 1.30]
    const totalWidthHalf = this.halfWidth + this.shoulderWidth;
    const stride = 11; // pos(3), normal(3), uv(2), meta(3: puddleX, puddleR, biomeCode)
    const verts = new Float32Array(totalRows * 2 * stride);
    const indices = new Uint32Array((totalRows - 1) * 6);

    let vi = 0;
    for (let r = 0; r < totalRows; r++) {
      const fIdx = this.baseIdx + r / subdivisions;
      const s = this.sampleAtFloatIndex(fIdx);
      const uHalf = totalWidthHalf / this.halfWidth;
      const vCoord = s.s * 0.085;
      const biomeCode = s.biome === 'mountain' ? 1.0 : s.biome === 'bridge' ? 2.0 : s.biome === 'coastal' ? 3.0 : s.biome === 'tunnel' ? 4.0 : 0.0;
      const puddleMask = s.hasPuddle ? 1.0 : 0.0;
      const puddleU = s.puddleOffset / this.halfWidth;

      // Left edge
      verts[vi++] = s.x - s.right[0] * totalWidthHalf;
      verts[vi++] = s.y - s.right[1] * totalWidthHalf + 0.02;
      verts[vi++] = s.z - s.right[2] * totalWidthHalf;
      verts[vi++] = s.normal[0]; verts[vi++] = s.normal[1]; verts[vi++] = s.normal[2];
      verts[vi++] = -uHalf; verts[vi++] = vCoord;
      verts[vi++] = puddleMask; verts[vi++] = puddleU; verts[vi++] = biomeCode;

      // Right edge
      verts[vi++] = s.x + s.right[0] * totalWidthHalf;
      verts[vi++] = s.y + s.right[1] * totalWidthHalf + 0.02;
      verts[vi++] = s.z + s.right[2] * totalWidthHalf;
      verts[vi++] = s.normal[0]; verts[vi++] = s.normal[1]; verts[vi++] = s.normal[2];
      verts[vi++] = uHalf; verts[vi++] = vCoord;
      verts[vi++] = puddleMask; verts[vi++] = puddleU; verts[vi++] = biomeCode;
    }

    let ii = 0;
    for (let r = 0; r < totalRows - 1; r++) {
      const a = r * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices[ii++] = a; indices[ii++] = b; indices[ii++] = c;
      indices[ii++] = b; indices[ii++] = d; indices[ii++] = c;
    }

    return { vertices: verts, indices, vertexCount: totalRows * 2, indexCount: indices.length, stride };
  }
}

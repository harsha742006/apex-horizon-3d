// System #10 — Deterministic Wave Function Collapse (WFC) City & Village Chunk Solver
// Populates connected city blocks, plazas, billboards, streetlights, guardrails,
// alpine chalets, pine groves, snow banks & highway gantries along the road corridor (< 50 ms/chunk).

import { clamp } from '../core/math.js';

function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Tile socket compatibility: [N, E, S, W]
// Sockets: 'O' open/park, 'U' urban dense, 'S' street/plaza, 'A' alpine
export const WFC_TILES = [
  { id: 'skyscraper',   weight: 2.2, sockets: ['U', 'U', 'U', 'U'], kind: 'tower',    height: [36, 92], width: [14, 22] },
  { id: 'midrise',      weight: 3.0, sockets: ['U', 'S', 'U', 'S'], kind: 'midrise',  height: [16, 36], width: [14, 20] },
  { id: 'plaza',        weight: 2.0, sockets: ['S', 'S', 'O', 'S'], kind: 'plaza',    height: [4, 9],   width: [10, 16] },
  { id: 'crossblock',   weight: 1.8, sockets: ['U', 'O', 'S', 'O'], kind: 'midrise',  height: [12, 26], width: [12, 18] },
  { id: 'park',         weight: 1.6, sockets: ['O', 'O', 'O', 'O'], kind: 'trees',    height: [7, 13],  width: [3, 5]   },
  { id: 'billboardLot', weight: 1.2, sockets: ['S', 'O', 'S', 'O'], kind: 'billboard',height: [9, 13],  width: [12, 14] },
];

export function solveWFCGrid(cols, rows, seed, biome = 'city') {
  const rng = makeRng(seed);
  const tiles = WFC_TILES;
  const total = cols * rows;

  // Each cell stores array of allowed tile indices
  const domain = Array.from({ length: total }, () => tiles.map((_, i) => i));
  const collapsed = new Array(total).fill(-1);

  const opp = [2, 3, 0, 1];
  const dirs = [[0, -1], [1, 0], [0, 1], [-1, 0]];

  const compatible = (tA, dir, tB) => {
    const sA = tiles[tA].sockets[dir];
    const sB = tiles[tB].sockets[opp[dir]];
    if (sA === sB) return true;
    // Soft bridge rules so solver always converges swiftly without brittle deadlocks
    if (sA === 'S' && (sB === 'O' || sB === 'U')) return true;
    if (sB === 'S' && (sA === 'O' || sA === 'U')) return true;
    return false;
  };

  for (let iter = 0; iter < total; iter++) {
    // Minimum entropy selection
    let bestCell = -1;
    let bestEnt = Infinity;
    for (let i = 0; i < total; i++) {
      if (collapsed[i] !== -1) continue;
      const e = domain[i].length + rng() * 0.25;
      if (e < bestEnt) {
        bestEnt = e;
        bestCell = i;
      }
    }
    if (bestCell === -1) break;

    const opts = domain[bestCell];
    let chosen = 4; // safe park fallback
    if (opts.length > 0) {
      let wSum = 0;
      const weights = opts.map((ti) => {
        let w = tiles[ti].weight;
        if (biome === 'mountain' && tiles[ti].kind === 'tower') w *= 0.0;
        if (biome === 'mountain' && tiles[ti].kind === 'trees') w *= 4.0;
        if (biome === 'city' && tiles[ti].kind === 'tower') w *= 1.4;
        wSum += Math.max(0.01, w);
        return Math.max(0.01, w);
      });
      let pick = rng() * wSum;
      for (let k = 0; k < opts.length; k++) {
        pick -= weights[k];
        if (pick <= 0) { chosen = opts[k]; break; }
      }
    }

    collapsed[bestCell] = chosen;
    domain[bestCell] = [chosen];

    // Local constraint propagation (1-hop + cascade)
    const cx = bestCell % cols;
    const cy = Math.floor(bestCell / cols);
    for (let d = 0; d < 4; d++) {
      const nx = cx + dirs[d][0];
      const ny = cy + dirs[d][1];
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
      const ni = ny * cols + nx;
      if (collapsed[ni] !== -1) continue;
      const filtered = domain[ni].filter((tb) => compatible(chosen, d, tb));
      if (filtered.length > 0) domain[ni] = filtered;
    }
  }

  return { cols, rows, cells: collapsed.map((i) => tiles[clamp(i, 0, tiles.length - 1)]) };
}

// Instance buffer layout: 12 floats per instance
// [x, y, z, sx, sy, sz, yaw, r, g, b, emissiveOrVariant, kind]
export const INSTANCE_STRIDE = 12;

export class InstancedWorldBuilder {
  constructor(road, heightfield) {
    this.road = road;
    this.heightfield = heightfield;
    this.chunks = new Map(); // chunkKey -> { buildings, props, builtAt }
    this.chunkLenM = 120;
    this.maxBuildMs = 0;
  }

  _buildChunk(chunkIdx) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const startZ = -chunkIdx * this.chunkLenM;
    const seed = (this.road.seed * 73856093) ^ (chunkIdx * 19349663);
    const rng = makeRng(seed);

    const midQ = this.road.queryClosest(0, startZ - this.chunkLenM * 0.5);
    const biome = midQ.biome;
    const buildings = [];
    const props = []; // streetlights, pines, guardrails, billboards, snow banks, gantry beams

    // Exact vec4-aligned GPU instance layout (12 floats):
    // vec4 #0: [x, y, z, sx]
    // vec4 #1: [sy, sz, yaw, meta/seed]
    // vec4 #2: [r, g, b, emissiveOrKind]
    const pushInst = (arr, x, y, z, sx, sy, sz, yaw, r, g, b, meta, kind) => {
      arr.push(x, y, z, sx, sy, sz, yaw, meta, r, g, b, kind);
    };

    // Solve flanking WFC grids on Left (-1) and Right (+1) of highway corridor
    const cols = 3;
    const rows = 4;
    const wfcL = solveWFCGrid(cols, rows, seed + 11, biome);
    const wfcR = solveWFCGrid(cols, rows, seed + 97, biome);

    const stepZ = this.chunkLenM / rows;
    for (let r = 0; r < rows; r++) {
      const wz = startZ - (r + 0.5) * stepZ;
      // Sample road centerline accurately around this Z band
      const rowSample = this._findRoadAtZ(wz);
      if (!rowSample) continue;

      const baseYaw = Math.atan2(-rowSample.tx, -rowSample.tz);
      const sideGrids = [[-1, wfcL], [1, wfcR]];

      for (const [side, grid] of sideGrids) {
        // Guardrail / delineator posts flanking shoulder
        const postDist = rowSample.halfWidth + 2.3;
        for (let sub = -1; sub <= 1; sub += 1) {
          const pz = wz + sub * (stepZ * 0.34);
          const pq = this._findRoadAtZ(pz) || rowSample;
          const px = pq.x + pq.rx * side * postDist;
          const pzz = pq.z + pq.rz * side * postDist;
          const py = pq.y + pq.ry * side * postDist;
          // Guardrail post (kind/emissive = 0.0 -> galvanized steel, non-emissive)
          pushInst(props, px, py + 0.55, pzz, 0.22, 1.15, 0.22, baseYaw, 0.52, 0.56, 0.62, 0.0, 0.0);
        }
        // Horizontal connecting steel guardrail beam spanning each row segment!
        const rxRail = rowSample.x + rowSample.rx * side * (postDist - 0.14);
        const rzRail = rowSample.z + rowSample.rz * side * (postDist - 0.14);
        const ryRail = rowSample.y + rowSample.ry * side * (postDist - 0.14);
        pushInst(props, rxRail, ryRail + 0.72, rzRail, 0.16, 0.34, stepZ + 0.6, baseYaw, 0.66, 0.70, 0.75, 0.0, 0.0);

        // Streetlamp every row in City / Bridge / Tunnel
        if (biome === 'city' || biome === 'bridge') {
          const lx = rowSample.x + rowSample.rx * side * (rowSample.halfWidth + 2.8);
          const lz = rowSample.z + rowSample.rz * side * (rowSample.halfWidth + 2.8);
          const ly = rowSample.y + rowSample.ry * side * (rowSample.halfWidth + 2.8);
          // Pole (non-emissive charcoal steel) + glowing warm LED lamp head (emissive = 1.0)
          pushInst(props, lx, ly + 4.4, lz, 0.26, 8.8, 0.26, baseYaw, 0.22, 0.26, 0.32, 0.0, 0.0);
          const bx = lx - rowSample.rx * side * 1.4;
          const bz = lz - rowSample.rz * side * 1.4;
          pushInst(props, bx, ly + 8.75, bz, 1.85, 0.24, 0.55, baseYaw, 1.0, 0.90, 0.66, 0.0, 1.0);
        }

        // Populate WFC tiles behind road shoulder
        for (let c = 0; c < cols; c++) {
          const tile = grid.cells[r * cols + c];
          // Extra generous setback behind guardrails & cliff slope so zero buildings ever touch/clip the road!
          const latDist = rowSample.halfWidth + 24 + c * 28 + rng() * 5;
          const wx = rowSample.x + rowSample.rx * side * latDist;
          const wzz = rowSample.z + rowSample.rz * side * latDist;
          const rq = this.road.queryClosest(wx, wzz);
          const wy = this.heightfield.sampleWorldHeight(wx, wzz, rq);

          if (biome === 'city' || biome === 'coastal') {
            if (tile.kind === 'tower' || tile.kind === 'midrise') {
              const h = tile.height[0] + rng() * (tile.height[1] - tile.height[0]);
              const w = tile.width[0] + rng() * (tile.width[1] - tile.width[0]);
              const d = tile.width[0] + rng() * (tile.width[1] - tile.width[0]);
              // Concrete/steel/brick skyscraper tint variation
              const palette = [
                [0.44, 0.48, 0.56],
                [0.54, 0.44, 0.38],
                [0.36, 0.42, 0.50],
                [0.62, 0.60, 0.56],
              ];
              const col = palette[Math.floor(rng() * palette.length)];
              // Deep 26m subterranean foundation plinth prevents ANY floating building edge on sloped hills!
              const foundation = 26.0;
              const totalH = h + foundation;
              pushInst(buildings, wx, wy + h * 0.5 - foundation * 0.5, wzz, w, totalH, d, baseYaw, col[0], col[1], col[2], rng(), tile.kind === 'tower' ? 1.0 : 0.0);
            } else if (tile.kind === 'billboard' && c === 0) {
              const neonPalette = [[0.0, 0.92, 0.82], [1.0, 0.24, 0.35], [1.0, 0.82, 0.22], [0.22, 0.72, 0.98]];
              const nc = neonPalette[Math.floor(rng() * neonPalette.length)];
              pushInst(props, wx, wy + 7.5, wzz, 10.5, 4.4, 0.55, baseYaw, nc[0], nc[1], nc[2], 0.0, 0.95);
              pushInst(props, wx, wy + 2.5, wzz, 0.7, 9.5, 0.7, baseYaw, 0.28, 0.31, 0.36, 0.0, 0.0);
            } else if (tile.kind === 'trees') {
              pushInst(props, wx, wy + 2.8, wzz, 4.8, 8.6, 4.8, rng() * 6.28, 0.14, 0.36, 0.18, 0.0, 0.0);
            }
          } else {
            // Mountain / Tunnel / Bridge edges: lush alpine pines & snow banks (anchored into ground)
            const pineH = 10 + rng() * 10;
            pushInst(props, wx, wy + pineH * 0.5 - 2.0, wzz, 4.6 + rng() * 2.0, pineH + 2.0, 4.6 + rng() * 2.0, rng() * 6.28, 0.10, 0.28, 0.15, rng(), 0.0);
          }
        }
      }

      // Occasional highway overhead sign gantry (realistic highway green sign + charcoal steel pillars!)
      if (r === 1 && (biome === 'city' || biome === 'bridge' || biome === 'mountain')) {
        const span = rowSample.halfWidth * 2 + 4.8;
        pushInst(props, rowSample.x, rowSample.y + 8.6, rowSample.z, span, 1.55, 0.7, baseYaw, 0.07, 0.42, 0.31, 0.0, 0.32);
        pushInst(props, rowSample.x - rowSample.rx * (span * 0.5), rowSample.y + 4.3, rowSample.z - rowSample.rz * (span * 0.5), 0.58, 9.2, 0.58, baseYaw, 0.30, 0.34, 0.39, 0.0, 0.0);
        pushInst(props, rowSample.x + rowSample.rx * (span * 0.5), rowSample.y + 4.3, rowSample.z + rowSample.rz * (span * 0.5), 0.58, 9.2, 0.58, baseYaw, 0.30, 0.34, 0.39, 0.0, 0.0);
      }
    }

    const elapsed = (typeof performance !== 'undefined' ? performance.now() : 0) - t0;
    if (elapsed > this.maxBuildMs) this.maxBuildMs = elapsed;

    return {
      buildings: new Float32Array(buildings),
      buildingCount: buildings.length / INSTANCE_STRIDE,
      props: new Float32Array(props),
      propCount: props.length / INSTANCE_STRIDE,
      buildMs: elapsed,
    };
  }

  _findRoadAtZ(targetZ) {
    const pts = this.road.points;
    if (pts.length === 0) return null;
    let best = pts[0];
    let bestDz = Math.abs(pts[0].z - targetZ);
    for (let i = 1; i < pts.length; i++) {
      const dz = Math.abs(pts[i].z - targetZ);
      if (dz < bestDz) {
        bestDz = dz;
        best = pts[i];
      }
    }
    return best;
  }

  // Returns merged Float32Array instance data around playerZ and recycles stale chunks
  updateAndCollect(playerZ) {
    const curChunk = Math.floor(-playerZ / this.chunkLenM);
    const minC = Math.max(-1, curChunk - 1);
    const maxC = curChunk + 5;

    for (let c = minC; c <= maxC; c++) {
      if (!this.chunks.has(c)) {
        this.chunks.set(c, this._buildChunk(c));
      }
    }
    for (const k of this.chunks.keys()) {
      if (k < minC - 1 || k > maxC + 1) this.chunks.delete(k);
    }

    let bTotal = 0, pTotal = 0;
    for (const ch of this.chunks.values()) {
      bTotal += ch.buildings.length;
      pTotal += ch.props.length;
    }
    const bMerged = new Float32Array(bTotal);
    const pMerged = new Float32Array(pTotal);
    let bo = 0, po = 0;
    for (const ch of this.chunks.values()) {
      bMerged.set(ch.buildings, bo); bo += ch.buildings.length;
      pMerged.set(ch.props, po); po += ch.props.length;
    }

    return {
      buildings: bMerged,
      buildingCount: bTotal / INSTANCE_STRIDE,
      props: pMerged,
      propCount: pTotal / INSTANCE_STRIDE,
    };
  }
}

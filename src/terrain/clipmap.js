// System #2 — Geometry Clipmaps (Nested Concentric Power-of-Two LOD Rings)
// Snaps ring origins to texel increments around the player car XZ to eliminate shimmer/popping,
// with vertex morph factor & outer-skirt stitching for zero cracks to the horizon!

export class GeometryClipmap {
  constructor(options = {}) {
    this.levels = options.levels || 5;        // 5 nested rings reaching > 1400m to horizon
    this.gridCells = options.gridCells || 48; // even integer grid resolution per ring
    this.baseStepM = options.baseStepM || 2.0;// finest LOD texel spacing (meters)
    this.ringGeometries = [];
    this.buildRingTemplates();
  }

  // Returns grid cell spacing (meters) at ring level L
  getLevelScale(level) {
    return this.baseStepM * (1 << level);
  }

  // Snap ring origin to exact coarse grid increment to stop vertex swimming/shimmer!
  getSnappedOrigin(level, camX, camZ) {
    const snapUnit = this.getLevelScale(level) * 2; // 2x spacing aligns with parent ring vertices!
    return [
      Math.floor(camX / snapUnit) * snapUnit,
      Math.floor(camZ / snapUnit) * snapUnit,
    ];
  }

  // Generate shared ring vertex/index template (local normalized grid coords + downward skirt!)
  // Ring 0 is solid; rings 1..L-1 hollow out the inner square covered by ring L-1.
  buildRingTemplates() {
    this.ringGeometries = [];
    const G = this.gridCells;
    const half = G / 2;
    const innerHalf = G / 4;

    for (let level = 0; level < this.levels; level++) {
      const verts = []; // [lx, lz, morphWeight, isSkirt]
      const indices = [];

      const pushVert = (gx, gz, isSkirt = 0) => {
        // Compute morph factor near outer ring edge so vertices blend smoothly into parent LOD
        const dx = Math.abs(gx) / half;
        const dz = Math.abs(gz) / half;
        const edge = Math.max(dx, dz);
        const morph = Math.max(0, Math.min(1, (edge - 0.72) / 0.28));
        verts.push(gx, gz, morph, isSkirt);
        return (verts.length / 4) - 1;
      };

      const cellMap = new Int32Array((G + 1) * (G + 1)).fill(-1);
      const getV = (ix, iz) => {
        const key = iz * (G + 1) + ix;
        if (cellMap[key] !== -1) return cellMap[key];
        const idx = pushVert(ix - half, iz - half, 0);
        cellMap[key] = idx;
        return idx;
      };

      for (let iz = 0; iz < G; iz++) {
        for (let ix = 0; ix < G; ix++) {
          // Hollow out interior covered by finer child ring
          if (level > 0) {
            const cx = ix - half + 0.5;
            const cz = iz - half + 0.5;
            if (Math.abs(cx) < innerHalf && Math.abs(cz) < innerHalf) continue;
          }
          const a = getV(ix, iz);
          const b = getV(ix + 1, iz);
          const c = getV(ix, iz + 1);
          const d = getV(ix + 1, iz + 1);
          indices.push(a, c, b, b, c, d);
        }
      }

      // Add subtle vertical skirt around the inner seam of rings > 0 to guarantee zero hairline cracks
      if (level > 0) {
        const sMin = half - innerHalf;
        const sMax = half + innerHalf;
        const addSkirtEdge = (x0, z0, x1, z1) => {
          const topA = getV(x0, z0);
          const topB = getV(x1, z1);
          const botA = pushVert(x0 - half, z0 - half, 1);
          const botB = pushVert(x1 - half, z1 - half, 1);
          indices.push(topA, botA, topB, topB, botA, botB);
        };
        for (let i = sMin; i < sMax; i++) {
          addSkirtEdge(i, sMin, i + 1, sMin);
          addSkirtEdge(i + 1, sMax, i, sMax);
          addSkirtEdge(sMin, i + 1, sMin, i);
          addSkirtEdge(sMax, i, sMax, i + 1);
        }
      }

      this.ringGeometries.push({
        level,
        scale: this.getLevelScale(level),
        vertices: new Float32Array(verts),
        indices: new Uint32Array(indices),
      });
    }
  }

  getMaxRadiusMeters() {
    return (this.gridCells / 2) * this.getLevelScale(this.levels - 1);
  }
}

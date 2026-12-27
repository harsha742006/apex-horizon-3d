// Stage 4A — Shared Hero-Grade Modern Supercar Factory (Player + All 8 Rivals)
// Allocates ONE shared GPU buffer library across all 9 cars (zero duplicated geometry!).
// Includes: sculpted aerodynamic body shell, flared wheel arches, cabin greenhouse + interior silhouette,
// carbon splitter/skirts/diffuser, active rear wing airbrake, animated windshield wipers,
// dual chrome exhausts, LED headlights/DRLs, full-width LED tail/brake bar, amber hazards,
// and 4 independent multi-spoke alloy wheels + tires + brake calipers + glowing brake discs.

import { quatToMat4, vec3Cross, vec3Normalize } from '../core/math.js';

// Material IDs matching CAR_FS
export const CAR_MAT = {
  PAINT: 0,
  CARBON: 1,
  GLASS: 2,
  ALLOY: 3,
  TIRE: 4,
  CALIPER: 5,
  ROTOR: 6,
  HEADLIGHT: 7,
  TAILLIGHT: 8,
  AMBER: 9,
  REVERSE: 10,
  DARK: 11,
};

// Wheel mount offsets relative to chassis origin: [FL, FR, RL, RR] (flush widebody fitment!)
export const WHEEL_MOUNTS = [
  { x: -0.92, y: 0.34, z: -1.34, front: true, side: -1 },
  { x:  0.92, y: 0.34, z: -1.34, front: true, side:  1 },
  { x: -0.96, y: 0.35, z:  1.32, front: false, side: -1 },
  { x:  0.96, y: 0.35, z:  1.32, front: false, side:  1 },
];

// Simple geometry builder collecting interleaved [x,y,z, nx,ny,nz, u,v, matId]
class MeshBuilder {
  constructor() {
    this.verts = [];
    this.indices = [];
  }

  _pushVert(p, n, uv, matId) {
    this.verts.push(p[0], p[1], p[2], n[0], n[1], n[2], uv[0], uv[1], matId);
    return (this.verts.length / 9) - 1;
  }

  addBox(cx, cy, cz, sx, sy, sz, matId, tiltX = 0) {
    const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
    const ct = Math.cos(tiltX), st = Math.sin(tiltX);
    const xform = (x, y, z) => [cx + x, cy + y * ct - z * st, cz + y * st + z * ct];
    const xformN = (nx, ny, nz) => [nx, ny * ct - nz * st, ny * st + nz * ct];

    const faces = [
      { n: [0, 0, 1],  pts: [[-hx,-hy, hz], [ hx,-hy, hz], [ hx, hy, hz], [-hx, hy, hz]] },
      { n: [0, 0,-1],  pts: [[ hx,-hy,-hz], [-hx,-hy,-hz], [-hx, hy,-hz], [ hx, hy,-hz]] },
      { n: [-1,0, 0],  pts: [[-hx,-hy,-hz], [-hx,-hy, hz], [-hx, hy, hz], [-hx, hy,-hz]] },
      { n: [1, 0, 0],  pts: [[ hx,-hy, hz], [ hx,-hy,-hz], [ hx, hy,-hz], [ hx, hy, hz]] },
      { n: [0, 1, 0],  pts: [[-hx, hy, hz], [ hx, hy, hz], [ hx, hy,-hz], [-hx, hy,-hz]] },
      { n: [0,-1, 0],  pts: [[-hx,-hy,-hz], [ hx,-hy,-hz], [ hx,-hy, hz], [-hx,-hy, hz]] },
    ];
    for (const f of faces) {
      const wn = xformN(f.n[0], f.n[1], f.n[2]);
      const base = this.verts.length / 9;
      this._pushVert(xform(...f.pts[0]), wn, [0, 0], matId);
      this._pushVert(xform(...f.pts[1]), wn, [1, 0], matId);
      this._pushVert(xform(...f.pts[2]), wn, [1, 1], matId);
      this._pushVert(xform(...f.pts[3]), wn, [0, 1], matId);
      this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }

  addCylinderX(cx, cy, cz, radius, width, segs, matId, uScale = 1) {
    const hw = width * 0.5;
    // Outer radial band (strict CCW outward winding!)
    const base = this.verts.length / 9;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      this._pushVert([cx - hw, cy + sa * radius, cz + ca * radius], [0, sa, ca], [i / segs * uScale, 0], matId);
      this._pushVert([cx + hw, cy + sa * radius, cz + ca * radius], [0, sa, ca], [i / segs * uScale, 1], matId);
    }
    for (let i = 0; i < segs; i++) {
      const a = base + i * 2;
      this.indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    // Side caps (CCW outward)
    for (const side of [-1, 1]) {
      const center = this._pushVert([cx + side * hw, cy, cz], [side, 0, 0], [0.5, 0.5], matId);
      const ringStart = this.verts.length / 9;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        this._pushVert([cx + side * hw, cy + sa * radius, cz + ca * radius], [side, 0, 0], [0.5 + ca * 0.5, 0.5 + sa * 0.5], matId);
      }
      for (let i = 0; i < segs; i++) {
        if (side > 0) this.indices.push(center, ringStart + i + 1, ringStart + i);
        else this.indices.push(center, ringStart + i, ringStart + i + 1);
      }
    }
  }

  addCylinderZ(cx, cy, cz, radius, length, segs, matId) {
    const hl = length * 0.5;
    const base = this.verts.length / 9;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      this._pushVert([cx + ca * radius, cy + sa * radius, cz - hl], [ca, sa, 0], [i / segs, 0], matId);
      this._pushVert([cx + ca * radius, cy + sa * radius, cz + hl], [ca, sa, 0], [i / segs, 1], matId);
    }
    for (let i = 0; i < segs; i++) {
      const a = base + i * 2;
      this.indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }

  // Add lofted closed cross-section shell with TRUE OUTWARD CCW winding AND smooth averaged normals!
  addLoftedBody(stations, matId) {
    const ringCount = stations.length;
    const profLen = stations[0].profile.length;

    // Precompute smooth vertex normals by accumulating adjacent outward quad normals
    const vNorms = Array.from({ length: ringCount }, () =>
      Array.from({ length: profLen }, () => [0, 0, 0])
    );

    const getPos = (r, p) => {
      const st = stations[r];
      const pt = st.profile[(p + profLen) % profLen];
      return [pt[0], pt[1], st.z];
    };

    for (let r = 0; r < ringCount - 1; r++) {
      for (let p = 0; p < profLen; p++) {
        const pn = (p + 1) % profLen;
        const p00 = getPos(r, p);
        const p01 = getPos(r, pn);
        const p10 = getPos(r + 1, p);
        const p11 = getPos(r + 1, pn);
        // Outward normal for clockwise profile viewed from -Z advancing toward +Z:
        const e1 = [p01[0] - p00[0], p01[1] - p00[1], p01[2] - p00[2]];
        const e2 = [p10[0] - p00[0], p10[1] - p00[1], p10[2] - p00[2]];
        let n = vec3Cross([0, 0, 0], e2, e1);
        const ringAvgY = (
          stations[r].profile.reduce((s, pt) => s + pt[1], 0) +
          stations[r + 1].profile.reduce((s, pt) => s + pt[1], 0)
        ) / (profLen * 2);
        const spineZ = (stations[0].z + stations[ringCount - 1].z) * 0.5;
        const cx = (p00[0] + p01[0] + p10[0] + p11[0]) * 0.25;
        const cy = (p00[1] + p01[1] + p10[1] + p11[1]) * 0.25 - ringAvgY;
        const cz = (p00[2] + p01[2] + p10[2] + p11[2]) * 0.25 - spineZ;
        if (n[0] * cx + n[1] * cy + n[2] * cz < 0) n = [-n[0], -n[1], -n[2]];
        n = vec3Normalize(n, n);
        for (const [rr, pp] of [[r, p], [r, pn], [r + 1, p], [r + 1, pn]]) {
          vNorms[rr][pp][0] += n[0];
          vNorms[rr][pp][1] += n[1];
          vNorms[rr][pp][2] += n[2];
        }
      }
    }
    for (let r = 0; r < ringCount; r++) {
      for (let p = 0; p < profLen; p++) {
        vec3Normalize(vNorms[r][p], vNorms[r][p]);
      }
    }

    // Emit shared-normal smooth quads with verified outward CCW winding
    for (let r = 0; r < ringCount - 1; r++) {
      for (let p = 0; p < profLen; p++) {
        const pn = (p + 1) % profLen;
        const p00 = getPos(r, p);
        const p01 = getPos(r, pn);
        const p10 = getPos(r + 1, p);
        const p11 = getPos(r + 1, pn);

        const e1 = [p10[0] - p00[0], p10[1] - p00[1], p10[2] - p00[2]];
        const e2 = [p01[0] - p00[0], p01[1] - p00[1], p01[2] - p00[2]];
        const triN = vec3Cross([0, 0, 0], e1, e2);
        const avgN = vNorms[r][p];
        const flip = (triN[0] * avgN[0] + triN[1] * avgN[1] + triN[2] * avgN[2]) < 0;

        const base = this.verts.length / 9;
        this._pushVert(p00, vNorms[r][p], [p / profLen, r / ringCount], matId);
        this._pushVert(p01, vNorms[r][pn], [pn / profLen, r / ringCount], matId);
        this._pushVert(p10, vNorms[r + 1][p], [p / profLen, (r + 1) / ringCount], matId);
        this._pushVert(p11, vNorms[r + 1][pn], [pn / profLen, (r + 1) / ringCount], matId);
        if (flip) {
          this.indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
        } else {
          this.indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
        }
      }
    }

    // Front (-Z) & rear (+Z) end caps with verified outward CCW winding
    for (const endIdx of [0, ringCount - 1]) {
      const st = stations[endIdx];
      const nz = endIdx === 0 ? -1 : 1;
      let avgY = 0;
      for (const pt of st.profile) avgY += pt[1];
      avgY /= profLen;
      const center = this._pushVert([0, avgY, st.z], [0, 0, nz], [0.5, 0.5], matId);
      const start = this.verts.length / 9;
      for (let p = 0; p < profLen; p++) {
        this._pushVert([st.profile[p][0], st.profile[p][1], st.z], [0, 0, nz], [0.5 + st.profile[p][0] * 0.5, 0.5 + (st.profile[p][1] - avgY) * 0.5], matId);
      }
      for (let p = 0; p < profLen; p++) {
        const pn = (p + 1) % profLen;
        const a = st.profile[p], b = st.profile[pn];
        const cz = (a[0] - 0) * (b[1] - avgY) - (a[1] - avgY) * (b[0] - 0);
        if ((nz > 0 && cz >= 0) || (nz < 0 && cz < 0)) {
          this.indices.push(center, start + p, start + pn);
        } else {
          this.indices.push(center, start + pn, start + p);
        }
      }
    }
  }

  build() {
    return {
      vertices: new Float32Array(this.verts),
      indices: new Uint16Array(this.indices),
      vertexCount: this.verts.length / 9,
      indexCount: this.indices.length,
    };
  }
}

// Build lower sculpted widebody chassis (flared wheel arches, hood scoop contour, tapered waist, muscular rear!)
function buildChassisData() {
  const b = new MeshBuilder();
  const makeProfile = (halfW, botY, beltY, deckY, deckHalfW) => [
    [-halfW, botY],
    [-halfW * 1.04, (botY + beltY) * 0.5],
    [-halfW * 0.96, beltY],
    [-deckHalfW, deckY],
    [ deckHalfW, deckY],
    [ halfW * 0.96, beltY],
    [ halfW * 1.04, (botY + beltY) * 0.5],
    [ halfW, botY],
  ];

  // Station profile running nose (-2.26m) -> rear diffuser (+2.24m)
  // Raised fenders clear top of tires cleanly with zero wheel-arch clipping!
  b.addLoftedBody([
    { z: -2.26, profile: makeProfile(0.84, 0.24, 0.44, 0.52, 0.62) }, // low front nose splitter lip
    { z: -1.85, profile: makeProfile(0.98, 0.22, 0.62, 0.72, 0.78) }, // front flared wheel arch lead
    { z: -1.34, profile: makeProfile(1.04, 0.24, 0.71, 0.79, 0.84) }, // front axle arch clears tire cleanly!
    { z: -0.78, profile: makeProfile(0.96, 0.22, 0.70, 0.80, 0.78) }, // sculpted door waist
    { z:  0.42, profile: makeProfile(0.99, 0.22, 0.73, 0.84, 0.80) }, // cabin haunch transition
    { z:  1.32, profile: makeProfile(1.06, 0.24, 0.76, 0.88, 0.86) }, // wide rear axle fender
    { z:  1.96, profile: makeProfile(1.00, 0.28, 0.77, 0.90, 0.80) }, // muscular rear deck
    { z:  2.24, profile: makeProfile(0.90, 0.34, 0.75, 0.86, 0.74) }, // rear tail / ducktail lip
  ], CAR_MAT.PAINT);

  // Sculpted sleek cabin greenhouse (solid outward tinted glass!)
  b.addLoftedBody([
    { z: -0.78, profile: makeProfile(0.75, 0.77, 0.80, 0.82, 0.72) }, // windshield base cowl
    { z: -0.18, profile: makeProfile(0.67, 0.80, 1.06, 1.17, 0.53) }, // raked windshield top
    { z:  0.62, profile: makeProfile(0.66, 0.82, 1.05, 1.16, 0.52) }, // sleek fastback roof
    { z:  1.42, profile: makeProfile(0.70, 0.84, 0.88, 0.90, 0.60) }, // rear glass fastback slope
  ], CAR_MAT.GLASS);

  // Flush integrated roof paint cap & sleek aero side mirrors
  b.addBox(0, 1.162, 0.22, 0.98, 0.036, 0.80, CAR_MAT.PAINT);
  b.addBox(-0.98, 0.84, -0.52, 0.20, 0.08, 0.13, CAR_MAT.CARBON);
  b.addBox( 0.98, 0.84, -0.52, 0.20, 0.08, 0.13, CAR_MAT.CARBON);

  // Minimal dark interior silhouette (dashboard, bucket seats, roll bar)
  b.addBox(0, 0.83, -0.34, 1.18, 0.18, 0.32, CAR_MAT.DARK); // dashboard
  b.addBox(-0.34, 0.84, 0.22, 0.38, 0.42, 0.12, CAR_MAT.DARK); // left bucket seat
  b.addBox( 0.34, 0.84, 0.22, 0.38, 0.42, 0.12, CAR_MAT.DARK); // right bucket seat
  b.addBox(0, 1.04, 0.58, 1.08, 0.05, 0.05, CAR_MAT.ALLOY); // roll cage bar

  // Carbon fiber aero kit (front splitter, side skirts, aggressive rear diffuser + strakes)
  b.addBox(0, 0.19, -2.14, 1.94, 0.06, 0.54, CAR_MAT.CARBON); // front splitter
  b.addBox(-0.96, 0.21, 0.0, 0.14, 0.08, 2.38, CAR_MAT.CARBON); // left skirt
  b.addBox( 0.96, 0.21, 0.0, 0.14, 0.08, 2.38, CAR_MAT.CARBON); // right skirt
  b.addBox(0, 0.28, 2.16, 1.72, 0.22, 0.34, CAR_MAT.CARBON); // rear diffuser block
  for (const fx of [-0.52, -0.26, 0.0, 0.26, 0.52]) {
    b.addBox(fx, 0.26, 2.28, 0.04, 0.22, 0.18, CAR_MAT.CARBON); // diffuser strakes
  }

  // Front air intake grille & dual chrome exhaust tips with recessed dark inner core (no sky bleed!)
  b.addBox(0, 0.36, -2.25, 1.18, 0.20, 0.06, CAR_MAT.DARK);
  // Dual chrome exhaust tips with flush dark recessed core (zero sky bleed!)
  b.addCylinderZ(-0.36, 0.34, 2.27, 0.082, 0.24, 14, CAR_MAT.ALLOY);
  b.addCylinderZ( 0.36, 0.34, 2.27, 0.082, 0.24, 14, CAR_MAT.ALLOY);
  b.addBox(-0.36, 0.34, 2.385, 0.125, 0.125, 0.03, CAR_MAT.DARK);
  b.addBox( 0.36, 0.34, 2.385, 0.125, 0.125, 0.03, CAR_MAT.DARK);

  // Rear wing pylons (fixed; upper wing blade rotates independently as active airbrake!)
  b.addBox(-0.46, 0.98, 2.02, 0.055, 0.28, 0.26, CAR_MAT.CARBON);
  b.addBox( 0.46, 0.98, 2.02, 0.055, 0.28, 0.26, CAR_MAT.CARBON);

  // Flush Emissive Lighting Pods: LED Headlights/DRLs, Full-Width Tail/Brake Bar, Hazards, Reverse & Plate
  b.addBox(-0.62, 0.56, -2.13, 0.36, 0.065, 0.08, CAR_MAT.HEADLIGHT, 0.18);
  b.addBox( 0.62, 0.56, -2.13, 0.36, 0.065, 0.08, CAR_MAT.HEADLIGHT, 0.18);
  b.addBox(0, 0.72, 2.23, 1.66, 0.075, 0.05, CAR_MAT.TAILLIGHT); // signature flush LED rear bar!
  b.addBox(-0.78, 0.62, 2.23, 0.13, 0.06, 0.05, CAR_MAT.AMBER);
  b.addBox( 0.78, 0.62, 2.23, 0.13, 0.06, 0.05, CAR_MAT.AMBER);
  b.addBox(-0.76, 0.50, -2.17, 0.11, 0.05, 0.05, CAR_MAT.AMBER);
  b.addBox( 0.76, 0.50, -2.17, 0.11, 0.05, 0.05, CAR_MAT.AMBER);
  b.addBox(-0.28, 0.56, 2.24, 0.14, 0.05, 0.04, CAR_MAT.REVERSE);
  b.addBox( 0.28, 0.56, 2.24, 0.14, 0.05, 0.04, CAR_MAT.REVERSE);
  b.addBox(0, 0.55, 2.24, 0.34, 0.10, 0.035, CAR_MAT.REVERSE); // illuminated plate

  return b.build();
}

// Articulated active rear wing blade (rotates around local X to act as airbrake!)
function buildWingData() {
  const b = new MeshBuilder();
  b.addBox(0, 0, 0, 1.88, 0.05, 0.36, CAR_MAT.CARBON);
  b.addBox(-0.94, 0.02, 0.02, 0.045, 0.22, 0.44, CAR_MAT.PAINT); // endplate L
  b.addBox( 0.94, 0.02, 0.02, 0.045, 0.22, 0.44, CAR_MAT.PAINT); // endplate R
  return b.build();
}

// Single windshield wiper blade (sweeps across front glass in Rain/Snow!)
function buildWiperData() {
  const b = new MeshBuilder();
  b.addBox(0.28, 0.0, 0.0, 0.58, 0.022, 0.032, CAR_MAT.DARK);
  return b.build();
}

// Independent rotating wheel assembly: solid CCW wide rubber tire + 5-spoke alloy rim + inner glowing brake disc!
function buildWheelSpinData() {
  const b = new MeshBuilder();
  b.addCylinderX(0, 0, 0, 0.33, 0.28, 22, CAR_MAT.TIRE, 2);
  b.addCylinderX(0, 0, 0, 0.22, 0.295, 18, CAR_MAT.ALLOY, 1);
  // 5 sculpted spokes recessed neatly inside tire rim face
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    b.addBox(0, Math.sin(a) * 0.11, Math.cos(a) * 0.11, 0.302, 0.042, 0.17, CAR_MAT.ALLOY, a);
  }
  b.addCylinderX(0, 0, 0, 0.155, 0.298, 16, CAR_MAT.ROTOR, 1); // glowing heated rotor disc
  return b.build();
}

// Fixed brake caliper tucked INSIDE the wheel rim hugging the rotor (never protrudes!)
function buildCaliperData() {
  const b = new MeshBuilder();
  b.addBox(0, 0.04, -0.11, 0.16, 0.11, 0.07, CAR_MAT.CALIPER);
  return b.build();
}

// Shared GPU buffer pool allocated ONCE across ALL 9 cars (Player + 8 Rivals)
export class SharedCarMeshes {
  constructor(gl = null) {
    this.gl = gl;
    this.chassisData = buildChassisData();
    this.wingData = buildWingData();
    this.wiperData = buildWiperData();
    this.wheelData = buildWheelSpinData();
    this.caliperData = buildCaliperData();
    this.gpu = {};
    this.allocationCount = 0;
    if (gl) this._uploadAll();
  }

  _uploadMesh(data) {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data.vertices, gl.STATIC_DRAW);
    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.indices, gl.STATIC_DRAW);

    const stride = 9 * 4;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, stride, 24);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 32);
    gl.bindVertexArray(null);
    this.allocationCount++;
    return { vao, indexCount: data.indices.length, vbo, ibo };
  }

  _uploadAll() {
    this.gpu.chassis = this._uploadMesh(this.chassisData);
    this.gpu.wing = this._uploadMesh(this.wingData);
    this.gpu.wiper = this._uploadMesh(this.wiperData);
    this.gpu.wheel = this._uploadMesh(this.wheelData);
    this.gpu.caliper = this._uploadMesh(this.caliperData);
  }
}

function mulMat4(out, a, b) {
  const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
  const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
  const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
  const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
  for (let i = 0; i < 4; i++) {
    const b0 = b[i * 4], b1 = b[i * 4 + 1], b2 = b[i * 4 + 2], b3 = b[i * 4 + 3];
    out[i * 4] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
    out[i * 4 + 1] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
    out[i * 4 + 2] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
    out[i * 4 + 3] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
  }
  return out;
}

function mat4LocalTransform(out, tx, ty, tz, rx, ry, rz) {
  const cx = Math.cos(rx), sx = Math.sin(rx);
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const cz = Math.cos(rz), sz = Math.sin(rz);
  // R = Ry * Rx * Rz
  out[0] = cy * cz + sy * sx * sz;
  out[1] = cx * sz;
  out[2] = -sy * cz + cy * sx * sz;
  out[3] = 0;
  out[4] = -cy * sz + sy * sx * cz;
  out[5] = cx * cz;
  out[6] = sy * sz + cy * sx * cz;
  out[7] = 0;
  out[8] = sy * cx;
  out[9] = -sx;
  out[10] = cy * cx;
  out[11] = 0;
  out[12] = tx;
  out[13] = ty;
  out[14] = tz;
  out[15] = 1;
  return out;
}

function hexToNormRgb(hex) {
  const clean = (hex || '#e11d48').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const n = parseInt(full, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// Single reusable hero factory for Player AND all 8 Rivals!
export function createRaceCar(sharedMeshes, options = {}) {
  const modelMat = new Float32Array(16);
  const localMat = new Float32Array(16);
  const partMat = new Float32Array(16);

  return {
    id: options.id || 'car',
    number: options.number || '01',
    name: options.name || 'APEX',
    meshes: sharedMeshes, // Shared reference — zero duplicated buffers!
    paint: Array.isArray(options.primary) ? options.primary : hexToNormRgb(options.primary || '#e11d48'),
    stripe: Array.isArray(options.secondary) ? options.secondary : hexToNormRgb(options.secondary || '#f8fafc'),
    accent: Array.isArray(options.accent) ? options.accent : hexToNormRgb(options.accent || '#facc15'),
    position: options.position || [0, 0, 0],
    quaternion: options.quaternion || [0, 0, 0, 1],
    steerAngle: 0,
    wheelSpin: [0, 0, 0, 0],
    wheelCompression: [0.5, 0.5, 0.5, 0.5],
    brakeGlow: [0, 0, 0, 0],
    rearWingAngle: 0,
    wipersPhase: 0,
    braking: false,
    reversing: false,
    headlights: true,
    hazardOn: false,
    _modelMat: modelMat,
    _localMat: localMat,
    _partMat: partMat,

    draw(gl, carProg, viewProj, weatherRain, weatherSnow, time) {
      const m = this.meshes.gpu;
      if (!m || !m.chassis) return;

      gl.useProgram(carProg);
      gl.uniformMatrix4fv(gl.getUniformLocation(carProg, 'uViewProj'), false, viewProj);
      gl.uniform3fv(gl.getUniformLocation(carProg, 'uPaintColor'), this.paint);
      gl.uniform3fv(gl.getUniformLocation(carProg, 'uStripeColor'), this.stripe);
      gl.uniform3fv(gl.getUniformLocation(carProg, 'uAccentColor'), this.accent);
      gl.uniform1f(gl.getUniformLocation(carProg, 'uWeatherRain'), weatherRain);
      gl.uniform1f(gl.getUniformLocation(carProg, 'uWeatherSnow'), weatherSnow);
      gl.uniform1f(gl.getUniformLocation(carProg, 'uBraking'), this.braking ? 1 : 0);
      gl.uniform1f(gl.getUniformLocation(carProg, 'uReversing'), this.reversing ? 1 : 0);
      gl.uniform1f(gl.getUniformLocation(carProg, 'uHeadlights'), this.headlights ? 1 : 0);
      gl.uniform1f(gl.getUniformLocation(carProg, 'uHazardOn'), this.hazardOn ? 1 : 0);
      gl.uniform1f(gl.getUniformLocation(carProg, 'uTime'), time);

      // Chassis root matrix from Quaternion orientation!
      quatToMat4(modelMat, this.quaternion, this.position[0], this.position[1], this.position[2]);
      gl.uniform1f(gl.getUniformLocation(carProg, 'uBrakeGlow'), 0);
      gl.uniformMatrix4fv(gl.getUniformLocation(carProg, 'uModel'), false, modelMat);
      gl.bindVertexArray(m.chassis.vao);
      gl.drawElements(gl.TRIANGLES, m.chassis.indexCount, gl.UNSIGNED_SHORT, 0);

      // Active Rear Wing Airbrake (per-rival wingScaleX for distinct silhouette readability!)
      const wsx = this.wingScaleX || 1.0;
      mat4LocalTransform(localMat, 0, 1.12, 2.04, -this.rearWingAngle, 0, 0);
      localMat[0] *= wsx; localMat[1] *= wsx; localMat[2] *= wsx;
      mulMat4(partMat, modelMat, localMat);
      gl.uniformMatrix4fv(gl.getUniformLocation(carProg, 'uModel'), false, partMat);
      gl.bindVertexArray(m.wing.vao);
      gl.drawElements(gl.TRIANGLES, m.wing.indexCount, gl.UNSIGNED_SHORT, 0);

      // Animated Windshield Wipers (active in Rain/Snow!)
      const wiperActive = Math.max(weatherRain, weatherSnow) > 0.08;
      const sweep = wiperActive ? Math.sin(this.wipersPhase) * 0.42 + 0.36 : 0.05;
      for (const wx of [-0.46, 0.08]) {
        mat4LocalTransform(localMat, wx, 0.81, -0.70, 0.25, 0.0, sweep);
        mulMat4(partMat, modelMat, localMat);
        gl.uniformMatrix4fv(gl.getUniformLocation(carProg, 'uModel'), false, partMat);
        gl.bindVertexArray(m.wiper.vao);
        gl.drawElements(gl.TRIANGLES, m.wiper.indexCount, gl.UNSIGNED_SHORT, 0);
      }

      // 4 Independent Wheel + Caliper + Glowing Brake Rotor Assemblies
      for (let i = 0; i < 4; i++) {
        const w = WHEEL_MOUNTS[i];
        const compOffset = (this.wheelCompression[i] - 0.5) * 0.14;
        const steer = w.front ? this.steerAngle : 0;
        const wy = w.y + compOffset;

        // Spinning tire + alloy spokes + rotor
        mat4LocalTransform(localMat, w.x, wy, w.z, -this.wheelSpin[i], steer, 0);
        mulMat4(partMat, modelMat, localMat);
        gl.uniform1f(gl.getUniformLocation(carProg, 'uBrakeGlow'), this.brakeGlow[i] || 0);
        gl.uniformMatrix4fv(gl.getUniformLocation(carProg, 'uModel'), false, partMat);
        gl.bindVertexArray(m.wheel.vao);
        gl.drawElements(gl.TRIANGLES, m.wheel.indexCount, gl.UNSIGNED_SHORT, 0);

        // Non-spinning brake caliper
        mat4LocalTransform(localMat, w.x, wy, w.z, 0, steer, 0);
        mulMat4(partMat, modelMat, localMat);
        gl.uniform1f(gl.getUniformLocation(carProg, 'uBrakeGlow'), 0);
        gl.uniformMatrix4fv(gl.getUniformLocation(carProg, 'uModel'), false, partMat);
        gl.bindVertexArray(m.caliper.vao);
        gl.drawElements(gl.TRIANGLES, m.caliper.indexCount, gl.UNSIGNED_SHORT, 0);
      }
    },
  };
}

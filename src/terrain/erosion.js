// System #1 — Deterministic Hydraulic Erosion Terrain Generator
// Multi-octave fBM heightmap + particle droplet erosion carving realistic alpine ridges,
// valleys, alluvial fans, and erosion cones flanking the infinite highway corridor.

import { clamp, smoothstep } from '../core/math.js';

function hash2(ix, iz, seed) {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function valueNoise2D(x, z, seed) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm(x, z, seed, octaves = 5) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = valueNoise2D(x * freq, z * freq, seed + i * 31);
    sum += n * amp;
    norm += amp;
    freq *= 2.04;
    amp *= 0.48;
  }
  return sum / norm;
}

// Fast seeded PRNG (Mulberry32)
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

export class ErodedHeightfield {
  constructor(options = {}) {
    this.size = options.size || 256; // 256x256 tileable height/flow/slope texture
    this.seed = (options.seed !== undefined ? options.seed : 1337) | 0;
    this.droplets = options.droplets !== undefined ? options.droplets : 24000; // scaled 20k–60k by quality
    this.height = new Float32Array(this.size * this.size);
    this.flow = new Float32Array(this.size * this.size);
    this.deposition = new Float32Array(this.size * this.size);
    this.generate();
  }

  generate() {
    const N = this.size;
    const h = this.height;
    this.flow.fill(0);
    this.deposition.fill(0);

    // 1. Seeded ridged + fBM base mountain silhouettes (wrapped smoothly so tiling has zero seams)
    for (let z = 0; z < N; z++) {
      for (let x = 0; x < N; x++) {
        const u = x / N;
        const v = z / N;
        const nx = Math.cos(u * Math.PI * 2) * 1.45;
        const ny = Math.sin(u * Math.PI * 2) * 1.45;
        const nz = Math.cos(v * Math.PI * 2) * 1.45;
        const nw = Math.sin(v * Math.PI * 2) * 1.45;
        const base = fbm(nx + 4.2 + nz * 0.45, ny + 7.1 + nw * 0.45, this.seed, 5);
        const ridge = 1 - Math.abs(fbm(nx * 2.1 - nw * 0.5, ny * 2.1 + nz * 0.5, this.seed + 101, 4) * 2 - 1);
        const peak = Math.pow(clamp(ridge, 0, 1), 1.65);
        h[z * N + x] = clamp(base * 0.58 + peak * 0.62 - 0.14, 0, 1);
      }
    }

    // 2. Particle-droplet hydraulic erosion carving valleys, ridges & alluvial deposition cones
    const rng = makeRng(this.seed ^ 0x9e3779b9);
    const maxSteps = 28;
    const inertia = 0.24;
    const sedimentCap = 3.6;
    const minSlope = 0.012;
    const erodeSpeed = 0.28;
    const depositSpeed = 0.26;
    const evaporate = 0.025;
    const gravity = 4.0;

    for (let d = 0; d < this.droplets; d++) {
      let px = rng() * (N - 2) + 1;
      let pz = rng() * (N - 2) + 1;
      let dirX = 0;
      let dirZ = 0;
      let speed = 1.0;
      let water = 1.0;
      let sediment = 0.0;

      for (let step = 0; step < maxSteps; step++) {
        const ix = Math.floor(px);
        const iz = Math.floor(pz);
        if (ix < 1 || ix >= N - 2 || iz < 1 || iz >= N - 2) break;

        const u = px - ix;
        const v = pz - iz;
        const idx = iz * N + ix;

        const hNW = h[idx];
        const hNE = h[idx + 1];
        const hSW = h[idx + N];
        const hSE = h[idx + N + 1];

        const gradX = (hNE - hNW) * (1 - v) + (hSE - hSW) * v;
        const gradZ = (hSW - hNW) * (1 - u) + (hSE - hNE) * u;
        const curH = hNW * (1 - u) * (1 - v) + hNE * u * (1 - v) + hSW * (1 - u) * v + hSE * u * v;

        dirX = dirX * inertia - gradX * (1 - inertia);
        dirZ = dirZ * inertia - gradZ * (1 - inertia);
        const len = Math.hypot(dirX, dirZ);
        if (len > 1e-6) {
          dirX /= len;
          dirZ /= len;
        } else {
          break;
        }

        const nx = px + dirX;
        const nz = pz + dirZ;
        if (nx < 1 || nx >= N - 2 || nz < 1 || nz >= N - 2) break;

        const nix = Math.floor(nx);
        const niz = Math.floor(nz);
        const nu = nx - nix;
        const nv = nz - niz;
        const nidx = niz * N + nix;
        const newH =
          h[nidx] * (1 - nu) * (1 - nv) +
          h[nidx + 1] * nu * (1 - nv) +
          h[nidx + N] * (1 - nu) * nv +
          h[nidx + N + 1] * nu * nv;

        const deltaH = newH - curH;
        const capacity = Math.max(-deltaH, minSlope) * speed * water * sedimentCap;

        if (sediment > capacity || deltaH > 0) {
          const dep = deltaH > 0
            ? Math.min(deltaH, sediment)
            : (sediment - capacity) * depositSpeed;
          sediment -= dep;
          h[idx] = clamp(h[idx] + dep * (1 - u) * (1 - v), 0, 1);
          h[idx + 1] = clamp(h[idx + 1] + dep * u * (1 - v), 0, 1);
          h[idx + N] = clamp(h[idx + N] + dep * (1 - u) * v, 0, 1);
          h[idx + N + 1] = clamp(h[idx + N + 1] + dep * u * v, 0, 1);
          this.deposition[idx] = Math.min(1, this.deposition[idx] + dep * 9.0);
        } else {
          const ero = Math.min((capacity - sediment) * erodeSpeed, -deltaH * 0.92);
          sediment += ero;
          h[idx] = clamp(h[idx] - ero * (1 - u) * (1 - v), 0, 1);
          h[idx + 1] = clamp(h[idx + 1] - ero * u * (1 - v), 0, 1);
          h[idx + N] = clamp(h[idx + N] - ero * (1 - u) * v, 0, 1);
          h[idx + N + 1] = clamp(h[idx + N + 1] - ero * u * v, 0, 1);
          this.flow[idx] = Math.min(1, this.flow[idx] + ero * 12.0);
        }

        speed = Math.sqrt(Math.max(0.05, speed * speed - deltaH * gravity));
        water *= 1 - evaporate;
        px = nx;
        pz = nz;
      }
    }
  }

  // Bilinear tileable sample
  sampleRaw(worldX, worldZ, scale = 0.0022) {
    const N = this.size;
    const fx = (((worldX * scale) % 1) + 1) % 1 * N;
    const fz = (((worldZ * scale) % 1) + 1) % 1 * N;
    const x0 = Math.floor(fx) % N;
    const z0 = Math.floor(fz) % N;
    const x1 = (x0 + 1) % N;
    const z1 = (z0 + 1) % N;
    const u = fx - Math.floor(fx);
    const v = fz - Math.floor(fz);
    const h = this.height;
    const hVal =
      h[z0 * N + x0] * (1 - u) * (1 - v) +
      h[z0 * N + x1] * u * (1 - v) +
      h[z1 * N + x0] * (1 - u) * v +
      h[z1 * N + x1] * u * v;
    const fl = this.flow[z0 * N + x0];
    const dep = this.deposition[z0 * N + x0];
    return { height: hVal, flow: fl, deposition: dep };
  }

  // World-space terrain height blended seamlessly to road deck via signed distance!
  // Guarantees terrain NEVER pokes through the road deck!
  sampleWorldHeight(worldX, worldZ, roadQuery) {
    const raw = this.sampleRaw(worldX, worldZ);
    const biome = roadQuery.biome;
    const amplitude = biome === 'mountain' ? 115 : biome === 'coastal' ? 54 : biome === 'bridge' ? 28 : 42;
    const valleyOffset = biome === 'coastal' ? -14 : biome === 'bridge' ? -16 : -6;
    const mountainH = raw.height * amplitude + valleyOffset + (roadQuery.centerY * 0.25);

    const exactDist = (roadQuery.centerX !== undefined && roadQuery.centerZ !== undefined)
      ? Math.hypot(worldX - roadQuery.centerX, worldZ - roadQuery.centerZ)
      : roadQuery.dist;
    const clearance = roadQuery.halfWidth + 5.8; // keep road & shoulders strictly clear
    const blendWidth = biome === 'mountain' ? 42 : 34;
    const t = smoothstep(clearance, clearance + blendWidth, exactDist);

    // Slight drop right under the road deck (-0.42m) so Z-fighting or clipping is impossible!
    const safeRoadBase = roadQuery.roadY - 0.42;
    return safeRoadBase * (1 - t) + mountainH * t;
  }

  // Pack RGBA8 texture: R=height, G=erosion flow, B=alluvial deposition, A=rough slope proxy
  toRGBA8() {
    const N = this.size;
    const data = new Uint8Array(N * N * 4);
    for (let z = 0; z < N; z++) {
      for (let x = 0; x < N; x++) {
        const idx = z * N + x;
        const hL = this.height[z * N + ((x - 1 + N) % N)];
        const hR = this.height[z * N + ((x + 1) % N)];
        const hD = this.height[((z - 1 + N) % N) * N + x];
        const hU = this.height[((z + 1) % N) * N + x];
        const slope = clamp(Math.hypot(hR - hL, hU - hD) * 5.0, 0, 1);

        const o = idx * 4;
        data[o] = Math.round(clamp(this.height[idx], 0, 1) * 255);
        data[o + 1] = Math.round(clamp(this.flow[idx], 0, 1) * 255);
        data[o + 2] = Math.round(clamp(this.deposition[idx], 0, 1) * 255);
        data[o + 3] = Math.round(slope * 255);
      }
    }
    return data;
  }
}

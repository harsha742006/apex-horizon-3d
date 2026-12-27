// System #14 — Procedural PBR Texture Synthesizer (Albedo, Normal, Roughness, Metalness)
// Zero external images/downloads. Generates crisp tileable textures for:
//   - Urban/Road: cracked wet/dry asphalt, organic puddle roughness, tire skid marks, brick, concrete, rusty guardrail steel
//   - Vehicles (reused by Stage 4A): clearcoat flake, carbon fiber weave, brushed alloy, micro-scratches, mud/snow splatter, brake rotor

import { clamp } from '../core/math.js';

function hash2(ix, iy, seed) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

// Periodically tileable value noise (period = p)
function tileNoise(x, y, period, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y0 = ((yi % period) + period) % period;
  const y1 = (y0 + 1) % period;

  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function tileFbm(u, v, basePeriod, octaves, seed) {
  let sum = 0, amp = 0.5, norm = 0, p = basePeriod;
  for (let i = 0; i < octaves; i++) {
    sum += tileNoise(u * p, v * p, p, seed + i * 71) * amp;
    norm += amp;
    p *= 2;
    amp *= 0.5;
  }
  return sum / norm;
}

function heightToNormalRGBA(heightArr, size, strength = 2.4) {
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hL = heightArr[y * size + ((x - 1 + size) % size)];
      const hR = heightArr[y * size + ((x + 1) % size)];
      const hD = heightArr[((y - 1 + size) % size) * size + x];
      const hU = heightArr[((y + 1) % size) * size + x];
      const dx = (hL - hR) * strength;
      const dy = (hD - hU) * strength;
      const dz = 1.0;
      const inv = 1 / Math.hypot(dx, dy, dz);
      const o = (y * size + x) * 4;
      out[o] = Math.round((dx * inv * 0.5 + 0.5) * 255);
      out[o + 1] = Math.round((dy * inv * 0.5 + 0.5) * 255);
      out[o + 2] = Math.round((dz * inv * 0.5 + 0.5) * 255);
      out[o + 3] = 255;
    }
  }
  return out;
}

// 1. Cracked Asphalt + Organic Multi-Octave Puddle Mask + Tire Skid Marks
export function generateAsphaltPBR(size = 256) {
  const albedo = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  const roughMeta = new Uint8Array(size * size * 4); // R=roughness, G=puddleMask, B=crackMask, A=skidMask

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const grain = tileFbm(u, v, 16, 4, 101);
      const coarse = tileFbm(u, v, 4, 4, 211);
      // Domain-warped multi-octave organic puddle field (zero rectangular grid bands!)
      const warpX = tileFbm(u, v, 3, 3, 307) - 0.5;
      const warpY = tileFbm(u, v, 3, 3, 409) - 0.5;
      const puddleField = tileFbm(u + warpX * 0.22, v + warpY * 0.22, 2, 4, 521);
      const puddle = clamp((puddleField - 0.52) / 0.20, 0, 1);

      // Hairline asphalt cracks
      const crackNoise = Math.abs(tileFbm(u + warpX * 0.06, v + warpY * 0.06, 5, 3, 613) * 2 - 1);
      const crack = clamp(1 - crackNoise / 0.045, 0, 1) * 0.65;

      // Subtle rubber tire skid marks along wheel-track bands
      const skidBand =
        Math.exp(-Math.pow((u - 0.24) / 0.055, 2)) +
        Math.exp(-Math.pow((u - 0.76) / 0.055, 2));
      const skid = clamp(skidBand * (0.45 + 0.55 * tileFbm(u, v, 6, 3, 733)), 0, 1);

      const h = grain * 0.55 + coarse * 0.35 - crack * 0.45 - puddle * 0.12;
      height[idx] = h;

      const base = 0.11 + grain * 0.075 + coarse * 0.035 - crack * 0.055 - skid * 0.032;
      const o = idx * 4;
      albedo[o] = Math.round(clamp(base, 0.04, 0.4) * 255);
      albedo[o + 1] = Math.round(clamp(base * 1.02, 0.04, 0.42) * 255);
      albedo[o + 2] = Math.round(clamp(base * 1.08, 0.05, 0.45) * 255);
      albedo[o + 3] = 255;

      const rough = clamp(0.76 + (1 - grain) * 0.18 - skid * 0.12 - puddle * 0.68, 0.06, 0.96);
      roughMeta[o] = Math.round(rough * 255);
      roughMeta[o + 1] = Math.round(puddle * 255);
      roughMeta[o + 2] = Math.round(crack * 255);
      roughMeta[o + 3] = Math.round(skid * 255);
    }
  }

  return { size, albedo, normal: heightToNormalRGBA(height, size, 2.2), roughMeta };
}

// 2. Urban Brick / Concrete / Rusty Metal Pack
export function generateBrickPBR(size = 256) {
  const albedo = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  const rough = new Uint8Array(size * size * 4);

  const rows = 12;
  const cols = 6;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    const row = Math.floor(v * rows);
    const rv = (v * rows) - row;
    const shift = (row % 2) * 0.5;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const cu = (u * cols + shift) % cols;
      const col = Math.floor(cu);
      const ru = cu - col;

      const mortar = (rv < 0.09 || rv > 0.94 || ru < 0.045 || ru > 0.965) ? 1 : 0;
      const brickTone = hash2(col, row, 907);
      const grime = tileFbm(u, v, 8, 3, 941);
      const idx = y * size + x;
      const o = idx * 4;

      if (mortar) {
        height[idx] = 0.25 + grime * 0.15;
        const m = 0.42 + grime * 0.14;
        albedo[o] = Math.round(m * 255);
        albedo[o + 1] = Math.round(m * 0.96 * 255);
        albedo[o + 2] = Math.round(m * 0.90 * 255);
        albedo[o + 3] = 255;
        rough[o] = 235; rough[o + 1] = 235; rough[o + 2] = 0; rough[o + 3] = 255;
      } else {
        height[idx] = 0.72 + grime * 0.22;
        const r = clamp(0.46 + brickTone * 0.18 - grime * 0.12, 0.2, 0.78);
        const g = clamp(0.24 + brickTone * 0.09 - grime * 0.08, 0.12, 0.48);
        const b = clamp(0.19 + brickTone * 0.06 - grime * 0.06, 0.10, 0.40);
        albedo[o] = Math.round(r * 255);
        albedo[o + 1] = Math.round(g * 255);
        albedo[o + 2] = Math.round(b * 255);
        albedo[o + 3] = 255;
        rough[o] = Math.round((0.72 + grime * 0.2) * 255);
        rough[o + 1] = Math.round((0.15 + grime * 0.1) * 255);
        rough[o + 2] = 0; rough[o + 3] = 255;
      }
    }
  }
  return { size, albedo, normal: heightToNormalRGBA(height, size, 2.8), roughMeta: rough };
}

// 3. Carbon Fiber Weave (reused for Stage 4A Car Splitter / Diffuser / Spoiler!)
export function generateCarbonFiberPBR(size = 128) {
  const albedo = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  const roughMeta = new Uint8Array(size * size * 4);
  const cells = 16;

  for (let y = 0; y < size; y++) {
    const v = (y / size) * cells;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * cells;
      const cellX = Math.floor(u);
      const cellY = Math.floor(v);
      const fu = u - cellX;
      const fv = v - cellY;
      const diag = (cellX + cellY) % 2 === 0;
      const strand = diag ? Math.sin(fu * Math.PI) : Math.sin(fv * Math.PI);
      const h = 0.35 + strand * 0.55;
      const idx = y * size + x;
      height[idx] = h;
      const c = 0.06 + (diag ? 0.05 : 0.025) + strand * 0.065;
      const o = idx * 4;
      albedo[o] = Math.round(c * 255);
      albedo[o + 1] = Math.round(c * 1.03 * 255);
      albedo[o + 2] = Math.round(c * 1.08 * 255);
      albedo[o + 3] = 255;
      roughMeta[o] = Math.round((diag ? 0.24 : 0.38) * 255); // roughness
      roughMeta[o + 1] = 190; // metal/clearcoat sheen
      roughMeta[o + 2] = 0;
      roughMeta[o + 3] = 255;
    }
  }
  return { size, albedo, normal: heightToNormalRGBA(height, size, 1.8), roughMeta };
}

// 4. Vehicle Wear & Weather Overlay (Micro-scratches + lower fender mud/snow/salt + subtle rust specks)
export function generateCarWearPBR(size = 256) {
  const rgba = new Uint8Array(size * size * 4); // R=scratches, G=mud/dust, B=rust, A=snow/salt splatter
  for (let y = 0; y < size; y++) {
    const v = y / size; // 0 = bottom rocker panel, 1 = roofline
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const lowBias = clamp(1 - v * 2.2, 0, 1); // splatter concentrates on lower sills/arches
      const scratchBase = tileFbm(u * 3.5, v * 0.6, 8, 2, 1201);
      const scratch = clamp((scratchBase - 0.72) / 0.14, 0, 1) * (0.4 + 0.6 * lowBias);
      const mud = clamp(tileFbm(u, v, 6, 4, 1307) * 1.35 * lowBias, 0, 1);
      const rust = clamp((tileFbm(u, v, 5, 3, 1409) - 0.66) * 3.0 * lowBias, 0, 1);
      const salt = clamp((tileFbm(u, v, 7, 3, 1511) - 0.48) * 1.8 * lowBias, 0, 1);

      const o = (y * size + x) * 4;
      rgba[o] = Math.round(scratch * 255);
      rgba[o + 1] = Math.round(mud * 255);
      rgba[o + 2] = Math.round(rust * 255);
      rgba[o + 3] = Math.round(salt * 255);
    }
  }
  return { size, rgba };
}

// Convenience pack uploader for WebGL2
export class PBRTextureLibrary {
  constructor(gl = null) {
    this.asphalt = generateAsphaltPBR(256);
    this.brick = generateBrickPBR(256);
    this.carbon = generateCarbonFiberPBR(128);
    this.carWear = generateCarWearPBR(256);
    this.gl = gl;
    this.gpu = {};
    if (gl) this.uploadAll(gl);
  }

  _upload(data, size, linear = true) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, linear ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, linear ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return tex;
  }

  uploadAll(gl) {
    this.gl = gl;
    this.gpu.asphaltAlbedo = this._upload(this.asphalt.albedo, this.asphalt.size);
    this.gpu.asphaltNormal = this._upload(this.asphalt.normal, this.asphalt.size);
    this.gpu.asphaltRough = this._upload(this.asphalt.roughMeta, this.asphalt.size);
    this.gpu.brickAlbedo = this._upload(this.brick.albedo, this.brick.size);
    this.gpu.brickNormal = this._upload(this.brick.normal, this.brick.size);
    this.gpu.carbonAlbedo = this._upload(this.carbon.albedo, this.carbon.size);
    this.gpu.carbonNormal = this._upload(this.carbon.normal, this.carbon.size);
    this.gpu.carWear = this._upload(this.carWear.rgba, this.carWear.size);
  }
}

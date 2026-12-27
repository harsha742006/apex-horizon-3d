// System #5 — Procedural Image-Based Lighting (IBL) Cubemap Baker
// Bakes Rayleigh sky + sun lobe + horizon/road bounce into a mipmapped WebGL2 TEXTURE_CUBE_MAP
// for metallic clearcoat paint, chrome rims, and windshields across ALL 9 cars!
// Smoothly rebakes whenever weather shifts across Summer <-> Rain <-> Snow.

import { clamp } from '../core/math.js';

function mix3(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

// Evaluate procedural environment radiance for world direction (dx, dy, dz)
export function sampleEnvRadiance(dx, dy, dz, sunDir, rainW, snowW) {
  const len = Math.hypot(dx, dy, dz) || 1;
  const x = dx / len, y = dy / len, z = dz / len;

  const zenSummer = [0.10, 0.34, 0.78];
  const horSummer = [0.78, 0.86, 0.96];
  const zenRain = [0.09, 0.14, 0.22];
  const horRain = [0.34, 0.42, 0.50];
  const zenSnow = [0.28, 0.43, 0.62];
  const horSnow = [0.80, 0.87, 0.94];

  const zen = mix3(mix3(zenSummer, zenRain, rainW), zenSnow, snowW);
  const hor = mix3(mix3(horSummer, horRain, rainW), horSnow, snowW);
  const gnd = mix3([0.11, 0.12, 0.14], [0.66, 0.72, 0.80], snowW * 0.75);

  let col;
  if (y >= 0) {
    const t = Math.pow(clamp(y, 0, 1), 0.52);
    col = mix3(hor, zen, t);
  } else {
    const t = clamp(-y * 2.4, 0, 1);
    col = mix3([hor[0] * 0.62, hor[1] * 0.62, hor[2] * 0.62], gnd, t);
  }

  // Sun specular disc lobe in the cubemap for sharp clearcoat glints!
  const sLen = Math.hypot(sunDir[0], sunDir[1], sunDir[2]) || 1;
  const dotSun = Math.max(0, x * (sunDir[0] / sLen) + y * (sunDir[1] / sLen) + z * (sunDir[2] / sLen));
  const sunClear = (1 - rainW * 0.82) * (1 - snowW * 0.40);
  const sunPow = Math.pow(dotSun, 48) * 1.4 + Math.pow(dotSun, 8) * 0.28;
  const sunTint = mix3([1.0, 0.90, 0.72], [0.88, 0.94, 1.0], snowW);

  // Subtle city warm horizon bounce lights in Rain
  const cityGlow = Math.exp(-Math.pow((y - 0.06) / 0.16, 2)) * (0.14 + rainW * 0.22);
  const r = col[0] + sunTint[0] * sunPow * sunClear + cityGlow * 0.95;
  const g = col[1] + sunTint[1] * sunPow * sunClear + cityGlow * 0.72;
  const b = col[2] + sunTint[2] * sunPow * sunClear + cityGlow * 0.45;
  return [clamp(r, 0, 1.5), clamp(g, 0, 1.5), clamp(b, 0, 1.5)];
}

export class ProceduralIBL {
  constructor(gl = null, faceSize = 32) {
    this.gl = gl;
    this.faceSize = faceSize; // crisp lightweight 32x32x6 cubemap (<2ms bake!)
    this.cubemap = null;
    this.lastRain = -1;
    this.lastSnow = -1;
    this._faceData = new Uint8Array(faceSize * faceSize * 4);
    if (gl) {
      this.cubemap = gl.createTexture();
      this.bake([0.42, 0.56, -0.71], 0, 0);
    }
  }

  _dirForFace(faceIdx, u, v) {
    // u, v in [-1, 1]
    switch (faceIdx) {
      case 0: return [1, -v, -u];  // +X
      case 1: return [-1, -v, u];  // -X
      case 2: return [u, 1, v];    // +Y
      case 3: return [u, -1, -v];  // -Y
      case 4: return [u, -v, 1];   // +Z
      default: return [-u, -v, -1];// -Z
    }
  }

  bake(sunDir, rainW, snowW, force = false) {
    if (!this.gl || !this.cubemap) return false;
    if (!force && Math.abs(rainW - this.lastRain) < 0.04 && Math.abs(snowW - this.lastSnow) < 0.04) {
      return false;
    }
    this.lastRain = rainW;
    this.lastSnow = snowW;

    const gl = this.gl;
    const S = this.faceSize;
    const buf = this._faceData;
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.cubemap);

    for (let face = 0; face < 6; face++) {
      let o = 0;
      for (let py = 0; py < S; py++) {
        const v = ((py + 0.5) / S) * 2 - 1;
        for (let px = 0; px < S; px++) {
          const u = ((px + 0.5) / S) * 2 - 1;
          const d = this._dirForFace(face, u, v);
          const col = sampleEnvRadiance(d[0], d[1], d[2], sunDir, rainW, snowW);
          // Encode gently compressed radiance into RGBA8
          buf[o++] = Math.round(clamp(col[0] / 1.5, 0, 1) * 255);
          buf[o++] = Math.round(clamp(col[1] / 1.5, 0, 1) * 255);
          buf[o++] = Math.round(clamp(col[2] / 1.5, 0, 1) * 255);
          buf[o++] = 255;
        }
      }
      gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, 0, gl.RGBA, S, S, 0, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    }

    gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, null);
    return true;
  }
}

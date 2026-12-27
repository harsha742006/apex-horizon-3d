// Stage 3 WebGL2 World Renderer
// Integrates Rayleigh Sky (#4), Eroded Heightfield (#1), Geometry Clipmaps (#2),
// Terrain Splatting (#3), Infinite PBR Road + Organic Puddles (#14),
// Instanced WFC City & Props (#10, #13), Interior Mapping Windows (#11),
// Coastal/Alpine Water, and Planar Mirror Reflections (#15).

import { createProgram, createTextureRGBA8 } from './shaderUtils.js';
import { PlanarReflectionTarget } from './planarReflect.js';
import { PBRTextureLibrary } from './pbrTextures.js';
import { ProceduralIBL } from './ibl.js';
import { PostFXPipeline } from './postfx.js';
import { PooledVFXSystem } from '../vfx/tireVfx.js';
import { InstancedWorldBuilder, INSTANCE_STRIDE } from '../world/wfcCity.js';
import { SKY_VS, SKY_FS } from '../shaders/atmosphere.glsl.js';
import { TERRAIN_VS, TERRAIN_FS } from '../shaders/terrain.glsl.js';
import { ROAD_VS, ROAD_FS } from '../shaders/road.glsl.js';
import { WATER_VS, WATER_FS } from '../shaders/water.glsl.js';
import { BUILDING_VS, BUILDING_FS } from '../shaders/interiorMapping.glsl.js';
import { PROP_VS, PROP_FS } from '../shaders/instancedProps.glsl.js';
import { CAR_VS, CAR_FS } from '../shaders/car.glsl.js';
import { PARTICLE_VS, PARTICLE_FS } from '../shaders/particles.glsl.js';
import { SharedCarMeshes } from '../entities/car.js';
import { mat4LookAt, mat4Perspective } from '../core/math.js';

function multiplyMat4(out, a, b) {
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

function invertMat4(out, m) {
  const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
  const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
  const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
  const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];
  const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det) return null;
  det = 1.0 / det;
  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
  out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
  out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
  out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
  out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
  out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return out;
}

// Unit cube ([-0.5..0.5], 24 verts with sharp face normals & UVs)
function createUnitCubeData() {
  const verts = new Float32Array([
    // Front (+Z)
    -0.5,-0.5, 0.5,  0, 0, 1,  0,0,   0.5,-0.5, 0.5,  0, 0, 1,  1,0,
     0.5, 0.5, 0.5,  0, 0, 1,  1,1,  -0.5, 0.5, 0.5,  0, 0, 1,  0,1,
    // Back (-Z)
     0.5,-0.5,-0.5,  0, 0,-1,  0,0,  -0.5,-0.5,-0.5,  0, 0,-1,  1,0,
    -0.5, 0.5,-0.5,  0, 0,-1,  1,1,   0.5, 0.5,-0.5,  0, 0,-1,  0,1,
    // Left (-X)
    -0.5,-0.5,-0.5, -1, 0, 0,  0,0,  -0.5,-0.5, 0.5, -1, 0, 0,  1,0,
    -0.5, 0.5, 0.5, -1, 0, 0,  1,1,  -0.5, 0.5,-0.5, -1, 0, 0,  0,1,
    // Right (+X)
     0.5,-0.5, 0.5,  1, 0, 0,  0,0,   0.5,-0.5,-0.5,  1, 0, 0,  1,0,
     0.5, 0.5,-0.5,  1, 0, 0,  1,1,   0.5, 0.5, 0.5,  1, 0, 0,  0,1,
    // Top (+Y)
    -0.5, 0.5, 0.5,  0, 1, 0,  0,0,   0.5, 0.5, 0.5,  0, 1, 0,  1,0,
     0.5, 0.5,-0.5,  0, 1, 0,  1,1,  -0.5, 0.5,-0.5,  0, 1, 0,  0,1,
    // Bottom (-Y)
    -0.5,-0.5,-0.5,  0,-1, 0,  0,0,   0.5,-0.5,-0.5,  0,-1, 0,  1,0,
     0.5,-0.5, 0.5,  0,-1, 0,  1,1,  -0.5,-0.5, 0.5,  0,-1, 0,  0,1,
  ]);
  const indices = new Uint16Array([
    0,1,2, 0,2,3,  4,5,6, 4,6,7,  8,9,10, 8,10,11,
    12,13,14, 12,14,15,  16,17,18, 16,18,19,  20,21,22, 20,22,23,
  ]);
  return { verts, indices };
}

export class WorldRenderer {
  constructor(gl, heightfield, clipmap, road) {
    this.gl = gl;
    this.heightfield = heightfield;
    this.clipmap = clipmap;
    this.road = road;
    this.quality = 'high';
    this.drawCalls = 0;
    this.buildingCount = 0;
    this.propCount = 0;

    this.projMat = new Float32Array(16);
    this.viewMat = new Float32Array(16);
    this.viewProj = new Float32Array(16);
    this.invViewProj = new Float32Array(16);
    this.reflViewProj = new Float32Array(16);
    this.reflInvViewProj = new Float32Array(16);

    // Procedural PBR textures (System #14) & WFC city builder (System #10)
    this.pbr = new PBRTextureLibrary(gl);
    this.wfc = new InstancedWorldBuilder(road, heightfield);

    // Compile all GLSL ES 3.00 shader programs
    this.skyProg = createProgram(gl, SKY_VS, SKY_FS, 'sky');
    this.terrainProg = createProgram(gl, TERRAIN_VS, TERRAIN_FS, 'terrain');
    this.roadProg = createProgram(gl, ROAD_VS, ROAD_FS, 'road');
    this.waterProg = createProgram(gl, WATER_VS, WATER_FS, 'water');
    this.buildingProg = createProgram(gl, BUILDING_VS, BUILDING_FS, 'buildings');
    this.propProg = createProgram(gl, PROP_VS, PROP_FS, 'props');
    this.carProg = createProgram(gl, CAR_VS, CAR_FS, 'car');
    this.particleProg = createProgram(gl, PARTICLE_VS, PARTICLE_FS, 'particles');
    // ONE shared hero-grade geometry pool allocated for ALL 9 cars (Player + 8 Rivals)
    this.sharedCarMeshes = new SharedCarMeshes(gl);

    // Stage 4B Systems: Cubemap IBL (#5), Pooled VFX (#7/#8/precip), PostFX Bloom+Rays+ACES (#6/#9/#16/#17)
    this.ibl = new ProceduralIBL(gl, 32);
    this.vfx = new PooledVFXSystem();
    this.postfx = new PostFXPipeline(gl, gl.drawingBufferWidth || 1280, gl.drawingBufferHeight || 720);

    // Pooled particle VAO (zero per-frame allocations!)
    this.particleVbo = gl.createBuffer();
    this.particleVao = gl.createVertexArray();
    gl.bindVertexArray(this.particleVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.particleVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.vfx.gpuData.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 32, 28);
    gl.bindVertexArray(null);

    this.heightTex = createTextureRGBA8(gl, heightfield.size, heightfield.size, heightfield.toRGBA8(), true, true);

    // Core WebGL2 RGBA32F road lookup texture (1 x 128)
    this.roadLookupCount = 128;
    this.roadLookupData = new Float32Array(this.roadLookupCount * 4);
    this.roadLookupTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.roadLookupTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 1, this.roadLookupCount, 0, gl.RGBA, gl.FLOAT, this.roadLookupData);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    // Fullscreen sky quad
    this.quadVao = gl.createVertexArray();
    gl.bindVertexArray(this.quadVao);
    const qb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, qb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    // Clipmap rings
    this.ringVaos = this.clipmap.ringGeometries.map((rg) => {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const vb = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vb);
      gl.bufferData(gl.ARRAY_BUFFER, rg.vertices, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
      const ib = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, rg.indices, gl.STATIC_DRAW);
      return { vao, indexCount: rg.indices.length, level: rg.level, scale: rg.scale };
    });

    // Dynamic road ribbon
    this.roadVao = gl.createVertexArray();
    this.roadVbo = gl.createBuffer();
    this.roadIbo = gl.createBuffer();
    this.roadIndexCount = 0;
    this.lastRoadBuildBase = -1;
    this.lastRoadBuildNext = -1;

    // Water plane
    this.waterVao = gl.createVertexArray();
    gl.bindVertexArray(this.waterVao);
    const wb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, wb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    // Instanced Building Cube VAO (System #11 + #13)
    const cube = createUnitCubeData();
    this.cubeIndexCount = cube.indices.length;
    const cubeVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, cubeVbo);
    gl.bufferData(gl.ARRAY_BUFFER, cube.verts, gl.STATIC_DRAW);
    const cubeIbo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, cubeIbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, cube.indices, gl.STATIC_DRAW);

    const instStrideBytes = INSTANCE_STRIDE * 4;
    this.buildingInstBuf = gl.createBuffer();
    this.buildingVao = gl.createVertexArray();
    gl.bindVertexArray(this.buildingVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, cubeVbo);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 32, 24);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, cubeIbo);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buildingInstBuf);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, instStrideBytes, 0); gl.vertexAttribDivisor(3, 1);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, instStrideBytes, 16); gl.vertexAttribDivisor(4, 1);
    gl.enableVertexAttribArray(5); gl.vertexAttribPointer(5, 4, gl.FLOAT, false, instStrideBytes, 32); gl.vertexAttribDivisor(5, 1);

    // Instanced Props VAO (System #13)
    this.propInstBuf = gl.createBuffer();
    this.propVao = gl.createVertexArray();
    gl.bindVertexArray(this.propVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, cubeVbo);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, 12);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, cubeIbo);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.propInstBuf);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, instStrideBytes, 0); gl.vertexAttribDivisor(2, 1);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, instStrideBytes, 16); gl.vertexAttribDivisor(3, 1);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, instStrideBytes, 32); gl.vertexAttribDivisor(4, 1);

    gl.bindVertexArray(null);
    this.lastWfcChunk = -9999;

    // Planar mirror reflection FBO (System #15)
    this.reflection = new PlanarReflectionTarget(gl, 512, 288);
    this.sunDir = [0.42, 0.56, -0.71];
  }

  setQuality(tier) {
    this.quality = tier;
    this.reflection.enabled = tier !== 'low';
    this.postfx.enabled = tier !== 'low';
    this.postfx.grainEnabled = tier === 'high';
    this.postfx.bloomStrength = tier === 'high' ? 0.56 : 0.36;
    if (tier === 'high') this.reflection.resize(640, 360);
    else if (tier === 'balanced') this.reflection.resize(384, 216);
  }

  resizeViewport(w, h) {
    if (this.postfx) this.postfx.resize(w, h);
  }

  _uploadRoadIfChanged() {
    if (this.lastRoadBuildBase === this.road.baseIdx && this.lastRoadBuildNext === this.road.nextIdx) return;
    this.lastRoadBuildBase = this.road.baseIdx;
    this.lastRoadBuildNext = this.road.nextIdx;

    const mesh = this.road.buildRibbonGeometry(2);
    if (!mesh) return;
    const gl = this.gl;
    gl.bindVertexArray(this.roadVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.roadVbo);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.DYNAMIC_DRAW);
    const s = mesh.stride * 4;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, s, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, s, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, s, 24);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 3, gl.FLOAT, false, s, 32);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.roadIbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.DYNAMIC_DRAW);
    gl.bindVertexArray(null);
    this.roadIndexCount = mesh.indexCount;
  }

  _uploadWfcIfChanged(playerZ) {
    const chunk = Math.floor(-playerZ / this.wfc.chunkLenM);
    if (chunk === this.lastWfcChunk) return;
    this.lastWfcChunk = chunk;

    const batch = this.wfc.updateAndCollect(playerZ);
    const gl = this.gl;
    this.buildingCount = batch.buildingCount;
    this.propCount = batch.propCount;

    gl.bindBuffer(gl.ARRAY_BUFFER, this.buildingInstBuf);
    gl.bufferData(gl.ARRAY_BUFFER, batch.buildings, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.propInstBuf);
    gl.bufferData(gl.ARRAY_BUFFER, batch.props, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  _updateRoadLookup(playerZ) {
    const zMin = playerZ - 980;
    const span = 1280;
    for (let i = 0; i < this.roadLookupCount; i++) {
      const wz = zMin + (i / (this.roadLookupCount - 1)) * span;
      const q = this.road.queryClosest(0, wz);
      const o = i * 4;
      this.roadLookupData[o] = q.centerX;
      this.roadLookupData[o + 1] = wz;
      this.roadLookupData[o + 2] = q.centerY;
      this.roadLookupData[o + 3] = q.halfWidth + 8.5; // wide flat valley floor keeps mountains cleanly behind guardrails!
    }
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.roadLookupTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1, this.roadLookupCount, gl.RGBA, gl.FLOAT, this.roadLookupData);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return { zMin, span };
  }

  _drawSky(vpInv, rain, snow, lightning, time) {
    const gl = this.gl;
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.useProgram(this.skyProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.skyProg, 'uInvViewProj'), false, vpInv);
    gl.uniform3fv(gl.getUniformLocation(this.skyProg, 'uSunDir'), this.sunDir);
    gl.uniform1f(gl.getUniformLocation(this.skyProg, 'uWeatherRain'), rain);
    gl.uniform1f(gl.getUniformLocation(this.skyProg, 'uWeatherSnow'), snow);
    gl.uniform1f(gl.getUniformLocation(this.skyProg, 'uLightning'), lightning);
    gl.uniform1f(gl.getUniformLocation(this.skyProg, 'uTime'), time);
    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.drawCalls++;
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
  }

  _drawTerrain(vp, camPos, rain, snow, lookupMeta) {
    const gl = this.gl;
    gl.useProgram(this.terrainProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.terrainProg, 'uViewProj'), false, vp);
    gl.uniform3fv(gl.getUniformLocation(this.terrainProg, 'uCamPos'), camPos);
    gl.uniform3fv(gl.getUniformLocation(this.terrainProg, 'uSunDir'), this.sunDir);
    gl.uniform1f(gl.getUniformLocation(this.terrainProg, 'uWeatherRain'), rain);
    gl.uniform1f(gl.getUniformLocation(this.terrainProg, 'uWeatherSnow'), snow);
    gl.uniform2f(gl.getUniformLocation(this.terrainProg, 'uPlayerXZ'), camPos[0], camPos[2]);
    gl.uniform1f(gl.getUniformLocation(this.terrainProg, 'uRoadZMin'), lookupMeta.zMin);
    gl.uniform1f(gl.getUniformLocation(this.terrainProg, 'uRoadLookupSpan'), lookupMeta.span);
    gl.uniform1i(gl.getUniformLocation(this.terrainProg, 'uRoadLookupCount'), this.roadLookupCount);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.heightTex);
    gl.uniform1i(gl.getUniformLocation(this.terrainProg, 'uHeightTex'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.roadLookupTex);
    gl.uniform1i(gl.getUniformLocation(this.terrainProg, 'uRoadLookup'), 1);

    for (let i = 0; i < this.ringVaos.length; i++) {
      const ring = this.ringVaos[i];
      const origin = this.clipmap.getSnappedOrigin(ring.level, camPos[0], camPos[2]);
      gl.uniform2f(gl.getUniformLocation(this.terrainProg, 'uRingOrigin'), origin[0], origin[1]);
      gl.uniform1f(gl.getUniformLocation(this.terrainProg, 'uRingScale'), ring.scale);
      gl.bindVertexArray(ring.vao);
      gl.drawElements(gl.TRIANGLES, ring.indexCount, gl.UNSIGNED_INT, 0);
      this.drawCalls++;
    }
  }

  _drawCityAndProps(vp, camPos, rain, snow) {
    const gl = this.gl;
    if (this.buildingCount > 0) {
      gl.useProgram(this.buildingProg);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.buildingProg, 'uViewProj'), false, vp);
      gl.uniform3fv(gl.getUniformLocation(this.buildingProg, 'uCamPos'), camPos);
      gl.uniform3fv(gl.getUniformLocation(this.buildingProg, 'uSunDir'), this.sunDir);
      gl.uniform1f(gl.getUniformLocation(this.buildingProg, 'uWeatherRain'), rain);
      gl.uniform1f(gl.getUniformLocation(this.buildingProg, 'uWeatherSnow'), snow);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.pbr.gpu.brickAlbedo);
      gl.uniform1i(gl.getUniformLocation(this.buildingProg, 'uBrickTex'), 0);
      gl.bindVertexArray(this.buildingVao);
      gl.drawElementsInstanced(gl.TRIANGLES, this.cubeIndexCount, gl.UNSIGNED_SHORT, 0, this.buildingCount);
      this.drawCalls++;
    }

    if (this.propCount > 0) {
      gl.useProgram(this.propProg);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.propProg, 'uViewProj'), false, vp);
      gl.uniform3fv(gl.getUniformLocation(this.propProg, 'uCamPos'), camPos);
      gl.uniform3fv(gl.getUniformLocation(this.propProg, 'uSunDir'), this.sunDir);
      gl.uniform1f(gl.getUniformLocation(this.propProg, 'uWeatherRain'), rain);
      gl.uniform1f(gl.getUniformLocation(this.propProg, 'uWeatherSnow'), snow);
      gl.bindVertexArray(this.propVao);
      gl.drawElementsInstanced(gl.TRIANGLES, this.cubeIndexCount, gl.UNSIGNED_SHORT, 0, this.propCount);
      this.drawCalls++;
    }
  }

  _drawRoad(vp, camPos, rain, snow, hasReflection, time) {
    if (this.roadIndexCount === 0) return;
    const gl = this.gl;
    gl.useProgram(this.roadProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.roadProg, 'uViewProj'), false, vp);
    gl.uniform3fv(gl.getUniformLocation(this.roadProg, 'uCamPos'), camPos);
    gl.uniform3fv(gl.getUniformLocation(this.roadProg, 'uSunDir'), this.sunDir);
    gl.uniform1f(gl.getUniformLocation(this.roadProg, 'uWeatherRain'), rain);
    gl.uniform1f(gl.getUniformLocation(this.roadProg, 'uWeatherSnow'), snow);
    gl.uniform1f(gl.getUniformLocation(this.roadProg, 'uHasReflection'), hasReflection ? 1 : 0);
    gl.uniform1f(gl.getUniformLocation(this.roadProg, 'uTime'), time);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.reflection.colorTex);
    gl.uniform1i(gl.getUniformLocation(this.roadProg, 'uReflectTex'), 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.pbr.gpu.asphaltAlbedo);
    gl.uniform1i(gl.getUniformLocation(this.roadProg, 'uAsphaltAlbedo'), 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.pbr.gpu.asphaltNormal);
    gl.uniform1i(gl.getUniformLocation(this.roadProg, 'uAsphaltNormal'), 2);

    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.pbr.gpu.asphaltRough);
    gl.uniform1i(gl.getUniformLocation(this.roadProg, 'uAsphaltRough'), 3);

    gl.bindVertexArray(this.roadVao);
    gl.drawElements(gl.TRIANGLES, this.roadIndexCount, gl.UNSIGNED_INT, 0);
    this.drawCalls++;
  }

  _drawWater(vp, camPos, rain, snow, hasReflection, time, waterY = -4.2) {
    const gl = this.gl;
    gl.useProgram(this.waterProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.waterProg, 'uViewProj'), false, vp);
    gl.uniform2f(gl.getUniformLocation(this.waterProg, 'uCenterXZ'), camPos[0], camPos[2]);
    gl.uniform1f(gl.getUniformLocation(this.waterProg, 'uWaterY'), waterY);
    gl.uniform1f(gl.getUniformLocation(this.waterProg, 'uHalfExtent'), 1400);
    gl.uniform3fv(gl.getUniformLocation(this.waterProg, 'uCamPos'), camPos);
    gl.uniform3fv(gl.getUniformLocation(this.waterProg, 'uSunDir'), this.sunDir);
    gl.uniform1f(gl.getUniformLocation(this.waterProg, 'uTime'), time);
    gl.uniform1f(gl.getUniformLocation(this.waterProg, 'uWeatherRain'), rain);
    gl.uniform1f(gl.getUniformLocation(this.waterProg, 'uWeatherSnow'), snow);
    gl.uniform1f(gl.getUniformLocation(this.waterProg, 'uHasReflection'), hasReflection ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.reflection.colorTex);
    gl.uniform1i(gl.getUniformLocation(this.waterProg, 'uReflectTex'), 0);
    gl.bindVertexArray(this.waterVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.drawCalls++;
  }

  _drawCars(vp, camPos, cars, rain, snow, time) {
    if (!cars || cars.length === 0) return;
    const gl = this.gl;
    gl.useProgram(this.carProg);
    gl.uniform3fv(gl.getUniformLocation(this.carProg, 'uCamPos'), camPos);
    gl.uniform3fv(gl.getUniformLocation(this.carProg, 'uSunDir'), this.sunDir);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.pbr.gpu.carbonAlbedo);
    gl.uniform1i(gl.getUniformLocation(this.carProg, 'uCarbonAlbedo'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.pbr.gpu.carWear);
    gl.uniform1i(gl.getUniformLocation(this.carProg, 'uCarWear'), 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.ibl.cubemap);
    gl.uniform1i(gl.getUniformLocation(this.carProg, 'uEnvMap'), 2);
    gl.uniform1f(gl.getUniformLocation(this.carProg, 'uHasIBL'), this.ibl.cubemap ? 1 : 0);

    for (let i = 0; i < cars.length; i++) {
      cars[i].draw(gl, this.carProg, vp, rain, snow, time);
      this.drawCalls += 12; // chassis + wing + 2 wipers + 4*(wheel+caliper)
    }
  }

  _drawParticles(vp, count) {
    if (count <= 0) return;
    const gl = this.gl;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.useProgram(this.particleProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.particleProg, 'uViewProj'), false, vp);
    gl.uniform1f(gl.getUniformLocation(this.particleProg, 'uPixelRatio'), Math.min(2, window.devicePixelRatio || 1));
    gl.bindVertexArray(this.particleVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.particleVbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.vfx.gpuData.subarray(0, count * 8));
    gl.drawArrays(gl.POINTS, 0, count);
    this.drawCalls++;
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  render({ cameraPos, cameraTarget, fovDeg, aspect, rainWeight, snowWeight, lightning, time, planeY, cars = [], dt = 0.016, speedWarp = 0 }) {
    const gl = this.gl;
    this.drawCalls = 0;
    this._uploadRoadIfChanged();
    this._uploadWfcIfChanged(cameraPos[2]);
    const lookupMeta = this._updateRoadLookup(cameraPos[2]);
    this.ibl.bake(this.sunDir, rainWeight, snowWeight);
    const particleCount = this.vfx.updateAndPack(dt, cameraPos, rainWeight, snowWeight);

    mat4Perspective(this.projMat, (fovDeg * Math.PI) / 180, aspect, 0.6, 2200);
    mat4LookAt(this.viewMat, cameraPos, cameraTarget, [0, 1, 0]);
    multiplyMat4(this.viewProj, this.projMat, this.viewMat);
    invertMat4(this.invViewProj, this.viewProj);

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    // 1. Planar Mirror Reflection Pass (now mirrors BOTH Mountains AND lit 3D WFC City Skyscrapers!)
    let hasRefl = false;
    const needsMirror = rainWeight > 0.04 || cameraPos[1] < 24.0;
    if (this.reflection.enabled && needsMirror) {
      hasRefl = this.reflection.renderPass(cameraPos, cameraTarget, planeY, (rView, rEye) => {
        multiplyMat4(this.reflViewProj, this.projMat, rView);
        invertMat4(this.reflInvViewProj, this.reflViewProj);
        gl.disable(gl.CULL_FACE);
        this._drawSky(this.reflInvViewProj, rainWeight, snowWeight, lightning, time);
        gl.enable(gl.CULL_FACE);
        this._drawTerrain(this.reflViewProj, rEye, rainWeight, snowWeight, lookupMeta);
        this._drawCityAndProps(this.reflViewProj, rEye, rainWeight, snowWeight);
        this._drawCars(this.reflViewProj, rEye, cars, rainWeight, snowWeight, time);
      });
    }

    // 2. Main Scene Pass (into PostFX HDR target when enabled!)
    if (this.postfx && this.postfx.enabled) {
      this.postfx.resize(gl.drawingBufferWidth || 1280, gl.drawingBufferHeight || 720);
      this.postfx.beginScenePass();
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, gl.drawingBufferWidth || 1280, gl.drawingBufferHeight || 720);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    }

    gl.disable(gl.CULL_FACE);
    this._drawSky(this.invViewProj, rainWeight, snowWeight, lightning, time);
    gl.enable(gl.CULL_FACE);
    this._drawTerrain(this.viewProj, cameraPos, rainWeight, snowWeight, lookupMeta);
    this._drawWater(this.viewProj, cameraPos, rainWeight, snowWeight, hasRefl, time, -4.2);
    this._drawCityAndProps(this.viewProj, cameraPos, rainWeight, snowWeight);
    gl.disable(gl.CULL_FACE);
    this._drawRoad(this.viewProj, cameraPos, rainWeight, snowWeight, hasRefl, time);
    gl.enable(gl.CULL_FACE);
    this._drawCars(this.viewProj, cameraPos, cars, rainWeight, snowWeight, time);
    this._drawParticles(this.viewProj, particleCount);
    gl.bindVertexArray(null);

    // 3. Stage 4B Post-Processing Composite (Bloom + Volumetric Sunbeams + Speed Warp + ACES + Weather LUT + Grain!)
    if (this.postfx && this.postfx.enabled) {
      const sunWorld = [cameraPos[0] + this.sunDir[0] * 500, cameraPos[1] + this.sunDir[1] * 500, cameraPos[2] + this.sunDir[2] * 500];
      const scx = this.viewProj[0] * sunWorld[0] + this.viewProj[4] * sunWorld[1] + this.viewProj[8] * sunWorld[2] + this.viewProj[12];
      const scy = this.viewProj[1] * sunWorld[0] + this.viewProj[5] * sunWorld[1] + this.viewProj[9] * sunWorld[2] + this.viewProj[13];
      const scw = this.viewProj[3] * sunWorld[0] + this.viewProj[7] * sunWorld[1] + this.viewProj[11] * sunWorld[2] + this.viewProj[15];
      const sunScreen = scw > 0 ? [(scx / scw) * 0.5 + 0.5, (scy / scw) * 0.5 + 0.5] : [0.5, 0.85];
      const sunVisible = scw > 0 && sunScreen[0] > -0.3 && sunScreen[0] < 1.3 && sunScreen[1] > -0.3 && sunScreen[1] < 1.3 ? 1.0 : 0.0;

      this.postfx.endAndComposite({
        sunScreen,
        sunVisible,
        rainWeight,
        snowWeight,
        speedWarp,
        time,
      });
    }
  }
}

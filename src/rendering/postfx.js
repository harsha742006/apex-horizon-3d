// Systems #6, #9, #16, #17 — Offscreen Scene Target + Half-Res Separable HDR Bloom + Composite Pipeline

import { createProgram } from './shaderUtils.js';
import { POST_VS, BRIGHT_FS, BLUR_FS, COMPOSITE_FS } from '../shaders/colorGrade.glsl.js';

function makeColorFbo(gl, w, h) {
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  return { fbo, tex, w, h };
}

export class PostFXPipeline {
  constructor(gl, width = 1280, height = 720) {
    this.gl = gl;
    this.enabled = true;
    this.bloomStrength = 0.56;
    this.grainEnabled = true;
    this.width = Math.max(128, width);
    this.height = Math.max(72, height);

    this.brightProg = createProgram(gl, POST_VS, BRIGHT_FS, 'post-bright');
    this.blurProg = createProgram(gl, POST_VS, BLUR_FS, 'post-blur');
    this.compProg = createProgram(gl, POST_VS, COMPOSITE_FS, 'post-composite');

    this.quadVao = gl.createVertexArray();
    gl.bindVertexArray(this.quadVao);
    const vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    this._allocTargets(this.width, this.height);
  }

  _allocTargets(w, h) {
    const gl = this.gl;
    this.sceneTarget = makeColorFbo(gl, w, h);
    this.sceneDepth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.sceneDepth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneTarget.fbo);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.sceneDepth);

    const bw = Math.max(64, Math.round(w * 0.5));
    const bh = Math.max(36, Math.round(h * 0.5));
    this.bloomA = makeColorFbo(gl, bw, bh);
    this.bloomB = makeColorFbo(gl, bw, bh);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  resize(w, h) {
    const nw = Math.max(128, Math.round(w));
    const nh = Math.max(72, Math.round(h));
    if (nw === this.width && nh === this.height) return;
    this.width = nw;
    this.height = nh;
    const gl = this.gl;
    for (const t of [this.sceneTarget, this.bloomA, this.bloomB]) {
      gl.deleteTexture(t.tex);
      gl.deleteFramebuffer(t.fbo);
    }
    gl.deleteRenderbuffer(this.sceneDepth);
    this._allocTargets(nw, nh);
  }

  beginScenePass() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneTarget.fbo);
    gl.viewport(0, 0, this.width, this.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }

  endAndComposite({ sunScreen, sunVisible, rainWeight, snowWeight, speedWarp, time }) {
    const gl = this.gl;
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(this.quadVao);

    // 1. Half-res bright pass threshold (HDR Emissive Bloom #16)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomA.fbo);
    gl.viewport(0, 0, this.bloomA.w, this.bloomA.h);
    gl.useProgram(this.brightProg);
    gl.uniform1f(gl.getUniformLocation(this.brightProg, 'uThreshold'), 0.78);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTarget.tex);
    gl.uniform1i(gl.getUniformLocation(this.brightProg, 'uScene'), 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // 2. Separable horizontal + vertical blur
    gl.useProgram(this.blurProg);
    gl.uniform1i(gl.getUniformLocation(this.blurProg, 'uTex'), 0);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomB.fbo);
    gl.uniform2f(gl.getUniformLocation(this.blurProg, 'uDir'), 1.6 / this.bloomA.w, 0);
    gl.bindTexture(gl.TEXTURE_2D, this.bloomA.tex);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomA.fbo);
    gl.uniform2f(gl.getUniformLocation(this.blurProg, 'uDir'), 0, 1.6 / this.bloomA.h);
    gl.bindTexture(gl.TEXTURE_2D, this.bloomB.tex);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // 3. Composite -> screen: Bloom + Volumetric Rays + Speed Warp + ACES + Weather LUT + Vignette + Grain
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.compProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTarget.tex);
    gl.uniform1i(gl.getUniformLocation(this.compProg, 'uScene'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.bloomA.tex);
    gl.uniform1i(gl.getUniformLocation(this.compProg, 'uBloom'), 1);
    gl.uniform2f(gl.getUniformLocation(this.compProg, 'uSunScreen'), sunScreen[0], sunScreen[1]);
    gl.uniform1f(gl.getUniformLocation(this.compProg, 'uSunVisible'), sunVisible);
    gl.uniform1f(gl.getUniformLocation(this.compProg, 'uWeatherRain'), rainWeight);
    gl.uniform1f(gl.getUniformLocation(this.compProg, 'uWeatherSnow'), snowWeight);
    gl.uniform1f(gl.getUniformLocation(this.compProg, 'uBloomStrength'), this.bloomStrength);
    gl.uniform1f(gl.getUniformLocation(this.compProg, 'uSpeedWarp'), speedWarp);
    gl.uniform1f(gl.getUniformLocation(this.compProg, 'uGrainEnabled'), this.grainEnabled ? 1 : 0);
    gl.uniform1f(gl.getUniformLocation(this.compProg, 'uTime'), time);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.bindVertexArray(null);
    gl.enable(gl.DEPTH_TEST);
  }
}

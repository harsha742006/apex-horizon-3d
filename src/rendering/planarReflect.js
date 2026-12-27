// System #15 — Planar Reflections (Mirrored Camera Offscreen Render Target)
// Turns rain-slicked city roads, standing puddles, coastal bays & alpine lakes into true sky/mountain mirrors.
// Active on High / Balanced quality tiers; Low falls back cleanly to Schlick Fresnel sky tint.

import { mat4LookAt } from '../core/math.js';

export function buildMirroredCamera(eye, target, planeY) {
  return {
    eye: [eye[0], 2 * planeY - eye[1], eye[2]],
    target: [target[0], 2 * planeY - target[1], target[2]],
    up: [0, 1, 0],
  };
}

export class PlanarReflectionTarget {
  constructor(gl, width = 512, height = 288) {
    this.gl = gl;
    this.width = width;
    this.height = height;
    this.enabled = true;
    this.fbo = null;
    this.colorTex = null;
    this.depthRb = null;
    this.viewMat = new Float32Array(16);
    if (gl) this._alloc();
  }

  _alloc() {
    const gl = this.gl;
    this.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);

    this.colorTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.colorTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.width, this.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.colorTex, 0);

    this.depthRb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.depthRb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, this.width, this.height);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depthRb);

    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      this.enabled = false;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  resize(width, height) {
    if (!this.gl || !this.fbo) return;
    const w = Math.max(128, Math.round(width));
    const h = Math.max(72, Math.round(height));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.colorTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.depthRb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  renderPass(eye, target, planeY, renderSceneFn) {
    if (!this.gl || !this.enabled || !this.fbo) return false;
    const gl = this.gl;
    const mirrored = buildMirroredCamera(eye, target, planeY);
    mat4LookAt(this.viewMat, mirrored.eye, mirrored.target, mirrored.up);

    const prevViewport = gl.getParameter(gl.VIEWPORT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, this.width, this.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    renderSceneFn(this.viewMat, mirrored.eye);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(prevViewport[0], prevViewport[1], prevViewport[2], prevViewport[3]);
    return true;
  }

  dispose() {
    if (!this.gl) return;
    if (this.colorTex) this.gl.deleteTexture(this.colorTex);
    if (this.depthRb) this.gl.deleteRenderbuffer(this.depthRb);
    if (this.fbo) this.gl.deleteFramebuffer(this.fbo);
    this.colorTex = null;
    this.depthRb = null;
    this.fbo = null;
  }
}

// Pooled Particle & Weather Precipitation Shader (GLSL ES 3.00)
// Renders tire smoke, rain spray, snow roostertails, scrape sparks,
// falling raindrops/snowflakes, exhaust backfire & nitrous shock flames!

export const PARTICLE_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec4 aColor; // rgb + alpha
layout(location = 2) in float aSize;

uniform mat4 uViewProj;
uniform float uPixelRatio;

out vec4 vColor;

void main() {
  vec4 clip = uViewProj * vec4(aPos, 1.0);
  gl_Position = clip;
  float dist = max(1.0, clip.w);
  gl_PointSize = clamp((aSize * uPixelRatio * 280.0) / dist, 1.5, 96.0);
  vColor = aColor;
}
`;

export const PARTICLE_FS = `#version 300 es
precision highp float;
in vec4 vColor;
out vec4 fragColor;

void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r2 = dot(d, d);
  if (r2 > 0.25) discard;
  float soft = smoothstep(0.25, 0.03, r2);
  fragColor = vec4(vColor.rgb, vColor.a * soft);
}
`;

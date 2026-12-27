// Coastal Bay & Alpine Lake Water Shader (GLSL ES 3.00)
// Planar reflection sampling + animated wave ripples + Schlick Fresnel.

export const WATER_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
uniform mat4 uViewProj;
uniform vec2 uCenterXZ;
uniform float uWaterY;
uniform float uHalfExtent;

out vec3 vWorldPos;
out vec4 vClipPos;

void main() {
  vWorldPos = vec3(uCenterXZ.x + aPos.x * uHalfExtent, uWaterY, uCenterXZ.y + aPos.y * uHalfExtent);
  vClipPos = uViewProj * vec4(vWorldPos, 1.0);
  gl_Position = vClipPos;
}
`;

export const WATER_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec4 vClipPos;
out vec4 fragColor;

uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform float uTime;
uniform float uWeatherRain;
uniform float uWeatherSnow;
uniform float uHasReflection;
uniform sampler2D uReflectTex;

void main() {
  vec2 p = vWorldPos.xz;
  float w1 = sin(p.x * 0.14 + uTime * 1.4) * cos(p.y * 0.11 - uTime * 1.1);
  float w2 = sin(p.x * 0.33 - uTime * 2.2 + p.y * 0.27);
  vec3 N = normalize(vec3((w1 + w2 * 0.5) * 0.06, 1.0, (w2 - w1 * 0.5) * 0.06));
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 L = normalize(uSunDir);

  float ndv = max(dot(N, V), 0.0);
  float fresnel = 0.04 + 0.96 * pow(1.0 - ndv, 4.0);

  vec3 deepWater = mix(vec3(0.03, 0.14, 0.26), vec3(0.05, 0.10, 0.15), uWeatherRain);
  deepWater = mix(deepWater, vec3(0.18, 0.29, 0.38), uWeatherSnow * 0.7);

  vec3 reflCol;
  if (uHasReflection > 0.5) {
    vec2 screenUv = (vClipPos.xy / max(vClipPos.w, 1e-4)) * 0.5 + 0.5;
    vec2 dist = N.xz * 0.08;
    reflCol = texture(uReflectTex, clamp(vec2(screenUv.x, 1.0 - screenUv.y) + dist, 0.005, 0.995)).rgb;
  } else {
    reflCol = mix(vec3(0.45, 0.64, 0.85), vec3(0.32, 0.40, 0.48), uWeatherRain);
  }

  vec3 color = mix(deepWater, reflCol, clamp(fresnel * 1.25, 0.12, 0.92));

  // Crisp sun sparkle
  vec3 H = normalize(L + V);
  float sparkle = pow(max(dot(N, H), 0.0), 140.0) * (1.0 - uWeatherRain * 0.85);
  color += vec3(1.0, 0.94, 0.80) * sparkle * 1.2;

  float d = length(uCamPos - vWorldPos);
  float fog = 1.0 - exp(-pow(d * mix(0.00085, 0.00175, max(uWeatherRain, uWeatherSnow * 0.9)), 1.45));
  vec3 fogCol = mix(mix(vec3(0.66, 0.78, 0.93), vec3(0.30, 0.38, 0.46), uWeatherRain), vec3(0.75, 0.83, 0.91), uWeatherSnow);
  fragColor = vec4(mix(color, fogCol, clamp(fog, 0.0, 0.96)), 1.0);
}
`;

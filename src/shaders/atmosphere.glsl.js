// System #4 — Physically Inspired Rayleigh + Mie Scattering Sky Dome (GLSL ES 3.00)
// Smoothly interpolates across Summer (clear/golden), Rain (overcast/storm), and Snow (crisp icy alpine haze).

export const SKY_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
out vec2 vNdc;
void main() {
  vNdc = aPos;
  gl_Position = vec4(aPos, 0.9999, 1.0);
}
`;

export const SKY_FS = `#version 300 es
precision highp float;
in vec2 vNdc;
out vec4 fragColor;

uniform mat4 uInvViewProj;
uniform vec3 uSunDir;
uniform float uWeatherRain; // 0..1
uniform float uWeatherSnow; // 0..1
uniform float uLightning;   // 0..1
uniform float uTime;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p *= 2.03;
    a *= 0.48;
  }
  return v;
}

void main() {
  vec4 farPos = uInvViewProj * vec4(vNdc, 1.0, 1.0);
  vec3 dir = normalize(farPos.xyz / max(farPos.w, 1e-5));
  float y = max(dir.y, -0.05);
  float horizonT = pow(1.0 - clamp(y, 0.0, 1.0), 3.4);

  // Rayleigh scattering base sky gradients per weather
  vec3 zenithSummer = vec3(0.08, 0.30, 0.72);
  vec3 horizonSummer = vec3(0.76, 0.85, 0.96);

  vec3 zenithRain = vec3(0.08, 0.13, 0.20);
  vec3 horizonRain = vec3(0.32, 0.40, 0.48);

  vec3 zenithSnow = vec3(0.24, 0.39, 0.58);
  vec3 horizonSnow = vec3(0.76, 0.84, 0.92);

  vec3 zenith = mix(mix(zenithSummer, zenithRain, uWeatherRain), zenithSnow, uWeatherSnow);
  vec3 horizon = mix(mix(horizonSummer, horizonRain, uWeatherRain), horizonSnow, uWeatherSnow);

  vec3 sky = mix(zenith, horizon, horizonT);

  // Mie forward scattering around the sun disc
  float mu = max(dot(dir, normalize(uSunDir)), 0.0);
  float sunHalo = pow(mu, 10.0) * 0.45 + pow(mu, 220.0) * 2.1;
  float sunClear = (1.0 - uWeatherRain * 0.85) * (1.0 - uWeatherSnow * 0.45);
  vec3 sunColor = mix(vec3(1.0, 0.86, 0.62), vec3(0.86, 0.94, 1.0), uWeatherSnow);
  sky += sunColor * sunHalo * sunClear;

  // Volumetric layered clouds
  if (dir.y > 0.02) {
    vec2 cloudUv = (dir.xz / (dir.y + 0.18)) * 0.65 + vec2(uTime * 0.012, uTime * 0.004);
    float cl = fbm(cloudUv * 2.2);
    float coverage = mix(0.56, 0.34, clamp(uWeatherRain + uWeatherSnow * 0.65, 0.0, 1.0));
    float density = smoothstep(coverage, coverage + 0.26, cl) * smoothstep(0.02, 0.22, dir.y);
    vec3 cloudCol = mix(
      mix(vec3(1.0, 0.99, 0.97), vec3(0.26, 0.32, 0.38), uWeatherRain),
      vec3(0.84, 0.89, 0.95),
      uWeatherSnow
    );
    sky = mix(sky, cloudCol, density * mix(0.58, 0.82, uWeatherRain));
  }

  // Storm lightning sheet flash
  sky += vec3(0.75, 0.86, 1.0) * uLightning * 0.55;

  // Mild warm horizon bounce slightly below y=0 for planar reflection continuity
  if (dir.y < 0.0) {
    sky = mix(sky, horizon * 0.72, smoothstep(0.0, -0.05, dir.y));
  }

  fragColor = vec4(sky, 1.0);
}
`;

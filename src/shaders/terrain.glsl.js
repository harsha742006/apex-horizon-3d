// System #3 — Terrain Texture Splatting & Clipmap Vertex Morphing (GLSL ES 3.00)
// Blends grass, dirt/mud/alluvial cones, triplanar steep cliff rock, and live weather-driven snow,
// while smoothly flattening terrain under the infinite road corridor via a 1D road lookup texture!

export const TERRAIN_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec4 aGrid; // x, z (local ring grid), morphWeight, isSkirt

uniform mat4 uViewProj;
uniform vec2 uRingOrigin;
uniform float uRingScale;
uniform sampler2D uHeightTex;     // R=height, G=erosion flow, B=deposition, A=slope
uniform sampler2D uRoadLookup;    // RG=road center XZ (encoded relative to player), B=roadY, A=halfWidth+clear
uniform vec2 uPlayerXZ;
uniform float uRoadLookupSpan;    // Z range covered by road lookup texture
uniform float uRoadZMin;          // Starting world Z of lookup window
uniform int uRoadLookupCount;     // Number of texels in lookup window

out vec3 vWorldPos;
out vec3 vNormal;
out vec4 vErosion;
out float vRoadClearance;

float sampleRoadFlatten(vec2 xz, out float outRoadY, out float outDist) {
  float tz = clamp((xz.y - uRoadZMin) / uRoadLookupSpan, 0.0, 1.0);
  float maxIdx = float(uRoadLookupCount - 1);
  float f = tz * maxIdx;
  int i0 = int(floor(f));
  int i1 = min(i0 + 1, uRoadLookupCount - 1);
  float frac = f - float(i0);
  vec4 road0 = texelFetch(uRoadLookup, ivec2(0, i0), 0);
  vec4 road1 = texelFetch(uRoadLookup, ivec2(0, i1), 0);
  vec4 road = mix(road0, road1, frac);
  vec2 roadXZ = road.xy;
  outRoadY = road.z;
  float clearance = max(road.w, 16.5);
  outDist = length(xz - roadXZ);
  return smoothstep(clearance, clearance + 48.0, outDist);
}

float evalHeight(vec2 xz, out vec4 ero, out float clearT) {
  vec2 uv = xz * 0.0022;
  ero = texture(uHeightTex, uv);
  float rawH = ero.r;
  float mountainH = rawH * 108.0 - 10.0;

  float roadY, dist;
  clearT = sampleRoadFlatten(xz, roadY, dist);
  float safeDeck = roadY - 1.35;
  return mix(safeDeck, mountainH + roadY * 0.22, clearT);
}

void main() {
  vec2 worldXZ = uRingOrigin + aGrid.xy * uRingScale;
  vec4 ero;
  float clearT;
  float h = evalHeight(worldXZ, ero, clearT);

  // Vertex morph downward skirt on inner ring boundary guarantees zero hairline cracks!
  if (aGrid.w > 0.5) {
    h -= max(4.0, uRingScale * 0.65);
  }

  // Finite-difference normal from continuous height function
  float eps = max(1.8, uRingScale * 0.5);
  vec4 dummy;
  float dt;
  float hL = evalHeight(worldXZ - vec2(eps, 0.0), dummy, dt);
  float hR = evalHeight(worldXZ + vec2(eps, 0.0), dummy, dt);
  float hD = evalHeight(worldXZ - vec2(0.0, eps), dummy, dt);
  float hU = evalHeight(worldXZ + vec2(0.0, eps), dummy, dt);
  vNormal = normalize(vec3(hL - hR, 2.0 * eps, hD - hU));

  vWorldPos = vec3(worldXZ.x, h, worldXZ.y);
  vErosion = ero;
  vRoadClearance = clearT;

  gl_Position = uViewProj * vec4(vWorldPos, 1.0);
}
`;

export const TERRAIN_FS = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vNormal;
in vec4 vErosion;
in float vRoadClearance;

out vec4 fragColor;

uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform float uWeatherRain;
uniform float uWeatherSnow;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float detailNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 L = normalize(uSunDir);

  float slope = 1.0 - clamp(N.y, 0.0, 1.0);
  float height = vWorldPos.y;
  float flow = vErosion.g;
  float deposit = vErosion.b;

  // Multi-scale procedural surface micro-detail
  float micro = detailNoise(vWorldPos.xz * 0.22) * 0.55 + detailNoise(vWorldPos.xz * 0.05) * 0.45;

  // Palette per material layer (Summer lush grass, alluvial mud/scree, triplanar rock, snow)
  vec3 grassCol = mix(vec3(0.14, 0.30, 0.12), vec3(0.24, 0.40, 0.16), micro);
  vec3 mudCol = mix(vec3(0.24, 0.20, 0.15), vec3(0.34, 0.28, 0.21), micro);
  vec3 rockCol = mix(vec3(0.28, 0.29, 0.31), vec3(0.42, 0.41, 0.39), detailNoise(vWorldPos.xy * 0.14 + vWorldPos.zy * 0.14));
  vec3 snowCol = mix(vec3(0.82, 0.87, 0.93), vec3(0.95, 0.98, 1.0), micro);

  // Texture splatting weights driven by slope, elevation, erosion flow & live weather!
  float rockMask = smoothstep(0.18, 0.42, slope);
  float mudMask = clamp(deposit * 1.6 + flow * 0.8, 0.0, 1.0) * (1.0 - rockMask * 0.5);
  float snowElevation = smoothstep(42.0 - uWeatherSnow * 56.0, 68.0 - uWeatherSnow * 48.0, height);
  float snowMask = clamp(snowElevation * (1.0 - slope * 1.85) + uWeatherSnow * (0.55 - slope * 0.65), 0.0, 1.0);

  vec3 albedo = mix(grassCol, mudCol, mudMask * 0.72);
  albedo = mix(albedo, rockCol, rockMask);
  albedo = mix(albedo, snowCol, snowMask);

  // Darken terrain along road embankments AND hydraulic erosion flow gullies for rich ridge AO!
  float gullyAO = 1.0 - clamp(flow * 0.42, 0.0, 0.36);
  albedo *= mix(0.74, 1.0, vRoadClearance) * gullyAO;
  // Rain wetness darkening
  albedo *= mix(1.0, 0.62, uWeatherRain * (1.0 - snowMask * 0.5));

  // Physically inspired hemisphere + sun lighting
  float ndl = max(dot(N, L), 0.0);
  vec3 sunTint = mix(vec3(1.0, 0.94, 0.84), vec3(0.68, 0.76, 0.88), uWeatherRain * 0.8 + uWeatherSnow * 0.35);
  vec3 skyAmbient = mix(vec3(0.28, 0.42, 0.64), vec3(0.32, 0.38, 0.46), uWeatherRain);
  vec3 ambient = skyAmbient * (0.35 + 0.35 * N.y) * mix(1.0, 1.35, uWeatherSnow * 0.4);

  vec3 color = albedo * (ambient + sunTint * ndl * mix(1.15, 0.42, uWeatherRain));

  // Subtle wet specular sheen in rain
  if (uWeatherRain > 0.1) {
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 28.0) * uWeatherRain * 0.28;
    color += sunTint * spec;
  }

  // Rayleigh aerial perspective fog fading distant eroded mountains smoothly into sky!
  float dist = length(uCamPos - vWorldPos);
  float fogDensity = mix(0.00085, 0.00175, max(uWeatherRain, uWeatherSnow * 0.9));
  float fogFactor = 1.0 - exp(-pow(dist * fogDensity, 1.45));
  vec3 fogSummer = vec3(0.66, 0.78, 0.93);
  vec3 fogRain = vec3(0.30, 0.38, 0.46);
  vec3 fogSnow = vec3(0.75, 0.83, 0.91);
  vec3 fogColor = mix(mix(fogSummer, fogRain, uWeatherRain), fogSnow, uWeatherSnow);

  color = mix(color, fogColor, clamp(fogFactor, 0.0, 0.96));
  fragColor = vec4(color, 1.0);
}
`;

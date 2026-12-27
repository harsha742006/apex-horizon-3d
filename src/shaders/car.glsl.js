// Stage 4A — Hero Automotive PBR Shader (GLSL ES 3.00)
// Supports metallic clearcoat paint + orange-peel flake, carbon fiber weave,
// lower-panel micro-scratches/mud/rust/snow splatter wear, dynamic rain wetness,
// glowing heated brake discs, tinted glass with sky Fresnel, and emissive LED light bars.

export const CAR_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in float aMatId;

uniform mat4 uViewProj;
uniform mat4 uModel;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vLocalPos;
out vec2 vUv;
flat out float vMatId;

void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  // Upper 3x3 orthogonal rotation normal transform
  vWorldNormal = normalize(mat3(uModel) * aNormal);
  vLocalPos = aPos;
  vUv = aUv;
  vMatId = aMatId;
  gl_Position = uViewProj * wp;
}
`;

export const CAR_FS = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vLocalPos;
in vec2 vUv;
flat in float vMatId;

out vec4 fragColor;

uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uPaintColor;
uniform vec3 uStripeColor;
uniform vec3 uAccentColor;
uniform float uWeatherRain;
uniform float uWeatherSnow;
uniform float uBraking;
uniform float uReversing;
uniform float uHeadlights;
uniform float uBrakeGlow;
uniform float uHazardOn;
uniform float uTime;

uniform sampler2D uCarbonAlbedo;
uniform sampler2D uCarWear;
uniform samplerCube uEnvMap;
uniform float uHasIBL;

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 L = normalize(uSunDir);
  vec3 H = normalize(L + V);
  float ndl = max(dot(N, L), 0.0);
  float ndv = max(dot(N, V), 0.0);
  float ndh = max(dot(N, H), 0.0);

  int matId = int(vMatId + 0.5);

  // Sample real baked Cubemap IBL (System #5) wrapping around clearcoat paint, chrome rims & glass!
  vec3 R = reflect(-V, N);
  vec3 envRefl;
  if (uHasIBL > 0.5) {
    envRefl = texture(uEnvMap, R).rgb * 1.48;
  } else {
    vec3 skyZen = mix(mix(vec3(0.16, 0.42, 0.82), vec3(0.14, 0.20, 0.28), uWeatherRain), vec3(0.38, 0.52, 0.68), uWeatherSnow);
    vec3 skyHor = mix(mix(vec3(0.76, 0.85, 0.96), vec3(0.34, 0.42, 0.50), uWeatherRain), vec3(0.80, 0.87, 0.94), uWeatherSnow);
    vec3 groundCol = mix(vec3(0.10, 0.11, 0.13), vec3(0.68, 0.74, 0.80), uWeatherSnow * 0.75);
    envRefl = R.y >= 0.0 ? mix(skyHor, skyZen, pow(clamp(R.y, 0.0, 1.0), 0.55)) : mix(skyHor * 0.65, groundCol, clamp(-R.y * 2.2, 0.0, 1.0));
  }

  float fresnel = 0.04 + 0.96 * pow(1.0 - ndv, 4.6);
  float wetGloss = mix(1.0, 1.35, uWeatherRain);

  // Lower-panel wear texture: R=micro-scratches, G=mud/dust, B=rust, A=snow/salt
  vec2 wearUv = vec2(vLocalPos.z * 0.25 + 0.5, clamp(vLocalPos.y * 0.95, 0.0, 1.0));
  vec4 wear = texture(uCarWear, wearUv);
  float lowMask = 1.0 - smoothstep(0.28, 0.72, vLocalPos.y);

  vec3 albedo = uPaintColor;
  vec3 emissive = vec3(0.0);
  float metalness = 0.55;
  float roughness = 0.22;
  float clearcoat = 0.0;

  if (matId == 0) {
    // Metallic clearcoat body shell + crisp center racing stripe + micro-scratches/mud/salt
    float stripe = (1.0 - smoothstep(0.11, 0.135, abs(vLocalPos.x))) * step(0.38, vLocalPos.y);
    float pinStripe = (1.0 - smoothstep(0.015, 0.025, abs(abs(vLocalPos.x) - 0.165))) * step(0.38, vLocalPos.y);
    albedo = mix(uPaintColor, uStripeColor, stripe);
    albedo = mix(albedo, uAccentColor, pinStripe * 0.85);
    // Subtle metallic flake orange-peel sheen
    float flake = fract(sin(dot(floor(vLocalPos.xz * 120.0), vec2(12.9898, 78.233))) * 43758.5453);
    albedo *= 0.96 + flake * 0.08;
    // Lower fender scratches & weather splatter
    albedo = mix(albedo, vec3(0.68, 0.71, 0.75), wear.r * lowMask * 0.18);
    albedo = mix(albedo, vec3(0.24, 0.20, 0.15), wear.g * lowMask * (0.20 + uWeatherRain * 0.35));
    albedo = mix(albedo, vec3(0.84, 0.89, 0.95), wear.a * lowMask * uWeatherSnow * 0.65);
    metalness = 0.62;
    roughness = mix(0.20, 0.10, uWeatherRain);
    clearcoat = 1.0 * wetGloss;
  } else if (matId == 1) {
    // Woven carbon fiber aero (splitter, side skirts, diffuser, active wing)
    vec3 cTex = texture(uCarbonAlbedo, vUv * 12.0).rgb;
    albedo = cTex * 1.45;
    metalness = 0.35;
    roughness = mix(0.28, 0.14, uWeatherRain);
    clearcoat = 0.72 * wetGloss;
  } else if (matId == 2) {
    // Dark tinted windshield & rear glass revealing interior silhouette underneath
    albedo = vec3(0.03, 0.045, 0.065);
    metalness = 0.15;
    roughness = 0.06;
    clearcoat = 1.0 * wetGloss;
    fresnel = 0.16 + 0.84 * pow(1.0 - ndv, 3.6);
  } else if (matId == 3) {
    // Brushed alloy rims / chrome exhaust lips
    albedo = vec3(0.76, 0.79, 0.84);
    // Subtle heat/rust lip wear near exhaust
    albedo = mix(albedo, vec3(0.45, 0.28, 0.18), wear.b * lowMask * 0.28);
    metalness = 0.94;
    roughness = 0.22;
    clearcoat = 0.35;
  } else if (matId == 4) {
    // Matte vulcanized rubber tire
    albedo = vec3(0.055, 0.058, 0.065);
    albedo = mix(albedo, vec3(0.78, 0.84, 0.90), uWeatherSnow * 0.22);
    metalness = 0.0;
    roughness = mix(0.86, 0.42, uWeatherRain);
  } else if (matId == 5) {
    // Painted brake caliper
    albedo = uAccentColor;
    metalness = 0.45;
    roughness = 0.30;
    clearcoat = 0.6;
  } else if (matId == 6) {
    // Brake rotor steel (glows warm amber/cherry-red under heavy braking!)
    albedo = vec3(0.46, 0.48, 0.52);
    metalness = 0.90;
    roughness = 0.32;
    vec3 hotCol = mix(vec3(1.0, 0.25, 0.04), vec3(1.0, 0.72, 0.22), uBrakeGlow);
    emissive = hotCol * uBrakeGlow * 2.2;
  } else if (matId == 7) {
    // LED headlights / DRLs
    albedo = vec3(0.95, 0.97, 1.0);
    emissive = mix(vec3(0.90, 0.95, 1.0), vec3(1.0, 0.95, 0.85), uWeatherSnow) * (0.9 + uHeadlights * 1.45);
  } else if (matId == 8) {
    // Full-width sculpted LED tail / brake light bar
    albedo = vec3(0.85, 0.06, 0.10);
    emissive = vec3(1.0, 0.07, 0.11) * (0.65 + uBraking * 2.15 + uWeatherRain * 0.35);
  } else if (matId == 9) {
    // Amber turn / hazard lamps
    float pulse = uHazardOn > 0.5 ? step(0.5, fract(uTime * 2.4)) : 0.0;
    albedo = vec3(0.95, 0.52, 0.05);
    emissive = vec3(1.0, 0.58, 0.06) * (0.15 + pulse * 1.65);
  } else if (matId == 10) {
    // Reverse lamps / illuminated license plate
    albedo = vec3(0.92, 0.94, 0.96);
    emissive = vec3(0.95, 0.97, 1.0) * (0.28 + uReversing * 1.6);
  } else {
    // Matte interior / grille / underbody chassis
    albedo = vec3(0.06, 0.065, 0.075);
    metalness = 0.08;
    roughness = 0.82;
  }

  // PBR-style direct + environment + clearcoat lighting
  vec3 sunCol = mix(vec3(1.0, 0.95, 0.86), vec3(0.72, 0.80, 0.92), uWeatherRain * 0.72);
  vec3 ambient = mix(vec3(0.28, 0.38, 0.56), vec3(0.32, 0.38, 0.46), uWeatherRain) * (0.35 + 0.35 * max(N.y, 0.0));
  vec3 diffuse = albedo * (1.0 - metalness * 0.78) * (ambient + sunCol * ndl * mix(1.18, 0.48, uWeatherRain));

  vec3 f0 = mix(vec3(0.04), albedo, metalness);
  vec3 envSpec = envRefl * mix(f0, vec3(1.0), fresnel) * (1.0 - roughness * 0.72);
  float specPow = mix(180.0, 14.0, roughness);
  vec3 sunSpec = sunCol * pow(ndh, specPow) * mix(0.25, 1.6, 1.0 - roughness) * mix(1.0, 0.45, uWeatherRain);

  // Automotive clearcoat lobe
  vec3 coat = vec3(0.0);
  if (clearcoat > 0.05) {
    coat = envRefl * fresnel * clearcoat * 0.62 + sunCol * pow(ndh, 220.0) * clearcoat * 1.35 * mix(1.0, 0.4, uWeatherRain);
  }

  vec3 color = diffuse + envSpec + sunSpec + coat + emissive;

  // Rayleigh aerial perspective matching terrain, road & city
  float dist = length(uCamPos - vWorldPos);
  float fog = 1.0 - exp(-pow(dist * mix(0.00085, 0.00175, max(uWeatherRain, uWeatherSnow * 0.9)), 1.45));
  vec3 fogCol = mix(mix(vec3(0.66, 0.78, 0.93), vec3(0.30, 0.38, 0.46), uWeatherRain), vec3(0.75, 0.83, 0.91), uWeatherSnow);
  color = mix(color, fogCol, clamp(fog, 0.0, 0.94));

  fragColor = vec4(color, 1.0);
}
`;

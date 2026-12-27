// Infinite Highway Road Deck Shader (GLSL ES 3.00)
// Crisp asphalt grain, lane dashes, rumble curbs, puddle mask, snow dusting,
// and Planar Mirror Reflection sampling + Schlick Fresnel!

export const ROAD_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;      // x: [-1.3..1.3] relative to asphalt half-width, y: along-track
layout(location = 3) in vec3 aMeta;    // x: hasPuddle, y: puddleU, z: biomeCode

uniform mat4 uViewProj;

out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUv;
out vec3 vMeta;
out vec4 vClipPos;

void main() {
  vWorldPos = aPos;
  vNormal = aNormal;
  vUv = aUv;
  vMeta = aMeta;
  vClipPos = uViewProj * vec4(aPos, 1.0);
  gl_Position = vClipPos;
}
`;

export const ROAD_FS = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUv;
in vec3 vMeta;
in vec4 vClipPos;

out vec4 fragColor;

uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform float uWeatherRain;
uniform float uWeatherSnow;
uniform float uHasReflection;
uniform sampler2D uReflectTex;
uniform sampler2D uAsphaltAlbedo;
uniform sampler2D uAsphaltNormal;
uniform sampler2D uAsphaltRough;
uniform float uTime;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 19.19);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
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

  float u = vUv.x;
  float au = abs(u);
  float v = vUv.y;
  vec2 pbrUv = vec2((u + 1.0) * 0.5, v * 0.45);
  vec3 texAlb = texture(uAsphaltAlbedo, pbrUv).rgb;
  vec3 texN = texture(uAsphaltNormal, pbrUv).rgb * 2.0 - 1.0;
  vec4 texR = texture(uAsphaltRough, pbrUv); // R=rough, G=organic puddle, B=crack, A=skid

  // Perturb normal slightly for realistic asphalt micro-bump (flat on standing water puddles!)
  float organicPuddle = texR.g * (1.0 - step(0.95, au)) * uWeatherRain;
  vec3 microN = normalize(N + vec3(texN.x, 0.0, texN.y) * (0.28 * (1.0 - organicPuddle)));

  // Base weathered cracked PBR asphalt + tire skid marks
  vec3 asphalt = texAlb * (1.0 - texR.a * 0.22);

  // Outer rumble curb (red/white city & yellow/black mountain)
  float curbMask = smoothstep(0.95, 0.99, au) * (1.0 - smoothstep(1.08, 1.12, au));
  float curbStripe = step(0.5, fract(v * 0.72));
  bool isMountain = abs(vMeta.z - 1.0) < 0.2;
  vec3 curbCol = isMountain
    ? mix(vec3(0.10, 0.10, 0.12), vec3(0.95, 0.72, 0.10), curbStripe)
    : mix(vec3(0.92, 0.93, 0.95), vec3(0.86, 0.14, 0.18), curbStripe);

  // Gravel / snow outer shoulder
  float shoulderMask = smoothstep(1.08, 1.13, au);
  vec3 shoulderCol = mix(vec3(0.28, 0.27, 0.25), vec3(0.86, 0.91, 0.96), uWeatherSnow);

  // Painted highway lane markings
  float centerDouble = (smoothstep(0.028, 0.015, abs(u - 0.025)) + smoothstep(0.028, 0.015, abs(u + 0.025)));
  float dash = smoothstep(0.45, 0.50, fract(v * 0.42));
  float laneDash = smoothstep(0.022, 0.010, abs(au - 0.50)) * dash;
  float edgeLine = smoothstep(0.028, 0.014, abs(au - 0.93));
  vec3 paintCol = mix(vec3(0.92, 0.92, 0.88), vec3(0.98, 0.78, 0.18), centerDouble);

  vec3 albedo = asphalt;
  albedo = mix(albedo, paintCol, clamp(centerDouble + laneDash + edgeLine, 0.0, 1.0) * (1.0 - shoulderMask));
  albedo = mix(albedo, curbCol, curbMask);
  albedo = mix(albedo, shoulderCol, shoulderMask);

  // Standing-water organic PBR puddle mask during Rain (zero rectangular grid seams!)
  float puddlePatch = smoothstep(0.28, 0.72, organicPuddle);
  float wetness = clamp(uWeatherRain * 0.56 + puddlePatch * 0.76, 0.0, 1.0);

  // Snow dusting along road edges and subtle tire tracks
  float snowEdge = smoothstep(0.55, 1.15, au) * uWeatherSnow * 0.85;
  float snowPatch = smoothstep(0.62, 0.85, noise(vWorldPos.xz * 0.14)) * uWeatherSnow * 0.35;
  albedo = mix(albedo, vec3(0.88, 0.93, 0.98), clamp(snowEdge + snowPatch, 0.0, 0.92));

  // Wet asphalt darkens noticeably
  albedo *= mix(1.0, 0.54, wetness * (1.0 - snowEdge));

  float ndl = max(dot(microN, L), 0.0);
  vec3 sunTint = mix(vec3(1.0, 0.94, 0.85), vec3(0.70, 0.78, 0.90), uWeatherRain * 0.78);
  vec3 ambient = mix(vec3(0.32, 0.42, 0.58), vec3(0.34, 0.40, 0.48), uWeatherRain) * 0.55;
  vec3 color = albedo * (ambient + sunTint * ndl * mix(1.15, 0.46, uWeatherRain));

  // Schlick Fresnel + Planar Mirror Reflection for Rain-slicked roads & puddles!
  float ndv = max(dot(microN, V), 0.0);
  float fresnel = 0.04 + 0.96 * pow(1.0 - ndv, 4.2);
  float reflStrength = wetness * (0.35 + puddlePatch * 0.65) * clamp(fresnel * 1.65, 0.08, 0.82);

  if (reflStrength > 0.02) {
    vec3 reflCol;
    if (uHasReflection > 0.5) {
      vec2 screenUv = (vClipPos.xy / max(vClipPos.w, 1e-4)) * 0.5 + 0.5;
      // Subtle puddle ripple distortion
      vec2 ripple = vec2(
        sin(vWorldPos.z * 1.2 + uTime * 3.5),
        cos(vWorldPos.x * 1.5 + uTime * 3.1)
      ) * (0.004 * puddlePatch);
      reflCol = texture(uReflectTex, clamp(vec2(screenUv.x, 1.0 - screenUv.y) + ripple, 0.005, 0.995)).rgb;
    } else {
      // Low-tier clean Fresnel sky fallback
      reflCol = mix(vec3(0.28, 0.36, 0.46), vec3(0.68, 0.78, 0.88), uWeatherSnow);
    }
    color = mix(color, reflCol * 1.05, reflStrength);
  }

  // Sun specular highlight along wet tire tracks
  vec3 H = normalize(L + V);
  float specPow = mix(22.0, 96.0, wetness);
  color += sunTint * pow(max(dot(microN, H), 0.0), specPow) * mix(0.08, 0.65, wetness);

  // Aerial perspective fog matching terrain & sky
  float dist = length(uCamPos - vWorldPos);
  float fogDensity = mix(0.00085, 0.00175, max(uWeatherRain, uWeatherSnow * 0.9));
  float fogFactor = 1.0 - exp(-pow(dist * fogDensity, 1.45));
  vec3 fogCol = mix(mix(vec3(0.66, 0.78, 0.93), vec3(0.30, 0.38, 0.46), uWeatherRain), vec3(0.75, 0.83, 0.91), uWeatherSnow);
  color = mix(color, fogCol, clamp(fogFactor, 0.0, 0.96));

  fragColor = vec4(color, 1.0);
}
`;

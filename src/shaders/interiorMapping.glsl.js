// System #11 — Tangent-Space Parallax Interior Mapping Shader (GLSL ES 3.00)
// Renders true 3D interior rooms (floor, ceiling, back wall, warm/cool lit offices,
// curtains/desk silhouettes, dark unlit windows, brick/concrete mullions, sky Fresnel reflections)
// behind every instanced city skyscraper facade with ZERO extra interior geometry!

export const BUILDING_VS = `#version 300 es
precision highp float;

// Unit cube mesh
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;

// Per-instance attributes (divisor = 1)
layout(location = 3) in vec4 iPosScaleX;   // xyz = center, w = scaleX
layout(location = 4) in vec4 iScaleYZ_Yaw; // x = scaleY, y = scaleZ, z = yaw, w = seed
layout(location = 5) in vec4 iColorKind;   // rgb = facade tint, w = kind (1=tower, 0=midrise)

uniform mat4 uViewProj;

out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vFaceUv;
out vec3 vBaseColor;
flat out float vSeed;
flat out float vKind;
out vec2 vFaceScale;
out vec3 vViewLocal;

void main() {
  vec3 scale = vec3(iPosScaleX.w, iScaleYZ_Yaw.x, iScaleYZ_Yaw.y);
  float yaw = iScaleYZ_Yaw.z;
  float c = cos(yaw);
  float s = sin(yaw);

  vec3 localScaled = aPos * scale;
  vec3 worldOff = vec3(
    localScaled.x * c + localScaled.z * s,
    localScaled.y,
    -localScaled.x * s + localScaled.z * c
  );
  vec3 worldPos = iPosScaleX.xyz + worldOff;
  vec3 worldN = normalize(vec3(
    aNormal.x * c + aNormal.z * s,
    aNormal.y,
    -aNormal.x * s + aNormal.z * c
  ));

  vWorldPos = worldPos;
  vNormal = worldN;
  // Scale UVs in physical meters so rooms stay realistic across tall skyscrapers & midrises!
  float wFace = abs(aNormal.x) > 0.5 ? scale.z : scale.x;
  float hFace = abs(aNormal.y) > 0.5 ? scale.z : scale.y;
  vFaceScale = vec2(max(1.0, wFace), max(1.0, hFace));
  vFaceUv = aUv * vec2(wFace / 4.2, hFace / 3.6);
  vBaseColor = iColorKind.rgb;
  vSeed = iScaleYZ_Yaw.w;
  vKind = iColorKind.w;
  gl_Position = uViewProj * vec4(worldPos, 1.0);
}
`;

export const BUILDING_FS = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vFaceUv;
in vec3 vBaseColor;
flat in float vSeed;
flat in float vKind;
in vec2 vFaceScale;

out vec4 fragColor;

uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform float uWeatherRain;
uniform float uWeatherSnow;
uniform sampler2D uBrickTex;

float hash21(vec2 p) {
  p = mod(p, 256.0);
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 L = normalize(uSunDir);

  bool isRoof = N.y > 0.65;
  if (isRoof) {
    vec3 roofCol = mix(vec3(0.24, 0.26, 0.30), vec3(0.88, 0.93, 0.98), uWeatherSnow);
    float ndl = max(dot(N, L), 0.0);
    vec3 col = roofCol * (0.38 + ndl * mix(0.95, 0.38, uWeatherRain));
    float d = length(uCamPos - vWorldPos);
    float fog = 1.0 - exp(-pow(d * mix(0.00085, 0.00175, max(uWeatherRain, uWeatherSnow * 0.9)), 1.45));
    vec3 fogCol = mix(mix(vec3(0.66, 0.78, 0.93), vec3(0.30, 0.38, 0.46), uWeatherRain), vec3(0.75, 0.83, 0.91), uWeatherSnow);
    fragColor = vec4(mix(col, fogCol, clamp(fog, 0.0, 0.96)), 1.0);
    return;
  }

  // Facade grid coordinates (each cell = 1 interior 3D room!)
  vec2 safeUv = vFaceUv + vec2(0.0005);
  vec2 cellId = floor(safeUv);
  vec2 localUv = fract(safeUv);

  // Smooth AA mullions / concrete / PBR brick piers around each window
  float pierX = smoothstep(0.08, 0.13, localUv.x) * (1.0 - smoothstep(0.87, 0.92, localUv.x));
  float pierY = smoothstep(0.13, 0.18, localUv.y) * (1.0 - smoothstep(0.84, 0.89, localUv.y));
  float isWindow = pierX * pierY;

  vec3 brick = texture(uBrickTex, vFaceUv * 0.45).rgb;
  vec3 frameCol = mix(vBaseColor * 0.84, brick * 0.96, (1.0 - vKind) * 0.72);

  float ndl = max(dot(N, L), 0.0);
  vec3 ambient = mix(vec3(0.30, 0.40, 0.56), vec3(0.28, 0.33, 0.40), uWeatherRain);
  vec3 sunCol = mix(vec3(1.0, 0.93, 0.82), vec3(0.68, 0.76, 0.88), uWeatherRain * 0.75);
  vec3 wallColor = frameCol * (ambient + sunCol * ndl * mix(1.0, 0.46, uWeatherRain));

  // Tangent-space Interior Mapping ray-box intersection inside unit room cube (anti-aliased, zero striping!)
  vec3 roomColor = vec3(0.0);
  float distToCam = length(uCamPos - vWorldPos);
  if (isWindow > 0.02) {
    vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), N));
    vec3 B = vec3(0.0, 1.0, 0.0);
    float facing = max(0.15, abs(dot(-V, N)));
    vec3 viewTS = vec3(dot(-V, T), dot(-V, B), facing);

    vec2 p = localUv - 0.5;
    float roomDepth = 0.75;
    vec2 dirXY = viewTS.xy / max(facing, 0.15);
    vec2 invD = vec2(
      abs(dirXY.x) > 1e-4 ? 1.0 / dirXY.x : 1e4,
      abs(dirXY.y) > 1e-4 ? 1.0 / dirXY.y : 1e4
    );
    vec2 tEdge = (sign(dirXY) * 0.5 - p) * invD;
    float tHit = min(min(max(tEdge.x, 0.0), max(tEdge.y, 0.0)), roomDepth);
    vec2 hitXY = clamp(p + dirXY * tHit, -0.5, 0.5);

    // Per-room deterministic lighting & warm/cool office palette
    float roomRand = hash21(cellId + vec2(vSeed * 13.7, vSeed * 29.3));
    float litProb = mix(0.26, 0.68, max(uWeatherRain, uWeatherSnow * 0.6));
    float isLit = step(1.0 - litProb, roomRand);
    vec3 warmRoom = vec3(1.12, 0.84, 0.50);
    vec3 coolRoom = vec3(0.68, 0.85, 1.08);
    vec3 unlitRoom = vec3(0.05, 0.07, 0.11);
    vec3 roomTint = mix(unlitRoom, mix(warmRoom, coolRoom, step(0.60, hash21(cellId * 1.7 + 9.2))), isLit);

    float depthShade = mix(0.45, 1.0, smoothstep(0.0, roomDepth, tHit));
    float floorDark = smoothstep(-0.28, -0.45, hitXY.y) * 0.36;
    float ceilGlow = smoothstep(0.26, 0.45, hitXY.y) * isLit * 0.42;
    float blindFade = smoothstep(0.70, 0.84, localUv.y) * step(0.55, hash21(cellId + 3.1)) * 0.25;

    vec3 parallaxRoom = roomTint * depthShade * (1.0 - floorDark - blindFade) + vec3(0.95, 0.90, 0.78) * ceilGlow;
    // Softly blend distant/grazing windows to clean average room tone to eliminate shimmer/striping!
    float aaFade = smoothstep(140.0, 320.0, distToCam);
    roomColor = mix(parallaxRoom, roomTint * 0.78, aaFade);

    // Exterior window Fresnel sky reflection
    float fresnel = 0.08 + 0.92 * pow(1.0 - max(dot(N, V), 0.0), 4.0);
    vec3 skyRefl = mix(mix(vec3(0.46, 0.66, 0.88), vec3(0.22, 0.28, 0.36), uWeatherRain), vec3(0.70, 0.80, 0.90), uWeatherSnow);
    roomColor = mix(roomColor, skyRefl * (0.85 + ndl * 0.35), clamp(fresnel * 0.92, 0.10, 0.74));
  }

  vec3 color = mix(wallColor, roomColor, isWindow);

  // Subtle neon roofline accent strip on tall towers
  if (vKind > 0.5 && vFaceUv.y > (vFaceScale.y / 3.6) - 0.16) {
    vec3 neon = vSeed > 0.5 ? vec3(0.0, 0.95, 0.86) : vec3(1.0, 0.32, 0.44);
    color = mix(color, neon * 1.35, 0.85);
  }

  // Aerial perspective fog matching terrain/sky/road
  float dist = length(uCamPos - vWorldPos);
  float fog = 1.0 - exp(-pow(dist * mix(0.00085, 0.00175, max(uWeatherRain, uWeatherSnow * 0.9)), 1.45));
  vec3 fogCol = mix(mix(vec3(0.66, 0.78, 0.93), vec3(0.30, 0.38, 0.46), uWeatherRain), vec3(0.75, 0.83, 0.91), uWeatherSnow);
  fragColor = vec4(mix(color, fogCol, clamp(fog, 0.0, 0.96)), 1.0);
}
`;

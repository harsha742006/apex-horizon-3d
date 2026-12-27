// System #13 — Instanced Roadside Props Shader (GLSL ES 3.00)
// Draws thousands of streetlights, glowing neon billboards, highway gantries,
// guardrails, delineator posts, alpine pines, and snow-frosted trees in 1 draw call!

export const PROP_VS = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;

// Per-instance attributes (divisor = 1)
layout(location = 2) in vec4 iPosScaleX;
layout(location = 3) in vec4 iScaleYZ_Yaw;
layout(location = 4) in vec4 iColorKind; // rgb = tint, w = emissive (0..1)

uniform mat4 uViewProj;

out vec3 vWorldPos;
out vec3 vNormal;
out vec3 vColor;
out float vEmissive;

void main() {
  vec3 scale = vec3(iPosScaleX.w, iScaleYZ_Yaw.x, iScaleYZ_Yaw.y);
  float yaw = iScaleYZ_Yaw.z;
  float c = cos(yaw);
  float s = sin(yaw);

  vec3 lp = aPos * scale;
  vec3 wp = iPosScaleX.xyz + vec3(lp.x * c + lp.z * s, lp.y, -lp.x * s + lp.z * c);
  vWorldPos = wp;
  vNormal = normalize(vec3(aNormal.x * c + aNormal.z * s, aNormal.y, -aNormal.x * s + aNormal.z * c));
  vColor = iColorKind.rgb;
  vEmissive = iColorKind.w;
  gl_Position = uViewProj * vec4(wp, 1.0);
}
`;

export const PROP_FS = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vNormal;
in vec3 vColor;
in float vEmissive;

out vec4 fragColor;

uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform float uWeatherRain;
uniform float uWeatherSnow;

void main() {
  vec3 N = normalize(vNormal);
  vec3 L = normalize(uSunDir);
  float ndl = max(dot(N, L), 0.0);

  // Dust snow onto upward-facing pine/tree/gantry tops!
  vec3 base = mix(vColor, vec3(0.90, 0.94, 0.98), smoothstep(0.45, 0.85, N.y) * uWeatherSnow * (1.0 - vEmissive));
  vec3 ambient = mix(vec3(0.30, 0.40, 0.56), vec3(0.30, 0.36, 0.44), uWeatherRain);
  vec3 sun = mix(vec3(1.0, 0.94, 0.84), vec3(0.68, 0.76, 0.88), uWeatherRain * 0.75);

  vec3 lit = base * (ambient * 0.65 + sun * ndl * mix(1.0, 0.45, uWeatherRain));
  vec3 color = mix(lit, vColor * 1.45, clamp(vEmissive, 0.0, 1.0));

  float dist = length(uCamPos - vWorldPos);
  float fog = 1.0 - exp(-pow(dist * mix(0.00085, 0.00175, max(uWeatherRain, uWeatherSnow * 0.9)), 1.45));
  vec3 fogCol = mix(mix(vec3(0.66, 0.78, 0.93), vec3(0.30, 0.38, 0.46), uWeatherRain), vec3(0.75, 0.83, 0.91), uWeatherSnow);
  fragColor = vec4(mix(color, fogCol, clamp(fog, 0.0, 0.96)), 1.0);
}
`;

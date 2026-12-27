// Systems #6, #9, #16, #17 — Post-Processing Shaders (GLSL ES 3.00):
//   - Half-res HDR bright-pass threshold + separable Gaussian/Kawase bloom blur (#16)
//   - Screen-space volumetric crepuscular sunbeams (#6)
//   - Subtle radial slipstream / high-speed warp streaks (#9)
//   - ACES Filmic tone mapping + per-weather cinematic LUT grading + vignette + micro film grain (#17)

export const POST_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

export const BRIGHT_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uScene;
uniform float uThreshold;
void main() {
  vec3 c = texture(uScene, vUv).rgb;
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float soft = smoothstep(uThreshold - 0.16, uThreshold + 0.28, luma);
  fragColor = vec4(c * soft, 1.0);
}
`;

export const BLUR_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uTex;
uniform vec2 uDir; // (1/w, 0) or (0, 1/h)
void main() {
  vec3 sum = texture(uTex, vUv).rgb * 0.227027;
  sum += texture(uTex, vUv + uDir * 1.384615).rgb * 0.316216;
  sum += texture(uTex, vUv - uDir * 1.384615).rgb * 0.316216;
  sum += texture(uTex, vUv + uDir * 3.230769).rgb * 0.070270;
  sum += texture(uTex, vUv - uDir * 3.230769).rgb * 0.070270;
  fragColor = vec4(sum, 1.0);
}
`;

export const COMPOSITE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform vec2 uSunScreen;      // Projected sun screen UV
uniform float uSunVisible;    // 0..1
uniform float uWeatherRain;
uniform float uWeatherSnow;
uniform float uBloomStrength;
uniform float uSpeedWarp;     // 0..1 (drafting / 250+ km/h / Nitrous)
uniform float uGrainEnabled;
uniform float uTime;

vec3 acesFilm(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

float rand(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  vec3 scene = texture(uScene, vUv).rgb;
  vec3 bloom = texture(uBloom, vUv).rgb;

  // 1. Add HDR emissive bloom (windows, brake bars, headlights, neon, nitrous flames, lightning!)
  vec3 color = scene + bloom * uBloomStrength;

  // 2. Screen-space crepuscular / volumetric sunbeams (System #6)
  if (uSunVisible > 0.02) {
    vec2 delta = (vUv - uSunScreen) * (0.65 / 8.0);
    vec2 sampleUv = vUv;
    float ray = 0.0;
    float decay = 1.0;
    for (int i = 0; i < 8; i++) {
      sampleUv -= delta;
      vec3 sCol = texture(uBloom, clamp(sampleUv, 0.002, 0.998)).rgb;
      ray += dot(sCol, vec3(0.3, 0.5, 0.2)) * decay;
      decay *= 0.80;
    }
    vec3 rayTint = mix(vec3(1.0, 0.88, 0.62), vec3(0.76, 0.88, 1.0), uWeatherSnow);
    color += rayTint * ray * 0.09 * uSunVisible * (1.0 - uWeatherRain * 0.72);
  }

  // 3. Radial slipstream / high-speed warp streaks (System #9)
  if (uSpeedWarp > 0.02) {
    vec2 centered = vUv - vec2(0.5, 0.48);
    float r = length(centered);
    float ang = atan(centered.y, centered.x);
    float streak = pow(max(0.0, sin(ang * 26.0 + uTime * 3.0) * sin(ang * 13.0 - uTime * 4.5)), 6.0);
    float edgeMask = smoothstep(0.26, 0.62, r);
    color += vec3(0.72, 0.94, 1.0) * streak * edgeMask * uSpeedWarp * 0.34;
  }

  // 4. ACES Filmic Tone Mapping (System #17)
  color = acesFilm(color * 1.06);

  // 5. Per-weather Cinematic LUT Color Grading
  // Summer: warm vibrant golden-hour balance
  vec3 sumTint = color * vec3(1.04, 1.01, 0.95) + vec3(0.012, 0.006, -0.005);
  // Rain: moody teal-shadow / amber-highlight contrast
  vec3 rainTint = mix(color * vec3(0.90, 0.97, 1.06), color * vec3(1.05, 0.98, 0.90), smoothstep(0.35, 0.85, dot(color, vec3(0.3, 0.5, 0.2))));
  // Snow: crisp icy cyan-blue lift
  vec3 snowTint = color * vec3(0.94, 0.99, 1.07) + vec3(-0.005, 0.004, 0.018);

  color = mix(mix(sumTint, rainTint, uWeatherRain), snowTint, uWeatherSnow);
  color = clamp(color, 0.0, 1.0);

  // 6. Subtle cinema vignette
  vec2 vigUv = vUv - 0.5;
  float vig = 1.0 - smoothstep(0.36, 0.82, dot(vigUv, vigUv) * 1.85);
  color *= mix(0.84, 1.0, vig);

  // 7. Toggleable subtle micro film grain
  if (uGrainEnabled > 0.5) {
    float g = (rand(vUv * 512.0 + fract(uTime)) - 0.5) * 0.022;
    color = clamp(color + g, 0.0, 1.0);
  }

  fragColor = vec4(color, 1.0);
}
`;

// Stage 5B — Dynamic Weather Cross-Fading Controller
// Smoothly transitions sky, terrain snow, wet mirrors, precipitation, wipers, grip, audio & ACES grade
// across Summer <-> Rain <-> Snow with zero stutter!

import { damp } from '../core/math.js';

export const WEATHER_SEQUENCE = ['summer', 'rain', 'snow'];

export class DynamicWeatherController {
  constructor(initialMode = 'summer', cycleSeconds = 42) {
    this.mode = initialMode; // 'summer' | 'rain' | 'snow' | 'dynamic'
    this.active = initialMode === 'dynamic' ? 'summer' : initialMode;
    this.cycleSeconds = cycleSeconds;
    this.cycleTimer = 0;
    this.cycleIdx = 0;
    this.rainWeight = this.active === 'rain' ? 1 : 0;
    this.snowWeight = this.active === 'snow' ? 1 : 0;
    this.lightning = 0;
    this.nextThunder = 6 + Math.random() * 6;
    this.onWeatherChange = () => {};
    this.onThunder = () => {};
  }

  setMode(mode) {
    this.mode = mode;
    if (mode !== 'dynamic') {
      const changed = mode !== this.active;
      this.active = mode;
      if (changed) this.onWeatherChange(this.active);
    } else {
      this.cycleTimer = 0;
    }
  }

  update(dt, playAudio = false) {
    if (this.mode === 'dynamic') {
      this.cycleTimer += dt;
      if (this.cycleTimer >= this.cycleSeconds) {
        this.cycleTimer = 0;
        this.cycleIdx = (this.cycleIdx + 1) % WEATHER_SEQUENCE.length;
        this.active = WEATHER_SEQUENCE[this.cycleIdx];
        this.onWeatherChange(this.active);
      }
    }

    this.rainWeight = damp(this.rainWeight, this.active === 'rain' ? 1 : 0, 1.4, dt);
    this.snowWeight = damp(this.snowWeight, this.active === 'snow' ? 1 : 0, 1.4, dt);

    this.lightning = Math.max(0, this.lightning - dt * 2.6);
    if (this.active === 'rain') {
      this.nextThunder -= dt;
      if (this.nextThunder <= 0) {
        this.lightning = 0.92;
        this.nextThunder = 6.5 + Math.random() * 8.5;
        if (playAudio) this.onThunder();
      }
    }

    return {
      active: this.active,
      rainWeight: this.rainWeight,
      snowWeight: this.snowWeight,
      lightning: this.lightning,
    };
  }
}

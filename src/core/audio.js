// Stage 5B — Pure Web Audio API Procedural Automotive Synthesizer
// Zero external audio files! Independent Master/Engine/SFX/Weather/Music gain buses,
// strict ad-mute lock, RPM engine + turbo spool + shift-bang crackle + nitrous roar,
// weather-aware tire screech/wet hiss/snow crunch, rain + thunder + snow wind, UI SFX.

export class AutomotiveAudio {
  constructor() {
    this.ctx = null;
    this.unlocked = false;
    this.volumes = { master: 0.8, engine: 0.75, sfx: 0.8, weather: 0.65, music: 0.45, muted: false };
    this.adLocked = false;
    this.paused = false;
    this.buses = {};
    this.nodes = {};
  }

  setVolumes(vols) {
    this.volumes = { ...this.volumes, ...vols };
    this._syncGains();
  }

  setAdLocked(locked) {
    this.adLocked = Boolean(locked);
    this._syncGains();
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
    this._syncGains();
  }

  _syncGains() {
    if (!this.unlocked || !this.ctx) return;
    const t = this.ctx.currentTime;
    const silent = this.volumes.muted || this.adLocked || this.paused;
    this.buses.master.gain.setTargetAtTime(silent ? 0 : this.volumes.master * 0.48, t, 0.03);
    this.buses.engine.gain.setTargetAtTime(this.volumes.engine, t, 0.05);
    this.buses.sfx.gain.setTargetAtTime(this.volumes.sfx, t, 0.05);
    this.buses.weather.gain.setTargetAtTime(this.volumes.weather, t, 0.08);
    this.buses.music.gain.setTargetAtTime(this.volumes.music, t, 0.10);
  }

  unlock() {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return true;
    }
    const AC = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;
    if (!AC) return false;
    try {
      const ctx = new AC();
      this.ctx = ctx;

      this.buses.master = ctx.createGain();
      this.buses.master.gain.value = 0;
      this.buses.master.connect(ctx.destination);

      for (const k of ['engine', 'sfx', 'weather', 'music']) {
        this.buses[k] = ctx.createGain();
        this.buses[k].connect(this.buses.master);
      }

      // Shared white noise buffer
      const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;

      // Engine harmonic pair + lowpass filter
      const engFilter = ctx.createBiquadFilter();
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 460;
      const engGain = ctx.createGain();
      engGain.gain.value = 0;
      engFilter.connect(engGain);
      engGain.connect(this.buses.engine);

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = 72;
      osc1.connect(engFilter);
      osc1.start();

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = 144;
      osc2.connect(engFilter);
      osc2.start();

      // Turbo spool whine
      const turboOsc = ctx.createOscillator();
      turboOsc.type = 'sine';
      turboOsc.frequency.value = 1100;
      const turboGain = ctx.createGain();
      turboGain.gain.value = 0;
      turboOsc.connect(turboGain);
      turboGain.connect(this.buses.engine);
      turboOsc.start();

      // Tire screech / wet hiss / snow crunch loop
      const tireSrc = ctx.createBufferSource();
      tireSrc.buffer = buf;
      tireSrc.loop = true;
      const tireFilter = ctx.createBiquadFilter();
      tireFilter.type = 'bandpass';
      tireFilter.frequency.value = 1400;
      tireFilter.Q.value = 3.5;
      const tireGain = ctx.createGain();
      tireGain.gain.value = 0;
      tireSrc.connect(tireFilter);
      tireFilter.connect(tireGain);
      tireGain.connect(this.buses.sfx);
      tireSrc.start();

      // Weather ambience loop (rain patter / snow wind howl)
      const wSrc = ctx.createBufferSource();
      wSrc.buffer = buf;
      wSrc.loop = true;
      const wFilter = ctx.createBiquadFilter();
      wFilter.type = 'bandpass';
      wFilter.frequency.value = 950;
      wFilter.Q.value = 0.7;
      const wGain = ctx.createGain();
      wGain.gain.value = 0;
      wSrc.connect(wFilter);
      wFilter.connect(wGain);
      wGain.connect(this.buses.weather);
      wSrc.start();

      // Nitrous roar loop
      const nSrc = ctx.createBufferSource();
      nSrc.buffer = buf;
      nSrc.loop = true;
      const nFilter = ctx.createBiquadFilter();
      nFilter.type = 'highpass';
      nFilter.frequency.value = 620;
      const nGain = ctx.createGain();
      nGain.gain.value = 0;
      nSrc.connect(nFilter);
      nFilter.connect(nGain);
      nGain.connect(this.buses.sfx);
      nSrc.start();

      this.nodes = { osc1, osc2, engFilter, engGain, turboOsc, turboGain, tireFilter, tireGain, wFilter, wGain, nGain };
      this.unlocked = true;
      this._syncGains();
      return true;
    } catch {
      return false;
    }
  }

  update(telemetry, weather = 'summer') {
    if (!this.unlocked || !this.ctx || !telemetry) return;
    const t = this.ctx.currentTime;
    const rpmNorm = Math.max(0, Math.min(1, (telemetry.rpm - 1000) / 7400));
    const speedRatio = Math.min(1.2, (telemetry.speedKmh || 0) / 300);

    const baseHz = 52 + rpmNorm * 165 + (telemetry.nitroActive ? 28 : 0);
    this.nodes.osc1.frequency.setTargetAtTime(baseHz, t, 0.04);
    this.nodes.osc2.frequency.setTargetAtTime(baseHz * 2.01, t, 0.04);
    this.nodes.engFilter.frequency.setTargetAtTime(300 + rpmNorm * 1150, t, 0.05);
    this.nodes.engGain.gain.setTargetAtTime(0.08 + speedRatio * 0.14, t, 0.06);

    this.nodes.turboOsc.frequency.setTargetAtTime(900 + telemetry.turboBoost * 1600, t, 0.05);
    this.nodes.turboGain.gain.setTargetAtTime(telemetry.turboBoost * 0.032, t, 0.05);

    const slipAmt = telemetry.isDrifting ? 0.14 : Math.max(0, (Math.abs(telemetry.slipAngle || 0) - 0.12) * 0.45);
    this.nodes.tireFilter.frequency.setTargetAtTime(weather === 'rain' ? 920 : weather === 'snow' ? 620 : 1480, t, 0.08);
    this.nodes.tireGain.gain.setTargetAtTime(Math.min(0.16, slipAmt), t, 0.05);

    this.nodes.nGain.gain.setTargetAtTime(telemetry.nitroActive ? 0.14 : 0, t, 0.04);

    if (weather === 'rain') {
      this.nodes.wFilter.frequency.setTargetAtTime(1400, t, 0.25);
      this.nodes.wGain.gain.setTargetAtTime(0.085, t, 0.25);
    } else if (weather === 'snow') {
      this.nodes.wFilter.frequency.setTargetAtTime(410, t, 0.25);
      this.nodes.wGain.gain.setTargetAtTime(0.072, t, 0.25);
    } else {
      this.nodes.wGain.gain.setTargetAtTime(0.012, t, 0.25);
    }
  }

  _beep(freq, dur = 0.12, type = 'triangle', peak = 0.18, endFreq = null) {
    if (!this.unlocked || !this.ctx || this.volumes.muted || this.adLocked) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g);
    g.connect(this.buses.sfx);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  playBackfire() {
    if (!this.unlocked || !this.ctx || this.volumes.muted || this.adLocked || !this.noiseBuf) return;
    const t = this.ctx.currentTime;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 520;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.22, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    s.connect(f); f.connect(g); g.connect(this.buses.sfx);
    s.start(t); s.stop(t + 0.1);
  }

  playThunder() {
    if (!this.unlocked || !this.ctx || this.volumes.muted || this.adLocked || !this.noiseBuf) return;
    const t = this.ctx.currentTime;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(190, t);
    f.frequency.exponentialRampToValueAtTime(55, t + 1.4);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.28, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.45);
    s.connect(f); f.connect(g); g.connect(this.buses.weather);
    s.start(t); s.stop(t + 1.5);
  }

  playBump(strength = 0.7) { this._beep(140, 0.14, 'sawtooth', 0.22 * strength, 52); }
  playOvertake() { this._beep(523, 0.09, 'triangle', 0.14, 784); }
  playCountdown(go = false) { this._beep(go ? 880 : 440, go ? 0.34 : 0.15, 'square', go ? 0.18 : 0.12); }
  playCheckpoint() { [523, 659, 784, 1046].forEach((n, i) => setTimeout(() => this._beep(n, 0.15, 'triangle', 0.13), i * 65)); }
  playFinish(podium = false) { (podium ? [523, 659, 784, 1046, 1318] : [392, 494, 587, 784]).forEach((n, i) => setTimeout(() => this._beep(n, 0.22, 'triangle', 0.14), i * 85)); }
}

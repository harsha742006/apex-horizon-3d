// Apex Horizon 3D — Unified Main Controller (Stage 6 Complete Experience)
// Orchestrates ALL 17 graphics/simulation systems, 9-car hero grid, AI, audio,
// Dynamic Weather, Endless/Cup/Quick modes, Poki SDK v2 lifecycle, and full UI!

import { ChaseCameraRig, quatLength, clamp } from './core/math.js';
import { CarPhysics } from './core/carPhysics.js';
import { AutomotiveAudio } from './core/audio.js';
import { InputManager } from './core/input.js';
import { storage } from './core/storage.js';
import { poki } from './core/poki.js';
import { createRacerSource } from './net/racerSource.js';
import { createRaceCar } from './entities/car.js';
import { createRivalGrid } from './entities/rivals.js';
import { RacingAIController } from './ai/racingAI.js';
import { RaceSessionController } from './game.js';
import { CUP_STAGES, PLAYER_LIVERIES } from './config/modes.js';
import { RoadStream } from './world/roadStream.js';
import { DynamicWeatherController } from './world/weather.js';
import { ErodedHeightfield } from './terrain/erosion.js';
import { GeometryClipmap } from './terrain/clipmap.js';
import { WorldRenderer } from './rendering/worldRenderer.js';
import { GameUI } from './ui.js';

const IS_DEBUG = (() => {
  try { return new URLSearchParams(window.location.search).has('debug'); }
  catch { return false; }
})();

class ApexHorizonGame {
  constructor() {
    this.canvas = document.getElementById('gl-canvas');
    this.gl = this.canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance' });
    this.save = storage.load();
    this.audio = new AutomotiveAudio();
    this.audio.setVolumes(this.save.settings.audio);

    this.ui = new GameUI({
      getSave: () => this.save,
      onStartRace: (opts) => this.startRace(opts),
      onOpenGarage: () => { this.prevCam = this.camMode; this.camMode = 'showroom'; },
      onCloseGarage: () => { this.camMode = this.prevCam || 'chase'; if (this.mode === 'title') this.ui.showTitle(); },
      onSelectLivery: (id) => this._applyLivery(id),
      onSelectWeather: (w) => { this.weatherPref = w; this._setWeather(w); },
      onSelectRealism: (m) => { this.save.settings.realismMode = m; storage.save(this.save); },
      onToggleMute: () => this._toggleMute(),
      onCycleCamera: () => this._cycleCamera(),
      onTogglePause: () => this._togglePause(),
      onRestart: () => this._restartWithBreak(),
      onReturnTitle: () => this._returnToTitleWithBreak(),
      onContinueAd: () => this._continueAd(),
      onRewardTune: () => this._rewardTuneAd(),
      onUpdateSetting: (path, val) => this._updateSetting(path, val),
      onResetProgress: () => { this.save = storage.reset(); this._applyAllSettings(); this.ui.syncSettings(); this.ui.showTitle(); },
      onTouch: (field, down) => { this.audio.unlock(); this.inputMgr.touch[field] = down; },
      onResetCar: () => this._resetCarToRoad(),
    });

    this.ui.setLoadingProgress(25, 'Eroding Peaks…');
    this.road = new RoadStream(2026);
    this.heightfield = new ErodedHeightfield({ size: 256, seed: 1337, droplets: 22000 });
    this.ui.setLoadingProgress(58, 'Solving City Grid…');
    this.clipmap = new GeometryClipmap({ levels: 5, gridCells: 48, baseStepM: 2.0 });
    this.weatherPref = 'rain'; // Dramatic wet reflective skyline showcase on boot!
    this.weatherCtrl = new DynamicWeatherController('rain', 42);
    this.ui.setLoadingProgress(82, 'Baking PBR, IBL & Mirrors…');
    this.world = this.gl ? new WorldRenderer(this.gl, this.heightfield, this.clipmap, this.road) : null;

    this.car = new CarPhysics();
    this.session = new RaceSessionController(this.save);
    this.camera = new ChaseCameraRig();
    this.camMode = 'chase';
    this.prevCam = 'chase';
    this.highBeams = true;
    this.isTouchMode = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
    this.racerSource = createRacerSource();

    this.rivals = [];
    this.heroCars = [];
    if (this.world) {
      const shared = this.world.sharedCarMeshes;
      this.playerMesh = createRaceCar(shared, {
        id: 'player', number: '01', name: 'YOU',
        primary: '#ff2b4a', secondary: '#f8fafc', accent: '#facc15',
      });
      this._applyLivery(this.save.selectedLivery);
      this.rivals = createRivalGrid(shared, this.road, 0);
      this.heroCars = [this.playerMesh, ...this.rivals.map((r) => r.mesh)];
    }
    this.ai = new RacingAIController(this.rivals);

    this.weatherCtrl.onWeatherChange = (w) => {
      this.ai.setWeather(w);
      this.racerSource.setWeather(w);
      if (this.mode === 'racing') this.ui.showToast(`WEATHER · ${w.toUpperCase()}`);
    };
    this.weatherCtrl.onThunder = () => this.audio.playThunder();

    this.inputMgr = new InputManager({ onAction: (a) => this._handleAction(a) });
    this.mode = 'title'; // title | racing | paused | finished
    this.activeRaceOpts = { mode: 'endless' };
    this.paused = false;
    this.time = 0;
    this.fps = 60;
    this.lastTime = performance.now();
    this.accum = 0;
    this.fixedDt = 1 / 60;
    this.lastShiftBang = false;
    this.debugEl = document.getElementById('debug-hud');

    const startQ = this.road.queryClosest(0, 0);
    this.car.reset([startQ.centerX, startQ.roadY, 0], 0);
    this.camera.snap(this.car.position, this.car.quaternion, 'chase');

    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('resize', () => this._resize());
    this._applyAllSettings();
    this._resize();
    this._initLifecycle();
    requestAnimationFrame((t) => this._loop(t));
  }

  async _initLifecycle() {
    poki.onAudioLock = (locked) => this.audio.setAdLocked(locked);
    poki.onInputLock = (locked) => this.inputMgr.setLocked(locked);
    await poki.init();
    poki.gameLoadingFinished();
    this.ui.finishLoading();
    if (IS_DEBUG && this.debugEl) this.debugEl.classList.remove('hidden');
  }

  _applyAllSettings() {
    const st = this.save.settings;
    this.inputMgr.autoAccelerate = st.autoAccelerate;
    this.inputMgr.sensitivity = st.steerSensitivity;
    this.audio.setVolumes(st.audio);
    this.ui.setMuteIcon(st.audio.muted);
    if (this.world) {
      const q = st.quality === 'auto' ? 'high' : st.quality;
      this.world.setQuality(q);
      if (this.world.postfx) this.world.postfx.grainEnabled = st.filmGrain && q !== 'low';
    }
  }

  _updateSetting(path, val) {
    if (path.startsWith('audio.')) {
      const key = path.split('.')[1];
      this.save.settings.audio[key] = val;
    } else {
      this.save.settings[path] = val;
    }
    storage.save(this.save);
    this._applyAllSettings();
  }

  _applyLivery(id) {
    const liv = PLAYER_LIVERIES.find((l) => l.id === id) || PLAYER_LIVERIES[0];
    this.save.selectedLivery = liv.id;
    storage.save(this.save);
    if (this.playerMesh) {
      const parse = (h) => {
        const c = h.replace('#', '');
        const n = parseInt(c, 16);
        return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
      };
      this.playerMesh.paint = parse(liv.primary);
      this.playerMesh.stripe = parse(liv.secondary);
      this.playerMesh.accent = parse(liv.accent);
    }
  }

  _setWeather(w) {
    this.weatherCtrl.setMode(w);
    this.ai.setWeather(this.weatherCtrl.active);
    this.racerSource.setWeather(this.weatherCtrl.active);
  }

  _toggleMute() {
    this.save.settings.audio.muted = !this.save.settings.audio.muted;
    storage.save(this.save);
    this.audio.setVolumes(this.save.settings.audio);
    this.ui.setMuteIcon(this.save.settings.audio.muted);
  }

  _cycleCamera() {
    const order = ['chase', 'bumper', 'hood', 'showroom'];
    this.camMode = order[(order.indexOf(this.camMode) + 1) % order.length];
    this.ui.showToast(`CAM · ${this.camMode.toUpperCase()}`);
  }

  _togglePause() {
    if (this.mode !== 'racing' && this.mode !== 'paused') return;
    this.paused = !this.paused;
    this.mode = this.paused ? 'paused' : 'racing';
    this.audio.setPaused(this.paused);
    this.ui.setPaused(this.paused);
    if (this.paused) poki.gameplayStop('pause');
    else poki.gameplayStart('resume');
  }

  _handleAction(action) {
    this.audio.unlock();
    if (action === 'camera') this._cycleCamera();
    else if (action === 'highbeam') this.highBeams = !this.highBeams;
    else if (action === 'reset' && this.mode === 'racing') this._resetCarToRoad();
    else if (action === 'realism') {
      const n = this.save.settings.realismMode === 'assisted' ? 'realistic' : 'assisted';
      this._updateSetting('realismMode', n);
      this.ui.showToast(`MODE · ${n.toUpperCase()}`);
    } else if (action === 'pause' && (this.mode === 'racing' || this.mode === 'paused')) {
      this._togglePause();
    } else if (action === 'blur' && this.mode === 'racing') {
      this._togglePause();
    } else if (action.startsWith('weather:')) {
      this._setWeather(action.split(':')[1]);
    }
  }

  _resetCarToRoad() {
    const q = this.road.queryClosest(this.car.position[0], this.car.position[2]);
    this.car.reset([q.centerX, q.centerY, q.centerZ], Math.atan2(-q.tangent[0], -q.tangent[2]));
    this.camera.snap(this.car.position, this.car.quaternion, this.camMode === 'showroom' ? 'chase' : this.camMode);
  }

  startRace(opts = { mode: 'endless' }) {
    this.audio.unlock();
    this.audio.playCountdown(true);
    this.activeRaceOpts = opts;
    this.mode = 'racing';
    this.paused = false;
    this.audio.setPaused(false);
    this.camMode = 'chase';

    const wMode = opts.mode === 'cup'
      ? CUP_STAGES[opts.cupStageIdx || 0].weather
      : (opts.mode === 'endless' ? 'dynamic' : (this.weatherPref || 'summer'));
    this._setWeather(wMode);

    this.road.reset(2026);
    if (this.world) this.world.lastRoadBuildBase = -1;
    const q = this.road.queryClosest(0, 0);
    this.car.reset([q.centerX, q.centerY, 0], 0);
    if (this.world) {
      this.rivals = createRivalGrid(this.world.sharedCarMeshes, this.road, 0);
      this.heroCars = [this.playerMesh, ...this.rivals.map((r) => r.mesh)];
      this.ai = new RacingAIController(this.rivals);
      this.ai.setWeather(this.weatherCtrl.active);
    }
    this.session.start(opts);
    this.camera.snap(this.car.position, this.car.quaternion, 'chase');
    this.ui.showHud(this.isTouchMode, this.save.settings.autoAccelerate);
    this.ui.showToast('GO! 9-CAR PACK');
    poki.gameplayStart(`race-${opts.mode}`);
  }

  async _restartWithBreak() {
    poki.gameplayStop('restart');
    await poki.commercialBreak('restart');
    this.startRace(this.activeRaceOpts);
  }

  async _returnToTitleWithBreak() {
    poki.gameplayStop('return-title');
    await poki.commercialBreak('menu');
    this.mode = 'title';
    this.paused = false;
    this.audio.setPaused(true);
    this._setWeather('rain');
    this.road.reset(2026);
    if (this.world) {
      this.world.lastRoadBuildBase = -1;
      this.rivals = createRivalGrid(this.world.sharedCarMeshes, this.road, 0);
      this.heroCars = [this.playerMesh, ...this.rivals.map((r) => r.mesh)];
    }
    this.car.reset([0, 0, 0], 0);
    this.ui.showTitle();
  }

  async _continueAd() {
    const ok = await poki.rewardedBreak('endless-continue');
    if (ok && this.session.grantContinueBonus()) {
      this.mode = 'racing';
      this.paused = false;
      this.audio.setPaused(false);
      this.ui.showHud(this.isTouchMode, this.save.settings.autoAccelerate);
      this.ui.showToast('CONTINUED · +28s!');
      poki.gameplayStart('continue-ad');
    } else {
      this.ui.showToast('Ad unavailable — try Race Again');
    }
  }

  async _rewardTuneAd() {
    const ok = await poki.rewardedBreak('nitro-tune');
    if (ok) {
      this.car.nitro = 100;
      this.ui.showToast('FULL NITROUS TUNE ACTIVE!');
    }
  }

  _resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(320, Math.round(window.innerWidth));
    const h = Math.max(240, Math.round(window.innerHeight));
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    if (this.gl) this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    if (this.world) this.world.resizeViewport(this.canvas.width, this.canvas.height);
  }

  _computeDraft() {
    let best = 0;
    const px = this.car.position[0], pz = this.car.position[2];
    for (const r of this.rivals) {
      const dz = pz - r.mesh.position[2];
      if (dz > 4 && dz < 26 && Math.abs(px - r.mesh.position[0]) < 2.2) {
        best = Math.max(best, clamp(1 - dz / 26, 0.2, 1));
      }
    }
    return best;
  }

  _computeRank() {
    let rank = 1;
    for (const r of this.rivals) if (r.mesh.position[2] < this.car.position[2]) rank++;
    return rank;
  }

  _loop(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.fps = this.fps * 0.92 + (1 / dt) * 0.08;
    this.time += dt;

    const wState = this.weatherCtrl.update(this.paused ? 0 : dt, this.mode === 'racing');

    if (this.mode === 'racing' && !this.paused && !poki.adActive) {
      const inp = this.inputMgr.sample(this.isTouchMode);
      this.accum += dt;
      while (this.accum >= this.fixedDt) {
        this.road.update(this.car.position[2]);
        const rq = this.road.queryClosest(this.car.position[0], this.car.position[2]);
        const tel = this.car.step(this.fixedDt, inp, {
          weather: wState.active,
          surfaceNormal: rq.normal,
          groundY: rq.roadY,
          offroad: rq.offroad,
          icePatch: rq.icePatch,
          puddleImpulse: rq.puddleImpulse,
          draftFactor: this._computeDraft(),
        }, { ...this.save.settings, manualGear: this.save.settings.transmission === 'manual' });

        // Bulletproof guardrail containment
        const postRq = this.road.queryClosest(this.car.position[0], this.car.position[2]);
        const bound = this.session.enforceTrackBounds(this.car, postRq);
        if (bound.hitBarrier) {
          this.audio.playBump(bound.forceReset ? 0.7 : 0.42);
          if (this.world) {
            for (let sp = 0; sp < 5; sp++) {
              this.world.vfx.emit(
                this.car.position[0] + postRq.right[0] * bound.side * 0.9,
                this.car.position[1] + 0.48,
                this.car.position[2] + postRq.right[2] * bound.side * 0.9,
                -postRq.right[0] * bound.side * (2.5 + Math.random() * 3.5),
                1.5 + Math.random() * 2.5, (Math.random() - 0.5) * 4,
                1.0, 0.74, 0.16, 0.95, 0.36, 0.24
              );
            }
          }
        }

        if (tel.shiftBang && !this.lastShiftBang) this.audio.playBackfire();
        this.lastShiftBang = tel.shiftBang;

        this.ai.update(this.fixedDt, this.road, this.car.position, this.car.forwardSpeed, this.world?.vfx, wState.rainWeight, wState.snowWeight);
        const rank = this._computeRank();
        const summary = this.session.update(this.fixedDt, this.car, rank, wState.active, (ev, info) => {
          if (ev === 'overtake') { this.audio.playOvertake(); this.ui.showToast(`OVERTAKE · P${info.rank}`); }
          if (ev === 'checkpoint') { this.audio.playCheckpoint(); this.ui.showToast(`CHECKPOINT · +${info.bonus}s`); }
          if (ev === 'finish' || ev === 'timeout') {
            this.mode = 'finished';
            this.audio.setPaused(true);
            this.audio.playFinish(info.rank <= 3);
            poki.gameplayStop(ev);
            this.ui.showFinish(info);
          }
        });

        this.audio.update(tel, wState.active);
        this.camera.update(this.car.position, this.car.quaternion, this.car.speedKmh, this.car.nitroActive, this.camMode === 'showroom' ? 'chase' : this.camMode, this.fixedDt);
        this.ui.updateHud(this.fixedDt, { car: this.car, summary, weather: wState.active, rivals: this.rivals, units: this.save.settings.units, hudStyle: this.save.settings.hudStyle });
        this.accum -= this.fixedDt;
      }
    }

    if (this.playerMesh && this.world) {
      this.playerMesh.position = this.car.position;
      this.playerMesh.quaternion = this.car.quaternion;
      this.playerMesh.steerAngle = this.car.steerAngle;
      this.playerMesh.wheelSpin = this.car.wheelSpinAngle;
      this.playerMesh.wheelCompression = this.car.wheelCompression;
      this.playerMesh.brakeGlow = this.car.brakeGlow;
      this.playerMesh.rearWingAngle = this.car.rearWingAngle;
      this.playerMesh.wipersPhase = this.car.wipersPhase;
      this.playerMesh.braking = this.car.isBraking;
      this.playerMesh.reversing = this.car.isReversing;
      this.playerMesh.headlights = this.highBeams;
      if (this.mode === 'racing' && !this.paused) {
        this.world.vfx.emitFromCar(this.playerMesh, this.car, wState.rainWeight, wState.snowWeight);
      }
    }

    if (this.world) {
      const rqCam = this.road.queryClosest(this.car.position[0], this.car.position[2]);
      const aspect = this.canvas.width / Math.max(1, this.canvas.height);
      let camPos = this.camera.position;
      let camTarget = this.camera.target;
      let fov = this.camera.fovDeg;

      if (this.camMode === 'showroom') {
        const ang = 0.55 + Math.sin(this.time * 0.35) * 0.35;
        camPos = [this.car.position[0] + Math.sin(ang) * 6.8 + 1.2, this.car.position[1] + 2.15, this.car.position[2] - Math.cos(ang) * 7.2];
        camTarget = [this.car.position[0] + 0.85, this.car.position[1] + 0.72, this.car.position[2] - 0.3];
        fov = 50;
      } else if (this.mode === 'title') {
        const ang = Math.sin(this.time * 0.22) * 0.34;
        camPos = [this.car.position[0] + Math.sin(ang) * 7.6, this.car.position[1] + 2.55, this.car.position[2] + 6.8];
        camTarget = [this.car.position[0], this.car.position[1] + 0.9, this.car.position[2] - 12.0];
        fov = 58;
      }

      const velFactor = Math.min(1, this.car.speedKmh / 140);
      const speedWarp = this.mode === 'racing'
        ? Math.min(1, (this.car.nitroActive ? 0.55 * velFactor : 0) + (this.car.draftFactor * 0.55) + Math.max(0, (this.car.speedKmh - 235) / 100))
        : 0;

      this.world.render({
        cameraPos: camPos, cameraTarget: camTarget, fovDeg: fov, aspect,
        rainWeight: wState.rainWeight, snowWeight: wState.snowWeight, lightning: wState.lightning,
        time: this.time, planeY: rqCam.roadY, cars: this.heroCars, dt: this.paused ? 0 : dt, speedWarp,
      });
    }

    if (IS_DEBUG && this.debugEl) {
      const logLine = poki.events[0] ? `${poki.events[0].name} ${poki.events[0].detail}` : 'ready';
      this.debugEl.textContent =
        `APEX HORIZON 3D · DEBUG | FPS: ${this.fps.toFixed(0)} | Mode: ${this.mode.toUpperCase()}\n` +
        `POS: ${this._computeRank()}/9 | Dist: ${(this.session.distanceM / 1000).toFixed(2)}km | Weather: ${wState.active.toUpperCase()}\n` +
        `Speed: ${this.car.speedKmh.toFixed(1)}km/h | G${this.car.gear} ${Math.round(this.car.rpm)}rpm | |q|=${quatLength(this.car.quaternion).toFixed(5)}\n` +
        `Poki GP:${poki.gameplayActive ? 'ON' : 'OFF'} AD:${poki.adActive ? 'ON' : 'OFF'} · ${logLine}`;
    }

    requestAnimationFrame((t) => this._loop(t));
  }
}

window.addEventListener('DOMContentLoaded', () => new ApexHorizonGame());

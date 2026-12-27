// Stage 6 — Real-Game Racing UI, Modals, Driver's Manual, Settings & HUD Controller
// Zero external links, zero mailto:, keyboard friendly, responsive mobile safe areas.

import { CUP_STAGES, PLAYER_LIVERIES, isCupStageUnlocked } from './config/modes.js';
import { RIVAL_CONFIGS } from './config/rivals.js';
import { storage } from './core/storage.js';

const $ = (id) => document.getElementById(id);

export class GameUI {
  constructor(callbacks) {
    this.cb = callbacks;
    this.resetArmed = false;
    this.toastTimer = 0;
    this.hintTimer = 7.0;
    this._bindAll();
    this._renderManual('controls');
  }

  _hideAllModals() {
    for (const id of ['modes-modal', 'garage-modal', 'pause-modal', 'finish-modal', 'manual-modal', 'settings-modal', 'privacy-modal', 'credits-modal']) {
      $(id)?.classList.add('hidden');
    }
  }

  _bindAll() {
    document.querySelectorAll('[data-close]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.close;
        $(target)?.classList.add('hidden');
        if (target === 'garage-modal') this.cb.onCloseGarage();
      });
    });

    $('btn-play').addEventListener('click', () => { this._hideAllModals(); this.cb.onStartRace({ mode: 'endless' }); });
    $('btn-modes').addEventListener('click', () => { this.renderModes(); this._hideAllModals(); $('modes-modal').classList.remove('hidden'); });
    $('btn-garage').addEventListener('click', () => { this.renderGarage(); this._hideAllModals(); $('title-screen').classList.add('hidden'); $('garage-modal').classList.remove('hidden'); this.cb.onOpenGarage(); });
    $('btn-manual').addEventListener('click', () => { this._hideAllModals(); $('manual-modal').classList.remove('hidden'); });
    $('btn-settings').addEventListener('click', () => { this.syncSettings(); this._hideAllModals(); $('settings-modal').classList.remove('hidden'); });
    $('btn-privacy').addEventListener('click', () => { this._hideAllModals(); $('privacy-modal').classList.remove('hidden'); });
    $('btn-credits').addEventListener('click', () => { this._hideAllModals(); $('credits-modal').classList.remove('hidden'); });

    $('pick-endless').addEventListener('click', () => { this._hideAllModals(); this.cb.onStartRace({ mode: 'endless' }); });
    $('pick-quick').addEventListener('click', () => { this._hideAllModals(); this.cb.onStartRace({ mode: 'quick' }); });

    $('btn-garage-race').addEventListener('click', () => { this._hideAllModals(); this.cb.onCloseGarage(); this.cb.onStartRace({ mode: 'quick' }); });
    $('btn-ad-tune').addEventListener('click', () => this.cb.onRewardTune());

    document.querySelectorAll('[data-gw]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-gw]').forEach((b) => b.classList.toggle('active', b === btn));
        this.cb.onSelectWeather(btn.dataset.gw);
      });
    });
    document.querySelectorAll('[data-gr]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-gr]').forEach((b) => b.classList.toggle('active', b === btn));
        this.cb.onSelectRealism(btn.dataset.gr);
      });
    });

    // Pause / Finish / HUD buttons
    $('title-mute-btn').addEventListener('click', () => this.cb.onToggleMute());
    $('hud-mute-btn').addEventListener('click', () => this.cb.onToggleMute());
    $('hud-cam-btn').addEventListener('click', () => this.cb.onCycleCamera());
    $('hud-pause-btn').addEventListener('click', () => this.cb.onTogglePause());
    $('btn-resume').addEventListener('click', () => this.cb.onTogglePause());
    $('btn-restart').addEventListener('click', () => { this._hideAllModals(); this.cb.onRestart(); });
    $('btn-pause-settings').addEventListener('click', () => { this.syncSettings(); $('settings-modal').classList.remove('hidden'); });
    $('btn-pause-menu').addEventListener('click', () => { this._hideAllModals(); this.cb.onReturnTitle(); });

    $('btn-fin-continue').addEventListener('click', () => this.cb.onContinueAd());
    $('btn-fin-again').addEventListener('click', () => { this._hideAllModals(); this.cb.onRestart(); });
    $('btn-fin-garage').addEventListener('click', () => { this._hideAllModals(); this.renderGarage(); $('garage-modal').classList.remove('hidden'); this.cb.onOpenGarage(); });
    $('btn-fin-menu').addEventListener('click', () => { this._hideAllModals(); this.cb.onReturnTitle(); });

    // Driver's manual tabs
    document.querySelectorAll('[data-mt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-mt]').forEach((b) => b.classList.toggle('active', b === btn));
        this._renderManual(btn.dataset.mt);
      });
    });

    // Settings inputs
    const bindSetting = (id, path, type = 'value') => {
      const el = $(id);
      if (!el) return;
      el.addEventListener('change', () => {
        const val = type === 'checked' ? el.checked : type === 'float' ? parseFloat(el.value) : el.value;
        this.cb.onUpdateSetting(path, val);
      });
    };
    bindSetting('set-realism', 'realismMode');
    bindSetting('set-units', 'units');
    bindSetting('set-trans', 'transmission');
    bindSetting('set-quality', 'quality');
    bindSetting('set-hud', 'hudStyle');
    bindSetting('set-shake', 'screenShake');
    bindSetting('set-abs', 'abs', 'checked');
    bindSetting('set-tcs', 'tcs', 'checked');
    bindSetting('set-stab', 'stability', 'checked');
    bindSetting('set-autogas', 'autoAccelerate', 'checked');
    bindSetting('set-grain', 'filmGrain', 'checked');
    bindSetting('set-hc', 'highContrast', 'checked');
    bindSetting('set-vol-master', 'audio.master', 'float');
    bindSetting('set-vol-engine', 'audio.engine', 'float');
    bindSetting('set-vol-sfx', 'audio.sfx', 'float');
    bindSetting('set-vol-weather', 'audio.weather', 'float');
    bindSetting('set-sens', 'steerSensitivity', 'float');

    // 2-step Reset Progress confirmation
    $('btn-reset-progress').addEventListener('click', () => {
      if (!this.resetArmed) {
        this.resetArmed = true;
        $('btn-reset-progress').textContent = 'Confirm Reset?';
        setTimeout(() => { this.resetArmed = false; $('btn-reset-progress').textContent = 'Reset Progress'; }, 3500);
      } else {
        this.resetArmed = false;
        $('btn-reset-progress').textContent = 'Reset Progress';
        this.cb.onResetProgress();
      }
    });

    // Touch controls
    const bindTouch = (id, field) => {
      const btn = $(id);
      if (!btn) return;
      const down = (e) => { e.preventDefault(); this.cb.onTouch(field, true); };
      const up = (e) => { e.preventDefault(); this.cb.onTouch(field, false); };
      btn.addEventListener('pointerdown', down);
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('pointerleave', up);
    };
    bindTouch('tc-left', 'left');
    bindTouch('tc-right', 'right');
    bindTouch('tc-brake', 'brake');
    bindTouch('tc-nitro', 'nitro');
    bindTouch('tc-gas', 'gas');
    $('tc-reset')?.addEventListener('click', () => this.cb.onResetCar());
  }

  finishLoading() {
    $('loading-bar').style.width = '100%';
    $('loading-status').textContent = 'Ready!';
    setTimeout(() => {
      $('loading-screen').classList.add('hidden');
      this.showTitle();
    }, 180);
  }

  setLoadingProgress(pct, msg) {
    $('loading-bar').style.width = `${pct}%`;
    $('loading-status').textContent = msg;
  }

  showTitle() {
    const save = this.cb.getSave();
    $('title-best').textContent = (save.bestDistanceKm || 0).toFixed(2);
    $('title-podiums').textContent = save.podiums || 0;
    this._hideAllModals();
    $('race-hud').classList.add('hidden');
    $('title-screen').classList.remove('hidden');
  }

  showHud(isTouchMode, autoGas) {
    $('title-screen').classList.add('hidden');
    this._hideAllModals();
    $('race-hud').classList.remove('hidden');
    $('touch-controls').classList.toggle('hidden', !isTouchMode);
    $('tc-gas').classList.toggle('hidden', autoGas);
    this.hintTimer = 6.0;
    $('hud-hints').style.opacity = '1';
  }

  setPaused(paused) {
    $('pause-modal').classList.toggle('hidden', !paused);
  }

  setMuteIcon(muted) {
    const txt = muted ? '🔇' : '🔊';
    $('title-mute-btn').textContent = txt;
    $('hud-mute-btn').textContent = txt;
  }

  showToast(text) {
    const el = $('hud-toast');
    el.textContent = text;
    el.classList.remove('hidden');
    this.toastTimer = 1.9;
  }

  renderModes() {
    const save = this.cb.getSave();
    const list = $('cup-list');
    list.innerHTML = '';
    CUP_STAGES.forEach((st) => {
      const unlocked = isCupStageUnlocked(save, st.id);
      const trophy = save.cupTrophies[st.id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `cup-tile${unlocked ? '' : ' locked'}`;
      btn.disabled = !unlocked;
      btn.innerHTML = `<strong>${st.id + 1}. ${st.name} ${trophy ? `· P${trophy}` : ''}</strong><small>${st.weather.toUpperCase()} · ${(st.distanceM / 1000).toFixed(1)} km · ${unlocked ? st.desc : 'Finish previous Top 3'}</small>`;
      btn.addEventListener('click', () => {
        this._hideAllModals();
        this.cb.onStartRace({ mode: 'cup', cupStageIdx: st.id });
      });
      list.appendChild(btn);
    });
  }

  renderGarage() {
    const save = this.cb.getSave();
    const list = $('livery-list');
    list.innerHTML = '';
    PLAYER_LIVERIES.forEach((liv) => {
      const unlocked = save.unlockedLiveries.includes(liv.id);
      const active = save.selectedLivery === liv.id;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `liv-btn${active ? ' active' : ''}${unlocked ? '' : ' locked'}`;
      btn.disabled = !unlocked;
      btn.innerHTML = `<div class="liv-bar" style="background:linear-gradient(120deg,${liv.primary} 55%,${liv.secondary} 55%,${liv.secondary} 70%,${liv.accent} 70%)"></div>${liv.name}${unlocked ? '' : ` · ${liv.unlockHint}`}`;
      btn.addEventListener('click', () => {
        this.cb.onSelectLivery(liv.id);
        this.renderGarage();
      });
      list.appendChild(btn);
    });
  }

  syncSettings() {
    const st = this.cb.getSave().settings;
    $('set-realism').value = st.realismMode;
    $('set-units').value = st.units;
    $('set-trans').value = st.transmission;
    $('set-quality').value = st.quality;
    $('set-hud').value = st.hudStyle;
    $('set-shake').value = st.screenShake;
    $('set-abs').checked = st.abs;
    $('set-tcs').checked = st.tcs;
    $('set-stab').checked = st.stability;
    $('set-autogas').checked = st.autoAccelerate;
    $('set-grain').checked = st.filmGrain;
    $('set-hc').checked = st.highContrast;
    $('set-vol-master').value = st.audio.master;
    $('set-vol-engine').value = st.audio.engine;
    $('set-vol-sfx').value = st.audio.sfx;
    $('set-vol-weather').value = st.audio.weather;
    $('set-sens').value = st.steerSensitivity;
  }

  showFinish(summary) {
    $('race-hud').classList.add('hidden');
    this._hideAllModals();
    $('fin-badge').textContent = summary.outcome === 'timeout' ? 'TIME UP' : summary.rank <= 3 ? 'PODIUM FINISH' : 'RACE COMPLETE';
    $('fin-title').textContent = `FINISHED P${summary.rank}`;
    $('fin-dist').textContent = `${summary.distanceKm.toFixed(2)} km`;
    $('fin-top').textContent = `${summary.topSpeedKmh} km/h`;
    $('fin-avg').textContent = `${summary.avgSpeedKmh} km/h`;
    $('fin-overtakes').textContent = `${summary.overtakes}`;
    $('fin-drift').textContent = `${summary.driftMeters} m`;
    $('fin-draft').textContent = `${summary.draftSeconds} s`;

    const unlockEl = $('fin-unlock');
    const unlocks = [];
    if (summary.newlyUnlocked?.stage) unlocks.push(`Unlocked Stage: ${summary.newlyUnlocked.stage.name}`);
    if (summary.newlyUnlocked?.liveries?.length) unlocks.push(`Unlocked Livery: ${summary.newlyUnlocked.liveries.join(', ')}`);
    if (unlocks.length) {
      unlockEl.textContent = unlocks.join(' · ');
      unlockEl.classList.remove('hidden');
    } else {
      unlockEl.classList.add('hidden');
    }
    $('btn-fin-continue').classList.toggle('hidden', !summary.canContinue);
    $('finish-modal').classList.remove('hidden');
  }

  _renderManual(tab) {
    const el = $('manual-content');
    if (tab === 'controls') {
      el.innerHTML = `<h4>Desktop</h4><p>W/↑ Accelerate · S/↓ Brake/Reverse · A/D or ←/→ Steer · Space Handbrake/Drift · Shift Nitrous · Q/E Manual Gears · C Camera (Chase/Showroom/Bumper/Hood) · H High-Beams · R Reset · P/Esc Pause · M Mute.</p><h4>Mobile &amp; Tablet</h4><p>Thumb steering paddles + DRIFT &amp; N2O buttons with Auto-Accelerate enabled by default (toggleable in Settings).</p>`;
    } else if (tab === 'driving') {
      el.innerHTML = `<h4>Traction Circle &amp; Weight Transfer</h4><p>Braking hard while turning shifts weight onto the front tires (nose dive) and limits combined lateral grip. Accelerate smoothly out of apexes for rear squat grip.</p><h4>Drafting &amp; Drifting</h4><p>Tuck closely behind any of the 8 rivals to build Slipstream and cut aerodynamic drag. Tap Space + steer to drift and refill Nitrous.</p>`;
    } else if (tab === 'weather') {
      el.innerHTML = `<h4>Summer (DRY)</h4><p>Peak tire grip (μ=1.18), crisp turn-in, warm golden-hour skies &amp; dry tire smoke.</p><h4>Rain (WET)</h4><p>Reduced grip (μ=0.86), mirror puddles causing hydroplane tugs, wipers &amp; heavy spray roostertails.</p><h4>Snow (ICE)</h4><p>Low grip (μ=0.60), long smooth drifts, icy patches &amp; billowing white powder plumes.</p>`;
    } else {
      el.innerHTML = RIVAL_CONFIGS.map((r) => `<div class="rival-bio" style="border-left-color:${r.primary}"><strong>#${r.number} ${r.name}</strong> — <em>${r.title}</em><br/>${r.bio}</div>`).join('');
    }
  }

  updateHud(dt, data) {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) $('hud-toast').classList.add('hidden');
    }
    if (this.hintTimer > 0) {
      this.hintTimer -= dt;
      if (this.hintTimer <= 0) $('hud-hints').style.opacity = '0';
    }

    const { car, summary, weather, rivals, units, hudStyle } = data;
    const isMinimal = hudStyle === 'minimal';
    $('hud-minimap').classList.toggle('hidden', isMinimal);

    const speedVal = units === 'mph' ? Math.round(car.speedKmh * 0.621371) : Math.round(car.speedKmh);
    $('hud-speed').textContent = speedVal;
    $('hud-unit').textContent = units === 'mph' ? 'MPH' : 'KM/H';
    $('hud-gear').textContent = car.gear === -1 ? 'R' : car.gear;
    $('hud-rpm-fill').style.width = `${Math.min(100, Math.round(((car.rpm - 1000) / 7400) * 100))}%`;
    $('hud-shift-light').classList.toggle('on', car.rpm >= 7400);
    $('hud-nitro-fill').style.width = `${Math.round(car.nitro)}%`;

    $('hud-pos').textContent = summary.rank;
    $('hud-dist-pill').textContent = summary.targetDistanceM > 0
      ? `${summary.distanceKm.toFixed(2)} / ${(summary.targetDistanceM / 1000).toFixed(1)} km`
      : `${summary.distanceKm.toFixed(2)} km`;
    $('hud-timer').textContent = summary.timeLeft.toFixed(1);
    $('hud-timer-box').classList.toggle('low', summary.timeLeft < 7.5);
    $('hud-draft-badge').classList.toggle('hidden', car.draftFactor < 0.15);

    const badge = $('hud-surface-badge');
    badge.className = `surface-badge ${weather === 'rain' ? 'wet' : weather === 'snow' ? 'ice' : 'dry'}`;
    badge.textContent = weather === 'rain' ? 'RAIN · WET' : weather === 'snow' ? 'SNOW · ICE' : 'SUMMER · DRY';

    // Rival time gap estimate to closest car ahead/behind
    let minGapM = 999;
    let ahead = true;
    for (const r of rivals) {
      const d = car.position[2] - r.mesh.position[2];
      if (Math.abs(d) < Math.abs(minGapM)) { minGapM = d; ahead = d >= 0; }
    }
    const sec = Math.min(9.99, Math.abs(minGapM) / Math.max(12, Math.abs(car.forwardSpeed))).toFixed(2);
    $('hud-gap').textContent = minGapM === 999 ? 'LEADER' : `${ahead ? '+' : '-'}${sec}s`;

    // Mini-map 9-car pack dots
    const mm = $('minimap-dots');
    if (mm && !isMinimal) {
      const pz = car.position[2];
      const dots = [{ z: pz, color: '#ffffff', player: true }, ...rivals.map((r) => ({ z: r.mesh.position[2], color: r.cfg.primary, player: false }))];
      mm.innerHTML = dots.map((d) => {
        const pct = Math.max(6, Math.min(94, 50 + ((pz - d.z) / 140) * 44));
        return `<span class="mm-dot${d.player ? ' player' : ''}" style="left:${pct.toFixed(1)}%;background:${d.color}"></span>`;
      }).join('');
    }
  }
}

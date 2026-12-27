// Poki SDK v2 Wrapper — Strict lifecycle guards, audio/input lock on ads,
// ad-blocker safe mock fallback, and live ?debug=1 event logger.
//
// Portal Deployment Note:
// Uncomment this tag in index.html right before uploading to developers.poki.com:
//   <script src="https://game-cdn.poki.com/scripts/v2/poki-sdk.js"></script>

export class PokiWrapper {
  constructor(options = {}) {
    this.sdk = null;
    this.sdkSource = options.sdk !== undefined ? options.sdk : null;
    this.initialized = false;
    this.loadingFinishedSent = false;
    this.gameplayActive = false;
    this.adActive = false;
    this.inputLocked = false;
    this.audioLocked = false;
    this.mockAdDurationMs = options.mockAdDurationMs !== undefined ? options.mockAdDurationMs : 250;
    this.mockRewardSuccess = options.mockRewardSuccess !== undefined ? options.mockRewardSuccess : true;
    this.events = [];
    this.onAudioLock = options.onAudioLock || (() => {});
    this.onInputLock = options.onInputLock || (() => {});
  }

  _record(name, detail = '') {
    const entry = {
      t: new Date().toISOString().slice(11, 19),
      name,
      detail,
    };
    this.events.unshift(entry);
    if (this.events.length > 24) this.events.pop();
    return entry;
  }

  async init() {
    if (this.initialized) return { mode: this.sdk ? 'live' : 'mock' };
    this.initialized = true;

    const candidate = this.sdkSource !== null
      ? this.sdkSource
      : (typeof window !== 'undefined' && window.PokiSDK ? window.PokiSDK : null);

    if (candidate && typeof candidate.init === 'function') {
      try {
        await candidate.init();
        this.sdk = candidate;
        this._record('init', 'live');
        return { mode: 'live' };
      } catch {
        // Ad-blocker or rejected promise: degrade silently and stay 100% playable.
        this.sdk = null;
        this._record('init', 'blocked-fallback');
        return { mode: 'mock' };
      }
    }

    this.sdk = null;
    this._record('init', 'local-mock');
    return { mode: 'mock' };
  }

  gameLoadingFinished() {
    if (this.loadingFinishedSent) return false;
    this.loadingFinishedSent = true;
    try {
      if (this.sdk && typeof this.sdk.gameLoadingFinished === 'function') {
        this.sdk.gameLoadingFinished();
      }
    } catch {
      // Never break boot
    }
    this._record('gameLoadingFinished');
    return true;
  }

  gameplayStart(reason = '') {
    if (this.gameplayActive || this.adActive) {
      this._record('gameplayStart:SKIP', this.adActive ? 'ad-active' : 'duplicate-guard');
      return false;
    }
    this.gameplayActive = true;
    try {
      if (this.sdk && typeof this.sdk.gameplayStart === 'function') {
        this.sdk.gameplayStart();
      }
    } catch {
      // ignore
    }
    this._record('gameplayStart', reason);
    return true;
  }

  gameplayStop(reason = '') {
    if (!this.gameplayActive) {
      this._record('gameplayStop:SKIP', 'duplicate-guard');
      return false;
    }
    this.gameplayActive = false;
    try {
      if (this.sdk && typeof this.sdk.gameplayStop === 'function') {
        this.sdk.gameplayStop();
      }
    } catch {
      // ignore
    }
    this._record('gameplayStop', reason);
    return true;
  }

  _setLocks(locked) {
    this.audioLocked = locked;
    this.inputLocked = locked;
    this.onAudioLock(locked);
    this.onInputLock(locked);
  }

  async commercialBreak(reason = 'transition') {
    if (this.adActive) return false;
    const wasPlaying = this.gameplayActive;
    if (wasPlaying) this.gameplayStop(`ad:${reason}`);
    this.adActive = true;
    this._setLocks(true);
    this._record('commercialBreak:start', reason);

    try {
      if (this.sdk && typeof this.sdk.commercialBreak === 'function') {
        await this.sdk.commercialBreak(() => this._setLocks(true));
      } else if (this.mockAdDurationMs > 0) {
        await new Promise((r) => setTimeout(r, this.mockAdDurationMs));
      }
      return true;
    } catch {
      return false;
    } finally {
      this.adActive = false;
      this._setLocks(false);
      this._record('commercialBreak:end', reason);
    }
  }

  async rewardedBreak(reason = 'reward') {
    if (this.adActive) return false;
    const wasPlaying = this.gameplayActive;
    if (wasPlaying) this.gameplayStop(`rewarded:${reason}`);
    this.adActive = true;
    this._setLocks(true);
    this._record('rewardedBreak:start', reason);

    let earned = false;
    try {
      if (this.sdk && typeof this.sdk.rewardedBreak === 'function') {
        earned = Boolean(await this.sdk.rewardedBreak(() => this._setLocks(true)));
      } else {
        if (this.mockAdDurationMs > 0) {
          await new Promise((r) => setTimeout(r, this.mockAdDurationMs));
        }
        earned = Boolean(this.mockRewardSuccess);
      }
    } catch {
      earned = false;
    } finally {
      this.adActive = false;
      this._setLocks(false);
      this._record('rewardedBreak:end', `${reason}=${earned}`);
    }
    return earned;
  }
}

export const poki = new PokiWrapper();

// Versioned, Incognito-safe storage wrapper (saveVersion: 1).
// Every localStorage read/write is wrapped in try/catch with seamless in-memory fallback.

export const SAVE_VERSION = 1;
const STORAGE_KEY = 'apex_horizon_3d_save_v1';

export function createDefaultSave() {
  return {
    saveVersion: SAVE_VERSION,
    bestDistanceKm: 0,
    bestLapMs: null,
    bestSpeedKmh: 0,
    podiums: 0,
    wins: 0,
    totalRaces: 0,
    weatherRecords: {
      summer: 0,
      rain: 0,
      snow: 0,
    },
    unlockedLiveries: ['apex-crimson', 'glacier-blue'],
    selectedLivery: 'apex-crimson',
    unlockedCupStages: [0],
    cupTrophies: {},
    settings: {
      realismMode: 'assisted',   // 'assisted' | 'realistic'
      units: 'kmh',              // 'kmh' | 'mph'
      transmission: 'auto',      // 'auto' | 'manual'
      abs: true,
      tcs: true,
      stability: true,
      autoAccelerate: true,
      quality: 'auto',           // 'auto' | 'high' | 'balanced' | 'low'
      filmGrain: true,
      hudStyle: 'full',          // 'full' | 'minimal'
      screenShake: 'full',       // 'full' | 'reduced' | 'off'
      highContrast: false,
      steerSensitivity: 1.0,
      audio: {
        master: 0.8,
        engine: 0.75,
        sfx: 0.8,
        weather: 0.65,
        music: 0.45,
        muted: false,
      },
    },
  };
}

function deepMergeSave(raw) {
  const def = createDefaultSave();
  if (!raw || typeof raw !== 'object') return def;
  return {
    ...def,
    ...raw,
    saveVersion: SAVE_VERSION,
    weatherRecords: { ...def.weatherRecords, ...(raw.weatherRecords || {}) },
    unlockedLiveries: Array.isArray(raw.unlockedLiveries) && raw.unlockedLiveries.length
      ? Array.from(new Set(['apex-crimson', ...raw.unlockedLiveries]))
      : def.unlockedLiveries,
    unlockedCupStages: Array.isArray(raw.unlockedCupStages) && raw.unlockedCupStages.length
      ? Array.from(new Set([0, ...raw.unlockedCupStages]))
      : def.unlockedCupStages,
    cupTrophies: { ...(raw.cupTrophies || {}) },
    settings: {
      ...def.settings,
      ...(raw.settings || {}),
      audio: { ...def.settings.audio, ...((raw.settings && raw.settings.audio) || {}) },
    },
  };
}

export class SafeStorage {
  constructor(backingStore = null) {
    this._backing = backingStore; // injectable for automated Incognito unit tests
    this._memory = createDefaultSave();
    this.usingMemoryFallback = false;
  }

  _getStore() {
    if (this._backing !== null) return this._backing;
    try {
      return typeof window !== 'undefined' ? window.localStorage : null;
    } catch {
      return null;
    }
  }

  load() {
    const store = this._getStore();
    if (!store) {
      this.usingMemoryFallback = true;
      return deepMergeSave(this._memory);
    }
    try {
      const text = store.getItem(STORAGE_KEY);
      if (!text) {
        this.usingMemoryFallback = false;
        return deepMergeSave(this._memory);
      }
      const parsed = JSON.parse(text);
      const merged = deepMergeSave(parsed);
      this._memory = merged;
      this.usingMemoryFallback = false;
      return deepMergeSave(merged);
    } catch {
      this.usingMemoryFallback = true;
      return deepMergeSave(this._memory);
    }
  }

  save(data) {
    const clean = deepMergeSave(data);
    this._memory = clean;
    const store = this._getStore();
    if (!store) {
      this.usingMemoryFallback = true;
      return false;
    }
    try {
      store.setItem(STORAGE_KEY, JSON.stringify(clean));
      this.usingMemoryFallback = false;
      return true;
    } catch {
      this.usingMemoryFallback = true;
      return false;
    }
  }

  reset() {
    this._memory = createDefaultSave();
    const store = this._getStore();
    if (store) {
      try {
        store.removeItem(STORAGE_KEY);
      } catch {
        this.usingMemoryFallback = true;
      }
    }
    return deepMergeSave(this._memory);
  }
}

export const storage = new SafeStorage();

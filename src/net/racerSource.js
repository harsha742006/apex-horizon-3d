// Unified 9-Car Opponent Control Interface (Player + 8 Rivals)
//
// Poki-Compliant Default:
//   LocalBotRacerSource runs 8 realistic, zero-latency AI competitors entirely locally
//   with zero external network requests.
//
// Optional Multiplayer Adapter (Documentation Stub ONLY — zero live network calls):
//   To wire a real server outside Poki's sandbox, implement the same interface:
//     { getRacers(), update(dt, context), setWeather(weather) }
//   emitting normalized telemetry packets matching createRacerPacket().

export const RIVAL_ROSTER_SEED = [
  { id: 'rival-2', number: '02', name: 'Viper',     primary: '#e11d48', secondary: '#0f172a', accent: '#fde047', style: 'late-braker' },
  { id: 'rival-3', number: '03', name: 'Frostbite', primary: '#38bdf8', secondary: '#f8fafc', accent: '#0284c7', style: 'snow-drifter' },
  { id: 'rival-4', number: '04', name: 'Solstice',  primary: '#f59e0b', secondary: '#1e1b4b', accent: '#fff7ed', style: 'drafter' },
  { id: 'rival-5', number: '05', name: 'Monsoon',   primary: '#06b6d4', secondary: '#0f172a', accent: '#67e8f9', style: 'wet-master' },
  { id: 'rival-6', number: '06', name: 'Ironclad',  primary: '#64748b', secondary: '#18181b', accent: '#ef4444', style: 'blocker' },
  { id: 'rival-7', number: '07', name: 'Kestrel',   primary: '#22c55e', secondary: '#052e16', accent: '#fef08a', style: 'corner-carver' },
  { id: 'rival-8', number: '08', name: 'Apex',      primary: '#a855f7', secondary: '#f8fafc', accent: '#00f5d4', style: 'all-rounder' },
  { id: 'rival-9', number: '09', name: 'Nova',      primary: '#fb923c', secondary: '#0f172a', accent: '#ffffff', style: 'sprinter' },
];

export function createRacerPacket(meta, telemetry = {}) {
  return {
    id: meta.id,
    number: meta.number,
    name: meta.name,
    isBot: meta.isBot !== false,
    style: meta.style || 'balanced',
    primary: meta.primary,
    secondary: meta.secondary,
    accent: meta.accent,
    position: telemetry.position || [0, 0, 0],
    quaternion: telemetry.quaternion || [0, 0, 0, 1],
    wheelAngles: telemetry.wheelSpinAngle || [0, 0, 0, 0],
    steer: telemetry.steerAngle || 0,
    throttle: telemetry.throttle || 0,
    brake: telemetry.brake || 0,
    nitro: telemetry.nitroActive || false,
    lights: telemetry.lights || { headlights: true, brake: false, reverse: false, hazard: false },
    weatherGrip: telemetry.activeGrip || 1.0,
    speedKmh: telemetry.speedKmh || 0,
  };
}

export class LocalBotRacerSource {
  constructor(roster = RIVAL_ROSTER_SEED) {
    this.roster = roster.slice(0, 8);
    this.racers = this.roster.map((meta, idx) =>
      createRacerPacket(meta, {
        position: [(idx % 2 === 0 ? -1 : 1) * 2.4, 0, -(idx + 1) * 7.5],
      })
    );
  }

  getRacers() {
    return this.racers;
  }

  update(_dt, _context = {}) {
    // Full spline-pursuit AI, overtaking, weather adaptation, and drafting arrive in Stage 5B.
    return this.racers;
  }

  setWeather(_weather) {
    // Consumed by Stage 5B AI braking/grip adaptation.
  }
}

export function createRacerSource() {
  return new LocalBotRacerSource();
}

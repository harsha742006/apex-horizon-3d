// Stage 5A — Hero Rival Car Factory Wrapper (8 Competitors)
// Instantiates ALL 8 rivals from Stage 4A's exact createRaceCar() shared geometry pool.
// Never downgrades rival meshes — identical sculpted body, PBR wear, IBL, wheels, rotors, wipers & lights!

import { createRaceCar } from './car.js';
import { RIVAL_CONFIGS, getRivalWeatherSkill } from '../config/rivals.js';
import { createRacerPacket } from '../net/racerSource.js';

export function createRivalGrid(sharedMeshes, road, startZ = 0) {
  return RIVAL_CONFIGS.map((cfg, idx) => {
    const col = idx % 2 === 0 ? -3.0 : 3.0;
    const row = Math.floor(idx / 2) + 1;
    const rz = startZ - row * 9.0 - (idx % 2) * 3.5;
    const rq = road ? road.queryClosest(col, rz) : { roadY: 0, normal: [0, 1, 0], right: [1, 0, 0], centerX: 0 };

    // Shared hero mesh instance — zero duplicated vertex buffers!
    const mesh = createRaceCar(sharedMeshes, {
      id: cfg.id,
      number: cfg.number,
      name: cfg.name,
      primary: cfg.primary,
      secondary: cfg.secondary,
      accent: cfg.accent,
      position: [rq.centerX + col, rq.roadY, rz],
      quaternion: [0, 0, 0, 1],
    });
    mesh.rearWingAngle = cfg.baseWingPitch;
    mesh.wingScaleX = cfg.wingScaleX || 1.0;
    mesh.headlights = true;
    mesh.aeroKit = cfg.aeroKit;
    mesh.exhaustColor = cfg.exhaustColor;

    return {
      cfg,
      mesh,
      s: rq.s || Math.abs(rz),
      lateral: col,
      targetLateral: col,
      speedMs: 0,
      throttle: 0,
      brake: 0,
      steer: 0,
      nitro: 85,
      nitroActive: false,
      laneTimer: 1.5 + idx * 0.45,
      mistakeTimer: 0,
      weatherSkill: getRivalWeatherSkill(cfg, 'summer'),
      packet: createRacerPacket(cfg, { position: [...mesh.position] }),
    };
  });
}

export function syncRivalPacket(rival) {
  const m = rival.mesh;
  rival.packet.position = [...m.position];
  rival.packet.quaternion = [...m.quaternion];
  rival.packet.wheelAngles = [...m.wheelSpin];
  rival.packet.steer = m.steerAngle;
  rival.packet.throttle = rival.throttle;
  rival.packet.brake = rival.brake;
  rival.packet.nitro = rival.nitroActive;
  rival.packet.lights = {
    headlights: m.headlights,
    brake: m.braking,
    reverse: m.reversing,
    hazard: m.hazardOn,
  };
  rival.packet.speedKmh = Math.abs(rival.speedMs) * 3.6;
  return rival.packet;
}

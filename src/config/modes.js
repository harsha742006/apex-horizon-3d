// Stage 5C — Game Modes, Endless Horizon & Grand Horizon Cup Progression
// All modes run the full 9-car hero grid (Player + 8 Rivals) with fair pacing & zero external requests.

export const PLAYER_LIVERIES = [
  { id: 'apex-crimson',  name: 'Apex Crimson',  primary: '#ff2b4a', secondary: '#f8fafc', accent: '#facc15', unlockHint: 'Starter' },
  { id: 'glacier-blue',  name: 'Glacier Blue',  primary: '#0284c7', secondary: '#eef9ff', accent: '#38f9d7', unlockHint: 'Starter' },
  { id: 'solar-gold',    name: 'Solar Gold',    primary: '#f59e0b', secondary: '#111827', accent: '#fffbeb', unlockHint: 'Podium in Stage 1' },
  { id: 'emerald-gt',    name: 'Emerald GT',    primary: '#16db93', secondary: '#06281e', accent: '#fde047', unlockHint: 'Podium in Stage 2' },
  { id: 'midnight-nova', name: 'Midnight Nova', primary: '#9333ea', secondary: '#f8fafc', accent: '#00f5d4', unlockHint: 'Podium in Stage 4' },
  { id: 'carbon-spec',   name: 'Carbon Spec',   primary: '#334155', secondary: '#ff3b52', accent: '#facc15', unlockHint: 'Win Grand Finale' },
];

export const GAME_MODES = [
  {
    id: 'endless',
    name: 'Endless Horizon',
    short: 'Infinite cycling highway · Checkpoints · Weather transitions',
    weatherMode: 'dynamic',
    routeFocus: 'mixed',
    targetDistanceM: null,
    initialTimeSec: 40,
    checkpointStepM: 650,
    checkpointBonusSec: 22,
  },
  {
    id: 'cup',
    name: 'Grand Horizon Cup',
    short: '6 championship stages · Top 3 unlocks next event & liveries',
    weatherMode: 'stage',
    routeFocus: 'stage',
    targetDistanceM: 3200,
    initialTimeSec: 95,
  },
  {
    id: 'quick',
    name: 'Quick Race',
    short: 'Custom weather & route sandbox vs all 8 rivals',
    weatherMode: 'summer',
    routeFocus: 'mixed',
    targetDistanceM: 2400,
    initialTimeSec: 90,
  },
];

export const CUP_STAGES = [
  {
    id: 0,
    name: 'Summer City Sprint',
    weather: 'summer',
    route: 'city',
    distanceM: 2200,
    timeLimitSec: 75,
    rewardLivery: 'solar-gold',
    desc: 'Golden-hour skyscraper avenue sprint. Master slipstream drafting.',
  },
  {
    id: 1,
    name: 'Rainy Coastal Run',
    weather: 'rain',
    route: 'coastal',
    distanceM: 2600,
    timeLimitSec: 88,
    rewardLivery: 'emerald-gt',
    desc: 'Slick mirror asphalt & standing-water puddles along the bay.',
  },
  {
    id: 2,
    name: 'Snow Pass Climb',
    weather: 'snow',
    route: 'mountain',
    distanceM: 2600,
    timeLimitSec: 95,
    rewardLivery: null,
    desc: 'Steep icy mountain switchbacks. Smooth counter-steer wins.',
  },
  {
    id: 3,
    name: 'Twilight Metro',
    weather: 'dynamic',
    route: 'city',
    distanceM: 3000,
    timeLimitSec: 102,
    rewardLivery: 'midnight-nova',
    desc: 'Shift seamlessly from dry heat to neon-lit storm drizzle.',
  },
  {
    id: 4,
    name: 'Storm Switchbacks',
    weather: 'rain',
    route: 'mountain',
    distanceM: 3200,
    timeLimitSec: 112,
    rewardLivery: null,
    desc: 'Heavy rain & lightning across high-elevation alpine hairpins.',
  },
  {
    id: 5,
    name: 'Grand Finale Tri-Weather',
    weather: 'dynamic',
    route: 'mixed',
    distanceM: 4200,
    timeLimitSec: 138,
    rewardLivery: 'carbon-spec',
    desc: 'All biomes & all 3 weather systems back-to-back for the title.',
  },
];

export function isCupStageUnlocked(save, stageIdx) {
  if (stageIdx === 0) return true;
  return Boolean(save && Array.isArray(save.unlockedCupStages) && save.unlockedCupStages.includes(stageIdx));
}

export function applyCupResult(save, stageIdx, rank) {
  const unlockedNow = [];
  let newlyUnlockedStage = null;
  if (rank <= 3) {
    save.podiums = (save.podiums || 0) + 1;
    if (rank === 1) save.wins = (save.wins || 0) + 1;

    const prevBest = save.cupTrophies[stageIdx];
    if (!prevBest || rank < prevBest) {
      save.cupTrophies[stageIdx] = rank;
    }

    const nextIdx = stageIdx + 1;
    if (nextIdx < CUP_STAGES.length && !save.unlockedCupStages.includes(nextIdx)) {
      save.unlockedCupStages.push(nextIdx);
      newlyUnlockedStage = CUP_STAGES[nextIdx];
    }

    const stage = CUP_STAGES[stageIdx];
    if (stage && stage.rewardLivery && !save.unlockedLiveries.includes(stage.rewardLivery)) {
      save.unlockedLiveries.push(stage.rewardLivery);
      unlockedNow.push(stage.rewardLivery);
    }
  }
  return { newlyUnlockedStage, unlockedLiveries: unlockedNow, podium: rank <= 3 };
}

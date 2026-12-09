/**
 * Reloj del juego basado en timestamps absolutos (Date.now()), ticks y progreso offline
 * (CONTRATO_MODULOS.md §1 Regla 4, §3.2).
 * Cero dependencias de DOM o Three.js.
 */

import { getRarityConfig } from '../data/rarities.js';
import { getSpeciesById } from '../data/dragons.js';
import { getHabitatDef, getBuildingDef, OBSTACLE_DEFS } from '../data/buildings.js';
import { ECONOMY_CONSTANTS, PLAYER_UNLOCKS, getXpForNextLevel, getLevelUpGemReward } from '../data/progression.js';
import { eventBus } from './EventBus.js';
import { stateStore } from './StateStore.js';

function getMaxGoldCap(building) {
  const habDef = getHabitatDef(building.elementId || building.defId);
  if (!habDef || !Array.isArray(habDef.levels)) return 1500;
  const lvl = Math.max(1, Number(building.level) || 1);
  const levelDef = habDef.levels.find((l) => l.level === lvl) || habDef.levels[0];
  return levelDef?.maxGoldCap ?? 1500;
}

function getUnlocksForLevel(level) {
  if (!PLAYER_UNLOCKS) return [];
  if (Array.isArray(PLAYER_UNLOCKS)) {
    const entry = PLAYER_UNLOCKS.find((u) => u && u.level === level);
    if (!entry) return [];
    if (Array.isArray(entry.unlocks)) return entry.unlocks;
    return [entry.label || entry.description || entry.title || `Nivel ${level}`];
  }
  const entry = PLAYER_UNLOCKS[level];
  if (!entry) return [];
  if (Array.isArray(entry)) return entry;
  if (Array.isArray(entry.unlocks)) return entry.unlocks;
  return [entry.label || entry.description || entry.title || `Nivel ${level}`];
}

function applyXpOnState(state, amount) {
  const add = Math.max(0, Math.floor(Number(amount) || 0));
  if (add <= 0) {
    return { levelsGained: 0, newLevel: state.player.level, gemsReward: 0, unlocks: [] };
  }

  state.player.xp += add;
  let levelsGained = 0;
  let gemsReward = 0;
  const unlocks = [];

  while (true) {
    const needed = getXpForNextLevel(state.player.level);
    if (!Number.isFinite(needed) || needed <= 0 || state.player.xp < needed) break;
    state.player.xp -= needed;
    state.player.level += 1;
    levelsGained += 1;
    const g = getLevelUpGemReward(state.player.level);
    gemsReward += g;
    state.player.gems += g;
    unlocks.push(...getUnlocksForLevel(state.player.level));
  }

  return {
    levelsGained,
    newLevel: state.player.level,
    gemsReward,
    unlocks,
  };
}

function regenerateArenaEnergyOnState(state, currentNow, fallbackLastAt) {
  const arenaEnergy = state.player?.arenaEnergy;
  if (!arenaEnergy) return 0;

  const maxEnergy = Math.max(1, arenaEnergy.max ?? ECONOMY_CONSTANTS?.ARENA_MAX_ENERGY ?? 6);
  const regenMs = Math.max(1000, ECONOMY_CONSTANTS?.ARENA_REGEN_MS ?? 1200000);

  if (arenaEnergy.current >= maxEnergy) {
    arenaEnergy.current = maxEnergy;
    arenaEnergy.lastRegenAt = currentNow;
    return 0;
  }

  const baseAt = typeof arenaEnergy.lastRegenAt === 'number' ? arenaEnergy.lastRegenAt : fallbackLastAt;
  const elapsed = Math.max(0, currentNow - baseAt);
  const gainedPotential = Math.floor(elapsed / regenMs);
  if (gainedPotential <= 0) return 0;

  const prev = arenaEnergy.current;
  arenaEnergy.current = Math.min(maxEnergy, prev + gainedPotential);
  const energyGained = arenaEnergy.current - prev;

  if (arenaEnergy.current >= maxEnergy) {
    arenaEnergy.lastRegenAt = currentNow;
  } else {
    arenaEnergy.lastRegenAt = baseAt + gainedPotential * regenMs;
  }

  return energyGained;
}

function accumulateHabitatGoldOnState(state, deltaMs, getRateFn) {
  if (deltaMs <= 0) return { goldGenerated: 0, goldReady: computeGoldReady(state) };

  const deltaMin = deltaMs / 60000;
  let goldGenerated = 0;
  let goldReady = 0;

  const buildings = state.buildings || {};
  for (const b of Object.values(buildings)) {
    if (!b || b.type !== 'habitat') continue;
    const cap = getMaxGoldCap(b);
    const prev = Math.max(0, Number(b.storedGold) || 0);
    if (prev < cap) {
      const ratePerMin = getRateFn(b, state);
      const next = Math.min(cap, prev + ratePerMin * deltaMin);
      goldGenerated += Math.max(0, next - prev);
      b.storedGold = next;
    } else {
      b.storedGold = cap;
    }
    goldReady += Math.floor(b.storedGold);
  }

  return { goldGenerated, goldReady };
}

function computeGoldReady(state) {
  let total = 0;
  const buildings = state.buildings || {};
  for (const b of Object.values(buildings)) {
    if (b && b.type === 'habitat') {
      total += Math.floor(Math.max(0, Number(b.storedGold) || 0));
    }
  }
  return total;
}

function settleTimersOnState(state, currentNow) {
  const completedCrops = [];
  const completedBreedings = [];
  const completedEggs = [];
  const completedUpgrades = [];
  const completedObstacles = [];
  let cropsFinished = 0;
  let breedingsFinished = 0;
  let eggsReady = 0;
  let totalXp = 0;

  // Granjas, centros de cría y mejoras de edificios
  const buildings = state.buildings || {};
  for (const b of Object.values(buildings)) {
    if (!b) continue;

    if (b.type === 'farm' && b.crop && typeof b.crop.endsAt === 'number' && currentNow >= b.crop.endsAt) {
      cropsFinished += 1;
      if (!b.crop.notified) {
        b.crop.notified = true;
        completedCrops.push(b.uid);
      }
    }

    if (
      b.type === 'breeding' &&
      b.breedingJob &&
      typeof b.breedingJob.endsAt === 'number' &&
      currentNow >= b.breedingJob.endsAt
    ) {
      breedingsFinished += 1;
      if (!b.breedingJob.notified) {
        b.breedingJob.notified = true;
        completedBreedings.push(b.uid);
      }
    }

    if (b.upgradeTimer && typeof b.upgradeTimer.endsAt === 'number' && currentNow >= b.upgradeTimer.endsAt) {
      const def = getBuildingDef(b.type, b.defId);
      const targetLevel = b.upgradeTimer.targetLevel || (b.level || 1) + 1;
      const levelDef = def?.levels?.find((l) => l.level === targetLevel);
      const xpReward = b.upgradeTimer.buildXp ?? levelDef?.buildXp ?? 0;

      b.level = targetLevel;
      b.upgradeTimer = null;
      totalXp += xpReward;
      completedUpgrades.push({ building: b, xpReward });
    }
  }

  // Huevos en Torre de Incubación
  const eggs = Array.isArray(state.hatchery?.eggs) ? state.hatchery.eggs : [];
  for (const egg of eggs) {
    if (egg && typeof egg.endsAt === 'number' && currentNow >= egg.endsAt) {
      eggsReady += 1;
      if (!egg.notified) {
        egg.notified = true;
        completedEggs.push(egg.uid);
      }
    }
  }

  // Obstáculos en islas desbloqueadas
  const islands = state.islands || {};
  for (const [islandId, islandState] of Object.entries(islands)) {
    if (!islandState || !islandState.unlocked || !Array.isArray(islandState.obstacles)) continue;
    for (let i = islandState.obstacles.length - 1; i >= 0; i--) {
      const obs = islandState.obstacles[i];
      if (obs?.clearTimer && typeof obs.clearTimer.endsAt === 'number' && currentNow >= obs.clearTimer.endsAt) {
        const obsDef = OBSTACLE_DEFS?.[obs.defId];
        const xpReward = obsDef?.clearXp ?? 0;
        islandState.obstacles.splice(i, 1);
        totalXp += xpReward;
        completedObstacles.push({ islandId, obstacleUid: obs.uid, xpReward });
      }
    }
  }

  const levelResult = applyXpOnState(state, totalXp);

  return {
    completedCrops,
    completedBreedings,
    completedEggs,
    completedUpgrades,
    completedObstacles,
    cropsFinished,
    breedingsFinished,
    eggsReady,
    totalXp,
    levelResult,
  };
}

function emitPostSettleEvents(state, settled, emitCropTimerEvents = true) {
  if (emitCropTimerEvents) {
    for (const buildingUid of settled.completedCrops) {
      eventBus.emit('time:timer_completed', { kind: 'crop', targetUid: buildingUid });
    }
  }

  for (const centerUid of settled.completedBreedings) {
    eventBus.emit('time:timer_completed', { kind: 'breeding', targetUid: centerUid });
  }

  for (const eggUid of settled.completedEggs) {
    eventBus.emit('time:timer_completed', { kind: 'egg', targetUid: eggUid });
  }

  for (const upg of settled.completedUpgrades) {
    eventBus.emit('time:timer_completed', { kind: 'upgrade', targetUid: upg.building.uid });
    eventBus.emit('building:upgraded', { building: upg.building });
  }

  for (const obs of settled.completedObstacles) {
    eventBus.emit('time:timer_completed', {
      kind: 'obstacle',
      targetUid: obs.obstacleUid,
      islandId: obs.islandId,
    });
    eventBus.emit('obstacle:cleared', {
      islandId: obs.islandId,
      obstacleUid: obs.obstacleUid,
      xpReward: obs.xpReward,
    });
  }

  if (settled.levelResult.gemsReward > 0) {
    eventBus.emit('economy:resources_changed', {
      delta: { gold: 0, food: 0, gems: settled.levelResult.gemsReward },
      resources: {
        gold: state.player.gold,
        food: state.player.food,
        gems: state.player.gems,
      },
    });
  }

  if (settled.levelResult.levelsGained > 0) {
    eventBus.emit('player:level_up', {
      newLevel: settled.levelResult.newLevel,
      gemsReward: settled.levelResult.gemsReward,
      unlocks: settled.levelResult.unlocks,
    });
  }
}

export const TimeManager = {
  /**
   * Timestamp actual en milisegundos UTC.
   * @returns {number}
   */
  now() {
    return Date.now();
  },

  /**
   * Crea un descriptor de temporizador absoluto basado en Date.now().
   * @param {number} durationMs
   * @returns {{ startedAt: number, durationMs: number, endsAt: number }}
   */
  createTimer(durationMs) {
    const startedAt = Date.now();
    const safeDuration = Math.max(0, Number(durationMs) || 0);
    return {
      startedAt,
      durationMs: safeDuration,
      endsAt: startedAt + safeDuration,
    };
  },

  /**
   * Milisegundos restantes para un temporizador.
   * @param {{ endsAt?: number } | null | undefined} timer
   * @returns {number}
   */
  getRemainingMs(timer) {
    if (!timer || typeof timer.endsAt !== 'number') return 0;
    return Math.max(0, timer.endsAt - Date.now());
  },

  /**
   * Indica si un temporizador ya alcanzó o superó su endsAt.
   * @param {{ endsAt?: number } | null | undefined} timer
   * @returns {boolean}
   */
  isFinished(timer) {
    if (!timer || typeof timer.endsAt !== 'number') return false;
    return Date.now() >= timer.endsAt;
  },

  /**
   * Calcula la tasa de producción de oro por minuto de un hábitat.
   * Si no tiene dragones residentes válidos, usa ambientGoldPerMin.
   * @param {object} building
   * @param {object} state
   * @returns {number}
   */
  getHabitatGoldPerMinute(building, state) {
    if (!building || building.type !== 'habitat') return 0;
    const habDef = getHabitatDef(building.elementId || building.defId);
    if (!habDef) return 0;

    const dragonUids = Array.isArray(building.dragonUids) ? building.dragonUids : [];
    if (dragonUids.length === 0) {
      return habDef.ambientGoldPerMin || 0;
    }

    let sum = 0;
    let validCount = 0;
    for (const uid of dragonUids) {
      const dragon = state?.dragons?.[uid];
      if (!dragon) continue;
      const species = getSpeciesById(dragon.speciesId);
      if (!species) continue;
      const rarity = getRarityConfig(species.rarity);
      const level = Math.max(1, Number(dragon.level) || 1);
      const rate = species.baseGoldPerMin * rarity.goldMult * (1 + 0.14 * (level - 1));
      sum += rate;
      validCount += 1;
    }

    return validCount > 0 ? sum : (habDef.ambientGoldPerMin || 0);
  },

  /**
   * Liquida progreso offline desde state.meta.lastTickAt hasta Date.now().
   * Emite `time:offline_settled` si offlineMs >= 2000.
   * @returns {object|null}
   */
  processOfflineProgress() {
    const state = stateStore.getState();
    if (!state) return null;

    const currentNow = Date.now();
    const lastTick = typeof state.meta?.lastTickAt === 'number' ? state.meta.lastTickAt : currentNow;
    const offlineMs = Math.max(0, currentNow - lastTick);
    const reason = offlineMs >= 2000 ? 'time:offline_settled' : 'time:tick';

    let goldResult = { goldGenerated: 0, goldReady: 0 };
    let energyGained = 0;
    let settled = null;

    stateStore.mutate((s) => {
      goldResult = accumulateHabitatGoldOnState(s, offlineMs, TimeManager.getHabitatGoldPerMinute);
      energyGained = regenerateArenaEnergyOnState(s, currentNow, lastTick);
      settled = settleTimersOnState(s, currentNow);
      s.meta.lastTickAt = currentNow;
    }, reason);

    emitPostSettleEvents(state, settled, offlineMs < 2000);

    const summary = {
      offlineMs,
      goldGenerated: Math.floor(goldResult.goldGenerated),
      goldReady: goldResult.goldReady,
      cropsFinished: settled.cropsFinished,
      breedingsFinished: settled.breedingsFinished,
      eggsReady: settled.eggsReady,
      energyGained,
    };

    if (offlineMs >= 2000) {
      eventBus.emit('time:offline_settled', summary);
    }

    return summary;
  },

  /**
   * Tick periódico basado en delta real contra lastTickAt.
   * @returns {{ deltaMs: number, goldGenerated: number }}
   */
  tick() {
    const state = stateStore.getState();
    if (!state) return { deltaMs: 0, goldGenerated: 0 };

    const currentNow = Date.now();
    const lastTick = typeof state.meta?.lastTickAt === 'number' ? state.meta.lastTickAt : currentNow;
    const deltaMs = Math.max(0, currentNow - lastTick);

    let goldResult = { goldGenerated: 0, goldReady: 0 };
    let settled = null;

    stateStore.mutate((s) => {
      goldResult = accumulateHabitatGoldOnState(s, deltaMs, TimeManager.getHabitatGoldPerMinute);
      regenerateArenaEnergyOnState(s, currentNow, lastTick);
      settled = settleTimersOnState(s, currentNow);
      s.meta.lastTickAt = currentNow;
    }, 'time:tick');

    emitPostSettleEvents(state, settled, true);

    return {
      deltaMs,
      goldGenerated: goldResult.goldGenerated,
    };
  },
};

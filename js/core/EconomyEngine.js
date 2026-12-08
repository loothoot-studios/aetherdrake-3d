/**
 * Motor económico: recursos (oro, comida, gemas), XP/niveles, granjas y aceleración por gemas
 * (CONTRATO_MODULOS.md §3.2, §4).
 * Cero dependencias de DOM o Three.js.
 */

import { FARM_RECIPES, SPECIAL_BUILDINGS, OBSTACLE_DEFS, getBuildingDef } from '../data/buildings.js';
import { ECONOMY_CONSTANTS, PLAYER_UNLOCKS, getXpForNextLevel, getGemSkipCost, getLevelUpGemReward } from '../data/progression.js';
import { eventBus } from './EventBus.js';
import { stateStore } from './StateStore.js';
import { TimeManager } from './TimeManager.js';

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

function normalizeCost(cost) {
  if (!cost || typeof cost !== 'object') {
    return { gold: 0, food: 0, gems: 0 };
  }
  return {
    gold: Math.max(0, Math.floor(Number(cost.gold) || 0)),
    food: Math.max(0, Math.floor(Number(cost.food) || 0)),
    gems: Math.max(0, Math.floor(Number(cost.gems) || 0)),
  };
}

function emitResourcesChanged(delta, player) {
  eventBus.emit('economy:resources_changed', {
    delta,
    resources: {
      gold: player.gold,
      food: player.food,
      gems: player.gems,
    },
  });
}

export const EconomyEngine = {
  /**
   * Verifica si el jugador puede costear `{ gold, food, gems }`.
   * @param {{ gold?: number, food?: number, gems?: number }} cost
   * @returns {boolean}
   */
  canAfford(cost) {
    const state = stateStore.getState();
    if (!state?.player) return false;
    const { gold, food, gems } = normalizeCost(cost);
    return (
      state.player.gold >= gold &&
      state.player.food >= food &&
      state.player.gems >= gems
    );
  },

  /**
   * Descuenta `{ gold, food, gems }` si alcanza y emite `economy:resources_changed`.
   * @param {{ gold?: number, food?: number, gems?: number }} cost
   * @param {string} [reason='economy:spend']
   * @returns {boolean}
   */
  spend(cost, reason = 'economy:spend') {
    if (!this.canAfford(cost)) return false;
    const { gold, food, gems } = normalizeCost(cost);
    if (gold === 0 && food === 0 && gems === 0) return true;

    const state = stateStore.getState();
    stateStore.mutate((s) => {
      s.player.gold -= gold;
      s.player.food -= food;
      s.player.gems -= gems;
    }, reason);

    emitResourcesChanged({ gold: -gold, food: -food, gems: -gems }, state.player);
    return true;
  },

  /**
   * Otorga recompensas `{ gold, food, gems, xp }` y emite eventos correspondientes.
   * @param {{ gold?: number, food?: number, gems?: number, xp?: number }} rewards
   * @param {string} [reason='economy:grant']
   * @returns {boolean}
   */
  grant(rewards, reason = 'economy:grant') {
    if (!rewards || typeof rewards !== 'object') return false;
    const state = stateStore.getState();
    if (!state?.player) return false;

    const gold = Math.max(0, Math.floor(Number(rewards.gold) || 0));
    const food = Math.max(0, Math.floor(Number(rewards.food) || 0));
    const gems = Math.max(0, Math.floor(Number(rewards.gems) || 0));
    const xp = Math.max(0, Math.floor(Number(rewards.xp) || 0));

    if (gold > 0 || food > 0 || gems > 0) {
      stateStore.mutate((s) => {
        s.player.gold += gold;
        s.player.food += food;
        s.player.gems += gems;
      }, reason);
      emitResourcesChanged({ gold, food, gems }, state.player);
    }

    if (xp > 0) {
      this.addXp(xp);
    }

    return true;
  },

  /**
   * Añade XP y procesa múltiples subidas de nivel si corresponde.
   * @param {number} amount
   * @returns {{ leveledUp: boolean, levelsGained: number, newLevel: number, gemsReward: number, unlocks: string[] }}
   */
  addXp(amount) {
    const state = stateStore.getState();
    if (!state?.player) {
      return { leveledUp: false, levelsGained: 0, newLevel: 1, gemsReward: 0, unlocks: [] };
    }

    const add = Math.max(0, Math.floor(Number(amount) || 0));
    if (add <= 0) {
      return {
        leveledUp: false,
        levelsGained: 0,
        newLevel: state.player.level,
        gemsReward: 0,
        unlocks: [],
      };
    }

    let levelsGained = 0;
    let gemsReward = 0;
    const unlocks = [];

    stateStore.mutate((s) => {
      s.player.xp += add;
      while (true) {
        const needed = getXpForNextLevel(s.player.level);
        if (!Number.isFinite(needed) || needed <= 0 || s.player.xp < needed) break;
        s.player.xp -= needed;
        s.player.level += 1;
        levelsGained += 1;
        const g = getLevelUpGemReward(s.player.level);
        gemsReward += g;
        s.player.gems += g;
        unlocks.push(...getUnlocksForLevel(s.player.level));
      }
    }, 'economy:add_xp');

    if (gemsReward > 0) {
      emitResourcesChanged({ gold: 0, food: 0, gems: gemsReward }, state.player);
    }

    if (levelsGained > 0) {
      eventBus.emit('player:level_up', {
        newLevel: state.player.level,
        gemsReward,
        unlocks,
      });
    }

    return {
      leveledUp: levelsGained > 0,
      levelsGained,
      newLevel: state.player.level,
      gemsReward,
      unlocks,
    };
  },

  /**
   * Recolecta la parte entera del oro acumulado en un hábitat, preservando el residuo decimal.
   * @param {string} buildingUid
   * @returns {number} Oro recolectado.
   */
  collectHabitatGold(buildingUid) {
    const state = stateStore.getState();
    const building = state?.buildings?.[buildingUid];
    if (!building || building.type !== 'habitat') return 0;

    const collected = Math.floor(Math.max(0, Number(building.storedGold) || 0));
    if (collected < 1) return 0;

    stateStore.mutate((s) => {
      const target = s.buildings[buildingUid];
      target.storedGold = Math.max(0, (Number(target.storedGold) || 0) - collected);
      s.player.gold += collected;
    }, 'economy:collect_gold');

    eventBus.emit('economy:gold_collected', {
      buildingUid,
      amount: collected,
      worldPos: null,
    });
    emitResourcesChanged({ gold: collected, food: 0, gems: 0 }, state.player);

    return collected;
  },

  /**
   * Recolecta todos los hábitats con floor(storedGold) >= 1.
   * @returns {number} Total de oro recolectado.
   */
  collectAllGold() {
    const state = stateStore.getState();
    if (!state?.buildings) return 0;

    const entries = [];
    for (const b of Object.values(state.buildings)) {
      if (!b || b.type !== 'habitat') continue;
      const amt = Math.floor(Math.max(0, Number(b.storedGold) || 0));
      if (amt >= 1) {
        entries.push({ buildingUid: b.uid, amount: amt });
      }
    }

    if (entries.length === 0) return 0;

    let total = 0;
    stateStore.mutate((s) => {
      for (const item of entries) {
        const target = s.buildings[item.buildingUid];
        if (!target) continue;
        target.storedGold = Math.max(0, (Number(target.storedGold) || 0) - item.amount);
        s.player.gold += item.amount;
        total += item.amount;
      }
    }, 'economy:collect_all_gold');

    for (const item of entries) {
      eventBus.emit('economy:gold_collected', {
        buildingUid: item.buildingUid,
        amount: item.amount,
        worldPos: null,
      });
    }

    if (total > 0) {
      emitResourcesChanged({ gold: total, food: 0, gems: 0 }, state.player);
    }

    return total;
  },

  /**
   * Inicia el cultivo de una receta en una granja disponible.
   * @param {string} buildingUid
   * @param {string} recipeId
   * @returns {boolean}
   */
  startFarmCrop(buildingUid, recipeId) {
    const state = stateStore.getState();
    const building = state?.buildings?.[buildingUid];
    if (!building || building.type !== 'farm') return false;
    if (building.crop || building.upgradeTimer) return false;

    const recipe = FARM_RECIPES?.[recipeId];
    if (!recipe) return false;
    if (state.player.level < (recipe.unlockLevel || 1)) return false;

    const costGold = Math.max(0, Number(recipe.costGold) || 0);
    if (!this.canAfford({ gold: costGold })) return false;

    stateStore.mutate((s) => {
      const target = s.buildings[buildingUid];
      s.player.gold -= costGold;
      target.crop = {
        recipeId,
        ...TimeManager.createTimer(recipe.durationMs),
        notified: false,
      };
    }, 'economy:start_crop');

    if (costGold > 0) {
      emitResourcesChanged({ gold: -costGold, food: 0, gems: 0 }, state.player);
    }

    return true;
  },

  /**
   * Cosecha un cultivo terminado en la granja indicada.
   * @param {string} buildingUid
   * @returns {{ food: number, xp: number } | null}
   */
  harvestFarm(buildingUid) {
    const state = stateStore.getState();
    const building = state?.buildings?.[buildingUid];
    if (!building || building.type !== 'farm' || !building.crop) return null;
    if (!TimeManager.isFinished(building.crop)) return null;

    const recipe = FARM_RECIPES?.[building.crop.recipeId];
    if (!recipe) return null;

    const farmDef = SPECIAL_BUILDINGS?.farm;
    const lvl = Math.max(1, Number(building.level) || 1);
    const levelDef = farmDef?.levels?.find((l) => l.level === lvl) || farmDef?.levels?.[0];
    const yieldMult = levelDef?.yieldMult ?? 1.0;

    const foodGain = Math.round(recipe.foodYield * yieldMult);
    const xpGain = Math.max(0, Number(recipe.xp) || 0);

    stateStore.mutate((s) => {
      const target = s.buildings[buildingUid];
      target.crop = null;
      s.player.food += foodGain;
    }, 'economy:harvest_farm');

    emitResourcesChanged({ gold: 0, food: foodGain, gems: 0 }, state.player);

    if (xpGain > 0) {
      this.addXp(xpGain);
    }

    return { food: foodGain, xp: xpGain };
  },

  /**
   * Acelera un temporizador activo (gratis si < 120000 ms; sino coste con getGemSkipCost).
   * @param {{ kind: 'crop'|'obstacle'|'upgrade', buildingUid?: string, islandId?: string, obstacleUid?: string }} timerRef
   * @returns {boolean}
   */
  skipTimerWithGems(timerRef) {
    const state = stateStore.getState();
    if (!state || !timerRef || !timerRef.kind) return false;

    const freeThreshold = ECONOMY_CONSTANTS?.FREE_SKIP_THRESHOLD_MS ?? 120000;
    const computeCost = (remainingMs) => {
      if (remainingMs <= 0 || remainingMs < freeThreshold) return 0;
      return getGemSkipCost(remainingMs);
    };

    if (timerRef.kind === 'crop') {
      const building = state.buildings?.[timerRef.buildingUid];
      if (!building || building.type !== 'farm' || !building.crop) return false;
      const remainingMs = TimeManager.getRemainingMs(building.crop);
      const gemCost = computeCost(remainingMs);
      if (!this.canAfford({ gems: gemCost })) return false;

      const now = Date.now();
      stateStore.mutate((s) => {
        s.player.gems -= gemCost;
        const target = s.buildings[timerRef.buildingUid];
        target.crop.endsAt = now;
        target.crop.notified = true;
      }, 'economy:skip_crop');

      if (gemCost > 0) {
        emitResourcesChanged({ gold: 0, food: 0, gems: -gemCost }, state.player);
      }
      eventBus.emit('time:timer_completed', { kind: 'crop', targetUid: building.uid });
      return true;
    }

    if (timerRef.kind === 'obstacle') {
      const island = state.islands?.[timerRef.islandId];
      if (!island || !Array.isArray(island.obstacles)) return false;
      const obsIdx = island.obstacles.findIndex((o) => o.uid === timerRef.obstacleUid);
      if (obsIdx < 0) return false;
      const obs = island.obstacles[obsIdx];
      if (!obs.clearTimer) return false;

      const remainingMs = TimeManager.getRemainingMs(obs.clearTimer);
      const gemCost = computeCost(remainingMs);
      if (!this.canAfford({ gems: gemCost })) return false;

      const obsDef = OBSTACLE_DEFS?.[obs.defId];
      const xpReward = obsDef?.clearXp ?? 0;

      stateStore.mutate((s) => {
        s.player.gems -= gemCost;
        const list = s.islands[timerRef.islandId].obstacles;
        const idx = list.findIndex((o) => o.uid === timerRef.obstacleUid);
        if (idx >= 0) list.splice(idx, 1);
      }, 'economy:skip_obstacle');

      if (gemCost > 0) {
        emitResourcesChanged({ gold: 0, food: 0, gems: -gemCost }, state.player);
      }
      if (xpReward > 0) {
        this.addXp(xpReward);
      }
      eventBus.emit('time:timer_completed', {
        kind: 'obstacle',
        targetUid: timerRef.obstacleUid,
        islandId: timerRef.islandId,
      });
      eventBus.emit('obstacle:cleared', {
        islandId: timerRef.islandId,
        obstacleUid: timerRef.obstacleUid,
        xpReward,
      });
      return true;
    }

    if (timerRef.kind === 'upgrade') {
      const building = state.buildings?.[timerRef.buildingUid];
      if (!building || !building.upgradeTimer) return false;

      const remainingMs = TimeManager.getRemainingMs(building.upgradeTimer);
      const gemCost = computeCost(remainingMs);
      if (!this.canAfford({ gems: gemCost })) return false;

      const def = getBuildingDef(building.type, building.defId);
      const targetLevel = building.upgradeTimer.targetLevel || (building.level || 1) + 1;
      const levelDef = def?.levels?.find((l) => l.level === targetLevel);
      const buildXp = building.upgradeTimer.buildXp ?? levelDef?.buildXp ?? 0;

      stateStore.mutate((s) => {
        s.player.gems -= gemCost;
        const target = s.buildings[timerRef.buildingUid];
        target.level = targetLevel;
        target.upgradeTimer = null;
      }, 'economy:skip_upgrade');

      if (gemCost > 0) {
        emitResourcesChanged({ gold: 0, food: 0, gems: -gemCost }, state.player);
      }
      if (buildXp > 0) {
        this.addXp(buildXp);
      }
      eventBus.emit('time:timer_completed', { kind: 'upgrade', targetUid: building.uid });
      eventBus.emit('building:upgraded', { building: state.buildings[building.uid] });
      return true;
    }

    return false;
  },
};

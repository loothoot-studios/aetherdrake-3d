/**
 * Motor espacial de islas y edificios: grillas, colocación, movimiento, mejoras,
 * desbloqueo de islas y despeje de obstáculos (CONTRATO_MODULOS.md §3.2, §4).
 * Cero dependencias de DOM o Three.js.
 */

import { OBSTACLE_DEFS, getHabitatDef, getBuildingDef } from '../data/buildings.js';
import { getIslandDef } from '../data/islands.js';
import { getPlayerLimits } from '../data/progression.js';
import { eventBus } from './EventBus.js';
import { stateStore } from './StateStore.js';
import { TimeManager } from './TimeManager.js';
import { EconomyEngine } from './EconomyEngine.js';

let _uidCounter = 0;

function nextUid(prefix) {
  _uidCounter += 1;
  return `${prefix}_${Date.now()}_${_uidCounter}`;
}

function rectsOverlap(ax, az, aw, ah, bx, bz, bw, bh) {
  return ax < bx + bw && ax + aw > bx && az < bz + bh && az + ah > bz;
}

function buildIslandObstacles(islandId) {
  const islandDef = getIslandDef(islandId);
  const rawList = Array.isArray(islandDef?.initialObstacles) ? islandDef.initialObstacles : [];
  return rawList.map((obs, idx) => {
    const defId = obs.defId || obs.id || 'tree_alba';
    const obsDef = OBSTACLE_DEFS?.[defId];
    return {
      uid: obs.uid || obs.id || `obs_${islandId}_${idx + 1}`,
      defId,
      gx: obs.gx,
      gz: obs.gz,
      w: obs.w ?? obsDef?.w ?? 1,
      h: obs.h ?? obsDef?.h ?? 1,
      clearTimer: null,
    };
  });
}

function countBuildingsByType(state, type) {
  let count = 0;
  const buildings = state?.buildings || {};
  for (const b of Object.values(buildings)) {
    if (b && b.type === type) count += 1;
  }
  return count;
}

export const IslandEngine = {
  /**
   * Desbloquea una isla flotante pagando Oro (con requisito de nivel) o Gemas (anticipado).
   * @param {string} islandId
   * @param {boolean} [useGems=false]
   * @returns {boolean}
   */
  unlockIsland(islandId, useGems = false) {
    const state = stateStore.getState();
    const islandDef = getIslandDef(islandId);
    if (!state || !islandDef) return false;
    if (state.islands?.[islandId]?.unlocked) return false;

    if (useGems) {
      const costGems = Math.max(0, Number(islandDef.costGems) || 0);
      if (costGems <= 0) return false;
      if (!EconomyEngine.canAfford({ gems: costGems })) return false;
      if (!EconomyEngine.spend({ gems: costGems }, 'island:unlock_gems')) return false;
    } else {
      if (state.player.level < (islandDef.unlockLevel || 1)) return false;
      const costGold = Math.max(0, Number(islandDef.costGold) || 0);
      if (!EconomyEngine.canAfford({ gold: costGold })) return false;
      if (costGold > 0 && !EconomyEngine.spend({ gold: costGold }, 'island:unlock_gold')) return false;
    }

    const obstacles = buildIslandObstacles(islandId);
    stateStore.mutate((s) => {
      s.islands[islandId] = {
        unlocked: true,
        obstacles,
      };
    }, 'island:unlock');

    eventBus.emit('island:unlocked', { islandId });
    return true;
  },

  /**
   * Valida si un rectángulo (gx, gz, w, h) puede colocarse dentro de una isla desbloqueada.
   * @param {string} islandId
   * @param {number} gx
   * @param {number} gz
   * @param {number} w
   * @param {number} h
   * @param {string|null} [ignoreBuildingUid=null]
   * @returns {boolean}
   */
  canPlaceBuilding(islandId, gx, gz, w, h, ignoreBuildingUid = null) {
    if (!Number.isInteger(gx) || !Number.isInteger(gz) || !Number.isInteger(w) || !Number.isInteger(h)) {
      return false;
    }
    if (w <= 0 || h <= 0) return false;

    const islandDef = getIslandDef(islandId);
    if (!islandDef) return false;

    const state = stateStore.getState();
    const islandState = state?.islands?.[islandId];
    if (!islandState || !islandState.unlocked) return false;

    if (gx < 0 || gz < 0 || gx + w > islandDef.gridW || gz + h > islandDef.gridH) {
      return false;
    }

    const buildings = state.buildings || {};
    for (const b of Object.values(buildings)) {
      if (!b || b.islandId !== islandId || b.uid === ignoreBuildingUid) continue;
      if (rectsOverlap(gx, gz, w, h, b.gx, b.gz, b.w, b.h)) {
        return false;
      }
    }

    const obstacles = Array.isArray(islandState.obstacles) ? islandState.obstacles : [];
    for (const obs of obstacles) {
      if (!obs) continue;
      if (rectsOverlap(gx, gz, w, h, obs.gx, obs.gz, obs.w || 1, obs.h || 1)) {
        return false;
      }
    }

    return true;
  },

  /**
   * Busca una posición libre válida para (w, h) priorizando cercanía al centro de la isla.
   * @param {string} islandId
   * @param {number} w
   * @param {number} h
   * @returns {{ gx: number, gz: number } | null}
   */
  findValidPlacement(islandId, w, h) {
    const islandDef = getIslandDef(islandId);
    if (!islandDef) return null;
    const state = stateStore.getState();
    if (!state?.islands?.[islandId]?.unlocked) return null;

    const maxX = islandDef.gridW - w;
    const maxZ = islandDef.gridH - h;
    if (maxX < 0 || maxZ < 0) return null;

    const centerX = maxX / 2;
    const centerZ = maxZ / 2;
    const candidates = [];

    for (let gz = 0; gz <= maxZ; gz++) {
      for (let gx = 0; gx <= maxX; gx++) {
        const dx = gx - centerX;
        const dz = gz - centerZ;
        candidates.push({ gx, gz, distSq: dx * dx + dz * dz });
      }
    }

    candidates.sort((a, b) => a.distSq - b.distSq || a.gz - b.gz || a.gx - b.gx);

    for (const c of candidates) {
      if (this.canPlaceBuilding(islandId, c.gx, c.gz, w, h)) {
        return { gx: c.gx, gz: c.gz };
      }
    }

    return null;
  },

  /**
   * Construye y coloca un edificio nuevo en la isla y coordenadas indicadas.
   * @param {string} islandId
   * @param {string} type
   * @param {string} defId
   * @param {number} gx
   * @param {number} gz
   * @returns {object|null} Edificio creado o null si falló alguna validación.
   */
  placeBuilding(islandId, type, defId, gx, gz) {
    const state = stateStore.getState();
    if (!state?.islands?.[islandId]?.unlocked) return null;

    const def = type === 'habitat' ? getHabitatDef(defId) : getBuildingDef(type, defId);
    if (!def) return null;

    const resolvedType = def.type || type;
    const resolvedDefId = def.id || defId;
    const level1 = def.levels?.[0];
    const reqLevel = def.unlockLevel ?? level1?.reqPlayerLevel ?? 1;
    if (state.player.level < reqLevel) return null;

    const limits = getPlayerLimits(state.player.level);
    if (resolvedType === 'habitat') {
      if (countBuildingsByType(state, 'habitat') >= limits.maxHabitats) return null;
    } else if (resolvedType === 'farm') {
      if (countBuildingsByType(state, 'farm') >= limits.maxFarms) return null;
    }

    const w = def.w || 3;
    const h = def.h || 3;
    if (!this.canPlaceBuilding(islandId, gx, gz, w, h)) return null;

    const costGold = Math.max(0, Number(level1?.costGold) || 0);
    if (!EconomyEngine.canAfford({ gold: costGold })) return null;
    if (costGold > 0 && !EconomyEngine.spend({ gold: costGold }, 'building:place_cost')) return null;

    const uid = nextUid(resolvedType === 'habitat' ? 'bld_hab' : `bld_${resolvedType}`);
    const building = {
      uid,
      islandId,
      type: resolvedType,
      defId: resolvedDefId,
      gx,
      gz,
      w,
      h,
      level: 1,
      storedGold: 0,
      dragonUids: [],
      crop: null,
      upgradeTimer: null,
    };
    if (resolvedType === 'habitat') {
      building.elementId = def.elementId || resolvedDefId;
    }

    stateStore.mutate((s) => {
      s.buildings[uid] = building;
    }, 'building:place');

    const buildXp = Math.max(0, Number(level1?.buildXp) || 0);
    if (buildXp > 0) {
      EconomyEngine.addXp(buildXp);
    }

    eventBus.emit('building:placed', { building: state.buildings[uid] });
    return state.buildings[uid];
  },

  /**
   * Mueve un edificio existente dentro de su isla a nuevas coordenadas válidas.
   * @param {string} buildingUid
   * @param {number} gx
   * @param {number} gz
   * @returns {boolean}
   */
  moveBuilding(buildingUid, gx, gz) {
    const state = stateStore.getState();
    const building = state?.buildings?.[buildingUid];
    if (!building) return false;

    if (!this.canPlaceBuilding(building.islandId, gx, gz, building.w, building.h, buildingUid)) {
      return false;
    }

    stateStore.mutate((s) => {
      s.buildings[buildingUid].gx = gx;
      s.buildings[buildingUid].gz = gz;
    }, 'building:move');

    eventBus.emit('building:moved', { building: state.buildings[buildingUid] });
    return true;
  },

  /**
   * Inicia o aplica la mejora al siguiente nivel de un edificio existente.
   * @param {string} buildingUid
   * @returns {boolean}
   */
  upgradeBuilding(buildingUid) {
    const state = stateStore.getState();
    const building = state?.buildings?.[buildingUid];
    if (!building || building.upgradeTimer) return false;

    const def = getBuildingDef(building.type, building.defId);
    if (!def || !Array.isArray(def.levels)) return false;

    const nextLevel = (building.level || 1) + 1;
    const nextLevelDef = def.levels.find((l) => l.level === nextLevel);
    if (!nextLevelDef) return false;

    if (state.player.level < (nextLevelDef.reqPlayerLevel || 1)) return false;

    const costGold = Math.max(0, Number(nextLevelDef.costGold) || 0);
    if (!EconomyEngine.canAfford({ gold: costGold })) return false;
    if (costGold > 0 && !EconomyEngine.spend({ gold: costGold }, 'building:upgrade_cost')) return false;

    const durationMs = Math.max(0, Number(nextLevelDef.upgradeDurationMs) || 0);
    const buildXp = Math.max(0, Number(nextLevelDef.buildXp) || 0);

    if (durationMs > 0) {
      stateStore.mutate((s) => {
        s.buildings[buildingUid].upgradeTimer = {
          ...TimeManager.createTimer(durationMs),
          targetLevel: nextLevel,
          buildXp,
        };
      }, 'building:upgrade_start');
      return true;
    }

    stateStore.mutate((s) => {
      const target = s.buildings[buildingUid];
      target.level = nextLevel;
      target.upgradeTimer = null;
    }, 'building:upgrade');

    if (buildXp > 0) {
      EconomyEngine.addXp(buildXp);
    }

    eventBus.emit('building:upgraded', { building: state.buildings[buildingUid] });
    return true;
  },

  /**
   * Inicia el despeje temporizado de un obstáculo en una isla desbloqueada.
   * @param {string} islandId
   * @param {string} obstacleUid
   * @returns {boolean}
   */
  startClearObstacle(islandId, obstacleUid) {
    const state = stateStore.getState();
    const islandState = state?.islands?.[islandId];
    if (!islandState || !islandState.unlocked || !Array.isArray(islandState.obstacles)) return false;

    const obs = islandState.obstacles.find((o) => o.uid === obstacleUid);
    if (!obs || obs.clearTimer) return false;

    const obsDef = OBSTACLE_DEFS?.[obs.defId];
    if (!obsDef) return false;

    const costGold = Math.max(0, Number(obsDef.clearCostGold) || 0);
    if (!EconomyEngine.canAfford({ gold: costGold })) return false;
    if (costGold > 0 && !EconomyEngine.spend({ gold: costGold }, 'obstacle:clear_cost')) return false;

    const durationMs = Math.max(0, Number(obsDef.clearDurationMs) || 0);
    if (durationMs <= 0) {
      return this.completeClearObstacle(islandId, obstacleUid);
    }

    stateStore.mutate((s) => {
      const target = s.islands[islandId].obstacles.find((o) => o.uid === obstacleUid);
      if (target) {
        target.clearTimer = TimeManager.createTimer(durationMs);
      }
    }, 'obstacle:clear_start');

    return true;
  },

  /**
   * Completa el despeje de un obstáculo, remueve de la isla, otorga XP y emite `obstacle:cleared`.
   * @param {string} islandId
   * @param {string} obstacleUid
   * @returns {boolean}
   */
  completeClearObstacle(islandId, obstacleUid) {
    const state = stateStore.getState();
    const islandState = state?.islands?.[islandId];
    if (!islandState || !Array.isArray(islandState.obstacles)) return false;

    const idx = islandState.obstacles.findIndex((o) => o.uid === obstacleUid);
    if (idx < 0) return false;

    const obs = islandState.obstacles[idx];
    const obsDef = OBSTACLE_DEFS?.[obs.defId];
    const xpReward = Math.max(0, Number(obsDef?.clearXp) || 0);

    stateStore.mutate((s) => {
      const list = s.islands[islandId].obstacles;
      const curIdx = list.findIndex((o) => o.uid === obstacleUid);
      if (curIdx >= 0) list.splice(curIdx, 1);
    }, 'obstacle:clear_complete');

    if (xpReward > 0) {
      EconomyEngine.addXp(xpReward);
    }

    eventBus.emit('obstacle:cleared', {
      islandId,
      obstacleUid,
      xpReward,
    });

    return true;
  },
};

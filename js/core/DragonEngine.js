/**
 * Motor de dragones: ciclo de vida, estadísticas, alimentación, etapas evolutivas,
 * asignación a hábitats, venta y recompensas del Códice Dracónico
 * (PLAN_MAESTRO.md §3.1, §4.2, §6.2 y CONTRATO_MODULOS.md §3.2, §4).
 * Cero dependencias de DOM o Three.js.
 */

import { RARITIES, getRarityConfig } from '../data/rarities.js';
import { getSpeciesById } from '../data/dragons.js';
import { getHabitatDef } from '../data/buildings.js';
import { ECONOMY_CONSTANTS, getFoodCostPerFeed } from '../data/progression.js';
import { eventBus } from './EventBus.js';
import { stateStore } from './StateStore.js';
import { EconomyEngine } from './EconomyEngine.js';

let _uidCounter = 0;

function nextDragonUid(state) {
  let uid = '';
  do {
    _uidCounter += 1;
    uid = `drg_${Date.now()}_${_uidCounter}`;
  } while (state?.dragons?.[uid]);
  return uid;
}

function resolveDragon(dragonUidOrObj) {
  if (!dragonUidOrObj) return null;
  const state = stateStore.getState();
  if (typeof dragonUidOrObj === 'string') {
    return state?.dragons?.[dragonUidOrObj] ?? null;
  }
  if (typeof dragonUidOrObj === 'object') {
    if (dragonUidOrObj.speciesId) return dragonUidOrObj;
    if (dragonUidOrObj.uid) return state?.dragons?.[dragonUidOrObj.uid] ?? null;
  }
  return null;
}

function resolveSpecies(speciesOrDragonUid) {
  if (!speciesOrDragonUid) return null;
  if (typeof speciesOrDragonUid === 'string') {
    const direct = getSpeciesById(speciesOrDragonUid);
    if (direct) return direct;
    const dragon = stateStore.getState()?.dragons?.[speciesOrDragonUid];
    return dragon ? getSpeciesById(dragon.speciesId) : null;
  }
  if (typeof speciesOrDragonUid === 'object') {
    if (Array.isArray(speciesOrDragonUid.elements) && speciesOrDragonUid.baseStats) {
      return speciesOrDragonUid;
    }
    if (speciesOrDragonUid.speciesId) {
      return getSpeciesById(speciesOrDragonUid.speciesId);
    }
    if (speciesOrDragonUid.id) {
      return getSpeciesById(speciesOrDragonUid.id);
    }
  }
  return null;
}

const STAGE_LABELS = Object.freeze({
  baby: 'Cría',
  juvenile: 'Joven',
  adult: 'Adulto',
});

export const DragonEngine = {
  /**
   * Determina la etapa evolutiva a partir del nivel del dragón.
   * @param {number} level
   * @returns {'baby'|'juvenile'|'adult'}
   */
  getDragonStage(level) {
    const lvl = Math.max(1, Math.floor(Number(level) || 1));
    if (lvl <= 4) return 'baby';
    if (lvl <= 14) return 'juvenile';
    return 'adult';
  },

  /**
   * Etiqueta legible en español de la etapa evolutiva.
   * @param {'baby'|'juvenile'|'adult'|number} stage
   * @returns {string}
   */
  getStageLabel(stage) {
    const resolved = typeof stage === 'number' ? this.getDragonStage(stage) : stage;
    return STAGE_LABELS[resolved] || STAGE_LABELS.baby;
  },

  /**
   * Obtiene el nivel máximo permitido según especie o código de rareza.
   * @param {string|object} speciesOrRarity
   * @returns {number}
   */
  getDragonMaxLevel(speciesOrRarity) {
    if (typeof speciesOrRarity === 'string') {
      if (RARITIES[speciesOrRarity]) {
        return RARITIES[speciesOrRarity].maxLevel;
      }
      const sp = resolveSpecies(speciesOrRarity);
      return getRarityConfig(sp?.rarity || 'C').maxLevel;
    }
    if (speciesOrRarity && typeof speciesOrRarity === 'object') {
      if (typeof speciesOrRarity.maxLevel === 'number') {
        return speciesOrRarity.maxLevel;
      }
      if (speciesOrRarity.rarity) {
        return getRarityConfig(speciesOrRarity.rarity).maxLevel;
      }
      const sp = resolveSpecies(speciesOrRarity);
      if (sp) {
        return getRarityConfig(sp.rarity).maxLevel;
      }
    }
    return RARITIES.C.maxLevel;
  },

  /**
   * Calcula la producción de oro por minuto de un dragón.
   * @param {string|object} dragonUidOrObj
   * @returns {number}
   */
  getGoldPerMinute(dragonUidOrObj) {
    const dragon = resolveDragon(dragonUidOrObj);
    if (!dragon) return 0;
    const species = getSpeciesById(dragon.speciesId);
    if (!species) return 0;
    const rarity = getRarityConfig(species.rarity);
    const level = Math.max(1, Number(dragon.level) || 1);
    const growth = ECONOMY_CONSTANTS?.GOLD_LEVEL_GROWTH ?? 0.14;
    return species.baseGoldPerMin * rarity.goldMult * (1 + growth * (level - 1));
  },

  /**
   * Calcula el coste en comida de la próxima ración para un dragón.
   * @param {string|object} dragonUidOrObj
   * @returns {number}
   */
  getFeedCost(dragonUidOrObj) {
    const dragon = resolveDragon(dragonUidOrObj);
    if (!dragon) return 0;
    const species = getSpeciesById(dragon.speciesId);
    if (!species) return 0;
    const level = Math.max(1, Number(dragon.level) || 1);
    return getFoodCostPerFeed(level, species.rarity);
  },

  /**
   * Calcula estadísticas completas de combate y progresión para un dragón.
   * @param {string|object} dragonUidOrObj
   * @returns {object|null}
   */
  getDragonStats(dragonUidOrObj) {
    const dragon = resolveDragon(dragonUidOrObj);
    if (!dragon) return null;
    const species = getSpeciesById(dragon.speciesId);
    if (!species) return null;

    const rarity = getRarityConfig(species.rarity);
    const level = Math.max(1, Number(dragon.level) || 1);
    const rank = dragon.rank || 'C';
    const rankBonus = ECONOMY_CONSTANTS?.RANK_BONUSES?.[rank] ?? 1.0;
    const baseStats = species.baseStats;

    const hp = Math.floor(baseStats.hp * rarity.statMult * (1 + 0.11 * (level - 1)) * rankBonus);
    const atk = Math.floor(baseStats.atk * rarity.statMult * (1 + 0.09 * (level - 1)) * rankBonus);
    const def = Math.floor(baseStats.def * rarity.statMult * (1 + 0.08 * (level - 1)) * rankBonus);
    const spd = Math.floor(baseStats.spd * rarity.statMult * (1 + 0.05 * (level - 1)) * rankBonus);

    const maxLevel = this.getDragonMaxLevel(species);
    const stage = this.getDragonStage(level);
    const stageLabel = this.getStageLabel(stage);
    const goldPerMin = this.getGoldPerMinute(dragon);
    const feedCost = this.getFeedCost(dragon);
    const feedsPerLevel = ECONOMY_CONSTANTS?.FEEDS_PER_LEVEL ?? 4;

    return {
      hp,
      atk,
      def,
      spd,
      level,
      maxLevel,
      stage,
      stageLabel,
      goldPerMin,
      feedCost,
      feedsPerLevel,
      rank,
      rankBonus,
    };
  },

  /**
   * Valida si un hábitat existe, coincide en elemento y tiene cupo disponible.
   * @param {string} habitatUid
   * @param {string|object} speciesOrDragonUid
   * @returns {boolean}
   */
  canHabitatAcceptDragon(habitatUid, speciesOrDragonUid) {
    if (!habitatUid) return false;
    const state = stateStore.getState();
    const habitat = state?.buildings?.[habitatUid];
    if (!habitat || habitat.type !== 'habitat') return false;

    const species = resolveSpecies(speciesOrDragonUid);
    if (!species || !Array.isArray(species.elements)) return false;

    const habElement = habitat.elementId || habitat.defId;
    if (!species.elements.includes(habElement)) return false;

    const habDef = getHabitatDef(habElement);
    if (!habDef || !Array.isArray(habDef.levels)) return false;

    const lvl = Math.max(1, Number(habitat.level) || 1);
    const levelDef = habDef.levels.find((l) => l.level === lvl) || habDef.levels[0];
    const maxDragons = levelDef?.maxDragons ?? 0;
    const currentCount = Array.isArray(habitat.dragonUids) ? habitat.dragonUids.length : 0;

    return currentCount < maxDragons;
  },

  /**
   * Devuelve todos los edificios hábitat compatibles con una especie o dragón.
   * @param {string|object} speciesOrDragonUid
   * @param {{ onlyWithSpace?: boolean }} [opts]
   * @returns {object[]}
   */
  getCompatibleHabitats(speciesOrDragonUid, { onlyWithSpace = true } = {}) {
    const state = stateStore.getState();
    if (!state?.buildings) return [];

    const species = resolveSpecies(speciesOrDragonUid);
    if (!species || !Array.isArray(species.elements)) return [];

    const result = [];
    for (const building of Object.values(state.buildings)) {
      if (!building || building.type !== 'habitat') continue;
      const habElement = building.elementId || building.defId;
      if (!species.elements.includes(habElement)) continue;
      if (onlyWithSpace && !this.canHabitatAcceptDragon(building.uid, species)) {
        continue;
      }
      result.push(building);
    }
    return result;
  },

  /**
   * Indica si un dragón participa actualmente en algún cruce activo o pendiente de recoger.
   * @param {string} dragonUid
   * @returns {boolean}
   */
  isDragonBusyBreeding(dragonUid) {
    if (!dragonUid) return false;
    const state = stateStore.getState();
    const buildings = state?.buildings || {};
    for (const building of Object.values(buildings)) {
      const job = building?.breedingJob;
      if (!job) continue;
      if (job.parentAUid === dragonUid || job.parentBUid === dragonUid) {
        return true;
      }
    }
    return false;
  },

  /**
   * Crea una nueva instancia de dragón y la coloca en un hábitat compatible o en el almacén.
   * @param {string} speciesId
   * @param {{ habitatUid?: string|null, customName?: string|null, registerCodex?: boolean }} [opts]
   * @returns {{ dragon: object|null, isNewSpecies: boolean }}
   */
  createDragonInstance(speciesId, { habitatUid = null, customName = null, registerCodex = true } = {}) {
    const state = stateStore.getState();
    const species = getSpeciesById(speciesId);
    if (!state || !species) {
      return { dragon: null, isNewSpecies: false };
    }

    const uid = nextDragonUid(state);
    const trimmedName = typeof customName === 'string' && customName.trim() ? customName.trim() : null;
    const placeInHabitat = Boolean(habitatUid) && this.canHabitatAcceptDragon(habitatUid, species);

    const dragon = {
      uid,
      speciesId,
      name: trimmedName || species.name,
      level: 1,
      feeds: 0,
      rank: 'C',
      wins: 0,
      habitatUid: placeInHabitat ? habitatUid : null,
      obtainedAt: Date.now(),
    };

    let isNewSpecies = false;

    stateStore.mutate((s) => {
      if (!s.dragons) s.dragons = {};
      s.dragons[uid] = dragon;

      if (placeInHabitat && s.buildings?.[habitatUid]) {
        if (!Array.isArray(s.buildings[habitatUid].dragonUids)) {
          s.buildings[habitatUid].dragonUids = [];
        }
        s.buildings[habitatUid].dragonUids.push(uid);
      } else {
        if (!Array.isArray(s.storageDragonUids)) {
          s.storageDragonUids = [];
        }
        s.storageDragonUids.push(uid);
      }

      if (registerCodex) {
        if (!s.codex) s.codex = { discoveredSpecies: [], claimedRewards: [] };
        if (!Array.isArray(s.codex.discoveredSpecies)) s.codex.discoveredSpecies = [];
        if (!s.codex.discoveredSpecies.includes(speciesId)) {
          s.codex.discoveredSpecies.push(speciesId);
          isNewSpecies = true;
        }
      }
    }, 'dragon:create');

    return {
      dragon: stateStore.getState().dragons[uid],
      isNewSpecies,
    };
  },

  /**
   * Alimenta a un dragón entre 1 y `times` raciones, subiendo de nivel cada 4 raciones.
   * @param {string} dragonUid
   * @param {number} [times=1]
   * @returns {object}
   */
  feedDragon(dragonUid, times = 1) {
    const state = stateStore.getState();
    const dragon = state?.dragons?.[dragonUid];
    if (!dragon) {
      return {
        ok: false,
        error: 'Dragón no encontrado',
        feedsUsed: 0,
        foodSpent: 0,
        leveledUp: false,
        evolved: false,
        oldLevel: 1,
        newLevel: 1,
        oldStage: 'baby',
        newStage: 'baby',
      };
    }

    const species = getSpeciesById(dragon.speciesId);
    if (!species) {
      return {
        ok: false,
        error: 'Especie no encontrada',
        feedsUsed: 0,
        foodSpent: 0,
        leveledUp: false,
        evolved: false,
        oldLevel: dragon.level || 1,
        newLevel: dragon.level || 1,
        oldStage: this.getDragonStage(dragon.level || 1),
        newStage: this.getDragonStage(dragon.level || 1),
      };
    }

    const oldLevel = Math.max(1, Number(dragon.level) || 1);
    const oldStage = this.getDragonStage(oldLevel);
    const maxLevel = this.getDragonMaxLevel(species);
    const requestedTimes = Math.floor(Number(times) || 0);

    if (requestedTimes <= 0) {
      return {
        ok: false,
        error: 'Cantidad de raciones inválida',
        feedsUsed: 0,
        foodSpent: 0,
        leveledUp: false,
        evolved: false,
        oldLevel,
        newLevel: oldLevel,
        oldStage,
        newStage: oldStage,
      };
    }

    if (oldLevel >= maxLevel) {
      return {
        ok: false,
        error: 'El dragón ya alcanzó su nivel máximo',
        feedsUsed: 0,
        foodSpent: 0,
        leveledUp: false,
        evolved: false,
        oldLevel,
        newLevel: oldLevel,
        oldStage,
        newStage: oldStage,
      };
    }

    const feedsPerLevel = ECONOMY_CONSTANTS?.FEEDS_PER_LEVEL ?? 4;
    let simLevel = oldLevel;
    let simFeeds = Math.max(0, Math.floor(Number(dragon.feeds) || 0));
    let availableFood = Math.max(0, Math.floor(Number(state.player?.food) || 0));
    let feedsUsed = 0;
    let foodSpent = 0;

    for (let i = 0; i < requestedTimes; i++) {
      if (simLevel >= maxLevel) break;
      const stepCost = getFoodCostPerFeed(simLevel, species.rarity);
      if (availableFood < stepCost) break;

      availableFood -= stepCost;
      foodSpent += stepCost;
      feedsUsed += 1;
      simFeeds += 1;

      if (simFeeds >= feedsPerLevel) {
        simLevel += 1;
        simFeeds = 0;
      }
    }

    if (feedsUsed === 0) {
      return {
        ok: false,
        error: 'Comida insuficiente',
        feedsUsed: 0,
        foodSpent: 0,
        leveledUp: false,
        evolved: false,
        oldLevel,
        newLevel: oldLevel,
        oldStage,
        newStage: oldStage,
      };
    }

    if (foodSpent > 0 && !EconomyEngine.spend({ food: foodSpent }, 'dragon:feed')) {
      return {
        ok: false,
        error: 'Comida insuficiente',
        feedsUsed: 0,
        foodSpent: 0,
        leveledUp: false,
        evolved: false,
        oldLevel,
        newLevel: oldLevel,
        oldStage,
        newStage: oldStage,
      };
    }

    const newLevel = simLevel;
    const newStage = this.getDragonStage(newLevel);
    const leveledUp = newLevel > oldLevel;
    const evolved = oldStage !== newStage;

    stateStore.mutate((s) => {
      const target = s.dragons[dragonUid];
      target.level = newLevel;
      target.feeds = simFeeds;
    }, 'dragon:feed');

    const updatedDragon = stateStore.getState().dragons[dragonUid];
    eventBus.emit('dragon:fed', {
      dragonUid,
      dragon: updatedDragon,
      feedsUsed,
      foodSpent,
      leveledUp,
      oldLevel,
      newLevel,
      evolved,
      oldStage,
      newStage,
    });

    return {
      ok: true,
      feedsUsed,
      foodSpent,
      leveledUp,
      evolved,
      oldLevel,
      newLevel,
      oldStage,
      newStage,
    };
  },

  /**
   * Asigna o traslada un dragón a un hábitat compatible con cupo libre.
   * @param {string} dragonUid
   * @param {string} habitatUid
   * @returns {{ ok: boolean, error?: string }}
   */
  assignDragonToHabitat(dragonUid, habitatUid) {
    const state = stateStore.getState();
    const dragon = state?.dragons?.[dragonUid];
    if (!dragon) {
      return { ok: false, error: 'Dragón no encontrado' };
    }

    const habitat = state?.buildings?.[habitatUid];
    if (!habitat || habitat.type !== 'habitat') {
      return { ok: false, error: 'Hábitat no válido' };
    }

    const prevHabitatUid = dragon.habitatUid || null;
    if (
      prevHabitatUid === habitatUid &&
      Array.isArray(habitat.dragonUids) &&
      habitat.dragonUids.includes(dragonUid)
    ) {
      return { ok: true };
    }

    if (!this.canHabitatAcceptDragon(habitatUid, dragonUid)) {
      const species = getSpeciesById(dragon.speciesId);
      const habElement = habitat.elementId || habitat.defId;
      const elemMatch = Boolean(species?.elements?.includes(habElement));
      return {
        ok: false,
        error: elemMatch ? 'El hábitat está lleno' : 'Elemento incompatible con este hábitat',
      };
    }

    stateStore.mutate((s) => {
      for (const b of Object.values(s.buildings || {})) {
        if (b && b.type === 'habitat' && Array.isArray(b.dragonUids)) {
          const idx = b.dragonUids.indexOf(dragonUid);
          if (idx >= 0) {
            b.dragonUids.splice(idx, 1);
          }
        }
      }

      if (Array.isArray(s.storageDragonUids)) {
        const sIdx = s.storageDragonUids.indexOf(dragonUid);
        if (sIdx >= 0) {
          s.storageDragonUids.splice(sIdx, 1);
        }
      }

      const targetHab = s.buildings[habitatUid];
      if (!Array.isArray(targetHab.dragonUids)) {
        targetHab.dragonUids = [];
      }
      if (!targetHab.dragonUids.includes(dragonUid)) {
        targetHab.dragonUids.push(dragonUid);
      }

      s.dragons[dragonUid].habitatUid = habitatUid;
    }, 'dragon:assign');

    eventBus.emit('dragon:assigned', {
      dragonUid,
      habitatUid,
      prevHabitatUid,
    });

    return { ok: true };
  },

  /**
   * Mueve un dragón a la Torre de Reserva (Almacén).
   * @param {string} dragonUid
   * @returns {{ ok: boolean, error?: string }}
   */
  moveDragonToStorage(dragonUid) {
    const state = stateStore.getState();
    const dragon = state?.dragons?.[dragonUid];
    if (!dragon) {
      return { ok: false, error: 'Dragón no encontrado' };
    }

    const prevHabitatUid = dragon.habitatUid || null;

    stateStore.mutate((s) => {
      for (const b of Object.values(s.buildings || {})) {
        if (b && b.type === 'habitat' && Array.isArray(b.dragonUids)) {
          const idx = b.dragonUids.indexOf(dragonUid);
          if (idx >= 0) {
            b.dragonUids.splice(idx, 1);
          }
        }
      }

      if (!Array.isArray(s.storageDragonUids)) {
        s.storageDragonUids = [];
      }
      if (!s.storageDragonUids.includes(dragonUid)) {
        s.storageDragonUids.push(dragonUid);
      }

      s.dragons[dragonUid].habitatUid = null;
    }, 'dragon:move_to_storage');

    eventBus.emit('dragon:assigned', {
      dragonUid,
      habitatUid: null,
      prevHabitatUid,
    });

    return { ok: true };
  },

  /**
   * Vende un dragón por Oro (bloqueado si cría activamente o es el último dragón).
   * @param {string} dragonUid
   * @returns {{ ok: boolean, goldGained: number, error?: string }}
   */
  sellDragon(dragonUid) {
    const state = stateStore.getState();
    const dragon = state?.dragons?.[dragonUid];
    if (!dragon) {
      return { ok: false, goldGained: 0, error: 'Dragón no encontrado' };
    }

    if (this.isDragonBusyBreeding(dragonUid)) {
      return { ok: false, goldGained: 0, error: 'El dragón está ocupado en crianza' };
    }

    const totalDragons = Object.keys(state.dragons || {}).length;
    if (totalDragons <= 1) {
      return { ok: false, goldGained: 0, error: 'No puedes vender tu último dragón' };
    }

    const species = getSpeciesById(dragon.speciesId);
    const level = Math.max(1, Number(dragon.level) || 1);
    const goldGained = Math.round((species?.sellGold || 75) * (1 + 0.15 * (level - 1)));

    stateStore.mutate((s) => {
      for (const b of Object.values(s.buildings || {})) {
        if (b && b.type === 'habitat' && Array.isArray(b.dragonUids)) {
          const idx = b.dragonUids.indexOf(dragonUid);
          if (idx >= 0) {
            b.dragonUids.splice(idx, 1);
          }
        }
      }

      if (Array.isArray(s.storageDragonUids)) {
        const sIdx = s.storageDragonUids.indexOf(dragonUid);
        if (sIdx >= 0) {
          s.storageDragonUids.splice(sIdx, 1);
        }
      }

      delete s.dragons[dragonUid];
    }, 'dragon:sell');

    EconomyEngine.grant({ gold: goldGained }, 'dragon:sell');

    return { ok: true, goldGained };
  },

  /**
   * Reclama la recompensa en Gemas de una especie descubierta en el Códice.
   * @param {string} speciesId
   * @returns {{ ok: boolean, gemsReward: number, error?: string }}
   */
  claimCodexReward(speciesId) {
    const state = stateStore.getState();
    const species = getSpeciesById(speciesId);
    if (!state || !species) {
      return { ok: false, gemsReward: 0, error: 'Especie no válida' };
    }

    const discovered = Array.isArray(state.codex?.discoveredSpecies)
      ? state.codex.discoveredSpecies
      : [];
    if (!discovered.includes(speciesId)) {
      return { ok: false, gemsReward: 0, error: 'Especie aún no descubierta' };
    }

    const claimed = Array.isArray(state.codex?.claimedRewards)
      ? state.codex.claimedRewards
      : [];
    if (claimed.includes(speciesId)) {
      return { ok: false, gemsReward: 0, error: 'Recompensa ya reclamada' };
    }

    const gemsReward = getRarityConfig(species.rarity)?.codexGems ?? 1;

    stateStore.mutate((s) => {
      if (!s.codex) s.codex = { discoveredSpecies: [], claimedRewards: [] };
      if (!Array.isArray(s.codex.claimedRewards)) s.codex.claimedRewards = [];
      s.codex.claimedRewards.push(speciesId);
    }, 'codex:claim');

    if (gemsReward > 0) {
      EconomyEngine.grant({ gems: gemsReward }, 'codex:reward');
    }

    return { ok: true, gemsReward };
  },

  /**
   * Retorna todas las instancias de dragones del jugador.
   * @returns {object[]}
   */
  getAllDragons() {
    const state = stateStore.getState();
    if (!state?.dragons) return [];
    return Object.values(state.dragons);
  },
};

export default DragonEngine;

/**
 * Motor de crianza genética y Torre de Incubación: cálculo de candidatos,
 * probabilidades, sistema pity, aceleración con gemas, transferencia de huevos,
 * eclosión y venta de huevos (PLAN_MAESTRO.md §5 y CONTRATO_MODULOS.md §3.2, §4).
 * Cero dependencias de DOM o Three.js.
 */

import { RARITIES, RARITY_ORDER, getRarityConfig } from '../data/rarities.js';
import { getSpeciesById, getAllSpecies } from '../data/dragons.js';
import { SPECIAL_BUILDINGS, getBuildingDef } from '../data/buildings.js';
import { ECONOMY_CONSTANTS, getGemSkipCost } from '../data/progression.js';
import { eventBus } from './EventBus.js';
import { stateStore } from './StateStore.js';
import { TimeManager } from './TimeManager.js';
import { EconomyEngine } from './EconomyEngine.js';
import { DragonEngine } from './DragonEngine.js';

let _jobCounter = 0;
let _eggCounter = 0;

function nextJobUid() {
  _jobCounter += 1;
  return `breed_${Date.now()}_${_jobCounter}`;
}

function nextEggUid(state) {
  const existing = new Set((state?.hatchery?.eggs || []).map((e) => e?.uid));
  let uid = '';
  do {
    _eggCounter += 1;
    uid = `egg_${Date.now()}_${_eggCounter}`;
  } while (existing.has(uid));
  return uid;
}

function uniqueElements(elemsA, elemsB) {
  const seen = new Set();
  const pool = [];
  for (const e of elemsA) {
    if (!seen.has(e)) {
      seen.add(e);
      pool.push(e);
    }
  }
  for (const e of elemsB) {
    if (!seen.has(e)) {
      seen.add(e);
      pool.push(e);
    }
  }
  return pool;
}

function haveSameElementSet(elemsA, elemsB) {
  const setA = new Set(elemsA);
  const setB = new Set(elemsB);
  if (setA.size !== setB.size) return false;
  for (const e of setA) {
    if (!setB.has(e)) return false;
  }
  return true;
}

function resolveBreedingCenterContext(state, centerUid) {
  let center = centerUid ? state?.buildings?.[centerUid] : null;
  if (center && center.type !== 'breeding') {
    center = null;
  }
  if (!center && !centerUid && state?.buildings) {
    let best = null;
    for (const b of Object.values(state.buildings)) {
      if (b && b.type === 'breeding') {
        if (!best || (Number(b.level) || 1) > (Number(best.level) || 1)) {
          best = b;
        }
      }
    }
    center = best;
  }

  const def =
    getBuildingDef('breeding', center?.defId || 'breeding_mountain') ||
    SPECIAL_BUILDINGS.breeding_mountain;
  const level = center ? Math.max(1, Number(center.level) || 1) : 1;
  const levelDef = def?.levels?.find((l) => l.level === level) || def?.levels?.[0] || {
    level: 1,
    maxRarity: 'VR',
    speedMult: 1.0,
  };

  return {
    center,
    centerLevel: level,
    centerLevelDef: levelDef,
    speedMult: Number(levelDef.speedMult) || 1,
  };
}

function resolveHatcherySpeedMult(state) {
  let hatchery = null;
  if (state?.buildings) {
    for (const b of Object.values(state.buildings)) {
      if (b && b.type === 'hatchery') {
        if (!hatchery || (Number(b.level) || 1) > (Number(hatchery.level) || 1)) {
          hatchery = b;
        }
      }
    }
  }
  const def = SPECIAL_BUILDINGS.hatchery;
  const level = hatchery ? Math.max(1, Number(hatchery.level) || 1) : 1;
  const levelDef = def?.levels?.find((l) => l.level === level) || def?.levels?.[0];
  return Number(levelDef?.speedMult) || 1;
}

function computeMaxRarityIndex(parentA, parentB, speciesA, speciesB, elementPool, centerLevel, centerLevelDef) {
  const lvA = Math.max(1, Number(parentA.level) || 1);
  const lvB = Math.max(1, Number(parentB.level) || 1);
  const avgLv = (lvA + lvB) / 2;

  const isQualifiedForL = (sp) =>
    (Array.isArray(sp.elements) && sp.elements.length >= 2) ||
    RARITY_ORDER.indexOf(sp.rarity) >= 3;

  let unlockedIdx = 2; // VR base
  if (avgLv >= 10 && centerLevel >= 2) {
    unlockedIdx = 3; // E
  }
  if (avgLv >= 15 && centerLevel >= 2 && isQualifiedForL(speciesA) && isQualifiedForL(speciesB)) {
    unlockedIdx = 4; // L
  }
  if (avgLv >= 20 && centerLevel >= 3 && elementPool.length >= 4) {
    unlockedIdx = 5; // H
  }

  const centerCapIdx = RARITY_ORDER.indexOf(centerLevelDef?.maxRarity || 'VR');
  const maxAllowedIdx = centerCapIdx >= 0 ? Math.min(unlockedIdx, centerCapIdx) : unlockedIdx;

  return {
    avgLv,
    maxRarityIdx: Math.max(2, maxAllowedIdx),
    maxRarity: RARITY_ORDER[Math.max(2, maxAllowedIdx)] || 'VR',
  };
}

export const BreedingEngine = {
  /**
   * Retorna todos los edificios centro de cría (`type === 'breeding'`) del jugador.
   * @returns {object[]}
   */
  getBreedingCenters() {
    const state = stateStore.getState();
    if (!state?.buildings) return [];
    return Object.values(state.buildings).filter((b) => b && b.type === 'breeding');
  },

  /**
   * Retorna los dragones elegibles para cría (Nivel >= 4 y no ocupados).
   * @returns {object[]}
   */
  getEligibleParents() {
    const state = stateStore.getState();
    if (!state?.dragons) return [];
    return Object.values(state.dragons).filter(
      (d) => d && (Number(d.level) || 1) >= 4 && !DragonEngine.isDragonBusyBreeding(d.uid)
    );
  },

  /**
   * Calcula las especies candidatas, pesos y probabilidades para un cruce (PLAN_MAESTRO.md §5.2).
   * @param {string} parentAUid
   * @param {string} parentBUid
   * @param {string|null} [centerUid=null]
   * @returns {Array<{ species: object, rarity: string, weight: number, chance: number, percent: number, breedMs: number, hatchMs: number }>}
   */
  getBreedCandidates(parentAUid, parentBUid, centerUid = null) {
    const state = stateStore.getState();
    if (!state || !parentAUid || !parentBUid || parentAUid === parentBUid) return [];

    const parentA = state.dragons?.[parentAUid];
    const parentB = state.dragons?.[parentBUid];
    if (!parentA || !parentB) return [];

    const speciesA = getSpeciesById(parentA.speciesId);
    const speciesB = getSpeciesById(parentB.speciesId);
    if (!speciesA || !speciesB) return [];

    const elementPool = uniqueElements(speciesA.elements, speciesB.elements);
    const poolSet = new Set(elementPool);
    const setA = new Set(speciesA.elements);
    const setB = new Set(speciesB.elements);
    const sameSets = haveSameElementSet(speciesA.elements, speciesB.elements);
    const differentPrimary = speciesA.elements[0] !== speciesB.elements[0];

    const { centerLevel, centerLevelDef, speedMult } = resolveBreedingCenterContext(state, centerUid);
    const hatcherySpeedMult = resolveHatcherySpeedMult(state);
    const { avgLv, maxRarityIdx } = computeMaxRarityIndex(
      parentA,
      parentB,
      speciesA,
      speciesB,
      elementPool,
      centerLevel,
      centerLevelDef
    );

    const pityL = Math.max(0, Number(state.player?.pity?.legendary) || 0);
    const pityH = Math.max(0, Number(state.player?.pity?.heroic) || 0);
    const threshL = ECONOMY_CONSTANTS?.PITY_THRESHOLDS?.legendary ?? 12;
    const threshH = ECONOMY_CONSTANTS?.PITY_THRESHOLDS?.heroic ?? 25;

    const matching = [];
    for (const sp of getAllSpecies()) {
      const rIdx = RARITY_ORDER.indexOf(sp.rarity);
      if (rIdx < 0 || rIdx > maxRarityIdx) continue;
      if (!sp.elements.every((el) => poolSet.has(el))) continue;

      if (sp.elements.length >= 2 && !sameSets) {
        const hasFromA = sp.elements.some((el) => setA.has(el));
        const hasFromB = sp.elements.some((el) => setB.has(el));
        if (!hasFromA || !hasFromB) continue;
      }

      matching.push(sp);
    }

    if (matching.length === 0) return [];

    const hasHCandidate = matching.some((sp) => sp.rarity === 'H');
    const hasLCandidate = matching.some((sp) => sp.rarity === 'L');
    const hardPityH = hasHCandidate && pityH >= threshH + 4;
    const hardPityL = !hardPityH && hasLCandidate && pityL >= threshL + 4;

    const entries = matching.map((sp) => {
      const rarityCfg = getRarityConfig(sp.rarity);
      const rIdx = RARITY_ORDER.indexOf(sp.rarity);
      let weight = Number(rarityCfg.breedWeight) || 1;

      if (sp.elements.length >= 2 && differentPrimary) {
        weight *= 1.6;
      }

      if (avgLv > 10 && rIdx >= 2) {
        weight *= 1 + 0.04 * (avgLv - 10);
      }

      if (sp.rarity === 'L' && pityL >= threshL) {
        const overL = pityL - threshL;
        weight *= 4 * Math.pow(3, Math.min(overL, 6));
      } else if (sp.rarity === 'H' && pityH >= threshH) {
        const overH = pityH - threshH;
        weight *= 4 * Math.pow(3, Math.min(overH, 6));
      }

      if (hardPityH && sp.rarity !== 'H') {
        weight = 0;
      } else if (hardPityL && sp.rarity !== 'L' && sp.rarity !== 'H') {
        weight = 0;
      }

      const breedMs = Math.round(rarityCfg.breedMs / speedMult);
      const hatchMs = Math.round(rarityCfg.hatchMs / hatcherySpeedMult);

      return {
        species: sp,
        rarity: sp.rarity,
        weight,
        chance: 0,
        percent: 0,
        breedMs,
        hatchMs,
      };
    });

    const totalWeight = entries.reduce((sum, item) => sum + item.weight, 0);
    if (totalWeight > 0) {
      for (const item of entries) {
        item.chance = item.weight / totalWeight;
        item.percent = Number((item.chance * 100).toFixed(2));
      }
    }

    entries.sort(
      (a, b) =>
        b.weight - a.weight ||
        RARITY_ORDER.indexOf(a.rarity) - RARITY_ORDER.indexOf(b.rarity) ||
        a.species.id.localeCompare(b.species.id)
    );

    return entries;
  },

  /**
   * Genera la vista previa completa de cruce para la interfaz de crianza.
   * @param {string} parentAUid
   * @param {string} parentBUid
   * @param {string|null} [centerUid=null]
   * @returns {object}
   */
  getBreedPreview(parentAUid, parentBUid, centerUid = null) {
    const state = stateStore.getState();
    const empty = {
      valid: false,
      reason: 'Selecciona dos progenitores distintos',
      candidates: [],
      elementPool: [],
      maxRarity: 'VR',
      minDurationMs: 0,
      maxDurationMs: 0,
    };

    if (!state || !parentAUid || !parentBUid) {
      return empty;
    }

    if (parentAUid === parentBUid) {
      return { ...empty, reason: 'Los progenitores deben ser dragones distintos' };
    }

    const parentA = state.dragons?.[parentAUid];
    const parentB = state.dragons?.[parentBUid];
    if (!parentA || !parentB) {
      return { ...empty, reason: 'Progenitor no encontrado' };
    }

    const speciesA = getSpeciesById(parentA.speciesId);
    const speciesB = getSpeciesById(parentB.speciesId);
    if (!speciesA || !speciesB) {
      return { ...empty, reason: 'Especie de progenitor no válida' };
    }

    const elementPool = uniqueElements(speciesA.elements, speciesB.elements);
    const { center, centerLevel, centerLevelDef } = resolveBreedingCenterContext(state, centerUid);
    const { maxRarity } = computeMaxRarityIndex(
      parentA,
      parentB,
      speciesA,
      speciesB,
      elementPool,
      centerLevel,
      centerLevelDef
    );

    const candidates = this.getBreedCandidates(parentAUid, parentBUid, centerUid);
    const minDurationMs = candidates.length > 0 ? Math.min(...candidates.map((c) => c.breedMs)) : 0;
    const maxDurationMs = candidates.length > 0 ? Math.max(...candidates.map((c) => c.breedMs)) : 0;

    if (centerUid && (!center || center.type !== 'breeding')) {
      return {
        valid: false,
        reason: 'Centro de cría no válido',
        candidates,
        elementPool,
        maxRarity,
        minDurationMs,
        maxDurationMs,
      };
    }

    if (centerUid && center?.breedingJob) {
      return {
        valid: false,
        reason: 'El centro de cría está ocupado',
        candidates,
        elementPool,
        maxRarity,
        minDurationMs,
        maxDurationMs,
      };
    }

    if (centerUid && center?.upgradeTimer) {
      return {
        valid: false,
        reason: 'El centro de cría se está mejorando',
        candidates,
        elementPool,
        maxRarity,
        minDurationMs,
        maxDurationMs,
      };
    }

    if ((Number(parentA.level) || 1) < 4 || (Number(parentB.level) || 1) < 4) {
      return {
        valid: false,
        reason: 'Ambos progenitores deben ser al menos Nivel 4',
        candidates,
        elementPool,
        maxRarity,
        minDurationMs,
        maxDurationMs,
      };
    }

    if (
      DragonEngine.isDragonBusyBreeding(parentAUid) ||
      DragonEngine.isDragonBusyBreeding(parentBUid)
    ) {
      return {
        valid: false,
        reason: 'Uno de los progenitores ya está en otro cruce',
        candidates,
        elementPool,
        maxRarity,
        minDurationMs,
        maxDurationMs,
      };
    }

    if (candidates.length === 0) {
      return {
        valid: false,
        reason: 'No hay especies compatibles para este cruce',
        candidates: [],
        elementPool,
        maxRarity,
        minDurationMs: 0,
        maxDurationMs: 0,
      };
    }

    return {
      valid: true,
      candidates,
      elementPool,
      maxRarity,
      minDurationMs,
      maxDurationMs,
    };
  },

  /**
   * Inicia una crianza genética en un centro libre sorteando el resultado al inicio.
   * @param {string} centerUid
   * @param {string} parentAUid
   * @param {string} parentBUid
   * @param {{ rng?: () => number }} [opts]
   * @returns {{ ok: boolean, breedingJob?: object, error?: string }}
   */
  startBreeding(centerUid, parentAUid, parentBUid, { rng = Math.random } = {}) {
    const state = stateStore.getState();
    const center = state?.buildings?.[centerUid];
    if (!center || center.type !== 'breeding') {
      return { ok: false, error: 'Centro de cría no válido' };
    }
    if (center.breedingJob) {
      return { ok: false, error: 'El centro de cría ya tiene una crianza activa' };
    }
    if (center.upgradeTimer) {
      return { ok: false, error: 'El centro de cría se está mejorando' };
    }

    if (!parentAUid || !parentBUid || parentAUid === parentBUid) {
      return { ok: false, error: 'Los progenitores deben ser dragones distintos' };
    }

    const parentA = state.dragons?.[parentAUid];
    const parentB = state.dragons?.[parentBUid];
    if (!parentA || !parentB) {
      return { ok: false, error: 'Progenitor no encontrado' };
    }
    if ((Number(parentA.level) || 1) < 4 || (Number(parentB.level) || 1) < 4) {
      return { ok: false, error: 'Ambos progenitores deben ser Nivel 4 o superior' };
    }
    if (
      DragonEngine.isDragonBusyBreeding(parentAUid) ||
      DragonEngine.isDragonBusyBreeding(parentBUid)
    ) {
      return { ok: false, error: 'Uno de los progenitores ya está ocupado en crianza' };
    }

    const candidates = this.getBreedCandidates(parentAUid, parentBUid, centerUid);
    if (candidates.length === 0) {
      return { ok: false, error: 'No hay especies compatibles para este cruce' };
    }

    const totalWeight = candidates.reduce((sum, c) => sum + c.weight, 0);
    if (totalWeight <= 0) {
      return { ok: false, error: 'Sin candidatos válidos ponderados' };
    }

    const rawRoll = typeof rng === 'function' ? Number(rng()) : Math.random();
    const clampedRoll = Number.isFinite(rawRoll)
      ? Math.min(0.999999999999, Math.max(0, rawRoll))
      : Math.random();
    const target = clampedRoll * totalWeight;

    let chosen = candidates[candidates.length - 1];
    let accum = 0;
    for (const candidate of candidates) {
      if (candidate.weight <= 0) continue;
      accum += candidate.weight;
      if (target < accum) {
        chosen = candidate;
        break;
      }
    }

    const { speedMult } = resolveBreedingCenterContext(state, centerUid);
    const rarityCfg = getRarityConfig(chosen.rarity);
    const durationMs = Math.round(rarityCfg.breedMs / speedMult);

    const hasLegendaryCandidate = candidates.some((c) => c.rarity === 'L');
    const hasHeroicCandidate = candidates.some((c) => c.rarity === 'H');

    const breedingJob = {
      jobUid: nextJobUid(),
      parentAUid,
      parentBUid,
      resultSpeciesId: chosen.species.id,
      ...TimeManager.createTimer(durationMs),
      notified: false,
    };

    stateStore.mutate((s) => {
      s.buildings[centerUid].breedingJob = breedingJob;

      if (!s.player.pity) {
        s.player.pity = { legendary: 0, heroic: 0 };
      }
      if (hasLegendaryCandidate) {
        if (chosen.rarity === 'L' || chosen.rarity === 'H') {
          s.player.pity.legendary = 0;
        } else {
          s.player.pity.legendary = (Number(s.player.pity.legendary) || 0) + 1;
        }
      }
      if (hasHeroicCandidate) {
        if (chosen.rarity === 'H') {
          s.player.pity.heroic = 0;
        } else {
          s.player.pity.heroic = (Number(s.player.pity.heroic) || 0) + 1;
        }
      }
    }, 'breeding:start');

    const savedJob = stateStore.getState().buildings[centerUid].breedingJob;
    eventBus.emit('breeding:started', {
      centerUid,
      breedingJob: savedJob,
    });

    return { ok: true, breedingJob: savedJob };
  },

  /**
   * Acelera una crianza activa gastando gemas (gratis si < 120000 ms).
   * @param {string} centerUid
   * @returns {{ ok: boolean, costGems?: number, error?: string }}
   */
  skipBreedingWithGems(centerUid) {
    const state = stateStore.getState();
    const center = state?.buildings?.[centerUid];
    if (!center || center.type !== 'breeding' || !center.breedingJob) {
      return { ok: false, error: 'No hay crianza activa en este centro' };
    }

    const remainingMs = TimeManager.getRemainingMs(center.breedingJob);
    const costGems = getGemSkipCost(remainingMs);

    if (costGems > 0 && !EconomyEngine.canAfford({ gems: costGems })) {
      return { ok: false, costGems, error: 'Gemas insuficientes' };
    }

    if (costGems > 0 && !EconomyEngine.spend({ gems: costGems }, 'breeding:skip_gems')) {
      return { ok: false, costGems, error: 'Gemas insuficientes' };
    }

    const now = Date.now();
    stateStore.mutate((s) => {
      const job = s.buildings[centerUid].breedingJob;
      job.endsAt = now;
      job.notified = true;
    }, 'breeding:skip');

    eventBus.emit('time:timer_completed', {
      kind: 'breeding',
      targetUid: centerUid,
    });

    return { ok: true, costGems };
  },

  /**
   * Recoge el huevo de una crianza terminada y lo coloca en la Torre de Incubación.
   * @param {string} centerUid
   * @returns {{ ok: boolean, egg?: object, error?: string }}
   */
  collectEggToHatchery(centerUid) {
    const state = stateStore.getState();
    const center = state?.buildings?.[centerUid];
    if (!center || center.type !== 'breeding' || !center.breedingJob) {
      return { ok: false, error: 'No hay huevo listo para recoger' };
    }

    const job = center.breedingJob;
    if (!TimeManager.isFinished(job)) {
      return { ok: false, error: 'La crianza aún no ha terminado' };
    }

    const maxSlots = Math.max(1, Number(state.hatchery?.maxSlots) || 1);
    const currentEggs = Array.isArray(state.hatchery?.eggs) ? state.hatchery.eggs : [];
    if (currentEggs.length >= maxSlots) {
      return { ok: false, error: 'La Torre de Incubación está llena' };
    }

    const species = getSpeciesById(job.resultSpeciesId);
    if (!species) {
      return { ok: false, error: 'Especie resultante no válida' };
    }

    const rarityCfg = getRarityConfig(species.rarity);
    const hatcherySpeedMult = resolveHatcherySpeedMult(state);
    const hatchMs = Math.round(rarityCfg.hatchMs / hatcherySpeedMult);

    const egg = {
      uid: nextEggUid(state),
      speciesId: job.resultSpeciesId,
      parentAUid: job.parentAUid,
      parentBUid: job.parentBUid,
      ...TimeManager.createTimer(hatchMs),
      notified: false,
    };

    stateStore.mutate((s) => {
      if (!s.hatchery) s.hatchery = { maxSlots: 1, eggs: [] };
      if (!Array.isArray(s.hatchery.eggs)) s.hatchery.eggs = [];
      s.hatchery.eggs.push(egg);
      s.buildings[centerUid].breedingJob = null;
    }, 'breeding:collect_egg');

    eventBus.emit('egg:moved_to_hatchery', {
      egg,
      centerUid,
    });

    return { ok: true, egg };
  },

  /**
   * Acelera la incubación de un huevo gastando gemas (gratis si < 120000 ms).
   * @param {string} eggUid
   * @returns {{ ok: boolean, costGems?: number, error?: string }}
   */
  skipEggWithGems(eggUid) {
    const state = stateStore.getState();
    const eggs = Array.isArray(state?.hatchery?.eggs) ? state.hatchery.eggs : [];
    const egg = eggs.find((e) => e && e.uid === eggUid);
    if (!egg) {
      return { ok: false, error: 'Huevo no encontrado en la incubadora' };
    }

    const remainingMs = TimeManager.getRemainingMs(egg);
    const costGems = getGemSkipCost(remainingMs);

    if (costGems > 0 && !EconomyEngine.canAfford({ gems: costGems })) {
      return { ok: false, costGems, error: 'Gemas insuficientes' };
    }

    if (costGems > 0 && !EconomyEngine.spend({ gems: costGems }, 'hatchery:skip_egg')) {
      return { ok: false, costGems, error: 'Gemas insuficientes' };
    }

    const now = Date.now();
    stateStore.mutate((s) => {
      const target = s.hatchery.eggs.find((e) => e && e.uid === eggUid);
      if (target) {
        target.endsAt = now;
        target.notified = true;
      }
    }, 'hatchery:skip_egg');

    eventBus.emit('time:timer_completed', {
      kind: 'egg',
      targetUid: eggUid,
    });

    return { ok: true, costGems };
  },

  /**
   * Eclosiona un huevo listo y coloca el dragón en un hábitat compatible o en el almacén.
   * @param {string} eggUid
   * @param {string|null} [targetHabitatUid=null]
   * @returns {{ ok: boolean, dragon?: object, isNewSpecies?: boolean, xpGained?: number, error?: string }}
   */
  hatchEgg(eggUid, targetHabitatUid = null) {
    const state = stateStore.getState();
    const eggs = Array.isArray(state?.hatchery?.eggs) ? state.hatchery.eggs : [];
    const egg = eggs.find((e) => e && e.uid === eggUid);
    if (!egg) {
      return { ok: false, error: 'Huevo no encontrado en la incubadora' };
    }

    if (!TimeManager.isFinished(egg)) {
      return { ok: false, error: 'El huevo aún está incubándose' };
    }

    const species = getSpeciesById(egg.speciesId);
    if (!species) {
      return { ok: false, error: 'Especie del huevo no válida' };
    }

    if (targetHabitatUid !== null && targetHabitatUid !== undefined) {
      if (!DragonEngine.canHabitatAcceptDragon(targetHabitatUid, egg.speciesId)) {
        return { ok: false, error: 'El hábitat seleccionado no acepta este dragón o está lleno' };
      }
    }

    stateStore.mutate((s) => {
      const idx = s.hatchery.eggs.findIndex((e) => e && e.uid === eggUid);
      if (idx >= 0) {
        s.hatchery.eggs.splice(idx, 1);
      }
    }, 'hatchery:remove_egg');

    const { dragon, isNewSpecies } = DragonEngine.createDragonInstance(egg.speciesId, {
      habitatUid: targetHabitatUid,
    });

    const xpGained = getRarityConfig(species.rarity)?.hatchXp ?? 40;
    if (xpGained > 0) {
      EconomyEngine.addXp(xpGained);
    }

    eventBus.emit('egg:hatched', {
      dragon,
      isNewSpecies,
      xpGained,
      targetHabitatUid,
    });

    return {
      ok: true,
      dragon,
      isNewSpecies,
      xpGained,
    };
  },

  /**
   * Vende un huevo de la Torre de Incubación por el 50% de su valor base (mínimo 25 Oro).
   * @param {string} eggUid
   * @returns {{ ok: boolean, goldGained?: number, error?: string }}
   */
  sellEgg(eggUid) {
    const state = stateStore.getState();
    const eggs = Array.isArray(state?.hatchery?.eggs) ? state.hatchery.eggs : [];
    const egg = eggs.find((e) => e && e.uid === eggUid);
    if (!egg) {
      return { ok: false, error: 'Huevo no encontrado en la incubadora' };
    }

    const species = getSpeciesById(egg.speciesId);
    const goldGained = Math.max(25, Math.round(((species?.sellGold) || 75) * 0.5));

    stateStore.mutate((s) => {
      const idx = s.hatchery.eggs.findIndex((e) => e && e.uid === eggUid);
      if (idx >= 0) {
        s.hatchery.eggs.splice(idx, 1);
      }
    }, 'hatchery:sell_egg');

    EconomyEngine.grant({ gold: goldGained }, 'hatchery:sell_egg');

    return { ok: true, goldGained };
  },

  /**
   * Desbloquea el siguiente slot de la Torre de Incubación (hasta 4 slots).
   * @returns {{ ok: boolean, maxSlots?: number, costGems?: number, error?: string }}
   */
  unlockHatcherySlot() {
    const state = stateStore.getState();
    if (!state) {
      return { ok: false, error: 'Estado no inicializado' };
    }

    const slotCosts = ECONOMY_CONSTANTS?.HATCHERY_SLOT_COSTS ?? [0, 15, 45, 90];
    const currentMax = Math.max(1, Number(state.hatchery?.maxSlots) || 1);
    if (currentMax >= slotCosts.length) {
      return {
        ok: false,
        maxSlots: currentMax,
        error: 'Ya desbloqueaste todos los slots de la incubadora',
      };
    }

    const costGems = Math.max(0, Number(slotCosts[currentMax]) || 0);
    if (costGems > 0 && !EconomyEngine.canAfford({ gems: costGems })) {
      return { ok: false, maxSlots: currentMax, costGems, error: 'Gemas insuficientes' };
    }

    if (costGems > 0 && !EconomyEngine.spend({ gems: costGems }, 'hatchery:unlock_slot')) {
      return { ok: false, maxSlots: currentMax, costGems, error: 'Gemas insuficientes' };
    }

    const nextMax = currentMax + 1;
    stateStore.mutate((s) => {
      if (!s.hatchery) s.hatchery = { maxSlots: 1, eggs: [] };
      s.hatchery.maxSlots = nextMax;
    }, 'hatchery:unlock_slot');

    return { ok: true, maxSlots: nextMax, costGems };
  },

  /**
   * Devuelve el estado actual de ocupación y desbloqueo de la Torre de Incubación.
   * @returns {{ maxSlots: number, eggs: object[], freeSlots: number, nextSlotGemCost: number|null, readyCount: number }}
   */
  getHatcheryStatus() {
    const state = stateStore.getState();
    const maxSlots = Math.max(1, Number(state?.hatchery?.maxSlots) || 1);
    const eggs = Array.isArray(state?.hatchery?.eggs) ? state.hatchery.eggs : [];
    const freeSlots = Math.max(0, maxSlots - eggs.length);
    const slotCosts = ECONOMY_CONSTANTS?.HATCHERY_SLOT_COSTS ?? [0, 15, 45, 90];
    const nextSlotGemCost = maxSlots < slotCosts.length ? slotCosts[maxSlots] : null;
    const readyCount = eggs.filter((e) => TimeManager.isFinished(e)).length;

    return {
      maxSlots,
      eggs,
      freeSlots,
      nextSlotGemCost,
      readyCount,
    };
  },
};

export default BreedingEngine;

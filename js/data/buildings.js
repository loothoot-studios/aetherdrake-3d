/**
 * Definiciones de Hábitats, Granjas, Edificios Especiales y Obstáculos
 * para AETHERDRAKE: Islas del Éter (PLAN_MAESTRO.md §4 y CONTRATO_MODULOS.md §3.1).
 */

import { ELEMENTS } from './elements.js';

export const HABITAT_DEFS = Object.freeze({
  tierra: Object.freeze({
    id: 'tierra',
    type: 'habitat',
    elementId: 'tierra',
    name: `Hábitat de ${ELEMENTS.tierra.name}`,
    w: 3,
    h: 3,
    unlockLevel: ELEMENTS.tierra.unlockLevel,
    ambientGoldPerMin: 12,
    levels: Object.freeze([
      Object.freeze({ level: 1, costGold: 150, buildXp: 30, maxDragons: 2, maxGoldCap: 1500, reqPlayerLevel: 1, upgradeDurationMs: 0 }),
      Object.freeze({ level: 2, costGold: 750, buildXp: 120, maxDragons: 3, maxGoldCap: 3750, reqPlayerLevel: 10, upgradeDurationMs: 60 * 1000 }),
      Object.freeze({ level: 3, costGold: 3000, buildXp: 380, maxDragons: 4, maxGoldCap: 8250, reqPlayerLevel: 20, upgradeDurationMs: 3 * 60 * 1000 }),
    ]),
  }),
  fuego: Object.freeze({
    id: 'fuego',
    type: 'habitat',
    elementId: 'fuego',
    name: `Hábitat de ${ELEMENTS.fuego.name}`,
    w: 3,
    h: 3,
    unlockLevel: ELEMENTS.fuego.unlockLevel,
    ambientGoldPerMin: 16,
    levels: Object.freeze([
      Object.freeze({ level: 1, costGold: 220, buildXp: 45, maxDragons: 2, maxGoldCap: 2000, reqPlayerLevel: 1, upgradeDurationMs: 0 }),
      Object.freeze({ level: 2, costGold: 1100, buildXp: 170, maxDragons: 3, maxGoldCap: 5000, reqPlayerLevel: 10, upgradeDurationMs: 90 * 1000 }),
      Object.freeze({ level: 3, costGold: 4400, buildXp: 520, maxDragons: 4, maxGoldCap: 11000, reqPlayerLevel: 20, upgradeDurationMs: 4 * 60 * 1000 }),
    ]),
  }),
  agua: Object.freeze({
    id: 'agua',
    type: 'habitat',
    elementId: 'agua',
    name: `Hábitat de ${ELEMENTS.agua.name}`,
    w: 3,
    h: 3,
    unlockLevel: ELEMENTS.agua.unlockLevel,
    ambientGoldPerMin: 22,
    levels: Object.freeze([
      Object.freeze({ level: 1, costGold: 450, buildXp: 85, maxDragons: 2, maxGoldCap: 3000, reqPlayerLevel: 2, upgradeDurationMs: 0 }),
      Object.freeze({ level: 2, costGold: 2000, buildXp: 280, maxDragons: 3, maxGoldCap: 7500, reqPlayerLevel: 10, upgradeDurationMs: 2 * 60 * 1000 }),
      Object.freeze({ level: 3, costGold: 8000, buildXp: 850, maxDragons: 4, maxGoldCap: 16500, reqPlayerLevel: 20, upgradeDurationMs: 5 * 60 * 1000 }),
    ]),
  }),
  natura: Object.freeze({
    id: 'natura',
    type: 'habitat',
    elementId: 'natura',
    name: `Hábitat de ${ELEMENTS.natura.name}`,
    w: 3,
    h: 3,
    unlockLevel: ELEMENTS.natura.unlockLevel,
    ambientGoldPerMin: 30,
    levels: Object.freeze([
      Object.freeze({ level: 1, costGold: 1100, buildXp: 160, maxDragons: 2, maxGoldCap: 4500, reqPlayerLevel: 4, upgradeDurationMs: 0 }),
      Object.freeze({ level: 2, costGold: 4500, buildXp: 500, maxDragons: 3, maxGoldCap: 11250, reqPlayerLevel: 10, upgradeDurationMs: 3 * 60 * 1000 }),
      Object.freeze({ level: 3, costGold: 16000, buildXp: 1400, maxDragons: 4, maxGoldCap: 24750, reqPlayerLevel: 20, upgradeDurationMs: 8 * 60 * 1000 }),
    ]),
  }),
  rayo: Object.freeze({
    id: 'rayo',
    type: 'habitat',
    elementId: 'rayo',
    name: `Hábitat de ${ELEMENTS.rayo.name}`,
    w: 3,
    h: 3,
    unlockLevel: ELEMENTS.rayo.unlockLevel,
    ambientGoldPerMin: 42,
    levels: Object.freeze([
      Object.freeze({ level: 1, costGold: 2800, buildXp: 320, maxDragons: 2, maxGoldCap: 6500, reqPlayerLevel: 7, upgradeDurationMs: 0 }),
      Object.freeze({ level: 2, costGold: 10500, buildXp: 900, maxDragons: 3, maxGoldCap: 16250, reqPlayerLevel: 10, upgradeDurationMs: 4 * 60 * 1000 }),
      Object.freeze({ level: 3, costGold: 36000, buildXp: 2400, maxDragons: 4, maxGoldCap: 35750, reqPlayerLevel: 20, upgradeDurationMs: 10 * 60 * 1000 }),
    ]),
  }),
  hielo: Object.freeze({
    id: 'hielo',
    type: 'habitat',
    elementId: 'hielo',
    name: `Hábitat de ${ELEMENTS.hielo.name}`,
    w: 3,
    h: 3,
    unlockLevel: ELEMENTS.hielo.unlockLevel,
    ambientGoldPerMin: 58,
    levels: Object.freeze([
      Object.freeze({ level: 1, costGold: 6500, buildXp: 600, maxDragons: 2, maxGoldCap: 9000, reqPlayerLevel: 11, upgradeDurationMs: 0 }),
      Object.freeze({ level: 2, costGold: 24000, buildXp: 1600, maxDragons: 3, maxGoldCap: 22500, reqPlayerLevel: 11, upgradeDurationMs: 6 * 60 * 1000 }),
      Object.freeze({ level: 3, costGold: 80000, buildXp: 4200, maxDragons: 4, maxGoldCap: 49500, reqPlayerLevel: 20, upgradeDurationMs: 15 * 60 * 1000 }),
    ]),
  }),
  metal: Object.freeze({
    id: 'metal',
    type: 'habitat',
    elementId: 'metal',
    name: `Hábitat de ${ELEMENTS.metal.name}`,
    w: 3,
    h: 3,
    unlockLevel: ELEMENTS.metal.unlockLevel,
    ambientGoldPerMin: 80,
    levels: Object.freeze([
      Object.freeze({ level: 1, costGold: 14000, buildXp: 1100, maxDragons: 2, maxGoldCap: 12000, reqPlayerLevel: 15, upgradeDurationMs: 0 }),
      Object.freeze({ level: 2, costGold: 50000, buildXp: 2800, maxDragons: 3, maxGoldCap: 30000, reqPlayerLevel: 15, upgradeDurationMs: 10 * 60 * 1000 }),
      Object.freeze({ level: 3, costGold: 165000, buildXp: 7200, maxDragons: 4, maxGoldCap: 66000, reqPlayerLevel: 20, upgradeDurationMs: 25 * 60 * 1000 }),
    ]),
  }),
  eter: Object.freeze({
    id: 'eter',
    type: 'habitat',
    elementId: 'eter',
    name: `Hábitat de ${ELEMENTS.eter.name}`,
    w: 3,
    h: 3,
    unlockLevel: ELEMENTS.eter.unlockLevel,
    ambientGoldPerMin: 115,
    levels: Object.freeze([
      Object.freeze({ level: 1, costGold: 32000, buildXp: 2200, maxDragons: 2, maxGoldCap: 15000, reqPlayerLevel: 20, upgradeDurationMs: 0 }),
      Object.freeze({ level: 2, costGold: 110000, buildXp: 5200, maxDragons: 3, maxGoldCap: 37500, reqPlayerLevel: 20, upgradeDurationMs: 15 * 60 * 1000 }),
      Object.freeze({ level: 3, costGold: 350000, buildXp: 13000, maxDragons: 4, maxGoldCap: 82500, reqPlayerLevel: 20, upgradeDurationMs: 40 * 60 * 1000 }),
    ]),
  }),
});

export const FARM_RECIPES = Object.freeze({
  brote: Object.freeze({
    id: 'brote',
    name: 'Brote Etéreo',
    unlockLevel: 1,
    costGold: 50,
    durationMs: 30 * 1000,
    foodYield: 25,
    xp: 8,
  }),
  baya: Object.freeze({
    id: 'baya',
    name: 'Baya Solar',
    unlockLevel: 1,
    costGold: 250,
    durationMs: 5 * 60 * 1000,
    foodYield: 135,
    xp: 25,
  }),
  raiz: Object.freeze({
    id: 'raiz',
    name: 'Raíz de Basalto',
    unlockLevel: 4,
    costGold: 1500,
    durationMs: 30 * 60 * 1000,
    foodYield: 820,
    xp: 90,
  }),
  flor: Object.freeze({
    id: 'flor',
    name: 'Flor de Bruma',
    unlockLevel: 8,
    costGold: 8500,
    durationMs: 2 * 60 * 60 * 1000,
    foodYield: 4800,
    xp: 320,
  }),
  fruto: Object.freeze({
    id: 'fruto',
    name: 'Fruto del Nexo',
    unlockLevel: 14,
    costGold: 45000,
    durationMs: 6 * 60 * 60 * 1000,
    foodYield: 26000,
    xp: 1100,
  }),
  ambrosia: Object.freeze({
    id: 'ambrosia',
    name: 'Ambrosía Celeste',
    unlockLevel: 22,
    costGold: 220000,
    durationMs: 12 * 60 * 60 * 1000,
    foodYield: 130000,
    xp: 3800,
  }),
});

export const SPECIAL_BUILDINGS = Object.freeze({
  farm: Object.freeze({
    id: 'farm',
    type: 'farm',
    name: 'Granja Etérea',
    w: 2,
    h: 2,
    unlockLevel: 1,
    levels: Object.freeze([
      Object.freeze({ level: 1, costGold: 100, buildXp: 25, yieldMult: 1.0, reqPlayerLevel: 1, upgradeDurationMs: 0 }),
      Object.freeze({ level: 2, costGold: 600, buildXp: 90, yieldMult: 1.25, reqPlayerLevel: 2, upgradeDurationMs: 60 * 1000 }),
      Object.freeze({ level: 3, costGold: 2500, buildXp: 260, yieldMult: 1.5, reqPlayerLevel: 6, upgradeDurationMs: 3 * 60 * 1000 }),
    ]),
  }),
  breeding_mountain: Object.freeze({
    id: 'breeding_mountain',
    type: 'breeding',
    name: 'Montaña de Cría',
    w: 3,
    h: 3,
    unlockLevel: 4,
    levels: Object.freeze([
      Object.freeze({ level: 1, costGold: 500, buildXp: 100, maxRarity: 'VR', speedMult: 1.0, reqPlayerLevel: 4, upgradeDurationMs: 0 }),
      Object.freeze({ level: 2, costGold: 15000, buildXp: 600, maxRarity: 'L', speedMult: 1.15, reqPlayerLevel: 15, upgradeDurationMs: 5 * 60 * 1000 }),
      Object.freeze({ level: 3, costGold: 85000, buildXp: 2200, maxRarity: 'H', speedMult: 1.3, reqPlayerLevel: 25, upgradeDurationMs: 15 * 60 * 1000 }),
    ]),
  }),
  hatchery: Object.freeze({
    id: 'hatchery',
    type: 'hatchery',
    name: 'Torre de Incubación',
    w: 2,
    h: 2,
    unlockLevel: 1,
    slotGemCosts: Object.freeze([0, 15, 45, 90]),
    levels: Object.freeze([
      Object.freeze({ level: 1, costGold: 150, buildXp: 35, baseSlots: 1, speedMult: 1.0, reqPlayerLevel: 1, upgradeDurationMs: 0 }),
      Object.freeze({ level: 2, costGold: 3000, buildXp: 250, baseSlots: 2, speedMult: 1.1, reqPlayerLevel: 8, upgradeDurationMs: 2 * 60 * 1000 }),
      Object.freeze({ level: 3, costGold: 18000, buildXp: 900, baseSlots: 3, speedMult: 1.25, reqPlayerLevel: 16, upgradeDurationMs: 6 * 60 * 1000 }),
    ]),
  }),
});

export const OBSTACLE_DEFS = Object.freeze({
  tree_alba: Object.freeze({
    id: 'tree_alba',
    name: 'Árbol Celeste',
    w: 1,
    h: 1,
    clearCostGold: 75,
    clearDurationMs: 10 * 1000,
    clearXp: 15,
  }),
  rock_alba: Object.freeze({
    id: 'rock_alba',
    name: 'Roca Caliza',
    w: 1,
    h: 1,
    clearCostGold: 150,
    clearDurationMs: 30 * 1000,
    clearXp: 30,
  }),
  crystal_alba: Object.freeze({
    id: 'crystal_alba',
    name: 'Cristal Corrupto',
    w: 1,
    h: 1,
    clearCostGold: 400,
    clearDurationMs: 2 * 60 * 1000,
    clearXp: 75,
  }),
});

/**
 * Obtiene la definición de un hábitat por elementId o prefijo 'hab_<elem>'.
 * @param {string} elementOrId
 * @returns {object|null}
 */
export function getHabitatDef(elementOrId) {
  if (!elementOrId || typeof elementOrId !== 'string') return null;
  const key = elementOrId.startsWith('hab_') ? elementOrId.slice(4) : elementOrId;
  return HABITAT_DEFS[key] ?? null;
}

/**
 * Obtiene la definición de cualquier edificio u obstáculo según su tipo y defId.
 * @param {string} type
 * @param {string} [defId]
 * @returns {object|null}
 */
export function getBuildingDef(type, defId) {
  if (type === 'habitat') {
    return getHabitatDef(defId);
  }
  if (type === 'obstacle') {
    return OBSTACLE_DEFS[defId] ?? null;
  }
  if (defId && SPECIAL_BUILDINGS[defId]) {
    return SPECIAL_BUILDINGS[defId];
  }
  if (type && SPECIAL_BUILDINGS[type]) {
    return SPECIAL_BUILDINGS[type];
  }
  if (type === 'breeding') {
    return SPECIAL_BUILDINGS.breeding_mountain;
  }
  if (!defId && type) {
    return HABITAT_DEFS[type] ?? SPECIAL_BUILDINGS[type] ?? OBSTACLE_DEFS[type] ?? null;
  }
  return null;
}

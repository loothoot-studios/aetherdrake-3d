/**
 * Curvas de progresión, límites por nivel, Ligas de Arena, Campaña 3v3
 * y constantes económicas centrales de AETHERDRAKE: Islas del Éter (PLAN_MAESTRO.md §4 y §6).
 */

import { ELEMENTS } from './elements.js';
import { getRarityConfig } from './rarities.js';
import { ISLAND_DEFS } from './islands.js';

export const ECONOMY_CONSTANTS = Object.freeze({
  ARENA_MAX_ENERGY: 6,
  ARENA_REGEN_MS: 1200000,
  FREE_SKIP_THRESHOLD_MS: 120000,
  OFFLINE_MODAL_MIN_MS: 60000,
  FEEDS_PER_LEVEL: 4,
  GOLD_LEVEL_GROWTH: 0.14,
  STAB_MULT: 1.15,
  CRIT_MULT: 1.5,
  BASE_CRIT_CHANCE: 0.08,
  RAYO_CRIT_CHANCE: 0.14,
  HATCHERY_SLOT_COSTS: Object.freeze([0, 15, 45, 90]),
  BREEDING_TREE_UNLOCK_LEVEL: 12,
  BREEDING_TREE_COST_GEMS: 60,
  DAILY_STREAK_GEMS: Object.freeze([1, 2, 2, 3, 3, 3, 4]),
  RANK_BONUSES: Object.freeze({
    C: 1.00,
    B: 1.05,
    A: 1.12,
    S: 1.20,
    'S+': 1.28,
  }),
  PITY_THRESHOLDS: Object.freeze({
    legendary: 12,
    heroic: 25,
  }),
});

export const PLAYER_UNLOCKS = Object.freeze([
  Object.freeze({
    level: 1,
    title: 'Isla Alba, Tierra, Fuego, Montaña de Cría, Incubadora (1 slot)',
    unlocks: Object.freeze(['isla_alba', 'elem:tierra', 'elem:fuego', 'breeding_mountain', 'hatchery']),
    elements: Object.freeze([ELEMENTS.tierra.id, ELEMENTS.fuego.id]),
    islands: Object.freeze([ISLAND_DEFS.isla_alba.id]),
    maxHabitats: 3,
    maxFarms: 2,
  }),
  Object.freeze({
    level: 2,
    title: 'Elemento Agua, Campaña Cap. 1',
    unlocks: Object.freeze(['elem:agua', 'campaign:cap_1']),
    elements: Object.freeze([ELEMENTS.agua.id]),
    islands: Object.freeze([]),
    maxHabitats: 4,
    maxFarms: 2,
  }),
  Object.freeze({
    level: 4,
    title: 'Elemento Natura, Desbloqueo de Crianza (dragones Nv. 4+)',
    unlocks: Object.freeze(['elem:natura', 'feature:breeding']),
    elements: Object.freeze([ELEMENTS.natura.id]),
    islands: Object.freeze([]),
    maxHabitats: 6,
    maxFarms: 3,
  }),
  Object.freeze({
    level: 5,
    title: 'Isla Brasa, Arena de los Vientos (Ligas 3v3)',
    unlocks: Object.freeze(['isla_brasa', 'feature:arena', 'campaign:cap_2']),
    elements: Object.freeze([]),
    islands: Object.freeze([ISLAND_DEFS.isla_brasa.id]),
    maxHabitats: 8,
    maxFarms: 3,
  }),
  Object.freeze({
    level: 7,
    title: 'Elemento Rayo',
    unlocks: Object.freeze(['elem:rayo']),
    elements: Object.freeze([ELEMENTS.rayo.id]),
    islands: Object.freeze([]),
    maxHabitats: 10,
    maxFarms: 4,
  }),
  Object.freeze({
    level: 10,
    title: 'Isla Coral, Mejora de Hábitats a Nv. 2',
    unlocks: Object.freeze(['isla_coral', 'upgrade:habitat_2', 'campaign:cap_3']),
    elements: Object.freeze([]),
    islands: Object.freeze([ISLAND_DEFS.isla_coral.id]),
    maxHabitats: 13,
    maxFarms: 5,
  }),
  Object.freeze({
    level: 11,
    title: 'Elemento Hielo',
    unlocks: Object.freeze(['elem:hielo']),
    elements: Object.freeze([ELEMENTS.hielo.id]),
    islands: Object.freeze([]),
    maxHabitats: 14,
    maxFarms: 5,
  }),
  Object.freeze({
    level: 12,
    title: 'Árbol de Cría (segundo centro)',
    unlocks: Object.freeze(['feature:breeding_tree']),
    elements: Object.freeze([]),
    islands: Object.freeze([]),
    maxHabitats: 15,
    maxFarms: 5,
  }),
  Object.freeze({
    level: 15,
    title: 'Elemento Metal, Santuario de Cría Nv. 2',
    unlocks: Object.freeze(['elem:metal', 'upgrade:breeding_2']),
    elements: Object.freeze([ELEMENTS.metal.id]),
    islands: Object.freeze([]),
    maxHabitats: 18,
    maxFarms: 6,
  }),
  Object.freeze({
    level: 16,
    title: 'Isla Céfiro',
    unlocks: Object.freeze(['isla_cefiro', 'campaign:cap_4']),
    elements: Object.freeze([]),
    islands: Object.freeze([ISLAND_DEFS.isla_cefiro.id]),
    maxHabitats: 20,
    maxFarms: 6,
  }),
  Object.freeze({
    level: 20,
    title: 'Elemento Éter, Mejora de Hábitats a Nv. 3',
    unlocks: Object.freeze(['elem:eter', 'upgrade:habitat_3']),
    elements: Object.freeze([ELEMENTS.eter.id]),
    islands: Object.freeze([]),
    maxHabitats: 24,
    maxFarms: 7,
  }),
  Object.freeze({
    level: 23,
    title: 'Isla Escarcha',
    unlocks: Object.freeze(['isla_escarcha', 'campaign:cap_5']),
    elements: Object.freeze([]),
    islands: Object.freeze([ISLAND_DEFS.isla_escarcha.id]),
    maxHabitats: 28,
    maxFarms: 7,
  }),
  Object.freeze({
    level: 25,
    title: 'Santuario de Cría Nv. 3 (habilita linaje Heroico por cruce)',
    unlocks: Object.freeze(['upgrade:breeding_3', 'feature:heroic_breeding']),
    elements: Object.freeze([]),
    islands: Object.freeze([]),
    maxHabitats: 30,
    maxFarms: 8,
  }),
  Object.freeze({
    level: 30,
    title: 'Isla Nexo Etéreo',
    unlocks: Object.freeze(['isla_nexo', 'campaign:cap_6']),
    elements: Object.freeze([]),
    islands: Object.freeze([ISLAND_DEFS.isla_nexo.id]),
    maxHabitats: 36,
    maxFarms: 8,
  }),
]);

export const ARENA_LEAGUES = Object.freeze([
  Object.freeze({
    index: 0,
    id: 'bronce',
    name: 'Bronce',
    minPoints: 0,
    color: '#CD7F32',
    hex: 0xCD7F32,
    promotionGems: 0,
    rewardGold: 450,
    rewardFood: 160,
    winPoints: 25,
    enemyLevelRange: Object.freeze([3, 6]),
    enemyPool: Object.freeze(['terrak', 'pyrolin', 'aquarion', 'magmardon', 'fangor']),
  }),
  Object.freeze({
    index: 1,
    id: 'plata',
    name: 'Plata',
    minPoints: 200,
    color: '#B0BEC5',
    hex: 0xB0BEC5,
    promotionGems: 10,
    rewardGold: 1400,
    rewardFood: 480,
    winPoints: 25,
    enemyLevelRange: Object.freeze([7, 12]),
    enemyPool: Object.freeze(['vaporis', 'musgor', 'brasarion', 'oasisdrake', 'tormentis', 'fulgurro']),
  }),
  Object.freeze({
    index: 2,
    id: 'oro',
    name: 'Oro',
    minPoints: 500,
    color: '#FFD54F',
    hex: 0xFFD54F,
    promotionGems: 20,
    rewardGold: 3800,
    rewardFood: 1300,
    winPoints: 25,
    enemyLevelRange: Object.freeze([12, 18]),
    enemyPool: Object.freeze(['heliosav', 'crioroca', 'termofrost', 'forjador', 'gaialith', 'geotermal']),
  }),
  Object.freeze({
    index: 3,
    id: 'platino',
    name: 'Platino',
    minPoints: 900,
    color: '#4DD0E1',
    hex: 0x4DD0E1,
    promotionGems: 35,
    rewardGold: 9500,
    rewardFood: 3400,
    winPoints: 25,
    enemyLevelRange: Object.freeze([18, 25]),
    enemyPool: Object.freeze(['magnetron', 'glaciacero', 'astroflama', 'geiserion', 'vulkanis', 'tempestia']),
  }),
  Object.freeze({
    index: 4,
    id: 'diamante',
    name: 'Diamante',
    minPoints: 1400,
    color: '#81D4FA',
    hex: 0x81D4FA,
    promotionGems: 55,
    rewardGold: 24000,
    rewardFood: 8500,
    winPoints: 25,
    enemyLevelRange: Object.freeze([25, 33]),
    enemyPool: Object.freeze(['ignisauria', 'kronoferro', 'astraluna', 'fotonix', 'aetherion']),
  }),
  Object.freeze({
    index: 5,
    id: 'maestro',
    name: 'Maestro',
    minPoints: 2000,
    color: '#FF2E63',
    hex: 0xFF2E63,
    promotionGems: 100,
    rewardGold: 60000,
    rewardFood: 22000,
    winPoints: 25,
    enemyLevelRange: Object.freeze([33, 45]),
    enemyPool: Object.freeze(['aetherion', 'soberano_alba', 'archidrake_nexo', 'celestia_eter', 'fotonix']),
  }),
]);

function makeNode(chapterNum, nodeNum, name, enemies, rewards, isBoss = false) {
  return Object.freeze({
    id: `cap_${chapterNum}_nodo_${nodeNum}`,
    chapterId: `cap_${chapterNum}`,
    index: nodeNum,
    name,
    isBoss,
    enemies: Object.freeze(enemies.map((e) => Object.freeze(e))),
    rewards: Object.freeze(rewards),
  });
}

export const CAMPAIGN_CHAPTERS = Object.freeze([
  Object.freeze({
    id: 'cap_1',
    chapterNumber: 1,
    islandId: ISLAND_DEFS.isla_alba.id,
    name: 'Senderos del Alba',
    unlockLevel: 2,
    nodes: Object.freeze([
      makeNode(1, 1, 'Pradera Caliza', [
        { speciesId: 'terrak', level: 2 },
        { speciesId: 'pyrolin', level: 2 },
        { speciesId: 'terrak', level: 2 },
      ], { gold: 250, food: 90, xp: 35, gems: 0 }),
      makeNode(1, 2, 'Orilla del Arroyo', [
        { speciesId: 'aquarion', level: 3 },
        { speciesId: 'fangor', level: 3 },
        { speciesId: 'terrak', level: 3 },
      ], { gold: 380, food: 130, xp: 50, gems: 0 }),
      makeNode(1, 3, 'Ladera Ígnea', [
        { speciesId: 'pyrolin', level: 4 },
        { speciesId: 'magmardon', level: 4 },
        { speciesId: 'aquarion', level: 4 },
      ], { gold: 520, food: 180, xp: 65, gems: 0 }),
      makeNode(1, 4, 'Claro del Roble', [
        { speciesId: 'verdalis', level: 5 },
        { speciesId: 'musgor', level: 5 },
        { speciesId: 'vaporis', level: 5 },
      ], { gold: 700, food: 240, xp: 85, gems: 0 }),
      makeNode(1, 5, 'Puente del Viento', [
        { speciesId: 'brasarion', level: 6 },
        { speciesId: 'oasisdrake', level: 6 },
        { speciesId: 'magmardon', level: 6 },
      ], { gold: 900, food: 320, xp: 110, gems: 0 }),
      makeNode(1, 6, 'Jefe: Guardián de Alba', [
        { speciesId: 'gaialith', level: 7 },
        { speciesId: 'vaporis', level: 6 },
        { speciesId: 'musgor', level: 6 },
      ], { gold: 1500, food: 550, xp: 180, gems: 5 }, true),
    ]),
  }),

  Object.freeze({
    id: 'cap_2',
    chapterNumber: 2,
    islandId: ISLAND_DEFS.isla_brasa.id,
    name: 'Caldera de Brasa',
    unlockLevel: ISLAND_DEFS.isla_brasa.unlockLevel,
    nodes: Object.freeze([
      makeNode(2, 1, 'Sendero de Ceniza', [
        { speciesId: 'magmardon', level: 7 },
        { speciesId: 'pyrolin', level: 7 },
        { speciesId: 'brasarion', level: 7 },
      ], { gold: 1400, food: 480, xp: 140, gems: 0 }),
      makeNode(2, 2, 'Grietas de Magma', [
        { speciesId: 'fulgurro', level: 8 },
        { speciesId: 'geovolt', level: 8 },
        { speciesId: 'magmardon', level: 8 },
      ], { gold: 1800, food: 620, xp: 175, gems: 0 }),
      makeNode(2, 3, 'Fumarolas Vivas', [
        { speciesId: 'vaporis', level: 9 },
        { speciesId: 'geotermal', level: 9 },
        { speciesId: 'fulgurro', level: 9 },
      ], { gold: 2300, food: 780, xp: 215, gems: 0 }),
      makeNode(2, 4, 'Bosque Carbonizado', [
        { speciesId: 'pirobosque', level: 10 },
        { speciesId: 'brasarion', level: 10 },
        { speciesId: 'voltix', level: 10 },
      ], { gold: 2900, food: 960, xp: 260, gems: 0 }),
      makeNode(2, 5, 'Cráter Basáltico', [
        { speciesId: 'forjador', level: 11 },
        { speciesId: 'geotermal', level: 11 },
        { speciesId: 'fulgurro', level: 11 },
      ], { gold: 3600, food: 1200, xp: 310, gems: 0 }),
      makeNode(2, 6, 'Jefe: Señor de la Fragua', [
        { speciesId: 'vulkanis', level: 12 },
        { speciesId: 'forjador', level: 11 },
        { speciesId: 'pirobosque', level: 11 },
      ], { gold: 5500, food: 1900, xp: 450, gems: 8 }, true),
    ]),
  }),

  Object.freeze({
    id: 'cap_3',
    chapterNumber: 3,
    islandId: ISLAND_DEFS.isla_coral.id,
    name: 'Arrecife de Coral',
    unlockLevel: ISLAND_DEFS.isla_coral.unlockLevel,
    nodes: Object.freeze([
      makeNode(3, 1, 'Laguna Turquesa', [
        { speciesId: 'oasisdrake', level: 12 },
        { speciesId: 'aquarion', level: 12 },
        { speciesId: 'tormentis', level: 12 },
      ], { gold: 4500, food: 1500, xp: 360, gems: 0 }),
      makeNode(3, 2, 'Banco de Corales', [
        { speciesId: 'mercurius', level: 13 },
        { speciesId: 'oasisdrake', level: 13 },
        { speciesId: 'ventiscar', level: 13 },
      ], { gold: 5600, food: 1850, xp: 420, gems: 0 }),
      makeNode(3, 3, 'Marea Eléctrica', [
        { speciesId: 'tormentis', level: 14 },
        { speciesId: 'heliosav', level: 14 },
        { speciesId: 'nebulon', level: 14 },
      ], { gold: 6800, food: 2250, xp: 490, gems: 0 }),
      makeNode(3, 4, 'Gruta Termal', [
        { speciesId: 'geiserion', level: 15 },
        { speciesId: 'mercurius', level: 15 },
        { speciesId: 'gaialith', level: 15 },
      ], { gold: 8200, food: 2700, xp: 570, gems: 0 }),
      makeNode(3, 5, 'Fosa Luminosa', [
        { speciesId: 'nebulon', level: 16 },
        { speciesId: 'tempestia', level: 16 },
        { speciesId: 'geiserion', level: 16 },
      ], { gold: 9800, food: 3200, xp: 660, gems: 0 }),
      makeNode(3, 6, 'Jefe: Leviatán Astral', [
        { speciesId: 'astraluna', level: 17 },
        { speciesId: 'tempestia', level: 16 },
        { speciesId: 'nebulon', level: 16 },
      ], { gold: 14000, food: 4800, xp: 920, gems: 12 }, true),
    ]),
  }),

  Object.freeze({
    id: 'cap_4',
    chapterNumber: 4,
    islandId: ISLAND_DEFS.isla_cefiro.id,
    name: 'Ruinas del Céfiro',
    unlockLevel: ISLAND_DEFS.isla_cefiro.unlockLevel,
    nodes: Object.freeze([
      makeNode(4, 1, 'Pilares Dorados', [
        { speciesId: 'geovolt', level: 17 },
        { speciesId: 'heliosav', level: 17 },
        { speciesId: 'cobalto', level: 17 },
      ], { gold: 12000, food: 4000, xp: 750, gems: 0 }),
      makeNode(4, 2, 'Arcos de Tormenta', [
        { speciesId: 'magnetron', level: 18 },
        { speciesId: 'fulgurro', level: 18 },
        { speciesId: 'heliosav', level: 18 },
      ], { gold: 14500, food: 4800, xp: 860, gems: 0 }),
      makeNode(4, 3, 'Templo de Bronce', [
        { speciesId: 'cobalto', level: 19 },
        { speciesId: 'forjador', level: 19 },
        { speciesId: 'magnetron', level: 19 },
      ], { gold: 17500, food: 5700, xp: 980, gems: 0 }),
      makeNode(4, 4, 'Santuario Solar', [
        { speciesId: 'astroflama', level: 20 },
        { speciesId: 'sylvaneter', level: 20 },
        { speciesId: 'vulkanis', level: 20 },
      ], { gold: 21000, food: 6800, xp: 1120, gems: 0 }),
      makeNode(4, 5, 'Cúpula del Viento', [
        { speciesId: 'ignisauria', level: 21 },
        { speciesId: 'magnetron', level: 21 },
        { speciesId: 'astroflama', level: 21 },
      ], { gold: 25000, food: 8200, xp: 1280, gems: 0 }),
      makeNode(4, 6, 'Jefe: Fénix del Cenit', [
        { speciesId: 'fotonix', level: 23 },
        { speciesId: 'ignisauria', level: 22 },
        { speciesId: 'sylvaneter', level: 22 },
      ], { gold: 35000, food: 11500, xp: 1750, gems: 15 }, true),
    ]),
  }),

  Object.freeze({
    id: 'cap_5',
    chapterNumber: 5,
    islandId: ISLAND_DEFS.isla_escarcha.id,
    name: 'Cumbres de Escarcha',
    unlockLevel: ISLAND_DEFS.isla_escarcha.unlockLevel,
    nodes: Object.freeze([
      makeNode(5, 1, 'Ventisquero Azul', [
        { speciesId: 'glaciaris', level: 24 },
        { speciesId: 'ventiscar', level: 24 },
        { speciesId: 'crioroca', level: 24 },
      ], { gold: 29000, food: 9500, xp: 1450, gems: 0 }),
      makeNode(5, 2, 'Bastión de Hielo', [
        { speciesId: 'crioroca', level: 25 },
        { speciesId: 'termofrost', level: 25 },
        { speciesId: 'glaciacero', level: 25 },
      ], { gold: 34000, food: 11200, xp: 1650, gems: 0 }),
      makeNode(5, 3, 'Agujas Prisma', [
        { speciesId: 'prismalux', level: 26 },
        { speciesId: 'glaciacero', level: 26 },
        { speciesId: 'tempestia', level: 26 },
      ], { gold: 40000, food: 13200, xp: 1880, gems: 0 }),
      makeNode(5, 4, 'Garganta Boreal', [
        { speciesId: 'astraluna', level: 27 },
        { speciesId: 'prismalux', level: 27 },
        { speciesId: 'tempestia', level: 27 },
      ], { gold: 47000, food: 15500, xp: 2150, gems: 0 }),
      makeNode(5, 5, 'Trono Helado', [
        { speciesId: 'kronoferro', level: 29 },
        { speciesId: 'glaciacero', level: 28 },
        { speciesId: 'astraluna', level: 28 },
      ], { gold: 55000, food: 18000, xp: 2450, gems: 0 }),
      makeNode(5, 6, 'Jefe: Soberano Primal', [
        { speciesId: 'soberano_alba', level: 30 },
        { speciesId: 'astraluna', level: 29 },
        { speciesId: 'kronoferro', level: 29 },
      ], { gold: 78000, food: 25000, xp: 3300, gems: 20 }, true),
    ]),
  }),

  Object.freeze({
    id: 'cap_6',
    chapterNumber: 6,
    islandId: ISLAND_DEFS.isla_nexo.id,
    name: 'Corazón del Nexo',
    unlockLevel: ISLAND_DEFS.isla_nexo.unlockLevel,
    nodes: Object.freeze([
      makeNode(6, 1, 'Umbral de Obsidiana', [
        { speciesId: 'eteris', level: 31 },
        { speciesId: 'astroflama', level: 31 },
        { speciesId: 'sylvaneter', level: 31 },
      ], { gold: 65000, food: 22000, xp: 2800, gems: 0 }),
      makeNode(6, 2, 'Monolitos Rúnicos', [
        { speciesId: 'kronoferro', level: 33 },
        { speciesId: 'prismalux', level: 33 },
        { speciesId: 'magnetron', level: 33 },
      ], { gold: 78000, food: 26000, xp: 3200, gems: 0 }),
      makeNode(6, 3, 'Vórtice Estelar', [
        { speciesId: 'fotonix', level: 35 },
        { speciesId: 'astraluna', level: 35 },
        { speciesId: 'ignisauria', level: 35 },
      ], { gold: 92000, food: 31000, xp: 3700, gems: 0 }),
      makeNode(6, 4, 'Cámara del Núcleo', [
        { speciesId: 'aetherion', level: 37 },
        { speciesId: 'kronoferro', level: 37 },
        { speciesId: 'fotonix', level: 37 },
      ], { gold: 110000, food: 37000, xp: 4300, gems: 0 }),
      makeNode(6, 5, 'Guardia Heroica', [
        { speciesId: 'celestia_eter', level: 39 },
        { speciesId: 'soberano_alba', level: 39 },
        { speciesId: 'aetherion', level: 39 },
      ], { gold: 135000, food: 45000, xp: 5000, gems: 0 }),
      makeNode(6, 6, 'Jefe Final: Archidrake del Nexo', [
        { speciesId: 'archidrake_nexo', level: 42 },
        { speciesId: 'celestia_eter', level: 41 },
        { speciesId: 'soberano_alba', level: 41 },
      ], { gold: 200000, food: 68000, xp: 7500, gems: 35 }, true),
    ]),
  }),
]);

/**
 * Retorna los límites de hábitats y granjas para el nivel de jugador indicado
 * según la tabla §4.4 de PLAN_MAESTRO.md.
 * @param {number} level
 * @returns {{ maxHabitats: number, maxFarms: number }}
 */
export function getPlayerLimits(level) {
  const safeLevel = Math.max(1, Number(level) || 1);
  let matched = PLAYER_UNLOCKS[0];
  for (let i = 0; i < PLAYER_UNLOCKS.length; i++) {
    if (PLAYER_UNLOCKS[i].level <= safeLevel) {
      matched = PLAYER_UNLOCKS[i];
    } else {
      break;
    }
  }
  return {
    maxHabitats: matched.maxHabitats,
    maxFarms: matched.maxFarms,
  };
}

/**
 * XP requerida para subir del nivel `level` al nivel `level + 1`.
 * Fórmula: floor(100 * level^1.62).
 * @param {number} level
 * @returns {number}
 */
export function getXpForNextLevel(level) {
  const safeLevel = Math.max(1, Number(level) || 1);
  return Math.floor(100 * Math.pow(safeLevel, 1.62));
}

/**
 * Coste de comida por ración (4 raciones por nivel).
 * Fórmula: floor(15 * 1.26^(level - 1) * rarityFoodMult).
 * @param {number} level
 * @param {string|object} rarity
 * @returns {number}
 */
export function getFoodCostPerFeed(level, rarity) {
  const safeLevel = Math.max(1, Number(level) || 1);
  const foodMult =
    typeof rarity === 'object' && rarity !== null
      ? Number(rarity.foodMult ?? 1.0)
      : getRarityConfig(rarity).foodMult;
  return Math.floor(15 * Math.pow(1.26, safeLevel - 1) * foodMult);
}

/**
 * Coste en gemas para acelerar un temporizador con `remainingMs` milisegundos restantes.
 * Menos de 2 minutos es gratis (0 gemas); de lo contrario max(1, ceil(minutosRestantes / 30)).
 * @param {number} remainingMs
 * @returns {number}
 */
export function getGemSkipCost(remainingMs) {
  if (!remainingMs || remainingMs <= 0) return 0;
  if (remainingMs < ECONOMY_CONSTANTS.FREE_SKIP_THRESHOLD_MS) return 0;
  const remainingMinutes = remainingMs / 60000;
  return Math.max(1, Math.ceil(remainingMinutes / 30));
}

/**
 * Recompensa en gemas al alcanzar `newLevel` (PLAN_MAESTRO.md §4.3).
 * @param {number} newLevel
 * @returns {number}
 */
export function getLevelUpGemReward(newLevel) {
  if (newLevel < 2) return 0;
  if (newLevel <= 10) return 2;
  if (newLevel <= 25) return 3;
  return 5;
}

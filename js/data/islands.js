/**
 * Catálogo de las 6 Islas Flotantes de AETHERDRAKE: Islas del Éter (PLAN_MAESTRO.md §4.5).
 */

import { OBSTACLE_DEFS } from './buildings.js';

export const ISLAND_ORDER = Object.freeze([
  'isla_alba',
  'isla_brasa',
  'isla_coral',
  'isla_cefiro',
  'isla_escarcha',
  'isla_nexo',
]);

function freezeObstacle(id, defId, gx, gz) {
  const def = OBSTACLE_DEFS[defId];
  if (!def) {
    throw new Error(`Obstáculo desconocido en definición de isla: ${defId}`);
  }
  return Object.freeze({
    id,
    defId,
    gx,
    gz,
    w: def.w,
    h: def.h,
  });
}

export const ISLAND_DEFS = Object.freeze({
  isla_alba: Object.freeze({
    id: 'isla_alba',
    name: 'Isla Alba',
    unlockLevel: 1,
    costGold: 0,
    costGems: 0,
    gridW: 12,
    gridH: 12,
    tileSize: 2.0,
    worldOffset: Object.freeze({ x: 0, y: 0, z: 0 }),
    biome: Object.freeze({
      topHex: 0x4caf50,
      rimHex: 0xc8b48a,
      rockHex: 0x6d5c4d,
      accentHex: 0x81c784,
    }),
    // 7 obstáculos estrictamente en el borde perimetral (gx<=1 || gx>=10 || gz<=1 || gz>=10)
    // dejando la zona central (gx: 2..9, gz: 2..9) completamente libre.
    initialObstacles: Object.freeze([
      freezeObstacle('obs_alba_1', 'tree_alba', 0, 1),
      freezeObstacle('obs_alba_2', 'tree_alba', 1, 9),
      freezeObstacle('obs_alba_3', 'rock_alba', 3, 0),
      freezeObstacle('obs_alba_4', 'tree_alba', 10, 2),
      freezeObstacle('obs_alba_5', 'rock_alba', 11, 7),
      freezeObstacle('obs_alba_6', 'crystal_alba', 10, 10),
      freezeObstacle('obs_alba_7', 'crystal_alba', 5, 11),
    ]),
  }),

  isla_brasa: Object.freeze({
    id: 'isla_brasa',
    name: 'Isla Brasa',
    unlockLevel: 5,
    costGold: 15000,
    costGems: 25,
    gridW: 14,
    gridH: 14,
    tileSize: 2.0,
    worldOffset: Object.freeze({ x: 38, y: 1.5, z: -8 }),
    biome: Object.freeze({
      topHex: 0x3b2d2b,
      rimHex: 0x703824,
      rockHex: 0x1e1818,
      accentHex: 0xff5722,
    }),
    initialObstacles: Object.freeze([
      freezeObstacle('obs_brasa_1', 'rock_alba', 0, 2),
      freezeObstacle('obs_brasa_2', 'rock_alba', 1, 12),
      freezeObstacle('obs_brasa_3', 'crystal_alba', 4, 0),
      freezeObstacle('obs_brasa_4', 'rock_alba', 12, 1),
      freezeObstacle('obs_brasa_5', 'crystal_alba', 13, 8),
      freezeObstacle('obs_brasa_6', 'rock_alba', 11, 13),
      freezeObstacle('obs_brasa_7', 'crystal_alba', 6, 12),
    ]),
  }),

  isla_coral: Object.freeze({
    id: 'isla_coral',
    name: 'Isla Coral',
    unlockLevel: 10,
    costGold: 85000,
    costGems: 60,
    gridW: 14,
    gridH: 14,
    tileSize: 2.0,
    worldOffset: Object.freeze({ x: -38, y: -1.0, z: -10 }),
    biome: Object.freeze({
      topHex: 0x26a69a,
      rimHex: 0xe0d2a4,
      rockHex: 0x4e6e75,
      accentHex: 0x80cbc4,
    }),
    initialObstacles: Object.freeze([
      freezeObstacle('obs_coral_1', 'tree_alba', 1, 1),
      freezeObstacle('obs_coral_2', 'rock_alba', 0, 9),
      freezeObstacle('obs_coral_3', 'crystal_alba', 5, 0),
      freezeObstacle('obs_coral_4', 'tree_alba', 12, 2),
      freezeObstacle('obs_coral_5', 'rock_alba', 13, 10),
      freezeObstacle('obs_coral_6', 'crystal_alba', 9, 13),
      freezeObstacle('obs_coral_7', 'tree_alba', 3, 12),
    ]),
  }),

  isla_cefiro: Object.freeze({
    id: 'isla_cefiro',
    name: 'Isla Céfiro',
    unlockLevel: 16,
    costGold: 350000,
    costGems: 120,
    gridW: 16,
    gridH: 16,
    tileSize: 2.0,
    worldOffset: Object.freeze({ x: 0, y: 3.0, z: -42 }),
    biome: Object.freeze({
      topHex: 0xc5a869,
      rimHex: 0xe6d5a7,
      rockHex: 0x7d7058,
      accentHex: 0xfff3c4,
    }),
    initialObstacles: Object.freeze([
      freezeObstacle('obs_cefiro_1', 'rock_alba', 0, 3),
      freezeObstacle('obs_cefiro_2', 'tree_alba', 1, 13),
      freezeObstacle('obs_cefiro_3', 'crystal_alba', 6, 0),
      freezeObstacle('obs_cefiro_4', 'rock_alba', 14, 1),
      freezeObstacle('obs_cefiro_5', 'tree_alba', 15, 9),
      freezeObstacle('obs_cefiro_6', 'crystal_alba', 12, 15),
      freezeObstacle('obs_cefiro_7', 'rock_alba', 5, 14),
    ]),
  }),

  isla_escarcha: Object.freeze({
    id: 'isla_escarcha',
    name: 'Isla Escarcha',
    unlockLevel: 23,
    costGold: 1200000,
    costGems: 220,
    gridW: 16,
    gridH: 16,
    tileSize: 2.0,
    worldOffset: Object.freeze({ x: 42, y: 4.5, z: -46 }),
    biome: Object.freeze({
      topHex: 0xdbeeff,
      rimHex: 0x8ecae6,
      rockHex: 0x456982,
      accentHex: 0x4fc3f7,
    }),
    initialObstacles: Object.freeze([
      freezeObstacle('obs_escarcha_1', 'crystal_alba', 0, 2),
      freezeObstacle('obs_escarcha_2', 'rock_alba', 1, 14),
      freezeObstacle('obs_escarcha_3', 'crystal_alba', 7, 1),
      freezeObstacle('obs_escarcha_4', 'rock_alba', 14, 0),
      freezeObstacle('obs_escarcha_5', 'crystal_alba', 15, 11),
      freezeObstacle('obs_escarcha_6', 'rock_alba', 11, 14),
      freezeObstacle('obs_escarcha_7', 'crystal_alba', 4, 15),
    ]),
  }),

  isla_nexo: Object.freeze({
    id: 'isla_nexo',
    name: 'Isla Nexo Etéreo',
    unlockLevel: 30,
    costGold: 4500000,
    costGems: 400,
    gridW: 18,
    gridH: 18,
    tileSize: 2.0,
    worldOffset: Object.freeze({ x: -42, y: 6.0, z: -48 }),
    biome: Object.freeze({
      topHex: 0x3f235c,
      rimHex: 0x7b42bc,
      rockHex: 0x1c102b,
      accentHex: 0xe066ff,
    }),
    initialObstacles: Object.freeze([
      freezeObstacle('obs_nexo_1', 'crystal_alba', 1, 1),
      freezeObstacle('obs_nexo_2', 'rock_alba', 0, 14),
      freezeObstacle('obs_nexo_3', 'crystal_alba', 8, 0),
      freezeObstacle('obs_nexo_4', 'crystal_alba', 16, 2),
      freezeObstacle('obs_nexo_5', 'rock_alba', 17, 11),
      freezeObstacle('obs_nexo_6', 'crystal_alba', 13, 17),
      freezeObstacle('obs_nexo_7', 'crystal_alba', 6, 16),
    ]),
  }),
});

/**
 * Obtiene la definición de una isla por ID.
 * @param {string} islandId
 * @returns {object|null}
 */
export function getIslandDef(islandId) {
  return ISLAND_DEFS[islandId] ?? null;
}

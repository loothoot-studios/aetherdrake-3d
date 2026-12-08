/**
 * Sistema de 6 rarezas de AETHERDRAKE: Islas del Éter (PLAN_MAESTRO.md §3, §4.2, §5.2).
 */

export const RARITY_ORDER = Object.freeze(['C', 'R', 'VR', 'E', 'L', 'H']);

export const RARITIES = Object.freeze({
  C: Object.freeze({
    code: 'C',
    name: 'Común',
    color: '#9E9E9E',
    hex: 0x9E9E9E,
    maxLevel: 20,
    statMult: 1.00,
    goldMult: 1.0,
    foodMult: 1.0,
    breedMs: 5 * 60e3,
    hatchMs: 5 * 60e3,
    hatchXp: 40,
    codexGems: 1,
    breedWeight: 50,
  }),
  R: Object.freeze({
    code: 'R',
    name: 'Raro',
    color: '#29B6F6',
    hex: 0x29B6F6,
    maxLevel: 25,
    statMult: 1.20,
    goldMult: 1.5,
    foodMult: 1.1,
    breedMs: 25 * 60e3,
    hatchMs: 20 * 60e3,
    hatchXp: 120,
    codexGems: 2,
    breedWeight: 28,
  }),
  VR: Object.freeze({
    code: 'VR',
    name: 'Muy Raro',
    color: '#AB47BC',
    hex: 0xAB47BC,
    maxLevel: 30,
    statMult: 1.42,
    goldMult: 2.2,
    foodMult: 1.25,
    breedMs: 90 * 60e3,
    hatchMs: 60 * 60e3,
    hatchXp: 320,
    codexGems: 4,
    breedWeight: 14,
  }),
  E: Object.freeze({
    code: 'E',
    name: 'Épico',
    color: '#FF9800',
    hex: 0xFF9800,
    maxLevel: 35,
    statMult: 1.70,
    goldMult: 3.4,
    foodMult: 1.45,
    breedMs: 240 * 60e3,
    hatchMs: 180 * 60e3,
    hatchXp: 850,
    codexGems: 7,
    breedWeight: 6,
  }),
  L: Object.freeze({
    code: 'L',
    name: 'Legendario',
    color: '#FDD835',
    hex: 0xFDD835,
    maxLevel: 40,
    statMult: 2.05,
    goldMult: 5.2,
    foodMult: 1.7,
    breedMs: 600 * 60e3,
    hatchMs: 480 * 60e3,
    hatchXp: 2400,
    codexGems: 10,
    breedWeight: 2.2,
  }),
  H: Object.freeze({
    code: 'H',
    name: 'Heroico',
    color: '#FF2E63',
    hex: 0xFF2E63,
    maxLevel: 50,
    statMult: 2.50,
    goldMult: 8.0,
    foodMult: 2.0,
    breedMs: 1200 * 60e3,
    hatchMs: 960 * 60e3,
    hatchXp: 6500,
    codexGems: 15,
    breedWeight: 0.6,
  }),
});

/**
 * Obtiene la configuración de una rareza por código.
 * @param {string} code
 * @returns {object}
 */
export function getRarityConfig(code) {
  return RARITIES[code] ?? RARITIES.C;
}

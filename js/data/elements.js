/**
 * Catálogo de los 8 elementos de AETHERDRAKE: Islas del Éter
 * y matriz de multiplicadores de daño 8x8 (PLAN_MAESTRO.md §2).
 */

export const ELEMENT_IDS = Object.freeze([
  'tierra',
  'fuego',
  'agua',
  'natura',
  'rayo',
  'hielo',
  'metal',
  'eter',
]);

export const ELEMENTS = Object.freeze({
  tierra: Object.freeze({
    id: 'tierra',
    name: 'Tierra',
    color: '#8D6E48',
    accentColor: '#D4A359',
    hex: 0x8D6E48,
    accentHex: 0xD4A359,
    unlockLevel: 1,
    icon: '🪨',
    archetype: 'Tanque (HP alto, DEF alta, SPD baja)',
  }),
  fuego: Object.freeze({
    id: 'fuego',
    name: 'Fuego',
    color: '#D94826',
    accentColor: '#FFB347',
    hex: 0xD94826,
    accentHex: 0xFFB347,
    unlockLevel: 1,
    icon: '🔥',
    archetype: 'Atacante físico/explosivo (ATK alto)',
  }),
  agua: Object.freeze({
    id: 'agua',
    name: 'Agua',
    color: '#1E88E5',
    accentColor: '#64D8CB',
    hex: 0x1E88E5,
    accentHex: 0x64D8CB,
    unlockLevel: 2,
    icon: '💧',
    archetype: 'Equilibrado / Resistente (HP y DEF estables)',
  }),
  natura: Object.freeze({
    id: 'natura',
    name: 'Natura',
    color: '#2E9E5B',
    accentColor: '#A4E869',
    hex: 0x2E9E5B,
    accentHex: 0xA4E869,
    unlockLevel: 4,
    icon: '🌿',
    archetype: 'Sostenibilidad (HP alto, velocidad media)',
  }),
  rayo: Object.freeze({
    id: 'rayo',
    name: 'Rayo',
    color: '#E6B800',
    accentColor: '#FFF176',
    hex: 0xE6B800,
    accentHex: 0xFFF176,
    unlockLevel: 7,
    icon: '⚡',
    archetype: 'Velocista / Crítico (SPD y ATK altos)',
  }),
  hielo: Object.freeze({
    id: 'hielo',
    name: 'Hielo',
    color: '#4FC3F7',
    accentColor: '#E1F5FE',
    hex: 0x4FC3F7,
    accentHex: 0xE1F5FE,
    unlockLevel: 11,
    icon: '❄️',
    archetype: 'Control defensivo (DEF alta, buen ATK)',
  }),
  metal: Object.freeze({
    id: 'metal',
    name: 'Metal',
    color: '#78909C',
    accentColor: '#CFD8DC',
    hex: 0x78909C,
    accentHex: 0xCFD8DC,
    unlockLevel: 15,
    icon: '⚙️',
    archetype: 'Fortaleza blindada (máxima DEF)',
  }),
  eter: Object.freeze({
    id: 'eter',
    name: 'Éter',
    color: '#8E44AD',
    accentColor: '#E066FF',
    hex: 0x8E44AD,
    accentHex: 0xE066FF,
    unlockLevel: 20,
    icon: '✨',
    archetype: 'Maestro arcano (máximo ATK y SPD alta)',
  }),
});

/**
 * Matriz antisimétrica 8x8 [atkElem][defElem].
 * Cada fila y columna posee exactamente dos 2.0 y dos 0.5.
 */
export const ELEMENT_MATRIX = Object.freeze({
  tierra: Object.freeze({
    tierra: 1.0,
    fuego: 2.0,
    agua: 0.5,
    natura: 1.0,
    rayo: 2.0,
    hielo: 1.0,
    metal: 0.5,
    eter: 1.0,
  }),
  fuego: Object.freeze({
    tierra: 0.5,
    fuego: 1.0,
    agua: 0.5,
    natura: 2.0,
    rayo: 1.0,
    hielo: 2.0,
    metal: 1.0,
    eter: 1.0,
  }),
  agua: Object.freeze({
    tierra: 2.0,
    fuego: 2.0,
    agua: 1.0,
    natura: 0.5,
    rayo: 0.5,
    hielo: 1.0,
    metal: 1.0,
    eter: 1.0,
  }),
  natura: Object.freeze({
    tierra: 1.0,
    fuego: 0.5,
    agua: 2.0,
    natura: 1.0,
    rayo: 1.0,
    hielo: 0.5,
    metal: 1.0,
    eter: 2.0,
  }),
  rayo: Object.freeze({
    tierra: 0.5,
    fuego: 1.0,
    agua: 2.0,
    natura: 1.0,
    rayo: 1.0,
    hielo: 1.0,
    metal: 2.0,
    eter: 0.5,
  }),
  hielo: Object.freeze({
    tierra: 1.0,
    fuego: 0.5,
    agua: 1.0,
    natura: 2.0,
    rayo: 1.0,
    hielo: 1.0,
    metal: 0.5,
    eter: 2.0,
  }),
  metal: Object.freeze({
    tierra: 2.0,
    fuego: 1.0,
    agua: 1.0,
    natura: 1.0,
    rayo: 0.5,
    hielo: 2.0,
    metal: 1.0,
    eter: 0.5,
  }),
  eter: Object.freeze({
    tierra: 1.0,
    fuego: 1.0,
    agua: 1.0,
    natura: 0.5,
    rayo: 2.0,
    hielo: 0.5,
    metal: 2.0,
    eter: 1.0,
  }),
});

/**
 * Obtiene el multiplicador elemental atacante -> defensor.
 * Retorna 1.0 si alguno de los IDs no existe en la matriz.
 * @param {string} atkElem
 * @param {string} defElem
 * @returns {number}
 */
export function getElementMultiplier(atkElem, defElem) {
  if (!atkElem || !defElem) return 1.0;
  const row = ELEMENT_MATRIX[atkElem];
  if (!row) return 1.0;
  const mult = row[defElem];
  return typeof mult === 'number' ? mult : 1.0;
}

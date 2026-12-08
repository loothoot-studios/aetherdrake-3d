/**
 * Fuente única de verdad del estado del juego (CONTRATO_MODULOS.md §3.2, §5).
 * Cero dependencias de DOM o Three.js.
 */

import { ISLAND_DEFS } from '../data/islands.js';
import { OBSTACLE_DEFS } from '../data/buildings.js';
import { eventBus } from './EventBus.js';

const SAVE_VERSION = 1;

function buildInitialObstacles(islandId) {
  const islandDef = ISLAND_DEFS?.[islandId];
  const rawList = Array.isArray(islandDef?.initialObstacles) ? islandDef.initialObstacles : [];
  return rawList.map((obs, idx) => {
    const defId = obs.defId || obs.id || obs.obstacleId || 'tree_alba';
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

function isPlainObject(val) {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function safeInt(val, fallback, min = 0) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.floor(val));
}

function normalizeTimer(timer) {
  if (!isPlainObject(timer) || typeof timer.endsAt !== 'number') return null;
  return {
    ...timer,
    startedAt: typeof timer.startedAt === 'number' ? timer.startedAt : Date.now(),
    durationMs: typeof timer.durationMs === 'number' ? timer.durationMs : 0,
    endsAt: timer.endsAt,
  };
}

class StateStore {
  constructor() {
    /** @type {object|null} */
    this._state = null;
  }

  /**
   * Retorna el árbol de estado actual (lectura para capas externas).
   * @returns {object|null}
   */
  getState() {
    return this._state;
  }

  /**
   * Crea un estado inicial limpio alineado con CONTRATO_MODULOS.md §5.
   * @returns {object}
   */
  createInitialState() {
    const now = Date.now();
    return {
      version: SAVE_VERSION,
      meta: {
        createdAt: now,
        lastTickAt: now,
        lastSavedAt: now,
        settings: {
          muted: false,
          volume: 0.7,
          quality: 'auto',
        },
      },
      player: {
        level: 1,
        xp: 0,
        gold: 500,
        food: 200,
        gems: 25,
        arenaEnergy: {
          current: 6,
          max: 6,
          lastRegenAt: now,
        },
        dailyStreak: {
          day: 1,
          lastClaimDate: '',
        },
        pity: {
          legendary: 0,
          heroic: 0,
        },
      },
      islands: {
        isla_alba: {
          unlocked: true,
          obstacles: buildInitialObstacles('isla_alba'),
        },
      },
      buildings: {
        bld_starter_hab_tierra: {
          uid: 'bld_starter_hab_tierra',
          islandId: 'isla_alba',
          type: 'habitat',
          defId: 'tierra',
          elementId: 'tierra',
          gx: 4,
          gz: 4,
          w: 3,
          h: 3,
          level: 1,
          storedGold: 45,
          dragonUids: ['drg_starter_1'],
          crop: null,
          upgradeTimer: null,
        },
        bld_starter_farm_1: {
          uid: 'bld_starter_farm_1',
          islandId: 'isla_alba',
          type: 'farm',
          defId: 'farm',
          gx: 8,
          gz: 5,
          w: 2,
          h: 2,
          level: 1,
          storedGold: 0,
          dragonUids: [],
          crop: null,
          upgradeTimer: null,
        },
      },
      dragons: {
        drg_starter_1: {
          uid: 'drg_starter_1',
          speciesId: 'terrak',
          name: 'Terrak',
          level: 1,
          feeds: 0,
          rank: 'C',
          wins: 0,
          habitatUid: 'bld_starter_hab_tierra',
          obtainedAt: now,
        },
      },
      hatchery: {
        maxSlots: 1,
        eggs: [],
      },
      storageDragonUids: [],
      codex: {
        discoveredSpecies: ['terrak'],
        claimedRewards: [],
      },
      campaign: {
        clearedNodes: [],
      },
      arena: {
        leagueIndex: 0,
        points: 0,
        wins: 0,
      },
    };
  }

  /**
   * Inicializa el estado a partir de datos guardados (validando versión y defaults).
   * Emite `state:loaded`.
   * @param {object|null|undefined} savedData
   * @returns {object}
   */
  initState(savedData) {
    const base = this.createInitialState();

    if (!isPlainObject(savedData) || savedData.version !== SAVE_VERSION) {
      if (savedData != null) {
        console.warn('[StateStore] Versión de guardado incompatible o corrupta; creando estado nuevo.');
      }
      this._state = base;
      eventBus.emit('state:loaded', { state: this._state });
      return this._state;
    }

    let cloned;
    try {
      cloned = JSON.parse(JSON.stringify(savedData));
    } catch {
      this._state = base;
      eventBus.emit('state:loaded', { state: this._state });
      return this._state;
    }

    const meta = isPlainObject(cloned.meta) ? cloned.meta : {};
    const settings = isPlainObject(meta.settings) ? meta.settings : {};

    const player = isPlainObject(cloned.player) ? cloned.player : {};
    const arenaEnergy = isPlainObject(player.arenaEnergy) ? player.arenaEnergy : {};
    const dailyStreak = isPlainObject(player.dailyStreak) ? player.dailyStreak : {};
    const pity = isPlainObject(player.pity) ? player.pity : {};

    let islands = base.islands;
    if (isPlainObject(cloned.islands) && isPlainObject(cloned.islands.isla_alba)) {
      islands = {};
      for (const [islId, islVal] of Object.entries(cloned.islands)) {
        if (!isPlainObject(islVal)) continue;
        const obsList = Array.isArray(islVal.obstacles)
          ? islVal.obstacles
              .filter((o) => isPlainObject(o) && typeof o.gx === 'number' && typeof o.gz === 'number')
              .map((o, idx) => {
                const defId = o.defId || 'tree_alba';
                const obsDef = OBSTACLE_DEFS?.[defId];
                return {
                  uid: o.uid || o.id || `obs_${islId}_${idx + 1}`,
                  defId,
                  gx: o.gx,
                  gz: o.gz,
                  w: safeInt(o.w, obsDef?.w ?? 1, 1),
                  h: safeInt(o.h, obsDef?.h ?? 1, 1),
                  clearTimer: normalizeTimer(o.clearTimer),
                };
              })
          : [];
        islands[islId] = {
          unlocked: islId === 'isla_alba' ? true : Boolean(islVal.unlocked),
          obstacles: obsList,
        };
      }
    }

    let buildings = base.buildings;
    if (isPlainObject(cloned.buildings)) {
      buildings = {};
      for (const [bUid, bVal] of Object.entries(cloned.buildings)) {
        if (!isPlainObject(bVal)) continue;
        buildings[bUid] = {
          ...bVal,
          uid: bVal.uid || bUid,
          level: safeInt(bVal.level, 1, 1),
          storedGold: typeof bVal.storedGold === 'number' && Number.isFinite(bVal.storedGold)
            ? Math.max(0, bVal.storedGold)
            : 0,
          dragonUids: Array.isArray(bVal.dragonUids) ? [...bVal.dragonUids] : [],
          crop: normalizeTimer(bVal.crop),
          upgradeTimer: normalizeTimer(bVal.upgradeTimer),
        };
      }
    }

    const dragons = isPlainObject(cloned.dragons) ? cloned.dragons : base.dragons;

    const hatchery = isPlainObject(cloned.hatchery) ? cloned.hatchery : {};
    const codex = isPlainObject(cloned.codex) ? cloned.codex : {};
    const campaign = isPlainObject(cloned.campaign) ? cloned.campaign : {};
    const arena = isPlainObject(cloned.arena) ? cloned.arena : {};

    this._state = {
      version: SAVE_VERSION,
      meta: {
        createdAt: typeof meta.createdAt === 'number' && Number.isFinite(meta.createdAt) ? meta.createdAt : base.meta.createdAt,
        lastTickAt: typeof meta.lastTickAt === 'number' && Number.isFinite(meta.lastTickAt) ? meta.lastTickAt : base.meta.lastTickAt,
        lastSavedAt: typeof meta.lastSavedAt === 'number' && Number.isFinite(meta.lastSavedAt) ? meta.lastSavedAt : base.meta.lastSavedAt,
        settings: {
          muted: typeof settings.muted === 'boolean' ? settings.muted : base.meta.settings.muted,
          volume: typeof settings.volume === 'number' && Number.isFinite(settings.volume) ? settings.volume : base.meta.settings.volume,
          quality: typeof settings.quality === 'string' ? settings.quality : base.meta.settings.quality,
        },
      },
      player: {
        level: safeInt(player.level, base.player.level, 1),
        xp: safeInt(player.xp, base.player.xp, 0),
        gold: safeInt(player.gold, base.player.gold, 0),
        food: safeInt(player.food, base.player.food, 0),
        gems: safeInt(player.gems, base.player.gems, 0),
        arenaEnergy: {
          current: safeInt(arenaEnergy.current, base.player.arenaEnergy.current, 0),
          max: safeInt(arenaEnergy.max, base.player.arenaEnergy.max, 1),
          lastRegenAt: typeof arenaEnergy.lastRegenAt === 'number' && Number.isFinite(arenaEnergy.lastRegenAt)
            ? arenaEnergy.lastRegenAt
            : base.meta.lastTickAt,
        },
        dailyStreak: {
          day: safeInt(dailyStreak.day, base.player.dailyStreak.day, 1),
          lastClaimDate: typeof dailyStreak.lastClaimDate === 'string' ? dailyStreak.lastClaimDate : '',
        },
        pity: {
          legendary: safeInt(pity.legendary, base.player.pity.legendary, 0),
          heroic: safeInt(pity.heroic, base.player.pity.heroic, 0),
        },
      },
      islands,
      buildings,
      dragons,
      hatchery: {
        maxSlots: safeInt(hatchery.maxSlots, base.hatchery.maxSlots, 1),
        eggs: Array.isArray(hatchery.eggs) ? hatchery.eggs : [],
      },
      storageDragonUids: Array.isArray(cloned.storageDragonUids) ? cloned.storageDragonUids : [],
      codex: {
        discoveredSpecies: Array.isArray(codex.discoveredSpecies)
          ? codex.discoveredSpecies
          : [...base.codex.discoveredSpecies],
        claimedRewards: Array.isArray(codex.claimedRewards) ? codex.claimedRewards : [],
      },
      campaign: {
        clearedNodes: Array.isArray(campaign.clearedNodes) ? campaign.clearedNodes : [],
      },
      arena: {
        leagueIndex: safeInt(arena.leagueIndex, base.arena.leagueIndex, 0),
        points: safeInt(arena.points, base.arena.points, 0),
        wins: safeInt(arena.wins, base.arena.wins, 0),
      },
    };

    eventBus.emit('state:loaded', { state: this._state });
    return this._state;
  }

  /**
   * Ejecuta una mutación controlada sobre el estado y emite `state:mutated`.
   * @param {(state: object) => any} fn
   * @param {string} [reason='mutation']
   * @returns {any}
   */
  mutate(fn, reason = 'mutation') {
    if (!this._state) {
      throw new Error('StateStore: el estado no ha sido inicializado.');
    }
    if (typeof fn !== 'function') {
      throw new TypeError('StateStore.mutate requiere una función.');
    }
    const result = fn(this._state);
    eventBus.emit('state:mutated', { reason, state: this._state });
    return result !== undefined ? result : this._state;
  }
}

export const stateStore = new StateStore();

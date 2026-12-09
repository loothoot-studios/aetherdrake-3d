/**
 * Fuente única de verdad del estado del juego (CONTRATO_MODULOS.md §3.2, §5).
 * Cero dependencias de DOM o Three.js.
 */

import { ISLAND_DEFS } from '../data/islands.js';
import { HABITAT_DEFS, SPECIAL_BUILDINGS, OBSTACLE_DEFS } from '../data/buildings.js';
import { getSpeciesById } from '../data/dragons.js';
import { eventBus } from './EventBus.js';

const SAVE_VERSION = 1;
const VALID_RANKS = new Set(['C', 'B', 'A', 'S', 'S+']);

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
  if (!isPlainObject(timer) || typeof timer.endsAt !== 'number' || !Number.isFinite(timer.endsAt)) {
    return null;
  }
  return {
    ...timer,
    startedAt:
      typeof timer.startedAt === 'number' && Number.isFinite(timer.startedAt)
        ? timer.startedAt
        : Date.now(),
    durationMs:
      typeof timer.durationMs === 'number' && Number.isFinite(timer.durationMs)
        ? Math.max(0, timer.durationMs)
        : 0,
    endsAt: timer.endsAt,
  };
}

function normalizeBreedingJob(job) {
  const timer = normalizeTimer(job);
  if (!timer) return null;
  if (
    typeof job.parentAUid !== 'string' ||
    typeof job.parentBUid !== 'string' ||
    typeof job.resultSpeciesId !== 'string'
  ) {
    return null;
  }
  return {
    ...timer,
    jobUid: typeof job.jobUid === 'string' && job.jobUid ? job.jobUid : `breed_${timer.startedAt}`,
    parentAUid: job.parentAUid,
    parentBUid: job.parentBUid,
    resultSpeciesId: job.resultSpeciesId,
    notified: Boolean(job.notified),
  };
}

function normalizeEgg(egg, idx) {
  const timer = normalizeTimer(egg);
  if (!timer || typeof egg.speciesId !== 'string' || !egg.speciesId) return null;
  return {
    uid: typeof egg.uid === 'string' && egg.uid ? egg.uid : `egg_${timer.startedAt}_${idx + 1}`,
    speciesId: egg.speciesId,
    parentAUid: typeof egg.parentAUid === 'string' && egg.parentAUid ? egg.parentAUid : null,
    parentBUid: typeof egg.parentBUid === 'string' && egg.parentBUid ? egg.parentBUid : null,
    startedAt: timer.startedAt,
    durationMs: timer.durationMs,
    endsAt: timer.endsAt,
    notified: Boolean(egg.notified),
  };
}

function normalizeDragon(dUid, dragonObj, fallbackTime) {
  const d = isPlainObject(dragonObj) ? dragonObj : {};
  const speciesId =
    typeof d.speciesId === 'string' && d.speciesId ? d.speciesId : 'terrak';
  const species = getSpeciesById(speciesId);
  const name =
    typeof d.name === 'string' && d.name.trim()
      ? d.name
      : (species?.name || 'Dragón');

  return {
    uid: typeof d.uid === 'string' && d.uid ? d.uid : dUid,
    speciesId,
    name,
    level: safeInt(d.level, 1, 1),
    feeds: Math.min(3, safeInt(d.feeds, 0, 0)),
    rank: typeof d.rank === 'string' && VALID_RANKS.has(d.rank) ? d.rank : 'C',
    wins: safeInt(d.wins, 0, 0),
    habitatUid: typeof d.habitatUid === 'string' && d.habitatUid ? d.habitatUid : null,
    obtainedAt:
      typeof d.obtainedAt === 'number' && Number.isFinite(d.obtainedAt)
        ? d.obtainedAt
        : fallbackTime,
  };
}

function resolveBuildingSizeFallback(bVal) {
  if (bVal.type === 'habitat') {
    const habDef = HABITAT_DEFS?.[bVal.elementId || bVal.defId];
    return { w: habDef?.w ?? 3, h: habDef?.h ?? 3 };
  }
  const specKey =
    bVal.defId || (bVal.type === 'breeding' ? 'breeding_mountain' : bVal.type);
  const specDef = SPECIAL_BUILDINGS?.[specKey] || SPECIAL_BUILDINGS?.[bVal.type];
  return {
    w: specDef?.w ?? (bVal.type === 'farm' || bVal.type === 'hatchery' ? 2 : 3),
    h: specDef?.h ?? (bVal.type === 'farm' || bVal.type === 'hatchery' ? 2 : 3),
  };
}

function rectsOverlap(ax, az, aw, ah, bx, bz, bw, bh) {
  return ax < bx + bw && ax + aw > bx && az < bz + bh && az + ah > bz;
}

function isCellFreeOnIsland(islandId, gx, gz, w, h, buildings, islands) {
  const islandDef = ISLAND_DEFS?.[islandId];
  const islandState = islands?.[islandId];
  if (!islandDef || !islandState || !islandState.unlocked) return false;
  if (gx < 0 || gz < 0 || gx + w > islandDef.gridW || gz + h > islandDef.gridH) {
    return false;
  }

  for (const b of Object.values(buildings || {})) {
    if (!b || b.islandId !== islandId) continue;
    if (rectsOverlap(gx, gz, w, h, b.gx, b.gz, b.w || 1, b.h || 1)) {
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
}

function findFreeCellOnIsland(
  islandId,
  w,
  h,
  buildings,
  islands,
  preferredGx = null,
  preferredGz = null
) {
  const islandDef = ISLAND_DEFS?.[islandId];
  if (!islandDef || !islands?.[islandId]?.unlocked) return null;

  if (
    Number.isInteger(preferredGx) &&
    Number.isInteger(preferredGz) &&
    isCellFreeOnIsland(islandId, preferredGx, preferredGz, w, h, buildings, islands)
  ) {
    return { gx: preferredGx, gz: preferredGz };
  }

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
    if (isCellFreeOnIsland(islandId, c.gx, c.gz, w, h, buildings, islands)) {
      return { gx: c.gx, gz: c.gz };
    }
  }

  return null;
}

function uniqueBuildingUid(buildings, preferredUid) {
  if (!buildings[preferredUid]) return preferredUid;
  let i = 2;
  while (buildings[`${preferredUid}_${i}`]) i += 1;
  return `${preferredUid}_${i}`;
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
   * Crea un estado inicial limpio alineado con CONTRATO_MODULOS.md §5 y Fase 2.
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
        phase2Migrated: true,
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
        food: 300,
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
        bld_starter_hab_fuego: {
          uid: 'bld_starter_hab_fuego',
          islandId: 'isla_alba',
          type: 'habitat',
          defId: 'fuego',
          elementId: 'fuego',
          gx: 7,
          gz: 7,
          w: 3,
          h: 3,
          level: 1,
          storedGold: 30,
          dragonUids: ['drg_starter_2'],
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
        bld_starter_breeding: {
          uid: 'bld_starter_breeding',
          islandId: 'isla_alba',
          type: 'breeding',
          defId: 'breeding_mountain',
          gx: 2,
          gz: 7,
          w: 3,
          h: 3,
          level: 1,
          storedGold: 0,
          dragonUids: [],
          crop: null,
          upgradeTimer: null,
          breedingJob: null,
        },
        bld_starter_hatchery: {
          uid: 'bld_starter_hatchery',
          islandId: 'isla_alba',
          type: 'hatchery',
          defId: 'hatchery',
          gx: 2,
          gz: 4,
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
          level: 4,
          feeds: 0,
          rank: 'C',
          wins: 0,
          habitatUid: 'bld_starter_hab_tierra',
          obtainedAt: now,
        },
        drg_starter_2: {
          uid: 'drg_starter_2',
          speciesId: 'pyrolin',
          name: 'Pyrolin',
          level: 4,
          feeds: 0,
          rank: 'C',
          wins: 0,
          habitatUid: 'bld_starter_hab_fuego',
          obtainedAt: now,
        },
      },
      hatchery: {
        maxSlots: 1,
        eggs: [],
      },
      storageDragonUids: [],
      codex: {
        discoveredSpecies: ['terrak', 'pyrolin'],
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
   * Inicializa el estado a partir de datos guardados (validando versión, defaults y migración Fase 1 -> Fase 2).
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

    const now = Date.now();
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
        const sizeFallback = resolveBuildingSizeFallback(bVal);
        const normalized = {
          ...bVal,
          uid: bVal.uid || bUid,
          islandId: typeof bVal.islandId === 'string' && bVal.islandId ? bVal.islandId : 'isla_alba',
          gx: typeof bVal.gx === 'number' && Number.isFinite(bVal.gx) ? Math.floor(bVal.gx) : 0,
          gz: typeof bVal.gz === 'number' && Number.isFinite(bVal.gz) ? Math.floor(bVal.gz) : 0,
          w: safeInt(bVal.w, sizeFallback.w, 1),
          h: safeInt(bVal.h, sizeFallback.h, 1),
          level: safeInt(bVal.level, 1, 1),
          storedGold:
            typeof bVal.storedGold === 'number' && Number.isFinite(bVal.storedGold)
              ? Math.max(0, bVal.storedGold)
              : 0,
          dragonUids: Array.isArray(bVal.dragonUids) ? [...bVal.dragonUids] : [],
          crop: normalizeTimer(bVal.crop),
          upgradeTimer: normalizeTimer(bVal.upgradeTimer),
        };
        if (normalized.type === 'breeding' || bVal.breedingJob != null) {
          normalized.breedingJob = normalizeBreedingJob(bVal.breedingJob);
        }
        buildings[bUid] = normalized;
      }
    }

    const dragons = {};
    if (isPlainObject(cloned.dragons)) {
      for (const [dUid, dVal] of Object.entries(cloned.dragons)) {
        if (!isPlainObject(dVal)) continue;
        dragons[dUid] = normalizeDragon(dUid, dVal, now);
      }
    } else {
      for (const [dUid, dVal] of Object.entries(base.dragons)) {
        dragons[dUid] = { ...dVal };
      }
    }

    const hatchery = isPlainObject(cloned.hatchery) ? cloned.hatchery : {};
    const normalizedEggs = Array.isArray(hatchery.eggs)
      ? hatchery.eggs.map((egg, idx) => normalizeEgg(egg, idx)).filter(Boolean)
      : [];

    const storageDragonUids = Array.isArray(cloned.storageDragonUids)
      ? Array.from(
          new Set(
            cloned.storageDragonUids.filter((uid) => typeof uid === 'string' && Boolean(dragons[uid]))
          )
        )
      : [];

    const codex = isPlainObject(cloned.codex) ? cloned.codex : {};
    const discoveredSpecies = Array.from(
      new Set(
        (Array.isArray(codex.discoveredSpecies) ? codex.discoveredSpecies : [])
          .filter((id) => typeof id === 'string' && Boolean(id))
      )
    );
    const claimedRewards = Array.from(
      new Set(
        (Array.isArray(codex.claimedRewards) ? codex.claimedRewards : [])
          .filter((id) => typeof id === 'string' && Boolean(id))
      )
    );

    const campaign = isPlainObject(cloned.campaign) ? cloned.campaign : {};
    const arena = isPlainObject(cloned.arena) ? cloned.arena : {};

    let phase2Migrated = Boolean(meta.phase2Migrated);

    // Migración no destructiva Fase 1 -> Fase 2
    if (!phase2Migrated) {
      const hasBreeding = Object.values(buildings).some((b) => b && b.type === 'breeding');
      if (!hasBreeding) {
        const cell = findFreeCellOnIsland('isla_alba', 3, 3, buildings, islands, 2, 7);
        if (cell) {
          const bUid = uniqueBuildingUid(buildings, 'bld_starter_breeding');
          buildings[bUid] = {
            uid: bUid,
            islandId: 'isla_alba',
            type: 'breeding',
            defId: 'breeding_mountain',
            gx: cell.gx,
            gz: cell.gz,
            w: 3,
            h: 3,
            level: 1,
            storedGold: 0,
            dragonUids: [],
            crop: null,
            upgradeTimer: null,
            breedingJob: null,
          };
        }
      }

      const hasHatchery = Object.values(buildings).some((b) => b && b.type === 'hatchery');
      if (!hasHatchery) {
        const cell = findFreeCellOnIsland('isla_alba', 2, 2, buildings, islands, 2, 4);
        if (cell) {
          const hUid = uniqueBuildingUid(buildings, 'bld_starter_hatchery');
          buildings[hUid] = {
            uid: hUid,
            islandId: 'isla_alba',
            type: 'hatchery',
            defId: 'hatchery',
            gx: cell.gx,
            gz: cell.gz,
            w: 2,
            h: 2,
            level: 1,
            storedGold: 0,
            dragonUids: [],
            crop: null,
            upgradeTimer: null,
          };
        }
      }

      const dragonKeys = Object.keys(dragons);
      if (dragonKeys.length === 1 && dragons.drg_starter_1) {
        dragons.drg_starter_1.level = Math.max(4, dragons.drg_starter_1.level);

        const fuegoDef = HABITAT_DEFS?.fuego;
        let targetHab = null;
        for (const b of Object.values(buildings)) {
          if (!b || b.type !== 'habitat') continue;
          const elem = b.elementId || b.defId;
          if (elem !== 'fuego') continue;
          const lvlDef =
            fuegoDef?.levels?.find((l) => l.level === (b.level || 1)) || fuegoDef?.levels?.[0];
          const maxDragons = lvlDef?.maxDragons ?? 2;
          if (b.dragonUids.length < maxDragons) {
            targetHab = b;
            break;
          }
        }

        if (!targetHab) {
          const cell = findFreeCellOnIsland('isla_alba', 3, 3, buildings, islands, 7, 7);
          if (cell) {
            const habUid = uniqueBuildingUid(buildings, 'bld_starter_hab_fuego');
            targetHab = {
              uid: habUid,
              islandId: 'isla_alba',
              type: 'habitat',
              defId: 'fuego',
              elementId: 'fuego',
              gx: cell.gx,
              gz: cell.gz,
              w: 3,
              h: 3,
              level: 1,
              storedGold: 0,
              dragonUids: [],
              crop: null,
              upgradeTimer: null,
            };
            buildings[habUid] = targetHab;
          }
        }

        const drg2Uid = dragons.drg_starter_2 ? uniqueBuildingUid(dragons, 'drg_starter_2') : 'drg_starter_2';
        dragons[drg2Uid] = {
          uid: drg2Uid,
          speciesId: 'pyrolin',
          name: 'Pyrolin',
          level: 4,
          feeds: 0,
          rank: 'C',
          wins: 0,
          habitatUid: targetHab ? targetHab.uid : null,
          obtainedAt: now,
        };

        if (targetHab) {
          targetHab.dragonUids.push(drg2Uid);
        } else if (!storageDragonUids.includes(drg2Uid)) {
          storageDragonUids.push(drg2Uid);
        }

        if (!discoveredSpecies.includes('pyrolin')) {
          discoveredSpecies.push('pyrolin');
        }
      }

      phase2Migrated = true;
    }

    // Asegurar que todas las especies de dragones poseídos figuren en el códice
    for (const d of Object.values(dragons)) {
      if (d?.speciesId && !discoveredSpecies.includes(d.speciesId)) {
        discoveredSpecies.push(d.speciesId);
      }
    }

    this._state = {
      version: SAVE_VERSION,
      meta: {
        createdAt:
          typeof meta.createdAt === 'number' && Number.isFinite(meta.createdAt)
            ? meta.createdAt
            : base.meta.createdAt,
        lastTickAt:
          typeof meta.lastTickAt === 'number' && Number.isFinite(meta.lastTickAt)
            ? meta.lastTickAt
            : base.meta.lastTickAt,
        lastSavedAt:
          typeof meta.lastSavedAt === 'number' && Number.isFinite(meta.lastSavedAt)
            ? meta.lastSavedAt
            : base.meta.lastSavedAt,
        phase2Migrated,
        settings: {
          muted: typeof settings.muted === 'boolean' ? settings.muted : base.meta.settings.muted,
          volume:
            typeof settings.volume === 'number' && Number.isFinite(settings.volume)
              ? settings.volume
              : base.meta.settings.volume,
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
          lastRegenAt:
            typeof arenaEnergy.lastRegenAt === 'number' && Number.isFinite(arenaEnergy.lastRegenAt)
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
        eggs: normalizedEggs,
      },
      storageDragonUids,
      codex: {
        discoveredSpecies,
        claimedRewards,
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

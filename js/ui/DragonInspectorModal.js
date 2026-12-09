import { ELEMENTS } from '../data/elements.js';
import { getRarityConfig } from '../data/rarities.js';
import { getSpeciesById } from '../data/dragons.js';
import { getHabitatDef } from '../data/buildings.js';
import { getIslandDef } from '../data/islands.js';
import { ECONOMY_CONSTANTS, getFoodCostPerFeed } from '../data/progression.js';
import { stateStore } from '../core/StateStore.js';
import { DragonEngine } from '../core/DragonEngine.js';
import { UIManager } from './UIManager.js';

function formatNumber(value) {
  return Math.floor(Number(value) || 0).toLocaleString('es-ES');
}

function formatRate(value) {
  return Number(value || 0).toFixed(1).replace(/\.0$/, '');
}

function createElementBadge(elemId) {
  const elem = ELEMENTS[elemId] || ELEMENTS.tierra;
  const badge = document.createElement('span');
  badge.className = 'element-badge';
  badge.style.backgroundColor = elem.color;
  badge.textContent = `${elem.icon || ''} ${elem.name}`;
  return badge;
}

function createRarityBadge(rarityCode) {
  const rarity = getRarityConfig(rarityCode || 'C');
  const badge = document.createElement('span');
  badge.className = 'rarity-badge';
  badge.style.backgroundColor = rarity.color;
  badge.textContent = rarity.code;
  badge.title = rarity.name;
  return badge;
}

function getStageText(level) {
  if (typeof DragonEngine.getDragonStage === 'function' && typeof DragonEngine.getStageLabel === 'function') {
    const stage = DragonEngine.getDragonStage(level);
    return { stage, label: DragonEngine.getStageLabel(stage) };
  }
  if (level >= 15) return { stage: 'adult', label: 'Adulto' };
  if (level >= 5) return { stage: 'juvenile', label: 'Joven' };
  return { stage: 'baby', label: 'Cría' };
}

function getMilestoneText(level, maxLevel) {
  if (level >= maxLevel) return 'Nivel Máximo Alcanzado';
  if (level < 5) return 'Evoluciona a Joven en Nv. 5';
  if (level < 15) return 'Evoluciona a Adulto en Nv. 15';
  return 'Etapa Final (Adulto)';
}

function computeSafeStats(dragon, species) {
  if (typeof DragonEngine.getDragonStats === 'function') {
    const stats = DragonEngine.getDragonStats(dragon.uid);
    if (stats) return stats;
  }
  const rarity = getRarityConfig(species?.rarity || 'C');
  const level = Math.max(1, Number(dragon.level) || 1);
  const rankBonus = ECONOMY_CONSTANTS?.RANK_BONUSES?.[dragon.rank || 'C'] ?? 1.0;
  const stageInfo = getStageText(level);
  return {
    hp: Math.floor((species?.baseStats?.hp || 120) * rarity.statMult * (1 + 0.11 * (level - 1)) * rankBonus),
    atk: Math.floor((species?.baseStats?.atk || 25) * rarity.statMult * (1 + 0.09 * (level - 1)) * rankBonus),
    def: Math.floor((species?.baseStats?.def || 25) * rarity.statMult * (1 + 0.08 * (level - 1)) * rankBonus),
    spd: Math.floor((species?.baseStats?.spd || 20) * rarity.statMult * (1 + 0.05 * (level - 1)) * rankBonus),
    level,
    maxLevel: rarity.maxLevel,
    stage: stageInfo.stage,
    stageLabel: stageInfo.label,
    goldPerMin: (species?.baseGoldPerMin || 24) * rarity.goldMult * (1 + 0.14 * (level - 1)),
    feedCost: getFoodCostPerFeed(level, rarity.code),
    feedsPerLevel: ECONOMY_CONSTANTS?.FEEDS_PER_LEVEL || 4,
    rank: dragon.rank || 'C',
    rankBonus,
  };
}

function render(props = {}) {
  const { dragonUid = null } = props || {};
  const state = stateStore.getState();
  const dragon = dragonUid ? state?.dragons?.[dragonUid] : null;
  if (!state || !dragon) return null;

  const species = getSpeciesById(dragon.speciesId);
  const rarity = getRarityConfig(species?.rarity || 'C');
  const dragonName = dragon.name || species?.name || 'Dragón';

  const card = document.createElement('div');
  card.className = 'modal-card';
  card.setAttribute('role', 'document');

  // Header
  const header = document.createElement('div');
  header.className = 'modal-header';

  const headerMain = document.createElement('div');
  headerMain.className = 'modal-header-main';

  const titleRow = document.createElement('div');
  titleRow.className = 'modal-title-row';

  const titleEl = document.createElement('h2');
  titleEl.className = 'modal-title';
  titleEl.textContent = dragonName;

  const rarityBadgeEl = createRarityBadge(rarity.code);
  const stageBadgeEl = document.createElement('span');
  stageBadgeEl.className = 'dragon-stage-badge';

  titleRow.appendChild(titleEl);
  titleRow.appendChild(rarityBadgeEl);
  titleRow.appendChild(stageBadgeEl);

  const subEl = document.createElement('p');
  subEl.className = 'modal-subtitle';

  headerMain.appendChild(titleRow);
  headerMain.appendChild(subEl);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'modal-close-btn';
  closeBtn.setAttribute('aria-label', 'Cerrar inspector de dragón');
  closeBtn.setAttribute('data-action', 'close-modal');
  closeBtn.textContent = '✕';

  header.appendChild(headerMain);
  header.appendChild(closeBtn);
  card.appendChild(header);

  // Body
  const body = document.createElement('div');
  body.className = 'modal-body';

  // Hero / Identidad & Stats
  const heroSection = document.createElement('div');
  heroSection.className = 'inspector-section dragon-hero-card';

  const metaBadgesRow = document.createElement('div');
  metaBadgesRow.className = 'catalog-item-meta';
  for (const elId of species?.elements || ['tierra']) {
    metaBadgesRow.appendChild(createElementBadge(elId));
  }
  const rankChip = document.createElement('span');
  rankChip.className = 'meta-chip';
  rankChip.textContent = `Rango ${dragon.rank || 'C'}`;
  metaBadgesRow.appendChild(rankChip);

  const goldChip = document.createElement('span');
  goldChip.className = 'meta-chip meta-chip--gold';
  metaBadgesRow.appendChild(goldChip);

  heroSection.appendChild(metaBadgesRow);

  if (species?.description) {
    const descEl = document.createElement('p');
    descEl.className = 'modal-subtitle';
    descEl.textContent = species.description;
    heroSection.appendChild(descEl);
  }

  const statsGrid = document.createElement('div');
  statsGrid.className = 'dragon-stats-grid';

  const makeStatTile = (label, toneClass = '') => {
    const tile = document.createElement('div');
    tile.className = `dragon-stat-tile${toneClass ? ` ${toneClass}` : ''}`;
    const lbl = document.createElement('span');
    lbl.className = 'inspector-stat-label';
    lbl.textContent = label;
    const val = document.createElement('strong');
    val.className = 'inspector-stat-value';
    tile.appendChild(lbl);
    tile.appendChild(val);
    statsGrid.appendChild(tile);
    return val;
  };

  const hpValEl = makeStatTile('HP', 'is-hp');
  const atkValEl = makeStatTile('ATK', 'is-atk');
  const defValEl = makeStatTile('DEF', 'is-def');
  const spdValEl = makeStatTile('SPD', 'is-spd');

  heroSection.appendChild(statsGrid);
  body.appendChild(heroSection);

  // Alimentación y Evolución
  const feedSection = document.createElement('div');
  feedSection.className = 'inspector-section';

  const feedHeaderRow = document.createElement('div');
  feedHeaderRow.className = 'breed-picker-head';

  const feedTitle = document.createElement('span');
  feedTitle.className = 'inspector-section-title';
  feedTitle.textContent = 'Alimentación';

  const foodBalancePill = document.createElement('span');
  foodBalancePill.className = 'meta-chip meta-chip--food';

  feedHeaderRow.appendChild(feedTitle);
  feedHeaderRow.appendChild(foodBalancePill);

  const feedBarWrap = document.createElement('div');
  feedBarWrap.className = 'feed-bar-wrap';

  const feedSegmentsRow = document.createElement('div');
  feedSegmentsRow.className = 'feed-segments';
  const segmentNodes = [];
  for (let i = 0; i < 4; i++) {
    const seg = document.createElement('div');
    seg.className = 'feed-segment';
    feedSegmentsRow.appendChild(seg);
    segmentNodes.push(seg);
  }

  const feedMetaRow = document.createElement('div');
  feedMetaRow.className = 'breed-picker-head';

  const feedCountLabel = document.createElement('span');
  feedCountLabel.className = 'inspector-stat-label';

  const feedCostLabel = document.createElement('span');
  feedCostLabel.className = 'inspector-stat-label';

  feedMetaRow.appendChild(feedCountLabel);
  feedMetaRow.appendChild(feedCostLabel);

  const milestoneEl = document.createElement('div');
  milestoneEl.className = 'feed-milestone-note';

  feedBarWrap.appendChild(feedSegmentsRow);
  feedBarWrap.appendChild(feedMetaRow);
  feedBarWrap.appendChild(milestoneEl);

  const feedActionsRow = document.createElement('div');
  feedActionsRow.className = 'feed-actions-row';

  const feedOneBtn = document.createElement('button');
  feedOneBtn.type = 'button';
  feedOneBtn.className = 'btn btn--success btn--feed-hold';

  const feedLevelBtn = document.createElement('button');
  feedLevelBtn.type = 'button';
  feedLevelBtn.className = 'btn btn--primary';

  feedActionsRow.appendChild(feedOneBtn);
  feedActionsRow.appendChild(feedLevelBtn);

  const holdHint = document.createElement('p');
  holdHint.className = 'modal-subtitle';
  holdHint.textContent = 'Tip: Mantén presionado Alimentar para dar raciones seguidas.';

  feedSection.appendChild(feedHeaderRow);
  feedSection.appendChild(feedBarWrap);
  feedSection.appendChild(feedActionsRow);
  feedSection.appendChild(holdHint);
  body.appendChild(feedSection);

  // Ubicación y Gestión
  const locSection = document.createElement('div');
  locSection.className = 'inspector-section';

  const locTitle = document.createElement('div');
  locTitle.className = 'inspector-section-title';
  locTitle.textContent = 'Ubicación';

  const locBanner = document.createElement('div');
  locBanner.className = 'limit-banner';

  const locNameEl = document.createElement('span');
  const locOccEl = document.createElement('span');
  locOccEl.className = 'limit-pill';

  const currentHab = dragon.habitatUid ? state.buildings?.[dragon.habitatUid] : null;
  if (currentHab) {
    const habDef = getHabitatDef(currentHab.elementId || currentHab.defId);
    const islandDef = getIslandDef(currentHab.islandId);
    const lvlIdx = Math.max(0, (Number(currentHab.level) || 1) - 1);
    const maxDragons = habDef?.levels?.[lvlIdx]?.maxDragons || 2;
    const occ = Array.isArray(currentHab.dragonUids) ? currentHab.dragonUids.length : 0;
    locNameEl.textContent = `${habDef?.name || 'Hábitat'} · ${islandDef?.name || currentHab.islandId}`;
    locOccEl.textContent = `${occ} / ${maxDragons}`;
  } else {
    locNameEl.textContent = 'Almacén de Dragones';
    locOccEl.textContent = 'Reserva';
  }

  locBanner.appendChild(locNameEl);
  locBanner.appendChild(locOccEl);
  locSection.appendChild(locTitle);
  locSection.appendChild(locBanner);

  const locActions = document.createElement('div');
  locActions.className = 'dragon-location-actions';

  const compatibleHabs =
    typeof DragonEngine.getCompatibleHabitats === 'function'
      ? (DragonEngine.getCompatibleHabitats(dragonUid, { onlyWithSpace: true }) || []).filter(
          (h) => h && h.uid !== dragon.habitatUid
        )
      : [];

  for (const hab of compatibleHabs) {
    const habDef = getHabitatDef(hab.elementId || hab.defId);
    const islandDef = getIslandDef(hab.islandId);
    const lvlIdx = Math.max(0, (Number(hab.level) || 1) - 1);
    const maxDragons = habDef?.levels?.[lvlIdx]?.maxDragons || 2;
    const occ = Array.isArray(hab.dragonUids) ? hab.dragonUids.length : 0;

    const moveHabBtn = document.createElement('button');
    moveHabBtn.type = 'button';
    moveHabBtn.className = 'btn btn--secondary btn--full';
    moveHabBtn.textContent = `Mover a ${habDef?.name || 'Hábitat'} (${islandDef?.name || hab.islandId} · ${occ}/${maxDragons})`;
    moveHabBtn.addEventListener('click', () => {
      const res = DragonEngine.assignDragonToHabitat(dragonUid, hab.uid);
      if (!res || res.ok === false) {
        UIManager.showToast(res?.error || 'No se pudo mover al hábitat', 'warning');
      } else {
        UIManager.showToast(`¡${dragonName} movido a ${habDef?.name || 'Hábitat'}!`, 'success');
      }
      UIManager.refreshActiveModal();
    });
    locActions.appendChild(moveHabBtn);
  }

  const toStorageBtn = document.createElement('button');
  toStorageBtn.type = 'button';
  toStorageBtn.className = 'btn btn--secondary btn--full';
  toStorageBtn.disabled = !dragon.habitatUid;
  toStorageBtn.textContent = dragon.habitatUid ? 'Enviar a Almacén' : 'En Almacén actualmente';
  if (dragon.habitatUid) {
    toStorageBtn.addEventListener('click', () => {
      const res = DragonEngine.moveDragonToStorage(dragonUid);
      if (!res || res.ok === false) {
        UIManager.showToast(res?.error || 'No se pudo enviar al Almacén', 'warning');
      } else {
        UIManager.showToast(`${dragonName} enviado al Almacén`, 'info');
      }
      UIManager.refreshActiveModal();
    });
  }
  locActions.appendChild(toStorageBtn);

  // Botón Vender con doble toque de confirmación segura
  const sellBtn = document.createElement('button');
  sellBtn.type = 'button';
  sellBtn.className = 'btn btn--secondary btn--full';

  let confirmingSell = false;
  let sellResetTimeout = null;

  const syncSellButton = () => {
    const latestState = stateStore.getState();
    const latestDragon = latestState?.dragons?.[dragonUid];
    if (!latestDragon) return;

    const allDragons =
      typeof DragonEngine.getAllDragons === 'function'
        ? DragonEngine.getAllDragons()
        : Object.values(latestState?.dragons || {});
    const isBusy =
      typeof DragonEngine.isDragonBusyBreeding === 'function' &&
      DragonEngine.isDragonBusyBreeding(dragonUid);
    const lvl = Math.max(1, Number(latestDragon.level) || 1);
    const sellGold = Math.round((species?.sellGold || 75) * (1 + 0.15 * (lvl - 1)));

    if (isBusy) {
      sellBtn.disabled = true;
      sellBtn.className = 'btn btn--secondary btn--full';
      sellBtn.textContent = 'Vender (ocupado en crianza)';
      confirmingSell = false;
      return;
    }

    if (allDragons.length <= 1) {
      sellBtn.disabled = true;
      sellBtn.className = 'btn btn--secondary btn--full';
      sellBtn.textContent = 'Vender (último dragón)';
      confirmingSell = false;
      return;
    }

    sellBtn.disabled = false;
    if (confirmingSell) {
      sellBtn.className = 'btn btn--danger btn--full';
      sellBtn.textContent = `¿Confirmar venta de ${dragonName}? (+${formatNumber(sellGold)} 🪙)`;
    } else {
      sellBtn.className = 'btn btn--secondary btn--full';
      sellBtn.textContent = `Vender (+${formatNumber(sellGold)} 🪙)`;
    }
  };

  sellBtn.addEventListener('click', () => {
    if (sellBtn.disabled) return;
    if (!confirmingSell) {
      confirmingSell = true;
      syncSellButton();
      if (sellResetTimeout !== null) clearTimeout(sellResetTimeout);
      sellResetTimeout = setTimeout(() => {
        sellResetTimeout = null;
        if (!card.isConnected) return;
        confirmingSell = false;
        syncSellButton();
      }, 4500);
      return;
    }

    if (sellResetTimeout !== null) {
      clearTimeout(sellResetTimeout);
      sellResetTimeout = null;
    }
    const res = DragonEngine.sellDragon(dragonUid);
    if (!res || res.ok === false) {
      confirmingSell = false;
      syncSellButton();
      UIManager.showToast(res?.error || 'No se pudo vender el dragón', 'warning');
      return;
    }
    UIManager.showToast(
      `+${formatNumber(res.goldGained)} Oro por vender a ${dragonName}`,
      'success'
    );
    UIManager.closeModal();
  });

  locActions.appendChild(sellBtn);
  locSection.appendChild(locActions);
  body.appendChild(locSection);

  // Sync in-place para soportar tap rápido y mantener presionado sin destruir DOM
  const syncDragonView = () => {
    const latestState = stateStore.getState();
    const latestDragon = latestState?.dragons?.[dragonUid];
    if (!latestDragon) return false;

    const stats = computeSafeStats(latestDragon, species);
    const feeds = Math.max(0, Math.min(4, Number(latestDragon.feeds) || 0));
    const feedsPerLevel = stats.feedsPerLevel || 4;
    const remainingFeeds = Math.max(1, feedsPerLevel - feeds);
    const singleCost = Math.max(0, Number(stats.feedCost) || 0);
    const levelUpCost = singleCost * remainingFeeds;
    const playerFood = Math.max(0, Number(latestState?.player?.food) || 0);
    const isMax = stats.level >= stats.maxLevel;

    subEl.textContent = `Nv. ${stats.level} / ${stats.maxLevel} · ${rarity.name}`;
    stageBadgeEl.textContent = stats.stageLabel;
    stageBadgeEl.className = `dragon-stage-badge is-${stats.stage}`;
    goldChip.textContent = `${formatRate(stats.goldPerMin)} oro/min`;

    hpValEl.textContent = formatNumber(stats.hp);
    atkValEl.textContent = formatNumber(stats.atk);
    defValEl.textContent = formatNumber(stats.def);
    spdValEl.textContent = formatNumber(stats.spd);

    foodBalancePill.textContent = `🍓 ${formatNumber(playerFood)}`;

    for (let i = 0; i < segmentNodes.length; i++) {
      segmentNodes[i].classList.toggle('is-filled', i < feeds);
    }

    feedCountLabel.textContent = isMax ? 'Nivel máximo' : `Raciones: ${feeds} / ${feedsPerLevel}`;
    feedCostLabel.textContent = isMax ? '—' : `Siguiente: ${formatNumber(singleCost)} 🍓`;
    milestoneEl.textContent = getMilestoneText(stats.level, stats.maxLevel);

    if (isMax) {
      feedOneBtn.disabled = true;
      feedOneBtn.textContent = 'Nivel Máximo';
      feedLevelBtn.disabled = true;
      feedLevelBtn.textContent = 'Nivel Máximo';
    } else {
      const canFeedOne = playerFood >= singleCost;
      const canFeedLevel = playerFood >= levelUpCost;
      feedOneBtn.disabled = !canFeedOne;
      feedOneBtn.textContent = canFeedOne
        ? `Alimentar (${formatNumber(singleCost)} 🍓)`
        : `Alimentar (${formatNumber(singleCost)} 🍓 insuf.)`;

      feedLevelBtn.disabled = !canFeedLevel;
      feedLevelBtn.textContent = `Subir Nivel (×${remainingFeeds} · ${formatNumber(levelUpCost)} 🍓)`;
    }

    syncSellButton();
    return true;
  };

  const performFeed = (times = 1) => {
    const latestState = stateStore.getState();
    const latestDragon = latestState?.dragons?.[dragonUid];
    if (!latestDragon) return false;

    const res = DragonEngine.feedDragon(dragonUid, times);
    if (!res || res.ok === false) {
      UIManager.showToast(res?.error || 'No se pudo alimentar al dragón', 'warning');
      syncDragonView();
      return false;
    }

    if (res.evolved) {
      const nextStageLabel =
        typeof DragonEngine.getStageLabel === 'function'
          ? DragonEngine.getStageLabel(res.newStage)
          : getStageText(res.newLevel).label;
      UIManager.showToast(
        `¡${dragonName} evolucionó a ${nextStageLabel} (Nv. ${res.newLevel})!`,
        'success',
        3800
      );
    } else if (res.leveledUp) {
      UIManager.showToast(`¡${dragonName} subió al Nivel ${res.newLevel}!`, 'success');
    }

    syncDragonView();

    const updatedState = stateStore.getState();
    const updatedDragon = updatedState?.dragons?.[dragonUid];
    if (!updatedDragon) return false;
    const nextStats = computeSafeStats(updatedDragon, species);
    const nextFood = Math.max(0, Number(updatedState?.player?.food) || 0);
    return nextStats.level < nextStats.maxLevel && nextFood >= nextStats.feedCost;
  };

  // Soporte táctil para tap simple y mantener presionado (350ms delay, 220ms repeat)
  let holdTimeoutId = null;
  let holdIntervalId = null;
  let didRepeat = false;

  const stopHold = () => {
    if (holdTimeoutId !== null) {
      clearTimeout(holdTimeoutId);
      holdTimeoutId = null;
    }
    if (holdIntervalId !== null) {
      clearInterval(holdIntervalId);
      holdIntervalId = null;
    }
  };

  feedOneBtn.addEventListener('pointerdown', (event) => {
    if (feedOneBtn.disabled) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    stopHold();
    didRepeat = false;

    holdTimeoutId = setTimeout(() => {
      holdTimeoutId = null;
      if (!card.isConnected || feedOneBtn.disabled) return;
      didRepeat = true;
      const keepGoing = performFeed(1);
      if (!keepGoing) return;

      holdIntervalId = setInterval(() => {
        if (!card.isConnected || feedOneBtn.disabled) {
          stopHold();
          return;
        }
        const ok = performFeed(1);
        if (!ok) {
          stopHold();
        }
      }, 220);
    }, 350);
  });

  feedOneBtn.addEventListener('pointerup', stopHold);
  feedOneBtn.addEventListener('pointercancel', stopHold);
  feedOneBtn.addEventListener('pointerleave', stopHold);
  feedOneBtn.addEventListener('contextmenu', (event) => event.preventDefault());

  feedOneBtn.addEventListener('click', () => {
    stopHold();
    if (didRepeat) {
      didRepeat = false;
      return;
    }
    performFeed(1);
  });

  feedLevelBtn.addEventListener('click', () => {
    const latestDragon = stateStore.getState()?.dragons?.[dragonUid];
    if (!latestDragon) return;
    const remFeeds = Math.max(1, 4 - (Number(latestDragon.feeds) || 0));
    performFeed(remFeeds);
  });

  const footer = document.createElement('div');
  footer.className = 'modal-footer';

  const backToBookBtn = document.createElement('button');
  backToBookBtn.type = 'button';
  backToBookBtn.className = 'btn btn--secondary btn--full';
  backToBookBtn.textContent = 'Ver Libro de Dragones';
  backToBookBtn.addEventListener('click', () => {
    UIManager.openModal('dragon_book', { tab: 'dragons' });
  });
  footer.appendChild(backToBookBtn);

  card.appendChild(body);
  card.appendChild(footer);

  syncDragonView();
  return card;
}

export const DragonInspectorModal = {
  render,
};

export default DragonInspectorModal;

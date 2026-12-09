import { ELEMENTS } from '../data/elements.js';
import { getRarityConfig } from '../data/rarities.js';
import { getSpeciesById } from '../data/dragons.js';
import {
  FARM_RECIPES,
  SPECIAL_BUILDINGS,
  OBSTACLE_DEFS,
  getHabitatDef,
  getBuildingDef,
} from '../data/buildings.js';
import { ECONOMY_CONSTANTS, getGemSkipCost } from '../data/progression.js';
import { eventBus } from '../core/EventBus.js';
import { stateStore } from '../core/StateStore.js';
import { TimeManager } from '../core/TimeManager.js';
import { EconomyEngine } from '../core/EconomyEngine.js';
import { IslandEngine } from '../core/IslandEngine.js';
import { DragonEngine } from '../core/DragonEngine.js';
import { UIManager } from './UIManager.js';

function formatNumber(value) {
  return Math.floor(Number(value) || 0).toLocaleString('es-ES');
}

function formatDuration(ms) {
  const totalSec = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
  if (totalSec === 0) return '0 s';
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${hours} h ${String(mins).padStart(2, '0')} m`;
  }
  if (mins > 0) {
    return `${mins} m ${String(secs).padStart(2, '0')} s`;
  }
  return `${secs} s`;
}

function getSkipLabel(remainingMs) {
  const freeThreshold = ECONOMY_CONSTANTS?.FREE_SKIP_THRESHOLD_MS ?? 120000;
  if (remainingMs < freeThreshold) {
    return { label: 'Acelerar Gratis', costGems: 0, isFree: true };
  }
  const cost = getGemSkipCost(remainingMs);
  return { label: `Acelerar (${cost} 💎)`, costGems: cost, isFree: false };
}

function createHeader(titleText, subtitleText, badgeEl = null) {
  const header = document.createElement('div');
  header.className = 'modal-header';

  const headerMain = document.createElement('div');
  headerMain.className = 'modal-header-main';

  const titleRow = document.createElement('div');
  titleRow.className = 'modal-title-row';

  const title = document.createElement('h2');
  title.className = 'modal-title';
  title.textContent = titleText;
  titleRow.appendChild(title);

  if (badgeEl) {
    titleRow.appendChild(badgeEl);
  }

  headerMain.appendChild(titleRow);

  if (subtitleText) {
    const sub = document.createElement('p');
    sub.className = 'modal-subtitle';
    sub.textContent = subtitleText;
    headerMain.appendChild(sub);
  }

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'modal-close-btn';
  closeBtn.setAttribute('aria-label', 'Cerrar inspector');
  closeBtn.setAttribute('data-action', 'close-modal');
  closeBtn.textContent = '✕';

  header.appendChild(headerMain);
  header.appendChild(closeBtn);
  return header;
}

function getUpgradeBenefitText(building, nextLevelDef) {
  if (building.type === 'habitat') {
    return `Nv. ${nextLevelDef.level}: hasta ${nextLevelDef.maxDragons} dragones · Cap. ${formatNumber(nextLevelDef.maxGoldCap)} Oro`;
  }
  if (building.type === 'breeding') {
    const maxRarity = getRarityConfig(nextLevelDef.maxRarity || 'VR');
    return `Nv. ${nextLevelDef.level}: velocidad ×${nextLevelDef.speedMult ?? 1} · hasta rareza ${maxRarity.name}`;
  }
  if (building.type === 'hatchery') {
    return `Nv. ${nextLevelDef.level}: ${nextLevelDef.baseSlots ?? nextLevelDef.level} slots base · velocidad ×${nextLevelDef.speedMult ?? 1}`;
  }
  return `Nv. ${nextLevelDef.level}: multiplicador de cosecha ×${nextLevelDef.yieldMult ?? 1}`;
}

function renderUpgradeSection(building, def, state, liveTimers) {
  const section = document.createElement('div');
  section.className = 'inspector-section';

  const title = document.createElement('div');
  title.className = 'inspector-section-title';
  title.textContent = 'Mejora de Edificio';
  section.appendChild(title);

  const playerLevel = state?.player?.level || 1;
  const currentLevel = building.level || 1;
  const nextLevelDef = def?.levels?.[currentLevel] || null;

  if (building.upgradeTimer) {
    const isFinished = TimeManager.isFinished(building.upgradeTimer);
    if (isFinished) {
      const note = document.createElement('p');
      note.className = 'modal-subtitle';
      note.textContent = '¡Mejora completada!';
      section.appendChild(note);
      return section;
    }

    const rem = TimeManager.getRemainingMs(building.upgradeTimer);
    const countdownEl = document.createElement('div');
    countdownEl.className = 'inspector-stat-value';
    countdownEl.textContent = `Mejorando a Nv. ${currentLevel + 1} · ${formatDuration(rem)}`;

    const skipInfo = getSkipLabel(rem);
    const skipBtn = document.createElement('button');
    skipBtn.type = 'button';
    skipBtn.className = 'btn btn--gems btn--full';
    skipBtn.textContent = skipInfo.label;
    skipBtn.disabled = !skipInfo.isFree && (state?.player?.gems || 0) < skipInfo.costGems;
    skipBtn.addEventListener('click', () => {
      const res = EconomyEngine.skipTimerWithGems({ kind: 'upgrade', buildingUid: building.uid });
      if (res === false || res?.ok === false) {
        UIManager.showToast(res?.reason || res?.error || 'Gemas insuficientes', 'warning');
      } else {
        UIManager.showToast(`¡${def?.name || 'Edificio'} mejorado!`, 'success');
      }
      UIManager.refreshActiveModal();
    });

    liveTimers.push(() => {
      const current = stateStore.getState()?.buildings?.[building.uid]?.upgradeTimer;
      if (!current || TimeManager.isFinished(current)) {
        UIManager.refreshActiveModal();
        return;
      }
      const nextRem = TimeManager.getRemainingMs(current);
      countdownEl.textContent = `Mejorando a Nv. ${currentLevel + 1} · ${formatDuration(nextRem)}`;
      const nextSkip = getSkipLabel(nextRem);
      skipBtn.textContent = nextSkip.label;
      skipBtn.disabled = !nextSkip.isFree && (stateStore.getState()?.player?.gems || 0) < nextSkip.costGems;
    });

    section.appendChild(countdownEl);
    section.appendChild(skipBtn);
    return section;
  }

  if (!nextLevelDef) {
    const maxBtn = document.createElement('button');
    maxBtn.type = 'button';
    maxBtn.className = 'btn btn--secondary btn--full';
    maxBtn.disabled = true;
    maxBtn.textContent = `Nivel Máximo Alcanzado (Nv. ${currentLevel})`;
    section.appendChild(maxBtn);
    return section;
  }

  const reqLvl = nextLevelDef.reqPlayerLevel || 1;
  const levelLocked = playerLevel < reqLvl;
  const canAfford = EconomyEngine.canAfford({ gold: nextLevelDef.costGold });

  const benefitText = getUpgradeBenefitText(building, nextLevelDef);

  const desc = document.createElement('p');
  desc.className = 'modal-subtitle';
  desc.textContent = benefitText;

  const upgradeBtn = document.createElement('button');
  upgradeBtn.type = 'button';
  upgradeBtn.className = `btn btn--full ${!levelLocked && canAfford ? 'btn--primary' : 'btn--secondary'}`;
  upgradeBtn.disabled = levelLocked || !canAfford;

  if (levelLocked) {
    upgradeBtn.textContent = `Mejorar · Requiere Nv. Jugador ${reqLvl}`;
  } else if (!canAfford) {
    upgradeBtn.textContent = `Mejorar (${formatNumber(nextLevelDef.costGold)} Oro insuf.)`;
  } else {
    upgradeBtn.textContent = `Mejorar a Nv. ${nextLevelDef.level} · ${formatNumber(nextLevelDef.costGold)} Oro`;
    upgradeBtn.addEventListener('click', () => {
      const res = IslandEngine.upgradeBuilding(building.uid);
      if (!res || res?.ok === false) {
        UIManager.showToast(res?.reason || res?.error || 'No se pudo mejorar', 'warning');
      } else {
        const updated = stateStore.getState()?.buildings?.[building.uid];
        UIManager.showToast(
          updated?.upgradeTimer ? 'Mejora iniciada' : `¡Mejorado a Nv. ${nextLevelDef.level}!`,
          'success'
        );
      }
      UIManager.refreshActiveModal();
    });
  }

  section.appendChild(desc);
  section.appendChild(upgradeBtn);
  return section;
}

function renderHabitatInspector(building, state, liveTimers) {
  const elemId = building.elementId || building.defId;
  const habDef = getHabitatDef(elemId);
  const elem = ELEMENTS[elemId] || ELEMENTS.tierra;
  const levelIdx = Math.max(0, (building.level || 1) - 1);
  const levelDef = habDef?.levels?.[levelIdx] || habDef?.levels?.[0];
  const maxCap = levelDef?.maxGoldCap || 1500;
  const maxDragons = levelDef?.maxDragons || 2;

  const badge = document.createElement('span');
  badge.className = 'element-badge';
  badge.style.backgroundColor = elem.color;
  badge.textContent = `${elem.icon || ''} ${elem.name}`;

  const card = document.createElement('div');
  card.className = 'modal-card';
  card.setAttribute('role', 'document');

  card.appendChild(
    createHeader(habDef?.name || 'Hábitat', `Nivel ${building.level || 1} · Celda (${building.gx}, ${building.gz})`, badge)
  );

  const body = document.createElement('div');
  body.className = 'modal-body';

  // Producción y Oro acumulado
  const goldSection = document.createElement('div');
  goldSection.className = 'inspector-section';

  const goldTitle = document.createElement('div');
  goldTitle.className = 'inspector-section-title';
  goldTitle.textContent = 'Tesorería del Hábitat';

  const statGrid = document.createElement('div');
  statGrid.className = 'inspector-stat-grid';

  const storedBox = document.createElement('div');
  storedBox.className = 'inspector-stat-box';
  const storedLabel = document.createElement('span');
  storedLabel.className = 'inspector-stat-label';
  storedLabel.textContent = 'Oro acumulado';
  const storedVal = document.createElement('strong');
  storedVal.className = 'inspector-stat-value';
  storedVal.style.color = 'var(--accent-gold)';

  storedBox.appendChild(storedLabel);
  storedBox.appendChild(storedVal);

  const rateBox = document.createElement('div');
  rateBox.className = 'inspector-stat-box';
  const rateLabel = document.createElement('span');
  rateLabel.className = 'inspector-stat-label';
  rateLabel.textContent = 'Producción';
  const rateVal = document.createElement('strong');
  rateVal.className = 'inspector-stat-value';
  const ratePerMin = TimeManager.getHabitatGoldPerMinute(building, state);
  rateVal.textContent = `${Number(ratePerMin).toFixed(1).replace(/\.0$/, '')} oro/min`;
  rateBox.appendChild(rateLabel);
  rateBox.appendChild(rateVal);

  statGrid.appendChild(storedBox);
  statGrid.appendChild(rateBox);

  const progressTrack = document.createElement('div');
  progressTrack.className = 'progress-track';
  const progressFill = document.createElement('div');
  progressFill.className = 'progress-fill progress-fill--gold';
  progressTrack.appendChild(progressFill);

  const collectBtn = document.createElement('button');
  collectBtn.type = 'button';
  collectBtn.className = 'btn btn--gold btn--full';

  const syncGoldDisplay = () => {
    const latest = stateStore.getState()?.buildings?.[building.uid] || building;
    const stored = Math.floor(Number(latest.storedGold) || 0);
    const pct = Math.min(100, Math.round((stored / maxCap) * 100));
    storedVal.textContent = `${formatNumber(stored)} / ${formatNumber(maxCap)}`;
    progressFill.style.width = `${pct}%`;
    collectBtn.disabled = stored < 1;
    collectBtn.textContent = stored >= 1 ? `Recolectar Oro (+${formatNumber(stored)})` : 'Recolectar Oro (vacío)';
  };

  syncGoldDisplay();
  liveTimers.push(syncGoldDisplay);

  collectBtn.addEventListener('click', () => {
    const res = EconomyEngine.collectHabitatGold(building.uid);
    const amount = typeof res === 'number' ? res : (res?.amount ?? res?.collected ?? 0);
    if (amount > 0) {
      UIManager.showToast(`+${formatNumber(amount)} Oro recolectado`, 'success');
    }
    UIManager.refreshActiveModal();
  });

  goldSection.appendChild(goldTitle);
  goldSection.appendChild(statGrid);
  goldSection.appendChild(progressTrack);
  goldSection.appendChild(collectBtn);
  body.appendChild(goldSection);

  // Dragones alojados
  const dragonsSection = document.createElement('div');
  dragonsSection.className = 'inspector-section';

  const dragonUids = Array.isArray(building.dragonUids) ? building.dragonUids : [];
  const dragonsTitle = document.createElement('div');
  dragonsTitle.className = 'inspector-section-title';
  dragonsTitle.textContent = `Dragones Alojados (${dragonUids.length} / ${maxDragons})`;
  dragonsSection.appendChild(dragonsTitle);

  if (dragonUids.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-note';
    empty.textContent = `Sin dragones asignados (producción ambiente: ${habDef?.ambientGoldPerMin || 0} oro/min)`;
    dragonsSection.appendChild(empty);
  } else {
    const list = document.createElement('div');
    list.className = 'dragon-list';
    for (const dUid of dragonUids) {
      const dragon = state.dragons?.[dUid];
      if (!dragon) continue;
      const species = getSpeciesById(dragon.speciesId);
      const rarity = getRarityConfig(species?.rarity || 'C');
      const dLevel = Math.max(1, Number(dragon.level) || 1);
      const stage = DragonEngine.getDragonStage(dLevel);
      const stageLabel = DragonEngine.getStageLabel(stage);
      const dRate = DragonEngine.getGoldPerMinute(dUid) || ((species?.baseGoldPerMin || 20) * rarity.goldMult * (1 + 0.14 * (dLevel - 1)));

      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'dragon-chip';
      chip.style.width = '100%';
      chip.style.minHeight = '44px';
      chip.style.textAlign = 'left';
      chip.style.cursor = 'pointer';
      chip.setAttribute('data-dragon-uid', dUid);

      const left = document.createElement('div');
      left.className = 'dragon-chip-left';
      left.style.flexWrap = 'wrap';

      const rBadge = document.createElement('span');
      rBadge.className = 'rarity-badge';
      rBadge.style.backgroundColor = rarity.color;
      rBadge.textContent = rarity.code;

      const dName = document.createElement('span');
      dName.className = 'dragon-chip-name';
      dName.textContent = `${dragon.name || species?.name || 'Dragón'} Nv.${dLevel}`;

      const stageBadge = document.createElement('span');
      stageBadge.className = `dragon-stage-badge is-${stage}`;
      stageBadge.textContent = stageLabel;

      left.appendChild(rBadge);
      left.appendChild(dName);
      left.appendChild(stageBadge);

      const right = document.createElement('div');
      right.style.display = 'flex';
      right.style.alignItems = 'center';
      right.style.gap = '6px';
      right.style.flexShrink = '0';

      const dRateEl = document.createElement('span');
      dRateEl.className = 'dragon-chip-rate';
      dRateEl.textContent = `${dRate.toFixed(1).replace(/\.0$/, '')} oro/min`;

      const inspectTag = document.createElement('span');
      inspectTag.className = 'meta-chip';
      inspectTag.textContent = 'Inspeccionar ›';

      right.appendChild(dRateEl);
      right.appendChild(inspectTag);

      chip.appendChild(left);
      chip.appendChild(right);
      chip.addEventListener('click', () => {
        UIManager.openModal('dragon_inspector', { dragonUid: dUid });
      });

      list.appendChild(chip);
    }
    dragonsSection.appendChild(list);
  }

  // Botón rápido para traer dragón compatible del Almacén si hay espacio libre
  if (dragonUids.length < maxDragons && Array.isArray(state.storageDragonUids) && state.storageDragonUids.length > 0) {
    const compatibleFromStorage = state.storageDragonUids.filter((sUid) => {
      const sDragon = state.dragons?.[sUid];
      return sDragon && DragonEngine.canHabitatAcceptDragon(building.uid, sUid);
    });

    if (compatibleFromStorage.length > 0) {
      const storageWrap = document.createElement('div');
      storageWrap.className = 'dragon-location-actions';

      for (const sUid of compatibleFromStorage) {
        const sDragon = state.dragons[sUid];
        const sSpec = getSpeciesById(sDragon.speciesId);
        const sName = sDragon.name || sSpec?.name || 'Dragón';
        const assignBtn = document.createElement('button');
        assignBtn.type = 'button';
        assignBtn.className = 'btn btn--primary btn--full';
        assignBtn.textContent = `Traer del Almacén: ${sName} (Nv.${sDragon.level || 1})`;
        assignBtn.addEventListener('click', () => {
          const res = DragonEngine.assignDragonToHabitat(sUid, building.uid);
          if (!res || res.ok === false) {
            UIManager.showToast(res?.error || 'No se pudo asignar el dragón', 'warning');
          } else {
            UIManager.showToast(`¡${sName} asignado al hábitat!`, 'success');
          }
          UIManager.refreshActiveModal();
        });
        storageWrap.appendChild(assignBtn);
      }

      dragonsSection.appendChild(storageWrap);
    }
  }

  body.appendChild(dragonsSection);

  // Mejora
  body.appendChild(renderUpgradeSection(building, habDef, state, liveTimers));

  const footer = document.createElement('div');
  footer.className = 'modal-footer';

  const moveBtn = document.createElement('button');
  moveBtn.type = 'button';
  moveBtn.className = 'btn btn--secondary btn--full';
  moveBtn.textContent = 'Mover Hábitat';
  moveBtn.addEventListener('click', () => {
    UIManager.closeModal();
    eventBus.emit('ui:placement_mode_changed', {
      active: true,
      mode: 'move',
      buildingUid: building.uid,
      type: building.type,
      defId: building.defId,
      w: building.w,
      h: building.h,
      name: habDef?.name || 'Hábitat',
      costGold: 0,
      islandId: building.islandId,
    });
  });
  footer.appendChild(moveBtn);

  card.appendChild(body);
  card.appendChild(footer);
  return card;
}

function renderFarmInspector(building, state, liveTimers) {
  const farmDef = getBuildingDef('farm', building.defId) || SPECIAL_BUILDINGS.farm;
  const levelIdx = Math.max(0, (building.level || 1) - 1);
  const levelDef = farmDef?.levels?.[levelIdx] || farmDef?.levels?.[0];
  const yieldMult = levelDef?.yieldMult || 1.0;

  const badge = document.createElement('span');
  badge.className = 'element-badge';
  badge.style.backgroundColor = '#2E9E5B';
  badge.textContent = `🌾 Granja Nv.${building.level || 1}`;

  const card = document.createElement('div');
  card.className = 'modal-card';
  card.setAttribute('role', 'document');

  card.appendChild(
    createHeader(farmDef?.name || 'Granja Etérea', `Rendimiento ×${yieldMult} · Celda (${building.gx}, ${building.gz})`, badge)
  );

  const body = document.createElement('div');
  body.className = 'modal-body';

  if (building.crop) {
    const recipe = FARM_RECIPES[building.crop.recipeId];
    const foodYield = Math.round((recipe?.foodYield || 0) * yieldMult);

    const cropSection = document.createElement('div');
    cropSection.className = 'inspector-section';

    const title = document.createElement('div');
    title.className = 'inspector-section-title';
    title.textContent = 'Cultivo en Curso';

    const cropName = document.createElement('div');
    cropName.className = 'catalog-item-title';
    cropName.textContent = recipe?.name || building.crop.recipeId;

    const meta = document.createElement('div');
    meta.className = 'catalog-item-meta';
    const foodChip = document.createElement('span');
    foodChip.className = 'meta-chip meta-chip--food';
    foodChip.textContent = `+${formatNumber(foodYield)} Comida`;
    const xpChip = document.createElement('span');
    xpChip.className = 'meta-chip';
    xpChip.textContent = `+${recipe?.xp || 0} XP`;
    meta.appendChild(foodChip);
    meta.appendChild(xpChip);

    const progressTrack = document.createElement('div');
    progressTrack.className = 'progress-track';
    const progressFill = document.createElement('div');
    progressFill.className = 'progress-fill progress-fill--food';
    progressTrack.appendChild(progressFill);

    cropSection.appendChild(title);
    cropSection.appendChild(cropName);
    cropSection.appendChild(meta);
    cropSection.appendChild(progressTrack);

    if (TimeManager.isFinished(building.crop)) {
      progressFill.style.width = '100%';
      const readyLabel = document.createElement('div');
      readyLabel.className = 'inspector-stat-value';
      readyLabel.style.color = 'var(--accent-food)';
      readyLabel.textContent = '¡Cosecha lista para recoger!';

      const harvestBtn = document.createElement('button');
      harvestBtn.type = 'button';
      harvestBtn.className = 'btn btn--success btn--full';
      harvestBtn.textContent = `Cosechar (+${formatNumber(foodYield)} Comida)`;
      harvestBtn.addEventListener('click', () => {
        const res = EconomyEngine.harvestFarm(building.uid);
        const ok = Boolean(res) && res?.ok !== false;
        if (ok) {
          UIManager.showToast(`+${formatNumber(foodYield)} Comida cosechada`, 'success');
        }
        UIManager.refreshActiveModal();
      });

      cropSection.appendChild(readyLabel);
      cropSection.appendChild(harvestBtn);
    } else {
      const rem = TimeManager.getRemainingMs(building.crop);
      const totalDuration = Math.max(1, Number(building.crop.durationMs) || recipe?.durationMs || 1);
      const pct = Math.min(100, Math.max(0, Math.round(((totalDuration - rem) / totalDuration) * 100)));
      progressFill.style.width = `${pct}%`;

      const timerEl = document.createElement('div');
      timerEl.className = 'inspector-stat-value';
      timerEl.textContent = `Tiempo restante: ${formatDuration(rem)}`;

      const skipInfo = getSkipLabel(rem);
      const skipBtn = document.createElement('button');
      skipBtn.type = 'button';
      skipBtn.className = 'btn btn--gems btn--full';
      skipBtn.textContent = skipInfo.label;
      skipBtn.disabled = !skipInfo.isFree && (state?.player?.gems || 0) < skipInfo.costGems;

      skipBtn.addEventListener('click', () => {
        const res = EconomyEngine.skipTimerWithGems({ kind: 'crop', buildingUid: building.uid });
        if (res === false || res?.ok === false) {
          UIManager.showToast(res?.reason || res?.error || 'Gemas insuficientes', 'warning');
        } else {
          UIManager.showToast('¡Cultivo acelerado y listo!', 'success');
        }
        UIManager.refreshActiveModal();
      });

      liveTimers.push(() => {
        const currentCrop = stateStore.getState()?.buildings?.[building.uid]?.crop;
        if (!currentCrop || TimeManager.isFinished(currentCrop)) {
          UIManager.refreshActiveModal();
          return;
        }
        const nextRem = TimeManager.getRemainingMs(currentCrop);
        const nextPct = Math.min(100, Math.max(0, Math.round(((totalDuration - nextRem) / totalDuration) * 100)));
        progressFill.style.width = `${nextPct}%`;
        timerEl.textContent = `Tiempo restante: ${formatDuration(nextRem)}`;
        const nextSkip = getSkipLabel(nextRem);
        skipBtn.textContent = nextSkip.label;
        skipBtn.disabled = !nextSkip.isFree && (stateStore.getState()?.player?.gems || 0) < nextSkip.costGems;
      });

      cropSection.appendChild(timerEl);
      cropSection.appendChild(skipBtn);
    }

    body.appendChild(cropSection);
  } else {
    const recipesSection = document.createElement('div');
    recipesSection.className = 'inspector-section';

    const title = document.createElement('div');
    title.className = 'inspector-section-title';
    title.textContent = 'Sembrar Receta';
    recipesSection.appendChild(title);

    const list = document.createElement('div');
    list.className = 'catalog-list';

    const playerLevel = state?.player?.level || 1;
    for (const recipe of Object.values(FARM_RECIPES)) {
      const reqLevel = recipe.unlockLevel || 1;
      const isLocked = playerLevel < reqLevel;
      const canAfford = EconomyEngine.canAfford({ gold: recipe.costGold });
      const foodOut = Math.round(recipe.foodYield * yieldMult);

      const item = document.createElement('div');
      item.className = `catalog-item${isLocked ? ' is-locked' : ''}`;

      const itemTitle = document.createElement('div');
      itemTitle.className = 'catalog-item-title';
      itemTitle.textContent = recipe.name;

      const meta = document.createElement('div');
      meta.className = 'catalog-item-meta';

      const addChip = (txt, variant = '') => {
        const chip = document.createElement('span');
        chip.className = `meta-chip${variant ? ` meta-chip--${variant}` : ''}`;
        chip.textContent = txt;
        meta.appendChild(chip);
      };

      addChip(`Nv. ${reqLevel}`, isLocked ? 'locked' : '');
      addChip(`⏱ ${formatDuration(recipe.durationMs)}`);
      addChip(`+${formatNumber(foodOut)} Comida`, 'food');
      addChip(`+${recipe.xp} XP`);
      addChip(`${formatNumber(recipe.costGold)} Oro`, 'gold');

      const plantBtn = document.createElement('button');
      plantBtn.type = 'button';
      plantBtn.className = `btn btn--full ${!isLocked && canAfford ? 'btn--success' : 'btn--secondary'}`;
      plantBtn.disabled = isLocked || !canAfford;

      if (isLocked) {
        plantBtn.textContent = `Bloqueado · Requiere Nv. ${reqLevel}`;
      } else if (!canAfford) {
        plantBtn.textContent = `Oro insuficiente (${formatNumber(recipe.costGold)} Oro)`;
      } else {
        plantBtn.textContent = `Sembrar · ${formatNumber(recipe.costGold)} Oro`;
        plantBtn.addEventListener('click', () => {
          const res = EconomyEngine.startFarmCrop(building.uid, recipe.id);
          if (res === false || res?.ok === false) {
            UIManager.showToast(res?.reason || res?.error || 'No se pudo iniciar cultivo', 'warning');
          } else {
            UIManager.showToast(`Sembrando ${recipe.name}`, 'success');
          }
          UIManager.refreshActiveModal();
        });
      }

      item.appendChild(itemTitle);
      item.appendChild(meta);
      item.appendChild(plantBtn);
      list.appendChild(item);
    }

    recipesSection.appendChild(list);
    body.appendChild(recipesSection);
  }

  // Mejora de granja
  body.appendChild(renderUpgradeSection(building, farmDef, state, liveTimers));

  const footer = document.createElement('div');
  footer.className = 'modal-footer';

  const moveBtn = document.createElement('button');
  moveBtn.type = 'button';
  moveBtn.className = 'btn btn--secondary btn--full';
  moveBtn.textContent = 'Mover Granja';
  moveBtn.addEventListener('click', () => {
    UIManager.closeModal();
    eventBus.emit('ui:placement_mode_changed', {
      active: true,
      mode: 'move',
      buildingUid: building.uid,
      type: building.type,
      defId: building.defId,
      w: building.w,
      h: building.h,
      name: farmDef?.name || 'Granja Etérea',
      costGold: 0,
      islandId: building.islandId,
    });
  });
  footer.appendChild(moveBtn);

  card.appendChild(body);
  card.appendChild(footer);
  return card;
}

function renderBreedingInspector(building, state, liveTimers) {
  const def = getBuildingDef('breeding', building.defId) || SPECIAL_BUILDINGS.breeding_mountain;
  const levelIdx = Math.max(0, (building.level || 1) - 1);
  const levelDef = def?.levels?.[levelIdx] || def?.levels?.[0];
  const maxRarity = getRarityConfig(levelDef?.maxRarity || 'VR');

  const badge = document.createElement('span');
  badge.className = 'element-badge';
  badge.style.backgroundColor = '#8E44AD';
  badge.textContent = `🥚 Nv.${building.level || 1}`;

  const card = document.createElement('div');
  card.className = 'modal-card';
  card.setAttribute('role', 'document');

  card.appendChild(
    createHeader(
      def?.name || 'Montaña de Cría',
      `Velocidad ×${levelDef?.speedMult || 1} · Hasta rareza ${maxRarity.name} · Celda (${building.gx}, ${building.gz})`,
      badge
    )
  );

  const body = document.createElement('div');
  body.className = 'modal-body';

  const statusSection = document.createElement('div');
  statusSection.className = 'inspector-section';

  const statusTitle = document.createElement('div');
  statusTitle.className = 'inspector-section-title';
  statusTitle.textContent = 'Estado de Crianza';
  statusSection.appendChild(statusTitle);

  const job = building.breedingJob;
  if (job) {
    const parentA = state?.dragons?.[job.parentAUid];
    const parentB = state?.dragons?.[job.parentBUid];
    const nameA = parentA?.name || getSpeciesById(parentA?.speciesId)?.name || 'Progenitor A';
    const nameB = parentB?.name || getSpeciesById(parentB?.speciesId)?.name || 'Progenitor B';

    const pairLabel = document.createElement('div');
    pairLabel.className = 'catalog-item-title';
    pairLabel.textContent = `${nameA} + ${nameB}`;
    statusSection.appendChild(pairLabel);

    const progressTrack = document.createElement('div');
    progressTrack.className = 'progress-track';
    const progressFill = document.createElement('div');
    progressFill.className = 'progress-fill progress-fill--food';
    progressTrack.appendChild(progressFill);
    statusSection.appendChild(progressTrack);

    if (TimeManager.isFinished(job)) {
      progressFill.style.width = '100%';
      const readyNote = document.createElement('div');
      readyNote.className = 'inspector-stat-value';
      readyNote.style.color = 'var(--accent-food)';
      readyNote.textContent = '¡Huevo listo para enviar a la Incubadora!';
      statusSection.appendChild(readyNote);
    } else {
      const rem = TimeManager.getRemainingMs(job);
      const totalMs = Math.max(
        1,
        Number(job.durationMs) || (Number(job.endsAt) - Number(job.startedAt)) || 1
      );
      const pct = Math.min(100, Math.max(0, Math.round(((totalMs - rem) / totalMs) * 100)));
      progressFill.style.width = `${pct}%`;

      const timerEl = document.createElement('div');
      timerEl.className = 'inspector-stat-value';
      timerEl.textContent = `Crianza en curso · ${formatDuration(rem)}`;
      statusSection.appendChild(timerEl);

      liveTimers.push(() => {
        const currentJob = stateStore.getState()?.buildings?.[building.uid]?.breedingJob;
        if (!currentJob || TimeManager.isFinished(currentJob)) {
          UIManager.refreshActiveModal();
          return;
        }
        const nextRem = TimeManager.getRemainingMs(currentJob);
        const nextPct = Math.min(100, Math.max(0, Math.round(((totalMs - nextRem) / totalMs) * 100)));
        progressFill.style.width = `${nextPct}%`;
        timerEl.textContent = `Crianza en curso · ${formatDuration(nextRem)}`;
      });
    }
  } else {
    const freeNote = document.createElement('div');
    freeNote.className = 'empty-note';
    freeNote.textContent = 'Centro libre: cruza dos dragones de Nivel 4+ para obtener nuevas especies.';
    statusSection.appendChild(freeNote);
  }

  const openBreedingBtn = document.createElement('button');
  openBreedingBtn.type = 'button';
  openBreedingBtn.className = 'btn btn--primary btn--full';
  openBreedingBtn.textContent = 'Abrir Centro de Crianza';
  openBreedingBtn.addEventListener('click', () => {
    UIManager.openModal('breeding', { centerUid: building.uid });
  });
  statusSection.appendChild(openBreedingBtn);

  body.appendChild(statusSection);
  body.appendChild(renderUpgradeSection(building, def, state, liveTimers));

  const footer = document.createElement('div');
  footer.className = 'modal-footer';

  const moveBtn = document.createElement('button');
  moveBtn.type = 'button';
  moveBtn.className = 'btn btn--secondary btn--full';
  moveBtn.textContent = `Mover ${def?.name || 'Centro de Cría'}`;
  moveBtn.addEventListener('click', () => {
    UIManager.closeModal();
    eventBus.emit('ui:placement_mode_changed', {
      active: true,
      mode: 'move',
      buildingUid: building.uid,
      type: building.type,
      defId: building.defId,
      w: building.w,
      h: building.h,
      name: def?.name || 'Montaña de Cría',
      costGold: 0,
      islandId: building.islandId,
    });
  });
  footer.appendChild(moveBtn);

  card.appendChild(body);
  card.appendChild(footer);
  return card;
}

function renderHatcheryInspector(building, state, liveTimers) {
  const def = getBuildingDef('hatchery', building.defId) || SPECIAL_BUILDINGS.hatchery;
  const levelIdx = Math.max(0, (building.level || 1) - 1);
  const levelDef = def?.levels?.[levelIdx] || def?.levels?.[0];
  const eggs = Array.isArray(state?.hatchery?.eggs) ? state.hatchery.eggs : [];
  const maxSlots = Math.max(1, Number(state?.hatchery?.maxSlots) || 1);
  const readyCount = eggs.filter((e) => e && TimeManager.isFinished(e)).length;

  const badge = document.createElement('span');
  badge.className = 'element-badge';
  badge.style.backgroundColor = '#1E88E5';
  badge.textContent = `🐣 Nv.${building.level || 1}`;

  const card = document.createElement('div');
  card.className = 'modal-card';
  card.setAttribute('role', 'document');

  card.appendChild(
    createHeader(
      def?.name || 'Torre de Incubación',
      `Huevos: ${eggs.length}/${maxSlots} · Velocidad ×${levelDef?.speedMult || 1} · Celda (${building.gx}, ${building.gz})`,
      badge
    )
  );

  const body = document.createElement('div');
  body.className = 'modal-body';

  const summarySection = document.createElement('div');
  summarySection.className = 'inspector-section';

  const summaryTitle = document.createElement('div');
  summaryTitle.className = 'inspector-section-title';
  summaryTitle.textContent = 'Resumen de Incubación';
  summarySection.appendChild(summaryTitle);

  const statGrid = document.createElement('div');
  statGrid.className = 'inspector-stat-grid';

  const slotsBox = document.createElement('div');
  slotsBox.className = 'inspector-stat-box';
  const slotsLabel = document.createElement('span');
  slotsLabel.className = 'inspector-stat-label';
  slotsLabel.textContent = 'Slots ocupados';
  const slotsVal = document.createElement('strong');
  slotsVal.className = 'inspector-stat-value';
  slotsVal.textContent = `${eggs.length} / ${maxSlots}`;
  slotsBox.appendChild(slotsLabel);
  slotsBox.appendChild(slotsVal);

  const readyBox = document.createElement('div');
  readyBox.className = 'inspector-stat-box';
  const readyLabel = document.createElement('span');
  readyLabel.className = 'inspector-stat-label';
  readyLabel.textContent = 'Listos';
  const readyVal = document.createElement('strong');
  readyVal.className = 'inspector-stat-value';
  if (readyCount > 0) {
    readyVal.style.color = 'var(--accent-food)';
  }
  readyVal.textContent = String(readyCount);
  readyBox.appendChild(readyLabel);
  readyBox.appendChild(readyVal);

  statGrid.appendChild(slotsBox);
  statGrid.appendChild(readyBox);
  summarySection.appendChild(statGrid);

  if (eggs.length === 0) {
    const emptyNote = document.createElement('div');
    emptyNote.className = 'empty-note';
    emptyNote.textContent = 'No hay huevos en incubación actualmente.';
    summarySection.appendChild(emptyNote);
  } else {
    const eggList = document.createElement('div');
    eggList.className = 'dragon-list';
    for (const egg of eggs) {
      if (!egg) continue;
      const species = getSpeciesById(egg.speciesId);
      const primaryElem = ELEMENTS[species?.elements?.[0] || 'tierra'] || ELEMENTS.tierra;
      const isReady = TimeManager.isFinished(egg);

      const row = document.createElement('div');
      row.className = 'dragon-chip';

      const left = document.createElement('div');
      left.className = 'dragon-chip-left';
      const icon = document.createElement('span');
      icon.textContent = isReady ? '🐣' : (primaryElem.icon || '🥚');
      const name = document.createElement('span');
      name.className = 'dragon-chip-name';
      name.textContent = isReady ? (species?.name || 'Dragón listo') : `Huevo de ${primaryElem.name}`;
      left.appendChild(icon);
      left.appendChild(name);

      const status = document.createElement('span');
      status.className = 'meta-chip';
      if (isReady) {
        status.classList.add('meta-chip--food');
        status.textContent = '¡Listo!';
      } else {
        status.textContent = formatDuration(TimeManager.getRemainingMs(egg));
        liveTimers.push(() => {
          const latestEgg = (stateStore.getState()?.hatchery?.eggs || []).find((e) => e?.uid === egg.uid);
          if (!latestEgg || TimeManager.isFinished(latestEgg)) {
            UIManager.refreshActiveModal();
            return;
          }
          status.textContent = formatDuration(TimeManager.getRemainingMs(latestEgg));
        });
      }

      row.appendChild(left);
      row.appendChild(status);
      eggList.appendChild(row);
    }
    summarySection.appendChild(eggList);
  }

  const openHatcheryBtn = document.createElement('button');
  openHatcheryBtn.type = 'button';
  openHatcheryBtn.className = 'btn btn--primary btn--full';
  openHatcheryBtn.textContent = 'Abrir Torre de Incubación';
  openHatcheryBtn.addEventListener('click', () => {
    UIManager.openModal('hatchery');
  });
  summarySection.appendChild(openHatcheryBtn);

  body.appendChild(summarySection);
  body.appendChild(renderUpgradeSection(building, def, state, liveTimers));

  const footer = document.createElement('div');
  footer.className = 'modal-footer';

  const moveBtn = document.createElement('button');
  moveBtn.type = 'button';
  moveBtn.className = 'btn btn--secondary btn--full';
  moveBtn.textContent = 'Mover Torre de Incubación';
  moveBtn.addEventListener('click', () => {
    UIManager.closeModal();
    eventBus.emit('ui:placement_mode_changed', {
      active: true,
      mode: 'move',
      buildingUid: building.uid,
      type: building.type,
      defId: building.defId,
      w: building.w,
      h: building.h,
      name: def?.name || 'Torre de Incubación',
      costGold: 0,
      islandId: building.islandId,
    });
  });
  footer.appendChild(moveBtn);

  card.appendChild(body);
  card.appendChild(footer);
  return card;
}

function renderObstacleInspector(obstacleUid, islandId, state, liveTimers) {
  const targetIslandId = islandId || 'isla_alba';
  const obstacles = state?.islands?.[targetIslandId]?.obstacles || [];
  const obstacle = obstacles.find((o) => o && o.uid === obstacleUid);

  if (!obstacle) {
    return null;
  }

  const obsDef = OBSTACLE_DEFS[obstacle.defId] || {
    id: obstacle.defId,
    name: 'Obstáculo',
    clearCostGold: 100,
    clearDurationMs: 15000,
    clearXp: 20,
  };

  const card = document.createElement('div');
  card.className = 'modal-card';
  card.setAttribute('role', 'document');

  card.appendChild(
    createHeader(obsDef.name, `Obstáculo natural · Celda (${obstacle.gx}, ${obstacle.gz})`)
  );

  const body = document.createElement('div');
  body.className = 'modal-body';

  const section = document.createElement('div');
  section.className = 'inspector-section';

  const grid = document.createElement('div');
  grid.className = 'inspector-stat-grid';

  const makeBox = (label, val, color = '') => {
    const box = document.createElement('div');
    box.className = 'inspector-stat-box';
    const l = document.createElement('span');
    l.className = 'inspector-stat-label';
    l.textContent = label;
    const v = document.createElement('strong');
    v.className = 'inspector-stat-value';
    if (color) v.style.color = color;
    v.textContent = val;
    box.appendChild(l);
    box.appendChild(v);
    return box;
  };

  grid.appendChild(makeBox('Coste de despeje', `${formatNumber(obsDef.clearCostGold)} Oro`, 'var(--accent-gold)'));
  grid.appendChild(makeBox('Recompensa XP', `+${obsDef.clearXp} XP`, 'var(--accent-food)'));
  grid.appendChild(makeBox('Duración', formatDuration(obsDef.clearDurationMs)));
  grid.appendChild(makeBox('Espacio liberado', `${obstacle.w || 1}×${obstacle.h || 1} celda`));

  section.appendChild(grid);

  if (obstacle.clearTimer) {
    if (TimeManager.isFinished(obstacle.clearTimer)) {
      const completeBtn = document.createElement('button');
      completeBtn.type = 'button';
      completeBtn.className = 'btn btn--success btn--full';
      completeBtn.textContent = 'Completar Despeje';
      completeBtn.addEventListener('click', () => {
        IslandEngine.completeClearObstacle(targetIslandId, obstacle.uid);
        UIManager.showToast(`¡${obsDef.name} despejado! +${obsDef.clearXp} XP`, 'success');
        UIManager.closeModal();
      });
      section.appendChild(completeBtn);
    } else {
      const rem = TimeManager.getRemainingMs(obstacle.clearTimer);
      const timerEl = document.createElement('div');
      timerEl.className = 'inspector-stat-value';
      timerEl.textContent = `Despejando... ${formatDuration(rem)}`;

      const skipInfo = getSkipLabel(rem);
      const skipBtn = document.createElement('button');
      skipBtn.type = 'button';
      skipBtn.className = 'btn btn--gems btn--full';
      skipBtn.textContent = skipInfo.label;
      skipBtn.disabled = !skipInfo.isFree && (state?.player?.gems || 0) < skipInfo.costGems;
      skipBtn.addEventListener('click', () => {
        const res = EconomyEngine.skipTimerWithGems({
          kind: 'obstacle',
          islandId: targetIslandId,
          obstacleUid: obstacle.uid,
        });
        if (res === false || res?.ok === false) {
          UIManager.showToast(res?.reason || res?.error || 'Gemas insuficientes', 'warning');
          UIManager.refreshActiveModal();
          return;
        }
        const stillThere = stateStore
          .getState()
          ?.islands?.[targetIslandId]?.obstacles?.some((o) => o.uid === obstacle.uid);
        if (!stillThere) {
          UIManager.showToast(`¡${obsDef.name} despejado! +${obsDef.clearXp} XP`, 'success');
          UIManager.closeModal();
        } else {
          UIManager.refreshActiveModal();
        }
      });

      liveTimers.push(() => {
        const list = stateStore.getState()?.islands?.[targetIslandId]?.obstacles || [];
        const currentObs = list.find((o) => o.uid === obstacle.uid);
        if (!currentObs) {
          UIManager.closeModal();
          return;
        }
        if (!currentObs.clearTimer || TimeManager.isFinished(currentObs.clearTimer)) {
          UIManager.refreshActiveModal();
          return;
        }
        const nextRem = TimeManager.getRemainingMs(currentObs.clearTimer);
        timerEl.textContent = `Despejando... ${formatDuration(nextRem)}`;
        const nextSkip = getSkipLabel(nextRem);
        skipBtn.textContent = nextSkip.label;
        skipBtn.disabled = !nextSkip.isFree && (stateStore.getState()?.player?.gems || 0) < nextSkip.costGems;
      });

      section.appendChild(timerEl);
      section.appendChild(skipBtn);
    }
  } else {
    const canAfford = EconomyEngine.canAfford({ gold: obsDef.clearCostGold });
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = `btn btn--full ${canAfford ? 'btn--primary' : 'btn--secondary'}`;
    clearBtn.disabled = !canAfford;
    clearBtn.textContent = canAfford
      ? `Despejar · ${formatNumber(obsDef.clearCostGold)} Oro`
      : `Oro insuficiente (${formatNumber(obsDef.clearCostGold)} Oro)`;

    clearBtn.addEventListener('click', () => {
      const res = IslandEngine.startClearObstacle(targetIslandId, obstacle.uid);
      if (res === false || res?.ok === false) {
        UIManager.showToast(res?.reason || res?.error || 'No se pudo iniciar despeje', 'warning');
        UIManager.refreshActiveModal();
        return;
      }
      const stillThere = stateStore
        .getState()
        ?.islands?.[targetIslandId]?.obstacles?.some((o) => o.uid === obstacle.uid);
      if (!stillThere) {
        UIManager.showToast(`¡${obsDef.name} despejado! +${obsDef.clearXp} XP`, 'success');
        UIManager.closeModal();
      } else {
        UIManager.showToast(`Despejando ${obsDef.name}...`, 'info');
        UIManager.refreshActiveModal();
      }
    });

    section.appendChild(clearBtn);
  }

  body.appendChild(section);
  card.appendChild(body);
  return card;
}

function attachLiveLoop(card, liveTimers) {
  if (!card || liveTimers.length === 0) return;
  const intervalId = setInterval(() => {
    if (!card.isConnected) {
      clearInterval(intervalId);
      return;
    }
    for (const tickFn of liveTimers) {
      tickFn();
    }
  }, 1000);
}

function render(props = {}) {
  const { buildingUid = null, obstacleUid = null, islandId = null } = props || {};
  const state = stateStore.getState();
  if (!state) return null;

  const liveTimers = [];
  let card = null;

  if (buildingUid) {
    const building = state.buildings?.[buildingUid];
    if (!building) return null;

    if (building.type === 'habitat') {
      card = renderHabitatInspector(building, state, liveTimers);
    } else if (building.type === 'farm') {
      card = renderFarmInspector(building, state, liveTimers);
    } else if (building.type === 'breeding') {
      card = renderBreedingInspector(building, state, liveTimers);
    } else if (building.type === 'hatchery') {
      card = renderHatcheryInspector(building, state, liveTimers);
    } else {
      const def = getBuildingDef(building.type, building.defId);
      card = document.createElement('div');
      card.className = 'modal-card';
      card.appendChild(createHeader(def?.name || 'Edificio', `Nivel ${building.level || 1}`));
      const body = document.createElement('div');
      body.className = 'modal-body';
      body.appendChild(renderUpgradeSection(building, def, state, liveTimers));
      card.appendChild(body);
    }
  } else if (obstacleUid) {
    card = renderObstacleInspector(obstacleUid, islandId, state, liveTimers);
  }

  if (card) {
    attachLiveLoop(card, liveTimers);
  }

  return card;
}

export const BuildingInspectorModal = {
  render,
};

export default BuildingInspectorModal;

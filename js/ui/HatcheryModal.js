import { ELEMENTS } from '../data/elements.js';
import { getRarityConfig } from '../data/rarities.js';
import { getSpeciesById } from '../data/dragons.js';
import { getHabitatDef } from '../data/buildings.js';
import { ECONOMY_CONSTANTS, getGemSkipCost } from '../data/progression.js';
import { stateStore } from '../core/StateStore.js';
import { TimeManager } from '../core/TimeManager.js';
import { DragonEngine } from '../core/DragonEngine.js';
import { BreedingEngine } from '../core/BreedingEngine.js';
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

function createHeader(titleText, subtitleText) {
  const header = document.createElement('div');
  header.className = 'modal-header';

  const headerMain = document.createElement('div');
  headerMain.className = 'modal-header-main';

  const title = document.createElement('h2');
  title.className = 'modal-title';
  title.textContent = titleText;
  headerMain.appendChild(title);

  if (subtitleText) {
    const sub = document.createElement('p');
    sub.className = 'modal-subtitle';
    sub.textContent = subtitleText;
    headerMain.appendChild(sub);
  }

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'modal-close-btn';
  closeBtn.setAttribute('aria-label', 'Cerrar incubadora');
  closeBtn.setAttribute('data-action', 'close-modal');
  closeBtn.textContent = '✕';

  header.appendChild(headerMain);
  header.appendChild(closeBtn);
  return header;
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

function getHatcherySummary(state) {
  if (typeof BreedingEngine.getHatcheryStatus === 'function') {
    const status = BreedingEngine.getHatcheryStatus();
    if (status) return status;
  }
  const eggs = Array.isArray(state?.hatchery?.eggs) ? state.hatchery.eggs : [];
  const maxSlots = Math.max(1, Number(state?.hatchery?.maxSlots) || 1);
  const costs = ECONOMY_CONSTANTS?.HATCHERY_SLOT_COSTS || [0, 15, 45, 90];
  return {
    maxSlots,
    eggs,
    freeSlots: Math.max(0, maxSlots - eggs.length),
    nextSlotGemCost: maxSlots < 4 ? (costs[maxSlots] ?? null) : null,
    readyCount: eggs.filter((e) => TimeManager.isFinished(e)).length,
  };
}

function getParentsText(egg, state) {
  const parentA = egg.parentAUid ? state?.dragons?.[egg.parentAUid] : null;
  const parentB = egg.parentBUid ? state?.dragons?.[egg.parentBUid] : null;
  if (!parentA && !parentB) return 'Crianza genética';
  const nameA = parentA?.name || getSpeciesById(parentA?.speciesId)?.name || 'Progenitor A';
  const nameB = parentB?.name || getSpeciesById(parentB?.speciesId)?.name || 'Progenitor B';
  return `${nameA} + ${nameB}`;
}

function handleHatchResult(res, species) {
  if (!res || res.ok === false) {
    UIManager.showToast(res?.error || 'No se pudo eclosionar el huevo', 'warning');
    UIManager.refreshActiveModal();
    return;
  }
  const dragonName = res.dragon?.name || species?.name || 'Dragón';
  const xpGain = Number(res.xpGained) || 0;
  const xpPart = xpGain > 0 ? ` · +${formatNumber(xpGain)} XP` : '';
  const codexPart = res.isNewSpecies ? ' · ¡Nueva especie en el Libro!' : '';
  UIManager.showToast(`¡${dragonName} ha eclosionado!${xpPart}${codexPart}`, 'success', 3800);
  UIManager.refreshActiveModal();
}

function renderEggCard(egg, state, liveTimers) {
  const species = getSpeciesById(egg.speciesId);
  const rarity = getRarityConfig(species?.rarity || 'C');
  const elements = Array.isArray(species?.elements) && species.elements.length > 0
    ? species.elements
    : ['tierra'];
  const primaryElem = ELEMENTS[elements[0]] || ELEMENTS.tierra;
  const isReady = TimeManager.isFinished(egg);
  const sellGold = Math.max(25, Math.round(((species?.sellGold || 75) * 0.5)));

  const card = document.createElement('article');
  card.className = `egg-card${isReady ? ' is-ready' : ''}`;

  const top = document.createElement('div');
  top.className = 'catalog-item-top';

  const head = document.createElement('div');
  head.className = 'catalog-item-head';

  const swatch = document.createElement('div');
  swatch.className = 'element-swatch';
  swatch.style.backgroundColor = primaryElem.color;
  swatch.style.borderColor = primaryElem.accentColor;
  swatch.textContent = isReady ? '🐣' : (primaryElem.icon || '🥚');

  const info = document.createElement('div');
  const titleRow = document.createElement('div');
  titleRow.className = 'breed-dragon-option-title';

  if (isReady) {
    titleRow.appendChild(createRarityBadge(rarity.code));
  }

  const title = document.createElement('div');
  title.className = 'catalog-item-title';
  title.textContent = isReady ? (species?.name || 'Dragón Descubierto') : `Huevo de ${primaryElem.name}`;
  titleRow.appendChild(title);

  const parentsEl = document.createElement('p');
  parentsEl.className = 'modal-subtitle';
  parentsEl.textContent = `Padres: ${getParentsText(egg, state)}`;

  const badgesRow = document.createElement('div');
  badgesRow.className = 'catalog-item-meta';
  for (const elId of elements) {
    badgesRow.appendChild(createElementBadge(elId));
  }

  info.appendChild(titleRow);
  info.appendChild(parentsEl);
  info.appendChild(badgesRow);
  head.appendChild(swatch);
  head.appendChild(info);
  top.appendChild(head);

  const statusPill = document.createElement('span');
  statusPill.className = `egg-status-pill${isReady ? ' is-ready' : ''}`;
  statusPill.textContent = isReady ? '¡Listo para Eclosionar!' : 'Incubando';
  top.appendChild(statusPill);

  card.appendChild(top);

  const progressTrack = document.createElement('div');
  progressTrack.className = 'progress-track';
  const progressFill = document.createElement('div');
  progressFill.className = `progress-fill${isReady ? ' progress-fill--food' : ''}`;
  progressTrack.appendChild(progressFill);
  card.appendChild(progressTrack);

  if (isReady) {
    progressFill.style.width = '100%';

    const readyMeta = document.createElement('div');
    readyMeta.className = 'catalog-item-meta';
    const rareChip = document.createElement('span');
    rareChip.className = 'meta-chip';
    rareChip.textContent = `Rareza: ${rarity.name}`;
    const xpChip = document.createElement('span');
    xpChip.className = 'meta-chip meta-chip--food';
    xpChip.textContent = `+${formatNumber(rarity.hatchXp)} XP al eclosionar`;
    readyMeta.appendChild(rareChip);
    readyMeta.appendChild(xpChip);
    card.appendChild(readyMeta);

    const actionsWrap = document.createElement('div');
    actionsWrap.className = 'egg-habitat-actions';

    const compatibleHabitats =
      typeof DragonEngine.getCompatibleHabitats === 'function'
        ? DragonEngine.getCompatibleHabitats(egg.speciesId, { onlyWithSpace: true }) || []
        : [];

    if (compatibleHabitats.length > 0) {
      for (const hab of compatibleHabitats) {
        const habDef = getHabitatDef(hab.elementId || hab.defId);
        const lvlIdx = Math.max(0, (Number(hab.level) || 1) - 1);
        const maxDragons = habDef?.levels?.[lvlIdx]?.maxDragons || 2;
        const occ = Array.isArray(hab.dragonUids) ? hab.dragonUids.length : 0;

        const placeBtn = document.createElement('button');
        placeBtn.type = 'button';
        placeBtn.className = 'btn btn--success btn--full';
        placeBtn.textContent = `Colocar en ${habDef?.name || 'Hábitat'} (${occ}/${maxDragons})`;
        placeBtn.addEventListener('click', () => {
          const res = BreedingEngine.hatchEgg(egg.uid, hab.uid);
          handleHatchResult(res, species);
        });
        actionsWrap.appendChild(placeBtn);
      }
    } else {
      const noHabNote = document.createElement('div');
      noHabNote.className = 'empty-note';
      noHabNote.textContent =
        'No hay hábitats compatibles con espacio libre. Guárdalo en el Almacén o construye uno nuevo.';
      actionsWrap.appendChild(noHabNote);
    }

    const secondaryRow = document.createElement('div');
    secondaryRow.className = 'btn-row';

    const storageBtn = document.createElement('button');
    storageBtn.type = 'button';
    storageBtn.className = 'btn btn--primary';
    storageBtn.textContent = 'Guardar en Almacén';
    storageBtn.addEventListener('click', () => {
      const res = BreedingEngine.hatchEgg(egg.uid, null);
      handleHatchResult(res, species);
    });
    secondaryRow.appendChild(storageBtn);

    const sellBtn = document.createElement('button');
    sellBtn.type = 'button';
    sellBtn.className = 'btn btn--secondary';
    sellBtn.textContent = `Vender Huevo (+${formatNumber(sellGold)} 🪙)`;
    sellBtn.addEventListener('click', () => {
      const res = BreedingEngine.sellEgg(egg.uid);
      if (!res || res.ok === false) {
        UIManager.showToast(res?.error || 'No se pudo vender el huevo', 'warning');
      } else {
        UIManager.showToast(`+${formatNumber(res.goldGained ?? sellGold)} Oro por venta de huevo`, 'success');
      }
      UIManager.refreshActiveModal();
    });
    secondaryRow.appendChild(sellBtn);

    actionsWrap.appendChild(secondaryRow);
    card.appendChild(actionsWrap);
  } else {
    const rem = TimeManager.getRemainingMs(egg);
    const totalMs = Math.max(
      1,
      Number(egg.durationMs) || (Number(egg.endsAt) - Number(egg.startedAt)) || 1
    );
    const pct = Math.min(100, Math.max(0, Math.round(((totalMs - rem) / totalMs) * 100)));
    progressFill.style.width = `${pct}%`;

    const timerEl = document.createElement('div');
    timerEl.className = 'inspector-stat-value';
    timerEl.textContent = `Tiempo restante: ${formatDuration(rem)}`;
    card.appendChild(timerEl);

    const btnRow = document.createElement('div');
    btnRow.className = 'btn-row';

    const skipInfo = getSkipLabel(rem);
    const skipBtn = document.createElement('button');
    skipBtn.type = 'button';
    skipBtn.className = 'btn btn--gems';
    skipBtn.textContent = skipInfo.label;
    skipBtn.disabled = !skipInfo.isFree && (state?.player?.gems || 0) < skipInfo.costGems;
    skipBtn.addEventListener('click', () => {
      const res = BreedingEngine.skipEggWithGems(egg.uid);
      if (!res || res.ok === false) {
        UIManager.showToast(res?.error || 'Gemas insuficientes', 'warning');
      } else {
        UIManager.showToast('¡Huevo listo para eclosionar!', 'success');
      }
      UIManager.refreshActiveModal();
    });

    const sellBtn = document.createElement('button');
    sellBtn.type = 'button';
    sellBtn.className = 'btn btn--secondary';
    sellBtn.textContent = `Vender Huevo (+${formatNumber(sellGold)} 🪙)`;
    sellBtn.addEventListener('click', () => {
      const res = BreedingEngine.sellEgg(egg.uid);
      if (!res || res.ok === false) {
        UIManager.showToast(res?.error || 'No se pudo vender el huevo', 'warning');
      } else {
        UIManager.showToast(`+${formatNumber(res.goldGained ?? sellGold)} Oro por venta de huevo`, 'success');
      }
      UIManager.refreshActiveModal();
    });

    btnRow.appendChild(skipBtn);
    btnRow.appendChild(sellBtn);
    card.appendChild(btnRow);

    liveTimers.push(() => {
      const latestState = stateStore.getState();
      const currentEgg = (latestState?.hatchery?.eggs || []).find((e) => e.uid === egg.uid);
      if (!currentEgg || TimeManager.isFinished(currentEgg)) {
        UIManager.refreshActiveModal();
        return;
      }
      const nextRem = TimeManager.getRemainingMs(currentEgg);
      const nextPct = Math.min(100, Math.max(0, Math.round(((totalMs - nextRem) / totalMs) * 100)));
      progressFill.style.width = `${nextPct}%`;
      timerEl.textContent = `Tiempo restante: ${formatDuration(nextRem)}`;
      const nextSkip = getSkipLabel(nextRem);
      skipBtn.textContent = nextSkip.label;
      skipBtn.disabled = !nextSkip.isFree && (latestState?.player?.gems || 0) < nextSkip.costGems;
    });
  }

  return card;
}

function render(props = {}) {
  const state = stateStore.getState();
  if (!state) return null;

  const status = getHatcherySummary(state);
  const maxSlots = Math.max(1, Number(status.maxSlots) || 1);
  const eggs = Array.isArray(status.eggs) ? status.eggs : [];
  const freeSlots = Math.max(0, maxSlots - eggs.length);
  const nextSlotCost =
    status.nextSlotGemCost ??
    (maxSlots < 4 ? ECONOMY_CONSTANTS?.HATCHERY_SLOT_COSTS?.[maxSlots] ?? null : null);

  const card = document.createElement('div');
  card.className = 'modal-card';
  card.setAttribute('role', 'document');

  card.appendChild(
    createHeader('Torre de Incubación', `Huevos: ${eggs.length} / ${maxSlots}`)
  );

  const body = document.createElement('div');
  body.className = 'modal-body';

  const headerBar = document.createElement('div');
  headerBar.className = 'hatchery-header-bar';

  const countBanner = document.createElement('div');
  countBanner.className = `limit-banner${freeSlots === 0 ? ' is-full' : ''}`;
  const countLabel = document.createElement('span');
  countLabel.textContent = `Huevos: ${eggs.length} / ${maxSlots}`;
  const gemsAvail = document.createElement('span');
  gemsAvail.className = 'limit-pill';
  gemsAvail.textContent = `💎 ${formatNumber(state.player?.gems || 0)}`;
  countBanner.appendChild(countLabel);
  countBanner.appendChild(gemsAvail);
  headerBar.appendChild(countBanner);

  if (maxSlots < 4 && nextSlotCost !== null) {
    const unlockBtn = document.createElement('button');
    unlockBtn.type = 'button';
    unlockBtn.className = 'btn btn--gems btn--full';
    unlockBtn.textContent = `Ampliar Slot (${nextSlotCost} 💎)`;
    unlockBtn.disabled = (state.player?.gems || 0) < nextSlotCost;
    unlockBtn.addEventListener('click', () => {
      const res = BreedingEngine.unlockHatcherySlot();
      if (!res || res.ok === false) {
        UIManager.showToast(res?.error || 'Gemas insuficientes para ampliar', 'warning');
      } else {
        UIManager.showToast(`¡Slot desbloqueado! (${res.maxSlots}/4 slots)`, 'success');
      }
      UIManager.refreshActiveModal();
    });
    headerBar.appendChild(unlockBtn);
  }

  body.appendChild(headerBar);

  const liveTimers = [];
  const list = document.createElement('div');
  list.className = 'catalog-list';

  for (const egg of eggs) {
    list.appendChild(renderEggCard(egg, state, liveTimers));
  }

  for (let i = 0; i < freeSlots; i++) {
    const emptySlot = document.createElement('div');
    emptySlot.className = 'egg-card egg-card--empty';

    const slotLabel = document.createElement('div');
    slotLabel.className = 'catalog-item-title';
    slotLabel.textContent = `Slot ${eggs.length + i + 1} · Libre`;

    const slotSub = document.createElement('p');
    slotSub.className = 'modal-subtitle';
    slotSub.textContent = 'Espacio disponible para incubar un nuevo huevo de dragón.';

    const goBreedBtn = document.createElement('button');
    goBreedBtn.type = 'button';
    goBreedBtn.className = 'btn btn--primary btn--full';
    goBreedBtn.textContent = 'Ir a Crianza';
    goBreedBtn.addEventListener('click', () => {
      UIManager.openModal('breeding');
    });

    emptySlot.appendChild(slotLabel);
    emptySlot.appendChild(slotSub);
    emptySlot.appendChild(goBreedBtn);
    list.appendChild(emptySlot);
  }

  body.appendChild(list);

  const footer = document.createElement('div');
  footer.className = 'modal-footer';

  const footerBreedBtn = document.createElement('button');
  footerBreedBtn.type = 'button';
  footerBreedBtn.className = 'btn btn--secondary btn--full';
  footerBreedBtn.textContent = 'Ir a Crianza';
  footerBreedBtn.addEventListener('click', () => {
    UIManager.openModal('breeding');
  });
  footer.appendChild(footerBreedBtn);

  card.appendChild(body);
  card.appendChild(footer);

  attachLiveLoop(card, liveTimers);
  return card;
}

export const HatcheryModal = {
  render,
};

export default HatcheryModal;

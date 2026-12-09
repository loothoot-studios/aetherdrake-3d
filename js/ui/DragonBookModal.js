import { ELEMENTS, ELEMENT_IDS } from '../data/elements.js';
import { RARITY_ORDER, getRarityConfig } from '../data/rarities.js';
import { getSpeciesById, getAllSpecies } from '../data/dragons.js';
import { getHabitatDef } from '../data/buildings.js';
import { stateStore } from '../core/StateStore.js';
import { DragonEngine } from '../core/DragonEngine.js';
import { UIManager } from './UIManager.js';

let lastActiveTab = 'codex';
let selectedElemFilter = 'all';
let selectedRarityFilter = 'all';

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

function getAllOwnedDragons(state) {
  if (typeof DragonEngine.getAllDragons === 'function') {
    const list = DragonEngine.getAllDragons();
    if (Array.isArray(list)) return list;
  }
  return Object.values(state?.dragons || {}).filter(Boolean);
}

function getSafeGoldPerMin(dragon, species) {
  if (typeof DragonEngine.getGoldPerMinute === 'function') {
    return DragonEngine.getGoldPerMinute(dragon.uid);
  }
  const rarity = getRarityConfig(species?.rarity || 'C');
  const lvl = Math.max(1, Number(dragon.level) || 1);
  return (species?.baseGoldPerMin || 24) * rarity.goldMult * (1 + 0.14 * (lvl - 1));
}

function getSafeStageLabel(level) {
  if (typeof DragonEngine.getDragonStage === 'function' && typeof DragonEngine.getStageLabel === 'function') {
    const stage = DragonEngine.getDragonStage(level);
    return { stage, label: DragonEngine.getStageLabel(stage) };
  }
  if (level >= 15) return { stage: 'adult', label: 'Adulto' };
  if (level >= 5) return { stage: 'juvenile', label: 'Joven' };
  return { stage: 'baby', label: 'Cría' };
}

function renderCodexTab(bodyEl, state, allSpecies, ownedDragons) {
  const discoveredSet = new Set(
    Array.isArray(state?.codex?.discoveredSpecies) ? state.codex.discoveredSpecies : []
  );
  const claimedSet = new Set(
    Array.isArray(state?.codex?.claimedRewards) ? state.codex.claimedRewards : []
  );

  const ownedCountBySpecies = new Map();
  for (const d of ownedDragons) {
    if (!d?.speciesId) continue;
    ownedCountBySpecies.set(d.speciesId, (ownedCountBySpecies.get(d.speciesId) || 0) + 1);
  }

  const totalCount = allSpecies.length;
  const discoveredCount = allSpecies.filter((s) => discoveredSet.has(s.id)).length;
  const pct = totalCount > 0 ? Math.round((discoveredCount / totalCount) * 100) : 0;

  let claimableGems = 0;
  for (const s of allSpecies) {
    if (discoveredSet.has(s.id) && !claimedSet.has(s.id)) {
      claimableGems += getRarityConfig(s.rarity).codexGems || 1;
    }
  }

  const progressCard = document.createElement('div');
  progressCard.className = 'inspector-section codex-progress-card';

  const progressHead = document.createElement('div');
  progressHead.className = 'breed-picker-head';

  const progTitle = document.createElement('span');
  progTitle.className = 'inspector-section-title';
  progTitle.textContent = `Descubrimiento: ${discoveredCount} / ${totalCount} (${pct}%)`;

  const gemsPill = document.createElement('span');
  gemsPill.className = `meta-chip${claimableGems > 0 ? ' meta-chip--food' : ''}`;
  gemsPill.textContent =
    claimableGems > 0 ? `Pendiente: +${claimableGems} 💎` : `💎 ${formatNumber(state?.player?.gems || 0)}`;

  progressHead.appendChild(progTitle);
  progressHead.appendChild(gemsPill);

  const track = document.createElement('div');
  track.className = 'progress-track';
  const fill = document.createElement('div');
  fill.className = 'progress-fill progress-fill--gold';
  fill.style.width = `${pct}%`;
  track.appendChild(fill);

  progressCard.appendChild(progressHead);
  progressCard.appendChild(track);
  bodyEl.appendChild(progressCard);

  // Filtros
  const filterSection = document.createElement('div');
  filterSection.className = 'inspector-section';

  const elemLabel = document.createElement('div');
  elemLabel.className = 'filter-group-label';
  elemLabel.textContent = 'Filtrar por Elemento';

  const elemChipsRow = document.createElement('div');
  elemChipsRow.className = 'filter-chips-row';

  const rarityLabel = document.createElement('div');
  rarityLabel.className = 'filter-group-label';
  rarityLabel.textContent = 'Filtrar por Rareza';

  const rarityChipsRow = document.createElement('div');
  rarityChipsRow.className = 'filter-chips-row';

  const gridEl = document.createElement('div');
  gridEl.className = 'codex-grid';

  const renderFilteredGrid = () => {
    const filtered = allSpecies.filter((spec) => {
      const elemOk = selectedElemFilter === 'all' || spec.elements.includes(selectedElemFilter);
      const rarityOk = selectedRarityFilter === 'all' || spec.rarity === selectedRarityFilter;
      return elemOk && rarityOk;
    });

    // Sync active chips
    for (const btn of elemChipsRow.querySelectorAll('.filter-chip')) {
      const key = btn.getAttribute('data-elem-filter');
      btn.classList.toggle('is-active', key === selectedElemFilter);
    }
    for (const btn of rarityChipsRow.querySelectorAll('.filter-chip')) {
      const key = btn.getAttribute('data-rarity-filter');
      btn.classList.toggle('is-active', key === selectedRarityFilter);
    }

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-note codex-grid-empty';
      empty.textContent = 'No hay especies que coincidan con los filtros activos.';

      const resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'btn btn--secondary';
      resetBtn.textContent = 'Limpiar filtros';
      resetBtn.addEventListener('click', () => {
        selectedElemFilter = 'all';
        selectedRarityFilter = 'all';
        renderFilteredGrid();
      });

      const wrap = document.createElement('div');
      wrap.className = 'codex-empty-wrap';
      wrap.appendChild(empty);
      wrap.appendChild(resetBtn);
      gridEl.replaceChildren(wrap);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const spec of filtered) {
      const isDiscovered = discoveredSet.has(spec.id);
      const isClaimed = claimedSet.has(spec.id);
      const ownedCount = ownedCountBySpecies.get(spec.id) || 0;
      const rarity = getRarityConfig(spec.rarity);
      const primaryElem = ELEMENTS[spec.elements[0]] || ELEMENTS.tierra;

      const card = document.createElement('article');
      card.className = `codex-card${isDiscovered ? '' : ' codex-card--locked'}`;

      const topRow = document.createElement('div');
      topRow.className = 'codex-card-top';
      topRow.appendChild(createRarityBadge(spec.rarity));

      const ownedPill = document.createElement('span');
      ownedPill.className = 'meta-chip';
      ownedPill.textContent = `Tienes: ${ownedCount}`;
      topRow.appendChild(ownedPill);
      card.appendChild(topRow);

      const visualRow = document.createElement('div');
      visualRow.className = 'codex-card-head';

      if (isDiscovered) {
        const swatch = document.createElement('div');
        swatch.className = 'element-swatch';
        swatch.style.backgroundColor = primaryElem.color;
        swatch.style.borderColor = primaryElem.accentColor;
        swatch.textContent = primaryElem.icon || '🐉';
        visualRow.appendChild(swatch);
      } else {
        const sil = document.createElement('div');
        sil.className = 'codex-silhouette';
        sil.setAttribute('aria-hidden', 'true');
        sil.textContent = '?';
        visualRow.appendChild(sil);
      }

      const nameWrap = document.createElement('div');
      nameWrap.className = 'codex-card-name-wrap';

      const nameEl = document.createElement('div');
      nameEl.className = 'catalog-item-title';
      nameEl.textContent = isDiscovered ? spec.name : '???';

      const rareText = document.createElement('span');
      rareText.className = 'inspector-stat-label';
      rareText.textContent = rarity.name;

      nameWrap.appendChild(nameEl);
      nameWrap.appendChild(rareText);
      visualRow.appendChild(nameWrap);
      card.appendChild(visualRow);

      // Siempre muestra elementos para planificar cruces
      const elemsRow = document.createElement('div');
      elemsRow.className = 'catalog-item-meta';
      for (const elId of spec.elements) {
        elemsRow.appendChild(createElementBadge(elId));
      }
      card.appendChild(elemsRow);

      // Recompensa de códice
      if (isDiscovered && !isClaimed) {
        const claimBtn = document.createElement('button');
        claimBtn.type = 'button';
        claimBtn.className = 'btn btn--gems btn--full';
        claimBtn.textContent = `Reclamar +${rarity.codexGems} 💎`;
        claimBtn.addEventListener('click', () => {
          const res = DragonEngine.claimCodexReward(spec.id);
          if (!res || res.ok === false) {
            UIManager.showToast(res?.error || 'No se pudo reclamar la recompensa', 'warning');
          } else {
            UIManager.showToast(
              `+${res.gemsReward ?? rarity.codexGems} 💎 reclamadas (${spec.name})`,
              'success'
            );
          }
          UIManager.refreshActiveModal();
        });
        card.appendChild(claimBtn);
      } else if (isDiscovered && isClaimed) {
        const claimedTag = document.createElement('div');
        claimedTag.className = 'codex-status-tag is-claimed';
        claimedTag.textContent = '✓ Recompensa reclamada';
        card.appendChild(claimedTag);
      } else {
        const lockedTag = document.createElement('div');
        lockedTag.className = 'codex-status-tag';
        lockedTag.textContent = `Bloqueada (+${rarity.codexGems} 💎)`;
        card.appendChild(lockedTag);
      }

      frag.appendChild(card);
    }

    gridEl.replaceChildren(frag);
  };

  // Chips de Elemento
  const allElemBtn = document.createElement('button');
  allElemBtn.type = 'button';
  allElemBtn.className = `filter-chip${selectedElemFilter === 'all' ? ' is-active' : ''}`;
  allElemBtn.setAttribute('data-elem-filter', 'all');
  allElemBtn.textContent = 'Todos';
  allElemBtn.addEventListener('click', () => {
    selectedElemFilter = 'all';
    renderFilteredGrid();
  });
  elemChipsRow.appendChild(allElemBtn);

  for (const elemId of ELEMENT_IDS) {
    const elem = ELEMENTS[elemId];
    if (!elem) continue;
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `filter-chip${selectedElemFilter === elemId ? ' is-active' : ''}`;
    chip.setAttribute('data-elem-filter', elemId);
    chip.style.borderColor = elem.color;
    chip.textContent = `${elem.icon || ''} ${elem.name}`;
    chip.addEventListener('click', () => {
      selectedElemFilter = elemId;
      renderFilteredGrid();
    });
    elemChipsRow.appendChild(chip);
  }

  // Chips de Rareza
  const allRarityBtn = document.createElement('button');
  allRarityBtn.type = 'button';
  allRarityBtn.className = `filter-chip${selectedRarityFilter === 'all' ? ' is-active' : ''}`;
  allRarityBtn.setAttribute('data-rarity-filter', 'all');
  allRarityBtn.textContent = 'Todas';
  allRarityBtn.addEventListener('click', () => {
    selectedRarityFilter = 'all';
    renderFilteredGrid();
  });
  rarityChipsRow.appendChild(allRarityBtn);

  for (const rCode of RARITY_ORDER) {
    const rarity = getRarityConfig(rCode);
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `filter-chip${selectedRarityFilter === rCode ? ' is-active' : ''}`;
    chip.setAttribute('data-rarity-filter', rCode);
    chip.style.borderColor = rarity.color;
    chip.textContent = rarity.name;
    chip.addEventListener('click', () => {
      selectedRarityFilter = rCode;
      renderFilteredGrid();
    });
    rarityChipsRow.appendChild(chip);
  }

  filterSection.appendChild(elemLabel);
  filterSection.appendChild(elemChipsRow);
  filterSection.appendChild(rarityLabel);
  filterSection.appendChild(rarityChipsRow);

  bodyEl.appendChild(filterSection);
  bodyEl.appendChild(gridEl);

  renderFilteredGrid();
}

function renderMyDragonsTab(bodyEl, state, ownedDragons) {
  if (ownedDragons.length === 0) {
    const emptySection = document.createElement('div');
    emptySection.className = 'inspector-section';

    const emptyNote = document.createElement('div');
    emptyNote.className = 'empty-note';
    emptyNote.textContent = 'Todavía no tienes dragones. Eclosiona un huevo en la Incubadora.';

    const hatchBtn = document.createElement('button');
    hatchBtn.type = 'button';
    hatchBtn.className = 'btn btn--primary btn--full';
    hatchBtn.textContent = 'Ir a Incubadora';
    hatchBtn.addEventListener('click', () => {
      UIManager.openModal('hatchery');
    });

    emptySection.appendChild(emptyNote);
    emptySection.appendChild(hatchBtn);
    bodyEl.appendChild(emptySection);
    return;
  }

  const sorted = [...ownedDragons].sort((a, b) => {
    const aInHab = a.habitatUid ? 1 : 0;
    const bInHab = b.habitatUid ? 1 : 0;
    if (aInHab !== bInHab) return bInHab - aInHab;
    return (Number(b.level) || 1) - (Number(a.level) || 1);
  });

  const list = document.createElement('div');
  list.className = 'catalog-list';

  for (const dragon of sorted) {
    const species = getSpeciesById(dragon.speciesId);
    if (!species) continue;

    const rarity = getRarityConfig(species.rarity);
    const level = Math.max(1, Number(dragon.level) || 1);
    const maxLevel =
      typeof DragonEngine.getDragonMaxLevel === 'function'
        ? DragonEngine.getDragonMaxLevel(species.rarity)
        : rarity.maxLevel;
    const stageInfo = getSafeStageLabel(level);
    const goldPerMin = getSafeGoldPerMin(dragon, species);
    const isBusy =
      typeof DragonEngine.isDragonBusyBreeding === 'function' &&
      DragonEngine.isDragonBusyBreeding(dragon.uid);

    const primaryElem = ELEMENTS[species.elements[0]] || ELEMENTS.tierra;
    const hab = dragon.habitatUid ? state?.buildings?.[dragon.habitatUid] : null;
    const habDef = hab ? getHabitatDef(hab.elementId || hab.defId) : null;

    const item = document.createElement('article');
    item.className = 'catalog-item';

    const top = document.createElement('div');
    top.className = 'catalog-item-top';

    const head = document.createElement('div');
    head.className = 'catalog-item-head';

    const swatch = document.createElement('div');
    swatch.className = 'element-swatch';
    swatch.style.backgroundColor = primaryElem.color;
    swatch.style.borderColor = primaryElem.accentColor;
    swatch.textContent = primaryElem.icon || '🐉';

    const info = document.createElement('div');
    info.className = 'codex-card-name-wrap';

    const titleRow = document.createElement('div');
    titleRow.className = 'breed-dragon-option-title';
    titleRow.appendChild(createRarityBadge(rarity.code));

    const nameEl = document.createElement('strong');
    nameEl.className = 'catalog-item-title';
    nameEl.textContent = dragon.name || species.name;
    titleRow.appendChild(nameEl);

    const stagePill = document.createElement('span');
    stagePill.className = `dragon-stage-badge is-${stageInfo.stage}`;
    stagePill.textContent = stageInfo.label;
    titleRow.appendChild(stagePill);

    const meta = document.createElement('div');
    meta.className = 'catalog-item-meta';

    const lvlChip = document.createElement('span');
    lvlChip.className = 'meta-chip';
    lvlChip.textContent = `Nv. ${level} / ${maxLevel}`;
    meta.appendChild(lvlChip);

    const goldChip = document.createElement('span');
    goldChip.className = 'meta-chip meta-chip--gold';
    goldChip.textContent = `${formatRate(goldPerMin)} oro/min`;
    meta.appendChild(goldChip);

    const locChip = document.createElement('span');
    locChip.className = 'meta-chip';
    locChip.textContent = habDef ? habDef.name : 'Almacén';
    meta.appendChild(locChip);

    if (isBusy) {
      const busyChip = document.createElement('span');
      busyChip.className = 'meta-chip meta-chip--locked';
      busyChip.textContent = 'En cría';
      meta.appendChild(busyChip);
    }

    const elemRow = document.createElement('div');
    elemRow.className = 'catalog-item-meta';
    for (const elId of species.elements) {
      elemRow.appendChild(createElementBadge(elId));
    }

    info.appendChild(titleRow);
    info.appendChild(meta);
    info.appendChild(elemRow);
    head.appendChild(swatch);
    head.appendChild(info);
    top.appendChild(head);

    const inspectBtn = document.createElement('button');
    inspectBtn.type = 'button';
    inspectBtn.className = 'btn btn--primary btn--full';
    inspectBtn.textContent = 'Inspeccionar';
    inspectBtn.addEventListener('click', () => {
      UIManager.openModal('dragon_inspector', { dragonUid: dragon.uid });
    });

    item.appendChild(top);
    item.appendChild(inspectBtn);
    list.appendChild(item);
  }

  bodyEl.appendChild(list);
}

function render(props = {}) {
  const safeProps = props || {};
  const state = stateStore.getState();
  if (!state) return null;

  if (safeProps.tab === 'codex') {
    lastActiveTab = 'codex';
  } else if (safeProps.tab === 'dragons' || safeProps.tab === 'my_dragons') {
    lastActiveTab = 'dragons';
  }

  let activeTab = lastActiveTab;
  const allSpecies = getAllSpecies();
  const ownedDragons = getAllOwnedDragons(state);
  const discoveredSet = new Set(
    Array.isArray(state?.codex?.discoveredSpecies) ? state.codex.discoveredSpecies : []
  );
  const discoveredCount = allSpecies.filter((s) => discoveredSet.has(s.id)).length;

  const card = document.createElement('div');
  card.className = 'modal-card';
  card.setAttribute('role', 'document');

  const header = document.createElement('div');
  header.className = 'modal-header';

  const headerMain = document.createElement('div');
  headerMain.className = 'modal-header-main';

  const title = document.createElement('h2');
  title.className = 'modal-title';
  title.textContent = 'Libro de Dragones';

  const subtitle = document.createElement('p');
  subtitle.className = 'modal-subtitle';
  subtitle.textContent = `${discoveredCount} / ${allSpecies.length} especies · ${ownedDragons.length} dragones propios`;

  headerMain.appendChild(title);
  headerMain.appendChild(subtitle);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'modal-close-btn';
  closeBtn.setAttribute('aria-label', 'Cerrar Libro de Dragones');
  closeBtn.setAttribute('data-action', 'close-modal');
  closeBtn.textContent = '✕';

  header.appendChild(headerMain);
  header.appendChild(closeBtn);

  const tabs = document.createElement('div');
  tabs.className = 'modal-tabs';

  const codexTabBtn = document.createElement('button');
  codexTabBtn.type = 'button';
  codexTabBtn.className = `modal-tab${activeTab === 'codex' ? ' is-active' : ''}`;
  codexTabBtn.textContent = `Códice (${discoveredCount} / ${allSpecies.length})`;

  const dragonsTabBtn = document.createElement('button');
  dragonsTabBtn.type = 'button';
  dragonsTabBtn.className = `modal-tab${activeTab === 'dragons' ? ' is-active' : ''}`;
  dragonsTabBtn.textContent = `Mis Dragones (${ownedDragons.length})`;

  tabs.appendChild(codexTabBtn);
  tabs.appendChild(dragonsTabBtn);

  const body = document.createElement('div');
  body.className = 'modal-body';

  const renderTabBody = () => {
    body.replaceChildren();
    codexTabBtn.classList.toggle('is-active', activeTab === 'codex');
    dragonsTabBtn.classList.toggle('is-active', activeTab === 'dragons');
    const latestState = stateStore.getState() || state;
    const latestDragons = getAllOwnedDragons(latestState);
    if (activeTab === 'codex') {
      renderCodexTab(body, latestState, allSpecies, latestDragons);
    } else {
      renderMyDragonsTab(body, latestState, latestDragons);
    }
  };

  codexTabBtn.addEventListener('click', () => {
    activeTab = 'codex';
    lastActiveTab = 'codex';
    renderTabBody();
  });

  dragonsTabBtn.addEventListener('click', () => {
    activeTab = 'dragons';
    lastActiveTab = 'dragons';
    renderTabBody();
  });

  renderTabBody();

  card.appendChild(header);
  card.appendChild(tabs);
  card.appendChild(body);
  return card;
}

export const DragonBookModal = {
  render,
};

export default DragonBookModal;

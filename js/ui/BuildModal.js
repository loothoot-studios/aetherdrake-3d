import { ELEMENTS, ELEMENT_IDS } from '../data/elements.js';
import { HABITAT_DEFS, SPECIAL_BUILDINGS } from '../data/buildings.js';
import { getPlayerLimits } from '../data/progression.js';
import { eventBus } from '../core/EventBus.js';
import { stateStore } from '../core/StateStore.js';
import { EconomyEngine } from '../core/EconomyEngine.js';
import { UIManager } from './UIManager.js';

let lastActiveTab = 'habitats';

function formatNumber(value) {
  return Math.floor(Number(value) || 0).toLocaleString('es-ES');
}

function countBuildingsByType(state) {
  let habitats = 0;
  let farms = 0;
  const buildings = state?.buildings || {};
  for (const b of Object.values(buildings)) {
    if (!b) continue;
    if (b.type === 'habitat') habitats += 1;
    else if (b.type === 'farm') farms += 1;
  }
  return { habitats, farms };
}

function startPlacement({ type, defId, w, h, name, costGold, islandId }) {
  UIManager.closeModal();
  eventBus.emit('ui:placement_mode_changed', {
    active: true,
    mode: 'place',
    type,
    defId,
    w,
    h,
    name,
    costGold,
    islandId,
  });
}

function renderHabitatsTab(bodyEl, state, counts, limits, islandId) {
  const playerLevel = state?.player?.level || 1;
  const limitReached = counts.habitats >= limits.maxHabitats;

  const banner = document.createElement('div');
  banner.className = `limit-banner${limitReached ? ' is-full' : ''}`;
  banner.innerHTML = '';
  const bannerLabel = document.createElement('span');
  bannerLabel.textContent = limitReached
    ? 'Límite de hábitats alcanzado (sube de nivel para ampliar)'
    : 'Hábitats disponibles';
  const bannerCount = document.createElement('span');
  bannerCount.className = 'limit-pill';
  bannerCount.textContent = `${counts.habitats} / ${limits.maxHabitats}`;
  banner.appendChild(bannerLabel);
  banner.appendChild(bannerCount);
  bodyEl.appendChild(banner);

  const list = document.createElement('div');
  list.className = 'catalog-list';

  for (const elemId of ELEMENT_IDS) {
    const habDef = HABITAT_DEFS[elemId];
    const elem = ELEMENTS[elemId];
    if (!habDef || !elem) continue;

    const lvl1 = habDef.levels[0];
    const reqLevel = habDef.unlockLevel ?? lvl1.reqPlayerLevel ?? 1;
    const isLevelLocked = playerLevel < reqLevel;
    const canAfford = EconomyEngine.canAfford({ gold: lvl1.costGold });
    const canBuild = !isLevelLocked && !limitReached && canAfford;

    const item = document.createElement('article');
    item.className = `catalog-item${isLevelLocked || limitReached ? ' is-locked' : ''}`;

    const top = document.createElement('div');
    top.className = 'catalog-item-top';

    const head = document.createElement('div');
    head.className = 'catalog-item-head';

    const swatch = document.createElement('div');
    swatch.className = 'element-swatch';
    swatch.style.backgroundColor = elem.color;
    swatch.style.borderColor = elem.accentColor;
    swatch.textContent = elem.icon || '✨';

    const info = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'catalog-item-title';
    title.textContent = habDef.name;

    const meta = document.createElement('div');
    meta.className = 'catalog-item-meta';

    const addChip = (text, variant = '') => {
      const chip = document.createElement('span');
      chip.className = `meta-chip${variant ? ` meta-chip--${variant}` : ''}`;
      chip.textContent = text;
      meta.appendChild(chip);
    };

    addChip(`Nv. ${reqLevel}`, isLevelLocked ? 'locked' : '');
    addChip(`${habDef.w}×${habDef.h}`);
    addChip(`${lvl1.maxDragons} dragones`);
    addChip(`Cap. ${formatNumber(lvl1.maxGoldCap)} oro`, 'gold');
    addChip(`${habDef.ambientGoldPerMin} oro/min`);
    addChip(`${formatNumber(lvl1.costGold)} Oro`, 'gold');

    info.appendChild(title);
    info.appendChild(meta);
    head.appendChild(swatch);
    head.appendChild(info);
    top.appendChild(head);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `btn btn--full ${canBuild ? 'btn--primary' : 'btn--secondary'}`;
    btn.disabled = !canBuild;

    if (isLevelLocked) {
      btn.textContent = `Bloqueado · Requiere Nv. ${reqLevel}`;
    } else if (limitReached) {
      btn.textContent = `Límite alcanzado (${counts.habitats}/${limits.maxHabitats})`;
    } else if (!canAfford) {
      btn.textContent = `Oro insuficiente (${formatNumber(lvl1.costGold)} Oro)`;
    } else {
      btn.textContent = `Construir · ${formatNumber(lvl1.costGold)} Oro`;
      btn.addEventListener('click', () => {
        startPlacement({
          type: 'habitat',
          defId: habDef.id,
          w: habDef.w,
          h: habDef.h,
          name: habDef.name,
          costGold: lvl1.costGold,
          islandId,
        });
      });
    }

    item.appendChild(top);
    item.appendChild(btn);
    list.appendChild(item);
  }

  bodyEl.appendChild(list);
}

function renderFarmsTab(bodyEl, state, counts, limits, islandId) {
  const playerLevel = state?.player?.level || 1;
  const limitReached = counts.farms >= limits.maxFarms;
  const farmDef = SPECIAL_BUILDINGS.farm;
  const lvl1 = farmDef.levels[0];
  const reqLevel = farmDef.unlockLevel ?? lvl1.reqPlayerLevel ?? 1;
  const isLevelLocked = playerLevel < reqLevel;
  const canAfford = EconomyEngine.canAfford({ gold: lvl1.costGold });
  const canBuild = !isLevelLocked && !limitReached && canAfford;

  const banner = document.createElement('div');
  banner.className = `limit-banner${limitReached ? ' is-full' : ''}`;
  const bannerLabel = document.createElement('span');
  bannerLabel.textContent = limitReached
    ? 'Límite de granjas alcanzado (sube de nivel para ampliar)'
    : 'Granjas disponibles';
  const bannerCount = document.createElement('span');
  bannerCount.className = 'limit-pill';
  bannerCount.textContent = `${counts.farms} / ${limits.maxFarms}`;
  banner.appendChild(bannerLabel);
  banner.appendChild(bannerCount);
  bodyEl.appendChild(banner);

  const item = document.createElement('article');
  item.className = `catalog-item${isLevelLocked || limitReached ? ' is-locked' : ''}`;

  const top = document.createElement('div');
  top.className = 'catalog-item-top';

  const head = document.createElement('div');
  head.className = 'catalog-item-head';

  const swatch = document.createElement('div');
  swatch.className = 'element-swatch';
  swatch.style.backgroundColor = '#2E9E5B';
  swatch.style.borderColor = '#A4E869';
  swatch.textContent = '🌾';

  const info = document.createElement('div');
  const title = document.createElement('div');
  title.className = 'catalog-item-title';
  title.textContent = farmDef.name;

  const desc = document.createElement('p');
  desc.className = 'modal-subtitle';
  desc.textContent = 'Convierte Oro en Comida mediante 6 recetas temporizadas para alimentar dragones.';

  const meta = document.createElement('div');
  meta.className = 'catalog-item-meta';
  const addChip = (text, variant = '') => {
    const chip = document.createElement('span');
    chip.className = `meta-chip${variant ? ` meta-chip--${variant}` : ''}`;
    chip.textContent = text;
    meta.appendChild(chip);
  };

  addChip(`Nv. ${reqLevel}`, isLevelLocked ? 'locked' : '');
  addChip(`${farmDef.w}×${farmDef.h}`);
  addChip(`+${lvl1.buildXp} XP`, 'food');
  addChip(`${formatNumber(lvl1.costGold)} Oro`, 'gold');

  info.appendChild(title);
  info.appendChild(desc);
  info.appendChild(meta);
  head.appendChild(swatch);
  head.appendChild(info);
  top.appendChild(head);

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `btn btn--full ${canBuild ? 'btn--primary' : 'btn--secondary'}`;
  btn.disabled = !canBuild;

  if (isLevelLocked) {
    btn.textContent = `Bloqueado · Requiere Nv. ${reqLevel}`;
  } else if (limitReached) {
    btn.textContent = `Límite alcanzado (${counts.farms}/${limits.maxFarms})`;
  } else if (!canAfford) {
    btn.textContent = `Oro insuficiente (${formatNumber(lvl1.costGold)} Oro)`;
  } else {
    btn.textContent = `Construir Granja · ${formatNumber(lvl1.costGold)} Oro`;
    btn.addEventListener('click', () => {
      startPlacement({
        type: 'farm',
        defId: farmDef.id,
        w: farmDef.w,
        h: farmDef.h,
        name: farmDef.name,
        costGold: lvl1.costGold,
        islandId,
      });
    });
  }

  item.appendChild(top);
  item.appendChild(btn);
  bodyEl.appendChild(item);
}

function render(props = {}) {
  const safeProps = props || {};
  const state = stateStore.getState();
  if (!state) return null;

  if (safeProps.tab === 'farms' || safeProps.tab === 'habitats') {
    lastActiveTab = safeProps.tab;
  }

  let activeTab = lastActiveTab;
  const islandId = safeProps.islandId || 'isla_alba';
  const counts = countBuildingsByType(state);
  const limits = getPlayerLimits(state.player.level);

  const card = document.createElement('div');
  card.className = 'modal-card';
  card.setAttribute('role', 'document');

  const header = document.createElement('div');
  header.className = 'modal-header';

  const headerMain = document.createElement('div');
  headerMain.className = 'modal-header-main';

  const title = document.createElement('h2');
  title.className = 'modal-title';
  title.textContent = 'Construir en Isla';

  const subtitle = document.createElement('p');
  subtitle.className = 'modal-subtitle';
  subtitle.textContent = `Nivel ${state.player.level} · Oro disponible: ${formatNumber(state.player.gold)}`;

  headerMain.appendChild(title);
  headerMain.appendChild(subtitle);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'modal-close-btn';
  closeBtn.setAttribute('aria-label', 'Cerrar catálogo');
  closeBtn.setAttribute('data-action', 'close-modal');
  closeBtn.textContent = '✕';

  header.appendChild(headerMain);
  header.appendChild(closeBtn);

  const tabs = document.createElement('div');
  tabs.className = 'modal-tabs';

  const habTabBtn = document.createElement('button');
  habTabBtn.type = 'button';
  habTabBtn.className = `modal-tab${activeTab === 'habitats' ? ' is-active' : ''}`;
  habTabBtn.textContent = `Hábitats (${counts.habitats}/${limits.maxHabitats})`;

  const farmTabBtn = document.createElement('button');
  farmTabBtn.type = 'button';
  farmTabBtn.className = `modal-tab${activeTab === 'farms' ? ' is-active' : ''}`;
  farmTabBtn.textContent = `Granjas (${counts.farms}/${limits.maxFarms})`;

  tabs.appendChild(habTabBtn);
  tabs.appendChild(farmTabBtn);

  const body = document.createElement('div');
  body.className = 'modal-body';

  const renderBody = () => {
    body.innerHTML = '';
    habTabBtn.classList.toggle('is-active', activeTab === 'habitats');
    farmTabBtn.classList.toggle('is-active', activeTab === 'farms');
    if (activeTab === 'habitats') {
      renderHabitatsTab(body, stateStore.getState(), counts, limits, islandId);
    } else {
      renderFarmsTab(body, stateStore.getState(), counts, limits, islandId);
    }
  };

  habTabBtn.addEventListener('click', () => {
    activeTab = 'habitats';
    lastActiveTab = 'habitats';
    renderBody();
  });

  farmTabBtn.addEventListener('click', () => {
    activeTab = 'farms';
    lastActiveTab = 'farms';
    renderBody();
  });

  renderBody();

  card.appendChild(header);
  card.appendChild(tabs);
  card.appendChild(body);

  return card;
}

export const BuildModal = {
  render,
};

export default BuildModal;

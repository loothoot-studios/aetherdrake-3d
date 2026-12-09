import { ISLAND_DEFS, getIslandDef } from '../data/islands.js';
import { getBuildingDef } from '../data/buildings.js';
import { getAllSpecies } from '../data/dragons.js';
import { getXpForNextLevel } from '../data/progression.js';
import { eventBus } from '../core/EventBus.js';
import { stateStore } from '../core/StateStore.js';
import { TimeManager } from '../core/TimeManager.js';
import { EconomyEngine } from '../core/EconomyEngine.js';
import { UIManager } from './UIManager.js';

let hudRootEl = null;
let rootHandlers = {};
let placementHandlers = {};
let activeIslandId = 'isla_alba';
let isPlacementActive = false;
let unsubs = [];

const refs = {
  levelBadge: null,
  xpText: null,
  xpFill: null,
  goldValue: null,
  foodValue: null,
  gemsValue: null,
  islandSwitcher: null,
  perfBadge: null,
  actionDock: null,
  collectBadge: null,
  breedingBadge: null,
  hatcheryBadge: null,
  bookBadge: null,
  placementBar: null,
  placementModeTag: null,
  placementName: null,
  placementCost: null,
  placementCoords: null,
  placementStatusPill: null,
  placementConfirmBtn: null,
};

function formatCompactNumber(value) {
  const num = Number(value) || 0;
  const abs = Math.abs(num);
  if (abs < 1000) {
    return String(Math.floor(num));
  }
  if (abs < 1_000_000) {
    const v = num / 1000;
    const str = abs >= 100_000 ? String(Math.round(v)) : v.toFixed(1).replace(/\.0$/, '');
    return `${str}K`;
  }
  if (abs < 1_000_000_000) {
    const v = num / 1_000_000;
    const str = abs >= 100_000_000 ? String(Math.round(v)) : v.toFixed(1).replace(/\.0$/, '');
    return `${str}M`;
  }
  const v = num / 1_000_000_000;
  return `${v.toFixed(1).replace(/\.0$/, '')}B`;
}

function updateResourceNode(node, value) {
  if (!node) return;
  const raw = Math.floor(Number(value) || 0);
  const rawStr = String(raw);
  const compact = formatCompactNumber(raw);
  if (node.getAttribute('data-raw') !== rawStr) {
    node.setAttribute('data-raw', rawStr);
    node.setAttribute('title', rawStr);
    node.textContent = compact;
  }
}

function getReadyGoldTotal(state) {
  let total = 0;
  const buildings = state?.buildings || {};
  for (const b of Object.values(buildings)) {
    if (b && b.type === 'habitat') {
      const floorGold = Math.floor(Number(b.storedGold) || 0);
      if (floorGold >= 1) total += floorGold;
    }
  }
  return total;
}

function createDockButton({ action, icon, label, extraClass = '', withBadge = false }) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `hud-dock-btn${extraClass ? ` ${extraClass}` : ''}`;
  btn.setAttribute('data-action', action);

  const iconEl = document.createElement('span');
  iconEl.className = 'hud-dock-icon';
  iconEl.setAttribute('aria-hidden', 'true');
  iconEl.textContent = icon;

  const labelEl = document.createElement('span');
  labelEl.className = 'hud-dock-label';
  labelEl.textContent = label;

  btn.appendChild(iconEl);
  btn.appendChild(labelEl);

  let badgeEl = null;
  if (withBadge) {
    badgeEl = document.createElement('span');
    badgeEl.className = 'hud-dock-badge';
    badgeEl.hidden = true;
    btn.appendChild(badgeEl);
  }

  return { btn, badgeEl };
}

function buildHudDom() {
  if (!hudRootEl) return;
  hudRootEl.innerHTML = '';

  const shell = document.createElement('div');
  shell.className = 'hud-shell';

  // Zona superior
  const topArea = document.createElement('div');
  topArea.className = 'hud-top-area';

  const topRow = document.createElement('div');
  topRow.className = 'hud-top-row';

  const levelPill = document.createElement('div');
  levelPill.className = 'hud-level-pill';

  const levelBadge = document.createElement('span');
  levelBadge.className = 'hud-level-badge';
  levelBadge.textContent = 'Nv. 1';

  const xpWrap = document.createElement('div');
  xpWrap.className = 'hud-xp-wrap';

  const xpText = document.createElement('span');
  xpText.className = 'hud-xp-text';
  xpText.textContent = '0 / 100 XP';

  const xpTrack = document.createElement('div');
  xpTrack.className = 'hud-xp-track';

  const xpFill = document.createElement('div');
  xpFill.className = 'hud-xp-fill';
  xpFill.style.width = '0%';

  xpTrack.appendChild(xpFill);
  xpWrap.appendChild(xpText);
  xpWrap.appendChild(xpTrack);
  levelPill.appendChild(levelBadge);
  levelPill.appendChild(xpWrap);

  const resourcesGroup = document.createElement('div');
  resourcesGroup.className = 'hud-resources';

  const makeResourcePill = (key, icon, label) => {
    const pill = document.createElement('div');
    pill.className = `resource-pill resource-pill--${key}`;
    pill.setAttribute('aria-label', label);

    const iconEl = document.createElement('span');
    iconEl.className = 'resource-icon';
    iconEl.setAttribute('aria-hidden', 'true');
    iconEl.textContent = icon;

    const valEl = document.createElement('span');
    valEl.className = 'resource-value';
    valEl.setAttribute('data-resource', key);
    valEl.setAttribute('data-raw', '0');
    valEl.setAttribute('title', '0');
    valEl.textContent = '0';

    pill.appendChild(iconEl);
    pill.appendChild(valEl);
    return { pill, valEl };
  };

  const goldPill = makeResourcePill('gold', '🪙', 'Oro');
  const foodPill = makeResourcePill('food', '🍓', 'Comida');
  const gemsPill = makeResourcePill('gems', '💎', 'Gemas');

  resourcesGroup.appendChild(goldPill.pill);
  resourcesGroup.appendChild(foodPill.pill);
  resourcesGroup.appendChild(gemsPill.pill);

  topRow.appendChild(levelPill);
  topRow.appendChild(resourcesGroup);

  const subRow = document.createElement('div');
  subRow.className = 'hud-sub-row';

  const islandSwitcher = document.createElement('div');
  islandSwitcher.className = 'hud-island-switcher';
  islandSwitcher.setAttribute('role', 'navigation');
  islandSwitcher.setAttribute('aria-label', 'Selector de islas');

  const perfBadge = document.createElement('div');
  perfBadge.className = 'hud-perf-badge';
  perfBadge.textContent = '-- FPS · -- DC';

  subRow.appendChild(islandSwitcher);
  subRow.appendChild(perfBadge);

  topArea.appendChild(topRow);
  topArea.appendChild(subRow);

  // Zona inferior
  const bottomArea = document.createElement('div');
  bottomArea.className = 'hud-bottom-area';

  // Barra de colocación
  const placementBar = document.createElement('div');
  placementBar.className = 'hud-placement-bar';
  placementBar.hidden = true;

  const pInfoRow = document.createElement('div');
  pInfoRow.className = 'placement-info-row';

  const pTitleGroup = document.createElement('div');
  pTitleGroup.className = 'placement-title-group';

  const pModeTag = document.createElement('span');
  pModeTag.className = 'placement-mode-tag';
  pModeTag.textContent = 'Colocar';

  const pName = document.createElement('span');
  pName.className = 'placement-name';
  pName.textContent = 'Edificio';

  pTitleGroup.appendChild(pModeTag);
  pTitleGroup.appendChild(pName);

  const pCost = document.createElement('span');
  pCost.className = 'placement-cost';
  pCost.textContent = '0 Oro';

  pInfoRow.appendChild(pTitleGroup);
  pInfoRow.appendChild(pCost);

  const pStatusRow = document.createElement('div');
  pStatusRow.className = 'placement-status-row';

  const pCoords = document.createElement('span');
  pCoords.className = 'placement-coords';
  pCoords.textContent = 'Toca la grilla de la isla';

  const pStatusPill = document.createElement('span');
  pStatusPill.className = 'status-pill status-pill--pending';
  pStatusPill.textContent = 'Selecciona celda';

  pStatusRow.appendChild(pCoords);
  pStatusRow.appendChild(pStatusPill);

  const pActionsRow = document.createElement('div');
  pActionsRow.className = 'placement-actions-row';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn btn--secondary';
  cancelBtn.setAttribute('data-action', 'cancel-placement');
  cancelBtn.textContent = 'Cancelar';

  const confirmBtn = document.createElement('button');
  confirmBtn.type = 'button';
  confirmBtn.className = 'btn btn--success';
  confirmBtn.setAttribute('data-action', 'confirm-placement');
  confirmBtn.textContent = 'Confirmar';

  pActionsRow.appendChild(cancelBtn);
  pActionsRow.appendChild(confirmBtn);

  placementBar.appendChild(pInfoRow);
  placementBar.appendChild(pStatusRow);
  placementBar.appendChild(pActionsRow);

  // Dock inferior táctil de 5 botones (360px-390px compatible)
  const actionDock = document.createElement('div');
  actionDock.className = 'hud-action-dock hud-action-dock--5';

  const buildDock = createDockButton({
    action: 'open-build',
    icon: '🏗️',
    label: 'Construir',
    extraClass: 'hud-dock-btn--primary',
  });
  const collectDock = createDockButton({
    action: 'collect-all',
    icon: '🪙',
    label: 'Recolectar',
    extraClass: 'hud-dock-btn--collect',
    withBadge: true,
  });
  const breedingDock = createDockButton({
    action: 'open-breeding',
    icon: '🥚',
    label: 'Crianza',
    withBadge: true,
  });
  const hatcheryDock = createDockButton({
    action: 'open-hatchery',
    icon: '🐣',
    label: 'Incubadora',
    withBadge: true,
  });
  const bookDock = createDockButton({
    action: 'open-dragon-book',
    icon: '📖',
    label: 'Libro',
    withBadge: true,
  });

  actionDock.appendChild(buildDock.btn);
  actionDock.appendChild(collectDock.btn);
  actionDock.appendChild(breedingDock.btn);
  actionDock.appendChild(hatcheryDock.btn);
  actionDock.appendChild(bookDock.btn);

  bottomArea.appendChild(placementBar);
  bottomArea.appendChild(actionDock);

  shell.appendChild(topArea);
  shell.appendChild(bottomArea);
  hudRootEl.appendChild(shell);

  refs.levelBadge = levelBadge;
  refs.xpText = xpText;
  refs.xpFill = xpFill;
  refs.goldValue = goldPill.valEl;
  refs.foodValue = foodPill.valEl;
  refs.gemsValue = gemsPill.valEl;
  refs.islandSwitcher = islandSwitcher;
  refs.perfBadge = perfBadge;
  refs.actionDock = actionDock;
  refs.collectBadge = collectDock.badgeEl;
  refs.breedingBadge = breedingDock.badgeEl;
  refs.hatcheryBadge = hatcheryDock.badgeEl;
  refs.bookBadge = bookDock.badgeEl;
  refs.placementBar = placementBar;
  refs.placementModeTag = pModeTag;
  refs.placementName = pName;
  refs.placementCost = pCost;
  refs.placementCoords = pCoords;
  refs.placementStatusPill = pStatusPill;
  refs.placementConfirmBtn = confirmBtn;

  shell.addEventListener('click', handleHudClick);
}

function handleHudClick(event) {
  const target = event.target;
  if (typeof Element !== 'undefined' && !(target instanceof Element)) return;

  const islandBtn = target.closest('[data-island-id]');
  if (islandBtn) {
    const islandId = islandBtn.getAttribute('data-island-id');
    const isUnlocked = islandBtn.getAttribute('data-unlocked') === 'true';
    const def = getIslandDef(islandId);

    if (isUnlocked) {
      activeIslandId = islandId;
      renderIslandSwitcher(stateStore.getState());
      renderActionDock(stateStore.getState());
      if (typeof rootHandlers.onSelectIsland === 'function') {
        rootHandlers.onSelectIsland(islandId);
      } else if (typeof rootHandlers.onCenterIsland === 'function') {
        rootHandlers.onCenterIsland(islandId);
      } else if (typeof rootHandlers.onFocusIsland === 'function') {
        rootHandlers.onFocusIsland(islandId);
      }
    } else if (typeof rootHandlers.onUnlockIsland === 'function') {
      rootHandlers.onUnlockIsland(islandId);
    } else if (def) {
      UIManager.showToast(
        `${def.name}: requiere Nv. ${def.unlockLevel} y ${formatCompactNumber(def.costGold)} Oro`,
        'info'
      );
    }
    return;
  }

  const actionEl = target.closest('[data-action]');
  if (!actionEl) return;
  const action = actionEl.getAttribute('data-action');

  if (action === 'open-build') {
    if (typeof rootHandlers.onOpenBuild === 'function') {
      rootHandlers.onOpenBuild();
    } else {
      UIManager.openModal('build', { islandId: activeIslandId });
    }
    return;
  }

  if (action === 'collect-all') {
    if (typeof rootHandlers.onCollectAll === 'function') {
      rootHandlers.onCollectAll();
    } else {
      const res = EconomyEngine.collectAllGold();
      const total = typeof res === 'number' ? res : (res?.total ?? res?.amount ?? 0);
      if (total > 0) {
        UIManager.showToast(`+${Math.floor(total).toLocaleString('es-ES')} Oro recolectado`, 'success');
      } else {
        UIManager.showToast('No hay oro listo para recolectar', 'info');
      }
    }
    return;
  }

  if (action === 'open-breeding') {
    if (typeof rootHandlers.onOpenBreeding === 'function') {
      rootHandlers.onOpenBreeding();
    } else {
      UIManager.openModal('breeding');
    }
    return;
  }

  if (action === 'open-hatchery') {
    if (typeof rootHandlers.onOpenHatchery === 'function') {
      rootHandlers.onOpenHatchery();
    } else {
      UIManager.openModal('hatchery');
    }
    return;
  }

  if (action === 'open-dragon-book') {
    if (typeof rootHandlers.onOpenDragonBook === 'function') {
      rootHandlers.onOpenDragonBook();
    } else {
      UIManager.openModal('dragon_book');
    }
    return;
  }

  if (action === 'center-island') {
    if (typeof rootHandlers.onCenterIsland === 'function') {
      rootHandlers.onCenterIsland(activeIslandId);
    } else if (typeof rootHandlers.onFocusIsland === 'function') {
      rootHandlers.onFocusIsland(activeIslandId);
    }
    return;
  }

  if (action === 'confirm-placement') {
    const fn =
      placementHandlers?.onConfirm ||
      placementHandlers?.onConfirmPlacement ||
      rootHandlers?.onConfirmPlacement;
    if (typeof fn === 'function') {
      fn();
    }
    return;
  }

  if (action === 'cancel-placement') {
    const fn =
      placementHandlers?.onCancel ||
      placementHandlers?.onCancelPlacement ||
      rootHandlers?.onCancelPlacement;
    if (typeof fn === 'function') {
      fn();
    } else {
      setPlacementBar({ active: false });
      eventBus.emit('ui:placement_mode_changed', { active: false });
    }
  }
}

function clearSubscriptions() {
  for (const unsub of unsubs) {
    if (typeof unsub === 'function') unsub();
  }
  unsubs = [];
}

function init(rootEl, handlers = {}) {
  if (typeof document === 'undefined') return;
  hudRootEl = rootEl || document.getElementById('hud-root');
  rootHandlers = handlers || {};

  if (!hudRootEl) return;
  buildHudDom();

  clearSubscriptions();
  unsubs.push(
    eventBus.on('state:loaded', ({ state }) => {
      renderResources(state);
      renderIslandSwitcher(state);
      renderActionDock(state);
    }),
    eventBus.on('state:mutated', ({ state }) => {
      renderResources(state);
      renderActionDock(state);
    }),
    eventBus.on('economy:resources_changed', () => {
      renderResources(stateStore.getState());
    }),
    eventBus.on('island:unlocked', () => {
      renderIslandSwitcher(stateStore.getState());
    }),
    eventBus.on('breeding:started', () => {
      renderActionDock(stateStore.getState());
    }),
    eventBus.on('egg:moved_to_hatchery', () => {
      renderActionDock(stateStore.getState());
    }),
    eventBus.on('egg:hatched', () => {
      renderActionDock(stateStore.getState());
    }),
    eventBus.on('dragon:fed', () => {
      renderActionDock(stateStore.getState());
    }),
    eventBus.on('time:timer_completed', () => {
      renderActionDock(stateStore.getState());
    })
  );

  const initial = stateStore.getState();
  if (initial) {
    renderResources(initial);
    renderIslandSwitcher(initial);
    renderActionDock(initial);
  }
}

function renderResources(state) {
  const s = state || stateStore.getState();
  if (!s?.player || !refs.levelBadge) return;

  const player = s.player;
  const level = Math.max(1, Math.floor(Number(player.level) || 1));
  const xp = Math.max(0, Math.floor(Number(player.xp) || 0));
  const xpNext = Math.max(1, getXpForNextLevel(level));
  const pct = Math.min(100, Math.max(0, Math.round((xp / xpNext) * 100)));

  refs.levelBadge.textContent = `Nv. ${level}`;
  refs.xpText.textContent = `${formatCompactNumber(xp)} / ${formatCompactNumber(xpNext)}`;
  refs.xpText.setAttribute('title', `${xp} / ${xpNext} XP`);
  refs.xpText.setAttribute('data-raw', `${xp}/${xpNext}`);
  refs.xpFill.style.width = `${pct}%`;

  updateResourceNode(refs.goldValue, player.gold);
  updateResourceNode(refs.foodValue, player.food);
  updateResourceNode(refs.gemsValue, player.gems);
}

function renderIslandSwitcher(state) {
  const s = state || stateStore.getState();
  if (!refs.islandSwitcher) return;

  const islandsState = s?.islands || {};
  const defs = Object.values(ISLAND_DEFS || {});
  if (defs.length === 0) return;

  const fragment = document.createDocumentFragment();
  let shownNextLocked = false;
  for (const def of defs) {
    const unlocked = Boolean(islandsState[def.id]?.unlocked);
    if (!unlocked && def.id !== activeIslandId) {
      if (shownNextLocked) continue;
      shownNextLocked = true;
    }

    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `island-chip${def.id === activeIslandId ? ' is-active' : ''}${
      unlocked ? '' : ' is-locked'
    }`;
    chip.setAttribute('data-island-id', def.id);
    chip.setAttribute('data-unlocked', unlocked ? 'true' : 'false');
    chip.textContent = unlocked ? def.name : `🔒 ${def.name} (Nv.${def.unlockLevel})`;
    fragment.appendChild(chip);
  }

  refs.islandSwitcher.replaceChildren(fragment);
}

function renderActionDock(state) {
  const s = state || stateStore.getState();
  if (!refs.actionDock) return;

  refs.actionDock.hidden = isPlacementActive;

  const readyGold = s ? getReadyGoldTotal(s) : 0;
  if (refs.collectBadge) {
    if (readyGold >= 1) {
      refs.collectBadge.textContent = `+${formatCompactNumber(readyGold)}`;
      refs.collectBadge.hidden = false;
    } else {
      refs.collectBadge.hidden = true;
    }
  }

  if (refs.breedingBadge) {
    let activeCount = 0;
    let readyCount = 0;
    const buildings = s?.buildings || {};
    for (const b of Object.values(buildings)) {
      if (b && b.type === 'breeding' && b.breedingJob) {
        activeCount += 1;
        if (TimeManager.isFinished(b.breedingJob)) {
          readyCount += 1;
        }
      }
    }

    if (readyCount > 0) {
      refs.breedingBadge.textContent = readyCount > 1 ? `${readyCount}!` : '!';
      refs.breedingBadge.style.backgroundColor = 'var(--accent-food)';
      refs.breedingBadge.hidden = false;
    } else if (activeCount > 0) {
      refs.breedingBadge.textContent = '⏳';
      refs.breedingBadge.style.backgroundColor = 'var(--accent-gold)';
      refs.breedingBadge.hidden = false;
    } else {
      refs.breedingBadge.hidden = true;
    }
  }

  if (refs.hatcheryBadge) {
    const eggs = Array.isArray(s?.hatchery?.eggs) ? s.hatchery.eggs : [];
    const readyEggs = eggs.filter((e) => e && TimeManager.isFinished(e)).length;
    if (readyEggs > 0) {
      refs.hatcheryBadge.textContent = readyEggs > 1 ? `${readyEggs}!` : '!';
      refs.hatcheryBadge.style.backgroundColor = 'var(--accent-food)';
      refs.hatcheryBadge.hidden = false;
    } else if (eggs.length > 0) {
      refs.hatcheryBadge.textContent = String(eggs.length);
      refs.hatcheryBadge.style.backgroundColor = 'var(--accent-gems)';
      refs.hatcheryBadge.hidden = false;
    } else {
      refs.hatcheryBadge.hidden = true;
    }
  }

  if (refs.bookBadge) {
    const allSpecies = getAllSpecies();
    const discoveredSet = new Set(
      Array.isArray(s?.codex?.discoveredSpecies) ? s.codex.discoveredSpecies : []
    );
    const claimedSet = new Set(
      Array.isArray(s?.codex?.claimedRewards) ? s.codex.claimedRewards : []
    );
    let discoveredCount = 0;
    let hasUnclaimed = false;
    for (const sp of allSpecies) {
      if (discoveredSet.has(sp.id)) {
        discoveredCount += 1;
        if (!claimedSet.has(sp.id)) {
          hasUnclaimed = true;
        }
      }
    }
    refs.bookBadge.textContent = `${discoveredCount}/${allSpecies.length}`;
    refs.bookBadge.style.backgroundColor = hasUnclaimed ? 'var(--accent-gold)' : '#cbd5e1';
    refs.bookBadge.hidden = false;
  }
}

function setPlacementBar(placementState, handlers) {
  if (handlers) {
    placementHandlers = handlers;
  } else if (!placementState?.active) {
    placementHandlers = {};
  }

  if (!refs.placementBar) return;

  const active = Boolean(placementState && placementState.active);
  isPlacementActive = active;
  refs.placementBar.hidden = !active;
  if (refs.actionDock) {
    refs.actionDock.hidden = active;
  }

  if (!active) return;

  const mode = placementState.mode === 'move' ? 'move' : 'place';
  const def = placementState.defId ? getBuildingDef(placementState.type, placementState.defId) : null;
  const labelName = placementState.name || def?.name || 'Edificio';
  const costGold = Math.max(0, Math.floor(Number(placementState.costGold) || 0));

  refs.placementModeTag.textContent = mode === 'move' ? 'Mover' : 'Colocar';
  refs.placementName.textContent = labelName;
  refs.placementCost.textContent = mode === 'move' || costGold === 0 ? 'Gratis' : `${costGold.toLocaleString('es-ES')} Oro`;

  const hasCoords = typeof placementState.gx === 'number' && typeof placementState.gz === 'number';
  const isValid = Boolean(placementState.isValid ?? placementState.valid);

  if (hasCoords) {
    refs.placementCoords.textContent = `Celda (${placementState.gx}, ${placementState.gz})`;
    if (isValid) {
      refs.placementStatusPill.className = 'status-pill status-pill--valid';
      refs.placementStatusPill.textContent = 'Posición válida';
    } else {
      refs.placementStatusPill.className = 'status-pill status-pill--invalid';
      refs.placementStatusPill.textContent = placementState.reason || 'Posición bloqueada';
    }
    refs.placementConfirmBtn.disabled = !isValid;
  } else {
    refs.placementCoords.textContent = 'Toca una celda libre de la isla';
    refs.placementStatusPill.className = 'status-pill status-pill--pending';
    refs.placementStatusPill.textContent = 'Elige ubicación';
    refs.placementConfirmBtn.disabled = true;
  }
}

function updatePerfBadge(stats) {
  if (!refs.perfBadge || !stats) return;
  const fps = Math.max(0, Math.round(Number(stats.fps) || 0));
  const drawCalls = Math.max(0, Math.round(Number(stats.drawCalls ?? stats.calls) || 0));
  const triangles = Math.max(0, Math.round(Number(stats.triangles) || 0));

  refs.perfBadge.textContent = `${fps} FPS · ${drawCalls} DC`;
  refs.perfBadge.setAttribute('title', `${fps} FPS | ${drawCalls} draw calls | ${triangles} triángulos`);

  let stateCls = 'hud-perf-badge';
  if (fps >= 50) stateCls += ' is-good';
  else if (fps >= 30) stateCls += ' is-warn';
  else stateCls += ' is-low';

  if (refs.perfBadge.className !== stateCls) {
    refs.perfBadge.className = stateCls;
  }
}

export const HUDController = {
  init,
  renderResources,
  renderIslandSwitcher,
  renderActionDock,
  setPlacementBar,
  updatePerfBadge,
};

export default HUDController;

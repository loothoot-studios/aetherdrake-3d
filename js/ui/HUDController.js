import { ISLAND_DEFS, getIslandDef } from '../data/islands.js';
import { getBuildingDef } from '../data/buildings.js';
import { getXpForNextLevel } from '../data/progression.js';
import { eventBus } from '../core/EventBus.js';
import { stateStore } from '../core/StateStore.js';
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
  centerIslandLabel: null,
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

  // Dock inferior táctil
  const actionDock = document.createElement('div');
  actionDock.className = 'hud-action-dock';

  const buildBtn = document.createElement('button');
  buildBtn.type = 'button';
  buildBtn.className = 'hud-dock-btn hud-dock-btn--primary';
  buildBtn.setAttribute('data-action', 'open-build');
  buildBtn.innerHTML =
    '<span class="hud-dock-icon" aria-hidden="true">🏗️</span><span class="hud-dock-label">Construir</span>';

  const collectBtn = document.createElement('button');
  collectBtn.type = 'button';
  collectBtn.className = 'hud-dock-btn hud-dock-btn--collect';
  collectBtn.setAttribute('data-action', 'collect-all');
  const collectIcon = document.createElement('span');
  collectIcon.className = 'hud-dock-icon';
  collectIcon.setAttribute('aria-hidden', 'true');
  collectIcon.textContent = '🪙';
  const collectLabel = document.createElement('span');
  collectLabel.className = 'hud-dock-label';
  collectLabel.textContent = 'Recolectar';
  const collectBadge = document.createElement('span');
  collectBadge.className = 'hud-dock-badge';
  collectBadge.hidden = true;
  collectBtn.appendChild(collectIcon);
  collectBtn.appendChild(collectLabel);
  collectBtn.appendChild(collectBadge);

  const centerBtn = document.createElement('button');
  centerBtn.type = 'button';
  centerBtn.className = 'hud-dock-btn';
  centerBtn.setAttribute('data-action', 'center-island');
  const centerIcon = document.createElement('span');
  centerIcon.className = 'hud-dock-icon';
  centerIcon.setAttribute('aria-hidden', 'true');
  centerIcon.textContent = '🏝️';
  const centerLabel = document.createElement('span');
  centerLabel.className = 'hud-dock-label';
  centerLabel.textContent = 'Isla Alba';
  centerBtn.appendChild(centerIcon);
  centerBtn.appendChild(centerLabel);

  actionDock.appendChild(buildBtn);
  actionDock.appendChild(collectBtn);
  actionDock.appendChild(centerBtn);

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
  refs.collectBadge = collectBadge;
  refs.centerIslandLabel = centerLabel;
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
  if (!(target instanceof Element)) return;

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

  if (refs.centerIslandLabel) {
    const islandDef = getIslandDef(activeIslandId);
    refs.centerIslandLabel.textContent = islandDef?.name || 'Isla Alba';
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

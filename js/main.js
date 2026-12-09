import * as THREE from 'three';

import { ECONOMY_CONSTANTS } from './data/progression.js';
import { getIslandDef } from './data/islands.js';

import { eventBus } from './core/EventBus.js';
import { stateStore } from './core/StateStore.js';
import { TimeManager } from './core/TimeManager.js';
import { SaveManager } from './core/SaveManager.js';
import { EconomyEngine } from './core/EconomyEngine.js';
import { IslandEngine } from './core/IslandEngine.js';
import { DragonEngine } from './core/DragonEngine.js';
import { BreedingEngine } from './core/BreedingEngine.js';

import { SceneManager } from './render/SceneManager.js';
import { IslandRenderer } from './render/IslandRenderer.js';
import { BuildingRenderer } from './render/BuildingRenderer.js';
import { DragonRenderer } from './render/DragonRenderer.js';
import { CameraController } from './render/CameraController.js';

import { UIManager } from './ui/UIManager.js';
import { HUDController } from './ui/HUDController.js';
import { FloatingIndicators } from './ui/FloatingIndicators.js';
import { BuildModal } from './ui/BuildModal.js';
import { BuildingInspectorModal } from './ui/BuildingInspectorModal.js';
import { OfflineSummaryModal } from './ui/OfflineSummaryModal.js';
import { BreedingModal } from './ui/BreedingModal.js';
import { HatcheryModal } from './ui/HatcheryModal.js';
import { DragonInspectorModal } from './ui/DragonInspectorModal.js';
import { DragonBookModal } from './ui/DragonBookModal.js';

// Vectores y pool pre-asignados a nivel de módulo (CERO alocaciones en el loop 60 FPS)
const _anchorWorld = new THREE.Vector3();
const _projectedNdc = new THREE.Vector3();
const _projections = [];
const _projectionPool = [];

let _activeIslandId = 'isla_alba';
let _viewportWidth = 360;
let _viewportHeight = 640;
let _perfAccumMs = 0;
let _tickIntervalId = null;
let _isUpdatingPlacement = false;
let _pendingGoldToastAmount = 0;
let _goldToastMicrotaskQueued = false;
let _lastToastBeforeGold = null;
let _lastMutateReason = '';

const _placementState = {
  active: false,
  mode: 'place',
  buildingUid: null,
  type: null,
  defId: null,
  w: 3,
  h: 3,
  name: '',
  costGold: 0,
  islandId: 'isla_alba',
  gx: 0,
  gz: 0,
  isValid: false,
  reason: '',
};

function updateViewportSize(canvas) {
  if (!canvas) return;
  const w = canvas.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 0) || 360;
  const h = canvas.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 0) || 640;
  _viewportWidth = Math.max(1, w);
  _viewportHeight = Math.max(1, h);
}

function pushProjection(uid, x, y, visible) {
  const idx = _projections.length;
  let item = _projectionPool[idx];
  if (!item) {
    item = { uid: '', x: 0, y: 0, visible: false };
    _projectionPool[idx] = item;
  }
  item.uid = uid;
  item.x = x;
  item.y = y;
  item.visible = visible;
  _projections.push(item);
}

function updateFloatingProjections(camera, state) {
  _projections.length = 0;
  if (!camera || !state) return;

  const perf = SceneManager.getPerformanceStats();
  if (perf && perf.mode === 'combat') {
    FloatingIndicators.updatePositions(_projections, state);
    return;
  }

  camera.updateMatrixWorld();

  const w = _viewportWidth;
  const h = _viewportHeight;
  const buildings = state.buildings;
  if (buildings) {
    for (const uid in buildings) {
      const b = buildings[uid];
      if (!b) continue;
      if (state.islands && state.islands[b.islandId] && !state.islands[b.islandId].unlocked) {
        continue;
      }
      const pos = BuildingRenderer.getBuildingAnchorWorldPos(uid, _anchorWorld);
      if (!pos) continue;

      _projectedNdc.copy(pos).project(camera);
      const inFront = _projectedNdc.z >= -1 && _projectedNdc.z <= 1;
      const sx = (_projectedNdc.x * 0.5 + 0.5) * w;
      const sy = (-_projectedNdc.y * 0.5 + 0.5) * h;
      const visible = inFront && sx >= -80 && sx <= w + 80 && sy >= -80 && sy <= h + 80;
      pushProjection(uid, sx, sy, visible);
    }
  }

  const islands = state.islands;
  if (islands) {
    for (const islandId in islands) {
      const islandState = islands[islandId];
      if (!islandState || !islandState.unlocked) continue;
      const obstacles = islandState.obstacles;
      if (!Array.isArray(obstacles)) continue;
      for (let i = 0; i < obstacles.length; i++) {
        const obs = obstacles[i];
        if (!obs || !obs.clearTimer) continue;
        const pos = IslandRenderer.getObstacleAnchorWorldPos(obs.uid, _anchorWorld);
        if (!pos) continue;

        _projectedNdc.copy(pos).project(camera);
        const inFront = _projectedNdc.z >= -1 && _projectedNdc.z <= 1;
        const sx = (_projectedNdc.x * 0.5 + 0.5) * w;
        const sy = (-_projectedNdc.y * 0.5 + 0.5) * h;
        const visible = inFront && sx >= -80 && sx <= w + 80 && sy >= -80 && sy <= h + 80;
        pushProjection(obs.uid, sx, sy, visible);
      }
    }
  }

  FloatingIndicators.updatePositions(_projections, state);
}

function formatGoldToast(amount) {
  return `+${Math.floor(amount).toLocaleString('es-ES')} Oro recolectado`;
}

function handleOfflineSummary(summary) {
  if (!summary) return;
  const minModalMs = ECONOMY_CONSTANTS?.OFFLINE_MODAL_MIN_MS ?? 60000;

  if (summary.offlineMs >= minModalMs) {
    UIManager.openModal('offline', summary);
    return;
  }

  if (summary.goldGenerated >= 1) {
    UIManager.showToast(
      `Mientras no estabas tus hábitats generaron +${Math.floor(summary.goldGenerated).toLocaleString('es-ES')} Oro`,
      'info'
    );
  }
}

function validatePlacement(islandId, gx, gz) {
  const ignoreUid = _placementState.mode === 'move' ? _placementState.buildingUid : null;
  if (_placementState.mode === 'move' && islandId !== _placementState.islandId) {
    return { valid: false, reason: 'Misma isla requerida' };
  }

  const canPlace = IslandEngine.canPlaceBuilding(
    islandId,
    gx,
    gz,
    _placementState.w,
    _placementState.h,
    ignoreUid
  );
  if (!canPlace) {
    const islandDef = getIslandDef(islandId);
    const outOfBounds =
      !islandDef ||
      gx < 0 ||
      gz < 0 ||
      gx + _placementState.w > islandDef.gridW ||
      gz + _placementState.h > islandDef.gridH;
    return {
      valid: false,
      reason: outOfBounds ? 'Fuera de los límites' : 'Espacio ocupado',
    };
  }

  if (_placementState.mode === 'place' && _placementState.costGold > 0) {
    if (!EconomyEngine.canAfford({ gold: _placementState.costGold })) {
      return { valid: false, reason: 'Oro insuficiente' };
    }
  }

  return { valid: true, reason: '' };
}

function exitPlacementMode({ emitEvent = false } = {}) {
  const prevIslandId = _placementState.islandId || _activeIslandId;
  _placementState.active = false;
  _placementState.buildingUid = null;
  _placementState.reason = '';

  IslandRenderer.setGridOverlay(prevIslandId, false, null);
  CameraController.setPlacementMode(false, null);
  HUDController.setPlacementBar({ active: false });

  if (emitEvent && !_isUpdatingPlacement) {
    _isUpdatingPlacement = true;
    try {
      eventBus.emit('ui:placement_mode_changed', { active: false });
    } finally {
      _isUpdatingPlacement = false;
    }
  }
}

function confirmPlacement() {
  if (!_placementState.active) return;

  const check = validatePlacement(_placementState.islandId, _placementState.gx, _placementState.gz);
  _placementState.isValid = check.valid;
  _placementState.reason = check.reason;

  if (!check.valid) {
    IslandRenderer.setGridOverlay(_placementState.islandId, true, {
      gx: _placementState.gx,
      gz: _placementState.gz,
      w: _placementState.w,
      h: _placementState.h,
      valid: false,
    });
    HUDController.setPlacementBar(_placementState, {
      onConfirm: confirmPlacement,
      onCancel: cancelPlacement,
    });
    UIManager.showToast(check.reason || 'Posición inválida', 'warning');
    return;
  }

  if (_placementState.mode === 'move') {
    const moved = IslandEngine.moveBuilding(
      _placementState.buildingUid,
      _placementState.gx,
      _placementState.gz
    );
    if (moved) {
      const state = stateStore.getState();
      BuildingRenderer.syncBuildings(state);
      DragonRenderer.syncDragons(state);
      UIManager.showToast(
        `${_placementState.name} movido a (${_placementState.gx}, ${_placementState.gz})`,
        'success'
      );
      exitPlacementMode({ emitEvent: true });
    } else {
      UIManager.showToast('No se pudo mover el edificio a esa celda', 'error');
    }
    return;
  }

  const placed = IslandEngine.placeBuilding(
    _placementState.islandId,
    _placementState.type,
    _placementState.defId,
    _placementState.gx,
    _placementState.gz
  );

  if (placed) {
    const state = stateStore.getState();
    BuildingRenderer.syncBuildings(state);
    DragonRenderer.syncDragons(state);
    UIManager.showToast(`¡${_placementState.name} construido!`, 'success');
    exitPlacementMode({ emitEvent: true });
  } else {
    UIManager.showToast('No se pudo construir (verifica nivel, límite u oro)', 'error');
  }
}

function cancelPlacement() {
  exitPlacementMode({ emitEvent: true });
}

function handlePlacementModeChanged(payload) {
  if (_isUpdatingPlacement) return;

  if (!payload || !payload.active) {
    if (_placementState.active) {
      exitPlacementMode({ emitEvent: false });
    }
    return;
  }

  const state = stateStore.getState();
  const mode = payload.mode === 'move' ? 'move' : 'place';
  let islandId = payload.islandId || _activeIslandId || 'isla_alba';
  let w = Math.max(1, Number(payload.w) || 3);
  let h = Math.max(1, Number(payload.h) || 3);
  let gx = 0;
  let gz = 0;
  let valid = false;
  let reason = '';

  if (mode === 'move' && payload.buildingUid) {
    const building = state?.buildings?.[payload.buildingUid];
    if (!building) {
      UIManager.showToast('Edificio no encontrado para mover', 'error');
      return;
    }
    islandId = building.islandId || islandId;
    w = building.w || w;
    h = building.h || h;
    gx = building.gx;
    gz = building.gz;
  } else {
    const found = IslandEngine.findValidPlacement(islandId, w, h);
    if (found) {
      gx = found.gx;
      gz = found.gz;
    } else {
      reason = 'Sin espacio libre en esta isla';
    }
  }

  if (_placementState.active && _placementState.islandId && _placementState.islandId !== islandId) {
    IslandRenderer.setGridOverlay(_placementState.islandId, false, null);
  }

  _placementState.active = true;
  _placementState.mode = mode;
  _placementState.buildingUid = payload.buildingUid || null;
  _placementState.type = payload.type || 'habitat';
  _placementState.defId = payload.defId || 'tierra';
  _placementState.w = w;
  _placementState.h = h;
  _placementState.name = payload.name || 'Edificio';
  _placementState.costGold = Math.max(0, Number(payload.costGold) || 0);
  _placementState.islandId = islandId;
  _placementState.gx = gx;
  _placementState.gz = gz;

  const check = validatePlacement(islandId, gx, gz);
  valid = check.valid;
  if (!valid && !reason) {
    reason = check.reason;
  }
  _placementState.isValid = valid;
  _placementState.reason = reason;

  IslandRenderer.setGridOverlay(islandId, true, {
    gx,
    gz,
    w,
    h,
    valid,
  });
  CameraController.setPlacementMode(true, _placementState);
  HUDController.setPlacementBar(_placementState, {
    onConfirm: confirmPlacement,
    onCancel: cancelPlacement,
  });
}

function handleGridTapped(payload) {
  if (!_placementState.active || !payload) return;

  const tappedIslandId = payload.islandId || _placementState.islandId;
  const gx = Number(payload.gx);
  const gz = Number(payload.gz);
  if (!Number.isInteger(gx) || !Number.isInteger(gz)) return;

  if (
    _placementState.mode === 'place' &&
    tappedIslandId !== _placementState.islandId &&
    stateStore.getState()?.islands?.[tappedIslandId]?.unlocked
  ) {
    IslandRenderer.setGridOverlay(_placementState.islandId, false, null);
    _placementState.islandId = tappedIslandId;
  }

  _placementState.gx = gx;
  _placementState.gz = gz;

  const check = validatePlacement(tappedIslandId, gx, gz);
  _placementState.isValid = check.valid;
  _placementState.reason = check.reason;

  IslandRenderer.setGridOverlay(_placementState.islandId, true, {
    gx,
    gz,
    w: _placementState.w,
    h: _placementState.h,
    valid: check.valid,
  });
  HUDController.setPlacementBar(_placementState, {
    onConfirm: confirmPlacement,
    onCancel: cancelPlacement,
  });
}

function syncHudAndScene(
  state,
  { syncIslands = true, syncBuildings = true, syncDragons = true } = {}
) {
  if (!state) return;
  if (syncIslands) {
    IslandRenderer.syncIslands(state);
  }
  if (syncBuildings) {
    BuildingRenderer.syncBuildings(state);
  }
  if (syncDragons) {
    DragonRenderer.syncDragons(state);
  }
  HUDController.renderResources(state);
  HUDController.renderIslandSwitcher(state);
  HUDController.renderActionDock(state);
}

function bindDomainEvents(toastRoot) {
  eventBus.on('ui:placement_mode_changed', handlePlacementModeChanged);
  eventBus.on('render:grid_tapped', handleGridTapped);

  eventBus.on('render:building_tapped', (payload) => {
    if (!payload?.buildingUid) return;
    UIManager.openModal('inspector', { buildingUid: payload.buildingUid });
  });

  eventBus.on('render:obstacle_tapped', (payload) => {
    if (!payload?.obstacleUid) return;
    UIManager.openModal('inspector', {
      obstacleUid: payload.obstacleUid,
      islandId: payload.islandId || _activeIslandId,
    });
  });

  eventBus.on('time:offline_settled', (summary) => {
    const state = stateStore.getState();
    syncHudAndScene(state, { syncIslands: true, syncBuildings: true, syncDragons: true });
    handleOfflineSummary(summary);
  });

  eventBus.on('state:loaded', ({ state }) => {
    syncHudAndScene(state, { syncIslands: true, syncBuildings: true, syncDragons: true });
  });

  eventBus.on('state:mutated', ({ reason, state }) => {
    _lastMutateReason = reason || '';
    if (reason === 'time:tick') {
      BuildingRenderer.syncBuildings(state);
      return;
    }
    const skipIslands =
      reason === 'time:offline_settled' ||
      reason === 'dragon:feed' ||
      reason === 'economy:collect_gold' ||
      reason === 'economy:collect_all_gold';
    syncHudAndScene(state, {
      syncIslands: !skipIslands,
      syncBuildings: true,
      syncDragons: true,
    });
  });

  eventBus.on('building:placed', () => {
    const state = stateStore.getState();
    syncHudAndScene(state, { syncIslands: false, syncBuildings: true, syncDragons: true });
    if (UIManager.getActiveModal()?.id === 'build') {
      UIManager.refreshActiveModal();
    }
  });

  eventBus.on('building:upgraded', () => {
    const state = stateStore.getState();
    syncHudAndScene(state, { syncIslands: false, syncBuildings: true, syncDragons: true });
    const activeId = UIManager.getActiveModal()?.id;
    if (activeId === 'inspector' || activeId === 'breeding' || activeId === 'hatchery') {
      UIManager.refreshActiveModal();
    }
  });

  eventBus.on('building:moved', () => {
    const state = stateStore.getState();
    syncHudAndScene(state, { syncIslands: false, syncBuildings: true, syncDragons: true });
  });

  eventBus.on('obstacle:cleared', (payload) => {
    const state = stateStore.getState();
    syncHudAndScene(state, { syncIslands: true, syncBuildings: false, syncDragons: false });
    const active = UIManager.getActiveModal();
    if (active?.id === 'inspector') {
      if (active.props?.obstacleUid && active.props.obstacleUid === payload?.obstacleUid) {
        UIManager.closeModal();
      } else {
        UIManager.refreshActiveModal();
      }
    }
  });

  eventBus.on('island:unlocked', (payload) => {
    const state = stateStore.getState();
    if (payload?.islandId) {
      _activeIslandId = payload.islandId;
    }
    syncHudAndScene(state, { syncIslands: true, syncBuildings: true, syncDragons: true });
    if (payload?.islandId) {
      CameraController.focusIsland(payload.islandId);
    }
  });

  eventBus.on('economy:resources_changed', () => {
    const state = stateStore.getState();
    HUDController.renderResources(state);
    HUDController.renderActionDock(state);
    if (UIManager.getActiveModal()?.id === 'build') {
      UIManager.refreshActiveModal();
    }
  });

  eventBus.on('economy:gold_collected', (payload) => {
    const state = stateStore.getState();
    BuildingRenderer.syncBuildings(state);
    HUDController.renderResources(state);
    HUDController.renderActionDock(state);

    const amount = Math.floor(Number(payload?.amount) || 0);
    if (amount >= 1) {
      if (!_goldToastMicrotaskQueued) {
        _lastToastBeforeGold = toastRoot ? toastRoot.lastElementChild : null;
        _goldToastMicrotaskQueued = true;
        queueMicrotask(() => {
          const total = _pendingGoldToastAmount;
          const prevToast = _lastToastBeforeGold;
          _pendingGoldToastAmount = 0;
          _goldToastMicrotaskQueued = false;
          _lastToastBeforeGold = null;

          const currentLastToast = toastRoot ? toastRoot.lastElementChild : null;
          if (total >= 1 && currentLastToast === prevToast) {
            UIManager.showToast(formatGoldToast(total), 'success');
          }
        });
      }
      _pendingGoldToastAmount += amount;
    }
  });

  eventBus.on('dragon:fed', (payload) => {
    const state = stateStore.getState();
    syncHudAndScene(state, { syncIslands: false, syncBuildings: true, syncDragons: true });
    if (payload?.dragonUid) {
      DragonRenderer.playFeedEffect(payload.dragonUid);
    }
    // No destruir dragon_inspector con refreshActiveModal(): se actualiza in-place para preservar press-and-hold
    const activeId = UIManager.getActiveModal()?.id;
    if (activeId === 'dragon_book' || activeId === 'breeding') {
      UIManager.refreshActiveModal();
    }
  });

  eventBus.on('dragon:assigned', () => {
    const state = stateStore.getState();
    syncHudAndScene(state, { syncIslands: false, syncBuildings: true, syncDragons: true });
  });

  eventBus.on('breeding:started', () => {
    const state = stateStore.getState();
    syncHudAndScene(state, { syncIslands: false, syncBuildings: true, syncDragons: true });
  });

  eventBus.on('egg:moved_to_hatchery', () => {
    const state = stateStore.getState();
    syncHudAndScene(state, { syncIslands: false, syncBuildings: true, syncDragons: true });
  });

  eventBus.on('egg:hatched', () => {
    const state = stateStore.getState();
    syncHudAndScene(state, { syncIslands: false, syncBuildings: true, syncDragons: true });
  });

  eventBus.on('player:level_up', (payload) => {
    const state = stateStore.getState();
    syncHudAndScene(state, { syncIslands: false, syncBuildings: false, syncDragons: false });
    const level = payload?.newLevel || state?.player?.level || 2;
    const gems = Math.floor(Number(payload?.gemsReward) || 0);
    const gemLabel = gems > 0 ? ` (+${gems} 💎)` : '';
    UIManager.showToast(`¡Subiste al Nivel ${level}!${gemLabel}`, 'success', 3600);

    const activeId = UIManager.getActiveModal()?.id;
    if (activeId === 'build' || activeId === 'inspector') {
      UIManager.refreshActiveModal();
    }
  });

  eventBus.on('time:timer_completed', (payload) => {
    const state = stateStore.getState();
    syncHudAndScene(state, { syncIslands: true, syncBuildings: true, syncDragons: true });

    const isExplicitSkip =
      _lastMutateReason === 'breeding:skip' || _lastMutateReason === 'hatchery:skip_egg';
    _lastMutateReason = '';

    if (!isExplicitSkip) {
      if (payload?.kind === 'breeding') {
        UIManager.showToast('🥚 ¡Crianza terminada! Tu huevo está listo para recoger.', 'success', 3400);
      } else if (payload?.kind === 'egg') {
        UIManager.showToast('🐣 ¡Huevo listo para eclosionar en la Incubadora!', 'success', 3400);
      }

      const activeId = UIManager.getActiveModal()?.id;
      if (activeId === 'inspector') {
        UIManager.refreshActiveModal();
      } else if (
        activeId === 'breeding' &&
        (payload?.kind === 'breeding' || payload?.kind === 'upgrade')
      ) {
        UIManager.refreshActiveModal();
      } else if (
        activeId === 'hatchery' &&
        (payload?.kind === 'egg' || payload?.kind === 'breeding' || payload?.kind === 'upgrade')
      ) {
        UIManager.refreshActiveModal();
      }
    }
  });
}

function bootstrap() {
  const canvas = document.getElementById('game-canvas');
  const floatingLayer = document.getElementById('floating-indicators-layer');
  const hudRoot = document.getElementById('hud-root');
  const modalRoot = document.getElementById('modal-root');
  const toastRoot = document.getElementById('toast-root');
  const splashEl = document.getElementById('splash-screen');
  const bootStatusEl = document.getElementById('boot-status');

  if (!canvas) {
    if (bootStatusEl) {
      bootStatusEl.textContent = 'Error de montaje: falta #game-canvas.';
      bootStatusEl.style.color = '#ef4444';
    }
    return;
  }

  // a) Cargar guardado (inicializa StateStore) y registrar hooks de persistencia
  SaveManager.load();
  SaveManager.bindLifecycleHooks();

  // b) Inicializar escena WebGL1 y renderizadores procedurales
  let sceneCtx;
  try {
    sceneCtx = SceneManager.init(canvas);
  } catch (err) {
    console.error('[main] Error inicializando WebGL1:', err);
    if (bootStatusEl) {
      bootStatusEl.textContent = 'Error: WebGL1 no disponible en este dispositivo/navegador.';
      bootStatusEl.style.color = '#ff9800';
    }
    return;
  }

  const { scene, camera } = sceneCtx;
  IslandRenderer.init(scene);
  BuildingRenderer.init(scene, IslandRenderer);
  DragonRenderer.init(scene, IslandRenderer, BuildingRenderer);
  CameraController.init(camera, canvas, {
    islandRenderer: IslandRenderer,
    buildingRenderer: BuildingRenderer,
  });

  updateViewportSize(canvas);
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', () => updateViewportSize(canvas), { passive: true });
  }

  // c) Inicializar UIManager y registrar modales
  UIManager.init({ modalRoot, toastRoot });
  UIManager.registerModal('build', BuildModal.render);
  UIManager.registerModal('inspector', BuildingInspectorModal.render);
  UIManager.registerModal('offline', OfflineSummaryModal.render);
  UIManager.registerModal('breeding', BreedingModal.render);
  UIManager.registerModal('hatchery', HatcheryModal.render);
  UIManager.registerModal('dragon_inspector', DragonInspectorModal.render);
  UIManager.registerModal('dragon_book', DragonBookModal.render);

  // d) Inicializar HUDController y FloatingIndicators
  HUDController.init(hudRoot, {
    onSelectIsland(islandId) {
      if (_placementState.active && _placementState.mode === 'move') {
        cancelPlacement();
      }
      _activeIslandId = islandId;
      CameraController.focusIsland(islandId);
    },
    onUnlockIsland(islandId) {
      const def = getIslandDef(islandId);
      if (!def) return;
      const unlocked = IslandEngine.unlockIsland(islandId, false);
      if (unlocked) {
        UIManager.showToast(`¡${def.name} desbloqueada!`, 'success');
      } else {
        UIManager.showToast(
          `${def.name}: requiere Nv. ${def.unlockLevel} y ${def.costGold.toLocaleString('es-ES')} Oro`,
          'info'
        );
      }
    },
    onOpenBuild() {
      UIManager.openModal('build', { islandId: _activeIslandId });
    },
    onCollectAll() {
      const total = EconomyEngine.collectAllGold();
      if (total <= 0) {
        UIManager.showToast('No hay oro listo para recolectar', 'info');
      }
    },
    onOpenBreeding() {
      const centers = BreedingEngine.getBreedingCenters();
      UIManager.openModal('breeding', centers[0] ? { centerUid: centers[0].uid } : {});
    },
    onOpenHatchery() {
      UIManager.openModal('hatchery');
    },
    onOpenDragonBook() {
      UIManager.openModal('dragon_book');
    },
    onCenterIsland(islandId) {
      CameraController.focusIsland(islandId || _activeIslandId);
    },
    onConfirmPlacement: confirmPlacement,
    onCancelPlacement: cancelPlacement,
  });
  FloatingIndicators.init(floatingLayer);

  // e) Liquidar progreso offline de arranque antes de suscribir eventos en vivo
  const bootOfflineSummary = TimeManager.processOfflineProgress();
  handleOfflineSummary(bootOfflineSummary);

  // Suscripción reactiva del Bus de Eventos (incluye visibilitychange -> time:offline_settled)
  bindDomainEvents(toastRoot);

  // f) Sincronizar escena 3D, cámara, HUD, timers, loop 60 FPS y ocultar splash
  const initialState = stateStore.getState();
  syncHudAndScene(initialState, { syncIslands: true, syncBuildings: true, syncDragons: true });
  CameraController.focusIsland(_activeIslandId);
  HUDController.updatePerfBadge(SceneManager.getPerformanceStats());

  SceneManager.registerUpdatable((dt) => {
    IslandRenderer.update(dt);
    BuildingRenderer.update(dt);
    DragonRenderer.update(dt);
    CameraController.update(dt);
    updateFloatingProjections(camera, stateStore.getState());

    _perfAccumMs += dt * 1000;
    if (_perfAccumMs >= 500) {
      _perfAccumMs = 0;
      HUDController.updatePerfBadge(SceneManager.getPerformanceStats());
    }
  });

  if (_tickIntervalId !== null) {
    clearInterval(_tickIntervalId);
  }
  _tickIntervalId = setInterval(() => {
    if (typeof document !== 'undefined' && document.hidden) return;
    TimeManager.tick();
  }, 1000);

  SceneManager.startLoop();

  if (bootStatusEl) {
    bootStatusEl.textContent = 'Archipiélago Etéreo listo.';
  }
  if (splashEl) {
    splashEl.hidden = true;
  }

  // Referencia de verificación de motores activos
  if (typeof DragonEngine.getAllDragons !== 'function') {
    console.warn('[main] DragonEngine incompleto');
  }
}

bootstrap();

import * as THREE from 'three';
import { eventBus } from '../core/EventBus.js';

const PAN_LIMIT = 14;
const MIN_ZOOM_DIST = 14;
const MAX_ZOOM_DIST = 48;
const TAP_MAX_DIST_PX = 12;
const TAP_MAX_DURATION_MS = 400;

// Vectores pre-asignados a nivel de módulo (CERO alocaciones en update)
const _initialOffset = new THREE.Vector3(18, 22, 22);
const _viewDir = _initialOffset.clone().normalize();
const _baseZoomDist = _initialOffset.length();

const _targetPos = new THREE.Vector3(0, 0, 0);
const _desiredTarget = new THREE.Vector3(0, 0, 0);
const _clampCenter = new THREE.Vector3(0, 0, 0);
const _camPos = new THREE.Vector3();
const _forwardXZ = new THREE.Vector3(-_viewDir.x, 0, -_viewDir.z).normalize();
const _rightXZ = new THREE.Vector3(-_forwardXZ.z, 0, _forwardXZ.x).normalize();
const _velXZ = new THREE.Vector2(0, 0);

/** @type {Map<number, { id: number, x: number, y: number, startX: number, startY: number, startTime: number, movedDist: number }>} */
const _activePointers = new Map();

let _camera = null;
let _domElement = null;
let _islandRenderer = null;
let _buildingRenderer = null;

let _currentDist = _baseZoomDist;
let _targetDist = _baseZoomDist;
let _placementMode = false;
let _placementMeta = null;
let _hadMultiTouch = false;
let _lastPinchDist = 0;
let _lastMoveTime = 0;
let _initialized = false;

/** @type {Array<() => void>} */
const _unsubscribers = [];

function clamp(val, min, max) {
  return val < min ? min : (val > max ? max : val);
}

function clampDesiredTarget() {
  _desiredTarget.x = clamp(_desiredTarget.x, _clampCenter.x - PAN_LIMIT, _clampCenter.x + PAN_LIMIT);
  _desiredTarget.z = clamp(_desiredTarget.z, _clampCenter.z - PAN_LIMIT, _clampCenter.z + PAN_LIMIT);
}

function getPinchDistance() {
  if (_activePointers.size < 2) return 0;
  const iter = _activePointers.values();
  const p1 = iter.next().value;
  const p2 = iter.next().value;
  return Math.hypot(p1.x - p2.x, p1.y - p2.y);
}

function applyCameraImmediate() {
  if (!_camera) return;
  _camPos.copy(_targetPos).addScaledVector(_viewDir, _currentDist);
  _camera.position.copy(_camPos);
  _camera.lookAt(_targetPos);
}

function handleTap(clientX, clientY) {
  if (!_domElement || !_camera) return;
  const rect = _domElement.getBoundingClientRect();
  const w = Math.max(1, rect.width);
  const h = Math.max(1, rect.height);
  const ndcX = ((clientX - rect.left) / w) * 2 - 1;
  const ndcY = -((clientY - rect.top) / h) * 2 + 1;

  if (_placementMode) {
    if (_islandRenderer) {
      const cell = _islandRenderer.pickGridCell(ndcX, ndcY, _camera);
      if (cell) {
        eventBus.emit('render:grid_tapped', {
          islandId: cell.islandId,
          gx: cell.gx,
          gz: cell.gz,
        });
      }
    }
    return;
  }

  if (_buildingRenderer) {
    const bldHit = _buildingRenderer.pickBuilding(ndcX, ndcY, _camera);
    if (bldHit) {
      eventBus.emit('render:building_tapped', {
        buildingUid: bldHit.buildingUid,
        worldPos: bldHit.worldPos,
      });
      return;
    }
  }

  if (_islandRenderer) {
    const obsHit = _islandRenderer.pickObstacle(ndcX, ndcY, _camera);
    if (obsHit) {
      eventBus.emit('render:obstacle_tapped', {
        islandId: obsHit.islandId,
        obstacleUid: obsHit.obstacleUid,
      });
    }
  }
}

function onPointerDown(e) {
  if (e.pointerType === 'mouse' && e.button !== 0) return;

  try {
    if (_domElement && typeof _domElement.setPointerCapture === 'function') {
      _domElement.setPointerCapture(e.pointerId);
    }
  } catch {
    // Ignorar en entornos sin soporte de pointer capture
  }

  const now = performance.now();
  _activePointers.set(e.pointerId, {
    id: e.pointerId,
    x: e.clientX,
    y: e.clientY,
    startX: e.clientX,
    startY: e.clientY,
    startTime: now,
    movedDist: 0,
  });

  if (_activePointers.size === 1) {
    _hadMultiTouch = false;
    _velXZ.set(0, 0);
    _lastMoveTime = now;
  } else if (_activePointers.size === 2) {
    _hadMultiTouch = true;
    _velXZ.set(0, 0);
    _lastPinchDist = getPinchDistance();
  }
}

function onPointerMove(e) {
  const ptr = _activePointers.get(e.pointerId);
  if (!ptr) return;

  if (e.pointerType === 'mouse' && e.buttons === 0) {
    _activePointers.delete(e.pointerId);
    return;
  }

  const dx = e.clientX - ptr.x;
  const dy = e.clientY - ptr.y;
  ptr.movedDist += Math.hypot(dx, dy);
  ptr.x = e.clientX;
  ptr.y = e.clientY;

  if (_activePointers.size === 1 && !_hadMultiTouch) {
    const vh = Math.max(1, _domElement ? _domElement.clientHeight : window.innerHeight || 600);
    const worldPerPx = (2 * _currentDist * Math.tan((45 * Math.PI / 180) * 0.5)) / vh;
    const panX = -_rightXZ.x * dx * worldPerPx + _forwardXZ.x * dy * (worldPerPx * 1.45);
    const panZ = -_rightXZ.z * dx * worldPerPx + _forwardXZ.z * dy * (worldPerPx * 1.45);

    _desiredTarget.x += panX;
    _desiredTarget.z += panZ;
    clampDesiredTarget();

    const now = performance.now();
    const dtSec = Math.max(0.004, Math.min(0.05, (now - _lastMoveTime) * 0.001));
    _lastMoveTime = now;
    _velXZ.x = _velXZ.x * 0.45 + (panX / dtSec) * 0.55;
    _velXZ.y = _velXZ.y * 0.45 + (panZ / dtSec) * 0.55;
  } else if (_activePointers.size >= 2) {
    const currPinch = getPinchDistance();
    if (_lastPinchDist > 2 && currPinch > 2) {
      const ratio = _lastPinchDist / currPinch;
      _targetDist = clamp(_targetDist * ratio, MIN_ZOOM_DIST, MAX_ZOOM_DIST);
    }
    _lastPinchDist = currPinch;
  }
}

function onPointerUpOrCancel(e) {
  const ptr = _activePointers.get(e.pointerId);
  _activePointers.delete(e.pointerId);

  try {
    if (_domElement && typeof _domElement.releasePointerCapture === 'function') {
      _domElement.releasePointerCapture(e.pointerId);
    }
  } catch {
    // Ignorar
  }

  if (e.type === 'pointerup' && ptr && !_hadMultiTouch && _activePointers.size === 0) {
    const netDist = Math.hypot(e.clientX - ptr.startX, e.clientY - ptr.startY);
    const duration = performance.now() - ptr.startTime;
    if (ptr.movedDist < TAP_MAX_DIST_PX && netDist < TAP_MAX_DIST_PX && duration < TAP_MAX_DURATION_MS) {
      _velXZ.set(0, 0);
      handleTap(e.clientX, e.clientY);
    }
  }

  if (_activePointers.size === 0) {
    _hadMultiTouch = false;
    _lastPinchDist = 0;
  }
}

function onWheel(e) {
  e.preventDefault();
  _targetDist = clamp(_targetDist + e.deltaY * 0.025, MIN_ZOOM_DIST, MAX_ZOOM_DIST);
}

function bindEvents() {
  if (!_domElement) return;
  _domElement.addEventListener('pointerdown', onPointerDown);
  _domElement.addEventListener('pointermove', onPointerMove);
  _domElement.addEventListener('pointerup', onPointerUpOrCancel);
  _domElement.addEventListener('pointercancel', onPointerUpOrCancel);
  _domElement.addEventListener('wheel', onWheel, { passive: false });

  _unsubscribers.push(
    eventBus.on('ui:placement_mode_changed', (payload) => {
      CameraController.setPlacementMode(Boolean(payload?.active), payload || null);
    }),
    eventBus.on('island:unlocked', (payload) => {
      if (payload?.islandId) {
        CameraController.focusIsland(payload.islandId);
      }
    })
  );
}

function unbindEvents() {
  if (_domElement) {
    _domElement.removeEventListener('pointerdown', onPointerDown);
    _domElement.removeEventListener('pointermove', onPointerMove);
    _domElement.removeEventListener('pointerup', onPointerUpOrCancel);
    _domElement.removeEventListener('pointercancel', onPointerUpOrCancel);
    _domElement.removeEventListener('wheel', onWheel);
  }
  while (_unsubscribers.length > 0) {
    const unsub = _unsubscribers.pop();
    if (typeof unsub === 'function') unsub();
  }
  _activePointers.clear();
}

export const CameraController = {
  /**
   * Inicializa el controlador táctil/mouse de cámara.
   * @param {THREE.PerspectiveCamera} camera
   * @param {HTMLElement} domElement
   * @param {{ islandRenderer?: object, buildingRenderer?: object }} [deps]
   */
  init(camera, domElement, deps = {}) {
    if (_initialized) {
      this.destroy();
    }

    _camera = camera;
    _domElement = domElement;
    _islandRenderer = deps.islandRenderer || null;
    _buildingRenderer = deps.buildingRenderer || null;

    _targetPos.set(0, 0, 0);
    _desiredTarget.set(0, 0, 0);
    _clampCenter.set(0, 0, 0);
    _velXZ.set(0, 0);
    _currentDist = _baseZoomDist;
    _targetDist = _baseZoomDist;
    _placementMode = false;
    _placementMeta = null;
    _hadMultiTouch = false;
    _lastPinchDist = 0;

    if (_domElement) {
      _domElement.style.touchAction = 'none';
    }

    applyCameraImmediate();
    bindEvents();
    _initialized = true;
  },

  /**
   * Enfoca suavemente el centro de una isla por su ID.
   * @param {string} islandId
   */
  focusIsland(islandId) {
    if (_islandRenderer && typeof _islandRenderer.getIslandWorldOffset === 'function') {
      _islandRenderer.getIslandWorldOffset(islandId, _clampCenter);
    } else {
      _clampCenter.set(0, 0, 0);
    }
    _desiredTarget.copy(_clampCenter);
    _velXZ.set(0, 0);
  },

  /**
   * Enfoca suavemente un punto XZ dentro de los límites de la isla activa.
   * @param {number} x
   * @param {number} z
   */
  focusPoint(x, z) {
    _desiredTarget.x = x;
    _desiredTarget.z = z;
    clampDesiredTarget();
    _velXZ.set(0, 0);
  },

  /**
   * Activa/desactiva el modo colocación para redirigir taps limpios a pickGridCell.
   * @param {boolean} active
   * @param {object | null} [meta]
   */
  setPlacementMode(active, meta = null) {
    _placementMode = Boolean(active);
    _placementMeta = meta;
  },

  /**
   * Actualiza inercia, interpolación de paneo/zoom y orientación de cámara (cero alocaciones).
   * @param {number} dt
   */
  update(dt) {
    if (!_camera) return;

    if (_activePointers.size === 0 && (Math.abs(_velXZ.x) > 0.01 || Math.abs(_velXZ.y) > 0.01)) {
      _desiredTarget.x += _velXZ.x * dt;
      _desiredTarget.z += _velXZ.y * dt;
      clampDesiredTarget();
      const damp = Math.exp(-7.5 * dt);
      _velXZ.multiplyScalar(damp);
    }

    const followAlpha = 1 - Math.exp(-14 * dt);
    _targetPos.lerp(_desiredTarget, followAlpha);

    const zoomAlpha = 1 - Math.exp(-12 * dt);
    _currentDist += (_targetDist - _currentDist) * zoomAlpha;

    applyCameraImmediate();
  },

  destroy() {
    unbindEvents();
    _camera = null;
    _domElement = null;
    _islandRenderer = null;
    _buildingRenderer = null;
    _placementMode = false;
    _placementMeta = null;
    _initialized = false;
  },
};

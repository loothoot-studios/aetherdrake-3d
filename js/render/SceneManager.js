import * as THREE from 'three';
import { eventBus } from '../core/EventBus.js';
import { assetPool } from './AssetPool.js';

// Colores pre-asignados a nivel de módulo (cero asignaciones en caliente)
const _colorZenith = new THREE.Color(0x132b54);
const _colorUpper = new THREE.Color(0x2d68a8);
const _colorHorizon = new THREE.Color(0xa6ddf2);
const _colorBelow = new THREE.Color(0x1b3358);
const _colorAbyss = new THREE.Color(0x0c1629);
const _tmpColor = new THREE.Color();

const _islandBgColor = new THREE.Color(0x182b49);
const _islandFogColor = new THREE.Color(0x88c9e8);
const _combatBgColor = new THREE.Color(0x161b33);
const _combatFogColor = new THREE.Color(0x4b5d8a);

const _perfStats = {
  fps: 60,
  drawCalls: 0,
  triangles: 0,
  geometries: 0,
  programs: 0,
  frameTimeMs: 16.6,
  mode: 'island',
};

let _canvas = null;
let _renderer = null;
let _scene = null;
let _camera = null;
let _skyDome = null;
let _hemiLight = null;
let _dirLight = null;

let _initialized = false;
let _mode = 'island';
let _shouldRun = false;
let _rafId = 0;
let _contextLost = false;
let _lastTimeMs = 0;
let _elapsedSec = 0;
let _fpsFrames = 0;
let _fpsAccumMs = 0;

/** @type {Array<(dt: number, elapsedSec: number) => void>} */
const _updatables = [];
/** @type {Array<() => void>} */
const _unsubscribers = [];

function createSkyDomeGeometry() {
  return assetPool.getGeometry('scene:sky_dome_geom', () => {
    const geom = new THREE.SphereGeometry(175, 22, 14);
    const pos = geom.attributes.position;
    const count = pos.count;
    const colors = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      const y = pos.getY(i);
      const ny = y / 175; // -1..+1

      if (ny >= 0.45) {
        const t = (ny - 0.45) / 0.55;
        _tmpColor.copy(_colorUpper).lerp(_colorZenith, t);
      } else if (ny >= 0.04) {
        const t = (ny - 0.04) / 0.41;
        _tmpColor.copy(_colorHorizon).lerp(_colorUpper, t);
      } else if (ny >= -0.22) {
        const t = (0.04 - ny) / 0.26;
        _tmpColor.copy(_colorHorizon).lerp(_colorBelow, t);
      } else {
        const t = Math.min(1, (-0.22 - ny) / 0.78);
        _tmpColor.copy(_colorBelow).lerp(_colorAbyss, t);
      }

      const idx = i * 3;
      colors[idx] = _tmpColor.r;
      colors[idx + 1] = _tmpColor.g;
      colors[idx + 2] = _tmpColor.b;
    }

    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geom;
  });
}

function getViewportSize() {
  if (!_canvas) return { width: 1, height: 1 };
  const parent = _canvas.parentElement;
  const w = _canvas.clientWidth || (parent ? parent.clientWidth : 0) || window.innerWidth || 1;
  const h = _canvas.clientHeight || (parent ? parent.clientHeight : 0) || window.innerHeight || 1;
  return {
    width: Math.max(1, w),
    height: Math.max(1, h),
  };
}

function onVisibilityChange() {
  if (!_initialized) return;
  if (document.hidden) {
    if (_rafId) {
      cancelAnimationFrame(_rafId);
      _rafId = 0;
    }
  } else if (_shouldRun && !_contextLost && !_rafId) {
    _lastTimeMs = performance.now();
    _rafId = requestAnimationFrame(tickFrame);
  }
}

function onWindowResize() {
  SceneManager.resize();
}

function onContextLost(event) {
  event.preventDefault();
  _contextLost = true;
  if (_rafId) {
    cancelAnimationFrame(_rafId);
    _rafId = 0;
  }
}

function onContextRestored() {
  _contextLost = false;
  SceneManager.resize();
  if (_shouldRun && !document.hidden && !_rafId) {
    _lastTimeMs = performance.now();
    _rafId = requestAnimationFrame(tickFrame);
  }
}

function tickFrame(nowMs) {
  _rafId = 0;
  if (!_shouldRun || _contextLost || !_renderer || !_scene || !_camera) {
    return;
  }
  if (typeof document !== 'undefined' && document.hidden) {
    return;
  }

  const rawDtMs = nowMs - _lastTimeMs;
  _lastTimeMs = nowMs;

  // Limitar delta para evitar saltos tras cambios de pestaña
  const dt = Math.min(0.05, Math.max(0.0001, rawDtMs * 0.001));
  _elapsedSec += dt;

  // Ejecutar sistemas registrados (sin asignaciones)
  const count = _updatables.length;
  for (let i = 0; i < count; i++) {
    _updatables[i](dt, _elapsedSec);
  }

  // Mantener domo centrado alrededor de la cámara en XZ
  if (_skyDome) {
    _skyDome.position.set(_camera.position.x, 0, _camera.position.z);
  }

  _renderer.render(_scene, _camera);

  // Actualizar métricas de rendimiento sin alocar memoria
  _fpsFrames += 1;
  _fpsAccumMs += rawDtMs > 0 ? rawDtMs : 16.6;
  if (_fpsAccumMs >= 500) {
    _perfStats.fps = Math.round((_fpsFrames * 1000) / _fpsAccumMs);
    _perfStats.frameTimeMs = Number((_fpsAccumMs / _fpsFrames).toFixed(1));
    _fpsFrames = 0;
    _fpsAccumMs = 0;
  }

  const renderInfo = _renderer.info.render;
  const memInfo = _renderer.info.memory;
  _perfStats.drawCalls = renderInfo.calls;
  _perfStats.triangles = renderInfo.triangles;
  _perfStats.geometries = memInfo.geometries;
  _perfStats.programs = _renderer.info.programs ? _renderer.info.programs.length : 0;
  _perfStats.mode = _mode;

  if (_shouldRun && !_contextLost) {
    _rafId = requestAnimationFrame(tickFrame);
  }
}

function bindListeners() {
  window.addEventListener('resize', onWindowResize, { passive: true });
  document.addEventListener('visibilitychange', onVisibilityChange);
  if (_canvas) {
    _canvas.addEventListener('webglcontextlost', onContextLost, false);
    _canvas.addEventListener('webglcontextrestored', onContextRestored, false);
  }

  _unsubscribers.push(
    eventBus.on('combat:started', () => SceneManager.setMode('combat')),
    eventBus.on('combat:ended', () => SceneManager.setMode('island'))
  );
}

function unbindListeners() {
  window.removeEventListener('resize', onWindowResize);
  document.removeEventListener('visibilitychange', onVisibilityChange);
  if (_canvas) {
    _canvas.removeEventListener('webglcontextlost', onContextLost);
    _canvas.removeEventListener('webglcontextrestored', onContextRestored);
  }
  while (_unsubscribers.length > 0) {
    const unsub = _unsubscribers.pop();
    if (typeof unsub === 'function') unsub();
  }
}

export const SceneManager = {
  /**
   * Inicializa WebGL1Renderer, escena, cámara, luces y cielo degradado.
   * @param {HTMLCanvasElement} canvas
   */
  init(canvas) {
    if (!canvas) {
      throw new Error('[SceneManager] Se requiere un elemento <canvas> para inicializar.');
    }

    if (_initialized) {
      this.stopLoop();
      unbindListeners();
    }

    _canvas = canvas;
    const dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1;

    _renderer = new THREE.WebGL1Renderer({
      canvas,
      antialias: dpr <= 1.25,
      alpha: false,
      powerPreference: 'high-performance',
    });
    _renderer.setPixelRatio(Math.min(dpr, 1.5));
    _renderer.shadowMap.enabled = false;

    _scene = new THREE.Scene();
    _scene.background = _islandBgColor;
    _scene.fog = new THREE.Fog(0x88c9e8, 85, 215);

    const { width, height } = getViewportSize();
    _camera = new THREE.PerspectiveCamera(45, width / height, 0.5, 280);
    _camera.position.set(18, 22, 22);
    _camera.lookAt(0, 0, 0);

    // Máximo permitido: 1 HemisphereLight + 1 DirectionalLight sin sombras dinámicas
    _hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x5c4a3d, 0.94);
    _hemiLight.position.set(0, 40, 0);
    _scene.add(_hemiLight);

    _dirLight = new THREE.DirectionalLight(0xfff4d6, 0.95);
    _dirLight.position.set(24, 38, 18);
    _scene.add(_dirLight);

    // Domo de cielo degradado estilizado
    const skyGeom = createSkyDomeGeometry();
    const skyMat = assetPool.getMaterial('scene:sky_dome_mat', () => {
      return new THREE.MeshBasicMaterial({
        vertexColors: true,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      });
    });
    _skyDome = new THREE.Mesh(skyGeom, skyMat);
    _skyDome.name = 'SkyDome';
    _skyDome.frustumCulled = false;
    _skyDome.renderOrder = -10;
    _scene.add(_skyDome);

    _initialized = true;
    _contextLost = false;
    _mode = 'island';

    this.resize();
    bindListeners();

    return {
      scene: _scene,
      camera: _camera,
      renderer: _renderer,
    };
  },

  getScene() {
    return _scene;
  },

  getCamera() {
    return _camera;
  },

  getRenderer() {
    return _renderer;
  },

  /**
   * Registra una función o instancia con update(dt, elapsedSec) en el loop.
   * @param {((dt: number, elapsedSec: number) => void) | { update: (dt: number, elapsedSec: number) => void }} fnOrObj
   * @returns {() => void}
   */
  registerUpdatable(fnOrObj) {
    const fn = typeof fnOrObj === 'function'
      ? fnOrObj
      : (fnOrObj && typeof fnOrObj.update === 'function'
          ? (dt, elapsed) => fnOrObj.update(dt, elapsed)
          : null);

    if (!fn) {
      return () => {};
    }

    if (!_updatables.includes(fn)) {
      _updatables.push(fn);
    }

    return () => {
      const idx = _updatables.indexOf(fn);
      if (idx !== -1) {
        _updatables.splice(idx, 1);
      }
    };
  },

  /**
   * Cambia entre modo isla y combate.
   * @param {'island' | 'combat'} mode
   */
  setMode(mode) {
    _mode = mode === 'combat' ? 'combat' : 'island';
    _perfStats.mode = _mode;

    if (_scene) {
      _scene.background = _mode === 'combat' ? _combatBgColor : _islandBgColor;
      if (_scene.fog) {
        _scene.fog.color.copy(_mode === 'combat' ? _combatFogColor : _islandFogColor);
      }
    }
  },

  startLoop() {
    if (!_initialized) return;
    _shouldRun = true;
    if (_contextLost) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (_rafId) return;

    _lastTimeMs = performance.now();
    _fpsFrames = 0;
    _fpsAccumMs = 0;
    _rafId = requestAnimationFrame(tickFrame);
  },

  stopLoop() {
    _shouldRun = false;
    if (_rafId) {
      cancelAnimationFrame(_rafId);
      _rafId = 0;
    }
  },

  resize() {
    if (!_renderer || !_camera || !_canvas) return;
    const { width, height } = getViewportSize();
    const dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1;

    _camera.aspect = width / height;
    _camera.updateProjectionMatrix();

    _renderer.setPixelRatio(Math.min(dpr, 1.5));
    _renderer.setSize(width, height, false);
  },

  /**
   * Retorna estadísticas pre-asignadas sin crear objetos por frame.
   */
  getPerformanceStats() {
    return _perfStats;
  },

  destroy() {
    this.stopLoop();
    unbindListeners();
    _updatables.length = 0;
    if (_renderer) {
      _renderer.dispose();
    }
    _scene = null;
    _camera = null;
    _renderer = null;
    _skyDome = null;
    _canvas = null;
    _initialized = false;
  },
};

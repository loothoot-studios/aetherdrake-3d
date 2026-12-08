/**
 * Caché global compartida de geometrías y materiales Three.js r128.
 * Minimiza consumo de memoria GPU/CPU y evita duplicación de buffers en WebGL1.
 */

class AssetPoolImpl {
  constructor() {
    /** @type {Map<string, import('three').BufferGeometry>} */
    this._geometries = new Map();
    /** @type {Map<string, import('three').Material>} */
    this._materials = new Map();
  }

  /**
   * Obtiene una geometría cacheada por clave o la construye con factoryFn.
   * @param {string} key
   * @param {() => import('three').BufferGeometry} factoryFn
   * @returns {import('three').BufferGeometry}
   */
  getGeometry(key, factoryFn) {
    if (this._geometries.has(key)) {
      return this._geometries.get(key);
    }
    if (typeof factoryFn !== 'function') {
      throw new Error(`[AssetPool] factoryFn requerida para geometría "${key}"`);
    }
    const geometry = factoryFn();
    if (geometry) {
      this._geometries.set(key, geometry);
    }
    return geometry;
  }

  /**
   * Obtiene un material cacheado por clave o lo construye con factoryFn.
   * @param {string} key
   * @param {() => import('three').Material} factoryFn
   * @returns {import('three').Material}
   */
  getMaterial(key, factoryFn) {
    if (this._materials.has(key)) {
      return this._materials.get(key);
    }
    if (typeof factoryFn !== 'function') {
      throw new Error(`[AssetPool] factoryFn requerida para material "${key}"`);
    }
    const material = factoryFn();
    if (material) {
      this._materials.set(key, material);
    }
    return material;
  }

  /**
   * Libera todas las geometrías y materiales cacheados.
   */
  disposeAll() {
    for (const geometry of this._geometries.values()) {
      if (geometry && typeof geometry.dispose === 'function') {
        geometry.dispose();
      }
    }
    this._geometries.clear();

    for (const material of this._materials.values()) {
      if (material && typeof material.dispose === 'function') {
        material.dispose();
      }
    }
    this._materials.clear();
  }
}

export const assetPool = new AssetPoolImpl();

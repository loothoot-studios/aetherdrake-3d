/**
 * Bus de eventos síncrono desacoplado entre capas (CONTRATO_MODULOS.md §3.2, §4).
 * Cero dependencias externas, cero DOM, cero Three.js.
 */

export class EventBus {
  constructor() {
    /** @type {Map<string, Set<Function>>} */
    this._listeners = new Map();
  }

  /**
   * Suscribe un callback a un evento.
   * @param {string} event
   * @param {Function} fn
   * @returns {Function} Función de desuscripción.
   */
  on(event, fn) {
    if (typeof event !== 'string' || !event || typeof fn !== 'function') {
      return () => {};
    }
    let set = this._listeners.get(event);
    if (!set) {
      set = new Set();
      this._listeners.set(event, set);
    }
    set.add(fn);
    return () => this.off(event, fn);
  }

  /**
   * Desuscribe un callback específico de un evento.
   * @param {string} event
   * @param {Function} fn
   */
  off(event, fn) {
    const set = this._listeners.get(event);
    if (!set) return;

    if (set.delete(fn)) {
      if (set.size === 0) this._listeners.delete(event);
      return;
    }

    for (const listener of set) {
      if (listener._originalFn === fn) {
        set.delete(listener);
        break;
      }
    }
    if (set.size === 0) this._listeners.delete(event);
  }

  /**
   * Suscribe un callback que se ejecuta una sola vez y luego se desuscribe.
   * @param {string} event
   * @param {Function} fn
   * @returns {Function} Función de desuscripción.
   */
  once(event, fn) {
    if (typeof fn !== 'function') return () => {};
    const wrapper = (payload) => {
      this.off(event, wrapper);
      fn(payload);
    };
    wrapper._originalFn = fn;
    return this.on(event, wrapper);
  }

  /**
   * Emite un evento síncronamente con su payload.
   * @param {string} event
   * @param {*} payload
   */
  emit(event, payload) {
    const set = this._listeners.get(event);
    if (!set || set.size === 0) return;

    const snapshot = [...set];
    for (const listener of snapshot) {
      try {
        listener(payload);
      } catch (err) {
        console.error(`[EventBus] Error en listener de "${event}":`, err);
      }
    }
  }
}

export const eventBus = new EventBus();

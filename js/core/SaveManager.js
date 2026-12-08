/**
 * Persistencia automática en localStorage con respaldo, debounce y hooks de lifecycle
 * para Android / Brave (CONTRATO_MODULOS.md §1 Regla 4, §3.2).
 * Seguro en entornos Node (sin window/document/localStorage) y navegador.
 */

import { eventBus } from './EventBus.js';
import { stateStore } from './StateStore.js';
import { TimeManager } from './TimeManager.js';

const SAVE_KEY = 'aetherdrake_save_v1';
const BACKUP_KEY = 'aetherdrake_save_v1_backup';
const DEBOUNCE_MS = 300;
const AUTO_SAVE_INTERVAL_MS = 15000;

let _debounceTimer = null;
let _autoSaveInterval = null;
let _mutationUnsub = null;
let _hooksBound = false;
let _unbindLifecycleFn = null;

function getStorage() {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Acceso bloqueado por política del navegador
  }
  return null;
}

function tryParseSave(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && parsed.version === 1) {
      return parsed;
    }
  } catch {
    // JSON corrupto
  }
  return null;
}

function tryDecodeBase64Json(str) {
  try {
    if (typeof globalThis.atob === 'function') {
      const bin = globalThis.atob(str);
      const utf8 = decodeURIComponent(
        Array.from(bin)
          .map((ch) => `%${ch.charCodeAt(0).toString(16).padStart(2, '0')}`)
          .join('')
      );
      return tryParseSave(utf8);
    }
    if (typeof Buffer !== 'undefined') {
      return tryParseSave(Buffer.from(str, 'base64').toString('utf8'));
    }
  } catch {
    // No es base64 válido
  }
  return null;
}

function ensureMutationListener() {
  if (_mutationUnsub) return;
  _mutationUnsub = eventBus.on('state:mutated', (payload) => {
    if (payload?.reason !== 'time:tick') {
      SaveManager.scheduleSave();
    }
  });
}

export const SaveManager = {
  /**
   * Carga desde localStorage (primario o respaldo) e inicializa StateStore.
   * @returns {object}
   */
  load() {
    ensureMutationListener();
    const storage = getStorage();
    let savedData = null;

    if (storage) {
      try {
        savedData = tryParseSave(storage.getItem(SAVE_KEY));
        if (!savedData) {
          savedData = tryParseSave(storage.getItem(BACKUP_KEY));
        }
      } catch (err) {
        console.warn('[SaveManager] Error leyendo localStorage:', err);
      }
    }

    const state = stateStore.initState(savedData);
    if (!savedData && storage) {
      this.save(true);
    }
    return state;
  },

  /**
   * Serializa el estado actual en localStorage (clave principal y respaldo).
   * @param {boolean} [force=false]
   * @returns {boolean}
   */
  save(force = false) {
    if (_debounceTimer) {
      clearTimeout(_debounceTimer);
      _debounceTimer = null;
    }

    const state = stateStore.getState();
    if (!state) return false;

    if (state.meta) {
      state.meta.lastSavedAt = Date.now();
    }

    const storage = getStorage();
    if (!storage) return false;

    let serialized;
    try {
      serialized = JSON.stringify(state);
    } catch (err) {
      console.error('[SaveManager] Error serializando estado:', err);
      return false;
    }

    let ok = false;
    try {
      storage.setItem(SAVE_KEY, serialized);
      ok = true;
    } catch (err) {
      console.warn('[SaveManager] Error guardando clave principal:', err);
    }

    try {
      storage.setItem(BACKUP_KEY, serialized);
    } catch (err) {
      if (force) {
        console.warn('[SaveManager] Error guardando respaldo:', err);
      }
    }

    return ok;
  },

  /**
   * Programa un guardado con debounce de 300 ms para mutaciones no-tick.
   */
  scheduleSave() {
    if (_debounceTimer) {
      clearTimeout(_debounceTimer);
    }
    _debounceTimer = setTimeout(() => {
      _debounceTimer = null;
      SaveManager.save(false);
    }, DEBOUNCE_MS);
    if (typeof _debounceTimer?.unref === 'function') {
      _debounceTimer.unref();
    }
  },

  /**
   * Exporta el estado actual como cadena JSON serializada.
   * @returns {string}
   */
  exportSaveString() {
    const state = stateStore.getState();
    if (!state) return '';
    if (state.meta) {
      state.meta.lastSavedAt = Date.now();
    }
    try {
      return JSON.stringify(state);
    } catch {
      return '';
    }
  },

  /**
   * Importa una cadena JSON (o Base64 JSON) de respaldo, valida versión y guarda.
   * @param {string} str
   * @returns {boolean}
   */
  importSaveString(str) {
    if (typeof str !== 'string' || !str.trim()) return false;
    const trimmed = str.trim();
    const parsed = trimmed.startsWith('{') ? tryParseSave(trimmed) : tryDecodeBase64Json(trimmed);
    if (!parsed) return false;

    stateStore.initState(parsed);
    SaveManager.save(true);
    return true;
  },

  /**
   * Borra las claves de guardado, reinicia al estado inicial y guarda.
   * @returns {object}
   */
  resetSave() {
    if (_debounceTimer) {
      clearTimeout(_debounceTimer);
      _debounceTimer = null;
    }

    const storage = getStorage();
    if (storage) {
      try {
        storage.removeItem(SAVE_KEY);
        storage.removeItem(BACKUP_KEY);
      } catch (err) {
        console.warn('[SaveManager] Error limpiando localStorage:', err);
      }
    }

    const fresh = stateStore.initState(null);
    SaveManager.save(true);
    return fresh;
  },

  /**
   * Registra intervalo de 15s y listeners de lifecycle (visibilitychange, pagehide, beforeunload).
   * @returns {Function} Función para desvincular hooks.
   */
  bindLifecycleHooks() {
    ensureMutationListener();
    if (_hooksBound && _unbindLifecycleFn) {
      return _unbindLifecycleFn;
    }

    _hooksBound = true;

    _autoSaveInterval = setInterval(() => {
      SaveManager.save(false);
    }, AUTO_SAVE_INTERVAL_MS);
    if (typeof _autoSaveInterval?.unref === 'function') {
      _autoSaveInterval.unref();
    }

    const onVisibilityChange = () => {
      if (typeof document === 'undefined') return;
      if (document.hidden) {
        SaveManager.save(true);
      } else {
        TimeManager.processOfflineProgress();
      }
    };

    const onPageHideOrUnload = () => {
      SaveManager.save(true);
    };

    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('pagehide', onPageHideOrUnload);
      window.addEventListener('beforeunload', onPageHideOrUnload);
    }

    _unbindLifecycleFn = () => {
      if (_autoSaveInterval) {
        clearInterval(_autoSaveInterval);
        _autoSaveInterval = null;
      }
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('pagehide', onPageHideOrUnload);
        window.removeEventListener('beforeunload', onPageHideOrUnload);
      }
      _hooksBound = false;
    };

    return _unbindLifecycleFn;
  },
};

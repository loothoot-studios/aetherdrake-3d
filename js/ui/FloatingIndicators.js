import { stateStore } from '../core/StateStore.js';
import { TimeManager } from '../core/TimeManager.js';
import { EconomyEngine } from '../core/EconomyEngine.js';
import { getHabitatDef } from '../data/buildings.js';
import { UIManager } from './UIManager.js';

let layerNode = null;
const nodeMap = new Map();
const seenUids = new Set();

function formatCompact(num) {
  const n = Math.floor(Number(num) || 0);
  if (n < 1000) return String(n);
  if (n < 1_000_000) {
    const v = n / 1000;
    const text = n >= 100_000 ? String(Math.round(v)) : v.toFixed(1).replace(/\.0$/, '');
    return `${text}K`;
  }
  const v = n / 1_000_000;
  const text = n >= 100_000_000 ? String(Math.round(v)) : v.toFixed(1).replace(/\.0$/, '');
  return `${text}M`;
}

function formatShortTimer(ms) {
  const totalSec = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
  if (totalSec < 60) return `${totalSec}s`;
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${hours}h ${String(mins).padStart(2, '0')}m`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function findObstacleByUid(state, uid) {
  const islands = state?.islands;
  if (!islands) return null;
  for (const islandState of Object.values(islands)) {
    const list = islandState?.obstacles;
    if (!Array.isArray(list)) continue;
    for (let i = 0; i < list.length; i++) {
      if (list[i]?.uid === uid) return list[i];
    }
  }
  return null;
}

function computeIndicatorSpec(uid, state) {
  const building = state.buildings?.[uid];
  if (building) {
    if (building.upgradeTimer && !TimeManager.isFinished(building.upgradeTimer)) {
      const rem = TimeManager.getRemainingMs(building.upgradeTimer);
      return {
        mode: 'timer',
        actionKind: null,
        icon: '⬆',
        label: formatShortTimer(rem),
        interactive: false,
        ariaLabel: `Mejora en curso: ${formatShortTimer(rem)}`,
      };
    }

    if (building.type === 'habitat') {
      const stored = Math.floor(Number(building.storedGold) || 0);
      if (stored >= 1) {
        const habDef = getHabitatDef(building.elementId || building.defId);
        const lvlIdx = Math.max(0, (Number(building.level) || 1) - 1);
        const cap = habDef?.levels?.[lvlIdx]?.maxGoldCap ?? Infinity;
        const isFull = stored >= cap;
        return {
          mode: isFull ? 'gold-full' : 'gold',
          actionKind: 'gold',
          icon: '🪙',
          label: `+${formatCompact(stored)}`,
          interactive: true,
          ariaLabel: `Recolectar ${stored} oro`,
        };
      }
      return null;
    }

    if (building.type === 'farm' && building.crop) {
      if (TimeManager.isFinished(building.crop)) {
        return {
          mode: 'harvest',
          actionKind: 'harvest',
          icon: '🌾',
          label: '¡Cosechar!',
          interactive: true,
          ariaLabel: 'Cosechar granja lista',
        };
      }
      const rem = TimeManager.getRemainingMs(building.crop);
      return {
        mode: 'timer',
        actionKind: null,
        icon: '🌱',
        label: formatShortTimer(rem),
        interactive: false,
        ariaLabel: `Cultivo restante: ${formatShortTimer(rem)}`,
      };
    }

    if (building.type === 'breeding' && building.breedingJob) {
      if (TimeManager.isFinished(building.breedingJob)) {
        return {
          mode: 'harvest',
          actionKind: 'breeding-ready',
          icon: '🥚',
          label: '¡Listo!',
          interactive: true,
          ariaLabel: 'Crianza lista: abrir Centro de Crianza',
        };
      }
      const rem = TimeManager.getRemainingMs(building.breedingJob);
      return {
        mode: 'timer',
        actionKind: null,
        icon: '🥚',
        label: formatShortTimer(rem),
        interactive: false,
        ariaLabel: `Crianza restante: ${formatShortTimer(rem)}`,
      };
    }

    if (building.type === 'hatchery') {
      const eggs = Array.isArray(state.hatchery?.eggs) ? state.hatchery.eggs : [];
      if (eggs.length > 0) {
        let hasReady = false;
        let minRem = Infinity;
        for (let i = 0; i < eggs.length; i++) {
          const egg = eggs[i];
          if (!egg) continue;
          if (TimeManager.isFinished(egg)) {
            hasReady = true;
            break;
          }
          const rem = TimeManager.getRemainingMs(egg);
          if (rem < minRem) minRem = rem;
        }

        if (hasReady) {
          return {
            mode: 'harvest',
            actionKind: 'hatchery-ready',
            icon: '🐣',
            label: '¡Eclosionar!',
            interactive: true,
            ariaLabel: 'Huevo listo: abrir Torre de Incubación',
          };
        }

        if (Number.isFinite(minRem)) {
          return {
            mode: 'timer',
            actionKind: null,
            icon: '🐣',
            label: formatShortTimer(minRem),
            interactive: false,
            ariaLabel: `Incubación restante: ${formatShortTimer(minRem)}`,
          };
        }
      }
      return null;
    }

    return null;
  }

  const obstacle = findObstacleByUid(state, uid);
  if (obstacle?.clearTimer && !TimeManager.isFinished(obstacle.clearTimer)) {
    const rem = TimeManager.getRemainingMs(obstacle.clearTimer);
    return {
      mode: 'timer',
      actionKind: null,
      icon: '⛏',
      label: formatShortTimer(rem),
      interactive: false,
      ariaLabel: `Despejando obstáculo: ${formatShortTimer(rem)}`,
    };
  }

  return null;
}

function handleIndicatorClick(entry, event) {
  event.stopPropagation();
  if (!entry.actionKind) return;

  if (entry.actionKind === 'gold') {
    const res = EconomyEngine.collectHabitatGold(entry.uid);
    const amount = typeof res === 'number' ? res : (res?.amount ?? res?.collected ?? 0);
    if (amount > 0) {
      UIManager.showToast(`+${Math.floor(amount).toLocaleString('es-ES')} Oro`, 'success');
    }
    return;
  }

  if (entry.actionKind === 'harvest') {
    const res = EconomyEngine.harvestFarm(entry.uid);
    const ok = Boolean(res) && res?.ok !== false;
    if (ok) {
      const food = res?.food ?? res?.foodGained ?? 0;
      UIManager.showToast(
        food > 0 ? `+${Math.floor(food).toLocaleString('es-ES')} Comida cosechada` : '¡Cosecha recolectada!',
        'success'
      );
    }
    return;
  }

  if (entry.actionKind === 'breeding-ready') {
    UIManager.openModal('breeding', { centerUid: entry.uid });
    return;
  }

  if (entry.actionKind === 'hatchery-ready') {
    UIManager.openModal('hatchery');
  }
}

function getOrCreateEntry(uid) {
  let entry = nodeMap.get(uid);
  if (entry) return entry;

  const el = document.createElement('div');
  el.className = 'floating-indicator';
  el.setAttribute('data-uid', uid);
  el.hidden = true;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'indicator-btn';

  const iconEl = document.createElement('span');
  iconEl.className = 'indicator-icon';
  iconEl.setAttribute('aria-hidden', 'true');

  const labelEl = document.createElement('span');
  labelEl.className = 'indicator-label';

  btn.appendChild(iconEl);
  btn.appendChild(labelEl);
  el.appendChild(btn);

  entry = {
    uid,
    el,
    btn,
    iconEl,
    labelEl,
    actionKind: null,
    lastMode: '',
    lastLabel: '',
    lastIcon: '',
    lastInteractive: null,
    lastVisible: false,
    lastX: NaN,
    lastY: NaN,
  };

  btn.addEventListener('click', (event) => handleIndicatorClick(entry, event));

  nodeMap.set(uid, entry);
  layerNode.appendChild(el);
  return entry;
}

function init(layerEl) {
  if (typeof document === 'undefined') return;
  const target = layerEl || document.getElementById('floating-indicators-layer');
  if (layerNode && layerNode !== target) {
    for (const entry of nodeMap.values()) {
      entry.el.remove();
    }
    nodeMap.clear();
  }
  layerNode = target;
  if (layerNode) {
    layerNode.style.pointerEvents = 'none';
  }
}

function updatePositions(projections, state) {
  if (!layerNode) {
    init();
  }
  if (!layerNode || !Array.isArray(projections)) return;

  const currentState = state || stateStore.getState();
  if (!currentState) return;

  seenUids.clear();

  for (let i = 0; i < projections.length; i++) {
    const proj = projections[i];
    if (!proj || !proj.uid) continue;

    const { uid, x, y, visible } = proj;
    seenUids.add(uid);

    const spec = visible ? computeIndicatorSpec(uid, currentState) : null;
    if (!spec) {
      const existing = nodeMap.get(uid);
      if (existing && existing.lastVisible) {
        existing.el.hidden = true;
        existing.lastVisible = false;
      }
      continue;
    }

    const entry = getOrCreateEntry(uid);
    entry.actionKind = spec.actionKind;

    if (!entry.lastVisible) {
      entry.el.hidden = false;
      entry.lastVisible = true;
    }

    if (entry.lastMode !== spec.mode) {
      let cls = 'indicator-btn';
      if (spec.mode === 'gold-full') cls += ' indicator-btn--gold-full';
      else if (spec.mode === 'harvest') cls += ' indicator-btn--harvest';
      else if (spec.mode === 'timer') cls += ' indicator-btn--timer';
      entry.btn.className = cls;
      entry.lastMode = spec.mode;
    }

    if (entry.lastInteractive !== spec.interactive) {
      entry.btn.disabled = !spec.interactive;
      entry.btn.tabIndex = spec.interactive ? 0 : -1;
      entry.lastInteractive = spec.interactive;
    }

    if (entry.lastIcon !== spec.icon) {
      entry.iconEl.textContent = spec.icon;
      entry.lastIcon = spec.icon;
    }

    if (entry.lastLabel !== spec.label) {
      entry.labelEl.textContent = spec.label;
      entry.btn.setAttribute('aria-label', spec.ariaLabel);
      entry.lastLabel = spec.label;
    }

    const rx = Math.round(x);
    const ry = Math.round(y);
    if (entry.lastX !== rx || entry.lastY !== ry) {
      entry.el.style.transform = `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -100%)`;
      entry.lastX = rx;
      entry.lastY = ry;
    }
  }

  for (const [uid, entry] of nodeMap.entries()) {
    if (!seenUids.has(uid)) {
      const stillExists = Boolean(currentState.buildings?.[uid] || findObstacleByUid(currentState, uid));
      if (!stillExists) {
        entry.el.remove();
        nodeMap.delete(uid);
      } else if (entry.lastVisible) {
        entry.el.hidden = true;
        entry.lastVisible = false;
      }
    }
  }
}

export const FloatingIndicators = {
  init,
  updatePositions,
};

export default FloatingIndicators;

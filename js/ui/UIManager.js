import { eventBus } from '../core/EventBus.js';

const MAX_VISIBLE_TOASTS = 4;
const TOAST_DEFAULT_MS = 2800;
const TOAST_EXIT_MS = 200;

const registry = new Map();

let modalRootEl = null;
let toastRootEl = null;
let activeModal = null;
let initialized = false;
let unsubPlacement = null;
let pointerDownInsideCard = false;

function resolveRoots(options = {}) {
  if (typeof document === 'undefined') return;
  if (options.modalRoot) {
    modalRootEl = options.modalRoot;
  } else if (!modalRootEl) {
    modalRootEl = document.getElementById('modal-root');
  }

  if (options.toastRoot) {
    toastRootEl = options.toastRoot;
  } else if (!toastRootEl) {
    toastRootEl = document.getElementById('toast-root');
  }
}

function handleModalRootPointerDown(event) {
  if (!modalRootEl) return;
  pointerDownInsideCard = event.target !== modalRootEl;
}

function handleModalRootClick(event) {
  if (!modalRootEl) return;
  const target = event.target;
  const wasInside = pointerDownInsideCard;
  pointerDownInsideCard = false;

  if (target === modalRootEl) {
    if (!wasInside) {
      closeModal();
    }
    return;
  }
  if (typeof Element !== 'undefined' && target instanceof Element) {
    const closeTrigger = target.closest('[data-action="close-modal"], [data-modal-close]');
    if (closeTrigger && modalRootEl.contains(closeTrigger)) {
      closeModal();
    }
  }
}

function handleDocumentKeyDown(event) {
  if (event.key === 'Escape' && activeModal) {
    closeModal();
  }
}

function normalizeModalContent(rendered) {
  if (rendered == null) return null;

  if (typeof Node !== 'undefined' && rendered instanceof Node) {
    if (typeof Element !== 'undefined' && rendered instanceof Element && rendered.classList.contains('modal-card')) {
      return rendered;
    }
    const card = document.createElement('div');
    card.className = 'modal-card';
    card.setAttribute('role', 'document');
    card.appendChild(rendered);
    return card;
  }

  if (typeof rendered === 'string') {
    const temp = document.createElement('div');
    temp.innerHTML = rendered.trim();
    if (temp.firstElementChild && temp.firstElementChild.classList.contains('modal-card')) {
      return temp.firstElementChild;
    }
    const card = document.createElement('div');
    card.className = 'modal-card';
    card.setAttribute('role', 'document');
    while (temp.firstChild) {
      card.appendChild(temp.firstChild);
    }
    return card;
  }

  return null;
}

function invokeRenderer(renderer, props) {
  if (typeof renderer === 'function') {
    return renderer(props);
  }
  if (renderer && typeof renderer.render === 'function') {
    return renderer.render(props);
  }
  return null;
}

function mountModal(modalId, props, preserveScroll = false) {
  resolveRoots();
  if (!modalRootEl) return false;

  const renderer = registry.get(modalId);
  if (!renderer) {
    return false;
  }

  let prevScrollTop = 0;
  if (preserveScroll && typeof modalRootEl.querySelector === 'function') {
    const prevBody = modalRootEl.querySelector('.modal-body');
    if (prevBody) prevScrollTop = prevBody.scrollTop;
  }

  const rendered = invokeRenderer(renderer, props);
  const card = normalizeModalContent(rendered);
  if (!card) {
    closeModal();
    return false;
  }

  modalRootEl.replaceChildren(card);
  modalRootEl.hidden = false;
  activeModal = { id: modalId, props };

  const nextBody = typeof modalRootEl.querySelector === 'function'
    ? modalRootEl.querySelector('.modal-body')
    : null;

  if (preserveScroll) {
    if (nextBody && prevScrollTop > 0) {
      nextBody.scrollTop = prevScrollTop;
    }
  } else {
    if (nextBody) {
      nextBody.scrollTop = 0;
    }
    if (typeof modalRootEl.scrollTop === 'number') {
      modalRootEl.scrollTop = 0;
    }
    if (typeof card.setAttribute === 'function') {
      card.setAttribute('tabindex', '-1');
    }
    if (card.style) {
      card.style.outline = 'none';
    }
    if (typeof card.focus === 'function') {
      try {
        card.focus({ preventScroll: true });
      } catch {
        card.focus();
      }
    }
  }

  return true;
}

function init({ modalRoot, toastRoot } = {}) {
  resolveRoots({ modalRoot, toastRoot });

  if (!initialized && typeof document !== 'undefined') {
    if (modalRootEl) {
      modalRootEl.addEventListener('pointerdown', handleModalRootPointerDown);
      modalRootEl.addEventListener('click', handleModalRootClick);
    }
    document.addEventListener('keydown', handleDocumentKeyDown);
    unsubPlacement = eventBus.on('ui:placement_mode_changed', (payload) => {
      if (payload && payload.active) {
        closeModal();
      }
    });
    initialized = true;
  } else if (modalRootEl) {
    modalRootEl.removeEventListener('pointerdown', handleModalRootPointerDown);
    modalRootEl.removeEventListener('click', handleModalRootClick);
    modalRootEl.addEventListener('pointerdown', handleModalRootPointerDown);
    modalRootEl.addEventListener('click', handleModalRootClick);
  }
}

function registerModal(id, rendererFn) {
  if (!id || !rendererFn) return;
  registry.set(id, rendererFn);
}

function openModal(modalId, props = {}) {
  resolveRoots();
  if (!registry.has(modalId)) {
    return false;
  }
  if (activeModal) {
    closeModal();
  }
  return mountModal(modalId, props, false);
}

function closeModal() {
  resolveRoots();
  activeModal = null;
  pointerDownInsideCard = false;
  if (modalRootEl) {
    modalRootEl.replaceChildren();
    modalRootEl.hidden = true;
  }
}

function getActiveModal() {
  return activeModal ? { id: activeModal.id, props: activeModal.props } : null;
}

function refreshActiveModal() {
  if (!activeModal) return false;
  return mountModal(activeModal.id, activeModal.props, true);
}

function showToast(message, type = 'info', durationMs = TOAST_DEFAULT_MS) {
  resolveRoots();
  if (!toastRootEl || !message) return null;

  const allowedTypes = new Set(['info', 'success', 'warning', 'error']);
  const mappedType = type === 'warn' ? 'warning' : type === 'gold' ? 'success' : type;
  const safeType = allowedTypes.has(mappedType) ? mappedType : 'info';

  while (toastRootEl.children.length >= MAX_VISIBLE_TOASTS) {
    toastRootEl.firstElementChild?.remove();
  }

  const toast = document.createElement('div');
  toast.className = `toast toast--${safeType}`;
  toast.setAttribute('role', 'status');
  toast.textContent = String(message);
  toastRootEl.appendChild(toast);

  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      toast.classList.add('is-visible');
    });
  } else {
    toast.classList.add('is-visible');
  }

  const removeToast = () => {
    toast.classList.remove('is-visible');
    setTimeout(() => {
      toast.remove();
    }, TOAST_EXIT_MS);
  };

  setTimeout(removeToast, Math.max(800, Number(durationMs) || TOAST_DEFAULT_MS));
  return toast;
}

export const UIManager = {
  init,
  registerModal,
  openModal,
  closeModal,
  getActiveModal,
  refreshActiveModal,
  showToast,
};

export default UIManager;

import { ELEMENTS } from '../data/elements.js';
import { getRarityConfig } from '../data/rarities.js';
import { getSpeciesById } from '../data/dragons.js';
import { getBuildingDef } from '../data/buildings.js';
import { ECONOMY_CONSTANTS, getGemSkipCost } from '../data/progression.js';
import { stateStore } from '../core/StateStore.js';
import { TimeManager } from '../core/TimeManager.js';
import { DragonEngine } from '../core/DragonEngine.js';
import { BreedingEngine } from '../core/BreedingEngine.js';
import { UIManager } from './UIManager.js';

let selectedCenterUid = null;
let selectedParentAUid = null;
let selectedParentBUid = null;
let activePickerSlot = 'A';

function formatNumber(value) {
  return Math.floor(Number(value) || 0).toLocaleString('es-ES');
}

function formatDuration(ms) {
  const totalSec = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
  if (totalSec === 0) return '0 s';
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${hours} h ${String(mins).padStart(2, '0')} m`;
  }
  if (mins > 0) {
    return `${mins} m ${String(secs).padStart(2, '0')} s`;
  }
  return `${secs} s`;
}

function getSkipLabel(remainingMs) {
  const freeThreshold = ECONOMY_CONSTANTS?.FREE_SKIP_THRESHOLD_MS ?? 120000;
  if (remainingMs < freeThreshold) {
    return { label: 'Acelerar Gratis', costGems: 0, isFree: true };
  }
  const cost = getGemSkipCost(remainingMs);
  return { label: `Acelerar (${cost} 💎)`, costGems: cost, isFree: false };
}

function createElementBadge(elemId) {
  const elem = ELEMENTS[elemId] || ELEMENTS.tierra;
  const badge = document.createElement('span');
  badge.className = 'element-badge';
  badge.style.backgroundColor = elem.color;
  badge.textContent = `${elem.icon || ''} ${elem.name}`;
  return badge;
}

function createRarityBadge(rarityCode) {
  const rarity = getRarityConfig(rarityCode || 'C');
  const badge = document.createElement('span');
  badge.className = 'rarity-badge';
  badge.style.backgroundColor = rarity.color;
  badge.textContent = rarity.code;
  badge.title = rarity.name;
  return badge;
}

function createHeader(titleText, subtitleText, badgeEl = null) {
  const header = document.createElement('div');
  header.className = 'modal-header';

  const headerMain = document.createElement('div');
  headerMain.className = 'modal-header-main';

  const titleRow = document.createElement('div');
  titleRow.className = 'modal-title-row';

  const title = document.createElement('h2');
  title.className = 'modal-title';
  title.textContent = titleText;
  titleRow.appendChild(title);

  if (badgeEl) {
    titleRow.appendChild(badgeEl);
  }

  headerMain.appendChild(titleRow);

  if (subtitleText) {
    const sub = document.createElement('p');
    sub.className = 'modal-subtitle';
    sub.textContent = subtitleText;
    headerMain.appendChild(sub);
  }

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'modal-close-btn';
  closeBtn.setAttribute('aria-label', 'Cerrar crianza');
  closeBtn.setAttribute('data-action', 'close-modal');
  closeBtn.textContent = '✕';

  header.appendChild(headerMain);
  header.appendChild(closeBtn);
  return header;
}

function attachLiveLoop(card, liveTimers) {
  if (!card || liveTimers.length === 0) return;
  const intervalId = setInterval(() => {
    if (!card.isConnected) {
      clearInterval(intervalId);
      return;
    }
    for (const tickFn of liveTimers) {
      tickFn();
    }
  }, 1000);
}

function getAllPlayerDragons(state) {
  if (typeof DragonEngine.getAllDragons === 'function') {
    const list = DragonEngine.getAllDragons();
    if (Array.isArray(list)) return list;
  }
  return Object.values(state?.dragons || {}).filter(Boolean);
}

function getCenters(state) {
  if (typeof BreedingEngine.getBreedingCenters === 'function') {
    const list = BreedingEngine.getBreedingCenters();
    if (Array.isArray(list)) return list;
  }
  return Object.values(state?.buildings || {}).filter((b) => b && b.type === 'breeding');
}

function getHatcherySummary(state) {
  if (typeof BreedingEngine.getHatcheryStatus === 'function') {
    const status = BreedingEngine.getHatcheryStatus();
    if (status) return status;
  }
  const eggs = Array.isArray(state?.hatchery?.eggs) ? state.hatchery.eggs : [];
  const maxSlots = Math.max(1, Number(state?.hatchery?.maxSlots) || 1);
  return {
    maxSlots,
    eggs,
    freeSlots: Math.max(0, maxSlots - eggs.length),
  };
}

function renderNoCenterModal(state) {
  const card = document.createElement('div');
  card.className = 'modal-card';
  card.setAttribute('role', 'document');

  card.appendChild(createHeader('Centro de Crianza', 'Requiere Montaña de Cría'));

  const body = document.createElement('div');
  body.className = 'modal-body';

  const notice = document.createElement('div');
  notice.className = 'inspector-section';

  const title = document.createElement('div');
  title.className = 'inspector-section-title';
  title.textContent = 'Sin Centro de Crianza';

  const desc = document.createElement('p');
  desc.className = 'modal-subtitle';
  desc.textContent =
    'Aún no tienes una Montaña de Cría construida en tus islas. Constrúyela desde el catálogo para cruzar dragones de Nivel 4+ y descubrir nuevas especies.';

  const levelChip = document.createElement('div');
  levelChip.className = 'limit-banner';
  const lvlLabel = document.createElement('span');
  lvlLabel.textContent = 'Desbloqueo de Montaña de Cría';
  const lvlVal = document.createElement('span');
  lvlVal.className = 'limit-pill';
  lvlVal.textContent = `Nv. Jugador ${state?.player?.level || 1} / 4`;
  levelChip.appendChild(lvlLabel);
  levelChip.appendChild(lvlVal);

  const buildBtn = document.createElement('button');
  buildBtn.type = 'button';
  buildBtn.className = 'btn btn--primary btn--full';
  buildBtn.textContent = 'Ir a Construir';
  buildBtn.addEventListener('click', () => {
    UIManager.openModal('build');
  });

  notice.appendChild(title);
  notice.appendChild(desc);
  notice.appendChild(levelChip);
  notice.appendChild(buildBtn);
  body.appendChild(notice);
  card.appendChild(body);
  return card;
}

function renderActiveBreedingSection(center, state, liveTimers) {
  const job = center.breedingJob;
  const parentA = state?.dragons?.[job.parentAUid];
  const parentB = state?.dragons?.[job.parentBUid];
  const speciesA = parentA ? getSpeciesById(parentA.speciesId) : null;
  const speciesB = parentB ? getSpeciesById(parentB.speciesId) : null;
  const nameA = parentA?.name || speciesA?.name || 'Progenitor A';
  const nameB = parentB?.name || speciesB?.name || 'Progenitor B';

  const section = document.createElement('div');
  section.className = 'inspector-section';

  const title = document.createElement('div');
  title.className = 'inspector-section-title';
  title.textContent = 'Crianza en Curso';
  section.appendChild(title);

  const pairCard = document.createElement('div');
  pairCard.className = 'breed-job-parents';

  const makeParentPill = (dragon, species, fallbackName) => {
    const box = document.createElement('div');
    box.className = 'breed-job-parent-box';

    const topRow = document.createElement('div');
    topRow.className = 'breed-job-parent-top';
    if (species) {
      topRow.appendChild(createRarityBadge(species.rarity));
    }
    const nameEl = document.createElement('strong');
    nameEl.className = 'breed-slot-name';
    nameEl.textContent = fallbackName;
    topRow.appendChild(nameEl);

    box.appendChild(topRow);

    if (species) {
      const meta = document.createElement('div');
      meta.className = 'catalog-item-meta';
      const lvlChip = document.createElement('span');
      lvlChip.className = 'meta-chip';
      lvlChip.textContent = `Nv. ${dragon?.level || 1}`;
      meta.appendChild(lvlChip);
      for (const elId of species.elements) {
        meta.appendChild(createElementBadge(elId));
      }
      box.appendChild(meta);
    }
    return box;
  };

  pairCard.appendChild(makeParentPill(parentA, speciesA, nameA));

  const plusSign = document.createElement('span');
  plusSign.className = 'breed-job-plus';
  plusSign.setAttribute('aria-hidden', 'true');
  plusSign.textContent = '+';
  pairCard.appendChild(plusSign);

  pairCard.appendChild(makeParentPill(parentB, speciesB, nameB));

  const pairSummary = document.createElement('div');
  pairSummary.className = 'catalog-item-title';
  pairSummary.textContent = `${nameA} + ${nameB}`;

  const progressTrack = document.createElement('div');
  progressTrack.className = 'progress-track';
  const progressFill = document.createElement('div');
  progressFill.className = 'progress-fill progress-fill--food';
  progressTrack.appendChild(progressFill);

  section.appendChild(pairSummary);
  section.appendChild(pairCard);
  section.appendChild(progressTrack);

  const hatcheryStatus = getHatcherySummary(state);

  if (TimeManager.isFinished(job)) {
    progressFill.style.width = '100%';

    const readyText = document.createElement('div');
    readyText.className = 'inspector-stat-value';
    readyText.style.color = 'var(--accent-food)';
    readyText.textContent = '¡Huevo listo para enviar a la Incubadora!';

    const slotsNote = document.createElement('p');
    slotsNote.className = 'modal-subtitle';
    slotsNote.textContent = `Incubadora: ${hatcheryStatus.eggs.length} / ${hatcheryStatus.maxSlots} huevos`;

    const collectBtn = document.createElement('button');
    collectBtn.type = 'button';
    collectBtn.className = 'btn btn--success btn--full';
    collectBtn.textContent = 'Enviar Huevo a Incubadora';
    collectBtn.addEventListener('click', () => {
      const res = BreedingEngine.collectEggToHatchery(center.uid);
      if (!res || res.ok === false) {
        UIManager.showToast(res?.error || 'Incubadora llena: libera o amplía un slot', 'warning');
        UIManager.refreshActiveModal();
        return;
      }
      UIManager.showToast('¡Huevo enviado a la Torre de Incubación!', 'success');
      UIManager.openModal('hatchery');
    });

    section.appendChild(readyText);
    section.appendChild(slotsNote);
    section.appendChild(collectBtn);

    if (hatcheryStatus.freeSlots <= 0) {
      const goHatcheryBtn = document.createElement('button');
      goHatcheryBtn.type = 'button';
      goHatcheryBtn.className = 'btn btn--secondary btn--full';
      goHatcheryBtn.textContent = 'Ir a Incubadora';
      goHatcheryBtn.addEventListener('click', () => {
        UIManager.openModal('hatchery');
      });
      section.appendChild(goHatcheryBtn);
    }
  } else {
    const rem = TimeManager.getRemainingMs(job);
    const totalMs = Math.max(
      1,
      Number(job.durationMs) || (Number(job.endsAt) - Number(job.startedAt)) || 1
    );
    const pct = Math.min(100, Math.max(0, Math.round(((totalMs - rem) / totalMs) * 100)));
    progressFill.style.width = `${pct}%`;

    const timerEl = document.createElement('div');
    timerEl.className = 'inspector-stat-value';
    timerEl.textContent = `Tiempo restante: ${formatDuration(rem)}`;

    const skipInfo = getSkipLabel(rem);
    const skipBtn = document.createElement('button');
    skipBtn.type = 'button';
    skipBtn.className = 'btn btn--gems btn--full';
    skipBtn.textContent = skipInfo.label;
    skipBtn.disabled = !skipInfo.isFree && (state?.player?.gems || 0) < skipInfo.costGems;

    skipBtn.addEventListener('click', () => {
      const res = BreedingEngine.skipBreedingWithGems(center.uid);
      if (!res || res.ok === false) {
        UIManager.showToast(res?.error || 'Gemas insuficientes', 'warning');
      } else {
        UIManager.showToast('¡Crianza completada!', 'success');
      }
      UIManager.refreshActiveModal();
    });

    liveTimers.push(() => {
      const currentState = stateStore.getState();
      const currentJob = currentState?.buildings?.[center.uid]?.breedingJob;
      if (!currentJob || TimeManager.isFinished(currentJob)) {
        UIManager.refreshActiveModal();
        return;
      }
      const nextRem = TimeManager.getRemainingMs(currentJob);
      const nextPct = Math.min(100, Math.max(0, Math.round(((totalMs - nextRem) / totalMs) * 100)));
      progressFill.style.width = `${nextPct}%`;
      timerEl.textContent = `Tiempo restante: ${formatDuration(nextRem)}`;
      const nextSkip = getSkipLabel(nextRem);
      skipBtn.textContent = nextSkip.label;
      skipBtn.disabled = !nextSkip.isFree && (currentState?.player?.gems || 0) < nextSkip.costGems;
    });

    section.appendChild(timerEl);
    section.appendChild(skipBtn);
  }

  return section;
}

function renderFreeBreedingContent(body, center, state) {
  const allDragons = getAllPlayerDragons(state);
  const eligible = allDragons.filter(
    (d) => d && (d.level || 1) >= 4 && !DragonEngine.isDragonBusyBreeding(d.uid)
  );
  const eligibleUids = new Set(eligible.map((d) => d.uid));

  if (!selectedParentAUid || !eligibleUids.has(selectedParentAUid)) {
    selectedParentAUid = eligible[0]?.uid || null;
  }
  if (
    !selectedParentBUid ||
    !eligibleUids.has(selectedParentBUid) ||
    selectedParentBUid === selectedParentAUid
  ) {
    selectedParentBUid = eligible.find((d) => d.uid !== selectedParentAUid)?.uid || null;
  }

  const slotsSection = document.createElement('div');
  slotsSection.className = 'inspector-section';

  const slotsTitle = document.createElement('div');
  slotsTitle.className = 'inspector-section-title';
  slotsTitle.textContent = 'Progenitores Seleccionados';
  slotsSection.appendChild(slotsTitle);

  const slotsGrid = document.createElement('div');
  slotsGrid.className = 'breed-slots-grid';
  slotsSection.appendChild(slotsGrid);

  const pickerTitleRow = document.createElement('div');
  pickerTitleRow.className = 'breed-picker-head';
  const pickerTitle = document.createElement('span');
  pickerTitle.className = 'inspector-section-title';
  const swapBtn = document.createElement('button');
  swapBtn.type = 'button';
  swapBtn.className = 'btn btn--secondary btn--compact';
  swapBtn.textContent = '⇄ Intercambiar';
  pickerTitleRow.appendChild(pickerTitle);
  pickerTitleRow.appendChild(swapBtn);

  const pickerList = document.createElement('div');
  pickerList.className = 'breed-picker-list';

  const helperWrap = document.createElement('div');

  const previewSection = document.createElement('div');
  previewSection.className = 'inspector-section';

  const ctaWrap = document.createElement('div');

  const sortedDragons = [...allDragons].sort((a, b) => {
    const aElig = eligibleUids.has(a.uid) ? 1 : 0;
    const bElig = eligibleUids.has(b.uid) ? 1 : 0;
    if (aElig !== bElig) return bElig - aElig;
    return (b.level || 1) - (a.level || 1);
  });

  const renderSlotCard = (slotKey, dragonUid) => {
    const dragon = dragonUid ? state?.dragons?.[dragonUid] : null;
    const species = dragon ? getSpeciesById(dragon.speciesId) : null;
    const isActive = activePickerSlot === slotKey;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `breed-slot-card${isActive ? ' is-active' : ''}`;
    btn.setAttribute('data-breed-slot', slotKey);

    const lbl = document.createElement('span');
    lbl.className = 'breed-slot-label';
    lbl.textContent = `Progenitor ${slotKey}${isActive ? ' · Editando' : ''}`;
    btn.appendChild(lbl);

    if (dragon && species) {
      const nameRow = document.createElement('div');
      nameRow.className = 'breed-slot-name-row';
      nameRow.appendChild(createRarityBadge(species.rarity));
      const nameEl = document.createElement('strong');
      nameEl.className = 'breed-slot-name';
      nameEl.textContent = dragon.name || species.name;
      nameRow.appendChild(nameEl);
      btn.appendChild(nameRow);

      const meta = document.createElement('div');
      meta.className = 'catalog-item-meta';
      const lvl = document.createElement('span');
      lvl.className = 'meta-chip';
      lvl.textContent = `Nv. ${dragon.level || 1}`;
      meta.appendChild(lvl);
      for (const elId of species.elements) {
        meta.appendChild(createElementBadge(elId));
      }
      btn.appendChild(meta);
    } else {
      const emptyEl = document.createElement('span');
      emptyEl.className = 'modal-subtitle';
      emptyEl.textContent = 'Sin seleccionar (Nv. 4+)';
      btn.appendChild(emptyEl);
    }

    btn.addEventListener('click', () => {
      activePickerSlot = slotKey;
      syncFreeSelectionUi();
    });

    return btn;
  };

  const syncFreeSelectionUi = () => {
    const latestState = stateStore.getState() || state;
    const discoveredSet = new Set(latestState?.codex?.discoveredSpecies || []);

    slotsGrid.replaceChildren(
      renderSlotCard('A', selectedParentAUid),
      renderSlotCard('B', selectedParentBUid)
    );

    pickerTitle.textContent = `Elegir Progenitor ${activePickerSlot}`;
    swapBtn.disabled = !selectedParentAUid && !selectedParentBUid;

    helperWrap.replaceChildren();
    if (eligible.length < 2) {
      const warn = document.createElement('div');
      warn.className = 'limit-banner is-full';
      const msg = document.createElement('span');
      msg.textContent = 'Necesitas al menos 2 dragones Nv. 4+ disponibles para cruzar.';
      const btnBook = document.createElement('button');
      btnBook.type = 'button';
      btnBook.className = 'btn btn--primary btn--compact';
      btnBook.textContent = 'Mis Dragones';
      btnBook.addEventListener('click', () => {
        UIManager.openModal('dragon_book', { tab: 'dragons' });
      });
      warn.appendChild(msg);
      warn.appendChild(btnBook);
      helperWrap.appendChild(warn);
    }

    const pickerFrag = document.createDocumentFragment();
    if (sortedDragons.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-note';
      empty.textContent = 'No tienes dragones todavía.';
      pickerFrag.appendChild(empty);
    } else {
      for (const d of sortedDragons) {
        const species = getSpeciesById(d.speciesId);
        if (!species) continue;
        const level = Math.max(1, Number(d.level) || 1);
        const lowLevel = level < 4;
        const busyBreeding = DragonEngine.isDragonBusyBreeding(d.uid);
        const isDisabled = lowLevel || busyBreeding;
        const isA = d.uid === selectedParentAUid;
        const isB = d.uid === selectedParentBUid;

        const row = document.createElement('button');
        row.type = 'button';
        row.className = `breed-dragon-option${isA ? ' is-selected-a' : ''}${isB ? ' is-selected-b' : ''}`;
        row.disabled = isDisabled;

        const left = document.createElement('div');
        left.className = 'breed-dragon-option-main';

        const topLine = document.createElement('div');
        topLine.className = 'breed-dragon-option-title';
        topLine.appendChild(createRarityBadge(species.rarity));
        const nameSpan = document.createElement('span');
        nameSpan.className = 'dragon-chip-name';
        nameSpan.textContent = d.name || species.name;
        topLine.appendChild(nameSpan);

        const lvlChip = document.createElement('span');
        lvlChip.className = `meta-chip${lowLevel ? ' meta-chip--locked' : ''}`;
        lvlChip.textContent = `Nv. ${level}`;
        topLine.appendChild(lvlChip);

        const elemsLine = document.createElement('div');
        elemsLine.className = 'catalog-item-meta';
        for (const elId of species.elements) {
          elemsLine.appendChild(createElementBadge(elId));
        }

        left.appendChild(topLine);
        left.appendChild(elemsLine);

        const tag = document.createElement('span');
        tag.className = 'breed-status-tag';
        if (lowLevel) {
          tag.classList.add('is-blocked');
          tag.textContent = 'Req. Nv.4';
        } else if (busyBreeding) {
          tag.classList.add('is-blocked');
          tag.textContent = 'En otra cría';
        } else if (isA) {
          tag.classList.add('is-slot-a');
          tag.textContent = 'Progenitor A';
        } else if (isB) {
          tag.classList.add('is-slot-b');
          tag.textContent = 'Progenitor B';
        } else {
          tag.textContent = `Elegir (${activePickerSlot})`;
        }

        row.appendChild(left);
        row.appendChild(tag);

        if (!isDisabled) {
          row.addEventListener('click', () => {
            if (activePickerSlot === 'A') {
              if (d.uid === selectedParentBUid) {
                selectedParentBUid = selectedParentAUid;
              }
              selectedParentAUid = d.uid;
              if (!selectedParentBUid) activePickerSlot = 'B';
            } else {
              if (d.uid === selectedParentAUid) {
                selectedParentAUid = selectedParentBUid;
              }
              selectedParentBUid = d.uid;
            }
            syncFreeSelectionUi();
          });
        }

        pickerFrag.appendChild(row);
      }
    }
    pickerList.replaceChildren(pickerFrag);

    // Preview de Posibles Resultados
    previewSection.replaceChildren();
    const previewTitle = document.createElement('div');
    previewTitle.className = 'inspector-section-title';
    previewTitle.textContent = 'Posibles Resultados';
    previewSection.appendChild(previewTitle);

    const preview =
      selectedParentAUid && selectedParentBUid
        ? BreedingEngine.getBreedPreview(selectedParentAUid, selectedParentBUid, center.uid)
        : null;

    if (preview && preview.valid && Array.isArray(preview.candidates) && preview.candidates.length > 0) {
      const summaryMeta = document.createElement('div');
      summaryMeta.className = 'catalog-item-meta';

      if (Array.isArray(preview.elementPool)) {
        for (const elId of preview.elementPool) {
          summaryMeta.appendChild(createElementBadge(elId));
        }
      }

      if (preview.maxRarity) {
        const maxR = getRarityConfig(preview.maxRarity);
        const capChip = document.createElement('span');
        capChip.className = 'meta-chip';
        capChip.textContent = `Rareza máx: ${maxR.name}`;
        summaryMeta.appendChild(capChip);
      }

      if (typeof preview.minDurationMs === 'number' && typeof preview.maxDurationMs === 'number') {
        const durChip = document.createElement('span');
        durChip.className = 'meta-chip';
        durChip.textContent =
          preview.minDurationMs === preview.maxDurationMs
            ? `⏱ ${formatDuration(preview.minDurationMs)}`
            : `⏱ ${formatDuration(preview.minDurationMs)} – ${formatDuration(preview.maxDurationMs)}`;
        summaryMeta.appendChild(durChip);
      }

      previewSection.appendChild(summaryMeta);

      const resultsList = document.createElement('div');
      resultsList.className = 'breed-results-list';

      for (const cand of preview.candidates) {
        const spec = cand.species;
        if (!spec) continue;
        const rCode = cand.rarity || spec.rarity;
        const pctVal =
          typeof cand.percent === 'number'
            ? cand.percent
            : Number(cand.chance || 0) * 100;
        const pctText =
          pctVal >= 10
            ? `${pctVal.toFixed(1).replace(/\.0$/, '')}%`
            : `${pctVal.toFixed(2).replace(/\.?0+$/, '')}%`;

        const row = document.createElement('div');
        row.className = 'breed-result-card';

        const left = document.createElement('div');
        left.className = 'breed-result-left';

        const headLine = document.createElement('div');
        headLine.className = 'breed-dragon-option-title';
        headLine.appendChild(createRarityBadge(rCode));
        const spName = document.createElement('strong');
        spName.className = 'dragon-chip-name';
        spName.textContent = spec.name;
        headLine.appendChild(spName);

        if (!discoveredSet.has(spec.id)) {
          const newChip = document.createElement('span');
          newChip.className = 'meta-chip meta-chip--food';
          newChip.textContent = '¡Nuevo!';
          headLine.appendChild(newChip);
        }

        const elems = document.createElement('div');
        elems.className = 'catalog-item-meta';
        for (const elId of spec.elements) {
          elems.appendChild(createElementBadge(elId));
        }

        left.appendChild(headLine);
        left.appendChild(elems);

        const right = document.createElement('div');
        right.className = 'breed-result-right';

        const prob = document.createElement('strong');
        prob.className = 'breed-result-prob';
        prob.textContent = pctText;

        const dur = document.createElement('span');
        dur.className = 'inspector-stat-label';
        dur.textContent = formatDuration(cand.breedMs);

        right.appendChild(prob);
        right.appendChild(dur);

        row.appendChild(left);
        row.appendChild(right);
        resultsList.appendChild(row);
      }

      previewSection.appendChild(resultsList);
    } else {
      const empty = document.createElement('div');
      empty.className = 'empty-note';
      empty.textContent =
        preview?.reason ||
        'Selecciona dos progenitores distintos de Nivel 4 o superior para ver posibles resultados.';
      previewSection.appendChild(empty);
    }

    ctaWrap.replaceChildren();
    const startBtn = document.createElement('button');
    startBtn.type = 'button';
    startBtn.className = `btn btn--full ${preview?.valid ? 'btn--primary' : 'btn--secondary'}`;
    startBtn.disabled = !preview?.valid;
    startBtn.textContent = preview?.valid ? 'Iniciar Crianza' : 'Selecciona 2 Progenitores Nv. 4+';

    startBtn.addEventListener('click', () => {
      const res = BreedingEngine.startBreeding(center.uid, selectedParentAUid, selectedParentBUid);
      if (!res || res.ok === false) {
        UIManager.showToast(res?.error || 'No se pudo iniciar la crianza', 'warning');
        return;
      }
      UIManager.showToast('¡Crianza iniciada!', 'success');
      UIManager.refreshActiveModal();
    });

    ctaWrap.appendChild(startBtn);
  };

  swapBtn.addEventListener('click', () => {
    const tmp = selectedParentAUid;
    selectedParentAUid = selectedParentBUid;
    selectedParentBUid = tmp;
    syncFreeSelectionUi();
  });

  slotsSection.appendChild(pickerTitleRow);
  slotsSection.appendChild(pickerList);

  body.appendChild(slotsSection);
  body.appendChild(helperWrap);
  body.appendChild(previewSection);
  body.appendChild(ctaWrap);

  syncFreeSelectionUi();
}

function render(props = {}) {
  const safeProps = props || {};
  const state = stateStore.getState();
  if (!state) return null;

  const centers = getCenters(state);
  if (centers.length === 0) {
    return renderNoCenterModal(state);
  }

  if (safeProps.centerUid && centers.some((c) => c.uid === safeProps.centerUid)) {
    selectedCenterUid = safeProps.centerUid;
  } else if (!selectedCenterUid || !centers.some((c) => c.uid === selectedCenterUid)) {
    selectedCenterUid = centers[0].uid;
  }

  const center = centers.find((c) => c.uid === selectedCenterUid) || centers[0];
  const centerDef = getBuildingDef('breeding', center.defId);
  const centerLevelIdx = Math.max(0, (Number(center.level) || 1) - 1);
  const centerLevelDef = centerDef?.levels?.[centerLevelIdx] || centerDef?.levels?.[0];
  const maxRarityCfg = getRarityConfig(centerLevelDef?.maxRarity || 'VR');

  const card = document.createElement('div');
  card.className = 'modal-card';
  card.setAttribute('role', 'document');

  const badge = document.createElement('span');
  badge.className = 'element-badge';
  badge.style.backgroundColor = '#8E44AD';
  badge.textContent = `🥚 Nv.${center.level || 1}`;

  card.appendChild(
    createHeader(
      centerDef?.name || 'Montaña de Cría',
      `Velocidad ×${centerLevelDef?.speedMult || 1} · Hasta rareza ${maxRarityCfg.name}`,
      badge
    )
  );

  const body = document.createElement('div');
  body.className = 'modal-body';

  if (centers.length > 1) {
    const switchRow = document.createElement('div');
    switchRow.className = 'filter-chips-row';
    for (const c of centers) {
      const cDef = getBuildingDef('breeding', c.defId);
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `filter-chip${c.uid === center.uid ? ' is-active' : ''}`;
      chip.textContent = `${cDef?.name || 'Centro'} (Nv.${c.level || 1})`;
      chip.addEventListener('click', () => {
        selectedCenterUid = c.uid;
        UIManager.refreshActiveModal();
      });
      switchRow.appendChild(chip);
    }
    body.appendChild(switchRow);
  }

  const liveTimers = [];

  if (center.breedingJob) {
    body.appendChild(renderActiveBreedingSection(center, state, liveTimers));
  } else {
    renderFreeBreedingContent(body, center, state);
  }

  const footer = document.createElement('div');
  footer.className = 'modal-footer';

  const hatcheryStatus = getHatcherySummary(state);
  const hatcheryBtn = document.createElement('button');
  hatcheryBtn.type = 'button';
  hatcheryBtn.className = 'btn btn--secondary btn--full';
  hatcheryBtn.textContent = `Ver Incubadora (${hatcheryStatus.eggs.length}/${hatcheryStatus.maxSlots})`;
  hatcheryBtn.addEventListener('click', () => {
    UIManager.openModal('hatchery');
  });
  footer.appendChild(hatcheryBtn);

  card.appendChild(body);
  card.appendChild(footer);

  attachLiveLoop(card, liveTimers);
  return card;
}

export const BreedingModal = {
  render,
};

export default BreedingModal;

import { EconomyEngine } from '../core/EconomyEngine.js';
import { UIManager } from './UIManager.js';

function formatOfflineDuration(ms) {
  const totalSec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  if (totalSec < 60) {
    return `${totalSec} s`;
  }
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  if (days > 0) {
    return `${days} d ${hours} h`;
  }
  if (hours > 0) {
    return `${hours} h ${mins} min`;
  }
  return secs > 0 ? `${mins} min ${secs} s` : `${mins} min`;
}

function formatNumber(value) {
  return Math.floor(Number(value) || 0).toLocaleString('es-ES');
}

function createStatCard(label, valueText, { wide = false, tone = '' } = {}) {
  const card = document.createElement('div');
  card.className = `offline-stat-card${wide ? ' offline-stat-card--wide' : ''}`;

  const labelEl = document.createElement('span');
  labelEl.className = 'offline-stat-label';
  labelEl.textContent = label;

  const valueEl = document.createElement('strong');
  valueEl.className = 'offline-stat-value';
  if (tone === 'gold') valueEl.style.color = 'var(--accent-gold)';
  if (tone === 'food') valueEl.style.color = 'var(--accent-food)';
  if (tone === 'gems') valueEl.style.color = 'var(--accent-gems)';
  valueEl.textContent = valueText;

  card.appendChild(labelEl);
  card.appendChild(valueEl);
  return card;
}

function render(summary = {}) {
  const data = summary || {};
  const offlineMs = Number(data.offlineMs) || 0;
  const goldGenerated = Math.floor(Number(data.goldGenerated ?? data.goldReady) || 0);
  const goldReady = Math.floor(Number(data.goldReady ?? data.goldGenerated) || 0);
  const cropsFinished = Math.floor(Number(data.cropsFinished) || 0);
  const energyGained = Math.floor(Number(data.energyGained) || 0);
  const breedingsFinished = Math.floor(Number(data.breedingsFinished) || 0);
  const eggsReady = Math.floor(Number(data.eggsReady) || 0);

  const card = document.createElement('div');
  card.className = 'modal-card';
  card.setAttribute('role', 'document');

  const header = document.createElement('div');
  header.className = 'modal-header';

  const headerMain = document.createElement('div');
  headerMain.className = 'modal-header-main';

  const title = document.createElement('h2');
  title.className = 'modal-title';
  title.textContent = '¡Bienvenido de vuelta, Archicriador!';

  const subtitle = document.createElement('p');
  subtitle.className = 'modal-subtitle';
  subtitle.textContent = 'Tus islas siguieron produciendo durante tu ausencia.';

  headerMain.appendChild(title);
  headerMain.appendChild(subtitle);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'modal-close-btn';
  closeBtn.setAttribute('aria-label', 'Cerrar resumen');
  closeBtn.setAttribute('data-action', 'close-modal');
  closeBtn.textContent = '✕';

  header.appendChild(headerMain);
  header.appendChild(closeBtn);

  const body = document.createElement('div');
  body.className = 'modal-body';

  const grid = document.createElement('div');
  grid.className = 'offline-summary-grid';

  grid.appendChild(
    createStatCard('Tiempo ausente', formatOfflineDuration(offlineMs), { wide: true })
  );

  const goldLabel =
    goldGenerated > 0 && goldReady > goldGenerated
      ? `+${formatNumber(goldGenerated)} (${formatNumber(goldReady)} listo)`
      : `+${formatNumber(goldReady)}`;
  grid.appendChild(createStatCard('Oro en hábitats', `${goldLabel} Oro`, { tone: 'gold' }));
  grid.appendChild(createStatCard('Cosechas listas', `${cropsFinished}`, { tone: 'food' }));
  grid.appendChild(createStatCard('Energía de Arena', `+${energyGained}`, { tone: 'gems' }));

  if (breedingsFinished > 0 || eggsReady > 0) {
    grid.appendChild(
      createStatCard(
        'Crianza e Incubación',
        `${breedingsFinished} crías · ${eggsReady} huevos`
      )
    );
  }

  body.appendChild(grid);

  const footer = document.createElement('div');
  footer.className = 'modal-footer';

  if (goldReady >= 1) {
    const collectBtn = document.createElement('button');
    collectBtn.type = 'button';
    collectBtn.className = 'btn btn--gold btn--full';
    collectBtn.textContent = `Recolectar ${formatNumber(goldReady)} Oro y Continuar`;
    collectBtn.addEventListener('click', () => {
      const res = EconomyEngine.collectAllGold();
      const collected = typeof res === 'number' ? res : (res?.total ?? res?.amount ?? goldReady);
      UIManager.closeModal();
      if (collected > 0) {
        UIManager.showToast(`+${formatNumber(collected)} Oro recolectado`, 'success');
      }
    });
    footer.appendChild(collectBtn);
  }

  const continueBtn = document.createElement('button');
  continueBtn.type = 'button';
  continueBtn.className = 'btn btn--primary btn--full';
  continueBtn.setAttribute('data-action', 'close-modal');
  continueBtn.textContent = '¡Continuar!';
  footer.appendChild(continueBtn);

  card.appendChild(header);
  card.appendChild(body);
  card.appendChild(footer);

  return card;
}

export const OfflineSummaryModal = {
  render,
};

export default OfflineSummaryModal;

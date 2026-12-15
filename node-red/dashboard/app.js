/**
 * @file app.js
 * @description Logik fuer die automatische Thermostat-Uebersicht inklusive
 * Anzeige, Inline-Bearbeitung und JSON-Export der Raumzuordnung (sensorPlacement).
 */

(function initThermostatDashboard() {
  'use strict';

  const state = {
    thermostats: [],
    placements: {},
    filter: 'all',
    search: '',
    editingDeviceId: null
  };

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatTemp(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return '–';
    }
    return `${value.toFixed(1).replace('.', ',')} °C`;
  }

  function formatTime(isoString) {
    if (!isoString) {
      return '–';
    }
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) {
      return String(isoString);
    }
    return date.toLocaleString('de-DE', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function setBanner(message, type) {
    const banner = document.getElementById('status-banner');
    if (!banner) {
      return;
    }
    banner.classList.remove('status-banner-ok');
    if (!message) {
      banner.hidden = true;
      banner.textContent = '';
    } else {
      banner.hidden = false;
      if (type === 'ok') {
        banner.classList.add('status-banner-ok');
      }
      banner.textContent = message;
    }
  }

  function getPlacement(item) {
    const fromMap = state.placements[item.deviceId];
    const value = fromMap !== undefined ? fromMap : item.sensorPlacement;
    return typeof value === 'string' && value.trim() !== '' && value.trim() !== '-' ? value.trim() : '';
  }

  function renderTable() {
    const tbody = document.getElementById('thermostat-tbody');
    if (!tbody) {
      return;
    }

    const totalCount = state.thermostats.length;
    const changedCount = state.thermostats.filter(
      (item) => item.aenderungen && item.aenderungen.sollTemperaturGeaendert === true
    ).length;

    document.getElementById('stat-total').textContent = String(totalCount);
    document.getElementById('stat-changed').textContent = String(changedCount);

    if (totalCount === 0) {
      tbody.innerHTML =
        '<tr><td colspan="8" class="empty-cell">Noch keine Thermostate empfangen. Sobald Uplinks eingehen, erscheinen alle Geräte hier automatisch.</td></tr>';
      return;
    }

    const query = state.search.trim().toLowerCase();
    const filtered = state.thermostats.filter((item) => {
      const placement = getPlacement(item);

      if (state.filter === 'unassigned') {
        if (placement) {
          return false;
        }
      } else if (state.filter === 'changed') {
        if (!item.aenderungen || !item.aenderungen.sollTemperaturGeaendert) {
          return false;
        }
      } else if (state.filter === 'vicki') {
        if (!String(item.modell || '').toLowerCase().includes('vicki')) {
          return false;
        }
      } else if (state.filter === 'dnt') {
        if (!String(item.modell || '').toLowerCase().includes('etrv')) {
          return false;
        }
      }

      if (query) {
        const haystack = `${placement} ${item.name || ''} ${item.deviceId || ''} ${item.modell || ''}`.toLowerCase();
        if (!haystack.includes(query)) {
          return false;
        }
      }

      return true;
    });

    if (filtered.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="8" class="empty-cell">Keine Thermostate entsprechen dem aktuellen Filter.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered
      .map((item) => {
        const curr = item.aktuell || {};
        const prev = item.vorherig || null;
        const changes = item.aenderungen || null;
        const placement = getPlacement(item);
        const isEditing = state.editingDeviceId === item.deviceId;

        let changeBadge = '<span class="badge badge-first">Erster Messwert</span>';
        if (prev && changes) {
          if (changes.sollTemperaturGeaendert) {
            changeBadge = `<span class="badge badge-changed">Soll: ${escapeHtml(formatTemp(prev.sollTemperatur))} → ${escapeHtml(formatTemp(curr.sollTemperatur))}</span>`;
          } else {
            changeBadge = '<span class="badge badge-same">Soll unverändert</span>';
          }
        }

        const deviceCellTop = isEditing
          ? `
            <form class="placement-edit-form" data-device-id="${escapeHtml(item.deviceId)}">
              <input
                type="text"
                class="placement-input"
                name="sensorPlacement"
                value="${escapeHtml(placement)}"
                placeholder="z. B. R. 5 Klasse 1 EG"
                aria-label="Raumzuordnung für ${escapeHtml(item.deviceId)}"
              />
              <button type="submit" class="btn-save-room">Speichern</button>
              <button type="button" class="btn-cancel-room">Abbrechen</button>
            </form>
          `
          : `
            <div class="device-row-top">
              <div class="device-name ${placement ? '' : 'placement-missing'}">
                ${placement ? escapeHtml(placement) : 'Kein Raum zugeordnet'}
              </div>
              <button
                type="button"
                class="btn-edit-room"
                data-edit-device="${escapeHtml(item.deviceId)}"
                title="Raumzuordnung (sensorPlacement) bearbeiten"
              >${placement ? '✎ Raum' : '＋ Raum'}</button>
            </div>
          `;

        return `
          <tr>
            <td>
              ${deviceCellTop}
              <div class="device-sub">
                <span>${escapeHtml(item.deviceId)}</span>
                <span class="model-tag">${escapeHtml(item.modell || 'unbekannt')}</span>
              </div>
            </td>
            <td class="cell-prev cell-prev-start">
              <span class="temp-val-muted">${escapeHtml(prev ? formatTemp(prev.istTemperatur) : '–')}</span>
            </td>
            <td class="cell-prev">
              <span class="temp-val-muted">${escapeHtml(prev ? formatTemp(prev.sollTemperatur) : '–')}</span>
            </td>
            <td class="cell-prev">
              <span class="time-val">${escapeHtml(prev ? formatTime(prev.zeitstempel) : '–')}</span>
            </td>
            <td class="cell-curr cell-curr-start">
              <span class="temp-val">${escapeHtml(formatTemp(curr.istTemperatur))}</span>
            </td>
            <td class="cell-curr">
              <span class="temp-val">${escapeHtml(formatTemp(curr.sollTemperatur))}</span>
            </td>
            <td class="cell-curr">
              <span class="time-val">${escapeHtml(formatTime(curr.zeitstempel))}</span>
            </td>
            <td>${changeBadge}</td>
          </tr>
        `;
      })
      .join('');

    if (state.editingDeviceId) {
      const input = tbody.querySelector('.placement-input');
      if (input) {
        input.focus();
        input.select();
      }
    }
  }

  async function savePlacement(deviceId, sensorPlacement) {
    try {
      const response = await fetch(window.location.pathname, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({
          action: 'setPlacement',
          deviceId,
          sensorPlacement
        })
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = await response.json();
      if (data.placements && typeof data.placements === 'object') {
        state.placements = data.placements;
      } else if (sensorPlacement.trim()) {
        state.placements[deviceId] = sensorPlacement.trim();
      } else {
        delete state.placements[deviceId];
      }

      const target = state.thermostats.find((t) => t.deviceId === deviceId);
      if (target) {
        target.sensorPlacement = sensorPlacement.trim() || null;
      }

      state.editingDeviceId = null;
      setBanner(
        sensorPlacement.trim()
          ? `Raumzuordnung für ${deviceId} gespeichert: „${sensorPlacement.trim()}“`
          : `Raumzuordnung für ${deviceId} entfernt.`,
        'ok'
      );
      renderTable();
    } catch (error) {
      setBanner(`Raumzuordnung konnte nicht gespeichert werden (${error.message}).`);
    }
  }

  function exportPlacementsJson() {
    const sorted = {};
    Object.keys(state.placements)
      .sort((a, b) => a.localeCompare(b, 'de', { numeric: true }))
      .forEach((key) => {
        if (state.placements[key]) {
          sorted[key] = state.placements[key];
        }
      });

    const blob = new Blob([JSON.stringify(sorted, null, 2) + '\n'], {
      type: 'application/json;charset=utf-8'
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'sensor-placements.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function loadThermostats(forceRender) {
    if (state.editingDeviceId && !forceRender) {
      return;
    }

    try {
      const apiUrl = `${window.location.pathname}?format=json`;
      const response = await fetch(apiUrl, {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' }
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = await response.json();
      state.thermostats = Array.isArray(data.thermostats) ? data.thermostats : [];
      if (data.placements && typeof data.placements === 'object') {
        state.placements = data.placements;
      }
      document.getElementById('stat-updated').textContent = new Date().toLocaleTimeString('de-DE', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      });
      setBanner('');
      renderTable();
    } catch (error) {
      setBanner(`Daten konnten nicht geladen werden (${error.message}). Läuft der Node-RED Flow?`);
      renderTable();
    }
  }

  function bindEvents() {
    document.getElementById('btn-refresh').addEventListener('click', () => loadThermostats(true));
    document.getElementById('btn-export-placements').addEventListener('click', exportPlacementsJson);

    document.getElementById('search-input').addEventListener('input', (event) => {
      state.search = event.target.value || '';
      renderTable();
    });

    document.querySelectorAll('.filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filter = btn.dataset.filter || 'all';
        document.querySelectorAll('.filter-btn').forEach((el) => el.classList.toggle('is-active', el === btn));
        renderTable();
      });
    });

    const tbody = document.getElementById('thermostat-tbody');
    tbody.addEventListener('click', (event) => {
      const editBtn = event.target.closest('.btn-edit-room');
      if (editBtn) {
        state.editingDeviceId = editBtn.dataset.editDevice || null;
        renderTable();
        return;
      }

      if (event.target.closest('.btn-cancel-room')) {
        state.editingDeviceId = null;
        renderTable();
      }
    });

    tbody.addEventListener('submit', (event) => {
      const form = event.target.closest('.placement-edit-form');
      if (!form) {
        return;
      }
      event.preventDefault();
      const deviceId = form.dataset.deviceId;
      const input = form.querySelector('.placement-input');
      if (deviceId && input) {
        savePlacement(deviceId, input.value || '');
      }
    });

    tbody.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && state.editingDeviceId) {
        state.editingDeviceId = null;
        renderTable();
      }
    });
  }

  bindEvents();
  loadThermostats(true);
  window.setInterval(() => loadThermostats(false), 15000);
})();

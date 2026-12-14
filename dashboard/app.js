/**
 * @file app.js
 * @description Prototyp-Logik fuer die automatische Thermostat-Uebersicht.
 * Ruft alle gemeldeten Thermostate ueber GET /api/thermostate ab und stellt
 * links die vorherigen Werte (Ist & Soll) und rechts die aktuellen Werte (Ist & Soll) dar.
 */

(function initThermostatDashboard() {
  'use strict';

  const state = {
    thermostats: [],
    filter: 'all',
    search: ''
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

  function setBanner(message) {
    const banner = document.getElementById('status-banner');
    if (!banner) {
      return;
    }
    if (!message) {
      banner.hidden = true;
      banner.textContent = '';
    } else {
      banner.hidden = false;
      banner.textContent = message;
    }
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
      if (state.filter === 'changed') {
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
        const haystack = `${item.name || ''} ${item.deviceId || ''} ${item.modell || ''}`.toLowerCase();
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

        let changeBadge = '<span class="badge badge-first">Erster Messwert</span>';
        if (prev && changes) {
          if (changes.sollTemperaturGeaendert) {
            changeBadge = `<span class="badge badge-changed">Soll: ${escapeHtml(formatTemp(prev.sollTemperatur))} → ${escapeHtml(formatTemp(curr.sollTemperatur))}</span>`;
          } else {
            changeBadge = '<span class="badge badge-same">Soll unverändert</span>';
          }
        }

        const displayName = item.name && item.name !== item.deviceId ? item.name : item.deviceId;
        const showIdBelow = item.name && item.name !== item.deviceId;

        return `
          <tr>
            <td>
              <div class="device-name">${escapeHtml(displayName)}</div>
              <div class="device-sub">
                ${showIdBelow ? `<span>${escapeHtml(item.deviceId)}</span>` : ''}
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
  }

  async function loadThermostats() {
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
    document.getElementById('btn-refresh').addEventListener('click', loadThermostats);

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
  }

  bindEvents();
  loadThermostats();
  window.setInterval(loadThermostats, 15000);
})();

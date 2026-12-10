/**
 * @file app.js
 * @description Clientseitige Logik der Hausmeister-Oberflaeche fuer Smarte Thermostate.
 * Kommuniziert ueber reine Fetch-Aufrufe mit den Node-RED-/Dev-Server-Endpunkten (/api/...).
 */

(function initThermostatApp() {
  'use strict';

  const MODEL_LABELS = {
    'mclimate-vicki': 'MClimate Vicki',
    'dnt-lw-etrv': 'dnt LW-eTRV',
    'dnt-lw-etrv-c': 'dnt LW-eTRV-C'
  };

  const MODE_LABELS = {
    online: 'Online-Regelung',
    auto: 'Automatik',
    externalTemperature: 'Externer Fühler',
    manualTemperature: 'Manuelle Temperatur',
    manualPosition: 'Manuelle Ventilposition',
    externalControl: 'Externe Steuerung',
    emergency: 'Notbetrieb',
    frostProtection: 'Frostschutz',
    boost: 'Boost (Schnellheizen)',
    windowOpen: 'Fenster offen',
    holiday: 'Urlaubsmodus'
  };

  const FAULT_LABELS = {
    brokenSensor: 'Temperatursensor defekt',
    calibrationFailed: 'Kalibrierung fehlgeschlagen',
    crystalOscillatorError: 'Quarzfehler (Gerätezeit)',
    highMotorConsumption: 'Motorstrom erhöht (Ventil schwergängig)',
    lowMotorConsumption: 'Motorstrom zu niedrig (Montage prüfen)',
    lowBattery: 'Batterie schwach',
    valveDriveUninitialized: 'Ventil noch nicht adaptiert',
    valveTooTight: 'Ventilantrieb schwergängig',
    adjustRangeOversize: 'Stellbereich zu groß (Sitz prüfen)',
    adjustRangeUndersize: 'Stellbereich zu klein (Stift klemmt)',
    adaptionRunCalcError: 'Adaptionsfahrt fehlgeschlagen',
    batteryCoverUnlocked: 'Batteriefachdeckel entriegelt',
    emergencyMode: 'Notbetrieb aktiv (Batterie < 2,1 V)'
  };

  const WEEKDAY_NAMES = {
    1: 'Mo',
    2: 'Di',
    3: 'Mi',
    4: 'Do',
    5: 'Fr',
    6: 'Sa',
    7: 'So'
  };

  const appState = {
    thermostats: [],
    schedules: [],
    errors: [],
    commandLog: [],
    meta: {},
    activeTab: 'rooms',
    roomFilter: 'all',
    searchQuery: '',
    buildingFilter: '',
    errorFilter: 'open',
    // Speichert nicht-gesendete Schritt-Eingaben pro Thermostat, damit Auto-Refresh nichts ueberschreibt
    draftTemperatures: {}
  };

  /**
   * Schuetzt HTML-Ausgaben sicher vor Sonderzeichen / XSS.
   *
   * @param {unknown} value
   * @returns {string}
   */
  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatNumber(value, decimals = 1) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return '–';
    }
    return value.toFixed(decimals).replace('.', ',');
  }

  function formatTimestamp(isoString) {
    if (!isoString) {
      return 'Unbekannt';
    }
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) {
      return String(isoString);
    }
    return date.toLocaleString('de-DE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) {
      return;
    }
    const toast = document.createElement('div');
    toast.className = `toast ${type === 'error' ? 'is-error' : (type === 'success' ? 'is-success' : '')}`;
    toast.textContent = message;
    container.appendChild(toast);
    window.setTimeout(() => {
      toast.remove();
    }, 4200);
  }

  async function apiRequest(url, options = {}) {
    const response = await fetch(url, {
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {})
      },
      ...options
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.ok === false) {
      const errorMessage = payload.errorMessage || payload.message || `Anfrage fehlgeschlagen (${response.status})`;
      throw new Error(errorMessage);
    }
    return payload;
  }

  function getActiveEventDeviceIds() {
    const set = new Set();
    for (const schedule of appState.schedules) {
      if (schedule.status === 'active' && Array.isArray(schedule.deviceIds)) {
        for (const id of schedule.deviceIds) {
          set.add(id);
        }
      }
    }
    return set;
  }

  async function loadOverview() {
    try {
      const data = await apiRequest('/api/overview');
      appState.thermostats = Array.isArray(data.thermostats) ? data.thermostats : [];
      appState.schedules = Array.isArray(data.schedules) ? data.schedules : [];
      appState.errors = Array.isArray(data.errors) ? data.errors : [];
      appState.commandLog = Array.isArray(data.commandLog) ? data.commandLog : [];
      appState.meta = data.meta || {};
      renderAll();
    } catch (error) {
      showToast(`Fehler beim Laden: ${error.message}`, 'error');
    }
  }

  function renderHeaderStats() {
    const openErrorCount = appState.errors.filter((entry) => !entry.acknowledged).length;
    const activeScheduleCount = appState.schedules.filter((sched) => sched.status === 'active').length;

    document.getElementById('stat-thermostats').textContent = String(appState.thermostats.length);
    document.getElementById('stat-active-schedules').textContent = String(activeScheduleCount);
    document.getElementById('stat-open-errors').textContent = String(openErrorCount);

    const errChip = document.getElementById('chip-errors');
    errChip.classList.toggle('has-alert', openErrorCount > 0);

    const badge = document.getElementById('badge-errors');
    if (openErrorCount > 0) {
      badge.hidden = false;
      badge.textContent = String(openErrorCount);
    } else {
      badge.hidden = true;
    }

    const localClockLabel = document.getElementById('local-clock-label');
    if (localClockLabel && appState.meta.localDate && appState.meta.localTime) {
      localClockLabel.textContent = `Aktuelle Zeit (${appState.meta.timeZone || 'Europe/Berlin'}): ${appState.meta.localDate} ${appState.meta.localTime}`;
    }
  }

  function renderBuildingFilterOptions() {
    const select = document.getElementById('filter-building');
    if (!select) {
      return;
    }
    const currentValue = appState.buildingFilter;
    const buildings = Array.from(
      new Set(
        appState.thermostats
          .map((item) => item.building)
          .filter((building) => typeof building === 'string' && building.trim() !== '')
      )
    ).sort((a, b) => a.localeCompare(b, 'de'));

    select.innerHTML = '<option value="">Alle Gebäude</option>';
    for (const building of buildings) {
      const option = document.createElement('option');
      option.value = building;
      option.textContent = building;
      select.appendChild(option);
    }
    select.value = buildings.includes(currentValue) ? currentValue : '';
  }

  function renderThermostats() {
    const grid = document.getElementById('thermostats-grid');
    const emptyBanner = document.getElementById('empty-rooms-banner');
    if (!grid || !emptyBanner) {
      return;
    }

    if (appState.thermostats.length === 0) {
      emptyBanner.hidden = false;
      grid.innerHTML = '';
      return;
    }
    emptyBanner.hidden = true;

    const activeEventDevices = getActiveEventDeviceIds();
    const search = appState.searchQuery.trim().toLowerCase();

    const filtered = appState.thermostats.filter((thermostat) => {
      if (appState.buildingFilter && thermostat.building !== appState.buildingFilter) {
        return false;
      }
      if (search) {
        const haystack = `${thermostat.name || ''} ${thermostat.building || ''} ${thermostat.deviceId || ''}`.toLowerCase();
        if (!haystack.includes(search)) {
          return false;
        }
      }
      if (appState.roomFilter === 'warnings') {
        const hasFault =
          thermostat.deviceState === 'warning' ||
          thermostat.deviceState === 'error' ||
          thermostat.lowBattery === true ||
          (Array.isArray(thermostat.activeFaults) && thermostat.activeFaults.length > 0);
        if (!hasFault) {
          return false;
        }
      } else if (appState.roomFilter === 'locked') {
        if (thermostat.childLock !== true) {
          return false;
        }
      } else if (appState.roomFilter === 'events') {
        if (!activeEventDevices.has(thermostat.deviceId)) {
          return false;
        }
      }
      return true;
    });

    if (filtered.length === 0) {
      grid.innerHTML = '<div class="empty-state"><h2>Keine Treffer</h2><p>Keine Thermostate entsprechen dem aktuellen Filter.</p></div>';
      return;
    }

    grid.innerHTML = filtered.map((thermostat) => {
      const displayName = thermostat.name || thermostat.deviceId;
      const modelLabel = MODEL_LABELS[thermostat.deviceFamily] || thermostat.modelName || 'Unbekannt';
      const draftTemp =
        appState.draftTemperatures[thermostat.deviceId] !== undefined
          ? appState.draftTemperatures[thermostat.deviceId]
          : (typeof thermostat.targetTemperature === 'number' ? thermostat.targetTemperature : 20.0);

      const faults = Array.isArray(thermostat.activeFaults) ? thermostat.activeFaults : [];
      const faultTexts = faults.map((code) => FAULT_LABELS[code] || code);
      const banners = [];

      if (thermostat.pendingCommand) {
        banners.push(
          `<div class="banner banner-info">Änderung in Warteschlange (${escapeHtml(thermostat.pendingCommand.summary)}) – wird bei nächster Meldung übernommen</div>`
        );
      }
      if (activeEventDevices.has(thermostat.deviceId)) {
        banners.push('<div class="banner banner-ok">Veranstaltung / Zeitplan aktuell aktiv</div>');
      }
      if (thermostat.openWindow === true) {
        banners.push('<div class="banner banner-warn">Fenster offen erkannt – Heizung vorübergehend abgesenkt</div>');
      }
      if (thermostat.deviceState === 'error' || faultTexts.length > 0) {
        const bannerClass = thermostat.deviceState === 'error' ? 'banner-err' : 'banner-warn';
        const message = faultTexts.length > 0 ? faultTexts.join(' · ') : 'Störung gemeldet';
        banners.push(`<div class="banner ${bannerClass}">${escapeHtml(message)}</div>`);
      }

      const valvePercent = typeof thermostat.openLevel === 'number' ? Math.max(0, Math.min(100, thermostat.openLevel)) : 0;
      const batteryPct = typeof thermostat.batteryLevel === 'number' && thermostat.batteryLevel >= 0
        ? `${Math.round(thermostat.batteryLevel * 100)} %`
        : '–';
      const batteryVolt = typeof thermostat.batteryVoltage === 'number'
        ? `${formatNumber(thermostat.batteryVoltage, 2)} V`
        : '–';
      const humidityText = typeof thermostat.relativeHumidity === 'number'
        ? `<span>Luftfeuchte: <strong>${formatNumber(thermostat.relativeHumidity, 0)} %</strong></span>`
        : '';
      const modeText = MODE_LABELS[thermostat.operatingMode] || thermostat.operatingMode || '–';

      const supportsLock = thermostat.supportsChildLock !== false && thermostat.deviceFamily !== 'dnt-lw-etrv';
      const lockControlHtml = supportsLock
        ? `<label class="lock-toggle">
             <input
               type="checkbox"
               class="js-child-lock-toggle"
               data-device-id="${escapeHtml(thermostat.deviceId)}"
               ${thermostat.childLock ? 'checked' : ''}
             />
             <span>Kindersicherung ${thermostat.childLock ? 'aktiv' : 'aus'}</span>
           </label>`
        : '<span class="lock-info-muted">Modell ohne Bedientasten – keine Tastensperre nötig</span>';

      const cardStateClass =
        thermostat.deviceState === 'error'
          ? 'state-error'
          : (thermostat.deviceState === 'warning' ? 'state-warning' : '');

      return `
        <article class="thermostat-card ${cardStateClass}" data-device-id="${escapeHtml(thermostat.deviceId)}">
          <div class="card-top">
            <div>
              <h3 class="room-title">${escapeHtml(displayName)}</h3>
              <p class="room-meta">
                ${thermostat.building ? `${escapeHtml(thermostat.building)} · ` : ''}ID: ${escapeHtml(thermostat.deviceId)}
              </p>
            </div>
            <span class="model-badge">${escapeHtml(modelLabel)}</span>
          </div>

          ${banners.length > 0 ? `<div class="status-banners">${banners.join('')}</div>` : ''}

          <div class="metrics-row">
            <div class="metric-box">
              <span class="metric-label">Ist-Temp.</span>
              <span class="metric-value">${formatNumber(thermostat.temperature)} °C</span>
            </div>
            <div class="metric-box">
              <span class="metric-label">Soll-Temp.</span>
              <span class="metric-value">${formatNumber(thermostat.targetTemperature)} °C</span>
            </div>
            <div class="metric-box">
              <span class="metric-label">Ventil</span>
              <span class="metric-value">${typeof thermostat.openLevel === 'number' ? `${Math.round(thermostat.openLevel)} %` : '–'}</span>
              <div class="valve-bar-wrap">
                <div class="valve-bar-fill" style="width: ${valvePercent}%"></div>
              </div>
            </div>
          </div>

          <div class="details-strip">
            <span>Batterie: <strong>${batteryPct}</strong> (${batteryVolt})</span>
            ${humidityText}
            <span>Modus: <strong>${escapeHtml(modeText)}</strong></span>
            <span>Letzte Meldung: <strong>${escapeHtml(formatTimestamp(thermostat.dateObserved))}</strong></span>
          </div>

          <div class="control-box">
            <div class="temp-stepper">
              <button
                type="button"
                class="step-btn js-temp-step"
                data-device-id="${escapeHtml(thermostat.deviceId)}"
                data-delta="-0.5"
                aria-label="Temperatur um 0,5 Grad verringern"
              >−</button>
              <div class="temp-input-readout" id="readout-${escapeHtml(thermostat.deviceId)}">
                ${formatNumber(draftTemp)} °C
              </div>
              <button
                type="button"
                class="step-btn js-temp-step"
                data-device-id="${escapeHtml(thermostat.deviceId)}"
                data-delta="0.5"
                aria-label="Temperatur um 0,5 Grad erhöhen"
              >+</button>
            </div>

            <div class="quick-temps">
              <button type="button" class="quick-btn js-quick-temp" data-device-id="${escapeHtml(thermostat.deviceId)}" data-temp="16">Absenken 16 °C</button>
              <button type="button" class="quick-btn js-quick-temp" data-device-id="${escapeHtml(thermostat.deviceId)}" data-temp="20">Normal 20 °C</button>
              <button type="button" class="quick-btn js-quick-temp" data-device-id="${escapeHtml(thermostat.deviceId)}" data-temp="22">Komfort 22 °C</button>
            </div>

            <button
              type="button"
              class="btn btn-heat btn-block js-apply-temp"
              data-device-id="${escapeHtml(thermostat.deviceId)}"
            >
              Temperatur übernehmen
            </button>
          </div>

          <div class="card-footer-actions">
            ${lockControlHtml}
            <button
              type="button"
              class="btn btn-secondary btn-sm js-edit-room"
              data-device-id="${escapeHtml(thermostat.deviceId)}"
            >
              Raum bearbeiten
            </button>
          </div>
        </article>
      `;
    }).join('');
  }

  function renderScheduleDeviceCheckboxes() {
    const container = document.getElementById('sched-device-list');
    if (!container) {
      return;
    }

    if (appState.thermostats.length === 0) {
      container.innerHTML = '<p class="helper-text">Noch keine Thermostate vorhanden.</p>';
      return;
    }

    const previouslySelected = new Set(
      Array.from(container.querySelectorAll('input[type="checkbox"]:checked')).map((el) => el.value)
    );

    container.innerHTML = appState.thermostats.map((thermostat) => {
      const checked = previouslySelected.has(thermostat.deviceId) ? 'checked' : '';
      const label = thermostat.name ? `${thermostat.name} (${thermostat.deviceId})` : thermostat.deviceId;
      return `
        <label class="checkbox-item">
          <input type="checkbox" name="sched-devices" value="${escapeHtml(thermostat.deviceId)}" ${checked} />
          <span>${escapeHtml(label)}</span>
        </label>
      `;
    }).join('');
  }

  function renderSchedules() {
    const container = document.getElementById('schedules-list');
    if (!container) {
      return;
    }

    if (appState.schedules.length === 0) {
      container.innerHTML = '<div class="empty-state"><p>Noch keine Veranstaltungen oder Zeitpläne angelegt.</p></div>';
      return;
    }

    const deviceNameMap = new Map(appState.thermostats.map((t) => [t.deviceId, t.name || t.deviceId]));

    container.innerHTML = appState.schedules.map((sched) => {
      const isActive = sched.status === 'active';
      const statusBadge = isActive
        ? '<span class="badge badge-ok">Läuft gerade</span>'
        : (sched.status === 'completed'
            ? '<span class="badge badge-info">Abgeschlossen</span>'
            : (sched.enabled ? '<span class="badge badge-warn">Geplant</span>' : '<span class="badge badge-info">Pausiert</span>'));

      const whenText = sched.type === 'weekly'
        ? `Jeden ${(sched.weekdays || []).map((d) => WEEKDAY_NAMES[d] || d).join(', ')} · ${sched.startTime}–${sched.endTime} Uhr`
        : `${sched.date} · ${sched.startTime}–${sched.endTime} Uhr`;

      const roomsText = (sched.deviceIds || []).map((id) => deviceNameMap.get(id) || id).join(', ');

      return `
        <article class="schedule-item ${isActive ? 'is-active-event' : ''}">
          <div class="item-header">
            <div>
              <strong>${escapeHtml(sched.title)}</strong>
              <div class="helper-text">${escapeHtml(whenText)}</div>
            </div>
            ${statusBadge}
          </div>
          <div class="details-strip">
            <span>Heizen: <strong>${formatNumber(sched.eventTemperature)} °C</strong></span>
            <span>Danach absenken: <strong>${formatNumber(sched.returnTemperature)} °C</strong></span>
            <span>Räume: <strong>${escapeHtml(roomsText)}</strong></span>
          </div>
          <div class="item-actions">
            ${isActive ? `<button type="button" class="btn btn-heat btn-sm js-stop-schedule" data-id="${escapeHtml(sched.id)}">Jetzt beenden &amp; absenken</button>` : ''}
            ${sched.status !== 'completed' ? `<button type="button" class="btn btn-secondary btn-sm js-toggle-schedule" data-id="${escapeHtml(sched.id)}" data-enabled="${sched.enabled ? 'false' : 'true'}">${sched.enabled ? 'Pausieren' : 'Aktivieren'}</button>` : ''}
            <button type="button" class="btn btn-danger btn-sm js-delete-schedule" data-id="${escapeHtml(sched.id)}">Löschen</button>
          </div>
        </article>
      `;
    }).join('');
  }

  function renderErrors() {
    const container = document.getElementById('errors-list');
    if (!container) {
      return;
    }

    const filtered = appState.errors.filter((entry) => {
      if (appState.errorFilter === 'open') {
        return !entry.acknowledged;
      }
      if (appState.errorFilter === 'errors') {
        return entry.severity === 'error';
      }
      if (appState.errorFilter === 'warnings') {
        return entry.severity === 'warning';
      }
      return true;
    });

    if (filtered.length === 0) {
      container.innerHTML = '<div class="empty-state"><p>Keine Einträge für den gewählten Filter vorhanden.</p></div>';
      return;
    }

    container.innerHTML = filtered.map((entry) => {
      const severityBadge = entry.severity === 'warning'
        ? '<span class="badge badge-warn">Warnung</span>'
        : '<span class="badge badge-err">Fehler</span>';
      const ackBadge = entry.acknowledged
        ? '<span class="badge badge-ok">Geprüft</span>'
        : '';

      const rawJson = entry.rawPayload !== null && entry.rawPayload !== undefined
        ? (typeof entry.rawPayload === 'string' ? entry.rawPayload : JSON.stringify(entry.rawPayload, null, 2))
        : 'Keine Rohdaten gespeichert.';

      return `
        <article class="error-item ${entry.acknowledged ? 'is-acknowledged' : ''}">
          <div class="item-header">
            <div>
              <strong>${escapeHtml(entry.errorCode)}</strong>
              <span class="helper-text"> · ${escapeHtml(formatTimestamp(entry.timestamp))}${entry.deviceId ? ` · Gerät: ${escapeHtml(entry.deviceId)}` : ''}</span>
            </div>
            <div>${severityBadge} ${ackBadge}</div>
          </div>
          <p>${escapeHtml(entry.message)}</p>
          <details class="raw-json-box">
            <summary>Roh-Payload anzeigen</summary>
            <pre>${escapeHtml(rawJson)}</pre>
          </details>
          ${!entry.acknowledged ? `
            <div class="item-actions">
              <button type="button" class="btn btn-secondary btn-sm js-ack-error" data-id="${escapeHtml(entry.id)}">
                Als geprüft markieren
              </button>
            </div>
          ` : ''}
        </article>
      `;
    }).join('');
  }

  function renderCommandLog() {
    const container = document.getElementById('command-log-list');
    if (!container) {
      return;
    }

    if (appState.commandLog.length === 0) {
      container.innerHTML = '<div class="empty-state"><p>Es wurden noch keine Steuerbefehle gesendet.</p></div>';
      return;
    }

    const deviceNameMap = new Map(appState.thermostats.map((t) => [t.deviceId, t.name || t.deviceId]));

    container.innerHTML = appState.commandLog.map((entry) => {
      const roomName = deviceNameMap.get(entry.deviceId) || entry.deviceId;
      const sourceBadge = entry.source === 'scheduler'
        ? '<span class="badge badge-info">Zeitplan</span>'
        : '<span class="badge badge-ok">Manuell</span>';
      return `
        <article class="log-item">
          <div class="item-header">
            <div>
              <strong>${escapeHtml(roomName)}</strong>
              <span class="helper-text"> · ${escapeHtml(formatTimestamp(entry.createdAt))}</span>
            </div>
            ${sourceBadge}
          </div>
          <div class="details-strip">
            <span>Befehl: <strong>${escapeHtml(entry.summary || entry.reason || 'Steuerbefehl')}</strong></span>
            <span>F-Port: <strong>${escapeHtml(entry.fPort)}</strong></span>
            <span>Hex: <strong>${escapeHtml(entry.hexPayload)}</strong></span>
          </div>
        </article>
      `;
    }).join('');
  }

  function renderAll() {
    renderHeaderStats();
    renderBuildingFilterOptions();
    renderThermostats();
    renderScheduleDeviceCheckboxes();
    renderSchedules();
    renderErrors();
    renderCommandLog();
  }

  function switchTab(tabName) {
    appState.activeTab = tabName;
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.tab === tabName);
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      const isMatch = panel.id === `panel-${tabName}`;
      panel.hidden = !isMatch;
      panel.classList.toggle('is-active', isMatch);
    });
  }

  async function sendControlCommand(deviceId, payload) {
    try {
      const res = await apiRequest(`/api/thermostats/${encodeURIComponent(deviceId)}/control`, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      delete appState.draftTemperatures[deviceId];
      showToast(`Befehl eingereiht: ${res.command.summary}`, 'success');
      await loadOverview();
    } catch (error) {
      showToast(error.message, 'error');
    }
  }

  function openRoomModal(deviceId) {
    const thermostat = appState.thermostats.find((t) => t.deviceId === deviceId);
    if (!thermostat) {
      return;
    }
    document.getElementById('meta-device-id').value = thermostat.deviceId;
    document.getElementById('meta-name').value = thermostat.name || thermostat.deviceId;
    document.getElementById('meta-building').value = thermostat.building || '';
    document.getElementById('meta-description').value = thermostat.description || '';
    document.getElementById('meta-setback').value =
      thermostat.defaultSetbackTemperature !== undefined ? thermostat.defaultSetbackTemperature : 16;
    document.getElementById('meta-family').value = thermostat.deviceFamilyOverride || '';
    document.getElementById('room-modal').hidden = false;
  }

  function closeRoomModal() {
    document.getElementById('room-modal').hidden = true;
  }

  function bindEvents() {
    // Tabs
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // Aktualisieren & Demo-Daten
    document.getElementById('btn-refresh').addEventListener('click', loadOverview);
    document.getElementById('btn-seed-demo').addEventListener('click', async () => {
      try {
        await apiRequest('/api/demo/seed', { method: 'POST', body: '{}' });
        showToast('Beispieldaten wurden geladen.', 'success');
        await loadOverview();
      } catch (error) {
        showToast(error.message, 'error');
      }
    });

    // Filter Raeume
    document.getElementById('filter-search').addEventListener('input', (event) => {
      appState.searchQuery = event.target.value || '';
      renderThermostats();
    });
    document.getElementById('filter-building').addEventListener('change', (event) => {
      appState.buildingFilter = event.target.value || '';
      renderThermostats();
    });
    document.querySelectorAll('.pill-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        appState.roomFilter = btn.dataset.filter || 'all';
        document.querySelectorAll('.pill-btn').forEach((item) => item.classList.toggle('is-active', item === btn));
        renderThermostats();
      });
    });

    // Delegierte Aktionen auf Raumkarten
    document.getElementById('thermostats-grid').addEventListener('click', (event) => {
      const stepBtn = event.target.closest('.js-temp-step');
      if (stepBtn) {
        const deviceId = stepBtn.dataset.deviceId;
        const delta = Number(stepBtn.dataset.delta);
        const thermostat = appState.thermostats.find((t) => t.deviceId === deviceId);
        const baseTemp =
          appState.draftTemperatures[deviceId] !== undefined
            ? appState.draftTemperatures[deviceId]
            : (thermostat && typeof thermostat.targetTemperature === 'number' ? thermostat.targetTemperature : 20.0);
        const nextTemp = Math.max(5, Math.min(30, Math.round((baseTemp + delta) * 2) / 2));
        appState.draftTemperatures[deviceId] = nextTemp;
        const readout = document.getElementById(`readout-${deviceId}`);
        if (readout) {
          readout.textContent = `${formatNumber(nextTemp)} °C`;
        }
        return;
      }

      const quickBtn = event.target.closest('.js-quick-temp');
      if (quickBtn) {
        const deviceId = quickBtn.dataset.deviceId;
        const temp = Number(quickBtn.dataset.temp);
        appState.draftTemperatures[deviceId] = temp;
        const readout = document.getElementById(`readout-${deviceId}`);
        if (readout) {
          readout.textContent = `${formatNumber(temp)} °C`;
        }
        return;
      }

      const applyBtn = event.target.closest('.js-apply-temp');
      if (applyBtn) {
        const deviceId = applyBtn.dataset.deviceId;
        const thermostat = appState.thermostats.find((t) => t.deviceId === deviceId);
        const targetTemperature =
          appState.draftTemperatures[deviceId] !== undefined
            ? appState.draftTemperatures[deviceId]
            : (thermostat && typeof thermostat.targetTemperature === 'number' ? thermostat.targetTemperature : 20.0);
        sendControlCommand(deviceId, { targetTemperature });
        return;
      }

      const editBtn = event.target.closest('.js-edit-room');
      if (editBtn) {
        openRoomModal(editBtn.dataset.deviceId);
      }
    });

    document.getElementById('thermostats-grid').addEventListener('change', (event) => {
      const lockCheckbox = event.target.closest('.js-child-lock-toggle');
      if (lockCheckbox) {
        sendControlCommand(lockCheckbox.dataset.deviceId, {
          childLock: Boolean(lockCheckbox.checked)
        });
      }
    });

    // Zeitplan-Formular
    const todayIso = new Date().toISOString().slice(0, 10);
    document.getElementById('sched-date').value = todayIso;

    document.querySelectorAll('input[name="sched-type"]').forEach((radio) => {
      radio.addEventListener('change', () => {
        const isWeekly = radio.value === 'weekly' && radio.checked;
        document.getElementById('group-sched-date').hidden = isWeekly;
        document.getElementById('group-sched-weekdays').hidden = !isWeekly;
      });
    });

    document.getElementById('sched-weekdays').addEventListener('click', (event) => {
      const dayBtn = event.target.closest('.day-btn');
      if (dayBtn) {
        dayBtn.classList.toggle('is-selected');
      }
    });

    document.getElementById('btn-select-all-devices').addEventListener('click', () => {
      const checkboxes = Array.from(document.querySelectorAll('#sched-device-list input[type="checkbox"]'));
      const allChecked = checkboxes.length > 0 && checkboxes.every((cb) => cb.checked);
      checkboxes.forEach((cb) => {
        cb.checked = !allChecked;
      });
    });

    document.getElementById('schedule-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const type = document.querySelector('input[name="sched-type"]:checked').value;
      const weekdays = Array.from(document.querySelectorAll('#sched-weekdays .day-btn.is-selected')).map((btn) =>
        Number(btn.dataset.day)
      );
      const deviceIds = Array.from(
        document.querySelectorAll('#sched-device-list input[type="checkbox"]:checked')
      ).map((cb) => cb.value);

      const payload = {
        title: document.getElementById('sched-title').value,
        type,
        date: document.getElementById('sched-date').value,
        weekdays,
        startTime: document.getElementById('sched-start').value,
        endTime: document.getElementById('sched-end').value,
        eventTemperature: Number(document.getElementById('sched-event-temp').value),
        returnTemperature: Number(document.getElementById('sched-return-temp').value),
        childLockDuringEvent: document.getElementById('sched-lock-during').value,
        childLockAfterEvent: document.getElementById('sched-lock-after').value,
        deviceIds
      };

      try {
        await apiRequest('/api/schedules', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        document.getElementById('sched-title').value = '';
        showToast('Zeitplan gespeichert.', 'success');
        await loadOverview();
      } catch (error) {
        showToast(error.message, 'error');
      }
    });

    // Zeitplan-Liste Aktionen
    document.getElementById('schedules-list').addEventListener('click', async (event) => {
      const stopBtn = event.target.closest('.js-stop-schedule');
      if (stopBtn) {
        try {
          await apiRequest(`/api/schedules/${encodeURIComponent(stopBtn.dataset.id)}/stop`, {
            method: 'POST',
            body: '{}'
          });
          showToast('Veranstaltung beendet – Absenktemperatur wurde gesendet.', 'success');
          await loadOverview();
        } catch (error) {
          showToast(error.message, 'error');
        }
        return;
      }

      const toggleBtn = event.target.closest('.js-toggle-schedule');
      if (toggleBtn) {
        try {
          await apiRequest(`/api/schedules/${encodeURIComponent(toggleBtn.dataset.id)}`, {
            method: 'PUT',
            body: JSON.stringify({ enabled: toggleBtn.dataset.enabled === 'true' })
          });
          await loadOverview();
        } catch (error) {
          showToast(error.message, 'error');
        }
        return;
      }

      const deleteBtn = event.target.closest('.js-delete-schedule');
      if (deleteBtn) {
        try {
          await apiRequest(`/api/schedules/${encodeURIComponent(deleteBtn.dataset.id)}`, {
            method: 'DELETE'
          });
          showToast('Zeitplan entfernt.', 'success');
          await loadOverview();
        } catch (error) {
          showToast(error.message, 'error');
        }
      }
    });

    // Fehlerliste
    document.getElementById('error-filter').addEventListener('change', (event) => {
      appState.errorFilter = event.target.value;
      renderErrors();
    });

    document.getElementById('errors-list').addEventListener('click', async (event) => {
      const ackBtn = event.target.closest('.js-ack-error');
      if (ackBtn) {
        try {
          await apiRequest(`/api/errors/${encodeURIComponent(ackBtn.dataset.id)}/acknowledge`, {
            method: 'POST',
            body: '{}'
          });
          showToast('Eintrag als geprüft markiert.', 'success');
          await loadOverview();
        } catch (error) {
          showToast(error.message, 'error');
        }
      }
    });

    document.getElementById('btn-clear-ack-errors').addEventListener('click', async () => {
      try {
        await apiRequest('/api/errors/clear-acknowledged', { method: 'POST', body: '{}' });
        showToast('Geprüfte Einträge entfernt.', 'success');
        await loadOverview();
      } catch (error) {
        showToast(error.message, 'error');
      }
    });

    // Raum-Modal
    document.getElementById('btn-close-room-modal').addEventListener('click', closeRoomModal);
    document.getElementById('btn-cancel-room-modal').addEventListener('click', closeRoomModal);
    document.getElementById('room-modal').addEventListener('click', (event) => {
      if (event.target.id === 'room-modal') {
        closeRoomModal();
      }
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !document.getElementById('room-modal').hidden) {
        closeRoomModal();
      }
    });
    document.getElementById('room-meta-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const deviceId = document.getElementById('meta-device-id').value;
      const payload = {
        name: document.getElementById('meta-name').value.trim(),
        building: document.getElementById('meta-building').value.trim(),
        description: document.getElementById('meta-description').value.trim(),
        defaultSetbackTemperature: Number(document.getElementById('meta-setback').value),
        deviceFamilyOverride: document.getElementById('meta-family').value
      };
      try {
        await apiRequest(`/api/thermostats/${encodeURIComponent(deviceId)}/meta`, {
          method: 'PUT',
          body: JSON.stringify(payload)
        });
        closeRoomModal();
        showToast('Raumeinstellungen gespeichert.', 'success');
        await loadOverview();
      } catch (error) {
        showToast(error.message, 'error');
      }
    });
  }

  bindEvents();
  loadOverview();
  window.setInterval(loadOverview, 15000);
})();

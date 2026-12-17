/**
 * @file app.js
 * @description Logik fuer die automatische Thermostat-Uebersicht inklusive
 * Raumzuordnung (sensorPlacement), JSON-Export sowie Einzel- & Sammelsteuerung
 * (Soll-Temperatur, Frostschutz 6,0 °C, Kindersicherung) ueber POST /thermostate.
 */

(function initThermostatDashboard() {
  'use strict';

  const FROST_TEMP = 6.0;

  const state = {
    thermostats: [],
    placements: {},
    filter: 'all',
    search: '',
    editingDeviceId: null,
    selected: new Set(),
    drawerTargetIds: [],
    draftTemp: 20.0,
    draftFrost: false,
    draftChildLock: false,
    tempBeforeFrost: 20.0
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

  function hexByte(n) {
    return Math.max(0, Math.min(255, Math.round(n))).toString(16).toUpperCase().padStart(2, '0');
  }

  function supportsChildLock(item) {
    const fam = String(item.deviceFamily || '').toLowerCase();
    if (fam === 'dnt-lw-etrv') {
      return false;
    }
    if (fam === 'mclimate-vicki' || fam === 'dnt-lw-etrv-c') {
      return true;
    }
    const model = String(item.modell || '').toLowerCase();
    return model.includes('vicki') || model.includes('etrv-c');
  }

  function isFrostActive(item) {
    const soll = item.aktuell && typeof item.aktuell.sollTemperatur === 'number'
      ? item.aktuell.sollTemperatur
      : null;
    return soll !== null && soll <= FROST_TEMP;
  }

  function buildDownlinkPreview(item, temp, childLock) {
    const fam = String(item.deviceFamily || '').toLowerCase();
    if (fam === 'mclimate-vicki' || String(item.modell || '').toLowerCase().includes('vicki')) {
      let hex;
      if (Number.isInteger(temp)) {
        hex = `0E ${hexByte(temp)}`;
      } else {
        const t10 = Math.round(temp * 10);
        hex = `51 ${hexByte((t10 >> 8) & 0xff)} ${hexByte(t10 & 0xff)}`;
      }
      hex += ` 07 ${childLock ? '01' : '00'}`;
      return `fPort 1 · ${hex}`;
    }

    let hex = `0D 22 ${hexByte(Math.round(temp * 2))}`;
    if (supportsChildLock(item)) {
      hex += ` 39 ${childLock ? '03' : '01'} 3A`;
    }
    return `fPort 10 · ${hex}`;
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

  function getPlacementInfo(item) {
    const entry = state.placements[item.deviceId];
    let rawRoom = item.sensorPlacement;
    let rawSerial = item.serialNumber;

    if (typeof entry === 'string') {
      rawRoom = entry;
    } else if (entry && typeof entry === 'object') {
      if (entry.sensorPlacement !== undefined) rawRoom = entry.sensorPlacement;
      if (entry.serialNumber !== undefined) rawSerial = entry.serialNumber;
    }

    const sensorPlacement =
      typeof rawRoom === 'string' && rawRoom.trim() !== '' && rawRoom.trim() !== '-' ? rawRoom.trim() : '';
    const serialNumber =
      typeof rawSerial === 'string' && rawSerial.trim() !== '' && rawSerial.trim() !== '-' ? rawSerial.trim() : '';

    return { sensorPlacement, serialNumber };
  }

  function getPlacement(item) {
    return getPlacementInfo(item).sensorPlacement;
  }

  function formatVolt(value) {
    return `${Number(value).toFixed(2).replace('.', ',')} V`;
  }

  function getBatteryInfo(item) {
    const rawVolt = item.batterieSpannung;
    const rawLevel = item.batterieStand;
    const hasVolt = typeof rawVolt === 'number' && Number.isFinite(rawVolt);
    const hasLevel = typeof rawLevel === 'number' && Number.isFinite(rawLevel) && rawLevel >= 0;

    if (!hasVolt && !hasLevel && item.batterieSchwach !== true) {
      return null;
    }

    const family = String(item.deviceFamily || '').toLowerCase();
    const model = String(item.modell || '').toLowerCase();
    const isVicki = family === 'mclimate-vicki' || model.includes('vicki');
    const isDnt = family.startsWith('dnt-lw-etrv') || model.includes('etrv');

    const spec = isVicki
      ? {
          min: 2.7,
          max: 3.6,
          warn: 2.8,
          crit: 2.7,
          critInclusive: true,
          label: 'MClimate Vicki',
          rule: 'Wechsel empfohlen ab < 2,8 V · Leer ab ≤ 2,7 V (2,7–3,6 V)'
        }
      : {
          min: 2.2,
          max: 3.2,
          warn: 2.4,
          crit: 2.2,
          critInclusive: false,
          label: isDnt ? 'dnt LW-eTRV' : (item.modell || 'Thermostat'),
          rule: 'Vorwarnung ab < 2,4 V · Leer / Notbetrieb ab < 2,2 V (2,2–3,2 V)'
        };

    const percent = hasVolt
      ? Math.round(Math.max(0, Math.min(1, (rawVolt - spec.min) / (spec.max - spec.min))) * 100)
      : hasLevel
        ? Math.round(Math.max(0, Math.min(1, rawLevel)) * 100)
        : 0;

    const currMode = item.aktuell && item.aktuell.betriebsmodus;
    const isEmergency = isDnt && currMode === 'emergency';

    let status = 'ok';
    if (
      isEmergency ||
      (hasVolt && (spec.critInclusive ? rawVolt <= spec.crit : rawVolt < spec.crit))
    ) {
      status = 'crit';
    } else if ((hasVolt && rawVolt < spec.warn) || item.batterieSchwach === true) {
      status = 'warn';
    }

    const statusLabel =
      status === 'crit'
        ? 'Sofort tauschen'
        : status === 'warn'
          ? 'Wechsel einplanen'
          : 'In Ordnung';

    const voltPart = hasVolt ? `${formatVolt(rawVolt)} (${percent} %)` : `${percent} %`;
    const tooltipTitle = `${voltPart} · ${statusLabel}`;
    const tooltipSub = `${spec.label}: ${spec.rule}`;

    return {
      percent,
      voltage: hasVolt ? rawVolt : null,
      status,
      displayText: status === 'crit' ? 'Leer' : `${percent} %`,
      tooltipTitle,
      tooltipSub,
      titleAttr: `${tooltipTitle} — ${tooltipSub}`
    };
  }

  function renderBatteryBadge(battery) {
    if (!battery) {
      return '';
    }
    const cls =
      battery.status === 'crit'
        ? 'battery-crit'
        : battery.status === 'warn'
          ? 'battery-warn'
          : 'battery-ok';
    const fillWidth =
      battery.status === 'crit'
        ? 1.4
        : Math.max(2, Math.min(13, Math.round((battery.percent / 100) * 13 * 10) / 10));

    return `
      <span class="battery-badge ${cls}" tabindex="0" title="${escapeHtml(battery.titleAttr)}" aria-label="Batterie: ${escapeHtml(battery.titleAttr)}">
        <svg class="battery-icon" width="20" height="11" viewBox="0 0 20 11" fill="none" aria-hidden="true">
          <rect x="0.75" y="0.75" width="16.5" height="9.5" rx="2" stroke-width="1.3" class="bat-stroke"></rect>
          <rect x="18" y="3.2" width="1.7" height="4.6" rx="0.7" class="bat-fill"></rect>
          <rect x="2.5" y="2.5" width="${fillWidth}" height="6" rx="0.8" class="bat-fill"></rect>
        </svg>
        <span>${escapeHtml(battery.displayText)}</span>
        <span class="battery-tooltip" role="tooltip">
          <strong>${escapeHtml(battery.tooltipTitle)}</strong><br />
          <span>${escapeHtml(battery.tooltipSub)}</span>
        </span>
      </span>
    `;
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

    const bulkBar = document.getElementById('bulk-bar');
    if (bulkBar) {
      bulkBar.classList.toggle('is-visible', state.selected.size > 0);
      document.getElementById('bulk-count').textContent =
        state.selected.size === 1 ? '1 Thermostat ausgewählt' : `${state.selected.size} Thermostate ausgewählt`;
    }

    if (totalCount === 0) {
      tbody.innerHTML =
        '<tr><td colspan="10" class="empty-cell">Noch keine Thermostate empfangen. Sobald Uplinks eingehen, erscheinen alle Geräte hier automatisch.</td></tr>';
      return;
    }

    const query = state.search.trim().toLowerCase();
    const filtered = state.thermostats.filter((item) => {
      const { sensorPlacement: placement, serialNumber } = getPlacementInfo(item);
      const battery = getBatteryInfo(item);

      if (state.filter === 'unassigned') {
        if (placement) return false;
      } else if (state.filter === 'changed') {
        if (!item.aenderungen || !item.aenderungen.sollTemperaturGeaendert) return false;
      } else if (state.filter === 'frost') {
        if (!isFrostActive(item)) return false;
      } else if (state.filter === 'low-battery') {
        if (!battery || (battery.status !== 'warn' && battery.status !== 'crit')) return false;
      } else if (state.filter === 'vicki') {
        if (!String(item.modell || '').toLowerCase().includes('vicki')) return false;
      } else if (state.filter === 'dnt') {
        if (!String(item.modell || '').toLowerCase().includes('etrv')) return false;
      }

      if (query) {
        const haystack = `${placement} ${serialNumber} ${item.name || ''} ${item.deviceId || ''} ${item.modell || ''}`.toLowerCase();
        if (!haystack.includes(query)) return false;
      }

      return true;
    });

    if (filtered.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="10" class="empty-cell">Keine Thermostate entsprechen dem aktuellen Filter.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered
      .map((item) => {
        const curr = item.aktuell || {};
        const prev = item.vorherig || null;
        const changes = item.aenderungen || null;
        const pending = item.pendingCommand || null;
        const { sensorPlacement: placement, serialNumber } = getPlacementInfo(item);
        const isEditing = state.editingDeviceId === item.deviceId;
        const checked = state.selected.has(item.deviceId) ? 'checked' : '';

        const extraTags = [];
        if (isFrostActive(item)) {
          extraTags.push('<span class="model-tag state-tag-frost">❄ Frostschutz</span>');
        }
        if (curr.kindersicherung === true) {
          extraTags.push('<span class="model-tag state-tag-lock">🔒 Gesperrt</span>');
        }

        let changeBadge = '<span class="badge badge-first">Erster Messwert</span>';
        if (pending) {
          changeBadge = `<span class="badge badge-pending">⏳ Gesendet: ${escapeHtml(formatTemp(pending.targetTemperature))}</span>`;
        } else if (prev && changes) {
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
                placeholder="Raum (z. B. R. 5 Klasse 1 EG)"
                aria-label="Raumzuordnung für ${escapeHtml(item.deviceId)}"
              />
              <input
                type="text"
                class="placement-input placement-input-mono"
                name="serialNumber"
                value="${escapeHtml(serialNumber)}"
                placeholder="Seriennummer (z. B. 7XUN8124725GV9)"
                aria-label="Seriennummer für ${escapeHtml(item.deviceId)}"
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
                title="Raumzuordnung und Seriennummer bearbeiten"
              >${placement ? '✎ Bearbeiten' : '＋ Bearbeiten'}</button>
            </div>
          `;

        const battery = getBatteryInfo(item);
        const batteryHtml = renderBatteryBadge(battery);
        const serialPartHtml = serialNumber
          ? `
            <span class="serial-wrap">
              <span class="serial-label">SN:</span>
              <span class="serial-val">${escapeHtml(serialNumber)}</span>
            </span>
          `
          : '<span></span>';

        const serialRowHtml =
          !isEditing && (serialNumber || batteryHtml)
            ? `
              <div class="serial-row">
                ${serialPartHtml}
                ${batteryHtml}
              </div>
            `
            : '';

        const rowClass = battery && battery.status === 'crit' ? ' class="row-battery-critical"' : '';

        return `
          <tr${rowClass}>
            <td class="cell-check">
              <input type="checkbox" class="row-checkbox" data-select="${escapeHtml(item.deviceId)}" ${checked} aria-label="${escapeHtml(item.deviceId)} auswählen" />
            </td>
            <td>
              ${deviceCellTop}
              <div class="device-sub">
                <span>${escapeHtml(item.deviceId)}</span>
                <span class="model-tag">${escapeHtml(item.modell || 'unbekannt')}</span>
                ${extraTags.join('')}
              </div>
              ${serialRowHtml}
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
            <td class="cell-action">
              <button type="button" class="btn-control" data-control-device="${escapeHtml(item.deviceId)}">⚙ Steuern</button>
            </td>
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

  function updateDrawerUI() {
    const targets = state.thermostats.filter((item) => state.drawerTargetIds.includes(item.deviceId));
    if (targets.length === 0) {
      return;
    }
    const isBulk = targets.length > 1;
    const first = targets[0];

    document.getElementById('drawer-kicker').textContent = isBulk
      ? `Sammelsteuerung (${targets.length} Thermostate)`
      : 'Einzelsteuerung';
    document.getElementById('drawer-title').textContent = isBulk
      ? `${targets.length} ausgewählte Thermostate`
      : getPlacement(first) || first.deviceId;
    document.getElementById('drawer-sub').textContent = isBulk
      ? targets.map((t) => getPlacement(t) || t.deviceId).join(', ')
      : `${first.deviceId} · ${first.modell || 'unbekannt'}`;

    document.getElementById('drawer-readings').style.display = isBulk ? 'none' : 'grid';
    if (!isBulk) {
      document.getElementById('drawer-curr-ist').textContent = formatTemp(first.aktuell?.istTemperatur);
      document.getElementById('drawer-curr-soll').textContent = formatTemp(first.aktuell?.sollTemperatur);
    }

    document.getElementById('drawer-temp-display').textContent = formatTemp(state.draftTemp);
    document.getElementById('toggle-frost').checked = state.draftFrost;
    document.getElementById('drawer-temp-note').textContent = state.draftFrost
      ? `Frostschutz aktiv (${formatTemp(FROST_TEMP)})`
      : 'Schrittweite 0,5 °C';

    const anySupportsLock = targets.some((t) => supportsChildLock(t));
    const lockInput = document.getElementById('toggle-childlock');
    const lockCard = document.getElementById('childlock-card');
    const lockDesc = document.getElementById('childlock-desc');

    lockInput.disabled = !anySupportsLock;
    lockInput.checked = anySupportsLock && state.draftChildLock;
    lockCard.classList.toggle('is-disabled', !anySupportsLock);
    if (!anySupportsLock) {
      lockDesc.textContent = 'Nicht verfügbar: dnt LW-eTRV besitzt keine Bedienelemente am Gerät.';
    } else if (isBulk && targets.some((t) => !supportsChildLock(t))) {
      lockDesc.textContent = 'Wird nur an bedienbare Modelle (Vicki, dnt LW-eTRV-C) gesendet.';
    } else {
      lockDesc.textContent = 'Sperrt die manuelle Bedienung direkt am Thermostat.';
    }

    document.getElementById('drawer-downlink-preview').textContent = isBulk
      ? `${targets.length} Downlinks (automatisch pro Hersteller: Vicki fPort 1 / dnt fPort 10)`
      : buildDownlinkPreview(first, state.draftTemp, state.draftChildLock);
  }

  function openDrawer(deviceIds) {
    state.drawerTargetIds = deviceIds;
    const first = state.thermostats.find((t) => t.deviceId === deviceIds[0]);
    const currentSoll =
      first && typeof first.aktuell?.sollTemperatur === 'number' ? first.aktuell.sollTemperatur : 20.0;
    const savedBeforeFrost =
      first && typeof first.savedBeforeFrost === 'number' && first.savedBeforeFrost > FROST_TEMP
        ? first.savedBeforeFrost
        : currentSoll > FROST_TEMP
          ? currentSoll
          : 20.0;

    state.draftTemp = Math.round(currentSoll * 2) / 2;
    state.draftFrost = currentSoll <= FROST_TEMP;
    state.draftChildLock = Boolean(first && first.aktuell?.kindersicherung === true);
    state.tempBeforeFrost = savedBeforeFrost;

    updateDrawerUI();
    document.getElementById('drawer-backdrop').classList.add('is-open');
    document.getElementById('control-drawer').classList.add('is-open');
  }

  function closeDrawer() {
    document.getElementById('drawer-backdrop').classList.remove('is-open');
    document.getElementById('control-drawer').classList.remove('is-open');
    state.drawerTargetIds = [];
  }

  async function sendControlCommand() {
    if (state.drawerTargetIds.length === 0) {
      return;
    }

    const targets = state.thermostats.filter((t) => state.drawerTargetIds.includes(t.deviceId));
    const anySupportsLock = targets.some((t) => supportsChildLock(t));

    try {
      const response = await fetch(window.location.pathname, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({
          action: 'sendControl',
          deviceIds: state.drawerTargetIds,
          targetTemperature: state.draftTemp,
          frostProtection: state.draftFrost,
          childLock: anySupportsLock ? state.draftChildLock : null
        })
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = await response.json();
      const count = data.queuedCount || state.drawerTargetIds.length;
      state.selected.clear();
      document.getElementById('select-all').checked = false;
      closeDrawer();
      setBanner(
        `${count} Downlink-Befehl(e) an TTI übergeben (${formatTemp(state.draftTemp)}) – Übernahme erfolgt beim nächsten Uplink.`,
        'ok'
      );
      await loadThermostats(true);
    } catch (error) {
      setBanner(`Steuerbefehl konnte nicht gesendet werden (${error.message}).`);
    }
  }

  async function savePlacement(deviceId, sensorPlacement, serialNumber) {
    try {
      const cleanRoom = String(sensorPlacement || '').trim();
      const cleanSerial = String(serialNumber || '').trim();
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
          sensorPlacement: cleanRoom,
          serialNumber: cleanSerial
        })
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = await response.json();
      if (data.placements && typeof data.placements === 'object') {
        state.placements = data.placements;
      } else if (cleanRoom || cleanSerial) {
        state.placements[deviceId] = {
          sensorPlacement: cleanRoom && cleanRoom !== '-' ? cleanRoom : null,
          serialNumber: cleanSerial && cleanSerial !== '-' ? cleanSerial : null
        };
      } else {
        delete state.placements[deviceId];
      }

      const target = state.thermostats.find((t) => t.deviceId === deviceId);
      if (target) {
        target.sensorPlacement = cleanRoom && cleanRoom !== '-' ? cleanRoom : null;
        target.serialNumber = cleanSerial && cleanSerial !== '-' ? cleanSerial : null;
      }

      state.editingDeviceId = null;
      const parts = [];
      if (cleanRoom) parts.push(`Raum „${cleanRoom}“`);
      if (cleanSerial) parts.push(`SN „${cleanSerial}“`);
      setBanner(
        parts.length > 0
          ? `Zuordnung für ${deviceId} gespeichert (${parts.join(', ')}).`
          : `Zuordnung für ${deviceId} entfernt.`,
        'ok'
      );
      renderTable();
    } catch (error) {
      setBanner(`Zuordnung konnte nicht gespeichert werden (${error.message}).`);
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
    if ((state.editingDeviceId || state.drawerTargetIds.length > 0) && !forceRender) {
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
      if (!forceRender) {
        setBanner('');
      }
      renderTable();
    } catch (error) {
      setBanner(`Daten konnten nicht geladen werden (${error.message}). Läuft der Node-RED Flow?`);
      renderTable();
    }
  }

  function bindEvents() {
    document.getElementById('btn-refresh').addEventListener('click', () => {
      setBanner('');
      loadThermostats(true);
    });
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

    document.getElementById('select-all').addEventListener('change', (event) => {
      if (event.target.checked) {
        state.thermostats.forEach((t) => state.selected.add(t.deviceId));
      } else {
        state.selected.clear();
      }
      renderTable();
    });

    document.getElementById('btn-bulk-control').addEventListener('click', () => {
      openDrawer(Array.from(state.selected));
    });

    document.getElementById('btn-bulk-clear').addEventListener('click', () => {
      state.selected.clear();
      document.getElementById('select-all').checked = false;
      renderTable();
    });

    const tbody = document.getElementById('thermostat-tbody');
    tbody.addEventListener('change', (event) => {
      const id = event.target.dataset.select;
      if (!id) return;
      if (event.target.checked) state.selected.add(id);
      else state.selected.delete(id);
      renderTable();
    });

    tbody.addEventListener('click', (event) => {
      const controlBtn = event.target.closest('[data-control-device]');
      if (controlBtn) {
        openDrawer([controlBtn.dataset.controlDevice]);
        return;
      }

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
      if (!form) return;
      event.preventDefault();
      const deviceId = form.dataset.deviceId;
      const roomInput = form.querySelector('input[name="sensorPlacement"]');
      const serialInput = form.querySelector('input[name="serialNumber"]');
      if (deviceId && roomInput) {
        savePlacement(deviceId, roomInput.value || '', serialInput ? serialInput.value || '' : '');
      }
    });

    document.getElementById('btn-temp-minus').addEventListener('click', () => {
      state.draftTemp = Math.max(5.0, Math.round((state.draftTemp - 0.5) * 10) / 10);
      state.draftFrost = state.draftTemp <= FROST_TEMP;
      if (!state.draftFrost) state.tempBeforeFrost = state.draftTemp;
      updateDrawerUI();
    });

    document.getElementById('btn-temp-plus').addEventListener('click', () => {
      state.draftTemp = Math.min(30.0, Math.round((state.draftTemp + 0.5) * 10) / 10);
      state.draftFrost = state.draftTemp <= FROST_TEMP;
      if (!state.draftFrost) state.tempBeforeFrost = state.draftTemp;
      updateDrawerUI();
    });

    document.querySelectorAll('.btn-preset').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.draftTemp = Number(btn.dataset.preset);
        state.draftFrost = false;
        state.tempBeforeFrost = state.draftTemp;
        updateDrawerUI();
      });
    });

    document.getElementById('toggle-frost').addEventListener('change', (event) => {
      state.draftFrost = event.target.checked;
      if (state.draftFrost) {
        if (state.draftTemp > FROST_TEMP) state.tempBeforeFrost = state.draftTemp;
        state.draftTemp = FROST_TEMP;
      } else {
        state.draftTemp = state.tempBeforeFrost > FROST_TEMP ? state.tempBeforeFrost : 20.0;
      }
      updateDrawerUI();
    });

    document.getElementById('toggle-childlock').addEventListener('change', (event) => {
      state.draftChildLock = event.target.checked;
      updateDrawerUI();
    });

    document.getElementById('btn-drawer-close').addEventListener('click', closeDrawer);
    document.getElementById('btn-drawer-cancel').addEventListener('click', closeDrawer);
    document.getElementById('drawer-backdrop').addEventListener('click', closeDrawer);
    document.getElementById('btn-drawer-send').addEventListener('click', sendControlCommand);

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        if (state.drawerTargetIds.length > 0) {
          closeDrawer();
        } else if (state.editingDeviceId) {
          state.editingDeviceId = null;
          renderTable();
        }
      }
    });
  }

  bindEvents();
  loadThermostats(true);
  window.setInterval(() => loadThermostats(false), 15000);
})();

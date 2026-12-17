/**
 * @file build-flows.js
 * @description Erzeugt den fokussierten Node-RED Uplink-Empfangs-Flow (node-red/flows.json)
 * inklusive der schluesselfertigen Stellio-Gruppe ("Send to platform").
 *
 * Alle Nodes sind uebersichtlich von links nach rechts ohne kreuzende Verbindungen angeordnet.
 */

const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '../..');
const SRC_DIR = path.join(ROOT_DIR, 'src');
const EXAMPLES_DIR = path.join(ROOT_DIR, 'Projektbeschreibung', 'Beispiele');
const DEFAULT_PLACEMENTS_FILE = path.join(ROOT_DIR, 'config', 'sensor-placements.json');
const OUTPUT_FILE = path.join(ROOT_DIR, 'node-red', 'flows.json');

/**
 * Entfernt CommonJS-Importe und module.exports aus einem src/-Modul,
 * damit die Funktionen direkt in Node-RED Function-Nodes eingebettet werden koennen.
 *
 * @param {string} relativePath Relativer Pfad innerhalb von src/
 * @returns {string} Bereinigter JavaScript-Quelltext
 */
function loadCleanModuleCode(relativePath) {
  const fullPath = path.join(SRC_DIR, relativePath);
  const raw = fs.readFileSync(fullPath, 'utf8');

  return raw
    .replace(/^const\s+[\s\S]*?=\s*require\([^)]+\);\s*\n?/gm, '')
    .replace(/\nmodule\.exports\s*=\s*\{[\s\S]*?\};\s*$/m, '')
    .trim();
}

function loadJsonExample(filename, existingInjectId, fallbackValue) {
  const fullPath = path.join(EXAMPLES_DIR, filename);
  if (fs.existsSync(fullPath)) {
    return JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  }
  if (existingInjectId && fs.existsSync(OUTPUT_FILE)) {
    try {
      const existing = JSON.parse(fs.readFileSync(OUTPUT_FILE, 'utf8'));
      const node = Array.isArray(existing) ? existing.find((n) => n.id === existingInjectId) : null;
      if (node && typeof node.payload === 'string' && node.payload.trim()) {
        return JSON.parse(node.payload);
      }
    } catch (_err) {
      // Fallback unten verwenden
    }
  }
  return fallbackValue || {};
}

function loadDefaultSensorPlacements() {
  return JSON.parse(fs.readFileSync(DEFAULT_PLACEMENTS_FILE, 'utf8'));
}

function buildFlows() {
  const { buildDemoDataset } = require(path.join(SRC_DIR, 'demo', 'demoFixtures.js'));
  const demo = buildDemoDataset(new Date('2026-12-10T12:00:00.000Z'));

  const vickiPayload2 = loadJsonExample('vicki_payload_2.json', 'n-inject-vicki', demo.uplinks && demo.uplinks.vicki);
  const vickiPayload3 = loadJsonExample('vicki_payload_3.json', 'n-inject-faulty', demo.uplinks && demo.uplinks.faulty);
  const defaultSensorPlacements = loadDefaultSensorPlacements();

  const constantsCode = loadCleanModuleCode('config/constants.js');
  const errorRecordCode = loadCleanModuleCode('uplink/errorRecord.js');
  const unwrapCode = loadCleanModuleCode('uplink/unwrapTtiMessage.js');
  const detectCode = loadCleanModuleCode('uplink/detectThermostatFamily.js');
  const mapVickiCode = loadCleanModuleCode('uplink/mapVickiPayload.js');
  const mapDntCode = loadCleanModuleCode('uplink/mapDntPayload.js');
  const validateNgsiCode = loadCleanModuleCode('uplink/validateAndBuildNgsiLd.js');

  const TAB_ID = 'tab-uplink-empfang';

  // Feste IDs fuer die Uplink-Pipeline; die Stellio-Gruppe behaelt ihre Original-IDs aus stellio_flow.json
  const IDS = {
    tlsConfig: 'cfg-tti-tls',
    mqttBroker: 'cfg-tti-mqtt-broker',
    tabUplink: TAB_ID,

    cmtOverview: 'cmt-uplink-overview',
    grpInputs: 'grp-uplink-inputs',
    mqttInUplink: 'n-mqtt-in-uplink',
    injectVicki: 'n-inject-vicki',
    injectDntEtrv: 'n-inject-dnt-etrv',
    injectDntEtrvC: 'n-inject-dnt-etrv-c',
    injectFaulty: 'n-inject-faulty',

    fnUnwrapDetect: 'fn-unwrap-detect',
    swFamilyUplink: 'sw-family-uplink',
    fnMapVicki: 'fn-map-vicki',
    fnMapDnt: 'fn-map-dnt',
    fnUnknownFamily: 'fn-unknown-family',
    fnValidateMerge: 'fn-validate-merge',

    // Schluesselfertige Stellio-Gruppe aus stellio_flow.json
    grpStellio: '0355d8f45f33b64f',
    fnStellioPreparePost: '5481a9d05288841d',
    dbgStellioPost: '48d9ff0a686605bf',
    httpStellioPost: '292be7e0f0463966',
    dbgStellioResponse: 'e829f4fdf3a69987',

    // Fehlererfassung zur manuellen Einsicht
    grpErrors: 'grp-uplink-errors',
    catchUplink: 'n-catch-uplink',
    fnStoreError: 'fn-store-error-log',
    debugErrors: 'n-debug-errors',

    // Manuelle Temperatur-Abfrage (Soll- & Ist-Temperatur je Thermostat)
    grpTempOverview: 'grp-thermostat-temp-overview',
    injectGetTemps: 'n-inject-get-temps',
    injectResetTemps: 'n-inject-reset-temps',
    fnGetResetTemps: 'fn-get-reset-temps',
    debugTemps: 'n-debug-temps',

    // Raumzuordnung (sensorPlacement) beim Start laden / Datei anlegen
    grpPlacements: 'grp-sensor-placements',
    injectInitPlacements: 'n-inject-init-placements',
    fileInPlacements: 'n-file-in-placements',
    catchPlacements: 'n-catch-placements',
    fnInitPlacements: 'fn-init-placements',
    fileOutPlacements: 'n-file-out-placements'
  };

  // ============================================================================
  // Function-Node Quelltexte (Clean Code, lesbar & kommentiert)
  // ============================================================================

  const fnUnwrapDetectCode = `
${constantsCode}

${errorRecordCode}

${unwrapCode}

${detectCode}

// -----------------------------------------------------------------------------
// Schritt 1: TTI-Nachricht entpacken & Thermostat-Modell erkennen
// Ausgang 1 -> Verzweigung nach Hersteller (Vicki / dnt LW-eTRV / dnt LW-eTRV-C)
// Ausgang 2 -> Fehlerprotokoll (ungueltiges JSON, fehlendes decoded_payload etc.)
// -----------------------------------------------------------------------------
const unwrapped = unwrapTtiMessage(msg.payload);
if (!unwrapped.ok) {
  msg.errorRecord = createErrorRecord({
    severity: 'error',
    stage: unwrapped.stage || 'unwrap',
    errorCode: unwrapped.errorCode,
    message: unwrapped.errorMessage,
    deviceId: unwrapped.deviceId || null,
    rawPayload: unwrapped.rawPayload,
    details: unwrapped.details || null
  });
  return [null, msg];
}

const unwrappedData = unwrapped.data;
const metadataMap = global.get('thermostatMeta') || {};
const thermostatsMap = global.get('thermostats') || {};
const existingMeta = metadataMap[unwrappedData.deviceId] || null;
const existingThermostat = thermostatsMap[unwrappedData.deviceId] || null;

const mergedMeta = existingMeta
  ? {
      ...existingMeta,
      detectedDeviceFamily: existingThermostat ? existingThermostat.deviceFamily : undefined
    }
  : null;

const deviceFamily = detectThermostatFamily(unwrappedData, mergedMeta);

msg.unwrappedMessage = unwrappedData;
msg.deviceMetadata = mergedMeta;
msg.deviceFamily = deviceFamily;

return [msg, null];
`.trim();

  const fnMapVickiCode = `
${constantsCode}

${mapVickiCode}

// -----------------------------------------------------------------------------
// Verzweigung 1: MClimate Vicki Payload auf einheitliches Modell abbilden
// -----------------------------------------------------------------------------
const mapped = mapVickiPayload(msg.unwrappedMessage, msg.deviceMetadata || null);
msg.mappedReading = mapped.reading;
msg.mappingWarnings = mapped.warnings || [];
return msg;
`.trim();

  const fnMapDntCode = `
${constantsCode}

${mapDntCode}

// -----------------------------------------------------------------------------
// Verzweigung 2: dnt LW-eTRV / LW-eTRV-C Payload auf dasselbe Modell abbilden
// -----------------------------------------------------------------------------
const mapped = mapDntPayload(msg.unwrappedMessage, msg.deviceFamily, msg.deviceMetadata || null);
msg.mappedReading = mapped.reading;
msg.mappingWarnings = mapped.warnings || [];
return msg;
`.trim();

  const fnUnknownFamilyCode = `
${constantsCode}

${errorRecordCode}

// -----------------------------------------------------------------------------
// Unbekannter Thermostat-Typ -> zur manuellen Einsicht protokollieren
// -----------------------------------------------------------------------------
const message = msg.unwrappedMessage || {};
msg.errorRecord = createErrorRecord({
  severity: 'error',
  stage: 'detect',
  errorCode: 'UNKNOWN_DEVICE_FAMILY',
  message:
    'Thermostat "' + (message.deviceId || 'unbekannt') + '" konnte keinem bekannten Modell ' +
    '(MClimate Vicki, dnt LW-eTRV, dnt LW-eTRV-C) zugeordnet werden.',
  deviceId: message.deviceId || null,
  deviceFamily: DEVICE_FAMILIES.UNKNOWN,
  rawPayload: message.rawPayload || msg.payload,
  details: {
    fPort: message.fPort,
    versionIds: message.versionIds,
    decodedKeys: message.decodedPayload ? Object.keys(message.decodedPayload) : []
  }
});
return msg;
`.trim();

  const fnValidateMergeCode = `
${constantsCode}

${errorRecordCode}

${validateNgsiCode}

// -----------------------------------------------------------------------------
// Zusammenfuehrung: Validieren, im globalen Zustand merken & als NGSI-LD Array
// an den schluesselfertigen Stellio-Flow ("Send to platform") uebergeben.
// Ausgang 1 -> Stellio-Flow (msg.payload = [ngsiLdEntity])
// Ausgang 2 -> Fehlerprotokoll (bei unplausiblen Messwerten)
// -----------------------------------------------------------------------------
const reading = msg.mappedReading;
const rawPayload = msg.unwrappedMessage ? msg.unwrappedMessage.rawPayload : msg.payload;

// Nicht-fatale Warnungen (z. B. fehlerhafte Legacy-Range bei Vicki) dokumentieren
const warningRecords = (msg.mappingWarnings || []).map((warning) =>
  createErrorRecord({
    severity: 'warning',
    stage: 'validate',
    errorCode: warning.errorCode,
    message: warning.message,
    deviceId: reading ? reading.deviceId : null,
    deviceFamily: msg.deviceFamily || null,
    rawPayload,
    details: warning.details || null
  })
);

if (warningRecords.length > 0) {
  let errorLog = global.get('thermostatErrors') || [];
  for (const warningRecord of warningRecords) {
    errorLog = appendErrorRecord(errorLog, warningRecord);
  }
  global.set('thermostatErrors', errorLog);
}

const validation = validateNormalizedReading(reading);
if (!validation.valid) {
  msg.warningRecords = warningRecords;
  msg.errorRecord = createErrorRecord({
    severity: 'error',
    stage: 'validate',
    errorCode: validation.errorCode,
    message: validation.errorMessage,
    deviceId: reading ? reading.deviceId : null,
    deviceFamily: msg.deviceFamily || null,
    rawPayload,
    details: validation.details || null
  });
  return [null, msg];
}

const DEFAULT_SENSOR_PLACEMENTS = ${JSON.stringify(defaultSensorPlacements)};
const sensorPlacements = global.get('sensorPlacements') || DEFAULT_SENSOR_PLACEMENTS;
const rawEntry = sensorPlacements[validation.reading.deviceId];
const defaultEntry = DEFAULT_SENSOR_PLACEMENTS[validation.reading.deviceId];

function extractField(entry, key, legacyStringFallback) {
  if (typeof entry === 'string') {
    return legacyStringFallback ? entry.trim() : '';
  }
  if (entry && typeof entry === 'object' && typeof entry[key] === 'string') {
    return entry[key].trim();
  }
  return '';
}

const rawPlacement = extractField(rawEntry, 'sensorPlacement', true);
const sensorPlacement = rawPlacement && rawPlacement !== '-' ? rawPlacement : null;
const rawSerial =
  extractField(rawEntry, 'serialNumber', false) ||
  extractField(defaultEntry, 'serialNumber', false);
const serialNumber = rawSerial && rawSerial !== '-' ? rawSerial : null;

if (sensorPlacement) {
  validation.reading.sensorPlacement = sensorPlacement;
} else {
  delete validation.reading.sensorPlacement;
}

if (serialNumber) {
  validation.reading.serialNumber = serialNumber;
} else {
  delete validation.reading.serialNumber;
}

const contextDomain = env.get('STELLIO_CONTEXT_DOMAIN') || '{{ DOMAIN }}';
const ngsiLdEntity = buildNgsiLdEntity(validation.reading, { contextDomain });

// Aktuellen Zustand und vorherigen (vorletzten) Messwert pro Thermostat ablegen,
// damit Einstellungsuebernahmen direkt verglichen werden koennen.
const thermostats = global.get('thermostats') || {};
const metadataMap = global.get('thermostatMeta') || {};
const prev = thermostats[validation.reading.deviceId] || {};
const meta = metadataMap[validation.reading.deviceId] || {};

const previousReading = prev.dateObserved
  ? {
      dateObserved: prev.dateObserved,
      temperature: typeof prev.temperature === 'number' ? prev.temperature : null,
      targetTemperature: typeof prev.targetTemperature === 'number' ? prev.targetTemperature : null,
      openLevel: typeof prev.openLevel === 'number' ? prev.openLevel : null,
      childLock: typeof prev.childLock === 'boolean' ? prev.childLock : null,
      operatingMode: prev.operatingMode || null,
      openWindow: typeof prev.openWindow === 'boolean' ? prev.openWindow : null,
      frostProtectionActive: typeof prev.frostProtectionActive === 'boolean' ? prev.frostProtectionActive : null
    }
  : null;

thermostats[validation.reading.deviceId] = {
  ...prev,
  ...validation.reading,
  sensorPlacement,
  serialNumber,
  name: meta.name || prev.name || validation.reading.name || validation.reading.deviceId,
  building: meta.building || prev.building || '',
  description: meta.description || prev.description || validation.reading.description || '',
  deviceFamilyOverride: meta.deviceFamilyOverride || '',
  deviceFamily: msg.deviceFamily,
  previousReading,
  lastEntity: ngsiLdEntity
};
global.set('thermostats', thermostats);

// Schluesselfertiger Stellio-Flow erwartet das NGSI-LD Entity-Array in msg.payload
return [
  {
    payload: [ngsiLdEntity],
    deviceFamily: msg.deviceFamily,
    normalizedReading: thermostats[validation.reading.deviceId],
    ngsiLdEntity,
    warningRecords
  },
  null
];
`.trim();

  const fnStoreErrorCode = `
${constantsCode}

${errorRecordCode}

// -----------------------------------------------------------------------------
// Fehlerhafte Daten fuer manuelle Einsicht im globalen Speicher ablegen
// -----------------------------------------------------------------------------
const errInfo = msg.error || {};
const record = msg.errorRecord || createErrorRecord({
  severity: 'error',
  stage: 'validate',
  errorCode: 'UNHANDLED_FLOW_ERROR',
  message: errInfo.message || 'Unbekannter Fehler im Uplink-Flow.',
  rawPayload: msg.payload || null,
  details: errInfo.source ? { sourceNode: errInfo.source } : null
});

const existing = global.get('thermostatErrors') || [];
const updated = appendErrorRecord(existing, record, MAX_ERROR_LOG_ENTRIES);
global.set('thermostatErrors', updated);

msg.payload = record;
return msg;
`.trim();

  const fnGetResetTempsCode = `
// -----------------------------------------------------------------------------
// Manuelle Abfrage oder Zuruecksetzen der aktuellen Thermostat-Temperaturen
// (Soll-Temperatur = eingestellt am Thermostat, Ist-Temperatur = vom Sensor ermittelt)
// -----------------------------------------------------------------------------
if (msg.topic === 'reset') {
  global.set('thermostats', {});
  node.status({ fill: 'green', shape: 'dot', text: 'Temperatur-Uebersicht geleert (0)' });
  msg.payload = [];
  msg.count = 0;
  return msg;
}

const thermostatsMap = global.get('thermostats') || {};
const list = Object.values(thermostatsMap)
  .sort((a, b) => String(a.name || a.deviceId).localeCompare(String(b.name || b.deviceId), 'de'))
  .map((item) => {
    const ist = typeof item.temperature === 'number' ? item.temperature : null;
    const soll = typeof item.targetTemperature === 'number' ? item.targetTemperature : null;
    const ventil = typeof item.openLevel === 'number' ? item.openLevel : null;
    const kindersicherung = typeof item.childLock === 'boolean' ? item.childLock : null;
    const betriebsmodus = item.operatingMode || null;
    const prev = item.previousReading || null;

    const aktuell = {
      istTemperatur: ist,
      sollTemperatur: soll,
      differenz: ist !== null && soll !== null ? Math.round((ist - soll) * 100) / 100 : null,
      ventilOeffnungProzent: ventil,
      kindersicherung,
      betriebsmodus,
      zeitstempel: item.dateObserved || null
    };

    const vorherig = prev
      ? {
          istTemperatur: prev.temperature,
          sollTemperatur: prev.targetTemperature,
          ventilOeffnungProzent: prev.openLevel,
          kindersicherung: prev.childLock,
          betriebsmodus: prev.operatingMode,
          zeitstempel: prev.dateObserved
        }
      : null;

    const aenderungen = prev
      ? {
          sollTemperaturGeaendert: prev.targetTemperature !== soll,
          sollTemperaturDelta:
            soll !== null && typeof prev.targetTemperature === 'number'
              ? Math.round((soll - prev.targetTemperature) * 100) / 100
              : null,
          istTemperaturDelta:
            ist !== null && typeof prev.temperature === 'number'
              ? Math.round((ist - prev.temperature) * 100) / 100
              : null,
          kindersicherungGeaendert: prev.childLock !== kindersicherung,
          betriebsmodusGeaendert: prev.operatingMode !== betriebsmodus
        }
      : null;

    const placements = global.get('sensorPlacements') || {};
    const entry = placements[item.deviceId];
    const placement =
      typeof entry === 'string'
        ? entry
        : (entry && typeof entry === 'object' ? entry.sensorPlacement : null) || item.sensorPlacement || null;
    const serialNumber =
      (entry && typeof entry === 'object' ? entry.serialNumber : null) || item.serialNumber || null;

    return {
      deviceId: item.deviceId,
      sensorPlacement: placement,
      serialNumber,
      name: item.name || item.deviceId,
      modell: item.modelName || item.deviceFamily || 'unbekannt',
      einheit: '°C',
      aktuell,
      vorherig,
      aenderungen
    };
  });

msg.payload = list;
msg.count = list.length;

node.status({
  fill: list.length > 0 ? 'blue' : 'yellow',
  shape: list.length > 0 ? 'dot' : 'ring',
  text: list.length + ' Thermostat(e) erfasst'
});

return msg;
`.trim();

  const fnInitPlacementsCode = `
// -----------------------------------------------------------------------------
// Raum- & Seriennummern-Zuordnung (sensorPlacement & serialNumber) beim Start
// aus sensor-placements.json laden. Bestehende Dateien im alten String-Format
// werden rueckwaertskompatibel um fehlende Seriennummern ergaenzt, ohne manuell
// gepflegte Raeume zu ueberschreiben.
//
// Ausgang 1 -> (nicht genutzt, Status wird direkt gesetzt)
// Ausgang 2 -> Datei sensor-placements.json anlegen / aktualisieren (an file-Node)
// -----------------------------------------------------------------------------
const DEFAULT_PLACEMENTS = ${JSON.stringify(defaultSensorPlacements, null, 2)};

function normalizeAndMerge(rawMap) {
  const merged = {};
  let changed = false;

  // 1. Vorhandene Eintraege aus Datei normalisieren (String oder Objekt)
  for (const [deviceId, val] of Object.entries(rawMap || {})) {
    const def = DEFAULT_PLACEMENTS[deviceId] || {};
    if (typeof val === 'string') {
      const cleanRoom = val.trim() && val.trim() !== '-' ? val.trim() : null;
      merged[deviceId] = {
        sensorPlacement: cleanRoom,
        serialNumber: def.serialNumber || null
      };
      changed = true;
    } else if (val && typeof val === 'object') {
      const cleanRoom = typeof val.sensorPlacement === 'string' && val.sensorPlacement.trim() && val.sensorPlacement.trim() !== '-'
        ? val.sensorPlacement.trim()
        : null;
      const cleanSn = typeof val.serialNumber === 'string' && val.serialNumber.trim() && val.serialNumber.trim() !== '-'
        ? val.serialNumber.trim()
        : (def.serialNumber || null);
      if (!val.serialNumber && cleanSn) {
        changed = true;
      }
      if (cleanRoom || cleanSn) {
        merged[deviceId] = { sensorPlacement: cleanRoom, serialNumber: cleanSn };
      }
    }
  }

  // 2. Fehlende Sensoren aus der Start-Vorlage (z. B. neu ergaenzte Seriennummern) hinzufuegen
  for (const [deviceId, def] of Object.entries(DEFAULT_PLACEMENTS)) {
    if (!merged[deviceId]) {
      merged[deviceId] = {
        sensorPlacement: def.sensorPlacement || null,
        serialNumber: def.serialNumber || null
      };
      changed = true;
    }
  }

  const sorted = {};
  Object.keys(merged)
    .sort((a, b) => a.localeCompare(b, 'de', { numeric: true }))
    .forEach((key) => {
      sorted[key] = merged[key];
    });

  return { data: sorted, changed };
}

// Fehler beim Schreiben abfangen (z. B. schreibgeschuetztes Dateisystem) -> RAM-Fallback
if (msg.error && msg.error.source && msg.error.source.id === '${IDS.fileOutPlacements}') {
  if (!global.get('sensorPlacements')) {
    global.set('sensorPlacements', { ...DEFAULT_PLACEMENTS });
  }
  const count = Object.keys(global.get('sensorPlacements') || {}).length;
  node.status({
    fill: 'yellow',
    shape: 'ring',
    text: count + ' Sensoren (nur RAM, Datei schreibgeschuetzt)'
  });
  return [null, null];
}

// Datei existiert noch nicht (erster Start) -> Start-Vorlage laden & Datei anlegen
if (msg.error && msg.error.source && msg.error.source.id === '${IDS.fileInPlacements}') {
  const initial = { ...DEFAULT_PLACEMENTS };
  global.set('sensorPlacements', initial);
  const count = Object.keys(initial).length;
  node.status({
    fill: 'blue',
    shape: 'dot',
    text: count + ' Sensoren initialisiert (Datei wird angelegt)'
  });
  return [null, { payload: JSON.stringify(initial, null, 2) + '\\n' }];
}

// Datei erfolgreich gelesen -> JSON parsen, ggf. um Seriennummern ergaenzen und ablegen
try {
  const parsed = typeof msg.payload === 'string' ? JSON.parse(msg.payload) : msg.payload;
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const { data, changed } = normalizeAndMerge(parsed);
    global.set('sensorPlacements', data);
    const count = Object.keys(data).length;
    node.status({
      fill: 'green',
      shape: 'dot',
      text: count + ' Sensoren aus Datei geladen' + (changed ? ' (ergaenzt)' : '')
    });
    return [null, changed ? { payload: JSON.stringify(data, null, 2) + '\\n' } : null];
  }
} catch (err) {
  // Ungueltiges JSON -> mit Start-Vorlage wiederherstellen
}

const fallback = { ...DEFAULT_PLACEMENTS };
global.set('sensorPlacements', fallback);
node.status({
  fill: 'yellow',
  shape: 'dot',
  text: Object.keys(fallback).length + ' Sensoren aus Start-Vorlage geladen'
});
return [null, { payload: JSON.stringify(fallback, null, 2) + '\\n' }];
`.trim();

  // ============================================================================
  // Koordinaten-Offset fuer die schluesselfertige Stellio-Gruppe:
  // Original-Gruppe liegt bei (x=74, y=239). Wir verschieben sie sauber rechts
  // neben "Zusammenfuehrung" nach (x=1480, y=60), damit keine Linien kreuzen.
  // ============================================================================
  const stellioDx = 1480 - 74;
  const stellioDy = 60 - 239;

  const flows = [
    // Config Nodes
    {
      id: IDS.tlsConfig,
      type: 'tls-config',
      name: 'TTI TLS Konfiguration',
      cert: '',
      key: '',
      ca: '',
      certname: '',
      keyname: '',
      caname: '',
      servername: '',
      verifyservercert: true,
      alpnprotocol: ''
    },
    {
      id: IDS.mqttBroker,
      type: 'mqtt-broker',
      name: 'The Things Industries (TTI) MQTT Broker',
      broker: '${TTI_MQTT_HOST}',
      port: '${TTI_MQTT_PORT}',
      tls: IDS.tlsConfig,
      clientid: '',
      autoConnect: true,
      usetls: true,
      protocolVersion: '4',
      keepalive: '60',
      cleansession: true,
      autoUnsubscribe: true,
      birthTopic: '',
      birthQos: '0',
      birthRetain: 'false',
      birthPayload: '',
      closeTopic: '',
      closeQos: '0',
      closeRetain: 'false',
      closePayload: '',
      willTopic: '',
      willQos: '0',
      willRetain: 'false',
      willPayload: ''
    },

    // Einziger Flow-Tab: Uplink Empfang & SmartThermostat
    {
      id: IDS.tabUplink,
      type: 'tab',
      label: 'Uplink Empfang',
      disabled: false,
      info: 'Empfaengt Uplinks von The Things Industries, verzweigt nach MClimate Vicki & dnt LW-eTRV/-C, fuehrt sie im einheitlichen SmartThermostat-Modell zusammen und uebergibt an den Stellio-Flow.'
    },

    {
      id: IDS.cmtOverview,
      type: 'comment',
      z: IDS.tabUplink,
      name: '1. Empfang (TTI) -> 2. Entpacken & Typ erkennen -> 3. Verzweigung (Vicki / dnt) -> 4. Zusammenfuehrung (SmartThermostat) -> 5. Send to platform (Stellio)',
      info: '',
      x: 560,
      y: 30,
      wires: []
    },

    // Gruppe: Eingaenge (links, y=80..320)
    {
      id: IDS.grpInputs,
      type: 'group',
      z: IDS.tabUplink,
      name: 'TTI Empfang & Test-Payloads',
      style: {
        fill: '#e3f2fd',
        label: true,
        color: '#000000'
      },
      nodes: [
        IDS.mqttInUplink,
        IDS.injectVicki,
        IDS.injectDntEtrv,
        IDS.injectDntEtrvC,
        IDS.injectFaulty
      ],
      x: 34,
      y: 59,
      w: 312,
      h: 282
    },
    {
      id: IDS.mqttInUplink,
      type: 'mqtt in',
      z: IDS.tabUplink,
      g: IDS.grpInputs,
      name: 'TTI MQTT Uplink',
      topic: 'v3/+/devices/+/up',
      qos: '1',
      datatype: 'utf8',
      broker: IDS.mqttBroker,
      nl: false,
      rap: true,
      rh: 0,
      inputs: 0,
      x: 150,
      y: 100,
      wires: [[IDS.fnUnwrapDetect]]
    },
    {
      id: IDS.injectVicki,
      type: 'inject',
      z: IDS.tabUplink,
      g: IDS.grpInputs,
      name: 'Test: MClimate Vicki',
      props: [{ p: 'payload' }],
      repeat: '',
      crontab: '',
      once: false,
      onceDelay: 0.1,
      topic: '',
      payload: JSON.stringify(vickiPayload2),
      payloadType: 'json',
      x: 170,
      y: 150,
      wires: [[IDS.fnUnwrapDetect]]
    },
    {
      id: IDS.injectDntEtrv,
      type: 'inject',
      z: IDS.tabUplink,
      g: IDS.grpInputs,
      name: 'Test: dnt LW-eTRV',
      props: [{ p: 'payload' }],
      repeat: '',
      crontab: '',
      once: false,
      onceDelay: 0.1,
      topic: '',
      payload: JSON.stringify(demo.uplinks[1]),
      payloadType: 'json',
      x: 165,
      y: 200,
      wires: [[IDS.fnUnwrapDetect]]
    },
    {
      id: IDS.injectDntEtrvC,
      type: 'inject',
      z: IDS.tabUplink,
      g: IDS.grpInputs,
      name: 'Test: dnt LW-eTRV-C',
      props: [{ p: 'payload' }],
      repeat: '',
      crontab: '',
      once: false,
      onceDelay: 0.1,
      topic: '',
      payload: JSON.stringify(demo.uplinks[2]),
      payloadType: 'json',
      x: 170,
      y: 250,
      wires: [[IDS.fnUnwrapDetect]]
    },
    {
      id: IDS.injectFaulty,
      type: 'inject',
      z: IDS.tabUplink,
      g: IDS.grpInputs,
      name: 'Test: Fehlerhafter Payload',
      props: [{ p: 'payload' }],
      repeat: '',
      crontab: '',
      once: false,
      onceDelay: 0.1,
      topic: '',
      payload: JSON.stringify(vickiPayload3),
      payloadType: 'json',
      x: 185,
      y: 300,
      wires: [[IDS.fnUnwrapDetect]]
    },

    // Schritt 2: Entpacken & Typ erkennen
    {
      id: IDS.fnUnwrapDetect,
      type: 'function',
      z: IDS.tabUplink,
      name: 'TTI Entpacken & Typ erkennen',
      func: fnUnwrapDetectCode,
      outputs: 2,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 490,
      y: 180,
      wires: [
        [IDS.swFamilyUplink],
        [IDS.fnStoreError]
      ]
    },

    // Schritt 3: Verzweigung nach Thermostat-Typ
    {
      id: IDS.swFamilyUplink,
      type: 'switch',
      z: IDS.tabUplink,
      name: 'Verzweigung nach Modell',
      property: 'deviceFamily',
      propertyType: 'msg',
      rules: [
        { t: 'eq', v: 'mclimate-vicki', vt: 'str' },
        { t: 'eq', v: 'dnt-lw-etrv', vt: 'str' },
        { t: 'eq', v: 'dnt-lw-etrv-c', vt: 'str' },
        { t: 'else' }
      ],
      checkall: 'false',
      repair: false,
      outputs: 4,
      x: 750,
      y: 160,
      wires: [
        [IDS.fnMapVicki],
        [IDS.fnMapDnt],
        [IDS.fnMapDnt],
        [IDS.fnUnknownFamily]
      ]
    },

    // Branch 1: MClimate Vicki
    {
      id: IDS.fnMapVicki,
      type: 'function',
      z: IDS.tabUplink,
      name: 'MClimate Vicki -> Modell',
      func: fnMapVickiCode,
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 1020,
      y: 100,
      wires: [[IDS.fnValidateMerge]]
    },

    // Branch 2: dnt LW-eTRV / LW-eTRV-C
    {
      id: IDS.fnMapDnt,
      type: 'function',
      z: IDS.tabUplink,
      name: 'dnt LW-eTRV / -C -> Modell',
      func: fnMapDntCode,
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 1025,
      y: 160,
      wires: [[IDS.fnValidateMerge]]
    },

    // Unbekanntes Geraet
    {
      id: IDS.fnUnknownFamily,
      type: 'function',
      z: IDS.tabUplink,
      name: 'Unbekanntes Modell -> Fehler',
      func: fnUnknownFamilyCode,
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 1030,
      y: 230,
      wires: [[IDS.fnStoreError]]
    },

    // Schritt 4: Zusammenfuehrung & Validierung -> direkt in Stellio-Flow
    {
      id: IDS.fnValidateMerge,
      type: 'function',
      z: IDS.tabUplink,
      name: 'Zusammenfuehrung: SmartThermostat',
      func: fnValidateMergeCode,
      outputs: 2,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 1300,
      y: 130,
      wires: [
        [IDS.fnStellioPreparePost],
        [IDS.fnStoreError]
      ]
    },

    // Schritt 5: Schluesselfertiger Stellio-Flow (exakt aus stellio_flow.json uebernommen)
    {
      id: IDS.grpStellio,
      type: 'group',
      z: IDS.tabUplink,
      name: 'Send to platform',
      style: {
        fill: '#dbcbe7',
        label: true,
        color: '#000000'
      },
      nodes: [
        IDS.fnStellioPreparePost,
        IDS.dbgStellioPost,
        IDS.httpStellioPost,
        IDS.dbgStellioResponse
      ],
      x: 74 + stellioDx,
      y: 239 + stellioDy,
      w: 512,
      h: 142
    },
    {
      id: IDS.fnStellioPreparePost,
      type: 'function',
      z: IDS.tabUplink,
      g: IDS.grpStellio,
      name: 'Prepare POST',
      func: 'msg.url = env.get("STELLIO_API_URL") + "/ngsi-ld/v1/entityOperations/upsert?options=update";\n\nmsg.headers = {};\nmsg.headers[\'Content-Type\'] = \'application/ld+json\';\nmsg.headers[\'NGSILD-Tenant\'] = \'ds_infrastructure\';\n\nreturn msg;',
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 180 + stellioDx,
      y: 280 + stellioDy,
      wires: [
        [
          IDS.dbgStellioPost,
          IDS.httpStellioPost
        ]
      ]
    },
    {
      id: IDS.dbgStellioPost,
      type: 'debug',
      z: IDS.tabUplink,
      g: IDS.grpStellio,
      name: 'debug post',
      active: true,
      tosidebar: true,
      console: false,
      tostatus: false,
      complete: 'true',
      targetType: 'full',
      statusVal: '',
      statusType: 'auto',
      x: 470 + stellioDx,
      y: 280 + stellioDy,
      wires: []
    },
    {
      id: IDS.httpStellioPost,
      type: 'http request',
      z: IDS.tabUplink,
      g: IDS.grpStellio,
      name: 'POST to Stellio',
      method: 'POST',
      ret: 'txt',
      paytoqs: 'ignore',
      url: '',
      tls: '',
      persist: false,
      proxy: '',
      insecureHTTPParser: false,
      authType: '',
      senderr: false,
      headers: [],
      x: 200 + stellioDx,
      y: 340 + stellioDy,
      wires: [
        [
          IDS.dbgStellioResponse
        ]
      ]
    },
    {
      id: IDS.dbgStellioResponse,
      type: 'debug',
      z: IDS.tabUplink,
      g: IDS.grpStellio,
      name: 'Response',
      active: true,
      tosidebar: true,
      console: false,
      tostatus: true,
      complete: 'payload',
      targetType: 'msg',
      statusVal: '\'status: \' & msg.statusCode',
      statusType: 'jsonata',
      x: 420 + stellioDx,
      y: 340 + stellioDy,
      wires: []
    },

    // Gruppe: Fehlererfassung zur manuellen Einsicht (sauber unten angeordnet)
    {
      id: IDS.grpErrors,
      type: 'group',
      z: IDS.tabUplink,
      name: 'Fehlerhafte Daten (manuelle Einsicht)',
      style: {
        fill: '#fdecea',
        label: true,
        color: '#000000'
      },
      nodes: [
        IDS.catchUplink,
        IDS.fnStoreError,
        IDS.debugErrors
      ],
      x: 914,
      y: 299,
      w: 812,
      h: 122
    },
    {
      id: IDS.catchUplink,
      type: 'catch',
      z: IDS.tabUplink,
      g: IDS.grpErrors,
      name: 'Unerwartete Fehler',
      scope: null,
      uncaught: true,
      x: 1030,
      y: 380,
      wires: [[IDS.fnStoreError]]
    },
    {
      id: IDS.fnStoreError,
      type: 'function',
      z: IDS.tabUplink,
      g: IDS.grpErrors,
      name: 'Fehler speichern (manuelle Einsicht)',
      func: fnStoreErrorCode,
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 1300,
      y: 340,
      wires: [[IDS.debugErrors]]
    },
    {
      id: IDS.debugErrors,
      type: 'debug',
      z: IDS.tabUplink,
      g: IDS.grpErrors,
      name: 'Fehlerhafte Daten (Debug)',
      active: true,
      tosidebar: true,
      console: false,
      tostatus: true,
      complete: 'payload',
      targetType: 'msg',
      statusVal: 'payload.errorCode',
      statusType: 'msg',
      x: 1590,
      y: 340,
      wires: []
    },

    // Gruppe: Manuelle Temperatur-Abfrage (Soll- & Ist-Temperatur je Thermostat)
    {
      id: IDS.grpTempOverview,
      type: 'group',
      z: IDS.tabUplink,
      name: 'Thermostat Temperatur-Übersicht (manuelle Abfrage)',
      style: {
        fill: '#e8f5e9',
        label: true,
        color: '#000000'
      },
      nodes: [
        IDS.injectGetTemps,
        IDS.injectResetTemps,
        IDS.fnGetResetTemps,
        IDS.debugTemps
      ],
      x: 34,
      y: 369,
      w: 840,
      h: 132
    },
    {
      id: IDS.injectGetTemps,
      type: 'inject',
      z: IDS.tabUplink,
      g: IDS.grpTempOverview,
      name: '📋 Thermostat-Temperaturen anzeigen',
      props: [
        { p: 'payload' },
        { p: 'topic', vt: 'str' }
      ],
      repeat: '',
      crontab: '',
      once: false,
      onceDelay: 0.1,
      topic: 'get',
      payload: '',
      payloadType: 'date',
      x: 200,
      y: 415,
      wires: [[IDS.fnGetResetTemps]]
    },
    {
      id: IDS.injectResetTemps,
      type: 'inject',
      z: IDS.tabUplink,
      g: IDS.grpTempOverview,
      name: '🔄 Temperatur-Übersicht leeren',
      props: [
        { p: 'payload' },
        { p: 'topic', vt: 'str' }
      ],
      repeat: '',
      crontab: '',
      once: false,
      onceDelay: 0.1,
      topic: 'reset',
      payload: '',
      payloadType: 'str',
      x: 190,
      y: 465,
      wires: [[IDS.fnGetResetTemps]]
    },
    {
      id: IDS.fnGetResetTemps,
      type: 'function',
      z: IDS.tabUplink,
      g: IDS.grpTempOverview,
      name: 'Get / Reset Thermostat Temperatures',
      func: fnGetResetTempsCode,
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 490,
      y: 440,
      wires: [[IDS.debugTemps]]
    },
    {
      id: IDS.debugTemps,
      type: 'debug',
      z: IDS.tabUplink,
      g: IDS.grpTempOverview,
      name: 'debug Thermostat-Temperaturen',
      active: true,
      tosidebar: true,
      console: false,
      tostatus: true,
      complete: 'payload',
      targetType: 'msg',
      statusVal: 'count & \' Thermostate\'',
      statusType: 'jsonata',
      x: 750,
      y: 440,
      wires: []
    },

    // Gruppe: Raumzuordnung (sensorPlacement) beim Start laden / Datei anlegen
    {
      id: IDS.grpPlacements,
      type: 'group',
      z: IDS.tabUplink,
      name: 'Raumzuordnung (sensorPlacement) – sensor-placements.json laden / anlegen',
      style: {
        fill: '#e3f2fd',
        label: true,
        color: '#000000'
      },
      nodes: [
        IDS.injectInitPlacements,
        IDS.fileInPlacements,
        IDS.catchPlacements,
        IDS.fnInitPlacements,
        IDS.fileOutPlacements
      ],
      x: 914,
      y: 449,
      w: 972,
      h: 132
    },
    {
      id: IDS.injectInitPlacements,
      type: 'inject',
      z: IDS.tabUplink,
      g: IDS.grpPlacements,
      name: 'Beim Start laden',
      props: [{ p: 'payload' }],
      repeat: '',
      crontab: '',
      once: true,
      onceDelay: 0.2,
      topic: 'init-placements',
      payload: '',
      payloadType: 'date',
      x: 1040,
      y: 495,
      wires: [[IDS.fileInPlacements]]
    },
    {
      id: IDS.fileInPlacements,
      type: 'file in',
      z: IDS.tabUplink,
      g: IDS.grpPlacements,
      name: 'sensor-placements.json lesen',
      filename: 'sensor-placements.json',
      filenameType: 'str',
      format: 'utf8',
      chunk: false,
      sendError: false,
      encoding: 'utf8',
      allProps: false,
      x: 1275,
      y: 495,
      wires: [[IDS.fnInitPlacements]]
    },
    {
      id: IDS.catchPlacements,
      type: 'catch',
      z: IDS.tabUplink,
      g: IDS.grpPlacements,
      name: 'Datei fehlt / Fehler',
      scope: [IDS.fileInPlacements, IDS.fileOutPlacements],
      uncaught: false,
      x: 1265,
      y: 545,
      wires: [[IDS.fnInitPlacements]]
    },
    {
      id: IDS.fnInitPlacements,
      type: 'function',
      z: IDS.tabUplink,
      g: IDS.grpPlacements,
      name: 'Raumzuordnung initialisieren',
      func: fnInitPlacementsCode,
      outputs: 2,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 1530,
      y: 495,
      wires: [
        [],
        [IDS.fileOutPlacements]
      ]
    },
    {
      id: IDS.fileOutPlacements,
      type: 'file',
      z: IDS.tabUplink,
      g: IDS.grpPlacements,
      name: 'sensor-placements.json anlegen',
      filename: 'sensor-placements.json',
      filenameType: 'str',
      appendNewline: false,
      createDir: true,
      overwriteFile: 'true',
      encoding: 'utf8',
      x: 1785,
      y: 525,
      wires: []
    }
  ];

  fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(flows, null, 2), 'utf8');
  return flows;
}

if (require.main === module) {
  const flows = buildFlows();
  console.log(`Node-RED flows.json erfolgreich erzeugt (${flows.length} Nodes) -> ${OUTPUT_FILE}`);
}

module.exports = {
  buildFlows,
  loadCleanModuleCode
};

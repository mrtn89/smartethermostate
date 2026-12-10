/**
 * @file build-flows.js
 * @description Erzeugt die vollstaendige Node-RED Flow-Datei (node-red/flows.json) deterministisch
 * aus den Clean-Code-Modulen unter src/ und den Oberflaechen-Dateien unter src/ui/.
 */

const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '../..');
const SRC_DIR = path.join(ROOT_DIR, 'src');
const UI_DIR = path.join(SRC_DIR, 'ui');
const EXAMPLES_DIR = path.join(ROOT_DIR, 'Projektbeschreibung', 'Beispiele');
const OUTPUT_FILE = path.join(ROOT_DIR, 'node-red', 'flows.json');

/**
 * Entfernt CommonJS-Importe und module.exports aus einem src/-Modul,
 * damit die gut lesbaren Funktionen direkt in Node-RED Function-Nodes eingebettet werden koennen.
 *
 * @param {string} relativePath Relativer Pfad innerhalb von src/
 * @returns {string} Bereinigter JavaScript-Quelltext
 */
function loadCleanModuleCode(relativePath) {
  const fullPath = path.join(SRC_DIR, relativePath);
  const raw = fs.readFileSync(fullPath, 'utf8');

  return raw
    // Fuehrenden JSDoc-Dateikommentar behalten oder kompakt belassen, require()-Bloecke entfernen
    .replace(/^const\s+[\s\S]*?=\s*require\([^)]+\);\s*\n?/gm, '')
    .replace(/\nmodule\.exports\s*=\s*\{[\s\S]*?\};\s*$/m, '')
    .trim();
}

/**
 * Baut aus index.html, styles.css und app.js eine einzige eigenstaendige HTML-Seite
 * fuer den Node-RED HTTP-Endpoint GET /thermostate.
 *
 * @returns {string}
 */
function buildStandaloneUiHtml() {
  const indexHtml = fs.readFileSync(path.join(UI_DIR, 'index.html'), 'utf8');
  const stylesCss = fs.readFileSync(path.join(UI_DIR, 'styles.css'), 'utf8');
  const appJs = fs.readFileSync(path.join(UI_DIR, 'app.js'), 'utf8');

  return indexHtml
    .replace('<link rel="stylesheet" href="./styles.css" />', `<style>\n${stylesCss}\n  </style>`)
    .replace('<script src="./app.js"></script>', `<script>\n${appJs}\n  </script>`);
}

function loadJsonExample(filename) {
  const fullPath = path.join(EXAMPLES_DIR, filename);
  return JSON.parse(fs.readFileSync(fullPath, 'utf8'));
}

function buildFlows() {
  const { buildDemoDataset } = require(path.join(SRC_DIR, 'demo', 'demoFixtures.js'));
  const demo = buildDemoDataset(new Date('2026-12-10T12:00:00.000Z'));

  const vickiPayload2 = loadJsonExample('vicki_payload_2.json');
  const vickiPayload3 = loadJsonExample('vicki_payload_3.json');

  const constantsCode = loadCleanModuleCode('config/constants.js');
  const errorRecordCode = loadCleanModuleCode('uplink/errorRecord.js');
  const unwrapCode = loadCleanModuleCode('uplink/unwrapTtiMessage.js');
  const detectCode = loadCleanModuleCode('uplink/detectThermostatFamily.js');
  const mapVickiCode = loadCleanModuleCode('uplink/mapVickiPayload.js');
  const mapDntCode = loadCleanModuleCode('uplink/mapDntPayload.js');
  const validateNgsiCode = loadCleanModuleCode('uplink/validateAndBuildNgsiLd.js');
  const encodeVickiCode = loadCleanModuleCode('downlink/encodeVickiDownlink.js');
  const encodeDntCode = loadCleanModuleCode('downlink/encodeDntDownlink.js');
  const buildTtiCode = loadCleanModuleCode('downlink/buildTtiDownlinkMessage.js');
  const schedulerCode = loadCleanModuleCode('scheduler/scheduleEvaluator.js');
  const demoFixturesCode = loadCleanModuleCode('demo/demoFixtures.js');

  const standaloneHtml = buildStandaloneUiHtml();

  // Feste IDs erleichtern Versionskontrolle, Tests und Verknuepfungen
  const IDS = {
    // Config Nodes
    mqttBroker: 'cfg-tti-mqtt-broker',
    tlsConfig: 'cfg-tti-tls',

    // Tabs
    tabUplink: 'tab-uplink',
    tabDownlink: 'tab-downlink',
    tabScheduler: 'tab-scheduler',
    tabUi: 'tab-ui',

    // Tab 1: Uplink Empfang & Stellio
    cmtTab1: 'cmt-tab1-overview',
    mqttInUplink: 'n-mqtt-in-uplink',
    httpInUplink: 'n-http-in-uplink',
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
    swStellioEnabled: 'sw-stellio-enabled',
    fnPrepareStellio: 'fn-prepare-stellio',
    httpReqStellio: 'n-http-req-stellio',
    fnCheckStellio: 'fn-check-stellio',
    swHasHttpResOk: 'sw-has-http-res-ok',
    fnReplyUplinkOk: 'fn-reply-uplink-ok',
    httpResUplinkOk: 'n-http-res-uplink-ok',
    swHasHttpResErr: 'sw-has-http-res-err',
    fnReplyUplinkErr: 'fn-reply-uplink-err',
    httpResUplinkErr: 'n-http-res-uplink-err',
    catchTab1: 'n-catch-tab1',
    fnCatchTab1: 'fn-catch-tab1',
    linkOutTab1Errors: 'link-out-tab1-errors',
    debugStellio: 'n-debug-stellio',

    // Tab 2: Steuerung & Downlinks
    cmtTab2: 'cmt-tab2-overview',
    linkInDownlink: 'link-in-downlink-commands',
    fnPrepareDownlink: 'fn-prepare-downlink',
    swFamilyDownlink: 'sw-family-downlink',
    fnEncodeVicki: 'fn-encode-vicki-downlink',
    fnEncodeDnt: 'fn-encode-dnt-downlink',
    fnUnknownDownlink: 'fn-unknown-downlink',
    fnBuildTtiDownlink: 'fn-build-tti-downlink',
    mqttOutDownlink: 'n-mqtt-out-downlink',
    debugDownlink: 'n-debug-downlink',
    linkOutTab2Errors: 'link-out-tab2-errors',

    // Tab 3: Zeitsteuerung & Veranstaltungen
    cmtTab3: 'cmt-tab3-overview',
    injectSchedulerTick: 'n-inject-scheduler-tick',
    linkInEvalSchedules: 'link-in-evaluate-schedules',
    fnEvaluateSchedules: 'fn-evaluate-schedules',
    linkOutSchedulerDownlink: 'link-out-scheduler-downlink',

    // Tab 4: Hausmeister-Oberflaeche & Fehlerprotokoll
    cmtTab4: 'cmt-tab4-overview',
    httpInRoot: 'n-http-in-root',
    fnRedirectRoot: 'fn-redirect-root',
    httpResRoot: 'n-http-res-root',
    httpInUi: 'n-http-in-ui',
    fnServeUi: 'fn-serve-ui',
    httpResUi: 'n-http-res-ui',
    httpInOverview: 'n-http-in-overview',
    fnGetOverview: 'fn-get-overview',
    httpResOverview: 'n-http-res-overview',
    httpInControl: 'n-http-in-control',
    fnControlThermostat: 'fn-control-thermostat',
    httpResControl: 'n-http-res-control',
    linkOutUiDownlink: 'link-out-ui-downlink',
    httpInMeta: 'n-http-in-meta',
    fnUpdateMeta: 'fn-update-meta',
    httpResMeta: 'n-http-res-meta',
    httpInSchedulesGet: 'n-http-in-schedules-get',
    fnGetSchedules: 'fn-get-schedules',
    httpResSchedulesGet: 'n-http-res-schedules-get',
    httpInSchedulesPost: 'n-http-in-schedules-post',
    fnCreateSchedule: 'fn-create-schedule',
    httpResSchedulesPost: 'n-http-res-schedules-post',
    httpInSchedulesPut: 'n-http-in-schedules-put',
    fnUpdateSchedule: 'fn-update-schedule',
    httpResSchedulesPut: 'n-http-res-schedules-put',
    httpInSchedulesStop: 'n-http-in-schedules-stop',
    fnStopSchedule: 'fn-stop-schedule',
    httpResSchedulesStop: 'n-http-res-schedules-stop',
    httpInSchedulesDelete: 'n-http-in-schedules-delete',
    fnDeleteSchedule: 'fn-delete-schedule',
    httpResSchedulesDelete: 'n-http-res-schedules-delete',
    linkOutUiEvalSchedules: 'link-out-ui-eval-schedules',
    httpInErrorsGet: 'n-http-in-errors-get',
    fnGetErrors: 'fn-get-errors',
    httpResErrorsGet: 'n-http-res-errors-get',
    httpInErrorsAck: 'n-http-in-errors-ack',
    fnAckError: 'fn-ack-error',
    httpResErrorsAck: 'n-http-res-errors-ack',
    httpInErrorsClear: 'n-http-in-errors-clear',
    fnClearErrors: 'fn-clear-errors',
    httpResErrorsClear: 'n-http-res-errors-clear',
    httpInDemoSeed: 'n-http-in-demo-seed',
    fnSeedDemo: 'fn-seed-demo',
    httpResDemoSeed: 'n-http-res-demo-seed',
    linkInErrorLog: 'link-in-error-log',
    catchTab4: 'n-catch-tab4',
    fnStoreErrorLog: 'fn-store-error-log',
    debugErrors: 'n-debug-errors'
  };

  // ============================================================================
  // Function-Node Quelltexte (lesbarer, kommentierter Clean Code)
  // ============================================================================

  const fnUnwrapDetectCode = `
${constantsCode}

${errorRecordCode}

${unwrapCode}

${detectCode}

// -----------------------------------------------------------------------------
// Hauptverarbeitung: Entpacken der TTI-Nachricht & Erkennung der Geraetefamilie
// Ausgang 1: Gueltige Nachricht zur Weiterverarbeitung in der Verzweigung
// Ausgang 2: Fehlerhafte Nachricht fuer Fehlerprotokoll & ggf. HTTP-Fehlerantwort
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
// Verzweigung 1: MClimate Vicki Payload auf das einheitliche Modell abbilden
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
// Fehlerbehandlung: Unbekannte Geraetefamilie fuer manuelle Pruefung erfassen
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
// Zusammenfuehrung: Validierung, Zustandsspeicherung und NGSI-LD SmartThermostat
// Ausgang 1: Gueltige NGSI-LD Entitaet
// Ausgang 2: Validierungsfehler fuer das manuelle Fehlerprotokoll
// -----------------------------------------------------------------------------
const reading = msg.mappedReading;
const rawPayload = msg.unwrappedMessage ? msg.unwrappedMessage.rawPayload : msg.payload;

// Nicht-fatale Warnungen (z. B. fehlerhafte Legacy-Range bei Vicki) sofort im Protokoll festhalten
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

const contextDomain = env.get('STELLIO_CONTEXT_DOMAIN') || '{{ DOMAIN }}';
const ngsiLdEntity = buildNgsiLdEntity(validation.reading, { contextDomain });

// Persistenter Thermostat-Zustand im globalen Node-RED Kontext aktualisieren
const thermostats = global.get('thermostats') || {};
const metadataMap = global.get('thermostatMeta') || {};
const prev = thermostats[validation.reading.deviceId] || {};
const meta = metadataMap[validation.reading.deviceId] || {};
const defaultSetback = Number(env.get('DEFAULT_SETBACK_TEMPERATURE') || 16);

let pendingCommand = prev.pendingCommand || null;
if (pendingCommand && Date.parse(validation.reading.dateObserved) > Date.parse(pendingCommand.createdAt)) {
  pendingCommand = null;
}

const mergedThermostat = {
  ...prev,
  ...validation.reading,
  name: meta.name || prev.name || validation.reading.name || validation.reading.deviceId,
  building: meta.building || prev.building || '',
  description: meta.description || prev.description || validation.reading.description || '',
  defaultSetbackTemperature:
    meta.defaultSetbackTemperature !== undefined
      ? meta.defaultSetbackTemperature
      : (prev.defaultSetbackTemperature !== undefined ? prev.defaultSetbackTemperature : defaultSetback),
  deviceFamilyOverride: meta.deviceFamilyOverride || '',
  deviceFamily: msg.deviceFamily,
  pendingCommand,
  lastEntity: ngsiLdEntity
};

thermostats[validation.reading.deviceId] = mergedThermostat;
global.set('thermostats', thermostats);

msg.normalizedReading = mergedThermostat;
msg.ngsiLdEntity = ngsiLdEntity;
msg.warningRecords = warningRecords;
msg.payload = ngsiLdEntity;

return [msg, null];
`.trim();

  const fnPrepareStellioCode = `
// Bereitet den NGSI-LD Batch-Upsert gegen Stellio als frisches Nachrichtenobjekt vor
// (entkoppelt von eventuellen msg.req / msg.res Objekten aus /api/uplink)
const baseUrl = (env.get('STELLIO_BASE_URL') || '').trim().replace(/\\/+$/, '');
if (!baseUrl) {
  node.warn('STELLIO_BASE_URL ist nicht gesetzt – Stellio-Upload uebersprungen.');
  return null;
}

const bearerToken = (env.get('STELLIO_BEARER_TOKEN') || '').trim();
const headers = {
  'Content-Type': 'application/ld+json'
};

if (bearerToken) {
  headers.Authorization = 'Bearer ' + bearerToken;
}

return {
  url: baseUrl + '/ngsi-ld/v1/entityOperations/upsert?options=update',
  method: 'POST',
  headers,
  payload: [msg.ngsiLdEntity],
  normalizedReading: msg.normalizedReading,
  deviceFamily: msg.deviceFamily,
  ngsiLdEntity: msg.ngsiLdEntity
};
`.trim();

  const fnCheckStellioCode = `
${constantsCode}

${errorRecordCode}

// Prueft die HTTP-Antwort von Stellio; Fehler werden ins manuelle Fehlerprotokoll geleitet
const statusCode = Number(msg.statusCode || 0);
if (statusCode >= 200 && statusCode < 300) {
  return [msg, null];
}

msg.errorRecord = createErrorRecord({
  severity: 'error',
  stage: 'stellio',
  errorCode: 'STELLIO_HTTP_ERROR',
  message: 'Stellio Broker meldet HTTP ' + statusCode + ' beim Speichern der Entitaet.',
  deviceId: msg.normalizedReading ? msg.normalizedReading.deviceId : null,
  deviceFamily: msg.deviceFamily || null,
  rawPayload: msg.ngsiLdEntity || null,
  details: { statusCode, responseBody: msg.payload }
});

return [null, msg];
`.trim();

  const fnCatchToErrorCode = `
${constantsCode}

${errorRecordCode}

const errInfo = msg.error || {};
msg.errorRecord = createErrorRecord({
  severity: 'error',
  stage: 'stellio',
  errorCode: 'FLOW_EXCEPTION',
  message: errInfo.message || 'Unerwarteter Laufzeitfehler im Flow.',
  deviceId: msg.normalizedReading ? msg.normalizedReading.deviceId : null,
  deviceFamily: msg.deviceFamily || null,
  rawPayload: msg.payload || null,
  details: { sourceNode: errInfo.source || null }
});
return msg;
`.trim();

  // Tab 2 Functions
  const fnPrepareDownlinkCode = `
${constantsCode}

${errorRecordCode}

// Ermittelt Geraete-ID und Thermostat-Typ fuer die Verzweigung
const deviceId = msg.deviceId || (msg.payload && msg.payload.deviceId);
const thermostats = global.get('thermostats') || {};
const metadataMap = global.get('thermostatMeta') || {};
const thermostat = deviceId ? thermostats[deviceId] : null;
const meta = deviceId ? metadataMap[deviceId] || {} : {};

const deviceFamily =
  msg.deviceFamily ||
  meta.deviceFamilyOverride ||
  (thermostat ? thermostat.deviceFamily : null) ||
  DEVICE_FAMILIES.UNKNOWN;

if (!deviceId) {
  msg.errorRecord = createErrorRecord({
    severity: 'error',
    stage: 'downlink',
    errorCode: 'MISSING_DEVICE_ID',
    message: 'Downlink ohne gueltige Geraete-ID (deviceId) verworfen.',
    rawPayload: msg
  });
  return [null, msg];
}

msg.deviceId = String(deviceId).trim();
msg.deviceFamily = deviceFamily;
msg.targetTemperature = msg.targetTemperature !== undefined ? msg.targetTemperature : (msg.payload && msg.payload.targetTemperature);
msg.childLock = msg.childLock !== undefined ? msg.childLock : (msg.payload && msg.payload.childLock);
msg.commandSource = msg.source || 'manual';
msg.commandReason = msg.reason || '';

return [msg, null];
`.trim();

  const fnEncodeVickiDownlinkCode = `
${constantsCode}

${errorRecordCode}

${encodeVickiCode}

// Verzweigung 1: Downlink-Payload fuer MClimate Vicki (F-Port 1) kodieren
const encoded = encodeVickiDownlink({
  targetTemperature: msg.targetTemperature,
  childLock: msg.childLock
});

if (!encoded.ok) {
  msg.errorRecord = createErrorRecord({
    severity: 'error',
    stage: 'downlink',
    errorCode: encoded.errorCode,
    message: encoded.errorMessage,
    deviceId: msg.deviceId,
    deviceFamily: msg.deviceFamily,
    rawPayload: { targetTemperature: msg.targetTemperature, childLock: msg.childLock }
  });
  return [null, msg];
}

msg.encodedDownlink = encoded;
return [msg, null];
`.trim();

  const fnEncodeDntDownlinkCode = `
${constantsCode}

${errorRecordCode}

${encodeDntCode}

// Verzweigung 2: Downlink-Payload fuer dnt LW-eTRV / LW-eTRV-C (F-Port 10) kodieren
const encoded = encodeDntDownlink({
  deviceFamily: msg.deviceFamily,
  targetTemperature: msg.targetTemperature,
  childLock: msg.childLock
});

if (!encoded.ok) {
  msg.errorRecord = createErrorRecord({
    severity: 'error',
    stage: 'downlink',
    errorCode: encoded.errorCode,
    message: encoded.errorMessage,
    deviceId: msg.deviceId,
    deviceFamily: msg.deviceFamily,
    rawPayload: { targetTemperature: msg.targetTemperature, childLock: msg.childLock }
  });
  return [null, msg];
}

msg.encodedDownlink = encoded;
return [msg, null];
`.trim();

  const fnUnknownDownlinkCode = `
${constantsCode}

${errorRecordCode}

msg.errorRecord = createErrorRecord({
  severity: 'error',
  stage: 'downlink',
  errorCode: 'UNKNOWN_DEVICE_FAMILY',
  message:
    'Fuer Thermostat "' + msg.deviceId + '" ist kein gueltiger Geraetetyp bekannt (' + msg.deviceFamily + ').',
  deviceId: msg.deviceId,
  deviceFamily: msg.deviceFamily,
  rawPayload: { targetTemperature: msg.targetTemperature, childLock: msg.childLock }
});
return msg;
`.trim();

  const fnBuildTtiDownlinkCode = `
${constantsCode}

// Zusammenfuehrung: Baut die fertige TTI v3 MQTT-Downlink-Nachricht und protokolliert den Befehl
const encoded = msg.encodedDownlink;
const appId = (env.get('TTI_APP_ID') || 'smarte-thermostate').trim();
const tenantId = (env.get('TTI_TENANT_ID') || 'kreisstadtolpe').trim();
const mode = (env.get('TTI_DOWNLINK_MODE') || 'push').trim() === 'replace' ? 'replace' : 'push';
const createdAt = new Date().toISOString();

const topic = 'v3/' + appId + '@' + tenantId + '/devices/' + msg.deviceId + '/down/' + mode;
const ttiPayload = {
  downlinks: [
    {
      f_port: encoded.fPort,
      frm_payload: encoded.base64Payload,
      priority: 'NORMAL',
      confirmed: true
    }
  ]
};

// Falls der Befehl ueber den Scheduler kam, jetzt im globalen Protokoll & Warteschlange erfassen
if (!msg._alreadyLogged) {
  const thermostats = global.get('thermostats') || {};
  if (thermostats[msg.deviceId]) {
    thermostats[msg.deviceId] = {
      ...thermostats[msg.deviceId],
      pendingCommand: {
        summary: encoded.summary,
        hexPayload: encoded.hexPayload,
        targetTemperature: encoded.normalizedTargetTemperature,
        childLock: encoded.childLock,
        createdAt
      }
    };
    global.set('thermostats', thermostats);
  }

  const commandLog = global.get('thermostatCommandLog') || [];
  commandLog.unshift({
    id: 'cmd_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
    deviceId: msg.deviceId,
    deviceFamily: msg.deviceFamily,
    source: msg.commandSource || 'manual',
    reason: msg.commandReason || encoded.summary,
    summary: encoded.summary,
    fPort: encoded.fPort,
    hexPayload: encoded.hexPayload,
    base64Payload: encoded.base64Payload,
    topic,
    payload: ttiPayload,
    targetTemperature: encoded.normalizedTargetTemperature,
    childLock: encoded.childLock,
    createdAt
  });
  global.set('thermostatCommandLog', commandLog.slice(0, MAX_COMMAND_LOG_ENTRIES));
}

msg.topic = topic;
msg.payload = ttiPayload;
return msg;
`.trim();

  // Tab 3 Scheduler Function
  const fnEvaluateSchedulesCode = `
${constantsCode}

${schedulerCode}

// -----------------------------------------------------------------------------
// Zeitsteuerung: Prueft alle Veranstaltungen / Wochenzeitplaene in Europe/Berlin
// -----------------------------------------------------------------------------
const schedules = global.get('thermostatSchedules') || [];
const timeZone = env.get('APP_TIMEZONE') || 'Europe/Berlin';
const evaluation = evaluateSchedules(schedules, new Date(), timeZone);

global.set('thermostatSchedules', evaluation.updatedSchedules);

if (!evaluation.commandsToSend || evaluation.commandsToSend.length === 0) {
  return null;
}

// Jeden faelligen Schaltbefehl einzeln an Tab 2 (Steuerung & Downlinks) uebergeben
const messages = evaluation.commandsToSend.map((command) => ({
  ...command,
  payload: command
}));

return [messages];
`.trim();

  // Tab 4 Functions
  const fnGetOverviewCode = `
${constantsCode}

${schedulerCode}

const thermostatsMap = global.get('thermostats') || {};
const schedules = global.get('thermostatSchedules') || [];
const errors = global.get('thermostatErrors') || [];
const commandLog = global.get('thermostatCommandLog') || [];
const timeZone = env.get('APP_TIMEZONE') || 'Europe/Berlin';
const stellioEnabled = env.get('STELLIO_ENABLED') === 'true';
const defaultSetbackTemperature = Number(env.get('DEFAULT_SETBACK_TEMPERATURE') || 16);
const nowParts = getLocalDateTimeParts(new Date(), timeZone);

const thermostats = Object.values(thermostatsMap).sort((a, b) =>
  String(a.name || a.deviceId).localeCompare(String(b.name || b.deviceId), 'de')
);

msg.statusCode = 200;
msg.headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
msg.payload = {
  ok: true,
  thermostats,
  schedules,
  errors,
  commandLog,
  meta: {
    serverTimeIso: new Date().toISOString(),
    localDate: nowParts.date,
    localTime: nowParts.time,
    timeZone,
    stellioEnabled,
    defaultSetbackTemperature,
    stats: {
      thermostatCount: thermostats.length,
      warningCount: thermostats.filter((t) => t.deviceState !== 'ok' || t.lowBattery).length,
      activeScheduleCount: schedules.filter((s) => s.status === 'active').length,
      openErrorCount: errors.filter((e) => !e.acknowledged).length
    }
  }
};
return msg;
`.trim();

  const fnControlThermostatCode = `
${constantsCode}

${encodeVickiCode}

${encodeDntCode}

${buildTtiCode}

// -----------------------------------------------------------------------------
// Direkte Einzelsteuerung ueber die Hausmeister-Oberflaeche
// Ausgang 1: HTTP-Antwort an den Browser
// Ausgang 2: Steuerbefehl an Tab 2 (MQTT Downlink an TTI)
// -----------------------------------------------------------------------------
const deviceId = msg.req && msg.req.params ? decodeURIComponent(msg.req.params.deviceId) : '';
const body = typeof msg.payload === 'string' ? JSON.parse(msg.payload || '{}') : (msg.payload || {});
const thermostats = global.get('thermostats') || {};
const metadataMap = global.get('thermostatMeta') || {};
const thermostat = thermostats[deviceId];
const meta = metadataMap[deviceId] || {};
const deviceFamily = meta.deviceFamilyOverride || (thermostat && thermostat.deviceFamily);

if (!thermostat && !deviceFamily) {
  msg.statusCode = 404;
  msg.payload = { ok: false, errorCode: 'THERMOSTAT_NOT_FOUND', errorMessage: 'Thermostat "' + deviceId + '" nicht gefunden.' };
  return [msg, null];
}

const built = buildTtiDownlinkMessage({
  deviceId,
  deviceFamily,
  targetTemperature: body.targetTemperature,
  childLock: body.childLock,
  tenantId: env.get('TTI_TENANT_ID') || 'kreisstadtolpe',
  appId: env.get('TTI_APP_ID') || 'smarte-thermostate',
  mode: env.get('TTI_DOWNLINK_MODE') || 'push',
  confirmed: true
});

if (!built.ok) {
  msg.statusCode = 400;
  msg.payload = { ok: false, errorCode: built.errorCode, errorMessage: built.errorMessage };
  return [msg, null];
}

const commandEntry = {
  id: 'cmd_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
  deviceId,
  deviceFamily,
  source: body.source || 'manual',
  reason: body.reason || built.summary,
  summary: built.summary,
  fPort: built.fPort,
  hexPayload: built.hexPayload,
  base64Payload: built.base64Payload,
  topic: built.topic,
  payload: built.payload,
  targetTemperature: built.normalizedTargetTemperature,
  childLock: built.childLock,
  createdAt: built.createdAt
};

const commandLog = global.get('thermostatCommandLog') || [];
commandLog.unshift(commandEntry);
global.set('thermostatCommandLog', commandLog.slice(0, MAX_COMMAND_LOG_ENTRIES));

if (thermostats[deviceId]) {
  thermostats[deviceId] = {
    ...thermostats[deviceId],
    pendingCommand: {
      summary: built.summary,
      hexPayload: built.hexPayload,
      targetTemperature: built.normalizedTargetTemperature,
      childLock: built.childLock,
      createdAt: built.createdAt
    }
  };
  global.set('thermostats', thermostats);
}

const httpReply = {
  ...msg,
  statusCode: 200,
  payload: { ok: true, command: commandEntry, thermostat: thermostats[deviceId] || null }
};

const downlinkDispatch = {
  deviceId,
  deviceFamily,
  targetTemperature: body.targetTemperature,
  childLock: body.childLock,
  source: body.source || 'manual',
  reason: body.reason || built.summary,
  _alreadyLogged: true
};

return [httpReply, downlinkDispatch];
`.trim();

  const fnUpdateMetaCode = `
const deviceId = msg.req && msg.req.params ? decodeURIComponent(msg.req.params.deviceId) : '';
const body = typeof msg.payload === 'string' ? JSON.parse(msg.payload || '{}') : (msg.payload || {});
const metadataMap = global.get('thermostatMeta') || {};
const thermostats = global.get('thermostats') || {};
const prevMeta = metadataMap[deviceId] || {};
const defaultSetback = Number(env.get('DEFAULT_SETBACK_TEMPERATURE') || 16);

const nextMeta = {
  name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : (prevMeta.name || deviceId),
  building: typeof body.building === 'string' ? body.building.trim() : (prevMeta.building || ''),
  description: typeof body.description === 'string' ? body.description.trim() : (prevMeta.description || ''),
  defaultSetbackTemperature:
    body.defaultSetbackTemperature !== undefined && Number.isFinite(Number(body.defaultSetbackTemperature))
      ? Number(body.defaultSetbackTemperature)
      : (prevMeta.defaultSetbackTemperature ?? defaultSetback),
  deviceFamilyOverride: typeof body.deviceFamilyOverride === 'string' ? body.deviceFamilyOverride.trim() : ''
};

metadataMap[deviceId] = nextMeta;
global.set('thermostatMeta', metadataMap);

if (thermostats[deviceId]) {
  const updated = { ...thermostats[deviceId], ...nextMeta };
  if (nextMeta.deviceFamilyOverride) {
    updated.deviceFamily = nextMeta.deviceFamilyOverride;
    updated.supportsChildLock = nextMeta.deviceFamilyOverride !== 'dnt-lw-etrv';
  }
  thermostats[deviceId] = updated;
  global.set('thermostats', thermostats);
}

msg.statusCode = 200;
msg.payload = { ok: true, thermostat: thermostats[deviceId] || { deviceId, ...nextMeta } };
return msg;
`.trim();

  const fnCreateScheduleCode = `
${constantsCode}

${schedulerCode}

const body = typeof msg.payload === 'string' ? JSON.parse(msg.payload || '{}') : (msg.payload || {});
const validated = validateScheduleInput(body);
if (!validated.ok) {
  msg.statusCode = 400;
  msg.payload = validated;
  return [msg, null];
}

const schedules = global.get('thermostatSchedules') || [];
schedules.unshift(validated.schedule);
global.set('thermostatSchedules', schedules);

msg.statusCode = 201;
msg.payload = { ok: true, schedule: validated.schedule };
return [msg, { payload: { trigger: 'created', scheduleId: validated.schedule.id } }];
`.trim();

  const fnUpdateScheduleCode = `
${constantsCode}

${schedulerCode}

const scheduleId = msg.req && msg.req.params ? decodeURIComponent(msg.req.params.scheduleId) : '';
const body = typeof msg.payload === 'string' ? JSON.parse(msg.payload || '{}') : (msg.payload || {});
const schedules = global.get('thermostatSchedules') || [];
const idx = schedules.findIndex((s) => s.id === scheduleId);

if (idx === -1) {
  msg.statusCode = 404;
  msg.payload = { ok: false, errorCode: 'SCHEDULE_NOT_FOUND', errorMessage: 'Zeitplan nicht gefunden.' };
  return [msg, null];
}

const validated = validateScheduleInput({ ...schedules[idx], ...body, id: scheduleId });
if (!validated.ok) {
  msg.statusCode = 400;
  msg.payload = validated;
  return [msg, null];
}

schedules[idx] = validated.schedule;
global.set('thermostatSchedules', schedules);

msg.statusCode = 200;
msg.payload = { ok: true, schedule: validated.schedule };
return [msg, { payload: { trigger: 'updated', scheduleId } }];
`.trim();

  const fnStopScheduleCode = `
${constantsCode}

${schedulerCode}

const scheduleId = msg.req && msg.req.params ? decodeURIComponent(msg.req.params.scheduleId) : '';
const schedules = global.get('thermostatSchedules') || [];
const idx = schedules.findIndex((s) => s.id === scheduleId);

if (idx === -1) {
  msg.statusCode = 404;
  msg.payload = { ok: false, errorCode: 'SCHEDULE_NOT_FOUND', errorMessage: 'Zeitplan nicht gefunden.' };
  return [msg, null];
}

const timeZone = env.get('APP_TIMEZONE') || 'Europe/Berlin';
const stopped = stopScheduleImmediately(schedules[idx], new Date().toISOString(), timeZone);
schedules[idx] = stopped.updatedSchedule;
global.set('thermostatSchedules', schedules);

const httpReply = {
  ...msg,
  statusCode: 200,
  payload: { ok: true, schedule: stopped.updatedSchedule }
};

const downlinkMessages = stopped.commandsToSend.map((cmd) => ({ ...cmd, payload: cmd }));
return [httpReply, downlinkMessages];
`.trim();

  const fnDeleteScheduleCode = `
const scheduleId = msg.req && msg.req.params ? decodeURIComponent(msg.req.params.scheduleId) : '';
const schedules = global.get('thermostatSchedules') || [];
const idx = schedules.findIndex((s) => s.id === scheduleId);
if (idx === -1) {
  msg.statusCode = 404;
  msg.payload = { ok: false, errorCode: 'SCHEDULE_NOT_FOUND', errorMessage: 'Zeitplan nicht gefunden.' };
  return msg;
}
schedules.splice(idx, 1);
global.set('thermostatSchedules', schedules);
msg.statusCode = 200;
msg.payload = { ok: true };
return msg;
`.trim();

  const fnAckErrorCode = `
const errorId = msg.req && msg.req.params ? decodeURIComponent(msg.req.params.errorId) : '';
const errors = global.get('thermostatErrors') || [];
const entry = errors.find((item) => item.id === errorId);
if (!entry) {
  msg.statusCode = 404;
  msg.payload = { ok: false, errorCode: 'ERROR_NOT_FOUND', errorMessage: 'Fehlereintrag nicht gefunden.' };
  return msg;
}
entry.acknowledged = true;
entry.acknowledgedAt = new Date().toISOString();
global.set('thermostatErrors', errors);
msg.statusCode = 200;
msg.payload = { ok: true, error: entry };
return msg;
`.trim();

  const fnClearErrorsCode = `
const errors = global.get('thermostatErrors') || [];
const remaining = errors.filter((item) => !item.acknowledged);
global.set('thermostatErrors', remaining);
msg.statusCode = 200;
msg.payload = { ok: true, remaining: remaining.length };
return msg;
`.trim();

  const fnSeedDemoCode = `
${constantsCode}

${errorRecordCode}

${unwrapCode}

${detectCode}

${mapVickiCode}

${mapDntCode}

${validateNgsiCode}

${demoFixturesCode}

// Befuellt den globalen Speicher mit Demo-Thermostaten, Zeitplan und Fehlerbeispielen
const demo = buildDemoDataset(new Date());
const metadataMap = global.get('thermostatMeta') || {};
const thermostats = global.get('thermostats') || {};
let errors = global.get('thermostatErrors') || [];
const schedules = global.get('thermostatSchedules') || [];
const contextDomain = env.get('STELLIO_CONTEXT_DOMAIN') || '{{ DOMAIN }}';

for (const [devId, meta] of Object.entries(demo.metadataByDevice)) {
  metadataMap[devId] = { ...(metadataMap[devId] || {}), ...meta };
}

for (const rawUplink of [...demo.uplinks, ...demo.faultyPayloads]) {
  const unwrapped = unwrapTtiMessage(rawUplink);
  if (!unwrapped.ok) {
    errors = appendErrorRecord(errors, createErrorRecord({
      severity: 'error',
      stage: unwrapped.stage || 'unwrap',
      errorCode: unwrapped.errorCode,
      message: unwrapped.errorMessage,
      deviceId: unwrapped.deviceId || null,
      rawPayload: unwrapped.rawPayload
    }));
    continue;
  }

  const family = detectThermostatFamily(unwrapped.data, metadataMap[unwrapped.data.deviceId] || null);
  const mapped = family === DEVICE_FAMILIES.MCLIMATE_VICKI
    ? mapVickiPayload(unwrapped.data, metadataMap[unwrapped.data.deviceId] || null)
    : mapDntPayload(unwrapped.data, family, metadataMap[unwrapped.data.deviceId] || null);

  const validation = validateNormalizedReading(mapped.reading);
  if (!validation.valid) {
    errors = appendErrorRecord(errors, createErrorRecord({
      severity: 'error',
      stage: 'validate',
      errorCode: validation.errorCode,
      message: validation.errorMessage,
      deviceId: mapped.reading.deviceId,
      deviceFamily: family,
      rawPayload: unwrapped.data.rawPayload,
      details: validation.details || null
    }));
    continue;
  }

  const entity = buildNgsiLdEntity(validation.reading, { contextDomain });
  const meta = metadataMap[validation.reading.deviceId] || {};
  thermostats[validation.reading.deviceId] = {
    ...(thermostats[validation.reading.deviceId] || {}),
    ...validation.reading,
    ...meta,
    deviceFamily: family,
    lastEntity: entity
  };
}

for (const sampleSched of demo.sampleSchedules) {
  if (!schedules.some((existing) => existing.id === sampleSched.id)) {
    schedules.push(sampleSched);
  }
}

global.set('thermostatMeta', metadataMap);
global.set('thermostats', thermostats);
global.set('thermostatErrors', errors);
global.set('thermostatSchedules', schedules);

msg.statusCode = 200;
msg.payload = { ok: true, count: Object.keys(thermostats).length };
return msg;
`.trim();

  const fnStoreErrorLogCode = `
${constantsCode}

${errorRecordCode}

// Zentrale Ablage aller fehlerhaften Daten zur manuellen Einsicht (max. 500 Eintraege)
const record = msg.errorRecord || createErrorRecord({
  severity: 'error',
  stage: 'validate',
  errorCode: 'UNHANDLED_ERROR',
  message: (msg.error && msg.error.message) || 'Unbekannter Fehler im Flow.',
  rawPayload: msg.payload || null
});

const existing = global.get('thermostatErrors') || [];
const updated = appendErrorRecord(existing, record, MAX_ERROR_LOG_ENTRIES);
global.set('thermostatErrors', updated);

msg.payload = record;
return msg;
`.trim();

  const fnServeUiCode = `
msg.statusCode = 200;
msg.headers = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-cache'
};
msg.payload = ${JSON.stringify(standaloneHtml)};
return msg;
`.trim();

  // ============================================================================
  // Flow-Definition zusammenbauen
  // ============================================================================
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

    // Tabs
    {
      id: IDS.tabUplink,
      type: 'tab',
      label: '1. Uplink Empfang & Stellio',
      disabled: false,
      info: 'Empfaengt Uplinks von The Things Industries, verzweigt nach Vicki & dnt LW-eTRV/-C, fuehrt sie im SmartThermostat-Modell zusammen und sendet sie an Stellio.'
    },
    {
      id: IDS.tabDownlink,
      type: 'tab',
      label: '2. Steuerung & Downlinks',
      disabled: false,
      info: 'Kodiert Steuerbefehle (Temperatur & Kindersicherung) abhaengig vom Thermostat-Typ und sendet sie ueber TTI MQTT.'
    },
    {
      id: IDS.tabScheduler,
      type: 'tab',
      label: '3. Zeitsteuerung & Veranstaltungen',
      disabled: false,
      info: 'Wertet Veranstaltungen und Wochenzeitplaene minutengenau in Europe/Berlin aus und loest Aufheiz- sowie Absenkbefehle aus.'
    },
    {
      id: IDS.tabUi,
      type: 'tab',
      label: '4. Hausmeister-Oberfläche & Fehlerprotokoll',
      disabled: false,
      info: 'Stellt die einfache Web-Oberflaeche unter /thermostate sowie alle REST-Endpunkte und das Fehlerprotokoll bereit.'
    },

    // =========================================================================
    // TAB 1: UPLINK EMPFANG & STELLIO
    // =========================================================================
    {
      id: IDS.cmtTab1,
      type: 'comment',
      z: IDS.tabUplink,
      name: 'TTI Uplinks -> Entpacken -> Verzweigung (Vicki vs. dnt) -> Zusammenfuehrung SmartThermostat -> Stellio / Fehlerprotokoll',
      info: '',
      x: 430,
      y: 40,
      wires: []
    },
    {
      id: IDS.mqttInUplink,
      type: 'mqtt in',
      z: IDS.tabUplink,
      name: 'TTI MQTT Uplink',
      topic: 'v3/${TTI_APP_ID}@${TTI_TENANT_ID}/devices/+/up',
      qos: '1',
      datatype: 'utf8',
      broker: IDS.mqttBroker,
      nl: false,
      rap: true,
      rh: 0,
      inputs: 0,
      x: 130,
      y: 120,
      wires: [[IDS.fnUnwrapDetect]]
    },
    {
      id: IDS.httpInUplink,
      type: 'http in',
      z: IDS.tabUplink,
      name: 'POST /api/uplink (Webhook / Test)',
      url: '/api/uplink',
      method: 'post',
      upload: false,
      swaggerDoc: '',
      x: 170,
      y: 180,
      wires: [[IDS.fnUnwrapDetect]]
    },
    {
      id: IDS.injectVicki,
      type: 'inject',
      z: IDS.tabUplink,
      name: 'Test: Vicki Payload (vicki_payload_2)',
      props: [{ p: 'payload' }],
      repeat: '',
      crontab: '',
      once: false,
      onceDelay: 0.1,
      topic: '',
      payload: JSON.stringify(vickiPayload2),
      payloadType: 'json',
      x: 180,
      y: 260,
      wires: [[IDS.fnUnwrapDetect]]
    },
    {
      id: IDS.injectDntEtrv,
      type: 'inject',
      z: IDS.tabUplink,
      name: 'Test: dnt LW-eTRV Payload',
      props: [{ p: 'payload' }],
      repeat: '',
      crontab: '',
      once: false,
      onceDelay: 0.1,
      topic: '',
      payload: JSON.stringify(demo.uplinks[1]),
      payloadType: 'json',
      x: 160,
      y: 310,
      wires: [[IDS.fnUnwrapDetect]]
    },
    {
      id: IDS.injectDntEtrvC,
      type: 'inject',
      z: IDS.tabUplink,
      name: 'Test: dnt LW-eTRV-C Payload',
      props: [{ p: 'payload' }],
      repeat: '',
      crontab: '',
      once: false,
      onceDelay: 0.1,
      topic: '',
      payload: JSON.stringify(demo.uplinks[2]),
      payloadType: 'json',
      x: 165,
      y: 360,
      wires: [[IDS.fnUnwrapDetect]]
    },
    {
      id: IDS.injectFaulty,
      type: 'inject',
      z: IDS.tabUplink,
      name: 'Test: Fehlerhafter Payload (vicki_payload_3)',
      props: [{ p: 'payload' }],
      repeat: '',
      crontab: '',
      once: false,
      onceDelay: 0.1,
      topic: '',
      payload: JSON.stringify(vickiPayload3),
      payloadType: 'json',
      x: 195,
      y: 410,
      wires: [[IDS.fnUnwrapDetect]]
    },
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
      x: 470,
      y: 200,
      wires: [
        [IDS.swFamilyUplink],
        [IDS.linkOutTab1Errors, IDS.swHasHttpResErr]
      ]
    },
    {
      id: IDS.swFamilyUplink,
      type: 'switch',
      z: IDS.tabUplink,
      name: 'Verzweigung nach Thermostat-Typ',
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
      y: 180,
      wires: [
        [IDS.fnMapVicki],
        [IDS.fnMapDnt],
        [IDS.fnMapDnt],
        [IDS.fnUnknownFamily]
      ]
    },
    {
      id: IDS.fnMapVicki,
      type: 'function',
      z: IDS.tabUplink,
      name: 'Branch 1: MClimate Vicki Mapping',
      func: fnMapVickiCode,
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 1050,
      y: 120,
      wires: [[IDS.fnValidateMerge]]
    },
    {
      id: IDS.fnMapDnt,
      type: 'function',
      z: IDS.tabUplink,
      name: 'Branch 2: dnt LW-eTRV / -C Mapping',
      func: fnMapDntCode,
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 1060,
      y: 180,
      wires: [[IDS.fnValidateMerge]]
    },
    {
      id: IDS.fnUnknownFamily,
      type: 'function',
      z: IDS.tabUplink,
      name: 'Unbekanntes Geraet protokollieren',
      func: fnUnknownFamilyCode,
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 1050,
      y: 250,
      wires: [[IDS.linkOutTab1Errors, IDS.swHasHttpResErr]]
    },
    {
      id: IDS.fnValidateMerge,
      type: 'function',
      z: IDS.tabUplink,
      name: 'Zusammenfuehrung: Validieren & NGSI-LD SmartThermostat',
      func: fnValidateMergeCode,
      outputs: 2,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 1380,
      y: 150,
      wires: [
        [IDS.swStellioEnabled, IDS.swHasHttpResOk, IDS.debugStellio],
        [IDS.linkOutTab1Errors, IDS.swHasHttpResErr]
      ]
    },
    {
      id: IDS.swStellioEnabled,
      type: 'switch',
      z: IDS.tabUplink,
      name: 'STELLIO_ENABLED == true?',
      property: 'STELLIO_ENABLED',
      propertyType: 'env',
      rules: [{ t: 'eq', v: 'true', vt: 'str' }],
      checkall: 'true',
      repair: false,
      outputs: 1,
      x: 1710,
      y: 120,
      wires: [[IDS.fnPrepareStellio]]
    },
    {
      id: IDS.fnPrepareStellio,
      type: 'function',
      z: IDS.tabUplink,
      name: 'Stellio Batch-Upsert vorbereiten',
      func: fnPrepareStellioCode,
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 1980,
      y: 120,
      wires: [[IDS.httpReqStellio]]
    },
    {
      id: IDS.httpReqStellio,
      type: 'http request',
      z: IDS.tabUplink,
      name: 'Stellio Upsert POST',
      method: 'use',
      ret: 'obj',
      paytoqs: 'ignore',
      url: '',
      tls: '',
      persist: false,
      proxy: '',
      insecureHTTPParser: false,
      authType: '',
      senderr: false,
      headers: [],
      x: 2220,
      y: 120,
      wires: [[IDS.fnCheckStellio]]
    },
    {
      id: IDS.fnCheckStellio,
      type: 'function',
      z: IDS.tabUplink,
      name: 'Stellio Antwort pruefen',
      func: fnCheckStellioCode,
      outputs: 2,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 2440,
      y: 120,
      wires: [[], [IDS.linkOutTab1Errors]]
    },
    {
      id: IDS.debugStellio,
      type: 'debug',
      z: IDS.tabUplink,
      name: 'NGSI-LD SmartThermostat Debug',
      active: false,
      tosidebar: true,
      console: false,
      tostatus: false,
      complete: 'ngsiLdEntity',
      targetType: 'msg',
      statusVal: '',
      statusType: 'auto',
      x: 1730,
      y: 60,
      wires: []
    },
    {
      id: IDS.swHasHttpResOk,
      type: 'switch',
      z: IDS.tabUplink,
      name: 'HTTP-Antwort erforderlich (OK)?',
      property: 'res',
      propertyType: 'msg',
      rules: [{ t: 'nnull' }],
      checkall: 'true',
      repair: false,
      outputs: 1,
      x: 1720,
      y: 200,
      wires: [[IDS.fnReplyUplinkOk]]
    },
    {
      id: IDS.fnReplyUplinkOk,
      type: 'function',
      z: IDS.tabUplink,
      name: 'HTTP 200 Antwort formatieren',
      func: 'msg.statusCode = 200;\nmsg.payload = { ok: true, deviceFamily: msg.deviceFamily, entity: msg.ngsiLdEntity, reading: msg.normalizedReading, warningRecords: msg.warningRecords || [] };\nreturn msg;',
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 1990,
      y: 200,
      wires: [[IDS.httpResUplinkOk]]
    },
    {
      id: IDS.httpResUplinkOk,
      type: 'http response',
      z: IDS.tabUplink,
      name: 'HTTP OK',
      statusCode: '',
      headers: {},
      x: 2210,
      y: 200,
      wires: []
    },
    {
      id: IDS.swHasHttpResErr,
      type: 'switch',
      z: IDS.tabUplink,
      name: 'HTTP-Antwort erforderlich (Fehler)?',
      property: 'res',
      propertyType: 'msg',
      rules: [{ t: 'nnull' }],
      checkall: 'true',
      repair: false,
      outputs: 1,
      x: 1380,
      y: 340,
      wires: [[IDS.fnReplyUplinkErr]]
    },
    {
      id: IDS.fnReplyUplinkErr,
      type: 'function',
      z: IDS.tabUplink,
      name: 'HTTP 400 Fehlerantwort',
      func: 'msg.statusCode = 400;\nmsg.payload = { ok: false, errorRecord: msg.errorRecord };\nreturn msg;',
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 1680,
      y: 340,
      wires: [[IDS.httpResUplinkErr]]
    },
    {
      id: IDS.httpResUplinkErr,
      type: 'http response',
      z: IDS.tabUplink,
      name: 'HTTP Error',
      statusCode: '',
      headers: {},
      x: 1900,
      y: 340,
      wires: []
    },
    {
      id: IDS.catchTab1,
      type: 'catch',
      z: IDS.tabUplink,
      name: 'Unerwartete Fehler Tab 1',
      scope: null,
      uncaught: false,
      x: 750,
      y: 420,
      wires: [[IDS.fnCatchTab1]]
    },
    {
      id: IDS.fnCatchTab1,
      type: 'function',
      z: IDS.tabUplink,
      name: 'Fehlerobjekt erstellen',
      func: fnCatchToErrorCode,
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 1020,
      y: 420,
      wires: [[IDS.linkOutTab1Errors]]
    },
    {
      id: IDS.linkOutTab1Errors,
      type: 'link out',
      z: IDS.tabUplink,
      name: 'An Fehlerprotokoll (Tab 4)',
      mode: 'link',
      links: [IDS.linkInErrorLog],
      x: 1380,
      y: 420,
      wires: []
    },

    // =========================================================================
    // TAB 2: STEUERUNG & DOWNLINKS
    // =========================================================================
    {
      id: IDS.cmtTab2,
      type: 'comment',
      z: IDS.tabDownlink,
      name: 'Steuerbefehle (UI & Zeitsteuerung) -> Verzweigung nach Modell (Vicki fPort 1 vs. dnt fPort 10) -> TTI MQTT Downlink',
      info: '',
      x: 420,
      y: 40,
      wires: []
    },
    {
      id: IDS.linkInDownlink,
      type: 'link in',
      z: IDS.tabDownlink,
      name: 'Eingehende Steuerbefehle',
      links: [IDS.linkOutSchedulerDownlink, IDS.linkOutUiDownlink],
      x: 140,
      y: 180,
      wires: [[IDS.fnPrepareDownlink]]
    },
    {
      id: IDS.fnPrepareDownlink,
      type: 'function',
      z: IDS.tabDownlink,
      name: 'Steuerbefehl & Geraetetyp laden',
      func: fnPrepareDownlinkCode,
      outputs: 2,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 390,
      y: 180,
      wires: [
        [IDS.swFamilyDownlink],
        [IDS.linkOutTab2Errors]
      ]
    },
    {
      id: IDS.swFamilyDownlink,
      type: 'switch',
      z: IDS.tabDownlink,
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
      x: 660,
      y: 180,
      wires: [
        [IDS.fnEncodeVicki],
        [IDS.fnEncodeDnt],
        [IDS.fnEncodeDnt],
        [IDS.fnUnknownDownlink]
      ]
    },
    {
      id: IDS.fnEncodeVicki,
      type: 'function',
      z: IDS.tabDownlink,
      name: 'MClimate Vicki Encoder (fPort 1)',
      func: fnEncodeVickiDownlinkCode,
      outputs: 2,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 960,
      y: 110,
      wires: [
        [IDS.fnBuildTtiDownlink],
        [IDS.linkOutTab2Errors]
      ]
    },
    {
      id: IDS.fnEncodeDnt,
      type: 'function',
      z: IDS.tabDownlink,
      name: 'dnt LW-eTRV / -C Encoder (fPort 10)',
      func: fnEncodeDntDownlinkCode,
      outputs: 2,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 970,
      y: 190,
      wires: [
        [IDS.fnBuildTtiDownlink],
        [IDS.linkOutTab2Errors]
      ]
    },
    {
      id: IDS.fnUnknownDownlink,
      type: 'function',
      z: IDS.tabDownlink,
      name: 'Unbekanntes Modell (Fehler)',
      func: fnUnknownDownlinkCode,
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 950,
      y: 270,
      wires: [[IDS.linkOutTab2Errors]]
    },
    {
      id: IDS.fnBuildTtiDownlink,
      type: 'function',
      z: IDS.tabDownlink,
      name: 'TTI MQTT Downlink bauen & protokollieren',
      func: fnBuildTtiDownlinkCode,
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 1290,
      y: 150,
      wires: [[IDS.mqttOutDownlink, IDS.debugDownlink]]
    },
    {
      id: IDS.mqttOutDownlink,
      type: 'mqtt out',
      z: IDS.tabDownlink,
      name: 'TTI MQTT Downlink senden',
      topic: '',
      qos: '1',
      retain: 'false',
      respTopic: '',
      contentType: '',
      userProps: '',
      correl: '',
      expiry: '',
      broker: IDS.mqttBroker,
      x: 1590,
      y: 130,
      wires: []
    },
    {
      id: IDS.debugDownlink,
      type: 'debug',
      z: IDS.tabDownlink,
      name: 'Gesendeter Downlink',
      active: true,
      tosidebar: true,
      console: false,
      tostatus: false,
      complete: 'true',
      targetType: 'full',
      statusVal: '',
      statusType: 'auto',
      x: 1570,
      y: 200,
      wires: []
    },
    {
      id: IDS.linkOutTab2Errors,
      type: 'link out',
      z: IDS.tabDownlink,
      name: 'Downlink-Fehler an Protokoll',
      mode: 'link',
      links: [IDS.linkInErrorLog],
      x: 1290,
      y: 310,
      wires: []
    },

    // =========================================================================
    // TAB 3: ZEITSTEUERUNG & VERANSTALTUNGEN
    // =========================================================================
    {
      id: IDS.cmtTab3,
      type: 'comment',
      z: IDS.tabScheduler,
      name: 'Minutengenaue Auswertung von Veranstaltungen & Wochenzeitplaenen (Europe/Berlin) inkl. Absenkung am Ende',
      info: '',
      x: 390,
      y: 40,
      wires: []
    },
    {
      id: IDS.injectSchedulerTick,
      type: 'inject',
      z: IDS.tabScheduler,
      name: 'Zeitplan-Takt (alle 60 Sekunden)',
      props: [{ p: 'payload' }],
      repeat: '60',
      crontab: '',
      once: true,
      onceDelay: 5,
      topic: '',
      payload: '',
      payloadType: 'date',
      x: 190,
      y: 140,
      wires: [[IDS.fnEvaluateSchedules]]
    },
    {
      id: IDS.linkInEvalSchedules,
      type: 'link in',
      z: IDS.tabScheduler,
      name: 'Sofort-Auswertung nach UI-Aenderung',
      links: [IDS.linkOutUiEvalSchedules],
      x: 190,
      y: 220,
      wires: [[IDS.fnEvaluateSchedules]]
    },
    {
      id: IDS.fnEvaluateSchedules,
      type: 'function',
      z: IDS.tabScheduler,
      name: 'Zeitplaene auswerten (Start / Ende)',
      func: fnEvaluateSchedulesCode,
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 490,
      y: 180,
      wires: [[IDS.linkOutSchedulerDownlink]]
    },
    {
      id: IDS.linkOutSchedulerDownlink,
      type: 'link out',
      z: IDS.tabScheduler,
      name: 'An Downlink-Steuerung (Tab 2)',
      mode: 'link',
      links: [IDS.linkInDownlink],
      x: 770,
      y: 180,
      wires: []
    },

    // =========================================================================
    // TAB 4: HAUSMEISTER-OBERFLAECHE & FEHLERPROTOKOLL
    // =========================================================================
    {
      id: IDS.cmtTab4,
      type: 'comment',
      z: IDS.tabUi,
      name: 'Hausmeister-Oberflaeche (/thermostate), REST-API fuer Steuerung/Zeitplaene und manuelle Einsicht fehlerhafter Daten',
      info: '',
      x: 430,
      y: 40,
      wires: []
    },
    // UI Startseite & Redirect
    {
      id: IDS.httpInRoot,
      type: 'http in',
      z: IDS.tabUi,
      name: 'GET /',
      url: '/',
      method: 'get',
      upload: false,
      swaggerDoc: '',
      x: 110,
      y: 100,
      wires: [[IDS.fnRedirectRoot]]
    },
    {
      id: IDS.fnRedirectRoot,
      type: 'function',
      z: IDS.tabUi,
      name: 'Redirect -> /thermostate',
      func: 'msg.statusCode = 302;\nmsg.headers = { Location: "/thermostate" };\nmsg.payload = "";\nreturn msg;',
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 340,
      y: 100,
      wires: [[IDS.httpResRoot]]
    },
    {
      id: IDS.httpResRoot,
      type: 'http response',
      z: IDS.tabUi,
      name: 'Redirect',
      statusCode: '',
      headers: {},
      x: 560,
      y: 100,
      wires: []
    },
    {
      id: IDS.httpInUi,
      type: 'http in',
      z: IDS.tabUi,
      name: 'GET /thermostate',
      url: '/thermostate',
      method: 'get',
      upload: false,
      swaggerDoc: '',
      x: 130,
      y: 160,
      wires: [[IDS.fnServeUi]]
    },
    {
      id: IDS.fnServeUi,
      type: 'function',
      z: IDS.tabUi,
      name: 'Hausmeister-HTML ausliefern',
      func: fnServeUiCode,
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 370,
      y: 160,
      wires: [[IDS.httpResUi]]
    },
    {
      id: IDS.httpResUi,
      type: 'http response',
      z: IDS.tabUi,
      name: 'HTML Response',
      statusCode: '',
      headers: {},
      x: 600,
      y: 160,
      wires: []
    },

    // Overview
    {
      id: IDS.httpInOverview,
      type: 'http in',
      z: IDS.tabUi,
      name: 'GET /api/overview',
      url: '/api/overview',
      method: 'get',
      upload: false,
      swaggerDoc: '',
      x: 130,
      y: 230,
      wires: [[IDS.fnGetOverview]]
    },
    {
      id: IDS.fnGetOverview,
      type: 'function',
      z: IDS.tabUi,
      name: 'Gesamtuebersicht laden',
      func: fnGetOverviewCode,
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 370,
      y: 230,
      wires: [[IDS.httpResOverview]]
    },
    {
      id: IDS.httpResOverview,
      type: 'http response',
      z: IDS.tabUi,
      name: 'JSON',
      statusCode: '',
      headers: {},
      x: 590,
      y: 230,
      wires: []
    },

    // Control
    {
      id: IDS.httpInControl,
      type: 'http in',
      z: IDS.tabUi,
      name: 'POST /api/thermostats/:deviceId/control',
      url: '/api/thermostats/:deviceId/control',
      method: 'post',
      upload: false,
      swaggerDoc: '',
      x: 190,
      y: 300,
      wires: [[IDS.fnControlThermostat]]
    },
    {
      id: IDS.fnControlThermostat,
      type: 'function',
      z: IDS.tabUi,
      name: 'Einzelsteuerung pruefen & ausloesen',
      func: fnControlThermostatCode,
      outputs: 2,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 500,
      y: 300,
      wires: [
        [IDS.httpResControl],
        [IDS.linkOutUiDownlink]
      ]
    },
    {
      id: IDS.httpResControl,
      type: 'http response',
      z: IDS.tabUi,
      name: 'JSON',
      statusCode: '',
      headers: {},
      x: 780,
      y: 280,
      wires: []
    },
    {
      id: IDS.linkOutUiDownlink,
      type: 'link out',
      z: IDS.tabUi,
      name: 'UI Befehl an Downlink-Tab',
      mode: 'link',
      links: [IDS.linkInDownlink],
      x: 810,
      y: 330,
      wires: []
    },

    // Meta
    {
      id: IDS.httpInMeta,
      type: 'http in',
      z: IDS.tabUi,
      name: 'PUT /api/thermostats/:deviceId/meta',
      url: '/api/thermostats/:deviceId/meta',
      method: 'put',
      upload: false,
      swaggerDoc: '',
      x: 180,
      y: 380,
      wires: [[IDS.fnUpdateMeta]]
    },
    {
      id: IDS.fnUpdateMeta,
      type: 'function',
      z: IDS.tabUi,
      name: 'Raumnamen & Einstellungen speichern',
      func: fnUpdateMetaCode,
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 500,
      y: 380,
      wires: [[IDS.httpResMeta]]
    },
    {
      id: IDS.httpResMeta,
      type: 'http response',
      z: IDS.tabUi,
      name: 'JSON',
      statusCode: '',
      headers: {},
      x: 780,
      y: 380,
      wires: []
    },

    // Schedules CRUD & Stop
    {
      id: IDS.httpInSchedulesGet,
      type: 'http in',
      z: IDS.tabUi,
      name: 'GET /api/schedules',
      url: '/api/schedules',
      method: 'get',
      upload: false,
      swaggerDoc: '',
      x: 140,
      y: 450,
      wires: [[IDS.fnGetSchedules]]
    },
    {
      id: IDS.fnGetSchedules,
      type: 'function',
      z: IDS.tabUi,
      name: 'Zeitplaene auflisten',
      func: 'msg.statusCode = 200;\nmsg.payload = { ok: true, schedules: global.get("thermostatSchedules") || [] };\nreturn msg;',
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 410,
      y: 450,
      wires: [[IDS.httpResSchedulesGet]]
    },
    {
      id: IDS.httpResSchedulesGet,
      type: 'http response',
      z: IDS.tabUi,
      name: 'JSON',
      statusCode: '',
      headers: {},
      x: 660,
      y: 450,
      wires: []
    },
    {
      id: IDS.httpInSchedulesPost,
      type: 'http in',
      z: IDS.tabUi,
      name: 'POST /api/schedules',
      url: '/api/schedules',
      method: 'post',
      upload: false,
      swaggerDoc: '',
      x: 140,
      y: 510,
      wires: [[IDS.fnCreateSchedule]]
    },
    {
      id: IDS.fnCreateSchedule,
      type: 'function',
      z: IDS.tabUi,
      name: 'Zeitplan anlegen',
      func: fnCreateScheduleCode,
      outputs: 2,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 410,
      y: 510,
      wires: [
        [IDS.httpResSchedulesPost],
        [IDS.linkOutUiEvalSchedules]
      ]
    },
    {
      id: IDS.httpResSchedulesPost,
      type: 'http response',
      z: IDS.tabUi,
      name: 'JSON',
      statusCode: '',
      headers: {},
      x: 660,
      y: 510,
      wires: []
    },
    {
      id: IDS.httpInSchedulesPut,
      type: 'http in',
      z: IDS.tabUi,
      name: 'PUT /api/schedules/:scheduleId',
      url: '/api/schedules/:scheduleId',
      method: 'put',
      upload: false,
      swaggerDoc: '',
      x: 170,
      y: 570,
      wires: [[IDS.fnUpdateSchedule]]
    },
    {
      id: IDS.fnUpdateSchedule,
      type: 'function',
      z: IDS.tabUi,
      name: 'Zeitplan aktualisieren',
      func: fnUpdateScheduleCode,
      outputs: 2,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 440,
      y: 570,
      wires: [
        [IDS.httpResSchedulesPut],
        [IDS.linkOutUiEvalSchedules]
      ]
    },
    {
      id: IDS.httpResSchedulesPut,
      type: 'http response',
      z: IDS.tabUi,
      name: 'JSON',
      statusCode: '',
      headers: {},
      x: 700,
      y: 570,
      wires: []
    },
    {
      id: IDS.linkOutUiEvalSchedules,
      type: 'link out',
      z: IDS.tabUi,
      name: 'Zeitplaene sofort pruefen (Tab 3)',
      mode: 'link',
      links: [IDS.linkInEvalSchedules],
      x: 740,
      y: 540,
      wires: []
    },
    {
      id: IDS.httpInSchedulesStop,
      type: 'http in',
      z: IDS.tabUi,
      name: 'POST /api/schedules/:scheduleId/stop',
      url: '/api/schedules/:scheduleId/stop',
      method: 'post',
      upload: false,
      swaggerDoc: '',
      x: 190,
      y: 630,
      wires: [[IDS.fnStopSchedule]]
    },
    {
      id: IDS.fnStopSchedule,
      type: 'function',
      z: IDS.tabUi,
      name: 'Veranstaltung sofort beenden & absenken',
      func: fnStopScheduleCode,
      outputs: 2,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 500,
      y: 630,
      wires: [
        [IDS.httpResSchedulesStop],
        [IDS.linkOutUiDownlink]
      ]
    },
    {
      id: IDS.httpResSchedulesStop,
      type: 'http response',
      z: IDS.tabUi,
      name: 'JSON',
      statusCode: '',
      headers: {},
      x: 800,
      y: 630,
      wires: []
    },
    {
      id: IDS.httpInSchedulesDelete,
      type: 'http in',
      z: IDS.tabUi,
      name: 'DELETE /api/schedules/:scheduleId',
      url: '/api/schedules/:scheduleId',
      method: 'delete',
      upload: false,
      swaggerDoc: '',
      x: 180,
      y: 690,
      wires: [[IDS.fnDeleteSchedule]]
    },
    {
      id: IDS.fnDeleteSchedule,
      type: 'function',
      z: IDS.tabUi,
      name: 'Zeitplan loeschen',
      func: fnDeleteScheduleCode,
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 450,
      y: 690,
      wires: [[IDS.httpResSchedulesDelete]]
    },
    {
      id: IDS.httpResSchedulesDelete,
      type: 'http response',
      z: IDS.tabUi,
      name: 'JSON',
      statusCode: '',
      headers: {},
      x: 700,
      y: 690,
      wires: []
    },

    // Errors API & Error Log Storage
    {
      id: IDS.httpInErrorsGet,
      type: 'http in',
      z: IDS.tabUi,
      name: 'GET /api/errors',
      url: '/api/errors',
      method: 'get',
      upload: false,
      swaggerDoc: '',
      x: 130,
      y: 760,
      wires: [[IDS.fnGetErrors]]
    },
    {
      id: IDS.fnGetErrors,
      type: 'function',
      z: IDS.tabUi,
      name: 'Fehlerliste abrufen',
      func: 'msg.statusCode = 200;\nmsg.payload = { ok: true, errors: global.get("thermostatErrors") || [] };\nreturn msg;',
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 390,
      y: 760,
      wires: [[IDS.httpResErrorsGet]]
    },
    {
      id: IDS.httpResErrorsGet,
      type: 'http response',
      z: IDS.tabUi,
      name: 'JSON',
      statusCode: '',
      headers: {},
      x: 630,
      y: 760,
      wires: []
    },
    {
      id: IDS.httpInErrorsAck,
      type: 'http in',
      z: IDS.tabUi,
      name: 'POST /api/errors/:errorId/acknowledge',
      url: '/api/errors/:errorId/acknowledge',
      method: 'post',
      upload: false,
      swaggerDoc: '',
      x: 190,
      y: 820,
      wires: [[IDS.fnAckError]]
    },
    {
      id: IDS.fnAckError,
      type: 'function',
      z: IDS.tabUi,
      name: 'Fehler als geprueft markieren',
      func: fnAckErrorCode,
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 470,
      y: 820,
      wires: [[IDS.httpResErrorsAck]]
    },
    {
      id: IDS.httpResErrorsAck,
      type: 'http response',
      z: IDS.tabUi,
      name: 'JSON',
      statusCode: '',
      headers: {},
      x: 720,
      y: 820,
      wires: []
    },
    {
      id: IDS.httpInErrorsClear,
      type: 'http in',
      z: IDS.tabUi,
      name: 'POST /api/errors/clear-acknowledged',
      url: '/api/errors/clear-acknowledged',
      method: 'post',
      upload: false,
      swaggerDoc: '',
      x: 190,
      y: 880,
      wires: [[IDS.fnClearErrors]]
    },
    {
      id: IDS.fnClearErrors,
      type: 'function',
      z: IDS.tabUi,
      name: 'Gepruefte Fehler entfernen',
      func: fnClearErrorsCode,
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 470,
      y: 880,
      wires: [[IDS.httpResErrorsClear]]
    },
    {
      id: IDS.httpResErrorsClear,
      type: 'http response',
      z: IDS.tabUi,
      name: 'JSON',
      statusCode: '',
      headers: {},
      x: 720,
      y: 880,
      wires: []
    },
    {
      id: IDS.httpInDemoSeed,
      type: 'http in',
      z: IDS.tabUi,
      name: 'POST /api/demo/seed',
      url: '/api/demo/seed',
      method: 'post',
      upload: false,
      swaggerDoc: '',
      x: 140,
      y: 940,
      wires: [[IDS.fnSeedDemo]]
    },
    {
      id: IDS.fnSeedDemo,
      type: 'function',
      z: IDS.tabUi,
      name: 'Beispieldaten laden (Demo)',
      func: fnSeedDemoCode,
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 430,
      y: 940,
      wires: [[IDS.httpResDemoSeed]]
    },
    {
      id: IDS.httpResDemoSeed,
      type: 'http response',
      z: IDS.tabUi,
      name: 'JSON',
      statusCode: '',
      headers: {},
      x: 680,
      y: 940,
      wires: []
    },
    {
      id: IDS.linkInErrorLog,
      type: 'link in',
      z: IDS.tabUi,
      name: 'Eingehende Fehler aus allen Tabs',
      links: [IDS.linkOutTab1Errors, IDS.linkOutTab2Errors],
      x: 170,
      y: 1030,
      wires: [[IDS.fnStoreErrorLog]]
    },
    {
      id: IDS.catchTab4,
      type: 'catch',
      z: IDS.tabUi,
      name: 'Unerwartete Fehler Tab 4',
      scope: null,
      uncaught: false,
      x: 160,
      y: 1090,
      wires: [[IDS.fnStoreErrorLog]]
    },
    {
      id: IDS.fnStoreErrorLog,
      type: 'function',
      z: IDS.tabUi,
      name: 'Fehler dauerhaft speichern',
      func: fnStoreErrorLogCode,
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 460,
      y: 1050,
      wires: [[IDS.debugErrors]]
    },
    {
      id: IDS.debugErrors,
      type: 'debug',
      z: IDS.tabUi,
      name: 'Fehlerprotokoll Debug',
      active: true,
      tosidebar: true,
      console: false,
      tostatus: false,
      complete: 'payload',
      targetType: 'msg',
      statusVal: '',
      statusType: 'auto',
      x: 740,
      y: 1050,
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
  loadCleanModuleCode,
  buildStandaloneUiHtml
};

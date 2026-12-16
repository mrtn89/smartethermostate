/**
 * @file build-downlink-flow.js
 * @description Erzeugt den eigenstaendigen Node-RED Downlink-Flow (node-red/downlink/downlink-flow.json)
 * fuer den Tab "Downlink Steuerung".
 *
 * Empfaengt neutrale Steuerbefehle ueber Link-In vom Dashboard-Tab ("Thermostat-Uebersicht"),
 * verzweigt sauber nach Hersteller (MClimate Vicki -> fPort 1, dnt LW-eTRV/-C -> fPort 10),
 * kodiert die verifizierten LoRaWAN-Downlink-Bytes und sendet sie per TTI MQTT v3.
 *
 * Jede Fehlerstelle hat ihren eigenen Debug-Node, sodass es keinerlei kreuzende Linien gibt
 * und im Debug-Log sofort erkennbar ist, an welcher Stelle ein Fehler aufgetreten ist.
 */

const fs = require('fs');
const path = require('path');

const DOWNLINK_DIR = __dirname;
const ROOT_DIR = path.resolve(DOWNLINK_DIR, '../..');
const SRC_DIR = path.join(ROOT_DIR, 'src');
const OUTPUT_FILE = path.join(DOWNLINK_DIR, 'downlink-flow.json');

function loadCleanModuleCode(relativePath) {
  const fullPath = path.join(SRC_DIR, relativePath);
  const raw = fs.readFileSync(fullPath, 'utf8');

  return raw
    .replace(/^const\s+[\s\S]*?=\s*require\([^)]+\);\s*\n?/gm, '')
    .replace(/\nmodule\.exports\s*=\s*\{[\s\S]*?\};\s*$/m, '')
    .trim();
}

function buildDownlinkFlow() {
  const constantsCode = loadCleanModuleCode('config/constants.js');
  const encodeVickiCode = loadCleanModuleCode('downlink/encodeVickiDownlink.js');
  const encodeDntCode = loadCleanModuleCode('downlink/encodeDntDownlink.js');

  const IDS = {
    tabDownlink: 'tab-downlink-steuerung',
    cmtOverview: 'cmt-downlink-overview',
    grpDownlink: 'grp-downlink-pipeline',

    linkInControl: 'link-in-downlink-control',
    fnPrepareCommand: 'fn-downlink-prepare',
    dbgPrepareError: 'n-debug-prepare-error',
    swFamily: 'sw-downlink-family',
    dbgUnknownFamilyError: 'n-debug-unknown-family-error',
    fnEncodeVicki: 'fn-encode-vicki',
    dbgVickiError: 'n-debug-vicki-error',
    fnEncodeDnt: 'fn-encode-dnt',
    dbgDntError: 'n-debug-dnt-error',
    fnBuildTtiMqtt: 'fn-build-tti-mqtt',
    mqttOutDownlink: 'n-mqtt-out-downlink',
    dbgDownlinkSent: 'n-debug-downlink-sent',

    // Gemeinsame Broker-ID mit node-red/flows.json (wird bei Import automatisch wiederverwendet)
    mqttBroker: 'cfg-tti-mqtt-broker'
  };

  const fnPrepareCommandCode = `
${constantsCode}

// -----------------------------------------------------------------------------
// Schritt 1: Steuerbefehl pruefen & Thermostat-Modell aus global.thermostats lesen
// Erwartet msg.controlCommand = { deviceId, targetTemperature, childLock, frostProtection }
//
// Ausgang 1 (oben)  -> Weiter zur Modell-Verzweigung (Vicki / dnt LW-eTRV / dnt LW-eTRV-C)
// Ausgang 2 (unten) -> Fehler: Befehl/Modell (eigener Debug-Node)
// -----------------------------------------------------------------------------
const cmd = msg.controlCommand || msg.payload || {};
const deviceId = typeof cmd.deviceId === 'string' ? cmd.deviceId.trim() : '';

if (!deviceId) {
  node.status({ fill: 'red', shape: 'ring', text: 'deviceId fehlt' });
  return [null, { payload: { ok: false, errorCode: 'MISSING_DEVICE_ID', command: cmd } }];
}

const thermostats = global.get('thermostats') || {};
const device = thermostats[deviceId] || {};
const deviceFamily = cmd.deviceFamily || device.deviceFamily || '';

if (!deviceFamily) {
  node.status({ fill: 'yellow', shape: 'ring', text: 'Modell unbekannt: ' + deviceId });
  return [null, {
    payload: {
      ok: false,
      errorCode: 'UNKNOWN_DEVICE_FAMILY',
      deviceId,
      message: 'Geraetetyp unbekannt – bitte zuerst einen Uplink empfangen.'
    }
  }];
}

// Fuer geschlossene dnt LW-eTRV ohne Bedienelemente wird childLock sauber entfernt
const effectiveChildLock =
  deviceFamily === DEVICE_FAMILIES.DNT_LW_ETRV ? undefined : cmd.childLock;

msg.deviceId = deviceId;
msg.deviceFamily = deviceFamily;
msg.applicationId = cmd.applicationId || device.applicationId || '';
msg.controlCommand = {
  deviceId,
  deviceFamily,
  targetTemperature: cmd.targetTemperature,
  childLock: effectiveChildLock,
  frostProtection: Boolean(cmd.frostProtection)
};

node.status({ fill: 'blue', shape: 'dot', text: deviceId + ' (' + deviceFamily + ')' });
return [msg, null];
`.trim();

  const fnEncodeVickiNodeCode = `
${constantsCode}

${encodeVickiCode}

// -----------------------------------------------------------------------------
// Branch 1: MClimate Vicki (fPort 1)
// Ausgang 1 (oben)  -> Fehler: Vicki Encoder (eigener Debug-Node, kreuzungsfrei)
// Ausgang 2 (unten) -> Kodierter Downlink an TTI MQTT Builder
// -----------------------------------------------------------------------------
const cmd = msg.controlCommand || {};
const encoded = encodeVickiDownlink({
  targetTemperature: cmd.targetTemperature,
  childLock: cmd.childLock
});

if (!encoded.ok) {
  node.status({ fill: 'red', shape: 'ring', text: encoded.errorCode });
  return [{ payload: { deviceId: msg.deviceId, ...encoded } }, null];
}

msg.encodedDownlink = encoded;
node.status({ fill: 'green', shape: 'dot', text: 'fPort 1 | ' + encoded.hexPayload });
return [null, msg];
`.trim();

  const fnEncodeDntNodeCode = `
${constantsCode}

${encodeDntCode}

// -----------------------------------------------------------------------------
// Branch 2: dnt LW-eTRV & dnt LW-eTRV-C (fPort 10)
// Ausgang 1 (oben)  -> Kodierter Downlink an TTI MQTT Builder
// Ausgang 2 (unten) -> Fehler: dnt Encoder (eigener Debug-Node, kreuzungsfrei)
// -----------------------------------------------------------------------------
const cmd = msg.controlCommand || {};
const encoded = encodeDntDownlink({
  deviceFamily: msg.deviceFamily,
  targetTemperature: cmd.targetTemperature,
  childLock: cmd.childLock
});

if (!encoded.ok) {
  node.status({ fill: 'red', shape: 'ring', text: encoded.errorCode });
  return [null, { payload: { deviceId: msg.deviceId, ...encoded } }];
}

msg.encodedDownlink = encoded;
node.status({ fill: 'green', shape: 'dot', text: 'fPort 10 | ' + encoded.hexPayload });
return [msg, null];
`.trim();

  const fnBuildTtiMqttCode = `
// -----------------------------------------------------------------------------
// Schritt 3: TTI MQTT v3 Downlink-Nachricht zusammenbauen
// Topic: v3/<TTI_APP_ID>@<TTI_TENANT_ID>/devices/<deviceId>/down/<push|replace>
//
// TTI_TENANT_ID (und optional TTI_APP_ID) koennen in den Tab-Umgebungsvariablen
// gesetzt werden. applicationId wird automatisch aus dem Uplink uebernommen.
// -----------------------------------------------------------------------------
const encoded = msg.encodedDownlink;
const deviceId = msg.deviceId;
const appId = String(env.get('TTI_APP_ID') || msg.applicationId || 'smarte-thermostate').trim();
const tenantId = String(env.get('TTI_TENANT_ID') || 'kreisstadtolpe').trim();
const mode = env.get('TTI_DOWNLINK_MODE') === 'replace' ? 'replace' : 'push';

const topic = 'v3/' + appId + '@' + tenantId + '/devices/' + deviceId + '/down/' + mode;
const payload = {
  downlinks: [
    {
      f_port: encoded.fPort,
      frm_payload: encoded.base64Payload,
      priority: 'NORMAL',
      confirmed: true
    }
  ]
};

// Downlink-Protokoll im globalen Kontext festhalten (max. 100 Eintraege)
const history = global.get('downlinkHistory') || [];
history.unshift({
  sentAt: new Date().toISOString(),
  deviceId,
  deviceFamily: msg.deviceFamily,
  topic,
  fPort: encoded.fPort,
  hexPayload: encoded.hexPayload,
  base64Payload: encoded.base64Payload,
  summary: encoded.summary
});
if (history.length > 100) {
  history.length = 100;
}
global.set('downlinkHistory', history);

node.status({
  fill: 'green',
  shape: 'dot',
  text: deviceId + ' -> ' + encoded.hexPayload
});

return {
  topic,
  payload,
  deviceId,
  deviceFamily: msg.deviceFamily,
  hexPayload: encoded.hexPayload,
  summary: encoded.summary
};
`.trim();

  const flows = [
    {
      id: IDS.tabDownlink,
      type: 'tab',
      label: 'Downlink Steuerung',
      disabled: false,
      info: 'Eigenstaendiger Flow fuer LoRaWAN-Downlinks an MClimate Vicki (fPort 1) und dnt LW-eTRV/-C (fPort 10) ueber TTI MQTT v3. Empfaengt Steuerbefehle per Link-In vom Dashboard-Tab.'
    },
    {
      id: IDS.cmtOverview,
      type: 'comment',
      z: IDS.tabDownlink,
      name: 'Downlink Steuerung: Empfaengt Befehle aus "Thermostat-Übersicht", kodiert je Hersteller (Vicki fPort 1 / dnt fPort 10) und sendet an TTI MQTT (TTI_TENANT_ID in Tab-Env pruefen)',
      info: 'Siehe docs/downlink-protokoll.md fuer den kompletten Ablauf und verifizierte Hex-Befehle. Im Node "TTI MQTT Downlink" sicherstellen, dass der vorhandene TTI MQTT Broker ausgewaehlt ist.',
      x: 560,
      y: 40,
      wires: []
    },
    {
      id: IDS.grpDownlink,
      type: 'group',
      z: IDS.tabDownlink,
      name: 'Downlink-Verarbeitung (kreuzungsfrei, eigener Debug-Node je Fehlerstelle)',
      style: {
        fill: '#f3e8ff',
        label: true,
        color: '#000000'
      },
      nodes: [
        IDS.linkInControl,
        IDS.fnPrepareCommand,
        IDS.dbgPrepareError,
        IDS.swFamily,
        IDS.dbgUnknownFamilyError,
        IDS.fnEncodeVicki,
        IDS.dbgVickiError,
        IDS.fnEncodeDnt,
        IDS.dbgDntError,
        IDS.fnBuildTtiMqtt,
        IDS.mqttOutDownlink,
        IDS.dbgDownlinkSent
      ],
      x: 34,
      y: 69,
      w: 1622,
      h: 272
    },
    {
      id: IDS.linkInControl,
      type: 'link in',
      z: IDS.tabDownlink,
      g: IDS.grpDownlink,
      name: 'Steuerbefehle aus Dashboard',
      links: ['link-out-dashboard-control'],
      x: 150,
      y: 190,
      wires: [[IDS.fnPrepareCommand]]
    },
    {
      id: IDS.fnPrepareCommand,
      type: 'function',
      z: IDS.tabDownlink,
      g: IDS.grpDownlink,
      name: 'Befehl prüfen & Modell lesen',
      func: fnPrepareCommandCode,
      outputs: 2,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 385,
      y: 190,
      wires: [
        [IDS.swFamily],
        [IDS.dbgPrepareError]
      ]
    },
    {
      id: IDS.dbgPrepareError,
      type: 'debug',
      z: IDS.tabDownlink,
      g: IDS.grpDownlink,
      name: 'Fehler: Befehl / Modell',
      active: true,
      tosidebar: true,
      console: false,
      tostatus: true,
      complete: 'payload',
      targetType: 'msg',
      statusVal: 'payload.errorCode',
      statusType: 'msg',
      x: 645,
      y: 295,
      wires: []
    },
    {
      id: IDS.swFamily,
      type: 'switch',
      z: IDS.tabDownlink,
      g: IDS.grpDownlink,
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
      x: 645,
      y: 190,
      wires: [
        [IDS.fnEncodeVicki],
        [IDS.fnEncodeDnt],
        [IDS.fnEncodeDnt],
        [IDS.dbgUnknownFamilyError]
      ]
    },
    {
      id: IDS.dbgUnknownFamilyError,
      type: 'debug',
      z: IDS.tabDownlink,
      g: IDS.grpDownlink,
      name: 'Fehler: Unbekanntes Modell',
      active: true,
      tosidebar: true,
      console: false,
      tostatus: true,
      complete: 'deviceFamily',
      targetType: 'msg',
      statusVal: 'deviceFamily',
      statusType: 'msg',
      x: 940,
      y: 295,
      wires: []
    },
    {
      id: IDS.fnEncodeVicki,
      type: 'function',
      z: IDS.tabDownlink,
      g: IDS.grpDownlink,
      name: 'MClimate Vicki Encoder (fPort 1)',
      func: fnEncodeVickiNodeCode,
      outputs: 2,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 940,
      y: 150,
      wires: [
        [IDS.dbgVickiError],
        [IDS.fnBuildTtiMqtt]
      ]
    },
    {
      id: IDS.dbgVickiError,
      type: 'debug',
      z: IDS.tabDownlink,
      g: IDS.grpDownlink,
      name: 'Fehler: Vicki Encoder',
      active: true,
      tosidebar: true,
      console: false,
      tostatus: true,
      complete: 'payload',
      targetType: 'msg',
      statusVal: 'payload.errorCode',
      statusType: 'msg',
      x: 1255,
      y: 110,
      wires: []
    },
    {
      id: IDS.fnEncodeDnt,
      type: 'function',
      z: IDS.tabDownlink,
      g: IDS.grpDownlink,
      name: 'dnt LW-eTRV / -C Encoder (fPort 10)',
      func: fnEncodeDntNodeCode,
      outputs: 2,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 945,
      y: 225,
      wires: [
        [IDS.fnBuildTtiMqtt],
        [IDS.dbgDntError]
      ]
    },
    {
      id: IDS.dbgDntError,
      type: 'debug',
      z: IDS.tabDownlink,
      g: IDS.grpDownlink,
      name: 'Fehler: dnt Encoder',
      active: true,
      tosidebar: true,
      console: false,
      tostatus: true,
      complete: 'payload',
      targetType: 'msg',
      statusVal: 'payload.errorCode',
      statusType: 'msg',
      x: 1250,
      y: 265,
      wires: []
    },
    {
      id: IDS.fnBuildTtiMqtt,
      type: 'function',
      z: IDS.tabDownlink,
      g: IDS.grpDownlink,
      name: 'TTI MQTT Downlink bauen',
      func: fnBuildTtiMqttCode,
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 1265,
      y: 185,
      wires: [[IDS.mqttOutDownlink, IDS.dbgDownlinkSent]]
    },
    {
      id: IDS.mqttOutDownlink,
      type: 'mqtt out',
      z: IDS.tabDownlink,
      g: IDS.grpDownlink,
      name: 'TTI MQTT Downlink',
      topic: '',
      qos: '1',
      retain: 'false',
      respTopic: '',
      contentType: '',
      userProps: '',
      correl: '',
      expiry: '',
      broker: IDS.mqttBroker,
      x: 1530,
      y: 155,
      wires: []
    },
    {
      id: IDS.dbgDownlinkSent,
      type: 'debug',
      z: IDS.tabDownlink,
      g: IDS.grpDownlink,
      name: 'Gesendeter Downlink (Debug)',
      active: true,
      tosidebar: true,
      console: false,
      tostatus: true,
      complete: 'true',
      targetType: 'full',
      statusVal: 'hexPayload',
      statusType: 'msg',
      x: 1520,
      y: 220,
      wires: []
    }
  ];

  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(flows, null, 2), 'utf8');
  return flows;
}

if (require.main === module) {
  const flows = buildDownlinkFlow();
  console.log(`Downlink-Flow erfolgreich erzeugt (${flows.length} Nodes) -> ${OUTPUT_FILE}`);
}

module.exports = {
  buildDownlinkFlow
};

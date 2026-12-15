/**
 * @file build-downlink-flow.js
 * @description Erzeugt den eigenstaendigen Node-RED Downlink-Flow (node-red/downlink/downlink-flow.json)
 * fuer den Tab "Downlink Steuerung".
 *
 * Empfaengt neutrale Steuerbefehle ueber Link-In vom Dashboard-Tab ("Thermostat-Uebersicht"),
 * verzweigt sauber nach Hersteller (MClimate Vicki -> fPort 1, dnt LW-eTRV/-C -> fPort 10),
 * kodiert die verifizierten LoRaWAN-Downlink-Bytes und sendet sie per TTI MQTT v3.
 *
 * Alle Nodes sind uebersichtlich von links nach rechts ohne kreuzende Verbindungen angeordnet.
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
    swFamily: 'sw-downlink-family',
    fnEncodeVicki: 'fn-encode-vicki',
    fnEncodeDnt: 'fn-encode-dnt',
    fnBuildTtiMqtt: 'fn-build-tti-mqtt',
    mqttOutDownlink: 'n-mqtt-out-downlink',
    dbgDownlinkSent: 'n-debug-downlink-sent',
    dbgDownlinkError: 'n-debug-downlink-error',

    // Gemeinsame Broker-ID mit node-red/flows.json (wird bei Import automatisch wiederverwendet)
    mqttBroker: 'cfg-tti-mqtt-broker'
  };

  const fnPrepareCommandCode = `
${constantsCode}

// -----------------------------------------------------------------------------
// Schritt 1: Steuerbefehl pruefen & Thermostat-Modell aus global.thermostats lesen
// Erwartet msg.controlCommand = { deviceId, targetTemperature, childLock, frostProtection }
//
// Ausgang 1 -> Weiter zur Modell-Verzweigung (Vicki / dnt LW-eTRV / dnt LW-eTRV-C)
// Ausgang 2 -> Fehler / Abbruch (Debug)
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
// Ausgang 1 -> Kodierter Downlink an TTI MQTT Builder
// Ausgang 2 -> Kodierfehler (Debug)
// -----------------------------------------------------------------------------
const cmd = msg.controlCommand || {};
const encoded = encodeVickiDownlink({
  targetTemperature: cmd.targetTemperature,
  childLock: cmd.childLock
});

if (!encoded.ok) {
  node.status({ fill: 'red', shape: 'ring', text: encoded.errorCode });
  return [null, { payload: { deviceId: msg.deviceId, ...encoded } }];
}

msg.encodedDownlink = encoded;
node.status({ fill: 'green', shape: 'dot', text: 'fPort 1 | ' + encoded.hexPayload });
return [msg, null];
`.trim();

  const fnEncodeDntNodeCode = `
${constantsCode}

${encodeDntCode}

// -----------------------------------------------------------------------------
// Branch 2: dnt LW-eTRV & dnt LW-eTRV-C (fPort 10)
// Ausgang 1 -> Kodierter Downlink an TTI MQTT Builder
// Ausgang 2 -> Kodierfehler (Debug)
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
      name: 'Downlink-Verarbeitung (Modell-Verzweigung -> TTI MQTT v3)',
      style: {
        fill: '#f3e8ff',
        label: true,
        color: '#000000'
      },
      nodes: [
        IDS.linkInControl,
        IDS.fnPrepareCommand,
        IDS.swFamily,
        IDS.fnEncodeVicki,
        IDS.fnEncodeDnt,
        IDS.fnBuildTtiMqtt,
        IDS.mqttOutDownlink,
        IDS.dbgDownlinkSent,
        IDS.dbgDownlinkError
      ],
      x: 34,
      y: 79,
      w: 1412,
      h: 242
    },
    {
      id: IDS.linkInControl,
      type: 'link in',
      z: IDS.tabDownlink,
      g: IDS.grpDownlink,
      name: 'Steuerbefehle aus Dashboard',
      links: ['link-out-dashboard-control'],
      x: 150,
      y: 155,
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
      x: 390,
      y: 155,
      wires: [
        [IDS.swFamily],
        [IDS.dbgDownlinkError]
      ]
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
      y: 155,
      wires: [
        [IDS.fnEncodeVicki],
        [IDS.fnEncodeDnt],
        [IDS.fnEncodeDnt],
        [IDS.dbgDownlinkError]
      ]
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
      x: 925,
      y: 120,
      wires: [
        [IDS.fnBuildTtiMqtt],
        [IDS.dbgDownlinkError]
      ]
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
      x: 935,
      y: 190,
      wires: [
        [IDS.fnBuildTtiMqtt],
        [IDS.dbgDownlinkError]
      ]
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
      x: 1185,
      y: 155,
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
      x: 1365,
      y: 125,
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
      x: 1355,
      y: 190,
      wires: []
    },
    {
      id: IDS.dbgDownlinkError,
      type: 'debug',
      z: IDS.tabDownlink,
      g: IDS.grpDownlink,
      name: 'Downlink-Fehler (Debug)',
      active: true,
      tosidebar: true,
      console: false,
      tostatus: true,
      complete: 'payload',
      targetType: 'msg',
      statusVal: 'payload.errorCode',
      statusType: 'msg',
      x: 925,
      y: 275,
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

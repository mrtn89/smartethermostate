const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { ENTITY_TYPE, DEVICE_FAMILIES } = require('../src/config/constants');
const { buildDemoDataset } = require('../src/demo/demoFixtures');

const FLOWS_PATH = path.resolve(__dirname, '../node-red/flows.json');

const ALLOWED_CORE_TYPES = new Set([
  'tab',
  'group',
  'comment',
  'mqtt-broker',
  'tls-config',
  'mqtt in',
  'http request',
  'inject',
  'function',
  'switch',
  'catch',
  'debug'
]);

function createSandboxHelpers(initialGlobals = {}, initialEnv = {}) {
  const globalStore = { ...initialGlobals };
  const envMap = {
    STELLIO_CONTEXT_DOMAIN: 'olpe.example.org',
    STELLIO_API_URL: 'https://stellio.olpe.example.org',
    TTI_TENANT_ID: 'kreisstadtolpe',
    TTI_APP_ID: 'smarte-thermostate',
    ...initialEnv
  };

  return {
    globalStore,
    global: {
      get: (key) => globalStore[key],
      set: (key, val) => {
        globalStore[key] = val;
      }
    },
    env: {
      get: (key) => envMap[key]
    },
    node: {
      warn: () => {},
      error: () => {},
      status: () => {}
    }
  };
}

function executeFunctionNode(nodeDef, msg, sandbox) {
  const fnCode = `(function(msg, global, env, node, Buffer) {\n${nodeDef.func}\n})`;
  const fn = vm.runInNewContext(fnCode, {
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    JSON,
    Intl,
    Buffer,
    encodeURIComponent,
    decodeURIComponent
  });
  return fn(msg, sandbox.global, sandbox.env, sandbox.node, Buffer);
}

test('node-red/flows.json enthaelt nur den Uplink-Empfang-Flow + schluesselfertige Stellio-Gruppe mit gueltigen Verknuepfungen', () => {
  const flows = JSON.parse(fs.readFileSync(FLOWS_PATH, 'utf8'));
  assert.ok(Array.isArray(flows) && flows.length >= 18);

  const byId = new Map(flows.map((n) => [n.id, n]));
  const tabs = flows.filter((n) => n.type === 'tab');
  assert.equal(tabs.length, 1);
  const tabId = tabs[0].id;

  // Schluesselfertige Stellio-Gruppe ("Send to platform") mit exakt den Original-IDs pruefen
  assert.ok(byId.has('0355d8f45f33b64f'));
  assert.ok(byId.has('5481a9d05288841d'));
  assert.ok(byId.has('48d9ff0a686605bf'));
  assert.ok(byId.has('292be7e0f0463966'));
  assert.ok(byId.has('e829f4fdf3a69987'));
  assert.equal(byId.get('0355d8f45f33b64f').name, 'Send to platform');

  for (const node of flows) {
    assert.ok(ALLOWED_CORE_TYPES.has(node.type), `Nicht unterstuetzter Node-Typ: ${node.type}`);

    if (!['tab', 'mqtt-broker', 'tls-config'].includes(node.type)) {
      assert.equal(node.z, tabId, `Node ${node.id} liegt nicht auf dem Uplink-Tab`);
    }

    if (node.g) {
      assert.ok(byId.has(node.g), `Node ${node.id} verweist auf fehlende Gruppe ${node.g}`);
    }

    if (Array.isArray(node.wires)) {
      for (const portWires of node.wires) {
        for (const targetId of portWires) {
          assert.ok(byId.has(targetId), `Node ${node.id} verweist auf fehlende Ziel-Node ${targetId}`);
          assert.equal(byId.get(targetId).z, node.z, `Wire von ${node.id} zu ${targetId} ueberschreitet Tab-Grenze`);
        }
      }
    }
  }
});

test('Echte Node-RED Function-Nodes verarbeiten Vicki, dnt LW-eTRV/-C & Fehler und uebergeben korrekt an Stellio Prepare POST', () => {
  const flows = JSON.parse(fs.readFileSync(FLOWS_PATH, 'utf8'));
  const byId = new Map(flows.map((n) => [n.id, n]));
  const sandbox = createSandboxHelpers();
  const demo = buildDemoDataset(new Date('2026-12-10T16:30:00Z'));

  // 1. Vicki, dnt LW-eTRV und dnt LW-eTRV-C Uplinks durch die Pipeline bis Stellio Prepare POST
  for (const uplink of demo.uplinks) {
    const unwrapRes = executeFunctionNode(byId.get('fn-unwrap-detect'), { payload: uplink }, sandbox);
    assert.ok(Array.isArray(unwrapRes) && unwrapRes[0] && !unwrapRes[1]);
    const unwrappedMsg = unwrapRes[0];

    const mapperId = unwrappedMsg.deviceFamily === DEVICE_FAMILIES.MCLIMATE_VICKI ? 'fn-map-vicki' : 'fn-map-dnt';
    const mappedMsg = executeFunctionNode(byId.get(mapperId), unwrappedMsg, sandbox);
    const mergedRes = executeFunctionNode(byId.get('fn-validate-merge'), mappedMsg, sandbox);
    assert.ok(Array.isArray(mergedRes) && mergedRes[0] && !mergedRes[1]);

    const toStellioMsg = mergedRes[0];
    assert.ok(Array.isArray(toStellioMsg.payload) && toStellioMsg.payload.length === 1);
    assert.equal(toStellioMsg.payload[0].type, ENTITY_TYPE);

    // Schluesselfertigen Stellio "Prepare POST" Node ausfuehren
    const prepared = executeFunctionNode(byId.get('5481a9d05288841d'), toStellioMsg, sandbox);
    assert.equal(prepared.url, 'https://stellio.olpe.example.org/ngsi-ld/v1/entityOperations/upsert?options=update');
    assert.equal(prepared.headers['Content-Type'], 'application/ld+json');
    assert.equal(prepared.headers['NGSILD-Tenant'], 'ds_infrastructure');
    assert.equal(prepared.payload[0].type, ENTITY_TYPE);
  }

  // 2. Fehlerhafter Payload (uplink_normalized ohne decoded_payload) wird im Fehlerprotokoll gespeichert
  const faultyRes = executeFunctionNode(byId.get('fn-unwrap-detect'), { payload: demo.faultyPayloads[0] }, sandbox);
  assert.ok(Array.isArray(faultyRes) && !faultyRes[0] && faultyRes[1]);
  executeFunctionNode(byId.get('fn-store-error-log'), faultyRes[1], sandbox);
  assert.equal(sandbox.globalStore.thermostatErrors.length, 1);
  assert.equal(sandbox.globalStore.thermostatErrors[0].errorCode, 'MISSING_DECODED_PAYLOAD');

  // 3. Manuelle Abfrage der eingestellten Soll- & gemessenen Ist-Temperaturen pruefen
  const statusListRes = executeFunctionNode(byId.get('fn-get-reset-temps'), { topic: 'get' }, sandbox);
  assert.equal(statusListRes.count, 3);
  assert.equal(statusListRes.payload.length, 3);
  const vickiEntry = statusListRes.payload.find((entry) => entry.deviceId === 'gs-hohen-thermostat-64');
  assert.ok(vickiEntry);
  assert.equal(vickiEntry.aktuell.istTemperatur, 21.6);
  assert.equal(vickiEntry.aktuell.sollTemperatur, 21);

  const resetRes = executeFunctionNode(byId.get('fn-get-reset-temps'), { topic: 'reset' }, sandbox);
  assert.equal(resetRes.count, 0);
  assert.equal(resetRes.payload.length, 0);
});

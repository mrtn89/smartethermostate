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
  'comment',
  'mqtt-broker',
  'tls-config',
  'mqtt in',
  'mqtt out',
  'http in',
  'http response',
  'http request',
  'inject',
  'function',
  'switch',
  'link in',
  'link out',
  'catch',
  'debug'
]);

function createSandboxHelpers(initialGlobals = {}, initialEnv = {}) {
  const globalStore = { ...initialGlobals };
  const envMap = {
    STELLIO_CONTEXT_DOMAIN: 'olpe.example.org',
    STELLIO_ENABLED: 'true',
    STELLIO_BASE_URL: 'https://stellio.olpe.example.org',
    TTI_TENANT_ID: 'kreisstadtolpe',
    TTI_APP_ID: 'smarte-thermostate',
    TTI_DOWNLINK_MODE: 'push',
    APP_TIMEZONE: 'Europe/Berlin',
    DEFAULT_SETBACK_TEMPERATURE: '16',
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
      error: () => {}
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

test('node-red/flows.json ist strukturell intakt, nutzt nur Core-Nodes und alle Verknuepfungen sind gueltig', () => {
  const flows = JSON.parse(fs.readFileSync(FLOWS_PATH, 'utf8'));
  assert.ok(Array.isArray(flows) && flows.length > 50);

  const byId = new Map(flows.map((n) => [n.id, n]));
  const tabIds = new Set(flows.filter((n) => n.type === 'tab').map((n) => n.id));
  assert.equal(tabIds.size, 4);

  for (const node of flows) {
    assert.ok(ALLOWED_CORE_TYPES.has(node.type), `Nicht unterstuetzter Node-Typ: ${node.type}`);

    if (!['tab', 'mqtt-broker', 'tls-config'].includes(node.type)) {
      assert.ok(tabIds.has(node.z), `Node ${node.id} verweist auf fehlenden Tab ${node.z}`);
    }

    if (Array.isArray(node.wires)) {
      for (const portWires of node.wires) {
        for (const targetId of portWires) {
          assert.ok(byId.has(targetId), `Node ${node.id} verweist auf fehlende Ziel-Node ${targetId}`);
          assert.equal(byId.get(targetId).z, node.z, `Wire von ${node.id} zu ${targetId} ueberschreitet Tab-Grenze`);
        }
      }
    }

    if (node.type === 'link out' || node.type === 'link in') {
      assert.ok(Array.isArray(node.links) && node.links.length > 0, `Link-Node ${node.id} hat keine Verknuepfungen`);
      for (const linkedId of node.links) {
        assert.ok(byId.has(linkedId), `Link-Node ${node.id} verweist auf fehlende Node ${linkedId}`);
      }
    }
  }
});

test('Echte Node-RED Function-Nodes aus flows.json verarbeiten Vicki-, dnt- & Fehler-Payloads sowie Downlinks & Zeitplaene in VM-Sandbox', () => {
  const flows = JSON.parse(fs.readFileSync(FLOWS_PATH, 'utf8'));
  const byId = new Map(flows.map((n) => [n.id, n]));
  const sandbox = createSandboxHelpers();
  const demo = buildDemoDataset(new Date('2026-12-10T16:30:00Z')); // 17:30 CET

  // 1. Tab 1 Uplink Pipeline fuer Vicki, dnt LW-eTRV und dnt LW-eTRV-C durchlaufen
  for (const uplink of demo.uplinks) {
    const unwrapRes = executeFunctionNode(byId.get('fn-unwrap-detect'), { payload: uplink }, sandbox);
    assert.ok(Array.isArray(unwrapRes) && unwrapRes[0] && !unwrapRes[1]);
    const unwrappedMsg = unwrapRes[0];

    const mapperId = unwrappedMsg.deviceFamily === DEVICE_FAMILIES.MCLIMATE_VICKI ? 'fn-map-vicki' : 'fn-map-dnt';
    const mappedMsg = executeFunctionNode(byId.get(mapperId), unwrappedMsg, sandbox);
    const mergedRes = executeFunctionNode(byId.get('fn-validate-merge'), mappedMsg, sandbox);
    assert.ok(Array.isArray(mergedRes) && mergedRes[0] && !mergedRes[1]);

    const entity = mergedRes[0].ngsiLdEntity;
    assert.equal(entity.type, ENTITY_TYPE);
    assert.ok(entity.id.startsWith('urn:ngsi-ld:SmartThermostat:'));
  }

  // 2. Fehlerhaften Payload aus Tab 1 pruefen und in Tab 4 speichern
  const faultyRes = executeFunctionNode(byId.get('fn-unwrap-detect'), { payload: demo.faultyPayloads[0] }, sandbox);
  assert.ok(Array.isArray(faultyRes) && !faultyRes[0] && faultyRes[1]);
  executeFunctionNode(byId.get('fn-store-error-log'), faultyRes[1], sandbox);
  assert.equal(sandbox.globalStore.thermostatErrors.length, 1);
  assert.equal(sandbox.globalStore.thermostatErrors[0].errorCode, 'MISSING_DECODED_PAYLOAD');

  // 3. Tab 2 Downlink-Encoder pruefen (Vicki + dnt LW-eTRV-C)
  const prepDown = executeFunctionNode(
    byId.get('fn-prepare-downlink'),
    { deviceId: 'gs-hohen-thermostat-64', targetTemperature: 21.5, childLock: true },
    sandbox
  );
  const encodedVicki = executeFunctionNode(byId.get('fn-encode-vicki-downlink'), prepDown[0], sandbox);
  const ttiMsg = executeFunctionNode(byId.get('fn-build-tti-downlink'), encodedVicki[0], sandbox);
  assert.equal(ttiMsg.topic, 'v3/smarte-thermostate@kreisstadtolpe/devices/gs-hohen-thermostat-64/down/push');
  assert.equal(
    ttiMsg.payload.downlinks[0].frm_payload,
    Buffer.from('5100D70701', 'hex').toString('base64')
  );

  const prepDownDnt = executeFunctionNode(
    byId.get('fn-prepare-downlink'),
    { deviceId: 'sporthalle-foyer-etrv-c', targetTemperature: 21.0, childLock: true },
    sandbox
  );
  const encodedDnt = executeFunctionNode(byId.get('fn-encode-dnt-downlink'), prepDownDnt[0], sandbox);
  const ttiDntMsg = executeFunctionNode(byId.get('fn-build-tti-downlink'), encodedDnt[0], sandbox);
  assert.equal(ttiDntMsg.payload.downlinks[0].f_port, 10);
  assert.equal(ttiDntMsg.payload.downlinks[0].frm_payload, Buffer.from('0D222A39033A', 'hex').toString('base64'));

  // 4. Tab 3 Zeitplan-Evaluator pruefen
  sandbox.globalStore.thermostatSchedules = [
    {
      id: 'sched_vm_test',
      title: 'Testabend',
      type: 'once',
      date: '2026-12-10',
      weekdays: [],
      startTime: '00:00',
      endTime: '23:59',
      eventTemperature: 22,
      returnTemperature: 16,
      childLockDuringEvent: 'unchanged',
      childLockAfterEvent: 'unchanged',
      deviceIds: ['gs-hohen-thermostat-64'],
      enabled: true,
      status: 'scheduled'
    }
  ];
  const schedRes = executeFunctionNode(byId.get('fn-evaluate-schedules'), {}, sandbox);
  assert.ok(Array.isArray(schedRes) && Array.isArray(schedRes[0]) && schedRes[0].length === 1);
  assert.equal(schedRes[0][0].targetTemperature, 22);

  // 5. Tab 4 UI & API Nodes pruefen (Demo-Seed, Overview, Control, UI HTML)
  const freshSandbox = createSandboxHelpers();
  const seedRes = executeFunctionNode(byId.get('fn-seed-demo'), { payload: {} }, freshSandbox);
  assert.equal(seedRes.statusCode, 200);
  assert.equal(seedRes.payload.count, 3);

  const overviewRes = executeFunctionNode(byId.get('fn-get-overview'), { payload: {} }, freshSandbox);
  assert.equal(overviewRes.statusCode, 200);
  assert.equal(overviewRes.payload.thermostats.length, 3);
  assert.ok(overviewRes.payload.errors.length >= 2);

  const ctrlRes = executeFunctionNode(
    byId.get('fn-control-thermostat'),
    {
      req: { params: { deviceId: 'gs-hohen-thermostat-64' } },
      payload: { targetTemperature: 20.5, childLock: false }
    },
    freshSandbox
  );
  assert.equal(ctrlRes[0].statusCode, 200);
  assert.equal(ctrlRes[1].deviceId, 'gs-hohen-thermostat-64');

  const uiRes = executeFunctionNode(byId.get('fn-serve-ui'), {}, freshSandbox);
  assert.equal(uiRes.statusCode, 200);
  assert.ok(uiRes.payload.includes('Smarte Thermostate'));
});

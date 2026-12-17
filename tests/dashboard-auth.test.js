const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const DASHBOARD_FLOW_PATH = path.resolve(__dirname, '../node-red/dashboard/dashboard-flow.json');

function loadAuthNode() {
  const flows = JSON.parse(fs.readFileSync(DASHBOARD_FLOW_PATH, 'utf8'));
  const node = flows.find((n) => n.id === 'fn-dashboard-auth');
  assert.ok(node, 'fn-dashboard-auth muss in dashboard-flow.json vorhanden sein');
  return node;
}

function createAuthSandbox({ env = {}, provideCrypto = true } = {}) {
  const flowStore = {};
  const globalStore = provideCrypto ? { crypto } : {};
  const envMap = {
    DASHBOARD_AUTH_USER: 'hausmeister',
    DASHBOARD_AUTH_PASS: 'Geheim!2026',
    ...env
  };

  return {
    flowStore,
    globalStore,
    flow: {
      get: (key) => flowStore[key],
      set: (key, val) => {
        flowStore[key] = val;
      }
    },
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
      status: () => {},
      warn: () => {},
      error: () => {}
    }
  };
}

function runAuthNode(nodeDef, req, sandbox) {
  const msg = { req };
  const fnCode = `(function(msg, flow, global, env, node, Buffer) {\n${nodeDef.func}\n})`;
  const fn = vm.runInNewContext(fnCode, {
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Buffer
  });
  return fn(msg, sandbox.flow, sandbox.global, sandbox.env, sandbox.node, Buffer);
}

function basicHeader(user, pass) {
  return 'Basic ' + Buffer.from(`${user}:${pass}`, 'utf8').toString('base64');
}

test('Basic Auth erlaubt gueltige und lehnt ungueltige Zugangsdaten ab (mit crypto und Fallback)', () => {
  const authNode = loadAuthNode();

  for (const provideCrypto of [true, false]) {
    const sandbox = createAuthSandbox({ provideCrypto });

    // Fehlendes Passwort/User in Env -> 503
    const unconfigured = createAuthSandbox({
      env: { DASHBOARD_AUTH_USER: '', DASHBOARD_AUTH_PASS: '' },
      provideCrypto
    });
    const res503 = runAuthNode(authNode, { headers: {}, ip: '10.0.0.1' }, unconfigured);
    assert.equal(res503[0], null);
    assert.equal(res503[1].statusCode, 503);

    // Ohne Header -> 401
    const resNoAuth = runAuthNode(authNode, { headers: {}, ip: '10.0.0.1' }, sandbox);
    assert.equal(resNoAuth[0], null);
    assert.equal(resNoAuth[1].statusCode, 401);

    // Falsches Passwort (auch andere Laenge) -> 401
    const resWrongPass = runAuthNode(
      authNode,
      { headers: { authorization: basicHeader('hausmeister', 'kurz') }, ip: '10.0.0.1' },
      sandbox
    );
    assert.equal(resWrongPass[0], null);
    assert.equal(resWrongPass[1].statusCode, 401);

    // Falscher Benutzer -> 401
    const resWrongUser = runAuthNode(
      authNode,
      { headers: { authorization: basicHeader('admin', 'Geheim!2026') }, ip: '10.0.0.1' },
      sandbox
    );
    assert.equal(resWrongUser[0], null);
    assert.equal(resWrongUser[1].statusCode, 401);

    // Korrekte Zugangsdaten -> erlaubt und Fehlversuche zurueckgesetzt
    const resOk = runAuthNode(
      authNode,
      { headers: { authorization: basicHeader('hausmeister', 'Geheim!2026') }, ip: '10.0.0.1' },
      sandbox
    );
    assert.ok(resOk[0]);
    assert.equal(resOk[1], null);
    assert.equal(sandbox.flowStore.dashboardAuthFailures['10.0.0.1'], undefined);
  }
});

test('X-Forwarded-For wird ohne DASHBOARD_TRUST_PROXY ignoriert (kein Spoofing-Bypass)', () => {
  const authNode = loadAuthNode();
  const sandbox = createAuthSandbox();

  for (let i = 1; i <= 5; i++) {
    const res = runAuthNode(
      authNode,
      {
        ip: '192.168.1.50',
        headers: {
          authorization: basicHeader('hausmeister', 'falsch'),
          'x-forwarded-for': `203.0.113.${i}`
        }
      },
      sandbox
    );
    assert.equal(res[1].statusCode, 401);
  }

  // 6. Versuch mit erneut gefaelschtem X-Forwarded-For muss mit 429 blockiert werden
  const blocked = runAuthNode(
    authNode,
    {
      ip: '192.168.1.50',
      headers: {
        authorization: basicHeader('hausmeister', 'Geheim!2026'),
        'x-forwarded-for': '203.0.113.99'
      }
    },
    sandbox
  );
  assert.equal(blocked[0], null);
  assert.equal(blocked[1].statusCode, 429);
});

test('Mit DASHBOARD_TRUST_PROXY=true wird der letzte X-Forwarded-For-Eintrag genutzt', () => {
  const authNode = loadAuthNode();
  const sandbox = createAuthSandbox({ env: { DASHBOARD_TRUST_PROXY: 'true' } });

  // Angreifer faelscht den linken Eintrag, der vertrauenswuerdige Proxy haengt 198.51.100.7 rechts an
  for (let i = 1; i <= 5; i++) {
    const res = runAuthNode(
      authNode,
      {
        ip: '10.0.0.2',
        headers: {
          authorization: basicHeader('hausmeister', 'falsch'),
          'x-forwarded-for': `203.0.113.${i}, 198.51.100.7`
        }
      },
      sandbox
    );
    assert.equal(res[1].statusCode, 401);
  }

  // Selber echter Client hinter Proxy wird blockiert
  const blocked = runAuthNode(
    authNode,
    {
      ip: '10.0.0.2',
      headers: {
        authorization: basicHeader('hausmeister', 'Geheim!2026'),
        'x-forwarded-for': '203.0.113.200, 198.51.100.7'
      }
    },
    sandbox
  );
  assert.equal(blocked[0], null);
  assert.equal(blocked[1].statusCode, 429);

  // Anderer echter Client hinter demselben Proxy bleibt frei
  const otherClient = runAuthNode(
    authNode,
    {
      ip: '10.0.0.2',
      headers: {
        authorization: basicHeader('hausmeister', 'Geheim!2026'),
        'x-forwarded-for': '198.51.100.8'
      }
    },
    sandbox
  );
  assert.ok(otherClient[0]);
  assert.equal(otherClient[1], null);
});

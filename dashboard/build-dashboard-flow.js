/**
 * @file build-dashboard-flow.js
 * @description Erzeugt einen eigenstaendigen Node-RED Flow (dashboard/dashboard-flow.json)
 * fuer den Tab "Thermostat-Uebersicht" inklusive Basic-Auth-Absicherung pro Endpunkt.
 *
 * Der Flow ist komplett unabhaengig von node-red/flows.json und kann separat in Node-RED
 * importiert werden. Die Daten werden direkt aus dem gemeinsamen globalen Kontext
 * (global.thermostats) gelesen.
 *
 * Zugriffsschutz (siehe docs/sicherheit-und-zugriff.md):
 * - Aktueller Stand: Basic Auth direkt im Flow ueber DASHBOARD_AUTH_USER / DASHBOARD_AUTH_PASS
 * - Wuenschenswerter Zielzustand: Zentrale Absicherung ueber Plattform-API-Gateway (APISIX)
 */

const fs = require('fs');
const path = require('path');

const DASHBOARD_DIR = __dirname;
const OUTPUT_FILE = path.join(DASHBOARD_DIR, 'dashboard-flow.json');

/**
 * Baut aus index.html, styles.css und app.js ein eigenstaendiges HTML-Dokument
 * fuer die Auslieferung ueber Node-RED (GET /thermostate).
 *
 * @returns {string} Standalone-HTML fuer das Thermostat-Dashboard
 */
function buildStandaloneDashboardHtml() {
  const html = fs.readFileSync(path.join(DASHBOARD_DIR, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(DASHBOARD_DIR, 'styles.css'), 'utf8');
  const js = fs.readFileSync(path.join(DASHBOARD_DIR, 'app.js'), 'utf8');

  return html
    .replace('<link rel="stylesheet" href="./styles.css" />', `<style>\n${css}\n</style>`)
    .replace('<script src="./app.js"></script>', `<script>\n${js}\n</script>`);
}

function buildDashboardFlow() {
  const standaloneHtml = buildStandaloneDashboardHtml();

  const IDS = {
    tabDashboard: 'tab-thermostat-uebersicht',
    cmtOverview: 'cmt-dashboard-overview',
    grpHttp: 'grp-dashboard-http',
    httpInPage: 'n-http-in-dashboard',
    fnAuthCheck: 'fn-dashboard-auth',
    httpResAuthError: 'n-http-res-auth-error',
    swFormatRoute: 'sw-dashboard-format',
    fnServePage: 'fn-serve-dashboard',
    httpResPage: 'n-http-res-dashboard',
    fnGetData: 'fn-get-dashboard-data',
    httpResApi: 'n-http-res-dashboard-api'
  };

  const fnAuthCheckCode = `
// -----------------------------------------------------------------------------
// Basic-Auth-Pruefung pro Endpunkt (Option 2, siehe docs/sicherheit-und-zugriff.md)
// Zugangsdaten werden ueber Umgebungsvariablen gesetzt (Tab-Eigenschaften -> Env
// oder Container-Env), niemals im Klartext im Git-Repo:
//   DASHBOARD_AUTH_USER
//   DASHBOARD_AUTH_PASS
//
// Ausgang 1 -> Zugriff erlaubt (weiter zu HTML/JSON-Auslieferung)
// Ausgang 2 -> Zugriff verweigert (HTTP 401 / 429 / 503)
// -----------------------------------------------------------------------------
const expectedUser = String(env.get('DASHBOARD_AUTH_USER') || '').trim();
const expectedPass = String(env.get('DASHBOARD_AUTH_PASS') || '');

// Fail-Closed: Ohne konfigurierte Zugangsdaten bleibt der Endpunkt geschlossen
if (!expectedUser || !expectedPass) {
  msg.statusCode = 503;
  msg.headers = { 'Content-Type': 'text/plain; charset=utf-8' };
  msg.payload = 'Dashboard-Zugriffsschutz nicht konfiguriert: Bitte DASHBOARD_AUTH_USER und DASHBOARD_AUTH_PASS in den Node-RED Tab-Umgebungsvariablen setzen.';
  node.status({ fill: 'red', shape: 'ring', text: 'Auth nicht konfiguriert' });
  return [null, msg];
}

// Einfacher Brute-Force-Schutz pro Client-IP (max. 5 Fehlversuche, danach 60s Sperre)
const clientIp =
  (msg.req?.headers?.['x-forwarded-for'] || '').split(',')[0].trim() ||
  msg.req?.ip ||
  'unknown';
const now = Date.now();
const failures = flow.get('dashboardAuthFailures') || {};
const entry = failures[clientIp];

if (entry && entry.blockedUntil && entry.blockedUntil > now) {
  const retrySec = Math.ceil((entry.blockedUntil - now) / 1000);
  msg.statusCode = 429;
  msg.headers = {
    'Content-Type': 'text/plain; charset=utf-8',
    'Retry-After': String(retrySec)
  };
  msg.payload = 'Zu viele fehlgeschlagene Anmeldeversuche. Bitte in ' + retrySec + ' Sekunden erneut versuchen.';
  return [null, msg];
}

const authHeader = msg.req?.headers?.authorization || '';
if (authHeader.startsWith('Basic ')) {
  const decoded = Buffer.from(authHeader.slice(6), 'base64').toString('utf8');
  const separatorIndex = decoded.indexOf(':');
  if (separatorIndex !== -1) {
    const user = decoded.slice(0, separatorIndex);
    const pass = decoded.slice(separatorIndex + 1);

    if (user === expectedUser && pass === expectedPass) {
      if (failures[clientIp]) {
        delete failures[clientIp];
        flow.set('dashboardAuthFailures', failures);
      }
      node.status({ fill: 'green', shape: 'dot', text: 'Login OK (' + user + ')' });
      return [msg, null];
    }
  }

  // Fehlversuch zaehlen (nur wenn tatsaechlich ein falscher Login gesendet wurde)
  const count = (entry && entry.count ? entry.count : 0) + 1;
  failures[clientIp] = {
    count,
    blockedUntil: count >= 5 ? now + 60000 : 0
  };
  flow.set('dashboardAuthFailures', failures);
  node.status({ fill: 'yellow', shape: 'ring', text: 'Fehlversuch (' + count + '/5)' });
}

msg.statusCode = 401;
msg.headers = {
  'WWW-Authenticate': 'Basic realm="Smarte Thermostate"',
  'Content-Type': 'text/plain; charset=utf-8'
};
msg.payload = 'Anmeldung erforderlich';
return [null, msg];
`.trim();

  const fnServePageCode = `
// -----------------------------------------------------------------------------
// Liefert den Dashboard-Prototypen (/dashboard) als eigenstaendige HTML-Seite aus
// -----------------------------------------------------------------------------
msg.headers = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-cache'
};
msg.payload = ${JSON.stringify(standaloneHtml)};
return msg;
`.trim();

  const fnGetDataCode = `
// -----------------------------------------------------------------------------
// JSON-Daten fuer das Dashboard (GET /thermostate?format=json)
// Liest alle automatisch erfassten Thermostate aus dem globalen Kontext
// (global.thermostats) inklusive vorheriger und aktueller Temperaturen.
// -----------------------------------------------------------------------------
const thermostats = global.get('thermostats') || {};
const list = Object.values(thermostats)
  .sort((a, b) => String(a.deviceId || '').localeCompare(String(b.deviceId || '')))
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

    return {
      deviceId: item.deviceId,
      name: item.name || item.deviceId,
      modell: item.modelName || item.deviceFamily || 'unbekannt',
      einheit: '°C',
      aktuell,
      vorherig,
      aenderungen
    };
  });

msg.headers = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store'
};
msg.payload = {
  ok: true,
  count: list.length,
  updatedAt: new Date().toISOString(),
  thermostats: list
};

node.status({
  fill: list.length > 0 ? 'blue' : 'yellow',
  shape: list.length > 0 ? 'dot' : 'ring',
  text: list.length + ' Thermostat(e) ausgeliefert'
});

return msg;
`.trim();

  const flows = [
    {
      id: IDS.tabDashboard,
      type: 'tab',
      label: 'Thermostat-Übersicht',
      disabled: false,
      info: 'Eigenstaendiger Flow fuer die dynamische Browser-Uebersicht aller erfassten Thermostate (Vorherige vs. Aktuelle Werte). Aufruf ueber GET /thermostate mit Basic-Auth-Pruefung ueber DASHBOARD_AUTH_USER und DASHBOARD_AUTH_PASS.'
    },
    {
      id: IDS.cmtOverview,
      type: 'comment',
      z: IDS.tabDashboard,
      name: 'Zugriffsschutz: Basic Auth im Flow (DASHBOARD_AUTH_USER & DASHBOARD_AUTH_PASS in Tab-Umgebungsvariablen setzen | Zielzustand: APISIX-Gateway, siehe docs/sicherheit-und-zugriff.md)',
      info: 'Eigenstaendiger Node-RED Tab. Liest direkt aus global.thermostats, das vom Uplink-Empfangs-Flow automatisch befuellt wird.',
      x: 610,
      y: 40,
      wires: []
    },
    {
      id: IDS.grpHttp,
      type: 'group',
      z: IDS.tabDashboard,
      name: 'Dashboard HTTP-Endpunkt (geschützt per Basic Auth – HTML & JSON)',
      style: {
        fill: '#e3f2fd',
        label: true,
        color: '#000000'
      },
      nodes: [
        IDS.httpInPage,
        IDS.fnAuthCheck,
        IDS.httpResAuthError,
        IDS.swFormatRoute,
        IDS.fnServePage,
        IDS.httpResPage,
        IDS.fnGetData,
        IDS.httpResApi
      ],
      x: 34,
      y: 79,
      w: 1172,
      h: 162
    },
    {
      id: IDS.httpInPage,
      type: 'http in',
      z: IDS.tabDashboard,
      g: IDS.grpHttp,
      name: 'GET /thermostate',
      url: '/thermostate',
      method: 'get',
      upload: false,
      swaggerDoc: '',
      x: 145,
      y: 120,
      wires: [[IDS.fnAuthCheck]]
    },
    {
      id: IDS.fnAuthCheck,
      type: 'function',
      z: IDS.tabDashboard,
      g: IDS.grpHttp,
      name: 'Basic Auth prüfen',
      func: fnAuthCheckCode,
      outputs: 2,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 365,
      y: 120,
      wires: [
        [IDS.swFormatRoute],
        [IDS.httpResAuthError]
      ]
    },
    {
      id: IDS.swFormatRoute,
      type: 'switch',
      z: IDS.tabDashboard,
      g: IDS.grpHttp,
      name: 'HTML oder JSON?',
      property: 'req.query.format',
      propertyType: 'msg',
      rules: [
        { t: 'neq', v: 'json', vt: 'str' },
        { t: 'eq', v: 'json', vt: 'str' }
      ],
      checkall: 'false',
      repair: false,
      outputs: 2,
      x: 590,
      y: 120,
      wires: [
        [IDS.fnServePage],
        [IDS.fnGetData]
      ]
    },
    {
      id: IDS.httpResAuthError,
      type: 'http response',
      z: IDS.tabDashboard,
      g: IDS.grpHttp,
      name: 'Auth-Fehler (401/429/503)',
      statusCode: '',
      headers: {},
      x: 615,
      y: 200,
      wires: []
    },
    {
      id: IDS.fnServePage,
      type: 'function',
      z: IDS.tabDashboard,
      g: IDS.grpHttp,
      name: 'Dashboard HTML ausliefern',
      func: fnServePageCode,
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 865,
      y: 120,
      wires: [[IDS.httpResPage]]
    },
    {
      id: IDS.httpResPage,
      type: 'http response',
      z: IDS.tabDashboard,
      g: IDS.grpHttp,
      name: 'HTML Response',
      statusCode: '200',
      headers: {},
      x: 1105,
      y: 120,
      wires: []
    },
    {
      id: IDS.fnGetData,
      type: 'function',
      z: IDS.tabDashboard,
      g: IDS.grpHttp,
      name: 'Thermostat-Daten laden (Vorher vs. Aktuell)',
      func: fnGetDataCode,
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 865,
      y: 200,
      wires: [[IDS.httpResApi]]
    },
    {
      id: IDS.httpResApi,
      type: 'http response',
      z: IDS.tabDashboard,
      g: IDS.grpHttp,
      name: 'JSON Response',
      statusCode: '200',
      headers: {},
      x: 1105,
      y: 200,
      wires: []
    }
  ];

  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(flows, null, 2), 'utf8');
  return flows;
}

if (require.main === module) {
  const flows = buildDashboardFlow();
  console.log(`Dashboard-Flow erfolgreich erzeugt (${flows.length} Nodes) -> ${OUTPUT_FILE}`);
}

module.exports = {
  buildDashboardFlow,
  buildStandaloneDashboardHtml
};

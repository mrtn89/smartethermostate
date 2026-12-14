/**
 * @file build-dashboard-flow.js
 * @description Erzeugt einen eigenstaendigen Node-RED Flow (dashboard/dashboard-flow.json)
 * fuer den Tab "Thermostat-Uebersicht".
 *
 * Der Flow ist komplett unabhaengig von node-red/flows.json und kann separat in Node-RED
 * importiert werden. Die Daten werden direkt aus dem gemeinsamen globalen Kontext
 * (global.thermostats) gelesen.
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
    swFormatRoute: 'sw-dashboard-format',
    fnServePage: 'fn-serve-dashboard',
    httpResPage: 'n-http-res-dashboard',
    httpInApi: 'n-http-in-dashboard-api',
    fnGetData: 'fn-get-dashboard-data',
    httpResApi: 'n-http-res-dashboard-api'
  };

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
// JSON-Daten fuer das Dashboard (GET /thermostate?format=json oder /thermostate/data)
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
      info: 'Eigenstaendiger Flow fuer die dynamische Browser-Uebersicht aller erfassten Thermostate (Vorherige vs. Aktuelle Werte). Aufruf ueber GET /thermostate.'
    },
    {
      id: IDS.cmtOverview,
      type: 'comment',
      z: IDS.tabDashboard,
      name: 'Dashboard-Prototyp: Browser-Aufruf unter /thermostate (Datenabruf ueber /thermostate?format=json – funktioniert auch hinter Reverse-Proxy/Unterpfad)',
      info: 'Eigenstaendiger Node-RED Tab. Liest direkt aus global.thermostats, das vom Uplink-Empfangs-Flow automatisch befuellt wird.',
      x: 520,
      y: 40,
      wires: []
    },
    {
      id: IDS.grpHttp,
      type: 'group',
      z: IDS.tabDashboard,
      name: 'Dashboard HTTP-Endpunkte (Browser-Übersicht & JSON-Daten)',
      style: {
        fill: '#e3f2fd',
        label: true,
        color: '#000000'
      },
      nodes: [
        IDS.httpInPage,
        IDS.swFormatRoute,
        IDS.fnServePage,
        IDS.httpResPage,
        IDS.httpInApi,
        IDS.fnGetData,
        IDS.httpResApi
      ],
      x: 34,
      y: 79,
      w: 972,
      h: 142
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
      x: 150,
      y: 120,
      wires: [[IDS.swFormatRoute]]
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
      x: 360,
      y: 120,
      wires: [
        [IDS.fnServePage],
        [IDS.fnGetData]
      ]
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
      x: 630,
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
      x: 890,
      y: 120,
      wires: []
    },
    {
      id: IDS.httpInApi,
      type: 'http in',
      z: IDS.tabDashboard,
      g: IDS.grpHttp,
      name: 'GET /thermostate/data',
      url: '/thermostate/data',
      method: 'get',
      upload: false,
      swaggerDoc: '',
      x: 165,
      y: 180,
      wires: [[IDS.fnGetData]]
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
      x: 630,
      y: 180,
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
      x: 890,
      y: 180,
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

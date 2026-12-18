/**
 * @file build-dashboard-flow.js
 * @description Erzeugt einen eigenstaendigen Node-RED Flow (node-red/dashboard/dashboard-flow.json)
 * fuer den Tab "Thermostat-Uebersicht" inklusive Basic-Auth-Absicherung pro Endpunkt,
 * persistenter Raumzuordnung (sensorPlacement -> sensor-placements.json) und
 * Weiterleitung von Steuerbefehlen per Link-Out an Tab "Downlink Steuerung".
 *
 * Alle Nodes sind uebersichtlich von links nach rechts ohne kreuzende Verbindungen angeordnet.
 */

const fs = require('fs');
const path = require('path');

const DASHBOARD_DIR = __dirname;
const ROOT_DIR = path.resolve(DASHBOARD_DIR, '../..');
const DEFAULT_PLACEMENTS_FILE = path.join(ROOT_DIR, 'config', 'sensor-placements.json');
const OUTPUT_FILE = path.join(DASHBOARD_DIR, 'dashboard-flow.json');

function buildStandaloneDashboardHtml() {
  const html = fs.readFileSync(path.join(DASHBOARD_DIR, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(DASHBOARD_DIR, 'styles.css'), 'utf8');
  const js = fs.readFileSync(path.join(DASHBOARD_DIR, 'app.js'), 'utf8');

  return html
    .replace('<link rel="stylesheet" href="./styles.css" />', `<style>\n${css}\n</style>`)
    .replace('<script src="./app.js"></script>', `<script>\n${js}\n</script>`);
}

function loadDefaultSensorPlacements() {
  return JSON.parse(fs.readFileSync(DEFAULT_PLACEMENTS_FILE, 'utf8'));
}

function buildDashboardFlow() {
  const standaloneHtml = buildStandaloneDashboardHtml();
  const defaultPlacements = loadDefaultSensorPlacements();

  const IDS = {
    tabDashboard: 'tab-thermostat-uebersicht',
    cmtOverview: 'cmt-dashboard-overview',
    grpHttp: 'grp-dashboard-http',
    httpInPage: 'n-http-in-dashboard',
    httpInPost: 'n-http-in-dashboard-post',
    fnAuthCheck: 'fn-dashboard-auth',
    httpResAuthError: 'n-http-res-auth-error',
    fnRouteRequest: 'fn-dashboard-route',
    fnServePage: 'fn-serve-dashboard',
    httpResPage: 'n-http-res-dashboard',
    fnGetData: 'fn-get-dashboard-data',
    httpResApi: 'n-http-res-dashboard-api',
    fnSavePlacement: 'fn-save-placement',
    httpResSave: 'n-http-res-save-placement',
    fileOutPlacements: 'n-file-out-dashboard-placements',
    fnHandleControl: 'fn-handle-control-command',
    httpResControl: 'n-http-res-control',
    linkOutControl: 'link-out-dashboard-control',
    catchFileWrite: 'n-catch-dashboard-file',
    fnFileWriteStatus: 'fn-dashboard-file-status'
  };

  const fnAuthCheckCode = `
// -----------------------------------------------------------------------------
// Basic-Auth-Pruefung pro Endpunkt (GET & POST /thermostate)
// Zugangsdaten ueber Umgebungsvariablen setzen (Tab-Eigenschaften -> Env
// oder Container-Env), niemals im Klartext im Git-Repo:
//   DASHBOARD_AUTH_USER
//   DASHBOARD_AUTH_PASS
// Optional (nur hinter einem vertrauenswuerdigen Reverse Proxy aktivieren):
//   DASHBOARD_TRUST_PROXY=true (nutzt den letzten X-Forwarded-For-Eintrag)
//
// Fuer natives crypto.timingSafeEqual in Node-RED kann in settings.js unter
// functionGlobalContext { crypto: require('crypto') } bereitgestellt werden;
// andernfalls greift ein zeitkonstanter Buffer-Vergleich als Fallback.
//
// Ausgang 1 -> Zugriff erlaubt
// Ausgang 2 -> Zugriff verweigert (HTTP 401 / 429 / 503)
// -----------------------------------------------------------------------------
const expectedUser = String(env.get('DASHBOARD_AUTH_USER') || '').trim();
const expectedPass = String(env.get('DASHBOARD_AUTH_PASS') || '');

if (!expectedUser || !expectedPass) {
  msg.statusCode = 503;
  msg.headers = {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store'
  };
  msg.payload = 'Dienst vorübergehend nicht verfügbar.';
  node.warn('Dashboard-Zugriffsschutz nicht konfiguriert: Bitte DASHBOARD_AUTH_USER und DASHBOARD_AUTH_PASS in den Umgebungsvariablen setzen.');
  node.status({ fill: 'red', shape: 'ring', text: 'Auth nicht konfiguriert' });
  return [null, msg];
}

const cryptoMod =
  (typeof global !== 'undefined' && global.get && global.get('crypto')) ||
  (typeof crypto !== 'undefined' ? crypto : null);

function constantTimeEqual(a, b) {
  const strA = String(a);
  const strB = String(b);
  if (
    cryptoMod &&
    typeof cryptoMod.createHash === 'function' &&
    typeof cryptoMod.timingSafeEqual === 'function'
  ) {
    const hashA = cryptoMod.createHash('sha256').update(strA, 'utf8').digest();
    const hashB = cryptoMod.createHash('sha256').update(strB, 'utf8').digest();
    return cryptoMod.timingSafeEqual(hashA, hashB);
  }
  const bufA = Buffer.from(strA, 'utf8');
  const bufB = Buffer.from(strB, 'utf8');
  const len = Math.max(bufA.length, bufB.length);
  let diff = bufA.length ^ bufB.length;
  for (let i = 0; i < len; i++) {
    diff |= (bufA[i] || 0) ^ (bufB[i] || 0);
  }
  return diff === 0;
}

const MAX_ATTEMPTS = 5;
const BLOCK_MS = 60000;
const WINDOW_MS = 15 * 60 * 1000;
const MAX_TRACKED_IPS = 1000;
const MAX_AUTH_HEADER_LENGTH = 2048;

const trustProxy = ['true', '1', 'yes'].includes(
  String(env.get('DASHBOARD_TRUST_PROXY') || '').trim().toLowerCase()
);
const forwardedIps = trustProxy
  ? String(msg.req?.headers?.['x-forwarded-for'] || '')
      .split(',')
      .map((ip) => ip.trim())
      .filter(Boolean)
  : [];
const clientIp =
  forwardedIps[forwardedIps.length - 1] ||
  msg.req?.ip ||
  msg.req?.socket?.remoteAddress ||
  'unknown';
const now = Date.now();
const failures = flow.get('dashboardAuthFailures') || {};
let failuresDirty = false;

// Abgelaufene Sperren und alte Fehlversuchs-Eintraege bereinigen (verhindert Memory-Wachstum
// und setzt count nach Ablauf der Sperrzeit bzw. des Zeitfensters sauber zurueck).
for (const ip of Object.keys(failures)) {
  const item = failures[ip];
  const blockExpired = item && item.blockedUntil && item.blockedUntil <= now;
  const windowExpired = item && !item.blockedUntil && (now - (item.lastAttempt || 0)) >= WINDOW_MS;
  if (!item || blockExpired || windowExpired) {
    delete failures[ip];
    failuresDirty = true;
  }
}

const trackedIps = Object.keys(failures);
if (trackedIps.length > MAX_TRACKED_IPS) {
  trackedIps
    .sort((a, b) => (failures[a].lastAttempt || 0) - (failures[b].lastAttempt || 0))
    .slice(0, trackedIps.length - MAX_TRACKED_IPS)
    .forEach((ip) => {
      delete failures[ip];
    });
  failuresDirty = true;
}

const entry = failures[clientIp];

if (entry && entry.blockedUntil && entry.blockedUntil > now) {
  if (failuresDirty) {
    flow.set('dashboardAuthFailures', failures);
  }
  const retrySec = Math.ceil((entry.blockedUntil - now) / 1000);
  msg.statusCode = 429;
  msg.headers = {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'Retry-After': String(retrySec)
  };
  msg.payload = 'Zu viele fehlgeschlagene Anmeldeversuche. Bitte in ' + retrySec + ' Sekunden erneut versuchen.';
  return [null, msg];
}

function recordFailure() {
  const count = (entry && entry.count ? entry.count : 0) + 1;
  const blockedUntil = count >= MAX_ATTEMPTS ? now + BLOCK_MS : 0;
  failures[clientIp] = {
    count,
    lastAttempt: now,
    blockedUntil
  };
  flow.set('dashboardAuthFailures', failures);
  node.status({ fill: 'yellow', shape: 'ring', text: 'Fehlversuch (' + count + '/' + MAX_ATTEMPTS + ')' });
  if (blockedUntil > 0) {
    node.warn('Dashboard-Login gesperrt fuer IP ' + clientIp + ' (' + count + '/' + MAX_ATTEMPTS + ' Fehlversuche, ' + Math.ceil(BLOCK_MS / 1000) + ' s).');
  }
}

const rawAuthHeader = msg.req?.headers?.authorization;
const authHeader = typeof rawAuthHeader === 'string' ? rawAuthHeader : '';

if (authHeader.length > MAX_AUTH_HEADER_LENGTH) {
  recordFailure();
} else {
  const basicMatch = /^basic\\s+/i.exec(authHeader);
  if (basicMatch) {
    const decoded = Buffer.from(authHeader.slice(basicMatch[0].length), 'base64').toString('utf8');
    const separatorIndex = decoded.indexOf(':');
    if (separatorIndex !== -1) {
      const user = decoded.slice(0, separatorIndex);
      const pass = decoded.slice(separatorIndex + 1);

      const userOk = constantTimeEqual(user, expectedUser);
      const passOk = constantTimeEqual(pass, expectedPass);
      if (userOk && passOk) {
        if (failures[clientIp]) {
          delete failures[clientIp];
          failuresDirty = true;
        }
        if (failuresDirty) {
          flow.set('dashboardAuthFailures', failures);
        }
        msg.authUser = user;
        if (msg.req && msg.req.headers) {
          delete msg.req.headers.authorization;
        }
        node.status({ fill: 'green', shape: 'dot', text: 'Login OK (' + user + ')' });
        return [msg, null];
      }
    }

    recordFailure();
  } else if (failuresDirty) {
    flow.set('dashboardAuthFailures', failures);
  }
}

msg.statusCode = 401;
msg.headers = {
  'WWW-Authenticate': 'Basic realm="Smarte Thermostate"',
  'Content-Type': 'text/plain; charset=utf-8',
  'Cache-Control': 'no-store'
};
msg.payload = 'Anmeldung erforderlich';
return [null, msg];
`.trim();

  const fnRouteRequestCode = `
// -----------------------------------------------------------------------------
// Verteilt authentifizierte Anfragen an /thermostate:
//   Ausgang 1 -> GET HTML (Dashboard-Oberflaeche)
//   Ausgang 2 -> GET ?format=json (Thermostat-Daten + Raumzuordnungen)
//   Ausgang 3 -> POST action=setPlacement (Raumzuordnung speichern)
//   Ausgang 4 -> POST action=sendControl (Steuerbefehl an Downlink-Tab)
// -----------------------------------------------------------------------------
const method = String(msg.req?.method || 'GET').toUpperCase();
if (method === 'POST') {
  const body = typeof msg.payload === 'string' ? JSON.parse(msg.payload || '{}') : (msg.payload || {});
  msg.payload = body;
  if (body.action === 'sendControl') {
    return [null, null, null, msg];
  }
  return [null, null, msg, null];
}
if (msg.req?.query?.format === 'json') {
  return [null, msg, null, null];
}
return [msg, null, null, null];
`.trim();

  const fnServePageCode = `
// -----------------------------------------------------------------------------
// Liefert das Dashboard (/node-red/dashboard) als eigenstaendige HTML-Seite aus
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
// Liest global.thermostats, global.sensorPlacements, global.pendingCommands
// und prueft automatisch, ob ein gesendeter Befehl durch einen neueren Uplink
// bereits bestaetigt wurde.
// -----------------------------------------------------------------------------
const DEFAULT_PLACEMENTS = ${JSON.stringify(defaultPlacements)};
const thermostats = global.get('thermostats') || {};
const rawPlacements = global.get('sensorPlacements') || DEFAULT_PLACEMENTS;
const pendingMap = { ...(global.get('pendingCommands') || {}) };
const savedBeforeFrost = global.get('savedBeforeFrost') || {};
let pendingChanged = false;

function normalizeEntry(deviceId, entry) {
  const def = DEFAULT_PLACEMENTS[deviceId] || {};
  if (typeof entry === 'string') {
    const cleanRoom = entry.trim() && entry.trim() !== '-' ? entry.trim() : null;
    return { sensorPlacement: cleanRoom, serialNumber: def.serialNumber || null };
  }
  if (entry && typeof entry === 'object') {
    const cleanRoom =
      typeof entry.sensorPlacement === 'string' && entry.sensorPlacement.trim() && entry.sensorPlacement.trim() !== '-'
        ? entry.sensorPlacement.trim()
        : null;
    const cleanSn =
      typeof entry.serialNumber === 'string' && entry.serialNumber.trim() && entry.serialNumber.trim() !== '-'
        ? entry.serialNumber.trim()
        : (def.serialNumber || null);
    return { sensorPlacement: cleanRoom, serialNumber: cleanSn };
  }
  return {
    sensorPlacement: def.sensorPlacement || null,
    serialNumber: def.serialNumber || null
  };
}

const placements = {};
for (const key of new Set([...Object.keys(DEFAULT_PLACEMENTS), ...Object.keys(rawPlacements)])) {
  const norm = normalizeEntry(key, rawPlacements[key]);
  if (norm.sensorPlacement || norm.serialNumber) {
    placements[key] = norm;
  }
}

const list = Object.values(thermostats)
  .sort((a, b) => String(a.deviceId || '').localeCompare(String(b.deviceId || ''), 'de', { numeric: true }))
  .map((item) => {
    const ist = typeof item.temperature === 'number' ? item.temperature : null;
    const soll = typeof item.targetTemperature === 'number' ? item.targetTemperature : null;
    const ventil = typeof item.openLevel === 'number' ? item.openLevel : null;
    const kindersicherung = typeof item.childLock === 'boolean' ? item.childLock : null;
    const betriebsmodus = item.operatingMode || null;
    const prev = item.previousReading || null;
    const norm = placements[item.deviceId] || normalizeEntry(item.deviceId, null);
    const sensorPlacement = norm.sensorPlacement || item.sensorPlacement || null;
    const serialNumber = norm.serialNumber || item.serialNumber || null;

    // Pruefen, ob ein ausstehender Steuerbefehl inzwischen durch einen neueren Uplink uebernommen wurde
    let pendingCommand = pendingMap[item.deviceId] || null;
    if (pendingCommand && item.dateObserved && pendingCommand.sentAt) {
      const obsMs = Date.parse(item.dateObserved);
      const sentMs = Date.parse(pendingCommand.sentAt);
      const tempMatches =
        soll !== null &&
        typeof pendingCommand.targetTemperature === 'number' &&
        Math.abs(soll - pendingCommand.targetTemperature) <= 0.6;
      if (!Number.isNaN(obsMs) && !Number.isNaN(sentMs) && obsMs > sentMs && tempMatches) {
        delete pendingMap[item.deviceId];
        pendingCommand = null;
        pendingChanged = true;
      }
    }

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
      deviceFamily: item.deviceFamily || null,
      sensorPlacement,
      serialNumber,
      name: item.name || item.deviceId,
      modell: item.modelName || item.deviceFamily || 'unbekannt',
      einheit: '°C',
      batterieSpannung: typeof item.batteryVoltage === 'number' ? item.batteryVoltage : null,
      batterieStand: typeof item.batteryLevel === 'number' ? item.batteryLevel : null,
      batterieSchwach: typeof item.lowBattery === 'boolean' ? item.lowBattery : null,
      aktuell,
      vorherig,
      aenderungen,
      pendingCommand,
      savedBeforeFrost: savedBeforeFrost[item.deviceId] || null
    };
  });

if (pendingChanged) {
  global.set('pendingCommands', pendingMap);
}

msg.headers = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store'
};
msg.payload = {
  ok: true,
  count: list.length,
  updatedAt: new Date().toISOString(),
  placements,
  thermostats: list
};

node.status({
  fill: list.length > 0 ? 'blue' : 'yellow',
  shape: list.length > 0 ? 'dot' : 'ring',
  text: list.length + ' Thermostat(e) ausgeliefert'
});

return msg;
`.trim();

  const fnSavePlacementCode = `
// -----------------------------------------------------------------------------
// Speichert Raumzuordnung & Seriennummer (POST action=setPlacement)
// Ausgang 1 -> HTTP JSON Response an den Browser
// Ausgang 2 -> JSON-Inhalt an file-Node (sensor-placements.json)
// -----------------------------------------------------------------------------
const DEFAULT_PLACEMENTS = ${JSON.stringify(defaultPlacements)};
const body = msg.payload || {};
const deviceId = typeof body.deviceId === 'string' ? body.deviceId.trim() : '';
const rawRoom = typeof body.sensorPlacement === 'string' ? body.sensorPlacement.trim() : '';
const rawSerial = typeof body.serialNumber === 'string' ? body.serialNumber.trim() : '';
const sensorPlacement = rawRoom && rawRoom !== '-' ? rawRoom : null;
const serialNumber = rawSerial && rawSerial !== '-' ? rawSerial : null;

if (!deviceId) {
  msg.statusCode = 400;
  msg.headers = { 'Content-Type': 'application/json; charset=utf-8' };
  msg.payload = { ok: false, error: 'deviceId fehlt.' };
  return [msg, null];
}

const rawCurrent = global.get('sensorPlacements') || DEFAULT_PLACEMENTS;
const current = {};
for (const [key, val] of Object.entries(rawCurrent)) {
  const def = DEFAULT_PLACEMENTS[key] || {};
  if (typeof val === 'string') {
    const r = val.trim() && val.trim() !== '-' ? val.trim() : null;
    if (r || def.serialNumber) {
      current[key] = { sensorPlacement: r, serialNumber: def.serialNumber || null };
    }
  } else if (val && typeof val === 'object') {
    const r = typeof val.sensorPlacement === 'string' && val.sensorPlacement.trim() && val.sensorPlacement.trim() !== '-'
      ? val.sensorPlacement.trim()
      : null;
    const s = typeof val.serialNumber === 'string' && val.serialNumber.trim() && val.serialNumber.trim() !== '-'
      ? val.serialNumber.trim()
      : null;
    if (r || s) {
      current[key] = { sensorPlacement: r, serialNumber: s };
    }
  }
}

if (sensorPlacement || serialNumber) {
  current[deviceId] = { sensorPlacement, serialNumber };
} else {
  delete current[deviceId];
}

const sorted = {};
Object.keys(current)
  .sort((a, b) => a.localeCompare(b, 'de', { numeric: true }))
  .forEach((key) => {
    sorted[key] = current[key];
  });

global.set('sensorPlacements', sorted);

const thermostats = global.get('thermostats') || {};
if (thermostats[deviceId]) {
  thermostats[deviceId].sensorPlacement = sensorPlacement;
  thermostats[deviceId].serialNumber = serialNumber;
  global.set('thermostats', thermostats);
}

node.status({ fill: 'green', shape: 'dot', text: 'Gespeichert: ' + deviceId });

msg.statusCode = 200;
msg.headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
msg.payload = {
  ok: true,
  deviceId,
  sensorPlacement,
  serialNumber,
  placements: sorted
};

return [msg, { payload: JSON.stringify(sorted, null, 2) + '\\n' }];
`.trim();

  const fnHandleControlCode = `
// -----------------------------------------------------------------------------
// Nimmt Einzel- oder Sammelsteuerbefehle entgegen (POST action=sendControl),
// speichert den Wartestatus in global.pendingCommands und uebergibt jeden
// Befehl ueber Ausgang 2 (Link-Out) an den separaten Tab "Downlink Steuerung".
//
// Ausgang 1 -> HTTP JSON Response an den Browser
// Ausgang 2 -> Array von Steuerbefehlen an Link-Out ("Downlink Steuerung")
// -----------------------------------------------------------------------------
const body = msg.payload || {};
const rawIds = Array.isArray(body.deviceIds)
  ? body.deviceIds
  : typeof body.deviceId === 'string'
    ? [body.deviceId]
    : [];
const deviceIds = rawIds
  .map((id) => String(id || '').trim())
  .filter((id) => id.length > 0);

const targetTemperature = Number(body.targetTemperature);
const frostProtection = Boolean(body.frostProtection);
const childLock = typeof body.childLock === 'boolean' ? body.childLock : null;

if (deviceIds.length === 0 || !Number.isFinite(targetTemperature) || targetTemperature < 5 || targetTemperature > 30) {
  msg.statusCode = 400;
  msg.headers = { 'Content-Type': 'application/json; charset=utf-8' };
  msg.payload = { ok: false, error: 'Ungueltige Geraeteauswahl oder Solltemperatur (5-30 °C).' };
  return [msg, null];
}

const thermostats = global.get('thermostats') || {};
const pendingMap = { ...(global.get('pendingCommands') || {}) };
const savedBeforeFrost = { ...(global.get('savedBeforeFrost') || {}) };
const nowIso = new Date().toISOString();
const commandMessages = [];

for (const deviceId of deviceIds) {
  const dev = thermostats[deviceId] || {};
  const prevSoll = typeof dev.targetTemperature === 'number' ? dev.targetTemperature : null;

  if (frostProtection && prevSoll !== null && prevSoll > 6.0) {
    savedBeforeFrost[deviceId] = prevSoll;
  } else if (!frostProtection && targetTemperature > 6.0) {
    savedBeforeFrost[deviceId] = targetTemperature;
  }

  pendingMap[deviceId] = {
    targetTemperature,
    frostProtection,
    childLock,
    sentAt: nowIso
  };

  commandMessages.push({
    controlCommand: {
      deviceId,
      deviceFamily: dev.deviceFamily || null,
      applicationId: dev.applicationId || null,
      targetTemperature,
      frostProtection,
      childLock
    }
  });
}

global.set('pendingCommands', pendingMap);
global.set('savedBeforeFrost', savedBeforeFrost);

node.status({
  fill: 'blue',
  shape: 'dot',
  text: commandMessages.length + ' Befehl(e) -> ' + targetTemperature.toFixed(1) + ' °C'
});

msg.statusCode = 200;
msg.headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
msg.payload = {
  ok: true,
  queuedCount: commandMessages.length,
  deviceIds,
  targetTemperature,
  frostProtection,
  childLock,
  sentAt: nowIso
};

return [msg, commandMessages];
`.trim();

  const fnFileWriteStatusCode = `
node.status({
  fill: 'yellow',
  shape: 'ring',
  text: 'Nur RAM (Datei nicht schreibbar)'
});
return null;
`.trim();

  const flows = [
    {
      id: IDS.tabDashboard,
      type: 'tab',
      label: 'Thermostat-Übersicht',
      disabled: false,
      info: 'Eigenstaendiger Flow fuer die dynamische Browser-Uebersicht aller erfassten Thermostate inkl. Basic Auth, editierbarer Raumzuordnung (sensorPlacement) und Anbindung an den separaten Tab "Downlink Steuerung".'
    },
    {
      id: IDS.cmtOverview,
      type: 'comment',
      z: IDS.tabDashboard,
      name: 'Zugriffsschutz: Basic Auth im Flow (DASHBOARD_AUTH_USER & DASHBOARD_AUTH_PASS in Tab-Env) | Steuerbefehle gehen per Link-Out an Tab "Downlink Steuerung"',
      info: 'Siehe docs/sicherheit-und-zugriff.md und docs/downlink-protokoll.md.',
      x: 580,
      y: 40,
      wires: []
    },
    {
      id: IDS.grpHttp,
      type: 'group',
      z: IDS.tabDashboard,
      name: 'Dashboard HTTP-Endpunkt (Basic Auth – HTML, JSON, Raumzuordnung & Steuerung)',
      style: {
        fill: '#e3f2fd',
        label: true,
        color: '#000000'
      },
      nodes: [
        IDS.httpInPage,
        IDS.httpInPost,
        IDS.fnAuthCheck,
        IDS.httpResAuthError,
        IDS.fnRouteRequest,
        IDS.fnServePage,
        IDS.httpResPage,
        IDS.fnGetData,
        IDS.httpResApi,
        IDS.fnSavePlacement,
        IDS.httpResSave,
        IDS.fileOutPlacements,
        IDS.fnHandleControl,
        IDS.httpResControl,
        IDS.linkOutControl,
        IDS.catchFileWrite,
        IDS.fnFileWriteStatus
      ],
      x: 34,
      y: 79,
      w: 1322,
      h: 442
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
      id: IDS.httpInPost,
      type: 'http in',
      z: IDS.tabDashboard,
      g: IDS.grpHttp,
      name: 'POST /thermostate',
      url: '/thermostate',
      method: 'post',
      upload: false,
      swaggerDoc: '',
      x: 150,
      y: 185,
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
      x: 375,
      y: 150,
      wires: [
        [IDS.fnRouteRequest],
        [IDS.httpResAuthError]
      ]
    },
    {
      id: IDS.fnRouteRequest,
      type: 'function',
      z: IDS.tabDashboard,
      g: IDS.grpHttp,
      name: 'Anfrage routen (HTML / JSON / Raum / Steuerung)',
      func: fnRouteRequestCode,
      outputs: 4,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 660,
      y: 150,
      wires: [
        [IDS.fnServePage],
        [IDS.fnGetData],
        [IDS.fnSavePlacement],
        [IDS.fnHandleControl]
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
      x: 625,
      y: 255,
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
      x: 985,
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
      x: 1235,
      y: 120,
      wires: []
    },
    {
      id: IDS.fnGetData,
      type: 'function',
      z: IDS.tabDashboard,
      g: IDS.grpHttp,
      name: 'Thermostat-Daten laden',
      func: fnGetDataCode,
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 980,
      y: 185,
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
      x: 1235,
      y: 185,
      wires: []
    },
    {
      id: IDS.fnSavePlacement,
      type: 'function',
      z: IDS.tabDashboard,
      g: IDS.grpHttp,
      name: 'Raumzuordnung speichern',
      func: fnSavePlacementCode,
      outputs: 2,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 980,
      y: 265,
      wires: [
        [IDS.httpResSave],
        [IDS.fileOutPlacements]
      ]
    },
    {
      id: IDS.httpResSave,
      type: 'http response',
      z: IDS.tabDashboard,
      g: IDS.grpHttp,
      name: 'Raum-Response',
      statusCode: '',
      headers: {},
      x: 1235,
      y: 245,
      wires: []
    },
    {
      id: IDS.fileOutPlacements,
      type: 'file',
      z: IDS.tabDashboard,
      g: IDS.grpHttp,
      name: 'sensor-placements.json schreiben',
      filename: 'sensor-placements.json',
      filenameType: 'str',
      appendNewline: false,
      createDir: true,
      overwriteFile: 'true',
      encoding: 'utf8',
      x: 1235,
      y: 300,
      wires: []
    },
    {
      id: IDS.fnHandleControl,
      type: 'function',
      z: IDS.tabDashboard,
      g: IDS.grpHttp,
      name: 'Steuerbefehl an Downlink-Tab',
      func: fnHandleControlCode,
      outputs: 2,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 985,
      y: 385,
      wires: [
        [IDS.httpResControl],
        [IDS.linkOutControl]
      ]
    },
    {
      id: IDS.httpResControl,
      type: 'http response',
      z: IDS.tabDashboard,
      g: IDS.grpHttp,
      name: 'Steuer-Response',
      statusCode: '',
      headers: {},
      x: 1235,
      y: 365,
      wires: []
    },
    {
      id: IDS.linkOutControl,
      type: 'link out',
      z: IDS.tabDashboard,
      g: IDS.grpHttp,
      name: 'An Downlink Steuerung (Tab 3)',
      mode: 'link',
      links: ['link-in-downlink-control'],
      x: 1245,
      y: 425,
      wires: []
    },
    {
      id: IDS.catchFileWrite,
      type: 'catch',
      z: IDS.tabDashboard,
      g: IDS.grpHttp,
      name: 'Schreibfehler abfangen',
      scope: [IDS.fileOutPlacements],
      uncaught: false,
      x: 625,
      y: 475,
      wires: [[IDS.fnFileWriteStatus]]
    },
    {
      id: IDS.fnFileWriteStatus,
      type: 'function',
      z: IDS.tabDashboard,
      g: IDS.grpHttp,
      name: 'Dateistatus melden',
      func: fnFileWriteStatusCode,
      outputs: 1,
      timeout: 0,
      noerr: 0,
      initialize: '',
      finalize: '',
      libs: [],
      x: 955,
      y: 475,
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
  buildStandaloneDashboardHtml,
  loadDefaultSensorPlacements
};

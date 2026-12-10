/**
 * @file dev-server.js
 * @description Lokaler HTTP-Server (ohne externe Abhaengigkeiten) mit identischer Geschaeftslogik
 * und Benutzeroberflaeche wie die Node-RED-Flows. Ermoeglicht Browser-Vorschau und API-Tests.
 */

const fs = require('fs');
const path = require('path');
const http = require('http');

const { MAX_COMMAND_LOG_ENTRIES } = require('../../src/config/constants');
const { processUplinkPipeline } = require('../../src/uplink/processUplinkPipeline');
const { createErrorRecord, appendErrorRecord } = require('../../src/uplink/errorRecord');
const { buildTtiDownlinkMessage } = require('../../src/downlink/buildTtiDownlinkMessage');
const {
  getLocalDateTimeParts,
  validateScheduleInput,
  evaluateSchedules,
  stopScheduleImmediately
} = require('../../src/scheduler/scheduleEvaluator');
const { buildDemoDataset } = require('../../src/demo/demoFixtures');

const UI_DIR = path.resolve(__dirname, '../../src/ui');

/**
 * Liest den Request-Body eines eingehenden HTTP-Requests vollstaendig als UTF-8 Text.
 *
 * @param {http.IncomingMessage} req
 * @returns {Promise<string>}
 */
function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

/**
 * Erzeugt die komplette Anwendungs-Instanz inkl. In-Memory/JSON-Zustandsspeicher und HTTP-Server.
 *
 * @param {object} [options={}]
 * @returns {http.Server} HTTP-Server mit Hilfsmethoden fuer Tests (state, processUplink, evaluateSchedulesNow)
 */
function createAppServer(options = {}) {
  const dataFile = options.dataFile || null;
  const timeZone = options.timeZone || process.env.APP_TIMEZONE || 'Europe/Berlin';
  const contextDomain = options.contextDomain || process.env.STELLIO_CONTEXT_DOMAIN || '{{ DOMAIN }}';
  const tenantId = options.tenantId || process.env.TTI_TENANT_ID || 'kreisstadtolpe';
  const appId = options.appId || process.env.TTI_APP_ID || 'smarte-thermostate';
  const downlinkMode = options.downlinkMode || process.env.TTI_DOWNLINK_MODE || 'push';
  const stellioEnabled = options.stellioEnabled !== undefined
    ? Boolean(options.stellioEnabled)
    : process.env.STELLIO_ENABLED === 'true';
  const stellioBaseUrl = options.stellioBaseUrl || process.env.STELLIO_BASE_URL || '';
  const stellioBearerToken = options.stellioBearerToken || process.env.STELLIO_BEARER_TOKEN || '';
  const defaultSetbackTemperature = Number(
    options.defaultSetbackTemperature ?? process.env.DEFAULT_SETBACK_TEMPERATURE ?? 16
  );

  const state = {
    thermostats: {},
    metadata: {},
    schedules: [],
    errors: [],
    commandLog: []
  };

  if (dataFile && fs.existsSync(dataFile)) {
    try {
      const persisted = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
      Object.assign(state, persisted);
    } catch (_readErr) {
      // Beschaedigte lokale Cache-Datei ignorieren
    }
  }

  function persistState() {
    if (!dataFile) {
      return;
    }
    fs.mkdirSync(path.dirname(dataFile), { recursive: true });
    fs.writeFileSync(dataFile, JSON.stringify(state, null, 2), 'utf8');
  }

  function recordError(record) {
    state.errors = appendErrorRecord(state.errors, record);
    persistState();
    return record;
  }

  async function forwardToStellio(entity, deviceId, deviceFamily) {
    if (!stellioEnabled) {
      return { skipped: true };
    }

    if (options.stellioClient && typeof options.stellioClient.upsertEntity === 'function') {
      await options.stellioClient.upsertEntity(entity);
      return { ok: true };
    }

    if (!stellioBaseUrl || stellioBaseUrl.includes('example.org')) {
      return { skipped: true };
    }

    const endpoint = `${stellioBaseUrl.replace(/\/+$/, '')}/ngsi-ld/v1/entityOperations/upsert?options=update`;
    const headers = {
      'Content-Type': 'application/ld+json'
    };
    if (stellioBearerToken) {
      headers.Authorization = `Bearer ${stellioBearerToken}`;
    }

    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify([entity])
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      throw new Error(`Stellio HTTP ${response.status}: ${errorText || response.statusText}`);
    }

    return { ok: true, deviceId, deviceFamily };
  }

  async function processUplink(rawInput) {
    // Vorab bekannte deviceId auslesen, um Metadaten (z. B. deviceFamilyOverride) anzuwenden
    let candidateDeviceId = null;
    try {
      const preview = typeof rawInput === 'string' ? JSON.parse(rawInput) : rawInput;
      const eventData = preview && preview.data ? preview.data : preview;
      const ids =
        (eventData && eventData.end_device_ids) ||
        (preview && preview.end_device_ids) ||
        (preview && Array.isArray(preview.identifiers) && preview.identifiers[0] && preview.identifiers[0].device_ids) ||
        {};
      candidateDeviceId = ids.device_id || null;
    } catch (_err) {
      candidateDeviceId = null;
    }

    const existingMeta = candidateDeviceId ? state.metadata[candidateDeviceId] || {} : null;
    const existingThermostat = candidateDeviceId ? state.thermostats[candidateDeviceId] : null;
    const mergedMeta = existingMeta
      ? {
          ...existingMeta,
          detectedDeviceFamily: existingThermostat ? existingThermostat.deviceFamily : undefined
        }
      : null;

    const result = processUplinkPipeline(rawInput, {
      deviceMetadata: mergedMeta,
      contextDomain
    });

    if (Array.isArray(result.warningRecords)) {
      for (const warning of result.warningRecords) {
        recordError(warning);
      }
    }

    if (!result.ok) {
      recordError(result.errorRecord);
      return result;
    }

    const { reading, ngsiLdEntity, deviceFamily } = result;
    const prev = state.thermostats[reading.deviceId] || {};
    const meta = state.metadata[reading.deviceId] || {};

    // Warteschlangen-Hinweis aufheben, sobald ein neuerer Uplink nach Absenden des Downlinks eintrifft
    let pendingCommand = prev.pendingCommand || null;
    if (pendingCommand && Date.parse(reading.dateObserved) > Date.parse(pendingCommand.createdAt)) {
      pendingCommand = null;
    }

    const mergedThermostat = {
      ...prev,
      ...reading,
      name: meta.name || prev.name || reading.name || reading.deviceId,
      building: meta.building || prev.building || '',
      description: meta.description || prev.description || reading.description || '',
      defaultSetbackTemperature:
        meta.defaultSetbackTemperature !== undefined
          ? meta.defaultSetbackTemperature
          : (prev.defaultSetbackTemperature !== undefined ? prev.defaultSetbackTemperature : defaultSetbackTemperature),
      deviceFamilyOverride: meta.deviceFamilyOverride || '',
      deviceFamily,
      pendingCommand,
      lastEntity: ngsiLdEntity
    };

    state.thermostats[reading.deviceId] = mergedThermostat;
    persistState();

    try {
      await forwardToStellio(ngsiLdEntity, reading.deviceId, deviceFamily);
    } catch (stellioError) {
      const stellioRecord = createErrorRecord({
        severity: 'error',
        stage: 'stellio',
        errorCode: 'STELLIO_UPSERT_FAILED',
        message: `Uebertragung an Stellio fehlgeschlagen: ${stellioError.message}`,
        deviceId: reading.deviceId,
        deviceFamily,
        rawPayload: ngsiLdEntity
      });
      recordError(stellioRecord);
    }

    return {
      ok: true,
      deviceFamily,
      reading: mergedThermostat,
      entity: ngsiLdEntity,
      warningRecords: result.warningRecords || []
    };
  }

  async function dispatchDownlink({ deviceId, targetTemperature, childLock, source = 'manual', reason = '' }) {
    const thermostat = state.thermostats[deviceId];
    const meta = state.metadata[deviceId] || {};
    const deviceFamily = meta.deviceFamilyOverride || (thermostat && thermostat.deviceFamily);

    if (!thermostat && !deviceFamily) {
      return {
        ok: false,
        statusCode: 404,
        errorCode: 'THERMOSTAT_NOT_FOUND',
        errorMessage: `Thermostat "${deviceId}" wurde nicht gefunden.`
      };
    }

    const built = buildTtiDownlinkMessage({
      deviceId,
      deviceFamily,
      targetTemperature,
      childLock,
      tenantId,
      appId,
      mode: downlinkMode,
      confirmed: true
    });

    if (!built.ok) {
      const errRec = createErrorRecord({
        severity: 'error',
        stage: 'downlink',
        errorCode: built.errorCode,
        message: built.errorMessage,
        deviceId,
        deviceFamily,
        rawPayload: { targetTemperature, childLock, source }
      });
      recordError(errRec);
      return {
        ok: false,
        statusCode: 400,
        errorCode: built.errorCode,
        errorMessage: built.errorMessage
      };
    }

    if (typeof options.downlinkSink === 'function') {
      await options.downlinkSink(built);
    }

    const logEntry = {
      id: `cmd_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      deviceId,
      deviceFamily,
      source,
      reason: reason || built.summary,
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

    state.commandLog.unshift(logEntry);
    if (state.commandLog.length > MAX_COMMAND_LOG_ENTRIES) {
      state.commandLog = state.commandLog.slice(0, MAX_COMMAND_LOG_ENTRIES);
    }

    if (state.thermostats[deviceId]) {
      state.thermostats[deviceId] = {
        ...state.thermostats[deviceId],
        pendingCommand: {
          summary: built.summary,
          hexPayload: built.hexPayload,
          targetTemperature: built.normalizedTargetTemperature,
          childLock: built.childLock,
          createdAt: built.createdAt
        }
      };
    }

    persistState();
    return {
      ok: true,
      statusCode: 200,
      command: logEntry,
      thermostat: state.thermostats[deviceId]
    };
  }

  async function evaluateSchedulesNow(nowDate = new Date()) {
    const evaluation = evaluateSchedules(state.schedules, nowDate, timeZone);
    state.schedules = evaluation.updatedSchedules;
    const sentCommands = [];

    for (const cmd of evaluation.commandsToSend) {
      const dispatched = await dispatchDownlink(cmd);
      if (dispatched.ok) {
        sentCommands.push(dispatched.command);
      }
    }
    persistState();
    return {
      localTime: evaluation.localTime,
      commandsSent: sentCommands
    };
  }

  function buildOverviewPayload() {
    const nowParts = getLocalDateTimeParts(new Date(), timeZone);
    const thermostats = Object.values(state.thermostats).sort((a, b) =>
      String(a.name || a.deviceId).localeCompare(String(b.name || b.deviceId), 'de')
    );

    return {
      ok: true,
      thermostats,
      schedules: state.schedules,
      errors: state.errors,
      commandLog: state.commandLog,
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
          activeScheduleCount: state.schedules.filter((s) => s.status === 'active').length,
          openErrorCount: state.errors.filter((e) => !e.acknowledged).length
        }
      }
    };
  }

  const server = http.createServer(async (req, res) => {
    try {
      const requestUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const pathname = requestUrl.pathname;
      const method = req.method.toUpperCase();

      // Statische UI-Routen
      if (method === 'GET' && pathname === '/') {
        res.writeHead(302, { Location: '/thermostate' });
        res.end();
        return;
      }
      if (method === 'GET' && pathname === '/thermostate') {
        const html = fs.readFileSync(path.join(UI_DIR, 'index.html'), 'utf8');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
        return;
      }
      if (method === 'GET' && pathname === '/styles.css') {
        const css = fs.readFileSync(path.join(UI_DIR, 'styles.css'), 'utf8');
        res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
        res.end(css);
        return;
      }
      if (method === 'GET' && pathname === '/app.js') {
        const js = fs.readFileSync(path.join(UI_DIR, 'app.js'), 'utf8');
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        res.end(js);
        return;
      }

      // API: Gesamtuebersicht
      if (method === 'GET' && pathname === '/api/overview') {
        sendJson(res, 200, buildOverviewPayload());
        return;
      }

      // API: Uplink einspielen (Webhook / Test)
      if (method === 'POST' && pathname === '/api/uplink') {
        const rawBody = await readRequestBody(req);
        const result = await processUplink(rawBody);
        sendJson(res, result.ok ? 200 : 400, result);
        return;
      }

      // API: Thermostat steuern
      const controlMatch = pathname.match(/^\/api\/thermostats\/([^/]+)\/control$/);
      if (method === 'POST' && controlMatch) {
        const deviceId = decodeURIComponent(controlMatch[1]);
        const rawBody = await readRequestBody(req);
        let parsedBody = {};
        try {
          parsedBody = rawBody ? JSON.parse(rawBody) : {};
        } catch (_err) {
          sendJson(res, 400, { ok: false, errorCode: 'INVALID_JSON', errorMessage: 'Ungueltiges JSON im Request-Body.' });
          return;
        }
        const dispatched = await dispatchDownlink({
          deviceId,
          targetTemperature: parsedBody.targetTemperature,
          childLock: parsedBody.childLock,
          source: parsedBody.source || 'manual',
          reason: parsedBody.reason || ''
        });
        sendJson(res, dispatched.statusCode, dispatched);
        return;
      }

      // API: Raum-/Geraetemetadaten aktualisieren
      const metaMatch = pathname.match(/^\/api\/thermostats\/([^/]+)\/meta$/);
      if (method === 'PUT' && metaMatch) {
        const deviceId = decodeURIComponent(metaMatch[1]);
        const rawBody = await readRequestBody(req);
        const body = rawBody ? JSON.parse(rawBody) : {};

        const prevMeta = state.metadata[deviceId] || {};
        const nextMeta = {
          name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : (prevMeta.name || deviceId),
          building: typeof body.building === 'string' ? body.building.trim() : (prevMeta.building || ''),
          description: typeof body.description === 'string' ? body.description.trim() : (prevMeta.description || ''),
          defaultSetbackTemperature:
            body.defaultSetbackTemperature !== undefined && Number.isFinite(Number(body.defaultSetbackTemperature))
              ? Number(body.defaultSetbackTemperature)
              : (prevMeta.defaultSetbackTemperature ?? defaultSetbackTemperature),
          deviceFamilyOverride: typeof body.deviceFamilyOverride === 'string' ? body.deviceFamilyOverride.trim() : ''
        };
        state.metadata[deviceId] = nextMeta;

        if (state.thermostats[deviceId]) {
          const updatedThermostat = {
            ...state.thermostats[deviceId],
            ...nextMeta
          };
          if (nextMeta.deviceFamilyOverride) {
            updatedThermostat.deviceFamily = nextMeta.deviceFamilyOverride;
            updatedThermostat.supportsChildLock = nextMeta.deviceFamilyOverride !== 'dnt-lw-etrv';
          }
          state.thermostats[deviceId] = updatedThermostat;
        }
        persistState();
        sendJson(res, 200, { ok: true, thermostat: state.thermostats[deviceId] || { deviceId, ...nextMeta } });
        return;
      }

      // API: Zeitplaene abrufen / erstellen
      if (method === 'GET' && pathname === '/api/schedules') {
        sendJson(res, 200, { ok: true, schedules: state.schedules });
        return;
      }
      if (method === 'POST' && pathname === '/api/schedules') {
        const rawBody = await readRequestBody(req);
        const body = rawBody ? JSON.parse(rawBody) : {};
        const validated = validateScheduleInput(body);
        if (!validated.ok) {
          sendJson(res, 400, validated);
          return;
        }
        state.schedules.unshift(validated.schedule);
        const evalResult = await evaluateSchedulesNow(new Date());
        const saved = state.schedules.find((s) => s.id === validated.schedule.id) || validated.schedule;
        sendJson(res, 201, { ok: true, schedule: saved, commandsSent: evalResult.commandsSent });
        return;
      }

      // API: Zeitplan vorzeitig beenden & absenken
      const stopSchedMatch = pathname.match(/^\/api\/schedules\/([^/]+)\/stop$/);
      if (method === 'POST' && stopSchedMatch) {
        const scheduleId = decodeURIComponent(stopSchedMatch[1]);
        const idx = state.schedules.findIndex((s) => s.id === scheduleId);
        if (idx === -1) {
          sendJson(res, 404, { ok: false, errorCode: 'SCHEDULE_NOT_FOUND', errorMessage: 'Zeitplan nicht gefunden.' });
          return;
        }
        const stopped = stopScheduleImmediately(state.schedules[idx], new Date().toISOString(), timeZone);
        state.schedules[idx] = stopped.updatedSchedule;
        const commandsSent = [];
        for (const cmd of stopped.commandsToSend) {
          const dispatched = await dispatchDownlink(cmd);
          if (dispatched.ok) {
            commandsSent.push(dispatched.command);
          }
        }
        persistState();
        sendJson(res, 200, { ok: true, schedule: stopped.updatedSchedule, commandsSent });
        return;
      }

      // API: Zeitplan aktualisieren / loeschen
      const schedItemMatch = pathname.match(/^\/api\/schedules\/([^/]+)$/);
      if (schedItemMatch) {
        const scheduleId = decodeURIComponent(schedItemMatch[1]);
        const idx = state.schedules.findIndex((s) => s.id === scheduleId);
        if (idx === -1) {
          sendJson(res, 404, { ok: false, errorCode: 'SCHEDULE_NOT_FOUND', errorMessage: 'Zeitplan nicht gefunden.' });
          return;
        }
        if (method === 'PUT') {
          const rawBody = await readRequestBody(req);
          const body = rawBody ? JSON.parse(rawBody) : {};
          const mergedInput = { ...state.schedules[idx], ...body, id: scheduleId };
          const validated = validateScheduleInput(mergedInput);
          if (!validated.ok) {
            sendJson(res, 400, validated);
            return;
          }
          state.schedules[idx] = validated.schedule;
          await evaluateSchedulesNow(new Date());
          sendJson(res, 200, { ok: true, schedule: state.schedules[idx] });
          return;
        }
        if (method === 'DELETE') {
          state.schedules.splice(idx, 1);
          persistState();
          sendJson(res, 200, { ok: true });
          return;
        }
      }

      // API: Fehlerprotokoll
      if (method === 'GET' && pathname === '/api/errors') {
        sendJson(res, 200, { ok: true, errors: state.errors });
        return;
      }
      const ackMatch = pathname.match(/^\/api\/errors\/([^/]+)\/acknowledge$/);
      if (method === 'POST' && ackMatch) {
        const errorId = decodeURIComponent(ackMatch[1]);
        const entry = state.errors.find((item) => item.id === errorId);
        if (!entry) {
          sendJson(res, 404, { ok: false, errorCode: 'ERROR_NOT_FOUND', errorMessage: 'Fehlereintrag nicht gefunden.' });
          return;
        }
        entry.acknowledged = true;
        entry.acknowledgedAt = new Date().toISOString();
        persistState();
        sendJson(res, 200, { ok: true, error: entry });
        return;
      }
      if (
        (method === 'POST' && pathname === '/api/errors/clear-acknowledged') ||
        (method === 'DELETE' && pathname === '/api/errors')
      ) {
        state.errors = state.errors.filter((item) => !item.acknowledged);
        persistState();
        sendJson(res, 200, { ok: true, remaining: state.errors.length });
        return;
      }

      // API: Beispieldaten laden (Demo)
      if (method === 'POST' && pathname === '/api/demo/seed') {
        const demo = buildDemoDataset(new Date());
        for (const [devId, meta] of Object.entries(demo.metadataByDevice)) {
          state.metadata[devId] = { ...(state.metadata[devId] || {}), ...meta };
        }
        for (const uplink of demo.uplinks) {
          await processUplink(uplink);
        }
        for (const faulty of demo.faultyPayloads) {
          await processUplink(faulty);
        }
        for (const sampleSched of demo.sampleSchedules) {
          if (!state.schedules.some((existing) => existing.id === sampleSched.id)) {
            state.schedules.push(sampleSched);
          }
        }
        await evaluateSchedulesNow(new Date());
        persistState();
        sendJson(res, 200, buildOverviewPayload());
        return;
      }

      sendJson(res, 404, { ok: false, errorCode: 'NOT_FOUND', errorMessage: `Route nicht gefunden: ${method} ${pathname}` });
    } catch (unexpectedError) {
      sendJson(res, 500, {
        ok: false,
        errorCode: 'INTERNAL_SERVER_ERROR',
        errorMessage: unexpectedError.message
      });
    }
  });

  server.appState = state;
  server.processUplink = processUplink;
  server.dispatchDownlink = dispatchDownlink;
  server.evaluateSchedulesNow = evaluateSchedulesNow;

  return server;
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  const dataFile = path.resolve(__dirname, '../data/dev-server-state.json');
  const server = createAppServer({ dataFile, stellioEnabled: false });

  const schedulerInterval = setInterval(() => {
    server.evaluateSchedulesNow(new Date()).catch((err) => {
      console.error('Scheduler-Fehler:', err);
    });
  }, 60 * 1000);
  schedulerInterval.unref();

  server.listen(port, '0.0.0.0', () => {
    console.log(`Smarte Thermostate Dev-Server laeuft auf http://0.0.0.0:${port}/thermostate`);
  });
}

module.exports = {
  createAppServer
};

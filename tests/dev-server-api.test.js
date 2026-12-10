const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { createAppServer } = require('../node-red/scripts/dev-server');
const { buildDemoDataset } = require('../src/demo/demoFixtures');

async function startTestServer(extraOptions = {}) {
  const sentDownlinks = [];
  const upsertedEntities = [];

  const server = createAppServer({
    stellioEnabled: true,
    stellioClient: {
      async upsertEntity(entity) {
        upsertedEntities.push(entity);
      }
    },
    downlinkSink: async (downlink) => {
      sentDownlinks.push(downlink);
    },
    ...extraOptions
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return {
    server,
    baseUrl,
    sentDownlinks,
    upsertedEntities,
    close: () => new Promise((resolve) => server.close(resolve))
  };
}

test('Dev-Server UI & End-to-End REST API (Uplink, Steuerung, Metadaten, Zeitplan, Fehlerprotokoll, Demo)', async () => {
  const ctx = await startTestServer();
  try {
    // 1. HTML-Oberflaeche erreichbar
    const uiRes = await fetch(`${ctx.baseUrl}/thermostate`);
    assert.equal(uiRes.status, 200);
    const html = await uiRes.text();
    assert.ok(html.includes('Smarte Thermostate – Heizungssteuerung'));
    assert.ok(html.includes('Veranstaltungen &amp; Zeitpläne'));
    assert.ok(html.includes('Fehlerhafte Daten'));

    // 2. Demo-Daten laden
    const seedRes = await fetch(`${ctx.baseUrl}/api/demo/seed`, { method: 'POST', body: '{}' });
    assert.equal(seedRes.status, 200);
    const overviewAfterSeed = await seedRes.json();
    assert.equal(overviewAfterSeed.thermostats.length, 3);
    assert.ok(overviewAfterSeed.errors.length >= 2);
    assert.equal(ctx.upsertedEntities.length, 3);

    // 3. Uplink mit realem vicki_payload_2 einspielen
    const vicki2 = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../Projektbeschreibung/Beispiele/vicki_payload_2.json'), 'utf8')
    );
    const uplinkRes = await fetch(`${ctx.baseUrl}/api/uplink`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(vicki2)
    });
    assert.equal(uplinkRes.status, 200);
    const uplinkBody = await uplinkRes.json();
    assert.equal(uplinkBody.entity.type, 'SmartThermostat');

    // 4. Manuelle Steuerung: Vicki Temperatur & Kindersicherung -> OK; dnt LW-eTRV Kindersicherung -> 400
    const ctrlOkRes = await fetch(`${ctx.baseUrl}/api/thermostats/gs-hohen-thermostat-64/control`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetTemperature: 21.5, childLock: true })
    });
    assert.equal(ctrlOkRes.status, 200);
    const ctrlOkBody = await ctrlOkRes.json();
    assert.equal(ctrlOkBody.command.hexPayload, '5100D70701');
    assert.equal(ctx.sentDownlinks.length, 1);

    const ctrlHeadlessErr = await fetch(`${ctx.baseUrl}/api/thermostats/rathaus-buero-102-etrv/control`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ childLock: true })
    });
    assert.equal(ctrlHeadlessErr.status, 400);
    const ctrlErrBody = await ctrlHeadlessErr.json();
    assert.equal(ctrlErrBody.errorCode, 'CHILD_LOCK_NOT_SUPPORTED');

    // 5. Raumname bearbeiten
    const metaRes = await fetch(`${ctx.baseUrl}/api/thermostats/gs-hohen-thermostat-64/meta`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Aula West', building: 'Grundschule Hohenstein', defaultSetbackTemperature: 15.5 })
    });
    assert.equal(metaRes.status, 200);
    const metaBody = await metaRes.json();
    assert.equal(metaBody.thermostat.name, 'Aula West');

    // 6. Zeitplan erstellen und sofort manuell beenden & absenken
    const schedCreateRes = await fetch(`${ctx.baseUrl}/api/schedules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Abendsitzung',
        type: 'once',
        date: '2026-12-10',
        startTime: '17:30',
        endTime: '22:00',
        eventTemperature: 22.0,
        returnTemperature: 16.0,
        deviceIds: ['gs-hohen-thermostat-64']
      })
    });
    assert.equal(schedCreateRes.status, 201);
    const createdSched = (await schedCreateRes.json()).schedule;

    const downlinksBeforeStop = ctx.sentDownlinks.length;
    const stopRes = await fetch(`${ctx.baseUrl}/api/schedules/${createdSched.id}/stop`, {
      method: 'POST',
      body: '{}'
    });
    assert.equal(stopRes.status, 200);
    assert.equal(ctx.sentDownlinks.length, downlinksBeforeStop + 1);
    assert.equal(ctx.sentDownlinks[ctx.sentDownlinks.length - 1].normalizedTargetTemperature, 16.0);

    // 7. Fehlereintrag als geprueft markieren & gepruefte entfernen
    const errsRes = await fetch(`${ctx.baseUrl}/api/errors`);
    const errsBody = await errsRes.json();
    const firstErrId = errsBody.errors[0].id;
    const countBeforeClear = errsBody.errors.length;

    const ackRes = await fetch(`${ctx.baseUrl}/api/errors/${firstErrId}/acknowledge`, {
      method: 'POST',
      body: '{}'
    });
    assert.equal(ackRes.status, 200);

    const clearRes = await fetch(`${ctx.baseUrl}/api/errors/clear-acknowledged`, {
      method: 'POST',
      body: '{}'
    });
    assert.equal(clearRes.status, 200);
    const clearBody = await clearRes.json();
    assert.equal(clearBody.remaining, countBeforeClear - 1);
  } finally {
    await ctx.close();
  }
});

test('Stellio-Uebertragungsfehler wird automatisch im Fehlerprotokoll erfasst', async () => {
  const ctx = await startTestServer({
    stellioClient: {
      async upsertEntity() {
        throw new Error('Verbindung zu Stellio verweigert');
      }
    }
  });

  try {
    const demo = buildDemoDataset();
    const res = await fetch(`${ctx.baseUrl}/api/uplink`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(demo.uplinks[0])
    });
    assert.equal(res.status, 200);

    const errsBody = await (await fetch(`${ctx.baseUrl}/api/errors`)).json();
    assert.equal(errsBody.errors.length, 1);
    assert.equal(errsBody.errors[0].stage, 'stellio');
    assert.equal(errsBody.errors[0].errorCode, 'STELLIO_UPSERT_FAILED');
  } finally {
    await ctx.close();
  }
});

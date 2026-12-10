const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { DEVICE_FAMILIES, ENTITY_TYPE } = require('../src/config/constants');
const { processUplinkPipeline } = require('../src/uplink/processUplinkPipeline');

const ROOT_DIR = path.resolve(__dirname, '..');

function loadRepoJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(ROOT_DIR, relativePath), 'utf8'));
}

function runTtiDecoder(relativePath, bytes, fPort) {
  const code = fs.readFileSync(path.join(ROOT_DIR, relativePath), 'utf8');
  const context = { console };
  vm.createContext(context);
  vm.runInContext(code, context);
  return context.decodeUplink({ bytes, fPort });
}

test('vicki_payload_1.json (as.up.data.normalize.warning) wird korrekt verarbeitet und Legacy-Range als Warnung erfasst', () => {
  const payload1 = loadRepoJson('Projektbeschreibung/Beispiele/vicki_payload_1.json');
  const result = processUplinkPipeline(payload1, { contextDomain: 'olpe.example.org' });

  assert.equal(result.ok, true);
  assert.equal(result.deviceFamily, DEVICE_FAMILIES.MCLIMATE_VICKI);
  assert.equal(result.reading.deviceId, 'gs-hohen-thermostat-64');
  assert.equal(result.reading.deviceEui, '70B3D52DD3040167');
  assert.equal(result.reading.temperature, 24.65);
  assert.equal(result.reading.targetTemperature, 21);
  assert.equal(result.reading.relativeHumidity, 43.36);
  assert.equal(result.reading.batteryVoltage, 3.5);
  assert.equal(result.reading.operatingMode, 'auto');
  assert.equal(result.reading.minTargetTemperature, undefined);
  assert.equal(result.reading.maxTargetTemperature, undefined);

  // Legacy-Range min=96, max=0 wird nicht verworfen ohne Spur, sondern als Warnung protokolliert
  assert.equal(result.warningRecords.length, 1);
  assert.equal(result.warningRecords[0].severity, 'warning');
  assert.equal(result.warningRecords[0].errorCode, 'IMPLAUSIBLE_TEMPERATURE_RANGE_IGNORED');

  assert.equal(result.ngsiLdEntity.type, ENTITY_TYPE);
  assert.equal(result.ngsiLdEntity.id, 'urn:ngsi-ld:SmartThermostat:gs-hohen-thermostat-64');
  assert.equal(result.ngsiLdEntity.temperature.value, 24.65);
  assert.equal(result.ngsiLdEntity.temperature.unitCode, 'CEL');
  assert.equal(result.ngsiLdEntity.rssi.value, -100);
  assert.equal(result.ngsiLdEntity.receivingGatewayId.value, 'scoe16-inga-archiv');
});

test('vicki_payload_2.json (as.up.data.forward) und dessen inneres ApplicationUp werden unterstuetzt', () => {
  const payload2 = loadRepoJson('Projektbeschreibung/Beispiele/vicki_payload_2.json');
  const wrappedResult = processUplinkPipeline(payload2);
  const directAppUpResult = processUplinkPipeline(payload2.data);

  assert.equal(wrappedResult.ok, true);
  assert.equal(directAppUpResult.ok, true);
  assert.equal(wrappedResult.reading.temperature, directAppUpResult.reading.temperature);
  assert.equal(wrappedResult.reading.hardwareVersion, '2.8');
  assert.equal(wrappedResult.reading.firmwareVersion, '4.6');
});

test('vicki_payload_3.json (as.up.normalized.forward ohne decoded_payload) wird sauber im Fehlerprotokoll erfasst', () => {
  const payload3 = loadRepoJson('Projektbeschreibung/Beispiele/vicki_payload_3.json');
  const result = processUplinkPipeline(payload3);

  assert.equal(result.ok, false);
  assert.equal(result.errorRecord.severity, 'error');
  assert.equal(result.errorRecord.stage, 'unwrap');
  assert.equal(result.errorRecord.errorCode, 'MISSING_DECODED_PAYLOAD');
  assert.equal(result.errorRecord.deviceId, 'gs-hohen-thermostat-64');
});

test('Frisch mit vicki-uplink-decoder.js dekodiertes frm_payload aus vicki_payload_1 liefert gueltige Range ohne Warnung', () => {
  const payload1 = loadRepoJson('Projektbeschreibung/Beispiele/vicki_payload_1.json');
  const bytes = Array.from(Buffer.from(payload1.data.frm_payload, 'base64'));
  const decoded = runTtiDecoder('lorawan/payload-decoders/mclimate/vicki/vicki-uplink-decoder.js', bytes, payload1.data.f_port);

  assert.equal(decoded.errors.length, 0);

  const result = processUplinkPipeline({
    end_device_ids: payload1.identifiers[0].device_ids,
    received_at: payload1.data.received_at,
    uplink_message: {
      f_port: payload1.data.f_port,
      f_cnt: payload1.data.f_cnt,
      decoded_payload: decoded.data,
      rx_metadata: payload1.data.rx_metadata,
      settings: payload1.data.settings,
      version_ids: payload1.data.version_ids
    }
  });

  assert.equal(result.ok, true);
  assert.equal(result.warningRecords.length, 0);
  assert.equal(result.reading.minTargetTemperature, 5);
  assert.equal(result.reading.maxTargetTemperature, 30);
});

test('dnt LW-eTRV Dekoder-Ausgabe wird korrekt auf SmartThermostat gemappt (mV->V, String->Number, ohne childLock)', () => {
  // Status-Uplink gemaess dnt-lw-etrv (TX-Register 0xF4 ohne Gains):
  // Battery 3200mV (0xAA), Room 19.8°C (0x00C6), Setpoint 20.0°C (0x28), Valve 35% (0x46), Flags 0x04 = Manu Temp & Cover Locked
  const dntBytes = [0x04, 0xF4, 0xAA, 0x00, 0xC6, 0x28, 0x46, 0x04];
  const decoded = runTtiDecoder('lorawan/payload-decoders/dnt/lw-etrv/dnt-lw-etrv-uplink-decoder.js', dntBytes, 10);

  const result = processUplinkPipeline({
    end_device_ids: {
      device_id: 'rathaus-buero-102-etrv',
      application_ids: { application_id: 'smarte-thermostate' },
      dev_eui: '0011223344556601'
    },
    received_at: '2026-12-10T11:00:00Z',
    uplink_message: {
      f_port: 10,
      f_cnt: 5,
      decoded_payload: decoded.data
    }
  });

  assert.equal(result.ok, true);
  assert.equal(result.deviceFamily, DEVICE_FAMILIES.DNT_LW_ETRV);
  assert.equal(result.reading.brandName, 'dnt');
  assert.equal(result.reading.modelName, 'LW-eTRV');
  assert.equal(result.reading.supportsChildLock, false);
  assert.equal(result.reading.childLock, undefined);
  assert.equal(result.reading.batteryVoltage, 3.2);
  assert.equal(result.reading.temperature, 19.8);
  assert.equal(result.reading.targetTemperature, 20);
  assert.equal(result.reading.openLevel, 35);
  assert.equal(result.reading.operatingMode, 'manualTemperature');
  assert.equal(result.reading.mounted, true);
  assert.equal(result.ngsiLdEntity.childLock, undefined);
});

test('dnt LW-eTRV-C Dekoder-Ausgabe inkl. Hardware-Lock, Fehlercode VALVE_TO_TIGHT und offenem Batteriefach', () => {
  // Beispiel: GET_HARDWARE_LOCK (0x3A) mit Bit0+Bit1=1 (0x03) + GET_ERROR_CODE (0x07) VALVE_TO_TIGHT (0x02) + GET_BATTERY_COVER_LOCK_STATUS (0x06) false (0x00)
  const dntCBytes = [0x3A, 0x03, 0x07, 0x02, 0x06, 0x00];
  const decoded = runTtiDecoder('lorawan/payload-decoders/dnt/lw-etrv-c/dnt-lw-etrv-c-uplink-decoder.js', dntCBytes, 10);

  const result = processUplinkPipeline({
    end_device_ids: {
      device_id: 'sporthalle-foyer-etrv-c',
      application_ids: { application_id: 'smarte-thermostate' }
    },
    received_at: '2026-12-10T11:05:00Z',
    uplink_message: {
      f_port: 10,
      decoded_payload: decoded.data
    }
  });

  assert.equal(result.ok, true);
  assert.equal(result.deviceFamily, DEVICE_FAMILIES.DNT_LW_ETRV_C);
  assert.equal(result.reading.supportsChildLock, true);
  assert.equal(result.reading.childLock, true);
  assert.equal(result.reading.mounted, false);
  assert.equal(result.reading.deviceState, 'error');
  assert.ok(result.reading.activeFaults.includes('valveTooTight'));
  assert.ok(result.reading.activeFaults.includes('batteryCoverUnlocked'));
});

test('Fehlerfaelle: ungueltiges JSON, fehlendes decoded_payload, unbekannter Typ, unplausible Messwerte', () => {
  const badJson = processUplinkPipeline('{ kein gueltiges json');
  assert.equal(badJson.ok, false);
  assert.equal(badJson.errorRecord.errorCode, 'INVALID_JSON');

  const unknownDevice = processUplinkPipeline({
    end_device_ids: { device_id: 'mystery-sensor-1' },
    uplink_message: { f_port: 99, decoded_payload: { foo: 1, bar: 2 } }
  });
  assert.equal(unknownDevice.ok, false);
  assert.equal(unknownDevice.errorRecord.errorCode, 'UNKNOWN_DEVICE_FAMILY');

  const implausibleTemp = processUplinkPipeline({
    end_device_ids: { device_id: 'gs-hohen-thermostat-64' },
    uplink_message: {
      f_port: 2,
      decoded_payload: { sensorTemperature: 150, targetTemperature: 21, batteryVoltage: 3.5 }
    }
  });
  assert.equal(implausibleTemp.ok, false);
  assert.equal(implausibleTemp.errorRecord.errorCode, 'IMPLAUSIBLE_MEASUREMENT');

  const implausibleBattery = processUplinkPipeline({
    end_device_ids: { device_id: 'gs-hohen-thermostat-64' },
    uplink_message: {
      f_port: 2,
      decoded_payload: { sensorTemperature: 21.5, batteryVoltage: 0.1 }
    }
  });
  assert.equal(implausibleBattery.ok, false);
  assert.equal(implausibleBattery.errorRecord.errorCode, 'IMPLAUSIBLE_MEASUREMENT');
});

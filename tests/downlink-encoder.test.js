const test = require('node:test');
const assert = require('node:assert/strict');

const { DEVICE_FAMILIES } = require('../src/config/constants');
const { encodeVickiDownlink } = require('../src/downlink/encodeVickiDownlink');
const { encodeDntDownlink } = require('../src/downlink/encodeDntDownlink');
const { buildTtiDownlinkMessage } = require('../src/downlink/buildTtiDownlinkMessage');

test('MClimate Vicki Downlink-Encoder erzeugt korrekte Bytes fuer Ganzzahl-, Dezimal-Temperatur und Kindersicherung', () => {
  const intTemp = encodeVickiDownlink({ targetTemperature: 22 });
  assert.equal(intTemp.ok, true);
  assert.equal(intTemp.fPort, 1);
  assert.equal(intTemp.hexPayload, '0E16');
  assert.equal(intTemp.base64Payload, Buffer.from('0E16', 'hex').toString('base64'));

  const floatTemp = encodeVickiDownlink({ targetTemperature: 21.5 });
  assert.equal(floatTemp.ok, true);
  assert.equal(floatTemp.hexPayload, '5100D7');

  const lockOn = encodeVickiDownlink({ childLock: true });
  assert.equal(lockOn.ok, true);
  assert.equal(lockOn.hexPayload, '0701');

  const lockOff = encodeVickiDownlink({ childLock: false });
  assert.equal(lockOff.ok, true);
  assert.equal(lockOff.hexPayload, '0700');

  const combined = encodeVickiDownlink({ targetTemperature: 21.5, childLock: true });
  assert.equal(combined.ok, true);
  assert.equal(combined.fPort, 1);
  assert.equal(combined.hexPayload, '5100D70701');
  assert.equal(combined.base64Payload, Buffer.from('5100D70701', 'hex').toString('base64'));
});

test('MClimate Vicki Downlink-Encoder lehnt ungueltige Temperaturen und leere Befehle ab', () => {
  assert.equal(encodeVickiDownlink({ targetTemperature: 4.5 }).ok, false);
  assert.equal(encodeVickiDownlink({ targetTemperature: 31 }).ok, false);
  assert.equal(encodeVickiDownlink({}).ok, false);
});

test('dnt LW-eTRV und LW-eTRV-C Downlink-Encoder erzeugt F-Port 10 Befehle und behandelt Tastensperre korrekt', () => {
  const temp21 = encodeDntDownlink({
    deviceFamily: DEVICE_FAMILIES.DNT_LW_ETRV,
    targetTemperature: 21.0
  });
  assert.equal(temp21.ok, true);
  assert.equal(temp21.fPort, 10);
  assert.equal(temp21.hexPayload, '0D222A');

  const temp215 = encodeDntDownlink({
    deviceFamily: DEVICE_FAMILIES.DNT_LW_ETRV_C,
    targetTemperature: 21.5
  });
  assert.equal(temp215.ok, true);
  assert.equal(temp215.fPort, 10);
  assert.equal(temp215.hexPayload, '0D222B');

  const lockOnC = encodeDntDownlink({
    deviceFamily: DEVICE_FAMILIES.DNT_LW_ETRV_C,
    childLock: true
  });
  assert.equal(lockOnC.ok, true);
  assert.equal(lockOnC.hexPayload, '39033A');

  const lockOffC = encodeDntDownlink({
    deviceFamily: DEVICE_FAMILIES.DNT_LW_ETRV_C,
    childLock: false
  });
  assert.equal(lockOffC.ok, true);
  assert.equal(lockOffC.hexPayload, '39013A');

  const headlessLockError = encodeDntDownlink({
    deviceFamily: DEVICE_FAMILIES.DNT_LW_ETRV,
    childLock: true
  });
  assert.equal(headlessLockError.ok, false);
  assert.equal(headlessLockError.errorCode, 'CHILD_LOCK_NOT_SUPPORTED');
});

test('buildTtiDownlinkMessage erstellt vollstaendige TTI v3 MQTT-Nachricht je nach Geraetefamilie', () => {
  const vickiMsg = buildTtiDownlinkMessage({
    deviceId: 'gs-hohen-thermostat-64',
    deviceFamily: DEVICE_FAMILIES.MCLIMATE_VICKI,
    targetTemperature: 22,
    tenantId: 'kreisstadtolpe',
    appId: 'smarte-thermostate',
    mode: 'push'
  });

  assert.equal(vickiMsg.ok, true);
  assert.equal(vickiMsg.topic, 'v3/smarte-thermostate@kreisstadtolpe/devices/gs-hohen-thermostat-64/down/push');
  assert.deepEqual(vickiMsg.payload, {
    downlinks: [
      {
        f_port: 1,
        frm_payload: Buffer.from('0E16', 'hex').toString('base64'),
        priority: 'NORMAL',
        confirmed: true
      }
    ]
  });

  const dntMsg = buildTtiDownlinkMessage({
    deviceId: 'sporthalle-foyer-etrv-c',
    deviceFamily: DEVICE_FAMILIES.DNT_LW_ETRV_C,
    targetTemperature: 21.5,
    childLock: true,
    tenantId: 'kreisstadtolpe',
    appId: 'smarte-thermostate',
    mode: 'replace'
  });

  assert.equal(dntMsg.ok, true);
  assert.equal(dntMsg.topic, 'v3/smarte-thermostate@kreisstadtolpe/devices/sporthalle-foyer-etrv-c/down/replace');
  assert.equal(dntMsg.fPort, 10);
  assert.equal(dntMsg.hexPayload, '0D222B39033A');
});

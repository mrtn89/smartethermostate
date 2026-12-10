/**
 * @file buildTtiDownlinkMessage.js
 * @description Verzweigender Downlink-Builder fuer The Things Industries (TTI) MQTT v3.
 * Waehlt abhaengig von der Thermostat-Familie den passenden Encoder und baut Topic + Payload.
 */

const { DEVICE_FAMILIES } = require('../config/constants');
const { encodeVickiDownlink } = require('./encodeVickiDownlink');
const { encodeDntDownlink } = require('./encodeDntDownlink');

/**
 * Erstellt eine vollstaendige TTI-v3-MQTT-Downlink-Nachricht fuer ein einzelnes Thermostat.
 *
 * @param {object} params
 * @param {string} params.deviceId TTI End-Device-ID
 * @param {string} params.deviceFamily "mclimate-vicki", "dnt-lw-etrv" oder "dnt-lw-etrv-c"
 * @param {number} [params.targetTemperature] Gewuenschte Solltemperatur in °C
 * @param {boolean} [params.childLock] Gewuenschter Zustand der Kindersicherung
 * @param {string} params.tenantId TTI Tenant-ID (z. B. "kreisstadtolpe")
 * @param {string} params.appId TTI Application-ID (z. B. "smarte-thermostate")
 * @param {'push'|'replace'} [params.mode='push'] TTI Downlink-Warteschlangen-Modus
 * @param {boolean} [params.confirmed=true] Confirmed Downlink anfordern
 * @returns {object}
 */
function buildTtiDownlinkMessage({
  deviceId,
  deviceFamily,
  targetTemperature,
  childLock,
  tenantId,
  appId,
  mode = 'push',
  confirmed = true
} = {}) {
  if (typeof deviceId !== 'string' || deviceId.trim() === '') {
    return {
      ok: false,
      errorCode: 'MISSING_DEVICE_ID',
      errorMessage: 'Fuer einen Downlink wird eine gueltige Geraete-ID (deviceId) benoetigt.'
    };
  }

  const normalizedAppId = typeof appId === 'string' && appId.trim() !== '' ? appId.trim() : 'smarte-thermostate';
  const normalizedTenantId = typeof tenantId === 'string' && tenantId.trim() !== '' ? tenantId.trim() : 'kreisstadtolpe';
  const normalizedMode = mode === 'replace' ? 'replace' : 'push';

  let encodedResult;
  if (deviceFamily === DEVICE_FAMILIES.MCLIMATE_VICKI) {
    encodedResult = encodeVickiDownlink({ targetTemperature, childLock });
  } else if (deviceFamily === DEVICE_FAMILIES.DNT_LW_ETRV || deviceFamily === DEVICE_FAMILIES.DNT_LW_ETRV_C) {
    encodedResult = encodeDntDownlink({ deviceFamily, targetTemperature, childLock });
  } else {
    return {
      ok: false,
      errorCode: 'UNKNOWN_DEVICE_FAMILY',
      errorMessage:
        `Unbekannter Thermostat-Typ ("${deviceFamily || 'unbekannt'}"). ` +
        'Bitte zuerst einen Uplink empfangen oder den Geraetetyp in den Raumeinstellungen festlegen.'
    };
  }

  if (!encodedResult.ok) {
    return encodedResult;
  }

  const cleanDeviceId = deviceId.trim();
  const topic = `v3/${normalizedAppId}@${normalizedTenantId}/devices/${cleanDeviceId}/down/${normalizedMode}`;

  const payload = {
    downlinks: [
      {
        f_port: encodedResult.fPort,
        frm_payload: encodedResult.base64Payload,
        priority: 'NORMAL',
        confirmed: Boolean(confirmed)
      }
    ]
  };

  return {
    ok: true,
    deviceId: cleanDeviceId,
    deviceFamily,
    topic,
    payload,
    fPort: encodedResult.fPort,
    bytes: encodedResult.bytes,
    hexPayload: encodedResult.hexPayload,
    base64Payload: encodedResult.base64Payload,
    normalizedTargetTemperature: encodedResult.normalizedTargetTemperature,
    childLock: encodedResult.childLock,
    summary: encodedResult.summary,
    createdAt: new Date().toISOString()
  };
}

module.exports = {
  buildTtiDownlinkMessage
};

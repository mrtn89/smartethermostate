/**
 * @file encodeVickiDownlink.js
 * @description Erzeugt LoRaWAN-Downlink-Bytes fuer MClimate Vicki (F-Port 1).
 *
 * Verwendete Befehle gemaess offizieller MClimate Vicki Dokumentation & mclimate-payload-helper:
 *   - 0x0E <T>          : Solltemperatur (1.0 °C Aufloesung, z. B. 22 °C -> 0x0E 0x16)
 *   - 0x51 <TH> <TL>    : Solltemperatur (0.1 °C Aufloesung, T*10 als uint16 BE, z. B. 21.5 °C -> 0x51 0x00 0xD7)
 *   - 0x07 <0x01|0x00>  : Kindersicherung ein (0x01) oder aus (0x00)
 */

const { PLAUSIBILITY_LIMITS } = require('../config/constants');

/**
 * Kodiert Zieltemperatur und/oder Kindersicherung fuer ein MClimate Vicki Thermostat.
 *
 * @param {object} command
 * @param {number} [command.targetTemperature] Neue Solltemperatur in °C (5.0 bis 30.0)
 * @param {boolean} [command.childLock] Kindersicherung aktivieren (true) oder deaktivieren (false)
 * @returns {object} { ok: true, fPort: 1, bytes, hexPayload, base64Payload, summary, ... } oder Fehlerobjekt
 */
function encodeVickiDownlink({ targetTemperature, childLock } = {}) {
  const bytes = [];
  const summaryParts = [];
  let normalizedTargetTemperature;
  let normalizedChildLock;

  const hasTemperature = targetTemperature !== undefined && targetTemperature !== null && targetTemperature !== '';
  const hasChildLock = childLock !== undefined && childLock !== null;

  if (!hasTemperature && !hasChildLock) {
    return {
      ok: false,
      errorCode: 'EMPTY_DOWNLINK_COMMAND',
      errorMessage: 'Es muss mindestens eine Solltemperatur oder der Status der Kindersicherung angegeben werden.'
    };
  }

  if (hasTemperature) {
    const numericTemp = Number(targetTemperature);
    const { min, max } = PLAUSIBILITY_LIMITS.controlTargetTemperature;
    if (!Number.isFinite(numericTemp) || numericTemp < min || numericTemp > max) {
      return {
        ok: false,
        errorCode: 'TARGET_TEMPERATURE_OUT_OF_RANGE',
        errorMessage: `Solltemperatur muss zwischen ${min} °C und ${max} °C liegen (erhalten: ${targetTemperature}).`
      };
    }

    normalizedTargetTemperature = Math.round(numericTemp * 10) / 10;

    if (Number.isInteger(normalizedTargetTemperature)) {
      // Ganzzahlige Zieltemperaturen nutzen den kompakten 2-Byte-Befehl 0x0E (kompatibel ab FW 3.5)
      bytes.push(0x0E, Math.round(normalizedTargetTemperature));
    } else {
      // Nachkommastellen (z. B. 21.5 °C) nutzen den 0.1-°C-Befehl 0x51 (ab FW 4.3)
      const tenths = Math.round(normalizedTargetTemperature * 10);
      bytes.push(0x51, (tenths >> 8) & 0xFF, tenths & 0xFF);
    }

    summaryParts.push(`Solltemperatur ${normalizedTargetTemperature.toFixed(1)} °C`);
  }

  if (hasChildLock) {
    if (typeof childLock !== 'boolean') {
      return {
        ok: false,
        errorCode: 'INVALID_CHILD_LOCK_VALUE',
        errorMessage: 'Der Wert fuer die Kindersicherung (childLock) muss true oder false sein.'
      };
    }
    normalizedChildLock = childLock;
    bytes.push(0x07, childLock ? 0x01 : 0x00);
    summaryParts.push(childLock ? 'Kindersicherung EIN' : 'Kindersicherung AUS');
  }

  const buffer = Buffer.from(bytes);
  const hexPayload = buffer.toString('hex').toUpperCase();
  const base64Payload = buffer.toString('base64');

  return {
    ok: true,
    fPort: 1,
    bytes,
    hexPayload,
    base64Payload,
    normalizedTargetTemperature,
    childLock: normalizedChildLock,
    summary: summaryParts.join(', ')
  };
}

module.exports = {
  encodeVickiDownlink
};

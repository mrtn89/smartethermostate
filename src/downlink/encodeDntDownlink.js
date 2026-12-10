/**
 * @file encodeDntDownlink.js
 * @description Erzeugt LoRaWAN-Downlink-Bytes fuer dnt LW-eTRV und dnt LW-eTRV-C (F-Port 10).
 *
 * Verwendete Befehle gemaess dnt Handbuch Kapitel 6.2 & Uplink-Decoder:
 *   - 0x0D                : COMMAND_ID_SET_MANU_TEMPERATURE_MODE (Manueller Temperaturmodus)
 *   - 0x22 <T*2>          : COMMAND_ID_SET_SET_POINT_TEMPERATURE (0.5 °C Schritte, z. B. 21.5 °C -> 43 -> 0x2B)
 *   - 0x39 <bitmask>      : COMMAND_ID_SET_HARDWARE_LOCK (nur dnt LW-eTRV-C)
 *                           Bit 0 (0x01) = hw_factory_reset_locked (Werkseinstellungen gesperrt)
 *                           Bit 1 (0x02) = hw_set_point_temp_locked / Tastensperre (+/- Tasten)
 *   - 0x3A                : COMMAND_ID_GET_HARDWARE_LOCK (fragt den neuen Sperrstatus sofort wieder ab)
 */

const { DEVICE_FAMILIES, PLAUSIBILITY_LIMITS } = require('../config/constants');

/**
 * Kodiert Zieltemperatur und/oder Tastensperre (Kindersicherung) fuer dnt LW-eTRV / LW-eTRV-C.
 *
 * @param {object} command
 * @param {string} command.deviceFamily "dnt-lw-etrv" oder "dnt-lw-etrv-c"
 * @param {number} [command.targetTemperature] Neue Solltemperatur in °C (5.0 bis 30.0, 0.5-°C-Raster)
 * @param {boolean} [command.childLock] Tastensperre aktivieren/deaktivieren (nur LW-eTRV-C)
 * @param {boolean} [command.preserveFactoryResetLock=true] Werkseinstellungs-Sperre am Geraet beibehalten
 * @param {boolean} [command.requestLockStatusConfirmation=true] 0x3A anhaengen zur Status-Bestaetigung
 * @returns {object}
 */
function encodeDntDownlink({
  deviceFamily,
  targetTemperature,
  childLock,
  preserveFactoryResetLock = true,
  requestLockStatusConfirmation = true
} = {}) {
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

    // dnt unterstuetzt Solltemperaturen exakt im 0.5-°C-Raster (Byte = Temperatur * 2)
    const halfDegreeSteps = Math.round(numericTemp * 2);
    normalizedTargetTemperature = halfDegreeSteps / 2;

    bytes.push(0x0D, 0x22, halfDegreeSteps);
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

    if (deviceFamily === DEVICE_FAMILIES.DNT_LW_ETRV) {
      return {
        ok: false,
        errorCode: 'CHILD_LOCK_NOT_SUPPORTED',
        errorMessage:
          'Das Modell dnt LW-eTRV besitzt keine Bedientasten am Geraet – eine Kindersicherung ist hier nicht erforderlich.'
      };
    }

    if (deviceFamily !== DEVICE_FAMILIES.DNT_LW_ETRV_C) {
      return {
        ok: false,
        errorCode: 'UNSUPPORTED_DEVICE_FAMILY',
        errorMessage: `Kindersicherung wird fuer den Geraetetyp "${deviceFamily}" nicht unterstuetzt.`
      };
    }

    normalizedChildLock = childLock;
    let lockMask = preserveFactoryResetLock ? 0x01 : 0x00;
    if (childLock) {
      lockMask |= 0x02;
    }

    bytes.push(0x39, lockMask);
    if (requestLockStatusConfirmation) {
      bytes.push(0x3A);
    }

    summaryParts.push(childLock ? 'Kindersicherung EIN' : 'Kindersicherung AUS');
  }

  const buffer = Buffer.from(bytes);
  const hexPayload = buffer.toString('hex').toUpperCase();
  const base64Payload = buffer.toString('base64');

  return {
    ok: true,
    fPort: 10,
    bytes,
    hexPayload,
    base64Payload,
    normalizedTargetTemperature,
    childLock: normalizedChildLock,
    summary: summaryParts.join(', ')
  };
}

module.exports = {
  encodeDntDownlink
};

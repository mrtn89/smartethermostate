/**
 * @file detectThermostatFamily.js
 * @description Erkennt zuverlaessig die Thermostat-Geraetefamilie (MClimate Vicki, dnt LW-eTRV oder
 * dnt LW-eTRV-C), damit der eingehende Payload ueber die richtige Verzweigung gemappt und spaeter
 * ueber das passende Downlink-Protokoll gesteuert werden kann.
 */

const { DEVICE_FAMILIES } = require('../config/constants');

const VALID_FAMILIES = new Set([
  DEVICE_FAMILIES.MCLIMATE_VICKI,
  DEVICE_FAMILIES.DNT_LW_ETRV,
  DEVICE_FAMILIES.DNT_LW_ETRV_C
]);

/**
 * Prueft, ob ein Wert der typischen dnt-Objektstruktur { value, unit } entspricht.
 *
 * @param {unknown} candidate Zu pruefender Feldwert
 * @returns {boolean}
 */
function hasDntValueWrapper(candidate) {
  return Boolean(
    candidate &&
    typeof candidate === 'object' &&
    !Array.isArray(candidate) &&
    Object.prototype.hasOwnProperty.call(candidate, 'value')
  );
}

/**
 * Bestimmt die Thermostat-Familie anhand expliziter Raum-Metadaten, TTI-version_ids
 * oder der Payload-Struktur des dekodierten Uplinks.
 *
 * @param {object} unwrappedMessage Entpackte TTI-Nachricht aus unwrapTtiMessage
 * @param {object|null} [deviceMetadata=null] Gespeicherte Metadaten zu diesem Thermostat
 * @returns {string} Einer der Werte aus DEVICE_FAMILIES
 */
function detectThermostatFamily(unwrappedMessage, deviceMetadata = null) {
  // Prioritaet 1: Manuelle Zuordnung durch Administrator / Hausmeister
  if (
    deviceMetadata &&
    typeof deviceMetadata.deviceFamilyOverride === 'string' &&
    VALID_FAMILIES.has(deviceMetadata.deviceFamilyOverride)
  ) {
    return deviceMetadata.deviceFamilyOverride;
  }

  const versionIds = (unwrappedMessage && unwrappedMessage.versionIds) || {};
  const brandId = typeof versionIds.brand_id === 'string' ? versionIds.brand_id.trim().toLowerCase() : '';
  const modelId = typeof versionIds.model_id === 'string' ? versionIds.model_id.trim().toLowerCase() : '';

  // Prioritaet 2: Eindeutige Hersteller-/Modellkennung aus TTI version_ids
  if (brandId === 'mclimate' || modelId === 'vicki' || modelId.includes('vicki')) {
    return DEVICE_FAMILIES.MCLIMATE_VICKI;
  }

  if (brandId === 'dnt' || modelId.includes('etrv')) {
    if (modelId.includes('etrv-c') || modelId.includes('lw-etrv-c')) {
      return DEVICE_FAMILIES.DNT_LW_ETRV_C;
    }
    if (modelId.includes('etrv')) {
      return DEVICE_FAMILIES.DNT_LW_ETRV;
    }
  }

  // Prioritaet 3: Struktur-Heuristik anhand typischer Felder im decoded_payload
  const payload = (unwrappedMessage && unwrappedMessage.decodedPayload) || {};
  const fPort = unwrappedMessage ? unwrappedMessage.fPort : undefined;

  const looksLikeVicki =
    payload.sensorTemperature !== undefined ||
    payload.targetTemperature !== undefined ||
    payload.targetTemperatureFloat !== undefined ||
    payload.valveOpenness !== undefined ||
    payload.motorPosition !== undefined ||
    payload.motorRange !== undefined ||
    payload.antiFreezeProtection !== undefined ||
    payload.attachedBackplate !== undefined ||
    payload.deviceVersions !== undefined ||
    payload.keepAliveTime !== undefined ||
    payload.temperatureRangeSettings !== undefined ||
    typeof payload.batteryVoltage === 'number' ||
    (fPort === 2 && typeof payload.relativeHumidity === 'number');

  if (looksLikeVicki) {
    return DEVICE_FAMILIES.MCLIMATE_VICKI;
  }

  const looksLikeDnt =
    payload.heating_control !== undefined ||
    hasDntValueWrapper(payload.battery_voltage) ||
    hasDntValueWrapper(payload.error_code) ||
    hasDntValueWrapper(payload.battery_cover_locked) ||
    payload.button_action !== undefined ||
    payload.display !== undefined ||
    payload.status_report !== undefined ||
    payload.device_time !== undefined ||
    (payload.version && (payload.version.hw_revision !== undefined || payload.version.application !== undefined)) ||
    (fPort === 10 && Object.values(payload).some((value) => hasDntValueWrapper(value)));

  if (looksLikeDnt) {
    const modeActiveValue =
      payload.heating_control &&
      payload.heating_control.mode &&
      payload.heating_control.mode.active_mode
        ? payload.heating_control.mode.active_mode.value
        : undefined;

    const hasOperableDisplayFeatures =
      payload.display !== undefined ||
      (payload.button_action && (
        payload.button_action.hw_set_point_temp_locked !== undefined ||
        payload.button_action.hw_system_button_locked !== undefined
      )) ||
      (payload.heating_control && payload.heating_control.mode && (
        payload.heating_control.mode.manu_temp_min !== undefined ||
        payload.heating_control.mode.manu_temp_max !== undefined
      )) ||
      modeActiveValue === 'External Control';

    if (hasOperableDisplayFeatures) {
      return DEVICE_FAMILIES.DNT_LW_ETRV_C;
    }

    // Falls frueher bereits als dnt-lw-etrv-c erkannt (z. B. ueber Vor-Uplink), bei reinem Status-Telegramm beibehalten
    if (deviceMetadata && deviceMetadata.detectedDeviceFamily === DEVICE_FAMILIES.DNT_LW_ETRV_C) {
      return DEVICE_FAMILIES.DNT_LW_ETRV_C;
    }

    return DEVICE_FAMILIES.DNT_LW_ETRV;
  }

  return DEVICE_FAMILIES.UNKNOWN;
}

module.exports = {
  detectThermostatFamily
};

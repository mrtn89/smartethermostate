/**
 * @file mapVickiPayload.js
 * @description Verzweigung 1 der Uplink-Pipeline: Bildet dekodierte MClimate-Vicki-Payloads
 * auf das vereinheitlichte interne Thermostat-Datenmodell ab.
 */

const {
  DEVICE_FAMILIES,
  VICKI_OPERATIONAL_MODES
} = require('../config/constants');

/**
 * Formatiert numerische MClimate-Versionen (z. B. 28 -> "2.8", 46 -> "4.6").
 *
 * @param {number|string|undefined} rawVersion Roher Versionswert aus deviceVersions
 * @returns {string|undefined}
 */
function formatVickiVersion(rawVersion) {
  if (rawVersion === undefined || rawVersion === null || rawVersion === '') {
    return undefined;
  }
  if (typeof rawVersion === 'string') {
    const trimmed = rawVersion.trim();
    if (trimmed.includes('.')) {
      return trimmed;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      return trimmed;
    }
    rawVersion = parsed;
  }
  if (typeof rawVersion === 'number' && Number.isFinite(rawVersion)) {
    if (Number.isInteger(rawVersion) && rawVersion >= 10 && rawVersion <= 99) {
      const major = Math.floor(rawVersion / 10);
      const minor = rawVersion % 10;
      return `${major}.${minor}`;
    }
    return String(rawVersion);
  }
  return undefined;
}

/**
 * Berechnet den normalisierten Batteriestand (0.0 bis 1.0) fuer MClimate Vicki
 * (2x AA, offizieller Betriebsbereich 2.7 V bis 3.6 V; Wechsel empfohlen ab < 2.8 V).
 *
 * @param {number|undefined} batteryVoltage Gemessene Batteriespannung in Volt
 * @returns {number|undefined}
 */
function calculateVickiBatteryLevel(batteryVoltage) {
  if (typeof batteryVoltage !== 'number' || !Number.isFinite(batteryVoltage)) {
    return undefined;
  }
  const minVoltage = 2.7;
  const maxVoltage = 3.6;
  const normalized = (batteryVoltage - minVoltage) / (maxVoltage - minVoltage);
  const clamped = Math.max(0, Math.min(1, normalized));
  return Math.round(clamped * 100) / 100;
}

/**
 * Konvertiert einen MClimate-Vicki-Uplink in das standardisierte Zwischenformat.
 *
 * @param {object} unwrappedMessage Entpackte TTI-Nachricht aus unwrapTtiMessage
 * @param {object|null} [deviceMetadata=null] Optionale Raum-/Standortmetadaten
 * @returns {{ reading: object, warnings: Array<object> }}
 */
function mapVickiPayload(unwrappedMessage, deviceMetadata = null) {
  const payload = unwrappedMessage.decodedPayload || {};
  const warnings = [];

  const temperature = typeof payload.sensorTemperature === 'number' && Number.isFinite(payload.sensorTemperature)
    ? Math.round(payload.sensorTemperature * 100) / 100
    : undefined;

  // Bei Firmware >= 4.3 sendet Vicki sowohl targetTemperature (Ganzzahl) als auch targetTemperatureFloat
  let targetTemperature;
  if (typeof payload.targetTemperatureFloat === 'number' && Number.isFinite(payload.targetTemperatureFloat)) {
    targetTemperature = Math.round(payload.targetTemperatureFloat * 10) / 10;
  } else if (typeof payload.targetTemperature === 'number' && Number.isFinite(payload.targetTemperature)) {
    targetTemperature = Math.round(payload.targetTemperature * 10) / 10;
  }

  const relativeHumidity = typeof payload.relativeHumidity === 'number' && Number.isFinite(payload.relativeHumidity)
    ? Math.round(payload.relativeHumidity * 100) / 100
    : undefined;

  const motorPosition = typeof payload.motorPosition === 'number' && Number.isFinite(payload.motorPosition)
    ? Math.round(payload.motorPosition)
    : undefined;
  const motorRange = typeof payload.motorRange === 'number' && Number.isFinite(payload.motorRange)
    ? Math.round(payload.motorRange)
    : undefined;

  let openLevel;
  if (typeof payload.valveOpenness === 'number' && Number.isFinite(payload.valveOpenness)) {
    openLevel = Math.max(0, Math.min(100, Math.round(payload.valveOpenness)));
  } else if (typeof motorPosition === 'number' && typeof motorRange === 'number' && motorRange > 0) {
    openLevel = Math.max(0, Math.min(100, Math.round((1 - (motorPosition / motorRange)) * 100)));
  }

  // Bei fehlerhaftem Legacy-TTN-Decoder (z. B. vicki_payload_1/2.json mit min: 96, max: 0)
  // die unplausiblen Grenzen verwerfen, aber eine Warnung fuer die manuelle Pruefung erfassen.
  let minTargetTemperature;
  let maxTargetTemperature;
  if (payload.temperatureRangeSettings && typeof payload.temperatureRangeSettings === 'object') {
    const rawMin = payload.temperatureRangeSettings.min;
    const rawMax = payload.temperatureRangeSettings.max;
    const isPlausibleRange =
      typeof rawMin === 'number' &&
      typeof rawMax === 'number' &&
      Number.isFinite(rawMin) &&
      Number.isFinite(rawMax) &&
      rawMin >= 4 &&
      rawMax <= 40 &&
      rawMin < rawMax;

    if (isPlausibleRange) {
      minTargetTemperature = rawMin;
      maxTargetTemperature = rawMax;
    } else if (rawMin !== undefined || rawMax !== undefined) {
      warnings.push({
        errorCode: 'IMPLAUSIBLE_TEMPERATURE_RANGE_IGNORED',
        message:
          `Unplausible Temperaturgrenzen von MClimate Vicki ignoriert (min=${rawMin}, max=${rawMax}). ` +
          'Hinweis: Dies tritt beim veralteten TTN-Repository-Decoder auf; bitte den aktuellen Decoder unter ' +
          'lorawan/payload-decoders/mclimate/vicki/vicki-uplink-decoder.js in TTI hinterlegen.',
        details: { temperatureRangeSettings: payload.temperatureRangeSettings }
      });
    }
  }

  const batteryVoltage = typeof payload.batteryVoltage === 'number' && Number.isFinite(payload.batteryVoltage)
    ? Math.round(payload.batteryVoltage * 100) / 100
    : undefined;

  const batteryLevel = calculateVickiBatteryLevel(batteryVoltage);
  const lowBattery =
    payload.batteryTooLow === true ||
    (typeof batteryVoltage === 'number' && batteryVoltage < 2.8)
      ? true
      : (payload.batteryTooLow === false ? false : undefined);

  const operatingMode =
    payload.operationalMode !== undefined &&
    Object.prototype.hasOwnProperty.call(VICKI_OPERATIONAL_MODES, payload.operationalMode)
      ? VICKI_OPERATIONAL_MODES[payload.operationalMode]
      : undefined;

  const activeFaults = [];
  if (payload.brokenSensor === true) {
    activeFaults.push('brokenSensor');
  }
  if (payload.calibrationFailed === true) {
    activeFaults.push('calibrationFailed');
  }
  if (payload.crystalOscillatorError === true) {
    activeFaults.push('crystalOscillatorError');
  }
  if (payload.highMotorConsumption === true) {
    activeFaults.push('highMotorConsumption');
  }
  if (payload.lowMotorConsumption === true) {
    activeFaults.push('lowMotorConsumption');
  }
  if (lowBattery === true) {
    activeFaults.push('lowBattery');
  }

  let deviceState = 'ok';
  if (payload.brokenSensor === true || payload.calibrationFailed === true || payload.crystalOscillatorError === true) {
    deviceState = 'error';
  } else if (activeFaults.length > 0) {
    deviceState = 'warning';
  }

  const hardwareVersion =
    formatVickiVersion(payload.deviceVersions && payload.deviceVersions.hardware) ||
    (unwrappedMessage.versionIds && unwrappedMessage.versionIds.hardware_version) ||
    undefined;

  const firmwareVersion =
    formatVickiVersion(payload.deviceVersions && payload.deviceVersions.software) ||
    (unwrappedMessage.versionIds && unwrappedMessage.versionIds.firmware_version) ||
    undefined;

  const meta = deviceMetadata || {};
  const controlledAsset = Array.isArray(meta.controlledAsset) && meta.controlledAsset.length > 0
    ? meta.controlledAsset
    : (meta.building ? [meta.building] : undefined);

  const reading = {
    deviceFamily: DEVICE_FAMILIES.MCLIMATE_VICKI,
    supportsChildLock: true,
    dateObserved: unwrappedMessage.receivedAt,
    name: meta.name || unwrappedMessage.deviceId,
    description: meta.description || undefined,
    deviceId: unwrappedMessage.deviceId,
    deviceEui: unwrappedMessage.deviceEui,
    applicationId: unwrappedMessage.applicationId,
    brandName: 'MClimate',
    modelName: 'Vicki',
    hardwareVersion,
    firmwareVersion,
    deviceCategory: ['HVAC', 'sensor', 'actuator'],
    controlledProperty: ['temperature', 'humidity'],
    supportedProtocol: ['lora'],
    controlledAsset,
    location: meta.location || undefined,
    temperature,
    targetTemperature,
    relativeHumidity,
    openLevel,
    minTargetTemperature,
    maxTargetTemperature,
    operatingMode,
    childLock: typeof payload.childLock === 'boolean' ? payload.childLock : undefined,
    openWindow: typeof payload.openWindow === 'boolean' ? payload.openWindow : undefined,
    frostProtectionActive: typeof payload.antiFreezeProtection === 'boolean' ? payload.antiFreezeProtection : undefined,
    batteryVoltage,
    batteryLevel,
    lowBattery,
    deviceState,
    activeFaults,
    mounted: typeof payload.attachedBackplate === 'boolean' ? payload.attachedBackplate : undefined,
    motorPosition,
    motorRange,
    rssi: unwrappedMessage.rssi,
    snr: unwrappedMessage.snr,
    receivingGatewayId: unwrappedMessage.receivingGatewayId,
    spreadingFactor: unwrappedMessage.spreadingFactor,
    frameCounter: unwrappedMessage.frameCounter,
    fPort: unwrappedMessage.fPort
  };

  return {
    reading,
    warnings
  };
}

module.exports = {
  mapVickiPayload,
  formatVickiVersion,
  calculateVickiBatteryLevel
};

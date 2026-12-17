/**
 * @file mapDntPayload.js
 * @description Verzweigung 2 der Uplink-Pipeline: Bildet dekodierte dnt-LW-eTRV- und
 * dnt-LW-eTRV-C-Payloads auf dasselbe einheitliche Thermostat-Datenmodell ab.
 */

const {
  DEVICE_FAMILIES,
  DNT_MODE_MAP,
  DNT_ERROR_CODE_MAP
} = require('../config/constants');

/**
 * Parst numerische Werte sicher aus Zahlen oder Strings (dnt-Decoder liefert z. B. "19.8" oder "3200").
 *
 * @param {unknown} rawValue Eingabewert aus dem dnt-Payload
 * @returns {number|undefined}
 */
function parseNumericValue(rawValue) {
  if (typeof rawValue === 'number') {
    return Number.isFinite(rawValue) ? rawValue : undefined;
  }
  if (typeof rawValue === 'string') {
    const trimmed = rawValue.trim();
    if (!trimmed) {
      return undefined;
    }
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

/**
 * Formatiert ein 3-teiliges dnt-Versionsobjekt ({ 0: 1, 1: 3, 2: 4 } oder [1, 3, 4]) als "1.3.4".
 *
 * @param {object|Array<number>|undefined} versionObj Versionsdaten aus payload.version.application
 * @returns {string|undefined}
 */
function formatDntSemver(versionObj) {
  if (!versionObj || typeof versionObj !== 'object') {
    return undefined;
  }
  const major = versionObj[0];
  const minor = versionObj[1];
  const patch = versionObj[2];
  if (major === undefined || minor === undefined || patch === undefined) {
    return undefined;
  }
  return `${major}.${minor}.${patch}`;
}

/**
 * Berechnet den normalisierten Batteriestand (0.0 bis 1.0) fuer dnt LW-eTRV(-C).
 * Laut Herstellerangaben: < 2.2 V Notbetrieb (leer), Praxis-Vorwarnung < 2.4 V, frische 2x AA ~3.2 V.
 *
 * @param {number|undefined} batteryVoltage Batteriespannung in Volt
 * @returns {number|undefined}
 */
function calculateDntBatteryLevel(batteryVoltage) {
  if (typeof batteryVoltage !== 'number' || !Number.isFinite(batteryVoltage)) {
    return undefined;
  }
  const minVoltage = 2.2;
  const maxVoltage = 3.2;
  const normalized = (batteryVoltage - minVoltage) / (maxVoltage - minVoltage);
  const clamped = Math.max(0, Math.min(1, normalized));
  return Math.round(clamped * 100) / 100;
}

/**
 * Konvertiert einen dnt LW-eTRV oder LW-eTRV-C Uplink in das standardisierte Zwischenformat.
 *
 * @param {object} unwrappedMessage Entpackte TTI-Nachricht aus unwrapTtiMessage
 * @param {string} deviceFamily Erkannte Geraetefamilie (dnt-lw-etrv oder dnt-lw-etrv-c)
 * @param {object|null} [deviceMetadata=null] Optionale Raum-/Standortmetadaten
 * @returns {{ reading: object, warnings: Array<object> }}
 */
function mapDntPayload(unwrappedMessage, deviceFamily, deviceMetadata = null) {
  const payload = unwrappedMessage.decodedPayload || {};
  const warnings = [];
  const heatingControl = payload.heating_control || {};
  const modeSection = heatingControl.mode || {};

  const temperature = parseNumericValue(heatingControl.room_temperature && heatingControl.room_temperature.value);

  const targetTemperature =
    parseNumericValue(heatingControl.set_point_temperature && heatingControl.set_point_temperature.value) ??
    parseNumericValue(modeSection.manu_temp && modeSection.manu_temp.value);

  const rawOpenLevel = parseNumericValue(heatingControl.valve_position && heatingControl.valve_position.value);
  const openLevel = typeof rawOpenLevel === 'number'
    ? Math.max(0, Math.min(100, Math.round(rawOpenLevel * 10) / 10))
    : undefined;

  // dnt liefert battery_voltage in Millivolt als String (z. B. { value: "3200", unit: "mV" })
  let batteryVoltage;
  if (payload.battery_voltage && payload.battery_voltage.value !== undefined) {
    const rawVoltage = parseNumericValue(payload.battery_voltage.value);
    if (typeof rawVoltage === 'number') {
      const unit = typeof payload.battery_voltage.unit === 'string'
        ? payload.battery_voltage.unit.toLowerCase()
        : '';
      const inVolts = unit === 'mv' || rawVoltage > 50 ? rawVoltage / 1000 : rawVoltage;
      batteryVoltage = Math.round(inVolts * 1000) / 1000;
    }
  }

  const batteryLevel = calculateDntBatteryLevel(batteryVoltage);
  const lowBattery = typeof batteryVoltage === 'number' ? batteryVoltage < 2.4 : undefined;

  const rawActiveMode = modeSection.active_mode ? modeSection.active_mode.value : undefined;
  const operatingMode = typeof rawActiveMode === 'string' && Object.prototype.hasOwnProperty.call(DNT_MODE_MAP, rawActiveMode)
    ? DNT_MODE_MAP[rawActiveMode]
    : undefined;

  let openWindow;
  if (modeSection.window_open_detection && modeSection.window_open_detection.is_open &&
      typeof modeSection.window_open_detection.is_open.value === 'boolean') {
    openWindow = modeSection.window_open_detection.is_open.value;
  } else if (rawActiveMode !== undefined) {
    openWindow = rawActiveMode === 'Window Open';
  }

  let frostProtectionActive;
  if (modeSection.frost_protection && modeSection.frost_protection.is_active &&
      typeof modeSection.frost_protection.is_active.value === 'boolean') {
    frostProtectionActive = modeSection.frost_protection.is_active.value;
  } else if (rawActiveMode !== undefined) {
    frostProtectionActive = rawActiveMode === 'Frost Protection';
  }

  // dnt LW-eTRV-C besitzt Bedientasten am Display (0x39 Bit 1 = hw_set_point_temp_locked).
  // Das geschlossene dnt LW-eTRV hat keine Bedientasten fuer Nutzer, daher bleibt childLock undefined.
  const supportsChildLock = deviceFamily === DEVICE_FAMILIES.DNT_LW_ETRV_C;
  let childLock;
  if (
    supportsChildLock &&
    payload.button_action &&
    payload.button_action.hw_set_point_temp_locked &&
    typeof payload.button_action.hw_set_point_temp_locked.value === 'boolean'
  ) {
    childLock = payload.button_action.hw_set_point_temp_locked.value;
  }

  const minTargetTemperature = parseNumericValue(modeSection.manu_temp_min && modeSection.manu_temp_min.value);
  const maxTargetTemperature = parseNumericValue(modeSection.manu_temp_max && modeSection.manu_temp_max.value);

  const mounted =
    payload.battery_cover_locked && typeof payload.battery_cover_locked.value === 'boolean'
      ? payload.battery_cover_locked.value
      : undefined;

  const activeFaults = [];
  let hasFatalError = false;

  const rawErrorCode = payload.error_code && typeof payload.error_code.value === 'string'
    ? payload.error_code.value.trim()
    : undefined;

  if (rawErrorCode && rawErrorCode !== 'VALVE_DRIVE_READY') {
    const normalizedFault = Object.prototype.hasOwnProperty.call(DNT_ERROR_CODE_MAP, rawErrorCode)
      ? DNT_ERROR_CODE_MAP[rawErrorCode]
      : rawErrorCode;
    if (normalizedFault) {
      activeFaults.push(normalizedFault);
      hasFatalError = true;
    }
  }

  if (rawActiveMode === 'Emergency') {
    activeFaults.push('emergencyMode');
    hasFatalError = true;
  }

  if (mounted === false) {
    activeFaults.push('batteryCoverUnlocked');
  }

  if (lowBattery === true) {
    activeFaults.push('lowBattery');
  }

  let deviceState = 'ok';
  if (hasFatalError) {
    deviceState = 'error';
  } else if (activeFaults.length > 0) {
    deviceState = 'warning';
  }

  const hwRevision = payload.version && payload.version.hw_revision
    ? payload.version.hw_revision.value
    : undefined;
  const hardwareVersion =
    (hwRevision !== undefined ? `${hwRevision}.0` : undefined) ||
    (unwrappedMessage.versionIds && unwrappedMessage.versionIds.hardware_version) ||
    undefined;

  const firmwareVersion =
    formatDntSemver(payload.version && payload.version.application && payload.version.application.value) ||
    (unwrappedMessage.versionIds && unwrappedMessage.versionIds.firmware_version) ||
    undefined;

  const meta = deviceMetadata || {};
  const controlledAsset = Array.isArray(meta.controlledAsset) && meta.controlledAsset.length > 0
    ? meta.controlledAsset
    : (meta.building ? [meta.building] : undefined);

  const reading = {
    deviceFamily,
    supportsChildLock,
    dateObserved: unwrappedMessage.receivedAt,
    name: meta.name || unwrappedMessage.deviceId,
    description: meta.description || undefined,
    deviceId: unwrappedMessage.deviceId,
    deviceEui: unwrappedMessage.deviceEui,
    applicationId: unwrappedMessage.applicationId,
    brandName: 'dnt',
    modelName: supportsChildLock ? 'LW-eTRV-C' : 'LW-eTRV',
    hardwareVersion,
    firmwareVersion,
    deviceCategory: ['HVAC', 'sensor', 'actuator'],
    controlledProperty: ['temperature'],
    supportedProtocol: ['lora'],
    controlledAsset,
    location: meta.location || undefined,
    temperature,
    targetTemperature,
    relativeHumidity: undefined,
    openLevel,
    minTargetTemperature,
    maxTargetTemperature,
    operatingMode,
    childLock,
    openWindow,
    frostProtectionActive,
    batteryVoltage,
    batteryLevel,
    lowBattery,
    deviceState,
    activeFaults,
    mounted,
    motorPosition: undefined,
    motorRange: undefined,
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
  mapDntPayload,
  parseNumericValue,
  formatDntSemver,
  calculateDntBatteryLevel
};

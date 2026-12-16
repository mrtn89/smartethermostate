/**
 * @file validateAndBuildNgsiLd.js
 * @description Fuehrt die normalisierten Zweige (MClimate Vicki & dnt LW-eTRV/-C) zusammen,
 * prueft Plausibilitaetsgrenzen und erzeugt Stellio-konforme NGSI-LD-Entitaeten vom Typ SmartThermostat.
 */

const {
  ENTITY_TYPE,
  PLAUSIBILITY_LIMITS,
  UNIT_CODES
} = require('../config/constants');

/**
 * Prueft, ob eine Zahl innerhalb der definierten Unter- und Obergrenzen liegt.
 *
 * @param {number|undefined} value Zu pruefender Messwert
 * @param {{ min: number, max: number }} bounds Grenzen
 * @returns {boolean}
 */
function isWithinBounds(value, bounds) {
  return typeof value === 'number' && Number.isFinite(value) && value >= bounds.min && value <= bounds.max;
}

/**
 * Validiert ein normalisiertes Thermostat-Datenobjekt auf Pflichtfelder,
 * physikalische Plausibilitaet und Vollstaendigkeit.
 *
 * @param {object} reading Normalisiertes Objekt aus mapVickiPayload oder mapDntPayload
 * @returns {object} { valid: true, reading, warnings } oder { valid: false, errorCode, errorMessage, details }
 */
function validateNormalizedReading(reading) {
  if (!reading || typeof reading !== 'object') {
    return {
      valid: false,
      errorCode: 'INVALID_READING_OBJECT',
      errorMessage: 'Normalisiertes Messobjekt fehlt oder ist ungueltig.',
      details: null
    };
  }

  if (typeof reading.deviceId !== 'string' || reading.deviceId.trim() === '') {
    return {
      valid: false,
      errorCode: 'MISSING_DEVICE_ID',
      errorMessage: 'Geraete-ID (deviceId) fehlt nach dem Mapping.',
      details: null
    };
  }

  const parsedDate = Date.parse(reading.dateObserved);
  if (typeof reading.dateObserved !== 'string' || Number.isNaN(parsedDate)) {
    return {
      valid: false,
      errorCode: 'INVALID_OBSERVATION_TIMESTAMP',
      errorMessage: `Ungueltiger Zeitstempel dateObserved: ${reading.dateObserved}`,
      details: { dateObserved: reading.dateObserved }
    };
  }

  const rangeChecks = [
    { key: 'temperature', label: 'Raumtemperatur', bounds: PLAUSIBILITY_LIMITS.temperature, unit: '°C' },
    { key: 'targetTemperature', label: 'Solltemperatur', bounds: PLAUSIBILITY_LIMITS.targetTemperature, unit: '°C' },
    { key: 'relativeHumidity', label: 'Relative Luftfeuchtigkeit', bounds: PLAUSIBILITY_LIMITS.relativeHumidity, unit: '%' },
    { key: 'openLevel', label: 'Ventiloeffnung', bounds: PLAUSIBILITY_LIMITS.openLevel, unit: '%' },
    { key: 'batteryVoltage', label: 'Batteriespannung', bounds: PLAUSIBILITY_LIMITS.batteryVoltage, unit: 'V' },
    { key: 'minTargetTemperature', label: 'Minimale Solltemperatur', bounds: PLAUSIBILITY_LIMITS.targetTemperature, unit: '°C' },
    { key: 'maxTargetTemperature', label: 'Maximale Solltemperatur', bounds: PLAUSIBILITY_LIMITS.targetTemperature, unit: '°C' }
  ];

  for (const check of rangeChecks) {
    const val = reading[check.key];
    if (val !== undefined && !isWithinBounds(val, check.bounds)) {
      return {
        valid: false,
        errorCode: 'IMPLAUSIBLE_MEASUREMENT',
        errorMessage:
          `${check.label} (${check.key}=${val}${check.unit}) liegt ausserhalb des gueltigen Bereichs ` +
          `[${check.bounds.min}..${check.bounds.max} ${check.unit}].`,
        details: { field: check.key, value: val, bounds: check.bounds }
      };
    }
  }

  if (
    reading.batteryLevel !== undefined &&
    reading.batteryLevel !== -1 &&
    !isWithinBounds(reading.batteryLevel, PLAUSIBILITY_LIMITS.batteryLevel)
  ) {
    return {
      valid: false,
      errorCode: 'IMPLAUSIBLE_MEASUREMENT',
      errorMessage: `Batteriestand (batteryLevel=${reading.batteryLevel}) muss zwischen 0 und 1 oder -1 liegen.`,
      details: { field: 'batteryLevel', value: reading.batteryLevel }
    };
  }

  if (
    typeof reading.minTargetTemperature === 'number' &&
    typeof reading.maxTargetTemperature === 'number' &&
    reading.minTargetTemperature >= reading.maxTargetTemperature
  ) {
    return {
      valid: false,
      errorCode: 'IMPLAUSIBLE_MEASUREMENT',
      errorMessage:
        `Minimale Solltemperatur (${reading.minTargetTemperature} °C) muss kleiner sein als ` +
        `die maximale Solltemperatur (${reading.maxTargetTemperature} °C).`,
      details: {
        minTargetTemperature: reading.minTargetTemperature,
        maxTargetTemperature: reading.maxTargetTemperature
      }
    };
  }

  const hasTelemetryOrStatus =
    reading.temperature !== undefined ||
    reading.targetTemperature !== undefined ||
    reading.relativeHumidity !== undefined ||
    reading.openLevel !== undefined ||
    reading.batteryVoltage !== undefined ||
    reading.operatingMode !== undefined ||
    reading.childLock !== undefined ||
    reading.openWindow !== undefined ||
    reading.frostProtectionActive !== undefined ||
    reading.mounted !== undefined ||
    reading.minTargetTemperature !== undefined ||
    reading.maxTargetTemperature !== undefined ||
    reading.hardwareVersion !== undefined ||
    reading.firmwareVersion !== undefined ||
    (Array.isArray(reading.activeFaults) && reading.activeFaults.length > 0);

  if (!hasTelemetryOrStatus) {
    return {
      valid: false,
      errorCode: 'EMPTY_TELEMETRY',
      errorMessage: 'Dekodierter Uplink enthaelt keine verwertbaren Thermostat-Messwerte oder Statusinformationen.',
      details: null
    };
  }

  return {
    valid: true,
    reading,
    warnings: []
  };
}

/**
 * Erstellt eine NGSI-LD Property-Struktur mit optionalem observedAt und unitCode.
 *
 * @param {unknown} value Eigenschaftswert
 * @param {string} [observedAt] Zeitstempel der Messung
 * @param {string} [unitCode] UN/CEFACT Einheitencode
 * @returns {object}
 */
function makeProperty(value, observedAt, unitCode) {
  const prop = {
    type: 'Property',
    value
  };
  if (observedAt) {
    prop.observedAt = observedAt;
  }
  if (unitCode) {
    prop.unitCode = unitCode;
  }
  return prop;
}

/**
 * Erzeugt die vollstaendige NGSI-LD-Entitaet vom Typ "SmartThermostat" fuer Stellio.
 * Felder mit Wert null oder undefined werden bewusst ausgelassen.
 *
 * @param {object} reading Validiertes Thermostat-Datenobjekt
 * @param {object} [options={}] Optionen (z. B. contextDomain)
 * @returns {object} NGSI-LD JSON-LD Dokument
 */
function buildNgsiLdEntity(reading, options = {}) {
  const contextDomain = (options.contextDomain || '{{ DOMAIN }}').trim();
  const baseContextUrl = `https://context.${contextDomain}`;
  const observedAt = reading.dateObserved;

  const entity = {
    '@context': [
      `${baseContextUrl}/customContext/SmartThermostat-context.jsonld`,
      `${baseContextUrl}/ngsi-ld-core-context.jsonld`
    ],
    id: `urn:ngsi-ld:${ENTITY_TYPE}:${reading.deviceId}`,
    type: ENTITY_TYPE
  };

  // Hilfsfunktion zum sicheren Hinzufuegen definierter Properties
  function addProp(key, value, includeObservedAt = false, unitCode = undefined) {
    if (value === undefined || value === null) {
      return;
    }
    entity[key] = makeProperty(value, includeObservedAt ? observedAt : undefined, unitCode);
  }

  // 1. Identifikation & Geraetemetadaten
  addProp('dateObserved', reading.dateObserved, false);
  addProp('name', reading.name, false);
  addProp('description', reading.description, false);
  addProp('deviceId', reading.deviceId, false);
  addProp('deviceEui', reading.deviceEui, false);
  if (typeof reading.serialNumber === 'string' && reading.serialNumber.trim() !== '') {
    addProp('serialNumber', reading.serialNumber.trim(), false);
  }
  addProp('applicationId', reading.applicationId, false);
  addProp('brandName', reading.brandName, false);
  addProp('modelName', reading.modelName, false);
  addProp('hardwareVersion', reading.hardwareVersion, false);
  addProp('firmwareVersion', reading.firmwareVersion, false);
  addProp('deviceCategory', reading.deviceCategory, false);
  addProp('controlledProperty', reading.controlledProperty, false);
  addProp('supportedProtocol', reading.supportedProtocol, false);
  addProp('controlledAsset', reading.controlledAsset, false);
  if (typeof reading.sensorPlacement === 'string' && reading.sensorPlacement.trim() !== '') {
    addProp('sensorPlacement', reading.sensorPlacement.trim(), false);
  }

  if (reading.location && reading.location.type === 'Point' && Array.isArray(reading.location.coordinates)) {
    entity.location = {
      type: 'GeoProperty',
      value: {
        type: 'Point',
        coordinates: reading.location.coordinates
      }
    };
  }

  // 2. Klima- & Heizungssteuerung
  addProp('temperature', reading.temperature, true, UNIT_CODES.CELSIUS);
  addProp('targetTemperature', reading.targetTemperature, true, UNIT_CODES.CELSIUS);
  addProp('relativeHumidity', reading.relativeHumidity, true, UNIT_CODES.PERCENT);
  addProp('openLevel', reading.openLevel, true, UNIT_CODES.PERCENT);
  addProp('minTargetTemperature', reading.minTargetTemperature, true, UNIT_CODES.CELSIUS);
  addProp('maxTargetTemperature', reading.maxTargetTemperature, true, UNIT_CODES.CELSIUS);
  addProp('operatingMode', reading.operatingMode, true);
  addProp('childLock', reading.childLock, true);
  addProp('openWindow', reading.openWindow, true);
  addProp('frostProtectionActive', reading.frostProtectionActive, true);

  // 3. Energie & Geraetezustand
  addProp('batteryVoltage', reading.batteryVoltage, true, UNIT_CODES.VOLT);
  addProp('batteryLevel', reading.batteryLevel, true);
  addProp('lowBattery', reading.lowBattery, true);
  addProp('deviceState', reading.deviceState, true);
  addProp('activeFaults', reading.activeFaults, true);
  addProp('mounted', reading.mounted, true);
  addProp('motorPosition', reading.motorPosition, true);
  addProp('motorRange', reading.motorRange, true);

  // 4. LoRaWAN-Funkmetadaten
  addProp('rssi', reading.rssi, true, UNIT_CODES.DBM);
  addProp('snr', reading.snr, true, UNIT_CODES.DB);
  addProp('receivingGatewayId', reading.receivingGatewayId, true);
  addProp('spreadingFactor', reading.spreadingFactor, true);
  addProp('frameCounter', reading.frameCounter, true);
  addProp('fPort', reading.fPort, true);

  return entity;
}

module.exports = {
  validateNormalizedReading,
  buildNgsiLdEntity
};

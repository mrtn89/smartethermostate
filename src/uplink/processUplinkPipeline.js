/**
 * @file processUplinkPipeline.js
 * @description Orchestriert die komplette Uplink-Verarbeitungskette:
 * Entpacken -> Typ-Erkennung -> Hersteller-Verzweigung -> Validierung & NGSI-LD-Zusammenfuehrung.
 */

const { DEVICE_FAMILIES } = require('../config/constants');
const { unwrapTtiMessage } = require('./unwrapTtiMessage');
const { detectThermostatFamily } = require('./detectThermostatFamily');
const { mapVickiPayload } = require('./mapVickiPayload');
const { mapDntPayload } = require('./mapDntPayload');
const { validateNormalizedReading, buildNgsiLdEntity } = require('./validateAndBuildNgsiLd');
const { createErrorRecord } = require('./errorRecord');

/**
 * Fuehrt einen rohen Uplink durch alle Verarbeitungsstufen.
 *
 * @param {string|object} rawInput Eingehender TTI-Payload
 * @param {object} [options={}]
 * @param {object|null} [options.deviceMetadata=null] Bekannte Raum-/Geraetemetadaten
 * @param {string} [options.contextDomain='{{ DOMAIN }}'] Kontexthoster-Domain fuer NGSI-LD @context
 * @returns {object}
 */
function processUplinkPipeline(rawInput, options = {}) {
  const deviceMetadata = options.deviceMetadata || null;
  const contextDomain = options.contextDomain || '{{ DOMAIN }}';

  const unwrapped = unwrapTtiMessage(rawInput);
  if (!unwrapped.ok) {
    return {
      ok: false,
      errorRecord: createErrorRecord({
        severity: 'error',
        stage: unwrapped.stage || 'unwrap',
        errorCode: unwrapped.errorCode,
        message: unwrapped.errorMessage,
        deviceId: unwrapped.deviceId || null,
        rawPayload: unwrapped.rawPayload,
        details: unwrapped.details || null
      })
    };
  }

  const message = unwrapped.data;
  const deviceFamily = detectThermostatFamily(message, deviceMetadata);

  if (deviceFamily === DEVICE_FAMILIES.UNKNOWN) {
    return {
      ok: false,
      errorRecord: createErrorRecord({
        severity: 'error',
        stage: 'detect',
        errorCode: 'UNKNOWN_DEVICE_FAMILY',
        message:
          `Thermostat "${message.deviceId}" konnte keinem bekannten Modell (MClimate Vicki, dnt LW-eTRV, ` +
          'dnt LW-eTRV-C) zugeordnet werden. Bitte Modellzuordnung in den Raumeinstellungen pruefen.',
        deviceId: message.deviceId,
        deviceFamily,
        rawPayload: message.rawPayload,
        details: {
          fPort: message.fPort,
          versionIds: message.versionIds,
          decodedKeys: Object.keys(message.decodedPayload)
        }
      })
    };
  }

  // Verzweigung je nach Hersteller-Payload
  const mapped =
    deviceFamily === DEVICE_FAMILIES.MCLIMATE_VICKI
      ? mapVickiPayload(message, deviceMetadata)
      : mapDntPayload(message, deviceFamily, deviceMetadata);

  const warningRecords = (mapped.warnings || []).map((warning) =>
    createErrorRecord({
      severity: 'warning',
      stage: 'validate',
      errorCode: warning.errorCode,
      message: warning.message,
      deviceId: message.deviceId,
      deviceFamily,
      rawPayload: message.rawPayload,
      details: warning.details || null
    })
  );

  // Zusammenfuehrung & Plausibilitaetspruefung
  const validation = validateNormalizedReading(mapped.reading);
  if (!validation.valid) {
    return {
      ok: false,
      warningRecords,
      errorRecord: createErrorRecord({
        severity: 'error',
        stage: 'validate',
        errorCode: validation.errorCode,
        message: validation.errorMessage,
        deviceId: message.deviceId,
        deviceFamily,
        rawPayload: message.rawPayload,
        details: validation.details || null
      })
    };
  }

  const ngsiLdEntity = buildNgsiLdEntity(validation.reading, { contextDomain });

  return {
    ok: true,
    deviceFamily,
    reading: validation.reading,
    ngsiLdEntity,
    warningRecords
  };
}

module.exports = {
  processUplinkPipeline
};

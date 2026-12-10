/**
 * @file errorRecord.js
 * @description Hilfsfunktionen fuer strukturierte Fehler- und Warnungseintraege zur manuellen Einsicht.
 */

const { MAX_ERROR_LOG_ENTRIES } = require('../config/constants');

/**
 * Erzeugt einen einheitlichen Fehler- oder Warnungsdatensatz fuer das Fehlerprotokoll.
 *
 * @param {object} params
 * @param {'error'|'warning'} [params.severity='error'] Schweregrad des Eintrags
 * @param {'unwrap'|'detect'|'validate'|'stellio'|'downlink'|'scheduler'} params.stage Pipeline-Phase
 * @param {string} params.errorCode Maschinenlesbarer Fehlercode
 * @param {string} params.message Fuer Menschen verstaendliche Beschreibung auf Deutsch
 * @param {string|null} [params.deviceId=null] Betroffene Geraete-ID (falls bekannt)
 * @param {string|null} [params.deviceFamily=null] Erkannte Geraetefamilie (falls bekannt)
 * @param {unknown} [params.rawPayload=null] Urspruengliche Eingabe zur manuellen Nachpruefung
 * @param {object|null} [params.details=null] Zusaetzliche Diagnoseinformationen
 * @param {string} [params.timestamp] Optionaler ISO-Zeitstempel
 * @returns {object} Strukturierter Fehlereintrag
 */
function createErrorRecord({
  severity = 'error',
  stage,
  errorCode,
  message,
  deviceId = null,
  deviceFamily = null,
  rawPayload = null,
  details = null,
  timestamp = new Date().toISOString()
}) {
  const normalizedSeverity = severity === 'warning' ? 'warning' : 'error';
  const randomSuffix = Math.random().toString(36).slice(2, 8);
  const id = `err_${Date.now()}_${randomSuffix}`;

  // Rohdaten sicher serialisierbar halten, ohne das Originalobjekt zu mutieren
  let safeRawPayload = rawPayload;
  if (typeof rawPayload === 'string' && rawPayload.length > 16000) {
    safeRawPayload = `${rawPayload.slice(0, 16000)}... [gekuerzt]`;
  } else if (rawPayload !== null && rawPayload !== undefined && typeof rawPayload === 'object') {
    try {
      safeRawPayload = JSON.parse(JSON.stringify(rawPayload));
    } catch (_serializationError) {
      safeRawPayload = String(rawPayload);
    }
  }

  return {
    id,
    timestamp,
    severity: normalizedSeverity,
    stage: stage || 'validate',
    errorCode: errorCode || 'UNKNOWN_ERROR',
    message: message || 'Unbekannter Fehler bei der Verarbeitung.',
    deviceId: deviceId || null,
    deviceFamily: deviceFamily || null,
    details: details || null,
    rawPayload: safeRawPayload,
    acknowledged: false,
    acknowledgedAt: null
  };
}

/**
 * Fuegt einen neuen Fehlereintrag an den Anfang einer Liste an und begrenzt die Gesamtanzahl.
 *
 * @param {Array<object>} existingRecords Bisherige Fehlereintraege
 * @param {object} newRecord Neu hinzuzufuegender Fehlereintrag
 * @param {number} [maxEntries=MAX_ERROR_LOG_ENTRIES] Maximale Speichergroesse
 * @returns {Array<object>} Aktualisierte Liste (neues Array)
 */
function appendErrorRecord(existingRecords, newRecord, maxEntries = MAX_ERROR_LOG_ENTRIES) {
  const list = Array.isArray(existingRecords) ? existingRecords.slice() : [];
  list.unshift(newRecord);
  if (list.length > maxEntries) {
    return list.slice(0, maxEntries);
  }
  return list;
}

module.exports = {
  createErrorRecord,
  appendErrorRecord
};

/**
 * @file constants.js
 * @description Zentrale Konstanten, Modell-Identifikatoren und Grenzwerte fuer die Thermostat-Pipeline.
 *
 * WICHTIG: ENTITY_TYPE ("SmartThermostat") muss exakt mit den Stellio-Kontextdateien
 * unter stellio/customContext/SmartThermostat-context.jsonld und
 * stellio/customDataModels/Infrastructure/smartethermostate/SmartThermostat.json
 * uebereinstimmen.
 */

const ENTITY_TYPE = 'SmartThermostat';

const DEVICE_FAMILIES = Object.freeze({
  MCLIMATE_VICKI: 'mclimate-vicki',
  DNT_LW_ETRV: 'dnt-lw-etrv',
  DNT_LW_ETRV_C: 'dnt-lw-etrv-c',
  UNKNOWN: 'unknown'
});

const PLAUSIBILITY_LIMITS = Object.freeze({
  temperature: { min: -40, max: 85 },
  targetTemperature: { min: 4, max: 40 },
  relativeHumidity: { min: 0, max: 100 },
  openLevel: { min: 0, max: 100 },
  batteryVoltage: { min: 0.5, max: 6.0 },
  batteryLevel: { min: 0, max: 1 },
  controlTargetTemperature: { min: 5.0, max: 30.0 }
});

/**
 * MClimate Vicki Betriebsmodi (Kommando 0x18 / operationalMode).
 */
const VICKI_OPERATIONAL_MODES = Object.freeze({
  0: 'online',
  1: 'auto',
  2: 'externalTemperature'
});

/**
 * Normalisierung der dnt ACTIVE_MODE-Texte in einheitliche lowerCamelCase-Bezeichner.
 */
const DNT_MODE_MAP = Object.freeze({
  'Manu Temp': 'manualTemperature',
  'Manu_Pos': 'manualPosition',
  'Auto': 'auto',
  'External Control': 'externalControl',
  'Emergency': 'emergency',
  'Frost Protection': 'frostProtection',
  'Boost': 'boost',
  'Window Open': 'windowOpen',
  'Holiday': 'holiday'
});

/**
 * Abbildung von dnt-Fehlercodes (GET_ERROR_CODE 0x07) auf normalisierte activeFaults-Bezeichner.
 * Hinweis: Im offiziellen dnt-Upstream-Decoder heisst 0x02 historisch "VALVE_TO_TIGHT".
 */
const DNT_ERROR_CODE_MAP = Object.freeze({
  VALVE_DRIVE_READY: null,
  VALVE_DRIVE_UNINITIALIZED: 'valveDriveUninitialized',
  VALVE_TO_TIGHT: 'valveTooTight',
  VALVE_TOO_TIGHT: 'valveTooTight',
  ADJUST_RANGE_OVERSIZE: 'adjustRangeOversize',
  ADJUST_RANGE_UNDERSIZE: 'adjustRangeUndersize',
  ADAPTION_RUN_CALC_ERROR: 'adaptionRunCalcError'
});

/**
 * UN/CEFACT-Einheitencodes gemaess NGSI-LD und Smart Data Models.
 */
const UNIT_CODES = Object.freeze({
  CELSIUS: 'CEL',
  PERCENT: 'P1',
  VOLT: 'VLT',
  DBM: 'DBM',
  DB: '2N'
});

const MAX_ERROR_LOG_ENTRIES = 500;
const MAX_COMMAND_LOG_ENTRIES = 200;

module.exports = {
  ENTITY_TYPE,
  DEVICE_FAMILIES,
  PLAUSIBILITY_LIMITS,
  VICKI_OPERATIONAL_MODES,
  DNT_MODE_MAP,
  DNT_ERROR_CODE_MAP,
  UNIT_CODES,
  MAX_ERROR_LOG_ENTRIES,
  MAX_COMMAND_LOG_ENTRIES
};

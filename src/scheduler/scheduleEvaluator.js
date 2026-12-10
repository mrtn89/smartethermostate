/**
 * @file scheduleEvaluator.js
 * @description Zeitgesteuerte Heizungsregelung (z. B. Veranstaltungen am Abend mit anschliessender
 * automatischer Absenkung) in der lokalen Zeitzone (Standard: Europe/Berlin).
 */

const { PLAUSIBILITY_LIMITS } = require('../config/constants');

const WEEKDAY_TOKEN_TO_ISO = Object.freeze({
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7
});

const CHILD_LOCK_ACTIONS = new Set(['unchanged', 'enable', 'disable']);

/**
 * Addiert (oder subtrahiert) Tage auf ein reines Datum "YYYY-MM-DD" ohne Zeitzonen-Drift.
 *
 * @param {string} dateStr Datum im Format YYYY-MM-DD
 * @param {number} deltaDays Anzahl Tage (+/-)
 * @returns {string} Neues Datum im Format YYYY-MM-DD
 */
function addCalendarDays(dateStr, deltaDays) {
  const [year, month, day] = dateStr.split('-').map(Number);
  const utcDate = new Date(Date.UTC(year, month - 1, day + deltaDays));
  const y = utcDate.getUTCFullYear();
  const m = String(utcDate.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utcDate.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Berechnet den vorherigen ISO-Wochentag (1=Mo .. 7=So).
 *
 * @param {number} isoWeekday Aktueller ISO-Wochentag (1..7)
 * @returns {number}
 */
function previousIsoWeekday(isoWeekday) {
  return isoWeekday === 1 ? 7 : isoWeekday - 1;
}

/**
 * Ermittelt Datum, Uhrzeit und ISO-Wochentag eines Date-Objekts in der angegebenen Zeitzone.
 * Beruecksichtigt Sommer- und Winterzeit (CET/CEST) exakt auch auf UTC-Servern.
 *
 * @param {Date|string|number} [dateInput=new Date()] Zeitpunkt
 * @param {string} [timeZone='Europe/Berlin'] IANA-Zeitzone
 * @returns {{ date: string, time: string, weekday: number, key: string }}
 */
function getLocalDateTimeParts(dateInput = new Date(), timeZone = 'Europe/Berlin') {
  const dateObj = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(dateObj.getTime())) {
    throw new Error(`Ungueltiger Zeitpunkt fuer Zeitplan-Auswertung: ${dateInput}`);
  }

  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hourCycle: 'h23'
  });

  const parts = formatter.formatToParts(dateObj);
  const map = {};
  for (const part of parts) {
    map[part.type] = part.value;
  }

  const date = `${map.year}-${map.month}-${map.day}`;
  const time = `${map.hour}:${map.minute}`;
  const weekday = WEEKDAY_TOKEN_TO_ISO[map.weekday];

  return {
    date,
    time,
    weekday,
    key: `${date}T${time}`
  };
}

/**
 * Uebersetzt eine Kindersicherungs-Regel ("unchanged"|"enable"|"disable") in Boolean oder undefined.
 *
 * @param {string} action Regelwert
 * @returns {boolean|undefined}
 */
function resolveChildLockSetting(action) {
  if (action === 'enable') {
    return true;
  }
  if (action === 'disable') {
    return false;
  }
  return undefined;
}

/**
 * Validiert und normalisiert Benutzereingaben fuer einen neuen oder bearbeiteten Zeitplan.
 *
 * @param {object} input Eingabedaten aus UI oder API
 * @returns {{ ok: true, schedule: object } | { ok: false, errorCode: string, errorMessage: string }}
 */
function validateScheduleInput(input) {
  if (!input || typeof input !== 'object') {
    return {
      ok: false,
      errorCode: 'INVALID_SCHEDULE_INPUT',
      errorMessage: 'Zeitplan-Daten fehlen oder sind ungueltig.'
    };
  }

  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title) {
    return {
      ok: false,
      errorCode: 'MISSING_SCHEDULE_TITLE',
      errorMessage: 'Bitte geben Sie eine Bezeichnung fuer die Veranstaltung oder den Zeitplan an.'
    };
  }

  const type = input.type === 'weekly' ? 'weekly' : 'once';

  const deviceIds = Array.isArray(input.deviceIds)
    ? Array.from(new Set(input.deviceIds.map((id) => String(id).trim()).filter(Boolean)))
    : [];
  if (deviceIds.length === 0) {
    return {
      ok: false,
      errorCode: 'MISSING_DEVICES',
      errorMessage: 'Bitte waehlen Sie mindestens ein Thermostat fuer diesen Zeitplan aus.'
    };
  }

  const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;
  if (typeof input.startTime !== 'string' || !timeRegex.test(input.startTime.trim())) {
    return {
      ok: false,
      errorCode: 'INVALID_START_TIME',
      errorMessage: 'Startzeit muss im Format HH:MM angegeben werden (z. B. 17:30).'
    };
  }
  if (typeof input.endTime !== 'string' || !timeRegex.test(input.endTime.trim())) {
    return {
      ok: false,
      errorCode: 'INVALID_END_TIME',
      errorMessage: 'Endzeit muss im Format HH:MM angegeben werden (z. B. 21:00).'
    };
  }

  const startTime = input.startTime.trim();
  const endTime = input.endTime.trim();
  if (startTime === endTime) {
    return {
      ok: false,
      errorCode: 'EQUAL_START_AND_END_TIME',
      errorMessage: 'Start- und Endzeit duerfen nicht identisch sein.'
    };
  }

  let date = null;
  let weekdays = [];

  if (type === 'once') {
    const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
    if (typeof input.date !== 'string' || !dateRegex.test(input.date.trim())) {
      return {
        ok: false,
        errorCode: 'INVALID_DATE',
        errorMessage: 'Datum muss im Format JJJJ-MM-TT angegeben werden.'
      };
    }
    date = input.date.trim();
  } else {
    const rawWeekdays = Array.isArray(input.weekdays) ? input.weekdays : [];
    weekdays = Array.from(
      new Set(
        rawWeekdays
          .map(Number)
          .filter((day) => Number.isInteger(day) && day >= 1 && day <= 7)
      )
    ).sort((a, b) => a - b);
    if (weekdays.length === 0) {
      return {
        ok: false,
        errorCode: 'MISSING_WEEKDAYS',
        errorMessage: 'Bitte waehlen Sie fuer einen Wochenzeitplan mindestens einen Wochentag aus.'
      };
    }
  }

  const { min, max } = PLAUSIBILITY_LIMITS.controlTargetTemperature;
  const eventTemperature = Number(input.eventTemperature);
  const returnTemperature = Number(input.returnTemperature);

  if (!Number.isFinite(eventTemperature) || eventTemperature < min || eventTemperature > max) {
    return {
      ok: false,
      errorCode: 'INVALID_EVENT_TEMPERATURE',
      errorMessage: `Veranstaltungs-Temperatur muss zwischen ${min} °C und ${max} °C liegen.`
    };
  }
  if (!Number.isFinite(returnTemperature) || returnTemperature < min || returnTemperature > max) {
    return {
      ok: false,
      errorCode: 'INVALID_RETURN_TEMPERATURE',
      errorMessage: `Absenktemperatur nach Ende muss zwischen ${min} °C und ${max} °C liegen.`
    };
  }

  const childLockDuringEvent = CHILD_LOCK_ACTIONS.has(input.childLockDuringEvent)
    ? input.childLockDuringEvent
    : 'unchanged';
  const childLockAfterEvent = CHILD_LOCK_ACTIONS.has(input.childLockAfterEvent)
    ? input.childLockAfterEvent
    : 'unchanged';

  const id = typeof input.id === 'string' && input.id.trim() !== ''
    ? input.id.trim()
    : `sched_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const schedule = {
    id,
    title,
    type,
    date,
    weekdays,
    startTime,
    endTime,
    eventTemperature: Math.round(eventTemperature * 10) / 10,
    returnTemperature: Math.round(returnTemperature * 10) / 10,
    childLockDuringEvent,
    childLockAfterEvent,
    deviceIds,
    enabled: input.enabled !== false,
    status: input.status || 'scheduled',
    activeOccurrenceId: input.activeOccurrenceId || null,
    lastTriggeredAt: input.lastTriggeredAt || null,
    createdAt: input.createdAt || new Date().toISOString()
  };

  return {
    ok: true,
    schedule
  };
}

/**
 * Erzeugt die Downlink-Befehlsliste fuer einen Zeitplan-Uebergang (Start oder Ende).
 *
 * @param {object} schedule Zeitplanobjekt
 * @param {'start'|'end'} phase Uebergangsphase
 * @param {string} reason Menschlich lesbarer Grund fuer das Aktivitaetsprotokoll
 * @returns {Array<object>}
 */
function buildPhaseCommands(schedule, phase, reason) {
  const isStart = phase === 'start';
  const targetTemperature = isStart ? schedule.eventTemperature : schedule.returnTemperature;
  const childLock = resolveChildLockSetting(
    isStart ? schedule.childLockDuringEvent : schedule.childLockAfterEvent
  );

  return schedule.deviceIds.map((deviceId) => ({
    scheduleId: schedule.id,
    scheduleTitle: schedule.title,
    phase,
    deviceId,
    targetTemperature,
    childLock,
    source: 'scheduler',
    reason
  }));
}

/**
 * Wertet alle gespeicherten Zeitplaene gegen den aktuellen Zeitpunkt aus und ermittelt,
 * welche Heiz- oder Absenk-Downlinks jetzt gesendet werden muessen.
 *
 * @param {Array<object>} schedules Liste der gespeicherten Zeitplaene
 * @param {Date|string|number} [nowDate=new Date()] Aktueller Zeitpunkt
 * @param {string} [timeZone='Europe/Berlin'] Lokale Zeitzone
 * @returns {{ updatedSchedules: Array<object>, commandsToSend: Array<object>, localTime: object }}
 */
function evaluateSchedules(schedules, nowDate = new Date(), timeZone = 'Europe/Berlin') {
  const list = Array.isArray(schedules) ? schedules : [];
  const nowObj = nowDate instanceof Date ? nowDate : new Date(nowDate);
  const nowIso = nowObj.toISOString();
  const localParts = getLocalDateTimeParts(nowObj, timeZone);

  const updatedSchedules = [];
  const commandsToSend = [];

  for (const original of list) {
    if (!original || typeof original !== 'object') {
      continue;
    }

    const schedule = { ...original };

    if (!schedule.enabled || schedule.status === 'cancelled') {
      updatedSchedules.push(schedule);
      continue;
    }

    if (schedule.type === 'once') {
      if (schedule.status === 'completed') {
        updatedSchedules.push(schedule);
        continue;
      }

      const crossesMidnight = schedule.endTime < schedule.startTime;
      const endDate = crossesMidnight ? addCalendarDays(schedule.date, 1) : schedule.date;
      const startKey = `${schedule.date}T${schedule.startTime}`;
      const endKey = `${endDate}T${schedule.endTime}`;

      if (schedule.status === 'scheduled') {
        if (localParts.key >= startKey && localParts.key < endKey) {
          schedule.status = 'active';
          schedule.activeOccurrenceId = startKey;
          schedule.lastTriggeredAt = nowIso;
          commandsToSend.push(
            ...buildPhaseCommands(
              schedule,
              'start',
              `Zeitplan "${schedule.title}" gestartet (${schedule.eventTemperature.toFixed(1)} °C)`
            )
          );
        } else if (localParts.key >= endKey) {
          // Veranstaltung liegt vollstaendig in der Vergangenheit ohne aktive Aufheizung
          schedule.status = 'completed';
          schedule.activeOccurrenceId = null;
        }
      } else if (schedule.status === 'active') {
        if (localParts.key >= endKey) {
          schedule.status = 'completed';
          schedule.activeOccurrenceId = null;
          schedule.lastTriggeredAt = nowIso;
          commandsToSend.push(
            ...buildPhaseCommands(
              schedule,
              'end',
              `Zeitplan "${schedule.title}" beendet -> Absenkung auf ${schedule.returnTemperature.toFixed(1)} °C`
            )
          );
        }
      }

      updatedSchedules.push(schedule);
      continue;
    }

    // Wiederkehrender Wochenzeitplan ("weekly")
    const weekdays = Array.isArray(schedule.weekdays) ? schedule.weekdays : [];
    const crossesMidnight = schedule.endTime < schedule.startTime;

    let inActiveWindow = false;
    let currentOccurrenceId = null;

    if (!crossesMidnight) {
      if (
        weekdays.includes(localParts.weekday) &&
        localParts.time >= schedule.startTime &&
        localParts.time < schedule.endTime
      ) {
        inActiveWindow = true;
        currentOccurrenceId = `${localParts.date}T${schedule.startTime}`;
      }
    } else {
      if (weekdays.includes(localParts.weekday) && localParts.time >= schedule.startTime) {
        inActiveWindow = true;
        currentOccurrenceId = `${localParts.date}T${schedule.startTime}`;
      } else {
        const yesterdayWeekday = previousIsoWeekday(localParts.weekday);
        const yesterdayDate = addCalendarDays(localParts.date, -1);
        if (weekdays.includes(yesterdayWeekday) && localParts.time < schedule.endTime) {
          inActiveWindow = true;
          currentOccurrenceId = `${yesterdayDate}T${schedule.startTime}`;
        }
      }
    }

    if (inActiveWindow) {
      if (schedule.activeOccurrenceId !== currentOccurrenceId) {
        schedule.status = 'active';
        schedule.activeOccurrenceId = currentOccurrenceId;
        schedule.lastTriggeredAt = nowIso;
        commandsToSend.push(
          ...buildPhaseCommands(
            schedule,
            'start',
            `Wochenzeitplan "${schedule.title}" gestartet (${schedule.eventTemperature.toFixed(1)} °C)`
          )
        );
      }
    } else {
      if (schedule.status === 'active') {
        schedule.status = 'scheduled';
        schedule.lastTriggeredAt = nowIso;
        commandsToSend.push(
          ...buildPhaseCommands(
            schedule,
            'end',
            `Wochenzeitplan "${schedule.title}" beendet -> Absenkung auf ${schedule.returnTemperature.toFixed(1)} °C`
          )
        );
      }
      schedule.activeOccurrenceId = null;
    }

    updatedSchedules.push(schedule);
  }

  return {
    updatedSchedules,
    commandsToSend,
    localTime: localParts
  };
}

/**
 * Beendet einen laufenden Zeitplan sofort manuell (z. B. Veranstaltung endet frueher)
 * und erzeugt unmittelbar die Absenk-Befehle fuer alle zugeordneten Thermostate.
 *
 * @param {object} schedule Zeitplanobjekt
 * @param {string} [nowIso=new Date().toISOString()] Aktueller Zeitstempel
 * @param {string} [timeZone='Europe/Berlin'] Lokale Zeitzone
 * @returns {{ updatedSchedule: object, commandsToSend: Array<object> }}
 */
function stopScheduleImmediately(schedule, nowIso = new Date().toISOString(), timeZone = 'Europe/Berlin') {
  const localParts = getLocalDateTimeParts(nowIso, timeZone);
  const currentWeeklyFallbackId = `${localParts.date}T${schedule.startTime}`;

  const updatedSchedule = {
    ...schedule,
    status: schedule.type === 'once' ? 'completed' : 'scheduled',
    enabled: schedule.type === 'once' ? false : schedule.enabled,
    // Bei Wochenzeitplaenen bleibt die aktuelle Durchfuehrung markiert, damit sie nicht 1 Minute spaeter erneut startet
    activeOccurrenceId: schedule.type === 'once'
      ? null
      : (schedule.activeOccurrenceId || currentWeeklyFallbackId),
    lastTriggeredAt: nowIso
  };

  const commandsToSend = buildPhaseCommands(
    schedule,
    'end',
    `Zeitplan "${schedule.title}" manuell vorzeitig beendet -> Absenkung auf ${schedule.returnTemperature.toFixed(1)} °C`
  );

  return {
    updatedSchedule,
    commandsToSend
  };
}

module.exports = {
  getLocalDateTimeParts,
  validateScheduleInput,
  evaluateSchedules,
  stopScheduleImmediately,
  addCalendarDays,
  resolveChildLockSetting
};

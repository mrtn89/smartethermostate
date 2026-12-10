const test = require('node:test');
const assert = require('node:assert/strict');

const {
  getLocalDateTimeParts,
  validateScheduleInput,
  evaluateSchedules,
  stopScheduleImmediately
} = require('../src/scheduler/scheduleEvaluator');

test('Einmalige Veranstaltung nach 17 Uhr heizt genau einmal auf, sendet waehrend Termin nichts doppelt und senkt am Ende ab', () => {
  const created = validateScheduleInput({
    title: 'Elternabend Aula',
    type: 'once',
    date: '2026-12-10', // Winterzeit (CET = UTC+1)
    startTime: '17:30',
    endTime: '21:00',
    eventTemperature: 22.0,
    returnTemperature: 16.0,
    childLockDuringEvent: 'enable',
    childLockAfterEvent: 'unchanged',
    deviceIds: ['gs-hohen-thermostat-64']
  });
  assert.equal(created.ok, true);

  let schedules = [created.schedule];

  // 17:29 CET = 16:29 UTC -> noch kein Befehl
  const before = evaluateSchedules(schedules, new Date('2026-12-10T16:29:00Z'), 'Europe/Berlin');
  assert.equal(before.commandsToSend.length, 0);
  assert.equal(before.updatedSchedules[0].status, 'scheduled');
  schedules = before.updatedSchedules;

  // 17:30 CET = 16:30 UTC -> genau einmal Aufheizen auf 22 °C + Kindersicherung ein
  const atStart = evaluateSchedules(schedules, new Date('2026-12-10T16:30:00Z'), 'Europe/Berlin');
  assert.equal(atStart.commandsToSend.length, 1);
  assert.equal(atStart.commandsToSend[0].phase, 'start');
  assert.equal(atStart.commandsToSend[0].targetTemperature, 22.0);
  assert.equal(atStart.commandsToSend[0].childLock, true);
  assert.equal(atStart.updatedSchedules[0].status, 'active');
  schedules = atStart.updatedSchedules;

  // 18:00 CET = 17:00 UTC -> kein doppelter Downlink
  const during = evaluateSchedules(schedules, new Date('2026-12-10T17:00:00Z'), 'Europe/Berlin');
  assert.equal(during.commandsToSend.length, 0);
  assert.equal(during.updatedSchedules[0].status, 'active');
  schedules = during.updatedSchedules;

  // 21:00 CET = 20:00 UTC -> genau einmal Absenken auf 16 °C
  const atEnd = evaluateSchedules(schedules, new Date('2026-12-10T20:00:00Z'), 'Europe/Berlin');
  assert.equal(atEnd.commandsToSend.length, 1);
  assert.equal(atEnd.commandsToSend[0].phase, 'end');
  assert.equal(atEnd.commandsToSend[0].targetTemperature, 16.0);
  assert.equal(atEnd.commandsToSend[0].childLock, undefined);
  assert.equal(atEnd.updatedSchedules[0].status, 'completed');
});

test('Veranstaltung ueber Mitternacht (20:00 bis 01:00) endet korrekt am Folgetag', () => {
  const created = validateScheduleInput({
    title: 'Abendempfang',
    type: 'once',
    date: '2026-12-10',
    startTime: '20:00',
    endTime: '01:00',
    eventTemperature: 21.0,
    returnTemperature: 15.5,
    deviceIds: ['rathaus-buero-102-etrv']
  });
  assert.equal(created.ok, true);

  const step1 = evaluateSchedules([created.schedule], new Date('2026-12-10T19:00:00Z'), 'Europe/Berlin'); // 20:00 CET
  assert.equal(step1.commandsToSend.length, 1);
  assert.equal(step1.commandsToSend[0].targetTemperature, 21.0);

  const step2 = evaluateSchedules(step1.updatedSchedules, new Date('2026-12-10T23:30:00Z'), 'Europe/Berlin'); // 00:30 CET Folgetag
  assert.equal(step2.commandsToSend.length, 0);
  assert.equal(step2.updatedSchedules[0].status, 'active');

  const step3 = evaluateSchedules(step2.updatedSchedules, new Date('2026-12-11T00:00:00Z'), 'Europe/Berlin'); // 01:00 CET Folgetag
  assert.equal(step3.commandsToSend.length, 1);
  assert.equal(step3.commandsToSend[0].targetTemperature, 15.5);
  assert.equal(step3.updatedSchedules[0].status, 'completed');
});

test('Woechentlicher Zeitplan (Mo-Fr 07:00-16:00) und Sommer-/Winterzeit-Erkennung', () => {
  // Sommerzeit (Juli = CEST = UTC+2)
  const summerParts = getLocalDateTimeParts(new Date('2026-07-13T05:00:00Z'), 'Europe/Berlin'); // Montag 07:00 CEST
  assert.equal(summerParts.date, '2026-07-13');
  assert.equal(summerParts.time, '07:00');
  assert.equal(summerParts.weekday, 1);

  const created = validateScheduleInput({
    title: 'Regelbetrieb Schule',
    type: 'weekly',
    weekdays: [1, 2, 3, 4, 5],
    startTime: '07:00',
    endTime: '16:00',
    eventTemperature: 20.5,
    returnTemperature: 16.0,
    deviceIds: ['gs-hohen-thermostat-64']
  });
  assert.equal(created.ok, true);

  // Montag 07:00 CEST -> Start
  const monStart = evaluateSchedules([created.schedule], new Date('2026-07-13T05:00:00Z'), 'Europe/Berlin');
  assert.equal(monStart.commandsToSend.length, 1);
  assert.equal(monStart.commandsToSend[0].targetTemperature, 20.5);

  // Montag 16:00 CEST -> Ende
  const monEnd = evaluateSchedules(monStart.updatedSchedules, new Date('2026-07-13T14:00:00Z'), 'Europe/Berlin');
  assert.equal(monEnd.commandsToSend.length, 1);
  assert.equal(monEnd.commandsToSend[0].targetTemperature, 16.0);

  // Samstag 07:00 CEST -> keine Ausloesung
  const satCheck = evaluateSchedules(monEnd.updatedSchedules, new Date('2026-07-18T05:00:00Z'), 'Europe/Berlin');
  assert.equal(satCheck.commandsToSend.length, 0);

  // Manuelles vorzeitiges Beenden waehrend eines aktiven Wochenzeitplans darf in derselben Minute nicht neu starten
  const tueStart = evaluateSchedules(satCheck.updatedSchedules, new Date('2026-07-14T05:00:00Z'), 'Europe/Berlin');
  assert.equal(tueStart.commandsToSend.length, 1);
  const stopped = stopScheduleImmediately(tueStart.updatedSchedules[0], '2026-07-14T09:00:00Z', 'Europe/Berlin');
  assert.equal(stopped.commandsToSend.length, 1);
  assert.equal(stopped.commandsToSend[0].targetTemperature, 16.0);

  const oneMinuteLater = evaluateSchedules([stopped.updatedSchedule], new Date('2026-07-14T09:01:00Z'), 'Europe/Berlin');
  assert.equal(oneMinuteLater.commandsToSend.length, 0);
});

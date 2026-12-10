/**
 * @file demoFixtures.js
 * @description Realistische Beispieldaten (MClimate Vicki, dnt LW-eTRV, dnt LW-eTRV-C und Fehlerfaelle)
 * fuer lokale Tests, Node-RED Inject-Knoten und den Demo-Button in der Hausmeister-Oberflaeche.
 */

/**
 * Erzeugt frische Beispiel-Uplinks, Metadaten und Beispiel-Zeitplaene bezogen auf einen Referenzzeitpunkt.
 *
 * @param {Date} [referenceDate=new Date()] Bezugszeitpunkt fuer Zeitstempel und Beispiel-Veranstaltung
 * @returns {{ uplinks: Array<object>, metadataByDevice: object, faultyPayloads: Array<object>, sampleSchedules: Array<object> }}
 */
function buildDemoDataset(referenceDate = new Date()) {
  const nowIso = referenceDate.toISOString();
  const todayDate = nowIso.slice(0, 10);

  const vickiUplink = {
    end_device_ids: {
      device_id: 'gs-hohen-thermostat-64',
      application_ids: { application_id: 'smarte-thermostate' },
      dev_eui: '70B3D52DD3040167'
    },
    received_at: nowIso,
    uplink_message: {
      f_port: 2,
      f_cnt: 42,
      decoded_payload: {
        antiFreezeProtection: false,
        attachedBackplate: true,
        batteryTooLow: false,
        batteryVoltage: 3.5,
        brokenSensor: false,
        calibrationFailed: false,
        childLock: false,
        deviceVersions: { hardware: 28, software: 46 },
        highMotorConsumption: false,
        lowMotorConsumption: false,
        motorPosition: 260,
        motorRange: 400,
        openWindow: false,
        operationalMode: 1,
        relativeHumidity: 43.36,
        sensorTemperature: 21.6,
        targetTemperature: 21,
        targetTemperatureFloat: 21.0,
        temperatureRangeSettings: { min: 5, max: 30 },
        valveOpenness: 35
      },
      rx_metadata: [
        {
          gateway_ids: { gateway_id: 'scoe16-inga-archiv' },
          rssi: -94,
          snr: -6.5
        }
      ],
      settings: {
        data_rate: { lora: { spreading_factor: 7 } }
      },
      version_ids: {
        brand_id: 'mclimate',
        model_id: 'vicki',
        hardware_version: '2.8',
        firmware_version: '4.6'
      }
    }
  };

  const dntEtrvUplink = {
    end_device_ids: {
      device_id: 'rathaus-buero-102-etrv',
      application_ids: { application_id: 'smarte-thermostate' },
      dev_eui: '0011223344556601'
    },
    received_at: nowIso,
    uplink_message: {
      f_port: 10,
      f_cnt: 18,
      decoded_payload: {
        battery_voltage: { value: '3200', unit: 'mV' },
        battery_cover_locked: { value: true, unit: 'bool' },
        error_code: { value: 'VALVE_DRIVE_READY', unit: 'string' },
        heating_control: {
          room_temperature: { value: '19.8', unit: '°C' },
          set_point_temperature: { value: '20.0', unit: '°C' },
          valve_position: { value: '35.0', unit: '%' },
          mode: {
            active_mode: { value: 'Manu Temp', unit: 'string' },
            window_open_detection: { is_open: { value: false, unit: 'bool' } }
          }
        },
        version: {
          hw_revision: { value: 1, unit: 'uint' },
          application: { value: { 0: 1, 1: 3, 2: 4 }, unit: 'uint' }
        }
      },
      rx_metadata: [
        {
          gateway_ids: { gateway_id: 'olpe-rathaus-gw01' },
          rssi: -86,
          snr: 4.2
        }
      ],
      settings: {
        data_rate: { lora: { spreading_factor: 8 } }
      },
      version_ids: {
        brand_id: 'dnt',
        model_id: 'dnt-lw-etrv',
        hardware_version: '1.0',
        firmware_version: '1.3.4'
      }
    }
  };

  const dntEtrvCUplink = {
    end_device_ids: {
      device_id: 'sporthalle-foyer-etrv-c',
      application_ids: { application_id: 'smarte-thermostate' },
      dev_eui: '0011223344556602'
    },
    received_at: nowIso,
    uplink_message: {
      f_port: 10,
      f_cnt: 29,
      decoded_payload: {
        battery_voltage: { value: '2150', unit: 'mV' },
        battery_cover_locked: { value: true, unit: 'bool' },
        error_code: { value: 'VALVE_DRIVE_READY', unit: 'string' },
        button_action: {
          hw_factory_reset_locked: { value: true, unit: 'bool' },
          hw_set_point_temp_locked: { value: true, unit: 'bool' },
          hw_system_button_locked: { value: true, unit: 'bool' }
        },
        display: {
          orientation: { value: 0, unit: '°' },
          color_inversion: { value: false, unit: 'bool' }
        },
        heating_control: {
          room_temperature: { value: '17.2', unit: '°C' },
          set_point_temperature: { value: '16.0', unit: '°C' },
          valve_position: { value: '10.0', unit: '%' },
          mode: {
            active_mode: { value: 'Auto', unit: 'string' },
            manu_temp_min: { value: '8.0', unit: '°C' },
            manu_temp_max: { value: '26.0', unit: '°C' },
            window_open_detection: { is_open: { value: false, unit: 'bool' } }
          }
        },
        version: {
          hw_revision: { value: 1, unit: 'uint' },
          application: { value: { 0: 1, 1: 5, 2: 1 }, unit: 'uint' }
        }
      },
      rx_metadata: [
        {
          gateway_ids: { gateway_id: 'olpe-sporthalle-gw01' },
          rssi: -99,
          snr: -4.0
        }
      ],
      settings: {
        data_rate: { lora: { spreading_factor: 9 } }
      },
      version_ids: {
        brand_id: 'dnt',
        model_id: 'dnt-lw-etrv-c',
        hardware_version: '1.0',
        firmware_version: '1.5.1'
      }
    }
  };

  const normalizedOnlyPayload = {
    name: 'as.up.normalized.forward',
    time: nowIso,
    identifiers: [
      {
        device_ids: {
          device_id: 'gs-hohen-thermostat-64',
          application_ids: { application_id: 'smarte-thermostate' }
        }
      }
    ],
    data: {
      '@type': 'type.googleapis.com/ttn.lorawan.v3.ApplicationUp',
      end_device_ids: {
        device_id: 'gs-hohen-thermostat-64',
        application_ids: { application_id: 'smarte-thermostate' }
      },
      uplink_normalized: {
        f_port: 2,
        normalized_payload: {
          air: { temperature: 24.65, relativeHumidity: 43.36 },
          battery: 3.5
        }
      }
    }
  };

  const implausibleTemperaturePayload = {
    end_device_ids: {
      device_id: 'gs-hohen-thermostat-64',
      application_ids: { application_id: 'smarte-thermostate' },
      dev_eui: '70B3D52DD3040167'
    },
    received_at: nowIso,
    uplink_message: {
      f_port: 2,
      f_cnt: 99,
      decoded_payload: {
        sensorTemperature: 142.5,
        targetTemperature: 21,
        batteryVoltage: 3.5
      },
      version_ids: { brand_id: 'mclimate', model_id: 'vicki' }
    }
  };

  const metadataByDevice = {
    'gs-hohen-thermostat-64': {
      name: 'Aula Erdgeschoss',
      building: 'Grundschule Hohenstein',
      description: 'Heizkörper Westwand neben Eingang',
      defaultSetbackTemperature: 16
    },
    'rathaus-buero-102-etrv': {
      name: 'Büro 102 (Kämmerei)',
      building: 'Rathaus Olpe',
      description: 'Geschlossenes Thermostat ohne Bedientasten',
      defaultSetbackTemperature: 16
    },
    'sporthalle-foyer-etrv-c': {
      name: 'Foyer Sporthalle',
      building: 'Sporthalle Olpe',
      description: 'Bedienbares Thermostat mit E-Paper-Display',
      defaultSetbackTemperature: 15.5
    }
  };

  const sampleSchedules = [
    {
      id: 'sched_demo_elternabend',
      title: 'Elternabend Aula (Beispiel)',
      type: 'once',
      date: todayDate,
      weekdays: [],
      startTime: '18:00',
      endTime: '21:30',
      eventTemperature: 22.0,
      returnTemperature: 16.0,
      childLockDuringEvent: 'enable',
      childLockAfterEvent: 'unchanged',
      deviceIds: ['gs-hohen-thermostat-64'],
      enabled: true,
      status: 'scheduled',
      activeOccurrenceId: null,
      lastTriggeredAt: null,
      createdAt: nowIso
    }
  ];

  return {
    uplinks: [vickiUplink, dntEtrvUplink, dntEtrvCUplink],
    metadataByDevice,
    faultyPayloads: [normalizedOnlyPayload, implausibleTemperaturePayload],
    sampleSchedules
  };
}

module.exports = {
  buildDemoDataset
};

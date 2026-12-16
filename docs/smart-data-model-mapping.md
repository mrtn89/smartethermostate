# Smart-Data-Models-Mapping (`SmartThermostat`)

Dieses Dokument beschreibt die vollständige Standardisierung der LoRaWAN-Thermostatdaten beider Hersteller (**MClimate Vicki** und **dnt LW-eTRV / LW-eTRV-C**) auf den einheitlichen NGSI-LD-Entity-Type **`SmartThermostat`** für Stellio und Node-RED.

## Grundsätze der Standardisierung

1. **Einheitlicher `type`**: Sowohl in Node-RED (`ENTITY_TYPE = "SmartThermostat"`) als auch in allen drei Stellio-Dateien unter `stellio/` wird exakt `SmartThermostat` verwendet.
2. **Übernahme existierender Smart Data Models**: Da es unter [github.com/smart-data-models](https://github.com/smart-data-models) kein eigenes ganzheitliches Modell für LoRaWAN-Heizkörperthermostate gibt, werden standardisierte Attribute aus den offiziellen Modellen `Device`, `DeviceModel`, `IndoorEnvironmentObserved`, `WeatherObserved`, `dataModel.OCF/OpenLevel` sowie `GSMA-Commons` / `Location-Commons` direkt übernommen.
3. **Konsistenz mit dem Olpe-Kontexthoster**: Bestehende kommunale Konventionen aus den Beispielmodellen (`SmokeDetector`, `LorawanGatewayStatus` – z. B. `deviceId`, `deviceEui`, `applicationId`, `batteryVoltage`, `lowBattery`, `activeFaults`, `mounted`, `snr`, `receivingGatewayId`, `spreadingFactor`) werden exakt beibehalten.
4. **Erweiterungsattribute**: Wo kein Standard existiert (z. B. `targetTemperature`, `childLock`, `openWindow`, `frostProtectionActive`), erfolgt die Benennung einheitlich in `lowerCamelCase`.

---

## Vollständige Mapping-Tabelle

### 1. Identifikation & Gerätemetadaten

| Zielattribut (`SmartThermostat`) | MClimate Vicki (Quelle) | dnt LW-eTRV / -C (Quelle) | Smart Data Models / Quelle | Datentyp | `unitCode` |
|---|---|---|---|---|---|
| `id` | `urn:ngsi-ld:SmartThermostat:<deviceId>` | `urn:ngsi-ld:SmartThermostat:<deviceId>` | NGSI-LD Core | `string` (URN) | – |
| `type` | `"SmartThermostat"` | `"SmartThermostat"` | Custom Entity Type | `string` | – |
| `dateObserved` | `uplink_message.received_at` | `uplink_message.received_at` | `IndoorEnvironmentObserved` / `Device` | `date-time` | – |
| `name` | Raum-Metadaten (Fallback `deviceId`) | Raum-Metadaten (Fallback `deviceId`) | `GSMA-Commons` | `string` | – |
| `description` | Raum-Metadaten (optional) | Raum-Metadaten (optional) | `GSMA-Commons` | `string` | – |
| `deviceId` | `end_device_ids.device_id` | `end_device_ids.device_id` | Olpe-Konvention (`SmokeDetector`) | `string` | – |
| `deviceEui` | `end_device_ids.dev_eui` | `end_device_ids.dev_eui` | Olpe-Konvention (`SmokeDetector`) | `string` | – |
| `serialNumber` | Zuordnung (`sensor-placements.json`) | Zuordnung (`sensor-placements.json`) | `Device` (`serialNumber`) | `string` | – |
| `applicationId` | `end_device_ids.application_ids.application_id` | `end_device_ids.application_ids.application_id` | Olpe-Konvention (`SmokeDetector`) | `string` | – |
| `brandName` | `"MClimate"` | `"dnt"` | `DeviceModel` | `string` | – |
| `modelName` | `"Vicki"` | `"LW-eTRV"` / `"LW-eTRV-C"` | `DeviceModel` | `string` | – |
| `hardwareVersion` | `deviceVersions.hardware` (`28 -> "2.8"`) / `version_ids` | `version.hw_revision` (`1 -> "1.0"`) / `version_ids` | `Device` | `string` | – |
| `firmwareVersion` | `deviceVersions.software` (`46 -> "4.6"`) / `version_ids` | `version.application` (`1.3.4`, `1.5.1`) / `version_ids` | `Device` | `string` | – |
| `deviceCategory` | `["HVAC", "sensor", "actuator"]` | `["HVAC", "sensor", "actuator"]` | `Device` (`CategoryType`) | `string[]` | – |
| `controlledProperty` | `["temperature", "humidity"]` | `["temperature"]` | `Device` (`ControlledPropertyType`) | `string[]` | – |
| `supportedProtocol` | `["lora"]` | `["lora"]` | `Device` (`SupportedProtocolType`) | `string[]` | – |
| `controlledAsset` | Raum-/Gebäudebezeichnung (optional) | Raum-/Gebäudebezeichnung (optional) | `Device` | `string[]` | – |
| `sensorPlacement` | Raumzuordnung (`sensor-placements.json`) | Raumzuordnung (`sensor-placements.json`) | Smart Data Models (`sensorPlacement`) | `string` | – |
| `location` | GeoJSON `Point` (optional) | GeoJSON `Point` (optional) | `Location-Commons` | `GeoProperty` | – |

### 2. Klima- & Heizungssteuerung

| Zielattribut (`SmartThermostat`) | MClimate Vicki (Quelle) | dnt LW-eTRV / -C (Quelle) | Smart Data Models / Quelle | Datentyp | `unitCode` |
|---|---|---|---|---|---|
| `temperature` | `sensorTemperature` | `parseFloat(heating_control.room_temperature.value)` | `IndoorEnvironmentObserved` / `WeatherObserved` | `number` | `CEL` |
| `targetTemperature` | `targetTemperatureFloat ?? targetTemperature` | `set_point_temperature.value ?? manu_temp.value` | Custom `lowerCamelCase` | `number` | `CEL` |
| `relativeHumidity` | `relativeHumidity` (0–100 %) | – (nicht vorhanden, entfällt) | `IndoorEnvironmentObserved` / `AirQualityObserved` | `number` | `P1` |
| `openLevel` | `valveOpenness` (bzw. `1 - motorPosition/motorRange`) | `parseFloat(heating_control.valve_position.value)` | `dataModel.OCF/OpenLevel` | `number` (0–100) | `P1` |
| `minTargetTemperature` | `temperatureRangeSettings.min` (nur falls `4 <= min < max <= 40`) | `parseFloat(heating_control.mode.manu_temp_min.value)` (nur `-C`) | Custom `lowerCamelCase` | `number` | `CEL` |
| `maxTargetTemperature` | `temperatureRangeSettings.max` (nur falls `4 <= min < max <= 40`) | `parseFloat(heating_control.mode.manu_temp_max.value)` (nur `-C`) | Custom `lowerCamelCase` | `number` | `CEL` |
| `operatingMode` | `operationalMode` (`0: online`, `1: auto`, `2: externalTemperature`) | `heating_control.mode.active_mode.value` (z. B. `manualTemperature`, `auto`, `boost`, `holiday`, `windowOpen`, `frostProtection`, `emergency`) | `smartdatamodels-fields` (`operatingMode`) | `string` | – |
| `childLock` | `childLock` | `button_action.hw_set_point_temp_locked.value` (nur `-C`; bei `LW-eTRV` weggelassen) | Custom `lowerCamelCase` | `boolean` | – |
| `openWindow` | `openWindow` | `window_open_detection.is_open.value` / `active_mode === "Window Open"` | Custom `lowerCamelCase` | `boolean` | – |
| `frostProtectionActive` | `antiFreezeProtection` | `frost_protection.is_active.value` / `active_mode === "Frost Protection"` | Custom `lowerCamelCase` | `boolean` | – |

### 3. Energie & Gerätezustand

| Zielattribut (`SmartThermostat`) | MClimate Vicki (Quelle) | dnt LW-eTRV / -C (Quelle) | Smart Data Models / Quelle | Datentyp | `unitCode` |
|---|---|---|---|---|---|
| `batteryVoltage` | `batteryVoltage` (V) | `parseFloat(battery_voltage.value) / 1000` (mV → V) | Olpe-Konvention (`SmokeDetector`) | `number` | `VLT` |
| `batteryLevel` | Kennlinie `2.5–3.6 V` → `0.0..1.0` | Kennlinie `2.0–3.2 V` → `0.0..1.0` | `Device` (`batteryLevel`) | `number` (0–1) | – |
| `lowBattery` | `batteryTooLow \|\| batteryVoltage < 2.5` | `batteryVoltage < 2.2` | Olpe-Konvention (`SmokeDetector`) | `boolean` | – |
| `deviceState` | `"ok"` / `"warning"` / `"error"` | `"ok"` / `"warning"` / `"error"` | `Device` (`deviceState`) | `string` | – |
| `activeFaults` | `brokenSensor`, `calibrationFailed`, `highMotorConsumption`, `lowMotorConsumption`, `lowBattery`, `crystalOscillatorError` | `error_code` (`valveDriveUninitialized`, `valveTooTight`, `adjustRangeOversize`, `adjustRangeUndersize`, `adaptionRunCalcError`), `emergencyMode`, `batteryCoverUnlocked`, `lowBattery` | Olpe-Konvention (`SmokeDetector`) | `string[]` | – |
| `mounted` | `attachedBackplate` | `battery_cover_locked.value` | Olpe-Konvention (`SmokeDetector`) | `boolean` | – |
| `motorPosition` | `motorPosition` | – (nicht vorhanden) | Custom `lowerCamelCase` | `integer` | – |
| `motorRange` | `motorRange` | – (nicht vorhanden) | Custom `lowerCamelCase` | `integer` | – |

### 4. LoRaWAN-Funkmetadaten

| Zielattribut (`SmartThermostat`) | Quelle (TTI) | Smart Data Models / Quelle | Datentyp | `unitCode` |
|---|---|---|---|---|
| `rssi` | Bestes Gateway in `rx_metadata[].rssi` | `Device` / `SmokeDetector` | `number` | `DBM` |
| `snr` | Bestes Gateway in `rx_metadata[].snr` | Olpe-Konvention (`SmokeDetector`) | `number` | `2N` |
| `receivingGatewayId` | Gateway-ID des besten Empfangs | Olpe-Konvention (`SmokeDetector`) | `string` | – |
| `spreadingFactor` | `settings.data_rate.lora.spreading_factor` | Olpe-Konvention (`SmokeDetector`) | `integer` | – |
| `frameCounter` | `uplink_message.f_cnt` | Custom `lowerCamelCase` | `integer` | – |
| `fPort` | `uplink_message.f_port` | Custom `lowerCamelCase` | `integer` | – |

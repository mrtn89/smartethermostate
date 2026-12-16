# smartethermostate

Projekt zur Integration, Standardisierung (Smart Data Models / NGSI-LD für Stellio) und Steuerung von LoRaWAN-Heizkörperthermostaten (**MClimate Vicki**, **dnt LW-eTRV** und **dnt LW-eTRV-C**) über **The Things Industries (TTI)** und **Node-RED**.

---

## Architekturüberblick

```text
  TTI LoRaWAN Server (MQTT v3 / Webhook)
                 │
                 ▼  Tab 1: Uplink Empfang & Stellio
     ┌───────────────────────┐
     │ TTI Entpacken & Typ   │──── Fehler ────▶ Fehlerprotokoll (Tab 4)
     └───────────┬───────────┘                   (manuell einsehbar)
        ┌────────┴────────┐
        ▼                 ▼
  MClimate Vicki     dnt LW-eTRV/-C
  Mapping-Branch     Mapping-Branch
        └────────┬────────┘
                 ▼
     ┌───────────────────────┐
     │ Validierung & Modell  │──── Warnung ───▶ Fehlerprotokoll (Tab 4)
     │ type: SmartThermostat │
     └───────────┬───────────┘
                 ▼
     Stellio NGSI-LD Broker (Batch Upsert)

  Hausmeister-UI (/thermostate, Tab 4) & Zeitsteuerung (Tab 3, Europe/Berlin)
                 │
                 ▼  Tab 2: Steuerung & Downlinks
        ┌────────┴────────┐
        ▼                 ▼
  Vicki Encoder      dnt Encoder
  (fPort 1)          (fPort 10)
        └────────┬────────┘
                 ▼
     TTI MQTT Downlink (/down/push)
```

---

## Ordnerstruktur

- [`Projektbeschreibung/`](Projektbeschreibung/) – Anforderungen, Beispiel-Payloads ([`vicki_payload_1.json`](Projektbeschreibung/Beispiele/vicki_payload_1.json), [`vicki_payload_2.json`](Projektbeschreibung/Beispiele/vicki_payload_2.json), [`vicki_payload_3.json`](Projektbeschreibung/Beispiele/vicki_payload_3.json)) und Stellio-Kontexthoster-Vorlage
- [`lorawan/payload-decoders/`](lorawan/payload-decoders/) – Aktuelle, TTI-bereinigte Uplink-Payload-Decoder inkl. Quellenangaben und Einrichtungshinweisen
  - [`mclimate/vicki/`](lorawan/payload-decoders/mclimate/vicki/vicki-uplink-decoder.js) – MClimate Vicki LoRaWAN
  - [`dnt/lw-etrv/`](lorawan/payload-decoders/dnt/lw-etrv/dnt-lw-etrv-uplink-decoder.js) – dnt LW-eTRV (ohne Bedienelemente)
  - [`dnt/lw-etrv-c/`](lorawan/payload-decoders/dnt/lw-etrv-c/dnt-lw-etrv-c-uplink-decoder.js) – dnt LW-eTRV-C (bedienbar mit Display)
- [`src/`](src/) – Clean-Code-Module für Uplink-Verarbeitung, Verzweigung/Zusammenführung, Downlink-Encoder, Zeitsteuerung und Hausmeister-UI
  - [`src/config/constants.js`](src/config/constants.js) – Einheitlicher Entity-Type (`SmartThermostat`), Gerätefamilien und Grenzwerte
  - [`src/uplink/`](src/uplink/) – `unwrapTtiMessage.js`, `detectThermostatFamily.js`, `mapVickiPayload.js`, `mapDntPayload.js`, `validateAndBuildNgsiLd.js`, `errorRecord.js`, `processUplinkPipeline.js`
  - [`src/downlink/`](src/downlink/) – `encodeVickiDownlink.js`, `encodeDntDownlink.js`, `buildTtiDownlinkMessage.js`
  - [`src/scheduler/scheduleEvaluator.js`](src/scheduler/scheduleEvaluator.js) – Zeitsteuerung (`Europe/Berlin`, einmalige Veranstaltungen & Wochenzeitpläne)
  - [`src/ui/`](src/ui/) – Intuitive, barrierearme Weboberfläche (`index.html`, `styles.css`, `app.js`)
  - [`src/demo/demoFixtures.js`](src/demo/demoFixtures.js) – Realistische Beispiel-Uplinks, Zeitpläne und Fehlerfälle
- [`stellio/`](stellio/) – Drei Stellio-Kontextdateien exakt passend zum `olpe-context-hoster`:
  - [`stellio/customContext/SmartThermostat-context.jsonld`](stellio/customContext/SmartThermostat-context.jsonld)
  - [`stellio/customDataModels/Infrastructure/smartethermostate/SmartThermostat-fields.jsonld`](stellio/customDataModels/Infrastructure/smartethermostate/SmartThermostat-fields.jsonld)
  - [`stellio/customDataModels/Infrastructure/smartethermostate/SmartThermostat.json`](stellio/customDataModels/Infrastructure/smartethermostate/SmartThermostat.json)
- [`node-red/`](node-red/) – Exportierbare Node-RED-Flows, Dashboard, persistente Konfiguration und lokaler Testserver
  - [`node-red/flows.json`](node-red/flows.json) – Uplink-Empfangs-Flow (`Uplink Empfang`) inkl. Stellio-Anbindung, Vorher/Aktuell-Vergleich und Raumzuordnung (`sensorPlacement`)
  - [`node-red/dashboard/`](node-red/dashboard/) – Eigenständiges Thermostat-Dashboard (`index.html`, `styles.css`, `app.js`) inkl. Basic Auth, Raum-Bearbeitung, Einzel-/Sammelsteuerung & JSON-Export sowie separater Node-RED Flow ([`dashboard-flow.json`](node-red/dashboard/dashboard-flow.json), [`build-dashboard-flow.js`](node-red/dashboard/build-dashboard-flow.js))
  - [`node-red/downlink/`](node-red/downlink/) – Eigenständiger Downlink-Steuerungs-Flow ([`downlink-flow.json`](node-red/downlink/downlink-flow.json), [`build-downlink-flow.js`](node-red/downlink/build-downlink-flow.js)) für MClimate Vicki (`fPort 1`) & dnt LW-eTRV/-C (`fPort 10`) über TTI MQTT v3
  - [`node-red/settings.example.js`](node-red/settings.example.js) – Aktiviert `localfilesystem` Context-Speicher
  - [`node-red/scripts/build-flows.js`](node-red/scripts/build-flows.js) – Deterministischer Generator für `node-red/flows.json`
  - [`node-red/scripts/dev-server.js`](node-red/scripts/dev-server.js) – Lokaler Node.js-Server zur direkten Vorschau unter `/thermostate`
- [`config/sensor-placements.json`](config/sensor-placements.json) – Menschenlesbare Start-Zuordnung von TTI-Geräte-IDs zu Räumen (`sensorPlacement`) und Seriennummern (`serialNumber`, erstellt aus `Projektbeschreibung/Sensorid_Raum_zuordnung.ods`)
- [`docs/`](docs/) – Weiterführende Dokumentation:
  - [`docs/smart-data-model-mapping.md`](docs/smart-data-model-mapping.md)
  - [`docs/downlink-protokoll.md`](docs/downlink-protokoll.md) – End-to-End-Funktionsweise der Steuerung & verifizierte Downlink-Befehle
  - [`docs/hausmeister-kurzanleitung.md`](docs/hausmeister-kurzanleitung.md)
  - [`docs/sicherheit-und-zugriff.md`](docs/sicherheit-und-zugriff.md) – Zugriffsschutz (aktuell: Basic Auth pro Endpunkt im Flow; Zielzustand: APISIX-Gateway)
- [`tests/`](tests/) – Automatisierte Tests für Uplink-Pipeline, Downlink-Encoder, Scheduler, Stellio-Konsistenz, Node-RED-Flows und API

---

## Schnellstart (Lokal testen & Demo ansehen)

Voraussetzung: **Node.js ≥ 20** (keine externen `npm install`-Pakete nötig).

```bash
# 1. Automatisierte Tests und Syntaxpruefung ausfuehren
npm run check
npm test

# 2. Lokalen Testserver mit Hausmeister-Oberflaeche starten
npm run dev
# Danach im Browser oeffnen: http://localhost:3000/thermostate
# Auf der Startseite "Beispieldaten laden (Demo)" klicken!
```

---

## Node-RED Einrichtung & Umgebungsvariablen

1. `.env.example` nach `.env` kopieren und die Zugangsdaten eintragen:
   - `TTI_MQTT_HOST`, `TTI_MQTT_PORT`, `TTI_TENANT_ID`, `TTI_APP_ID`, `TTI_API_KEY`, `TTI_DOWNLINK_MODE`
   - `STELLIO_ENABLED`, `STELLIO_BASE_URL`, `STELLIO_CONTEXT_DOMAIN`, `STELLIO_BEARER_TOKEN`
   - `DASHBOARD_AUTH_USER`, `DASHBOARD_AUTH_PASS` (alternativ direkt in den Tab-Umgebungsvariablen von `Thermostat-Übersicht`)
   - `APP_TIMEZONE=Europe/Berlin`, `DEFAULT_SETBACK_TEMPERATURE=16`
2. Mit Docker Compose starten:
   ```bash
   docker compose up -d
   ```
   Oder die drei getrennten Flows direkt in eine bestehende Node-RED-Instanz importieren:
   - [`node-red/flows.json`](node-red/flows.json) (Tab **Uplink Empfang** inkl. Stellio & Raumzuordnung)
   - [`node-red/dashboard/dashboard-flow.json`](node-red/dashboard/dashboard-flow.json) (Tab **Thermostat-Übersicht** unter `/thermostate`)
   - [`node-red/downlink/downlink-flow.json`](node-red/downlink/downlink-flow.json) (Tab **Downlink Steuerung** für TTI MQTT Downlinks)
3. Nach Änderungen an `src/`, `config/sensor-placements.json`, `node-red/dashboard/` oder `node-red/downlink/` die Flows neu generieren:
   ```bash
   npm run build:flows
   npm run build:dashboard
   npm run build:downlink
   ```

---

## Stellio Kontexthoster einbinden

Die drei Dateien unter [`stellio/`](stellio/) entsprechen der Verzeichnisstruktur von `olpe-context-hoster`:

- `stellio/customContext/SmartThermostat-context.jsonld` → in `<context-hoster>/customContext/` kopieren
- `stellio/customDataModels/Infrastructure/smartethermostate/SmartThermostat-fields.jsonld` → in `<context-hoster>/customDataModels/Infrastructure/smartethermostate/` kopieren
- `stellio/customDataModels/Infrastructure/smartethermostate/SmartThermostat.json` → in `<context-hoster>/customDataModels/Infrastructure/smartethermostate/` kopieren

Der Entitätstyp lautet überall einheitlich **`SmartThermostat`**.
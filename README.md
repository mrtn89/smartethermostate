# smartethermostate

Projekt zur Integration, Standardisierung (**Smart Data Models / NGSI-LD für Stellio**), Visualisierung und Steuerung von LoRaWAN-Heizkörperthermostaten (**MClimate Vicki**, **dnt LW-eTRV** und **dnt LW-eTRV-C**) über **The Things Industries (TTI)** und **Node-RED**.

---

## Funktionsumfang

- **Uplink-Empfang & Standardisierung:** Empfängt LoRaWAN-Uplinks über TTI MQTT (`v3/+/devices/+/up`), erkennt automatisch das Thermostat-Modell, normalisiert alle Messwerte in das einheitliche Smart Data Model **`SmartThermostat`** und sendet sie über den schlüsselfertigen Stellio-Flow (`Send to platform`) an Stellio.
- **Vorher/Aktuell-Vergleich:** Speichert pro Thermostat den aktuellen und vorherigen Messwert (`global.thermostats`), sodass Temperaturänderungen und Befehlsübernahmen direkt nachvollzogen werden können.
- **Raum- & Seriennummern-Zuordnung (`sensorPlacement` & `serialNumber`):** Lädt beim Start alle 60 Zuordnungen aus `sensor-placements.json` (Start-Vorlage in [`config/sensor-placements.json`](config/sensor-placements.json)), ergänzt eingehende Uplinks automatisch für Stellio und das Dashboard und erlaubt die direkte Bearbeitung (inkl. JSON-Export) im Browser.
- **Dynamisches Browser-Dashboard (`/thermostate`):** Befüllt sich automatisch aus eingehenden Uplinks, zeigt links die vorherigen und rechts die aktuellen Werte (Ist/Soll), bietet Suche (Raum, Geräte-ID, Seriennummer, Modell) sowie Schnellfilter und ist pro Endpunkt per **HTTP Basic Auth** abgesichert.
- **Einzel- & Sammelsteuerung (Downlinks):** Ermöglicht über ein seitliches Bedienfeld die Änderung von **Soll-Temperatur**, **Frostschutz (`6,0 °C`)** und **Kindersicherung** (für bedienbare Modelle: MClimate Vicki & dnt LW-eTRV-C) – live verifiziert auf echten Vicki- und dnt-Geräten.

---

## Architekturüberblick (3 getrennte Node-RED Flows)

Die Node-RED-Logik ist bewusst in **drei eigenständige, getrennt importierbare Flow-Dateien** aufgeteilt:

```text
  TTI LoRaWAN Server (MQTT v3: v3/+/devices/+/up)
                 │
                 ▼  Tab 1: Uplink Empfang  (node-red/flows.json)
     ┌───────────────────────────────────┐
     │ TTI Entpacken & Modell erkennen   │──── Fehler ──▶ Fehlerhafte Daten (Debug)
     └─────────────────┬─────────────────┘
              ┌────────┴────────┐
              ▼                 ▼
        MClimate Vicki     dnt LW-eTRV/-C
        Mapping-Branch     Mapping-Branch
              └────────┬────────┘
                       ▼
     ┌───────────────────────────────────┐   ┌────────────────────────────────────┐
     │ Zusammenführung: SmartThermostat  │◀──│ sensor-placements.json (Start/RAM) │
     │ + sensorPlacement & serialNumber  │   │ Raum- & Seriennummern-Zuordnung    │
     │ + Vorher/Aktuell -> global.*      │   └────────────────────────────────────┘
     └─────────────────┬─────────────────┘
                       ▼
        Send to platform (Stellio NGSI-LD)

  ──────────────────────────────────────────────────────────────────────────────────

  Browser (/thermostate)  ── GET / POST (Basic Auth) ──▶  Tab 2: Thermostat-Übersicht
                                                          (node-red/dashboard/dashboard-flow.json)
     • Liest global.thermostats & global.sensorPlacements
     • Speichert Raum-/Seriennummern-Änderungen direkt in sensor-placements.json
     • Übergibt Steuerbefehle per Link-Out (link-out-dashboard-control)
                                                                 │
                                                                 ▼  link in
                                                          Tab 3: Downlink Steuerung
                                                          (node-red/downlink/downlink-flow.json)
                                                                 │
                                                        ┌────────┴────────┐
                                                        ▼                 ▼
                                                  Vicki Encoder      dnt Encoder
                                                    (fPort 1)        (fPort 10)
                                                        └────────┬────────┘
                                                                 ▼
                                                  TTI MQTT Downlink (/down/push|replace)
```

---

## Ordnerstruktur

- [`node-red/`](node-red/) – Alle Node-RED-Flows, Dashboard, Downlink-Steuerung und Build-Skripte:
  - [`node-red/flows.json`](node-red/flows.json) – **Tab 1 (`Uplink Empfang`)**: MQTT-Empfang, Modell-Verzweigung, Zusammenführung (`SmartThermostat`), schlüsselfertige Stellio-Gruppe, Fehlererfassung, manuelle Temperatur-Abfrage und Initialisierung von `sensor-placements.json`
  - [`node-red/dashboard/`](node-red/dashboard/) – **Tab 2 (`Thermostat-Übersicht`)**: Weboberfläche (`index.html`, `styles.css`, `app.js`), Basic Auth, Raum-/Seriennummern-Bearbeitung, Einzel-/Sammelsteuerung und Generator ([`build-dashboard-flow.js`](node-red/dashboard/build-dashboard-flow.js) → [`dashboard-flow.json`](node-red/dashboard/dashboard-flow.json))
  - [`node-red/downlink/`](node-red/downlink/) – **Tab 3 (`Downlink Steuerung`)**: Eigenständiger Steuerungs-Flow mit Modell-Verzweigung und eigenen Debug-Nodes pro Fehlerstelle ([`build-downlink-flow.js`](node-red/downlink/build-downlink-flow.js) → [`downlink-flow.json`](node-red/downlink/downlink-flow.json))
  - [`node-red/scripts/build-flows.js`](node-red/scripts/build-flows.js) – Generator für `node-red/flows.json`
  - [`node-red/settings.example.js`](node-red/settings.example.js) – Beispielkonfiguration für persistenten `localfilesystem`-Context
  - [`node-red/scripts/dev-server.js`](node-red/scripts/dev-server.js) – Optionaler lokaler Testserver für Demo-/Entwicklungszwecke
- [`config/sensor-placements.json`](config/sensor-placements.json) – Menschenlesbare Start-Zuordnung für alle 60 Thermostate (`sensorPlacement` & `serialNumber`, generiert aus [`Projektbeschreibung/Sensorid_Raum_zuordnung.ods`](Projektbeschreibung/Sensorid_Raum_zuordnung.ods))
- [`stellio/`](stellio/) – Drei Stellio-Kontextdateien passend zum `olpe-context-hoster` (inkl. `sensorPlacement` & `serialNumber`):
  - [`stellio/customContext/SmartThermostat-context.jsonld`](stellio/customContext/SmartThermostat-context.jsonld)
  - [`stellio/customDataModels/Infrastructure/smartethermostate/SmartThermostat-fields.jsonld`](stellio/customDataModels/Infrastructure/smartethermostate/SmartThermostat-fields.jsonld)
  - [`stellio/customDataModels/Infrastructure/smartethermostate/SmartThermostat.json`](stellio/customDataModels/Infrastructure/smartethermostate/SmartThermostat.json)
- [`src/`](src/) – Wiederverwendbare JavaScript-Module (Clean Code), die in die Node-RED-Flows eingebettet werden:
  - [`src/config/constants.js`](src/config/constants.js) – Einheitlicher Entity-Type (`SmartThermostat`), Gerätefamilien und Plausibilitätsgrenzen
  - [`src/uplink/`](src/uplink/) – `unwrapTtiMessage.js`, `detectThermostatFamily.js`, `mapVickiPayload.js`, `mapDntPayload.js`, `validateAndBuildNgsiLd.js`, `errorRecord.js`, `processUplinkPipeline.js`
  - [`src/downlink/`](src/downlink/) – `encodeVickiDownlink.js`, `encodeDntDownlink.js`, `buildTtiDownlinkMessage.js`
  - [`src/scheduler/`](src/scheduler/scheduleEvaluator.js), [`src/ui/`](src/ui/), [`src/demo/demoFixtures.js`](src/demo/demoFixtures.js) – Vorbereitete Module für Zeitsteuerung & lokalen Demo-Server
- [`lorawan/payload-decoders/`](lorawan/payload-decoders/) – Aktuelle, TTI-bereinigte Uplink-Payload-Decoder inkl. Quellenangaben:
  - [`mclimate/vicki/`](lorawan/payload-decoders/mclimate/vicki/vicki-uplink-decoder.js) – MClimate Vicki LoRaWAN
  - [`dnt/lw-etrv/`](lorawan/payload-decoders/dnt/lw-etrv/dnt-lw-etrv-uplink-decoder.js) – dnt LW-eTRV (ohne Bedienelemente)
  - [`dnt/lw-etrv-c/`](lorawan/payload-decoders/dnt/lw-etrv-c/dnt-lw-etrv-c-uplink-decoder.js) – dnt LW-eTRV-C (bedienbar mit Display)
- [`Projektbeschreibung/`](Projektbeschreibung/) – Zuordnungstabelle ([`Sensorid_Raum_zuordnung.ods`](Projektbeschreibung/Sensorid_Raum_zuordnung.ods)) mit TTI-Geräte-IDs, Räumen und Seriennummern
- [`docs/`](docs/) – Weiterführende Dokumentation:
  - [`docs/downlink-protokoll.md`](docs/downlink-protokoll.md) – End-to-End-Funktionsweise der Steuerung, verifizierte Hex-Befehle, LoRaWAN-Class-A-Zeitverhalten & Duty-Cycle-Hinweise
  - [`docs/sicherheit-und-zugriff.md`](docs/sicherheit-und-zugriff.md) – Zugriffsschutz (aktuell: Basic Auth pro Endpunkt im Flow; Zielzustand: APISIX-Gateway / SSO)
  - [`docs/smart-data-model-mapping.md`](docs/smart-data-model-mapping.md) – Feld-Mapping der Hersteller auf `SmartThermostat`
  - [`docs/hausmeister-kurzanleitung.md`](docs/hausmeister-kurzanleitung.md) – Kurzanleitung für den Betrieb
- [`tests/`](tests/) – Automatisierte Node.js-Tests für Uplink-Pipeline, Downlink-Encoder, Stellio-Konsistenz, Scheduler und API

---

## Einrichtung in Node-RED

### 1. Flows importieren
Importiere die drei getrennten Flow-Dateien über das Node-RED-Menü (`☰` → **Importieren**) und klicke auf **Deploy**:

1. [`node-red/flows.json`](node-red/flows.json) → Tab **Uplink Empfang**
2. [`node-red/dashboard/dashboard-flow.json`](node-red/dashboard/dashboard-flow.json) → Tab **Thermostat-Übersicht**
3. [`node-red/downlink/downlink-flow.json`](node-red/downlink/downlink-flow.json) → Tab **Downlink Steuerung**

*(Beim Erstimport erfolgt die Verbindung zwischen Tab 2 und Tab 3 automatisch über feste Link-Node-IDs; Daten werden über `global.thermostats` und `global.sensorPlacements` geteilt.)*

> **Wichtig nach einem erneuten Import (Update):** Wenn `dashboard-flow.json` oder `downlink-flow.json` aktualisiert werden (Tab vorher löschen oder *„Kopie importieren“*), löst Node-RED ggf. die Link-Verbindung oder vergibt neue interne IDs. Steuerbefehle gehen dann **lautlos ohne Fehlermeldung** verloren. Prüfe nach jedem Re-Import kurz per Doppelklick auf **`An Downlink Steuerung (Tab 3)`** (`link out` im Tab **Thermostat-Übersicht**), ob der Haken bei **`Steuerbefehle aus Dashboard`** (Tab **Downlink Steuerung**) gesetzt ist, und klicke anschließend auf **Deploy**.

### 2. Umgebungsvariablen & Broker prüfen
Die Konfiguration erfolgt direkt über Umgebungsvariablen (Container/Umgebung oder per Doppelklick auf den jeweiligen Tab → **Umgebungsvariablen**):

- **Tab `Uplink Empfang`:**
  - TTI MQTT Broker Zugangsdaten (`<TTI_APP_ID>@<TTI_TENANT_ID>` + API-Key, Topic `v3/+/devices/+/up`)
  - `STELLIO_API_URL` (Basis-URL des Stellio-Brokers für `Send to platform`)
  - `STELLIO_CONTEXT_DOMAIN` (Domain des Kontexthosters)
- **Tab `Thermostat-Übersicht`:**
  - `DASHBOARD_AUTH_USER` & `DASHBOARD_AUTH_PASS` (Zugangsdaten für den Basic-Auth-Login unter `/thermostate`; siehe [`docs/sicherheit-und-zugriff.md`](docs/sicherheit-und-zugriff.md))
- **Tab `Downlink Steuerung`:**
  - Im Node `TTI MQTT Downlink` prüfen, dass derselbe TTI-MQTT-Broker ausgewählt ist
  - `TTI_TENANT_ID` (Standard: `kreisstadtolpe`), optional `TTI_APP_ID` (wird sonst automatisch aus dem Uplink übernommen)
  - `TTI_DOWNLINK_MODE`: `push` (Standard, anhängen) oder `replace` (wartende Befehle überschreiben)

### 3. Flows nach Änderungen neu bauen
Voraussetzung: **Node.js ≥ 20** (keine externen `npm install`-Pakete nötig).

```bash
npm run build:flows       # erzeugt node-red/flows.json
npm run build:dashboard   # erzeugt node-red/dashboard/dashboard-flow.json
npm run build:downlink    # erzeugt node-red/downlink/downlink-flow.json
```

---

## Stellio Kontexthoster einbinden

Die drei Dateien unter [`stellio/`](stellio/) entsprechen der Verzeichnisstruktur von `olpe-context-hoster`:

- `stellio/customContext/SmartThermostat-context.jsonld` → `<context-hoster>/customContext/`
- `stellio/customDataModels/Infrastructure/smartethermostate/SmartThermostat-fields.jsonld` → `<context-hoster>/customDataModels/Infrastructure/smartethermostate/`
- `stellio/customDataModels/Infrastructure/smartethermostate/SmartThermostat.json` → `<context-hoster>/customDataModels/Infrastructure/smartethermostate/`

Der Entitätstyp lautet überall einheitlich **`SmartThermostat`**.
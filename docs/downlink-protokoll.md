# LoRaWAN Downlink-Protokoll & Funktionsweise der Steuerung

Dieses Dokument erklärt den kompletten Ablauf einer Temperatur- oder Einstellungsänderung – vom Klick im Dashboard über Node-RED und TTI bis zur Übernahme am Thermostat – sowie den exakten Byte-Aufbau für **MClimate Vicki**, **dnt LW-eTRV** und **dnt LW-eTRV-C**.

---

## Wie funktioniert eine Änderung am Thermostat? (End-to-End-Ablauf)

```text
  [1] Hausmeister im Dashboard (/thermostate)
      Stellt Soll-Temperatur / Frostschutz / Kindersicherung ein -> "Änderung senden"
                 │  POST /thermostate (geschützt per Basic Auth)
                 ▼
  [2] Node-RED Tab "Thermostat-Übersicht" (node-red/dashboard/dashboard-flow.json)
      Prüft Login, merkt sich den Befehl in global.pendingCommands (Badge: "⏳ Gesendet")
      und übergibt den neutralen Steuerwunsch per Link-Node an den Downlink-Flow
                 │  link out -> link in
                 ▼
  [3] Node-RED Tab "Downlink Steuerung" (node-red/downlink/downlink-flow.json)
      Verzweigt nach Thermostat-Modell (Vicki -> fPort 1 | dnt -> fPort 10),
      kodiert die Hex-Bytes als Base64 und publiziert per MQTT an TTI
                 │  MQTT Publish: v3/<app>@<tenant>/devices/<id>/down/push
                 ▼
  [4] The Things Industries (TTI) Warteschlange
      Puffert den Downlink, bis sich das Thermostat regulär meldet (LoRaWAN Class A)
                 │  Empfangsfenster RX1/RX2 direkt nach dem nächsten Uplink
                 ▼
  [5] Thermostat (MClimate Vicki / dnt LW-eTRV / dnt LW-eTRV-C)
      Empfängt den Downlink, übernimmt Soll-Temperatur / Kindersicherung und
      meldet im nächsten Uplink (Tab "Uplink Empfang") den neuen Zustand zurück
                 │  global.thermostats aktualisiert -> Vorher vs. Aktuell
                 ▼
  [6] Bestätigung im Dashboard (/thermostate)
      Sobald der neue Sollwert im Uplink ankommt, wechselt das Badge automatisch
      von "⏳ Gesendet" auf "Soll: alt → neu" (Übernommen)
```

### Wichtige Besonderheiten in der Praxis
- **LoRaWAN Class A (keine Sofort-Reaktion im Sekundentakt):** Batteriebetriebene LoRaWAN-Thermostate hören aus Energiespargründen nicht dauerhaft zu. Sie öffnen nur für wenige Sekunden nach ihrem eigenen regulären Uplink (typischerweise alle 10–15 Minuten) ein Empfangsfenster. TTI legt den Befehl deshalb in die Warteschlange und liefert ihn automatisch beim nächsten Uplink aus.
- **Typische Dauer bis zur sichtbaren Bestätigung (~20–25 Minuten bei mehreren Geräten):**
  1. **1. Uplink nach dem Absenden (0–15 Min.):** Das Thermostat meldet noch den *alten* Sollwert, öffnet direkt danach sein Empfangsfenster (RX1/RX2), empfängt den Downlink und stellt sich um.
  2. **2. Uplink (weitere 10–15 Min. später):** Erst jetzt meldet das Thermostat den *neuen* Sollwert zurück – erst dann springt das Dashboard-Badge auf „übernommen“.
  3. **Asynchrone Takte & 868-MHz-Duty-Cycle:** Da jedes Gerät zu seinem eigenen Zeitpunkt funkt und das Gateway im EU868-Band dem gesetzlichen **1-%-Duty-Cycle** unterliegt, sind ~20–25 Minuten bis zur Bestätigung über z. B. 10 Thermostate völlig normal (die eigentliche Umstellung am Ventil erfolgt meist schon im ersten Zyklus).
- **Warteschlangen-Modus (`push` vs. `replace`):** Über `TTI_DOWNLINK_MODE` lässt sich steuern, ob neue Befehle hinten angehängt (`push`, Standard) oder noch ungesendete alte Befehle in TTI direkt überschrieben werden (`replace`). Bei kurz hintereinander gesendeten Änderungen im Dashboard verhindert `replace`, dass veraltete Befehle zuerst abgearbeitet werden.
- **Praxis-Tipp für Sammelsteuerung (z. B. 60 Thermostate gleichzeitig):** Bei großen Gruppen empfiehlt sich für den Downlink-Versand `confirmed: false` statt `confirmed: true`. Das schont den Gateway-Duty-Cycle deutlich (keine wiederholten ACK-Sendeversuche bei kurzen Funkstörungen), und die tatsächliche Übernahme am Gerät wird ohnehin zuverlässig über den Sollwert im nächsten Uplink im Dashboard verifiziert.
- **Übernahme-Nachweis:** Durch unsere Vorher/Aktuell-Speicherung in `global.thermostats` und `global.pendingCommands` sieht der Hausmeister jederzeit transparent, ob ein Befehl noch in der Warteschlange liegt (`⏳ Gesendet`) oder bereits vom Thermostat bestätigt wurde.
- **Frostschutz (einheitlich für alle 3 Modelle):** Der geräteinterne Not-Frostschutz (< 4 °C) bleibt immer aktiv. Der Schalter *„Frostschutz (6,0 °C)“* im Dashboard senkt die Soll-Temperatur gezielt auf `6,0 °C` ab und merkt sich den vorherigen Sollwert, sodass beim Ausschalten wieder auf die ursprüngliche Raumtemperatur zurückgeschaltet wird.
- **Kindersicherung je Modell:** Bei **MClimate Vicki** (`0x07`) und **dnt LW-eTRV-C** (`0x39`) werden Drehring bzw. Tasten gesperrt. Beim geschlossenen **dnt LW-eTRV** (ohne Display/Tasten) wird die Kindersicherung automatisch ausgeblendet bzw. abgelehnt, da keine Bedienelemente vorhanden sind.
- **Link-Verbindung nach Flow-Updates prüfen (Fehlerquelle):** Kommt ein Befehl im Tab **Thermostat-Übersicht** bei `Steuerbefehl an Downlink-Tab` an, taucht aber im Tab **Downlink Steuerung** überhaupt nicht auf, ist meist nach einem erneuten Import (*Tab löschen* oder *„Kopie importieren“*) die Verknüpfung zwischen `link out` und `link in` getrennt — Node-RED verwirft die Nachricht dann lautlos. Lösung: Doppelklick auf **`An Downlink Steuerung (Tab 3)`** → Haken bei **`Steuerbefehle aus Dashboard`** wieder setzen → **Deploy**.

---

## TTI MQTT Downlink-Format

Alle Befehle werden über den eigenständigen Node-RED-Tab **`Downlink Steuerung`** ([`node-red/downlink/downlink-flow.json`](../node-red/downlink/downlink-flow.json)) an das folgende Topic gesendet:

```text
v3/<TTI_APP_ID>@<TTI_TENANT_ID>/devices/<deviceId>/down/<push|replace>
```

Beispiel-Payload:

```json
{
  "downlinks": [
    {
      "f_port": 1,
      "frm_payload": "UQDXBwE=",
      "priority": "NORMAL",
      "confirmed": true
    }
  ]
}
```

---

## Verzweigung 1: MClimate Vicki (`fPort = 1`)

Gültiger Temperaturbereich: `5.0 °C` bis `30.0 °C` (0,1-°C-Auflösung).

| Funktion | Kommando | Bytes (Hex) | Beispiel |
|---|---|---|---|
| Solltemperatur (Ganzzahl, alle FW ≥ 3.5) | `0x0E <T>` | `0E <T_hex>` | `22.0 °C` → `0E 16` (`DhY=`) |
| Solltemperatur (0,1-°C-Auflösung, FW ≥ 4.3) | `0x51 <TH> <TL>` (`Math.round(T * 10)` uint16 BE) | `51 <HI> <LO>` | `21.5 °C` (`215`) → `51 00 D7` (`UQDX`) |
| Kindersicherung aktivieren | `0x07 0x01` | `07 01` | `0701` (`BwE=`) |
| Kindersicherung deaktivieren | `0x07 0x00` | `07 00` | `0700` (`BwA=`) |
| Kombiniert (`21.5 °C` + Kindersicherung EIN) | `0x51` + `0x07` | `51 00 D7 07 01` | `5100D70701` (`UQDXBwE=`) |

Implementierung: [`src/downlink/encodeVickiDownlink.js`](../src/downlink/encodeVickiDownlink.js)

---

## Verzweigung 2: dnt LW-eTRV & dnt LW-eTRV-C (`fPort = 10`)

Gültiger Temperaturbereich: `5.0 °C` bis `30.0 °C` (0,5-°C-Raster; Kodierung als `Math.round(T * 2)`).

| Funktion | Kommando | Bytes (Hex) | Beispiel |
|---|---|---|---|
| Manueller Temperaturmodus + Solltemperatur | `0x0D` (`SET_MANU_TEMPERATURE_MODE`) + `0x22 <T*2>` (`SET_SET_POINT_TEMPERATURE`) | `0D 22 <steps>` | `21.0 °C` → `0D 22 2A` (`DSIq`)<br>`21.5 °C` → `0D 22 2B` (`DSIr`) |
| Kindersicherung aktivieren (nur **dnt LW-eTRV-C**) | `0x39 <mask>` + `0x3A` (`GET_HARDWARE_LOCK` zur Bestätigung) | `39 03 3A` | Bit 0 = Werkseinstellungen gesperrt (`0x01`), Bit 1 = +/- Tasten gesperrt (`0x02`) → `0x03` |
| Kindersicherung deaktivieren (nur **dnt LW-eTRV-C**) | `0x39 <mask>` + `0x3A` | `39 01 3A` | Bit 0 bleibt geschützt (`0x01`), Bit 1 aus → `0x01` |
| Kindersicherung bei **dnt LW-eTRV** (ohne Tasten/Display) | – | – | Wird sauber mit `CHILD_LOCK_NOT_SUPPORTED` abgelehnt, da keine Nutzer-Bedienelemente vorhanden sind |

Implementierung: [`src/downlink/encodeDntDownlink.js`](../src/downlink/encodeDntDownlink.js)

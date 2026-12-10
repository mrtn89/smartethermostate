# LoRaWAN Payload-Decoder (The Things Industries)

Dieses Verzeichnis enthält die aktuellsten offiziellen Uplink-Payload-Decoder für die im Projekt eingesetzten Heizkörperthermostate, bereinigt und getestet für **The Things Industries (TTI) / The Things Stack** (Stand: **2026-12-10**).

## Übersicht & Quellen

| Gerät | Datei | Parser-Version | Unterstützte Firmware | Offizielle Primärquellen | Downlink-Encoder (Ziel 2) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **MClimate Vicki LoRaWAN** | [vicki-uplink-decoder.js](mclimate/vicki/vicki-uplink-decoder.js) | Universal Decoder (Docs Stand Dez. 2026) | `>= 3.5` bis `5.0` (inkl. `4.6`; Keep-Alive `0x01` für `< 3.5` unterstützt) | • [MClimate Docs – Vicki Uplink Decoder](https://docs.mclimate.eu/mclimate-lorawan-devices/devices/mclimate-vicki-lorawan/decoding-and-bacnet-object-mapping/vicki-uplink-decoder) ([Markdown](https://docs.mclimate.eu/mclimate-lorawan-devices/devices/mclimate-vicki-lorawan/decoding-and-bacnet-object-mapping/vicki-uplink-decoder.md))<br>• Kommando-Referenz (`0x56`, `0xA4`, `0xA6`): [MClimate/mclimate-payload-helper (`commandsReadingHelper.ts`)](https://github.com/MClimate/mclimate-payload-helper/blob/main/src/decoders/commandsReadingHelper.ts) | [MClimate Docs – Vicki Downlink Encoder](https://docs.mclimate.eu/mclimate-lorawan-devices/devices/mclimate-vicki-lorawan/decoding-and-bacnet-object-mapping/downlink-encoder) |
| **dnt LW-eTRV** *(ohne Display/Tasten)* | [dnt-lw-etrv-uplink-decoder.js](dnt/lw-etrv/dnt-lw-etrv-uplink-decoder.js) | `1.3.1` | `1.3.4` *(für `1.1.5` gilt `v1.1.0`)* | • [TTN Device Repository (`dnt-lw-etrv-1-3-1.js`)](https://github.com/TheThingsNetwork/lorawan-devices/blob/master/vendor/dnt/dnt-lw-etrv-1-3-1.js) ([Geräte-YAML](https://github.com/TheThingsNetwork/lorawan-devices/blob/master/vendor/dnt/dnt-lw-etrv.yaml))<br>• [dnt.de Produktseite](https://dnt.de/produkte/dnt-lorawan-heizkoerperthermostat-dnt-lw-etrv/) ([Direktdownload v1.3.1](https://dnt.de/wp-content/uploads/2026/08/dnt_lw_etrv_uplink_payload_parser_v1.3.1-1.txt)) | Befehle im [Gerätehandbuch (dnt.de)](https://dnt.de/produkte/dnt-lorawan-heizkoerperthermostat-dnt-lw-etrv/) |
| **dnt LW-eTRV-C** *(bedienbar, E-Paper-Display)* | [dnt-lw-etrv-c-uplink-decoder.js](dnt/lw-etrv-c/dnt-lw-etrv-c-uplink-decoder.js) | `1.6.0` | `1.5.1` *(für `1.4.4` gilt `v1.5.2`, für `1.3.0` gilt `v1.4.1`)* | • [TTN Device Repository (`dnt-lw-etrv-c-1-6-0.js`)](https://github.com/TheThingsNetwork/lorawan-devices/blob/master/vendor/dnt/dnt-lw-etrv-c-1-6-0.js) ([Geräte-YAML](https://github.com/TheThingsNetwork/lorawan-devices/blob/master/vendor/dnt/dnt-lw-etrv-c.yaml))<br>• [dnt.de Produktseite](https://dnt.de/produkte/dnt-lorawan-heizkoerperthermostat-bedienbar-dnt-lw-etrv-c/) ([Direktdownload](https://dnt.de/wp-content/uploads/2026/04/dnt_lw_etrv_c_uplink_payload_parser_v1.5.3.js.txt) – Dateiname `v1.5.3` enthält intern `v1.6.0`) | Befehle im [Gerätehandbuch (dnt.de)](https://dnt.de/produkte/dnt-lorawan-heizkoerperthermostat-bedienbar-dnt-lw-etrv-c/) |

---

## Einrichtung in The Things Industries (TTI)

Da in der Anwendung unterschiedliche Gerätetypen bzw. Firmware-Versionen betrieben werden, empfiehlt sich die Konfiguration **pro Endgerät** (unter **End devices → \<Gerät\> → Payload formatters → Uplink**) oder über ein separates TTI-Profil:

1. **Custom Javascript Formatter** auswählen (empfohlen für **MClimate Vicki** und **dnt LW-eTRV-C FW 1.5.1**, siehe bekannte Upstream-Probleme unten):
   - Formatter type: `Custom Javascript formatter`
   - Inhalt der jeweiligen `*-uplink-decoder.js` vollständig in das Formatter-Feld kopieren und speichern.
2. **Device Repository** (funktioniert direkt für **dnt LW-eTRV** mit **Firmware `1.3.4`**):
   - Wenn das Gerät über das TTN/TTI Device Repository mit Firmware `1.3.4` angelegt wird, zieht TTI automatisch die hier abgelegte Datei `dnt-lw-etrv-1-3-1.js` an.
   - Falls das Gerät manuell angelegt wurde, ebenfalls `Custom Javascript formatter` mit [dnt-lw-etrv-uplink-decoder.js](dnt/lw-etrv/dnt-lw-etrv-uplink-decoder.js) verwenden.

---

## Dokumentierte Anpassungen & bekannte Upstream-Probleme

### 1. MClimate Vicki (`vicki-uplink-decoder.js`)
* **Veralteter Decoder im TTN Device Repository:** Das TTN-Repository ([`vendor/mclimate/vicki.js`](https://github.com/TheThingsNetwork/lorawan-devices/blob/master/vendor/mclimate/vicki.js)) ist auf Stand Oktober 2024 (FW `4.3`) und kennt neuere Kommandos ab FW `4.4`/`4.6`/`5.0` nicht. In realen Uplinks (siehe [`vicki_payload_1.json`](../../Projektbeschreibung/Beispiele/vicki_payload_1.json), HW `2.8` / FW `4.6`) führt dies zu falsch dekodierten Werten (z. B. `temperatureRangeSettings: { min: 96, max: 0 }` durch unparsed `0x5E`).
* **Bereinigung für TTI:** Die nicht benötigten Wrapper `Decoder(bytes, port)` (DataCake) und `Decode(port, bytes)` (Milesight) wurden entfernt; `decodeUplink(input)` liefert nun das vollständige TTI-Objekt `{ data, warnings, errors }` und fängt leere Payloads ab.
* **Fix für `command_len` und Kommando `0xA4` (`region`) / `0x56` / `0xA6`:**
  * Im Upstream-JS-Skript aus `docs.mclimate.eu` wird `command_len` in `commands.map(...)` bei unbekannten Kommandos (`default:`) nicht auf `0` zurückgesetzt und Kommando `0xA4` (`region`) fehlt, obwohl es in `MClimate/mclimate-payload-helper` implementiert ist und im realen Join-Payload ([`vicki_payload_1.json`](../../Projektbeschreibung/Beispiele/vicki_payload_1.json)) vorkommt.
  * Ohne Fix verschluckte `0xA4` das direkt nachfolgende Kommando `0x36` (`proportionalGain`). Durch das Zurücksetzen von `command_len = 0` pro Iteration sowie die Ergänzung von `case '56'`, `case 'a4'` und `case 'a6'` (gemäß `commandsReadingHelper.ts`) wird der Join-Payload vollständig und korrekt dekodiert.

### 2. dnt LW-eTRV (`dnt-lw-etrv-uplink-decoder.js`)
* **Keine Logik-Änderung:** Entspricht exakt `dnt-lw-etrv-1-3-1.js` aus dem TTN Device Repository (PR #1015 von `dnt-Innovation-GmbH`). Es wurden lediglich ein Quellen-Header ergänzt und Zeilenenden auf LF normalisiert.
* Die `decodeUplink`-Logik ist identisch zur Datei `dnt_lw_etrv_uplink_payload_parser_v1.3.1-1.txt` auf `dnt.de` (dort ist lediglich zusätzlich ein lokaler Testblock am Dateiende angehängt).

### 3. dnt LW-eTRV-C (`dnt-lw-etrv-c-uplink-decoder.js`)
* **Testblock im Upstream entfernt:** Sowohl in [`dnt-lw-etrv-c-1-6-0.js`](https://github.com/TheThingsNetwork/lorawan-devices/blob/master/vendor/dnt/dnt-lw-etrv-c-1-6-0.js) (TTN PR #1098) als auch im Download auf `dnt.de` wurde am Dateiende der lokale Testblock (`const input = ...; console.log(JSON.stringify(output));`) belassen, der in TTI nicht zulässig ist. Dieser wurde entfernt und durch den standardmäßigen TTI-`decodeDownlink(input)`-Stub ersetzt.
* **Fehlerhafte Verknüpfung im TTN Device Repository:** In [`dnt-lw-etrv-c-codec-1-6-0.yaml`](https://github.com/TheThingsNetwork/lorawan-devices/blob/master/vendor/dnt/dnt-lw-etrv-c-codec-1-6-0.yaml) verweist `uplinkDecoder` versehentlich noch auf `dnt-lw-etrv-c-1-5-2.js`, obwohl ab v1.6.0 bei `ACTIVE_MODE` der Modus `3: "External Control"` eingeschoben wurde (alle Modi `>= 3` verschieben sich um +1). Bei Geräten mit **Firmware `1.5.1`** daher diese Datei als *Custom Javascript Formatter* hinterlegen statt des Repository-Codecs.

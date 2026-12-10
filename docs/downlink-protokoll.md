# LoRaWAN Downlink-Protokoll (TTI MQTT v3)

Dieses Dokument beschreibt den exakten Byte-Aufbau der Downlink-Steuerbefehle für **MClimate Vicki**, **dnt LW-eTRV** und **dnt LW-eTRV-C** sowie deren Versand über **The Things Industries (TTI)**.

## TTI MQTT Downlink-Format

Alle Befehle werden über den Node-RED-Tab **`2. Steuerung & Downlinks`** an das folgende Topic gesendet:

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

### Besonderheit LoRaWAN Class A

Sowohl MClimate Vicki als auch die dnt-Thermostate sind **LoRaWAN Class-A-Geräte**. Das bedeutet:
- Sie halten aus Energiespargründen keinen dauerhaften Funkempfang aktiv.
- Ein Downlink wird von TTI in der Warteschlange gepuffert und **erst unmittelbar nach dem nächsten Uplink** (typischerweise alle 10–15 Minuten) an das Thermostat übertragen.
- In der Hausmeister-Oberfläche erscheint deshalb nach dem Absenden automatisch der Hinweis *„Änderung in Warteschlange – wird bei nächster Meldung übernommen“*, bis der nächste Uplink eingeht.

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

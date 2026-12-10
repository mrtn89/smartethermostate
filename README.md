# smartethermostate

Projekt zur Integration, Standardisierung (Smart Data Models / NGSI-LD für Stellio) und Steuerung von LoRaWAN-Heizkörperthermostaten (**MClimate Vicki** und **dnt LW-eTRV**) über **The Things Industries (TTI)** und **Node-RED**.

## Ordnerstruktur

- [`Projektbeschreibung/`](Projektbeschreibung/) – Anforderungen, Beispiel-Payloads ([`vicki_payload_1.json`](Projektbeschreibung/Beispiele/vicki_payload_1.json), [`vicki_payload_2.json`](Projektbeschreibung/Beispiele/vicki_payload_2.json), [`vicki_payload_3.json`](Projektbeschreibung/Beispiele/vicki_payload_3.json)) und Stellio-Kontexthoster-Vorlage
- [`lorawan/payload-decoders/`](lorawan/payload-decoders/) – Aktuelle, TTI-bereinigte Uplink-Payload-Decoder inkl. Quellenangaben und Einrichtungshinweisen
  - [`mclimate/vicki/`](lorawan/payload-decoders/mclimate/vicki/vicki-uplink-decoder.js) – MClimate Vicki LoRaWAN
  - [`dnt/lw-etrv/`](lorawan/payload-decoders/dnt/lw-etrv/dnt-lw-etrv-uplink-decoder.js) – dnt LW-eTRV (ohne Bedienelemente)
  - [`dnt/lw-etrv-c/`](lorawan/payload-decoders/dnt/lw-etrv-c/dnt-lw-etrv-c-uplink-decoder.js) – dnt LW-eTRV-C (bedienbar mit Display)
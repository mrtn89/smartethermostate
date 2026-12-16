# Kurzanleitung für Hausmeister – Smarte Thermostate

Die Übersicht **Smarte Thermostate – Temperatur-Übersicht** öffnen Sie im Browser unter `<ihre-node-red-adresse>/thermostate`.  
Beim Aufruf fragt der Browser nach **Benutzername und Passwort** (Zugangsdaten erhalten Sie von Ihrer IT / Administration).

---

## 1. Übersicht lesen & Thermostate finden

Alle Thermostate, die sich über LoRaWAN melden, erscheinen **automatisch** in der Tabelle – die Ansicht aktualisiert sich alle 15 Sekunden von selbst (oder jederzeit über **Aktualisieren** oben rechts).

![Thermostat-Übersicht mit Vorher/Aktuell-Vergleich, Suche und Filter](images/dashboard-uebersicht.png)

### Aufbau der Tabelle (von links nach rechts)
- **Auswahlkästchen (links):** Zum gleichzeitigen Auswählen mehrerer Thermostate (z. B. aller Heizkörper eines Klassenraums oder eines ganzen Gebäudes).
- **Raum / Thermostat:**
  - Oben fett der **Raumname** (falls noch nicht gepflegt: *Kein Raum zugeordnet*).
  - Darunter die **Geräte-ID** (z. B. `gs-dahl-thermostat-5`), das **Modell** (`MClimate Vicki` oder `dnt LW-eTRV`) sowie ggf. kleine Hinweise wie `❄ Frostschutz` oder `🔒 Gesperrt`.
  - Darunter die **Seriennummer** (`SN: ...`) zur eindeutigen Identifikation vor Ort.
- **Vorherige Werte (sandfarben, links):** Gemessene Temperatur (*Ist*), eingestellte Zieltemperatur (*Soll*) und Zeitpunkt der **vorletzten** Funkmeldung.
- **Aktuelle Werte (hellblau, rechts):** Gemessene Temperatur (*Ist*), eingestellte Zieltemperatur (*Soll*) und Zeitpunkt der **letzten** Funkmeldung.
- **Vergleich / Übernahme:** Zeigt auf einen Blick, ob eine neue Soll-Temperatur übernommen wurde (`Soll: 20,0 °C → 21,0 °C`) oder ob ein gesendeter Befehl noch auf die nächste Funkmeldung wartet (`⏳ Gesendet: 21,0 °C`).
- **Steuerung (rechts):** Über **`⚙ Steuern`** öffnen Sie das Bedienfeld für genau dieses Thermostat.

### Suchen & Filtern
- **Suchfeld:** Findet Thermostate sofort nach **Raumname**, **Geräte-ID**, **Seriennummer** oder **Modell** (z. B. `Klasse 5`, `Lehrerzimmer` oder `7XUN`).
- **Schnellfilter:** `Alle`, `Ohne Raum` (ideal für neu montierte Sensoren), `Nur Soll geändert`, `Frostschutz`, `MClimate Vicki` und `dnt LW-eTRV / -C`.

---

## 2. Temperatur, Frostschutz & Kindersicherung einstellen

Klicken Sie in der gewünschten Zeile rechts auf **`⚙ Steuern`**. Es öffnet sich rechts das Bedienfeld:

![Seitliches Bedienfeld zur Steuerung von Soll-Temperatur, Frostschutz und Kindersicherung](images/dashboard-steuerung.jpg)

### Schritt-für-Schritt
1. **Soll-Temperatur wählen:**
   - Mit **`−`** / **`+`** in 0,5-°C-Schritten (`5,0` bis `30,0 °C`) einstellen **oder**
   - eine der Schnelltasten nutzen: **`16 °C Absenkung`**, **`20 °C Normal`** oder **`21 °C Warm`**.
2. **Frostschutz (`6,0 °C`) ein- oder ausschalten:**
   - **EIN:** Senkt die Soll-Temperatur gezielt auf `6,0 °C` ab (z. B. für Ferien oder ungenutzte Räume) und merkt sich automatisch die vorherige Soll-Temperatur.
   - **AUS:** Stellt wieder die zuvor gemerkte Raumtemperatur ein.
   - *(Hinweis: Der geräteinterne Not-Frostschutz gegen Einfrieren der Leitungen bleibt unabhängig davon immer aktiv.)*
3. **Kindersicherung ein- oder ausschalten:**
   - **EIN:** Sperrt den Drehregler bzw. die Tasten direkt am Heizkörper, sodass niemand vor Ort die Temperatur verstellen kann.
   - **Hinweis bei geschlossenen Modellen (`dnt LW-eTRV`):** Diese Thermostate haben keine Bedientasten am Gerät – der Schalter ist dort automatisch deaktiviert.
4. **Auf `Änderung senden` klicken:** Erst mit diesem Klick wird der Befehl tatsächlich versendet.

### Mehrere Thermostate gleichzeitig steuern (Sammelsteuerung)
1. Setzen Sie links die Häkchen bei allen gewünschten Thermostaten (z. B. alle 3 Heizkörper in *R. 5 Klasse* oder über das Kästchen ganz oben alle Geräte).
2. Über der Tabelle erscheint automatisch die blaue Leiste **`⚙ Gemeinsam steuern`**.
3. Nach dem Klick öffnet sich dasselbe Bedienfeld – alle eingestellten Werte werden mit einem Klick an alle ausgewählten Thermostate gesendet.

---

## 3. Wann wird meine Änderung am Heizkörper wirksam?

Da die Thermostate batteriebetrieben über **LoRaWAN (Class A)** funken, empfangen sie neue Befehle nicht im Sekundentakt, sondern immer direkt nach ihrer regulären Funkmeldung (alle ca. 10–15 Minuten):

1. Direkt nach dem Klick auf **Änderung senden** erscheint in der Tabelle das blaue Badge **`⏳ Gesendet: ...`**.
2. Bei der **nächsten Funkmeldung** (0–15 Min.) empfängt das Thermostat den Befehl und stellt das Ventil bzw. die Kindersicherung um.
3. Bei der **darauffolgenden Funkmeldung** (weitere 10–15 Min. später) meldet das Thermostat den neuen Sollwert zurück – erst dann wechselt das Badge in der Übersicht auf **`Soll: alt → neu`**.

> **Faustregel:** Bei einzelnen oder mehreren Thermostaten dauert es typischerweise **15–25 Minuten**, bis alle Geräte die Änderung sichtbar im Dashboard bestätigt haben. Das ist technisch normal und kein Fehler.

---

## 4. Raumname oder Seriennummer bearbeiten (z. B. bei neuem Sensor)

Wenn ein neues Thermostat montiert wurde oder in einen anderen Raum umzieht:

1. Klicken Sie in der Spalte **Raum / Thermostat** neben dem Raumnamen auf **`✎ Bearbeiten`** (bzw. **`＋ Bearbeiten`**).
2. Tragen Sie den **Raumnamen** und/oder die **Seriennummer** ein und klicken Sie auf **Speichern**.
3. Die Änderung ist sofort in der Übersicht sichtbar, wird dauerhaft gespeichert und ab dem nächsten Uplink automatisch mit in die Plattform (Stellio) übertragen.
4. Über den Button **`Zuordnungen (JSON)`** oben rechts können Sie jederzeit eine Sicherungskopie aller Raum- und Seriennummern-Zuordnungen herunterladen.

# Kurzanleitung für Hausmeister – Smarte Thermostate

Die Oberfläche **Smarte Thermostate – Heizungssteuerung** erreichen Sie über den Browser unter `/thermostate` (in Node-RED z. B. `http://<server-ip>:1880/thermostate`).

---

## 1. Räume prüfen und Temperatur direkt ändern

Im Reiter **Räume & Thermostate** sehen Sie für jeden Raum eine eigene Karte mit:
- **Ist-Temp.**: Die aktuell im Raum gemessene Temperatur.
- **Soll-Temp.**: Die aktuell am Heizkörper eingestellte Zieltemperatur.
- **Ventil (%)**: Wie weit das Heizungsventil gerade geöffnet ist.
- **Batterie & Status**: Warnsymbole erscheinen automatisch bei schwacher Batterie, offenem Fenster oder einer Störung am Ventil.

### Temperatur anpassen:
1. Drücken Sie auf **−** oder **+** (in 0,5-°C-Schritten) oder wählen Sie eine Schnelltaste (*Absenken 16 °C*, *Normal 20 °C*, *Komfort 22 °C*).
2. Klicken Sie auf **Temperatur übernehmen**.
3. **Wichtig:** Da die Thermostate batteriebetrieben funken, wird die neue Temperatur bei der nächsten Funkmeldung (meist innerhalb von 10–15 Minuten) übernommen. Bis dahin sehen Sie den blauen Hinweis *„Änderung in Warteschlange“*.

---

## 2. Kindersicherung ein- oder ausschalten

- Auf jeder Raumkarte unten links befindet sich das Kästchen **Kindersicherung aktiv / aus**.
- **Aktiv (Haken gesetzt):** Die Tasten bzw. der Drehregler direkt am Heizkörper sind gesperrt – niemand vor Ort kann die Temperatur verstellen.
- **Hinweis bei geschlossenen Modellen (`dnt LW-eTRV`):** Diese Thermostate haben gar keine Tasten oder Displays für Nutzer. Dort erscheint automatisch der Hinweis *„Modell ohne Bedientasten – keine Tastensperre nötig“*.

---

## 3. Abendveranstaltung oder Zeitplan einrichten (z. B. nach 17 Uhr)

Im Reiter **Veranstaltungen & Zeitpläne** können Sie festlegen, dass ein Raum automatisch aufgeheizt und nach Ende wieder abgesenkt wird:

1. Geben Sie unter **Anlass / Bezeichnung** einen Namen ein (z. B. *„Elternabend Aula“*).
2. Wählen Sie **Einmalige Veranstaltung** (mit Datum) oder **Wöchentlicher Zeitplan** (Wochentage Mo–So anklicken).
3. Tragen Sie die Uhrzeiten ein:
   - **Heizen ab:** z. B. `17:00` (am besten 30–60 Minuten vor Beginn, damit der Raum rechtzeitig warm ist).
   - **Absenken um:** z. B. `21:30`.
4. Tragen Sie die gewünschte **Temperatur während Veranstaltung** (z. B. `21,5 °C`) und die **Absenktemperatur danach** (z. B. `16,0 °C`) ein.
5. Optional: Wählen Sie aus, ob während oder nach der Veranstaltung automatisch die Kindersicherung geschaltet werden soll.
6. Setzen Sie die Häkchen bei den gewünschten Räumen und klicken Sie auf **Zeitplan speichern**.

**Veranstaltung endet früher als geplant?**
Klicken Sie beim laufenden Termin auf **Jetzt beenden & absenken** – die Heizung wird sofort heruntergeregelt.

---

## 4. Fehlerhafte Daten & Störungen einsehen

Im Reiter **Fehlerhafte Daten** werden unvollständige oder unplausible Funkmeldungen und Übertragungsfehler gesammelt:
- Jeder Eintrag zeigt die Uhrzeit, das betroffene Gerät und eine verständliche Beschreibung.
- Über **Roh-Payload anzeigen** kann die Technik die ursprüngliche Meldung einsehen.
- Nachdem Sie einen Hinweis geprüft oder behoben haben, klicken Sie auf **Als geprüft markieren**.

# Sicherheit & Zugriffsschutz (Thermostat-Dashboard)

Die Node-RED-Option `adminAuth` schützt ausschließlich den **Node-RED-Editor**, nicht jedoch selbst erstellte HTTP-Endpunkte (`http in`). Dieses Dokument beschreibt den **aktuell umgesetzten Zugriffsschutz** sowie den **wünschenswerten Zielzustand** für den Produktivbetrieb.

---

## 1. Aktueller Stand (Umgesetzt): Absicherung pro Endpunkt direkt im Flow

Für den aktuellen Projektstand (kleiner Nutzerkreis, schnelle eigenständige Verwaltung) wird der Zugriff direkt im Node-RED-Flow [`node-red/dashboard/dashboard-flow.json`](../node-red/dashboard/dashboard-flow.json) per **HTTP Basic Auth über HTTPS** abgesichert.

### Technische Umsetzung
- **Einziger geschützter Endpunkt-Pfad:** Das Dashboard nutzt ausschließlich `/thermostate` (`GET` für HTML & `?format=json`, `POST` zum Speichern geänderter Raumzuordnungen `sensorPlacement`). Beide Methoden laufen über denselben `Basic Auth prüfen`-Node; es existieren keine ungeschützten Neben-Endpunkte.
- **Vorgeschaltete Prüfung (`Basic Auth prüfen`):** Direkt hinter `GET /thermostate` prüft ein Function-Node den `Authorization`-Header:
  - Gültige Zugangsdaten → Weiterleitung an die HTML-/JSON-Auslieferung.
  - Fehlende oder ungültige Zugangsdaten → `HTTP 401 Unauthorized` mit `WWW-Authenticate: Basic realm="Smarte Thermostate"` (Browser öffnet Login-Dialog).
- **Fail-Closed:** Sind keine Zugangsdaten konfiguriert, blockiert der Endpunkt alle Anfragen mit `HTTP 503` statt offen zu bleiben.
- **Brute-Force-Schutz:** Nach 5 fehlgeschlagenen Login-Versuchen pro Client-IP wird diese für 60 Sekunden mit `HTTP 429 Too Many Requests` gesperrt. `X-Forwarded-For` wird standardmäßig ignoriert, um Header-Spoofing zu verhindern, und nur bei explizit gesetztem `DASHBOARD_TRUST_PROXY=true` (rechter/letzter Eintrag) ausgewertet.
- **Zeitkonstanter Vergleich:** Benutzername und Passwort werden über SHA-256-Digests mit `crypto.timingSafeEqual` verglichen (sofern `crypto` über `functionGlobalContext` in `settings.js` bereitsteht; sonst über einen zeitkonstanten Buffer-XOR-Fallback).

### Zugangsdaten einrichten (nicht im Klartext im Git-Repo!)
Die Zugangsdaten werden **nicht** im Quellcode gespeichert, sondern über zwei Node-RED-Umgebungsvariablen gesetzt:

- `DASHBOARD_AUTH_USER` – Benutzername für den Dashboard-Login
- `DASHBOARD_AUTH_PASS` – starkes Passwort für den Dashboard-Login
- `DASHBOARD_TRUST_PROXY` *(optional, Standard `false`)* – nur auf `true` setzen, wenn Node-RED hinter einem vertrauenswürdigen Reverse Proxy läuft

**Einrichtung direkt in Node-RED (ohne Server-Neustart):**
1. Im Node-RED-Editor doppelt auf den Tab **Thermostat-Übersicht** klicken.
2. Zum Reiter **Umgebungsvariablen (Env)** wechseln.
3. `DASHBOARD_AUTH_USER` und `DASHBOARD_AUTH_PASS` hinzufügen, speichern und auf **Deploy** klicken.

*(Alternativ können beide Variablen auch global in der Node-RED-Container-Umgebung / `.env` gesetzt werden.)*

### Verbindliche Regeln bei Erweiterungen
- **Jeder neue `http in`-Node** (insbesondere künftige `POST`-Endpunkte zur Steuerung von Soll-Temperaturen, Kindersicherung oder Zeitplänen) **muss** zwingend hinter denselben `Basic Auth prüfen`-Node geschaltet werden.
- Zugriff ausschließlich über **HTTPS** (durch die Plattform gewährleistet).
- Zugangsdaten niemals direkt in `dashboard-flow.json` oder `build-dashboard-flow.js` committen.

---

## 2. Wünschenswerter Zielzustand: Absicherung über Plattform-API-Gateway (APISIX)

Für den langfristigen Produktivbetrieb – insbesondere sobald **Steuerungsfunktionen (Downlinks)** hinzukommen – ist die zentrale Absicherung über das **API-Gateway der Plattform (APISIX)** der wünschenswerte Zielzustand.

### Architektur im Zielzustand
1. Der Dashboard-Endpunkt (und künftige Steuerungs-Endpunkte) wird in Node-RED auf den Pfad `/api/thermostate` (bzw. `/api/thermostate/*`) gelegt.
2. Da `/api/*` in der Plattform von außen standardmäßig nicht direkt erreichbar ist, richtet der Plattform-Support im **APISIX-Gateway** eine authentifizierte Route ein, die nach erfolgreicher Anmeldung an Node-RED weiterleitet.
3. **Bevorzugte Authentifizierung:** Anbindung an das bestehende **Plattform-SSO (OIDC / z. B. Keycloak)** mit eigener Benutzergruppe bzw. Rolle (z. B. `thermostate-user`), sodass berechtigte Personen (z. B. Hausmeister) das Dashboard nutzen können, ohne Zugriff auf den Node-RED-Editor zu erhalten. Alternativ zentrale Zugangsdatenverwaltung im Gateway.

### Vorteile des Zielzustands
- **Zentrale Schutzschicht vor Node-RED:** Unauthentifizierte Anfragen erreichen Node-RED gar nicht erst.
- **Automatischer Schutz aller Unterpfade:** Neue Endpunkte unter `/api/thermostate/*` können nicht versehentlich ungeschützt bleiben.
- **Keine Zugangsdaten im Flow:** Benutzerverwaltung, Sperrungen und Passwortrichtlinien liegen zentral im Gateway bzw. Identity Provider.
- **Plattformweites Rate-Limiting & Audit-Logging** direkt im Gateway.

### Umstellung (geringer Aufwand)
Da [`node-red/dashboard/app.js`](../node-red/dashboard/app.js) Daten bereits relativ über `${window.location.pathname}?format=json` mit `credentials: 'same-origin'` abruft, sind bei einer späteren Umstellung auf APISIX nur drei kleine Schritte nötig:
1. Pfad im `http in`-Node von `/thermostate` auf `/api/thermostate` ändern.
2. Den Flow-internen `Basic Auth prüfen`-Node entfernen (oder als zweite Schutzschicht optional beibehalten).
3. Authentifizierte APISIX-Route beim Plattform-Support aktivieren lassen.

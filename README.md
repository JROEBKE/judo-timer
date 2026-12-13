# Judo Timer Training App

Eine lokal ausführbare HTML-/CSS-/JavaScript-App für Judo-Trainingseinheiten. Sie bietet fünf Timer-Modi, Bildschirmbedienung und optional die Anbindung von bis zu zwei ESP32-Bluetooth-Buzzern.

Die App benötigt kein Backend und speichert keine Daten auf einem Server.

## Dateien
- `index.html` – Oberfläche und Einstellungsansicht
- `style.css` – responsives, reduziertes Design
- `app.js` – Timer-Modi, Zeitmessung und Session-Ergebnisse
- `bluetooth.js` – Web-Bluetooth-Verbindungen
- `sounds.js` – Start-, Stopp-, Tick- und Ergebnis-Signale
- `manifest.json` – PWA-Metadaten und App-Icons
- `sw.js` – Service-Worker-Registrierung für den PWA-/Browser-Kontext

## Starten

Web Bluetooth funktioniert nur in unterstützten Browsern und in einem sicheren Kontext (HTTPS oder localhost). Öffne die App daher nicht einfach als `file://`, wenn der Browser Web Bluetooth dort blockiert. Du kannst sie lokal über einen kleinen Webserver oder über eine HTTPS-Seite bereitstellen.

Beispiel für einen lokalen Webserver:

```bash
python3 -m http.server 8080
```

Danach `http://localhost:8080` im Browser öffnen.

Unterstützte Browser sind unter anderem Chrome und Edge auf Desktop oder Android. Safari/iOS und andere Browser unterstützen Web Bluetooth je nach Version und Plattform möglicherweise nicht. Auch ohne Bluetooth funktioniert die App über die dargestellten Bildschirm-Schaltflächen.

## Buzzer-Kompatibilität

Die App verwendet dieselben UUIDs wie das bisherige Judo-Buzzer-Projekt:

- Service: `8b7e1000-1234-4567-890a-bcdef0123456`
- Characteristic: `8b7e1001-1234-4567-890a-bcdef0123456`

Die Characteristic muss Notifications mit einem erkennbaren Tastendruck-Ereignis senden. `bluetooth.js` erkennt u. a. `1`, `true`, `press`, `pressed`, `click` sowie einfache JSON-Ereignisse mit `pressed: true`. Wenn deine aktuelle ESP32-Firmware ein anderes Datenformat sendet, muss die Funktion `parseButtonEvent()` entsprechend angepasst werden.

Siehe hierzu https://github.com/JROEBKE/buzzer

Jeder Buzzer wird unabhängig über `Buzzer 1` beziehungsweise `Buzzer 2` verbunden. Die Verbindung wird bei einem unerwarteten Verbindungsabbruch automatisch neu hergestellt, solange sie nicht manuell getrennt wurde. Falls die Hardware einen Batteriestand bereitstellt, liest die App diesen über den Standard-Battery-Service (`0x180F` / `0x2A19`) aus.

## Bedienlogik

- **1 · Stopwatch:** Der erste Start über Buzzer oder GO beginnt die Zeit, ein weiterer Stoppt sie. Das Ergebnis bleibt stehen; der nächste Start beginnt einen neuen Versuch.
- **2 · Race:** Buzzer 1 und Buzzer 2 konkurrieren um das erste Ereignis. Ereignisse innerhalb von 50 ms werden als `DRAW` gewertet.
- **3 · Countdown:** Mit einer einstellbaren Dauer laufen entweder eine einzelne Runde oder mehrere Runden im Loop-Modus. Nach jeder Runde außer der letzten folgt eine einstellbare Pause.
- **4 · Reps Counter:** Während einer einstellbaren Trainingsdauer zählen die Bildschirm-Schaltfläche oder die verbundenen Buzzer-Ereignisse Wiederholungen.
- **5 · Reps Counter Race:** Beide Buzzer zählen unabhängig in derselben Trainingsdauer. Das Ergebnis wird mit den Reps-Werten beider Seiten verglichen.

Während eines laufenden Countdown-Loops kehrt ein Buzzer-Druck in die Konfiguration zurück. Der Reset- bzw. Restart-Button ist in der Trainingsansicht verfügbar. Die Bildschirmaktionen bieten außerdem eine Alternative zu Bluetooth-Buzzern.

## Einstellungen

- Countdown-Dauer: 1 bis 5999 Sekunden
- Trainingsdauer für Reps-Modi: 1 bis 5999 Sekunden
- Loop-Runden: 1 bis 99
- Pausenlänge: 0 bis 5999 Sekunden

## Session-Ergebnisse

Der Bildschirm zeigt für den aktuellen Modus das letzte und beste Ergebnis. Diese Werte werden in den Modus getrennt verwaltet:

- Zeitmodi speichern die schnellste bzw. kürzeste Zeit als Bestwert.
- Reps-Modi speichern den höchsten Wert.
- Reps Counter Race speichert pro Buzzer den jeweils höchsten Wert.

Die Ergebnisse werden nur im laufenden Browser-Speicher des JavaScript-Zustands gehalten und gehen beim Neuladen oder Schließen der Seite verloren. `Reset Session Results` setzt alle Ergebnisse zurück.

## Zeitmessung

Gemessen wird intern mit `performance.now()` und damit unabhängig von der Bildwiederholrate. Die Stoppuhr zeigt Hundertstelsekunden an. Die Anzeige von Countdown und Break zeigt Minuten und Sekunden.

## Hinweis zum Race-Gleichstand

Die 50-ms-Regel bewertet die Empfangszeitpunkte der Bluetooth-Ereignisse im Browser. Bluetooth-Latenzen können dazu führen, dass sie nicht exakt dem physischen Tastendruck-Zeitpunkt entsprechen.

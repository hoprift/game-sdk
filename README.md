# Hoprift Game SDK

Das private SDK enthält die gemeinsame React-Oberfläche für Freunde und Partys, die Browser-Anbindung der Spiele und den serverseitigen Proxy für Spielstände. Der SDK-Code liegt hier. Die drei Projekte bauen ihre versionierten Kopien ohne Zugang zum privaten Repository.

Ein Push ins SDK aktualisiert die Website und Spiele nicht automatisch. Für Änderungen am Social-Menü genügt der Host-Export mit anschließendem Push auf `main` in `hoprift/platform`. Nach dem Deployment laden beide Spiele das Menü beim nächsten Seitenaufruf von der Plattform. Änderungen an `game.js`, `server.js` oder `storage.js` müssen separat in die betroffenen Spiele exportiert und dort veröffentlicht werden.

## Lokale Integration

Mit Node.js 24 oder neuer im SDK-Ordner ausführen.

```sh
npm test
node export.mjs ../hoprift host
node export.mjs ../racing game
node export.mjs ../shooter game
```

Der Export aktualisiert vendor/hoprift-sdk im Zielprojekt und beim Host zusätzlich public/hoprift-social.js. Bei einer neuen Version die Versionsnummer in package.json erhöhen und die Exporte mit den Projekten versionieren. Die Browser-Tests liegen beim Host in social.test.mjs und party-games.test.mjs.

## Studio-Vorschau

Für den Player im SDK-Ordner `node export.mjs ../Studio game` ausführen. Der Export enthält die Typen. Pro geöffneter Vorschau einmal synchron eine Instanz erzeugen.

```ts
import {createPreviewGame} from './vendor/hoprift-sdk/game.js'

const preview = createPreviewGame({projectId: project.id})
function startRound() {
    const round = Number(preview.storage.getItem('round')) + 1
    preview.storage.setItem('round', String(round))
    return preview.progress()
}
await startRound()
const snapshot = await startRound() // snapshot.state.round === '2'
preview.dispose() // beim Schließen oder vor dem Projektwechsel
```

`PreviewGame.game` enthält die Projekt-ID. Jede Instanz besitzt ein festes Testprofil (`player`) und eigenen flüchtigen Speicher, auch bei gleicher ID. `progress()` liefert eine unabhängige Kopie mit leeren Inventar- und Erfolgslisten und neutraler Statistik. Jede Wertänderung erhöht die lokale Revision. Nach `dispose()` werfen Speicherzugriffe einen Fehler und `progress()` liefert ein abgelehntes Promise. Mehrfaches Verwerfen ist erlaubt. Für das nächste Projekt eine neue Instanz erstellen.

Die Vorschau bietet keine Session-Tickets, Lobby, Social-Einbettung, Cloud-Synchronisierung oder Ergebnismeldung. Sie greift auf keinen Browser-Speicher zu. Diese Isolation betrifft das SDK selbst und ist keine Sandbox für fremden Spielcode. Für veröffentlichte Projekte sind Registrierung, Spielidentität und vertrauenswürdige Ergebnisübermittlung mit der Plattform-API noch zu klären.

## Ein Spiel einbinden

Vor dem Einlesen der Spieleinstellungen initGame aufrufen. Außerhalb der konfigurierten Spielhosts gibt die Funktion null zurück, damit unabhängige und Offline-Builds spielbar bleiben.

```js
import {initGame} from './vendor/hoprift-sdk/game.js'

const sdk = await initGame('apex')
sdk?.on('leave', disconnectRoom)
sdk?.on('resize', chooseCapacity)
sdk?.on('join', async match => {
    if (match.host) match.ready(await createRoom(match.name, match.size))
    else {
        const seat = match.resumeToken
            ? await resumeRoom(match.room, match.resumeToken)
            : await joinRoom(match.name, match.room)
        match.joined(seat.token)
    }
    onRoomExit(() => match.end())
})
```

Auch `Hoprift.init('racing')` und `Hoprift.init('shooter')` funktionieren. Die Spiel-IDs heißen `apex` und `riptide`. Die Hostnamen stehen in `hosts.js`. Die Konfiguration per Objekt und `mount(adapter)` bleiben verfügbar. Bei `on` startet das Menü, sobald Join und Leave registriert sind. Pro Ereignis gilt der zuletzt registrierte Handler. Die TypeScript-Typen liegen in `game.d.ts`.

Kern und der Spielclient übernehmen die Wiederverbindung mit dem reservierten Platz. Erst bei endgültigem Fehlschlag ruft der Adapter `match.failed()` auf. Ein abgelehntes Join-Promise hat denselben Effekt. Die Party sieht den Fehler bis zum erfolgreichen Beitritt oder nächsten Start. Bei bekanntem Raum versucht das Menü den Beitritt einmal erneut, danach manuell über „Rejoin room“. Ein freiwilliger Ausstieg über `match.end()` löst keinen automatischen Versuch aus.

Nach einem Reload tritt auch der Leiter einem veröffentlichten Raum bei. Für den reservierten Platz melden alle Clients inklusive Host mit `match.joined(token)` den jeweils aktuellen Wiederverbindungsschlüssel des Spielservers. Erst beim Verlassen der Seite legt das SDK ihn im Tab-Speicher ab. Der nächste Beitritt liest ihn einmalig für denselben Start innerhalb von 20 Sekunden. Der Server prüft den Schlüssel. Hoprift-Zugangsdaten gehören nie in diesen Aufruf.

Für Version 1.1 zuerst die Hoprift-API mit Migration `0006_party_join.sql` aktualisieren, anschließend Host und beide Spiele. Der Leiter kann im Spiel direkt wechseln. Die API prüft die Kapazität und startet das neue Spiel in derselben Transaktion. Lokal prüft `node party-games.test.mjs --switch` im Host-Projekt den Ablauf bei laufender Plattform.

Die Funktionen im Adapter implementiert das Spiel. Der Host meldet den bestätigten Raumcode genau einmal. Racing übergibt zusätzlich den privaten Schlüssel, getrennt durch einen Doppelpunkt. Der Gruppenleiter steuert gemeinsame Starts und die Rückkehr zur Lobby. Der aktuelle Spielserver behält die Kontrolle über seinen Match-Host und die Bereitschaft. Ein Leaderwechsel betrifft die Plattformgruppe.

## Daten und Berechtigungen

- Das Menü läuft auf der Hoprift-Domain in social.html. embed.tsx prüft das Elternfenster und die Spielherkunft. Das Spiel erhält über sdk.player Anzeigename und Avatar nach dem Laden des Menüs. Zugangstoken bleiben bei Hoprift.
- sdk.storage.getItem und setItem speichern Zeichenketten mit Spielpräfix. Für Apex gilt apex-, für Riptide riptide. mit Punkt. Bei Versionskonflikten werden ausstehende Änderungen auf die neueste Serverversion angewendet. sdk.progress() lädt Spielstand, Statistik, Inventar und Erfolge. sdk.returnToLobby() wartet auf ausstehende Speicherungen.
- Die authentifizierte Middleware ruft progress aus server.js für /hoprift/progress auf. Lokal übergibt die Plattform den Startspielstand und die Tab-Kennung. Nach dem ersten erfolgreichen Abruf speichert das SDK offene Änderungen pro Spiel und Konto im lokalen Browserspeicher. Bei Rückkehr des Netzes und nach erneutem Laden werden sie mit dem Server abgeglichen. Bis das Konto bekannt ist oder bei gesperrtem Browserspeicher bleiben Änderungen nur im offenen Tab. Navigation wartet auf die Synchronisierung.
- Spielserver melden Ergebnisse und Erfolge direkt an die interne Hoprift-API. Das Browser-SDK hat keinen Schreibzugriff auf Ranglisten oder Siege.
- Der Hoprift-Host benötigt React, React DOM, die aktuelle Social-API, die Domainfreigaben für die Einbettung und die Spielkonfiguration. Neue Spiele benötigen eine registrierte ID, zulässige Herkunft, Raumvalidierung und Kapazitätsgrenze in der Plattform.
- F4 oder Social öffnet das Menü. Ein Ausschluss gilt bis zur Auflösung der Party. Eine zusätzliche Blockierung trennt die Freundschaft und verhindert weitere gemeinsame Partys bis zur Freigabe.

# Hoprift Game SDK

Das private SDK enthält die gemeinsame React-Oberfläche für Freunde und Party-Chat, die Browser-Anbindung der Spiele und den serverseitigen Proxy für Spielstände. Der SDK-Code liegt hier. Die drei Projekte bauen ihre versionierten Kopien ohne Zugang zum privaten Repository.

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

## Ein Spiel einbinden

Vor dem Einlesen der Spieleinstellungen initGame aufrufen. Außerhalb der konfigurierten Spielhosts gibt die Funktion null zurück, damit unabhängige und Offline-Builds spielbar bleiben.

```js
import {initGame} from './vendor/hoprift-sdk/game.js'

const sdk = await initGame({
    game: 'apex',
    origin: 'https://racing.ahsmus.com',
    localOrigin: 'http://127.0.0.1:5192'
})
sdk?.mount({
    enter(match) {
        if (match.host) createRoom(match.name, match.size, code => match.ready(code))
        else joinRoom(match.name, match.room)
        onRoomExit(() => match.end())
    },
    leave() { disconnectRoom() },
    resize(size) { chooseCapacity(size) }
})
```

Die Funktionen im Adapter implementiert das Spiel. Der Host meldet den bestätigten Raumcode genau einmal. Racing übergibt zusätzlich den privaten Schlüssel, getrennt durch einen Doppelpunkt. Der Gruppenleiter steuert gemeinsame Starts und die Rückkehr zur Lobby. Der aktuelle Spielserver behält die Kontrolle über seinen Match-Host und die Bereitschaft. Ein Leaderwechsel betrifft die Plattformgruppe.

## Daten und Berechtigungen

- Das Menü läuft auf der Hoprift-Domain in social.html. embed.tsx prüft das Elternfenster und die Spielherkunft. Das Spiel erhält über sdk.player Anzeigename und Avatar nach dem Laden des Menüs. Zugangstoken und Chat bleiben bei Hoprift.
- sdk.storage.getItem und setItem speichern Zeichenketten mit Spielpräfix. Für Apex gilt apex-, für Riptide riptide. mit Punkt. Bei Versionskonflikten werden ausstehende Änderungen auf die neueste Serverversion angewendet. sdk.progress() lädt Spielstand, Statistik, Inventar und Erfolge. sdk.returnToLobby() wartet auf ausstehende Speicherungen.
- Die authentifizierte Middleware ruft progress aus server.js für /hoprift/progress auf. game.js nutzt in der lokalen Entwicklungsumgebung den vorhandenen Hoprift-Speicher. Bei nicht erreichbarem Cloud-Speicher zum Spielstart warnt die Oberfläche und verwendet lokale Einstellungen bis zum Neuladen.
- Spielserver melden Ergebnisse und Erfolge direkt an die interne Hoprift-API. Das Browser-SDK hat keinen Schreibzugriff auf Ranglisten oder Siege.
- Der Hoprift-Host benötigt React, React DOM, die Social-API einschließlich Migration 0005_party_controls.sql, die Domainfreigaben für die Einbettung und die Spielkonfiguration. Neue Spiele benötigen eine registrierte ID, zulässige Herkunft, Raumvalidierung und Kapazitätsgrenze in der Plattform.
- F4 oder Social öffnet das Menü. Ein Ausschluss gilt bis zur Auflösung der Party. Eine zusätzliche Blockierung trennt die Freundschaft und verhindert weitere gemeinsame Partys bis zur Freigabe.

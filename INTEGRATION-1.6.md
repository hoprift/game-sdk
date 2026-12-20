# Hoprift SDK 1.6.0 und Kern 0.39.1

## Einstellungen ohne festes Layout

Die SDK-Regeln steuern Datentypen, Grenzen, Standardwerte und Speicherung. Das Spiel rendert die Oberfläche. Die Standardbereiche sind graphics, controls und audio. Weitere Bereiche können aus den Regeln entstehen oder explizit angeordnet werden. Ein Alias ordnet z. B. display dem Bereich graphics zu. Metadaten unter extra sind für selbst gerenderte Steuerelemente gedacht. Ein persistentes Feld braucht zusätzlich eine Regel.

```js
const session = gameSession('apex')
const game = await session()
const preferences = game.settings.create({
    graphics: {graphics: true, showFps: true},
    controls: {sensitivity: {default: 1, min: 0.1, max: 3}},
    audio: {music: true},
    camera: {shake: {default: true}}
}, {key: 'apex-example'})
const menu = settingsMenu({preferences})
menu.select('camera', tabButtons, panels)
for (const field of menu.fields) {
    const input = renderGameControl(field)
    input.name = field.key
    menu.bind(input, updateGame)
}
```

Das Spiel aktualisiert seine Ansicht nach einem Reset. captureBinding verarbeitet Abbruch, Wiederholungen und den Eingabecode. Die Regeln des Spiels entscheiden über zulässige Belegungen. Bestehende Speicher-IDs und Wertebereiche bleiben erhalten.

## Verbindung und Speicher

partyConnection verwaltet jeweils einen Socket, Zeitlimits, Heartbeats und Wiederverbindungsversuche. Der Adapter ruft accepted erst nach der Bestätigung durch den Server auf und entscheidet, ob reconnect erlaubt ist. Apex verwendet Tickets und höchstens sieben Versuche. Riptide reserviert 18 Sekunden, Castaway 16,5 Sekunden. close beendet alle Timer. Die Spiele behalten ihre Nachrichtenformate, Sitzplatz-Tokens und Simulationen.

game.cloud.status liefert local, saving, retrying oder synced. subscribe liefert direkt den aktuellen Zustand sowie eine Funktion zum Abmelden. flush bestätigt nur bei Cloud-Berechtigung einen erfolgreichen Schreibvorgang. loadGame meldet loading, ready oder error über onStatus. createGameMiddleware wird ausschließlich vom Server importiert.

## Aktualisierung und Prüfung

Aus dem Zielprojekt exportiert `node ../hoprift-sdk/export.mjs . game` die lokale Kopie. Für Studio gilt studio und für die Plattform host. Bei einer neuen Version wird der erwartete Stand im prebuild des Spiels mitgezogen. `node vendor/hoprift-sdk/verify.mjs 1.6.0` prüft Version und Dateihashes ohne Zugriff auf Nachbarprojekte. Das Manifest dient der Konsistenzprüfung und ist keine digitale Signatur.

Kern bleibt ein lokal gepinntes npm-Archiv. Browser und native Server verwenden die zum Paket gehörenden Module. Der optionale URL-Parameter `?kernStats` zeigt FPS, Auflösung und Renderer-Zähler. Bei automatischem Reset gelten die Draw Calls und Dreiecke für den letzten Renderpass.

## Quellcodebilanz

Vergleich der geänderten JS-, MJS-, TS- und Rust-Quellen mit dem jeweiligen HEAD einschließlich neuer Quelldateien. Ohne generierte Kopien, Paketdateien, Tests, Prüfskript check-sdk.mjs, Dokumentation und Archive. Die Studio-API ist in Kern enthalten. Die separaten Projekte Studio, Hoprift und Forma sind außerhalb dieser Bilanz.

| Projekt | Ausgangscommit | Hinzugefügt | Entfernt | Saldo |
|---|---|---:|---:|---:|
| Apex | b44f3bb | 110 | 279 | −169 |
| Riptide | 191282c | 92 | 215 | −123 |
| Castaway | c428e65 | 121 | 193 | −72 |
| Hoprift SDK | b68be85 | 341 | 11 | +330 |
| Kern | 889a9dd | 221 | 30 | +191 |
| Gesamt | | 885 | 728 | +157 |

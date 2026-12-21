# Party voice

The Social component owns the microphone and the WebRTC connections. Games that already mount the Hoprift Social adapter inherit party voice from the updated host. A game never receives raw mic tracks, TURN secrets or login credentials. Voice is scoped to the current party of up to the selected game's capacity (nine for Toy Panic). Random matchmaking and solo previews are outside this scope.

## Player controls

Open Social → Party → Join voice. Grant microphone access and choose Unmute mic to transmit. Mute next to a player changes only local playback. Leave voice releases the mic without leaving the party. Use Enable sound if the browser blocks audio playback. While the game hides Social, a live mic displays a quick mute button. The trusted first-party game adapter forwards voice hotkeys after opt-in. Do not mount that bridge in untrusted game origins.

## SDK 1.10 controls and proximity

F7 transmits while held if the mic was muted. Releasing it or losing focus restores mute. F8 toggles the mic and F9 toggles all incoming voices without changing individual mutes. These are reserved browser hotkeys for the focused game or lobby, including the closed panel. Text fields, modified keys, synthetic presses and auto-repeat are ignored. They cannot join a call or request device access.

Proximity is off by default. Castaway and local Toy Panic sessions support proximity. Apex Rush and Riptide use party voice only. To opt in a game, register its ID in PROXIMITY_VOICE_GAMES in platform/api/src/games.rs. The Social panel checks the server-provided proximityVoice flag, the embedded game ID, the launch and the published room. Custom hosts must call voice.configureProximity(true) only after confirming that policy and disable it on changes. Enabling the feature never joins a player automatically.

For an enabled game, add a callback to the existing game party adapter. Return the local player's live position in metres, or undefined outside a match.

```ts
session.party.mount({
    ...adapter,
    voicePosition: () => inMatch ? player.position : undefined
})
```

Selecting **Use proximity** switches channels and mutes the mic. Both players must select proximity in the same launched match. Voice reaches full volume within 5 metres and fades linearly to zero at 30 metres. The client sends positions only in proximity mode. The server returns a gain per listener. The client silences outgoing tracks at zero gain and controls playback volume separately. Invalid, stale or missing positions silence proximity. This design trusts game coordinates and is intended for party audio, not an anti-cheat or private conversation boundary.

A new document, including switching from lobby to game, requires a fresh opt-in. The client closes its tracks on page exit, loss of party membership, rejected signaling or timeout. Muting disables the track. Use Leave voice to release capture entirely.

## Integrators

Use the host export and serve the matching Social adapter, overlay and API together. The typed Hoprift host compiles src/entries/hoprift-social.ts. The standalone host uses hoprift-social.js. Both delegate microphone and playback permissions to the Social origin. Restrictive parent permissions policies must also allow that origin. Serve over HTTPS or loopback.

For a custom trusted host, import partyVoice from the host export's voice.ts. Supply its authenticated API function and the current party ID and profile code. Keep one controller per signed-in player and party.

```ts
const voice = partyVoice(api, party.id, profile.code, renderVoiceControls)
joinButton.onclick = () => void voice.join()
micButton.onclick = () => voice.toggleMic()
leaveButton.onclick = () => voice.leave()
window.addEventListener('pagehide', () => voice.leave(), { once: true })
```

Dispose the controller with leave() before changing parties, changing users or unmounting. Use togglePeer(code) for local muting and play() for blocked playback.

The API must support POST /api/party/voice. Direct connections may disclose IP addresses to other members. Configure TURN and VOICE_RELAY_ONLY=true for relay-only sessions. See platform/VOICE.md in the API repository for environment variables and deployment limits. Check NAT traversal and relay capacity before public rollout.

Run npm test in the SDK. With local authentication, API, lobby and game origins available on loopback ports 5192, 5193 and 5195, run npm run test:voice in Hoprift. Override the lobby port with VOICE_TEST_PORT. Use a disposable database. The test creates two accounts and uses synthetic audio in Edge.

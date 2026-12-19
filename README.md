![Hoprift Game SDK](docs/images/sdk.svg)

# Hoprift Game SDK

The SDK connects Apex Rush and Riptide to Hoprift parties and cloud saves. Studio uses a smaller, in-memory preview API so creators can test rounds without a platform account.

[Export the SDK](#export-the-sdk) · [Studio previews](#studio-previews) · [Multiplayer](#multiplayer) · [Cloud saves](#cloud-saves)

## Export the SDK

Use Node.js 24 or later. Run the tests from this repository, then export to the checkouts you want to update. Adjust the paths to match your local folders.

```sh
npm test
node export.mjs ../hoprift host
node export.mjs ../racing game
node export.mjs ../shooter game
node export.mjs ../Studio studio
```

[The exporter](export.mjs) overwrites the selected files in each target's `vendor/hoprift-sdk/` and writes a `VERSION` file. Consumers build from those copies without needing access to this private repository.

| Target | Contents | When to deploy |
| --- | --- | --- |
| `host` | React social panel, avatars, styles, shared types and origins, plus `public/hoprift-social.js` | Deploy the platform to update the shared menu. Games load it on their next page visit. |
| `game` | Browser and preview APIs, TypeScript declarations, storage, server proxy, shared types and origins | Rebuild each affected game after exporting. |
| `studio` | Creator and preview APIs, settings and types, plus the TypeScript entry point | Rebuild Studio and its isolated player. |

For a release, bump the version in [package.json](package.json) and [runtime.js](runtime.js) and commit the regenerated files with each consumer. Pushing SDK changes alone leaves deployed copies unchanged. The platform supplies React and React DOM 18 or later.

Build both games before starting the local stack. In the platform checkout run `npm run test:party-games -- --match` to play a live duel, switch the party back to racing and verify the server acknowledges both drivers. Run `npm run test:party-games -- --switch` separately to exercise failed joins, offline saves and reconnection.

## Game registration and permissions

The host can keep a registry per catalog. Entries are immutable and IDs must be unique within that registry. Registration is local metadata. The platform API still controls online launches, session validation and room limits.

```js
import {createRegistry,createCreatorGame} from './vendor/hoprift-sdk/game.ts'
const catalog=createRegistry()
const entry=catalog.register({
    id:'switchback',version:'12',maxPlayers:1,minSdk:'1.4.0',permissions:['storage']
})
const game=createCreatorGame(entry)
if(game.supports('saves')) {
    const score=game.saveSlot({key:'score',version:1,defaults:0})
    score.write(score.read()+1)
}
```

`minSdk` requires the same major and at least the specified minor and patch release. Read `sdkVersion` for the installed version. Creator games run locally with one player. The trusted player selects grants from `player`, `storage`, `progress` and `settings` (requires storage). Missing grants omit methods and properties. Keep the existing isolated player origin and never forward arbitrary project permissions or platform credentials.

## Lifecycle and saves

Apex Rush and Riptide call `await openGame(id)` once per page. It selects a platform or standalone session. Call `screen('menu')` after loading, then `screen('start')`, `screen('pause')`, `screen('restart')` or `screen('end')` as the game changes state. This also updates the social menu's visibility. Use `values.get(key)` and `values.set(key,value)` for existing string keys. They return null or false when storage is unavailable. A successful write means the value reached the local cache.

Use `party.mount({busy,enter,leave})` to connect an existing room client. The SDK calls leave before replacing a match or interrupting a busy client. Call `party.close(error)` from the game's cleanup path after retries are exhausted, or `party.close()` for a voluntary exit. The current `party.match` supplies the existing ready and joined callbacks. Keep the network protocol, seat tokens and room rules in the games.

Use `game.lifecycle.subscribe(({event,previous,phase})=>...)` and call the returned function to unsubscribe. Report changes from the existing game loop with `game.lifecycle.report(event)`. The initial phase is loading. Events are load, ready, start, pause, resume, restart and end. Starting after pause signals resume and starting after end signals restart. Notifications have no effect on simulation, party state or scores. Standalone builds can use `standaloneGame('apex')` or `standaloneGame('riptide')` when initialization returns null.

Each JSON save slot uses `key.vN` and treats the unsuffixed key as version zero. On first read the SDK finds the latest available version up to N, applies `migrate(value,fromVersion)` one step at a time and persists the validated result. Use the existing game prefix for cloud storage. `reset()` writes the defaults to the current version. Old keys stay readable by earlier builds. Invalid JSON, rejected validation and missing migrations throw. Settings retain their own migration hooks. Kern owns replay and simulation compatibility.

## Studio previews

Create one instance per open preview. Keep it across rounds and dispose of it when the preview closes or the project changes.

```ts
import { createPreviewGame } from './vendor/hoprift-sdk/game.js'

const preview = createPreviewGame({ projectId: 'switchback' })
function startRound() {
    const round = Number(preview.storage.getItem('round')) + 1
    preview.storage.setItem('round', String(round))
    return preview.progress()
}

await startRound()
const snapshot = await startRound()
console.log(snapshot.state.round) // '2'
preview.dispose()
```

Each instance has its own string store, even for the same project ID. The ID is available as `preview.game`. The player is always `Preview`. Each changed value increments the revision. Snapshots include a copy of the state, empty inventory and achievement lists, and zeroed play and win counts.

Disposal is safe to repeat. Subsequent storage access throws and `progress()` rejects. The preview uses no browser storage, session tickets, party UI, cloud sync or result reporting. It does not isolate arbitrary game code.

## Multiplayer

Call `initGame` before reading settings. It returns `null` outside the configured game origins, so standalone builds can use their own settings and room logic. Use `apex` or `riptide` as the game ID. [hosts.js](hosts.js) lists the production and local origins. The older `racing` and `shooter` aliases also work.

The game supplies the room functions in this example. Have each function return the current seat token and the host's confirmed room code when applicable.

```js
import { initGame } from './vendor/hoprift-sdk/game.js'

const sdk = await initGame('apex')
sdk?.on('leave', disconnectRoom)
sdk?.on('resize', chooseCapacity)
sdk?.on('join', async match => {
    if (match.host) {
        const seat = await createRoom(match.name, match.size)
        match.ready(seat.room)
        match.joined(seat.token)
    } else {
        const seat = match.resumeToken
            ? await resumeRoom(match.room, match.resumeToken)
            : await joinRoom(match.name, match.room)
        match.joined(seat.token)
    }
    onRoomExit(() => match.end())
})
```

Registering both `join` and `leave` mounts the social menu. The most recent handler for each event wins. See [game.d.ts](game.d.ts) for the object configuration, `Hoprift.init`, `mount(adapter)` and the optional `socialReady` callback.

- **Hosting.** Publish a confirmed room once with `match.ready(room)`. Apex includes the private room key after a colon. The party leader controls shared launches and returns to the lobby. The game server controls match hosting and readiness.
- **Reloading.** Even the leader joins an already published room. All clients should pass the latest game-server seat token to `match.joined(token)`. On page exit, the bridge saves it in tab storage for one use on the same launch within 20 seconds. The game server validates it. Never pass Hoprift credentials here.
- **Leaving and retrying.** Let the game client finish reconnecting before calling `match.failed()`. A rejected join has the same effect. For a known room the menu retries once, then offers **Rejoin room**. Call `match.end()` for a voluntary exit.

The platform hosts `social.html` and validates the parent window and game origin. Open the panel with **Social** or **F4** when available. Once the profile arrives, `sdk.player` exposes the display name and avatar. A new game needs a registered ID, allowed origin, room validation and capacity limit on the platform.

## Cloud saves

Use `sdk.storage.getItem` and `setItem` for string values. The cloud store accepts keys beginning with `apex-` or `riptide.` for the corresponding game. Other writes are ignored. Use `await sdk.progress()` to fetch state, stats, inventory and achievements.

### Game settings

Run `npm test` for the SDK suite. With both sibling games installed, run `node check-migration.mjs` from this repository for a local browser check. It uses Edge on Windows or Playwright Chromium elsewhere. Set `CHROME_PATH` to choose another executable.

Keep the button, dialog, labels and rendering in the game. Initialize settings after the session resolves. Each group can mix shared fields with game-specific fields. Field names must be unique across groups in a profile.

```js
import { initGame, standaloneSettings, hotkeys } from './vendor/hoprift-sdk/game.js'

const sdk = await initGame('apex')
const settings = sdk?.settings ?? standaloneSettings('apex')
const keys = hotkeys({gas:['KeyW','ArrowUp'], drift:['Space']}, {held:['gas']})
const prefs = settings.create({
    graphics: {graphics:true, cap:true, showFps:true, reflections:{default:true}},
    audio: {muted:true, music:true, engine:{default:80, min:0, max:100}},
    controls: {bindings:keys},
    camera: {fov:{default:60, min:40, max:110}}
}, {key:'apex-options', migrate:old=>({...old, bindings:keys.restore(old.bindings)})})

prefs.onChange((values, changed) => console.log(changed, values))
prefs.set('graphics','high')
if (keys.bind(prefs.values.bindings,'gas','KeyZ',0)) prefs.save()
prefs.reset('camera')
```

Use a distinct storage key for each profile. Keep the old key and map older fields in `migrate` to upgrade in place. Changes to `values` need an explicit `save()`. The return value reports acceptance by the local store. Cloud writes use the existing retry queue. For custom objects or arrays supply a `default` and a `validate(value)` function. Use `inputCode(event)` for keyboard, mouse and wheel capture. A successful bind returns `assigned` or `swapped`. Invalid swaps return false without editing the map.

Shared names are graphics, cap, targetFps, showFps, hud (percent), muted, master, effects, music, world (volume percentages) and language. Use `true` for the standard rule or specify e.g. `sound:{shared:'muted',default:true,encode:v=>!v,decode:v=>!v}`. Omit unused fields. Bindings and custom fields stay local to the game.

Deploy the platform API with migration `0009_game_settings.sql` before rolling out the games. The next launch reads account preferences. A legacy profile seeds missing shared values and keeps conflicting supported values as game overrides. Unsupported values fall back to a valid local value or the default. Call `prefs.override('graphics',true)` to keep a local preference or pass false to resume sharing. Standalone games, previews and older servers use only the game profile.

[storage.js](storage.js) reapplies pending edits over the latest server state on a revision conflict. Once the account is known, it journals pending changes by game and account in local storage and retries after reload or reconnection. Until then, or when storage is blocked, keep the tab open. `sdk.returnToLobby()` waits for a successful flush before navigating.

Call `progress(request, endpoint, key, session)` from [server.js](server.js) in the game's authenticated middleware at `/hoprift/progress`. Keep the platform key on the server. Locally, the platform can provide initial progress and a tab nonce through `hopriftBoot`. Game servers submit results and achievements directly to the internal API. The browser SDK cannot write leaderboard entries or wins.

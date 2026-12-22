![Hoprift Game SDK](docs/images/sdk.svg)

# Hoprift Game SDK

[Party voice integration](docs/VOICE.md)

[Integration guide for 1.6.0 (German)](INTEGRATION-1.6.md)

The SDK connects Apex Rush, Riptide, Castaway and local Toy Panic sessions to Hoprift parties and cloud saves. Studio uses a smaller, in-memory preview API so creators can test rounds without a platform account.

[Export the SDK](#export-the-sdk) · [Studio previews](#studio-previews) · [Multiplayer](#multiplayer) · [Cloud saves](#cloud-saves)

## Export the SDK

Use Node.js 24 or later. Run the tests from this repository, then export to the checkouts you want to update. Adjust the paths to match your local folders.

```sh
npm test
node export.mjs ../hoprift host
node export.mjs ../racing game
node export.mjs ../shooter game
node export.mjs ../castaway game
node export.mjs ../agent-threejs-os/demo/toy-panic game
node export.mjs ../Studio studio
```

[The exporter](export.mjs) overwrites the selected files in each target's `vendor/hoprift-sdk/` and writes a `VERSION` file. Consumers build from those copies without needing access to this private repository.

| Target | Contents | When to deploy |
| --- | --- | --- |
| `host` | React social panel, avatars, styles, shared types and origins, plus `public/hoprift-social.js` | Hosts containing `src/entries/hoprift-social.ts` receive `hosts.ts` and build that adapter themselves. Deploy the platform to update the shared menu. Games load it on their next page visit. |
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

## Player mode and vendor integration

Studio must ask for `playerMode` before the first prompt of a new project. Store `'singleplayer' | 'multiplayer'` on the project independently of `mode` and chat. Pass it to `createPreviewGame({projectId,playerMode})`. An omitted value defaults to singleplayer for existing projects. The preview exposes the choice as `preview.playerMode`. Its effective manifest always has `playerMode: 'singleplayer'` and `maxPlayers: 1`. No Creator room adapter exists. Keep the Creator grants and isolation above even for projects named after built-in games.

Registrations describe runtime configuration. Solo requires exactly one seat. Multiplayer requires an explicit safe integer above one. Legacy registrations with multiple seats must match a built-in ID and its existing limit. A catalog entry alone cannot enable rooms. Check `sdk.supports('multiplayer')` on a trusted session. Standalone and preview sessions return false. Unknown games no longer receive default account permissions. Trusted multiplayer requires the configured game origin and matching room limit (Apex 6, Riptide 4, local Castaway 6).

Update the host, games and Studio together using the exports above. The host now needs both runtime files. A TypeScript host must also port the checks from `hoprift-social.js` into its own adapter and forward both fields from the validated iframe handshake into `Social`'s `embedded` prop.

- `HopriftSocial.mount(game, adapter, {playerMode,maxPlayers})` forwards both fields on `init`. Only known legacy clients can omit them. Validate origin, source and the host catalog. Reject inconsistent metadata.
- Solo keeps the social panel, profile, friends and manual lobby exit (`manual: true`). Suppress party invitations, joins, automatic navigation, retries and room callbacks. Leave chat independent.
- Verify positive integer `size` on every `match` and `switch`, including resizes, against the destination's supported capacity. The server must independently check membership, runtime availability, invitations, joins and free seats at launch and admission. The SDK cannot enforce server policy or supply multiplayer for generated games.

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

Call `initGame` before reading settings. It returns `null` outside the configured game origins, so standalone builds can use their own settings and room logic. Use `apex`, `riptide` or `castaway` as the game ID. Castaway supports six seats. Its only trusted origin is `http://127.0.0.1:5195`, with the local lobby on port 5189. Elsewhere `openGame('castaway')` opens standalone with local storage and settings. The server and host must register a production origin before a public launch. [hosts.js](hosts.js) lists the production and local origins. The older `racing` and `shooter` aliases also work.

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

## Live party updates

The lobby and Studio receive party changes through `GET /api/party/events` instead of polling. Pass `events` to `Social` to turn this on.

- The stream starts with a `snapshot`. Every later `change` carries the next sequence number and only the keys that changed.
- After a gap or a lost connection, the client reconnects with growing random delays and starts from a new snapshot.
- One tab per browser holds the connection and passes updates to the others.
- While the stream is down or the server does not offer it, the panel polls as before.

Games keep their own connections and do not use this stream.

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

## Optional controls and HUD in 1.7.0

Game exports include the following helpers. The browser host and the restricted Studio worker do not load these DOM bindings.

```js
import {bindInput, bindHud, hotkeys, bindingsPanel} from './vendor/hoprift-sdk/game.js'

const map = {use: 'KeyE', jump: 'Space'}
const keys = hotkeys({...map})
const held = new Set()
const stop = bindInput(window, (code, down) => {
    const action = keys.action(map, code)
    if (action) down ? held.add(action) : held.delete(action)
})
const update = bindHud({
    score: {element: document.querySelector('#score')},
    health: {element: document.querySelector('progress'), read: state => state.game.health}
})
const menu = bindingsPanel({
    dialog: document.querySelector('dialog'), root: document.querySelector('#keys'),
    keys, bindings: () => map, save: () => held.clear()
})
menu.draw()
update({score: 10, game: {health: 75}})
// Call stop() and menu.dispose() on teardown.
```

Set the meter maximum in HTML. HUD booleans control visibility. Other values become plain text.
Use a real save callback to persist remaps and clear held actions on lost focus. The binding menu captures keyboard edits. Mouse and wheel gameplay events use the same physical codes as settings.
Use touchButtons on elements with data-key, standardGamepad for the focused window and keyboardLabels for layout-aware control hints. lookInput accepts Kern inputFocus as its third argument. drawCrosshair uses the game's rt-sight CSS rules.

For Kern replication, bindReplica(client, transport) subscribes to an already authenticated, reliable stream of decoded authoritative packets. Supply subscribe(listener) returning an unsubscribe function and requestSnapshot() to ask the host for a full state. The binding coalesces gap requests until a valid update arrives. Call resync() when reconnecting and dispose() when leaving. Use the Kern client's sample(tick) during rendering. The transport owns authentication, delivery, retries and routing. No additional room capacities are enabled.

The production origins inherited from 1.6.1 use hoprift.com. Deploy with the matching lobby host configuration.

## Interfaces in 1.8.0

To include the declarative interface module with an exported game, run `node export.mjs ../my-game game --ui`. Import `gameUI` from the generated `vendor/hoprift-sdk/ui.js` or from the package subpath `@mvriu5/hoprift-sdk/ui`. Use a positioned HTML container over the game canvas. The interface owns its shadow tree and only requests gamepad frames while the menu is visible.

```js
const ui = gameUI(root, {
  theme: { surface: '#17221e', accent: '#a2f28d' },
  hud: [{ key: 'health', label: 'Health', max: 100 }, { key: 'goal', label: 'Quest' }],
  menus: {
    pause: { title: 'Paused', items: [{ label: 'Resume', next: null }, { label: 'Bag', next: 'bag' }] },
    bag: { title: 'Inventory', items: state => state.items.map(item => ({
      label: item.name, action: 'use', value: item.id, disabled: item.count === 0
    })) }
  },
  onMenu: id => setPaused(id !== null),
  onAction: (action, item) => sendIntent({ action, item })
})
ui.update({ health: 80, goal: 'Find the pier', items: [{ name: 'Apple', id: 'apple', count: 2 }] })
ui.open('pause')
// On game teardown
ui.dispose()
```

Rows accept text labels, action IDs, scalar values, disabled states and menu transitions. Compose crafting, trading, end screens or dialogue by returning rows from game state. The host supplies localized text and validates each intent. Escape and gamepad B close the dialog. Arrow keys, the D-pad, Enter, A and touch operate the current menu. Call `update` before opening state-derived lists.

Existing games can keep their own markup. The main entry exports adapters for tabbed dialogs, range settings, bindings, combat feeds, scoreboards, keyboard hints, frame limits and HUD writes. The two preference controllers expect the corresponding HTML conventions in Castaway and Riptide. The scoreboard uses the arena team and free-for-all fields. See [interface types](interface.d.ts). For Studio with an older Creator SDK, `node export.mjs ../Studio studio-controls` copies only settings and controls into a separate directory. `directionInput` handles keyboard and simultaneous pointer input with a shared abort signal.

Run `npm test` and `node check-ui.mjs` with the sibling Forma Playwright installation and Edge. The browser test exercises keyboard menu navigation, inventory actions, updates, escaping markup and disposal.

## Effects, persistent state and rooms in 1.9.0

A game can pass Kern's material reaction function to `createEffects`. The presentation callbacks receive the final gain and stereo pan, pitch, world position and a particle descriptor. Forward cue names to the game's approved sound bank and visual descriptors to the renderer. The mixer does not initiate network loads.

```js
const effects = createEffects({
  materialReaction: Kern.materialReaction,
  play: sound => bank.play(sound),
  emit: effect => particles.spawn(effect),
  ambience: levels => weatherBus.fade(levels)
})
effects.listener({position: [0, 0, 0], yaw: 0})
effects.update({speed: 4, dt: 1/60, grounded: true, material: 'wood', weather: 'rain'})
effects.event({type: 'impact', material: 'metal', strength: .8, position: [2, 0, 1]})
```

Pass elapsed seconds and speed in metres per second. Airborne movement clears footstep distance. If the game supplies explicit step events, leave speed at zero. Call `reset()` between rounds. `ambientMixer` provides a Web Audio graph for coastal environments with audition buses and user levels, `mixPanel` binds channel gains and music controls, and `createDuelCues` handles low health and overtime.

Use a separate component store per independently saved state, game mode or player. Write authoritative multiplayer state only on the trusted host. The game supplies its storage prefix, validates the owner and chooses which fields can be restored. Keep authentication data out of saves.

```js
const store = componentStore({
  storage: game.storage, key: 'castaway.island.player', version: 2,
  validate: state => Number.isSafeInteger(state.tick),
  migrate: old => ({...old, tick: old.tick ?? 0}),
  onError: error => showSaveError(error.message)
})
const saved = store.read()
if (saved) restore(saved)
const stop = store.bind({save: () => player.save(), subscribe: listenForChanges})
// On shutdown
stop()
await store.flush()
```

Each slot holds one complete JSON envelope. Changes coalesce for 250 ms and byte-identical snapshots skip storage writes. This is incremental at the slot level. The existing cloud adapter retries changed keys when the server revision moves. When a different value is already visible in storage, writes throw unless the game supplies `resolve(local, current, previous)`. Storage is synchronous and has no cross-tab locking. Report write errors and retry a failed flush. For a full platform wrapper with lifecycle events, versioned mode slots and cloud confirmation use `modePlatform`. The racing adapter `lapHistory` validates compact laps and delegates recording and playback to Kern.

Both the game export and Studio controls include [room rules, host and peer APIs](rooms.d.ts). The caller must authenticate peers and supply the transport. Defining a room does not register it for public matchmaking.

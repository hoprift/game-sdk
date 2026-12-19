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
node export.mjs ../Studio game
```

[The exporter](export.mjs) overwrites the selected files in each target's `vendor/hoprift-sdk/` and writes a `VERSION` file. Consumers build from those copies without needing access to this private repository.

| Target | Contents | When to deploy |
| --- | --- | --- |
| `host` | React social panel, avatars, styles, shared types and origins, plus `public/hoprift-social.js` | Deploy the platform to update the shared menu. Games load it on their next page visit. |
| `game` | Browser and preview APIs, TypeScript declarations, storage, server proxy, shared types and origins | Rebuild each affected game or Studio after exporting. |

For a release, bump the version in [package.json](package.json) and commit the regenerated files with each consumer. Pushing SDK changes alone leaves deployed copies unchanged. The platform supplies React and React DOM 18 or later. Its `social.test.mjs` and `party-games.test.mjs` cover browser integration. Run `node party-games.test.mjs --switch` there with the local stack running to check game switching.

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

[storage.js](storage.js) reapplies pending edits over the latest server state on a revision conflict. Once the account is known, it journals pending changes by game and account in local storage and retries after reload or reconnection. Until then, or when storage is blocked, keep the tab open. `sdk.returnToLobby()` waits for a successful flush before navigating.

Call `progress(request, endpoint, key, session)` from [server.js](server.js) in the game's authenticated middleware at `/hoprift/progress`. Keep the platform key on the server. Locally, the platform can provide initial progress and a tab nonce through `hopriftBoot`. Game servers submit results and achievements directly to the internal API. The browser SDK cannot write leaderboard entries or wins.

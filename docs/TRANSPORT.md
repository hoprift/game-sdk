# Replication transports

## Kern components on a dedicated WebSocket

Use one room per visibility group. Authorize the socket against the existing game server's authenticated seats after the upgrade, and keep the membership map current. The client cannot write component data. The server owns simulation, validation, tick order, seat allocation, and replacement of revoked sockets.

```js
const publisher = game.publisher('arena', { attributes: ['health'] })
const channel = replicaRoom(publisher, socket => seats.get(socket)?.room === room)
channel.join(acceptedSocket)
channel.publish(tick)
```

All entity positions in the publisher are visible to every member. Select a smaller entity set upstream for hidden objects. A socket must be open and authorized at join and each send. A slow connection exceeding the buffer cap is disconnected. Call the returned leave function to detach an individual socket or channel.dispose() when shutting down the room.

```js
const view = replicaView(() => createReplicaClient('arena', { attributes: ['health'] }))
view.connect(acceptedSocket)
const frame = view.sample(view.tick - 0.5)
```

Call connect again after the game's normal ticket and seat resume flow. A fresh client drops interpolation history from the previous connection. Missing deltas trigger a snapshot request and retry. Dispose the view to release listeners and timers. The owner closes its own socket.

Run `node check-replication.mjs` for the optional loopback integration with the installed Castaway ws library and Studio Kern runtime. The fixture supplies verified seats locally and checks interpolation, one missing update, a replacement connection and revoked access.

## Ordered co-op snapshots on an existing room channel

Castaway shares the same authenticated channel for inputs and frames. Its snapshotCodec keeps the existing full and sparse packet types and validates the decoded game schema. Configure transient array keys such as events, sounds and messages so repeated impulses are preserved. Each seat owns one snapshotSender. Its capture callback runs only when the connection can queue an update.

The frame envelope adds a monotonically increasing seq. Old peers can ignore this extra field. The receiver accepts old servers without seq, discards stale updates and requests resync once on a gap. Handle that request by resetting the authenticated sender so the next scheduled frame is full. Reset the receiver on each new connection. Keep its latest baseline immutable and pass a clone to mutable presentation code.

# hover-net

A tiny authoritative lockstep **input** relay for Hover. It relays sticks; it
does not simulate drones, physics, collisions or scoring. The browser client
(`index.js`) is the only thing Hover imports.

## Run

```sh
cargo run --release              # ws://127.0.0.1:8787
HOVER_NET_ADDR=0.0.0.0:8787 cargo run --release   # reachable from other machines
```

The client always dials `location.hostname:8787`, so serving the game from a LAN
address needs `HOVER_NET_ADDR=0.0.0.0:8787`.

## Use

```js
import { connect } from './net/index.js';

const net = connect('arena', onFrame, onStatus);
net.configure(0, 6);                       // lesson index, target count
net.send(state.input);                     // {gas,yaw,pitch,roll}, each -1..1
net.close();
```

`net.id` is set from the server before the first frame. `onFrame` runs at 50 Hz:

```js
function onFrame({ tick, players, lesson, count }) {
  for (const p of players) if (p.id !== net.id) drive(p.id, p.u);
}
```

`players` is sorted by id, so every client iterates in the same order — that is
what makes the lockstep reproducible. `u` values are the quantized sticks in
-1..1. `onStatus(true|false)` only reports the socket.

## Protocol (text frames)

| dir | payload | meaning |
| --- | --- | --- |
| c→s | `{"t":"j","r":"arena"}` | join; first message, 5 s budget |
| c→s | `{"t":"i","u":[gas,yaw,pitch,roll]}` | latest input, client sends every 20 ms |
| c→s | `{"t":"c","lesson":L,"count":N}` | change shared settings (clamped 0..7 / 0..32) |
| s→c | `{"t":"w","id":"000001","room":"arena"}` | welcome, id assigned |
| s→c | `{"t":"f","tick":T,"players":[{"id":"..","u":[-100,0,50,0]}],"lesson":L,"count":N}` | authoritative frame |
| s→c | `{"t":"x","why":"full"|"bad"}` | rejected, socket then closes |

Inputs on the wire are hundredths (-100..100); the client divides by 100.

## Guarantees

- **50 Hz, server-authoritative.** Every client in a room receives the same
  ordered list of quantized inputs for the same `tick`.
- **Ticks reset to 0** when someone joins or when `configure` runs. Detect the
  regression (`tick <= lastTick`) and rebuild local state.
- **Loss handling:** a peer that stops sending inputs keeps its last stick for
  500 ms, then reads as neutral (`[0,0,0,0]`).
- **Bounded rooms:** 8 players; the 9th gets `{"t":"x","why":"full"}`. A room is
  freed when its last slot dies.
- **The tick never waits on a socket.** Frames go into a bounded per-connection
  channel (8 deep) and the connection's own thread writes them with a 150 ms
  socket write timeout. Slow clients drop frames and, after 20 consecutive
  drops, are kicked; other players keep their cadence.

## Limitations

- No auth, no TLS, no rate limiting, no per-message size accounting beyond a
  512-byte cap on inbound text. Anyone who can reach the port can join any room
  by name. Not a public service.
- `https:` pages cannot reach a plain `ws://` relay (mixed content). Serve the
  game over `http://` or put a TLS terminator in front and use
  `wss://` — which this binary does not speak.
- Rooms live in memory only. Restart = everyone back to tick 0, alone.
- Single process, single machine. No clustering, no persistence, no metrics.
- The relay knows nothing about Hover: it does not validate `lesson`/`count`
  against the game, does not reject out-of-range sticks (it clamps), and never
  runs the simulation, so a desync in the game's own integrator is not detected.
- No round-trip estimate, no timestamps, no input buffering or
  interpolation/dead-reckoning on either side. The client renders the
  authoritative stick it received at that tick; smoothing is up to the game.
- No reconnection. After `onStatus(false)` the game must call `connect` again
  and re-send its `configure`.
- Leaving does not reset the tick (only joining and configuring do).
- Threads, not async: ~1 thread per connection. Fine for 8-player rooms, not a
  thousands-of-sockets design.

## Status

Written against tungstenite 0.24's API (`WebSocket<Stream>`, `Message::Text(String)`,
`read()` resuming a partial frame after `WouldBlock`) — those signatures were
checked against the crate source. Nothing here was compiled or run: this
environment has no `cargo` shell access and installing dependencies was out of
scope. First `cargo run --release` is the real check.

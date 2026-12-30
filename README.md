# Project Hover

A small, browser-first drone flight school from World of Unreal. Practice eight sessions with four procedural quadcopter models in a generated aerodrome.

**Play:** https://worldofunreal.com/projects/hover  
**Source:** https://github.com/worldofunreal/hover  
**License:** GNU AGPL-3.0-or-later

## Run

Install Node.js 22 or later and Rust if you want the local relay.

    npm ci
    npm test
    npm run build

Open dist/index.html in a browser with WebGL 2. The build is a single self-contained HTML file. Scene geometry, aircraft, landscape, gates, and light-show particles are generated in code.

## Controls

| Input | Action |
| --- | --- |
| W / S | Increase / reduce lift |
| A / D | Yaw left / right |
| Arrow keys | Pitch and roll |
| Escape | Open the lesson menu |
| P | Replay the last run |
| C | Switch between chase and FPV camera |
| R | Restart the lesson |
| Gamepad | Mode 2 sticks |
| Touch | Dual virtual sticks |

The source contains an experimental eight-seat input relay for local sessions. Run it from this repository:

    cargo run --manifest-path net/Cargo.toml --release -- 127.0.0.1:8787

Open the built game in two or more browser tabs, then enter the same room name. The relay orders input frames and resets the room when a pilot joins. It has no authentication and is not a production service. The World of Unreal hosted demo is solo-only.

The Festival light count is a GPU visualisation. At one million lights, the game does not run one million independent physics simulations.

## License and attribution

Hover source is GNU AGPL version 3 or, at your option, any later version. The bundled three renderer is MIT-licensed and its complete notice is in THIRD_PARTY_THREE_LICENSE.txt.

The AGPL does not require a report to World of Unreal. If you choose to tell us about a deployment, fork, or adaptation, email contact@worldofunreal.com. The address is a voluntary contact channel. Hover contains no use-reporting telemetry.

Read LICENSE and the third-party notice for the full terms.

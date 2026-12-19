# Skyforge Courier — an island flight game

![make.fun bounty](https://make.fun/badge/best-flight-game-20261219-1200.svg)
![rank](https://make.fun/badge/best-flight-game-20261219-1200/Tienne0809/skyforge-courier-entry-dec19/rank.svg)
![reward](https://make.fun/badge/best-flight-game-20261219-1200/Tienne0809/skyforge-courier-entry-dec19/reward.svg)

Built for the [make.fun best flight game bounty](https://make.fun/bounty/best-flight-game-20261219-1200).

You are the courier pilot of the Skyforge Isles. Take off from the Ember Isle
strip, thread eight glowing sky-rings over harbour towns, snow peaks, a
lighthouse and a windmill, then bring the little red plane home and land her
gently. A software 3D renderer draws shaded island terrain, towns with lit
windows, clouds, birds and the sea from pure functions — no images, no
libraries, no network.

## Play

Open `game/index.html` in a desktop browser (no network, no build step), or:

```sh
node serve.ts   # http://localhost:8080
```

- `W`/`S` (or Shift/Ctrl) — throttle · arrow keys or mouse — pitch & bank
- `A`/`D` — bank · `Q`/`E` — rudder · `F` — flaps · `G` — gear · `B` — brake
- `C` — chase / cockpit camera · `P` — pause · `R` — restart · `M` — sound

The HUD always shows altitude, airspeed and heading, with a compass tape,
minimap route, target arrow and throttle bar. The cockpit view has lit
gauges (airspeed, altitude, attitude, heading, throttle) and annunciators.
The flight model trades height for speed, stalls if you get slow and greedy,
drifts with the wind, and grades your touchdown. Score rewards dead-centre
rings, combos, a fast route and a butter-smooth landing; your best score is
kept between sessions. Procedural WebAudio gives engine, wind and chimes.

## Source layout

- `game/src/world.js` — islands, terrain heights, towns, runway, ring route
- `game/src/flight.js` — flight model: energy, stall, wind, landing checks
- `game/src/render.js` — software 3D renderer, plane, cockpit, HUD, minimap
- `game/src/audio.js` — procedural engine / wind / chime sound
- `game/src/main.js` — game loop, input, mission scoring, screenshot poses
- `main.ts` — hands the game in and writes the dossier

MIT licensed. All names, art and sounds are original.

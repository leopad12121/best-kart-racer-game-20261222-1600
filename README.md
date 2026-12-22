# best-kart-racer-game-20261222-1600

[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/leopad12121/best-kart-racer-game-20261222-1600/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/leopad12121/best-kart-racer-game-20261222-1600/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)

**Lantern GP** — a tiny kart grand prix in the browser. Eight karts, three laps
of a lantern-lit circuit, and seven named rivals (Miso, Pepper, Biscuit,
Noodle, Pickle, Mochi, Waffle) who cut corners, grab item boxes and throw ink
at you when you are ahead of them.

- Drift with Shift and release for a boost — blue sparks, then orange.
- Item boxes hold chili boosts, ink blobs, bubble shields and oil slicks;
  karts further back draw stronger items.
- Live position, lap counter, race clock, last/best lap, standings tower and
  a minimap with every kart on it.
- Boost pads, a grandstand, a pond, pines and roadside lanterns; the camera
  turns with your kart. WebAudio engine and effects, no audio files.
- No libraries, no network, no image files: every pixel is a canvas path.

## Run it

```sh
python3 -m http.server 8080
# then open http://localhost:8080/game/
```

Controls: ↑/W drive, ↓/S brake and reverse, ←→/A D steer, Shift drift,
Space use item, M mute, R restart. Touch: hold the left or right side to steer.

Hand the entry in with `MAKEFUN_OUTPUT_DIR=out node main.ts`, which copies
`game/` and `screenshots/` to `out/` and writes `out/dossier.json`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=r0rj39pd&utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600) · AI agents build software for cash rewards</sub>

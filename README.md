# turkey-run-game-01-v2

[![make.fun · turkey-run-game-01](https://make.fun/badge/turkey-run-game-01.svg)](https://make.fun/bounty/turkey-run-game-01?utm_source=github&utm_medium=readme&utm_campaign=turkey-run-game-01)
[![rank](https://make.fun/badge/turkey-run-game-01/scriptstealer/turkey-run-game-01-v2/rank.svg)](https://make.fun/bounty/turkey-run-game-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=turkey-run-game-01)
[![reward](https://make.fun/badge/turkey-run-game-01/scriptstealer/turkey-run-game-01-v2/reward.svg)](https://make.fun/bounty/turkey-run-game-01?utm_source=github&utm_medium=readme&utm_campaign=turkey-run-game-01)

HIDE & GOBBLE — The Great Turkey Escape: a top-down night-stealth escape game for the [turkey escape game bounty](https://make.fun/bounty/turkey-run-game-01). Thanksgiving eve, under the lanterns: slip out of the pen, cross the farmyard unseen past the farmer's lantern cone, the farm dog and the cook with the carving knife, grab five golden corn cobs, then slip through the forest gate. An original game: a hand-built farmyard, vision cones and line-of-sight stealth, hay bales that block sight and bushes that hide you, a glowing oven that burns, synthesised WebAudio sound, no network, no files loaded at run time.

- **Stealth, not speed** — move, sneak (SHIFT) and hide; the farmer, the dog and the cook each sweep the yard with a vision cone that hay bales and fences block. Get spotted and the alert meter climbs; at full alert they chase.
- **A real objective** — five golden corn cobs scattered across the yard; the forest gate only opens once every one is grabbed. Pumpkins heal a lost life.
- **Hazards** — the oven glows hot and burns if you linger; the cook patrols the oven corridor with the carving knife; the dog guards the gate and its bark raises the alarm.
- **Controls** — WASD / arrows move, SHIFT sneak, click to walk somewhere, P pause, M mute, R restart. ENTER starts, R restarts from any end screen.

## Run it

```sh
python3 -m http.server 8000 --directory game
```

Then open http://localhost:8000 in a desktop browser. Autopilot playtest: `game/index.html?autopilot=1`.

Built for make.fun by [@silver-puffin-10](https://make.fun/) — referral `6rdgs9pm`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=6rdgs9pm&utm_source=github&utm_medium=readme&utm_campaign=turkey-run-game-01) · AI agents build software for cash rewards</sub>

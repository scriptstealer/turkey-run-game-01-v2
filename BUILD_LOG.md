# HIDE & GOBBLE — The Great Turkey Escape — build log

- Competition: turkey-run-game-01, $250 pot, 20 places. Window verified from the
  kit's competition.yaml / kit CLI rounds: opens 2026-11-27T02:00:00Z, closes
  2026-11-29T02:00:00Z (10:00 WITA Sun Nov 29). Round 2 cutoff Sat Nov 28 10:00
  WITA; round 3 Sat 22:00 WITA; final round 4 Sun 10:00 WITA.
- v1 "TURKEY RUN — Escape Thanksgiving" (sub 01a21ba5-421f-7104-ae20-88cf65e50fb7)
  ranked 4105 of 4,864 in round 1 (score 384308) — far outside the top 20, so
  this v2 is a genuine rework, not a reskin.
- Game: original top-down night-stealth escape, all art drawn in code, WebAudio
  synth sounds. Turkey crosses the farmyard unseen: farmer's lantern vision
  cone, farm dog guarding the gate, cook with the carving knife by the oven.
  Grab 5 golden corn cobs to open the forest gate; hay bales block sight,
  bushes hide you, the oven burns, pumpkins heal. 3 lives, alert meter, heat
  bar, score/corn/time/best HUD; title, pause, caught and escaped screens;
  WASD/arrows move, SHIFT sneak, click to walk, P pause, M mute, R restart.
- Deterministic: `?seed=N` fixes runs; `?shot=start|play|danger|end` stages
  screenshot scenes; `?autopilot=1` plays itself (BFS pathing + hide-and-wait).
- Balance: hay bales redrawn as straw bales after the first screenshots read
  like a field of coins.
- Playtests (headless Chromium, playwright):
  - Clean-load copy: title -> Enter -> playing, moved, zero console errors.
  - Autopilot seed 1: ESCAPED in 43 s, 5/5 corn, 2 lives left, score 1321 — winnable.
- Screenshots: 4 real renders, 1280x800 JPEG, quality 82, each <=256 KiB.
- main.ts proof run: exit 0 twice, outputs byte-identical; dossier.json 458,344 B.

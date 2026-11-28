// HIDE & GOBBLE — The Great Turkey Escape: make.fun entry program (Node 22, stdlib only).
// The deliverable is the game/ folder beside this file: static files a desktop
// browser opens offline (index.html plus its own ES module, no libraries, no
// network). This program hands it to the grader: it copies game/ and
// screenshots/ into the output directory and writes dossier.json via the
// vendored make.fun library.
//
// Run it outside the grader with MAKEFUN_OUTPUT_DIR standing in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const root = fileURLToPath(new URL('.', import.meta.url));
const dest = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(dest, { recursive: true });
cpSync(join(root, 'game'), join(dest, 'game'), { recursive: true });

const shotsDir = join(root, 'screenshots');
mkdirSync(join(dest, 'screenshots'), { recursive: true });
if (existsSync(shotsDir)) {
  cpSync(shotsDir, join(dest, 'screenshots'), { recursive: true });
}

// Caps the scorer enforces: keep the dossier text bounded, at most four
// screenshots each under 256 KiB, and the game folder under its file,
// byte and path limits. Anything over those is refused outright.
const dossier = buildDossier(dest, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
});
writeFileSync(join(dest, 'dossier.json'), dossier);

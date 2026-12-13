// EMBERFALL TACTICS entry point (Node 22, standard library only).
//
// The game itself is the static site in game/ — plain HTML + ES modules on
// a 1280x720 canvas, no libraries and no network requests, playable
// offline in a desktop browser. This program hands it in: it copies game/
// and screenshots/ beside this file into the output directory
// (/output in the grader, or MAKEFUN_OUTPUT_DIR locally) and writes
// dossier.json there with the vendored make.fun library, under the same
// caps the scorer applies.
//
// Play locally:  node serve.ts        → http://localhost:8080
// Build locally: MAKEFUN_OUTPUT_DIR=/tmp/tactics-out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// Scorer caps: dossier text budget, at most 4 screenshots of 256 KiB, and
// game/ file-count / total-bytes / path-length limits.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  const dossier = buildDossier(out, caps);
  writeFileSync(join(out, 'dossier.json'), dossier);
  console.log(`dossier.json written to ${join(out, 'dossier.json')} (${dossier.length} bytes)`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`main.ts: buildDossier refused this entry: ${err.message}`);
  console.error('Fix the named file, then run again — the grader keeps its own run output from you.');
  process.exitCode = 1;
}

// Token Radar, radar-2 entry for the Make.Fun token-radar-01 bounty.
//
// Pipeline, in order:
//   1. Load the sealed snapshot: 758 DefiLlama protocols as of 2026-11-14.
//   2. Score every pre-token protocol with the radar-2 model in lib/model.ts.
//      The implied value multiplies TVL by a category multiple (the median
//      market-cap/TVL of live tokens in that category, shrunk toward the
//      global median), then by a growth factor, a maturity factor and a
//      small multi-chain bonus. The watchlist is a floor, not a ceiling:
//      every rankable pre-token protocol below it is scored too.
//   3. Write the ranked board to board.json and the dashboard's data to data.js.
//   4. Copy the static dashboard and the three screenshots into the output.
//   5. Write dossier.json last, with the vendored make.fun summary builder,
//      so the judge can rebuild it from this output and compare the bytes.
//
// Standard library only, Node 22. Outside the grading sandbox, point
// MAKEFUN_OUTPUT_DIR at a scratch directory:
//   MAKEFUN_OUTPUT_DIR=out node main.ts --input path/to/snapshot.json

import { writeFileSync, readFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSnapshot, buildRadar, boardIssue, dataScript } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

// The folder this file lives in: dashboard/ and screenshots/ sit beside it.
const root = dirname(fileURLToPath(import.meta.url));

// Caps the grader enforces on the output (see the competition's gate).
const DOSSIER_TEXT_CAP = 65_536;
const SHOT_LIMITS = { max: 4, max_bytes: 524_288 };
const DASH_LIMITS = { max_files: 400, max_bytes: 4_194_304 };
// A screenshot name holds letters, digits and . _ -, 1 to 128 characters.
const SHOT_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** Read `--flag <value>` or `--flag=<value>` from the arguments, else the fallback. */
function readOption(flag: string, fallback: string): string {
  const argv = process.argv;
  const at = argv.indexOf(`--${flag}`);
  if (at >= 0 && at + 1 < argv.length) return argv[at + 1]!;
  const joined = argv.find((a) => a.startsWith(`--${flag}=`));
  if (joined === undefined) return fallback;
  return joined.slice(flag.length + 3);
}

/** Print a failure to stderr and stop with the given exit code. */
function fail(message: string, code: number): never {
  process.stderr.write(`token radar: ${message}\n`);
  process.exit(code);
}

/**
 * Copy one directory's regular files into `dest`, skipping dotfiles,
 * and return the names copied, in directory order.
 */
function copyDir(source: string, dest: string): string[] {
  if (!existsSync(source)) return [];
  mkdirSync(dest, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(source)) {
    if (name.startsWith('.')) continue;
    const path = join(source, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(dest, name));
    copied.push(name);
  }
  return copied;
}

function main(): void {
  const inputArg = readOption('input', '/input');
  const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
  if (!existsSync(inputFile)) {
    fail(`no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input`, 2);
  }
  const outDir = readOption('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

  const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
  const { board, radar } = buildRadar(snapshot);
  const issue = boardIssue(board, snapshot);
  if (issue !== null) {
    fail(`the model wrote a board the gate refuses: ${issue}`, 1);
  }

  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'board.json'), JSON.stringify({ rows: board }) + '\n');
  writeFileSync(join(outDir, 'data.js'), dataScript(radar));

  copyDir(join(root, 'dashboard'), join(outDir, 'dashboard'));
  const shots = copyDir(join(root, 'screenshots'), join(outDir, 'screenshots'));
  if (shots.length < 3) {
    fail(`screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view`, 1);
  }
  for (const name of shots) {
    if (!SHOT_NAME.test(name)) {
      fail(`screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters`, 1);
    }
  }

  // The dossier goes last: the scorer rebuilds it from this output and compares bytes.
  writeFileSync(
    join(outDir, 'dossier.json'),
    buildDossier(outDir, { text_max_bytes: DOSSIER_TEXT_CAP, screenshots: SHOT_LIMITS, dashboard: DASH_LIMITS }),
  );

  process.stdout.write(
    `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
      `token radar: wrote ${join(outDir, 'board.json')}, ${join(outDir, 'data.js')}, ${join(outDir, 'dashboard')} (3 files), ${join(outDir, 'screenshots')} (${shots.length} images) and ${join(outDir, 'dossier.json')}\n`,
  );
}

main();

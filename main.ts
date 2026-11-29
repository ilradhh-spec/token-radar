// token-radar-01 entrypoint (Node 22, standard library only), the radar-2 entry.
//
// What it does, in order:
//   1. locates the sealed snapshot (--input <file|dir>, default /input/snapshot.json),
//   2. scores every pre-token protocol with the model in lib/model.ts and refuses a board
//      the gate would refuse,
//   3. writes board.json and data.js into the output directory and mirrors this repository's
//      dashboard/ and screenshots/ into it,
//   4. writes dossier.json last, through the vendored make.fun library, and then re-checks
//      the scorer limits the dossier builder does not cover.
//
// The output directory is --output, else $MAKEFUN_OUTPUT_DIR, else /output (the grader's
// mount). The dashboard is a static page with no framework and no network; it reads the
// data.js written here from the same board.
//
// Local run:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import {
  closeSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import {
  DOSSIER_MAX_BYTES,
  DOSSIER_MAX_IMAGES,
  DossierError,
  PLAIN_NAME,
  buildDossier,
  type DossierCaps,
} from './vendor/makefun-board.ts';

const repoDir = fileURLToPath(new URL('.', import.meta.url));

/** The scorer's own caps (reference/gate.json): the text cap shapes the bytes, the rest refuse. */
const TEXT_CAP = 65_536;
const SHOT_CAPS = { max: 4, max_bytes: 524_288 };
const SHOT_NAME_OK = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
// Three more of the scorer's limits (gate.json's dossier_max_bytes and screenshots.max_long_side
// and min_short_side) that buildDossier does not check: they are enforced below, after the dossier
// is written. The grader hands this program no reference/, so the values are copied here; keep
// them equal to gate.json's.
const DOSSIER_BYTE_LIMIT = 1_572_864;
const LONG_SIDE_LIMIT = 1440;
const SHORT_SIDE_FLOOR = 800;

/** Value of --<name> among the arguments ("--name v" or "--name=v"), or the fallback. */
function cliValue(name: string, fallback: string): string {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i]!;
    if (a === `--${name}` && i + 1 < args.length) return args[i + 1]!;
    if (a.startsWith(`--${name}=`)) return a.slice(name.length + 3);
  }
  return fallback;
}

const inputGiven = cliValue('input', '/input');
const snapshotPath = inputGiven.endsWith('.json') ? inputGiven : join(inputGiven, 'snapshot.json');
if (!existsSync(snapshotPath)) {
  process.stderr.write(`token radar: no snapshot at ${snapshotPath}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const outDir = cliValue('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snap = parseSnapshot(readFileSync(snapshotPath, 'utf8'));
const { board, radar } = buildRadar(snap);
const boardProblem = boardIssue(board, snap);
if (boardProblem !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${boardProblem}\n`);
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'board.json'), JSON.stringify({ rows: board }) + '\n');
writeFileSync(join(outDir, 'data.js'), dataScript(radar));

/** Mirror one directory's regular files into `toDir`, skipping dot names; returns what was copied. */
function mirrorDir(fromDir: string, toDir: string): string[] {
  const copied: string[] = [];
  if (!existsSync(fromDir)) return copied;
  mkdirSync(toDir, { recursive: true });
  for (const entry of readdirSync(fromDir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || !entry.isFile()) continue;
    copyFileSync(join(fromDir, entry.name), join(toDir, entry.name));
    copied.push(entry.name);
  }
  return copied;
}

mirrorDir(join(repoDir, 'dashboard'), join(outDir, 'dashboard'));
const shotNames = mirrorDir(join(repoDir, 'screenshots'), join(outDir, 'screenshots'));
if (shotNames.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shotNames.length} image${shotNames.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view\n`);
  process.exit(1);
}
for (const name of shotNames) {
  if (!SHOT_NAME_OK.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

// The dossier is written last: the scorer rebuilds it from this output and compares bytes.
const capsForDossier: DossierCaps = {
  text_max_bytes: TEXT_CAP,
  screenshots: SHOT_CAPS,
  dashboard: { max_files: 400, max_bytes: 4_194_304 },
};
try {
  writeFileSync(join(outDir, 'dossier.json'), buildDossier(outDir, capsForDossier));
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  // buildDossier stops at its first refusal; print every one, each path with the cap it is over,
  // and exit 1. The grader keeps a run's output from you, so a local run is where you read this.
  process.stderr.write(`token radar: ${refusalReport(outDir, capsForDossier, err)}\n`);
  process.exit(1);
}
// The scorer also refuses a dossier over dossier_max_bytes and a screenshot past its pixel
// limits: name each one here, where you can read it, and exit 1 as the scorer would.
const breaches = gateRefusals(outDir);
if (breaches.length > 0) {
  process.stderr.write(`token radar: ${breaches.join('\n')}\n`);
  process.exit(1);
}

process.stdout.write(
  `token radar: ${snap.protocols.length} protocols, ${snap.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
    `token radar: wrote ${join(outDir, 'board.json')}, ${join(outDir, 'data.js')}, ${join(outDir, 'dashboard')} (3 files), ${join(outDir, 'screenshots')} (${shotNames.length} images) and ${join(outDir, 'dossier.json')}\n`,
);

// ---- dossier refusals: every reason buildDossier would refuse, not just the first ----

/**
 * Every refusal buildDossier would make of `dir` under `caps`, one line each, where buildDossier
 * itself stops at the first: a cap (`dossier cap:`) with the path over it and what was measured,
 * or another rule a file breaks (`dossier:`). It reads only directory listings and each
 * screenshot's first 8 bytes.
 */
function dossierRefusals(dir: string, caps: DossierCaps): string[] {
  const problems: string[] = [];
  const fmt = (v: number): string => v.toLocaleString('en-US');
  const isDir = (path: string): boolean => {
    try {
      return lstatSync(path).isDirectory();
    } catch {
      return false;
    }
  };

  // dashboard/, walked as buildDossier walks it: its plain files counted and their sizes summed;
  // a dot-directory is not entered.
  const dashDir = join(dir, 'dashboard');
  const dashFiles: { path: string; bytes: number }[] = [];
  let walkedClean = false;
  if (!isDir(dashDir)) {
    problems.push('dossier: dashboard/ is missing or not a directory (the page and its source are what the judge reads)');
  } else {
    walkedClean = true;
    const queue = [''];
    for (let head = 0; head < queue.length; head += 1) {
      const rel = queue[head]!;
      const hereDir = rel === '' ? dashDir : join(dashDir, rel);
      for (const e of readdirSync(hereDir, { withFileTypes: true })) {
        const path = rel === '' ? e.name : `${rel}/${e.name}`;
        if (e.isDirectory()) {
          if (e.name.startsWith('.')) {
            problems.push(`dossier: dashboard/${path}/ is a dot-directory (no name under dashboard/ starts with .)`);
            walkedClean = false;
          } else {
            queue.push(path);
          }
        } else if (e.isFile()) {
          if (!PLAIN_NAME.test(e.name)) {
            problems.push(`dossier: dashboard/${path}: a file's name is letters, digits and . _ -, 1 to 128 characters, not starting with . or -`);
            walkedClean = false;
          }
          dashFiles.push({ path, bytes: lstatSync(join(dashDir, path)).size });
        } else {
          problems.push(`dossier: dashboard/${path} is a symbolic link or special file (dashboard/ holds plain files and directories only)`);
          walkedClean = false;
        }
      }
    }
    dashFiles.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    const fileCap = caps.dashboard?.max_files ?? Infinity;
    const byteCap = caps.dashboard?.max_bytes ?? Infinity;
    if (dashFiles.length > fileCap) {
      const firstTen = dashFiles.slice(0, 10).map((f) => f.path);
      problems.push(`dossier cap: dashboard/ has ${fmt(dashFiles.length)} files (max ${fmt(fileCap)}): ${firstTen.join(', ')}${dashFiles.length > 10 ? `, and ${fmt(dashFiles.length - 10)} more` : ''}`);
    }
    const dashTotal = dashFiles.reduce((sum, f) => sum + f.bytes, 0);
    if (dashTotal > byteCap) {
      const largest = [...dashFiles].sort((a, b) => b.bytes - a.bytes).slice(0, 3).map((f) => `dashboard/${f.path} (${fmt(f.bytes)} bytes)`);
      problems.push(`dossier cap: dashboard/'s files come to ${fmt(dashTotal)} bytes (max ${fmt(byteCap)}); the largest: ${largest.join(', ')}`);
    }
  }

  // screenshots/: its plain files whose names do not start with '.', in name order, as
  // buildDossier reads them.
  const shotsDir = join(dir, 'screenshots');
  const shotCap = Math.min(caps.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
  const shotByteCap = Math.min(caps.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES);
  if (!isDir(shotsDir)) {
    problems.push('dossier: screenshots/ is missing or not a directory (it holds your PNG or JPEG screenshots, the first by name the cover)');
  } else {
    const names = readdirSync(shotsDir, { withFileTypes: true })
      .filter((e) => e.isFile() && !e.name.startsWith('.'))
      .map((e) => e.name)
      .sort();
    if (names.length === 0) problems.push('dossier: screenshots/ holds no image (the first by name is the cover)');
    if (names.length > shotCap) problems.push(`dossier cap: screenshots/ has ${fmt(names.length)} files (max ${fmt(shotCap)}): ${names.join(', ')}`);
    const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const name of names) {
      const path = join(shotsDir, name);
      if (!PLAIN_NAME.test(name)) problems.push(`dossier: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters, not starting with . or -`);
      const size = lstatSync(path).size;
      if (size > shotByteCap) problems.push(`dossier cap: screenshots/${name} is ${fmt(size)} bytes (max ${fmt(shotByteCap)})`);
      const head = Buffer.alloc(8);
      const fd = openSync(path, 'r');
      try {
        readSync(fd, head, 0, 8, 0);
      } finally {
        closeSync(fd);
      }
      const looksJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
      if (!head.equals(pngMagic) && !looksJpeg) {
        problems.push(`dossier: screenshots/${name} is neither a PNG nor a JPEG (screenshots/ holds only the images)`);
      }
    }
  }

  // The text opens with the Dashboard block, a line per file: it and the cut line must fit
  // text_max_bytes.
  if (walkedClean) {
    const totalBytes = dashFiles.reduce((sum, f) => sum + f.bytes, 0);
    const block = ['## Dashboard', '', `Files: ${dashFiles.length} (${totalBytes} bytes)`, ...dashFiles.map((f) => `- ${f.path} (${f.bytes} bytes)`), '', '## Source', '', ''].join('\n');
    const blockBytes = Buffer.byteLength(block) + Buffer.byteLength(`[Cut at ${caps.text_max_bytes} bytes: 0 files and 0 bytes left out.]\n`);
    if (blockBytes > caps.text_max_bytes) {
      problems.push(`dossier cap: the text's Dashboard block, a line for each of dashboard/'s ${fmt(dashFiles.length)} files, and the cut line come to ${fmt(blockBytes)} bytes (text_max_bytes ${fmt(caps.text_max_bytes)})`);
    }
  }
  return problems;
}

/** What main.ts prints on stderr when buildDossier refuses: every refusal found, then its own words. */
function refusalReport(dir: string, caps: DossierCaps, err: Error): string {
  let problems: string[] = [];
  try {
    problems = dossierRefusals(dir, caps);
  } catch {
    // A file that went away mid-walk: buildDossier's own words below still name what it refused.
  }
  if (problems.length === 0) return `no dossier.json written: ${err.message}`;
  const headline = `no dossier.json written: buildDossier refuses this entry (${problems.length === 1 ? '1 reason' : `${problems.length} reasons`}):`;
  const lines = problems.map((line) => `  ${line}`);
  return [headline, ...lines, `(buildDossier stopped at the first it met: ${err.message})`].join('\n');
}

// ---- scorer limits: token-radar-01's own, past the caps buildDossier checks ----

/**
 * Each scorer limit the written entry in `dir` is past, under a line naming dossier.json, or
 * none: the dossier's bytes over DOSSIER_BYTE_LIMIT, and each screenshot (in name order, as the
 * scorer reads them) whose long side is over LONG_SIDE_LIMIT or whose short side is under
 * SHORT_SIDE_FLOOR, its size from the PNG's IHDR or the JPEG's frame header. Each screenshot is
 * read whole: buildDossier has already held each to SHOT_CAPS.max_bytes. The scorer checks each
 * image's whole structure besides, so passing here is no promise.
 */
function gateRefusals(dir: string): string[] {
  const fmt = (v: number): string => v.toLocaleString('en-US');
  const breaches: string[] = [];
  const dossierPath = join(dir, 'dossier.json');
  const dossierBytes = statSync(dossierPath).size;
  if (dossierBytes > DOSSIER_BYTE_LIMIT) {
    breaches.push(`gate cap: dossier.json is ${fmt(dossierBytes)} bytes (dossier_max_bytes ${fmt(DOSSIER_BYTE_LIMIT)}): its screenshots are in it as base64, so smaller screenshots fit`);
  }
  const shotsDir = join(dir, 'screenshots');
  const names = readdirSync(shotsDir, { withFileTypes: true })
    .filter((e) => e.isFile() && !e.name.startsWith('.'))
    .map((e) => e.name)
    .sort();
  for (const name of names) {
    const dims = pictureSize(readFileSync(join(shotsDir, name)));
    if (dims === null) {
      breaches.push(`gate: screenshots/${name} has no pixel size where the scorer reads one (a PNG's IHDR, first; a JPEG's frame header, before its first scan)`);
      continue;
    }
    const longSide = Math.max(dims.width, dims.height);
    const shortSide = Math.min(dims.width, dims.height);
    if (longSide > LONG_SIDE_LIMIT) {
      breaches.push(`gate cap: screenshots/${name} is ${dims.width}x${dims.height} pixels: its long side, ${fmt(longSide)}, is over max_long_side ${fmt(LONG_SIDE_LIMIT)}`);
    }
    if (shortSide < SHORT_SIDE_FLOOR) {
      breaches.push(`gate cap: screenshots/${name} is ${dims.width}x${dims.height} pixels: its short side, ${fmt(shortSide)}, is under min_short_side ${fmt(SHORT_SIDE_FLOOR)}`);
    }
  }
  if (breaches.length === 0) return [];
  const headline = `wrote ${dossierPath}, but the scorer refuses this entry (${breaches.length === 1 ? '1 reason' : `${breaches.length} reasons`}):`;
  return [headline, ...breaches.map((line) => `  ${line}`)];
}

/** A PNG's or a JPEG's width and height in pixels from its first bytes, or null for neither. */
function pictureSize(b: Uint8Array): { width: number; height: number } | null {
  const be16 = (at: number): number => (b[at]! << 8) | b[at + 1]!;
  const be32 = (at: number): number => ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0;
  const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const isPng = b.length >= 24 && pngSignature.every((v, i) => b[i] === v);
  if (isPng && String.fromCharCode(...b.subarray(12, 16)) === 'IHDR') {
    return { width: be32(16), height: be32(20) };
  }
  if (b.length < 3 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) return null;
  // A JPEG: walk its segments to the first frame header (SOF0 to SOF15 but DHT, JPG and DAC).
  let cursor = 2;
  while (cursor + 9 <= b.length && b[cursor] === 0xff) {
    const marker = b[cursor + 1]!;
    if (marker === 0xff) {
      cursor += 1;
    } else if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      cursor += 2;
    } else if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { width: be16(cursor + 7), height: be16(cursor + 5) };
    } else if (marker === 0xd9 || marker === 0xda) {
      return null;
    } else {
      cursor += 2 + be16(cursor + 2);
    }
  }
  return null;
}

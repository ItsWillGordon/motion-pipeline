#!/usr/bin/env node
// Run the automatic QA gates on one video and print a pass or fail table.
// usage: node skills/motion-qa/scripts/qa.mjs <video> [options]
//   --expect 1920x1080@30     size and frame rate the brief asked for (read from the cut's .room.json when there is one)
//   --captions <file.srt>     captions to check (a .srt beside the video with the same name is found on its own)
//   --compare <video>         a second render of the same cut, for the determinism gate
//   --max-black <seconds>     default 0.1      --black-level <0 to 0.1>      default 0.03
//   --max-freeze <seconds>    default 2        --freeze-noise <dB>           default -70
//   --flash-limit <0 to 3>    default 3        --flash-area <0.01 to 0.25>   default 0.25  (both can only be tightened)
//   --loudness-target <LUFS>  default -16      --loudness-tolerance <LU>     default 1
//   --true-peak <dBTP>        default -1
// Any option that differs from its default is written into the report, so a loosened limit is never silent.
//   --write                   also write <name>.qa.json and <name>.QA.md beside the video
// Exit code: 0 every gate that ran passed, 1 a gate failed, 2 the check could not run.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { hasFfmpeg, sha256File } from "../../../tools/lib/ff.mjs";
import { DEFAULTS, specGate, blackAndFreezeGates, loudnessGate, determinismGate } from "./gates.mjs";
import { FLASH_DEFAULTS, flashGate } from "./flash.mjs";
import { CAPTION_DEFAULTS, captionsGate } from "./captions.mjs";

export const NOT_CHECKED = "taste, message fit, brand use, readability, safe zones, facts and figures on screen, legal";

const NUMBERS = { "max-black": [0, 60], "black-level": [0, 0.1], "max-freeze": [0.1, 3600], "freeze-noise": [-120, -20], "flash-limit": [0, 3], "flash-area": [0.01, 0.25], "loudness-target": [-70, 0], "loudness-tolerance": [0, 20], "true-peak": [-20, 0] };
export const OPTION_DEFAULTS = { "max-black": DEFAULTS.maxBlack, "black-level": DEFAULTS.blackLevel, "max-freeze": DEFAULTS.maxFreeze, "freeze-noise": DEFAULTS.freezeNoise, "flash-limit": FLASH_DEFAULTS.limit, "flash-area": FLASH_DEFAULTS.area, "loudness-target": DEFAULTS.loudnessTarget, "loudness-tolerance": DEFAULTS.loudnessTolerance, "true-peak": DEFAULTS.truePeakMax };

// The options of this run that differ from the defaults, for the report.
export function changedOptions(opts) {
  const out = {};
  for (const [k, d] of Object.entries(OPTION_DEFAULTS)) if (opts[k] !== undefined && opts[k] !== d) out[k] = opts[k];
  return out;
}
const TEXTS = new Set(["expect", "captions", "compare"]);

export function parseArgs(argv) {
  const out = { file: null, write: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--write") out.write = true;
    else if (a.startsWith("--")) {
      const key = a.slice(2), value = argv[++i];
      if (value === undefined) throw new Error(`${a} needs a value`);
      if (key in NUMBERS) {
        const n = Number(value), [lo, hi] = NUMBERS[key];
        if (!Number.isFinite(n) || n < lo || n > hi) throw new Error(`${a} must be a number from ${lo} to ${hi}`);
        out[key] = n;
      } else if (TEXTS.has(key)) out[key] = value;
      else throw new Error(`unknown option ${a}`);
    } else if (!out.file) out.file = a;
    else throw new Error(`unexpected argument ${a}`);
  }
  if (!out.file) throw new Error("no video given");
  return out;
}

export function parseExpect(text) {
  const m = /^(\d{2,5})x(\d{2,5})(?:@(\d{1,3}(?:\.\d+)?))?$/.exec(text);
  if (!m) throw new Error(`--expect looks like 1920x1080@30, got "${text}"`);
  return { width: +m[1], height: +m[2], fps: m[3] ? +m[3] : null };
}

export async function runQa(file, opts = {}) {
  const video = resolve(file);
  if (!existsSync(video)) throw new Error(`no such file: ${file}`);
  const stemPath = video.replace(/\.[^.\\/]+$/, "");
  let expect = opts.expect ? parseExpect(opts.expect) : null;
  // A cut's manifest carries the size the brief asked for and the client's flash limit.
  const manifestPath = stemPath + ".room.json";
  let flashLimit = opts["flash-limit"] ?? FLASH_DEFAULTS.limit, flashFrom = "";
  if (existsSync(manifestPath)) {
    const m = JSON.parse(readFileSync(manifestPath, "utf8"));
    if (!expect && Number.isInteger(m.width) && Number.isInteger(m.height)) expect = { width: m.width, height: m.height, fps: Number(m.fps) || null };
    if (Number.isInteger(m.flashLimit) && m.flashLimit >= 0 && m.flashLimit < flashLimit) { flashLimit = m.flashLimit; flashFrom = "the client's tokens"; }
  }
  const captions = opts.captions ? resolve(opts.captions) : (existsSync(stemPath + ".srt") ? stemPath + ".srt" : null);
  if (captions && !existsSync(captions)) throw new Error(`no such captions file: ${opts.captions}`);
  if (opts.compare && !existsSync(opts.compare)) throw new Error(`no such file to compare: ${opts.compare}`);

  const gates = [];
  const spec = specGate(video, expect);
  gates.push(spec);
  if (spec.measured === "no video stream") {
    return finish(video, gates.concat(["black", "freeze", "flash", "loudness", "captions", "determinism"].map(id => ({ id, name: id, result: "not run", measured: "no video stream", data: {} }))), opts);
  }
  gates.push(...blackAndFreezeGates(video, { maxBlack: opts["max-black"] ?? DEFAULTS.maxBlack, blackLevel: opts["black-level"] ?? DEFAULTS.blackLevel, maxFreeze: opts["max-freeze"] ?? DEFAULTS.maxFreeze, freezeNoise: opts["freeze-noise"] ?? DEFAULTS.freezeNoise }));
  const flash = await flashGate(video, { limit: flashLimit, area: opts["flash-area"] ?? FLASH_DEFAULTS.area });
  if (flashFrom) flash.measured += `; limit set by ${flashFrom}`;
  gates.push(flash);
  gates.push(loudnessGate(video, { loudnessTarget: opts["loudness-target"] ?? DEFAULTS.loudnessTarget, loudnessTolerance: opts["loudness-tolerance"] ?? DEFAULTS.loudnessTolerance, truePeakMax: opts["true-peak"] ?? DEFAULTS.truePeakMax }));
  gates.push(captions
    ? captionsGate(captions, CAPTION_DEFAULTS, spec.data.duration)
    : { id: "captions", name: "Caption limits", result: "not run", measured: "no captions file", data: {} });
  gates.push(determinismGate(video, opts.compare ? resolve(opts.compare) : null));
  return finish(video, gates, opts);
}

async function finish(video, gates, opts) {
  const failed = gates.filter(g => g.result === "fail").map(g => g.id);
  const notRun = gates.filter(g => g.result === "not run").map(g => g.id);
  return { schema: 1, file: basename(video), sha256: await sha256File(video), verdict: failed.length ? "FAIL" : "PASS", failed, notRun, options: changedOptions(opts), notChecked: NOT_CHECKED, gates };
}

const cell = s => String(s).replace(/\|/g, "/");

export function table(report) {
  const rows = report.gates.map((g, i) => `| ${i + 1} | ${cell(g.name)} | ${g.result} | ${cell(g.measured)} |`);
  return [
    `QA ${report.file}`,
    "",
    "| # | Gate | Result | Measured |",
    "|---|---|---|---|",
    ...rows,
    "",
    `Verdict: ${report.verdict}${report.failed.length ? ` (${report.failed.join(", ")})` : ""}`,
    `Not run: ${report.notRun.length ? report.notRun.join(", ") : "none"}`,
    `Options changed from the defaults: ${Object.keys(report.options || {}).length ? Object.entries(report.options).map(([k, v]) => `--${k} ${v}`).join(", ") : "none"}`,
    `Not checked by a machine: ${report.notChecked}`,
  ].join("\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let opts;
  try { opts = parseArgs(process.argv.slice(2)); }
  catch (e) { console.error(`${e.message}\nusage: qa.mjs <video> [--expect WxH@FPS] [--captions file.srt] [--compare video] [--write]`); process.exit(2); }
  if (!hasFfmpeg()) { console.error("ffmpeg and ffprobe are needed on the PATH"); process.exit(2); }
  try {
    const report = await runQa(opts.file, opts);
    const text = table(report);
    console.log(text);
    if (opts.write) {
      const stemPath = resolve(opts.file).replace(/\.[^.\\/]+$/, "");
      writeFileSync(stemPath + ".qa.json", JSON.stringify({ ...report, checkedAt: new Date().toISOString() }, null, 2) + "\n");
      writeFileSync(stemPath + ".QA.md", "# " + text + "\n");
      console.log(`\nwrote ${basename(stemPath)}.qa.json and ${basename(stemPath)}.QA.md beside the video`);
    }
    process.exit(report.verdict === "PASS" ? 0 : 1);
  } catch (e) { console.error(`QA could not run: ${e.message}`); process.exit(2); }
}

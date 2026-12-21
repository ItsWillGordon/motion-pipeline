// Shared test helpers. Everything is written under a fresh temporary folder that is removed afterwards.
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { hasFfmpeg } from "../tools/lib/ff.mjs";
import { makeClip } from "../tools/lib/clips.mjs";

export const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
export const FFMPEG_OK = hasFfmpeg();
export const NEEDS_FFMPEG = FFMPEG_OK ? false : "ffmpeg and ffprobe are not installed";

export function tempDir(t, prefix = "motion-test-") {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const cache = new Map();
let cacheDir = null;
// Each synthetic clip is made once per test file.
export function clip(name) {
  if (!cache.has(name)) {
    if (!cacheDir) { cacheDir = mkdtempSync(join(tmpdir(), "motion-clips-")); process.on("exit", () => rmSync(cacheDir, { recursive: true, force: true })); }
    cache.set(name, makeClip(name, join(cacheDir, name + ".mp4")));
  }
  return cache.get(name);
}

// A small project with the fictional demo client and piece copied in.
export function demoProject(t) {
  const root = tempDir(t, "motion-project-");
  cpSync(join(REPO, "clients"), join(root, "clients"), { recursive: true });
  mkdirSync(join(root, "pieces", "northfield-logo-sting"), { recursive: true });
  for (const f of ["index.html", "piece.json", "tokens.css", "LICENCES.md"]) cpSync(join(REPO, "pieces", "northfield-logo-sting", f), join(root, "pieces", "northfield-logo-sting", f));
  return root;
}

// An environment that never reads this machine's own settings.
// The settings path is different for every test process and sits in a folder that is never created, so no other
// test file, earlier run or other project on the machine can ever put a file there.
const NO_SETTINGS = join(tmpdir(), `motion-no-settings-${process.pid}-${Date.now().toString(36)}`, "settings.json");
export const cleanEnv = (extra = {}) => ({ PATH: process.env.PATH, HOME: process.env.HOME, MOTION_CONFIG: NO_SETTINGS, ...extra });

export const writeJson = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + "\n");

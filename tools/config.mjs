#!/usr/bin/env node
// Per-machine settings for motion-pipeline.
// A project folder is often shared (a synced drive, a repo), so anything that names the person at this machine
// lives outside it:
//   macOS and Linux   ~/.config/motion-pipeline/settings.json
//   Windows           %APPDATA%\motion-pipeline\settings.json
// motion.config.json in the project holds shared defaults only. An "author" found there is ignored when the
// project sits in a cloud-synced path, so one person's name never ends up on another person's cuts.
//
// usage: node tools/config.mjs                      print what applies on this machine
//        node tools/config.mjs set author <name>    write the per-machine file
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { cleanAuthor } from "./lib/naming.mjs";

const KEYS = new Set(["author"]);

export const machineConfigPath = (env = process.env) => env.MOTION_CONFIG
  || (process.platform === "win32"
    ? join(env.APPDATA || join(homedir(), "AppData/Roaming"), "motion-pipeline", "settings.json")
    : join(homedir(), ".config", "motion-pipeline", "settings.json"));

// A whole folder name has to match, so a project called "myonedrive-notes" is not mistaken for a synced folder.
const SYNCED_FOLDER = /(^|[\\/])(Library[\\/]CloudStorage|Library[\\/]Mobile Documents|com~apple~CloudDocs|iCloud ?Drive|iCloudDrive|Google ?Drive|My Drive|Shared drives|Dropbox( \([^\\/]+\))?|OneDrive( - [^\\/]+)?)([\\/]|$)/i;
export const isSyncedPath = p => SYNCED_FOLDER.test(String(p));

// The project root is where clients/ and pieces/ live: MOTION_ROOT, else the current folder.
export const projectRoot = (env = process.env) => resolve(env.MOTION_ROOT || process.cwd());

const readJson = p => { try { const j = JSON.parse(readFileSync(p, "utf8")); return j && typeof j === "object" && !Array.isArray(j) ? j : {}; } catch { return {}; } };

export function loadConfig(root, env = process.env) {
  const shared = readJson(join(root, "motion.config.json"));
  const machinePath = machineConfigPath(env);
  const machine = readJson(machinePath);
  const synced = isSyncedPath(root);
  const cfg = { ...shared, ...machine };
  if (synced && !machine.author) delete cfg.author;            // never inherit a name from a shared folder
  if (env.MOTION_AUTHOR) cfg.author = env.MOTION_AUTHOR;
  cfg.author = cleanAuthor(cfg.author);
  return { ...cfg, synced, machinePath, machineExists: existsSync(machinePath), sharedAuthorIgnored: synced && !!shared.author && !machine.author };
}

export function saveMachineConfig(patch, env = process.env) {
  const p = machineConfigPath(env);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify({ ...readJson(p), ...patch }, null, 2) + "\n", { mode: 0o600 });
  return p;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, key, ...rest] = process.argv.slice(2);
  if (cmd === "set") {
    if (!KEYS.has(key)) { console.error(`unknown setting "${key ?? ""}". Settings: ${[...KEYS].join(", ")}`); process.exit(2); }
    const value = cleanAuthor(rest.join(" "));
    if (!value) { console.error("the author tag needs at least one letter or digit"); process.exit(2); }
    console.log(`wrote ${key} = ${value} to ${saveMachineConfig({ [key]: value })}`);
  } else if (cmd) { console.error("usage: config.mjs [set author <name>]"); process.exit(2); }
  else console.log(JSON.stringify(loadConfig(projectRoot()), null, 2));
}

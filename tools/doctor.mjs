#!/usr/bin/env node
// Check that this machine can run the pipeline, and print the fix for anything missing.
// usage: node tools/doctor.mjs
// It never installs or downloads anything. Exit 1 when something the QA gates need is missing.
import { spawnSync } from "node:child_process";
import { loadConfig, projectRoot } from "./config.mjs";
import { HYPERFRAMES_PIN } from "./cut.mjs";
import { FFMPEG, FFPROBE } from "./lib/ff.mjs";

const rows = []; let hardFail = false;
const ok = (name, detail) => rows.push(["ok", name, detail]);
const warn = (name, detail, fix) => rows.push(["warn", name, detail + (fix ? "\n      fix: " + fix : "")]);
const fail = (name, detail, fix) => { hardFail = true; rows.push(["FAIL", name, detail + (fix ? "\n      fix: " + fix : "")]); };
const run = (cmd, args, env) => spawnSync(cmd, args, { encoding: "utf8", timeout: 60000, env: env || process.env });
const ffmpegFix = { darwin: "brew install ffmpeg", linux: "sudo apt-get install -y ffmpeg", win32: "winget install Gyan.FFmpeg" }[process.platform] || "install ffmpeg";

const major = Number(process.versions.node.split(".")[0]);
if (major >= 22) ok("Node", process.versions.node);
else if (major >= 20) warn("Node", `${process.versions.node}: enough for the QA gates and the tests; HyperFrames needs 22 or newer to render`, "install Node 22 LTS from nodejs.org");
else fail("Node", process.versions.node + " (the tools need 20 or newer)", "install Node 22 LTS from nodejs.org");

const ff = run(FFMPEG, ["-version"]);
if (ff.status !== 0) fail("ffmpeg", "not on the PATH", ffmpegFix);
else {
  ok("ffmpeg", (ff.stdout.split("\n")[0] || "").replace(/ Copyright.*/, ""));
  const filters = run(FFMPEG, ["-hide_banner", "-filters"]).stdout || "";
  for (const f of ["blackdetect", "freezedetect", "ebur128"]) new RegExp(`\\s${f}\\s`).test(filters) ? ok("filter " + f, "present") : fail("filter " + f, "missing from this ffmpeg build", ffmpegFix);
  (run(FFMPEG, ["-hide_banner", "-encoders"]).stdout || "").includes(" libx264 ") ? ok("encoder libx264", "present") : warn("encoder libx264", "missing: the synthetic test clips cannot be made", ffmpegFix);
}
run(FFPROBE, ["-version"]).status === 0 ? ok("ffprobe", "present") : fail("ffprobe", "not on the PATH", ffmpegFix);

// Only looks in the local npx cache, so this check stays offline.
const hf = run("npx", ["--no-install", `hyperframes@${HYPERFRAMES_PIN}`, "--version"], { ...process.env, npm_config_offline: "true", HYPERFRAMES_NO_UPDATE_CHECK: "1" });
(hf.stdout || "").includes(HYPERFRAMES_PIN)
  ? ok("HyperFrames CLI", `${HYPERFRAMES_PIN} in the npx cache`)
  : warn("HyperFrames CLI", `${HYPERFRAMES_PIN} is not in the npx cache: QA works, rendering does not yet`, `npx --yes hyperframes@${HYPERFRAMES_PIN} --version   (downloads from npm; its first render also downloads a headless Chrome)`);

const cfg = loadConfig(projectRoot());
cfg.author ? ok("Author tag", cfg.author) : warn("Author tag", "none: cuts are refused without one", "node tools/config.mjs set author <name>");
if (cfg.sharedAuthorIgnored) warn("Shared author ignored", "motion.config.json in this synced folder names a person", 'remove "author" from the shared file; each machine sets its own');

for (const [state, name, detail] of rows) console.log(`${state.padEnd(4)} ${name.padEnd(22)} ${detail}`);
console.log(hardFail ? "\nSomething the QA gates need is missing. Fix the FAIL lines, then run this again." : "\nThe QA gates can run here." + (rows.some(r => r[0] === "warn") ? " See the warn lines for the rest." : " Rendering is set up too."));
process.exit(hardFail ? 1 : 0);

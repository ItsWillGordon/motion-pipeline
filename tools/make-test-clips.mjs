#!/usr/bin/env node
// Make small synthetic clips for trying the QA gates without rendering anything.
// usage: node tools/make-test-clips.mjs [folder] [clip names...]     default folder demo-clips, default clips good and bad-black
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { hasFfmpeg } from "./lib/ff.mjs";
import { CLIPS, makeClip } from "./lib/clips.mjs";

const [dirArg, ...names] = process.argv.slice(2);
const dir = resolve(dirArg || "demo-clips");
const wanted = names.length ? names : ["good", "bad-black"];
if (!hasFfmpeg()) { console.error("ffmpeg and ffprobe are needed on the PATH"); process.exit(2); }
const unknown = wanted.filter(n => !(n in CLIPS));
if (unknown.length) { console.error(`unknown clip: ${unknown.join(", ")}. Clips: ${Object.keys(CLIPS).join(", ")}`); process.exit(2); }
mkdirSync(dir, { recursive: true });
for (const name of wanted) {
  try { makeClip(name, join(dir, name + ".mp4")); console.log(`made ${join(dirArg || "demo-clips", name + ".mp4")}`); }
  catch (e) { console.error(e.message); process.exit(1); }
}

#!/usr/bin/env node
// Stands in for the HyperFrames CLI in the tests. It answers "check --json" with a small report and
// "render ... -o <file>" by making a short synthetic clip with ffmpeg at the size FAKE_SIZE names.
// FAKE_* variables make it fail, stall, print a font warning or record how it was run.
import { spawnSync } from "node:child_process";
import { writeFileSync, readFileSync, readdirSync } from "node:fs";

const args = process.argv.slice(2);
if (process.env.FAKE_RECORD) writeFileSync(process.env.FAKE_RECORD + "." + args[0] + ".json", JSON.stringify({
  cwd: process.cwd(), args, index: readFileSync("index.html", "utf8"), files: readdirSync(".").sort(),
  env: { HYPERFRAMES_NO_UPDATE_CHECK: process.env.HYPERFRAMES_NO_UPDATE_CHECK, HYPERFRAMES_NO_TELEMETRY: process.env.HYPERFRAMES_NO_TELEMETRY, DO_NOT_TRACK: process.env.DO_NOT_TRACK },
}));
if (args[0] === "check") {
  if (process.env.FAKE_CHECK === "fail") console.log(JSON.stringify({ lint: { ok: false, findings: [{ severity: "error", code: "fake_error", message: "made to fail" }] } }));
  else console.log(JSON.stringify({ lint: { ok: true, findings: [{ severity: "warning", code: "fake_warning", message: "made to warn" }] } }));
  process.exit(0);
}
if (args[0] === "render") {
  if (process.env.FAKE_STALL) { if (process.env.FAKE_STARTED) writeFileSync(process.env.FAKE_STARTED, process.cwd()); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Number(process.env.FAKE_STALL)); }
  if (process.env.FAKE_RENDER === "fail") { console.error("made to fail"); process.exit(1); }
  if (process.env.FAKE_FONT) console.log('[WARN] [Compiler] No deterministic font mapping for: Some Font\n[INFO] [Compiler] Fetched 11 font face(s) for "Inter" from Google Fonts');
  const out = args[args.indexOf("-o") + 1], fps = args[args.indexOf("--fps") + 1] || "30";
  const size = process.env.FAKE_SIZE || "320x180";
  const r = spawnSync(process.env.MOTION_FFMPEG || "ffmpeg", ["-y", "-v", "error", "-nostdin", "-f", "lavfi", "-i", `testsrc2=s=${size}:r=${fps}:d=1`,
    "-vf", "setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709", "-c:v", "libx264", "-preset", "veryfast", "-threads", "1", "-bitexact", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out], { stdio: "inherit" });
  process.exit(r.status ?? 1);
}
process.exit(2);

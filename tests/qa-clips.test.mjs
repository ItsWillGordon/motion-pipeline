// The QA gates run end to end on synthetic clips made with ffmpeg: one clean clip and one bad clip per gate.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runQa } from "../skills/motion-qa/scripts/qa.mjs";
import { REPO, NEEDS_FFMPEG, clip, tempDir, cleanEnv } from "./helpers.mjs";

const QA = join(REPO, "skills/motion-qa/scripts/qa.mjs");
const EXPECT = { expect: "640x360@30" };
const gate = (report, id) => report.gates.find(g => g.id === id);

test("the clean clip passes every gate that runs", { skip: NEEDS_FFMPEG }, async () => {
  const r = await runQa(clip("good"), EXPECT);
  assert.equal(r.verdict, "PASS");
  assert.deepEqual(r.failed, []);
  assert.deepEqual(r.notRun, ["loudness", "captions", "determinism"]);
  assert.match(gate(r, "spec").measured, /^640x360, 30 fps, 4\.00 s, h264, yuv420p, bt709, fast start$/);
  assert.match(r.sha256, /^[0-9a-f]{64}$/);
});

test("a black stretch fails the black gate and names the span", { skip: NEEDS_FFMPEG }, async () => {
  const r = await runQa(clip("bad-black"), EXPECT);
  assert.equal(r.verdict, "FAIL");
  assert.deepEqual(r.failed, ["black"]);
  const span = gate(r, "black").data.spans[0];
  assert.ok(Math.abs(span.start - 1.5) < 0.1 && Math.abs(span.end - 2.5) < 0.1, JSON.stringify(span));
});

test("a short black stretch passes once the limit is raised above it", { skip: NEEDS_FFMPEG }, async () => {
  const r = await runQa(clip("bad-black"), { ...EXPECT, "max-black": 1.5 });
  assert.equal(gate(r, "black").result, "pass");
});

test("a held frame fails the freeze gate, and a higher limit lets it through", { skip: NEEDS_FFMPEG }, async () => {
  const r = await runQa(clip("bad-freeze"), EXPECT);
  assert.deepEqual(r.failed, ["freeze"]);
  assert.ok(gate(r, "freeze").data.spans[0].duration > 2.5);
  assert.equal(gate(await runQa(clip("bad-freeze"), { ...EXPECT, "max-freeze": 3.5 }), "freeze").result, "pass");
});

test("five flashes a second fails the flash gate", { skip: NEEDS_FFMPEG }, async () => {
  const r = await runQa(clip("bad-flash"), EXPECT);
  assert.ok(r.failed.includes("flash"));
  assert.equal(gate(r, "flash").data.worst, 5);
});

test("a 5 Hz sawtooth fails the flash gate", { skip: NEEDS_FFMPEG }, async () => {
  const r = await runQa(clip("bad-sawtooth"), EXPECT);
  assert.deepEqual(r.failed, ["flash"]);
  assert.equal(gate(r, "flash").data.worst, 5);
});

test("a 4 Hz sine with a small swing fails the flash gate", { skip: NEEDS_FFMPEG }, async () => {
  const r = await runQa(clip("bad-sine"), EXPECT);
  assert.deepEqual(r.failed, ["flash"]);
  assert.equal(gate(r, "flash").data.worst, 4);
});

test("a slow fade passes the flash gate with no flashes", { skip: NEEDS_FFMPEG }, async () => {
  const r = await runQa(clip("good-fade"), EXPECT);
  assert.equal(r.verdict, "PASS");
  assert.equal(gate(r, "flash").data.worst, 0);
});

test("a near-black brand ground with a little content is not black, and true black still is", { skip: NEEDS_FFMPEG }, async () => {
  assert.equal(gate(await runQa(clip("good-dark"), EXPECT), "black").result, "pass");
  assert.equal(gate(await runQa(clip("bad-black"), EXPECT), "black").result, "fail");
  // At ffmpeg's stock level of 0.10 the same dark piece reads as black from start to end.
  assert.equal(gate(await runQa(clip("good-dark"), { ...EXPECT, "black-level": 0.1 }), "black").result, "fail");
});

test("a client's flash limit from the manifest tightens the gate, and a flag cannot loosen it back", { skip: NEEDS_FFMPEG }, async t => {
  const dir = tempDir(t), base = "demo_640x360_30fps_v001-sam", video = join(dir, base + ".mp4");
  copyFileSync(clip("bad-black"), video);                      // the moving test pattern measures one flash a second
  const one = async (flashLimit, opts = {}) => { writeFileSync(join(dir, base + ".room.json"), JSON.stringify({ width: 640, height: 360, fps: 30, flashLimit })); return gate(await runQa(video, { "max-black": 2, ...opts }), "flash"); };
  assert.equal((await one(3)).result, "pass");
  const tight = await one(0);
  assert.equal(tight.result, "fail");
  assert.match(tight.measured, /limit 0, .*limit set by the client's tokens/);
  assert.equal((await one(0, { "flash-limit": 3 })).result, "fail");
  assert.equal((await one(3, { "flash-limit": 0 })).result, "fail");
});

test("options that differ from the defaults are written into the report", { skip: NEEDS_FFMPEG }, async () => {
  assert.deepEqual((await runQa(clip("good"), EXPECT)).options, {});
  assert.deepEqual((await runQa(clip("bad-freeze"), { ...EXPECT, "max-freeze": 3.5 })).options, { "max-freeze": 3.5 });
});

test("wrong pixel format, missing colour tags and a late index all fail the spec gate", { skip: NEEDS_FFMPEG }, async () => {
  const g = gate(await runQa(clip("bad-spec"), EXPECT), "spec");
  assert.equal(g.result, "fail");
  assert.match(g.measured, /pixel format is yuv444p/);
  assert.match(g.measured, /color_space is untagged/);
  assert.match(g.measured, /not fast start/);
});

test("the wrong size or frame rate fails the spec gate", { skip: NEEDS_FFMPEG }, async () => {
  assert.match(gate(await runQa(clip("good"), { expect: "1920x1080@30" }), "spec").measured, /size is 640x360, expected 1920x1080/);
  assert.match(gate(await runQa(clip("good"), { expect: "640x360@25" }), "spec").measured, /frame rate is 30, expected 25/);
});

test("a tone at -16 LUFS passes loudness and a tone near full scale fails it", { skip: NEEDS_FFMPEG }, async () => {
  const ok = gate(await runQa(clip("good-audio"), EXPECT), "loudness");
  assert.equal(ok.result, "pass");
  assert.ok(Math.abs(ok.data.integrated + 16) < 0.5, String(ok.data.integrated));
  const loud = gate(await runQa(clip("bad-loud"), EXPECT), "loudness");
  assert.equal(loud.result, "fail");
  assert.ok(loud.data.truePeak > -1);
});

test("the loudness target can be moved to the broadcast level", { skip: NEEDS_FFMPEG }, async () => {
  assert.equal(gate(await runQa(clip("good-audio"), { ...EXPECT, "loudness-target": -23 }), "loudness").result, "fail");
});

test("a second render with the same frames is deterministic, and a different clip is not", { skip: NEEDS_FFMPEG }, async t => {
  const copy = join(tempDir(t), "second.mp4"); copyFileSync(clip("good"), copy);
  assert.equal(gate(await runQa(clip("good"), { ...EXPECT, compare: copy }), "determinism").result, "pass");
  assert.equal(gate(await runQa(clip("good"), { ...EXPECT, compare: clip("bad-black") }), "determinism").result, "fail");
});

test("comparing a file with itself is refused", { skip: NEEDS_FFMPEG }, async () => {
  await assert.rejects(runQa(clip("good"), { ...EXPECT, compare: clip("good") }), /same file/);
  const r = spawnSync(process.execPath, [QA, clip("good"), "--compare", clip("good")], { encoding: "utf8", env: cleanEnv() });
  assert.equal(r.status, 2);
});

test("a track too quiet to measure fails loudness and is never a pass", { skip: NEEDS_FFMPEG }, async t => {
  const silent = join(tempDir(t), "silent.mp4");
  const r = spawnSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=320x180:r=30:d=2", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-vf", "setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", "-movflags", "+faststart", silent]);
  assert.equal(r.status, 0);
  const g = gate(await runQa(silent, { expect: "320x180@30" }), "loudness");
  assert.equal(g.result, "fail");
  assert.match(g.measured, /could not be measured/);
});

test("every ffmpeg and ffprobe call that reads the video is limited to local files", { skip: NEEDS_FFMPEG || process.platform === "win32" }, t => {
  const dir = tempDir(t), log = join(dir, "calls.log");
  for (const tool of ["ffmpeg", "ffprobe"]) { const w = join(dir, tool); writeFileSync(w, `#!/bin/sh\nprintf '%s\\n' "${tool} $*" >> "${log}"\nexec ${tool} "$@"\n`); chmodSync(w, 0o755); }
  const r = spawnSync(process.execPath, [QA, clip("good-audio"), "--expect", "640x360@30", "--compare", clip("good")], { encoding: "utf8", env: cleanEnv({ MOTION_FFMPEG: join(dir, "ffmpeg"), MOTION_FFPROBE: join(dir, "ffprobe") }) });
  assert.match(r.stdout, /Verdict:/);
  const calls = readFileSync(log, "utf8").trim().split("\n").filter(c => / -i /.test(c));
  assert.ok(calls.length >= 6, String(calls.length));
  for (const c of calls) assert.match(c, /-protocol_whitelist file,pipe .*-i \//, c);
});

test("captions beside the video are found and checked", { skip: NEEDS_FFMPEG }, async t => {
  const dir = tempDir(t), video = join(dir, "clip.mp4");
  copyFileSync(clip("good"), video);
  writeFileSync(join(dir, "clip.srt"), "1\n00:00:00,500 --> 00:00:02,000\nA short line.\n\n2\n00:00:02,200 --> 00:00:03,800\nAnother short line.\n");
  assert.equal(gate(await runQa(video, EXPECT), "captions").result, "pass");
  writeFileSync(join(dir, "clip.srt"), "1\n00:00:00,500 --> 00:00:09,000\nThis caption runs on well past the end of the four second video.\n");
  const bad = gate(await runQa(video, EXPECT), "captions");
  assert.equal(bad.result, "fail");
  assert.match(bad.measured, /ends after the video does/);
});

test("the command exits 0 on a pass, 1 on a fail and 2 when it cannot run", { skip: NEEDS_FFMPEG }, t => {
  const run = (...args) => spawnSync(process.execPath, [QA, ...args], { encoding: "utf8", env: cleanEnv() });
  const pass = run(clip("good"), "--expect", "640x360@30");
  assert.equal(pass.status, 0, pass.stderr);
  assert.match(pass.stdout, /Verdict: PASS/);
  const fail = run(clip("bad-black"), "--expect", "640x360@30");
  assert.equal(fail.status, 1);
  assert.match(fail.stdout, /\| 2 \| Black frames \| fail \| black from 1\.50 to 2\.5\d s \(limit 0\.1 s\) \|/);
  assert.match(fail.stdout, /^Options changed from the defaults: none$/m);
  assert.equal(run(join(tempDir(t), "missing.mp4")).status, 2);
  assert.equal(run().status, 2);
  const text = join(tempDir(t), "not-a-video.mp4"); writeFileSync(text, "hello");
  assert.equal(run(text).status, 2);
});

test("--write saves the report beside the video and reads the size from the manifest", { skip: NEEDS_FFMPEG }, t => {
  const dir = tempDir(t), base = "demo_640x360_30fps_v001-sam", video = join(dir, base + ".mp4");
  copyFileSync(clip("good"), video);
  writeFileSync(join(dir, base + ".room.json"), JSON.stringify({ width: 640, height: 360, fps: 30 }));
  const r = spawnSync(process.execPath, [QA, video, "--write"], { encoding: "utf8", env: cleanEnv() });
  assert.equal(r.status, 0, r.stderr);
  const saved = JSON.parse(readFileSync(join(dir, base + ".qa.json"), "utf8"));
  assert.equal(saved.verdict, "PASS");
  assert.equal(saved.file, base + ".mp4");
  assert.ok(existsSync(join(dir, base + ".QA.md")));
  assert.doesNotMatch(r.stdout, new RegExp(dir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});

test("the same clip is made byte for byte the same each time", { skip: NEEDS_FFMPEG }, async t => {
  const { makeClip } = await import("../tools/lib/clips.mjs");
  const dir = tempDir(t), a = makeClip("good", join(dir, "a.mp4")), b = makeClip("good", join(dir, "b.mp4"));
  assert.deepEqual(readFileSync(a), readFileSync(b));
});

// tools/cut.mjs end to end, with a stand-in renderer so no HyperFrames, browser or network is needed.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { cut, parseArgs, readCheck, readRenderLog, rendererCommand, HYPERFRAMES_PIN, RENDERER_ENV } from "../tools/cut.mjs";
import { sha256File } from "../tools/lib/ff.mjs";
import { REPO, NEEDS_FFMPEG, demoProject, cleanEnv, writeJson, tempDir } from "./helpers.mjs";

const FAKE = join(REPO, "tests/fake-renderer.mjs");

const PAGE = '<!doctype html><html><head><title>small</title><style>#root { font-family: "Brand Sans"; }</style></head><body><div id="root"></div></body></html>\n';

function project(t, pieceMeta = {}) {
  const root = demoProject(t), piece = join(root, "pieces", "small-piece");
  mkdirSync(piece, { recursive: true });
  writeFileSync(join(piece, "index.html"), PAGE);
  writeJson(join(piece, "piece.json"), { title: "Small", client: "northfield", width: 320, height: 180, fps: 30, ...pieceMeta });
  return { root, piece };
}
const env = (extra = {}) => cleanEnv({ MOTION_RENDERER: FAKE, MOTION_AUTHOR: "Sam", ...extra });
const quiet = () => {};

test("the first cut is v001 and writes the video, poster, sheet and manifest", { skip: NEEDS_FFMPEG }, async t => {
  const { root, piece } = project(t), lines = [];
  const { manifest, manifestPath, video } = await cut({ piece, root, env: env(), changes: "first", log: l => lines.push(l), now: () => new Date("2026-01-02T03:04:05Z") });
  const base = "small-piece_320x180_30fps_v001-sam";
  assert.deepEqual(readdirSync(join(piece, "renders")).sort(), [base + ".mp4", base + ".room.json", base + "_poster.png", base + "_sheet.png"]);
  assert.deepEqual(readdirSync(join(piece, "versions")), ["small-piece-v001.json"]);
  assert.equal(manifest.flashLimit, 3);
  assert.equal(manifest.version, 1);
  assert.equal(manifest.author, "sam");
  assert.equal(manifest.client, "northfield");
  assert.equal(manifest.changes, "first");
  assert.equal(manifest.createdAt, "2026-01-02T03:04:05.000Z");
  assert.equal(manifest.specs, "320x180, 30 fps, 1.00 s, H264");
  assert.equal(manifest.sha256, await sha256File(video));
  assert.equal(manifest.checkWarnings, 1);
  assert.equal(manifest.draft, undefined);
  assert.deepEqual(JSON.parse(readFileSync(manifestPath, "utf8")), manifest);
  assert.ok(lines.some(l => l.startsWith("WARNING lint fake_warning")));
  assert.ok(lines.at(-1).startsWith("ROOM "));
});

test("a second cut gets the next number and leaves the first untouched", { skip: NEEDS_FFMPEG }, async t => {
  const { root, piece } = project(t);
  const first = await cut({ piece, root, env: env(), log: quiet });
  const before = await sha256File(first.video);
  const second = await cut({ piece, root, env: env({ MOTION_AUTHOR: "alex" }), log: quiet });
  assert.equal(second.manifest.version, 2);
  assert.equal(second.manifest.video, "small-piece_320x180_30fps_v002-alex.mp4");
  assert.equal(await sha256File(first.video), before);
  assert.equal(readdirSync(join(piece, "renders")).filter(f => f.endsWith(".mp4")).length, 2);
});

test("deleting the renders does not hand a version number out again", { skip: NEEDS_FFMPEG }, async t => {
  const { root, piece } = project(t);
  await cut({ piece, root, env: env(), log: quiet });
  rmSync(join(piece, "renders"), { recursive: true });
  const again = await cut({ piece, root, env: env(), log: quiet });
  assert.equal(again.manifest.version, 2);
});

test("two cuts started at the same moment get different numbers and both files survive", { skip: NEEDS_FFMPEG }, async t => {
  const { root, piece } = project(t);
  const run = () => new Promise(done => { const c = spawn(process.execPath, [join(REPO, "tools/cut.mjs"), piece], { cwd: root, env: env({ FAKE_STALL: "300" }), stdio: "ignore" }); c.on("close", done); });
  assert.deepEqual(await Promise.all([run(), run(), run()]), [0, 0, 0]);
  const made = readdirSync(join(piece, "renders")).filter(f => f.endsWith(".mp4")).sort();
  assert.deepEqual(made, ["small-piece_320x180_30fps_v001-sam.mp4", "small-piece_320x180_30fps_v002-sam.mp4", "small-piece_320x180_30fps_v003-sam.mp4"]);
});

test("a failed render uses up its number", { skip: NEEDS_FFMPEG }, async t => {
  const { root, piece } = project(t);
  await assert.rejects(cut({ piece, root, env: env({ FAKE_RENDER: "fail" }), log: quiet }), /v001 stays used/);
  assert.equal((await cut({ piece, root, env: env(), log: quiet })).manifest.version, 2);
});

test("a fractional frame rate is kept in the name and the manifest", { skip: NEEDS_FFMPEG }, async t => {
  const { root, piece } = project(t, { fps: 29.97 });
  const { manifest } = await cut({ piece, root, env: env(), log: quiet });
  assert.equal(manifest.video, "small-piece_320x180_29.97fps_v001-sam.mp4");
  assert.equal(manifest.fps, 29.97);
  assert.match(manifest.specs, /^320x180, 29\.97 fps/);
});

test("the renderer runs on a copy, with update checks and telemetry turned off", { skip: NEEDS_FFMPEG }, async t => {
  const { root, piece } = project(t), record = join(tempDir(t), "run");
  await cut({ piece, root, env: env({ FAKE_RECORD: record }), log: quiet });
  for (const step of ["check", "render"]) {
    const seen = JSON.parse(readFileSync(`${record}.${step}.json`, "utf8"));
    assert.deepEqual(seen.env, RENDERER_ENV);
    assert.deepEqual(seen.env, { HYPERFRAMES_NO_UPDATE_CHECK: "1", HYPERFRAMES_NO_TELEMETRY: "1", DO_NOT_TRACK: "1" });
    assert.ok(!seen.cwd.includes("small-piece"), "the renderer must not run inside the piece folder");
    assert.equal(existsSync(seen.cwd), false, "the working copy is removed afterwards");
    assert.match(seen.index, /<style id="brand-fonts">/);
  }
  assert.ok(!JSON.parse(readFileSync(`${record}.render.json`, "utf8")).args.includes("--quiet"));
});

test("the working copy leaves out build output and another cut's temporary file", { skip: NEEDS_FFMPEG }, async t => {
  const { root, piece } = project(t), record = join(tempDir(t), "run");
  mkdirSync(join(piece, "renders")); mkdirSync(join(piece, "versions")); mkdirSync(join(piece, "assets"));
  writeFileSync(join(piece, ".index.html.4242.abc.tmp"), "half written by another cut");
  await cut({ piece, root, env: env({ FAKE_RECORD: record }), log: quiet });
  assert.deepEqual(JSON.parse(readFileSync(record + ".check.json", "utf8")).files, ["assets", "index.html", "piece.json", "tokens.css"]);
});

test("a run killed in the middle of a render leaves index.html exactly as it was", { skip: NEEDS_FFMPEG }, async t => {
  const { root, piece } = project(t), started = join(tempDir(t), "started");
  const html = '<!doctype html><html><head><title>two</title></head><body>\n<div id="intro" data-composition-id="intro" data-composition-src="a.html"></div>\n<div id="outro" data-composition-id="outro" data-composition-src="b.html"></div>\n</body></html>\n';
  writeFileSync(join(piece, "index.html"), html);
  spawnSync(process.execPath, [join(REPO, "tools/tokens.mjs"), "emit", piece], { cwd: root, env: env() });
  const before = readFileSync(join(piece, "index.html"), "utf8");
  // detached puts the cut and the renderer it starts in their own process group, so both can be killed together.
  const child = spawn(process.execPath, [join(REPO, "tools/cut.mjs"), piece, "outro"], { cwd: root, env: env({ FAKE_STALL: "600000", FAKE_STARTED: started }), stdio: "ignore", detached: true });
  const closed = new Promise(r => child.on("close", r));
  let exited = false; closed.then(() => { exited = true; });
  // This waits for another process to get as far as its render, which is wall-clock by nature. On a loaded machine
  // starting node three times can take many seconds, so the limit is two minutes, and the wait ends at once if the
  // cut exits early. The stand-in renderer then stalls until it is killed, so the kill always arrives mid-render.
  for (const until = Date.now() + 120000; !existsSync(started) && !exited && Date.now() < until;) await new Promise(r => setTimeout(r, 50));
  const reached = existsSync(started), work = reached ? readFileSync(started, "utf8") : null;
  const during = readFileSync(join(piece, "index.html"), "utf8");
  try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
  await closed;
  if (work && work.includes("motion-cut-")) rmSync(work, { recursive: true, force: true });   // the killed run cannot tidy up after itself
  assert.ok(reached, "the render never started");
  assert.equal(during, before, "index.html changed while rendering");
  assert.equal(readFileSync(join(piece, "index.html"), "utf8"), before);
  assert.doesNotMatch(before, /data-hidden/);
});

test("a composition with a font the renderer would swap or fetch is refused before anything renders", { skip: NEEDS_FFMPEG }, async t => {
  const { root, piece } = project(t), record = join(tempDir(t), "run");
  writeFileSync(join(piece, "index.html"), PAGE.replace('"Brand Sans"', '"Brand Sans", Helvetica, sans-serif'));
  await assert.rejects(cut({ piece, root, env: env({ FAKE_RECORD: record }), log: quiet }), e => e.code === 1 && /would swap or fetch a font[\s\S]*Helvetica has no @font-face[\s\S]*sans-serif is a generic name/.test(e.message));
  assert.equal(existsSync(record + ".check.json"), false);
  assert.equal(existsSync(join(piece, "renders")), false);
});

test("a render whose log shows a swapped or fetched font is thrown away", { skip: NEEDS_FFMPEG }, async t => {
  const { root, piece } = project(t), lines = [];
  await assert.rejects(cut({ piece, root, env: env({ FAKE_FONT: "1" }), log: l => lines.push(l) }), e => e.code === 3 && /swapped or fetched a font/.test(e.message));
  assert.ok(lines.some(l => /^RENDERER .*No deterministic font mapping/.test(l)), "the warning has to be shown, not filtered out");
  assert.deepEqual(readdirSync(join(piece, "renders")), []);
});

test("no author tag, no cut", { skip: NEEDS_FFMPEG }, async t => {
  const { root, piece } = project(t);
  await assert.rejects(cut({ piece, root, env: env({ MOTION_AUTHOR: "" }), log: quiet }), /No author tag/);
  assert.equal(existsSync(join(piece, "renders")), false);
});

test("unapproved tokens are refused unless the cut is marked as a draft", { skip: NEEDS_FFMPEG }, async t => {
  const { root, piece } = project(t);
  const tokensPath = join(root, "clients/northfield/motion.json"), tokens = JSON.parse(readFileSync(tokensPath, "utf8"));
  writeJson(tokensPath, { ...tokens, approved: null });
  await assert.rejects(cut({ piece, root, env: env(), log: quiet }), /has not been approved/);
  const lines = [];
  const { manifest } = await cut({ piece, root, env: env(), draft: true, log: l => lines.push(l) });
  assert.equal(manifest.draft, true);
  assert.ok(lines.some(l => /\(draft\)$/.test(l)));
});

test("a render that is not the size piece.json asks for is refused and leaves nothing behind", { skip: NEEDS_FFMPEG }, async t => {
  const { root, piece } = project(t);
  await assert.rejects(cut({ piece, root, env: env({ FAKE_SIZE: "640x360" }), log: quiet }), /the render is 640x360 at 30 fps, but piece\.json asks for 320x180/);
  assert.deepEqual(readdirSync(join(piece, "renders")), []);
});

test("a failed check stops before rendering, and a failed render leaves nothing behind", { skip: NEEDS_FFMPEG }, async t => {
  const { root, piece } = project(t);
  await assert.rejects(cut({ piece, root, env: env({ FAKE_CHECK: "fail" }), log: quiet }), e => e.code === 2 && /check failed: lint/.test(e.message));
  assert.equal(existsSync(join(piece, "renders")), false);
  await assert.rejects(cut({ piece, root, env: env({ FAKE_RENDER: "fail" }), log: quiet }), e => e.code === 3 && /render failed/.test(e.message));
  assert.deepEqual(readdirSync(join(piece, "renders")), []);
});

test("cutting rewrites tokens.css and the font block from the client file", { skip: NEEDS_FFMPEG }, async t => {
  const { root, piece } = project(t);
  await cut({ piece, root, env: env(), log: quiet });
  assert.match(readFileSync(join(piece, "tokens.css"), "utf8"), /--colour-accent: #D9622B;/);
  assert.match(readFileSync(join(piece, "index.html"), "utf8"), /<style id="brand-fonts">[\s\S]*local\("Helvetica Neue"\)/);
});

test("one scene of several is cut under its own name, and the renderer is shown only that scene", { skip: NEEDS_FFMPEG }, async t => {
  const { root, piece } = project(t), record = join(tempDir(t), "run");
  const html = '<!doctype html><html><head><title>two</title></head><body>\n<div id="intro" data-composition-id="intro" data-composition-src="a.html"></div>\n<div id="outro" data-composition-id="outro" data-composition-src="b.html"></div>\n</body></html>\n';
  writeFileSync(join(piece, "index.html"), html);
  const { manifest } = await cut({ piece, scene: "outro", root, env: env({ FAKE_RECORD: record }), log: quiet });
  assert.equal(manifest.video, "small-piece-outro_320x180_30fps_v001-sam.mp4");
  assert.match(JSON.parse(readFileSync(record + ".render.json", "utf8")).index, /id="intro"[^>]* data-hidden>/);
  assert.doesNotMatch(readFileSync(join(piece, "index.html"), "utf8"), /data-hidden/);
  await assert.rejects(cut({ piece, scene: "missing", root, env: env(), log: quiet }), /no host "missing"/);
});

test("a piece folder with a bad name or no index.html is refused", async t => {
  const { root } = project(t);
  mkdirSync(join(root, "pieces", "Bad Name"));
  await assert.rejects(cut({ piece: join(root, "pieces", "Bad Name"), root, env: env(), log: quiet }), /lowercase words joined by hyphens/);
  mkdirSync(join(root, "pieces", "empty"));
  assert.equal(existsSync(join(root, "pieces", "Bad Name", "versions")), false);
  await assert.rejects(cut({ piece: join(root, "pieces", "empty"), root, env: env(), log: quiet }), /no index\.html/);
});

test("the command line prints the ROOM line and uses the exit codes", { skip: NEEDS_FFMPEG }, t => {
  const { root, piece } = project(t);
  const run = (args, extra) => spawnSync(process.execPath, [join(REPO, "tools/cut.mjs"), ...args], { encoding: "utf8", cwd: root, env: env(extra) });
  const ok = run([piece, "--changes", "from the command line"]);
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /^cut small-piece v001 in \d+ s: 320x180, 30 fps, 1\.00 s, H264$/m);
  assert.match(ok.stdout, /^ROOM pieces\/small-piece\/renders\/small-piece_320x180_30fps_v001-sam\.room\.json$/m);
  assert.equal(run([piece], { FAKE_CHECK: "fail" }).status, 2);
  assert.equal(run([piece], { FAKE_RENDER: "fail" }).status, 3);
  assert.equal(run([]).status, 1);
  assert.equal(run([piece, "--nope"]).status, 1);
});

test("arguments", () => {
  assert.deepEqual(parseArgs(["pieces/x", "--changes", "tighter hold", "--offline"]), { piece: "pieces/x", scene: "main", changes: "tighter hold", draft: false, offline: true });
  assert.equal(parseArgs(["pieces/x", "end-card", "--draft"]).scene, "end-card");
  assert.throws(() => parseArgs(["pieces/x", "Bad Scene"]), /scene must be/);
  assert.throws(() => parseArgs(["a", "b", "c"]), /give one piece/);
  assert.throws(() => parseArgs(["pieces/x", "--changes"]), /needs text/);
});

test("the renderer is the pinned HyperFrames release unless a stand-in is named", () => {
  assert.deepEqual(rendererCommand({}, false).pre, ["--yes", `hyperframes@${HYPERFRAMES_PIN}`]);
  assert.deepEqual(rendererCommand({}, true).pre, ["--no-install", `hyperframes@${HYPERFRAMES_PIN}`]);
  assert.equal(rendererCommand({ MOTION_RENDERER: FAKE }).cmd, process.execPath);
});

test("the renderer's check report is reduced to failures and findings", () => {
  const r = readCheck('noise before {"lint":{"ok":false,"findings":[{"severity":"error","code":"e1","message":"bad"},{"severity":"info","code":"i1","message":"fyi"}]},"craft":{"ok":true,"findings":[{"severity":"warning","code":"w1","message":"hmm"}]},"_meta":{"version":"x"}} noise after');
  assert.deepEqual(r.failed, ["lint"]);
  assert.equal(r.warnings, 1);
  assert.deepEqual(r.findings.map(f => f.code), ["e1", "w1"]);
  assert.equal(readCheck("not json"), null);
});

test("the renderer's log is reduced to its warnings, and font trouble is singled out", () => {
  const log = readRenderLog('[INFO] fine\n[WARN] [Compiler] No deterministic font mapping for: Brand Sans\n[INFO] [Compiler] Fetched 11 font face(s) for "Inter" from Google Fonts (cached)\n[WARN] something else\n');
  assert.equal(log.warnings.length, 3);
  assert.equal(log.fontTrouble.length, 2);
  assert.deepEqual(readRenderLog("[INFO] all good\n100% Render complete").warnings, []);
});

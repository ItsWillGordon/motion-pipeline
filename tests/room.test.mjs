// The review room: what the page is given, how a decision is filed, and when a cut may be delivered.
import test from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { build, record, cutState, validateReview, reviewRecords } from "../tools/room.mjs";
import { cut } from "../tools/cut.mjs";
import { REPO, NEEDS_FFMPEG, demoProject, tempDir, cleanEnv, writeJson } from "./helpers.mjs";

const FAKE = join(REPO, "tests/fake-renderer.mjs"), QA = join(REPO, "skills/motion-qa/scripts/qa.mjs");
const env = () => cleanEnv({ MOTION_RENDERER: FAKE, MOTION_AUTHOR: "sam" });

async function projectWithCut(t, { qa = true, draft = false, qaArgs = [] } = {}) {
  const root = demoProject(t), piece = join(root, "pieces", "small-piece");
  mkdirSync(piece, { recursive: true });
  writeFileSync(join(piece, "index.html"), "<!doctype html><html><head><title>small</title></head><body></body></html>\n");
  if (draft) { const p = join(root, "clients/northfield/motion.json"); writeJson(p, { ...JSON.parse(readFileSync(p, "utf8")), approved: null }); }
  writeJson(join(piece, "piece.json"), { client: "northfield", width: 320, height: 180, fps: 30 });
  const made = await cut({ piece, root, env: env(), draft, log: () => {} });
  if (qa) assert.equal(spawnSync(process.execPath, [QA, made.video, "--write", ...qaArgs], { env: cleanEnv() }).status, 0);
  return { root, piece, ...made };
}
const review = (manifest, extra = {}) => ({ schema: 1, cut: manifest.video.replace(/\.mp4$/, ""), sha256: manifest.sha256, decision: "approved", by: "Robin", decidedAt: "2026-01-02T03:04:05.000Z", notes: [{ t: 0.5, text: "Hold a little longer" }], ...extra });
function saveReview(t, r) { const p = join(tempDir(t), "download.review.json"); writeJson(p, r); return p; }

test("a review has to name a cut, a hash, a decision, a person and a date", () => {
  const good = review({ video: "a_2x2_30fps_v001-s.mp4", sha256: "a".repeat(64) });
  assert.deepEqual(validateReview(good), []);
  assert.match(validateReview({ ...good, decision: "maybe" }).join(), /decision/);
  assert.match(validateReview({ ...good, by: " " }).join(), /by must name/);
  assert.match(validateReview({ ...good, cut: "../../etc/passwd" }).join(), /cut must be/);
  assert.match(validateReview({ ...good, sha256: "short" }).join(), /sha256/);
  assert.match(validateReview({ ...good, notes: [{ t: -1, text: "x" }] }).join(), /each note/);
  assert.match(validateReview({ ...good, notes: Array.from({ length: 501 }, () => ({ t: 0, text: "x" })) }).join(), /at most 500/);
  assert.deepEqual(validateReview([]), ["the review is not a JSON object"]);
});

test("a fresh cut with QA passed still needs a decision", { skip: NEEDS_FFMPEG }, async t => {
  const { manifestPath } = await projectWithCut(t);
  const s = await cutState(manifestPath);
  assert.equal(s.deliverable, false);
  assert.deepEqual(s.problems, ["no decision has been recorded"]);
});

test("an approval is filed beside the cut and then the cut may be delivered", { skip: NEEDS_FFMPEG }, async t => {
  const { root, manifest, manifestPath, piece } = await projectWithCut(t);
  const { out, review: saved } = await record(saveReview(t, review(manifest)), root);
  assert.equal(out, join(piece, "renders", manifest.video.replace(/\.mp4$/, ".review.json")));
  assert.equal(saved.by, "Robin");
  const s = await cutState(manifestPath);
  assert.equal(s.deliverable, true);
  assert.deepEqual(s.problems, []);
});

test("a draft cut cannot be approved, recorded as approved or delivered", { skip: NEEDS_FFMPEG }, async t => {
  const { root, manifest, manifestPath } = await projectWithCut(t, { draft: true });
  assert.equal(manifest.draft, true);
  await assert.rejects(record(saveReview(t, review(manifest)), root), /draft cut cannot be approved/);
  const s = await cutState(manifestPath);
  assert.equal(s.deliverable, false);
  assert.match(s.problems.join("\n"), /draft cut from motion tokens nobody approved/);
  // Even a hand-written approval beside the cut does not make a draft deliverable.
  writeJson(manifestPath.replace(/\.room\.json$/, ".review.json"), review(manifest));
  const forged = await cutState(manifestPath);
  assert.equal(forged.deliverable, false);
  assert.equal((await build(root)).cuts[0].draft, true);
  const cli = spawnSync(process.execPath, [join(REPO, "tools/room.mjs"), "approved", manifestPath], { encoding: "utf8", cwd: root, env: cleanEnv() });
  assert.equal(cli.status, 1);
  assert.match(cli.stdout, /^NO: this is a draft cut/);
});

test("a new decision is a new record, and the earlier one is never overwritten", { skip: NEEDS_FFMPEG }, async t => {
  const { root, manifest, manifestPath, piece } = await projectWithCut(t);
  const base = manifest.video.replace(/\.mp4$/, ""), dir = join(piece, "renders");
  const first = await record(saveReview(t, review(manifest, { decision: "changes", by: "Robin" })), root);
  const firstText = readFileSync(first.out, "utf8");
  assert.equal((await cutState(manifestPath)).deliverable, false);
  const second = await record(saveReview(t, review(manifest, { by: "Sasha" })), root);
  assert.notEqual(second.out, first.out);
  assert.deepEqual(reviewRecords(dir, base), [base + ".review.json", base + ".review-002.json"]);
  assert.equal(readFileSync(first.out, "utf8"), firstText);
  const s = await cutState(manifestPath);
  assert.equal(s.deliverable, true);
  assert.equal(s.review.by, "Sasha");
  await record(saveReview(t, review(manifest, { decision: "changes", by: "Robin" })), root);
  assert.deepEqual((await cutState(manifestPath)).problems, ["Robin asked for changes"]);
  assert.equal(reviewRecords(dir, base).length, 3);
});

test("QA options that differ from the defaults are carried into the room", { skip: NEEDS_FFMPEG }, async t => {
  const { root } = await projectWithCut(t, { qaArgs: ["--max-freeze", "5", "--black-level", "0.05"] });
  assert.deepEqual((await build(root)).cuts[0].qa.options, { "black-level": 0.05, "max-freeze": 5 });
  const plain = await projectWithCut(t);
  assert.deepEqual((await build(plain.root)).cuts[0].qa.options, {});
});

test("a request for changes is filed but the cut may not be delivered", { skip: NEEDS_FFMPEG }, async t => {
  const { root, manifest, manifestPath } = await projectWithCut(t);
  await record(saveReview(t, review(manifest, { decision: "changes" })), root);
  assert.deepEqual((await cutState(manifestPath)).problems, ["Robin asked for changes"]);
});

test("a cut cannot be approved before QA has passed on it", { skip: NEEDS_FFMPEG }, async t => {
  const { root, manifest } = await projectWithCut(t, { qa: false });
  await assert.rejects(record(saveReview(t, review(manifest)), root), /before QA passes/);
  await record(saveReview(t, review(manifest, { decision: "changes" })), root);
});

test("a cut cannot be approved while the licence gate fails", { skip: NEEDS_FFMPEG }, async t => {
  const { root, manifest, piece } = await projectWithCut(t);
  mkdirSync(join(piece, "assets")); writeFileSync(join(piece, "assets", "clip.mp4"), "x");
  await assert.rejects(record(saveReview(t, review(manifest)), root), /licence gate fails/);
});

test("a decision made on a different file is refused", { skip: NEEDS_FFMPEG }, async t => {
  const { root, manifest } = await projectWithCut(t);
  await assert.rejects(record(saveReview(t, review(manifest, { sha256: "b".repeat(64) })), root), /different file/);
  await assert.rejects(record(saveReview(t, review(manifest, { cut: "other_2x2_30fps_v001-s" })), root), /no cut named/);
});

test("changing the video after approval withdraws it", { skip: NEEDS_FFMPEG }, async t => {
  const { root, manifest, manifestPath, video } = await projectWithCut(t);
  await record(saveReview(t, review(manifest)), root);
  appendFileSync(video, "tampered");
  const s = await cutState(manifestPath);
  assert.equal(s.deliverable, false);
  assert.ok(s.problems.includes("the video file has changed since it was cut"));
  assert.ok(s.problems.includes("the QA report is for a different file"));
  assert.ok(s.problems.includes("the recorded decision is for a different file"));
});

test("building the room writes data.js with paths that stay inside the project", { skip: NEEDS_FFMPEG }, async t => {
  const { root, manifest } = await projectWithCut(t);
  const { cuts } = await build(root);
  assert.equal(cuts.length, 1);
  assert.equal(cuts[0].video, "../pieces/small-piece/renders/" + manifest.video);
  assert.equal(cuts[0].qa.verdict, "PASS");
  assert.ok(existsSync(join(root, "room", "index.html")));
  const js = readFileSync(join(root, "room", "data.js"), "utf8");
  assert.ok(js.startsWith("// Generated"));
  assert.ok(!js.includes(root), "data.js must not hold full paths");
});

test("text in a manifest cannot close the script that carries it", { skip: NEEDS_FFMPEG }, async t => {
  const { root, manifestPath, manifest } = await projectWithCut(t);
  writeJson(manifestPath, { ...manifest, changes: "</script><script>alert(1)</script>" });
  await build(root);
  const js = readFileSync(join(root, "room", "data.js"), "utf8");
  assert.ok(!js.includes("</script>"));
  assert.ok(js.includes("\\u003c/script>"));
});

test("a manifest that points outside its folder is ignored", { skip: NEEDS_FFMPEG }, async t => {
  const { root, manifestPath, manifest } = await projectWithCut(t);
  writeJson(manifestPath, { ...manifest, video: "../../../etc/hosts" });
  assert.equal((await cutState(manifestPath)).error, "the manifest could not be read");
  assert.equal((await build(root)).cuts.length, 0);
});

test("the room page loads nothing from the network and writes strings as text", () => {
  const html = readFileSync(join(REPO, "room/index.html"), "utf8");
  assert.doesNotMatch(html, /https?:\/\//);
  assert.doesNotMatch(html, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/);
  const csp = /Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  for (const part of ["default-src 'none'", "base-uri 'none'", "form-action 'none'"]) assert.ok(csp.includes(part), part);
  assert.match(html, /did not use the default limits/);
  assert.match(html, /cut\.draft/);
});

test("the command line reports status and answers the delivery question", { skip: NEEDS_FFMPEG }, async t => {
  const { root, manifest, manifestPath } = await projectWithCut(t);
  const run = (...args) => spawnSync(process.execPath, [join(REPO, "tools/room.mjs"), ...args], { encoding: "utf8", cwd: root, env: cleanEnv() });
  assert.match(run("build").stdout, /^room built with 1 cut\. Open room\/index\.html in a browser\.$/m);
  const no = run("approved", manifestPath);
  assert.equal(no.status, 1);
  assert.match(no.stdout, /^NO: no decision has been recorded$/m);
  assert.equal(run("record", saveReview(t, review(manifest))).status, 0);
  const yes = run("approved", manifestPath);
  assert.equal(yes.status, 0);
  assert.match(yes.stdout, /^YES: small-piece_320x180_30fps_v001-sam was approved by Robin on 2026-01-02/m);
  assert.match(run("status").stdout, /approved by Robin, may be delivered/);
  assert.equal(run().status, 2);
});

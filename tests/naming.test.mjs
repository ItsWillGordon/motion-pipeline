// Versioned-render naming and the manifest.
import test from "node:test";
import assert from "node:assert/strict";
import { cleanAuthor, isStem, cutBase, fpsLabel, parseCutName, nextVersion, showOnly, sheetLayout, buildManifest } from "../tools/lib/naming.mjs";

const cutArgs = { stem: "logo-sting", width: 1920, height: 1080, fps: 30, version: 2, author: "Sam" };

test("a cut name carries stem, size, frame rate, version and author", () => {
  assert.equal(cutBase(cutArgs), "logo-sting_1920x1080_30fps_v002-sam");
});

test("a cut name round-trips through the parser", () => {
  assert.deepEqual(parseCutName(cutBase(cutArgs) + ".mp4"), { stem: "logo-sting", width: 1920, height: 1080, fps: 30, version: 2, author: "sam", kind: "cut", ext: "mp4" });
  assert.equal(parseCutName("some/dir/logo-sting_1920x1080_30fps_v002-sam_poster.png").kind, "poster");
  assert.equal(parseCutName("logo-sting_1920x1080_30fps_v002-sam.room.json").ext, "room.json");
  assert.equal(parseCutName("notes.txt"), null);
  assert.equal(parseCutName("logo-sting_1920x1080_30fps_v2-sam.mp4"), null);
});

test("a fractional frame rate is written as it is, never rounded to a whole number", () => {
  assert.equal(fpsLabel(30), "30");
  assert.equal(fpsLabel(30000 / 1001), "29.97");
  assert.equal(fpsLabel(24000 / 1001), "23.98");
  assert.equal(cutBase({ ...cutArgs, fps: 30000 / 1001 }), "logo-sting_1920x1080_29.97fps_v002-sam");
  assert.equal(parseCutName("logo-sting_1920x1080_29.97fps_v002-sam.mp4").fps, 29.97);
  assert.equal(parseCutName("logo-sting_1920x1080_29.97fps_v002-sam.review-002.json").ext, "review-002.json");
  assert.throws(() => fpsLabel(0), /fps/);
  assert.throws(() => fpsLabel("30"), /fps/);
});

test("a cut without an author, or with a bad stem or number, is refused", () => {
  assert.throws(() => cutBase({ ...cutArgs, author: "" }), /author/);
  assert.throws(() => cutBase({ ...cutArgs, author: "!!!" }), /author/);
  assert.throws(() => cutBase({ ...cutArgs, stem: "Logo Sting" }), /stem/);
  assert.throws(() => cutBase({ ...cutArgs, stem: "../escape" }), /stem/);
  assert.throws(() => cutBase({ ...cutArgs, version: 0 }), /version/);
  assert.throws(() => cutBase({ ...cutArgs, width: 19.2 }), /width/);
});

test("the author tag keeps letters and digits only", () => {
  assert.equal(cleanAuthor("  Sam O'Neil-2 "), "samoneil2");
  assert.equal(cleanAuthor("../../etc"), "etc");
  assert.equal(cleanAuthor(null), "");
  assert.equal(cleanAuthor("x".repeat(100)).length, 32);
});

test("stems are lowercase words joined by hyphens", () => {
  for (const ok of ["a", "logo-sting", "piece2", "a-b-c"]) assert.equal(isStem(ok), true, ok);
  for (const bad of ["", "-a", "a-", "a--b", "A", "a_b", "a.b", "a b", "a/b", "x".repeat(65), 5]) assert.equal(isStem(bad), false, String(bad));
});

test("the next version counts every author, size and file kind for the stem", () => {
  const files = [
    "logo-sting_1920x1080_30fps_v001-sam.mp4",
    "logo-sting_1920x1080_30fps_v002-alex.mp4",
    "logo-sting_1080x1920_30fps_v003-sam.room.json",
    "logo-sting_1920x1080_30fps_v002-alex_poster.png",
    "logo-sting-intro_1920x1080_30fps_v009-sam.mp4",
    "other_1920x1080_30fps_v007-sam.mp4",
    "notes.txt",
  ];
  assert.equal(nextVersion(files, "logo-sting"), 4);
  assert.equal(nextVersion(files, "other"), 8);
  assert.equal(nextVersion(files, "new-piece"), 1);
  assert.equal(nextVersion([], "logo-sting"), 1);
});

test("a stem only ever matches itself", () => {
  assert.equal(nextVersion(["ab_1x1_1fps_v005-s.mp4"], "a-b"), 1);
});

test("versions past 999 keep counting", () => {
  assert.equal(nextVersion(["a_2x2_30fps_v999-s.mp4"], "a"), 1000);
  assert.equal(cutBase({ ...cutArgs, version: 1000 }), "logo-sting_1920x1080_30fps_v1000-sam");
  assert.equal(nextVersion(["a_2x2_30fps_v1000-s.mp4"], "a"), 1001);
});

const ROOT = `<body>
<div id="intro" data-composition-id="intro" data-composition-src="compositions/intro.html"></div>
<div id="outro" data-composition-id="outro" data-composition-src="compositions/outro.html" data-hidden></div>
</body>`;

test("showing one scene hides the others and unhides the wanted one", () => {
  const { hosts, html } = showOnly(ROOT, "outro");
  assert.deepEqual(hosts, ["intro", "outro"]);
  assert.match(html, /id="intro"[^>]* data-hidden>/);
  assert.doesNotMatch(html, /id="outro"[^>]* data-hidden/);
});

test("asking for a scene that is not there is an error, and main changes nothing", () => {
  assert.throws(() => showOnly(ROOT, "missing"), /no host "missing"/);
  assert.equal(showOnly(ROOT, "main").html, ROOT);
});

test("the contact sheet covers the whole cut", () => {
  assert.deepEqual(sheetLayout(5), { rate: 5, columns: 5, rows: 5 });
  assert.deepEqual(sheetLayout(0.1), { rate: 5, columns: 5, rows: 1 });
  const long = sheetLayout(30);
  assert.equal(long.rate, 2);
  assert.ok(long.rows * long.columns >= 30 * long.rate);
});

test("the manifest names files beside it and never holds a full path", () => {
  const m = buildManifest({ piece: "logo-sting", client: "northfield", ...cutArgs, duration: 5, codec: "h264", changes: "first cut", sha256: "a".repeat(64), renderer: { name: "hyperframes", version: "0.9.9", workers: 1 }, renderSeconds: 6, checkWarnings: 0, now: new Date("2026-01-02T03:04:05Z") });
  assert.equal(m.video, "logo-sting_1920x1080_30fps_v002-sam.mp4");
  assert.equal(m.poster, "logo-sting_1920x1080_30fps_v002-sam_poster.png");
  assert.equal(m.sheet, "logo-sting_1920x1080_30fps_v002-sam_sheet.png");
  assert.equal(m.specs, "1920x1080, 30 fps, 5.00 s, H264");
  assert.equal(m.createdAt, "2026-01-02T03:04:05.000Z");
  assert.equal(m.author, "sam");
  for (const v of Object.values(m)) if (typeof v === "string") assert.ok(!v.includes("/"), v);
});

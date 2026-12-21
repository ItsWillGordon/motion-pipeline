// The licence gate: everything a composition loads needs a cleared row, and nothing may load by URL.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { parseLicences, checkLicences, references, isRemote } from "../tools/licences.mjs";
import { REPO, tempDir, cleanEnv } from "./helpers.mjs";

const HEAD = "| Asset | Source | Licence | Commercial use | Attribution | Checked by | Date | Flag |\n|---|---|---|---|---|---|---|---|\n";
const row = (asset, commercial = "yes", flag = "V", licence = "Example Licence") => `| ${asset} | https://stock.example/item | ${licence} | ${commercial} | none | A. Person | 2026-01-15 | ${flag} |\n`;

// files: { "relative/path": "content" }
function piece(t, licences, files = {}) {
  const dir = tempDir(t);
  if (licences !== null) writeFileSync(join(dir, "LICENCES.md"), "# Licences\n\nSome prose.\n\n" + licences);
  for (const [rel, content] of Object.entries(files)) { mkdirSync(dirname(join(dir, rel)), { recursive: true }); writeFileSync(join(dir, rel), content); }
  return dir;
}
const problems = (t, licences, files) => checkLicences(piece(t, licences, files)).problems;

test("rows are read from the licence table", () => {
  const { rows, badTables } = parseLicences(HEAD + row("assets/a.mp4") + row("`assets/b.wav`", "no", "S"));
  assert.equal(rows.length, 2);
  assert.equal(rows[0].asset, "assets/a.mp4");
  assert.equal(rows[1]["commercial use"], "no");
  assert.deepEqual(badTables, []);
});

test("a table with a header the gate does not know fails; it is never read as zero rows", t => {
  const american = HEAD.replace("Licence", "License");
  assert.equal(parseLicences(american + row("assets/a.mp4")).rows.length, 0);
  assert.match(problems(t, american + row("assets/a.mp4"), {}).join("\n"), /table with columns the gate does not know/);
  assert.match(problems(t, "| Asset | Notes |\n|---|---|\n| a | b |\n", {}).join("\n"), /does not know/);
  assert.match(problems(t, HEAD.replace("| Flag |", "|") + "\n", {}).join("\n"), /does not know/);
});

test("a piece with nothing to license passes, with or without the file", t => {
  assert.equal(checkLicences(piece(t, HEAD)).ok, true);
  assert.equal(checkLicences(piece(t, null)).ok, true);
});

test("the demo piece passes with no outside assets", () => {
  const r = checkLicences(join(REPO, "pieces/northfield-logo-sting"));
  assert.deepEqual([r.ok, r.assets, r.rows, r.problems], [true, 0, 0, []]);
});

test("a file under assets/ with no row fails, however deep it sits", t => {
  const deep = "assets/a/b/c/d/e/f/g/h/i/j/k/deep.wav";
  const p = problems(t, HEAD + row("assets/a.mp4"), { "assets/a.mp4": "x", "assets/sfx/hit.wav": "x", [deep]: "x" });
  assert.deepEqual(p, [`${deep} has no row`, "assets/sfx/hit.wav has no row"]);
});

test("files with no LICENCES.md at all fail", t => {
  assert.deepEqual(problems(t, null, { "assets/a.mp4": "x" }), ["LICENCES.md is missing", "assets/a.mp4 has no row"]);
});

test("a file the composition loads from outside assets/ needs a row too", t => {
  const html = '<html><head><link rel="stylesheet" href="tokens.css"></head><body><img src="logo.svg"><video src="media/clip.mp4" poster="media/still.png"></video></body></html>';
  const files = { "index.html": html, "tokens.css": ":root{}", "logo.svg": "<svg/>", "media/clip.mp4": "x", "media/still.png": "x" };
  assert.deepEqual(problems(t, HEAD, files), ["logo.svg has no row", "media/clip.mp4 has no row", "media/still.png has no row"]);
  assert.deepEqual(problems(t, HEAD + row("logo.svg") + row("media/clip.mp4") + row("media/still.png"), files), []);
});

test("files named in CSS, in srcset and in scene hosts are found", t => {
  const html = '<style>@import "extra.css"; #a { background: url("bg.png"); } @font-face { font-family: X; src: url(fonts/x.woff2); }</style><img srcset="one.png 1x, two.png 2x"><div data-composition-src="compositions/intro.html"></div>';
  const p = problems(t, HEAD, { "index.html": html, "extra.css": "#b { background: url(deeper.jpg) }" });
  assert.deepEqual(p, ["bg.png has no row", "compositions/intro.html has no row", "deeper.jpg has no row", "extra.css has no row", "fonts/x.woff2 has no row", "one.png has no row", "two.png has no row"]);
});

test("anything loaded by URL fails: scripts, stylesheets, fonts, images, imports", t => {
  const html = '<script src="https://cdn.example/lib.min.js"></script><link href="//fonts.example/css?family=X" rel="stylesheet"><img src="http://img.example/a.png"><style>@import url(https://css.example/x.css); b { background: url(https://img.example/b.png); }</style>';
  const p = problems(t, HEAD, { "index.html": html }).join("\n");
  for (const host of ["cdn.example", "fonts.example", "img.example/a.png", "css.example", "img.example/b.png"]) assert.match(p, new RegExp(`index\\.html loads \\S*${host.replace(/[./]/g, "\\$&")}\\S* by URL`), host);
});

test("a remote URL in a stylesheet of the piece fails as well", t => {
  assert.match(problems(t, HEAD, { "index.html": "<html></html>", "style.css": '@import "https://css.example/x.css";' }).join("\n"), /style\.css loads https:\/\/css\.example\/x\.css by URL/);
});

test("data URLs and page anchors are not outside assets", t => {
  assert.deepEqual(problems(t, HEAD, { "index.html": '<img src="data:image/png;base64,AAAA"><a href="#top">x</a><svg><use href="#shape"/></svg>' }), []);
  assert.deepEqual(references('<img src="a.png"><a href="#x">'), ["a.png"]);
  assert.equal(isRemote("//cdn.example/x"), true);
  assert.equal(isRemote("assets/x.png"), false);
});

test("a file loaded from outside the piece fails", t => {
  assert.match(problems(t, HEAD, { "index.html": '<img src="../other-piece/assets/logo.png">' }).join("\n"), /from outside the piece/);
});

test("a symbolic link or a hidden file in the piece fails", { skip: process.platform === "win32" }, t => {
  const dir = piece(t, HEAD + row("assets/a.mp4") + row("assets/link.mp4"), { "assets/a.mp4": "x", "assets/.hidden.mp4": "x" });
  symlinkSync(join(dir, "assets/a.mp4"), join(dir, "assets/link.mp4"));
  symlinkSync(tempDir(t), join(dir, "linked-folder"));
  assert.deepEqual(checkLicences(dir).problems, ["assets/.hidden.mp4 is a hidden file", "assets/link.mp4 is a symbolic link", "linked-folder is a symbolic link"]);
});

test("build output inside the piece is not read as input", t => {
  assert.deepEqual(problems(t, HEAD, { "index.html": "<html></html>", "renders/x.mp4": "x", "versions/x-v001.json": "{}", ".hyperframes/state.json": "{}", "handoff/v001/masters/x.mp4": "x" }), []);
});

test("a row fails when commercial use is not yes, the flag is not V or no licence is named", t => {
  const p = r => problems(t, HEAD + r, {}).join("\n");
  assert.match(p(row("assets/a.mp4", "unclear")), /commercial use is "unclear"/);
  assert.match(p(row("assets/a.mp4", "yes", "S")), /flag is S/);
  assert.match(p(row("assets/a.mp4", "yes", "U")), /flag is U/);
  assert.match(p(row("assets/a.mp4", "yes", "V", "")), /no licence named/);
  assert.equal(p(row("Font: Example Sans", "yes", "v")), "");
});

test("the command exits 0 on a pass, 1 on a fail and 2 without a folder", t => {
  const run = (...args) => spawnSync(process.execPath, [join(REPO, "tools/licences.mjs"), ...args], { encoding: "utf8", env: cleanEnv() });
  const ok = run("check", piece(t, HEAD + row("assets/a.mp4"), { "assets/a.mp4": "x" }));
  assert.equal(ok.status, 0);
  assert.match(ok.stdout, /^PASS: 1 file that needs a row, 1 licence row$/m);
  const bad = run("check", piece(t, HEAD, { "assets/a.mp4": "x" }));
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /FAIL assets\/a\.mp4 has no row/);
  assert.equal(run("check", join(tempDir(t), "missing")).status, 2);
});

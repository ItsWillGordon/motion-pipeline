// Motion tokens: validation, the generated tokens.css and the demo piece staying in step with its client.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { validateTokens, validEasing, tokensCss, loadPiece, STYLE_SLOT, fontBlock, inlineFonts, fontProblems, emitTokens, compositionFiles, isReplaceTemp } from "../tools/tokens.mjs";
import { REPO, demoProject, writeJson } from "./helpers.mjs";

const read = p => JSON.parse(readFileSync(join(REPO, p), "utf8"));
const good = () => read("clients/northfield/motion.json");

test("the template and the demo client are valid", () => {
  assert.deepEqual(validateTokens(read("clients/_template/motion.json")), []);
  assert.deepEqual(validateTokens(good()), []);
});

test("the template is not approved and the demo client is", () => {
  assert.equal(read("clients/_template/motion.json").approved, null);
  assert.equal(typeof good().approved.by, "string");
});

test("each kind of bad value is named", () => {
  const cases = [
    [t => { t.colour.accent = "orange"; }, /colour\.accent/],
    [t => { t.duration.slow = 0; }, /duration\.slow/],
    [t => { t.duration.slow = 1.5; }, /duration\.slow/],
    [t => { t.easing.enter = "cubic-bezier(2, 0, 0, 1)"; }, /easing\.enter/],
    [t => { t.easing.enter = "ease-out; background: url(x)"; }, /easing\.enter/],
    [t => { t.distance.long = 3; }, /distance\.long/],
    [t => { t.type.faces = [{ weight: 400, local: ['Arial"); } body { x: url("'] }]; }, /type\.faces/],
    [t => { t.type.faces = []; }, /type\.faces/],
    [t => { t.styles = ["wobble"]; }, /styles/],
    [t => { t.a11y.flashesPerSecondMax = 4; }, /flashesPerSecondMax/],
    [t => { t.client = "Not A Slug"; }, /client/],
    [t => { t.approved = "yes"; }, /approved/],
    [t => { t.fps = 0; }, /fps/],
    [t => { t.schema = 2; }, /schema/],
    [t => { t.duration = { "bad name": 100 }; }, /not a valid token name/],
  ];
  for (const [mutate, pattern] of cases) {
    const t = good(); mutate(t);
    assert.match(validateTokens(t).join("\n"), pattern);
  }
  assert.deepEqual(validateTokens(null), ["the file is not a JSON object"]);
});

test("easing accepts linear and cubic-bezier with x from 0 to 1", () => {
  assert.equal(validEasing("linear"), true);
  assert.equal(validEasing("cubic-bezier(0.42, 0, 0.58, 1)"), true);
  assert.equal(validEasing("cubic-bezier(0.3, -0.5, 0.7, 1.5)"), true);
  assert.equal(validEasing("cubic-bezier(-0.1, 0, 1, 1)"), false);
  assert.equal(validEasing("ease"), false);
});

test("the styles slot matches the placeholder skill", () => {
  const skill = readFileSync(join(REPO, "skills/motion-styles/SKILL.md"), "utf8");
  for (const s of STYLE_SLOT) assert.ok(skill.includes("| `" + s + "` |"), s);
});

test("tokens.css carries every token as a custom property", () => {
  const css = tokensCss(good());
  assert.match(css, /--colour-accent: #D9622B;/);
  assert.match(css, /--duration-slow: 600ms;/);
  assert.match(css, /--easing-exit: cubic-bezier\(0\.42, 0, 1, 1\);/);
  assert.match(css, /--distance-long: 0\.1;/);
  assert.match(css, /--stagger: 80ms;/);
  assert.doesNotMatch(css, /@font-face/);
});

test("the font block declares each weight from fonts on the machine only", () => {
  const block = fontBlock(good());
  assert.match(block, /^<style id="brand-fonts">/);
  assert.match(block, /@font-face \{ font-family: "Brand Sans"; font-weight: 700; src: local\("Helvetica Neue Bold"\), local\("Arial Bold"\)/);
  assert.doesNotMatch(block, /url\(|https?:/);
});

test("the font block is added to a composition once and replaced after that", () => {
  const once = inlineFonts("<html><head><title>x</title></head><body></body></html>", good());
  assert.equal(once.match(/<style id="brand-fonts">/g).length, 1);
  assert.ok(once.indexOf("brand-fonts") < once.indexOf("</head>"));
  const other = good(); other.type.faces = [{ weight: 400, local: ["Arial"] }];
  const twice = inlineFonts(once, other);
  assert.equal(twice.match(/<style id="brand-fonts">/g).length, 1);
  assert.doesNotMatch(twice, /Helvetica/);
  assert.throws(() => inlineFonts("<div>no head</div>", good()), /no <\/head>/);
});

test("a composition whose families all have a local face in the HTML has no font problems", () => {
  const html = `<head>${fontBlock(good())}<style>#root { font-family: "Brand Sans"; } b { font: 700 40px/1.2 "Brand Sans"; } i { font-family: inherit; }</style></head>`;
  assert.deepEqual(fontProblems(html, [":root { --x: 1; }"]), []);
});

test("each way a font could be swapped or fetched is named", () => {
  const face = fontBlock(good()), p = (html, css = []) => fontProblems(html, css).join("\n");
  assert.match(p(`<style>#root { font-family: "Brand Sans"; }</style>`), /Brand Sans has no @font-face/);                       // declared nowhere
  assert.match(p(`<style>#root { font-family: "Brand Sans"; }</style>`, [face]), /Brand Sans has no @font-face/);               // declared only in a stylesheet
  assert.match(p(`<style>#root { font-family: "Brand Sans"; }</style>`, ['@font-face { font-family: "Brand Sans"; src: local("Arial"); }']), /linked stylesheet declares @font-face/);
  assert.match(p(`${face}<style>#root { font-family: "Brand Sans", Helvetica, sans-serif; }</style>`), /Helvetica has no @font-face[\s\S]*sans-serif is a generic name/);
  assert.match(p(`${face}<p style="font: 14px Georgia">x</p>`), /Georgia has no @font-face/);
  assert.match(p(`${face}<style>b { font-family: var(--face); }</style>`), /cannot be checked/);
  assert.match(p(`<style>@font-face { font-family: "Web"; src: url(assets/web.woff2); } b { font-family: "Web"; }</style>`), /only local\(\) sources are allowed/);
  assert.match(p(`${face}<script>el.style.fontFamily = "Inter";</script>`), /a script sets a font/);
});

test("the demo composition has no font problems, and it would have with its faces only in tokens.css", () => {
  const html = readFileSync(join(REPO, "pieces/northfield-logo-sting/index.html"), "utf8");
  assert.deepEqual(fontProblems(html, [readFileSync(join(REPO, "pieces/northfield-logo-sting/tokens.css"), "utf8")]), []);
  const without = html.replace(/<style id="brand-fonts">[\s\S]*?<\/style>/, "");
  assert.match(fontProblems(without, [fontBlock(good())]).join("\n"), /Brand Sans has no @font-face/);
});

test("the demo piece's committed tokens.css and font block match its client file", () => {
  const { tokens } = loadPiece(join(REPO, "pieces/northfield-logo-sting"), REPO);
  assert.deepEqual(emitTokens(join(REPO, "pieces/northfield-logo-sting"), tokens, true), []);
});

test("emitting writes what is out of date and says which files changed", t => {
  const root = demoProject(t), piece = join(root, "pieces/northfield-logo-sting");
  const { tokens } = loadPiece(piece, root);
  assert.deepEqual(emitTokens(piece, tokens), []);
  tokens.colour.accent = "#112233"; tokens.type.faces = [{ weight: 400, local: ["Arial"] }];
  assert.deepEqual(emitTokens(piece, tokens, true), ["tokens.css", "index.html"]);
  assert.deepEqual(emitTokens(piece, tokens), ["tokens.css", "index.html"]);
  assert.match(readFileSync(join(piece, "tokens.css"), "utf8"), /#112233/);
  assert.deepEqual(emitTokens(piece, tokens, true), []);
});

test("the demo composition uses tokens for its colours and loads nothing from the network", () => {
  const html = readFileSync(join(REPO, "pieces/northfield-logo-sting/index.html"), "utf8");
  assert.doesNotMatch(html.replace(/<!--[\s\S]*?-->/g, ""), /#[0-9A-Fa-f]{6}\b/);
  assert.doesNotMatch(html, /https?:\/\//);
  assert.doesNotMatch(html, /Date\.now|Math\.random|setTimeout|setInterval|requestAnimationFrame/);
});

test("tokens.css and the composition are replaced in one step, never written in place", t => {
  // Two cuts started together both rewrite these files. Written in place, one cut could read the other's file while
  // it was empty. A rename gives the file a new inode, which is what this checks; an in-place write keeps the old one.
  const root = demoProject(t), piece = join(root, "pieces/northfield-logo-sting");
  const { tokens } = loadPiece(piece, root);
  const inode = f => statSync(join(piece, f)).ino, before = { css: inode("tokens.css"), html: inode("index.html") };
  tokens.colour.accent = "#445566"; tokens.type.faces = [{ weight: 400, local: ["Arial"] }];
  assert.deepEqual(emitTokens(piece, tokens), ["tokens.css", "index.html"]);
  assert.notEqual(inode("tokens.css"), before.css);
  assert.notEqual(inode("index.html"), before.html);
  assert.deepEqual(readdirSync(piece).filter(f => f.endsWith(".tmp")), []);
});

test("another cut's temporary file is never taken for a composition", t => {
  const root = demoProject(t), piece = join(root, "pieces/northfield-logo-sting");
  writeFileSync(join(piece, ".index.html.123.abc.tmp"), "half");
  assert.deepEqual(compositionFiles(piece), ["index.html"]);
  assert.equal(isReplaceTemp(".index.html.123.abc.tmp"), true);
  assert.equal(isReplaceTemp("index.html"), false);
  assert.equal(isReplaceTemp("notes.tmp"), false);
});

test("a piece with a missing or mismatched client is refused", t => {
  const root = demoProject(t), piece = join(root, "pieces/northfield-logo-sting");
  writeJson(join(piece, "piece.json"), { client: "nobody", width: 320, height: 180, fps: 30 });
  assert.throws(() => loadPiece(piece, root), /no motion tokens for client "nobody"/);
  writeJson(join(piece, "piece.json"), { client: "../northfield", width: 320, height: 180, fps: 30 });
  assert.throws(() => loadPiece(piece, root), /lowercase slug/);
  writeJson(join(piece, "piece.json"), { client: "northfield", width: 0, height: 180, fps: 30 });
  assert.throws(() => loadPiece(piece, root), /width/);
  writeJson(join(piece, "piece.json"), { client: "northfield", width: 320, height: 180, fps: "30" });
  assert.throws(() => loadPiece(piece, root), /fps/);
  writeJson(join(piece, "piece.json"), { client: "northfield", width: 320, height: 180, fps: 29.97 });
  assert.equal(loadPiece(piece, root).piece.fps, 29.97);
});

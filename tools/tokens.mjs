#!/usr/bin/env node
// Motion tokens: validate a client's motion.json and write a piece's tokens.css from it.
// usage: node tools/tokens.mjs check <clients/slug/motion.json>   validate and print the approval state
//        node tools/tokens.mjs emit <piece-dir>                   write <piece-dir>/tokens.css from the piece's client
//        node tools/tokens.mjs emit <piece-dir> --check           exit 1 when tokens.css is missing or out of date
// A composition reads its colours, durations, easings and distances from tokens.css, so it never carries its own numbers.
import { existsSync, readFileSync, writeFileSync, readdirSync, lstatSync, renameSync, rmSync } from "node:fs";
import { join, resolve, relative, sep, dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { isStem } from "./lib/naming.mjs";
import { projectRoot } from "./config.mjs";

export const STYLE_SLOT = ["fade", "slide", "scale"];   // the placeholder entries of the motion-styles slot
const HEX = /^#[0-9A-Fa-f]{6}$/;
const FACE = /^[A-Za-z0-9][A-Za-z0-9 .-]{0,63}$/;
const BEZIER = /^cubic-bezier\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\)$/;
const NAME = /^[a-z][a-z0-9-]{0,31}$/;

export function validEasing(value) {
  if (value === "linear") return true;
  const m = BEZIER.exec(String(value));
  if (!m) return false;
  const [x1, , x2] = m.slice(1).map(Number);
  return m.slice(1).every(n => Number.isFinite(Number(n))) && x1 >= 0 && x1 <= 1 && x2 >= 0 && x2 <= 1;
}

// Returns a list of problems. An empty list means the file can be used.
export function validateTokens(t) {
  const problems = [], bad = m => problems.push(m);
  const obj = v => v && typeof v === "object" && !Array.isArray(v);
  if (!obj(t)) return ["the file is not a JSON object"];
  if (t.schema !== 1) bad("schema must be 1");
  if (!isStem(t.client)) bad("client must be a lowercase slug such as acme-co");
  if (typeof t.name !== "string" || !t.name.trim() || /[<>]/.test(t.name)) bad("name must be plain text");
  if (t.approved !== null && !(obj(t.approved) && typeof t.approved.by === "string" && t.approved.by.trim() && /^\d{4}-\d{2}-\d{2}$/.test(t.approved.date || ""))) bad('approved must be null or { "by": "...", "date": "YYYY-MM-DD" }');
  for (const k of ["ground", "light", "accent"]) if (!HEX.test(t.colour?.[k] ?? "")) bad(`colour.${k} must be a six digit hex colour`);
  const faceOk = f => obj(f) && Number.isInteger(f.weight) && f.weight >= 100 && f.weight <= 900
    && Array.isArray(f.local) && f.local.length > 0 && f.local.every(n => typeof n === "string" && FACE.test(n));
  if (!Array.isArray(t.type?.faces) || !t.type.faces.length || !t.type.faces.every(faceOk)) bad('type.faces must list at least one { "weight": 100 to 900, "local": [font names installed on the machine] }');
  for (const group of ["duration", "easing", "distance"]) {
    if (!obj(t[group]) || !Object.keys(t[group]).length) { bad(`${group} must have at least one entry`); continue; }
    for (const [k, v] of Object.entries(t[group])) {
      if (!NAME.test(k)) bad(`${group}.${k} is not a valid token name`);
      else if (group === "duration" && !(Number.isInteger(v) && v > 0 && v <= 60000)) bad(`duration.${k} must be whole milliseconds from 1 to 60000`);
      else if (group === "easing" && !validEasing(v)) bad(`easing.${k} must be "linear" or a cubic-bezier with x values from 0 to 1`);
      else if (group === "distance" && !(typeof v === "number" && v > 0 && v <= 1)) bad(`distance.${k} must be a fraction of the short side, above 0 and at most 1`);
    }
  }
  if (!(Number.isInteger(t.stagger) && t.stagger >= 0 && t.stagger <= 5000)) bad("stagger must be whole milliseconds from 0 to 5000");
  if (!(Number.isInteger(t.hold?.minimum) && t.hold.minimum >= 0)) bad("hold.minimum must be whole milliseconds");
  if (!(Number.isInteger(t.fps) && t.fps >= 1 && t.fps <= 120)) bad("fps must be a whole number from 1 to 120");
  if (!Array.isArray(t.styles) || !t.styles.length || !t.styles.every(s => STYLE_SLOT.includes(s))) bad(`styles must be chosen from the styles slot: ${STYLE_SLOT.join(", ")}`);
  const flashes = t.a11y?.flashesPerSecondMax;
  if (!(Number.isInteger(flashes) && flashes >= 0 && flashes <= 3)) bad("a11y.flashesPerSecondMax must be 0 to 3 (a client file can tighten the flash limit, never loosen it)");
  if (!["crossfade", "static"].includes(t.a11y?.reducedMotion)) bad('a11y.reducedMotion must be "crossfade" or "static"');
  return problems;
}

export function tokensCss(t) {
  const lines = [
    `/* Generated from clients/${t.client}/motion.json by tools/tokens.mjs. Edit the client file, then run: node tools/tokens.mjs emit <piece-dir> */`,
    ":root {",
    ...Object.entries(t.colour).map(([k, v]) => `  --colour-${k}: ${v.toUpperCase()};`),
    ...Object.entries(t.duration).map(([k, v]) => `  --duration-${k}: ${v}ms;`),
    ...Object.entries(t.easing).map(([k, v]) => `  --easing-${k}: ${v};`),
    ...Object.entries(t.distance).map(([k, v]) => `  --distance-${k}: ${v};`),
    `  --stagger: ${t.stagger}ms;`,
    `  --hold-minimum: ${t.hold.minimum}ms;`,
    "}",
  ];
  return lines.join("\n") + "\n";
}

export const FONT_FAMILY = "Brand Sans";
const FONT_BLOCK = /<style id="brand-fonts">[\s\S]*?<\/style>/;

// The <style> element that declares the brand face from fonts already on the machine. local() sources only.
export function fontBlock(t) {
  return ['<style id="brand-fonts">', "  /* Written by tools/tokens.mjs from the client's motion tokens. Fonts installed on this machine only. */",
    ...t.type.faces.map(f => `  @font-face { font-family: "${FONT_FAMILY}"; font-weight: ${f.weight}; src: ${f.local.map(n => `local("${n}")`).join(", ")}; }`),
    "</style>"].join("\n");
}

// Put the font block into a composition: replace the one that is there, or add one at the end of <head>.
export function inlineFonts(html, t) {
  const block = fontBlock(t);
  if (FONT_BLOCK.test(html)) return html.replace(FONT_BLOCK, () => block);
  if (!/<\/head>/i.test(html)) throw new Error("the composition has no </head> to put the font block before");
  return html.replace(/<\/head>/i, () => block + "\n</head>");
}

const GENERIC = new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-serif", "ui-sans-serif", "ui-monospace", "ui-rounded", "math", "emoji", "fangsong"]);
const KEYWORD = new Set(["inherit", "initial", "unset", "revert", "revert-layer"]);
// A family name without its quotes. Anything after a closing quote (the end of a style attribute, say) is dropped.
const unquote = name => { const t = name.trim(), q = /^(["'])(.*?)\1/.exec(t); return (q ? q[2] : t.split(/["']/)[0]).trim(); };

// Why a composition might make the renderer swap or fetch a font. `html` is the composition, `cssTexts` the local
// stylesheets it links. Every family that is used has to be declared in the HTML itself with local() sources only.
export function fontProblems(html, cssTexts = []) {
  const problems = [], declared = new Set();
  for (const m of html.matchAll(/@font-face\s*\{([^}]*)\}/gi)) {
    const family = /font-family\s*:\s*([^;}]+)/i.exec(m[1]), src = /src\s*:\s*([^;}]+)/i.exec(m[1]);
    if (!family || !src) continue;
    const sources = src[1].split(",").map(x => x.trim()).filter(Boolean);
    if (sources.length && sources.every(x => /^local\(\s*(?:"[^"]+"|'[^']+'|[^)]+)\s*\)$/i.test(x))) declared.add(unquote(family[1]).toLowerCase());
    else problems.push(`the @font-face for ${unquote(family[1])} loads a file or a URL; only local() sources are allowed`);
  }
  for (const css of cssTexts) if (/@font-face/i.test(css)) problems.push("a linked stylesheet declares @font-face; the renderer only reads the ones written in the HTML");
  const used = new Set(), scan = text => {
    const body = text.replace(/@font-face\s*\{[^}]*\}/gi, "");
    for (const m of body.matchAll(/font-family\s*:\s*([^;}"<]+(?:"[^"]*"[^;}"<]*)*)/gi)) for (const f of m[1].split(",")) used.add(unquote(f));
    for (const m of body.matchAll(/(?:^|[;{\s"'])font\s*:\s*([^;}<]+)/gi)) {
      const families = /\d*\.?\d+(?:px|pt|em|rem|%|vh|vw|vmin|vmax|ex|ch|cm|mm|in|pc)(?:\s*\/\s*[\w.%]+)?\s+(.+)$/i.exec(m[1].trim());
      if (families) for (const f of families[1].split(",")) used.add(unquote(f)); else used.add(unquote(m[1]));
    }
    if (/\.style\.fontFamily|style\.font\s*=/.test(body)) problems.push("a script sets a font; set fonts in CSS so they can be checked");
  };
  scan(html); for (const css of cssTexts) scan(css);
  for (const f of used) {
    const key = f.toLowerCase();
    if (!f || KEYWORD.has(key) || declared.has(key)) continue;
    if (key.startsWith("var(")) problems.push(`font-family ${f} cannot be checked; name the family`);
    else if (GENERIC.has(key)) problems.push(`font-family ${f} is a generic name the renderer may swap or fetch; use the declared brand family only`);
    else problems.push(`font-family ${f} has no @font-face with local() sources in the HTML`);
  }
  return problems;
}

// The .html files of a piece, leaving out build output.
export function compositionFiles(pieceDir, dir = pieceDir, out = []) {
  for (const name of readdirSync(dir).sort()) {
    if (name.startsWith(".") || (dir === pieceDir && ["renders", "deliver", "handoff", "versions", "node_modules"].includes(name))) continue;
    const p = join(dir, name);
    let st; try { st = lstatSync(p); } catch (e) { if (e.code === "ENOENT") continue; throw e; }   // gone since it was listed
    if (st.isDirectory()) compositionFiles(pieceDir, p, out);
    else if (st.isFile() && /\.html?$/i.test(name)) out.push(relative(pieceDir, p).split(sep).join("/"));
  }
  return out;
}

// Replace a file in one step: write a temporary file beside it, then rename it over the old one. Two cuts started
// at the same moment both rewrite these files, and with a plain write one of them could read the other's file
// while it was empty or half written. With a rename a reader sees the whole old file or the whole new one.
// The temporary file is hidden and ends in .tmp. It exists for an instant, so anything that lists the piece folder
// has to skip it or cope with it being gone a moment later (see isReplaceTemp).
export const isReplaceTemp = name => /^\..+\.tmp$/.test(name);
function replaceFile(path, text) {
  const tmp = join(dirname(path), `.${basename(path)}.${process.pid}.${Date.now().toString(36)}.tmp`);
  try { writeFileSync(tmp, text, { flag: "wx" }); renameSync(tmp, path); }
  catch (e) { rmSync(tmp, { force: true }); throw e; }
}

// Write tokens.css and the font block of every composition. With check = true nothing is written and the
// names of the files that are out of date are returned.
export function emitTokens(pieceDir, tokens, check = false) {
  const stale = [], put = (rel, text) => {
    const p = join(pieceDir, rel), same = existsSync(p) && readFileSync(p, "utf8") === text;
    if (!same) { stale.push(rel); if (!check) replaceFile(p, text); }
  };
  put("tokens.css", tokensCss(tokens));
  for (const rel of compositionFiles(pieceDir)) put(rel, inlineFonts(readFileSync(join(pieceDir, rel), "utf8"), tokens));
  return stale;
}

// A piece names its client in piece.json. Returns { piece, tokens, tokensPath }.
export function loadPiece(pieceDir, root = projectRoot()) {
  const metaPath = join(pieceDir, "piece.json");
  if (!existsSync(metaPath)) throw new Error(`${metaPath} is missing. It names the piece's client, size and frame rate.`);
  const piece = JSON.parse(readFileSync(metaPath, "utf8"));
  if (!isStem(piece.client)) throw new Error("piece.json: client must be a lowercase slug");
  for (const k of ["width", "height"]) if (!(Number.isInteger(piece[k]) && piece[k] > 0)) throw new Error(`piece.json: ${k} must be a whole number above zero`);
  if (!(typeof piece.fps === "number" && piece.fps > 0 && piece.fps <= 240)) throw new Error("piece.json: fps must be a number above zero, such as 30 or 29.97");
  const tokensPath = join(root, "clients", piece.client, "motion.json");
  if (!existsSync(tokensPath)) throw new Error(`no motion tokens for client "${piece.client}" (looked for clients/${piece.client}/motion.json under ${root})`);
  const tokens = JSON.parse(readFileSync(tokensPath, "utf8"));
  const problems = validateTokens(tokens);
  if (problems.length) throw new Error(`clients/${piece.client}/motion.json is not valid:\n  ` + problems.join("\n  "));
  if (tokens.client !== piece.client) throw new Error(`clients/${piece.client}/motion.json says client "${tokens.client}"`);
  return { piece, tokens, tokensPath };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, target, flag] = process.argv.slice(2);
  try {
    if (cmd === "check" && target) {
      const t = JSON.parse(readFileSync(target, "utf8")), problems = validateTokens(t);
      if (problems.length) { console.error(`${target} is not valid:\n  ` + problems.join("\n  ")); process.exit(1); }
      console.log(`${target} is valid. ${t.approved ? `Approved by ${t.approved.by} on ${t.approved.date}.` : "Not approved yet: cuts from it are refused unless --draft is given."}`);
    } else if (cmd === "emit" && target) {
      const { tokens } = loadPiece(resolve(target));
      const stale = emitTokens(resolve(target), tokens, flag === "--check");
      if (flag === "--check") {
        console.log(stale.length ? `out of date: ${stale.join(", ")}. Run tools/tokens.mjs emit` : "tokens.css and the font blocks are up to date");
        process.exit(stale.length ? 1 : 0);
      }
      console.log(stale.length ? `wrote ${stale.map(f => join(target, f)).join(", ")}` : "nothing to change");
    } else { console.error("usage: tokens.mjs check <motion.json> | emit <piece-dir> [--check]"); process.exit(2); }
  } catch (e) { console.error(e.message); process.exit(1); }
}

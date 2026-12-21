#!/usr/bin/env node
// Cut the next version of a piece and write the manifest the review room reads.
// usage: node tools/cut.mjs <piece-dir> [scene] [--changes "what changed"] [--draft] [--offline]
//   scene      a host id in the piece's index.html when it mounts several scenes; leave out (or "main") for one scene
//   --draft    allow a cut from motion tokens nobody has approved yet; a draft cut can never be approved or delivered
//   --offline  use the HyperFrames CLI from the local npx cache and never ask npm for it
// In order: reads piece.json and the client's motion tokens, rewrites tokens.css and the font blocks, refuses a
// composition whose fonts the renderer would have to swap or fetch, claims the next version number, copies the piece
// to a temporary folder, runs the renderer's own check and a one-worker render there, measures the file, then writes
// the cut, a poster, a contact sheet and <name>.room.json. A version number is never reused and a file is never
// overwritten. The piece folder itself is not edited during the render, so a killed run leaves it as it was.
// Exit codes: 1 usage or setup, 2 the renderer's check failed, 3 the render failed.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, readdirSync, mkdirSync, mkdtempSync, linkSync, copyFileSync, cpSync, rmSync, realpathSync } from "node:fs";
import { join, resolve, basename, relative } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { loadConfig, projectRoot } from "./config.mjs";
import { loadPiece, emitTokens, fontProblems, compositionFiles, isReplaceTemp } from "./tokens.mjs";
import { cutBase, showOnly, sheetLayout, buildManifest, isStem } from "./lib/naming.mjs";
import { claimVersion } from "./lib/versions.mjs";
import { FFMPEG, LOCAL_ONLY, run, probe, sha256File } from "./lib/ff.mjs";

export const HYPERFRAMES_PIN = "0.9.9";   // the HyperFrames release this was last rendered with
const RENDER_TIMEOUT_MS = 30 * 60 * 1000;
const NOT_COPIED = new Set(["renders", "deliver", "handoff", "versions", "node_modules", ".hyperframes"]);
// What this sets for the renderer, a third-party tool: no update check and no telemetry.
export const RENDERER_ENV = { HYPERFRAMES_NO_UPDATE_CHECK: "1", HYPERFRAMES_NO_TELEMETRY: "1", DO_NOT_TRACK: "1" };
// Lines the renderer prints when it could not use a font as declared.
const FONT_TROUBLE = /No deterministic font mapping|Fetched \d+ font face|from Google Fonts/i;

class CutError extends Error { constructor(code, message) { super(message); this.code = code; } }

// MOTION_RENDERER names a Node script that takes the same "check" and "render" arguments as the HyperFrames CLI.
// The tests use it to stand in for HyperFrames.
export function rendererCommand(env = process.env, offline = false) {
  if (env.MOTION_RENDERER) return { cmd: process.execPath, pre: [resolve(env.MOTION_RENDERER)], name: basename(env.MOTION_RENDERER), version: null };
  return { cmd: "npx", pre: [offline ? "--no-install" : "--yes", `hyperframes@${HYPERFRAMES_PIN}`], name: "hyperframes", version: HYPERFRAMES_PIN };
}

export function parseArgs(argv) {
  const out = { piece: null, scene: "main", changes: "", draft: false, offline: false };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--draft") out.draft = true;
    else if (a === "--offline") out.offline = true;
    else if (a === "--changes") { if (argv[i + 1] === undefined) throw new CutError(1, "--changes needs text"); out.changes = argv[++i]; }
    else if (a.startsWith("--")) throw new CutError(1, `unknown option ${a}`);
    else rest.push(a);
  }
  if (rest.length < 1 || rest.length > 2) throw new CutError(1, "give one piece folder and at most one scene");
  out.piece = rest[0];
  if (rest[1]) out.scene = rest[1];
  if (out.scene !== "main" && !isStem(out.scene)) throw new CutError(1, "scene must be a lowercase id such as intro or end-card");
  return out;
}

// Pull the errors and warnings out of the renderer's `check --json` report.
export function readCheck(stdout) {
  let report = null;
  try { report = JSON.parse(stdout.slice(stdout.indexOf("{"), stdout.lastIndexOf("}") + 1)); } catch { return null; }
  const findings = [], failed = [];
  for (const [section, v] of Object.entries(report)) {
    if (!v || typeof v !== "object") continue;
    if (v.ok === false) failed.push(section);
    for (const f of Array.isArray(v.findings) ? v.findings : []) {
      if (f.severity === "warning" || f.severity === "error") findings.push({ section, severity: f.severity, code: String(f.code || ""), message: String(f.message || "").slice(0, 160) });
    }
  }
  return { failed, findings, warnings: findings.filter(f => f.severity === "warning").length };
}

// The warning lines in the renderer's output, and whether any of them is about fonts.
export function readRenderLog(text) {
  const warnings = String(text).split("\n").map(l => l.trim()).filter(l => /\[WARN\]|Browser:ERROR|Error:/.test(l) || FONT_TROUBLE.test(l));
  return { warnings, fontTrouble: warnings.filter(l => FONT_TROUBLE.test(l)) };
}

// Every composition in the piece, checked for fonts the renderer would swap or fetch.
export function pieceFontProblems(pieceDir) {
  const css = readdirSync(pieceDir).filter(f => f.endsWith(".css")).map(f => readFileSync(join(pieceDir, f), "utf8"));
  return compositionFiles(pieceDir).flatMap(rel => fontProblems(readFileSync(join(pieceDir, rel), "utf8"), css).map(p => `${rel}: ${p}`));
}

export async function cut({ piece: pieceArg, scene = "main", changes = "", draft = false, offline = false, root = projectRoot(), env = process.env, log = console.log, now = () => new Date() }) {
  const piece = resolve(pieceArg), pieceName = basename(piece);
  if (!isStem(pieceName)) throw new CutError(1, `the piece folder name must be lowercase words joined by hyphens, got "${pieceName}"`);
  if (!existsSync(join(piece, "index.html"))) throw new CutError(1, `${pieceArg} has no index.html`);

  const cfg = loadConfig(root, env);
  if (!cfg.author) throw new CutError(1, `No author tag. Every cut carries the name of the person who made it. Run: node tools/config.mjs set author <name>${cfg.sharedAuthorIgnored ? " (the author in the shared motion.config.json is ignored because this folder is synced)" : ""}`);

  let loaded;
  try { loaded = loadPiece(piece, root); } catch (e) { throw new CutError(1, e.message); }
  const { piece: meta, tokens } = loaded;
  if (!tokens.approved && !draft) throw new CutError(1, `clients/${tokens.client}/motion.json has not been approved. Have a person approve it, or pass --draft for a cut that is marked as a draft and cannot be delivered.`);
  try { emitTokens(piece, tokens); } catch (e) { throw new CutError(1, e.message); }
  const fonts = pieceFontProblems(piece);
  if (fonts.length) throw new CutError(1, "The renderer would swap or fetch a font. Nothing was rendered.\n  " + fonts.join("\n  "));

  let shown;
  try { shown = showOnly(readFileSync(join(piece, "index.html"), "utf8"), scene); } catch (e) { throw new CutError(1, e.message); }

  const renderer = rendererCommand(env, offline);
  const out = join(piece, "renders");
  const stem = scene === "main" ? pieceName : `${pieceName}-${scene}`;
  // The render works on a copy, so nothing in the piece folder changes while it runs.
  const work = mkdtempSync(join(tmpdir(), "motion-cut-"));
  const hf = args => spawnSync(renderer.cmd, [...renderer.pre, ...args], { cwd: work, env: { ...env, ...RENDERER_ENV }, encoding: "utf8", timeout: RENDER_TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
  try {
    // Build output is not copied, and neither is the temporary file another cut may be writing at this moment.
    cpSync(piece, work, { recursive: true, filter: src => { const rel = relative(piece, src).split(/[\\/]/); return !NOT_COPIED.has(rel[0]) && !isReplaceTemp(rel.at(-1)); } });
    if (shown.hosts.length > 1) writeFileSync(join(work, "index.html"), shown.html);

    const chk = hf(["check", "--json"]);
    if (chk.error) throw new CutError(3, `could not start the renderer (${renderer.cmd}): ${chk.error.message}`);
    const report = readCheck(chk.stdout || "");
    if (report) {
      for (const f of report.findings) log(`${f.severity.toUpperCase()} ${f.section} ${f.code}: ${f.message}`);
      if (report.failed.length) throw new CutError(2, `check failed: ${report.failed.join(", ")}. Fix the errors above, then cut again.`);
    } else if (chk.status !== 0) throw new CutError(2, "check failed and printed no report: " + ((chk.stderr || "").trim().split("\n").pop() || `exit ${chk.status}`));
    else log("check printed no JSON report; continuing");

    // The number is taken before the render. If the render fails, the number stays used.
    mkdirSync(out, { recursive: true });
    const version = claimVersion(piece, stem, { author: cfg.author, renders: readdirSync(out), now: now() });
    const partial = join(work, "cut.mp4");
    const t0 = Date.now();
    const r = hf(["render", "--workers", "1", "--fps", String(meta.fps), "-o", partial]);
    const renderLog = readRenderLog((r.stdout || "") + "\n" + (r.stderr || ""));
    for (const l of renderLog.warnings.slice(0, 10)) log(`RENDERER ${l.slice(0, 300)}`);
    if (r.status !== 0 || !existsSync(partial)) throw new CutError(3, `render failed (v${String(version).padStart(3, "0")} stays used):\n` + ((r.stderr || r.stdout || r.error?.message || "").trim().split("\n").slice(-8).join("\n")));
    if (renderLog.fontTrouble.length) throw new CutError(3, "the renderer swapped or fetched a font, so this cut is not what the tokens describe. Nothing was kept.");

    // The file name states what was measured, and the measurement has to match what the piece asked for.
    const p = probe(partial), v = p.video;
    const fps = Math.round((p.fps || 0) * 100) / 100;
    if (!v || v.width !== meta.width || v.height !== meta.height || Math.abs(fps - meta.fps) > 0.011) {
      throw new CutError(3, `the render is ${v ? `${v.width}x${v.height} at ${fps} fps` : "not a video"}, but piece.json asks for ${meta.width}x${meta.height} at ${meta.fps} fps`);
    }
    const base = cutBase({ stem, width: v.width, height: v.height, fps, version, author: cfg.author }), mp4 = join(out, base + ".mp4");
    // A hard link fails when the name is taken, so an existing cut can never be replaced. Copy where links are not supported.
    try { linkSync(partial, mp4); }
    catch (e) { if (e.code === "EEXIST") throw new CutError(3, `${base}.mp4 already exists; nothing was overwritten`); copyFileSync(partial, mp4, 1); }

    const poster = join(out, base + "_poster.png"), sheet = join(out, base + "_sheet.png");
    const posterAt = Number.isFinite(meta.posterAt) && meta.posterAt >= 0 && meta.posterAt < p.duration ? meta.posterAt : Math.max(0, p.duration - 0.2);
    run(FFMPEG, ["-n", "-v", "error", ...LOCAL_ONLY, "-ss", String(posterAt), "-i", mp4, "-frames:v", "1", poster]);
    const { rate, columns, rows } = sheetLayout(p.duration);
    run(FFMPEG, ["-n", "-v", "error", ...LOCAL_ONLY, "-i", mp4, "-vf", `fps=${rate},scale=480:-2,tile=${columns}x${rows}:padding=4:margin=4`, "-frames:v", "1", sheet]);

    const manifest = buildManifest({
      piece: pieceName, client: tokens.client, stem, version, author: cfg.author,
      width: v.width, height: v.height, fps, duration: Math.round(p.duration * 1000) / 1000, codec: v.codec_name,
      changes, sha256: await sha256File(mp4),
      renderer: { name: renderer.name, version: renderer.version, workers: 1 },
      renderSeconds: Math.round((Date.now() - t0) / 1000), checkWarnings: report ? report.warnings : null, now: now(),
    });
    manifest.flashLimit = tokens.a11y.flashesPerSecondMax;
    if (!tokens.approved) manifest.draft = true;
    const manifestPath = join(out, base + ".room.json");
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", { flag: "wx" });
    log(`cut ${stem} v${String(version).padStart(3, "0")} in ${manifest.renderSeconds} s: ${manifest.specs}${manifest.draft ? " (draft)" : ""}`);
    const rel = relative(realpathSync(root), realpathSync(manifestPath));
    log(`ROOM ${rel.startsWith("..") ? manifestPath : rel}`);
    return { manifest, manifestPath, video: mp4 };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await cut(parseArgs(process.argv.slice(2))); }
  catch (e) {
    console.error(e.message);
    if (e.code === 1 && /option|give one piece|scene must/.test(e.message)) console.error('usage: cut.mjs <piece-dir> [scene] [--changes "text"] [--draft] [--offline]');
    process.exit(Number.isInteger(e.code) ? e.code : 3);
  }
}

#!/usr/bin/env node
// The review room: a static local page where a person watches a cut, leaves timed notes and decides.
// usage: node tools/room.mjs build                    write room/data.js (and room/index.html) for every cut in pieces/
//        node tools/room.mjs status                   one line per cut: QA, licences, decision
//        node tools/room.mjs record <review.json>     file a decision the page exported, beside its cut
//        node tools/room.mjs approved <x.room.json>   exit 0 only when that cut may be delivered
// A cut may be delivered when it is not a draft, its file still matches the manifest, QA passed on that exact file,
// the licence gate passes, and a named person approved that exact file. Nothing here uploads or sends anything.
// These files are records, not locks: anyone who can write to the folder can write one. What ties an approval to
// a video is the SHA-256 inside it, so a changed file is no longer approved.
import { existsSync, readFileSync, writeFileSync, readdirSync, mkdirSync, copyFileSync, statSync } from "node:fs";
import { join, resolve, dirname, basename, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { projectRoot } from "./config.mjs";
import { parseCutName } from "./lib/naming.mjs";
import { sha256File } from "./lib/ff.mjs";
import { checkLicences } from "./licences.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const MAX_REVIEW_BYTES = 1024 * 1024, MAX_NOTES = 500;
const readJson = p => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };

// Decisions are kept, never replaced: <cut>.review.json first, then <cut>.review-002.json and so on. The last one stands.
export function reviewRecords(dir, base) {
  const first = base + ".review.json", more = new RegExp("^" + base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\.review-(\\d{3,})\\.json$");
  return readdirSync(dir).map(f => f === first ? [1, f] : (more.exec(f) ? [+more.exec(f)[1], f] : null)).filter(Boolean).sort((a, b) => a[0] - b[0]).map(x => x[1]);
}

export function validateReview(r) {
  const problems = [];
  if (!r || typeof r !== "object" || Array.isArray(r)) return ["the review is not a JSON object"];
  if (r.schema !== 1) problems.push("schema must be 1");
  if (typeof r.cut !== "string" || !parseCutName(r.cut + ".mp4")) problems.push("cut must be a cut name such as piece_1920x1080_30fps_v001-name");
  if (!/^[0-9a-f]{64}$/.test(r.sha256 || "")) problems.push("sha256 must be the 64 character hash from the manifest");
  if (!["approved", "changes"].includes(r.decision)) problems.push('decision must be "approved" or "changes"');
  if (typeof r.by !== "string" || !r.by.trim() || r.by.length > 80) problems.push("by must name the person who decided");
  if (typeof r.decidedAt !== "string" || Number.isNaN(Date.parse(r.decidedAt))) problems.push("decidedAt must be a date");
  if (!Array.isArray(r.notes) || r.notes.length > MAX_NOTES) problems.push(`notes must be a list of at most ${MAX_NOTES}`);
  else for (const n of r.notes) {
    if (!n || typeof n.t !== "number" || !(n.t >= 0) || typeof n.text !== "string" || !n.text.trim() || n.text.length > 2000) { problems.push("each note needs a time in seconds and some text"); break; }
  }
  return problems;
}

// Everything known about one cut, read from the files beside its manifest.
export async function cutState(manifestPath) {
  const dir = dirname(manifestPath), manifest = readJson(manifestPath);
  if (!manifest || typeof manifest.video !== "string" || basename(manifest.video) !== manifest.video || !parseCutName(manifest.video)) return { manifestPath, error: "the manifest could not be read" };
  const base = manifest.video.replace(/\.mp4$/, ""), video = join(dir, manifest.video);
  const state = { manifestPath, base, manifest, dir, video, problems: [], qa: null, review: null, licences: checkLicences(dirname(dir)), deliverable: false };
  if (manifest.draft) state.problems.push("this is a draft cut from motion tokens nobody approved; it can be reviewed, never approved or delivered");
  if (!existsSync(video)) { state.problems.push("the video file is missing"); return state; }
  state.sha256 = await sha256File(video);
  if (state.sha256 !== manifest.sha256) state.problems.push("the video file has changed since it was cut");
  const qa = readJson(join(dir, base + ".qa.json"));
  state.qa = qa && qa.sha256 === state.sha256 && Array.isArray(qa.gates) ? qa : null;
  if (!qa) state.problems.push("QA has not been run with --write");
  else if (!state.qa) state.problems.push("the QA report is for a different file");
  else if (qa.verdict !== "PASS") state.problems.push(`QA failed (${(qa.failed || []).join(", ")})`);
  if (!state.licences.ok) state.problems.push("the licence gate fails: " + state.licences.problems.slice(0, 2).join("; "));
  const records = reviewRecords(dir, base);
  state.records = records.length;
  const review = records.length ? readJson(join(dir, records.at(-1))) : null;
  state.review = review && validateReview(review).length === 0 && review.sha256 === state.sha256 ? review : null;
  if (!records.length) state.problems.push("no decision has been recorded");
  else if (!state.review) state.problems.push("the recorded decision is for a different file");
  else if (review.decision !== "approved") state.problems.push(`${review.by} asked for changes`);
  state.deliverable = state.problems.length === 0;
  return state;
}

export function findManifests(root) {
  const out = [], pieces = join(root, "pieces");
  if (!existsSync(pieces)) return out;
  for (const p of readdirSync(pieces).sort()) {
    const renders = join(pieces, p, "renders");
    if (!existsSync(renders) || !statSync(renders).isDirectory()) continue;
    for (const f of readdirSync(renders).sort()) if (f.endsWith(".room.json") && !f.startsWith(".")) out.push(join(renders, f));
  }
  return out;
}

export async function build(root = projectRoot()) {
  const roomDir = join(root, "room"), cuts = [];
  for (const m of findManifests(root)) {
    const s = await cutState(m);
    if (s.error) continue;
    const rel = f => relative(roomDir, join(s.dir, basename(String(f)))).split(sep).join("/");
    cuts.push({
      base: s.base, ...s.manifest, video: rel(s.manifest.video), poster: rel(s.manifest.poster), sheet: rel(s.manifest.sheet),
      fileMatches: s.sha256 === s.manifest.sha256,
      draft: !!s.manifest.draft,
      qa: s.qa ? { verdict: s.qa.verdict, options: s.qa.options || {}, gates: s.qa.gates.map(g => ({ name: g.name, result: g.result, measured: g.measured })), notChecked: s.qa.notChecked } : null,
      licences: { ok: s.licences.ok, problems: s.licences.problems },
      review: s.review, problems: s.problems,
    });
  }
  cuts.sort((a, b) => String(a.piece).localeCompare(String(b.piece)) || b.version - a.version);
  mkdirSync(roomDir, { recursive: true });
  const page = join(HERE, "..", "room", "index.html"), target = join(roomDir, "index.html");
  if (resolve(page) !== resolve(target)) copyFileSync(page, target);
  const json = JSON.stringify({ schema: 1, cuts }, null, 1).replace(/[\u2028\u2029<]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
  writeFileSync(join(roomDir, "data.js"), `// Generated by tools/room.mjs build. Not committed.\nwindow.ROOM_DATA = ${json};\n`);
  return { cuts, page: target };
}

export async function record(reviewPath, root = projectRoot()) {
  if (statSync(reviewPath).size > MAX_REVIEW_BYTES) throw new Error("the review file is larger than 1 MB");
  const review = readJson(reviewPath), problems = validateReview(review);
  if (problems.length) throw new Error("the review file is not valid:\n  " + problems.join("\n  "));
  const manifestPath = findManifests(root).find(m => basename(m) === review.cut + ".room.json");
  if (!manifestPath) throw new Error(`no cut named ${review.cut} under pieces/`);
  const s = await cutState(manifestPath);
  if (s.error) throw new Error(s.error);
  if (s.sha256 !== review.sha256) throw new Error("the decision was made on a different file than the one on disk; build the room again and review the current cut");
  if (review.decision === "approved" && s.manifest.draft) throw new Error("a draft cut cannot be approved: its motion tokens were never approved. Approve the tokens and cut again.");
  if (review.decision === "approved" && !(s.qa && s.qa.verdict === "PASS")) throw new Error("a cut cannot be approved before QA passes on it");
  if (review.decision === "approved" && !s.licences.ok) throw new Error("a cut cannot be approved while the licence gate fails");
  const clean = { schema: 1, cut: review.cut, sha256: review.sha256, decision: review.decision, by: review.by.trim(), decidedAt: review.decidedAt,
    notes: review.notes.map(n => ({ t: Math.round(n.t * 1000) / 1000, text: n.text.trim() })).sort((a, b) => a.t - b.t) };
  // A new decision is a new record. An earlier one is never overwritten.
  for (let n = s.records + 1; n < s.records + 100; n++) {
    const out = join(s.dir, n === 1 ? `${review.cut}.review.json` : `${review.cut}.review-${String(n).padStart(3, "0")}.json`);
    try { writeFileSync(out, JSON.stringify(clean, null, 2) + "\n", { flag: "wx" }); return { out, review: clean }; }
    catch (e) { if (e.code !== "EEXIST") throw e; }
  }
  throw new Error("could not file the decision");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, arg] = process.argv.slice(2), root = projectRoot();
  try {
    if (cmd === "build") {
      const { cuts, page } = await build(root);
      console.log(`room built with ${cuts.length} cut${cuts.length === 1 ? "" : "s"}. Open ${relative(process.cwd(), page) || page} in a browser.`);
    } else if (cmd === "status") {
      const all = findManifests(root);
      if (!all.length) console.log("no cuts yet");
      for (const m of all) {
        const s = await cutState(m);
        console.log(s.error ? `${basename(m)}: ${s.error}` : `${s.base}: ${s.deliverable ? "approved by " + s.review.by + ", may be delivered" : s.problems.join("; ")}`);
      }
    } else if (cmd === "record" && arg) {
      const { out, review } = await record(resolve(arg), root);
      console.log(`recorded "${review.decision}" by ${review.by} with ${review.notes.length} note${review.notes.length === 1 ? "" : "s"} in ${relative(process.cwd(), out) || out}`);
    } else if (cmd === "approved" && arg) {
      const s = await cutState(resolve(arg));
      if (s.error) { console.log("NO: " + s.error); process.exit(1); }
      if (!s.deliverable) { console.log("NO: " + s.problems.join("; ")); process.exit(1); }
      console.log(`YES: ${s.base} was approved by ${s.review.by} on ${s.review.decidedAt.slice(0, 10)}, QA passed and the licence gate passes`);
    } else { console.error("usage: room.mjs build | status | record <review.json> | approved <x.room.json>"); process.exit(2); }
  } catch (e) { console.error(e.message); process.exit(1); }
}

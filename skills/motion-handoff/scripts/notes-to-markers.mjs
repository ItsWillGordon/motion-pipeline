#!/usr/bin/env node
// Turn the notes in a recorded review into a marker CSV for an editing app (columns: timecode, name, comment, colour).
// usage: node notes-to-markers.mjs <x.review.json> --fps 30 > markers.csv
// Timecode is non-drop-frame HH:MM:SS:FF counted at the whole frame rate. Check the import in the target app.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function timecode(seconds, fps) {
  const rate = Math.max(1, Math.round(fps)), frames = Math.round(seconds * rate), pad = n => String(n).padStart(2, "0");
  const s = Math.floor(frames / rate);
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}:${pad(frames % rate)}`;
}

// Quote every text cell, and keep spreadsheet apps from reading a cell as a formula.
export function cell(value) {
  let s = String(value ?? "").replace(/\s+/g, " ").trim();
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}

export function markersCsv(review, fps) {
  const notes = [...(review.notes || [])].filter(n => typeof n.t === "number" && n.t >= 0).sort((a, b) => a.t - b.t);
  const colour = review.decision === "approved" ? "green" : "red";
  return ["timecode,name,comment,colour", ...notes.map(n => [timecode(n.t, fps), cell(review.by || "note"), cell(n.text), colour].join(","))].join("\n") + "\n";
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), i = a.indexOf("--fps"), fps = i > -1 ? Number(a[i + 1]) : 30;
  const file = a.find((x, k) => !x.startsWith("--") && a[k - 1] !== "--fps");
  if (!file || !(fps > 0 && fps <= 240)) { console.error("usage: notes-to-markers.mjs <x.review.json> --fps 30"); process.exit(2); }
  try { process.stdout.write(markersCsv(JSON.parse(readFileSync(file, "utf8")), fps)); }
  catch (e) { console.error("could not read the review: " + e.message); process.exit(1); }
}

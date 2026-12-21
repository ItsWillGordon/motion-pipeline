// Captions gate: reads an SRT file and checks line length, line count, reading speed and timing order.
import { readFileSync } from "node:fs";

export const CAPTION_DEFAULTS = { maxChars: 42, maxLines: 2, maxCps: 20 };

const TIME = /^(\d{2,}):(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(\d{2,}):(\d{2}):(\d{2})[,.](\d{3})/;
const seconds = (h, m, s, ms) => +h * 3600 + +m * 60 + +s + +ms / 1000;

export function parseSrt(text) {
  const cues = [];
  const blocks = String(text).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split("\n").filter(l => l.trim() !== "");
    const at = lines.findIndex(l => TIME.test(l));
    if (at === -1) continue;
    const m = TIME.exec(lines[at]);
    cues.push({
      index: cues.length + 1,
      start: seconds(m[1], m[2], m[3], m[4]),
      end: seconds(m[5], m[6], m[7], m[8]),
      lines: lines.slice(at + 1).map(l => l.replace(/<[^>]*>/g, "").replace(/\{\\[^}]*\}/g, "").trim()),
    });
  }
  return cues;
}

export function checkCaptions(cues, { maxChars, maxLines, maxCps } = CAPTION_DEFAULTS, videoDuration = null) {
  const problems = [];
  let longest = 0, fastest = 0, mostLines = 0, prevEnd = -Infinity;
  for (const c of cues) {
    const span = c.end - c.start;
    if (!(span > 0)) { problems.push(`cue ${c.index} ends at or before its start`); continue; }
    if (c.start < prevEnd - 0.001) problems.push(`cue ${c.index} starts before the previous cue ends`);
    prevEnd = c.end;
    mostLines = Math.max(mostLines, c.lines.length);
    if (c.lines.length > maxLines) problems.push(`cue ${c.index} has ${c.lines.length} lines (limit ${maxLines})`);
    if (c.lines.length === 0) problems.push(`cue ${c.index} has no text`);
    for (const line of c.lines) {
      longest = Math.max(longest, line.length);
      if (line.length > maxChars) problems.push(`cue ${c.index} has a ${line.length} character line (limit ${maxChars})`);
    }
    const cps = c.lines.join(" ").length / span;
    fastest = Math.max(fastest, cps);
    if (cps > maxCps + 1e-9) problems.push(`cue ${c.index} reads at ${cps.toFixed(1)} characters a second (limit ${maxCps})`);
    if (videoDuration != null && c.end > videoDuration + 0.05) problems.push(`cue ${c.index} ends after the video does`);
  }
  if (!cues.length) problems.push("no cues found in the file");
  return { problems, longest, fastest, mostLines };
}

export function captionsGate(srtPath, options = {}, videoDuration = null) {
  const limits = { ...CAPTION_DEFAULTS, ...options };
  const cues = parseSrt(readFileSync(srtPath, "utf8"));
  const r = checkCaptions(cues, limits, videoDuration);
  return {
    id: "captions", name: "Caption limits",
    result: r.problems.length ? "fail" : "pass",
    measured: `${cues.length} cues, longest line ${r.longest} characters, most lines ${r.mostLines}, fastest ${r.fastest.toFixed(1)} characters a second`
      + (r.problems.length ? `; ${r.problems.slice(0, 3).join("; ")}${r.problems.length > 3 ? `; and ${r.problems.length - 3} more` : ""}` : ""),
    data: { cues: cues.length, ...r, limits },
  };
}

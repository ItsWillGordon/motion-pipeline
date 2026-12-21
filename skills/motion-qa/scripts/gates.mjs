// The ffmpeg-backed gates: spec, black frames, frozen frames, loudness and determinism.
// Each gate returns { id, name, result: "pass" | "fail" | "not run", measured, data }.
import { openSync, readSync, closeSync, fstatSync, realpathSync } from "node:fs";
import { FFMPEG, LOCAL_ONLY, run, probe } from "../../../tools/lib/ff.mjs";

export const DEFAULTS = {
  codec: "h264", pixFmt: "yuv420p", colour: "bt709",
  maxBlack: 0.1,        // seconds of black picture that fails the gate
  blackLevel: 0.03,     // a pixel this dark or darker counts as black (0 is video black, 1 is white). About #070707
  maxFreeze: 2.0,       // seconds of unchanged picture that fails the gate
  freezeNoise: -70,     // dB. Rendered graphics have no camera noise, so this is tighter than ffmpeg's -60 dB default
  loudnessTarget: -16,  // LUFS integrated
  loudnessTolerance: 1, // LU either side of the target
  truePeakMax: -1,      // dBTP
};

// Order of the top-level boxes in an MP4 or MOV file. "Fast start" means moov comes before mdat.
export function boxOrder(file, limit = 64) {
  const fd = openSync(file, "r"), size = fstatSync(fd).size, head = Buffer.alloc(16), order = [];
  try {
    let pos = 0;
    while (pos + 8 <= size && order.length < limit) {
      if (readSync(fd, head, 0, 16, pos) < 8) break;
      let len = head.readUInt32BE(0);
      const type = head.toString("latin1", 4, 8);
      if (!/^[\x20-\x7e]{4}$/.test(type)) break;
      order.push(type);
      if (len === 1) len = Number(head.readBigUInt64BE(8));
      else if (len === 0) break;                              // box runs to the end of the file
      if (len < 8) break;
      pos += len;
    }
  } finally { closeSync(fd); }
  return order;
}

export function isFastStart(order) {
  const moov = order.indexOf("moov"), mdat = order.indexOf("mdat");
  return moov !== -1 && (mdat === -1 || moov < mdat);
}

// expect: { width, height, fps } or null when the brief gives no size.
export function specGate(file, expect = null, options = {}) {
  const o = { ...DEFAULTS, ...options };
  const p = probe(file), v = p.video;
  if (!v) return { id: "spec", name: "Spec", result: "fail", measured: "no video stream", data: {} };
  const problems = [];
  const fps = p.fps ? Math.round(p.fps * 1000) / 1000 : null;
  if (v.codec_name !== o.codec) problems.push(`codec is ${v.codec_name}, expected ${o.codec}`);
  if (v.pix_fmt !== o.pixFmt) problems.push(`pixel format is ${v.pix_fmt}, expected ${o.pixFmt}`);
  for (const tag of ["color_space", "color_primaries", "color_transfer"]) {
    if (v[tag] !== o.colour) problems.push(`${tag} is ${v[tag] || "untagged"}, expected ${o.colour}`);
  }
  if (v.width % 2 || v.height % 2) problems.push(`size ${v.width}x${v.height} is not even`);
  if (expect) {
    if (v.width !== expect.width || v.height !== expect.height) problems.push(`size is ${v.width}x${v.height}, expected ${expect.width}x${expect.height}`);
    if (expect.fps && Math.abs(fps - expect.fps) > 0.01) problems.push(`frame rate is ${fps}, expected ${expect.fps}`);
  }
  const fast = isFastStart(boxOrder(file));
  if (!fast) problems.push("moov box is after the media data (not fast start)");
  if (!(p.duration > 0)) problems.push("duration is zero");
  const facts = `${v.width}x${v.height}, ${fps} fps, ${p.duration.toFixed(2)} s, ${v.codec_name}, ${v.pix_fmt}, ${v.color_space || "untagged"}, ${fast ? "fast start" : "no fast start"}`;
  return {
    id: "spec", name: "Spec",
    result: problems.length ? "fail" : "pass",
    measured: facts + (expect ? "" : " (no expected size given)") + (problems.length ? `; ${problems.join("; ")}` : ""),
    data: { width: v.width, height: v.height, fps, duration: p.duration, codec: v.codec_name, pixFmt: v.pix_fmt, colour: v.color_space || null, fastStart: fast, problems },
  };
}

export function parseBlack(log) {
  return [...log.matchAll(/black_start:([\d.]+)\s+black_end:([\d.]+)\s+black_duration:([\d.]+)/g)].map(m => ({ start: +m[1], end: +m[2], duration: +m[3] }));
}

// freezedetect prints start, duration and end on separate lines. A freeze that runs to the last frame has no end line.
export function parseFreeze(log, videoDuration) {
  const spans = []; let open = null;
  for (const m of log.matchAll(/freezedetect\.freeze_(start|duration|end):\s*([\d.]+)/g)) {
    if (m[1] === "start") { if (open) spans.push(open); open = { start: +m[2], end: null, duration: null }; }
    else if (open && m[1] === "duration") open.duration = +m[2];
    else if (open && m[1] === "end") { open.end = +m[2]; if (open.duration == null) open.duration = open.end - open.start; spans.push(open); open = null; }
  }
  if (open) { open.end = videoDuration; open.duration = Math.max(0, videoDuration - open.start); spans.push(open); }
  return spans;
}

const spanList = spans => spans.slice(0, 3).map(s => `${s.start.toFixed(2)} to ${s.end.toFixed(2)} s`).join(", ") + (spans.length > 3 ? ` and ${spans.length - 3} more` : "");

// One decode pass feeds both detectors.
export function blackAndFreezeGates(file, options = {}) {
  const o = { ...DEFAULTS, ...options };
  const duration = probe(file).duration;
  const r = run(FFMPEG, ["-hide_banner", "-nostats", ...LOCAL_ONLY, "-i", file, "-an", "-vf", `blackdetect=d=${o.maxBlack}:pix_th=${o.blackLevel}:pic_th=0.98,freezedetect=n=${o.freezeNoise}dB:d=${o.maxFreeze}`, "-f", "null", "-"]);
  if (r.status !== 0) throw new Error("ffmpeg could not scan the video: " + (r.stderr.trim().split("\n").pop() || "unknown error"));
  const black = parseBlack(r.stderr), frozen = parseFreeze(r.stderr, duration);
  return [
    { id: "black", name: "Black frames", result: black.length ? "fail" : "pass",
      measured: black.length ? `black from ${spanList(black)} (limit ${o.maxBlack} s)` : `no black span of ${o.maxBlack} s or longer`, data: { spans: black, limit: o.maxBlack } },
    { id: "freeze", name: "Frozen frames", result: frozen.length ? "fail" : "pass",
      measured: frozen.length ? `frozen from ${spanList(frozen)} (limit ${o.maxFreeze} s)` : `no frozen span of ${o.maxFreeze} s or longer`, data: { spans: frozen, limit: o.maxFreeze } },
  ];
}

export function parseEbur128(log) {
  const tail = log.slice(log.lastIndexOf("Summary:"));
  // "-inf" becomes -Infinity, so a caller can tell "silent" from "missing" and treat neither as a number.
  const num = re => { const m = re.exec(tail); return m ? (/inf/.test(m[1]) ? -Infinity : Number(m[1])) : null; };
  return { integrated: num(/\bI:\s+(-?[\d.]+|-?inf)\s+LUFS/), range: num(/\bLRA:\s+(-?[\d.]+)\s+LU/), truePeak: num(/\bPeak:\s+(-?[\d.]+|-?inf)\s+dBFS/) };
}

export function loudnessGate(file, options = {}) {
  const o = { ...DEFAULTS, ...options };
  const base = { id: "loudness", name: "Loudness" };
  if (!probe(file).audio) return { ...base, result: "not run", measured: "no audio stream", data: {} };
  const r = run(FFMPEG, ["-hide_banner", "-nostats", ...LOCAL_ONLY, "-i", file, "-vn", "-af", "ebur128=peak=true", "-f", "null", "-"]);
  if (r.status !== 0) throw new Error("ffmpeg could not measure loudness: " + (r.stderr.trim().split("\n").pop() || "unknown error"));
  const m = parseEbur128(r.stderr);
  // A silent or too-short track reads as -inf or not at all. That is a failure to measure, never a pass.
  if (!Number.isFinite(m.integrated) || !Number.isFinite(m.truePeak)) {
    return { ...base, result: "fail", measured: "loudness or true peak could not be measured (silent or too short)", data: { integrated: m.integrated ?? null, range: m.range ?? null, truePeak: m.truePeak ?? null } };
  }
  const problems = [];
  if (Math.abs(m.integrated - o.loudnessTarget) > o.loudnessTolerance + 1e-9) problems.push(`target ${o.loudnessTarget} LUFS, within ${o.loudnessTolerance} LU`);
  if (m.truePeak > o.truePeakMax + 1e-9) problems.push(`true peak limit ${o.truePeakMax} dBTP`);
  return {
    ...base, result: problems.length ? "fail" : "pass",
    measured: `${m.integrated.toFixed(1)} LUFS integrated, true peak ${m.truePeak.toFixed(1)} dBTP, range ${m.range ?? "unknown"} LU` + (problems.length ? `; outside ${problems.join(" and ")}` : ` (target ${o.loudnessTarget} LUFS, within ${o.loudnessTolerance} LU)`),
    data: { ...m, target: o.loudnessTarget, tolerance: o.loudnessTolerance, truePeakMax: o.truePeakMax },
  };
}

// Two renders of the same composition should decode to the same pictures.
export function frameDigest(file) {
  const r = run(FFMPEG, ["-v", "error", ...LOCAL_ONLY, "-i", file, "-map", "0:v:0", "-f", "md5", "-"]);
  if (r.status !== 0) throw new Error("ffmpeg could not hash the frames: " + (r.stderr.trim().split("\n").pop() || "unknown error"));
  return r.stdout.trim().replace(/^MD5=/, "");
}

export function determinismGate(file, other) {
  const base = { id: "determinism", name: "Determinism" };
  if (other && realpathSync(other) === realpathSync(file)) throw new Error("--compare was given the same file. Give a second render of the cut.");
  if (!other) return { ...base, result: "not run", measured: "no second render given", data: {} };
  const a = frameDigest(file), b = frameDigest(other);
  return { ...base, result: a === b ? "pass" : "fail", measured: a === b ? `two renders decode to identical frames (md5 ${a.slice(0, 12)})` : "the two renders decode to different frames", data: { a, b } };
}

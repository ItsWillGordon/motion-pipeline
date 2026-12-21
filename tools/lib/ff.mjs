// Small wrappers around ffmpeg and ffprobe. No shell: arguments are passed as an array.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";

const TIMEOUT_MS = 10 * 60 * 1000;
const MAX_TEXT = 16 * 1024 * 1024;

export const FFMPEG = process.env.MOTION_FFMPEG || "ffmpeg";
export const FFPROBE = process.env.MOTION_FFPROBE || "ffprobe";
// Put before every input that is a file somebody handed us: a playlist or a crafted container can name a URL,
// and this keeps ffmpeg to local files and pipes.
export const LOCAL_ONLY = ["-protocol_whitelist", "file,pipe"];

export function hasFfmpeg() {
  return spawnSync(FFMPEG, ["-version"], { stdio: "ignore" }).status === 0 && spawnSync(FFPROBE, ["-version"], { stdio: "ignore" }).status === 0;
}

// Run a command and return { status, stdout, stderr } as text. Output is capped and the run is timed out.
export function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", timeout: TIMEOUT_MS, maxBuffer: MAX_TEXT, stdio: ["ignore", "pipe", "pipe"], ...opts });
  return { status: r.status, stdout: r.stdout || "", stderr: r.stderr || "", error: r.error || null };
}

export function probe(file) {
  const r = run(FFPROBE, ["-v", "error", ...LOCAL_ONLY, "-show_streams", "-show_format", "-of", "json", "-i", file]);
  if (r.status !== 0) throw new Error(`ffprobe could not read ${file}: ${r.stderr.trim().split("\n").pop() || r.error?.message || "unknown error"}`);
  const j = JSON.parse(r.stdout);
  const video = (j.streams || []).find(s => s.codec_type === "video") || null;
  const audio = (j.streams || []).find(s => s.codec_type === "audio") || null;
  let fps = null;
  if (video?.r_frame_rate) { const [n, d] = video.r_frame_rate.split("/").map(Number); if (n > 0 && d > 0) fps = n / d; }
  return { video, audio, fps, duration: Number(j.format?.duration) || 0, format: j.format || {} };
}

// Stream raw frames out of ffmpeg and call onFrame for each one, so memory stays at one frame.
export function eachFrame(file, { width, height, onFrame }) {
  return new Promise((resolve, reject) => {
    const size = width * height * 3;
    const p = spawn(FFMPEG, ["-v", "error", ...LOCAL_ONLY, "-i", file, "-an", "-vf", `scale=${width}:${height}`, "-pix_fmt", "rgb24", "-f", "rawvideo", "-"], { stdio: ["ignore", "pipe", "pipe"] });
    const timer = setTimeout(() => p.kill("SIGKILL"), TIMEOUT_MS);
    let pending = Buffer.alloc(0), count = 0, err = "";
    p.stderr.on("data", c => { if (err.length < 4096) err += c; });
    p.stdout.on("data", chunk => {
      pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
      let off = 0;
      while (pending.length - off >= size) { onFrame(pending.subarray(off, off + size), count++); off += size; }
      pending = pending.subarray(off);
    });
    p.on("error", e => { clearTimeout(timer); reject(e); });
    p.on("close", code => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error("ffmpeg failed: " + (err.trim().split("\n").pop() || `exit ${code}`)));
      else resolve(count);
    });
  });
}

export function sha256File(file) {
  return new Promise((resolve, reject) => {
    const h = createHash("sha256");
    createReadStream(file).on("data", c => h.update(c)).on("error", reject).on("end", () => resolve(h.digest("hex")));
  });
}

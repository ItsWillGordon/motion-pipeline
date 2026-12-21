// Synthetic test clips made with ffmpeg's built-in sources. No assets, no network.
// Used by tools/make-test-clips.mjs and by the tests.
import { FFMPEG, run } from "./ff.mjs";

const TAGS = ["-pix_fmt", "yuv420p", "-movflags", "+faststart"];
// Colour tags are set in the filter chain, which works across ffmpeg versions.
const BT709 = "setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709";
const vf = (...filters) => ["-vf", [...filters, BT709].join(",")];
const X264 = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-threads", "1", "-bitexact", "-fflags", "+bitexact", "-flags:v", "+bitexact"];
const SIZE = "640x360", RATE = 30;
const tone = level => `aevalsrc=${level}*sin(2*PI*1000*t)|${level}*sin(2*PI*1000*t):s=48000:d=4`;

// name -> ffmpeg arguments (without the output path)
export const CLIPS = {
  // Moving test pattern, 4 s. Passes every gate that runs.
  good: ["-f", "lavfi", "-i", `testsrc2=s=${SIZE}:r=${RATE}:d=4`, ...vf(), ...X264, ...TAGS],
  // The same pattern with one second of black in the middle.
  "bad-black": ["-f", "lavfi", "-i", `testsrc2=s=${SIZE}:r=${RATE}:d=4`, ...vf("drawbox=c=black:t=fill:enable='between(t,1.5,2.5)'"), ...X264, ...TAGS],
  // One second of motion, then the last frame held for three seconds.
  "bad-freeze": ["-f", "lavfi", "-i", `testsrc2=s=${SIZE}:r=${RATE}:d=1`, ...vf("tpad=stop_mode=clone:stop_duration=3"), ...X264, ...TAGS],
  // Full-frame black to white five times a second.
  "bad-flash": ["-f", "lavfi", "-i", `color=c=black:s=${SIZE}:r=${RATE}:d=3`, ...vf("drawbox=c=white:t=fill:enable='lt(mod(n,6),3)'"), ...X264, ...TAGS],
  // A 5 Hz sawtooth: brightness climbs over six frames and drops at once. Relative luminance swings about 0.45.
  "bad-sawtooth": ["-f", "lavfi", "-i", `color=c=gray:s=${SIZE}:r=${RATE}:d=3`, ...vf("geq=lum='16+219*(0.48+0.34*mod(N,6)/5)':cb=128:cr=128"), ...X264, ...TAGS],
  // A 4 Hz sine with a relative luminance swing of about 0.2. No single frame-to-frame step is large.
  "bad-sine": ["-f", "lavfi", "-i", `color=c=gray:s=${SIZE}:r=${RATE}:d=3`, ...vf("geq=lum='16+219*(0.655+0.085*sin(2*PI*4*N/30))':cb=128:cr=128"), ...X264, ...TAGS],
  // One slow fade from dark grey to white over three seconds. A big change, and no flash.
  "good-fade": ["-f", "lavfi", "-i", `color=c=gray:s=${SIZE}:r=${RATE}:d=3`, ...vf("geq=lum='16+219*(0.1+0.9*N/89)':cb=128:cr=128"), ...X264, ...TAGS],
  // A near-black brand ground (#141414) with a small light square that changes place twice a second. Dark, and not black.
  "good-dark": ["-f", "lavfi", "-i", `color=c=0x141414:s=${SIZE}:r=${RATE}:d=3`, ...vf("drawbox=x=120:y=160:w=40:h=40:c=0xE6E8EB:t=fill:enable='lt(mod(n,30),15)'", "drawbox=x=480:y=160:w=40:h=40:c=0xE6E8EB:t=fill:enable='gte(mod(n,30),15)'"), ...X264, ...TAGS],
  // Wrong pixel format, no colour tags, media data before the index.
  "bad-spec": ["-f", "lavfi", "-i", `testsrc2=s=${SIZE}:r=${RATE}:d=2`, ...X264, "-pix_fmt", "yuv444p"],
  // Test pattern with a 1 kHz stereo tone at -16 dBFS, which measures about -16 LUFS.
  "good-audio": ["-f", "lavfi", "-i", `testsrc2=s=${SIZE}:r=${RATE}:d=4`, "-f", "lavfi", "-i", tone(0.1585), ...vf(), ...X264, "-c:a", "aac", "-b:a", "192k", "-shortest", ...TAGS],
  // The same tone near full scale.
  "bad-loud": ["-f", "lavfi", "-i", `testsrc2=s=${SIZE}:r=${RATE}:d=4`, "-f", "lavfi", "-i", tone(0.95), ...vf(), ...X264, "-c:a", "aac", "-b:a", "192k", "-shortest", ...TAGS],
};

export function makeClip(name, outPath) {
  const args = CLIPS[name];
  if (!args) throw new Error(`unknown clip "${name}". Clips: ${Object.keys(CLIPS).join(", ")}`);
  const r = run(FFMPEG, ["-y", "-v", "error", "-nostdin", ...args, outPath]);
  if (r.status !== 0) throw new Error(`ffmpeg could not make ${name}: ${r.stderr.trim().split("\n").pop() || r.error?.message || "unknown error"}`);
  return outPath;
}

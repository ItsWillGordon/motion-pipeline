// The parts of the QA gates that need no ffmpeg: log parsers, flash counting, box order, arguments.
import test from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseBlack, parseFreeze, parseEbur128, boxOrder, isFastStart } from "../skills/motion-qa/scripts/gates.mjs";
import { luminance, createFlashCounter } from "../skills/motion-qa/scripts/flash.mjs";
import { parseArgs, parseExpect, table, changedOptions } from "../skills/motion-qa/scripts/qa.mjs";
import { tempDir } from "./helpers.mjs";

test("blackdetect lines become spans", () => {
  const log = "[blackdetect @ 0x1] black_start:1.5 black_end:2.53333 black_duration:1.03333\nframe=  120\n[blackdetect @ 0x1] black_start:3 black_end:3.2 black_duration:0.2\n";
  assert.deepEqual(parseBlack(log), [{ start: 1.5, end: 2.53333, duration: 1.03333 }, { start: 3, end: 3.2, duration: 0.2 }]);
  assert.deepEqual(parseBlack("nothing here"), []);
});

test("freezedetect lines become spans, and a freeze that runs to the end is closed at the duration", () => {
  const log = [
    "[freezedetect @ 0x1] lavfi.freezedetect.freeze_start: 0.5",
    "[freezedetect @ 0x1] lavfi.freezedetect.freeze_duration: 2.5",
    "[freezedetect @ 0x1] lavfi.freezedetect.freeze_end: 3",
    "[freezedetect @ 0x1] lavfi.freezedetect.freeze_start: 4",
  ].join("\n");
  assert.deepEqual(parseFreeze(log, 7), [{ start: 0.5, end: 3, duration: 2.5 }, { start: 4, end: 7, duration: 3 }]);
  assert.deepEqual(parseFreeze("", 7), []);
});

test("the ebur128 summary is read from the end of the log", () => {
  const log = "t: 1 M: -30.0 I: -70.0 LUFS\n[Parsed_ebur128_0 @ 0x1] Summary:\n\n  Integrated loudness:\n    I:         -16.0 LUFS\n    Threshold: -26.0 LUFS\n\n  Loudness range:\n    LRA:         0.5 LU\n\n  True peak:\n    Peak:       -1.2 dBFS\n";
  assert.deepEqual(parseEbur128(log), { integrated: -16, range: 0.5, truePeak: -1.2 });
  assert.equal(parseEbur128("no summary").integrated, null);
});

test("a silent track reads as minus infinity, which is never a number to compare", () => {
  const m = parseEbur128("Summary:\n  Integrated loudness:\n    I:         -70.0 LUFS\n  True peak:\n    Peak:       -inf dBFS\n");
  assert.equal(m.truePeak, -Infinity);
  assert.equal(Number.isFinite(m.truePeak), false);
  assert.equal(parseEbur128("Summary:\n    I:         -inf LUFS\n").integrated, -Infinity);
});

function box(type, payloadBytes = 0) {
  const b = Buffer.alloc(8 + payloadBytes);
  b.writeUInt32BE(8 + payloadBytes, 0); b.write(type, 4, "latin1");
  return b;
}

test("box order tells a fast start file from one with the index at the end", t => {
  const dir = tempDir(t), fast = join(dir, "fast.mp4"), slow = join(dir, "slow.mp4"), junk = join(dir, "junk.mp4");
  writeFileSync(fast, Buffer.concat([box("ftyp", 8), box("moov", 32), box("mdat", 64)]));
  writeFileSync(slow, Buffer.concat([box("ftyp", 8), box("free"), box("mdat", 64), box("moov", 32)]));
  writeFileSync(junk, Buffer.from("this is not a video file at all"));
  assert.deepEqual(boxOrder(fast), ["ftyp", "moov", "mdat"]);
  assert.equal(isFastStart(boxOrder(fast)), true);
  assert.equal(isFastStart(boxOrder(slow)), false);
  assert.equal(isFastStart(boxOrder(junk)), false);
});

test("a box with a zero or impossible size ends the scan without looping", t => {
  const dir = tempDir(t), f = join(dir, "odd.mp4"), bad = Buffer.alloc(8);
  bad.writeUInt32BE(4, 0); bad.write("moov", 4, "latin1");
  writeFileSync(f, Buffer.concat([box("ftyp", 8), bad, box("mdat", 8)]));
  assert.deepEqual(boxOrder(f), ["ftyp", "moov"]);
});

test("luminance of black, white and mid grey", () => {
  const L = luminance(Buffer.from([0, 0, 0, 255, 255, 255, 128, 128, 128]), 3);
  assert.equal(L[0], 0);
  assert.ok(Math.abs(L[1] - 1) < 1e-6);
  assert.ok(Math.abs(L[2] - 0.2158) < 0.001);
});

// Run a luminance signal through the counter: value(frameIndex) for the flashing part of the frame, `rest` elsewhere.
function flashes(value, { fps = 30, seconds = 3, share = 1, rest = 0.5, area = 0.25 } = {}) {
  const pixels = 100, lit = Math.round(pixels * share), c = createFlashCounter({ pixels, fps, area });
  for (let n = 0; n < fps * seconds; n++) { const L = new Float32Array(pixels).fill(rest); L.fill(value(n), 0, lit); c.push(L); }
  return c.result().worst;
}

test("a full-frame square wave at 5 Hz is five flashes a second", () => {
  assert.equal(flashes(n => (n % 6 < 3 ? 1 : 0)), 5);
});

test("a 5 Hz sawtooth with a 0.45 swing is caught, though it only ever drops in one step", () => {
  assert.equal(flashes(n => 0.2 + 0.45 * (n % 6) / 5), 5);
});

test("a 4 Hz sine with a 0.2 swing is caught, though no single frame-to-frame step is 0.1", () => {
  const value = n => 0.4 + 0.1 * Math.sin(2 * Math.PI * 4 * n / 30);
  let biggest = 0; for (let n = 1; n < 90; n++) biggest = Math.max(biggest, Math.abs(value(n) - value(n - 1)));
  assert.ok(biggest < 0.1, String(biggest));
  assert.equal(flashes(value), 4);
});

test("three flashes a second is counted as three, which is inside the limit", () => {
  assert.equal(flashes(n => (n % 10 < 5 ? 0.9 : 0.1)), 3);
});

test("a slow fade, a single cut and a steady picture are not flashes", () => {
  assert.equal(flashes(n => n / 89), 0);
  assert.equal(flashes(n => (n < 45 ? 0 : 1)), 0);
  assert.equal(flashes(() => 0.5), 0);
});

test("a fade up and back down inside one second is one flash", () => {
  assert.equal(flashes(n => (n < 10 ? n / 10 : n < 20 ? (20 - n) / 10 : 0)), 1);
});

test("a swing under 0.10 is not a flash", () => {
  assert.equal(flashes(n => 0.4 + 0.04 * (n % 2)), 0);
});

test("flashing where the darker state is 0.80 or brighter is not counted", () => {
  assert.equal(flashes(n => (n % 6 < 3 ? 1 : 0.85)), 0);
});

test("flashing counts only when it covers the area limit", () => {
  const square = n => (n % 6 < 3 ? 1 : 0);
  assert.equal(flashes(square, { share: 0.2 }), 0);
  assert.equal(flashes(square, { share: 0.25 }), 5);
  assert.equal(flashes(square, { share: 0.2, area: 0.1 }), 5);
});

test("pixels that flash out of step with each other still add up to one flashing area", () => {
  const pixels = 100, c = createFlashCounter({ pixels, fps: 30, area: 0.25 });
  for (let n = 0; n < 90; n++) { const L = new Float32Array(pixels); for (let i = 0; i < pixels; i++) L[i] = ((n + (i % 3)) % 6 < 3 ? 1 : 0); c.push(L); }
  assert.ok(c.result().worst >= 4);
});

test("the one-second window is half open, at whole and fractional frame rates", () => {
  assert.equal(flashes(n => (n % 30 < 15 ? 1 : 0), { seconds: 6 }), 1);
  assert.equal(flashes(n => (n % 6 < 3 ? 1 : 0), { fps: 29.97 }), 5);
});

test("arguments are checked before anything runs", () => {
  assert.equal(parseArgs(["a.mp4", "--write", "--max-freeze", "3"])["max-freeze"], 3);
  assert.equal(parseArgs(["a.mp4"]).write, false);
  assert.throws(() => parseArgs([]), /no video/);
  assert.throws(() => parseArgs(["a.mp4", "--max-black"]), /needs a value/);
  assert.throws(() => parseArgs(["a.mp4", "--max-black", "lots"]), /must be a number/);
  assert.throws(() => parseArgs(["a.mp4", "--flash-limit", "9"]), /from 0 to 3/);
  assert.throws(() => parseArgs(["a.mp4", "--nope", "1"]), /unknown option/);
  assert.throws(() => parseArgs(["a.mp4", "b.mp4"]), /unexpected argument/);
});

test("the flash limit and the flash area can be tightened but never loosened", () => {
  assert.equal(parseArgs(["a.mp4", "--flash-limit", "1"])["flash-limit"], 1);
  assert.throws(() => parseArgs(["a.mp4", "--flash-limit", "4"]), /from 0 to 3/);
  assert.equal(parseArgs(["a.mp4", "--flash-area", "0.1"])["flash-area"], 0.1);
  assert.throws(() => parseArgs(["a.mp4", "--flash-area", "0.5"]), /from 0\.01 to 0\.25/);
});

test("only options that differ from the defaults are reported as changed", () => {
  assert.deepEqual(changedOptions({ "max-freeze": 2, "max-black": 0.1 }), {});
  assert.deepEqual(changedOptions({ "max-freeze": 3.5, "black-level": 0.1, write: true, expect: "1x1" }), { "black-level": 0.1, "max-freeze": 3.5 });
});

test("the expected size is parsed strictly", () => {
  assert.deepEqual(parseExpect("1920x1080@30"), { width: 1920, height: 1080, fps: 30 });
  assert.deepEqual(parseExpect("1080x1920"), { width: 1080, height: 1920, fps: null });
  assert.throws(() => parseExpect("big"), /looks like/);
});

test("the table lists every gate, the verdict and what was not checked", () => {
  const text = table({ file: "x.mp4", verdict: "FAIL", failed: ["black"], notRun: ["loudness"], options: { "max-freeze": 3.5 }, notChecked: "taste", gates: [
    { id: "spec", name: "Spec", result: "pass", measured: "fine | truly" },
    { id: "black", name: "Black frames", result: "fail", measured: "black from 1.00 to 2.00 s" },
  ] });
  assert.match(text, /\| 1 \| Spec \| pass \| fine \/ truly \|/);
  assert.match(text, /Verdict: FAIL \(black\)/);
  assert.match(text, /Not run: loudness/);
  assert.match(text, /Options changed from the defaults: --max-freeze 3\.5/);
  assert.match(text, /Not checked by a machine: taste/);
});

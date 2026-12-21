// Caption limits: parsing SRT and checking line length, line count, reading speed and timing.
import test from "node:test";
import assert from "node:assert/strict";
import { parseSrt, checkCaptions, CAPTION_DEFAULTS } from "../skills/motion-qa/scripts/captions.mjs";

const srt = cues => cues.map((c, i) => `${i + 1}\n${c[0]} --> ${c[1]}\n${c[2]}`).join("\n\n") + "\n";

test("SRT is parsed with either line ending, a byte order mark and simple tags", () => {
  const cues = parseSrt("\uFEFF1\r\n00:00:01,000 --> 00:00:03,500\r\n<i>Hello</i> there\r\nsecond line\r\n\r\n2\r\n00:01:00.000 --> 00:01:02.000\r\n{\\an8}Top\r\n");
  assert.equal(cues.length, 2);
  assert.deepEqual(cues[0], { index: 1, start: 1, end: 3.5, lines: ["Hello there", "second line"] });
  assert.equal(cues[1].start, 60);
  assert.deepEqual(cues[1].lines, ["Top"]);
});

test("captions inside the limits pass", () => {
  const r = checkCaptions(parseSrt(srt([["00:00:00,000", "00:00:02,000", "Short and readable."], ["00:00:02,100", "00:00:04,000", "Two lines\nare fine."]])));
  assert.deepEqual(r.problems, []);
  assert.equal(r.mostLines, 2);
});

test("a line of exactly 42 characters passes and 43 fails", () => {
  const ok = "x".repeat(42), long = "x".repeat(43);
  assert.deepEqual(checkCaptions(parseSrt(srt([["00:00:00,000", "00:00:05,000", ok]]))).problems, []);
  assert.match(checkCaptions(parseSrt(srt([["00:00:00,000", "00:00:05,000", long]]))).problems[0], /43 character line \(limit 42\)/);
});

test("three lines, fast reading, overlap, reversed times and an empty file are each reported", () => {
  const p = cues => checkCaptions(parseSrt(srt(cues)), CAPTION_DEFAULTS, 10).problems.join("\n");
  assert.match(p([["00:00:00,000", "00:00:05,000", "a\nb\nc"]]), /3 lines \(limit 2\)/);
  assert.match(p([["00:00:00,000", "00:00:01,000", "Twenty-five characters ok"]]), /25\.0 characters a second \(limit 20\)/);
  assert.match(p([["00:00:00,000", "00:00:03,000", "one"], ["00:00:02,000", "00:00:04,000", "two"]]), /starts before the previous cue ends/);
  assert.match(p([["00:00:03,000", "00:00:02,000", "backwards"]]), /ends at or before its start/);
  assert.match(p([["00:00:08,000", "00:00:12,000", "too late"]]), /ends after the video does/);
  assert.deepEqual(checkCaptions(parseSrt("")).problems, ["no cues found in the file"]);
});

test("exactly 20 characters a second passes", () => {
  assert.deepEqual(checkCaptions(parseSrt(srt([["00:00:00,000", "00:00:01,000", "x".repeat(20)]]))).problems, []);
});

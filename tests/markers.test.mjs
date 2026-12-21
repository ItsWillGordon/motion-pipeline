// Review notes to a marker CSV.
import test from "node:test";
import assert from "node:assert/strict";
import { timecode, cell, markersCsv } from "../skills/motion-handoff/scripts/notes-to-markers.mjs";

test("timecode counts frames at the whole frame rate", () => {
  assert.equal(timecode(0, 30), "00:00:00:00");
  assert.equal(timecode(1.5, 30), "00:00:01:15");
  assert.equal(timecode(3661.2, 25), "01:01:01:05");
  assert.equal(timecode(59.99, 30), "00:01:00:00");
});

test("a fractional frame rate still gives whole frame numbers", () => {
  assert.equal(timecode(1.5, 29.97), "00:00:01:15");
  assert.match(timecode(10.01, 23.976), /^00:00:10:\d{2}$/);
});

test("cells are quoted, flattened to one line and kept from being read as formulas", () => {
  assert.equal(cell('say "hi"'), '"say ""hi"""');
  assert.equal(cell("two\nlines"), '"two lines"');
  assert.equal(cell("=SUM(A1)"), "\"'=SUM(A1)\"");
  assert.equal(cell("-1 frame"), "\"'-1 frame\"");
  assert.equal(cell(null), '""');
});

test("notes come out in time order with the reviewer's name", () => {
  const csv = markersCsv({ decision: "changes", by: "Robin", notes: [{ t: 2, text: "second" }, { t: 0.5, text: "first, with a comma" }, { t: "bad", text: "skipped" }] }, 30);
  assert.equal(csv, 'timecode,name,comment,colour\n00:00:00:15,"Robin","first, with a comma",red\n00:00:02:00,"Robin","second",red\n');
  assert.match(markersCsv({ decision: "approved", by: "Robin", notes: [{ t: 0, text: "ok" }] }, 30), /,green\n$/);
  assert.equal(markersCsv({ notes: [] }, 30), "timecode,name,comment,colour\n");
});

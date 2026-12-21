// Version numbers only go up: claims survive deleted renders and two cuts at once never share a number.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { claimVersion, claimedVersions } from "../tools/lib/versions.mjs";
import { tempDir } from "./helpers.mjs";

test("the first claim is 1 and each claim after it is one higher", t => {
  const piece = tempDir(t);
  assert.equal(claimVersion(piece, "sting", { author: "sam" }), 1);
  assert.equal(claimVersion(piece, "sting", { author: "alex" }), 2);
  assert.deepEqual(claimedVersions(piece, "sting").sort(), [1, 2]);
  assert.deepEqual(readdirSync(join(piece, "versions")).sort(), ["sting-v001.json", "sting-v002.json"]);
  assert.equal(JSON.parse(readFileSync(join(piece, "versions", "sting-v002.json"), "utf8")).author, "alex");
});

test("a number is not handed out again after its render is deleted", t => {
  const piece = tempDir(t);
  assert.equal(claimVersion(piece, "sting", { author: "sam", renders: ["sting_2x2_30fps_v001-sam.mp4"] }), 2);
  assert.equal(claimVersion(piece, "sting", { author: "sam", renders: [] }), 3);
});

test("renders that were made before there were claims still count", t => {
  assert.equal(claimVersion(tempDir(t), "sting", { author: "sam", renders: ["sting_2x2_30fps_v007-old.mp4", "other_2x2_30fps_v020-old.mp4"] }), 8);
});

test("each scene of a piece has its own numbers", t => {
  const piece = tempDir(t);
  assert.equal(claimVersion(piece, "sting", { author: "sam" }), 1);
  assert.equal(claimVersion(piece, "sting-outro", { author: "sam" }), 1);
  assert.equal(claimVersion(piece, "sting", { author: "sam" }), 2);
});

test("many claims made with the same view of the folder all get different numbers", t => {
  const piece = tempDir(t), got = [];
  // Every caller is told renders/ is empty, as two cuts started at the same moment would be.
  for (let i = 0; i < 25; i++) got.push(claimVersion(piece, "sting", { author: "a" + i, renders: [] }));
  assert.equal(new Set(got).size, 25);
  assert.equal(Math.max(...got), 25);
});

test("a bad stem is refused", t => {
  assert.throws(() => claimVersion(tempDir(t), "../x", { author: "sam" }), /stem/);
});

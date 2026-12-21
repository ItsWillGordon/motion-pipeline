// Version numbers that only go up. Each number is claimed by creating a small file with an exclusive create,
// so two cuts running at once can never take the same number, and deleting renders/ does not hand a number out again.
// A claimed number stays claimed even when its render fails.
import { mkdirSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { nextVersion, isStem } from "./naming.mjs";

const CLAIM = /^([a-z0-9]+(?:-[a-z0-9]+)*)-v(\d{3,})\.json$/;

export function claimedVersions(pieceDir, stem) {
  const dir = join(pieceDir, "versions");
  if (!existsSync(dir)) return [];
  return readdirSync(dir).map(f => CLAIM.exec(f)).filter(m => m && m[1] === stem).map(m => +m[2]);
}

// Returns the claimed version number. `renders` is the list of file names already in renders/.
export function claimVersion(pieceDir, stem, { author, renders = [], now = new Date() } = {}) {
  if (!isStem(stem)) throw new Error(`stem must be lowercase words joined by hyphens, got "${stem}"`);
  const dir = join(pieceDir, "versions");
  mkdirSync(dir, { recursive: true });
  let version = Math.max(nextVersion(renders, stem), Math.max(0, ...claimedVersions(pieceDir, stem)) + 1);
  for (let tries = 0; tries < 1000; tries++, version++) {
    try {
      writeFileSync(join(dir, `${stem}-v${String(version).padStart(3, "0")}.json`), JSON.stringify({ stem, version, author, claimedAt: now.toISOString() }) + "\n", { flag: "wx" });
      return version;
    } catch (e) { if (e.code !== "EEXIST") throw e; }
  }
  throw new Error("could not claim a version number");
}

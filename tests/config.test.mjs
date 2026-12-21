// Per-machine settings: where the author tag comes from and when a shared one is ignored.
import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { loadConfig, saveMachineConfig, isSyncedPath, machineConfigPath } from "../tools/config.mjs";
import { tempDir, writeJson, REPO } from "./helpers.mjs";

test("the per-machine file wins over the shared file", t => {
  const root = tempDir(t), machine = join(tempDir(t), "settings.json");
  writeJson(join(root, "motion.config.json"), { author: "shared" });
  writeJson(machine, { author: "Mine" });
  assert.equal(loadConfig(root, { MOTION_CONFIG: machine }).author, "mine");
});

test("a shared author is used in a plain local folder", t => {
  const root = tempDir(t);
  writeJson(join(root, "motion.config.json"), { author: "shared" });
  const cfg = loadConfig(root, { MOTION_CONFIG: join(root, "none.json") });
  assert.equal(cfg.author, "shared");
  assert.equal(cfg.sharedAuthorIgnored, false);
});

test("a shared author is ignored when the project sits in a synced folder", t => {
  const root = join(tempDir(t), "Dropbox", "project");
  mkdirSync(root, { recursive: true });
  writeJson(join(root, "motion.config.json"), { author: "someoneelse" });
  const cfg = loadConfig(root, { MOTION_CONFIG: join(root, "none.json") });
  assert.equal(cfg.author, "");
  assert.equal(cfg.synced, true);
  assert.equal(cfg.sharedAuthorIgnored, true);
});

test("MOTION_AUTHOR overrides both files and is cleaned", t => {
  const root = tempDir(t);
  assert.equal(loadConfig(root, { MOTION_CONFIG: join(root, "none.json"), MOTION_AUTHOR: "Jo Anne!" }).author, "joanne");
});

test("a broken or non-object settings file is treated as empty", t => {
  const root = tempDir(t), machine = join(root, "settings.json");
  writeJson(machine, ["not", "an", "object"]);
  assert.equal(loadConfig(root, { MOTION_CONFIG: machine }).author, "");
});

test("saving merges into the per-machine file", t => {
  const machine = join(tempDir(t), "nested", "settings.json"), env = { MOTION_CONFIG: machine };
  saveMachineConfig({ author: "sam" }, env);
  saveMachineConfig({ other: 1 }, env);
  assert.equal(loadConfig(tempDir(t), env).author, "sam");
  assert.equal(machineConfigPath(env), machine);
});

test("synced folders are recognised by whole folder names, iCloud Drive included", () => {
  for (const p of ["/x/Library/CloudStorage/OneDrive-Personal/y", "/home/x/Library/Mobile Documents/com~apple~CloudDocs/motion", "/x/iCloud Drive/y", "/x/Google Drive/y", "/x/My Drive/y", "/x/Dropbox/y", "/x/Dropbox (Personal)/y", "C:\\Users\\x\\OneDrive\\y", "C:\\Users\\x\\OneDrive - Acme\\y"]) assert.equal(isSyncedPath(p), true, p);
});

test("a folder that only contains a sync service's name is not treated as synced", () => {
  for (const p of ["/home/x/projects/motion", "/home/x/myonedrive-notes/motion", "/home/x/onedrive-export/motion", "/home/x/dropbox-backup/y", "/home/x/icloud-tools/y", "/home/x/google-drive-api/y"]) assert.equal(isSyncedPath(p), false, p);
});

test("the command line sets only known settings", t => {
  const machine = join(tempDir(t), "settings.json"), env = { PATH: process.env.PATH, MOTION_CONFIG: machine };
  const run = (...args) => spawnSync(process.execPath, [join(REPO, "tools/config.mjs"), ...args], { encoding: "utf8", env, cwd: tempDir(t) });
  assert.equal(run("set", "room", "x").status, 2);
  assert.equal(run("set", "author", "!!!").status, 2);
  assert.equal(run("set", "author", "Sam").status, 0);
  assert.equal(JSON.parse(run().stdout).author, "sam");
});

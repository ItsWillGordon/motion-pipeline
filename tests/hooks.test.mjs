// The two hooks: the install guard and the reminder after a cut.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isInstall, motionProject, isApproved, decide, MARKER } from "../hooks/guard-install.mjs";
import { isCut, reminder } from "../hooks/remind-qa.mjs";
import { REPO, tempDir } from "./helpers.mjs";

const hook = (file, input) => spawnSync(process.execPath, [join(REPO, "hooks", file)], { input: typeof input === "string" ? input : JSON.stringify(input), encoding: "utf8", env: { PATH: process.env.PATH, MOTION_APPROVED: "1" } });
const bash = (command, extra = {}) => ({ tool_name: "Bash", tool_input: { command }, ...extra });

function project(t) { const dir = tempDir(t); mkdirSync(join(dir, "pieces", "x"), { recursive: true }); return dir; }

test("installs are recognised across npm, pnpm, yarn and the plugin command", () => {
  for (const c of ["claude plugin install thing@place", "npm install -g thing", "npm i --global thing", "npm -g install thing", "cd x && npm add -g thing",
    "npm install --location=global thing", "npm --location=global install thing", "pnpm add -g thing", "pnpm install --global thing", "yarn global add thing"]) assert.equal(isInstall(c), true, c);
});

test("ordinary commands, local installs and npx are not installs", () => {
  for (const c of ["npm install", "npm test", "npm run build -- -g", "echo plugin", "ls -g", "npm install; ls -g", "pnpm install", "yarn add thing",
    "npx --yes hyperframes@0.9.9 render", "npx --no-install hyperframes@0.9.9 check --json", "npm install --global-style thing"]) assert.equal(isInstall(c), false, c);
});

test("a motion project is found from inside it, and an ordinary folder is not one", t => {
  const dir = project(t);
  assert.equal(motionProject(join(dir, "pieces", "x")), dir);
  assert.equal(motionProject(dir), dir);
  const plain = tempDir(t);
  assert.equal(motionProject(plain), null);
  writeFileSync(join(plain, "motion.config.json"), "{}");
  assert.equal(motionProject(plain), plain);
});

test("outside a motion project nothing is blocked", t => {
  assert.equal(decide(bash("npm install -g thing", { cwd: tempDir(t) })).block, false);
});

test("inside a motion project an install is blocked, with advice that can be followed", t => {
  const d = decide(bash("npm install -g thing", { cwd: project(t) }));
  assert.equal(d.block, true);
  assert.match(d.message, new RegExp(MARKER.replace(/\./g, "\\.")));
  assert.doesNotMatch(d.message, /MOTION_APPROVED|environment/);
});

test("an environment variable does not approve anything", t => {
  const r = hook("guard-install.mjs", bash("MOTION_APPROVED=1 npm install -g thing", { cwd: project(t) }));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /needs the person's OK first/);
});

test("a name in the approval file lets that install through and no other", t => {
  const dir = project(t);
  writeFileSync(join(dir, MARKER), "# approved by the person\nthing\n");
  assert.equal(isApproved("npm install -g thing", dir), true);
  assert.equal(isApproved("npm install -g thing@1.2.3", dir), true);
  assert.equal(isApproved("npm install -g other-thing", dir), false);
  assert.equal(hook("guard-install.mjs", bash("npm install -g thing", { cwd: dir })).status, 0);
  assert.equal(hook("guard-install.mjs", bash("npm install -g something-else", { cwd: dir })).status, 2);
});

test("the guard ignores other commands and input it cannot read", t => {
  const dir = project(t);
  assert.equal(hook("guard-install.mjs", bash("ls", { cwd: dir })).status, 0);
  assert.equal(hook("guard-install.mjs", bash("npx --yes hyperframes@0.9.9 render", { cwd: dir })).status, 0);
  assert.equal(hook("guard-install.mjs", "this is not JSON").status, 0);
  assert.equal(hook("guard-install.mjs", "").status, 0);
});

test("running the cut tool is recognised, reading it is not", () => {
  for (const c of ["node tools/cut.mjs pieces/x", 'node "/plugins/motion-pipeline/tools/cut.mjs" pieces/x --changes "hold"', "MOTION_AUTHOR=sam node ./tools/cut.mjs pieces/x"]) assert.equal(isCut(c), true, c);
  for (const c of ["cat tools/cut.mjs", "git add tools/cut.mjs", "node tools/room.mjs build", "grep node tools/cut.mjs", ""]) assert.equal(isCut(c), false, c);
});

test("a cut that printed a ROOM line gets the reminder, with the manifest it named", () => {
  const text = reminder(bash("node tools/cut.mjs pieces/x", { tool_response: { stdout: "cut x v001 in 6 s: 1920x1080\nROOM pieces/x/renders/x_1920x1080_30fps_v001-sam.room.json\n", stderr: "" } }));
  assert.match(text, /^A cut was made: pieces\/x\/renders\/x_1920x1080_30fps_v001-sam\.room\.json\./);
  assert.match(text, /qa\.mjs <video> --write/);
  assert.match(text, /\/motion-pipeline:motion-room/);
});

test("a failed cut is never called a render", () => {
  const text = reminder(bash("node tools/cut.mjs pieces/x", { tool_response: { stdout: "", stderr: "check failed: lint" } }));
  assert.match(text, /no cut was made/);
  assert.doesNotMatch(text, /A cut was made|just rendered/);
});

test("with no output to read, the reminder does not claim either way", () => {
  const text = reminder(bash("node tools/cut.mjs pieces/x"));
  assert.match(text, /^If that cut command printed a ROOM line/);
});

test("the reminder hook hands its text over as additional context and stays quiet otherwise", () => {
  const r = hook("remind-qa.mjs", bash("node tools/cut.mjs pieces/x", { tool_response: { stdout: "ROOM a.room.json" } }));
  assert.equal(r.status, 0);
  const out = JSON.parse(r.stdout).hookSpecificOutput;
  assert.equal(out.hookEventName, "PostToolUse");
  assert.match(out.additionalContext, /^A cut was made: a\.room\.json\./);
  assert.equal(hook("remind-qa.mjs", bash("cat tools/cut.mjs")).stdout, "");
  assert.equal(hook("remind-qa.mjs", "not JSON").stdout, "");
});

test("hooks.json points at files that exist", () => {
  const cfg = JSON.parse(readFileSync(join(REPO, "hooks/hooks.json"), "utf8"));
  const commands = Object.values(cfg.hooks).flat().flatMap(m => m.hooks.map(h => h.command));
  assert.equal(commands.length, 2);
  for (const c of commands) {
    const m = /\$\{CLAUDE_PLUGIN_ROOT\}\/([\w./-]+)/.exec(c);
    assert.ok(m && existsSync(join(REPO, m[1])), c);
  }
});

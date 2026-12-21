#!/usr/bin/env node
// PreToolUse guard for Bash, active only inside a motion project (a folder, or a parent of it, that holds
// motion.config.json or a pieces/ directory). It stops plugin installs and global package installs until the
// person has approved the package by name.
// To approve: the person adds the package or plugin name on its own line to .motion-install-approved in the
// project folder. The hook allows an install whose command names an approved entry. Nothing else is blocked,
// and the npx that tools/cut.mjs runs is not an install.
// The hook JSON arrives on stdin. Exit 2 with a message on stderr blocks the call and shows Claude the message.
// This is a guard rail for an assistant that means well. It is not a security boundary.
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const MAX = 1024 * 1024;
export const MARKER = ".motion-install-approved";
const GLOBAL = String.raw`(?:-g|--global|--location[= ]global)(?![\w-])`;
const INSTALL = new RegExp([
  String.raw`\bclaude\s+plugin\s+install\b`,
  String.raw`\b(?:npm|pnpm)\s+(?:install|i|add)\b[^|;&\n]*\s${GLOBAL}`,
  String.raw`\b(?:npm|pnpm)\s+${GLOBAL}\s+(?:install|i|add)\b`,
  String.raw`\byarn\s+global\s+add\b`,
].join("|"));

export const isInstall = command => INSTALL.test(String(command || ""));

// The motion project that holds `cwd`, or null.
export function motionProject(cwd) {
  let dir = resolve(String(cwd || "."));
  for (let i = 0; i < 12; i++) {
    if (existsSync(join(dir, "motion.config.json"))) return dir;
    try { if (statSync(join(dir, "pieces")).isDirectory()) return dir; } catch {}
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

// True when the command names something the person listed in the marker file.
export function isApproved(command, project) {
  let names = [];
  try { names = readFileSync(join(project, MARKER), "utf8").split(/\r?\n/).map(l => l.trim()).filter(l => l.length >= 2 && !l.startsWith("#")); } catch { return false; }
  const words = String(command).split(/[\s"'=]+/);
  return names.some(n => words.includes(n) || words.some(w => w.startsWith(n + "@")));
}

export function decide(input) {
  const command = input?.tool_input?.command || "";
  if (!isInstall(command)) return { block: false };
  const project = motionProject(input?.cwd || process.cwd());
  if (!project) return { block: false };
  if (isApproved(command, project)) return { block: false };
  return { block: true, message: `Blocked: this installs software, and that needs the person's OK first. Tell them what would be installed, its version and its size. If they agree, they add its name on its own line to ${MARKER} in the project folder, and then you can run the command again. Do not write that file yourself.` };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let raw = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", c => { if (raw.length < MAX) raw += c; }).on("end", () => {
    let input = null;
    try { input = JSON.parse(raw); } catch {}
    const d = decide(input);
    if (d.block) { console.error(d.message); process.exit(2); }
    process.exit(0);
  });
}

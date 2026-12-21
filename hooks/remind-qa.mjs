#!/usr/bin/env node
// PostToolUse on Bash: after tools/cut.mjs has made a cut, hand Claude a reminder as additionalContext.
// A cut was made only if the command printed a ROOM line, so a failed cut gets no "it rendered" message.
// Plain stdout from a PostToolUse hook does not go to Claude; the hookSpecificOutput JSON does.
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const MAX = 4 * 1024 * 1024;

// Only a command that runs the cut tool with node counts. Reading, searching or editing the file does not.
// node has to sit where a command starts: at the beginning, or after ;, & or |, with optional VAR=value words before it.
export const isCut = command => /(?:^|[;&|])\s*(?:\w+=\S*\s+)*node\s+(?:"[^"]*|'[^']*|\S*)tools\/cut\.mjs/.test(String(command || ""));

function outputOf(input) {
  const r = input?.tool_response;
  if (typeof r === "string") return r;
  if (r && typeof r === "object") return [r.stdout, r.stderr, r.output].filter(x => typeof x === "string").join("\n");
  return null;
}

// The reminder for this hook input, or null when there is nothing to say.
export function reminder(input) {
  if (!isCut(input?.tool_input?.command)) return null;
  const out = outputOf(input);
  const room = out === null ? null : /^ROOM (\S.*)$/m.exec(out);
  if (room) return `A cut was made: ${room[1].trim()}. It is not done yet. Run the QA gates on its video with: node skills/motion-qa/scripts/qa.mjs <video> --write. Then tell the person to type /motion-pipeline:motion-room to review it. Only a person approves.`;
  if (out !== null) return "The cut command did not print a ROOM line, so no cut was made. Read its error and report it as a failure.";
  return "If that cut command printed a ROOM line, the cut still needs QA (node skills/motion-qa/scripts/qa.mjs <video> --write) and a person's decision in the review room. If it did not, no cut was made.";
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let raw = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", c => { if (raw.length < MAX) raw += c; }).on("end", () => {
    let input = null;
    try { input = JSON.parse(raw); } catch {}
    const text = reminder(input);
    if (text) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: text } }));
    process.exit(0);
  });
}

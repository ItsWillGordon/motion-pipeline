// The plugin's shape: manifests, skill and agent front matter, and every cross-reference and link resolving.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { REPO } from "./helpers.mjs";

const read = p => readFileSync(join(REPO, p), "utf8");
const skills = readdirSync(join(REPO, "skills")).filter(d => existsSync(join(REPO, "skills", d, "SKILL.md"))).sort();
const agents = readdirSync(join(REPO, "agents")).filter(f => f.endsWith(".md")).map(f => f.replace(/\.md$/, "")).sort();

// Front matter here is flat "key: value" lines plus simple "- item" lists.
function frontMatter(text) {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(text);
  assert.ok(m, "front matter missing");
  const out = {}; let key = null;
  for (const line of m[1].split("\n")) {
    const kv = /^([a-z][a-z-]*):\s*(.*)$/.exec(line), item = /^\s+-\s+(.+)$/.exec(line);
    if (kv) { key = kv[1]; out[key] = kv[2] === "" ? [] : kv[2]; }
    else if (item && Array.isArray(out[key])) out[key].push(item[1]);
    else assert.fail(`unexpected front matter line: ${line}`);
  }
  return { data: out, body: text.slice(m[0].length) };
}

function markdownFiles(dir = REPO, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".") || e.name === "node_modules" || e.name === "renders" || e.name === "demo-clips") continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) markdownFiles(p, out); else if (e.name.endsWith(".md")) out.push(p);
  }
  return out;
}

test("plugin.json has the fields a plugin needs", () => {
  const p = JSON.parse(read(".claude-plugin/plugin.json"));
  assert.equal(p.name, "motion-pipeline");
  assert.match(p.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.doesNotMatch(p.name, /^(claude-|anthropic-|cc-plugin-)/);
  assert.match(p.version, /^\d+\.\d+\.\d+$/);
  assert.equal(p.author.name, "William Gordon");
  assert.equal(p.license, "UNLICENSED");
  assert.doesNotMatch(JSON.stringify(p), /internal|confidential/i);
  for (const k of ["html-to-video", "claude-code-plugin", "hyperframes"]) assert.ok(p.keywords.includes(k), k);
});

test("marketplace.json lists this plugin from the repository root", () => {
  const m = JSON.parse(read(".claude-plugin/marketplace.json"));
  assert.match(m.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.equal(typeof m.owner.name, "string");
  assert.deepEqual(m.plugins.map(p => [p.name, p.source]), [["motion-pipeline", "./"]]);
});

test("there are 17 skills and 4 agents", () => {
  assert.equal(skills.length, 17);
  assert.deepEqual(agents, ["licence-checker", "qa-reviewer", "render-worker", "research-scout"]);
});

for (const skill of skills) {
  test(`skill ${skill}: front matter follows the Agent Skills spec`, () => {
    const { data, body } = frontMatter(read(`skills/${skill}/SKILL.md`));
    assert.equal(data.name, skill, "name must equal the folder name");
    assert.match(data.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(data.name.length <= 64);
    assert.equal(typeof data.description, "string");
    assert.ok(data.description.length >= 40 && data.description.length <= 1024, `description is ${data.description.length} characters`);
    assert.match(data.description, /Use when/);
    assert.doesNotMatch(data.description, /[<>]/);
    for (const k of Object.keys(data)) assert.ok(["name", "description", "disable-model-invocation"].includes(k), `unexpected key ${k}`);
    assert.ok(body.trim().length > 200);
    assert.ok(body.split("\n").length < 500);
  });
}

test("skills that render, review, export or package are started by the person only", () => {
  const manual = skills.filter(s => frontMatter(read(`skills/${s}/SKILL.md`)).data["disable-model-invocation"] === "true");
  assert.deepEqual(manual, ["motion-deliver", "motion-handoff", "motion-render", "motion-room"]);
});

test("the five slot skills say they hold placeholders", () => {
  for (const s of ["motion-styles", "motion-craft", "motion-research", "motion-brand-blocks", "motion-audio"]) {
    const text = read(`skills/${s}/SKILL.md`);
    assert.match(text, /placeholder/i, s);
    assert.match(text, /This is a slot|is a slot\./, s);
  }
});

for (const agent of agents) {
  test(`agent ${agent}: front matter is complete and its skills exist`, () => {
    const { data, body } = frontMatter(read(`agents/${agent}.md`));
    assert.equal(data.name, agent);
    assert.ok(data.description.length >= 40 && data.description.length <= 1024);
    assert.match(data.tools, /^[A-Za-z]+(, [A-Za-z]+)*$/);
    assert.ok(["haiku", "sonnet", "opus", "inherit"].includes(data.model));
    for (const s of data.skills ?? []) {
      assert.ok(skills.includes(s), `${agent} preloads a missing skill: ${s}`);
      assert.notEqual(frontMatter(read(`skills/${s}/SKILL.md`)).data["disable-model-invocation"], "true", `${agent} preloads ${s}, which only the person can start`);
    }
    assert.ok(body.trim().length > 100);
  });
}

test("every skill or agent named in backticks exists", () => {
  for (const file of markdownFiles()) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/`(motion(?:-[a-z]+)*)`/g)) assert.ok(skills.includes(m[1]), `${file} names a missing skill: ${m[1]}`);
    for (const m of text.matchAll(/`([a-z]+-[a-z]+)` agent/g)) assert.ok(agents.includes(m[1]), `${file} names a missing agent: ${m[1]}`);
  }
});

test("every path written in a skill or agent exists in a clone of this repository", () => {
  for (const file of markdownFiles().filter(f => /\/(skills|agents)\//.test(f))) {
    const text = readFileSync(file, "utf8");
    assert.doesNotMatch(text, /CLAUDE_PLUGIN_ROOT/, `${file}: skills and agents use paths inside the clone`);
    for (const m of text.matchAll(/\bnode ((?:tools|skills|hooks)\/[\w./-]+\.mjs)/g)) assert.ok(existsSync(join(REPO, m[1])), `${file}: ${m[1]}`);
    for (const m of text.matchAll(/`((?:tools|skills|hooks|clients|pieces|room)\/[\w./-]+\.(?:mjs|md|json|html|css))`/g)) {
      if (/<|\*/.test(m[1])) continue;
      assert.ok(existsSync(join(REPO, m[1])), `${file}: ${m[1]}`);
    }
    for (const m of text.matchAll(/`(reference\/[\w./-]+)`/g)) assert.ok(existsSync(join(dirname(file), m[1])), `${file}: ${m[1]}`);
  }
});

test("a skill the model may not start is never handed to the model, only named as a command for the person", () => {
  const manual = skills.filter(s => frontMatter(read(`skills/${s}/SKILL.md`)).data["disable-model-invocation"] === "true");
  const router = read("skills/motion/SKILL.md");
  for (const s of manual) assert.ok(router.includes(`/motion-pipeline:${s}`), `the router has to give the command for ${s}`);
  for (const file of markdownFiles().filter(f => /\/(skills|agents)\//.test(f))) {
    const text = readFileSync(file, "utf8");
    for (const s of manual) {
      for (const m of text.matchAll(new RegExp("^.*`" + s + "`.*$", "gm"))) {
        if (file.endsWith(`skills/${s}/SKILL.md`)) continue;
        assert.match(m[0], new RegExp(`/motion-pipeline:${s}|person|started by`, "i"), `${file}: "${m[0].trim().slice(0, 90)}" sends the model to ${s}`);
      }
    }
  }
});

test("every relative link and image in the Markdown resolves", () => {
  for (const file of markdownFiles()) {
    const text = readFileSync(file, "utf8").replace(/```[\s\S]*?```/g, "");
    for (const m of text.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      const target = m[1].split("#")[0];
      if (!target || /^(https?:|mailto:)/.test(target)) continue;
      assert.ok(existsSync(join(dirname(file), target)), `${file} links to a missing file: ${target}`);
    }
  }
});

test("every routing eval points at a skill that exists", () => {
  const cases = readdirSync(join(REPO, "evals")).filter(d => statSync(join(REPO, "evals", d)).isDirectory());
  assert.ok(cases.length >= 5);
  for (const c of cases) {
    assert.match(read(`evals/${c}/prompt.md`), /^---\ndescription: .+\nmax_turns: \d+\n/);
    const m = /\?(motion(?:-[a-z]+)*)"'/.exec(read(`evals/${c}/graders/skill-fired.md`));
    assert.ok(m && skills.includes(m[1]), c);
  }
});

test("the README's two-minute commands name files that exist", () => {
  const readme = read("README.md");
  for (const m of readme.matchAll(/node ((?:tools|skills)\/[\w./-]+\.mjs)/g)) assert.ok(existsSync(join(REPO, m[1])), m[1]);
});

test("no file that ships is a leftover, a copy or a build product", () => {
  const tracked = [];
  (function walk(dir) {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if ([".git", ".claude", "node_modules", "renders", "versions", "demo-clips"].includes(e.name)) continue;
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p); else tracked.push(p.slice(REPO.length + 1));
    }
  })(REPO);
  for (const f of tracked) assert.doesNotMatch(f, /(\.bak|\.orig|\.log|\.tgz|\.zip|~|\.DS_Store|-v\d+\.|\bcopy\b)/i, f);
});

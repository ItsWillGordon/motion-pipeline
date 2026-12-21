#!/usr/bin/env node
// Licence gate for one piece: everything the composition loads needs a cleared row in the piece's LICENCES.md.
// usage: node tools/licences.mjs check <piece-dir>
// LICENCES.md holds one table with exactly these columns:
//   | Asset | Source | Licence | Commercial use | Attribution | Checked by | Date | Flag |
// Flag is V (read on the licence's own page), S (from a secondary source) or U (unclear).
// The gate fails when:
//   - a file under assets/, or a local file that any .html or .css in the piece loads, has no row
//     (tokens.css is generated and needs none; your own scene files get a row that says "own work")
//   - an .html or .css file loads anything by URL (src, href, url(), @import, srcset)
//   - a table in LICENCES.md has different columns, or a row is not commercial use "yes" with flag V
//   - the piece holds a symbolic link or a hidden file
// A person or the licence-checker agent does the reading. This script only refuses to let a gap through.
// It reads markup and stylesheets. It does not follow what a script loads at run time.
import { existsSync, readFileSync, readdirSync, lstatSync } from "node:fs";
import { join, resolve, relative, dirname, sep } from "node:path";
import { fileURLToPath } from "node:url";

const COLUMNS = ["asset", "source", "licence", "commercial use", "attribution", "checked by", "date", "flag"];
const BUILD_DIRS = new Set(["renders", "deliver", "handoff", "versions", "node_modules", ".hyperframes"]);   // output, never input
const GENERATED = new Set(["tokens.css"]);

// Returns { rows, badTables }. A table with any other header is reported, never skipped.
export function parseLicences(markdown) {
  const rows = [], badTables = []; let header = null, known = false;
  for (const line of String(markdown).split(/\r?\n/)) {
    if (!line.trim().startsWith("|")) { header = null; continue; }
    const cells = line.trim().replace(/^\||\|$/g, "").split("|").map(c => c.trim());
    if (cells.every(c => /^:?-{3,}:?$/.test(c))) continue;
    if (!header) {
      header = cells.map(c => c.toLowerCase());
      known = header.length === COLUMNS.length && COLUMNS.every((c, i) => header[i] === c);
      if (!known) badTables.push(cells.join(" | "));
      continue;
    }
    if (known) rows.push(Object.fromEntries(COLUMNS.map((c, i) => [c, cells[i] ?? ""])));
  }
  return { rows, badTables };
}

// Every file in the piece, with symbolic links and hidden files reported as problems.
function walk(root, dir = root, out = { files: [], problems: [] }) {
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name), rel = relative(root, p).split(sep).join("/");
    if (dir === root && BUILD_DIRS.has(name)) continue;
    let st; try { st = lstatSync(p); } catch (e) { if (e.code === "ENOENT") continue; throw e; }   // gone since it was listed
    if (st.isSymbolicLink()) { out.problems.push(`${rel} is a symbolic link`); continue; }
    if (name.startsWith(".")) { out.problems.push(`${rel} is a hidden file`); continue; }
    if (st.isDirectory()) walk(root, p, out);
    else if (st.isFile()) out.files.push(rel);
  }
  return out;
}

const ATTR = /\b(?:src|href|poster|data-composition-src|data-src|data-var-src|xlink:href)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
const SRCSET = /\bsrcset\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
const CSS_URL = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/gi;
const CSS_IMPORT = /@import\s+(?:"([^"]*)"|'([^']*)')/gi;

// The things a piece of markup or a stylesheet loads.
export function references(text, isCss = false) {
  const found = [], grab = re => { for (const m of text.matchAll(re)) found.push((m[1] ?? m[2] ?? m[3] ?? "").trim()); };
  if (!isCss) { grab(ATTR); for (const m of text.matchAll(SRCSET)) for (const part of (m[1] ?? m[2] ?? "").split(",")) found.push(part.trim().split(/\s+/)[0]); }
  grab(CSS_URL); grab(CSS_IMPORT);
  return found.filter(r => r && !r.startsWith("#") && !/^data:/i.test(r));
}

export const isRemote = ref => /^[a-z][a-z0-9+.-]*:/i.test(ref) || ref.startsWith("//");

export function checkLicences(pieceDir) {
  const root = resolve(pieceDir), { files, problems } = walk(root);
  const needRow = new Set(files.filter(f => f.startsWith("assets/")));
  for (const f of files.filter(f => /\.(html?|css|svg)$/i.test(f))) {
    for (const ref of references(readFileSync(join(root, f), "utf8"), /\.css$/i.test(f))) {
      if (isRemote(ref)) { problems.push(`${f} loads ${ref.slice(0, 80)} by URL`); continue; }
      const target = resolve(dirname(join(root, f)), decodeURI(ref.split(/[?#]/)[0]));
      const rel = relative(root, target).split(sep).join("/");
      if (rel.startsWith("..") || rel === "") { problems.push(`${f} loads ${ref.slice(0, 80)} from outside the piece`); continue; }
      if (!GENERATED.has(rel)) needRow.add(rel);
    }
  }
  const file = join(root, "LICENCES.md");
  let rows = [];
  if (existsSync(file)) {
    const parsed = parseLicences(readFileSync(file, "utf8"));
    rows = parsed.rows;
    for (const t of parsed.badTables) problems.push(`LICENCES.md has a table with columns the gate does not know (${t.slice(0, 80)})`);
  } else if (needRow.size) problems.push("LICENCES.md is missing");
  const listed = new Set(rows.map(r => r.asset.replace(/`/g, "")));
  for (const a of [...needRow].sort()) if (!listed.has(a)) problems.push(`${a} has no row`);
  for (const r of rows) {
    const name = r.asset.replace(/`/g, "") || "(unnamed row)";
    if (r["commercial use"].toLowerCase() !== "yes") problems.push(`${name}: commercial use is "${r["commercial use"] || "blank"}"`);
    if (r.flag.toUpperCase() !== "V") problems.push(`${name}: flag is ${r.flag || "blank"}, so the licence has not been read on its own page`);
    if (!r.licence) problems.push(`${name}: no licence named`);
  }
  return { ok: problems.length === 0, assets: needRow.size, rows: rows.length, problems };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, dir] = process.argv.slice(2);
  if (cmd !== "check" || !dir || !existsSync(dir)) { console.error("usage: licences.mjs check <piece-dir>"); process.exit(2); }
  const r = checkLicences(resolve(dir));
  for (const p of r.problems) console.log("FAIL " + p);
  console.log(`${r.ok ? "PASS" : "FAIL"}: ${r.assets} file${r.assets === 1 ? "" : "s"} that need${r.assets === 1 ? "s" : ""} a row, ${r.rows} licence row${r.rows === 1 ? "" : "s"}`);
  process.exit(r.ok ? 0 : 1);
}

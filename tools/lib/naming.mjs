// Versioned-render naming and the review manifest. Pure functions, no I/O.
//
// A cut is named   <stem>_<width>x<height>_<fps>fps_v<NNN>-<author>.<ext>
// and its helper files share the same base: _poster.png, _sheet.png, .room.json, .qa.json, .review.json

const STEM = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CUT = /^([a-z0-9]+(?:-[a-z0-9]+)*)_(\d+)x(\d+)_(\d+(?:\.\d{1,3})?)fps_v(\d{3,})-([a-z0-9]+)((?:_poster|_sheet)?)\.([a-z0-9.-]+)$/;

// Lowercase letters and digits only, so a name can never add a path separator or a second field.
export const cleanAuthor = value => String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 32);

export const isStem = value => typeof value === "string" && value.length <= 64 && STEM.test(value);

const positiveInt = (name, value) => {
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a whole number above zero, got ${value}`);
  return value;
};

// A frame rate as it goes in a file name: 30 stays "30", 30000/1001 becomes "29.97". It is never rounded to a whole number.
export function fpsLabel(fps) {
  if (!(typeof fps === "number" && Number.isFinite(fps) && fps > 0 && fps <= 1000)) throw new Error(`fps must be a number above zero, got ${fps}`);
  return String(Math.round(fps * 100) / 100);
}

export function cutBase({ stem, width, height, fps, version, author }) {
  if (!isStem(stem)) throw new Error(`stem must be lowercase words joined by hyphens, got "${stem}"`);
  const who = cleanAuthor(author);
  if (!who) throw new Error("every cut carries the author tag of the person who made it");
  positiveInt("width", width); positiveInt("height", height); positiveInt("version", version);
  return `${stem}_${width}x${height}_${fpsLabel(fps)}fps_v${String(version).padStart(3, "0")}-${who}`;
}

export function parseCutName(file) {
  const m = CUT.exec(String(file).split(/[\\/]/).pop());
  if (!m) return null;
  return { stem: m[1], width: +m[2], height: +m[3], fps: +m[4], version: +m[5], author: m[6], kind: m[7] ? m[7].slice(1) : "cut", ext: m[8] };
}

// The highest version among a list of file names for this stem: any author, any size, any extension.
// tools/lib/versions.mjs adds the claim files to this, so a number is never handed out twice.
export function nextVersion(files, stem) {
  let top = 0;
  for (const f of files) {
    const p = parseCutName(f);
    if (p && p.stem === stem && p.version > top) top = p.version;
  }
  return top + 1;
}

// For a root composition that mounts several scenes: show one host and hide the others.
// Returns the list of host ids and the edited HTML. Throws when the wanted host is missing.
const HOST = /<div id="([a-z0-9-]+)" data-composition-id="\1" data-composition-src=[^>]*>/g;
export function showOnly(html, wanted) {
  const hosts = [...html.matchAll(HOST)].map(m => m[1]);
  if (wanted === "main") return { hosts, html };
  if (!hosts.includes(wanted)) throw new Error(`no host "${wanted}" in index.html; hosts: ${hosts.join(", ") || "none"}`);
  const edited = html.replace(HOST, tag => {
    const id = /id="([^"]+)"/.exec(tag)[1];
    const clean = tag.replace(/ data-hidden(="[^"]*")?/g, "");
    return id === wanted ? clean : clean.replace(/>$/, " data-hidden>");
  });
  return { hosts, html: edited };
}

// Rows of the contact sheet so that it always covers the whole cut.
export function sheetLayout(duration, columns = 5) {
  const rate = duration > 8 ? 2 : 5;
  return { rate, columns, rows: Math.max(1, Math.ceil((duration * rate) / columns)) };
}

// The manifest the review room reads. Paths are file names beside the manifest, never absolute.
export function buildManifest({ piece, client, stem, version, author, width, height, fps, duration, codec, changes, sha256, renderer, renderSeconds, checkWarnings, now }) {
  const base = cutBase({ stem, width, height, fps, version, author });
  return {
    schema: 1,
    piece, client: client ?? null, stem, version, author: cleanAuthor(author),
    video: `${base}.mp4`, poster: `${base}_poster.png`, sheet: `${base}_sheet.png`,
    width, height, fps, duration,
    specs: `${width}x${height}, ${fpsLabel(fps)} fps, ${Number(duration).toFixed(2)} s, ${String(codec || "").toUpperCase() || "unknown codec"}`,
    sha256,
    changes: String(changes ?? "").slice(0, 500),
    renderer: renderer ?? null,
    renderSeconds: renderSeconds ?? null,
    checkWarnings: checkWarnings ?? null,
    createdAt: (now ?? new Date()).toISOString(),
  };
}

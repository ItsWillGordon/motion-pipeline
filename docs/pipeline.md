# The pipeline, stage by stage

Each stage reads files the stage before it wrote. Nothing is kept in a database, so the state of a piece is whatever is in its folder. That also means the files are records, not locks: anyone who can write to the folder can write one. What the tools add is that every QA report and every decision names the SHA-256 of the video it is about, so neither carries over to a changed file.

```
clients/<slug>/motion.json          the client's motion tokens
pieces/<piece>/
  BRIEF.md                          the brief and beat sheet
  piece.json                        client, size, frame rate, poster time
  index.html                        the composition, with its font block written by tools/tokens.mjs
  tokens.css                        generated from the client's tokens
  LICENCES.md                       one row per outside asset
  assets/                           outside assets, if any
  renders/                          cuts and everything known about them (not committed)
  versions/                         one small file per version number ever claimed (not committed)
room/index.html, room/data.js       the review page and the data it reads
```

## 1. Brief

`motion-brief` asks for what it cannot infer and writes `BRIEF.md`: where the piece plays, the size, the length, a beat sheet, an asset table and a table of every figure or claim with its source. A person approves it. Nothing in the tools checks that approval, so this gate depends on the skill being followed.

## 2. Motion tokens

One JSON file per client holds the colours, type, durations, easing curves, distances, stagger, minimum hold, frame rate, allowed styles and accessibility limits. `tools/tokens.mjs check` validates it. The `approved` field is `null` until a person signs it with a name and a date.

`tools/cut.mjs` refuses to cut from tokens nobody has approved. `--draft` overrides that and marks the manifest as a draft. A draft cut can be looked at and given notes. It can never be approved or delivered.

## 3. Compose

The composition is an HTML file. It reads its numbers from `tokens.css`, which `tools/tokens.mjs emit` writes from the client file, so the composition has no colours or timings of its own. The same command writes the brand's `@font-face` rules into the HTML, from fonts installed on the machine. The demo piece animates with the browser's Web Animations API, paused, so the renderer can seek to any frame.

## 4. Render

```
node tools/cut.mjs pieces/<piece> [scene] --changes "what changed"
```

In order, the tool:

1. Reads the author tag for this machine. No tag, no cut.
2. Loads `piece.json` and the client's tokens, and rewrites `tokens.css` and the font block.
3. Refuses a composition that names any font without an inline `@font-face` using `local()` sources. The renderer would swap or fetch it.
4. Copies the piece to a temporary folder. The renderer works there, so a run that is killed leaves the piece as it was.
5. Runs the renderer's own check and stops on errors.
6. Claims the next version number by creating `versions/<piece>-v<NNN>.json` with an exclusive create. Two cuts started at once get different numbers. Deleting `renders/` does not free a number, and a failed render uses its number up.
7. Renders with one worker at the pinned HyperFrames version, with its update check and telemetry turned off.
8. Prints the renderer's warnings. If one says a font was swapped or fetched, the render is thrown away.
9. Measures the file. If its size or frame rate is not what `piece.json` asks for, the cut is refused.
10. Names the file from the measurement, places it without overwriting anything, then writes a poster frame, a contact sheet covering the whole cut, and the manifest.

The manifest, `<name>.room.json`, holds the piece, client, version, author, measured specs, the video's SHA-256, the change note, the client's flash limit, the renderer version and the time. File paths in it are names beside the manifest, never full paths.

## 5. QA gates

```
node skills/motion-qa/scripts/qa.mjs <video> --write
```

Seven gates, described in [qa-gates.md](qa-gates.md). `--write` saves the report beside the video with the video's hash in it, along with any option that differed from its default. The exit code is 0 for a pass, 1 for a fail and 2 when the check could not run.

## 6. Licence gate

```
node tools/licences.mjs check pieces/<piece>
```

A person, or the `licence-checker` agent, reads each asset's licence and writes a row in `LICENCES.md`. The script then refuses gaps:

- a file under `assets/`, or any local file that an `.html` or `.css` file in the piece loads, with no row;
- anything loaded by URL, whether a script, a stylesheet, a font or an image;
- a row that does not allow commercial use, or whose licence was not read on its own page;
- a table whose columns are not the fixed eight, so a misspelt header cannot pass as "no rows";
- a symbolic link or a hidden file in the piece.

The reading comes before composing. The check runs again at review, because assets get added along the way.

## 7. Review room

```
node tools/room.mjs build
```

This writes `room/data.js` and the person opens `room/index.html` in a browser. The page shows each cut with its video, frame stepping, the QA table, the licence result, the contact sheet, a notes box and two buttons. Notes are stamped with the video time. Approve is off for a draft cut, and unless QA passed on that file and the licence gate passes. If the QA run used any limit other than the default, the page says which.

A static page cannot write into the project, so the decision is saved as a small download, `<name>.review.json`. The person files it:

```
node tools/room.mjs record <path to the downloaded file>
```

`record` checks the review against the file on disk before storing it beside the cut. It refuses a decision made on a different file, and refuses an approval of a draft or of a cut where QA has not passed. It never overwrites a decision: a second decision on the same cut is filed as `<name>.review-002.json`, and the last one stands.

## 8. Deliver

```
node tools/room.mjs approved pieces/<piece>/renders/<name>.room.json
```

It prints YES and exits 0 only when the cut is not a draft, the video still matches the hash in its manifest, QA passed on that file, the licence gate passes and a named person approved that file. The deliver and handoff skills, which the person starts, begin with this check. If the video changes after approval, the answer goes back to NO.

## The two hooks

- `hooks/guard-install.mjs` runs before every Bash command. Inside a motion project it blocks plugin installs and global package installs until the person has added the package name to `.motion-install-approved`.
- `hooks/remind-qa.mjs` runs after every Bash command. When a cut command printed its `ROOM` line, it reminds Claude that the cut still needs QA and a person's decision. When the command failed, it says no cut was made.

## The four agents

| Agent | Job | Tools |
|---|---|---|
| `qa-reviewer` | Runs the gates and returns the table | Read, Glob, Grep, Bash |
| `render-worker` | Runs a long render the person asked for and returns the manifest path | Bash, Read |
| `licence-checker` | Reads licence pages and returns rows | WebFetch, Read, Grep |
| `research-scout` | Runs a research brief and returns sourced rows | WebSearch, WebFetch, Read |

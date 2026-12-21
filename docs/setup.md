# Setup for real use

## How it is meant to be used

Clone this repository and work inside the clone. The tools, the client template and your own `clients/` and `pieces/` folders all live in it, and every command below runs from its root. Installing the plugin makes the skills, agents and hooks available to Claude Code in that clone. The skills name tools by their path in the clone, such as `node tools/cut.mjs`.

## What you need

| Tool | Needed for | Notes |
|---|---|---|
| Node 20 or newer | The QA gates, the tools, the tests | Developed on Node 22 |
| Node 22 or newer | Rendering | HyperFrames asks for it |
| ffmpeg and ffprobe | The QA gates, posters, contact sheets | Needs the `blackdetect`, `freezedetect` and `ebur128` filters, which standard builds include |
| HyperFrames 0.9.9 | Rendering | Open source, Apache-2.0, from HeyGen. Not included in this repository |
| Claude Code | Using the skills, agents and hooks | The tools also run on their own from a terminal |

`node tools/doctor.mjs` checks all of this and prints a fix for anything missing. It installs nothing and makes no network calls.

## Install the plugin

In Claude Code, inside the clone:

```text
/plugin marketplace add ItsWillGordon/motion-pipeline
/plugin install motion-pipeline@itswillgordon
```

The skills then appear as `/motion-pipeline:motion` and `/motion-pipeline:motion-*`. Four of them only run when you type them: `motion-render`, `motion-room`, `motion-deliver` and `motion-handoff`.

This public copy has not yet been installed through those two commands. Its manifests were checked by hand against the plugin and Agent Skills specs, and by the tests.

## HyperFrames and the network

The tools in this repository make no network calls of their own. Two things they start can.

- `tools/cut.mjs` runs `npx --yes hyperframes@0.9.9`. The first run downloads the package from npm. After that, `--offline` makes the cut tool use the cached copy and never ask npm.
- HyperFrames is a third-party tool. Its first render downloads a headless Chrome into its own cache. It can check for updates and send telemetry, and it fetches fonts: it maps common font names to families it bundles and downloads more weights for them.

What this repository does about the second:

- `tools/cut.mjs` sets `HYPERFRAMES_NO_UPDATE_CHECK=1`, `HYPERFRAMES_NO_TELEMETRY=1` and `DO_NOT_TRACK=1` for the renderer.
- `tools/tokens.mjs` writes the brand's `@font-face` rules into the composition's HTML with `local()` sources only, because the renderer looks for `@font-face` in the HTML and nowhere else.
- `tools/cut.mjs` refuses to render when any font-family in the composition has no such rule, and throws the render away if the renderer's log reports a font it swapped or fetched.

I have not audited the renderer's code. If you need a guarantee, deny it the network at the operating system level, which is how the demo was rendered.

The pin is `HYPERFRAMES_PIN` in `tools/cut.mjs`. Change it on purpose, cut the demo piece twice and run QA with `--compare` before trusting a new version.

## Set up a project

1. Set your author tag once per machine: `node tools/config.mjs set author <name>`. It is stored in `~/.config/motion-pipeline/settings.json` on macOS and Linux.
2. Copy `clients/_template/` to `clients/<slug>/` and fill in `motion.json` from the client's brand material.
3. Validate it: `node tools/tokens.mjs check clients/<slug>/motion.json`.
4. Have a person approve it and set `"approved": { "by": "<name>", "date": "<YYYY-MM-DD>" }`.
5. Ask Claude for a piece, or create `pieces/<piece>/` by hand with `piece.json`, `index.html` and `LICENCES.md`.

`piece.json`:

| Field | Meaning |
|---|---|
| `client` | The client's slug. Required |
| `width`, `height` | Whole numbers. What the render has to measure. Required |
| `fps` | A number such as 30 or 29.97. Required |
| `title` | Shown to people |
| `posterAt` | Seconds into the cut for the poster frame. Defaults to just before the end |

A piece needs no `package.json`. The renderer runs on a temporary copy of the piece folder.

## Commands

| Command | What it does |
|---|---|
| `node tools/doctor.mjs` | Checks the machine |
| `node tools/config.mjs [set author <name>]` | Prints or sets per-machine settings |
| `node tools/tokens.mjs check <motion.json>` | Validates a client's tokens |
| `node tools/tokens.mjs emit <piece-dir> [--check]` | Writes, or checks, the piece's `tokens.css` and the font block in its HTML |
| `node tools/cut.mjs <piece-dir> [scene] [--changes "text"] [--draft] [--offline]` | Cuts the next version |
| `node skills/motion-qa/scripts/qa.mjs <video> [options] [--write]` | Runs the QA gates |
| `node tools/licences.mjs check <piece-dir>` | Runs the licence gate |
| `node tools/room.mjs build` | Builds the review room |
| `node tools/room.mjs status` | Lists every cut and what it still needs |
| `node tools/room.mjs record <review.json>` | Files a decision exported from the review page |
| `node tools/room.mjs approved <x.room.json>` | Answers whether a cut may be delivered |
| `node skills/motion-handoff/scripts/notes-to-markers.mjs <x.review.json> --fps 30` | Review notes as a marker CSV |
| `node tools/make-test-clips.mjs [folder] [clips...]` | Makes synthetic clips for the gates |

The QA options are listed in [qa-gates.md](qa-gates.md).

## Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `MOTION_ROOT` | the current folder | The folder that holds `clients/` and `pieces/` |
| `MOTION_AUTHOR` | none | Author tag for this run. Overrides the settings files |
| `MOTION_CONFIG` | `~/.config/motion-pipeline/settings.json` | Where the per-machine settings live |
| `MOTION_FFMPEG`, `MOTION_FFPROBE` | `ffmpeg`, `ffprobe` | Paths to the two programs |
| `MOTION_RENDERER` | none | A Node script to run in place of the HyperFrames CLI. The tests use it |

`motion.config.json` in the project can hold shared defaults (see `motion.config.example.json`). An `author` in it is ignored when the project sits in a synced folder: iCloud Drive, Dropbox, OneDrive, Google Drive or anything under `Library/CloudStorage`.

## The install guard

Inside a motion project, the `guard-install` hook blocks plugin installs and global package installs (npm, pnpm, yarn) that Claude tries to run. To allow one, add the package name on its own line to `.motion-install-approved` in the project folder and have Claude run the command again. The file is git-ignored. Outside a motion project the hook does nothing. It is a reminder for an assistant and is not a security boundary.

## What is not committed

`pieces/*/renders/`, `pieces/*/versions/`, `room/data.js` and `demo-clips/` are local output and are git-ignored. Keep renders somewhere backed up if they matter. Keep `versions/` with them: it is what stops a version number being handed out twice.

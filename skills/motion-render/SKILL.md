---
name: motion-render
description: Cuts the next versioned render of a piece with tools/cut.mjs (renderer check, single-worker HyperFrames render, poster, contact sheet, review manifest). Use when the person says "cut a new version", "render the piece", "render v002" or "make a final". Started by the person, never automatically.
disable-model-invocation: true
---

# Motion render (a cut)

## Rules

- A version number is never reused and a file is never overwritten.
- Finals render with one worker. `tools/cut.mjs` enforces it and pins the HyperFrames version.
- A cut that fails the check or the render is reported as failed.
- A cut is not done until `motion-qa` has passed on that file and a person has decided in the review room. Do not say it is done before then.
- A `--draft` cut can be looked at and given notes. It can never be approved or delivered.

## Steps

1. Pre-flight: `node tools/config.mjs` shows an `author`. On a new machine run `tools/doctor.mjs` first.
2. From the project root:
   `node tools/cut.mjs pieces/<piece> [scene] --changes "what changed"`
   Leave `scene` out for a piece with one scene. Add `--draft` only when the person knows the tokens are not approved yet. Add `--offline` to use the HyperFrames CLI already in the npx cache.
   The tool refuses a composition that names a font with no inline `@font-face` using `local()` sources, because the renderer would swap or fetch it.
3. Read the output. Exit code 1 is setup, 2 means the renderer's check failed, 3 means the render failed, the file did not match `piece.json`, or the renderer swapped or fetched a font. Lines that start with `RENDERER` are the renderer's own warnings. Pass them on to the person.
4. The last line is `ROOM <path>.room.json`. The files are in `pieces/<piece>/renders/`:
   `<piece>_<width>x<height>_<fps>fps_v<NNN>-<author>.mp4`, `_poster.png`, `_sheet.png` and `.room.json`.
5. Run `motion-qa` on the cut with `--write`. The `qa-reviewer` agent can do it and return the table.
6. Tell the person the version, the specs, the render time, the warnings and the QA verdict, then tell them to type `/motion-pipeline:motion-room` to review it.

## Long renders

Use the `render-worker` agent for renders that would flood the conversation. It returns the `ROOM` line and a pass or fail.

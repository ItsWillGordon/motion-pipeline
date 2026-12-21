---
name: motion-deliver
description: Exports an approved cut to delivery files with ffmpeg (H.264 master, loudness-normalised audio, other sizes) and re-checks each export. Use when the person says "export for this platform", "make the delivery files", or "reframe to vertical". Started by the person.
disable-model-invocation: true
---

# Motion deliver

## Rules

- Export only from a cut the review room clears:
  `node tools/room.mjs approved pieces/<piece>/renders/<name>.room.json`
  If it prints NO, stop and tell the person why.
- Never overwrite a file. Exports go in `pieces/<piece>/deliver/` and keep the cut's version number in their names.
- Nothing is uploaded, posted or sent from here.
- Do not crop type or a logo to fit a platform. A different shape with type in it is a new cut at that size, which the person starts with `/motion-pipeline:motion-render`.

## Steps

1. Ask which platforms. Read each platform's own current spec page for size, length and codec. Specs change, so do not work from memory.
2. A different aspect ratio: set the size in `piece.json`, re-cut, and take that cut through QA and the room.
3. Transcode with the commands in `reference/recipes.md`.
4. Audio: normalise in two passes to the target in the brief (`motion-audio`).
5. Captions: deliver the SRT beside the video (`motion-captions`).
6. Run `motion-qa` on every export a client will see. An export that fails is reported as failed.
7. List the files with their size and specs.

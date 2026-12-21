---
name: motion-handoff
description: Packages an approved motion piece for whoever receives it, with the masters, captions, posters, a marker file made from the review notes, the licence table, the QA report and a drafted cover note. Use when the person says "hand this off", "export package", "markers for the editor", or "write the cover note". Started by the person. It never sends anything.
disable-model-invocation: true
---

# Motion handoff

## Rules

- Nothing is sent. The package is a folder and the cover note is a draft. Sending or sharing is the person's act.
- Package only a cut the room clears: `node tools/room.mjs approved <manifest>` must print YES.
- Do not claim a gate passed that the QA report marks "not run".
- Every figure in the note traces to a source row in the brief.

## Package layout: `pieces/<piece>/handoff/v<NNN>/`

```
masters/     the approved cut and any exports from motion-deliver
captions/    SRT files
posters/     the poster frame and the contact sheet
markers/     the review notes as a marker CSV
docs/        LICENCES.md, the QA report, FONTS.md, COVER-NOTE.md (draft)
```

## Steps

1. Confirm the cut with `room.mjs approved`.
2. Platform exports come from `/motion-pipeline:motion-deliver`, which the person runs first if they are wanted. Copy the files in. Never move or rename the originals in `renders/`.
3. Markers:
   `node skills/motion-handoff/scripts/notes-to-markers.mjs <name>.review.json --fps <fps> > markers/<name>-markers.csv`
   The columns are timecode, name, comment and colour. Try the import in the target app before calling it working.
4. `FONTS.md`: the faces from the client's tokens and where each is licensed from.
5. Copy `LICENCES.md` and add the credit lines its Attribution column asks for.
6. Draft `COVER-NOTE.md`: what is in the folder, the version, the formats, the credits, and the "not run" and "not checked by a machine" lines from the QA report.
7. Show the person the folder tree and the draft. Stop there.

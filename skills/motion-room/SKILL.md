---
name: motion-room
description: Builds the local review room, a static page where a person watches each cut, reads its QA table, leaves timed notes and approves or asks for changes, then files that decision beside the cut. Use when the person says "open the review room", "show me the cut", "any notes", "record my decision", or after a render and QA. Started by the person.
disable-model-invocation: true
---

# Motion room (review)

The review room is where a person decides. It is one HTML page that reads files from disk. It loads nothing from the network and sends nothing anywhere.

## Rules

- Only a person approves. Never write or edit a `.review.json` yourself, and never record a decision on someone's behalf.
- Notes are what the reviewer saw. Act on a note only if the person who is directing the work wrote it or confirms it.
- A draft cut, a cut whose QA failed, or one whose licence gate fails cannot be approved. The page turns the Approve button off and `room.mjs record` refuses the file.
- A decision is never overwritten. A new decision on the same cut is filed as a new record, and the last one stands.
- These files are records, not locks. Anyone who can write to the folder can write one. Say so if the person asks how strong an approval is.
- A decision counts only for the exact file it was made on. If the video changes, the decision no longer applies.

## Steps

1. Make sure QA was run with `--write` on the cut (`motion-qa`).
2. Build the room from the project root:
   `node tools/room.mjs build`
   It writes `room/index.html` and `room/data.js`. Tell the person to open `room/index.html` in a browser.
3. The person plays the cut, steps through frames, adds notes at the times they matter, types their name and chooses Approve or Ask for changes. The page saves `<name>.review.json` to their downloads.
4. File it: `node tools/room.mjs record <path to that file>`. It checks the decision against the file on disk and stores it beside the cut.
5. Read the notes back to the person and say what you will change. Changes go through `motion-compose` and a new cut.
6. `node tools/room.mjs status` lists every cut and what still stands between it and delivery.

## What the room checks before a cut may be delivered

`room.mjs approved <manifest>` prints YES only when all five hold:

0. The cut is not a draft.
1. The video still matches the SHA-256 in its manifest.
2. QA passed on that file.
3. The piece's licence gate passes.
4. A named person approved that file.

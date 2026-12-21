---
name: motion-qa
description: Runs the automatic quality gates on a rendered cut before a person sees it (spec, black frames, frozen frames, flash safety, loudness, caption limits, determinism) and lists what a machine cannot judge. Use when someone says "QA this cut", "check the render", "flash test", "is it safe to show", or "does it meet the spec".
---

# Motion QA

## Rules

- Report only what was measured. A gate that did not run is "not run". Never mark it as passed.
- QA is read-only on the cut. It never edits a composition or a render.
- A cut that fails a gate cannot be approved in the review room. Re-cut it.
- Any option that differs from its default is written into the report and shown in the review room. Never change one without telling the person.
- Always end with the list of things a machine did not check.

## Run it

```
node skills/motion-qa/scripts/qa.mjs <video> --write
```

`--write` saves `<name>.qa.json` and `<name>.QA.md` beside the video. The review room reads the JSON, and it only counts for the exact file it was run on.

The expected size and frame rate come from the cut's `.room.json`. For any other video pass `--expect 1920x1080@30`. Exit code 0 means every gate that ran passed, 1 means a gate failed, 2 means the check could not run.

## The gates

| # | Gate | Fails when | Option |
|---|---|---|---|
| 1 | Spec | Not H.264, not `yuv420p`, not tagged BT.709, odd size, wrong size or frame rate, or the index is after the media data | `--expect` |
| 2 | Black frames | Any span of 0.1 s or longer where 98% of the picture is darker than level 0.03 (about #070707) | `--max-black`, `--black-level` |
| 3 | Frozen frames | Any unchanged span of 2 s or longer | `--max-freeze`, `--freeze-noise` |
| 4 | Flash safety | A quarter of the frame or more has over 3 flashes in any one second. The client's `a11y.flashesPerSecondMax` lowers the limit | `--flash-limit`, `--flash-area` (both can only be tightened) |
| 5 | Loudness | Outside -16 LUFS by more than 1 LU, or true peak above -1 dBTP. Not run without audio | `--loudness-target`, `--loudness-tolerance`, `--true-peak` |
| 6 | Caption limits | A line over 42 characters, more than 2 lines, over 20 characters a second, or cues out of order. Not run without an SRT. These limits have no flag | `--captions` |
| 7 | Determinism | A second render decodes to different frames. Not run without a second render, and the same file twice is refused | `--compare` |

Sources and the reasoning for each default are in `reference/gates.md`.

## When a default does not fit the piece

A deliberate fade from black or a long final hold can fail gates 2 and 3. Do not loosen a limit without telling the person. Say which gate failed, what was measured and what limit would pass, and let the person decide. The codec, pixel format, colour and caption limits are fixed.

## Not checked by a machine

Taste, message fit, brand use, readability, safe zones, facts and figures on screen, and anything legal. The person judges these in `motion-room`.

## Agent

The `qa-reviewer` agent runs this and returns the table. It is read-only.

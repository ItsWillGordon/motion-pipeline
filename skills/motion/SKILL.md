---
name: motion
description: Entry point for the motion graphics pipeline (HTML compositions rendered to video with HyperFrames, automatic QA gates, a local review room). Routes a request to the right motion-* skill. Use when someone says "make a motion piece", "logo sting", "cut a new version", "QA this render", "open the review room", or asks what the pipeline can do.
---

# Motion pipeline: routing

This skill only routes. Load the skill it names, then follow that one.

## The order of a piece

1. `motion-brief`: the brief and beat sheet. A person approves it.
2. `motion-system`: the client's motion tokens exist and a person has approved them.
3. `motion-assets`: every outside asset has a licence row before it enters the piece.
4. `motion-compose`: the composition is built from the beat sheet and the tokens.
5. Render: a versioned cut. Nothing is ever overwritten. The person starts it with `/motion-pipeline:motion-render`.
6. `motion-qa`: the automatic gates run on that exact file.
7. Review: a person watches the cut, leaves notes and decides. The person starts it with `/motion-pipeline:motion-room`.
8. Deliver and hand off, only for a cut the room says may be delivered. The person starts these with `/motion-pipeline:motion-deliver` and `/motion-pipeline:motion-handoff`.

Steps 5 to 7 repeat until the person approves.

## Four steps only the person can start

Rendering, reviewing, delivering and handing off are commands the person types. You cannot load those four skills yourself. When the work gets to one of them, stop, say what is ready, and tell the person which command to type.

## Routing

| The request is about | Use |
|---|---|
| A new piece, a loose idea, a beat sheet | `motion-brief` |
| A client's motion tokens, `clients/<slug>/motion.json` | `motion-system` |
| Which style a piece uses | `motion-styles` (a slot with placeholder entries) |
| Movement and technique ideas | `motion-craft` (a slot with placeholder entries) |
| Reusable scenes | `motion-brand-blocks` (a slot with placeholder entries) |
| Building or editing a composition | `motion-compose` |
| Cutting the next version | Tell the person to type `/motion-pipeline:motion-render` |
| Checking a cut, a flash test, a contact sheet | `motion-qa` |
| Captions, SRT files | `motion-captions` |
| Sound cues and loudness | `motion-audio` (a slot with placeholder entries) |
| Stock, fonts, icons, music, any licence question | `motion-assets` |
| A Figma frame as the source | `motion-figma` |
| Reviewing, notes, the decision | Tell the person to type `/motion-pipeline:motion-room` |
| Platform exports | Tell the person to type `/motion-pipeline:motion-deliver` |
| The package for whoever receives the piece | Tell the person to type `/motion-pipeline:motion-handoff` |
| Background research | `motion-research` (a slot with placeholder entries) |

## Rules every motion skill follows

- Nothing is sent, posted, published or installed without the person's say so.
- No invented numbers, dates or claims on screen. Every figure traces to a source row in the brief.
- A cut is not done until QA has passed on that file and a person has decided in the review room.
- A gate that did not run is reported as "not run". It is never implied to have passed.
- Work inside a clone of the motion-pipeline repository. The tools are in its `tools/` folder and run from its root, for example `node tools/doctor.mjs`. The same folder holds `clients/` and `pieces/`.

## First run on a machine

Run `node tools/doctor.mjs`. If it reports no author tag, ask the person for the name they want on their cuts and run `node tools/config.mjs set author <name>`. Never guess the name and never take it from the system user or git.

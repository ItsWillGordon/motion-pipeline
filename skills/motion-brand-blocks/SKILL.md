---
name: motion-brand-blocks
description: The blocks slot of the motion pipeline, where a studio keeps its reusable scenes. Ships with three placeholder entries and points at the demo piece as a worked example. Use when someone asks for "a reusable scene", "a title card", "a lower third", "an end card", or wants to add a block.
---

# Blocks slot (placeholders)

This is a slot. A working studio keeps its own reusable scenes here, built on its brand. Those scenes are not part of this repository. The entries below are placeholders.

| Block | What it would be |
|---|---|
| `title-card` | One line of type that enters, holds and exits |
| `lower-third` | A name and a role along the bottom of the frame |
| `end-card` | A mark and one line, held at the end |

## A worked example

`pieces/northfield-logo-sting/index.html` in this repository is a full scene for a fictional brand. It shows the three things every block needs:

1. It reads its colours, durations, easing curves and distances from `tokens.css`, and its font faces are written into the HTML by `tools/tokens.mjs`.
2. Its motion is a function of time, so the renderer can seek to any frame.
3. It uses no outside assets, so its `LICENCES.md` table is empty.

## Adding a block

Build it as a scene in a piece first (`motion-compose`), get that piece approved in the review room, then copy the scene here with a short note on what it is for.

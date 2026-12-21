---
name: motion-craft
description: The craft slot of the motion pipeline, where a studio keeps its own movement and technique notes. Ships with three placeholder entries (enter, hold, exit). Use when someone asks "how should this move", "what technique fits this beat", or wants directions before a brief.
---

# Craft slot (placeholders)

This is a slot. A working studio keeps its movement library, its techniques and the way it develops ideas here. That material is the studio's method and is not part of this repository. The entries below are placeholders that show the shape of an entry.

| Entry | What it is | Tokens it uses |
|---|---|---|
| `enter` | An element arrives and settles | `easing.enter`, a `duration` |
| `hold` | The finished frame stays up long enough to read | `hold.minimum` |
| `exit` | An element leaves | `easing.exit`, a `duration` |

## How the pipeline uses the slot

- `motion-brief` can ask this slot for directions before the beat sheet is written.
- `motion-compose` reads an entry for the beat it is building.
- Whatever an entry suggests, the numbers still come from the client's tokens (`motion-system`).

## Replacing the placeholders

Add one entry per movement or technique. If the library grows large, keep it in `reference/` files and have this skill point at one entry at a time.

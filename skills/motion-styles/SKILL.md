---
name: motion-styles
description: The styles slot of the motion pipeline. Lists the styles a piece may use and how a client file picks from them. Ships with three placeholder styles (fade, slide, scale). Use when someone asks "which style should this piece use", "what styles are there", or when a brief or a client's motion tokens need a style name.
---

# Styles slot (placeholders)

This is a slot. In a working studio it holds the studio's own style library and the rules for keeping a run of pieces from looking alike. That library is the studio's method and is not part of this repository. The three entries below are placeholders so that every reference to a style resolves.

| Style | What moves | Placeholder note |
|---|---|---|
| `fade` | Opacity only | The quietest option |
| `slide` | Position, by a `distance` token | Enters along one axis |
| `scale` | Size, from slightly small to full | Use for a single shape or mark |

## How the pipeline uses the slot

- A client's `motion.json` lists the styles it allows in `styles`. `tools/tokens.mjs check` refuses a name that is not in this table.
- A brief names one style from the client's list (`motion-brief`).
- `motion-compose` builds the piece with that style and the client's tokens.

## Replacing the placeholders

Replace the table with your own styles, and update `STYLE_SLOT` in `tools/tokens.mjs` to match, so the check keeps refusing names that do not exist.

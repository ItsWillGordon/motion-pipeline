---
name: motion-brief
description: Turns a motion idea into a brief, a beat sheet and an asset list that a person signs off, asking only for what cannot be inferred. Use when someone says "new motion piece", "brief for a video", "storyboard this", "beat sheet", or starts a piece with no brief yet.
---

# Motion brief

## Rules

- Ask for what you cannot infer. Never fill a gap with an invented figure, price, date, quote or claim.
- Every figure that will be on screen needs a row in the brief's "Figures and claims" table with its source.
- The brief is a draft until a person approves it. Only an approved beat sheet goes to `motion-compose`.

## Steps

1. Read `clients/<slug>/motion.json`. If the client has no file, or nobody has approved it, stop and use `motion-system`.
2. Infer what you can from the request and the client folder. List what is still unknown.
3. Ask for the unknowns in one message. They are the fields of the template that you could not fill in.
4. Write `pieces/<piece>/BRIEF.md` from `reference/brief-template.md`. Piece folder names are lowercase words joined by hyphens.
5. Write `pieces/<piece>/piece.json` with `title`, `client`, `width`, `height` and `fps`. The render and the spec gate read it.
6. Pick the style from the client's `styles` list (`motion-styles`).
7. Mark each asset with its `motion-assets` status. Anything pending blocks `motion-compose`.
8. Stop and ask the person to approve the brief.

## Output

`pieces/<piece>/BRIEF.md` with status `draft`, and `pieces/<piece>/piece.json`.

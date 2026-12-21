---
name: motion-system
description: Creates and checks a client's motion tokens file (motion.json) with colours, type, durations, easing curves, distances, stagger, hold and accessibility limits, and records who approved it. Use when someone says "motion tokens", "set up a new client for motion", "what easing do we use", or "update motion.json".
---

# Motion tokens (one file per client)

A composition takes every colour, duration, easing curve and distance from its client's tokens. It carries no numbers of its own, so two pieces for the same client move the same way.

## Rules

- Colours and type come from the client's own brand material. Never guess a hex value or a typeface. Leave unknowns out and list them as open.
- A new file has `"approved": null`. Only a person approves it, and only then does `tools/cut.mjs` cut from it without `--draft`.
- Do not edit an approved file without the approver's say so. After an edit, approval is asked for again.
- A client file may tighten the flash limit. It can never raise it above 3 a second. The limit is copied into each cut's manifest and the flash gate uses it.

## New client

1. Copy `clients/_template/motion.json` to `clients/<slug>/motion.json`. Set `client` and `name`.
2. Fill `colour` and `type.faces` from the brand material. Each face lists font names installed on the render machine, tried in order.
3. Keep the template's durations and easing curves as a starting point, or replace them with the client's own.
4. Pick the allowed `styles` from the styles slot (`motion-styles`).
5. Validate: `node tools/tokens.mjs check clients/<slug>/motion.json`.
6. Show the person the file as a short table and ask for approval. On a yes, set `"approved": { "by": "<name>", "date": "<YYYY-MM-DD>" }`.

## Fields

| Field | Meaning |
|---|---|
| `colour.ground`, `colour.light`, `colour.accent` | Six digit hex colours |
| `type.faces` | A list of `{ "weight", "local": [font names] }`. Fonts installed on the machine only |
| `duration.*` | Whole milliseconds |
| `easing.*` | `linear` or a `cubic-bezier()` with x values from 0 to 1 |
| `distance.*` | A fraction of the frame's short side |
| `stagger` | Milliseconds between items that arrive in sequence |
| `hold.minimum` | Milliseconds the finished frame stays up |
| `fps` | Frame rate for this client's pieces |
| `styles` | The styles this client may use, from the styles slot |
| `a11y.flashesPerSecondMax`, `a11y.reducedMotion` | Flash limit (0 to 3) and the reduced-motion variant |

`node tools/tokens.mjs emit pieces/<piece>` writes the piece's `tokens.css` and the `@font-face` block inside each of its `.html` files from the client file. `tools/cut.mjs` does this on every cut.

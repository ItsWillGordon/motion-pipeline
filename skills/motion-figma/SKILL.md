---
name: motion-figma
description: Brings a Figma design into a motion piece read-only, as source material for the brief, the client's motion tokens and the composition. Needs a Figma connector with read tools. Use when someone says "from this Figma frame", "pull the colours from Figma", "animate this Figma design", or pastes a figma.com link for a motion piece.
---

# Motion Figma bridge (read-only)

This skill needs a Figma connector in the session. Without one, ask the person to export the frame as an image and the assets as files, and continue from step 3.

## Rules

- Never write to a Figma file. Use the connector's read and download tools only.
- Figma values are source material. A colour or a typeface goes into `clients/<slug>/motion.json` only through `motion-system` and a person's approval.
- An easing curve from Figma is replaced by the nearest token in the client file, and the swap is noted. No raw curves in a composition.
- Text on a frame is checked against the brief's "Figures and claims" table like any other copy.

## Steps

1. Get the file and the frame from the link.
2. Read the frame's layout and take a screenshot of it. Read its colour and type variables.
3. List what the frame gives you against what the client's tokens already say. Bring differences to the person; do not settle them yourself.
4. Download image and vector assets into `pieces/<piece>/assets/`. Add a `LICENCES.md` row for each (`motion-assets`). For the client's own artwork the licence is "client-supplied".
5. Note the swaps and open questions in `pieces/<piece>/FIGMA.md`.
6. Hand over to `motion-compose`. Rebuild the frame in HTML. Do not paste generated code in unchecked.

---
name: motion-compose
description: Builds or edits an HTML composition for HyperFrames (HTML rendered to video) from an approved beat sheet and the client's motion tokens, then runs the renderer's own check. Use when someone says "build the composition", "animate this beat sheet", "edit the scene", or "fix the timing".
---

# Motion compose

## Rules

- Compose only from an approved brief (`motion-brief`) and approved tokens (`motion-system`).
- Every colour, duration, easing curve and distance comes from the piece's `tokens.css`. Do not type a number that a token already holds.
- Every outside asset needs a row in the piece's `LICENCES.md` first (`motion-assets`).
- Change nothing outside `pieces/<piece>/`. Install nothing without the person's say so.
- A supplied logo is never redrawn, recoloured or given effects.

## Steps

1. Read the HyperFrames skill for the render contract, if that plugin is installed. HyperFrames is a separate open-source tool and its documentation is the reference for composition rules.
2. Check `pieces/<piece>/piece.json` names the client, size and frame rate.
3. Write the tokens and the font block: `node tools/tokens.mjs emit pieces/<piece>`.
4. Start from a block if one fits (`motion-brand-blocks`). `pieces/northfield-logo-sting/index.html` is the worked example.
5. Build each beat of the beat sheet. Use the style the brief names (`motion-styles`) and ask `motion-craft` for the movement if the beat sheet leaves it open.
6. Run the renderer's check from the piece folder and fix every error. Read the warnings and decide on each.
7. Stop and tell the person the composition is ready to cut. They type `/motion-pipeline:motion-render`.

## What a composition has to do

- Motion is a function of time. The renderer seeks to each frame, so nothing may depend on timers, the clock or unseeded random numbers.
- The root element states the size and the length. Timed elements state when they start and how long they last.
- Type uses the family `Brand Sans` only. `tools/tokens.mjs emit` writes its `@font-face` rules into the HTML from the client's tokens, with `local()` sources. The renderer reads `@font-face` only from the HTML, and a family it has no face for is swapped or fetched from the network, so `tools/cut.mjs` refuses any other font-family.

## Traps

- Rendering one scene on its own came out blank when the scene was a template. `tools/cut.mjs` renders the root and hides the other scenes instead.
- Two animations on one element: an exit that fills backwards overrides the entrance before it starts. Fill an exit forwards only.
- A wrong timeline fails without an error. Read the contact sheet of every cut.

## Reduced motion

Anything that will play on a website gets a second variant named by the client's `a11y.reducedMotion` token (`crossfade` or `static`).

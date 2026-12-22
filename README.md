# HTML to video pipeline with automatic QA gates, built on HyperFrames

An AI assistant can build a motion piece quickly, and then there is a pile of renders nobody has checked. This plugin puts gates between the render and the send. Scripts measure spec, black and frozen frames, flashes, loudness and captions. A person judges everything else. A cut cannot be delivered until both have passed that exact file.

![Four frames from the rendered demo logo sting: a grey square fades in, an orange marker arrives at its corner, and the words Northfield Studio rise beside it](docs/img/sting-frames.png)

motion-pipeline is a Claude Code plugin and an HTML to video pipeline. It covers the brief, motion tokens, HTML compositions rendered with HyperFrames, versioned renders, automatic video QA with ffmpeg, a licence check, and a review room where a person approves.

## Try the video QA gates in two minutes

You need ffmpeg and Node 20 or newer. The gates need neither the plugin nor HyperFrames.

```bash
git clone https://github.com/ItsWillGordon/motion-pipeline
cd motion-pipeline
node tools/make-test-clips.mjs
node skills/motion-qa/scripts/qa.mjs demo-clips/good.mp4 --expect 640x360@30
node skills/motion-qa/scripts/qa.mjs demo-clips/bad-black.mp4 --expect 640x360@30
```

The first command makes two four-second test patterns with ffmpeg, one clean and one with a second of black in the middle. This is the full output for the clean one:

```text
QA good.mp4

| # | Gate | Result | Measured |
|---|---|---|---|
| 1 | Spec | pass | 640x360, 30 fps, 4.00 s, h264, yuv420p, bt709, fast start |
| 2 | Black frames | pass | no black span of 0.1 s or longer |
| 3 | Frozen frames | pass | no frozen span of 2 s or longer |
| 4 | Flash safety | pass | worst one-second window has 1 flash from 0.00 s (limit 3, 120 frames) |
| 5 | Loudness | not run | no audio stream |
| 6 | Caption limits | not run | no captions file |
| 7 | Determinism | not run | no second render given |

Verdict: PASS
Not run: loudness, captions, determinism
Options changed from the defaults: none
Not checked by a machine: taste, message fit, brand use, readability, safe zones, facts and figures on screen, legal
```

The bad one exits with code 1. Apart from the file name, two lines of its output differ. This is an excerpt:

```text
| 2 | Black frames | fail | black from 1.50 to 2.53 s (limit 0.1 s) |
Verdict: FAIL (black)
```

A span's end time can differ by a frame between ffmpeg versions.

## Why it exists

A cut is not done until it has passed QA and a person has decided on it. So renders get version numbers that are never reused, the checks are scripts with exit codes, and an approval names the video's SHA-256, so it cannot carry over to a file nobody looked at.

This repository is the machinery: 17 skills, 4 agents, 2 hooks, the tools, a review page, a client template, a fictional demo brand and the tests. Five of the skills (`motion-styles`, `motion-craft`, `motion-research`, `motion-brand-blocks`, `motion-audio`) are slots with placeholder entries such as `fade`, `slide` and `scale`, because the libraries they would hold are not published. The private version is used for production work and stays private. The review page and the single QA command were written for this public copy.

## How the HTML to video pipeline works

![Brief and tokens are approved by a person, compose and render make a versioned cut, QA gates and the licence gate run automatically, then a person decides in the review room](docs/img/pipeline.svg)

| Stage | Who decides | What enforces it |
|---|---|---|
| Brief | A person | `skills/motion-brief` |
| Motion tokens per client | A person | `tools/tokens.mjs` |
| Compose | The assistant, from the tokens | `skills/motion-compose` |
| Render | A script | `tools/cut.mjs` |
| QA gates | A script | `skills/motion-qa/scripts/qa.mjs` |
| Licence gate | A script | `tools/licences.mjs` |
| Review | A person | `room/index.html`, `tools/room.mjs` |
| Deliver | A script checks, a person sends | `tools/room.mjs approved` |

A cut is named `<piece>_<width>x<height>_<fps>fps_v<NNN>-<author>.mp4`, with the size and frame rate measured from the file. [docs/pipeline.md](docs/pipeline.md) walks through each stage.

## Video QA gates

Seven gates run on the video: spec, black frames (ffmpeg black frame detection), frozen frames, flash safety after WCAG 2.3.1, loudness, caption limits and determinism. The licence gate runs on the piece folder. [docs/qa-gates.md](docs/qa-gates.md) has each gate's limit, its source, its script and test, and which limits have a flag. A flag that changes a limit is written into the QA report and shown in the review room.

## The demo piece, rendered and checked

Northfield Studio and its client are fictional. Any resemblance to a real business is a coincidence. Its [motion tokens](clients/northfield/motion.json) (two greys, one accent, a font already on the machine) drive a five-second [logo sting](pieces/northfield-logo-sting/index.html) made of CSS shapes.

![The Northfield Studio logo sting: a light square grows in, an orange marker slides to its corner, the two words rise, hold and leave](docs/img/northfield-logo-sting.gif)

The demo was cut twice with HyperFrames 0.9.9 on a Mac with the network denied, and the gates were run on each cut against the other. Spec, black frames, frozen frames, flash safety and determinism passed. Loudness and captions were not run, because the piece has neither. This is the review room with those two cuts loaded:

![The review room page: a list of cuts, the video with frame stepping, the QA table, notes and the Approve and Ask for changes buttons](docs/img/review-room.png)

## Use it for real

Clone this repository and work inside the clone, where the tools, the client template and your `clients/` and `pieces/` folders live. Installing the plugin makes the skills, agents and hooks available to Claude Code in that clone:

```text
/plugin marketplace add ItsWillGordon/motion-pipeline
/plugin install motion-pipeline@itswillgordon
```

I have not run these two commands against a live Claude Code install, so treat the marketplace name as unverified. The tools and the QA gates work from a plain clone either way.

Rendering needs [HyperFrames](https://github.com/heygen-com/hyperframes), an open-source HTML to video tool from HeyGen under the Apache-2.0 licence. It is not included here, and this project is not affiliated with HeyGen, HyperFrames or Anthropic. `tools/cut.mjs` runs `npx --yes hyperframes@0.9.9`, which downloads it from npm the first time, and HyperFrames downloads a headless Chrome on its first render. It needs Node 22.

1. `node tools/doctor.mjs` checks the machine without installing anything.
2. `node tools/config.mjs set author <name>` sets the name on your cuts.
3. Copy `clients/_template` to `clients/<slug>` and fill in the tokens.
4. Ask Claude for a piece.

[docs/setup.md](docs/setup.md) has every command, option and environment variable.

## Bugs that changed the design

- Renders with several workers were not repeatable. Two one-worker renders matched on every frame I sampled, and multi-worker renders differed on text edges, so finals render with one worker.
- The author tag lived in the project folder, which was shared, so one person's name could end up on another person's cuts. It now lives in a per-machine file.
- Rendering one scene on its own came out blank. The tool renders the root composition and hides the other scenes.
- The contact sheet stopped partway through a longer cut. It now covers the whole cut.

## Tests

```bash
node --test tests/*.test.mjs
```

The tests need ffmpeg and no network. They make synthetic clips and check that each gate passes a clean one and fails a bad one. They run `tools/cut.mjs` against a stand-in renderer, and cover the tokens, the licence gate, the review rules, the hooks and every cross-reference in the plugin. GitHub runs them on every push to `main`.

## Limits

The flash gate approximates WCAG 2.3.1 by screen area. It is not a Harding or PSE test.

QA reports and review files are records, not locks. Anyone with access to the files can write one. An approval is tied to the video's SHA-256, so a changed file is no longer approved.

The public copy has not yet been installed through the marketplace commands above. Its manifests were checked by hand against the spec.

The tools here make no network calls of their own. `npx` fetches HyperFrames from npm the first time, and the renderer is a third-party tool that can make calls. So `tools/cut.mjs` turns off its update check and telemetry, refuses any font that is not declared from fonts on the machine, and throws a render away if the renderer reports a swapped or fetched font.

Rendering was run on macOS only. Licence rows are a record of what someone read, not legal advice.

## How I built this

The goal, the gates and the decisions were mine. I built it with Claude Code, which wrote most of the code and the tests to my direction.

Published as a snapshot on December 21, 2026. The private history is not included.

## Licence

All rights reserved. The source is published to be read. You may install it and run it unmodified to evaluate it. Any other use, including commercial use, modification or redistribution, needs my permission. See [LICENSE](LICENSE).

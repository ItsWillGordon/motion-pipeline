# Video QA gates in detail

`skills/motion-qa/scripts/qa.mjs` runs seven gates on one video. `tools/licences.mjs` is the eighth, and it runs on the piece folder. The gate scripts are in `skills/motion-qa/scripts/` and the tests in `tests/`.

## The gates

| Gate | What it checks | Default limit | Script | Test |
|---|---|---|---|---|
| Spec | Codec, pixel format, colour tags, fast start, size and frame rate against the brief | H.264, `yuv420p`, BT.709, index first | `gates.mjs` | `qa-clips.test.mjs`, `qa-parsers.test.mjs` |
| Black frames | Black picture (ffmpeg black frame detection) | 0.1 s at level 0.03 | `gates.mjs` | `qa-clips.test.mjs` |
| Frozen frames | Unchanged picture | 2 s at -70 dB | `gates.mjs` | `qa-clips.test.mjs` |
| Flash safety | Flashes in any one second, over a quarter of the frame | 3 (WCAG 2.3.1) | `flash.mjs` | `qa-clips.test.mjs`, `qa-parsers.test.mjs` |
| Loudness | Integrated loudness and true peak | -16 LUFS within 1 LU, -1 dBTP | `gates.mjs` | `qa-clips.test.mjs` |
| Caption limits | Line length, lines, reading speed, timing | 42 characters, 2 lines, 20 a second | `captions.mjs` | `captions.test.mjs` |
| Determinism | Two renders decode to the same frames | identical | `gates.mjs` | `qa-clips.test.mjs` |
| Licences | Everything the composition loads has a cleared row, and nothing loads by URL | all rows | `tools/licences.mjs` | `licences.test.mjs` |

Loudness, captions and determinism report "not run" when there is no audio, no SRT or no second render. A gate that is not run never counts as a pass, and the verdict line lists it.

## Which limits have a flag

| Limit | Flag | Range |
|---|---|---|
| Size and frame rate | `--expect 1920x1080@30` | read from the cut's manifest when there is one |
| Seconds of black | `--max-black` | 0 to 60 |
| How dark counts as black | `--black-level` | 0 to 0.1 |
| Seconds frozen | `--max-freeze` | 0.1 to 3600 |
| Freeze noise floor | `--freeze-noise` | -120 to -20 dB |
| Flashes a second | `--flash-limit` | 0 to 3: it can only be tightened |
| Share of the frame that has to flash | `--flash-area` | 0.01 to 0.25: it can only be tightened |
| Loudness target, tolerance, true peak | `--loudness-target`, `--loudness-tolerance`, `--true-peak` | |

These have no flag: the codec, the pixel format, the colour tags, fast start, the 98% picture threshold for black, the luminance thresholds of a flash, and the three caption limits.

A client's `a11y.flashesPerSecondMax` (0 to 3) is copied into each cut's manifest, and the flash gate uses whichever of that and `--flash-limit` is lower.

Every option that differs from its default is written into `<name>.qa.json`, printed under the table and shown in the review room with a flag. A loosened limit is never silent.

## Where the limits come from

| Limit | Source | Kind |
|---|---|---|
| H.264, 4:2:0, BT.709, moov atom first | YouTube's published upload encoding settings | Platform norm |
| 3 flashes in one second, 10% luminance change, darker state below 0.80 | WCAG 2.2, success criterion 2.3.1 | Standard |
| True peak at most -1 dBTP | EBU R128 | Standard |
| -23 LUFS, with `--loudness-target -23` | EBU R128 | Standard |
| 42 characters, 2 lines, 20 characters a second | Netflix English timed text style guide | Platform norm |
| -16 LUFS | Common for online video, with no official source | My default |
| 0.1 s of black, level 0.03 | None | My default |
| 2 s frozen, -70 dB floor | None | My default |
| 25% of the frame for a flash | Stands in for the 10 degree field in WCAG | My default |

The defaults marked as mine are starting points. A piece with a deliberate fade from black or a long final hold will fail them. The right response is to tell the reviewer and run the gate with the limit the brief calls for.

## How the flash gate counts

The video is scaled to 96x54 and each pixel's relative luminance is followed over time. A pixel remembers the last extreme it turned at. When its luminance has moved 0.10 or more away from that extreme, with the darker of the two below 0.80, that is one transition, and the pixel starts following the new direction. Two opposing transitions make one flash.

Counting from extremes is what catches the cases a frame-to-frame comparison misses. A sawtooth climbs in small steps and drops in one. A sine wave may never move 0.10 between two frames. Both are counted. A slow fade is one transition and no flash.

For each one-second window the gate finds the highest flash count that at least a quarter of the pixels share. Above 3, it fails.

## How the black gate decides

ffmpeg `blackdetect` calls a frame black when 98% of its pixels are darker than a level. ffmpeg's stock level of 0.10 is about #1A1A1A, so a brand ground of #141414 with a small logo on it reads as black from start to end. The level here is 0.03, about #070707. True black still fails.

The limit of this: a piece whose ground is darker than about #070707 reads as black unless more than 2% of the picture is brighter. For a piece like that, lower `--black-level`.

## Why the freeze floor is tighter than ffmpeg's

`freezedetect` calls frames the same when their mean difference is under a noise floor. Its default, -60 dB, suits camera footage. In the first render of the demo piece, a 64 px square sliding across a 1920x1080 frame was reported as frozen at -60 dB. At -70 dB the slide registers as motion and a held frame is still caught.

## What the gates do not do

- The flash gate measures screen area in place of field of view, averages away fine detail and does not test saturated red separately. It is not a Harding or PSE test.
- The spec gate does not check bitrate, audio codec or duration against the brief.
- The caption gate reads SRT only.
- The licence gate reads markup and stylesheets. It does not follow what a script loads at run time.
- A QA report is a record, not a lock. Anyone who can write to the folder can write one. It counts only for the file whose SHA-256 it names.
- Nothing here judges whether the piece is any good. Each report ends with the list a person has to judge.

## Synthetic clips

`tools/make-test-clips.mjs` makes these with ffmpeg's built-in sources. The tests use the same definitions.

| Clip | What it is | Fails |
|---|---|---|
| `good` | Four seconds of a moving test pattern | nothing |
| `good-dark` | A #141414 ground with a small light square | nothing |
| `good-fade` | One slow fade from dark grey to white | nothing |
| `good-audio` | Test pattern with a 1 kHz tone at -16 LUFS | nothing |
| `bad-black` | The test pattern with one second of black | black |
| `bad-freeze` | One second of motion, then a three second hold | freeze |
| `bad-flash` | Full-frame black to white five times a second | flash, black |
| `bad-sawtooth` | Brightness climbs over six frames and drops at once, five times a second | flash |
| `bad-sine` | A 4 Hz sine with a luminance swing of about 0.2 | flash |
| `bad-spec` | `yuv444p`, no colour tags, index at the end | spec |
| `bad-loud` | The tone near full scale | loudness |

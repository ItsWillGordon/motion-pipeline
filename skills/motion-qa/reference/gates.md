# QA gates: what is measured and where the limits come from

Every limit is a default. The ones with an option in the skill's table can be changed for one run, and the report records any that were. The flash limit and flash area can only be tightened. The codec, pixel format, colour, the 98% picture threshold for black and the caption limits have no option.

| Gate | Default | Where it comes from |
|---|---|---|
| Spec: codec, pixel format, colour, fast start | H.264, `yuv420p`, BT.709, `moov` box before `mdat` | YouTube's published upload encoding settings ask for H.264, 4:2:0 chroma, BT.709 and the moov atom at the front of the file. Most social platforms accept the same file. |
| Spec: size and frame rate | Whatever `piece.json` asks for | The brief |
| Black frames | 0.1 s, level 0.03 | A documented default, not a standard. ffmpeg `blackdetect` with a pixel threshold of 0.03 (about #070707) and its stock picture threshold of 0.98. The stock pixel threshold of 0.10 reads a brand ground as dark as #141414 as black. |
| Frozen frames | 2 s, noise floor -70 dB | A documented default, not a standard. ffmpeg `freezedetect`. Its stock floor of -60 dB is meant for camera noise; at that level a 64 px square sliding across a 1080p frame read as frozen, so the floor is tighter here. |
| Flash safety | 3 flashes in any one second, over a quarter of the frame | WCAG 2.2 success criterion 2.3.1, "Three Flashes or Below Threshold". A flash is a pair of opposing luminance changes of 10% or more where the darker image is below 0.80 relative luminance. Each pixel is tracked from the last extreme it turned at, so slow ramps and waves are counted as well as hard cuts. |
| Loudness | -16 LUFS within 1 LU, true peak at most -1 dBTP | The -1 dBTP ceiling is from EBU R128. The -16 LUFS target is a common choice for online video and has no official source, so treat it as a documented default. For broadcast use `--loudness-target -23`, the EBU R128 programme level. |
| Caption limits | 42 characters a line, 2 lines, 20 characters a second | Netflix's English timed text style guide (adult programmes). |
| Determinism | Decoded frames of two renders are identical | The renderer seeks frame by frame, so two renders of one composition should match. |

## Limits of the measurements

- The flash gate measures the share of the frame that flashes (25%) in place of the 10 degree field of view that WCAG defines. It works on a 96x54 copy of each frame, so fine detail is averaged away. It does not test red flashes separately. It is not a Harding or PSE test, and passing it does not certify a piece for broadcast.
- The black gate cannot tell a piece whose ground is darker than about #070707 from black unless more than 2% of the picture is brighter.
- The loudness gate needs enough audio to measure. A silent or very short track is reported as a failure to measure.
- The caption gate reads SRT only. It counts characters after stripping simple markup tags.
- The spec gate reads the first video stream. It does not check bitrate.

## The report

`qa.mjs --write` saves two files beside the video.

- `<name>.qa.json`: the file's SHA-256, each gate's result and measurements, the verdict, any option that differed from its default, and the time of the check.
- `<name>.QA.md`: the same table as text.

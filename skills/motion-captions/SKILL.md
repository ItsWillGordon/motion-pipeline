---
name: motion-captions
description: Makes SRT captions for a motion piece and checks them against the caption limits (42 characters a line, 2 lines, 20 characters a second). Use when someone says "caption this", "transcribe the video", "SRT for this cut", or "why did the caption gate fail".
---

# Motion captions

## Rules

- Transcribe on this machine. No audio goes to a hosted service without the person's say so.
- Installing a transcription tool or model needs the person's say so first. Name the tool, the version and the download size.
- Captions quote what is said. Never add a figure, a claim or a name that was not spoken.
- Flag uncertain words for the person. Do not guess names.

## Limits (gate 6 of `motion-qa`)

| Rule | Limit |
|---|---|
| Characters per line | 42 |
| Lines per caption | 2 |
| Reading speed | 20 characters a second |
| Timing | Each caption ends after it starts, captions do not overlap, none runs past the end of the video |

## Steps

1. Extract the audio: `ffmpeg -i IN.mp4 -vn -ac 1 -ar 16000 audio.wav`.
2. Transcribe with a local tool the person has approved. Keep word timings.
3. Split into captions inside the limits. Break at phrase boundaries. Add a speaker label when the speaker changes.
4. Proof the text against the script and the brief.
5. Save it beside the cut with the same name: `pieces/<piece>/renders/<name>.srt`. `qa.mjs` finds it there on its own.
6. Run `motion-qa`. Fix every caption the gate names.

Burned-in captions are a new cut, because they change the picture. Build them as a scene (`motion-compose`) and take that cut through QA and the room.

---
name: motion-audio
description: The sound slot of the motion pipeline. Holds where a studio's own sound rules would go, plus the loudness gate that applies to any piece with audio. Ships with three placeholder cue names. Use when someone says "add sound to this", "is this track cleared", "loudness for this video", or "why did the loudness gate fail".
---

# Sound slot (placeholders) and the loudness gate

The first half of this skill is a slot. A studio's rules for where sounds go and which sources it trusts are its own and are not part of this repository.

| Cue | Placeholder meaning |
|---|---|
| `start` | A sound on the first movement |
| `accent` | A sound on the main beat |
| `end` | A sound as the last frame settles |

## Rules that are not placeholders

- No audio file enters a piece without a row in its `LICENCES.md` (`motion-assets`). No row, no sound.
- Buying or subscribing to a library is the person's decision. Never buy.

## The loudness gate

`motion-qa` measures any cut that has an audio stream.

| Measure | Default | Change it with |
|---|---|---|
| Integrated loudness | -16 LUFS, within 1 LU | `--loudness-target`, `--loudness-tolerance` |
| True peak | at most -1 dBTP | `--true-peak` |

For broadcast under EBU R128, use `--loudness-target -23`. A cut with no audio stream reports the gate as "not run".

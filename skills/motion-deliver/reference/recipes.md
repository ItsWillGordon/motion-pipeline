# ffmpeg recipes

Standard commands. Replace `IN` and `OUT`. Check each result with `motion-qa`.

## H.264 master that passes the spec gate

```
ffmpeg -i IN -c:v libx264 -crf 16 -preset slow -pix_fmt yuv420p \
  -vf setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709 \
  -movflags +faststart -c:a aac -b:a 192k -ar 48000 OUT.mp4
```

## Loudness, two passes

Measure:

```
ffmpeg -i IN -af loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json -f null -
```

Then normalise with the measured values from the JSON it printed:

```
ffmpeg -i IN -c:v copy -ar 48000 \
  -af loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=<input_i>:measured_TP=<input_tp>:measured_LRA=<input_lra>:measured_thresh=<input_thresh>:offset=<target_offset>:linear=true \
  OUT.mp4
```

## Contact sheet

```
ffmpeg -i IN -vf "fps=5,scale=480:-2,tile=5x6:padding=4:margin=4" -frames:v 1 sheet.png
```

## Poster frame at a chosen time

```
ffmpeg -ss 3.2 -i IN -frames:v 1 poster.png
```

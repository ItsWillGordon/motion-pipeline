# LICENCES.md: the row format

Each piece keeps one table in `pieces/<piece>/LICENCES.md`. The columns and their order are fixed, because `tools/licences.mjs` reads them.

```
| Asset | Source | Licence | Commercial use | Attribution | Checked by | Date | Flag |
|---|---|---|---|---|---|---|---|
```

| Column | What goes in it |
|---|---|
| Asset | The file's path inside the piece, such as `assets/clip.mp4`. For a font or a library with no file, its name. For a file you made yourself, the Licence column says "own work". |
| Source | The URL of the asset's own page |
| Licence | The licence's name |
| Commercial use | `yes`, `no` or `unclear` |
| Attribution | The credit line the licence asks for, or `none` |
| Checked by | The person or agent who read the licence |
| Date | The day it was read |
| Flag | `V` read on the licence's own page, `S` from a secondary source, `U` unclear |

## Example rows (made up, to show the shape)

```
| assets/field-loop.mp4 | https://stock.example/items/1234 | Example Free Licence 2.0 | yes | none | A. Person | 2026-01-15 | V |
| assets/chime.wav | https://sounds.example/chime | unclear | unclear | unclear | licence-checker | 2026-01-15 | U |
```

The first row clears. The second fails the gate until someone reads the licence on its own page.

## Which sources to trust

This repository does not ship a list of approved or blocked sources. A list like that goes stale and is a studio's own research. Keep yours beside this file.

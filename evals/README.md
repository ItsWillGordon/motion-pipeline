# Routing evals

Five synthetic cases. Each gives Claude one plain request and passes when the expected skill is loaded.

| Case | Expected skill |
|---|---|
| `new-piece-brief` | `motion-brief` |
| `qa-before-review` | `motion-qa` |
| `caption-limits` | `motion-captions` |
| `asset-licence` | `motion-assets` |
| `new-client-tokens` | `motion-system` |

Each case is a `prompt.md` with front matter (description, turn limit, allowed tools, tags) and a grader in `graders/` that matches the `Skill` tool call. The layout follows the case format of `claude plugin eval`.

The prompts were written for this repository and name only fictional brands. They have not been run against this public version, so there are no results here. The tests in `tests/` check that every case points at a skill that exists.

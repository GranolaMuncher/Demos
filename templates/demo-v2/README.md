# Version 2 demo starter

A copy-and-edit starter for interactive demos. `new-demo-v2.sh` copies
`index.html` into `d/<slug>/v2/`. After that the copy is its own file: later
changes to this starter never reach demos already sent.

## Adapting a copy

Almost everything lives in the `DEMO` object at the top of the `<script>`.

1. **setup**: put the reader in the seat. Who they are, the moment, what
   they'll do. Keep `duration` honest.
2. **steps**: 2 to 4 is the sweet spot (the sample uses all five blocks so
   you can see each one). Delete the ones you don't need. Each step has a
   `title`, a one-line `frame`, a `block`, its `data`, and an `after` note
   that says what the reader just saw and why it matters for the role.
3. **closing**: tie it to their company: what you'd do first, in plain words.
4. **Accent colour**: change `--accent` (and its dark-mode twin) in `:root`.

`hasOriginal` is set by the script: `true` adds a link back to the original
dashboard in `../`.

## Blocks

| block | the reader... | data |
|---|---|---|
| `run` | presses play, watches automation, signs off once | `events`, `checkpoint { afterEvent, question, options[{ id, label, continueWith }] }`, `tickMs` |
| `call` | makes a decision, then sees what the rules and data say | `situation { title, facts }`, `choices`, `recommended`, `why`, `outcomes` |
| `queue` | accepts or overrides AI suggestions on a list | `items[{ id, title, detail, suggestion, manualMinutes, overrideNote? }]`, `aiMinutes` |
| `levers` | drags sliders, watches the outcome move | `levers[{ id, label, min, max, step, value, unit }]`, `compute(values) → [{ label, value }]`, `note` |
| `break` | feeds bad input, sees which safeguard catches it | `inputs[{ id, label, input, caughtBy, whatTheySee }]`, `cleanRun` |

A demo can add its own block: `BLOCKS.myBlock = (root, data, done, prev, save) => { ... }`.
Call `done(result)` when the reader has finished, and `save(draft)` to keep
unfinished work if they jump away. Show `prev` (the result or draft) when they
come back; return a cleanup function if you start timers.

## Rules

- No scores, timers that pressure, or "wrong answer" language. It's a work
  tool, not a game.
- All data is made up and baked in. No network calls.
- Don't handle the Escape key: the office uses it to close the demo.
- Keep the noindex meta tags and the nickbar.

Tests: `node --test tests/*.test.cjs` (they run against this starter).

# Built for Someone Else

A short game about one workday in an open-plan office, played as a neurodivergent worker trying not to tip into sensory overload. The office isn't hostile on purpose. It was designed for a different kind of worker.

It uses the same cozy voxel style as the demo office (`d/office-7c41e2/`). `props.js` and `avatar.js` were copied from there and extended.

## How it plays

- **You can't lose.** The day runs from about 8:50am to 5pm, in about 6 minutes of real time.
- **Five senses are tracked:** sound, light, people, smell and cold. Each one has sources in the office: keyboards, a flickering tube light, a speakerphone, the printer, the coffee grinder, fish in the microwave, the air conditioning, a birthday, a fire alarm test.
- **Overload** rises toward whatever the room is throwing at you. If it hits 100 you shut down. You lose 40 minutes and wake up in the stairwell.
- **Energy** drains all day. It drains faster under load and when you're **masking** (holding still near other people). What's left decides your evening.
- **Coping has a cost.** Headphones (H) muffle sound, but people call you antisocial and tap your shoulder. Stimming (hold F) lowers overload, but people stare. The stairwell, toilet and supply closet are quiet, but people message you to ask where you went.
- **Choices** come up in conversation: mask, or be honest. Neither is free.
- **After 5pm** everyone leaves and the office goes quiet. Your work speeds up.
- **The end screen** shows how the day went, a closing message and links to resources.

**Calm mode** (title screen or Esc) removes the flicker, camera shake and flashes, and keeps the sound.

## Files

| File | What it does |
|---|---|
| `main.js` | World layout, furniture, coworkers, sensory sources, overload model, input, camera, screen effects |
| `story.js` | The day's schedule, coworker visits, choices, inner voice, end-of-day summary |
| `audio.js` | Procedural Web Audio (no sound files): spatial voices, babble, alarms, heartbeat, ringing ears |
| `ui.js`, `game.css` | HUD, thoughts, speech bubbles, dialogue, title, pause, shutdown and end screens |
| `data.js` | Palette, sensory channels, quiet rooms, resource links |
| `props.js`, `avatar.js` | Voxel furniture and people (from the demo office) |

three.js r170 loads from jsDelivr, so there's no build step.

## Testing hooks

`window.__game` exposes the state (`S`), sources, people, `teleport(x, z)`, `setClock(minutes)`, `sitAt(desk)` and `shutdown()`.

## Ideas for the next version

- **Redesign mode.** After the day ends, replay it in a redesigned office: a real quiet room (not a toilet), steady dimmable lights, desks people get to keep, a scent-free kitchen, quiet-zone signs and the option to work from home. Same person, same day, and the meters barely move. The office was the variable, not the person.
- **Choose a sensory profile.** Different profiles (for example autistic, ADHD, sensory processing differences) that weight the five channels differently. Right now there is one character who has all of them.
- **Win conditions, if they turn out to be needed.** If added, back them with real statistics, with sources. For now the game is purely about experience and you can't lose.

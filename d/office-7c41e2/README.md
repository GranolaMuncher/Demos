# Demo Office

A cozy isometric 3D office for screen-sharing on calls. You walk an avatar through five wings. Each desk opens one of the demos in `d/` full screen. Inside the office, demos are shown only by anonymised labels. The real company name appears only once a demo is opened.

## Controls

- **WASD / arrow keys:** walk
- **E (or Enter / Space):** open the demo at the desk you're standing at
- **Esc:** go back to the office
- **1–5:** jump to a wing. **0:** go to the lobby. You can also click the directory, top left.

## Add a demo

Add one line to `DEMOS` in `data.js`:

```js
d('acme-1a2b3c', 'revops', 'Anonymised short title', 'One-line blurb, no company name'),
```

The second argument is the wing: `revops`, `sales`, `fde`, `enable` or `ops`. A desk appears in that wing automatically. A wing fits up to 8 desks.

## Change the avatar

Edit the defaults in `AVATAR_DEFAULTS` in `avatar.js`: skin, hair, shirt, pants, shoes, glasses and hair style.

## Files

| File | What it does |
|---|---|
| `main.js` | Scene, layout, walls, collisions, camera and input |
| `data.js` | Wings, demos, palette |
| `props.js` | Furniture, desk stations, room decor, floating labels |
| `avatar.js` | The player character and its animation |
| `ui.js`, `ui.css` | Directory, prompts, demo viewer, transitions |

three.js r170 loads from jsDelivr, so there's no build step.

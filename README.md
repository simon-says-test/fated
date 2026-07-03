# FATED

A polished Doom-inspired FPS for the browser. **Everything is procedural** — levels,
textures, enemies, weapons, and audio are all generated at runtime from a seed.
Zero art or sound assets. Built with three.js + TypeScript.

## Play

```bash
npm install
npm run dev      # open the printed URL
```

- **WASD** move · **mouse** aim/fire · **E / Space** use doors · **1-3** switch weapons
- A run is 5 generated levels of rising difficulty, ending in a boss fight.
- The seed is shareable: `?seed=doom93` in the URL reproduces the exact same run.
- Death restarts the run (solo). Find keycards to open locked doors; hunt for secrets.

## Co-op

Click **CO-OP LOBBY** on the title screen and share the invite link (`#room=…`).
No accounts, no server: peers connect directly over WebRTC ([Trystero](https://github.com/dmotz/trystero)
uses public nostr relays only for the handshake).

- The lobby creator is the host and runs the authoritative simulation
  (enemies, projectiles, doors, pickups). Everyone else owns just their own body.
- Level geometry is never sent — peers regenerate it from the seed.
- Enemy count and pickups scale with the number of players.
- Keys are shared team-wide. Death respawns you at the level start (classic co-op rules).
- New players join at the lobby and drop in at the next level transition.
- If the host leaves, the run ends.

## Development

```bash
npm run check            # typecheck
npx tsx scripts/test-gen.ts   # generator tests: determinism + beatability across seeds
npm run build && npm run preview  # production build (static, deploy anywhere)
node scripts/smoke.mjs   # headless browser smoke test (needs chromium system libs)
```

## How it works

| Piece | Approach |
| --- | --- |
| Levels | Rooms + MST corridors with stair-stepped floors; lock-and-key gating validated by BFS so every seed is beatable ([src/gen/levelgen.ts](src/gen/levelgen.ts)) |
| World | Doom-style sector grid (floor/ceiling heights per cell), merged into buffer geometry; 2D circle-vs-grid collision ([src/world/](src/world/)) |
| Textures | Per-pixel canvas painting (tileable fBm noise, bricks, panels) with normal maps derived from height fields ([src/gen/texgen/](src/gen/texgen/)) |
| Look | Emissive materials + bloom, pooled dynamic point lights, exponential fog, animated lava shader, vignette/grain post ([src/fx/](src/fx/)) |
| Enemies | Primitive-built rigs with sine-driven animation and a state-machine AI ([src/entities/](src/entities/)) |
| Audio | WebAudio synthesis: filtered noise bursts, FM zaps, generated-impulse reverb, intensity-reactive drone ([src/audio/](src/audio/)) |
| Netcode | Host-authoritative snapshots at 15 Hz over WebRTC data channels ([src/net/](src/net/)) |

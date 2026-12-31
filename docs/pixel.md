# Pixel scenes

A short written scene in, a finished pixel-art film out. Use it for the moment you didn't film: how you met, what the coach said, the night it rained. It costs nothing to run and needs no account, no image model and no graphics card.

```sh
sh scripts/setup.sh                                                      # once
./vlog-cut pixel pixel/examples/late.json --to late --shape 9x16 --draft # half size, for a quick look
./vlog-cut pixel pixel/examples/late.json --to late-final                # 4:5, 9:16 and 16:9
```

Time to render one shape at full size, measured on an 18 and a 13 second scene: about 1.5 times the film's length on an M5 MacBook, 10 to 15 times on a Linux machine with no graphics card. The first run adds a few seconds.

On a Mac it works in the background: no window, no Dock icon, nothing takes your keyboard. That needs Apple's command line tools (`xcode-select --install`); without them it still renders, in plain view.

## The scene file

```json
{
  "place": "cafe",
  "weather": "rain",
  "sign": "CÀ PHÊ ĐÊM",
  "cast": [
    {"name": "Auntie", "sheet": "auntie", "at": -0.6, "faces": "right"},
    {"name": "Me", "look": {"top": "#2f5d8a", "hair": "short"}, "at": 5.2, "faces": "left"}
  ],
  "steps": [
    {"do": "run", "who": "Me", "to": 0.75, "shot": "follow"},
    {"do": "say", "who": "Auntie", "text": "Ướt hết rồi con ơi!", "shot": "talk"},
    {"do": "act", "who": "Me", "move": "wave"}
  ]
}
```

- **place**: `gym` or `cafe`. **weather**: `rain` or `clear`. **sign**: the neon text, 20 letters at most.
- **cast**: 1 to 4 people. `at` is where they stand, from -7 (left) to 7 (right); the lamp hangs at 0, and 1.2 apart is talking distance. Use a ready `sheet` (`fighter`, `coach`, `auntie`) or describe a `look`.
- **look**: `skin` light, tan, brown, dark. `hair` short, long, thin, none. `hat` none, cap, conical. `legs` trousers, shorts. `build` slim, stout. `hands` bare, wraps, pads. `hood` and `cigarette` true or false. Colours as `#rrggbb`: `top`, `legs_color`, `shoes`, `hair_color`, `hat_color`.

| Step | Needs | Does |
|---|---|---|
| `say` | `who`, `text` (90 letters) | A speech bubble, typed out. Add `voice`, a sound file beside the scene, and the bubble follows the voice |
| `walk`, `run` | `who`, `to` | Goes there |
| `turn` | `who`, `faces` | Looks the other way |
| `act` | `who`, `move` | `wave`, `cheer`, `guard`, `pads`, `jab`, `cross`. A punch lands on the bag, or on a partner whose last move was `pads` |
| `wait` | `seconds` | Lets a moment sit |

Any step can carry a `shot`: `talk` (everyone), `close` (one face) or `follow`. The camera glides there; add `"cut": true` to jump. Without a shot it stays where it is.

The file is checked before anything renders, and a mistake stops with the line to fix. Every film is then read back: exact frame size, right length, no black frames, no freezes. With voices it is mastered to -14 LUFS.

## If you are the agent writing the scene

- Use the person's own words. If the scene comes from a voice memo, quote it. Never invent a line for a real person without asking.
- One small moment, 10 to 25 seconds, with a turn at the end. Bubbles of 3 to 12 words.
- Open on movement, then `talk`, and keep `close` for the one line that matters.
- Render `--draft` in one shape, look at the frames, then render the rest.

## Make it a game

The same folder is a Godot 4.8 project. Open `pixel/project.godot` and press play: walk, talk to the coach, hit the pads.

- `kit/`: the reusable parts. Lit pixel characters, pixel-painted blocks, lamps, rain, bubbles, camera shots, the grade.
- `scenes/place.gd` builds the street, `game.gd` is the playable version, `cutscene.gd` plays scene files.
- `art/looks.json` holds the ready characters. Add one, then run `sh pixel/art/build.sh`.

The look comes from one rule: **the art keeps its pixels, the light stays smooth.** Characters are flat pictures at 26 pixels per metre standing in a real 3D street, so real lamps light them and they cast real shadows. Poses change about 7 to 12 times a second while movement stays smooth.

## Built on

| Part | Licence |
|---|---|
| [Godot 4.8](https://godotengine.org) | MIT, downloaded by the setup script |
| [SpriteKiln](https://github.com/LucasJRamos/spritekiln) draws the characters and props | MIT; its humanoid template is CC0 |
| [Dialogue Manager](https://github.com/nathanhoad/godot_dialogue_manager) by Nathan Hoad, for the game | MIT, included |
| [Phantom Camera](https://github.com/ramokz/phantom-camera) by Marcus Skov | MIT, included |
| [VT323](https://fonts.google.com/specimen/VT323), a pixel font with all of Vietnamese | OFL, included |

The approach to light was learned from [Phúc Trần's devlog](https://drawwithphuc.com/devlog) for *Ánh Sáng Cuối Cùng*. No art, code or characters from that game are used here.

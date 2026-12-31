# Designs

`vlog-cut design PAGE --to FOLDER` turns a page into finished files. The page is ordinary HTML, so anything a browser can draw works: type, pictures, SVG, canvas, CSS movement, three.js worlds. No image model, no account.

```sh
./vlog-cut design meadow --to out                  # make a starter as it is
./vlog-cut starter poster --to my-poster           # copy a starter, then change its words and pictures
./vlog-cut show my-poster                          # watch it live at http://127.0.0.1:8137
./vlog-cut design my-poster --to out --draft       # half size; says what is wrong and still makes the file
./vlog-cut design my-poster --to out               # full size; makes nothing until it is right
```

| Starter | Makes | Shapes |
|---|---|---|
| `meadow` | a 3D film: a gray test arena turns into a painted meadow, with sound | 9x16 4x5 16x9 |
| `poster` | one picture | 4x5 9x16 |
| `carousel` | a PNG for each slide and a PDF for LinkedIn | 4x5 1x1 |
| `thumbnail` | one picture | 16x9 |
| `chart` | a film of a number growing | 4x5 9x16 16x9 |
| `app` | a film of your screen on a phone that turns | 4x5 9x16 16x9 |
| `name-tag` | who and where, laid over your clip with `--over clip.mp4` | 9x16 4x5 16x9 |

## What a page says about itself

On the `<html>` tag:

| | |
|---|---|
| `data-shapes="4x5 9x16"` | The shapes it is made for: `4x5`, `9x16`, `16x9`, `1x1`. `--shape` picks one. |
| `data-seconds="9"` | It is a film this long. Without it, it is a picture. |
| `data-over` | It goes over a clip and has no background of its own. |
| `data-loudness="-18"` | How loud the film is, in LUFS. Normally -14. |
| `data-wait` | Not ready yet. Your script removes it when everything is loaded. |

Inside the page:

- `[data-shape="9x16"]` in the CSS styles one shape. `/kit/base.css` sets the frame: 1080 px wide, or 1920 for 16x9.
- `<section class="slide">`, several times, makes a carousel.
- `<audio src="a.wav" data-at="1.5" data-volume="0.4">` starts a sound at 1.5 seconds.
- `data-decor` marks words that are only decoration, such as those on a phone screen. The checks skip them.
- `/kit/` holds two open fonts that know Vietnamese, three.js and the meadow.

Move things with CSS animations, `requestAnimationFrame` or timers. The recorder replaces the clock and draws frame by frame, so a slow computer makes the same film, only later. `Math.random` gives the same numbers every time.

## What stops it

- Words that run off the frame, are cut off by their box or lie on each other
- Words smaller than 24 px on a 1080 frame, or with less than 3 to 1 contrast, measured in the picture itself (over a clip: against the clip)
- In a film: words where apps put their buttons (the bottom third of a tall film), and words that leave before they can be read
- A font that is not packed with the page, a missing file, a script error, or anything fetched from the internet
- A finished file with the wrong size, length or loudness

## The meadow

`design/kit/meadow` is [Anime Meadow](https://github.com/andrewtdiz/anime-meadow) by Andrew DiZenzo (MIT). He made it for Clay Engine. This copy runs on plain three.js: `clay.js` stands in for the few engine calls it makes, and `graybox/build.js` rebuilds the arena. Every tree, leaf, rock and cloud is still his.

```js
import { draw, openMeadow } from "/kit/meadow/meadow.js";
openMeadow(document.querySelector("#world"), { grown: true });   // grown: skip the gray arena
draw({ x: -2.6, z: 14.6, high: 1, turn: 0.16, tilt: 0.2, lens: 66 }, 1 / 30);
```

Change one thing at a time, each has its own file: `TREES` in `field/plan.js` says where trees stand, `TINTS` in `field/trees.js` colours the leaves, `SUN` in `field/air.js` turns the light. For a new world, work the same way: one file for the ground, one for the trees, one for the sky, and look at a picture after each.

For a person drawn in code, his [anime-pilot](https://github.com/andrewtdiz/anime-pilot) repo (MIT) has a Claude Code skill with the method. It is not part of Content Machine.

## Time

Full size, one shape:

| | M5 MacBook | Linux, no graphics card |
|---|---|---|
| `poster`, `carousel`, `thumbnail` | seconds | seconds |
| `app` (7 s), `chart` (9 s) | 8 to 11 s | about 2 s for each second of film, measured at half size |
| `meadow` (12 s) | 31 to 37 s | too slow: one half-size picture took 74 s. Make pictures of it there, and films on a machine with a graphics card. |

## Not yet

- Videos inside a page: the browser cannot play H.264. Use `--over` for your footage.
- A film is drawn by one browser, one frame after another.

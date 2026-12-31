<p align="center"><img src="docs/assets/hero.png" alt="Content Machine: drop the footage, get the vlog" width="100%"></p>

<h1 align="center">Content Machine</h1>

<p align="center"><b>Drop the footage. Get the vlog.</b><br>
Phone clips and one rambling voice memo go in. A finished vlog comes out.<br>
First cut in about 30 minutes on a Dot. Each revision in under 15.</p>

<p align="center"><a href="https://edwardtran.ca/films/content-machine.mp4"><img src="docs/assets/launch-film.jpg" alt="Watch the 45-second launch film" width="100%"></a></p>

<p align="center"><b>If you're an LLM or an agent, read <a href="llm.txt"><code>llm.txt</code></a>.</b></p>

---

**In:** a folder of raw phone clips and photos, plus one voice memo, retakes and all.<br>
**Out:** a 4:5 video for LinkedIn and Instagram, a 9:16 video for TikTok, Reels and Shorts, a Premiere timeline, subtitles, and an `EDIT.md` explaining every cut.

## Posters, carousels, promos and whole worlds, from one command

<img src="docs/assets/meadow.webp" alt="A gray test arena bursts into a painted 3D meadow with trees, flowers and a waterfall" width="100%">

Your agent writes a page. Content Machine turns it into finished pictures, a LinkedIn PDF or a film, in 4:5, 9:16, 16:9 and square.

```sh
./vlog-cut design meadow --to out          # the film above
./vlog-cut starter poster --to my-poster   # or start from one of these and change it
```

<img src="docs/assets/designs.png" alt="A poster, two carousel slides, an app promo and a chart film" width="100%">

- **Seven starters:** 3D world, poster, carousel, thumbnail, chart film, app promo, and a name tag that goes over your own clip.
- **It refuses bad design.** Words that are cut off, too small, too pale, gone before you can read them or hidden behind an app's buttons stop the export, with the reason.
- **No Blender, no game engine, no image model.** The page is plain HTML and three.js, so any coding agent can write one.

The meadow is by [Andrew DiZenzo](https://github.com/andrewtdiz/anime-meadow) (MIT), moved here from Clay Engine to plain three.js.

[How to make a design](docs/design.md)

## No footage of the moment? Play it in pixels

<img src="docs/assets/pixel-scene.webp" alt="A fighter walks through the rain to a boxing gym, talks to the coach and hits the pads, in pixel art with real light" width="100%">

Write a few lines, and Content Machine turns them into a lit pixel-art scene in 4:5, 9:16 and 16:9. Describe yourself and you're in it.

```sh
./vlog-cut pixel pixel/examples/late.json --to my-scene
```

- **Free and local.** No image model, no account, no graphics card needed. It renders in the background while you keep working.
- **Your voice, if you want it.** Give each line a recording and the bubbles follow it.
- **Also a game.** The same folder opens in Godot, and you can walk around in it.

[How to write a scene](docs/pixel.md)

## The rules are code, not a prompt

<img src="docs/assets/rules-as-code.png" alt="Eight of the rules, each with the STOP message it raises and the line of code that enforces it" width="100%">

Most AI video tools ask a model to "edit nicely" and hope. Content Machine works the other way around.

- **The AI does one job.** It writes `story.json`: which beats, which take of each line, which shots. That's the only creative step.
- **Plain code checks every line of that plan.** Deterministic `require(...)` checks across `story.py`, `review.py`, `render.py` and `delivery.py`. They run the same way every time.
- **One failure stops everything.** You get `vlog-cut STOP: <reason>` and no video. The planner has to fix the plan. Nobody gets to lower a threshold to push a draft out.
- **The checks read the media, not the model's claims.** Subtitle position comes from the pixels actually drawn, cut points from the actual waveform, loudness from the encoded file. A planner can't hide a retake by tidying the subtitle text, because the audio gets scanned too.

114 unit tests cover these rules, and `scripts/smoke.sh` runs every stage end to end on synthetic media. The full rule list, linked line by line, is in [`llm.txt`](llm.txt).

## See it: the Pleiku cut

<img src="docs/assets/the-cut.png" alt="24 frames from the finished Pleiku vlog" width="100%">

A weekend helping out at a village in Gia Lai, shot on a phone.

- **In:** 120 files, all 120 decoded (32 videos, 82 HEIC photos, 3 JPEGs, 3 voice memos)
- **Out:** 2:52 in both layouts, 60 shots from 25 different videos, no music added, no synthetic speech
- **Voice:** a 6-minute memo full of restarts, cut to the clean takes

## Learns your taste

<img src="docs/assets/learn-taste.png" alt="Finished videos go in, Codex watches them on the Dot, your style comes out as rules with evidence and questions" width="100%">

Everyone edits differently. Before your first cut, give the Dot a few videos you've already finished, and Content Machine learns how you edit.

- **Codex watches them for you, in the cloud.** Code measures every cut and its time, every spoken word, your pace in cuts and words per minute, and a 24-frame contact sheet of each video. Codex looks at all of that and writes your style as plain rules in `EDITING-NOTES.md`. Your computer does nothing.
- **Every rule needs evidence.** Each rule must cite the video and the second it was seen. A rule that cites nothing, or a video or time that doesn't exist, is rejected by code (`engine/taste.py`), the same way a bad plan is.
- **It asks instead of guessing.** Where your videos disagree or don't show something, it writes up to 5 questions. The Dot sends them to you, and your answers go into the notes.
- **No videos yet? You start from the default style:** live-action hooks, last clean takes, lines that breathe, real sound, safe-zone subtitles. It's an editor's proven habits, and it becomes yours as you correct it.
- **It keeps learning.** Every correction you reply with is added to `EDITING-NOTES.md` and shapes the next cut. Your taste steers the choices, but it can never switch off a check.

```sh
vlog-cut learn ~/my-finished-videos   # watch and learn
vlog-cut learn default                # or start from the default style
```

## How it works

<img src="docs/assets/how-it-works.png" alt="inventory, transcribe, plan, check, render" width="100%">

0. **Learn (once).** Watch your finished videos and write `EDITING-NOTES.md`, or start from the default style.
1. **Inventory.** Count every file, decode it, and hash it. If the folder doesn't match the count you expect, it stops. Nothing gets edited from a half-uploaded batch.
2. **Transcribe.** Get every word of the voice memo and of the camera audio, with start and end times, using Whisper large-v3. Then build a review packet: contact sheets of every shot and every take of every thought.
3. **Plan.** Codex reads the packet and your `EDITING-NOTES.md` and writes the story: hook, journey, people, peak, reflection, ending. It picks one take per thought, the shots under it, and where each shot is cropped.
4. **Check.** The rules above. Pass or stop.
5. **Render.** First a 20-second preview, then both layouts, the Premiere XML with relinked media, the SRT, and a final read-back that re-measures loudness and scans for black frames, freezes and dead air.

Each revision only re-runs the plan and everything after it. That's why the second cut takes under 15 minutes.

## What each rule buys you

### Kills retakes

<img src="docs/assets/retakes.png" alt="A real retake from the voice memo, crossed out, and the clean line that shipped" width="100%">

Record the way you talk. Say a line, mess it up, say "let's do it again", and go. The planner lists every attempt at each thought in recording order. The code keeps the last complete one and rejects any take containing a restart, a filler or a half-word ([`story.py:10`](engine/story.py#L10)). It also scans the raw audio around the cut, so a slate can't sneak through behind a clean subtitle.

### Never clips a word

<img src="docs/assets/never-clips.png" alt="Waveform of a real line with the last-word marker and the cut 300 ms later" width="100%">

Speech-to-text timings run early, so editors that cut on them chop the last syllable off. Here the cutter reads the waveform in 10 ms windows, waits for 60 ms of real room quiet, then holds 300 ms more, filling the gap with the location's own background sound. If it can't find quiet before the next word, it stops and flags the line.

### Keeps the pace without changing your voice

Narration defaults to 1.25×, with pitch preserved. A planner can set individual takes to 1.0–1.5× and preserve deliberate pauses. Excess quiet between transcript words is shortened only where actual waveform measurements confirm quiet; ordinary finished gaps over 0.30 s must be resolved or explicitly preserved for a reviewed reason; explicitly reviewed filler and unnecessary repeats can be removed within a take only at measured safe joins. Native dialogue and important reactions stay at normal speed. The same timing map drives narration, captions and picture. Listen back before calling any cut ready.

### Fills the frame

<img src="docs/assets/fills-frame.png" alt="The same soccer shot with blurred bars, and cropped to fill 9:16" width="100%">

Landscape clips are cropped to fill 4:5 and 9:16, with a crop centre picked for each shot and up to ten tracking points so the action stays in frame as it moves. There are no blurred bars, and zoom is capped at 2x so nothing turns to mush.

### Subtitles in the safe zone

<img src="docs/assets/safe-zone.png" alt="A 9:16 frame with the bottom third marked as covered by app buttons" width="100%">

TikTok, Reels and Shorts cover the bottom of the screen with buttons and captions. Subtitles go in the calmest part of the shot, and after drawing each one the renderer measures where the ink actually landed. Anything below 64% of the frame, or too close to the side buttons, stops the export.

### Puts the big word behind your head

When you say a word worth remembering, it can appear behind you, between you and the background. There are three looks: a word behind the person, a numbered step for technique, and a counter for a real figure. The words always come from what you said, so it can't invent a title or a number. If your head would hide too much, or the cut-out isn't steady, the title is left out and `EDIT.md` tells you why.

The cut-out runs on the worker's CPU, free. Run `sh scripts/get-matte-model.sh` once. Write "no titles" in your notes to turn it off.

### Sounds finished

Approved native sound is preserved and ducked under your voice. For an intended instrumental soundtrack, stage a licensed, creator-approved, vocal-free `instrumental.wav` in the private job and opt in via the story. It plays quietly, ducks under narration and disappears during live reactions. Both versions are mastered to -14 LUFS with a true peak at or below -1 dB, which is where TikTok, Instagram and YouTube normalise. The final check re-measures the encoded file instead of trusting the mix settings.

### Opens in Premiere

`timeline.xml` is a real multi-track timeline with every clip relinked to the delivered media. Delivery re-imports it and checks that every clip, link and duration matches the render before it says done.

## Get it

```sh
git clone https://github.com/giaphutran12/content-machine && cd content-machine
sh scripts/setup.sh
```

Then open the folder in Claude Code or Codex and say what you want: "cut this trip into a vlog" or "make a pixel scene of the night we met".

No laptop with you? To run it on a Dot, paste the setup block from [`llm.txt`](llm.txt) into the Dot. It covers provisioning, the exact run command, and what the agent may never do.

MIT licensed.

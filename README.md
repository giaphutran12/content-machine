<p align="center"><img src="docs/assets/hero.png" alt="Content Machine: drop the footage, get the vlog" width="100%"></p>

<h1 align="center">Content Machine</h1>

<p align="center"><b>Drop the footage. Get the vlog.</b><br>
Phone clips and one rambling voice memo go in. A finished vlog comes out.<br>
First cut in about 30 minutes on a Dot. Each revision in under 15.</p>

<p align="center"><b>If you're an LLM or an agent, read <a href="llm.txt"><code>llm.txt</code></a>.</b></p>

---

| You drop in | You get back |
|---|---|
| a folder of raw phone clips and photos | `draft_4x5.mp4` for LinkedIn and Instagram |
| one voice memo, retakes, "uh"s and all | `draft_9x16.mp4` for TikTok, Reels and Shorts |
| `EDITING-NOTES.md`, your taste in plain words | `timeline.xml` that opens in Premiere, plus `subtitles.srt` and `EDIT.md` explaining every cut |

## The rules are code, not a prompt

<img src="docs/assets/rules-as-code.png" alt="Eight of the rules, each with the STOP message it raises and the line of code that enforces it" width="100%">

Most AI video tools ask a model to "edit nicely" and hope. Content Machine works the other way around.

- **The AI does one job.** It writes `story.json`: which beats, which take of each line, which shots. That's the only creative step.
- **Plain code checks every line of that plan.** 156 `require(...)` checks across `story.py`, `review.py`, `render.py` and `delivery.py`. They run the same way every time.
- **One failure stops everything.** You get `vlog-cut STOP: <reason>` and no video. The planner has to fix the plan. Nobody gets to lower a threshold to push a draft out.
- **The checks read the media, not the model's claims.** Subtitle position comes from the pixels actually drawn, cut points from the actual waveform, loudness from the encoded file. A planner can't hide a retake by tidying the subtitle text, because the audio gets scanned too.

| Rule | Enforced at | What happens if it breaks |
|---|---|---|
| Each line uses its last complete take with no "sorry", "uh", "let's do it again" or half-words | [`story.py:17`](story.py#L17) | `no clean complete take` |
| No slate or edit note anywhere in the selected audio, even if the subtitle hides it | [`review.py:74`](review.py#L74) | `retake instruction or edit note in selected audio` |
| Every voice cut lands on 60 ms of measured quiet, never on the transcript's word times | [`story.py:28`](story.py#L28) | `no measured pause after …s, review line` |
| The video opens on the strongest action shot | [`story.py:337`](story.py#L337) | `bad hook` |
| No line of voiceover is used twice | [`story.py:278`](story.py#L278) | `reused VO` |
| At least 60% of the usable narration makes the cut | [`story.py:372`](story.py#L372) | `less than 60% usable narration` |
| Every transcript word is either used or skipped with a reason | [`review.py:38`](review.py#L38) | `double-counted narration words` |
| Only wide, back, distant-front or scene shots: no unflattering close-ups | [`story.py:121`](story.py#L121) | `unsafe view` |
| Photos stay up for 2 s at most, never two in a row | [`story.py:341`](story.py#L341) | `still violation` |
| Subtitle ink stays above 64% of the frame height | [`render.py:245`](render.py#L245) | `unsafe caption ink` |
| No more than 7 words per subtitle, never overlapping | [`render.py:219`](render.py#L219) | `captions cannot overlap` |
| -14 LUFS, true peak at or below -1 dB on both versions | [`delivery.py:214`](delivery.py#L214) | `final audio gate` |
| No unexplained black frames, freezes or dead air | [`delivery.py:168`](delivery.py#L168) | `review unexplained detector hits` |
| The full render only runs after you've seen the preview | [`render.py:490`](render.py#L490) | `run preview first` |
| A plan built for different footage or notes can't be reused | [`story.py:415`](story.py#L415) | `plan drift, regenerate` |

51 unit tests cover these rules, and `scripts/smoke.sh` runs every stage end to end on synthetic media.

## See it: the Pleiku cut

<img src="docs/assets/the-cut.png" alt="24 frames from the finished Pleiku vlog" width="100%">

A weekend helping out at a village in Gia Lai, shot on a phone.

- **In:** 120 files, all 120 decoded (32 videos, 82 HEIC photos, 3 JPEGs, 3 voice memos)
- **Out:** 2:52 in both layouts, 60 shots from 25 different videos, no music added, no synthetic speech
- **Voice:** a 6-minute memo full of restarts, cut to the clean takes

## How it works

<img src="docs/assets/how-it-works.png" alt="inventory, transcribe, plan, check, render" width="100%">

1. **Inventory.** Count every file, decode it, and hash it. If the folder doesn't match the count you expect, it stops. Nothing gets edited from a half-uploaded batch.
2. **Transcribe.** Get every word of the voice memo and of the camera audio, with start and end times, using Whisper large-v3. Then build a review packet: contact sheets of every shot and every take of every thought.
3. **Plan.** Codex reads the packet and your `EDITING-NOTES.md` and writes the story: hook, journey, people, peak, reflection, ending. It picks one take per thought, the shots under it, and where each shot is cropped.
4. **Check.** The 156 rules above. Pass or stop.
5. **Render.** First a 20-second preview, then both layouts, the Premiere XML with relinked media, the SRT, and a final read-back that re-measures loudness and scans for black frames, freezes and dead air.

Each revision only re-runs the plan and everything after it. That's why the second cut takes under 15 minutes.

## What each rule buys you

### Kills retakes

<img src="docs/assets/retakes.png" alt="A real retake from the voice memo, crossed out, and the clean line that shipped" width="100%">

Record the way you talk. Say a line, mess it up, say "let's do it again", and go. The planner lists every attempt at each thought in recording order. The code keeps the last complete one and rejects any take containing a restart, a filler or a half-word ([`story.py:10`](story.py#L10)). It also scans the raw audio around the cut, so a slate can't sneak through behind a clean subtitle.

### Never clips a word

<img src="docs/assets/never-clips.png" alt="Waveform of a real line with the last-word marker and the cut 300 ms later" width="100%">

Speech-to-text timings run early, so editors that cut on them chop the last syllable off. Here the cutter reads the waveform in 10 ms windows, waits for 60 ms of real room quiet, then holds 300 ms more, filling the gap with the location's own background sound. If it can't find quiet before the next word, it stops and flags the line.

### Fills the frame

<img src="docs/assets/fills-frame.png" alt="The same soccer shot with blurred bars, and cropped to fill 9:16" width="100%">

Landscape clips are cropped to fill 4:5 and 9:16, with a crop centre picked for each shot and up to ten tracking points so the action stays in frame as it moves. There are no blurred bars, and zoom is capped at 2x so nothing turns to mush.

### Subtitles in the safe zone

<img src="docs/assets/safe-zone.png" alt="A 9:16 frame with the bottom third marked as covered by app buttons" width="100%">

TikTok, Reels and Shorts cover the bottom of the screen with buttons and captions. Subtitles go in the calmest part of the shot, and after drawing each one the renderer measures where the ink actually landed. Anything below 64% of the frame, or too close to the side buttons, stops the export.

### Sounds finished

Every shot keeps its own live sound, ducked under your voice. Both versions are mastered to -14 LUFS with a true peak at or below -1 dB, which is where TikTok, Instagram and YouTube normalise. The final check re-measures the encoded file instead of trusting the mix settings.

### Learns your taste

Write corrections in `EDITING-NOTES.md` in plain words, such as "never open on a selfie" or "let the crowd noise play out". The planner reads them every run, and they're hashed into the plan, so changing your notes forces a fresh plan instead of reusing a stale one.

### Opens in Premiere

`timeline.xml` is a real multi-track timeline with every clip relinked to the delivered media. Delivery re-imports it and checks that every clip, link and duration matches the render before it says done.

## Get it

```sh
git clone https://github.com/giaphutran12/content-machine && cd content-machine
uv venv --python 3.12 && uv pip install --python .venv/bin/python -r requirements.txt
sh scripts/smoke.sh
```

To run it on a Dot, paste the setup block from [`llm.txt`](llm.txt) into the Dot. It covers provisioning, the exact run command, and what the agent may never do.

MIT licensed.

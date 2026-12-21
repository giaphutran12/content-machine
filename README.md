<p align="center"><img src="docs/assets/hero.png" alt="Overnight Editor: drop the footage, wake up to a vlog" width="100%"></p>

# Overnight Editor

**Drop the footage. Wake up to a vlog.**

Throw a folder of phone clips and one rambling voice memo at it. By morning you get a finished first cut in 4:5 and 9:16, a Premiere timeline, and subtitles. It runs on a Dot every night, and Codex makes the creative calls.

| In | Out |
|---|---|
| 120 raw files from a weekend trip | a 2:52 vlog, 60 shots |
| 10 minutes of voice memos, retakes and all | `draft_4x5.mp4` + `draft_9x16.mp4` |
| your `EDITING-NOTES.md` | `timeline.xml` for Premiere + `subtitles.srt` + `EDIT.md` |

## What it does for you

- **Kills retakes.** Say a line five times, and only the last clean take makes the cut.
- **Never clips a word.** Every voice cut ends on measured silence, plus 300 ms.
- **Fills the frame.** Landscape clips are cropped to fill 4:5 and 9:16. No blurred bars.
- **Keeps subtitles in the safe zone.** Never in the bottom third, where the app UI sits.
- **Sets broadcast loudness.** -14 LUFS on both versions.
- **Learns your style.** Correct something once in `EDITING-NOTES.md` and every later cut follows it.
- **Bad drafts never ship.** `vlog-cut check` is a hard gate. If a rule fails, it stops and tells you why.

## How it works

```
inventory  ->  transcribe  ->  plan  ->  check  ->  render
count files    words+times     story    hard gate  mp4s, XML, SRT
```

`plan` is the only AI judgment step: it picks the story order, the takes and the shots. Everything else is plain code that behaves the same every night.

## Set it up in Dot (copy-paste)

Paste the block below into a new Dot. It's written for an agent: exact steps, exact commands, and when to stop. Replace the two Drive folder names with your own.

```text
You are my overnight video editor. You run a fixed pipeline. You never make editing choices yourself.

REPO: https://github.com/giaphutran12/content-machine
INBOX: Google Drive folder "Content machine/<batch name>/"  (raw clips + voice memos)
NOTES: Google Drive file "Content machine/EDITING-NOTES.md" (create it from EDITING-NOTES.example.md if missing)
OUTBOX: Google Drive folder "Content machine/Drafts/<batch name> <YYYY-MM-DD>/"
SCHEDULE: every night at 01:00 local time, plus whenever I say "run now".

ONE-TIME SETUP (on your worker; stop and tell me if any step fails):
1. git clone https://github.com/giaphutran12/content-machine && cd content-machine
2. Check tools: python3.12, uv, ffmpeg (with libx264 + aac), ffprobe, codex. Install what is missing.
3. uv venv --python 3.12 && uv pip install --python .venv/bin/python -r requirements.txt
4. export PATH="$PWD:$PATH"; export VO_MODEL=large-v3 CAMERA_MODEL=large-v3
5. Download the speech models once:
   .venv/bin/python -c 'from faster_whisper.utils import download_model; import os; [download_model(m) for m in {os.environ["VO_MODEL"], os.environ["CAMERA_MODEL"]}]'
6. codex login status   (must be a ChatGPT sign-in; ask me to sign in if not)
7. Set a subtitle font: VLOG_FONT, VLOG_FACE, VLOG_FONT_FAMILY, VLOG_FONT_STYLE (see README "Provision the worker once").
8. Run the smoke test: sh scripts/smoke.sh   It must end with the verify step passing.

EACH RUN:
1. Find batch folders in INBOX that have no matching folder in OUTBOX. If none, reply "nothing new" and stop.
2. Download the whole batch to RAW=/work/<batch>/raw. Do not rename or edit any file.
3. COUNT = the number of files in the Drive folder. Check that RAW has exactly COUNT files with matching sizes. If not, stop and report which files differ.
4. Download NOTES to /work/<batch>/EDITING-NOTES.md.
5. Run exactly:
   run-dots "$RAW" "$COUNT" "/work/<batch>/job" --notes "/work/<batch>/EDITING-NOTES.md"
6. If it fails: keep the job folder, and send me the failing stage name and its last 20 log lines. Do not retry with changed settings. Do not lower any threshold.
7. If it passes: it prints a Draft folder path. Run vlog-cut verify "<that path>". It must pass.
8. Upload the whole Draft folder (draft_4x5.mp4, draft_9x16.mp4, timeline.xml, media/, subtitles.srt, EDIT.md, checksums.json) to OUTBOX.
9. Send me one message: the batch name, the video length, the Drive link, and anything EDIT.md flags for review.

WHEN I REPLY WITH A CORRECTION:
- Append it as one bullet to NOTES in Drive, in my words, with today's date. The next run picks it up.

NEVER:
- pick clips, takes or words yourself, rewrite my words, or change the rules or thresholds
- post, publish or share anything; upload only to OUTBOX
- delete or modify anything in INBOX
```

Done looks like this: a folder in `Drafts/` with both videos and a `timeline.xml` that opens in Premiere, plus one message from Dot.

## Try it locally

```sh
git clone https://github.com/giaphutran12/content-machine && cd content-machine
uv venv --python 3.12 && uv pip install --python .venv/bin/python -r requirements.txt
sh scripts/smoke.sh   # builds a synthetic trip and runs every stage end to end
```

---

# Reference

## Run the editor with one command

Use a provisioned worker, a separate job directory for each batch, the independent source count from the inbox, and the current editing notes. Keep the notes outside the raw folder. Include every voice memo in the source count.

```sh
run-dots "$RAW" "$COUNT" "$JOB" --notes "$NOTES"
```

The notes file must be named `EDITING-NOTES.md`. Omit the flag only if there are no notes. The runner stops on the first failure. A successful run prints the path of a verified private `Draft-<version>` folder. Start with [the operator card](docs/dots.md).

## Provision the worker once

Use a dedicated Python 3.12 worker with uv, FFmpeg with libx264 and AAC, ffprobe, Codex CLI and a licensed or open-source subtitle font. Run this from the unpacked directory.

```sh
set -eu
uv venv --python 3.12
uv pip install --python .venv/bin/python -r requirements.txt
export PATH="$PWD:$PATH"
export VO_MODEL=large-v3 CAMERA_MODEL=large-v3
.venv/bin/python -c 'from faster_whisper.utils import download_model; import os; [download_model(m) for m in {os.environ["VO_MODEL"], os.environ["CAMERA_MODEL"]}]'
codex login status
.venv/bin/python -c 'from planner import check_login; check_login()'
```

Use the ChatGPT sign-in option in `codex login` on a new worker. The supplied adapter stops on an API-key login. The model uses the worker's configured Codex default. No separate speech service or API key is required. A ChatGPT plan has usage limits. Worker compute, storage, fonts and editing software are separate. For an entirely offline edit, supply a reviewed story and cached weights. If the adapter runs, the planner processes private job material through Codex.

The default Mac font is `/System/Library/Fonts/HelveticaNeue.ttc` at index 10. An open-font example on Linux:

```sh
export VLOG_FONT=/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf
export VLOG_FACE=0 VLOG_FONT_FAMILY='DejaVu Sans' VLOG_FONT_STYLE=Book
```

Install DejaVu Sans separately or point the settings at another font you can use. The worker verifies the declared family and style. The bundle contains no font or model weights. For transcription you can also point `VO_MODEL` and `CAMERA_MODEL` at local CTranslate2 directories. Runtime loads local files only. Use multilingual weights for multilingual speech.

## Exact stages on the cloud worker

These are the steps inside `run-dots`. The intake operator has already verified the download against the inbox manifest. Use absolute paths. Work outside the raw directory. Do not place unrelated music or documents among the trip media. Audio-only sources are treated as voice memos.

```sh
set -eu
mkdir -p "$JOB"
cd "$JOB"
cp "$NOTES" EDITING-NOTES.md
export VLOG_PLANNER="$(command -v plan-with-chatgpt)"
vlog-cut inventory "$RAW" --expect "$COUNT"
vlog-cut transcribe "$RAW"
vlog-cut framework "$RAW"
vlog-cut plan "$RAW"
vlog-cut check plan.json
vlog-cut preview plan.json
vlog-cut render plan.json
vlog-cut export plan.json --to "$JOB/Private-draft"
vlog-cut verify "$JOB/Private-draft"
```

The stage-by-stage example uses a fresh job and notes. `run-dots` also supports retries and a missing notes file. Use multilingual recognition for multilingual footage. Use a provisioned worker for large batches.

## Where the taste lives

* [The planning brief](docs/planner.md) explains the storytelling and shot selection. The planner is the only step that can choose or change a shot. People, context, intention, the strongest moment, clean takes and faces need visual or listening judgment.
* [The review packet](docs/framework.md) identifies every source, word, candidate and visual contact sheet. The plan is tied to those exact inputs and the current notes. A different batch cannot inherit the previous trip's cut.
* `story.py` and `review.py` enforce ordered beats, source ranges, one complete clean take per thought, coverage, speech boundaries, required lines, nonrepeating shots, allowed view labels, still durations and caption placement. Every transcript word must be counted once. Words in earlier takes and unusable material get a reason. Every usable omitted thought counts against the 60% minimum. A planner cannot hide a spoken restart by changing the subtitle.
* The cutter looks for 60 ms of sustained quiet after the final word, then holds the cut for 300 ms. It fades out before the next utterance and fills protected time with the location bed. If it cannot establish quiet by the reviewed boundary, it stops.
* `render.py` checks the preview hash before the full encode. The preview is 20 seconds at 540×960, or shorter for a short edit. The 1080×1350 version renders first, then 1080×1920. Each is cropped from the originals. Shot reuse depends on source content, timing, dimensions and framing. Reframing a shot invalidates that shot. A new plan or font gets a new output version.
* The delivery stage rescans each movie for audio level, black frames, frozen video and silence. It produces contact sheets at every caption and shot midpoint, the opening, the ending and five-second intervals. A person or capable reviewer must inspect the actual frames and listen to the cut before handoff. The labels alone cannot certify faces, timing or storytelling.

## What to keep together

The exported package contains `draft_4x5.mp4`, `draft_9x16.mp4`, `timeline.xml`, `media/`, `subtitles.srt`, `EDIT.md` and `checksums.json`. The XML holds a 30 fps 4:5 sequence of clean picture trims and one stereo mix. The two MP4s include burned captions and the end fade. Import the SRT separately for editable text. Extending a shot or changing the mix requires the original job.

Copy the entire export folder and run `vlog-cut verify PATH` from any directory. It checks the hashes, every relative link, exact frame counts, gap-free timeline, sample counts, captions, movie dimensions and loudness. OpenTimelineIO verifies an FCP7 import. Confirm the sequence and media in Premiere on a machine with Premiere before claiming an Adobe import.

## Local development checks

```sh
.venv/bin/python -B -m unittest test_story test_review test_framework test_operator test_delivery
```

These targeted tests use local fixtures, including an unrelated trip and simulated planner responses. They never contact a paid service. A new trip's creative decisions still need review.

### Full render smoke test

```sh
./scripts/smoke.sh
```

It generates test-pattern footage and a tone in a temporary folder, uses fixture word timings, and runs the real FFmpeg preview, renders and editable package checks. No API, AI inference or real footage is involved. It verifies the output plumbing, not transcription or editorial quality. It prints the temporary folder so you can inspect the proof.

## License

MIT. Fonts, model weights, and third-party software are not bundled and retain their own licenses.
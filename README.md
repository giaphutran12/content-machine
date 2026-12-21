# Content Machine

`vlog-cut` turns a local trip folder and recorded narration into a private first cut. Any operator or agent can run the commands. The planner makes the creative choices once in `story.json`. Python checks the plan, faster-whisper transcribes locally and FFmpeg renders it. The soundtrack uses the actual microphone and camera recordings.

This package takes staged files. It never schedules a job, downloads Drive files, sends a message, uploads a draft or publishes anything. Those actions belong to a separately authorized operator. All raw media stays untouched.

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

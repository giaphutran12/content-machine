# Preparing a trip for the planner

Run `build_framework(job, raw)` after inventory and transcription. It returns a blank story template and writes two generated files in the job directory.

| File | What the planner gets |
| --- | --- |
| `framework.json` | A list of all sources, sound and speech information, transcript references, narration spans, counts, and the fields to fill in. |
| `story.template.json` | Source hashes and a reference to the exact packet. The opening shot, beats, required lines and cut reasons remain open. |

Paths in the packet are relative. Source names start at the raw folder. Transcript paths start at the job folder. Keep both generated files private because the packet contains the spoken words. Regeneration leaves `story.json` and `plan.json` untouched.

## Reading the cues

For a span with `words: [5, 9]`, listen to words 5 through 8 in that source transcript. Indexes start at zero. The time fields are seconds from the start of the recording. A sentence ending, a pause of at least 0.65 seconds, or a restart phrase creates a boundary for listening. The actual cut uses the measured audio.

The planner reviews possible retakes, repeated words, filler, slates, and spoken editing instructions. A shared opening links two spans by filename and word range. A shared opening alone cannot establish that the later take replaces the earlier one. If speech detection disagrees with the transcript, `review_speech` flags the sound for listening.

## Returning the story

Start from the template, preserve both sets of hashes, and write the reviewed result to `story.json`. Combine or split cues into whole thoughts and put each thought’s attempts in recording order. Mark completeness and verify the next utterance boundary from the audio. Include unused usable thoughts with an `omit` reason. Record discarded attempts and unusable material in `cuts`.

The packet accounts for every indexed narration word, including repeated reads. The story compiler measures the 60% requirement from unique usable thoughts after review. Dots cannot decide that a take is complete, a crop is safe, or an omitted thought is unusable.

`validate_framework(job, story)` checks the raw inventory, transcripts, generated packet, template, and the story’s references before handoff. A changed source needs a fresh inventory and transcription. A changed transcript needs a new packet and a review of any affected decisions.

## Binding decisions to footage

The `framework` command also writes `boards/index.json`, thumbnail pages for every visual source, the source hashes and each page hash. Numbered frames are scouts. Check the underlying scene, audio and both crops. A changed notes file or transcript invalidates the old packet. Run the compiler in a fresh job after input changes.

For every selected or omitted thought, `words` names a half-open range in a particular voice memo. All remaining ASR indexes go in the top-level `discarded` array, each with `file`, `words` and a single reason from the generated packet. Include older failed attempts here too. The planner assigns meaning. The compiler checks for holes, double counting, a mismatched recording and spoken edit instructions. Percentages use reviewed seconds from a complete take for each distinct usable thought.

Each shot has a fractional `x` center. Set `x_end` for a horizontal move. For a play that changes direction, add `pan` points such as `[[0.35, 0.40], [0.70, 0.60]]`. Each pair holds the fraction of the shot elapsed and the subject's horizontal position. Points must be ordered and inside the shot. Set `y` between top and bottom, `zoom` between 1 and 2, and use `caption_y` only where the usual 60 percent position interferes with a subject.

For clean live speech use a beat's `live` list. These video shots follow the completed narration. Each has a duration and `cues` of the form `[[0.1, 1.8, "One more round!"]]` measured from that shot. Only a wordless reaction may use `nonverbal: true` instead.

## Planner boundary

`VLOG_PLANNER` names one trusted executable. The worker passes four absolute paths in order, `story.template.json`, `inventory.json`, `words/` and `story.candidate.json`. The last is the only expected output. The adapter merges creative decisions with immutable source references. A malformed or unrenderable plan never becomes the reviewed story. A rejected candidate is kept privately for diagnosis. Neither raw filenames nor transcript text is executed as a command.

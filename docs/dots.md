# Dots operator card

The goal is a private first draft you can finish in Premiere.

1. Read the current editing notes. Stage the entire authorized batch on the worker. Verify source IDs, counts and sizes against the inbox, including every voice memo. Keep the notes outside the media. Use a fresh job for changed inputs. Leave originals untouched.
2. Run `run-dots "$RAW" "$COUNT" "$JOB" --notes "$NOTES"`. The worker should already have its ChatGPT sign-in, licensed font, offline speech weights and the matte model from `scripts/get-matte-model.sh`. A folder already containing the reviewed story can run without a model call.
   A title that cannot be placed cleanly is left out on purpose and listed under Titles in EDIT.md. Pass that line on. It is not a failure.
3. If any stage stops, preserve the job and report the stage and reason. Retry transient failures only with identical inputs. Return a story, face, missing word, sound or taste problem to the planner. Return a corrupt or incomplete batch to intake. Never lower a threshold to force an export.
4. Keep the movies, XML, media, subtitles, checksums and edit notes together. After a move, run `vlog-cut verify "$PACKAGE"`. Keep review sheets and raw transcripts private. Mark the result for visual and listening review. Require a real Premiere import before promising Premiere compatibility.

Dots can count, copy, invoke, verify and report. It cannot pick clips or takes, rewrite words, choose a voice, approve its own crops, change rules, purchase services, schedule work, publish, send material or remove originals. The supplied commands perform no external delivery.

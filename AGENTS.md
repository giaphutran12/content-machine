# Agents

Setting this up in Dot or another agent? Use the copy-paste prompt in [README.md, "Set it up in Dot"](README.md#set-it-up-in-dot-copy-paste) and the operator card in [docs/dots.md](docs/dots.md).

Rules for any agent that runs this repo:
- Run `run-dots "$RAW" "$COUNT" "$JOB" --notes "$NOTES"`, or the stages listed in the README, in order. Stop on the first failure and report the stage and reason.
- Never pick clips or takes, rewrite words, change thresholds, publish, or touch the raw media. `plan` is the only judgment step, and it belongs to the planner.
- Tests: `.venv/bin/python -B -m unittest test_story test_review test_framework test_operator test_delivery`. End-to-end: `sh scripts/smoke.sh`.

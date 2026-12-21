# Learn the creator's taste

You are watching videos this creator already finished and posted. Your job is to write down how they edit, so a planner can cut their next video the same way.

In this folder:
- one contact sheet per video (attached): 24 frames spread evenly through the video, left to right, top to bottom
- `facts.json`: measured by code, for each video: length, frame size, every cut time, cuts per minute, average shot length, words per minute, and every spoken word with its time

Write 5 to 20 rules. Each rule:
- is one short line a human editor could follow ("Open on live action, never a title card")
- is about choices a planner makes: the hook, story order, pacing, shot types, how long lines breathe, when music or live sound plays, subtitle look, how the video ends
- cites at least one place it was seen: the video file name and the second it happens

Only write what the videos show. Do not guess at taste the videos don't reveal. If something is unclear or the videos disagree, ask instead: at most 5 short questions for the creator, each ending in "?".

Return only JSON:
{"rules": [{"rule": "...", "seen": [{"video": "name.mp4", "at": 3.5}]}], "questions": ["...?"]}

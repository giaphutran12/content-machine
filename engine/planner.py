"""Only the planning step can invoke Codex. The model cannot edit or publish files."""

import hashlib
import json
import subprocess
import tempfile
from pathlib import Path


def _require(condition, reason):
    if not condition:
        raise ValueError(reason)


def _read(path):
    return json.loads(path.read_text())


def check_login():
    status = subprocess.run(
        ["codex", "login", "status"],
        capture_output=True,
        text=True,
        timeout=20,
        check=False,
    )
    _require(
        status.returncode == 0
        and any(
            line.strip().casefold() == "logged in using chatgpt"
            for line in (status.stdout + "\n" + status.stderr).splitlines()
        ),
        "Sign in to Codex with ChatGPT on the worker. API-key fallback is disabled.",
    )


def main(template, inventory, words, output):
    root = template.resolve().parent
    _require(
        (template, inventory, words, output)
        == tuple(
            root / n
            for n in (
                "story.template.json",
                "inventory.json",
                "words",
                "story.candidate.json",
            )
        ),
        "expected the four generated job paths",
    )
    _require(not output.exists() and not output.is_symlink(), "candidate exists")
    packet = _read(template)
    index = _read(root / "boards/index.json")
    _require(
        index["framework_sha256"] == packet["framework"]["sha256"],
        "visual index is stale",
    )
    _require(
        index["pictures"]
        == {
            name: row["sha256"]
            for name, row in _read(inventory)["files"].items()
            if row["kind"] != "voice"
        }
        and set(index["items"]) == set(index["pictures"]),
        "incomplete visual index",
    )
    _require(
        index["pages"]
        and all(i["page"] in index["pages"] for i in index["items"].values()),
        "visual page missing",
    )
    for page, sha in index["pages"].items():
        file = root / "boards" / page
        _require(
            Path(page).name == page
            and file.is_file()
            and not file.is_symlink()
            and hashlib.sha256(file.read_bytes()).hexdigest() == sha,
            "visual page changed",
        )
    check_login()
    prompt = (Path(__file__).resolve().parent.parent / "docs/planner.md").read_text()
    with tempfile.TemporaryDirectory(prefix=".planning-", dir=root) as directory:
        result = Path(directory) / "answer.json"
        process = subprocess.run(
            [
                "codex",
                "exec",
                "--ephemeral",
                "--sandbox",
                "read-only",
                "--skip-git-repo-check",
                "--cd",
                str(root),
                "--output-last-message",
                str(result),
                "-",
            ],
            input=prompt,
            cwd=root,
            text=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=3600,
            check=False,
        )
        _require(
            process.returncode == 0 and result.is_file(),
            f"Codex did not return a plan (exit {process.returncode}). No paid fallback attempted.",
        )
        data = _read(result)
        _require(
            isinstance(data, dict) and "blocked" not in data,
            "planner needs a source or taste review",
        )
        _require(
            set(data).issubset(
                {"strongest", "beats", "required", "cuts", "room_tone", "discarded", "narration_speed", "instrumental"}
            )
            and all(data.get(field) for field in ("strongest", "beats", "cuts"))
            and isinstance(data.get("discarded"), list),
            "invalid planner output",
        )
        with output.open("x") as stream:
            json.dump(
                {**packet, **data},
                stream,
                ensure_ascii=False,
                allow_nan=False,
                indent=2,
            )
    print("ChatGPT planner returned a candidate for validation", flush=True)

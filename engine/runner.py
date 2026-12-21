"""Operate a staged batch without making a single shot or take decision."""

import argparse
import os
import subprocess
from pathlib import Path

from sources import digest, require

ENGINE = Path(__file__).resolve().parent
BASE = ENGINE.parent


def run_job(raw, count, job, notes=None):
    raw, job = raw.resolve(), job.resolve()
    require(
        raw.is_dir() and not job.is_relative_to(raw) and not raw.is_relative_to(job),
        "use separate job and raw directories",
    )
    require(count > 0, "a positive independent file count is required")
    job.mkdir(parents=True, exist_ok=True)
    if notes:
        require(
            notes.name == "EDITING-NOTES.md"
            and notes.is_file()
            and not notes.is_symlink(),
            "expected EDITING-NOTES.md",
        )
        target = job / notes.name
        if target.exists():
            require(
                not target.is_symlink() and digest(target) == digest(notes),
                "notes changed, use a new job",
            )
        else:
            with target.open("xb") as sink:
                sink.write(notes.read_bytes())
    os.environ.setdefault("VLOG_PLANNER", str(ENGINE / "plan-with-chatgpt"))

    def step(label, *args):
        cmd = [str(BASE / "vlog-cut"), label, *map(str, args)]
        print("Starting", label, flush=True)
        subprocess.run(cmd, cwd=job, check=True)
        print("Passed", label, flush=True)

    step("inventory", raw, "--expect", count)
    step("transcribe", raw)
    step("framework", raw)
    step("plan", raw)
    plan = job / "plan.json"
    step("check", plan)
    step("preview", plan)
    step("render", plan)
    from render import output_folder

    package = job / ("Draft-" + output_folder(job).name)
    if not package.exists():
        step("export", plan, "--to", package)
    step("verify", package)
    print("Private review only. Nothing uploaded or posted.", flush=True)
    return package


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("raw", type=Path)
    ap.add_argument("count", type=int)
    ap.add_argument("job", type=Path)
    ap.add_argument("--notes", type=Path)
    args = ap.parse_args()
    try:
        run_job(args.raw, args.count, args.job, args.notes)
    except subprocess.CalledProcessError as e:
        raise SystemExit(
            f"Dots STOP. Worker command exited {e.returncode}. Preserve this job for review."
        )
    except (ValueError, OSError) as e:
        raise SystemExit(f"Dots STOP. {e}")

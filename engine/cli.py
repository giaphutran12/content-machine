"""The operator runs commands. Only a planner or an existing reviewed edit chooses shots."""

import argparse
import os
import subprocess
from pathlib import Path

from framework import build_framework, validate_framework
from sources import inventory, read, require, save, transcribe
from story import checked, compile_story


def prepare_story(out, raw):
    require(
        Path(read(out / "inventory.json")["root"]).resolve() == raw, "wrong raw folder"
    )
    if not (out / "framework.json").exists():
        template = build_framework(out, raw)
    else:
        validate_framework(out)
        template = read(out / "story.template.json")
    story_path = out / "story.json"
    if story_path.is_file():
        print("Using the existing reviewed story", flush=True)
    else:
        if os.getenv("VLOG_PLANNER"):
            # A failed planner cannot leave an unapproved story for a retry.
            candidate = out / "story.candidate.json"
            require(
                not candidate.exists(), "unresolved story.candidate.json from planner"
            )
            try:
                subprocess.run(
                    [
                        os.environ["VLOG_PLANNER"],
                        str(out / "story.template.json"),
                        str(out / "inventory.json"),
                        str(out / "words"),
                        str(candidate),
                    ],
                    check=True,
                    cwd=out,
                )
                require(
                    candidate.is_file() and not candidate.is_symlink(),
                    "planner returned no regular file",
                )
                proposal = read(candidate)
                validate_framework(out, proposal)
                compile_story(out, proposal, decision_file=candidate)
                require(not story_path.exists(), "reviewed story already exists")
                candidate.rename(story_path)
            except Exception:
                if candidate.is_file() and not candidate.is_symlink():
                    candidate.rename(
                        out / f"rejected-{candidate.stat().st_mtime_ns}.json"
                    )
                raise
            print("Planner returned a trip-specific story", flush=True)
        else:
            raise ValueError(
                "planning required. Hand framework.json and the visual index to the planner. "
                "Provide a reviewed story.json or configure VLOG_PLANNER."
            )
    story = read(story_path)
    validate_framework(out, story)
    save(out / "plan.json", compile_story(out, story))
    return checked(out)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument(
        "command",
        choices=[
            "inventory",
            "transcribe",
            "framework",
            "plan",
            "check",
            "preview",
            "render",
            "export",
            "verify",
            "learn",
            "pixel",
            "design",
            "starter",
            "show",
        ],
    )
    ap.add_argument(
        "path",
        type=Path,
        help="raw folder, plan.json, completed package (verify), or finished videos / default (learn), or scene.json (pixel), or a page or starter name (design, starter, show)",
    )
    ap.add_argument(
        "--expect", type=int, help="independent inbox count including narration"
    )
    ap.add_argument("--to", type=Path, help="new folder for export, pixel, design or starter")
    ap.add_argument("--shape", choices=["4x5", "9x16", "16x9", "1x1"], help="pixel, design: only this shape")
    ap.add_argument("--draft", action="store_true", help="pixel, design: half size, for a quick look")
    ap.add_argument("--over", type=Path, help="design: lay the page over this clip")
    args = ap.parse_args()
    cmd, path, out = args.command, args.path.resolve(), Path.cwd()
    if cmd != "inventory" and args.expect is not None:
        ap.error("--expect only applies to inventory")
    if (cmd in ("export", "pixel", "design", "starter")) != bool(args.to):
        ap.error("export, pixel, design and starter require --to, other commands do not take it")
    if cmd not in ("pixel", "design") and (args.shape or args.draft):
        ap.error("--shape and --draft only apply to pixel and design")
    if cmd != "design" and args.over:
        ap.error("--over only applies to design")
    if cmd in ("design", "starter", "show"):
        import design

        if cmd == "starter":
            return design.copy_starter(args.path.name, args.to.resolve())
        if cmd == "show":
            return design.show(path)
        return design.make(path, args.to.resolve(), [args.shape] if args.shape else [], args.draft, args.over and args.over.resolve())
    if cmd == "pixel":
        from pixel import SHAPES, make

        require(args.shape != "1x1", "pixel scenes come in 4x5, 9x16 and 16x9")
        return make(path, args.to.resolve(), [args.shape] if args.shape else list(SHAPES), args.draft)
    if cmd == "learn":
        from taste import learn, use_default

        if args.path.name == "default" and not path.exists():
            return use_default(out)
        require(
            path.is_dir() and not out.is_relative_to(path),
            "learn into a separate folder outside your videos",
        )
        return learn(path, out)
    if cmd == "verify":
        from package_check import verify_package

        return verify_package(path)
    if cmd in ("inventory", "transcribe", "framework", "plan"):
        require(
            path.is_dir() and not out.is_relative_to(path),
            "use a separate job directory outside raw",
        )
    if cmd == "inventory":
        return inventory(path, out, args.expect)
    if cmd == "transcribe":
        return transcribe(path, out)
    if cmd == "framework":
        from boards import build_boards

        build_framework(out, path)
        return build_boards(out, path)
    if cmd == "plan":
        return prepare_story(out, path)
    require(path.name == "plan.json", "expected plan.json")
    out = path.parent
    validate_framework(out, read(out / "story.json"))
    plan = checked(out)
    if cmd == "export":
        from package_check import export_package
        from render import output_folder

        return export_package(output_folder(out), args.to.resolve())
    if cmd != "check":
        from render import run

        run(out, plan, cmd)


if __name__ == "__main__":
    try:
        main()
    except (
        ValueError,
        KeyError,
        OSError,
        IndexError,
        TypeError,
        subprocess.CalledProcessError,
    ) as e:
        if isinstance(e, subprocess.CalledProcessError):
            e = f"{Path(e.cmd[0]).name} exited {e.returncode}"
        raise SystemExit(f"vlog-cut STOP: {e}")

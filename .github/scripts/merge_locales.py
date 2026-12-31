"""Resolve translation-only edits from Git's three merge stages."""

import json
from pathlib import Path
import re
import subprocess
import sys

MISSING = object()


def merge(base, ours, theirs, path=()):
    """Keep the fork's key order. Absence is a deletion, not an empty string."""
    if ours == theirs or theirs == base:
        return ours
    if ours == base:
        return theirs
    if (base is MISSING or isinstance(base, dict)) and isinstance(ours, dict) and isinstance(theirs, dict):
        original = {} if base is MISSING else base
        merged = {}
        for key in ours | theirs:
            value = merge(original.get(key, MISSING), ours.get(key, MISSING),
                          theirs.get(key, MISSING), (*path, key))
            if value is not MISSING:
                merged[key] = value
        return merged
    raise ValueError(f"both sides changed {'.'.join(path)}")


def locale_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"duplicate key {key!r}")
        if not isinstance(value, (dict, str)):
            raise ValueError(f"expected text or a group for {key!r}")
        result[key] = value
    return result


def read_locale(oid):
    raw = subprocess.check_output(["git", "cat-file", "blob", oid])
    data = json.loads(raw, object_pairs_hook=locale_object)
    if not isinstance(data, dict):
        raise ValueError("expected a locale object")
    return data


def main():
    entries = subprocess.check_output(["git", "ls-files", "-u", "-z", "--", "web/src/locales"])
    paths = {}
    for entry in entries.split(b"\0"):
        if not entry:
            continue
        info, name = entry.split(b"\t", 1)
        if not re.fullmatch(rb"web/src/locales/[a-zA-Z0-9-]+\.json", name):
            continue
        mode, oid, stage = info.decode().split()
        paths.setdefault(Path(name.decode()), {})[int(stage)] = (mode, oid)

    for path, stages in paths.items():
        # Leave file deletions, mode changes and links for manual review.
        if not {2, 3} <= stages.keys() or any(mode != "100644" for mode, _ in stages.values()):
            continue
        try:
            base = read_locale(stages[1][1]) if 1 in stages else MISSING
            data = merge(base, read_locale(stages[2][1]), read_locale(stages[3][1]))
        except ValueError as error:
            print(f"{path}: {error}", file=sys.stderr)
            continue
        path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        subprocess.run(["git", "add", "--", path], check=True)
        print(f"Merged translations in {path}")


if __name__ == "__main__":
    main()

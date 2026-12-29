"""Choose a numbered build of a published upstream release included in HEAD."""

import re
import subprocess
import sys

UPSTREAM = r"([1-9]\d)\.(0[1-9]|1[0-2])\.(0|[1-9]\d*)(?:-rc\.([1-9]\d*))?"
FORK = re.compile(rf"(?P<base>{UPSTREAM})-(?P<revision>[1-9]\d*)", re.ASCII)


def release_order(name):
    year, month, patch, rc = re.fullmatch(UPSTREAM, name, re.ASCII).groups()
    # A stable release follows every candidate for the same calendar version.
    return int(year), int(month), int(patch), rc is None, int(rc or 0)


def choose_version(published, reachable, tags, at_head):
    # A rerun of the same commit must not advance the counter.
    existing = [tag for tag in at_head if FORK.fullmatch(tag)]
    if len(existing) > 1:
        raise ValueError("multiple fork releases already point to HEAD")
    if existing:
        return existing[0]

    choices = [name for name in set(published).intersection(reachable)
               if re.fullmatch(UPSTREAM, name, re.ASCII)]
    if not choices:
        raise ValueError("no published upstream release found in this commit's history")
    base = max(choices, key=release_order)
    revisions = [int(match["revision"]) for tag in tags
                 if (match := FORK.fullmatch(tag)) and match["base"] == base]
    return f"{base}-{max(revisions, default=0) + 1}"


def git(*args):
    return subprocess.check_output(["git", *args], text=True).splitlines()


if __name__ == "__main__":
    version = choose_version(
        sys.stdin.read().splitlines(),
        git("for-each-ref", "--merged=HEAD", "--format=%(refname:strip=2)", "refs/upstream-tags/"),
        git("tag", "--list"),
        git("tag", "--points-at", "HEAD"),
    )
    print(f"version={version}")
    print(f"prerelease={'true' if '-rc.' in version else 'false'}")

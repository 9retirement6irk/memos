import json
from pathlib import Path
import subprocess
import tempfile
import unittest

from merge_locales import MISSING, locale_object, merge

HELPER = Path(__file__).with_name("merge_locales.py").resolve()


class MergeLocalesTest(unittest.TestCase):
    def test_edits_additions_and_removals(self):
        base = {"a": "before", "b": "before", "removed": "obsolete"}
        ours = {"a": "fork", "b": "before", "removed": "obsolete", "new": {"one": "1"}}
        theirs = {"a": "before", "b": "upstream", "new": {"two": "2"}}
        expected = {"a": "fork", "b": "upstream", "new": {"one": "1", "two": "2"}}
        self.assertEqual(merge(base, ours, theirs), expected)
        self.assertEqual(merge(base, theirs, ours), expected)
        self.assertEqual(merge(MISSING, {"a": "same"}, {"a": "same"}), {"a": "same"})

    def test_overlapping_edits_need_review(self):
        for theirs in [{"a": "other"}, {}, {"a": {"nested": "text"}}]:
            with self.assertRaisesRegex(ValueError, "both sides changed a"):
                merge({"a": "original"}, {"a": "edited"}, theirs)
        with self.assertRaisesRegex(ValueError, "duplicate key"):
            json.loads('{"a":"one","a":"two"}', object_pairs_hook=locale_object)

    def test_only_safe_locale_conflicts_get_staged(self):
        with tempfile.TemporaryDirectory() as directory:
            def git(*args, check=True):
                return subprocess.run(["git", *args], cwd=directory, text=True,
                                      capture_output=True, check=check)

            git("init", "-b", "main")
            git("config", "user.name", "Test")
            git("config", "user.email", "test@example.com")
            locales = Path(directory, "web/src/locales")
            locales.mkdir(parents=True)
            for name in ["en.json", "de.json", "fr.json", "other.ts"]:
                (locales / name).write_text('{}\n')
            git("add", ".")
            git("commit", "-m", "base")
            git("branch", "upstream")
            for side in ["main", "upstream"]:
                git("switch", side)
                for name in ["en.json", "pt-BR.json", "other.ts"]:
                    (locales / name).write_text(json.dumps({"menu": {side: "é"}}))
                (locales / "de.json").write_text(json.dumps({"key": side}))
                if side == "main":
                    (locales / "fr.json").unlink()
                else:
                    (locales / "fr.json").write_text('{"key":"new"}')
                git("add", "-A")
                git("commit", "-m", side)
            git("switch", "main")
            self.assertEqual(git("merge", "upstream", check=False).returncode, 1)
            self.assertEqual(len(git("diff", "--name-only", "--diff-filter=U").stdout.splitlines()), 5)
            subprocess.run(["python3", "-I", "-"], cwd=directory, input=HELPER.read_bytes(),
                           capture_output=True, check=True)
            for name in ["en.json", "pt-BR.json"]:
                staged = git("show", f":web/src/locales/{name}").stdout
                self.assertEqual(json.loads(staged), {"menu": {"main": "é", "upstream": "é"}})
            remaining = git("diff", "--name-only", "--diff-filter=U").stdout.splitlines()
            self.assertEqual(remaining, ["web/src/locales/" + name for name in
                                         ("de.json", "fr.json", "other.ts")])

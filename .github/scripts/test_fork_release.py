import unittest

from fork_release import choose_version


class ForkReleaseTest(unittest.TestCase):
    def test_only_published_and_included_tags_count(self):
        published = ["26.11.3", "26.12.0-rc.2", "26.12.0", "v0.31.0", "26.13.0"]
        reachable = ["26.11.3", "26.12.0-rc.2", "26.12.0-rc.3", "v0.31.0", "26.13.0"]
        self.assertEqual(choose_version(published, reachable, [], []), "26.12.0-rc.2-1")
        with self.assertRaisesRegex(ValueError, "no published"):
            choose_version(published, ["26.12.0-rc.3"], [], [])

    def test_numeric_revisions(self):
        base = ["26.12.0-rc.2"]
        tags = ["26.12.0-rc.2-1"]
        self.assertEqual(choose_version(base, base, tags, []), "26.12.0-rc.2-2")
        tags += ["26.12.0-rc.2-9", "26.12.0-rc.2-10", "26.12.0-rc.2-099", "26.12.0-rc.1-20"]
        self.assertEqual(choose_version(base, base, tags, []), "26.12.0-rc.2-11")

    def test_new_candidate_and_stable_each_restart_numbering(self):
        releases = ["26.12.0-rc.2", "26.12.0-rc.10"]
        tags = ["26.12.0-rc.2-4"]
        self.assertEqual(choose_version(releases, releases, tags, []), "26.12.0-rc.10-1")
        releases.append("26.12.0")
        tags.append("26.12.0-rc.10-5")
        self.assertEqual(choose_version(releases, releases, tags, []), "26.12.0-1")
        tags.append("26.12.0-1")
        self.assertEqual(choose_version(releases, releases, tags, []), "26.12.0-2")

    def test_rerun_reuses_the_commit_tag(self):
        releases = ["26.12.0"]
        tags = ["26.12.0-rc.2-1", "26.12.0-2"]
        self.assertEqual(choose_version(releases, releases, tags, tags[:1]), tags[0])
        with self.assertRaisesRegex(ValueError, "multiple"):
            choose_version(releases, releases, tags, tags)

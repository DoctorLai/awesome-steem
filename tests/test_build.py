"""Tests for website/build.py. Run with: python -m unittest discover -s tests"""

import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "website"))

import build  # type: ignore[import-not-found]  # found through sys.path above

FIXTURE = """\
# Test List

[![badge](https://example.com/badge.svg)](https://example.com)

A list for [tests](https://example.com/tests).

## Contents

<!-- toc -->
- [Alpha Tools](#alpha-tools)
- [Beta](#beta)
<!-- tocstop -->

## Alpha Tools
<!-- page: alpha -->

*Things for alpha.*

- [One](https://one.example) - First tool. ([code](https://github.com/x/one))
- Group
  - [Two](https://two.example) - Nested tool.

### Sub Part

- `!cmd` - Runs a command.
- See [Beta](#beta), [the sub part](#sub-part), and the [guide](GUIDE.md).

```bash
## not a heading
```

## Beta
<!-- page: beta -->

*Things for beta, next to [Alpha](#alpha-tools).*

- [Three](https://three.example) - Third tool. <script>alert(1)</script>
"""


class FixtureTestCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.repo_root = Path(self.tmp.name)
        (self.repo_root / "GUIDE.md").write_text("guide\n", encoding="utf-8")

    def tearDown(self):
        self.tmp.cleanup()

    def build(self, text=FIXTURE):
        return build.build_site(text, repo="owner/name", repo_root=self.repo_root)


class ParseTest(FixtureTestCase):
    def test_sections_with_markers_become_pages(self):
        site = self.build()
        self.assertEqual(site.title, "Test List")
        self.assertEqual(site.description, "A list for tests.")
        self.assertEqual(
            [(p.slug, p.title, p.anchor) for p in site.pages],
            [
                ("alpha", "Alpha Tools", "alpha-tools"),
                ("beta", "Beta", "beta"),
            ],
        )
        alpha = site.pages[0]
        self.assertEqual(alpha.description, "Things for alpha.")
        self.assertNotIn("Things for alpha", alpha.body_html)
        self.assertIn('<h2 id="sub-part">Sub Part</h2>', alpha.body_html)
        self.assertIn("## not a heading", alpha.body_html)
        self.assertEqual([h.anchor for h in alpha.subsections], ["sub-part"])

    def test_missing_marker_names_the_line_and_a_slug(self):
        text = FIXTURE.replace("<!-- page: beta -->\n", "")
        with self.assertRaises(build.BuildError) as caught:
            self.build(text)
        self.assertEqual(
            caught.exception.line, FIXTURE.splitlines().index("## Beta") + 1
        )
        self.assertIn("<!-- page: beta -->", caught.exception.message)

    def test_section_without_description_is_rejected(self):
        with self.assertRaisesRegex(build.BuildError, "italic description"):
            self.build(FIXTURE.replace("*Things for alpha.*", "Things for alpha."))

    def test_bad_slugs_are_rejected(self):
        cases = {
            "duplicate": FIXTURE.replace("page: beta", "page: alpha"),
            "uppercase": FIXTURE.replace("page: beta", "page: Beta"),
            "hyphen": FIXTURE.replace("page: beta", "page: be-ta"),
            "reserved": FIXTURE.replace("page: beta", "page: assets"),
        }
        for name, text in cases.items():
            with self.subTest(name), self.assertRaises(build.BuildError):
                self.build(text)

    def test_second_title_is_rejected(self):
        with self.assertRaisesRegex(build.BuildError, "exactly one # heading"):
            self.build(FIXTURE + "\n# Another title\n")


class LinkTest(FixtureTestCase):
    def test_links_are_rewritten_for_pages(self):
        alpha, beta = self.build().pages
        self.assertIn('href="../beta/"', alpha.body_html)
        self.assertIn('href="../alpha/#sub-part"', alpha.body_html)
        self.assertIn(
            'href="https://github.com/owner/name/blob/main/GUIDE.md"', alpha.body_html
        )
        self.assertIn('href="../alpha/"', str(beta.description_html))

    def test_unknown_anchor_and_missing_file_are_errors(self):
        for broken in ("[x](#nowhere)", "[x](MISSING.md)", "[x](../outside.md)"):
            with self.subTest(broken), self.assertRaises(build.BuildError):
                self.build(FIXTURE.replace("- `!cmd`", f"- {broken} `!cmd`"))

    def test_raw_html_is_shown_as_text(self):
        beta = self.build().pages[1]
        self.assertNotIn("<script>", beta.body_html)
        self.assertIn("&lt;script&gt;alert(1)&lt;/script&gt;", beta.body_html)

    def test_github_anchors(self):
        self.assertEqual(build.github_anchor("Tools / Utilities"), "tools--utilities")
        self.assertEqual(
            build.github_anchor("RPC and Seed Nodes"), "rpc-and-seed-nodes"
        )
        self.assertEqual(build.github_anchor("dApps"), "dapps")
        slugger = build.Slugger()
        self.assertEqual(
            [slugger.slug("HTX"), slugger.slug("HTX"), slugger.slug("HTX")],
            ["htx", "htx-1", "htx-2"],
        )


class EntryTest(FixtureTestCase):
    def test_leaf_list_items_become_search_entries(self):
        alpha = self.build().pages[0]
        self.assertEqual(
            [(e.name, e.description, e.url) for e in alpha.entries],
            [
                ("One", "First tool.", "https://one.example"),
                ("Two", "Nested tool.", "https://two.example"),
                ("!cmd", "Runs a command.", "alpha/#sub-part"),
                ("See Beta, the sub part, and the guide.", "", "alpha/#sub-part"),
            ],
        )


class TocTest(FixtureTestCase):
    def test_stale_toc_is_reported_and_rewritten(self):
        site = self.build()
        self.assertIsNone(build.check_toc(FIXTURE, site))
        stale = FIXTURE.replace("- [Beta](#beta)\n", "")
        error = build.check_toc(stale, site)
        self.assertIsNotNone(error)
        self.assertIn("- [Beta](#beta)", error.message)
        self.assertEqual(build.write_toc(stale, site), FIXTURE)


class OutputTest(FixtureTestCase):
    def test_refuses_to_delete_unrelated_directory(self):
        out = self.repo_root / "out"
        out.mkdir()
        (out / "keep.txt").write_text("keep", encoding="utf-8")
        with self.assertRaises(SystemExit):
            build.write_site(self.build(), out, build.DEFAULT_BASE_URL)
        self.assertTrue((out / "keep.txt").exists())


class ReadmeTest(unittest.TestCase):
    """Builds the real README.md, as CI does."""

    @classmethod
    def setUpClass(cls):
        cls.text = build.README.read_text(encoding="utf-8")
        cls.site = build.build_site(cls.text)

    def test_toc_is_current(self):
        self.assertIsNone(build.check_toc(self.text, self.site))

    def test_site_has_no_broken_internal_links(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "_site"
            build.write_site(self.site, out, build.DEFAULT_BASE_URL, commit="0" * 40)
            self.assertEqual(build.check_output(out, build.DEFAULT_BASE_URL), [])
            self.assertTrue((out / "rpc_nodes" / "index.html").exists())
            index = json.loads((out / "search.json").read_text(encoding="utf-8"))
            self.assertEqual(len(index["entries"]), self.site.entry_count)

    def test_old_single_page_anchors_redirect(self):
        redirects = build.legacy_redirects(self.site)
        for old in build.LEGACY_ANCHORS:
            with self.subTest(old):
                self.assertIn(old, redirects)
        self.assertEqual(redirects["tools--utilities"], "tools/")
        self.assertEqual(redirects["swap-tools"], "defi/#swap-tools")


if __name__ == "__main__":
    unittest.main()

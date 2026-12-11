#!/usr/bin/env python3
"""Build the Awesome Steem website from README.md.

README.md is the only content source. Each ``##`` section becomes one page::

    ## RPC and Seed Nodes
    <!-- page: rpc_nodes -->

    *One-line description, shown on the page, on its home page card, and in meta tags.*

    - [Name](https://example.com) - Description.

is published at ``<base-url>rpc_nodes/``. The ``## Contents`` section holds the
README table of contents between ``<!-- toc -->`` and ``<!-- tocstop -->``. It is
not published, and ``--check`` fails when it does not list every page.

Usage::

    python website/build.py              # write the site to _site/
    python website/build.py --check      # validate README.md, write nothing
    python website/build.py --write-toc  # regenerate the README table of contents
"""

from __future__ import annotations

import argparse
import hashlib
import html
import json
import os
import posixpath
import re
import shutil
import subprocess
import sys
from dataclasses import dataclass, field
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

from jinja2 import Environment, FileSystemLoader, StrictUndefined, select_autoescape
from markdown_it import MarkdownIt
from markdown_it.renderer import RendererHTML
from markdown_it.token import Token
from markupsafe import Markup

WEBSITE = Path(__file__).resolve().parent
ROOT = WEBSITE.parent
README = ROOT / "README.md"
DEFAULT_OUT = ROOT / "_site"
DEFAULT_BASE_URL = "https://doctorlai.github.io/awesome-steem/"
DEFAULT_REPO = "doctorlai/awesome-steem"
BRANCH = "main"
# build.py only deletes an existing output directory that contains this file.
OUTPUT_MARKER = ".awesome-steem-site"

PAGE_MARKER_RE = re.compile(r"<!--\s*page:\s*(?P<slug>\S+?)\s*-->")
COMMENT_RE = re.compile(r"\s*<!--.*?-->\s*", re.DOTALL)
SLUG_RE = re.compile(r"[a-z0-9]+(?:_[a-z0-9]+)*")
RESERVED_SLUGS = {"assets"}
TOC_START = "<!-- toc -->"
TOC_END = "<!-- tocstop -->"

# Headings of the single-page site (before December 2026) that were renamed or
# merged. A visitor who opens index.html#<old anchor> is sent to the new page.
LEGACY_ANCHORS = {
    "steem-source-code": "source-code",
    "generic": "frontends",
    "common-operations-for-steemians": "steem-power",
    "communication-channels": "community",
    "introduction": "documentation",
    "tools--utilities": "tools",
    "chrome-extensions": "browser-extensions",
    "exchanges-that-support-steem": "steem",
    "exchanges-that-support-sbd": "sbd",
    "services": "steem-dao",
    "tokens": "defi",
    "steem-bots": "bots",
    "social-network": "community",
}


class BuildError(Exception):
    """A problem in README.md that prevents a correct build."""

    def __init__(self, message: str, line: int | None = None) -> None:
        super().__init__(message)
        self.message = message
        self.line = line

    def __str__(self) -> str:
        return (
            f"README.md:{self.line}: {self.message}"
            if self.line
            else f"README.md: {self.message}"
        )


@dataclass
class Heading:
    """A README heading. ``level`` is the level in README.md (2 for a section)."""

    level: int
    text: str
    anchor: str
    line: int


@dataclass
class Entry:
    """One leaf list item on a page, as listed in the search index."""

    name: str
    description: str
    url: str
    group: Heading | None


@dataclass
class Section:
    """The tokens between one ``##`` heading and the next."""

    heading: Heading
    tokens: list[Token] = field(default_factory=list)


@dataclass
class Page:
    slug: str
    title: str
    anchor: str
    line: int
    description: str
    description_html: Markup
    body_html: Markup
    subsections: list[Heading]
    entries: list[Entry]


@dataclass
class Site:
    title: str
    description: str
    description_html: Markup
    pages: list[Page]
    # README anchor -> slug of the page that shows it, or None for the home page.
    anchors: dict[str, str | None]

    @property
    def entry_count(self) -> int:
        return sum(len(page.entries) for page in self.pages)


def github_anchor(text: str) -> str:
    """Return the id GitHub gives a heading with this text (github-slugger rules)."""
    return re.sub(r"[^\w\- ]", "", text.lower()).replace(" ", "-")


class Slugger:
    """Assigns unique anchors in document order, as GitHub does: foo, foo-1, foo-2."""

    def __init__(self) -> None:
        self.seen: dict[str, int] = {}

    def slug(self, text: str) -> str:
        base = result = github_anchor(text)
        while result in self.seen:
            self.seen[base] += 1
            result = f"{base}-{self.seen[base]}"
        self.seen[result] = 0
        return result


def plain_text(children: list[Token]) -> str:
    """Return the visible text of inline tokens, without image alt text."""
    parts = []
    for tok in children:
        if tok.type in ("text", "code_inline"):
            parts.append(tok.content)
        elif tok.type in ("softbreak", "hardbreak"):
            parts.append(" ")
    return re.sub(r"\s+", " ", "".join(parts)).strip()


def _render_raw_html(self, tokens: list[Token], idx: int, options, env) -> str:
    """Drop HTML comments and show any other raw HTML as text instead of injecting it."""
    content = tokens[idx].content
    if COMMENT_RE.fullmatch(content):
        return ""
    escaped = html.escape(content)
    return f"<p>{escaped}</p>\n" if tokens[idx].type == "html_block" else escaped


def new_markdown() -> MarkdownIt:
    md = MarkdownIt("commonmark", {"html": True}).enable(["table", "strikethrough"])
    md.add_render_rule("html_block", _render_raw_html)
    md.add_render_rule("html_inline", _render_raw_html)
    return md


def render_inline(md: MarkdownIt, children: list[Token]) -> Markup:
    renderer = md.renderer
    assert isinstance(renderer, RendererHTML)
    return Markup(renderer.renderInline(children, md.options, {}))


@dataclass
class Linker:
    """Rewrites README links so they work on the generated pages."""

    anchors: dict[str, str | None]
    page_anchors: set[str]
    repo: str
    repo_root: Path = ROOT

    def url(self, href: str, root: str, line: int | None, image: bool = False) -> str:
        """Return ``href`` as seen from a page whose path to the site root is ``root``."""
        if not href:
            raise BuildError("empty link target", line)
        if href.startswith("#"):
            return self._anchor(unquote(href[1:]), root, line)
        parts = urlsplit(href)
        if parts.scheme or href.startswith("//"):
            return href
        return self._repo_file(href, line, image)

    def _anchor(self, anchor: str, root: str, line: int | None) -> str:
        if anchor not in self.anchors:
            raise BuildError(f"link to #{anchor}, but no heading has that anchor", line)
        slug = self.anchors[anchor]
        if slug is None:
            return root
        if anchor in self.page_anchors:
            return f"{root}{slug}/"
        return f"{root}{slug}/#{anchor}"

    def _repo_file(self, href: str, line: int | None, image: bool) -> str:
        parts = urlsplit(href)
        path = posixpath.normpath(unquote(parts.path).lstrip("/"))
        target = self.repo_root / path
        if path.startswith("..") or not target.exists():
            raise BuildError(
                f"link to {href!r}, which is not a file in this repository", line
            )
        if image:
            url = f"https://raw.githubusercontent.com/{self.repo}/{BRANCH}/{path}"
        else:
            kind = "tree" if target.is_dir() else "blob"
            url = f"https://github.com/{self.repo}/{kind}/{BRANCH}/{path}"
        if parts.query:
            url += f"?{parts.query}"
        if parts.fragment:
            url += f"#{parts.fragment}"
        return url


def _is_comment(tok: Token) -> bool:
    return tok.type == "html_block" and COMMENT_RE.fullmatch(tok.content) is not None


def _single_emphasis(children: list[Token]) -> bool:
    """True if the inline tokens are exactly one ``*...*`` span."""
    if (
        len(children) < 3
        or children[0].type != "em_open"
        or children[-1].type != "em_close"
    ):
        return False
    depth = 0
    for i, tok in enumerate(children):
        depth += {"em_open": 1, "em_close": -1}.get(tok.type, 0)
        if depth == 0 and i < len(children) - 1:
            return False
    return True


def _line(tok: Token, fallback: int | None) -> int | None:
    return tok.map[0] + 1 if tok.map else fallback


def split_readme(
    tokens: list[Token],
) -> tuple[Heading | None, list[Token], list[Section]]:
    """Assign GitHub anchors to all headings and split the tokens at ``##`` headings."""
    slugger = Slugger()
    title: Heading | None = None
    preamble: list[Token] = []
    sections: list[Section] = []
    current = preamble
    i = 0
    while i < len(tokens):
        tok = tokens[i]
        if tok.type == "heading_open":
            text = plain_text(tokens[i + 1].children or [])
            heading = Heading(
                int(tok.tag[1:]), text, slugger.slug(text), _line(tok, None) or 0
            )
            tok.attrSet("id", heading.anchor)
            tok.meta["heading"] = heading
            if heading.level == 1:
                if title is not None or sections or tok.level != 0:
                    raise BuildError(
                        "README.md must have exactly one # heading, at the top",
                        heading.line,
                    )
                title = heading
                i += 3
                continue
            if tok.level == 0 and heading.level == 2:
                sections.append(Section(heading))
                current = sections[-1].tokens
                i += 3
                continue
        current.append(tok)
        i += 1
    return title, preamble, sections


def suggest_slug(title: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", title.lower()).strip("_") or "section"


def classify_sections(sections: list[Section]) -> list[tuple[Section, str]]:
    """Return (section, slug) for every page section; skip the table of contents."""
    pages: list[tuple[Section, str]] = []
    used: dict[str, str] = {}
    for section in sections:
        blocks = [t for t in section.tokens if t.type == "html_block" and t.level == 0]
        if any(TOC_START in t.content for t in blocks):
            continue
        markers = [m for t in blocks for m in PAGE_MARKER_RE.finditer(t.content)]
        heading = section.heading
        if not markers:
            raise BuildError(
                f"section {heading.text!r} has no page marker. Add a line like "
                f"<!-- page: {suggest_slug(heading.text)} --> under the heading.",
                heading.line,
            )
        if len(markers) > 1:
            raise BuildError(
                f"section {heading.text!r} has more than one page marker", heading.line
            )
        slug = markers[0].group("slug")
        if not SLUG_RE.fullmatch(slug) or slug in RESERVED_SLUGS:
            raise BuildError(
                f"page slug {slug!r} must be lowercase letters and digits joined by "
                f"underscores, such as rpc_nodes, and must not be one of {sorted(RESERVED_SLUGS)}",
                heading.line,
            )
        if slug in used:
            raise BuildError(
                f"page slug {slug!r} is already used by section {used[slug]!r}",
                heading.line,
            )
        used[slug] = heading.text
        pages.append((section, slug))
    return pages


def _rewrite_inline(inline: Token, linker: Linker, root: str) -> None:
    line = _line(inline, None)
    for child in inline.children or []:
        if child.type == "link_open":
            child.attrSet("href", linker.url(str(child.attrGet("href")), root, line))
        elif child.type == "image":
            child.attrSet(
                "src", linker.url(str(child.attrGet("src")), root, line, image=True)
            )


def _leaf_inline(tokens: list[Token], start: int) -> Token | None:
    """Return the inline token of the list item opening at ``start``, or None if the item has a nested list."""
    level = tokens[start].level
    inline = None
    for tok in tokens[start + 1 :]:
        if tok.type == "list_item_close" and tok.level == level:
            break
        if tok.type in ("bullet_list_open", "ordered_list_open"):
            return None
        if tok.type == "inline" and inline is None and tok.level == level + 2:
            inline = tok
    return inline


def _entry(inline: Token, group: Heading | None, slug: str, linker: Linker) -> Entry:
    """Describe a list item for search: ``- [Name](url) - Description`` or ``- Name - Description``."""
    children = inline.children or []
    text = plain_text(children)
    if children and children[0].type == "link_open":
        close = next(k for k, tok in enumerate(children) if tok.type == "link_close")
        name = plain_text(children[1:close]) or text
        url = linker.url(str(children[0].attrGet("href")), "", _line(inline, None))
        description = (
            text[len(name) :].lstrip(" -–—:") if text.startswith(name) else text
        )
    else:
        name, _, description = text.partition(" - ")
        url = f"{slug}/#{group.anchor}" if group else f"{slug}/"
    # Drop trailers such as "(code)" whose meaning was the link itself.
    description = re.sub(r"(?<=\.)\s*\([^()]*\)$", "", description.strip())
    return Entry(name, description, url, group)


def make_page(section: Section, slug: str, md: MarkdownIt, linker: Linker) -> Page:
    """Render one ``##`` section as a page that lives one directory below the site root."""
    heading = section.heading
    tokens = [t for t in section.tokens if not _is_comment(t)]
    if not (
        len(tokens) >= 3
        and tokens[0].type == "paragraph_open"
        and _single_emphasis(tokens[1].children or [])
    ):
        raise BuildError(
            f"section {heading.text!r} needs a one-line italic description, such as "
            "*What this section lists.*, as its first paragraph",
            heading.line,
        )
    _rewrite_inline(tokens[1], linker, "../")
    description_tokens = (tokens[1].children or [])[1:-1]
    description = plain_text(description_tokens)
    description_html = render_inline(md, description_tokens)
    tokens = tokens[3:]

    subsections: list[Heading] = []
    entries: list[Entry] = []
    group: Heading | None = None
    for i, tok in enumerate(tokens):
        if tok.type == "heading_open":
            # README ### becomes the page's h2, because the ## heading is the page's h1.
            level = int(tok.tag[1:]) - 1
            tok.tag = tokens[i + 2].tag = f"h{level}"
            subsection: Heading = tok.meta["heading"]
            group = subsection
            if level == 2:
                subsections.append(subsection)
        elif tok.type == "list_item_open":
            inline = _leaf_inline(tokens, i)
            if inline is not None:
                entries.append(_entry(inline, group, slug, linker))
    for tok in tokens:
        if tok.type == "inline":
            _rewrite_inline(tok, linker, "../")
    body_html = Markup(md.renderer.render(tokens, md.options, {}))
    return Page(
        slug=slug,
        title=heading.text,
        anchor=heading.anchor,
        line=heading.line,
        description=description,
        description_html=description_html,
        body_html=body_html,
        subsections=subsections,
        entries=entries,
    )


def _site_description(
    preamble: list[Token], md: MarkdownIt, linker: Linker
) -> tuple[str, Markup]:
    """Use the first README paragraph with visible text (not a badge or image) as the site description."""
    for i, tok in enumerate(preamble):
        if (
            i
            and tok.type == "inline"
            and preamble[i - 1].type == "paragraph_open"
            and plain_text(tok.children or [])
        ):
            _rewrite_inline(tok, linker, "./")
            return plain_text(tok.children or []), render_inline(md, tok.children or [])
    raise BuildError("add a paragraph under the title that describes the list", 1)


def build_site(text: str, repo: str = DEFAULT_REPO, repo_root: Path = ROOT) -> Site:
    """Parse README.md text into pages. Raises BuildError for README problems."""
    md = new_markdown()
    title, preamble, sections = split_readme(md.parse(text))
    if title is None:
        raise BuildError("README.md must start with a # title", 1)
    page_sections = classify_sections(sections)
    if not page_sections:
        raise BuildError("no ## sections with page markers found", 1)

    anchors: dict[str, str | None] = {title.anchor: None}
    for tok in preamble:
        if tok.type == "heading_open":
            anchors[tok.meta["heading"].anchor] = None
    slugs = {id(section): slug for section, slug in page_sections}
    for section in sections:
        slug = slugs.get(id(section))
        anchors[section.heading.anchor] = slug
        for tok in section.tokens:
            if tok.type == "heading_open":
                anchors[tok.meta["heading"].anchor] = slug
    linker = Linker(
        anchors, {s.heading.anchor for s, _ in page_sections}, repo, repo_root
    )

    description, description_html = _site_description(preamble, md, linker)
    pages = [make_page(section, slug, md, linker) for section, slug in page_sections]
    return Site(title.text, description, description_html, pages, anchors)


def toc_lines(site: Site) -> list[str]:
    return [f"- [{page.title}](#{page.anchor})" for page in site.pages]


def _toc_span(lines: list[str]) -> tuple[int, int]:
    starts = [i for i, line in enumerate(lines) if line.strip() == TOC_START]
    ends = [i for i, line in enumerate(lines) if line.strip() == TOC_END]
    if len(starts) != 1 or len(ends) != 1 or ends[0] < starts[0]:
        raise BuildError(
            f"README.md needs exactly one {TOC_START} line followed by one {TOC_END} line"
        )
    return starts[0], ends[0]


def check_toc(text: str, site: Site) -> BuildError | None:
    """Return an error if the README table of contents does not list exactly the pages, in order."""
    lines = text.splitlines()
    try:
        start, end = _toc_span(lines)
    except BuildError as err:
        return err
    current = [line.rstrip() for line in lines[start + 1 : end] if line.strip()]
    expected = toc_lines(site)
    if current == expected:
        return None
    return BuildError(
        "the table of contents is out of date. Run `python website/build.py --write-toc`, "
        f"or replace the lines between {TOC_START} and {TOC_END} with:\n"
        + "\n".join(expected),
        start + 1,
    )


def write_toc(text: str, site: Site) -> str:
    """Return README text with the lines between the TOC markers regenerated."""
    lines = text.splitlines()
    start, end = _toc_span(lines)
    new_lines = lines[: start + 1] + toc_lines(site) + lines[end:]
    return "\n".join(new_lines) + ("\n" if text.endswith("\n") else "")


def legacy_redirects(site: Site) -> dict[str, str]:
    """Map anchors of the old single-page site to page URLs, relative to the site root."""
    pages = {page.slug: page for page in site.pages}

    def target(anchor: str) -> str | None:
        slug = site.anchors.get(anchor)
        if slug is None:
            return None
        return f"{slug}/" if pages[slug].anchor == anchor else f"{slug}/#{anchor}"

    redirects = {}
    for anchor in site.anchors:
        url = target(anchor)
        if url:
            redirects[anchor] = url
    for old, new in LEGACY_ANCHORS.items():
        url = target(new)
        if url and old not in redirects:
            redirects[old] = url
    return redirects


def search_index(site: Site) -> dict:
    return {
        "pages": [{"slug": page.slug, "title": page.title} for page in site.pages],
        "entries": [
            {
                "name": entry.name,
                "description": entry.description,
                "url": entry.url,
                "page": index,
                "group": entry.group.text if entry.group else "",
                "anchor": entry.group.anchor if entry.group else "",
            }
            for index, page in enumerate(site.pages)
            for entry in page.entries
        ],
    }


def _prepare_output(out_dir: Path) -> None:
    if out_dir.exists():
        if not (out_dir / OUTPUT_MARKER).exists() and any(out_dir.iterdir()):
            raise SystemExit(
                f"refusing to delete {out_dir}: it is not empty and was not created by build.py"
            )
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True)
    (out_dir / OUTPUT_MARKER).write_text(
        "Created by website/build.py; safe to delete.\n", encoding="utf-8"
    )


def _write(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")


def normalize_base_url(base_url: str | None) -> str:
    base_url = (base_url or "").strip() or DEFAULT_BASE_URL
    if urlsplit(base_url).scheme not in ("http", "https"):
        raise SystemExit(f"--base-url must be an http(s) URL, got {base_url!r}")
    return base_url if base_url.endswith("/") else base_url + "/"


def write_site(
    site: Site,
    out_dir: Path,
    base_url: str,
    repo: str = DEFAULT_REPO,
    commit: str | None = None,
) -> None:
    """Write the HTML pages, assets, and search index into ``out_dir``."""
    _prepare_output(out_dir)
    shutil.copytree(WEBSITE / "assets", out_dir / "assets")
    assets = {
        path.name: f"{path.name}?v={hashlib.sha256(path.read_bytes()).hexdigest()[:10]}"
        for path in (WEBSITE / "assets").iterdir()
        if path.is_file()
    }
    env = Environment(
        loader=FileSystemLoader(WEBSITE / "templates"),
        autoescape=select_autoescape(["html"]),
        undefined=StrictUndefined,
        trim_blocks=True,
        lstrip_blocks=True,
    )
    common = {
        "site": site,
        "repo": repo,
        "branch": BRANCH,
        "commit": commit,
        "assets": assets,
        "page": None,
    }
    _write(
        out_dir / "index.html",
        env.get_template("index.html").render(
            common,
            root="./",
            canonical=base_url,
            description=site.description,
            legacy_redirects=legacy_redirects(site),
        ),
    )
    for i, page in enumerate(site.pages):
        _write(
            out_dir / page.slug / "index.html",
            env.get_template("page.html").render(
                common,
                root="../",
                page=page,
                prev=site.pages[i - 1] if i > 0 else None,
                next=site.pages[i + 1] if i + 1 < len(site.pages) else None,
                canonical=f"{base_url}{page.slug}/",
                description=page.description,
            ),
        )
    # GitHub Pages serves 404.html at any missing path, so its links must be absolute.
    _write(
        out_dir / "404.html",
        env.get_template("404.html").render(
            common,
            root=urlsplit(base_url).path,
            canonical=None,
            description="Page not found.",
        ),
    )
    _write(
        out_dir / "search.json",
        json.dumps(search_index(site), ensure_ascii=False, separators=(",", ":")),
    )


class _LinkCollector(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.links: list[str] = []
        self.ids: set[str] = set()

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        for name, value in attrs:
            if value is None:
                continue
            if name == "id":
                self.ids.add(value)
            elif name in ("href", "src"):
                self.links.append(value)


def check_output(out_dir: Path, base_url: str) -> list[str]:
    """Return broken internal links in the generated site, including links in search.json."""
    base_path = urlsplit(base_url).path
    parsed: dict[Path, _LinkCollector] = {}

    def collector(path: Path) -> _LinkCollector:
        if path not in parsed:
            parsed[path] = _LinkCollector()
            parsed[path].feed(path.read_text(encoding="utf-8"))
        return parsed[path]

    problems = []

    def check(link: str, from_dir: Path, source: str) -> None:
        parts = urlsplit(link)
        if parts.scheme or link.startswith("//"):
            return
        if parts.path.startswith(base_path):
            target = out_dir / parts.path[len(base_path) :]
        elif parts.path.startswith("/"):
            problems.append(f"{source}: {link} -> absolute path outside {base_path}")
            return
        else:
            target = from_dir / parts.path
        if target.is_dir():
            target = target / "index.html"
        if not target.exists():
            problems.append(
                f"{source}: {link} -> {os.path.relpath(target, out_dir)} does not exist"
            )
        elif (
            parts.fragment
            and target.suffix == ".html"
            and parts.fragment not in collector(target).ids
        ):
            problems.append(
                f"{source}: {link} -> no element with id {parts.fragment!r}"
            )

    for page in sorted(out_dir.rglob("*.html")):
        for link in collector(page).links:
            if not link.startswith("#"):
                check(link, page.parent, str(page.relative_to(out_dir)))
            elif link[1:] and link[1:] not in collector(page).ids:
                problems.append(
                    f"{page.relative_to(out_dir)}: {link} -> no element with id {link[1:]!r}"
                )
    index = json.loads((out_dir / "search.json").read_text(encoding="utf-8"))
    for entry in index["entries"]:
        check(entry["url"], out_dir, "search.json")
    return problems


def _escape_annotation(text: str) -> str:
    return text.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")


def report(level: str, err: BuildError) -> None:
    """Print a README problem; on GitHub Actions, as an annotation on the README line."""
    if os.environ.get("GITHUB_ACTIONS") == "true":
        location = f"file=README.md,line={err.line}" if err.line else "file=README.md"
        print(f"::{level} {location}::{_escape_annotation(err.message)}")
    else:
        print(f"{level}: {err}", file=sys.stderr)


def git_commit() -> str | None:
    if os.environ.get("GITHUB_SHA"):
        return os.environ["GITHUB_SHA"]
    try:
        result = subprocess.run(
            ["git", "rev-parse", "HEAD"],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=True,
        )
    except (OSError, subprocess.CalledProcessError):
        return None
    return result.stdout.strip() or None


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Build the Awesome Steem website from README.md."
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=DEFAULT_OUT,
        help="output directory (default: _site)",
    )
    parser.add_argument(
        "--base-url",
        default=DEFAULT_BASE_URL,
        help=f"public URL of the site, used for canonical links (default: {DEFAULT_BASE_URL})",
    )
    parser.add_argument(
        "--repo",
        default=os.environ.get("GITHUB_REPOSITORY") or DEFAULT_REPO,
        help="GitHub repository used for README file links (default: $GITHUB_REPOSITORY or doctorlai/awesome-steem)",
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--check",
        action="store_true",
        help="validate README.md and exit without writing files",
    )
    mode.add_argument(
        "--write-toc",
        action="store_true",
        help="regenerate the README table of contents",
    )
    args = parser.parse_args(argv)

    text = README.read_text(encoding="utf-8")
    try:
        site = build_site(text, repo=args.repo)
        if args.write_toc:
            README.write_text(write_toc(text, site), encoding="utf-8")
            print(
                f"Updated the table of contents in README.md ({len(site.pages)} sections)."
            )
            return 0
    except BuildError as err:
        report("error", err)
        return 1

    toc_error = check_toc(text, site)
    if args.check:
        if toc_error:
            report("error", toc_error)
            return 1
        print(f"README.md OK: {len(site.pages)} sections, {site.entry_count} entries.")
        return 0
    if toc_error:
        report("warning", toc_error)

    base_url = normalize_base_url(args.base_url)
    write_site(site, args.out, base_url, repo=args.repo, commit=git_commit())
    problems = check_output(args.out, base_url)
    for problem in problems:
        print(f"error: broken link in generated site: {problem}", file=sys.stderr)
    if problems:
        return 1
    print(
        f"Wrote {len(site.pages)} pages with {site.entry_count} entries to {args.out} for {base_url}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())

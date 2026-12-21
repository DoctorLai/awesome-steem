// Builds the Awesome Steem website from README.md.
//
// README.md is the only content source. Each `##` section becomes one page:
//
//   ## RPC and Seed Nodes
//   <!-- page: rpc_nodes -->
//
//   *One-line description, shown on the page, on its home page card, and in meta tags.*
//
//   - [Name](https://example.com) - Description.
//
// is published at <base-url>rpc_nodes/. The `## Contents` section holds the
// README table of contents between <!-- toc --> and <!-- tocstop -->. It is not
// published, and --check fails when it does not list every page.
//
// The interface text (labels and buttons, not the list) comes from
// website/lang/<code>.json; see website/i18n.mjs. The footer shows the version:
// the commit date (UTC) and short commit hash, such as 2026-12-18 (4eb0af0).
//
// Usage (npm run build, npm run check:readme, and npm run toc run these):
//
//   node website/build.mjs              # write the site to _site/
//   node website/build.mjs --check      # validate README.md, write nothing
//   node website/build.mjs --write-toc  # regenerate the README table of contents

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, posix, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import MarkdownIt from "markdown-it";

import {
  SOURCE_LANGUAGE,
  TranslationError,
  loadLanguages,
  translator,
} from "./i18n.mjs";
import {
  escapeHtml,
  renderIndex,
  renderNotFound,
  renderPage,
  safe,
} from "./templates.mjs";

const WEBSITE = dirname(fileURLToPath(import.meta.url));
export const ROOT = dirname(WEBSITE);
export const README = join(ROOT, "README.md");
export const LANG_DIR = join(WEBSITE, "lang");
// Turns Google Analytics and Google AdSense on or off; see loadConfig().
export const CONFIG = join(WEBSITE, "config.json");
export const DEFAULT_BASE_URL = "https://doctorlai.github.io/awesome-steem/";
export const DEFAULT_REPO = "doctorlai/awesome-steem";
const DEFAULT_OUT = join(ROOT, "_site");
const BRANCH = "main";
// build.mjs only deletes an existing output directory that contains this file.
const OUTPUT_MARKER = ".awesome-steem-site";

const PAGE_MARKER_RE = /<!--\s*page:\s*(\S+?)\s*-->/g;
// An HTML block or inline tag made only of comments, such as a page marker.
const COMMENTS_ONLY_RE = /^\s*(?:<!--(?:(?!-->)[\s\S])*-->\s*)+$/;
const SLUG_RE = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;
const RESERVED_SLUGS = new Set(["assets"]);
const TOC_START = "<!-- toc -->";
const TOC_END = "<!-- tocstop -->";

// Headings of the single-page site (before December 2026) that were renamed or
// merged. A visitor who opens index.html#<old anchor> is sent to the new page.
export const LEGACY_ANCHORS = {
  "steem-source-code": "source-code",
  generic: "frontends",
  "common-operations-for-steemians": "steem-power",
  "communication-channels": "community",
  introduction: "documentation",
  "tools--utilities": "tools",
  "chrome-extensions": "browser-extensions",
  "exchanges-that-support-steem": "steem",
  "exchanges-that-support-sbd": "sbd",
  services: "steem-dao",
  tokens: "defi",
  "steem-bots": "bots",
  "social-network": "community",
};

/** A problem in README.md that prevents a correct build. */
export class BuildError extends Error {
  constructor(message, line = null) {
    super(message);
    this.name = "BuildError";
    this.line = line;
  }

  toString() {
    return this.line
      ? `README.md:${this.line}: ${this.message}`
      : `README.md: ${this.message}`;
  }
}

/** A problem with the command line or the output directory. */
export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = "UsageError";
  }
}

/** Returns the id GitHub gives a heading with this text (github-slugger rules). */
export function githubAnchor(text) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "")
    .replace(/ /g, "-");
}

/** Assigns unique anchors in document order, as GitHub does: foo, foo-1, foo-2. */
export class Slugger {
  #seen = new Map();

  slug(text) {
    const base = githubAnchor(text);
    let result = base;
    while (this.#seen.has(result)) {
      const count = this.#seen.get(base) + 1;
      this.#seen.set(base, count);
      result = `${base}-${count}`;
    }
    this.#seen.set(result, 0);
    return result;
  }
}

/** Returns the visible text of inline tokens, without image alt text. */
function plainText(children) {
  const parts = children.map((tok) => {
    if (tok.type === "text" || tok.type === "code_inline") {
      return tok.content;
    }
    return tok.type === "softbreak" || tok.type === "hardbreak" ? " " : "";
  });
  return parts.join("").replace(/\s+/g, " ").trim();
}

/** Splits a URL into its RFC 3986 parts; relative URLs have no scheme. */
function splitUrl(url) {
  const match =
    /^(?:([a-zA-Z][a-zA-Z0-9+.-]*):)?(?:\/\/([^/?#]*))?([^?#]*)(?:\?([^#]*))?(?:#([\s\S]*))?$/.exec(
      url,
    );
  return {
    scheme: match[1] ?? "",
    path: match[3],
    query: match[4] ?? "",
    fragment: match[5] ?? "",
  };
}

function decodePercent(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

function isDirectory(path) {
  return existsSync(path) && statSync(path).isDirectory();
}

// Drops HTML comments and shows any other raw HTML as text instead of injecting it.
function renderRawHtml(tokens, idx) {
  const { content, type } = tokens[idx];
  if (COMMENTS_ONLY_RE.test(content)) {
    return "";
  }
  const escaped = escapeHtml(content);
  return type === "html_block" ? `<p>${escaped}</p>\n` : escaped;
}

function newMarkdown() {
  const md = new MarkdownIt("commonmark", { html: true }).enable([
    "table",
    "strikethrough",
  ]);
  md.renderer.rules.html_block = renderRawHtml;
  md.renderer.rules.html_inline = renderRawHtml;
  return md;
}

function lineOf(tok) {
  return tok.map ? tok.map[0] + 1 : null;
}

/** Rewrites README links so they work on the generated pages. */
class Linker {
  constructor(anchors, pageAnchors, repo, repoRoot) {
    this.anchors = anchors;
    this.pageAnchors = pageAnchors;
    this.repo = repo;
    this.repoRoot = repoRoot;
  }

  /** Returns href as seen from a page whose path to the site root is root. */
  url(href, root, line, image = false) {
    if (!href) {
      throw new BuildError("empty link target", line);
    }
    if (href.startsWith("#")) {
      return this.#anchor(decodePercent(href.slice(1)), root, line);
    }
    if (splitUrl(href).scheme || href.startsWith("//")) {
      return href;
    }
    return this.#repoFile(href, line, image);
  }

  #anchor(anchor, root, line) {
    if (!this.anchors.has(anchor)) {
      throw new BuildError(
        `link to #${anchor}, but no heading has that anchor`,
        line,
      );
    }
    const slug = this.anchors.get(anchor);
    if (slug === null) {
      return root;
    }
    if (this.pageAnchors.has(anchor)) {
      return `${root}${slug}/`;
    }
    return `${root}${slug}/#${anchor}`;
  }

  #repoFile(href, line, image) {
    const parts = splitUrl(href);
    const path = posix.normalize(decodePercent(parts.path).replace(/^\/+/, ""));
    const target = join(this.repoRoot, path);
    if (path === ".." || path.startsWith("../") || !existsSync(target)) {
      throw new BuildError(
        `link to ${JSON.stringify(href)}, which is not a file in this repository`,
        line,
      );
    }
    let url;
    if (image) {
      url = `https://raw.githubusercontent.com/${this.repo}/${BRANCH}/${encodeURI(path)}`;
    } else {
      const kind = isDirectory(target) ? "tree" : "blob";
      url = `https://github.com/${this.repo}/${kind}/${BRANCH}/${encodeURI(path)}`;
    }
    if (parts.query) {
      url += `?${parts.query}`;
    }
    if (parts.fragment) {
      url += `#${parts.fragment}`;
    }
    return url;
  }
}

function isComment(tok) {
  return tok.type === "html_block" && COMMENTS_ONLY_RE.test(tok.content);
}

/** True if the inline tokens are exactly one *...* span. */
function singleEmphasis(children) {
  if (
    children.length < 3 ||
    children[0].type !== "em_open" ||
    children.at(-1).type !== "em_close"
  ) {
    return false;
  }
  let depth = 0;
  for (const [i, tok] of children.entries()) {
    depth += tok.type === "em_open" ? 1 : tok.type === "em_close" ? -1 : 0;
    if (depth === 0 && i < children.length - 1) {
      return false;
    }
  }
  return true;
}

/** Assigns GitHub anchors to all headings and splits the tokens at ## headings. */
function splitReadme(tokens) {
  const slugger = new Slugger();
  let title = null;
  const preamble = [];
  const sections = [];
  let current = preamble;
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.type === "heading_open") {
      const text = plainText(tokens[i + 1].children ?? []);
      const heading = {
        level: Number(tok.tag.slice(1)),
        text,
        anchor: slugger.slug(text),
        line: lineOf(tok) ?? 0,
      };
      tok.attrSet("id", heading.anchor);
      tok.meta = { ...tok.meta, heading };
      if (heading.level === 1) {
        if (title !== null || sections.length > 0 || tok.level !== 0) {
          throw new BuildError(
            "README.md must have exactly one # heading, at the top",
            heading.line,
          );
        }
        title = heading;
        i += 2;
        continue;
      }
      if (tok.level === 0 && heading.level === 2) {
        sections.push({ heading, tokens: [] });
        current = sections.at(-1).tokens;
        i += 2;
        continue;
      }
    }
    current.push(tok);
  }
  return { title, preamble, sections };
}

function suggestSlug(title) {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || "section"
  );
}

/** Returns {section, slug} for every page section; skips the table of contents. */
function classifySections(sections) {
  const pages = [];
  const used = new Map();
  for (const section of sections) {
    const blocks = section.tokens.filter(
      (tok) => tok.type === "html_block" && tok.level === 0,
    );
    if (blocks.some((tok) => tok.content.includes(TOC_START))) {
      continue;
    }
    const markers = blocks.flatMap((tok) => [
      ...tok.content.matchAll(PAGE_MARKER_RE),
    ]);
    const { heading } = section;
    const name = JSON.stringify(heading.text);
    if (markers.length === 0) {
      throw new BuildError(
        `section ${name} has no page marker. Add a line like ` +
          `<!-- page: ${suggestSlug(heading.text)} --> under the heading.`,
        heading.line,
      );
    }
    if (markers.length > 1) {
      throw new BuildError(
        `section ${name} has more than one page marker`,
        heading.line,
      );
    }
    const slug = markers[0][1];
    if (!SLUG_RE.test(slug) || RESERVED_SLUGS.has(slug)) {
      throw new BuildError(
        `page slug ${JSON.stringify(slug)} must be lowercase letters and digits ` +
          "joined by underscores, such as rpc_nodes, and must not be one of " +
          JSON.stringify([...RESERVED_SLUGS]),
        heading.line,
      );
    }
    if (used.has(slug)) {
      throw new BuildError(
        `page slug ${JSON.stringify(slug)} is already used by section ${JSON.stringify(used.get(slug))}`,
        heading.line,
      );
    }
    used.set(slug, heading.text);
    pages.push({ section, slug });
  }
  return pages;
}

function rewriteInline(inline, linker, root) {
  const line = lineOf(inline);
  for (const child of inline.children ?? []) {
    if (child.type === "link_open") {
      child.attrSet(
        "href",
        linker.url(child.attrGet("href") ?? "", root, line),
      );
    } else if (child.type === "image") {
      child.attrSet(
        "src",
        linker.url(child.attrGet("src") ?? "", root, line, true),
      );
    }
  }
}

/** Returns the inline token of the list item opening at start, or null if the item has a nested list. */
function leafInline(tokens, start) {
  const { level } = tokens[start];
  let inline = null;
  for (const tok of tokens.slice(start + 1)) {
    if (tok.type === "list_item_close" && tok.level === level) {
      break;
    }
    if (tok.type === "bullet_list_open" || tok.type === "ordered_list_open") {
      return null;
    }
    if (tok.type === "inline" && inline === null && tok.level === level + 2) {
      inline = tok;
    }
  }
  return inline;
}

/** Describes a list item for search: `- [Name](url) - Description` or `- Name - Description`. */
function makeEntry(inline, group, slug, linker) {
  const children = inline.children ?? [];
  const text = plainText(children);
  let name;
  let url;
  let description;
  if (children[0]?.type === "link_open") {
    const close = children.findIndex((tok) => tok.type === "link_close");
    name = plainText(children.slice(1, close)) || text;
    url = linker.url(children[0].attrGet("href") ?? "", "", lineOf(inline));
    description = text.startsWith(name)
      ? text.slice(name.length).replace(/^[ \-–—:]+/, "")
      : text;
  } else {
    const at = text.indexOf(" - ");
    name = at === -1 ? text : text.slice(0, at);
    description = at === -1 ? "" : text.slice(at + 3);
    url = group ? `${slug}/#${group.anchor}` : `${slug}/`;
  }
  // Drop trailers such as "(code)" whose meaning was the link itself.
  description = description.trim().replace(/(?<=\.)\s*\([^()]*\)$/, "");
  return { name, description, url, group };
}

/** Renders one ## section as a page that lives one directory below the site root. */
function makePage(section, slug, md, linker) {
  const { heading } = section;
  let tokens = section.tokens.filter((tok) => !isComment(tok));
  if (!(
    tokens.length >= 3 &&
    tokens[0].type === "paragraph_open" &&
    singleEmphasis(tokens[1].children ?? [])
  )) {
    throw new BuildError(
      `section ${JSON.stringify(heading.text)} needs a one-line italic description, ` +
        "such as *What this section lists.*, as its first paragraph",
      heading.line,
    );
  }
  rewriteInline(tokens[1], linker, "../");
  const descriptionTokens = tokens[1].children.slice(1, -1);
  const description = plainText(descriptionTokens);
  const descriptionHtml = md.renderer.renderInline(
    descriptionTokens,
    md.options,
    {},
  );
  tokens = tokens.slice(3);

  const subsections = [];
  const entries = [];
  let group = null;
  for (const [i, tok] of tokens.entries()) {
    if (tok.type === "heading_open") {
      // README ### becomes the page's h2, because the ## heading is the page's h1.
      const level = Number(tok.tag.slice(1)) - 1;
      tok.tag = tokens[i + 2].tag = `h${level}`;
      group = tok.meta.heading;
      if (level === 2) {
        subsections.push(group);
      }
    } else if (tok.type === "list_item_open") {
      const inline = leafInline(tokens, i);
      if (inline !== null) {
        entries.push(makeEntry(inline, group, slug, linker));
      }
    }
  }
  for (const tok of tokens) {
    if (tok.type === "inline") {
      rewriteInline(tok, linker, "../");
    }
  }
  return {
    slug,
    title: heading.text,
    anchor: heading.anchor,
    line: heading.line,
    description,
    descriptionHtml: safe(descriptionHtml),
    bodyHtml: safe(md.renderer.render(tokens, md.options, {})),
    subsections,
    entries,
  };
}

/** Uses the first README paragraph with visible text (not a badge or image) as the site description. */
function siteDescription(preamble, md, linker) {
  for (const [i, tok] of preamble.entries()) {
    if (
      i > 0 &&
      tok.type === "inline" &&
      preamble[i - 1].type === "paragraph_open" &&
      plainText(tok.children ?? [])
    ) {
      rewriteInline(tok, linker, "./");
      return {
        description: plainText(tok.children),
        descriptionHtml: safe(
          md.renderer.renderInline(tok.children, md.options, {}),
        ),
      };
    }
  }
  throw new BuildError(
    "add a paragraph under the title that describes the list",
    1,
  );
}

/** Parses README.md text into pages. Throws BuildError for README problems. */
export function buildSite(text, { repo = DEFAULT_REPO, repoRoot = ROOT } = {}) {
  const md = newMarkdown();
  const { title, preamble, sections } = splitReadme(md.parse(text, {}));
  if (title === null) {
    throw new BuildError("README.md must start with a # title", 1);
  }
  const pageSections = classifySections(sections);
  if (pageSections.length === 0) {
    throw new BuildError("no ## sections with page markers found", 1);
  }

  // README anchor -> slug of the page that shows it, or null for the home page.
  const anchors = new Map([[title.anchor, null]]);
  for (const tok of preamble) {
    if (tok.type === "heading_open") {
      anchors.set(tok.meta.heading.anchor, null);
    }
  }
  const slugs = new Map(
    pageSections.map(({ section, slug }) => [section, slug]),
  );
  for (const section of sections) {
    const slug = slugs.get(section) ?? null;
    anchors.set(section.heading.anchor, slug);
    for (const tok of section.tokens) {
      if (tok.type === "heading_open") {
        anchors.set(tok.meta.heading.anchor, slug);
      }
    }
  }
  const linker = new Linker(
    anchors,
    new Set(pageSections.map(({ section }) => section.heading.anchor)),
    repo,
    repoRoot,
  );

  const { description, descriptionHtml } = siteDescription(
    preamble,
    md,
    linker,
  );
  const pages = pageSections.map(({ section, slug }) =>
    makePage(section, slug, md, linker),
  );
  return {
    title: title.text,
    description,
    descriptionHtml,
    pages,
    anchors,
    entryCount: pages.reduce((count, page) => count + page.entries.length, 0),
  };
}

function tocLines(site) {
  return site.pages.map((page) => `- [${page.title}](#${page.anchor})`);
}

/** Splits LF or CRLF text into lines, without an empty line after the final newline. */
function splitLines(text) {
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === "") {
    lines.pop();
  }
  return lines;
}

function tocSpan(lines) {
  const starts = [];
  const ends = [];
  lines.forEach((line, i) => {
    if (line.trim() === TOC_START) starts.push(i);
    if (line.trim() === TOC_END) ends.push(i);
  });
  if (starts.length !== 1 || ends.length !== 1 || ends[0] < starts[0]) {
    throw new BuildError(
      `README.md needs exactly one ${TOC_START} line followed by one ${TOC_END} line`,
    );
  }
  return [starts[0], ends[0]];
}

/** Returns an error if the README table of contents does not list exactly the pages, in order. */
export function checkToc(text, site) {
  const lines = splitLines(text);
  let start;
  let end;
  try {
    [start, end] = tocSpan(lines);
  } catch (error) {
    if (error instanceof BuildError) return error;
    throw error;
  }
  const current = lines
    .slice(start + 1, end)
    .filter((line) => line.trim())
    .map((line) => line.trimEnd());
  const expected = tocLines(site);
  if (current.join("\n") === expected.join("\n")) {
    return null;
  }
  return new BuildError(
    "the table of contents is out of date. Run `npm run toc`, or replace the " +
      `lines between ${TOC_START} and ${TOC_END} with:\n${expected.join("\n")}`,
    start + 1,
  );
}

/** Returns README text with the lines between the TOC markers regenerated. */
export function writeToc(text, site) {
  const lines = splitLines(text);
  const [start, end] = tocSpan(lines);
  const updated = [
    ...lines.slice(0, start + 1),
    ...tocLines(site),
    ...lines.slice(end),
  ];
  return updated.join("\n") + (text.endsWith("\n") ? "\n" : "");
}

/** Maps anchors of the old single-page site to page URLs, relative to the site root. */
export function legacyRedirects(site) {
  const pages = new Map(site.pages.map((page) => [page.slug, page]));
  const target = (anchor) => {
    const slug = site.anchors.get(anchor);
    if (slug === null || slug === undefined) {
      return null;
    }
    return pages.get(slug).anchor === anchor
      ? `${slug}/`
      : `${slug}/#${anchor}`;
  };
  const redirects = new Map();
  for (const anchor of site.anchors.keys()) {
    const url = target(anchor);
    if (url) {
      redirects.set(anchor, url);
    }
  }
  for (const [old, current] of Object.entries(LEGACY_ANCHORS)) {
    const url = target(current);
    if (url && !redirects.has(old)) {
      redirects.set(old, url);
    }
  }
  return Object.fromEntries(redirects);
}

function searchIndex(site) {
  return {
    pages: site.pages.map((page) => ({ slug: page.slug, title: page.title })),
    entries: site.pages.flatMap((page, index) =>
      page.entries.map((entry) => ({
        name: entry.name,
        description: entry.description,
        url: entry.url,
        page: index,
        group: entry.group ? entry.group.text : "",
        anchor: entry.group ? entry.group.anchor : "",
      })),
    ),
  };
}

function prepareOutput(outDir) {
  if (existsSync(outDir)) {
    if (
      !isDirectory(outDir) ||
      (!existsSync(join(outDir, OUTPUT_MARKER)) &&
        readdirSync(outDir).length > 0)
    ) {
      throw new UsageError(
        `refusing to delete ${outDir}: it is not empty and was not created by build.mjs`,
      );
    }
    rmSync(outDir, { recursive: true, force: true });
  }
  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    join(outDir, OUTPUT_MARKER),
    "Created by website/build.mjs; safe to delete.\n",
  );
}

function write(path, content) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, String(content));
}

function contentHash(content) {
  return createHash("sha256").update(content).digest("hex").slice(0, 10);
}

/** Returns today's date in UTC as YYYY-MM-DD. */
function today() {
  return new Date().toISOString().slice(0, 10);
}

export function normalizeBaseUrl(baseUrl) {
  const input = (baseUrl ?? "").trim() || DEFAULT_BASE_URL;
  const url = URL.parse(input);
  if (
    !url ||
    !/^https?:\/\//i.test(input) ||
    url.username ||
    url.password ||
    /[?#]/.test(input)
  ) {
    throw new UsageError(
      "--base-url must be an http(s) URL without credentials, query, or fragment",
    );
  }
  url.pathname = url.pathname.replace(/\/+$/, "") + "/";
  return url.href;
}

/** Returns sitemap.xml for the home page and every section in each language. */
export function sitemap(site, baseUrl, date, prefixes = [""]) {
  const urls = prefixes.flatMap((prefix) => [
    baseUrl + prefix,
    ...site.pages.map((page) => `${baseUrl}${prefix}${page.slug}/`),
  ]);
  const items = urls.map(
    (url) =>
      `  <url><loc>${escapeHtml(url)}</loc><lastmod>${date}</lastmod></url>\n`,
  );
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    `${items.join("")}</urlset>\n`
  );
}

/** The single GitHub Pages 404 still needs the language files at runtime. */
function writeLanguages(languages, outDir) {
  return languages.map((language) => {
    const { code, dir, messages } = language;
    const content = JSON.stringify({ dir, messages });
    write(join(outDir, "lang", `${code}.json`), content);
    return {
      ...language,
      t: translator(language),
      prefix: code === SOURCE_LANGUAGE ? "" : `${code}/`,
      file: `lang/${code}.json?v=${contentHash(content)}`,
    };
  });
}

/**
 * Reads website/config.json and returns the third-party scripts the pages
 * load: {analyticsScript, adsenseClient}, each null when turned off.
 *
 *   "googleAnalytics": {"enabled": true, "script": "https://doctorlai.github.io/ga.js"}
 *   "adsense": {"enabled": true, "client": "ca-pub-5311181282559050"}
 */
export function loadConfig(path = CONFIG) {
  const fail = (message) => {
    throw new UsageError(
      `${relative(process.cwd(), path) || path}: ${message}`,
    );
  };
  let config;
  try {
    config = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    fail(`cannot read: ${error.message}`);
  }
  const { googleAnalytics: analytics, adsense } = config ?? {};
  if (
    typeof analytics?.enabled !== "boolean" ||
    typeof adsense?.enabled !== "boolean"
  ) {
    fail(
      '"googleAnalytics.enabled" and "adsense.enabled" must be true or false',
    );
  }
  if (analytics.enabled && !/^https:\/\/\S+$/.test(analytics.script ?? "")) {
    fail('"googleAnalytics.script" must be an https URL');
  }
  if (adsense.enabled && !/^ca-pub-\d{16}$/.test(adsense.client ?? "")) {
    fail(
      '"adsense.client" must be a publisher ID such as ca-pub-1234567890123456',
    );
  }
  return {
    analyticsScript: analytics.enabled ? analytics.script : null,
    adsenseClient: adsense.enabled ? adsense.client : null,
  };
}

/**
 * Writes the HTML pages, assets, language files, search index, and sitemap
 * into outDir. `commit` and `date` (YYYY-MM-DD) are the version in the footer.
 * Returns the normalized base URL and number of indexable pages.
 */
export function writeSite(
  site,
  outDir,
  baseUrl,
  {
    repo = DEFAULT_REPO,
    commit = null,
    date = today(),
    languages = loadLanguages(LANG_DIR),
    config = loadConfig(),
  } = {},
) {
  baseUrl = normalizeBaseUrl(baseUrl);
  if (!languages.some(({ code }) => code === SOURCE_LANGUAGE)) {
    throw new TranslationError("website/lang", "en.json is missing");
  }
  for (const { code } of languages) {
    if (code !== SOURCE_LANGUAGE && site.pages.some((p) => p.slug === code)) {
      throw new UsageError(`page slug "${code}" conflicts with a language URL`);
    }
  }
  prepareOutput(outDir);
  const assetsDir = join(WEBSITE, "assets");
  cpSync(assetsDir, join(outDir, "assets"), { recursive: true });
  const assets = {};
  for (const entry of readdirSync(assetsDir, { withFileTypes: true })) {
    if (entry.isFile()) {
      const hash = contentHash(readFileSync(join(assetsDir, entry.name)));
      assets[entry.name] = `${entry.name}?v=${hash}`;
    }
  }
  const editions = writeLanguages(languages, outDir);
  const common = {
    site,
    repo,
    branch: BRANCH,
    version: { commit, date },
    assets,
    languages: editions,
    baseUrl,
    config,
  };
  const redirects = legacyRedirects(site);
  for (const i18n of editions) {
    const dir = join(outDir, i18n.prefix);
    write(
      join(dir, "index.html"),
      renderIndex({ ...common, i18n, root: "./", legacyRedirects: redirects }),
    );
    site.pages.forEach((page, i) => {
      write(
        join(dir, page.slug, "index.html"),
        renderPage({
          ...common,
          i18n,
          root: "../",
          page,
          prev: site.pages[i - 1] ?? null,
          next: site.pages[i + 1] ?? null,
        }),
      );
    });
  }
  // GitHub Pages serves 404.html at any missing path, so its links must be absolute.
  write(
    join(outDir, "404.html"),
    renderNotFound({
      ...common,
      i18n: editions.find(({ code }) => code === SOURCE_LANGUAGE),
      root: splitUrl(baseUrl).path,
    }),
  );
  write(join(outDir, "search.json"), JSON.stringify(searchIndex(site)));
  write(
    join(outDir, "sitemap.xml"),
    sitemap(
      site,
      baseUrl,
      date,
      editions.map((language) => language.prefix),
    ),
  );
  return { baseUrl, pageCount: (site.pages.length + 1) * editions.length };
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodeEntities(value) {
  return value.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (entity, body) => {
    if (body[0] !== "#") {
      return ENTITIES[body.toLowerCase()] ?? entity;
    }
    const code =
      body[1] === "x" || body[1] === "X"
        ? Number.parseInt(body.slice(2), 16)
        : Number.parseInt(body.slice(1), 10);
    return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  });
}

// Every start tag, and every attribute in a tag. build.mjs writes all HTML
// itself and escapes ">" in attribute values and "<" in text, so this is safe.
const TAG_RE = /<[a-zA-Z][^>]*>/g;
const ATTRIBUTE_RE =
  /\s([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

function collectLinks(html) {
  const links = [];
  const ids = new Set();
  for (const [tag] of html.matchAll(TAG_RE)) {
    for (const match of tag.matchAll(ATTRIBUTE_RE)) {
      const value = match[2] ?? match[3] ?? match[4];
      if (value === undefined) {
        continue;
      }
      const name = match[1].toLowerCase();
      if (name === "id") {
        ids.add(decodeEntities(value));
      } else if (name === "href" || name === "src" || name === "data-src") {
        links.push(decodeEntities(value));
      }
    }
  }
  return { links, ids };
}

/** Returns broken internal links in the generated site, including links in search.json. */
export function checkOutput(outDir, baseUrl) {
  const basePath = splitUrl(baseUrl).path;
  const parsed = new Map();
  const collected = (path) => {
    if (!parsed.has(path)) {
      parsed.set(path, collectLinks(readFileSync(path, "utf8")));
    }
    return parsed.get(path);
  };

  const problems = [];
  const check = (link, fromDir, source) => {
    const parts = splitUrl(link);
    if (parts.scheme || link.startsWith("//")) {
      return;
    }
    let target;
    if (parts.path.startsWith(basePath)) {
      target = join(outDir, parts.path.slice(basePath.length));
    } else if (parts.path.startsWith("/")) {
      problems.push(`${source}: ${link} -> absolute path outside ${basePath}`);
      return;
    } else {
      target = join(fromDir, parts.path);
    }
    if (isDirectory(target)) {
      target = join(target, "index.html");
    }
    if (!existsSync(target)) {
      problems.push(
        `${source}: ${link} -> ${relative(outDir, target)} does not exist`,
      );
    } else if (
      parts.fragment &&
      target.endsWith(".html") &&
      !collected(target).ids.has(parts.fragment)
    ) {
      problems.push(
        `${source}: ${link} -> no element with id ${JSON.stringify(parts.fragment)}`,
      );
    }
  };

  const pages = readdirSync(outDir, { recursive: true })
    .filter((path) => path.endsWith(".html"))
    .sort();
  for (const page of pages) {
    const file = join(outDir, page);
    for (const link of collected(file).links) {
      if (!link.startsWith("#")) {
        check(link, dirname(file), page);
      } else if (link.length > 1 && !collected(file).ids.has(link.slice(1))) {
        problems.push(
          `${page}: ${link} -> no element with id ${JSON.stringify(link.slice(1))}`,
        );
      }
    }
  }
  const index = JSON.parse(readFileSync(join(outDir, "search.json"), "utf8"));
  for (const entry of index.entries) {
    check(entry.url, outDir, "search.json");
  }
  return problems;
}

function escapeAnnotation(text) {
  return text.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}

/** Prints a README problem; on GitHub Actions, as an annotation on the README line. */
function report(level, error) {
  if (process.env.GITHUB_ACTIONS === "true") {
    const location = error.line
      ? `file=README.md,line=${error.line}`
      : "file=README.md";
    console.log(`::${level} ${location}::${escapeAnnotation(error.message)}`);
  } else {
    console.error(`${level}: ${error}`);
  }
}

function git(...args) {
  try {
    const output = execFileSync("git", args, {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return output || null;
  } catch {
    return null;
  }
}

/**
 * Returns the version shown in the footer: the commit being built
 * ($GITHUB_SHA or HEAD) and its commit date in UTC. $SOURCE_DATE_EPOCH, in
 * seconds, overrides the date; without either, the date is today.
 */
export function buildVersion() {
  const commit = process.env.GITHUB_SHA || git("rev-parse", "HEAD");
  const epoch =
    process.env.SOURCE_DATE_EPOCH || git("log", "-1", "--format=%ct");
  const date = /^\d+$/.test(epoch ?? "")
    ? new Date(Number(epoch) * 1000).toISOString().slice(0, 10)
    : today();
  return { commit: commit || null, date };
}

const USAGE = `Usage: node website/build.mjs [options]

Build the Awesome Steem website from README.md.

Options:
  --out DIR        output directory (default: _site)
  --base-url URL   public URL of the site, used for canonical links
                   (default: ${DEFAULT_BASE_URL})
  --repo OWNER/REPO
                   GitHub repository for README file links
                   (default: $GITHUB_REPOSITORY or ${DEFAULT_REPO})
  --check          validate README.md and exit without writing files
  --write-toc      regenerate the README table of contents
  -h, --help       show this help`;

/**
 * Runs the command line; returns the process exit code. `readme` is the file to
 * read (and, with --write-toc, rewrite); relative links in it are checked
 * against its directory.
 */
export function main(argv = process.argv.slice(2), { readme = README } = {}) {
  let args;
  try {
    ({ values: args } = parseArgs({
      args: argv,
      options: {
        out: { type: "string", default: DEFAULT_OUT },
        "base-url": { type: "string", default: DEFAULT_BASE_URL },
        repo: {
          type: "string",
          default: process.env.GITHUB_REPOSITORY || DEFAULT_REPO,
        },
        check: { type: "boolean", default: false },
        "write-toc": { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    }));
  } catch (error) {
    console.error(`error: ${error.message}\n\n${USAGE}`);
    return 2;
  }
  if (args.help) {
    console.log(USAGE);
    return 0;
  }
  if (args.check && args["write-toc"]) {
    console.error("error: --check and --write-toc cannot be used together");
    return 2;
  }

  const text = readFileSync(readme, "utf8");
  let site;
  try {
    site = buildSite(text, { repo: args.repo, repoRoot: dirname(readme) });
    if (args["write-toc"]) {
      writeFileSync(readme, writeToc(text, site));
      console.log(
        `Updated the table of contents in README.md (${site.pages.length} sections).`,
      );
      return 0;
    }
  } catch (error) {
    if (error instanceof BuildError) {
      report("error", error);
      return 1;
    }
    throw error;
  }

  const tocError = checkToc(text, site);
  if (args.check) {
    if (tocError) {
      report("error", tocError);
      return 1;
    }
    console.log(
      `README.md OK: ${site.pages.length} sections, ${site.entryCount} entries.`,
    );
    return 0;
  }
  if (tocError) {
    report("warning", tocError);
  }

  const out = resolve(args.out);
  let result;
  try {
    result = writeSite(site, out, args["base-url"], {
      repo: args.repo,
      ...buildVersion(),
    });
  } catch (error) {
    if (error instanceof UsageError || error instanceof TranslationError) {
      console.error(`error: ${error.message}`);
      return 1;
    }
    throw error;
  }
  const { baseUrl, pageCount } = result;
  const problems = checkOutput(out, baseUrl);
  for (const problem of problems) {
    console.error(`error: broken link in generated site: ${problem}`);
  }
  if (problems.length > 0) {
    return 1;
  }
  console.log(
    `Wrote ${pageCount} pages with ${site.entryCount} entries to ${out} for ${baseUrl}`,
  );
  return 0;
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = main();
}

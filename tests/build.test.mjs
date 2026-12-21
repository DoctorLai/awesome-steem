// Tests for the website/build.mjs library functions.
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, sep } from "node:path";
import { afterAll, beforeAll, describe, test, vi } from "vitest";

import {
  BuildError,
  DEFAULT_BASE_URL,
  LANG_DIR,
  LEGACY_ANCHORS,
  README,
  Slugger,
  UsageError,
  buildSite,
  buildVersion,
  checkOutput,
  checkToc,
  githubAnchor,
  legacyRedirects,
  loadConfig,
  sitemap,
  writeSite,
  writeToc,
} from "../website/build.mjs";
import { FIXTURE, STALE_TOC, makeRepo } from "./fixtures.mjs";

let repoRoot;

beforeAll(() => {
  repoRoot = makeRepo();
});

afterAll(() => {
  rmSync(repoRoot, { recursive: true, force: true });
});

function build(text = FIXTURE) {
  return buildSite(text, { repo: "owner/name", repoRoot });
}

describe("parsing", () => {
  test("sections with markers become pages", () => {
    const site = build();
    assert.equal(site.title, "Test List");
    assert.equal(site.description, "A list for tests.");
    assert.deepEqual(
      site.pages.map((p) => [p.slug, p.title, p.anchor]),
      [
        ["alpha", "Alpha Tools", "alpha-tools"],
        ["beta", "Beta", "beta"],
      ],
    );
    const alpha = site.pages[0];
    const body = String(alpha.bodyHtml);
    assert.equal(alpha.description, "Things for alpha.");
    assert.ok(!body.includes("Things for alpha"));
    assert.ok(body.includes('<h2 id="sub-part">Sub Part</h2>'));
    assert.ok(body.includes("## not a heading"));
    assert.deepEqual(
      alpha.subsections.map((h) => h.anchor),
      ["sub-part"],
    );
  });

  test("a missing marker names the line and a slug", () => {
    const text = FIXTURE.replace("<!-- page: beta -->\n", "");
    assert.throws(
      () => build(text),
      (error) =>
        error instanceof BuildError &&
        error.line === FIXTURE.split("\n").indexOf("## Beta") + 1 &&
        error.message.includes("<!-- page: beta -->"),
    );
  });

  test("a section without a description is rejected", () => {
    assert.throws(
      () => build(FIXTURE.replace("*Things for alpha.*", "Things for alpha.")),
      /italic description/,
    );
  });

  test("bad slugs are rejected", () => {
    const cases = {
      duplicate: FIXTURE.replace("page: beta", "page: alpha"),
      uppercase: FIXTURE.replace("page: beta", "page: Beta"),
      hyphen: FIXTURE.replace("page: beta", "page: be-ta"),
      reserved: FIXTURE.replace("page: beta", "page: assets"),
    };
    for (const [name, text] of Object.entries(cases)) {
      assert.throws(() => build(text), BuildError, name);
    }
  });

  test("a second title is rejected", () => {
    assert.throws(
      () => build(`${FIXTURE}\n# Another title\n`),
      /exactly one # heading/,
    );
  });
});

describe("links", () => {
  test("links are rewritten for pages", () => {
    const [alpha, beta] = build().pages;
    const body = String(alpha.bodyHtml);
    assert.ok(body.includes('href="../beta/"'));
    assert.ok(body.includes('href="../alpha/#sub-part"'));
    assert.ok(
      body.includes('href="https://github.com/owner/name/blob/main/GUIDE.md"'),
    );
    assert.ok(String(beta.descriptionHtml).includes('href="../alpha/"'));
  });

  test("an unknown anchor or a missing file is an error", () => {
    for (const broken of [
      "[x](#nowhere)",
      "[x](MISSING.md)",
      "[x](../outside.md)",
    ]) {
      assert.throws(
        () => build(FIXTURE.replace("- `!cmd`", `- ${broken} \`!cmd\``)),
        BuildError,
        broken,
      );
    }
  });

  test("raw HTML is shown as text", () => {
    const body = String(build().pages[1].bodyHtml);
    assert.ok(!body.includes("<script>"));
    assert.ok(body.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  });

  test("links to repository files point to GitHub", () => {
    mkdirSync(join(repoRoot, "docs"), { recursive: true });
    const text = `${FIXTURE}\n- ![logo](GUIDE.md) [docs](docs) [guide](GUIDE.md?plain=1#intro)\n`;
    const body = String(build(text).pages[1].bodyHtml);
    assert.ok(
      body.includes(
        'src="https://raw.githubusercontent.com/owner/name/main/GUIDE.md"',
      ),
    );
    assert.ok(
      body.includes('href="https://github.com/owner/name/tree/main/docs"'),
    );
    assert.ok(
      body.includes(
        'href="https://github.com/owner/name/blob/main/GUIDE.md?plain=1#intro"',
      ),
    );
  });

  test("anchors follow GitHub", () => {
    assert.equal(githubAnchor("Tools / Utilities"), "tools--utilities");
    assert.equal(githubAnchor("RPC and Seed Nodes"), "rpc-and-seed-nodes");
    assert.equal(githubAnchor("dApps"), "dapps");
    const slugger = new Slugger();
    assert.deepEqual(
      [slugger.slug("HTX"), slugger.slug("HTX"), slugger.slug("HTX")],
      ["htx", "htx-1", "htx-2"],
    );
  });
});

describe("search entries", () => {
  test("leaf list items become search entries", () => {
    const alpha = build().pages[0];
    assert.deepEqual(
      alpha.entries.map((e) => [e.name, e.description, e.url]),
      [
        ["One", "First tool.", "https://one.example"],
        ["Two", "Nested tool.", "https://two.example"],
        ["!cmd", "Runs a command.", "alpha/#sub-part"],
        ["See Beta, the sub part, and the guide.", "", "alpha/#sub-part"],
      ],
    );
  });
});

describe("table of contents", () => {
  test("a stale table of contents is reported and rewritten", () => {
    const site = build();
    assert.equal(checkToc(FIXTURE, site), null);
    const error = checkToc(STALE_TOC, site);
    assert.ok(error instanceof BuildError);
    assert.ok(error.message.includes("- [Beta](#beta)"));
    assert.equal(writeToc(STALE_TOC, site), FIXTURE);
  });
});

describe("output", () => {
  test("refuses to delete an unrelated directory", () => {
    const out = join(repoRoot, "out");
    mkdirSync(out);
    writeFileSync(join(out, "keep.txt"), "keep");
    assert.throws(() => writeSite(build(), out, DEFAULT_BASE_URL), UsageError);
    assert.ok(existsSync(join(out, "keep.txt")));
  });

  test("the link check finds broken internal links", () => {
    const out = join(repoRoot, "checked");
    writeSite(build(), out, DEFAULT_BASE_URL);
    assert.deepEqual(checkOutput(out, DEFAULT_BASE_URL), []);

    const page = join(out, "beta", "index.html");
    const broken = [
      '<a href="../nope/">x</a>',
      '<a href="../alpha/#no-such-id">x</a>',
      '<a href="#missing">x</a>',
      '<a href="/elsewhere/">x</a>',
      '<img src="../assets/gone.png" alt="">',
      '<option data-src="../lang/xx.json?v=1">x</option>',
    ].join("");
    writeFileSync(
      page,
      readFileSync(page, "utf8").replace("</main>", `${broken}</main>`),
    );
    const index = join(out, "search.json");
    writeFileSync(
      index,
      readFileSync(index, "utf8").replace(
        '"url":"alpha/#sub-part"',
        '"url":"gone/"',
      ),
    );
    assert.deepEqual(checkOutput(out, DEFAULT_BASE_URL), [
      `beta${sep}index.html: ../nope/ -> nope does not exist`,
      `beta${sep}index.html: ../alpha/#no-such-id -> no element with id "no-such-id"`,
      `beta${sep}index.html: #missing -> no element with id "missing"`,
      `beta${sep}index.html: /elsewhere/ -> absolute path outside /awesome-steem/`,
      `beta${sep}index.html: ../assets/gone.png -> assets${sep}gone.png does not exist`,
      `beta${sep}index.html: ../lang/xx.json?v=1 -> lang${sep}xx.json does not exist`,
      "search.json: gone/ -> gone does not exist",
    ]);
  });

  test("the footer shows the version: commit date and short hash", () => {
    const sha = "0123456789abcdef0123456789abcdef01234567";
    const out = join(repoRoot, "versioned");
    writeSite(build(), out, DEFAULT_BASE_URL, {
      commit: sha,
      date: "2026-12-18",
    });
    const page = readFileSync(join(out, "alpha", "index.html"), "utf8");
    assert.ok(
      page.includes(
        `Version: <span data-slot="version">2026-12-18 (<a href="https://github.com/doctorlai/awesome-steem/commit/${sha}"><code>0123456</code></a>)</span>`,
      ),
    );
    writeSite(build(), out, DEFAULT_BASE_URL, { date: "2026-12-18" });
    const home = readFileSync(join(out, "index.html"), "utf8");
    assert.ok(
      home.includes('Version: <span data-slot="version">2026-12-18</span>'),
    );
  });

  test("the sitemap lists the home page and every page", () => {
    const xml = sitemap(build(), "https://example.com/list/", "2026-12-18");
    assert.deepEqual(
      [...xml.matchAll(/<loc>([^<]*)<\/loc><lastmod>2026-12-18</g)].map(
        (m) => m[1],
      ),
      [
        "https://example.com/list/",
        "https://example.com/list/alpha/",
        "https://example.com/list/beta/",
      ],
    );
  });

  test("localized source includes the interface, metadata and reciprocal language links", () => {
    const out = join(repoRoot, "localized");
    writeSite(build(), out, "https://example.com/list");
    const read = (...path) => readFileSync(join(out, ...path), "utf8");
    const en = read("alpha", "index.html");
    const zh = read("zh-CN", "alpha", "index.html");
    const english = "https://example.com/list/alpha/";
    const chinese = "https://example.com/list/zh-CN/alpha/";
    assert.ok(
      en.includes('<meta name="description" content="Things for alpha.">'),
    );
    assert.ok(zh.includes('lang="zh-CN" dir="ltr"'));
    assert.ok(zh.includes(">跳到正文</a>"));
    assert.match(
      zh,
      /name="keywords" content="[^"]*区块链资源, Alpha Tools, Sub Part"/,
    );
    assert.match(
      zh,
      /name="description" content="[^"]*Alpha Tools[^"]*4 个条目/,
    );
    assert.match(
      read("zh-CN", "index.html"),
      /name="description" content="查找 Steem/,
    );
    for (const [html, url] of [
      [en, english],
      [zh, chinese],
    ]) {
      assert.ok(html.includes(`<link rel="canonical" href="${url}">`));
      assert.ok(html.includes(`<meta property="og:url" content="${url}">`));
      assert.ok(html.includes(`hreflang="en" href="${english}"`));
      assert.ok(html.includes(`hreflang="x-default" href="${english}"`));
      assert.ok(html.includes(`hreflang="zh-CN" href="${chinese}"`));
      assert.ok(read("sitemap.xml").includes(`<loc>${url}</loc>`));
    }
    const missing = read("404.html");
    assert.ok(missing.includes('name="robots" content="noindex"'));
    assert.doesNotMatch(missing, /rel="canonical"|hreflang=/);
  });

  test("a section cannot overwrite a language's home page", () => {
    const site = build(FIXTURE.replace("page: beta", "page: de"));
    assert.throws(
      () => writeSite(site, join(repoRoot, "collision"), DEFAULT_BASE_URL),
      /page slug "de" conflicts with a language URL/,
    );
  });
});

describe("third-party scripts", () => {
  // Test values, so that turning a script off in website/config.json does not
  // fail the tests.
  const config = {
    analyticsScript: "https://example.com/ga.js",
    adsenseClient: "ca-pub-1234567890123456",
  };
  const analytics = '<script async src="https://example.com/ga.js"></script>';
  const adsense =
    '<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-1234567890123456" crossorigin="anonymous"></script>';

  test("website/config.json is valid", () => {
    assert.doesNotThrow(() => loadConfig());
  });

  test("pages load them, except AdSense on the 404 page", () => {
    const out = join(repoRoot, "third-party");
    writeSite(build(), out, DEFAULT_BASE_URL, { config });
    const page = readFileSync(join(out, "alpha", "index.html"), "utf8");
    const notFound = readFileSync(join(out, "404.html"), "utf8");
    assert.ok(page.includes(analytics) && page.includes(adsense));
    assert.ok(notFound.includes(analytics));
    assert.ok(!notFound.includes("adsbygoogle"));

    const off = { analyticsScript: null, adsenseClient: null };
    writeSite(build(), out, DEFAULT_BASE_URL, { config: off });
    const home = readFileSync(join(out, "index.html"), "utf8");
    assert.ok(!home.includes("ga.js") && !home.includes("adsbygoogle"));
  });

  test("a bad config file is rejected with the reason", () => {
    const path = join(repoRoot, "config.json");
    const off = { enabled: false };
    const cases = [
      ["{", /cannot read/],
      [{ adsense: off }, /must be true or false/],
      [
        {
          googleAnalytics: { enabled: true, script: "http://x/ga.js" },
          adsense: off,
        },
        /"googleAnalytics.script" must be an https URL/,
      ],
      [
        { googleAnalytics: off, adsense: { enabled: true, client: "pub-123" } },
        /"adsense.client" must be a publisher ID/,
      ],
    ];
    for (const [content, reason] of cases) {
      writeFileSync(
        path,
        typeof content === "string" ? content : JSON.stringify(content),
      );
      assert.throws(
        () => loadConfig(path),
        (error) => error instanceof UsageError && reason.test(error.message),
        String(reason),
      );
    }
    writeFileSync(path, JSON.stringify({ googleAnalytics: off, adsense: off }));
    assert.deepEqual(loadConfig(path), {
      analyticsScript: null,
      adsenseClient: null,
    });
  });
});

describe("version", () => {
  test("comes from $GITHUB_SHA and $SOURCE_DATE_EPOCH", () => {
    vi.stubEnv("GITHUB_SHA", "abc");
    vi.stubEnv("SOURCE_DATE_EPOCH", "1797552000");
    try {
      assert.deepEqual(buildVersion(), { commit: "abc", date: "2026-12-18" });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  test("falls back to git, then to today", () => {
    vi.stubEnv("GITHUB_SHA", "");
    vi.stubEnv("SOURCE_DATE_EPOCH", "");
    try {
      const { commit, date } = buildVersion();
      assert.match(commit, /^[0-9a-f]{40}$/);
      assert.match(date, /^\d{4}-\d{2}-\d{2}$/);
      vi.stubEnv("SOURCE_DATE_EPOCH", "not a number");
      assert.equal(buildVersion().date, new Date().toISOString().slice(0, 10));
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("README.md", () => {
  const text = readFileSync(README, "utf8");
  const site = buildSite(text);

  test("the table of contents is current", () => {
    assert.equal(checkToc(text, site), null);
  });

  test("the site has no broken internal links", () => {
    const out = join(repoRoot, "_site");
    writeSite(site, out, DEFAULT_BASE_URL, { commit: "0".repeat(40) });
    assert.deepEqual(checkOutput(out, DEFAULT_BASE_URL), []);
    assert.match(site.description, /Steem blockchain/);
    assert.ok(existsSync(join(out, "rpc_nodes", "index.html")));
    const index = JSON.parse(readFileSync(join(out, "search.json"), "utf8"));
    assert.equal(index.entries.length, site.entryCount);
  });

  test("old single-page anchors redirect", () => {
    const redirects = legacyRedirects(site);
    for (const old of Object.keys(LEGACY_ANCHORS)) {
      assert.ok(Object.hasOwn(redirects, old), old);
    }
    assert.equal(redirects["tools--utilities"], "tools/");
    assert.equal(redirects["swap-tools"], "defi/#swap-tools");
  });

  test("every interface message is in en.json and used", () => {
    const out = join(repoRoot, "_site");
    writeSite(site, out, DEFAULT_BASE_URL);
    const { messages } = JSON.parse(
      readFileSync(join(LANG_DIR, "en.json"), "utf8"),
    );
    const used = new Set();
    const pages = readdirSync(out, { recursive: true }).filter((path) =>
      path.endsWith(".html"),
    );
    for (const page of pages) {
      const html = readFileSync(join(out, page), "utf8");
      for (const [, key] of html.matchAll(
        /data-i18n(?:-[a-z-]+)?="([^"]+)"/g,
      )) {
        assert.ok(Object.hasOwn(messages, key), `${page}: ${key}`);
        used.add(key);
      }
    }
    // Metadata, search status and copy buttons don't have data-i18n attributes.
    for (const file of ["templates.mjs", "assets/site.js"]) {
      const script = readFileSync(join(LANG_DIR, "..", file), "utf8");
      for (const [, key] of script.matchAll(/\bt\("(\w+)"/g)) {
        assert.ok(Object.hasOwn(messages, key), `${file}: ${key}`);
        used.add(key);
      }
    }
    assert.deepEqual(
      Object.keys(messages).filter((key) => !used.has(key)),
      [],
    );
  });
});

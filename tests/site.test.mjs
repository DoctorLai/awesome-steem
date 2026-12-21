// @vitest-environment jsdom
// Tests for website/assets/site.js, the script of the generated pages, in a
// simulated browser. Each test loads a page of the fixture site into the
// document and runs the script on it.
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  test,
  vi,
} from "vitest";

import { buildSite, writeSite } from "../website/build.mjs";
import { FIXTURE, makeRepo } from "./fixtures.mjs";

const PREFIX = "awesome-steem:";
const BASE = new URL("/", window.location.href).href;
let repoRoot;
let site;
let fetches;

beforeAll(() => {
  repoRoot = makeRepo();
  site = join(repoRoot, "_site");
  const pages = buildSite(FIXTURE, { repo: "owner/name", repoRoot });
  writeSite(pages, site, BASE, {
    repo: "owner/name",
    commit: "0123456789abcdef0123456789abcdef01234567",
    date: "2026-12-18",
  });
});

afterAll(() => {
  rmSync(repoRoot, { recursive: true, force: true });
});

/** Serves the fixture site; `overrides` maps a path such as /lang/de.json to a response. */
function serve(overrides = {}) {
  fetches = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      const { pathname } = new URL(url, window.location.href);
      fetches.push(pathname);
      if (Object.hasOwn(overrides, pathname)) {
        const { status = 200, body } = overrides[pathname];
        return { ok: status === 200, status, json: async () => body };
      }
      const file = join(site, pathname);
      if (!existsSync(file)) {
        return { ok: false, status: 404, json: async () => ({}) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => JSON.parse(readFileSync(file, "utf8")),
      };
    }),
  );
}

/**
 * Loads a page of the fixture site, such as "alpha/", and runs site.js on it.
 * `edit` can change the page's HTML first.
 */
async function open(
  page,
  {
    query = "",
    hash = "",
    languages = ["en-US", "en"],
    edit = (html) => html,
  } = {},
) {
  fetches.length = 0;
  window.history.replaceState(null, "", `/${page}${query}${hash}`);
  // jsdom can't navigate to a different document. Capture the destination.
  vi.stubGlobal(
    "location",
    Object.assign(new URL(document.URL), { replace: vi.fn() }),
  );
  const file = page === "404.html" ? page : join(page, "index.html");
  const html = edit(readFileSync(join(site, file), "utf8"));
  const parsed = new DOMParser().parseFromString(html, "text/html");
  document.replaceChild(
    document.importNode(parsed.documentElement, true),
    document.documentElement,
  );
  vi.spyOn(navigator, "languages", "get").mockReturnValue(languages);
  vi.resetModules();
  await import("../website/assets/site.js");
}

const $ = (selector) => document.querySelector(selector);
const text = (selector) => $(selector).textContent.replace(/\s+/g, " ").trim();

function choose(code) {
  const select = $("#language-select");
  select.value = code;
  select.dispatchEvent(new Event("change"));
}

function storedKeys() {
  return Array.from({ length: localStorage.length }, (_, i) =>
    localStorage.key(i),
  );
}

beforeEach(() => {
  localStorage.clear();
  serve();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete navigator.clipboard;
});

describe("search", () => {
  test("finds entries, and a ?q= link runs a search", async () => {
    await open("alpha/", { query: "?q=Three" });
    await vi.waitFor(() => assert.equal(text(".search-status"), "1 match."));
    assert.equal(
      $(".result-link").getAttribute("href"),
      "https://three.example",
    );
    assert.equal($(".result-page").getAttribute("href"), "../beta/");

    const input = $("#search-input");
    input.value = "nothing here";
    input.dispatchEvent(new Event("input"));
    await vi.waitFor(() =>
      assert.equal(text(".search-status"), "No entries match “nothing here”."),
    );

    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    assert.equal(input.value, "");
    assert.equal($("#search-results").hidden, true);
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key: "/", bubbles: true }),
    );
    assert.equal(document.activeElement, input);
  });

  test("ranks exact names, then name prefixes, then other matches", async () => {
    await open("alpha/", { query: "?q=t" });
    await vi.waitFor(() => assert.equal(text(".search-status"), "5 matches."));
    assert.deepEqual(
      [...document.querySelectorAll(".result-name")].map((n) => n.textContent),
      ["Two", "Three", "See Beta, the sub part, and the guide.", "One", "!cmd"],
    );
  });

  test("shows the first 30 of more matches", async () => {
    const pages = [{ slug: "alpha", title: "Alpha Tools" }];
    const entries = Array.from({ length: 31 }, (_, i) => ({
      name: `Item ${i}`,
      description: "",
      url: "alpha/",
      page: 0,
      group: "",
      anchor: "",
    }));
    serve({ "/search.json": { body: { pages, entries } } });
    await open("", { query: "?q=item" });
    await vi.waitFor(() =>
      assert.equal(text(".search-status"), "31 matches. Showing the first 30."),
    );
    assert.equal(document.querySelectorAll("#search-results li").length, 30);
  });

  test("says so when the index cannot load", async () => {
    serve({ "/search.json": { status: 500 } });
    await open("alpha/", { query: "?q=one" });
    await vi.waitFor(() =>
      assert.equal(
        text(".search-status"),
        "Search is unavailable. Browse the sections instead.",
      ),
    );
  });
});

describe("interface language", () => {
  test("follows the browser language without saving it", async () => {
    await open("alpha/", { languages: ["zh-TW", "en"] });
    assert.deepEqual(location.replace.mock.calls, [[`${BASE}zh-TW/alpha/`]]);
    await open("zh-TW/alpha/");
    assert.equal(document.documentElement.lang, "zh-TW");
    assert.equal(text(".meta span"), "4 個項目");
    assert.equal(text(".skip-link"), "跳至主要內容");
    assert.equal(text(".pager-next span"), "下一頁");
    assert.equal($("#search-input").placeholder, "搜尋 5 個項目");
    assert.equal(
      $("[data-theme-toggle]").getAttribute("aria-label"),
      "深色主題",
    );
    // The version keeps its commit link inside the translated sentence.
    assert.equal(text(".version"), "版本：2026-12-18 (0123456)");
    assert.equal(
      $(".version a").getAttribute("href"),
      "https://github.com/owner/name/commit/0123456789abcdef0123456789abcdef01234567",
    );
    assert.equal($("#language-select").value, "zh-TW");
    assert.deepEqual(fetches, []);
    assert.deepEqual(storedKeys(), []);
  });

  test("matches regional and script tags to the closest language", async () => {
    const cases = {
      "zh-HK": "zh-TW",
      "zh-Hant": "zh-TW",
      zh: "zh-CN",
      "zh-Hans-HK": "zh-CN",
      "pt-PT": "pt",
      tl: "fil",
      "es-419": "es",
    };
    for (const [tag, code] of Object.entries(cases)) {
      await open("alpha/", { languages: ["xx", tag] });
      assert.deepEqual(
        location.replace.mock.calls,
        [[`${BASE}${code}/alpha/`]],
        tag,
      );
    }
    await open("alpha/", { languages: ["xx-YY"] });
    assert.equal($("#language-select").value, "en");
    assert.ok(!fetches.some((path) => path.startsWith("/lang/")));
  });

  test("the picker preserves the search and anchor; explicit URLs win over preferences", async () => {
    await open("de/alpha/", { query: "?q=three", hash: "#sub-part" });
    choose("fr");
    assert.deepEqual(location.replace.mock.calls, [
      [`${BASE}fr/alpha/?q=three#sub-part`],
    ]);
    assert.equal(localStorage.getItem(`${PREFIX}lang`), "fr");

    await open("alpha/", { languages: ["de"] });
    assert.deepEqual(location.replace.mock.calls, [[`${BASE}fr/alpha/`]]);
    await open("de/alpha/");
    assert.equal(text(".pager-next span"), "Weiter");
    assert.equal(location.replace.mock.calls.length, 0);
    choose("en");
    assert.deepEqual(location.replace.mock.calls, [[`${BASE}alpha/`]]);
    assert.equal(localStorage.getItem(`${PREFIX}lang`), "en");
    assert.deepEqual(storedKeys(), [`${PREFIX}lang`]);
  });

  test("right-to-left languages get dir and their plural forms", async () => {
    await open("ar/");
    assert.equal(document.documentElement.dir, "rtl");
    assert.equal($(".lead").dir, "ltr");
    assert.equal(text(".stats"), "5 عناصر في قسمين. اضغط / للبحث فيها كلها.");
    assert.ok($(".stats kbd"), "the key stays in its <kbd>");
  });

  test("choosing English with storage blocked does not redirect back", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Storage blocked", "SecurityError");
    });
    await open("zh-TW/alpha/", { query: "?q=one" });
    choose("en");
    assert.deepEqual(location.replace.mock.calls, [
      [`${BASE}alpha/?q=one&lang=en`],
    ]);
    await open("alpha/", { languages: ["zh-HK"], query: "?q=one&lang=en" });
    assert.equal(location.replace.mock.calls.length, 0);
    choose("de");
    assert.deepEqual(location.replace.mock.calls, [[`${BASE}de/alpha/?q=one`]]);
  });

  test("localized search uses the shared index and links within the language", async () => {
    await open("de/alpha/", { query: "?q=three" });
    await vi.waitFor(() => assert.equal(text(".search-status"), "1 Treffer."));
    assert.deepEqual(fetches, ["/search.json"]);
    assert.equal($(".result-page").href, `${BASE}de/beta/`);
  });

  test("the shared 404 translates in place, falling back to English for missing messages", async () => {
    const german = JSON.parse(
      readFileSync(join(site, "lang", "de.json"), "utf8"),
    );
    delete german.messages.notFound;
    serve({ "/lang/de.json": { body: german } });
    await open("404.html", { languages: ["de"] });
    await vi.waitFor(() =>
      assert.equal(text(".skip-link"), "Zum Inhalt springen"),
    );
    assert.equal(text("h1"), "Page not found");
    assert.equal(location.replace.mock.calls.length, 0);
  });

  test("a language that fails to load leaves the 404 in English", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    serve({ "/lang/de.json": { status: 404 } });
    await open("404.html");
    choose("de");
    await vi.waitFor(() => assert.equal($("#language-select").value, "en"));
    assert.equal(text("h1"), "Page not found");
    assert.match(warn.mock.calls[0][1].message, /HTTP 404/);
  });
});

describe("theme", () => {
  test("the switch toggles and saves the theme", async () => {
    await open("alpha/");
    const toggle = $("[data-theme-toggle]");
    assert.equal(toggle.hidden, false);
    assert.equal(toggle.getAttribute("aria-pressed"), "false");
    toggle.click();
    assert.equal(document.documentElement.getAttribute("data-theme"), "dark");
    assert.equal(toggle.getAttribute("aria-pressed"), "true");
    assert.equal(localStorage.getItem(`${PREFIX}theme`), "dark");
    toggle.click();
    assert.equal(document.documentElement.getAttribute("data-theme"), "light");
    assert.deepEqual(storedKeys(), [`${PREFIX}theme`]);
  });

  test("starts from the system preference", async () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: true,
      addEventListener() {},
    }));
    await open("alpha/");
    assert.equal($("[data-theme-toggle]").getAttribute("aria-pressed"), "true");
    $("[data-theme-toggle]").click();
    assert.equal(document.documentElement.getAttribute("data-theme"), "light");
  });

  test("the <head> script applies a saved theme before the page renders", async () => {
    await open("alpha/");
    const script = $("head script:not([src])").textContent;
    localStorage.setItem(`${PREFIX}theme`, "dark");
    new Function(script)();
    assert.equal(document.documentElement.getAttribute("data-theme"), "dark");
    document.documentElement.removeAttribute("data-theme");
    localStorage.setItem(`${PREFIX}theme`, "neon");
    new Function(script)();
    assert.equal(document.documentElement.hasAttribute("data-theme"), false);
  });
});

describe("copy buttons", () => {
  test("copy a code value or a code block", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    vi.stubGlobal("isSecureContext", true);
    await open("alpha/");
    const [value, block] = document.querySelectorAll(".copy-button");
    assert.equal(document.querySelectorAll(".copy-button").length, 2);
    assert.equal(value.previousElementSibling.textContent, "!cmd");

    vi.useFakeTimers();
    try {
      value.click();
      await writeText.mock.results[0].value;
      await Promise.resolve();
      assert.equal(value.textContent, "Copied");
      vi.advanceTimersByTime(2000);
      assert.equal(value.textContent, "Copy");
    } finally {
      vi.useRealTimers();
    }
    block.click();
    assert.deepEqual(writeText.mock.calls, [["!cmd"], ["## not a heading"]]);
  });

  test("also follow code values in a list with blank lines between items", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn(async () => {}) },
      configurable: true,
    });
    vi.stubGlobal("isSecureContext", true);
    // markdown-it's output for "- `a` - One.\n\n- `b` - Two.\n".
    const loose =
      "<ul>\n<li>\n<p><code>a</code> - One.</p>\n</li>\n<li>\n<p><code>b</code> - Two.</p>\n</li>\n</ul>\n";
    await open("beta/", {
      edit: (html) =>
        html.replace(/<div class="markdown"[^>]*>\n/, `$&${loose}`),
    });
    assert.deepEqual(
      [...document.querySelectorAll(".copy-button")].map(
        (button) => button.previousElementSibling.textContent,
      ),
      ["a", "b"],
    );
  });

  test("are left out without a clipboard", async () => {
    vi.stubGlobal("isSecureContext", true);
    await open("alpha/");
    assert.equal(document.querySelectorAll(".copy-button").length, 0);
  });
});

describe("old anchors", () => {
  test("redirect to their page; unknown and malformed anchors are ignored", async () => {
    await open("zh-CN/", { query: "?q=one", hash: "#sub-part" });
    assert.deepEqual(location.replace.mock.calls, [
      [`${BASE}zh-CN/alpha/?q=one#sub-part`],
    ]);
    assert.equal($("[data-search]").hidden, true);
    for (const hash of ["#constructor", "#%E0%A4%A", "#nowhere"]) {
      await open("", { hash });
      assert.equal($("[data-search]").hidden, false, hash);
      assert.equal(location.replace.mock.calls.length, 0);
    }
  });
});

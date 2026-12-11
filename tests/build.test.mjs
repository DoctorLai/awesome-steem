// Tests for website/build.mjs. Run with: npm test
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import {
  BuildError,
  DEFAULT_BASE_URL,
  LEGACY_ANCHORS,
  README,
  Slugger,
  UsageError,
  buildSite,
  checkOutput,
  checkToc,
  githubAnchor,
  legacyRedirects,
  writeSite,
  writeToc,
} from "../website/build.mjs";

const FIXTURE = `# Test List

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

- \`!cmd\` - Runs a command.
- See [Beta](#beta), [the sub part](#sub-part), and the [guide](GUIDE.md).

\`\`\`bash
## not a heading
\`\`\`

## Beta
<!-- page: beta -->

*Things for beta, next to [Alpha](#alpha-tools).*

- [Three](https://three.example) - Third tool. <script>alert(1)</script>
`;

let repoRoot;

before(() => {
  repoRoot = mkdtempSync(join(tmpdir(), "awesome-steem-test-"));
  writeFileSync(join(repoRoot, "GUIDE.md"), "guide\n");
});

after(() => {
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
    const stale = FIXTURE.replace("- [Beta](#beta)\n", "");
    const error = checkToc(stale, site);
    assert.ok(error instanceof BuildError);
    assert.ok(error.message.includes("- [Beta](#beta)"));
    assert.equal(writeToc(stale, site), FIXTURE);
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
});

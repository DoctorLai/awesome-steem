// Tests for the command line in website/build.mjs (npm run build, check:readme, toc).
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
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

import { main } from "../website/build.mjs";
import { FIXTURE, STALE_TOC, makeRepo } from "./fixtures.mjs";

const SHA = "0123456789abcdef0123456789abcdef01234567";
let dir;
let output;

beforeAll(() => {
  dir = makeRepo();
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  // On GitHub Actions, error output becomes an annotation; keep it captured.
  vi.stubEnv("GITHUB_ACTIONS", "false");
  vi.stubEnv("GITHUB_SHA", SHA);
  output = { log: [], error: [] };
  vi.spyOn(console, "log").mockImplementation((...args) => {
    output.log.push(args.join(" "));
  });
  vi.spyOn(console, "error").mockImplementation((...args) => {
    output.error.push(args.join(" "));
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function readme(text) {
  const path = join(dir, "README.md");
  writeFileSync(path, text);
  return path;
}

describe("command line", () => {
  test("--help prints the usage", () => {
    assert.equal(main(["--help"]), 0);
    assert.match(output.log.join("\n"), /^Usage: node website\/build\.mjs/);
  });

  test("bad arguments exit with 2", () => {
    assert.equal(main(["--bogus"]), 2);
    assert.match(output.error[0], /^error: Unknown option '--bogus'/);
    assert.equal(main(["--check", "--write-toc"]), 2);
  });

  test("--check accepts a valid README", () => {
    assert.equal(main(["--check"], { readme: readme(FIXTURE) }), 0);
    assert.deepEqual(output.log, ["README.md OK: 2 sections, 5 entries."]);
  });

  test("--check reports a stale table of contents with its line", () => {
    assert.equal(main(["--check"], { readme: readme(STALE_TOC) }), 1);
    assert.match(
      output.error[0],
      /^error: README\.md:9: the table of contents is out of date/,
    );
  });

  test("errors become annotations on GitHub Actions", () => {
    vi.stubEnv("GITHUB_ACTIONS", "true");
    assert.equal(main(["--check"], { readme: readme(STALE_TOC) }), 1);
    assert.match(
      output.log[0],
      /^::error file=README\.md,line=9::the table of contents is out of date/,
    );
    assert.ok(output.log[0].includes("%0A- [Beta](#beta)"), "escaped newline");
  });

  test("a README error fails with the reason", () => {
    const broken = FIXTURE.replace("<!-- page: beta -->\n", "");
    assert.equal(main(["--check"], { readme: readme(broken) }), 1);
    assert.match(output.error[0], /section "Beta" has no page marker/);
  });

  test("a README without table of contents markers fails --check", () => {
    vi.stubEnv("GITHUB_ACTIONS", "true");
    const start = FIXTURE.indexOf("## Contents");
    const end = FIXTURE.indexOf("## Alpha Tools");
    const text = FIXTURE.slice(0, start) + FIXTURE.slice(end);
    assert.equal(main(["--check"], { readme: readme(text) }), 1);
    assert.equal(
      output.log[0],
      "::error file=README.md::README.md needs exactly one <!-- toc --> line followed by one <!-- tocstop --> line",
    );
  });

  test("--write-toc rewrites the table of contents", () => {
    const path = readme(STALE_TOC);
    assert.equal(main(["--write-toc"], { readme: path }), 0);
    assert.equal(readFileSync(path, "utf8"), FIXTURE);
    assert.deepEqual(output.log, [
      "Updated the table of contents in README.md (2 sections).",
    ]);
  });

  test("a build writes the site and warns about a stale table of contents", () => {
    vi.stubEnv("SOURCE_DATE_EPOCH", "1797552000");
    const out = join(dir, "site");
    const code = main(["--out", out, "--base-url", "http://localhost:9000"], {
      readme: readme(STALE_TOC),
    });
    assert.equal(code, 0);
    assert.match(output.error[0], /^warning: README\.md:9:/);
    const page = readFileSync(join(out, "beta", "index.html"), "utf8");
    assert.ok(
      page.includes(
        '<link rel="canonical" href="http://localhost:9000/beta/">',
      ),
    );
    assert.ok(page.includes(`/commit/${SHA}"><code>0123456</code></a>)`));
    assert.ok(page.includes('Version: <span data-slot="version">2026-12-18 ('));
    assert.ok(existsSync(join(out, "alpha", "index.html")));
    assert.ok(existsSync(join(out, "lang", "zh-TW.json")));
    assert.ok(
      readFileSync(join(out, "sitemap.xml"), "utf8").includes(
        "<loc>http://localhost:9000/alpha/</loc><lastmod>2026-12-18</lastmod>",
      ),
    );
    assert.match(output.log.at(-1), /^Wrote 75 pages with 5 entries to /);
  });

  test.each([
    "ftp://example.com/",
    "https://",
    "https://example.com/?q=x",
    "https://example.com/#x",
  ])("rejects an invalid canonical base URL: %s", (url) => {
    const code = main(["--out", join(dir, "bad-url"), "--base-url", url], {
      readme: readme(FIXTURE),
    });
    assert.equal(code, 1);
    assert.match(output.error[0], /--base-url must be an http\(s\) URL/);
  });

  test("an unrelated output directory is left alone", () => {
    const out = join(dir, "keep");
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "keep.txt"), "keep");
    assert.equal(main(["--out", out], { readme: readme(FIXTURE) }), 1);
    assert.match(output.error[0], /^error: refusing to delete /);
    assert.ok(existsSync(join(out, "keep.txt")));
  });
});

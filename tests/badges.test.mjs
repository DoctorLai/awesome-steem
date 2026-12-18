// Tests for scripts/badges.mjs, which writes the README badges that
// .github/workflows/badges.yml publishes on the badges branch.
import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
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

import { badges, languageShare, main } from "../scripts/badges.mjs";
import { FIXTURE, makeRepo } from "./fixtures.mjs";

let dir;
let output;

beforeAll(() => {
  dir = makeRepo();
  writeFileSync(join(dir, "README.md"), FIXTURE);
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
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
});

let files = 0;

function languagesFile(content) {
  const path = join(dir, `languages-${(files += 1)}.json`);
  writeFileSync(path, JSON.stringify(content));
  return path;
}

describe("badges", () => {
  test("the JavaScript share matches GitHub's language bar", () => {
    assert.equal(
      languageShare({ JavaScript: 66849, CSS: 9757 }, "JavaScript"),
      87.3,
    );
    assert.equal(languageShare({ CSS: 10 }, "JavaScript"), 0);
    assert.equal(languageShare({}, "JavaScript"), 0);
    const files = badges({ JavaScript: 1, CSS: 1 }, 7);
    assert.equal(files["javascript.json"].message, "50.0%");
    assert.deepEqual(files["entries.json"], {
      schemaVersion: 1,
      label: "entries",
      message: "7",
      color: "1a5099",
    });
  });

  test("the command line writes the endpoint files", () => {
    const out = join(dir, "out");
    const code = main(
      ["--languages", languagesFile({ JavaScript: 3, CSS: 1 }), "--out", out],
      { readme: join(dir, "README.md") },
    );
    assert.equal(code, 0);
    const javascript = JSON.parse(
      readFileSync(join(out, "javascript.json"), "utf8"),
    );
    assert.equal(javascript.message, "75.0%");
    const entries = JSON.parse(readFileSync(join(out, "entries.json"), "utf8"));
    assert.equal(entries.message, "5");
    assert.deepEqual(output.log, [
      "javascript.json: JavaScript 75.0%",
      "entries.json: entries 5",
    ]);
  });

  test("bad input fails with the reason", () => {
    const readme = { readme: join(dir, "README.md") };
    assert.equal(main(["--out", dir], readme), 2);
    assert.match(output.error.at(-1), /--languages and --out are required/);
    assert.equal(main(["--bogus"], readme), 2);
    const apiError = languagesFile({ message: "Bad credentials" });
    assert.equal(main(["--languages", apiError, "--out", dir], readme), 1);
    assert.match(
      output.error.at(-1),
      /is not a map of language names to byte counts/,
    );
    const broken = join(dir, "BROKEN.md");
    writeFileSync(broken, FIXTURE.replace("<!-- page: beta -->\n", ""));
    const languages = languagesFile({ JavaScript: 1 });
    assert.equal(
      main(["--languages", languages, "--out", dir], { readme: broken }),
      1,
    );
    assert.match(
      output.error.at(-1),
      /^error: README\.md:\d+: section "Beta" has no page marker/,
    );
    assert.equal(main(["--help"], readme), 0);
    assert.match(output.log.at(-1), /^Usage: node scripts\/badges\.mjs/);
  });
});

// Tests for website/i18n.mjs and the translations in website/lang/.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, test } from "vitest";

import { LANG_DIR } from "../website/build.mjs";
import {
  TranslationError,
  loadLanguages,
  placeholders,
  translator,
} from "../website/i18n.mjs";

const english = JSON.parse(readFileSync(join(LANG_DIR, "en.json"), "utf8"));
const german = JSON.parse(readFileSync(join(LANG_DIR, "de.json"), "utf8"));
const dirs = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** Writes en.json and the given files to a temporary directory and loads it. */
function load(files) {
  const dir = mkdtempSync(join(tmpdir(), "awesome-steem-lang-"));
  dirs.push(dir);
  writeFileSync(join(dir, "en.json"), JSON.stringify(english));
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(
      join(dir, name),
      typeof content === "string" ? content : JSON.stringify(content),
    );
  }
  return loadLanguages(dir);
}

/** de.json with the messages changed by edit. */
function germanWith(edit) {
  const copy = structuredClone(german);
  edit(copy.messages, copy);
  return copy;
}

describe("translations", () => {
  test("every language file matches en.json", () => {
    const languages = loadLanguages(LANG_DIR);
    assert.equal(languages.length, 25);
    assert.deepEqual(
      languages.filter((language) => language.dir === "rtl").map((l) => l.code),
      ["ar", "fa", "ur"],
    );
    for (const code of ["en", "zh-CN", "zh-TW", "es", "hi", "ar", "pt", "ru"]) {
      assert.ok(
        languages.some((language) => language.code === code),
        code,
      );
    }
  });

  test("a broken file is rejected with the reason", () => {
    const cases = [
      ["de.json", "{", /cannot read/],
      ["de.json", [], /must be a JSON object/],
      ["de.json", { ...german, name: " " }, /"name"/],
      ["de.json", { ...german, dir: "up" }, /"dir" must be/],
      ["de.json", { ...german, dir: "rtl" }, /de is written ltr/],
      ["de.json", { ...german, messages: "x" }, /"messages" must be an object/],
      ["de.json", germanWith((m) => delete m.home), /missing messages: home/],
      [
        "de.json",
        germanWith((m) => (m.extra = "x")),
        /unknown messages: extra/,
      ],
      [
        "de.json",
        germanWith((m) => (m.home = "")),
        /"home" must be a non-empty/,
      ],
      [
        "de.json",
        germanWith((m) => (m.version = "Version")),
        /"version" must use the placeholders \{version\}, not none/,
      ],
      [
        "de.json",
        germanWith((m) => (m.entryCount = "{count} Einträge")),
        /"entryCount" must be a string, or an object with the plural forms one, other/,
      ],
      [
        "de.json",
        germanWith((m) => delete m.entryCount.one),
        /plural forms of de, one, other, not other/,
      ],
      [
        "de.json",
        germanWith((m) => (m.entryCount.one = "{count} {x}")),
        /"entryCount.one" must use the placeholders none, and may use \{count\}, not \{x\}/,
      ],
      ["xx-yy.json", german, /"xx-yy" is not a supported language tag/],
    ];
    for (const [name, content, reason] of cases) {
      assert.throws(
        () => load({ [name]: content }),
        (error) =>
          error instanceof TranslationError && reason.test(error.message),
        String(reason),
      );
    }
  });

  test("a plural form may leave out the number", () => {
    const languages = load({
      "de.json": germanWith((m) => (m.entryCount.one = "ein Eintrag")),
    });
    assert.equal(translator(languages[0])("entryCount", 1), "ein Eintrag");
  });

  test("messages use the plural forms and digits of the language", () => {
    const languages = loadLanguages(LANG_DIR);
    const t = (code) =>
      translator(languages.find((language) => language.code === code));
    const russian = t("ru");
    assert.deepEqual(
      [1, 3, 5, 21].map((count) => russian("entryCount", count)),
      ["1 запись", "3 записи", "5 записей", "21 запись"],
    );
    assert.equal(t("ar")("entryCount", 2), "عنصران");
    assert.equal(t("fa")("entryCount", 124), "۱۲۴ مورد");
    assert.equal(t("en")("entryCount", 1234), "1,234 entries");
    assert.equal(t("en")("version"), "Version: {version}");
    assert.throws(() => t("en")("missing"), /no message "missing"/);
  });

  test("placeholders lists names once, sorted", () => {
    assert.deepEqual(placeholders("{b} {a} {b} {count}"), ["a", "b", "count"]);
  });
});

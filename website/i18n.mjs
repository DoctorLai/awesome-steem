// Interface translations for the website: the labels, buttons, and messages
// around the list. The list itself, README.md, stays in English.
//
// website/lang/<code>.json holds one language, where <code> is a BCP 47 tag
// such as de or zh-TW:
//
//   {
//     "name": "Deutsch",                     the name in the language menu
//     "dir": "ltr",                          "rtl" for Arabic, Persian, and Urdu
//     "messages": {
//       "home": "Startseite",
//       "entryCount": { "one": "{count} Eintrag", "other": "{count} Einträge" }
//     }
//   }
//
// en.json is the source. Every other file has the same message keys, and each
// message has the same {placeholders}. A message that depends on a number has
// one form per plural category of its language, as Intl.PluralRules defines
// them: one and other for German; one, few, many, and other for Russian. A
// plural form may leave out {count}, as Arabic does for one and two.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

export const SOURCE_LANGUAGE = "en";
const CODE_RE = /^[a-z]{2,3}(?:-[A-Z]{2})?$/;
const PLACEHOLDER_RE = /\{(\w+)\}/g;

/** A problem in a website/lang file. */
export class TranslationError extends Error {
  constructor(file, message) {
    super(`${file}: ${message}`);
    this.name = "TranslationError";
  }
}

/** Returns the {placeholder} names in text, sorted, without duplicates. */
export function placeholders(text) {
  const names = [...text.matchAll(PLACEHOLDER_RE)].map((match) => match[1]);
  return [...new Set(names)].sort();
}

/** Returns the plural categories of a language, sorted, such as ["one", "other"]. */
export function pluralCategories(code) {
  return [
    ...new Intl.PluralRules(code).resolvedOptions().pluralCategories,
  ].sort();
}

/** Returns "ltr" or "rtl" for a language, or null if the runtime cannot tell. */
function textDirection(code) {
  const locale = new Intl.Locale(code);
  const info = locale.getTextInfo?.() ?? locale.textInfo;
  return info?.direction ?? null;
}

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sameList(a, b) {
  return a.length === b.length && a.every((value, i) => value === b[i]);
}

function list(names) {
  return names.length ? names.map((name) => `{${name}}`).join(", ") : "none";
}

/**
 * Checks one language file and returns {code, name, dir, messages}. Pass the
 * English messages as `source`; English itself is checked with source null.
 */
export function checkLanguage(file, code, data, source) {
  const fail = (message) => {
    throw new TranslationError(file, message);
  };
  if (
    !CODE_RE.test(code) ||
    Intl.PluralRules.supportedLocalesOf([code]).length === 0
  ) {
    fail(`${JSON.stringify(code)} is not a supported language tag`);
  }
  if (!isObject(data)) {
    fail("must be a JSON object with name, dir, and messages");
  }
  if (typeof data.name !== "string" || !data.name.trim()) {
    fail('"name" must be the name of the language in that language');
  }
  if (data.dir !== "ltr" && data.dir !== "rtl") {
    fail('"dir" must be "ltr" or "rtl"');
  }
  const direction = textDirection(code);
  if (direction && data.dir !== direction) {
    fail(`"dir" is "${data.dir}", but ${code} is written ${direction}`);
  }
  if (!isObject(data.messages)) {
    fail('"messages" must be an object');
  }
  const { messages } = data;
  const reference = source ?? messages;
  const missing = Object.keys(reference).filter(
    (key) => !Object.hasOwn(messages, key),
  );
  if (missing.length) {
    fail(`missing messages: ${missing.join(", ")}`);
  }
  const unknown = Object.keys(messages).filter(
    (key) => !Object.hasOwn(reference, key),
  );
  if (unknown.length) {
    fail(`unknown messages: ${unknown.join(", ")}`);
  }

  const categories = pluralCategories(code);
  for (const [key, original] of Object.entries(reference)) {
    const value = messages[key];
    if (typeof original === "string") {
      if (typeof value !== "string" || !value.trim()) {
        fail(`message "${key}" must be a non-empty string`);
      }
      const expected = placeholders(original);
      if (!sameList(placeholders(value), expected)) {
        fail(
          `message "${key}" must use the placeholders ${list(expected)}, not ${list(placeholders(value))}`,
        );
      }
      continue;
    }
    if (!isObject(value)) {
      fail(
        `message "${key}" must be a string, or an object with the plural forms ${categories.join(", ")}`,
      );
    }
    const forms = Object.keys(value).sort();
    if (!sameList(forms, categories)) {
      fail(
        `message "${key}" must have the plural forms of ${code}, ` +
          `${categories.join(", ")}, not ${forms.join(", ")}`,
      );
    }
    const expected = placeholders(original.other).filter(
      (name) => name !== "count",
    );
    for (const form of forms) {
      const text = value[form];
      if (typeof text !== "string" || !text.trim()) {
        fail(`message "${key}.${form}" must be a non-empty string`);
      }
      const used = placeholders(text).filter((name) => name !== "count");
      if (!sameList(used, expected)) {
        fail(
          `message "${key}.${form}" must use the placeholders ${list(expected)}, ` +
            `and may use {count}, not ${list(used)}`,
        );
      }
    }
  }
  return { code, name: data.name.trim(), dir: data.dir, messages };
}

function readLanguage(dir, name, source) {
  const path = join(dir, name);
  const file = relative(process.cwd(), path) || path;
  let data;
  try {
    data = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new TranslationError(file, `cannot read: ${error.message}`);
  }
  return checkLanguage(file, name.slice(0, -".json".length), data, source);
}

/** Reads and checks every website/lang file; returns the languages sorted by code. */
export function loadLanguages(dir) {
  const sourceName = `${SOURCE_LANGUAGE}.json`;
  const english = readLanguage(dir, sourceName, null);
  const others = readdirSync(dir)
    .filter((name) => name.endsWith(".json") && name !== sourceName)
    .map((name) => readLanguage(dir, name, english.messages));
  return [english, ...others].sort((a, b) =>
    a.code < b.code ? -1 : a.code > b.code ? 1 : 0,
  );
}

/**
 * Returns t(key, count) for a language: the message, in the plural form for
 * count, with {count} replaced by the number formatted for the language.
 */
export function translator({ code, messages }) {
  const rules = new Intl.PluralRules(code);
  const numbers = new Intl.NumberFormat(code);
  return (key, count) => {
    let message = messages[key];
    if (message === undefined) {
      throw new Error(`no message "${key}" in ${code}`);
    }
    if (typeof message !== "string") {
      message = message[rules.select(count)] ?? message.other;
    }
    return count === undefined
      ? message
      : message.replaceAll("{count}", numbers.format(count));
  };
}

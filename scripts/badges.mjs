// Writes shields.io endpoint badges (https://shields.io/badges/endpoint-badge)
// for README.md. .github/workflows/badges.yml runs it on every push to main and
// commits the files to the badges branch, because main is protected.
//
//   node scripts/badges.mjs --languages languages.json --out DIR
//
// languages.json is the response of GET /repos/{owner}/{repo}/languages: the
// bytes of code per language, the numbers behind GitHub's language bar. It
// writes DIR/javascript.json, the JavaScript share of the code, such as 87.3%,
// and DIR/entries.json, the number of entries in README.md.

import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { BuildError, README, buildSite } from "../website/build.mjs";

const USAGE = `Usage: node scripts/badges.mjs --languages FILE --out DIR

Write shields.io endpoint badges for README.md to DIR.

Options:
  --languages FILE  response of GET /repos/{owner}/{repo}/languages
  --out DIR         directory for javascript.json and entries.json
  -h, --help        show this help`;

/** Returns the percentage of the bytes that are in language, to one decimal place. */
export function languageShare(bytes, language) {
  const total = Object.values(bytes).reduce((sum, count) => sum + count, 0);
  if (total === 0) {
    return 0;
  }
  return Math.round(((bytes[language] ?? 0) * 1000) / total) / 10;
}

/** Returns the badge files, by file name, for language bytes and an entry count. */
export function badges(bytes, entryCount) {
  return {
    "javascript.json": {
      schemaVersion: 1,
      label: "JavaScript",
      message: `${languageShare(bytes, "JavaScript").toFixed(1)}%`,
      color: "f1e05a",
      namedLogo: "javascript",
    },
    "entries.json": {
      schemaVersion: 1,
      label: "entries",
      message: String(entryCount),
      color: "1a5099",
    },
  };
}

function readLanguages(path) {
  const bytes = JSON.parse(readFileSync(path, "utf8"));
  const valid =
    typeof bytes === "object" &&
    bytes !== null &&
    !Array.isArray(bytes) &&
    Object.values(bytes).every(
      (count) => Number.isInteger(count) && count >= 0,
    );
  if (!valid) {
    throw new Error(
      `${path} is not a map of language names to byte counts: ${JSON.stringify(bytes).slice(0, 200)}`,
    );
  }
  return bytes;
}

/** Runs the command line; returns the process exit code. */
export function main(argv = process.argv.slice(2), { readme = README } = {}) {
  let args;
  try {
    ({ values: args } = parseArgs({
      args: argv,
      options: {
        languages: { type: "string" },
        out: { type: "string" },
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
  if (!args.languages || !args.out) {
    console.error(`error: --languages and --out are required\n\n${USAGE}`);
    return 2;
  }
  let files;
  try {
    const bytes = readLanguages(args.languages);
    const site = buildSite(readFileSync(readme, "utf8"), {
      repoRoot: dirname(readme),
    });
    files = badges(bytes, site.entryCount);
  } catch (error) {
    console.error(
      `error: ${error instanceof BuildError ? String(error) : error.message}`,
    );
    return 1;
  }
  const out = resolve(args.out);
  mkdirSync(out, { recursive: true });
  for (const [name, badge] of Object.entries(files)) {
    writeFileSync(join(out, name), `${JSON.stringify(badge, null, 2)}\n`);
    console.log(`${name}: ${badge.label} ${badge.message}`);
  }
  return 0;
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = main();
}

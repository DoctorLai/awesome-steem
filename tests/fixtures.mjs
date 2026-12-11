// Shared test data: a README.md with two pages, a subsection, a nested list,
// a code fence, a relative file link, and raw HTML.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const FIXTURE = `# Test List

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

/** FIXTURE with the Beta line removed from the table of contents. */
export const STALE_TOC = FIXTURE.replace("- [Beta](#beta)\n", "");

/** Creates a temporary repository with GUIDE.md, which FIXTURE links to. */
export function makeRepo() {
  const dir = mkdtempSync(join(tmpdir(), "awesome-steem-test-"));
  writeFileSync(join(dir, "GUIDE.md"), "guide\n");
  return dir;
}

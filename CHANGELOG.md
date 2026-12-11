# Changelog

Notable changes to the list, the website, and the tooling. The [commit history](https://github.com/doctorlai/awesome-steem/commits/main) has every change.

## Unreleased

### Added

- A website at <https://doctorlai.github.io/awesome-steem/> with one page per README section, such as `/rpc_nodes/`. `website/build.mjs` builds it from README.md, the only content source. It has a search box over every entry, and links to anchors of the old single-page site, such as `#swap-tools`, redirect to the new pages.
- npm scripts: `test`, `coverage`, `lint`, `format`, `format:check`, `check:readme`, `build`, `start`, `toc`, and `check`, which runs every check. `npm run coverage` fails below 80% line, statement, function, or branch coverage.
- CI on every pull request: formatting, lint, tests with coverage, the README check, and the build. Pull requests from branches of this repository get a coverage comment. A weekly job checks every link in README.md, and Dependabot updates npm packages and GitHub Actions monthly.
- Entries: SteemVBS; six RPC nodes run by @justyy; STEEM ONE and its Steem Snake game; the SteemVM docs and SvmApp.
- SECURITY.md, SUPPORT.md, PRIVACY.md, CODE_OF_CONDUCT.md, this changelog, a pull request template, and issue forms for suggesting a resource and reporting a broken entry.

### Changed

- The license is MIT instead of the Unlicense.
- README.md has 19 sections, each with a one-line description, and the table of contents lists all of them.
- Exchange trading pairs were checked against each exchange's public API on 2026-12-11. Binance and Poloniex list only STEEM/USDT, HTX lists STEEM/USDT and SBD/USDT, and MEXC links to its STEEM/USDT market.
- CONTRIBUTING.md describes the entry format the list uses and how to build the website.

### Removed

- Entries whose sites are gone or changed hands, checked on 2026-12-11: WhereIn and Peanut Community lead to gambling content; SteemCN, the SteemCN signup-tools list, and Wormhole3 no longer resolve; Onlyfun, SteemChat, and SteemCryptic are down; ProBit has shut down; DTube no longer mentions Steem.
- Duplicate entries.
- `jekyll-gh-pages.yml` and `static.yml`. Both deployed every push to `main`, so the site root depended on which finished last.

### Fixed

- Outdated links: the @kafio profile, the developers.steem.io glossary and Steem DAO pages, and links that redirected.

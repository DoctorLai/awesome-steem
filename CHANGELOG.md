# Changelog

Notable changes to the list, the website, and the tooling. The [commit history](https://github.com/doctorlai/awesome-steem/commits/main) has every change.

The website has no numbered releases. Its version is the date and short hash of the commit it was built from, shown in the footer of every page, such as `Version: 2026-12-18 (4eb0af0)`. The sections below are dated the same way.

## 2026-12-22

### Changed

- PRIVACY.md says how third-party ad vendors use cookies, and how to opt out of personalized ads and Google Analytics.
- README.md folds the badges for repository activity and languages.

### Fixed

- The documented Node.js minimum, 22.13, was too old for jsdom 31, so the page script tests did not start. It is now 22.22.2, 24.15, or 26.
- `site.js` reads the path to the home page from the header link instead of a `data-root` attribute, which code scanning reported as a cross-site scripting risk. The build wrote that attribute, so visitors could not change it.

## 2026-12-21

### Changed

- The build writes the interface in all 25 languages to HTML. Each page has its own URL, description, keywords, canonical link, language alternatives, and sitemap entry. The resource list stays in English.
- A text link replaces the broken Ask DeepWiki badge in README.md.

## 2026-12-18

### Added

- The website interface in 25 languages: Arabic, Bengali, Chinese (Simplified and Traditional), Dutch, English, Filipino, French, German, Hindi, Indonesian, Italian, Japanese, Korean, Malay, Persian, Polish, Portuguese, Russian, Spanish, Thai, Turkish, Ukrainian, Urdu, and Vietnamese. The website uses the browser's language, and a menu in the footer changes it. The translations are in `website/lang/`; the build rejects a file whose messages, placeholders, or plural forms do not match `en.json`. The list stays in English.
- A switch between the light and dark theme in the header. Links are yellow in the dark theme.
- Copy buttons after RPC node URLs, bot commands, and code blocks.
- Search links: a `?q=` parameter, such as `?q=wallet`, runs that search when the page opens.
- The version in the footer of every page.
- Google Analytics on every page, loaded through `https://doctorlai.github.io/ga.js`, and Google AdSense on every page except the 404 page. `website/config.json` turns each on or off and holds the AdSense client ID; the build rejects an invalid value. PRIVACY.md describes both.
- `sitemap.xml`, listing the home page and every section page.
- README badges for CI, deployment, link checks, the website, the entry count, the license, activity, issues, pull requests, stars, forks, watchers, repository size, languages, Node.js, Prettier, privacy, and DeepWiki. `badges.yml` publishes the entry count and the JavaScript share of the code on the `badges` branch.
- npm scripts: `ci`, `lint:fix`, `test:watch`, and `clean`.
- Tests that run the page script, `website/assets/site.js`, in jsdom, and tests for the translations and the badge script. Coverage counts all three.
- Issue forms for website problems, including translations, and for feature ideas.

### Changed

- `pages.yml` is split into `ci.yml`, which checks every pull request and push to `main`, and `deploy.yml`, which deploys `main` to GitHub Pages. The check names are unchanged.
- The website saves the theme and language choices in `localStorage`, under keys that start with `awesome-steem:`. PRIVACY.md lists them.
- Dependabot commit messages start with `build(deps)` or `ci(deps)`.

### Fixed

- An address with a malformed anchor, such as `#%E0%A4%A`, stopped the page script, so search did not load. An anchor such as `#constructor` matched a built-in object property and sent the browser to a broken address.
- The skip link had white text on light blue in the dark theme, a contrast ratio of about 2.3:1.

## 2026-12-11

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

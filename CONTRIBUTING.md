# Contributing

The whole list is one file, [README.md](README.md). The website at <https://doctorlai.github.io/awesome-steem/> is generated from it on every push to `main`, so editing README.md is all a change needs.

## Add or fix an entry

1. Search README.md first. The resource may already be listed.
2. Edit README.md, on GitHub or locally, and open a pull request with one resource or one fix.
3. Check that the link works and that the resource is still maintained.

If you can't open a pull request, [suggest a resource](https://github.com/doctorlai/awesome-steem/issues/new?template=add-resource.yml) or [report a broken entry](https://github.com/doctorlai/awesome-steem/issues/new?template=report-entry.yml) in an issue.

## Entry format

```markdown
- [Name](https://example.com) - What it does, in one sentence. By [@account](https://steemit.com/@account).
```

- Start with a link to the resource, then a hyphen with a space on each side, and a short description that ends with a period.
- For a value to copy rather than a page to visit, such as an RPC node URL or a bot command, start with it in backticks instead of a link: ``- `https://api.example.com` - RPC node.``
- Credit the author's Steem account with `By [@account](https://steemit.com/@account).` when you know it.
- Put extra links last, in parentheses, for example `([code](https://github.com/owner/repo))`.
- Describe what the resource does. Leave out marketing claims.
- Check spelling, and remove trailing whitespace. [.editorconfig](.editorconfig) sets this up for most editors.

## Sections and pages

Each `##` section of README.md is one page of the website. A section starts like this:

```markdown
## RPC and Seed Nodes
<!-- page: rpc_nodes -->

*Public API (RPC) nodes for apps, and P2P seed nodes for steemd.*
```

- The `<!-- page: ... -->` comment sets the page URL, here `/rpc_nodes/`. Use lowercase letters, digits, and underscores. Avoid language prefixes such as `de`. Keep the slug when you rename a section, so existing links keep working.
- The italic line is the page description. It is shown at the top of the page, on the home page card, and in the English page's meta description.
- `###` subsections are allowed. Their anchors work on the website too, for example `/exchanges/#sbd`.
- Links to other sections, such as `[Wallets](#wallets)`, are rewritten to point at the right page.
- When you add, rename, or reorder a `##` section, update the list under `## Contents`. `npm run toc` does it for you.
- The website shows raw HTML as plain text, so use Markdown.

## Translate the website

The interface is translated in [website/lang/](website/lang/), one file per language. The list itself stays in English. The build writes the translated interface into the HTML. English keeps the original URLs, such as `/rpc_nodes/`. Other languages add a prefix, such as `/zh-CN/rpc_nodes/`. A language prefix takes priority over the footer menu's saved choice and the browser's language. When storage is blocked, the menu uses `?lang=en` to keep an explicit switch to English.

Each page has a canonical URL, links to its language alternatives, and a sitemap entry. English meta descriptions come from README.md. Other languages use `homeDescription` and `sectionDescription`; `{section}` is the English heading and `{entries}` is the translated entry count. `resourceTopic` supplies the home page title and keywords alongside the README headings. Only the shared 404 page translates in the browser.

- [en.json](website/lang/en.json) is the source. Every other file has the same message keys, and each message has the same `{placeholders}`, such as `{readme}` or `{query}`.
- `name` is the name of the language in that language, shown in the menu. `dir` is `rtl` for Arabic, Persian, and Urdu, and `ltr` for the others.
- A message with a number has one form for each plural category of the language: `one` and `other` for German; `one`, `few`, `many`, and `other` for Russian; only `other` for Chinese. A form may leave out `{count}`, as Arabic does for one and two.
- Some messages are parts of one sentence. `sectionCount` fills `{sections}` in `stats`, "124 entries in 19 sections", so languages with grammatical case use the case that sentence needs, such as the dative `Abschnitten` in German.
- To add a language, copy en.json to `<code>.json`, where `<code>` is a BCP 47 tag such as `sv` or `pt-BR`, and translate the messages. `npm test` and `npm run build` name any missing message, wrong placeholder, or wrong set of plural forms.

## Develop the website

You need Node.js 22 (22.22.2 or newer), 24 (24.15 or newer), or 26 and later, the versions jsdom supports. [website/build.mjs](website/build.mjs) builds the site with [markdown-it](https://github.com/markdown-it/markdown-it), its only runtime dependency; the others are development tools.

```bash
npm ci                 # install dependencies
npm run check          # every check below, as CI runs them
npm run ci             # a clean install from package-lock.json, then npm run check
npm run format         # format code and docs with Prettier
npm run lint           # lint the JavaScript with ESLint
npm run lint:fix       # fix the problems ESLint can fix
npm test               # run the tests with Vitest
npm run test:watch     # rerun the tests when a file changes
npm run coverage       # run the tests with coverage; fails below 80%
npm run check:readme   # validate README.md, write nothing
npm run build          # write the site to _site/
npm start              # build, then serve _site/ at http://localhost:8000/
npm run toc            # regenerate the list under ## Contents in README.md
npm run clean          # delete _site/ and coverage/
```

Prettier skips README.md, which is often edited in the GitHub web editor; `npm run check:readme` validates it instead. The build fails when a section has no page marker or description, when a link points to a missing anchor or file, when a translation does not match en.json, or when the generated site has a broken internal link.

The tests cover the generator, the translations, the badge script, and [website/assets/site.js](website/assets/site.js), the script of the pages, which they run in [jsdom](https://github.com/jsdom/jsdom). Coverage counts all of them.

The footer of every page shows the version it was built from: the commit date in UTC and the short commit hash, such as `Version: 2026-12-18 (4eb0af0)`. Set `SOURCE_DATE_EPOCH`, in seconds, to build with another date.

site.js saves the reader's theme and language in `localStorage`, under keys that start with `awesome-steem:`, such as `awesome-steem:theme`. Use the same prefix for any new key, and list it in [PRIVACY.md](PRIVACY.md).

[website/config.json](website/config.json) turns Google Analytics and Google AdSense on or off for every page: set `enabled` to `false` to leave a script out. `adsense.client` is the AdSense publisher ID, `ca-pub-` followed by 16 digits; the build rejects any other value. The 404 page never loads AdSense, because AdSense does not allow ads on pages without content. Update [PRIVACY.md](PRIVACY.md) when you change this file.

## Workflows

- [ci.yml](.github/workflows/ci.yml) runs `npm run format:check`, `npm run lint`, `npm run coverage`, `npm run check:readme`, and `npm run build` on every pull request and push to `main`. On pull requests from branches of this repository, it posts the coverage report as a comment.
- [deploy.yml](.github/workflows/deploy.yml) tests and builds `main`, then deploys it to GitHub Pages.
- [badges.yml](.github/workflows/badges.yml) runs [scripts/badges.mjs](scripts/badges.mjs) on every push to `main` and weekly. It commits the JavaScript share of the code and the entry count, as [shields.io endpoint](https://shields.io/badges/endpoint-badge) files, to the `badges` branch, because `main` is protected.
- [links.yml](.github/workflows/links.yml) checks every external link in README.md once a week.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).

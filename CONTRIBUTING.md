# Contributing

The whole list is one file, [README.md](README.md). The website at <https://doctorlai.github.io/awesome-steem/> is generated from it on every push to `main`, so editing README.md is all a change needs.

## Add or fix an entry

1. Search README.md first. The resource may already be listed.
2. Edit README.md, on GitHub or locally, and open a pull request with one resource or one fix.
3. Check that the link works and that the resource is still maintained.

If you can't open a pull request, [suggest a resource](https://github.com/doctorlai/awesome-steem/issues/new?template=add-resource.yml) in an issue.

## Entry format

```markdown
- [Name](https://example.com) - What it does, in one sentence. By [@account](https://steemit.com/@account).
```

- Start with a link to the resource, then ` - ` and a short description that ends with a period.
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

- The `<!-- page: ... -->` comment sets the page URL, here `/rpc_nodes/`. Use lowercase letters, digits, and underscores. Keep the slug when you rename a section, so existing links keep working.
- The italic line is the page description. It is shown at the top of the page, on the home page card, and in the page's meta description.
- `###` subsections are allowed. Their anchors work on the website too, for example `/exchanges/#sbd`.
- Links to other sections, such as `[Wallets](#wallets)`, are rewritten to point at the right page.
- When you add, rename, or reorder a `##` section, update the list under `## Contents`. `python website/build.py --write-toc` does it for you.
- The website shows raw HTML as plain text, so use Markdown.

## Preview the website

You need Python 3.10 or newer.

```bash
python -m venv .venv
. .venv/bin/activate
pip install -r website/requirements.txt
python -m unittest discover -s tests   # generator tests
python website/build.py --check        # validate README.md, write nothing
python website/build.py                # write the site to _site/
python -m http.server -d _site         # open http://localhost:8000/
```

The build fails when a section has no page marker or description, when a link points to a missing anchor or file, or when the generated site has a broken internal link. [pages.yml](.github/workflows/pages.yml) runs the same commands on every pull request and deploys `main` to GitHub Pages. [links.yml](.github/workflows/links.yml) checks every external link in README.md once a week.

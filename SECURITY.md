# Security

## Supported versions

Security fixes go to the latest code on `main` and the website built from it, <https://doctorlai.github.io/awesome-steem/>. The footer of every page shows the version it was built from, such as `Version: 2026-12-18 (4eb0af0)`. Earlier versions are not maintained.

## Reporting a vulnerability

Use [GitHub private vulnerability reporting](https://github.com/doctorlai/awesome-steem/security/advisories/new) if the repository has it enabled. If it is unavailable, open an issue that asks for a private reporting channel, without the vulnerability details. Do not post private keys, passwords, or access tokens in issues.

This covers the site generator in `website/`, the badge script in `scripts/`, the GitHub Actions workflows, the `badges` branch, and the published website. Include the affected commit or page, a minimal reproduction, and the expected behavior. There is no guaranteed response time.

The generator shows raw HTML from README.md as text, and markdown-it does not turn `javascript:` URLs into links, so README text should not be able to run scripts on the website. The generator escapes translations from `website/lang/`. The browser script inserts translated messages and search results as text, never as HTML. A way around any of these is a vulnerability.

Two workflows have write access. [deploy.yml](.github/workflows/deploy.yml) deploys `main` to GitHub Pages, and [badges.yml](.github/workflows/badges.yml) pushes JSON files to the `badges` branch with the workflow's `GITHUB_TOKEN`. The other workflows can only read the repository; [ci.yml](.github/workflows/ci.yml) can also comment on pull requests.

## Malicious or hijacked links

The list links to third-party sites that this repository does not control. Domains change hands: in December 2026, two listed domains redirected to gambling sites and were removed. If an entry leads to phishing, malware, a scam, or a site that has changed owners, open a public issue or a pull request that removes it. Report a security problem in a listed site to that site's maintainers.

## Safe use

- Listed sites are run by third parties. Check a site before you enter any key.
- For posting and voting, use the posting key. Active and owner keys control funds and account recovery; enter them only in wallets you trust.
- Nobody from this project will ask for your keys or master password.

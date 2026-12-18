# Privacy

The Awesome Steem website, <https://doctorlai.github.io/awesome-steem/>, has no analytics, advertising, cookies, or tracking, and no backend of its own.

## The website

GitHub Pages hosts the website. GitHub receives your IP address and request details when you load a page, under the [GitHub General Privacy Statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).

The pages load files only from the website itself: the HTML page, `style.css`, `site.js`, and the favicon. When you use the search box, `site.js` downloads `search.json` from the website and searches it in your browser. What you type is not sent anywhere. When the interface is in a language other than English, `site.js` downloads that language's file from the website, such as `lang/de.json`.

The website does not set cookies. It saves two choices in your browser's `localStorage`, and only after you make them:

| Key                   | Value                         | Saved when                                    |
| --------------------- | ----------------------------- | --------------------------------------------- |
| `awesome-steem:theme` | `light` or `dark`             | you use the theme switch in the header        |
| `awesome-steem:lang`  | a language code, such as `de` | you pick a language in the menu in the footer |

They stay in your browser and are not sent anywhere. Clearing the website's data in your browser deletes them. The copy buttons write to your clipboard when you click them; the website never reads the clipboard.

Links in the list lead to third-party sites, which have their own privacy policies.

## The repository

Viewing the repository, opening issues, and sending pull requests on GitHub are covered by GitHub's privacy statement. GitHub serves the images in README.md, such as the badges from shields.io, awesome.re, and deepwiki.com, through its image proxy, so those services see GitHub's servers instead of your IP address.

Installing the development tools with `npm ci` downloads packages from the npm registry. On pull requests, CI posts the test coverage summary as a comment. It does not upload raw coverage files. The badges workflow reads the repository's language statistics from the GitHub API and publishes them, with the number of entries, on the `badges` branch.

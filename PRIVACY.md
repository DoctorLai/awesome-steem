# Privacy

The Awesome Steem website, <https://doctorlai.github.io/awesome-steem/>, has no analytics, advertising, cookies, or tracking, and no backend of its own.

## The website

GitHub Pages hosts the website. GitHub receives your IP address and request details when you load a page, under the [GitHub General Privacy Statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).

The pages load files only from the website itself: the HTML page, `style.css`, `site.js`, and the favicon. When you use the search box, `site.js` downloads `search.json` from the website and searches it in your browser. What you type is not sent anywhere. The website does not set cookies or use browser storage.

Links in the list lead to third-party sites, which have their own privacy policies.

## The repository

Viewing the repository, opening issues, and sending pull requests on GitHub are covered by GitHub's privacy statement. GitHub serves the images in README.md, such as the badges, through its image proxy.

Installing the development tools with `npm ci` downloads packages from the npm registry. On pull requests, CI posts the test coverage summary as a comment. It does not upload raw coverage files.

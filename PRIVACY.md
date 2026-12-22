# Privacy

The Awesome Steem website, <https://doctorlai.github.io/awesome-steem/>, has no backend of its own. It uses Google Analytics to count visits and shows ads from Google AdSense; both set cookies. You can [opt out](#opt-out) of personalized ads and analytics.

## The website

GitHub Pages hosts the website. GitHub receives your IP address and request details when you load a page, under the [GitHub General Privacy Statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).

Every page loads <https://doctorlai.github.io/ga.js>, which loads Google Tag Manager (container `GTM-NXB4B4HT`) to run Google Analytics. Google receives the page address, your IP address, and details of your browser and device, and sets cookies such as `_ga`. A copy of the website served over plain HTTP, such as `npm start` at `http://localhost`, does not load Google Tag Manager.

Every page except the "Page not found" page also loads Google AdSense (publisher `ca-pub-5311181282559050`), which can show ads. Third-party vendors, including Google, use cookies to serve ads based on your prior visits to this website or other websites. Google's advertising cookies let it and its partners serve ads based on your visits to this website and other sites on the internet. These vendors may place and read cookies in your browser, or use web beacons or IP addresses to collect information. Google describes how it uses this data in [How Google uses information from sites or apps that use our services](https://policies.google.com/technologies/partner-sites), and lists the [third-party ad vendors it certifies](https://support.google.com/admanager/answer/94149). The website works with both services blocked. [website/config.json](website/config.json) turns each one on or off.

Apart from those scripts, the pages load files only from the website itself: the HTML page, `style.css`, `site.js`, and the favicon. When you use the search box, `site.js` downloads `search.json` from the website and searches it in your browser. What you type in the box is not sent anywhere. A search link, such as `?q=wallet`, and a language prefix, such as `/zh-CN/`, are part of the page address that GitHub Pages and Google Analytics receive. Only the "Page not found" page downloads a separate translation file, such as `lang/de.json`.

The website's own code sets no cookies. It saves two choices in your browser's `localStorage`, and only after you make them:

| Key                   | Value                         | Saved when                                    |
| --------------------- | ----------------------------- | --------------------------------------------- |
| `awesome-steem:theme` | `light` or `dark`             | you use the theme switch in the header        |
| `awesome-steem:lang`  | a language code, such as `de` | you pick a language in the menu in the footer |

The stored values stay in your browser. Choosing a language opens the corresponding page. Clearing the website's data in your browser deletes the saved choices. The copy buttons write to your clipboard when you click them; the website never reads the clipboard.

Links in the list lead to third-party sites, which have their own privacy policies.

## Opt out

- Personalized ads from Google: turn them off in [My Ad Center](https://myadcenter.google.com/).
- Personalized ads from other vendors: opt out at [aboutads.info](https://www.aboutads.info/choices/).
- Google Analytics: install Google's [opt-out browser add-on](https://tools.google.com/dlpage/gaoptout).

## The repository

Viewing the repository, opening issues, and sending pull requests on GitHub are covered by GitHub's privacy statement. GitHub serves the images in README.md, such as the badges from shields.io and awesome.re, through its image proxy, so those services see GitHub's servers instead of your IP address.

Installing the development tools with `npm ci` downloads packages from the npm registry. On pull requests, CI posts the test coverage summary as a comment. It does not upload raw coverage files. The badges workflow reads the repository's language statistics from the GitHub API and publishes them, with the number of entries, on the `badges` branch.

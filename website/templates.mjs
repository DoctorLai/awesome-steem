// HTML templates for the pages that website/build.mjs writes.
// Values interpolated into html`...` are escaped unless they come from html`...`
// or safe(); arrays are concatenated.
//
// Interface text is English from website/lang/en.json, through context.i18n.t.
// site.js translates it in the browser: an element with data-i18n="key" gets
// the message as its text, and data-i18n-placeholder, data-i18n-aria-label, or
// data-i18n-title="key" set that attribute. data-count holds the number that
// picks a plural form, and a child with data-slot="name" fills {name}.

/** Prefix of the localStorage keys that the site uses, such as awesome-steem:theme. */
export const STORAGE_PREFIX = "awesome-steem:";

const ESCAPES = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&#34;",
  "'": "&#39;",
};

class SafeHtml {
  constructor(value) {
    this.value = value;
  }

  toString() {
    return this.value;
  }
}

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ESCAPES[char]);
}

/** Marks a string as HTML, so html`...` does not escape it. */
export function safe(value) {
  return value instanceof SafeHtml ? value : new SafeHtml(String(value));
}

function render(value) {
  if (value instanceof SafeHtml) {
    return value.value;
  }
  if (Array.isArray(value)) {
    return value.map(render).join("");
  }
  if (value === null || value === undefined || value === false) {
    return "";
  }
  return escapeHtml(value);
}

export function html(strings, ...values) {
  return new SafeHtml(
    strings.reduce((out, string, i) => out + render(values[i - 1]) + string),
  );
}

/** JSON for a <script> element; escapes the characters that could end it. */
function scriptJson(value) {
  return safe(
    JSON.stringify(value).replace(
      /[<>&']/g,
      (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
    ),
  );
}

/**
 * Renders message key as HTML. {count} becomes the number; every other {name}
 * becomes slots[name], an element with data-slot="name".
 */
function message(t, key, { count, slots = {} } = {}) {
  const parts = t(key, count).split(/\{(\w+)\}/);
  return safe(
    parts
      .map((part, i) => {
        if (i % 2 === 0) {
          return escapeHtml(part);
        }
        const slot = String(slots[part] ?? "");
        if (!slot.includes(`data-slot="${part}"`)) {
          throw new Error(
            `message "${key}" needs a data-slot="${part}" element`,
          );
        }
        return slot;
      })
      .join(""),
  );
}

/** A count in the interface language, such as "12 entries", that site.js can translate. */
function counted(t, key, count, attributes = "") {
  return html`<span${attributes} data-i18n="${key}" data-count="${count}">${t(key, count)}</span>`;
}

// Runs before the stylesheet applies, so a saved theme does not flash the other one.
const THEME_SCRIPT = safe(
  `try{var t=localStorage.getItem(${JSON.stringify(`${STORAGE_PREFIX}theme`)});` +
    'if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}',
);

const THEME_ICONS = safe(
  '<svg class="icon-moon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>' +
    '<svg class="icon-sun" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4"/>' +
    '<path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/></svg>',
);

function layout(context, { title, body, ads = true }) {
  const {
    site,
    repo,
    branch,
    version,
    assets,
    root,
    canonical,
    description,
    i18n,
    config,
  } = context;
  const { t } = i18n;
  const github = `https://github.com/${repo}`;
  const indexing = canonical
    ? html`  <link rel="canonical" href="${canonical}">
  <meta property="og:url" content="${canonical}">
`
    : html`  <meta name="robots" content="noindex">
`;
  // Third-party scripts from website/config.json; PRIVACY.md describes them.
  const analytics = config.analyticsScript
    ? html`  <script async src="${config.analyticsScript}"></script>
`
    : "";
  const adsense =
    ads && config.adsenseClient
      ? html`  <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${config.adsenseClient}" crossorigin="anonymous"></script>
`
      : "";
  const commitLink = version.commit
    ? html` (<a href="${github}/commit/${version.commit}"><code>${version.commit.slice(0, 7)}</code></a>)`
    : "";
  const generatedFrom = message(t, "generatedFrom", {
    slots: {
      readme: html`<a data-slot="readme" href="${github}/blob/${branch}/README.md">README.md</a>`,
    },
  });
  const versionText = message(t, "version", {
    slots: {
      version: html`<span data-slot="version">${version.date}${commitLink}</span>`,
    },
  });
  const languageOptions = i18n.languages.map(
    (language) =>
      html`        <option value="${language.code}" lang="${language.code}" dir="${language.dir}" data-src="${root}${language.file}"${language.code === "en" ? safe(" selected") : ""}>${language.name}</option>
`,
  );
  return html`<!doctype html>
<html lang="en" data-root="${root}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <meta name="description" content="${description}">
${indexing}  <meta property="og:type" content="website">
  <meta property="og:site_name" content="${site.title}">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${description}">
  <meta name="twitter:card" content="summary">
  <meta name="theme-color" content="#1a5099">
  <script>${THEME_SCRIPT}</script>
  <link rel="icon" href="${root}assets/${assets["favicon.svg"]}" type="image/svg+xml">
  <link rel="stylesheet" href="${root}assets/${assets["style.css"]}">
  <script src="${root}assets/${assets["site.js"]}" defer></script>
${analytics}${adsense}</head>
<body>
  <a class="skip-link" href="#main" data-i18n="skipLink">${t("skipLink")}</a>
  <header class="site-header">
    <div class="site-header-inner">
      <a class="brand" href="${root}">${site.title}</a>
      <div class="search" data-search hidden>
        <label class="visually-hidden" for="search-input" data-i18n="searchLabel">${t("searchLabel")}</label>
        <input id="search-input" type="search" placeholder="${t("searchPlaceholder", site.entryCount)}" data-i18n-placeholder="searchPlaceholder" data-count="${site.entryCount}" autocomplete="off" spellcheck="false" aria-controls="search-results">
        <div id="search-results" class="search-results" hidden>
          <p class="search-status" role="status"></p>
          <ul></ul>
        </div>
      </div>
      <button class="theme-toggle" type="button" aria-pressed="false" aria-label="${t("darkTheme")}" title="${t("darkTheme")}" data-i18n-aria-label="darkTheme" data-i18n-title="darkTheme" data-theme-toggle hidden>${THEME_ICONS}</button>
      <a class="header-link" href="${github}">GitHub</a>
    </div>
  </header>
${body}  <footer class="site-footer">
    <p>
      <span data-i18n="generatedFrom">${generatedFrom}</span>
      &middot; <span class="version" data-i18n="version">${versionText}</span>
      &middot; <a href="${github}/blob/${branch}/LICENSE" data-i18n="license">${t("license")}</a>
    </p>
    <p>
      <a href="${github}/edit/${branch}/README.md" data-i18n="editReadme">${t("editReadme")}</a>
      &middot; <a href="${github}/issues/new?template=add-resource.yml" data-i18n="suggestResource">${t("suggestResource")}</a>
      &middot; <a href="${github}/blob/${branch}/CONTRIBUTING.md" data-i18n="contributionGuidelines">${t("contributionGuidelines")}</a>
      &middot; <a href="${github}/blob/${branch}/PRIVACY.md" data-i18n="privacy">${t("privacy")}</a>
      &middot; <a href="${github}/blob/${branch}/CHANGELOG.md" data-i18n="changelog">${t("changelog")}</a>
    </p>
    <p class="language-picker" data-language-picker hidden>
      <label for="language-select" data-i18n="language">${t("language")}</label>
      <select id="language-select">
${languageOptions}      </select>
    </p>
  </footer>
  <script type="application/json" id="i18n-source">${scriptJson(i18n.messages)}</script>
</body>
</html>
`;
}

export function renderIndex(context) {
  const { site, repo, branch, root, legacyRedirects, i18n } = context;
  const { t } = i18n;
  const github = `https://github.com/${repo}`;
  const cards = site.pages.map(
    (page) => html`        <li>
          <a class="card" href="${root}${page.slug}/">
            <span class="card-title">${page.title}</span>
            <span class="card-text">${page.description}</span>
            ${counted(t, "entryCount", page.entries.length, html` class="card-count"`)}
          </a>
        </li>
`,
  );
  const stats = message(t, "stats", {
    slots: {
      entries: counted(
        t,
        "entryCount",
        site.entryCount,
        html` data-slot="entries"`,
      ),
      sections: counted(
        t,
        "sectionCount",
        site.pages.length,
        html` data-slot="sections"`,
      ),
      key: html`<kbd data-slot="key">/</kbd>`,
    },
  });
  const contributing = message(t, "contributingText", {
    slots: {
      readme: html`<a data-slot="readme" href="${github}/blob/${branch}/README.md">README.md</a>`,
      main: html`<code data-slot="main">${branch}</code>`,
      guidelines: html`<a data-slot="guidelines" href="${github}/blob/${branch}/CONTRIBUTING.md" data-i18n="guidelinesLink">${t("guidelinesLink")}</a>`,
    },
  });
  const body = html`  <main id="main" class="home">
    <section class="hero">
      <h1>${site.title}</h1>
      <p class="lead">${site.descriptionHtml}</p>
      <p class="stats" data-i18n="stats">${stats}</p>
    </section>
    <section aria-labelledby="sections-heading">
      <h2 id="sections-heading" class="visually-hidden" data-i18n="sections">${t("sections")}</h2>
      <ul class="cards">
${cards}      </ul>
    </section>
    <section class="note">
      <h2 data-i18n="contributing">${t("contributing")}</h2>
      <p data-i18n="contributingText">${contributing}</p>
    </section>
  </main>
  <script type="application/json" id="legacy-anchors">${scriptJson(legacyRedirects)}</script>
`;
  return layout(context, { title: site.title, body });
}

function sectionNav({ site, root, page, i18n }) {
  const { t } = i18n;
  const links = site.pages.map(
    (p) =>
      html`          <li><a href="${root}${p.slug}/"${p.slug === page.slug ? safe(' aria-current="page"') : ""}>${p.title}<span class="nav-count">${p.entries.length}</span></a></li>
`,
  );
  return html`      <nav aria-label="${t("sections")}" data-i18n-aria-label="sections">
        <ul class="nav-list">
          <li><a href="${root}" data-i18n="home">${t("home")}</a></li>
${links}        </ul>
      </nav>
`;
}

export function renderPage(context) {
  const { site, repo, branch, root, page, prev, next, i18n } = context;
  const { t } = i18n;
  const nav = sectionNav(context);
  const subsectionLinks = page.subsections.map(
    (heading) =>
      html`            <li><a href="#${heading.anchor}">${heading.text}</a></li>
`,
  );
  const onThisPage =
    page.subsections.length > 1
      ? html`        <nav class="on-this-page" aria-label="${t("onThisPage")}" data-i18n-aria-label="onThisPage">
          <ul>
${subsectionLinks}          </ul>
        </nav>
`
      : "";
  const prevLink = prev
    ? html`        <a class="pager-prev" href="${root}${prev.slug}/"><span data-i18n="previous">${t("previous")}</span>${prev.title}</a>
`
    : "";
  const nextLink = next
    ? html`        <a class="pager-next" href="${root}${next.slug}/"><span data-i18n="next">${t("next")}</span>${next.title}</a>
`
    : "";
  const body = html`  <div class="layout">
    <details class="nav-mobile">
      <summary data-i18n="sections">${t("sections")}</summary>
${nav}    </details>
    <aside class="nav-desktop">
${nav}    </aside>
    <main id="main" class="content">
      <header class="page-header">
        <h1>${page.title}</h1>
        <p class="lead">${page.descriptionHtml}</p>
        <p class="meta">
          ${counted(t, "entryCount", page.entries.length)}
          &middot; <a href="https://github.com/${repo}/blob/${branch}/README.md#${page.anchor}" data-i18n="viewInReadme">${t("viewInReadme")}</a>
        </p>
${onThisPage}      </header>
      <div class="markdown">
${page.bodyHtml}      </div>
      <nav class="pager" aria-label="${t("pagerLabel")}" data-i18n-aria-label="pagerLabel">
${prevLink}${nextLink}      </nav>
    </main>
  </div>
`;
  return layout(context, { title: `${page.title} · ${site.title}`, body });
}

export function renderNotFound(context) {
  const { site, root, i18n } = context;
  const { t } = i18n;
  const cards = site.pages.map(
    (page) => html`      <li>
        <a class="card" href="${root}${page.slug}/">
          <span class="card-title">${page.title}</span>
          <span class="card-text">${page.description}</span>
        </a>
      </li>
`,
  );
  const text = message(t, "notFoundText", {
    slots: { site: html`<span data-slot="site">${site.title}</span>` },
  });
  const body = html`  <main id="main" class="home">
    <section class="hero">
      <h1 data-i18n="notFound">${t("notFound")}</h1>
      <p class="lead" data-i18n="notFoundText">${text}</p>
    </section>
    <ul class="cards">
${cards}    </ul>
  </main>
`;
  // AdSense does not allow ads on screens without publisher content, such as error pages.
  return layout(context, {
    title: `${t("notFound")} · ${site.title}`,
    body,
    ads: false,
  });
}

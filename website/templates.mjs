// HTML templates for the pages that website/build.mjs writes.
// Values interpolated into html`...` are escaped unless they come from html`...`
// or safe(); arrays are concatenated.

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

function entries(count) {
  return `${count} ${count === 1 ? "entry" : "entries"}`;
}

function layout(context, { title, body }) {
  const { site, repo, branch, commit, assets, root, canonical, description } =
    context;
  const github = `https://github.com/${repo}`;
  const indexing = canonical
    ? html`  <link rel="canonical" href="${canonical}">
  <meta property="og:url" content="${canonical}">
`
    : html`  <meta name="robots" content="noindex">
`;
  const commitLink = commit
    ? html`      at commit <a href="${github}/commit/${commit}"><code>${commit.slice(0, 7)}</code></a>
`
    : "";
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
  <link rel="icon" href="${root}assets/${assets["favicon.svg"]}" type="image/svg+xml">
  <link rel="stylesheet" href="${root}assets/${assets["style.css"]}">
  <script src="${root}assets/${assets["site.js"]}" defer></script>
</head>
<body>
  <a class="skip-link" href="#main">Skip to content</a>
  <header class="site-header">
    <div class="site-header-inner">
      <a class="brand" href="${root}">${site.title}</a>
      <div class="search" data-search hidden>
        <label class="visually-hidden" for="search-input">Search all entries</label>
        <input id="search-input" type="search" placeholder="Search ${site.entryCount} entries" autocomplete="off" spellcheck="false" aria-controls="search-results">
        <div id="search-results" class="search-results" hidden>
          <p class="search-status" role="status"></p>
          <ul></ul>
        </div>
      </div>
      <a class="header-link" href="${github}">GitHub</a>
    </div>
  </header>
${body}  <footer class="site-footer">
    <p>
      Generated from <a href="${github}/blob/${branch}/README.md">README.md</a>
${commitLink}      &middot; <a href="${github}/blob/${branch}/LICENSE">MIT License</a>
    </p>
    <p>
      <a href="${github}/edit/${branch}/README.md">Edit README.md</a>
      &middot; <a href="${github}/issues/new?template=add-resource.yml">Suggest a resource</a>
      &middot; <a href="${github}/blob/${branch}/CONTRIBUTING.md">Contribution guidelines</a>
      &middot; <a href="${github}/blob/${branch}/PRIVACY.md">Privacy</a>
    </p>
  </footer>
</body>
</html>
`;
}

export function renderIndex(context) {
  const { site, repo, branch, root, legacyRedirects } = context;
  const github = `https://github.com/${repo}`;
  const cards = site.pages.map(
    (page) => html`        <li>
          <a class="card" href="${root}${page.slug}/">
            <span class="card-title">${page.title}</span>
            <span class="card-text">${page.description}</span>
            <span class="card-count">${entries(page.entries.length)}</span>
          </a>
        </li>
`,
  );
  const body = html`  <main id="main" class="home">
    <section class="hero">
      <h1>${site.title}</h1>
      <p class="lead">${site.descriptionHtml}</p>
      <p class="stats">${site.entryCount} entries in ${site.pages.length} sections. Press <kbd>/</kbd> to search them all.</p>
    </section>
    <section aria-labelledby="sections-heading">
      <h2 id="sections-heading" class="visually-hidden">Sections</h2>
      <ul class="cards">
${cards}      </ul>
    </section>
    <section class="note">
      <h2>Contributing</h2>
      <p>
        This site is rebuilt from <a href="${github}/blob/${branch}/README.md">README.md</a>
        on every push to <code>main</code>. To add or fix an entry, edit README.md and open a pull request.
        The <a href="${github}/blob/${branch}/CONTRIBUTING.md">contribution guidelines</a>
        describe the entry format.
      </p>
    </section>
  </main>
  <script type="application/json" id="legacy-anchors">${scriptJson(legacyRedirects)}</script>
`;
  return layout(context, { title: site.title, body });
}

function sectionNav({ site, root, page }) {
  const links = site.pages.map(
    (p) =>
      html`          <li><a href="${root}${p.slug}/"${p.slug === page.slug ? safe(' aria-current="page"') : ""}>${p.title}<span class="nav-count">${p.entries.length}</span></a></li>
`,
  );
  return html`      <nav aria-label="Sections">
        <ul class="nav-list">
          <li><a href="${root}">Home</a></li>
${links}        </ul>
      </nav>
`;
}

export function renderPage(context) {
  const { site, repo, branch, root, page, prev, next } = context;
  const nav = sectionNav(context);
  const subsectionLinks = page.subsections.map(
    (heading) =>
      html`            <li><a href="#${heading.anchor}">${heading.text}</a></li>
`,
  );
  const onThisPage =
    page.subsections.length > 1
      ? html`        <nav class="on-this-page" aria-label="On this page">
          <ul>
${subsectionLinks}          </ul>
        </nav>
`
      : "";
  const prevLink = prev
    ? html`        <a class="pager-prev" href="${root}${prev.slug}/"><span>Previous</span>${prev.title}</a>
`
    : "";
  const nextLink = next
    ? html`        <a class="pager-next" href="${root}${next.slug}/"><span>Next</span>${next.title}</a>
`
    : "";
  const body = html`  <div class="layout">
    <details class="nav-mobile">
      <summary>Sections</summary>
${nav}    </details>
    <aside class="nav-desktop">
${nav}    </aside>
    <main id="main" class="content">
      <header class="page-header">
        <h1>${page.title}</h1>
        <p class="lead">${page.descriptionHtml}</p>
        <p class="meta">
          ${entries(page.entries.length)}
          &middot; <a href="https://github.com/${repo}/blob/${branch}/README.md#${page.anchor}">View in README.md</a>
        </p>
${onThisPage}      </header>
      <div class="markdown">
${page.bodyHtml}      </div>
      <nav class="pager" aria-label="Previous and next sections">
${prevLink}${nextLink}      </nav>
    </main>
  </div>
`;
  return layout(context, { title: `${page.title} · ${site.title}`, body });
}

export function renderNotFound(context) {
  const { site, root } = context;
  const cards = site.pages.map(
    (page) => html`      <li>
        <a class="card" href="${root}${page.slug}/">
          <span class="card-title">${page.title}</span>
          <span class="card-text">${page.description}</span>
        </a>
      </li>
`,
  );
  const body = html`  <main id="main" class="home">
    <section class="hero">
      <h1>Page not found</h1>
      <p class="lead">No page exists at this address. These are the sections of ${site.title}:</p>
    </section>
    <ul class="cards">
${cards}    </ul>
  </main>
`;
  return layout(context, { title: `Page not found · ${site.title}`, body });
}

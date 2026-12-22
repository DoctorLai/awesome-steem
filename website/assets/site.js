// Awesome Steem site script. The site works without it; it adds:
// 1. Redirects from anchors of the old single-page site (e.g. /#swap-tools) to their new pages.
// 2. Navigation to the reader's language, or translation in place on the shared 404.
// 3. A switch between the light and dark theme.
// 4. Copy buttons for values such as RPC node URLs, and for code blocks.
// 5. Search over every entry, using search.json written by website/build.mjs.
//    A ?q= parameter in the page URL runs a search when the page loads.
// The language and theme choices are saved in localStorage, under keys that
// start with "awesome-steem:".
(function () {
  "use strict";

  var STORAGE_PREFIX = "awesome-steem:";
  // The header links to the home page in the current language.
  var root = document.querySelector(".brand").getAttribute("href");

  function has(object, key) {
    return Object.prototype.hasOwnProperty.call(object, key);
  }

  function storageGet(key) {
    try {
      return window.localStorage.getItem(STORAGE_PREFIX + key);
    } catch {
      return null;
    }
  }

  function storageSet(key, value) {
    try {
      window.localStorage.setItem(STORAGE_PREFIX + key, value);
    } catch {
      // Storage is blocked; the choice lasts until the page is closed.
    }
  }

  function readJson(id) {
    var element = document.getElementById(id);
    if (!element) {
      return null;
    }
    try {
      return JSON.parse(element.textContent);
    } catch {
      return null;
    }
  }

  // 1. Old anchors.

  var redirects = readJson("legacy-anchors");
  if (redirects && location.hash.length > 1) {
    var anchor = null;
    try {
      anchor = decodeURIComponent(location.hash.slice(1));
    } catch {
      // A malformed escape such as #%E0 is not an old anchor.
    }
    if (anchor !== null && has(redirects, anchor)) {
      var target = new URL(root + redirects[anchor], location.href);
      target.search = location.search;
      location.replace(target.href);
      return;
    }
  }

  // 2. Interface language. The build embeds the messages for the current page.

  var source = readJson("i18n-source") || {};
  var language = {
    code: document.documentElement.lang,
    dir: document.documentElement.dir,
    messages: source,
  };
  var loading = {};
  var wanted = language.code;
  var languageListeners = [];
  var picker = document.querySelector("[data-language-picker]");
  var select = picker ? picker.querySelector("select") : null;

  function formatNumber(code, number) {
    try {
      return new Intl.NumberFormat(code).format(number);
    } catch {
      return String(number);
    }
  }

  function pluralForm(code, count) {
    try {
      return new Intl.PluralRules(code).select(count);
    } catch {
      return "other";
    }
  }

  // Returns message key in the current language, or in English if the language
  // lacks it: the plural form for count, with {count} and vars filled in.
  // Returns null for an unknown key.
  function t(key, count, vars) {
    var code = language.code;
    var message = has(language.messages, key)
      ? language.messages[key]
      : undefined;
    if (message === undefined) {
      code = "en";
      message = has(source, key) ? source[key] : undefined;
    }
    if (message && typeof message === "object") {
      message = message[pluralForm(code, count)] || message.other;
    }
    if (typeof message !== "string") {
      return null;
    }
    return message.replace(/\{(\w+)\}/g, function (match, name) {
      if (name === "count" && count !== undefined) {
        return formatNumber(code, count);
      }
      return vars && has(vars, name) ? String(vars[name]) : match;
    });
  }

  function countOf(element) {
    var value = element.getAttribute("data-count");
    return value === null ? undefined : Number(value);
  }

  // Sets the text of element. A {name} placeholder becomes the child element
  // with data-slot="name", which keeps its own markup, such as a link.
  function fill(element, text) {
    var slots = {};
    Array.prototype.forEach.call(element.children, function (child) {
      var name = child.getAttribute("data-slot");
      if (name) {
        slots[name] = child;
      }
    });
    var nodes = text.split(/\{(\w+)\}/).map(function (part, i) {
      if (i % 2 === 1 && has(slots, part)) {
        return slots[part];
      }
      return document.createTextNode(i % 2 === 1 ? "{" + part + "}" : part);
    });
    element.replaceChildren.apply(element, nodes);
  }

  function markLanguage(element) {
    if (language.code === "en") {
      element.removeAttribute("lang");
      element.removeAttribute("dir");
    } else {
      element.setAttribute("lang", language.code);
      element.setAttribute("dir", language.dir);
    }
  }

  function translatePage() {
    document.querySelectorAll("[data-i18n]").forEach(function (element) {
      var text = t(element.getAttribute("data-i18n"), countOf(element));
      if (text !== null) {
        fill(element, text);
        markLanguage(element);
      }
    });
    ["placeholder", "aria-label", "title"].forEach(function (attribute) {
      var name = "data-i18n-" + attribute;
      document.querySelectorAll("[" + name + "]").forEach(function (element) {
        var text = t(element.getAttribute(name), countOf(element));
        if (text !== null) {
          element.setAttribute(attribute, text);
        }
      });
    });
    if (select) {
      select.value = language.code;
    }
    languageListeners.forEach(function (listener) {
      listener();
    });
  }

  function languageUrl(code) {
    var url = root + "lang/" + code + ".json";
    Array.prototype.forEach.call(select.options, function (option) {
      if (option.value === code && option.getAttribute("data-src")) {
        url = option.getAttribute("data-src");
      }
    });
    return url;
  }

  function loadLanguage(code) {
    if (code === "en") {
      return Promise.resolve({ dir: "ltr", messages: source });
    }
    if (!loading[code]) {
      var url = languageUrl(code);
      loading[code] = fetch(url)
        .then(function (response) {
          if (!response.ok) {
            throw new Error(url + ": HTTP " + response.status);
          }
          return response.json();
        })
        .catch(function (error) {
          delete loading[code];
          throw error;
        });
    }
    return loading[code];
  }

  function setLanguage(code) {
    var alternate = document.querySelector('link[hreflang="' + code + '"]');
    if (alternate) {
      var url = new URL(alternate.href);
      url.search = location.search;
      url.hash = location.hash;
      // English has no path prefix. If storage is blocked, make the choice
      // explicit so the browser preference doesn't immediately redirect back.
      if (code === "en" && storageGet("lang") !== "en") {
        url.searchParams.set("lang", "en");
      } else if (url.searchParams.get("lang") === "en") {
        url.searchParams.delete("lang");
      }
      location.replace(url.href);
      return;
    }
    // GitHub Pages serves one 404.html at any missing URL. Keep that URL intact.
    wanted = code;
    loadLanguage(code)
      .then(function (data) {
        if (wanted !== code) {
          return; // A later choice replaced this one.
        }
        language = {
          code: code,
          dir: data.dir === "rtl" ? "rtl" : "ltr",
          messages: data.messages || {},
        };
        translatePage();
      })
      .catch(function (error) {
        if (wanted === code) select.value = language.code;
        console.warn("Cannot load language " + code, error);
      });
  }

  // Returns the code in available that best matches a BCP 47 tag, or null.
  // Chinese is matched by script: zh-TW, zh-HK, zh-MO, and zh-Hant are
  // Traditional; other Chinese tags are Simplified.
  function matchLanguage(tag, available) {
    var lower = String(tag).toLowerCase();
    var exact = available.filter(function (code) {
      return code.toLowerCase() === lower;
    });
    if (exact.length) {
      return exact[0];
    }
    var parts = lower.split("-");
    var base = parts[0] === "tl" ? "fil" : parts[0];
    if (base === "zh") {
      var traditional =
        parts.indexOf("hant") !== -1 ||
        (parts.indexOf("hans") === -1 &&
          parts.some(function (part) {
            return part === "tw" || part === "hk" || part === "mo";
          }));
      var chinese = traditional ? "zh-TW" : "zh-CN";
      return available.indexOf(chinese) !== -1 ? chinese : null;
    }
    var matches = available.filter(function (code) {
      return code.split("-")[0] === base;
    });
    return matches.length ? matches[0] : null;
  }

  // On unprefixed URLs, prefer an explicit choice, then the browser's languages.
  function preferredLanguage(available) {
    if (new URL(location.href).searchParams.get("lang") === "en") {
      return "en";
    }
    var saved = storageGet("lang");
    if (saved && available.indexOf(saved) !== -1) {
      return saved;
    }
    var tags =
      navigator.languages && navigator.languages.length
        ? navigator.languages
        : [navigator.language || "en"];
    for (var i = 0; i < tags.length; i++) {
      var match = matchLanguage(tags[i], available);
      if (match) {
        return match;
      }
    }
    return "en";
  }

  if (select) {
    var available = Array.prototype.map.call(select.options, function (option) {
      return option.value;
    });
    picker.hidden = false;
    // A link to a particular translation wins over browser and saved preferences.
    if (language.code === "en") {
      var initial = preferredLanguage(available);
      if (initial !== "en") setLanguage(initial);
    }
    select.addEventListener("change", function () {
      var code = select.value;
      storageSet("lang", code);
      setLanguage(code);
    });
  }

  // 3. Theme. A script in <head> applies the saved theme before the page renders.

  var toggle = document.querySelector("[data-theme-toggle]");
  var darkQuery = window.matchMedia
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : null;

  function isDark() {
    var theme = document.documentElement.getAttribute("data-theme");
    if (theme === "dark" || theme === "light") {
      return theme === "dark";
    }
    return Boolean(darkQuery && darkQuery.matches);
  }

  function syncToggle() {
    toggle.setAttribute("aria-pressed", isDark() ? "true" : "false");
  }

  if (toggle) {
    toggle.hidden = false;
    syncToggle();
    toggle.addEventListener("click", function () {
      var theme = isDark() ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", theme);
      storageSet("theme", theme);
      syncToggle();
    });
    if (darkQuery && darkQuery.addEventListener) {
      darkQuery.addEventListener("change", syncToggle);
    }
  }

  // 4. Copy buttons, for list items that start with a code value and for code blocks.

  function copyButton(text) {
    var button = document.createElement("button");
    var timer = null;
    button.type = "button";
    button.className = "copy-button";
    button.setAttribute("data-i18n", "copy");
    button.textContent = t("copy");
    markLanguage(button);
    button.addEventListener("click", function () {
      navigator.clipboard.writeText(text).then(
        function () {
          button.textContent = t("copied");
          clearTimeout(timer);
          timer = setTimeout(function () {
            button.textContent = t("copy");
          }, 2000);
        },
        function () {
          // Copying was blocked; the value can still be selected by hand.
        },
      );
    });
    return button;
  }

  // Returns the first child of node that is not whitespace between tags.
  function firstContent(node) {
    var child = node.firstChild;
    while (child && child.nodeType === 3 && !child.nodeValue.trim()) {
      child = child.nextSibling;
    }
    return child;
  }

  if (navigator.clipboard && window.isSecureContext) {
    document.querySelectorAll(".markdown li").forEach(function (item) {
      var first = firstContent(item);
      // Items of a list with blank lines between them are wrapped in <p>.
      if (first && first.nodeName === "P") {
        first = firstContent(first);
      }
      if (first && first.nodeName === "CODE") {
        first.after(copyButton(first.textContent));
      }
    });
    document.querySelectorAll(".markdown pre").forEach(function (block) {
      // Without the final newline, a pasted command does not run on its own.
      block.append(copyButton(block.textContent.replace(/\n$/, "")));
    });
  }

  // 5. Search.

  function setupSearch(box) {
    var input = box.querySelector("input");
    var panel = box.querySelector(".search-results");
    var status = panel.querySelector(".search-status");
    var list = panel.querySelector("ul");
    var MAX_RESULTS = 30;
    var index = null;
    box.hidden = false;

    function load() {
      if (!index) {
        index = fetch(box.getAttribute("data-src"))
          .then(function (response) {
            if (!response.ok) {
              throw new Error("search.json: HTTP " + response.status);
            }
            return response.json();
          })
          .then(function (data) {
            data.entries.forEach(function (entry) {
              var page = data.pages[entry.page];
              entry.haystack = [
                entry.name,
                entry.description,
                entry.group,
                page.title,
              ]
                .join(" ")
                .toLowerCase();
            });
            return data;
          })
          .catch(function (error) {
            index = null;
            throw error;
          });
      }
      return index;
    }

    function resolve(url) {
      return /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : root + url;
    }

    function rank(entry, query) {
      var name = entry.name.toLowerCase();
      if (name === query) return 0;
      if (name.indexOf(query) === 0) return 1;
      if (name.indexOf(query) !== -1) return 2;
      return 3;
    }

    function element(tag, className, text) {
      var node = document.createElement(tag);
      node.className = className;
      node.textContent = text;
      return node;
    }

    function setStatus(text) {
      status.textContent = text;
      markLanguage(status);
    }

    function show(data, query, typed) {
      var terms = query.split(/\s+/);
      var matches = data.entries
        .filter(function (entry) {
          return terms.every(function (term) {
            return entry.haystack.indexOf(term) !== -1;
          });
        })
        .map(function (entry, order) {
          return { entry: entry, rank: rank(entry, query), order: order };
        })
        .sort(function (a, b) {
          return a.rank - b.rank || a.order - b.order;
        });

      list.replaceChildren();
      matches.slice(0, MAX_RESULTS).forEach(function (match) {
        var entry = match.entry;
        var page = data.pages[entry.page];
        var item = document.createElement("li");
        var link = element("a", "result-link", "");
        link.href = resolve(entry.url);
        link.append(element("span", "result-name", entry.name));
        if (entry.description) {
          link.append(element("span", "result-desc", entry.description));
        }
        var where = element(
          "a",
          "result-page",
          page.title + (entry.group ? " › " + entry.group : ""),
        );
        where.href =
          root + page.slug + "/" + (entry.anchor ? "#" + entry.anchor : "");
        item.append(link, where);
        list.append(item);
      });

      if (!matches.length) {
        setStatus(t("searchNoMatches", undefined, { query: typed }));
      } else if (matches.length > MAX_RESULTS) {
        setStatus(
          t("searchMatches", matches.length) +
            " " +
            t("searchShowingFirst", undefined, {
              max: formatNumber(language.code, MAX_RESULTS),
            }),
        );
      } else {
        setStatus(t("searchMatches", matches.length));
      }
      panel.hidden = false;
    }

    function hide() {
      panel.hidden = true;
    }

    function update() {
      var typed = input.value.trim();
      var query = typed.toLowerCase();
      if (!query) {
        hide();
        return;
      }
      load().then(
        function (data) {
          if (input.value.trim().toLowerCase() === query) {
            show(data, query, typed);
          }
        },
        function () {
          list.replaceChildren();
          setStatus(t("searchUnavailable"));
          panel.hidden = false;
        },
      );
    }

    languageListeners.push(function () {
      if (!panel.hidden) {
        update();
      }
    });
    input.addEventListener("focus", function () {
      load().catch(function () {});
      if (input.value.trim()) {
        update();
      }
    });
    input.addEventListener("input", update);
    input.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        input.value = "";
        hide();
      }
    });
    document.addEventListener("keydown", function (event) {
      var typing =
        /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName) ||
        event.target.isContentEditable;
      if (
        event.key === "/" &&
        !typing &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      ) {
        event.preventDefault();
        input.focus();
      }
    });
    document.addEventListener("click", function (event) {
      if (!box.contains(event.target)) {
        hide();
      }
    });

    var query = window.URLSearchParams
      ? new URLSearchParams(location.search).get("q")
      : null;
    if (query && query.trim()) {
      input.value = query;
      update();
    }
  }

  var searchBox = document.querySelector("[data-search]");
  if (searchBox && window.fetch) {
    setupSearch(searchBox);
  }
})();

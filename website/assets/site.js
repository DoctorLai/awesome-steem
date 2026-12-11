// Awesome Steem site script. The site works without it; it adds two things:
// 1. Redirects anchors of the old single-page site (e.g. /#swap-tools) to their new pages.
// 2. Searches every entry, using search.json written by website/build.mjs.
(function () {
  "use strict";

  var root = document.documentElement.getAttribute("data-root") || "./";

  var legacy = document.getElementById("legacy-anchors");
  if (legacy && location.hash.length > 1) {
    var redirects = JSON.parse(legacy.textContent);
    var target = redirects[decodeURIComponent(location.hash.slice(1))];
    if (target) {
      location.replace(root + target);
      return;
    }
  }

  var box = document.querySelector("[data-search]");
  if (!box || !window.fetch) {
    return;
  }
  var input = box.querySelector("input");
  var panel = box.querySelector(".search-results");
  var status = panel.querySelector(".search-status");
  var list = panel.querySelector("ul");
  var MAX_RESULTS = 30;
  var index = null;
  box.hidden = false;

  function load() {
    if (!index) {
      index = fetch(root + "search.json")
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

  function show(data, query) {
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
      status.textContent = "No entries match “" + query + "”.";
    } else if (matches.length > MAX_RESULTS) {
      status.textContent =
        matches.length + " matches; showing the first " + MAX_RESULTS + ".";
    } else {
      status.textContent =
        matches.length === 1 ? "1 match." : matches.length + " matches.";
    }
    panel.hidden = false;
  }

  function hide() {
    panel.hidden = true;
  }

  function update() {
    var query = input.value.trim().toLowerCase();
    if (!query) {
      hide();
      return;
    }
    load().then(
      function (data) {
        if (input.value.trim().toLowerCase() === query) {
          show(data, query);
        }
      },
      function () {
        list.replaceChildren();
        status.textContent =
          "Search is unavailable. Browse the sections instead.";
        panel.hidden = false;
      },
    );
  }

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
})();

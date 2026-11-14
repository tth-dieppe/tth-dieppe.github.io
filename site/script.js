// Fills in file sizes, download counts and release details from GitHub releases.
// The download links in index.html already point at /releases/latest/download/<file>,
// so they always serve the newest release. This script leaves those links alone (so a
// copied link stays evergreen) and only adds the sizes, counts and release date.
//
// Sizes and the date come from the latest release. Download counts are added up across
// every release by file name (following the API's pages), so they don't drop back to zero
// when a new release is published. GitHub's counts can lag by a few minutes.
//
// Everything runs after the page has loaded and never holds it up. The summary is kept in
// localStorage for CACHE_MINUTES, so reloads draw the numbers at once without calling the
// API (which allows 60 requests an hour per visitor). An expired summary is still shown
// straight away and then refreshed, and it is kept as a fallback if the API call fails.

(function () {
  "use strict";

  var API = "https://api.github.com/repos/tth-dieppe/tth-dieppe.github.io/releases?per_page=100";
  var MAX_PAGES = 10; // 1,000 releases; a safety stop, not a real limit
  var CACHE_KEY = "tth-releases";
  var CACHE_MINUTES = 10;

  function formatSize(bytes) {
    if (bytes >= 100e6) return Math.round(bytes / 1e6) + " MB";
    if (bytes >= 1e6) return (bytes / 1e6).toFixed(1) + " MB";
    return Math.max(1, Math.round(bytes / 1e3)) + " KB";
  }

  function formatDate(iso) {
    try {
      return new Date(iso).toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" });
    } catch (e) {
      return iso.slice(0, 10);
    }
  }

  function formatCount(n) {
    return n.toLocaleString("en-CA") + (n === 1 ? " download" : " downloads");
  }

  // --- Cache (per visitor, in this browser only) ---

  function readCache() {
    try {
      var data = JSON.parse(localStorage.getItem(CACHE_KEY));
      return data && data.summary ? data : null;
    } catch (e) {
      return null;
    }
  }

  function writeCache(summary) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ saved: Date.now(), summary: summary }));
    } catch (e) { /* private mode or storage full: just skip caching */ }
  }

  function isFresh(cached) {
    return cached && Date.now() - cached.saved < CACHE_MINUTES * 60 * 1000;
  }

  // --- Fetching every page of releases ---

  function nextPage(response) {
    var link = response.headers.get("Link") || "";
    var match = link.match(/<([^>]+)>;\s*rel="next"/);
    return match ? match[1] : null;
  }

  function fetchAll(url, releases, pages) {
    return fetch(url, { headers: { Accept: "application/vnd.github+json" } }).then(function (r) {
      if (!r.ok) throw new Error("GitHub API " + r.status);
      var next = nextPage(r);
      return r.json().then(function (page) {
        if (!Array.isArray(page)) throw new Error("Unexpected response");
        releases = releases.concat(page);
        return next && pages < MAX_PAGES ? fetchAll(next, releases, pages + 1) : releases;
      });
    });
  }

  // Boil the release list down to what the page needs, so the cache stays small.
  function summarize(releases) {
    releases = releases.filter(function (r) { return !r.draft && !r.prerelease; });
    if (!releases.length) return null;
    var latest = releases[0]; // the API lists newest first

    var sizes = {};
    (latest.assets || []).forEach(function (a) { sizes[a.name] = a.size; });

    var counts = {};
    var total = 0;
    releases.forEach(function (r) {
      (r.assets || []).forEach(function (a) {
        counts[a.name] = (counts[a.name] || 0) + a.download_count;
        total += a.download_count;
      });
    });

    return {
      tag: latest.tag_name,
      date: latest.published_at,
      url: latest.html_url,
      sizes: sizes,
      counts: counts,
      total: total
    };
  }

  // --- Drawing (safe to call more than once) ---

  function apply(s) {
    document.querySelectorAll("[data-asset]").forEach(function (link) {
      var name = link.getAttribute("data-asset");
      var size = link.querySelector(".size");
      if (size && s.sizes[name]) size.textContent = formatSize(s.sizes[name]);

      var note = link.nextElementSibling;
      if (!note || !note.classList.contains("count")) note = null;
      if (s.counts[name]) {
        if (!note) {
          note = document.createElement("p");
          note.className = "count";
          link.insertAdjacentElement("afterend", note);
        }
        note.textContent = formatCount(s.counts[name]);
      } else if (note) {
        note.remove();
      }
    });

    var info = document.getElementById("release-info");
    if (info && s.url) {
      var text = "Latest release: " + formatDate(s.date) + " (" + s.tag + "). ";
      if (s.total) text += "Downloaded " + s.total.toLocaleString("en-CA") + " times so far. ";
      info.textContent = text;
      var a = document.createElement("a");
      a.href = s.url;
      a.textContent = "Release notes";
      info.appendChild(a);
    }
  }

  function start() {
    var cached = readCache();
    if (cached) apply(cached.summary);
    if (isFresh(cached) || !window.fetch) return;

    fetchAll(API, [], 1)
      .then(function (releases) {
        var summary = summarize(releases);
        if (!summary) return;
        writeCache(summary);
        apply(summary);
      })
      .catch(function () { /* keep whatever is shown; the links still work */ });
  }

  // Wait until the page has finished loading so the API calls never compete with it.
  if (document.readyState === "complete") start();
  else window.addEventListener("load", start);
})();

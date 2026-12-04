/* Runs first on every page of the site.
   1. Picks the light or the dark colours before anything is drawn.
   2. Loads the script files that js/manifest.js lists and runs them in that order.
   Nothing here knows about chess: the app's own code is in those files. */
(function () {
  "use strict";

  // The same choice applyTheme() makes in core/telegram.js, made here so the page never shows the wrong colours first:
  // what the visitor picked with the theme button, else what Telegram says when the app is open inside it, else the device.
  var tg = null;
  try {
    tg = (window.Telegram && window.Telegram.WebApp) || null;
    var saved = null; try { saved = JSON.parse(localStorage.getItem("ca:theme")); } catch (e) {}
    var dark = saved === "dark" || saved === "light" ? saved === "dark" : tg && tg.initData && tg.colorScheme ? tg.colorScheme === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  } catch (e) {}

  /* Inside Telegram the app is shown as soon as it calls ready(). core/telegram.js calls it while it loads, and
     when the app was a single file the first screen was drawn in the same breath. To keep it that way the call
     is held back here until the last file has run, or until the visitor has to be told that a file is missing. */
  var realReady = null, readyCalled = false;
  try {
    if (tg && typeof tg.ready === "function") {
      realReady = tg.ready;
      tg.ready = function () { readyCalled = true; };
    }
  } catch (e) {}
  function sayReady(anyway) {
    if (!realReady) return;
    var ready = realReady;
    realReady = null;
    try { tg.ready = ready; if (readyCalled || anyway) ready.call(tg); } catch (e) {}
  }

  var head = document.head, me = document.currentScript;
  var folder = me ? me.src.split("?")[0].replace(/[^\/]*$/, "") : "js/";      // the js/ folder, wherever the page itself is
  var site = folder.replace(/js\/$/, "");                                      // the folder the site starts from
  window.SITE_ROOT = site;                                                     // pages in a section's folder build their links and file addresses from it

  function whenRead(go) {                    // once the page's own HTML has been read
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go);
    else go();
  }
  // Shown when a file could not be fetched even after asking for it again.
  function failed() {
    whenRead(function () {
      if (document.getElementById("loadfail")) return;
      var box = document.createElement("div"), again = document.createElement("button");
      box.id = "loadfail"; box.className = "note err warnbar"; box.setAttribute("role", "alert");
      box.textContent = "Part of the app did not load. Check your connection and try again.";
      again.className = "link"; again.textContent = "Reload";
      again.onclick = function () { location.reload(); };
      box.appendChild(again);
      document.body.appendChild(box);
      sayReady(true);
    });
  }
  if (typeof SITE_FILES === "undefined") return failed();      // js/manifest.js itself did not arrive

  var stamp = "?v=" + encodeURIComponent(SITE_VERSION);
  var files = SITE_FILES.concat([SITE_START]);
  function address(file, tries) { return folder + file + stamp + (tries ? "&retry=" + tries : ""); }

  // Run the files one after another: the next is added to the page only when the one before it has run.
  // A file that does not arrive is asked for twice more, then the visitor is told and nothing after it runs.
  function run(i, tries) {
    if (i === files.length) return sayReady();
    var s = document.createElement("script");
    s.src = address(files[i], tries);
    s.onload = function () { run(i + 1, 0); };
    s.onerror = function () {
      head.removeChild(s);
      if (tries < 2) setTimeout(function () { run(i, tries + 1); }, 600 * (tries + 1));
      else failed();
    };
    head.appendChild(s);
  }

  /* Did this stylesheet fail to arrive? Only the site's own are looked at: the page works without the fonts.
     A browser keeps an empty stylesheet for a file the server did not have, and one it will not let a script
     read for a download that broke off. (For a page opened straight from disk it never lets a script read one.) */
  function lost(l) {
    if (l.href.indexOf(site) !== 0) return false;
    if (!l.sheet) return true;
    try { return !l.sheet.cssRules.length; } catch (e) { return location.protocol !== "file:"; }
  }
  // A stylesheet that did not arrive is asked for once more; the scripts wait for it.
  function styles(then) {
    var again = [].filter.call(document.querySelectorAll('link[rel="stylesheet"]'), lost);
    var left = again.length;
    if (!left) return then();
    again.forEach(function (old) {
      var l = document.createElement("link");
      l.rel = "stylesheet"; l.href = old.href + (old.href.indexOf("?") < 0 ? "?" : "&") + "retry=1";
      l.onload = function () { if (--left === 0) then(); };
      l.onerror = failed;
      old.parentNode.replaceChild(l, old);
    });
  }

  // Ask for every file at once, so they download side by side while each waits for its turn to run.
  try {
    if (document.createElement("link").relList.supports("preload")) files.forEach(function (file) {
      var l = document.createElement("link");
      l.rel = "preload"; l.as = "script"; l.href = address(file, 0);
      head.appendChild(l);
    });
  } catch (e) {}
  // The first file is added while the page is still being read in, and each next one as the one before it finishes,
  // so the browser counts the page as loading until the last file has run.
  whenRead(function () { styles(function () { run(0, 0); }); });
})();

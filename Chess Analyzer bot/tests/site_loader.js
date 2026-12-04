/* Runs the site's loader (js/site.js) outside a browser, for the tests in test_site_files.py.

   Usage:  node site_loader.js <the site's folder>      a JSON list of cases on standard input, a JSON list of answers on standard output

   The loader gets a stand-in page: a clock that only moves from one planned event to the next, and requests
   that arrive late or fail, as the case asks. A case may set:
     dark: true            the device asks for dark colours
     telegram: "dark"      Telegram is there and reports this colour scheme ("" = there, but reports nothing)
     inside: true          the page really is open inside Telegram (outside it Telegram's script is there too, but has no launch data)
     saved: "dark"         the visitor picked this theme with the theme button
     dom: 50               the page's own HTML is read 50 ms after the loader starts (default: already read)
     slow: { file: ms }    that file takes this long to arrive (default 1 ms)
     fail: { file: n }     the first n requests to run that file fail ("always" = every one)
     preload: false        the browser cannot fetch files ahead of running them
     noList: true          js/manifest.js did not arrive
     styles: [{ href, lost }]   the page's stylesheets; lost = it did not arrive: true (the server did not have it),
                           "unread" (the download broke off) or "none" (the browser kept nothing at all)
     protocol: "file:"     the page was opened straight from disk (default "https:")
     styleFails: true      a stylesheet asked for again fails again
   The answer has the colours picked, what the visitor was told, and a list of everything that happened in order:
     ask (a file fetched ahead), add (a file added to the page to run), run, lost (it failed), style, dom,
     ready (Telegram was really told the app is ready), told (the visitor was told a file is missing).
   As the real app does, the stand-in calls Telegram's ready() when core/telegram.js runs. */
"use strict";
var fs = require("fs"), path = require("path"), vm = require("vm");

var site = process.argv[2];
var LIST = fs.readFileSync(path.join(site, "js", "manifest.js"), "utf8");
var LOADER = fs.readFileSync(path.join(site, "js", "site.js"), "utf8");
var HOME = "https://chess.test/app/";

function play(c) {
  var now = 0, queue = [], order = 0, log = [], failed = {}, arrives = {}, told = null, ready = !c.dom, waiting = [];
  function later(ms, fn) { queue.push({ at: now + ms, n: order++, fn: fn }); }
  function fileOf(address) { return address.replace(HOME + "js/", "").replace(/\?.*$/, ""); }
  function note(what, address) {
    if (log.length > 5000) throw new Error("the loader does not stop: over " + log.length + " steps");
    log.push({ t: now, what: what, file: address ? fileOf(address) : "", address: address || "" });
  }
  function fails(address) {                     // does this request to run a file fail?
    var file = fileOf(address), plan = (c.fail || {})[file];
    if (!plan) return false;
    failed[file] = (failed[file] || 0) + 1;
    return plan === "always" || failed[file] <= plan;
  }
  function element(tag) {
    var el = { tag: tag, parentNode: null, kids: [],
      setAttribute: function (k, v) { el[k] = v; },
      appendChild: function (kid) { kid.parentNode = el; el.kids.push(kid); return kid; },
      relList: { supports: function (what) { return what === "preload" && c.preload !== false; } } };
    return el;
  }
  var telegram = c.telegram === undefined ? null : { colorScheme: c.telegram, initData: c.inside ? "launch-data" : "", ready: function () { note("ready"); } };
  var realReady = telegram && telegram.ready;
  var head = {
    appendChild: function (el) {
      el.parentNode = head;
      var file = fileOf(el.href || el.src || "");
      if (el.tag === "link" && el.rel === "preload") {
        note("ask", el.href);
        arrives[el.href] = now + ((c.slow || {})[file] || 1);
      } else if (el.tag === "script") {
        note("add", el.src);
        // a file fetched ahead is not fetched again: it runs when that first request has arrived
        var at = arrives[el.src] === undefined ? now + ((c.slow || {})[file] || 1) : Math.max(now + 1, arrives[el.src]);
        later(at - now, function () {
          if (fails(el.src)) { note("lost", el.src); return el.onerror(); }
          note("run", el.src);
          if (file === "core/telegram.js" && telegram) telegram.ready();
          el.onload();
        });
      }
      return el;
    },
    removeChild: function (el) { el.parentNode = null; return el; }
  };
  var sheets = (c.styles || []).map(function (s) {
    var l = element("link");
    l.rel = "stylesheet"; l.href = s.href;
    // what browsers really keep: a stylesheet with rules; an empty one for a file the server did not have;
    // one that may not be read for a download that broke off (and always, for a page opened from disk); or nothing
    l.sheet = s.lost === "none" ? null : s.lost === "unread" || c.protocol === "file:" ? { get cssRules() { throw new Error("SecurityError"); } } : { cssRules: s.lost ? [] : [{}] };
    l.parentNode = { replaceChild: function (fresh) {
      note("style", fresh.href);
      later(1, function () { (c.styleFails ? fresh.onerror : fresh.onload)(); });
    } };
    return l;
  });
  var doc = {
    head: head, currentScript: { src: HOME + "js/site.js?v=whatever" }, documentElement: { dataset: {} },
    get readyState() { return ready ? "interactive" : "loading"; },
    addEventListener: function (name, fn) { if (name === "DOMContentLoaded") waiting.push(fn); },
    createElement: element,
    getElementById: function (id) { return told && told.id === id ? told : null; },
    querySelectorAll: function (what) { return what === 'link[rel="stylesheet"]' ? sheets : []; },
    body: { appendChild: function (el) { if (el.id === "loadfail") { told = el; note("told"); } return el; } }
  };
  var box = { document: doc, setTimeout: function (fn, ms) { later(ms || 0, fn); }, location: { protocol: c.protocol || "https:", reload: function () { note("reload"); } },
    matchMedia: function (q) { return { matches: q === "(prefers-color-scheme: dark)" && !!c.dark }; } };
  if (telegram) box.Telegram = { WebApp: telegram };
  box.localStorage = { getItem: function (key) { return key === "ca:theme" && c.saved ? JSON.stringify(c.saved) : null; } };
  box.window = box;
  vm.createContext(box);
  if (c.dom) later(c.dom, function () { ready = true; note("dom"); waiting.forEach(function (fn) { fn(); }); });
  if (!c.noList) vm.runInContext(LIST, box, { filename: "manifest.js" });
  vm.runInContext(LOADER, box, { filename: "site.js" });
  while (queue.length) {                        // let the planned events happen, earliest first
    queue.sort(function (a, b) { return a.at - b.at || a.n - b.n; });
    var next = queue.shift();
    now = next.at;
    next.fn();
  }
  var button = told && told.kids[0];
  if (button && button.onclick) button.onclick();
  return { theme: doc.documentElement.dataset.theme || "", log: log, told: told ? { text: told.textContent, role: told.role, button: button ? button.textContent : "" } : null,
    reloads: log.filter(function (e) { return e.what === "reload"; }).length, readyIsBack: !telegram || telegram.ready === realReady };
}

var cases = JSON.parse(fs.readFileSync(0, "utf8"));
process.stdout.write(JSON.stringify(cases.map(play)));

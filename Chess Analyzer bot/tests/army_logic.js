/* Runs the piece armies and the capture effects outside a browser, for the tests in test_piece_armies.py.

   Usage:  node army_logic.js <the site's folder>      a JSON job on standard input, JSON results on standard output

   Why this file exists beside app_logic.js. That runner calls one function of the page with JSON and reads
   one JSON answer back (job.calls). The armies and their effects need more than that can say:
     - a theme's files live in themes/, outside js/, so the list in js/manifest.js never loads them;
     - an ability is a function (its run), and a function cannot be sent as JSON;
     - an effect is played frame by frame, with the time of each frame given by hand;
     - a scar is drawn on a canvas, and the stand-in canvas remembers nothing of what was drawn on it;
     - some answers are in variables (ARMIES, state.armyW, what was saved), not in functions;
     - what the device has saved must be there before the files load, to see how a saved choice is read.

   The page is the same stand-in as in app_logic.js (no screen, no network, an object that answers every
   question with itself) and the site's files are loaded the same way, in the order js/manifest.js lists them.

   The job:
     saved: { key: value }      what the device remembers before the files load (stored the way the app stores it)
     steps: [ step, ... ]       done in order on one page; the answers come back in the same order
   The steps:
     ["call", name, arg, ...]                  one of the page's top-level functions
     ["read", "a line of JavaScript"]          its value on the page: a variable, or a few calls in a row
     ["theme", "file", ...]                    run files from themes/ (names start there); says which were there,
                                               which armies they listed and described, and the abilities they gave
     ["abilities", army, key, [spec, ...]]     give an army abilities that note down what happens (see fakeAbility)
     ["frames", first, every, count]           vfxStep at first, first + every, ...: what the engine said each time
     ["finish", first, every, most]            vfxStep until it says nothing is left, `most` frames at the most
     ["log"]                                   what the abilities noted since this was last asked
     ["decal", kind, x, y, size, seed, alpha, options]      draw a scar on a canvas that remembers
   Needs only Node itself: no packages. */
"use strict";
var fs = require("fs"), path = require("path"), vm = require("vm");

var site = process.argv[2], listed = {}, job = JSON.parse(fs.readFileSync(0, "utf8"));
vm.runInNewContext(fs.readFileSync(path.join(site, "js", "manifest.js"), "utf8"), listed, { filename: "manifest.js" });
if (!Array.isArray(listed.SITE_FILES) || !listed.SITE_FILES.length || !listed.SITE_START) throw new Error("js/manifest.js does not list the site's files");

// The stand-in for everything the page asks of the browser, as in app_logic.js.
function blank() {
  var f = function () {};
  var p = new Proxy(f, {
    get: function (t, k) {
      if (k === Symbol.toPrimitive) return function () { return ""; };
      if (k === "toString" || k === "valueOf") return function () { return ""; };
      if (k === "length") return 0;
      if (k === "then") return undefined;                 // not a promise
      if (k in t) return t[k];
      return p;
    },
    set: function (t, k, v) { t[k] = v; return true; },
    apply: function () { return p; },
    construct: function () { return p; }
  });
  return p;
}
var saved = {};
Object.keys(job.saved || {}).forEach(function (k) { saved["ca:" + k] = JSON.stringify(job.saved[k]); });
var box = {
  console: console, setTimeout: setTimeout, clearTimeout: clearTimeout, setInterval: function () { return 0; }, clearInterval: function () {},
  localStorage: {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(saved, k) ? saved[k] : null; },
    setItem: function (k, v) { saved[k] = String(v); }, removeItem: function (k) { delete saved[k]; },
    key: function (i) { return Object.keys(saved)[i] || null; }, get length() { return Object.keys(saved).length; }
  },
  document: blank(), navigator: { userAgent: "node", onLine: false }, location: { search: "", hash: "", href: "http://localhost/", pathname: "/" },
  history: blank(), fetch: function () { return Promise.reject(new Error("no network in tests")); },
  requestAnimationFrame: function () { return 0; }, cancelAnimationFrame: function () {}, matchMedia: function () { return { matches: false, addEventListener: function () {}, addListener: function () {} }; },
  addEventListener: function () {}, removeEventListener: function () {}, scrollTo: function () {}, innerWidth: 400, innerHeight: 800,
  URL: URL, URLSearchParams: URLSearchParams, performance: { now: function () { return Date.now(); } }
};
["getComputedStyle", "Blob", "Worker", "Audio", "AudioContext", "webkitAudioContext", "Image", "FileReader", "MutationObserver", "ResizeObserver",
  "IntersectionObserver", "screen", "visualViewport", "speechSynthesis", "caches", "indexedDB", "sessionStorage", "alert", "confirm", "prompt", "open", "close"]
  .forEach(function (name) { box[name] = blank(); });
box.window = box; box.self = box; box.globalThis = box;
vm.createContext(box);
listed.SITE_FILES.forEach(function (file) {       // every file except SITE_START, the one that starts the app
  vm.runInContext(fs.readFileSync(path.join(site, "js", file), "utf8"), box, { filename: file, timeout: 20000 });
});

// An answer as JSON. A row of numbers the page keeps in a typed array comes back as a plain list.
function plain(x) {
  if (x === undefined) return null;
  return JSON.parse(JSON.stringify(x, function (k, v) { return ArrayBuffer.isView(v) ? Array.prototype.slice.call(v) : v; }));
}

/* An ability that notes down what the engine does with it. The spec is an ability as a theme writes one
   (name, banner, ms, pal, decal, impact ...) without its run, and with two lists in its place:
     spans:   [[from, to, tag, does], ...]      noted on every call: the share u it was given, and the play's clock.
                                                does: "slip" (throw on every call, as a faulty ability would)
     moments: [[at, tag, does, count], ...]     noted when it fires. does: "impact" (strike now), "shake",
                                                "emit" (count sparks), "slip" (throw, as a faulty ability would) */
var notes = [];
function fakeAbility(spec) {
  var ab = {}, k;
  for (k in spec) if (k !== "spans" && k !== "moments") ab[k] = spec[k];
  ab.run = function (fx) {
    notes.push({ what: "run", name: spec.name, side: fx.side, role: fx.role, slot: fx.slot, from: fx.from, to: fx.to, at: fx.at, dir: fx.dir, ang: fx.ang, dist: fx.dist,
      elite: fx.elite, reduced: fx.reduced, dur: fx.dur, q: fx.q, n10: fx.n(10), pal: fx.pal, victim: fx.victim });
    (spec.spans || []).forEach(function (s) {
      fx.span(s[0], s[1], function (u) {
        notes.push({ what: "span", name: spec.name, tag: s[2], u: u, t: fx.t, p: fx.p, dt: fx.dt, now: fx.now });
        if (s[3] === "slip") throw new Error("a slip in the span");
      });
    });
    (spec.moments || []).forEach(function (m) {
      fx.at2(m[0], function () {
        var note = { what: "moment", name: spec.name, tag: m[1], t: fx.t, p: fx.p, now: fx.now, impacts: box.vfxStats().impacts };
        notes.push(note);
        if (m[2] === "impact") fx.impact();
        else if (m[2] === "shake") fx.shake(8);
        else if (m[2] === "emit") note.made = fx.emit("spark", fx.at.x, fx.at.y, m[3] || 10, { life: [200, 200] });
        else if (m[2] === "slip") throw new Error("a slip in the ability");
      });
    });
  };
  return ab;
}

/* A canvas that remembers. Every call is noted by name; of the shapes it also keeps how far from (cx, cy)
   they reach. A curve is walked along, not judged by its handles: a handle may lie outside a shape that
   stays inside. */
function memoryCanvas(cx, cy) {
  var ops = [], far = 0, at = [cx, cy], own = { globalAlpha: 1, globalCompositeOperation: "source-over", fillStyle: "#000000", strokeStyle: "#000000", lineWidth: 1 };
  var see = function (x, y) { var d = Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy)); if (!(d <= far)) far = d; at = [x, y]; };
  var shapes = {
    moveTo: function (x, y) { see(x, y); },
    lineTo: function (x, y) { see(x, y); },
    rect: function (x, y, w, h) { see(x, y); see(x + w, y); see(x + w, y + h); see(x, y + h); see(x, y); },
    quadraticCurveTo: function (hx, hy, x, y) {
      var a = at, i, t;
      for (i = 1; i <= 16; i++) { t = i / 16; see((1 - t) * (1 - t) * a[0] + 2 * t * (1 - t) * hx + t * t * x, (1 - t) * (1 - t) * a[1] + 2 * t * (1 - t) * hy + t * t * y); }
    },
    bezierCurveTo: function (h1x, h1y, h2x, h2y, x, y) {
      var a = at, i, t, s;
      for (i = 1; i <= 24; i++) {
        t = i / 24; s = 1 - t;
        see(s * s * s * a[0] + 3 * s * s * t * h1x + 3 * s * t * t * h2x + t * t * t * x, s * s * s * a[1] + 3 * s * s * t * h1y + 3 * s * t * t * h2y + t * t * t * y);
      }
    },
    arc: function (x, y, r, a0, a1, acw) {
      var turn = a1 - a0, i;
      if (Math.abs(turn) >= 2 * Math.PI) turn = 2 * Math.PI;
      else if (acw) { while (turn > 0) turn -= 2 * Math.PI; }
      else { while (turn < 0) turn += 2 * Math.PI; }
      for (i = 0; i <= 48; i++) see(x + Math.cos(a0 + turn * i / 48) * r, y + Math.sin(a0 + turn * i / 48) * r);
    }
  };
  shapes.fillRect = shapes.strokeRect = shapes.rect;
  var ctx = new Proxy(own, {
    get: function (t, k) {
      if (k in t || typeof k !== "string") return t[k];
      return function () {
        var args = Array.prototype.slice.call(arguments);
        ops.push(k === "fill" ? [k, t.fillStyle, t.globalAlpha] : [k].concat(args));
        if (shapes[k]) shapes[k].apply(null, args);
      };
    }
  });
  return { ctx: ctx, ops: ops, far: function () { return far; } };
}
function digest(text) { var h = 2166136261, i; for (i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619); return (h >>> 0).toString(16); }

var STEPS = {
  call: function (s) { return box[s[1]].apply(null, s.slice(2)); },
  read: function (s) { return vm.runInContext(s[1], box, { filename: "read" }); },
  theme: function (s) {
    var out = { ran: [], missing: [], lists: [], armies: [], abilities: [] }, keep = {};
    // listen in on what the files tell the app, and hand every word on to the app itself
    ["armyList", "registerArmy", "vfxAbilities"].forEach(function (name) {
      keep[name] = box[name];
      box[name] = function (a, b, c) {
        if (name === "armyList") out.lists.push(plain(a));
        else if (name === "registerArmy") out.armies.push(a && a.id);
        else out.abilities.push({ army: a, key: b, list: (Array.isArray(c) ? c : []).map(function (ab) {
          return { name: ab.name, banner: ab.banner, ms: ab.ms, pal: plain(ab.pal), decal: ab.decal === undefined ? "(not given)" : ab.decal, impact: plain(ab.impact), run: typeof ab.run };
        }) });
        return keep[name].apply(this, arguments);
      };
    });
    try {
      s.slice(1).forEach(function (file) {
        var full = path.join(site, "themes", file);
        if (!fs.existsSync(full)) { out.missing.push(file); return; }
        vm.runInContext(fs.readFileSync(full, "utf8"), box, { filename: "themes/" + file, timeout: 20000 });
        out.ran.push(file);
      });
    } finally { Object.keys(keep).forEach(function (name) { box[name] = keep[name]; }); }
    return out;
  },
  abilities: function (s) { box.vfxAbilities(s[1], s[2], s[3].map(fakeAbility)); return s[3].length; },
  frames: function (s) {
    var out = [], i, now, alive, st;
    for (i = 0; i < s[3]; i++) { now = s[1] + s[2] * i; alive = box.vfxStep(now); st = plain(box.vfxStats()); st.now = now; st.alive = alive; out.push(st); }
    return out;
  },
  finish: function (s) {
    var n = 0, now = s[1], alive = true;
    while (alive && n < s[3]) { now = s[1] + s[2] * n; alive = box.vfxStep(now); n++; }
    return { frames: n, now: now, done: !alive, stats: box.vfxStats() };
  },
  log: function () { var out = notes; notes = []; return out; },
  decal: function (s) {
    var m = memoryCanvas(s[2], s[3]);
    box.vfxDecal(m.ctx, s[1], s[2], s[3], s[4], s[5], s[6], s[7]);
    return { ops: m.ops.length, calls: m.ops.map(function (o) { return o[0]; }).filter(function (name, i, all) { return all.indexOf(name) === i; }).sort(),
      fills: m.ops.filter(function (o) { return o[0] === "fill"; }).length, far: m.far(), alpha: m.ctx.globalAlpha, sig: digest(JSON.stringify(m.ops)) };
  }
};

var answers = (job.steps || []).map(function (s) {
  if (!Array.isArray(s) || !STEPS.hasOwnProperty(s[0])) throw new Error("no such step: " + JSON.stringify(s));
  return plain(STEPS[s[0]](s));
});
process.stdout.write(JSON.stringify(answers));

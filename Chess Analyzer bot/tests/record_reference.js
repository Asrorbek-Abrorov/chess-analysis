/* Records what the site's own engine says about every position of the reference games, so that the page's
   analysis of them can be run again in the tests without an engine (tests/test_reference_labels.py).

   Usage:  node record_reference.js <the site's folder> [reference_games.json]

   Run it by hand after changing how much the engine is asked (SEARCH_NODES) or after adding a game to the
   file; it takes a few minutes. The app's own code does the asking and the reading: the site's script files
   are loaded as in app_logic.js, and the engine file the site ships runs under Node in place of a web worker.
   For every position the page searches (one with a choice; the last one unless the game ended on the board),
   three answers are kept:
     a   the first look (one line)        b   the closer look (one line)        c   the closer look with two lines
   Needs only Node itself: no packages, no network. */
"use strict";
var fs = require("fs"), os = require("os"), path = require("path"), vm = require("vm"), child = require("child_process");

var site = path.resolve(process.argv[2]), file = process.argv[3] || path.join(__dirname, "reference_games.json");
var ENGINE = "stockfish-19-lite-single.js", PV = 6;       // moves of a line that are kept
var listed = {};
vm.runInNewContext(fs.readFileSync(path.join(site, "js", "manifest.js"), "utf8"), listed, { filename: "manifest.js" });

function blank() {                    // answers every question the page asks of the browser with itself (see app_logic.js)
  var f = function () {};
  var p = new Proxy(f, {
    get: function (t, k) {
      if (k === Symbol.toPrimitive) return function () { return ""; };
      if (k === "toString" || k === "valueOf") return function () { return ""; };
      if (k === "length") return 0;
      if (k === "then") return undefined;
      if (k in t) return t[k];
      return p;
    },
    set: function (t, k, v) { t[k] = v; return true; },
    apply: function () { return p; },
    construct: function () { return p; }
  });
  return p;
}
// The engine file, run by Node, behind the few things the page asks of a web worker.
function EngineWorker() {
  var w = this, rest = "";
  w.proc = child.spawn(process.execPath, [path.join(site, ENGINE)], { cwd: site, stdio: ["pipe", "pipe", "ignore"] });
  w.proc.stdout.on("data", function (chunk) {
    var lines = (rest + chunk).split(/\r?\n/);
    rest = lines.pop();
    lines.forEach(function (line) { if (w.onmessage) w.onmessage({ data: line }); });
  });
  w.proc.on("error", function () { if (w.onerror) w.onerror({}); });
  w.postMessage = function (line) { try { w.proc.stdin.write(line + "\n"); } catch (e) {} };
  w.terminate = function () { try { w.proc.kill(); } catch (e) {} };
}
var box = {
  console: console, setTimeout: setTimeout, clearTimeout: clearTimeout, setInterval: setInterval, clearInterval: clearInterval,
  localStorage: { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {}, key: function () { return null; }, length: 0 },
  document: blank(), navigator: { userAgent: "node", onLine: false, hardwareConcurrency: os.cpus().length }, location: { search: "", hash: "", href: "http://localhost/", pathname: "/" },
  history: blank(), fetch: function () { return Promise.reject(new Error("no network here")); },
  requestAnimationFrame: function () { return 0; }, cancelAnimationFrame: function () {}, matchMedia: function () { return { matches: false, addEventListener: function () {}, addListener: function () {} }; },
  addEventListener: function () {}, removeEventListener: function () {}, scrollTo: function () {}, innerWidth: 400, innerHeight: 800,
  URL: URL, URLSearchParams: URLSearchParams, performance: { now: function () { return Date.now(); } }
};
["getComputedStyle", "Blob", "Audio", "AudioContext", "webkitAudioContext", "Image", "FileReader", "MutationObserver", "ResizeObserver",
  "IntersectionObserver", "screen", "visualViewport", "speechSynthesis", "caches", "indexedDB", "sessionStorage", "alert", "confirm", "prompt", "open", "close"]
  .forEach(function (name) { box[name] = blank(); });
box.Worker = EngineWorker;
box.window = box; box.self = box; box.globalThis = box;
vm.createContext(box);
listed.SITE_FILES.forEach(function (name) {
  vm.runInContext(fs.readFileSync(path.join(site, "js", name), "utf8"), box, { filename: name, timeout: 20000 });
});

function view(r) {                    // an answer as it is kept: the score from the side to move, the start of the line, the depth
  var one = function (x) { return { cp: x.cp, mate: x.mate, pv: x.pv.slice(0, PV) }; };
  var out = one(r); out.depth = r.depth || 0;
  if (r.alts) out.alts = r.alts.map(one);
  return out;
}
async function main() {
  var data = JSON.parse(fs.readFileSync(file, "utf8")), nodes = vm.runInContext("SEARCH_NODES.normal", box);
  var looks = [["a", "nodes " + nodes[0], 1], ["b", "nodes " + nodes[1], 1], ["c", "nodes " + nodes[1], 2]];
  for (var g = 0; g < data.games.length; g++) {
    var game = data.games[g], rp = box.replay(game.pgn), answers = {}, todo = [];
    var last = rp.fens.length - 1;                    // the page looks at the last position too, unless the game ended on the board
    rp.fens.forEach(function (fen, k) { if (k === last ? !rp.over : new box.Chess(fen).moves().length > 1) { todo.push(k); answers[k] = {}; } });
    var B = await box.openBatch();
    try {
      for (var l = 0; l < looks.length; l++) {
        // shared out as the page does it: each engine gets a run of positions that follow each other
        var per = Math.ceil(todo.length / B.size) || 1, lanes = [];
        for (var lane = 0; lane * per < todo.length; lane++) lanes.push((async function (part, lane, look) {
          for (var j = 0; j < part.length; j++) answers[part[j]][look[0]] = view(await B.search(rp.fens[part[j]], look[1], look[2], lane));
        })(todo.slice(lane * per, (lane + 1) * per), lane, looks[l]));
        await Promise.all(lanes);
        process.stderr.write(game.id + " " + looks[l][0] + " (" + todo.length + " positions, " + B.size + " engines)\n");
      }
    } finally { B.close(); }
    game.answers = answers;
  }
  data.engine = { file: ENGINE, first: looks[0][1], closer: looks[1][1] };
  box.poolStop();
  fs.writeFileSync(file, JSON.stringify(data) + "\n");
}
main().then(function () { process.exit(0); }, function (e) { console.error(e && e.stack || e); try { box.poolStop(); } catch (x) {} process.exit(1); });

/* Runs pieces of the web app outside a browser, for the tests in test_app_logic.py.

   Usage:  node app_logic.js <the site's folder>      a JSON job on standard input, JSON results on standard output

   The app's script files are loaded as they are, in the order js/manifest.js lists them, with a stand-in for
   the browser (no screen, no network, no real engine). The file that starts the app is left out, so nothing
   is drawn; the functions are then called directly. Needs only Node itself: no packages. */
"use strict";
var fs = require("fs"), path = require("path"), vm = require("vm");

var site = process.argv[2], listed = {};
vm.runInNewContext(fs.readFileSync(path.join(site, "js", "manifest.js"), "utf8"), listed, { filename: "manifest.js" });
if (!Array.isArray(listed.SITE_FILES) || !listed.SITE_FILES.length || !listed.SITE_START) throw new Error("js/manifest.js does not list the site's files");

// Anything the page asks of the browser gets this: an object that can be called, read and written, and
// that answers every question with itself. As text it is empty.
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

/* The stand-in engine. bot's tests have the same one in Python (ScriptedEngine in test_app_logic.py), so
   the page and the bot can be given one game and must come to the same report.
     score: a number worked out from the position alone (pieces and side to move), from White's side
     best move: the first legal move in alphabetical order; the second line is the next one, 50 lower */
function scoreOf(fen) {
  var text = fen.split(" ").slice(0, 2).join(" "), h = 7;
  for (var i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) % 1000003;
  return h % 601 - 300;
}
function legalUci(fen) {
  return new box.Chess(fen).moves({ verbose: true }).map(function (m) { return m.from + m.to + (m.promotion || ""); }).sort();
}
var fakeEngine = {
  looks: 0,
  newGame: function () { return Promise.resolve(); },
  analyse: function (fen, ms, lines) {
    this.looks++;
    var white = fen.split(" ")[1] === "w", cp = scoreOf(fen) * (white ? 1 : -1), moves = legalUci(fen);
    var out = { cp: cp, mate: null, pv: moves.slice(0, 1) };
    if (lines > 1) out.alts = [{ cp: cp, mate: null, pv: moves.slice(0, 1) }].concat(moves[1] ? [{ cp: cp - 50, mate: null, pv: [moves[1]] }] : []);
    return Promise.resolve(out);
  }
};
box.getEngine = function () { return Promise.resolve(fakeEngine); };
var realBatch = box.openBatch;       // the real pool, for the tests of the pool itself
box.openBatch = function () {
  var B = { size: 1, cancelled: false, cancel: function () { B.cancelled = true; }, close: function () {},
    search: function (fen, go, lines) { fakeEngine.asked.push(go + (lines > 1 ? " x" + lines : "")); return fakeEngine.analyse(fen, 0, lines); } };
  return Promise.resolve(B);
};
fakeEngine.asked = [];

function plain(x) { return x === undefined ? null : JSON.parse(JSON.stringify(x)); }

async function main() {
  var job = JSON.parse(fs.readFileSync(0, "utf8")), out = {};
  out.bookSize = vm.runInContext("BOOK.length", box);
  out.constants = plain(vm.runInContext("({ BLUNDER: BLUNDER, MISTAKE: MISTAKE, INACCURACY: INACCURACY, EXCELLENT: EXCELLENT, WINNING: WINNING, RULES: RULES, KIND_CODE: KIND_CODE, RATING_CURVE: RATING_CURVE, MOVE_CLASS: Object.keys(MOVE_CLASS) })", box));
  out.classify = (job.classify || []).map(function (m) { return box.classifyMove(m); });
  // Any of the page's functions, by name: job.calls is a list of [name, arg, arg, ...]; each answer as JSON.
  out.calls = (job.calls || []).map(function (c) { return plain(box[c[0]].apply(null, c.slice(1))); });
  // which earlier move counts as the opponent's slip (its place in the list, or -1), and what counts as giving material up
  out.slips = (job.slips || []).map(function (s) { var plies = s.kinds.map(function (k) { return { kind: k, before: 50 }; }); return plies.indexOf(box.slipBefore(plies, s.i)); });
  out.sacs = (job.sacs || []).map(function (s) {
    var c = new box.Chess(s.fen), m = c.move(s.san); if (!m) return null;
    return { offers: box.offersPiece(s.fen, c.fen(), m.to), uncovers: box.uncoversPiece(s.fen, c.fen(), m.to) };
  });
  out.grades = (job.grades || []).map(function (g) { return box.gradeMove(g[0], g[1], g[2]); });
  out.classOf = (job.classOf || []).map(function (c) { return box.moveClass(c.sans, { kinds: c.kinds }, c.i); });
  out.est = (job.est || []).map(function (a) { return box.estRating(a[0], a[1], a[2]); });
  out.book = (job.book || []).map(function (sans) { var b = box.bookInfo(sans); return { n: b.n, eco: b.eco, name: b.name, last: box.isBook(sans, sans.length), first: sans.length ? box.isBook(sans, 1) : false }; });
  out.links = (job.links || []).map(function (w) { return plain(box.parseLink(w)); });
  out.kindOf = (job.kindOf || []).map(function (k) { return box.kindOf({ kinds: k }, 0); });
  out.moveClass = (job.moveClass || []).map(function (a) { return box.moveClass(a[0], { kinds: a[1] }, a[2]); });
  out.games = [];
  for (var i = 0; i < (job.games || []).length; i++) {
    var g = job.games[i];
    try { out.games.push(plain(await box.analyseGame({ id: "t" + i, pgn: g.pgn, color: g.color, ur: g.ur || 0, or: g.or || 0 }))); }
    catch (e) { out.games.push({ error: String(e && e.message || e) }); }
  }
  out.hydrated = (job.hydrate || []).map(function (h) {
    var g = { id: "h", pgn: h.pgn, color: h.color }, rep = h.report, rp = box.replay(h.pgn);
    var first = box.hydrateReport(g, rep, rp), second = box.hydrateReport(g, rep, rp);
    return { changed: first, again: second, report: plain(rep) };
  });
  // ----- the board, the players' bars, labels, follow-up lines and the share card (step 6) -----
  out.look = plain(vm.runInContext("({ boards: BOARDS, board: state.board, callouts: CALLOUTS, strip: STRIP_ICON, classes: MOVE_CLASS, pieces: Object.keys(PIECE_ART) })", box));
  out.material = (job.material || []).map(function (fen) { return plain(box.material(fen)); });
  out.callouts = (job.callouts || []).map(function (a) { box.state.fun = !!a[1]; var t = box.calloutText(a[0]); box.state.fun = false; return t; });
  out.hud = (job.hud || []).map(function (p) { return box.hudHtml(p); });
  out.clockOf = (job.clockOf || []).map(function (a) { return box.clockOf(a[0], a[1], a[2]); });
  out.follow = (job.follow || []).map(function (f) {
    var F = box.makeFollow(f.fen, f.list, ["#111111", "#222222"], f.limit);
    if (!F) return null;
    if (f.extra) F.extra = f.extra;
    return { base: F.base, step: F.step, sans: F.moves.map(function (m) { return m.san; }), fens: F.moves.map(function (m) { return m.fen; }),
      arrows: plain(box.followArrows(F, f.from || 0)) };
  });
  out.bestFollow = (job.bestFollow || []).map(function (b) {
    var rp = box.replay(b.pgn), F = box.bestFollow({ fens: rp.fens }, b.ply, b.moment);
    return F ? { kind: F.kind, ply: F.ply, sans: F.moves.map(function (m) { return m.san; }), label: [box.followLabel(F), box.followLabel({ playing: true, step: 1, moves: F.moves }), box.followLabel({ playing: false, step: F.moves.length, moves: F.moves })] } : null;
  });
  // ----- the arrows a player draws: job.sketch is a list of steps -----
  //   {draw: [from, to]} an arrow is drawn (again: it is taken away), {board: fen, flip} a board is drawn, {held: [from, to]} the button is still down
  out.sketch = (job.sketch || []).map(function (st) {
    if (st.draw) { box.sketch.list = box.sketchToggle(box.sketch.list, st.draw[0], st.draw[1]); return plain(box.sketch.list); }
    if (st.mark) { box.sketchMark(st.mark); return plain(box.sketch.marks); }
    if (st.held) { box.sketch.from = st.held[0]; box.sketch.to = st.held[1]; return plain(box.sketch.list); }
    return { svg: box.boardSvg(st.board, !!st.flip, st.o), list: plain(box.sketch.list), held: box.sketch.from };
  });
  out.boards = (job.boards || []).map(function (b) {
    var first = box.boardSvg(b.fen, !!b.flip, b.o), again = box.boardSvg(b.fen, !!b.flip, b.o);       // the second time nothing is new, so nothing is animated in
    return { first: first, again: again };
  });
  // the impact of a key move: the squares a piece crosses, and how the ring of light spreads
  out.between = (job.between || []).map(function (a) { return plain(box.squaresBetween(a[0], a[1])); });
  out.wave = (job.wave || []).map(function (p) { return [box.waveAt(p), box.waveTime(box.waveAt(p))]; });
  out.impactOff = [box.startImpact === undefined ? "missing" : typeof box.startImpact, box.stopImpact() === undefined];
  out.cards = [];
  for (var c = 0; c < (job.cards || []).length; c++) {
    var k = job.cards[c], meta = { id: "c" + c, pgn: k.pgn, color: k.color, ur: 1500, or: 1500, opp: k.opp, opening: k.opening, result: k.result, end: 1700000000 };
    var rp2 = box.replay(k.pgn), G = { meta: meta, report: await box.analyseGame(meta), sans: rp2.sans, moves: rp2.moves, fens: rp2.fens, ply: k.ply };
    box.state.user = k.user || ""; box.state.board = k.board || "maple"; box.state.fun = !!k.fun;
    out.cards.push({ move: box.cardSvg(G, false), game: box.cardSvg(G, true), cls: k.ply ? box.moveClass(G.sans, G.report, k.ply - 1) : "" });
    box.state.user = ""; box.state.board = "maple"; box.state.fun = false;
  }
  // ----- the coach on every move: in the review, on the analysis board, and in another player's game -----
  out.says = (job.says || []).map(function (s) { return box.moveSays(s.fen, s.uci, s.o); });
  out.coach = [];
  for (var q = 0; q < (job.coach || []).length; q++) {
    var cj = job.coach[q], cm = { id: "k" + q, pgn: cj.pgn, color: cj.color, ur: 0, or: 0, opp: cj.opp || "rival", opening: "", result: "win", end: 0 };
    if (cj.guest) cm.guest = cj.guest;
    var cr = box.replay(cj.pgn), CG = { meta: cm, report: cj.report === undefined ? await box.analyseGame(cm) : cj.report, sans: cr.sans, moves: cr.moves, fens: cr.fens, ply: 0 };
    out.coach.push({ start: box.coachLine(CG, -1), lines: cr.sans.map(function (s, k) { return box.coachLine(CG, k); }),
      says: cr.sans.map(function (s, k) { return box.saysOf(CG, k); }),
      classes: CG.report ? cr.sans.map(function (s, k) { return box.moveClass(cr.sans, CG.report, k); }) : [],
      notes: CG.report && cj.notes ? plain(box.coachNotes(CG)) : null });
  }
  out.board = (job.board || []).map(function (b) {       // the analysis board: play the moves, then ask about the last one
    var ch = new box.Chess();
    if (b.fen) ch.load(b.fen);
    b.sans.forEach(function (s) { ch.move(s); });
    var A = { t: { chess: ch }, said: b.said || {} };
    return { text: box.analysisSays(A, ch.history({ verbose: true }), b.grade || ""), again: box.analysisSays(A, ch.history({ verbose: true }), b.grade || ""), fen: ch.fen(), n: ch.history().length };
  });
  out.guest = (function () {       // a game opened from Scout is found by its id, after your own games
    var none = box.gameById("zz") === null;
    box.state.guest = { id: "zz", guest: "someone" };
    var found = box.gameById("zz"), res = [none, !!found && found.guest === "someone", box.gameById("yy") === null];
    box.state.guest = null;
    return res;
  })();
  // ----- the summary shown when a game is opened, and a share card carried in a link -----
  out.intro = [];
  for (var w = 0; w < (job.intro || []).length; w++) {
    var ij = job.intro[w], im = { id: "i" + w, pgn: ij.pgn, color: ij.color, ur: 0, or: 0, opp: ij.opp || "rival", opening: "", result: ij.result, code: ij.code || "", end: 0 };
    if (ij.guest) im.guest = ij.guest;
    var ir = box.replay(ij.pgn), IG = { meta: im, report: ij.report === undefined ? await box.analyseGame(im) : ij.report, sans: ir.sans, moves: ir.moves, fens: ir.fens, ply: 0, busy: !!ij.busy, error: ij.error || "" };
    out.intro.push({ result: plain(box.gameResult(IG)), counts: IG.report ? plain(box.moveCounts(IG)) : null, story: IG.report ? box.gameStory(IG) : null, html: box.introHtml(IG) });
  }
  out.cardLinks = [];
  for (var u = 0; u < (job.cardLinks || []).length; u++) {
    var lj = job.cardLinks[u], lm = { id: "l" + u, pgn: lj.pgn, color: lj.color, ur: 1500, or: 1500, opp: lj.opp, opening: lj.opening, result: lj.result, end: 1700000000 };
    var lr = box.replay(lj.pgn), LG = { meta: lm, report: await box.analyseGame(lm), sans: lr.sans, moves: lr.moves, fens: lr.fens, ply: lj.ply };
    box.state.user = lj.user || ""; box.state.board = lj.board || "maple";
    var link = box.cardLink(LG, !!lj.whole), back = box.cardFromLink(link.slice(link.indexOf("#")));
    out.cardLinks.push({ link: link, ok: !!back, whole: back && back.whole, board: back && back.look.board, ply: back && back.G.ply, sans: back && back.G.sans.join(" "),
      same: !!back && box.cardSvg(back.G, back.whole) === box.cardSvg(LG, !!lj.whole) });
    box.state.user = ""; box.state.board = "maple";
  }
  out.badLinks = (job.badLinks || []).map(function (h) { return box.cardFromLink(h) === null; });
  // A game with a friend: a host and a guest, each with its own copy of the game, joined by a wire that carries
  // what one sends to the other (j.cut: the numbers of the messages that get lost on the way).
  // ----- how a game is analysed: which positions are searched, how hard, and with how many lines -----
  out.pipeline = [];
  for (i = 0; i < (job.pipeline || []).length; i++) {
    var pj = job.pipeline[i], prp = box.replay(pj.pgn), asks = [], drafts = [], web = [];
    var keyOf = function (fen) { return fen.split(" ").slice(0, 4).join(" "); };
    vm.runInContext("cloudSeen = {}; cloudQuiet = 0; state.speed = " + JSON.stringify(pj.speed || "normal"), box);
    var oldFetch = box.fetch, oldBatch = box.openBatch, oldLine = box.navigator.onLine;
    if (pj.cloud) {                                            // Lichess's store, as far as this job says it goes: {position: answer}
      box.navigator.onLine = true;
      box.fetch = function (url) {
        var fen = new URL(url).searchParams.get("fen"), hit = pj.cloud[keyOf(fen)];
        web.push(prp.fens.map(keyOf).indexOf(keyOf(fen)));
        if (hit === "fail") return Promise.reject(new Error("no connection"));
        if (hit === "busy") return Promise.resolve({ status: 429, ok: false, json: function () { return Promise.resolve({}); } });
        if (!hit) return Promise.resolve({ status: 404, ok: false, json: function () { return Promise.resolve({}); } });
        return Promise.resolve({ status: 200, ok: true, json: function () { return Promise.resolve(hit); } });
      };
    }
    box.openBatch = function () {
      var B = { size: pj.size || 1, cancelled: false, cancel: function () { B.cancelled = true; }, close: function () { B.closed = true; },
        search: function (fen, go, lines, lane) {
          asks.push({ k: prp.fens.indexOf(fen), go: go, lines: lines || 1, lane: lane || 0 });
          if (pj.stopAfter && asks.length >= pj.stopAfter) pj.stopNow = true;
          return fakeEngine.analyse(fen, 0, lines);
        } };
      pj.batch = B;
      return Promise.resolve(B);
    };
    var rep = null, err = "";
    try {
      rep = await box.analyseGame({ id: "p" + i, pgn: pj.pgn, color: pj.color, ur: 0, or: 0 }, null, function () { return !!pj.stopNow; },
        function (d) { drafts.push({ kinds: d.kinds, acc: d.acc, draft: d.draft, wp: d.wp.length, asked: asks.length }); });
    } catch (e) { err = String(e && e.message || e); }
    box.fetch = oldFetch; box.openBatch = oldBatch; box.navigator.onLine = oldLine;
    out.pipeline.push({ asks: asks, drafts: drafts, web: web, report: plain(rep), error: err, closed: !!(pj.batch && pj.batch.closed),
      legal: prp.fens.map(function (f) { return new box.Chess(f).moves().length; }), played: prp.moves.map(function (m) { return m.from + m.to + (m.promotion || ""); }),
      best: prp.fens.map(function (f) { return legalUci(f)[0] || ""; }), book: prp.sans.map(function (_, k) { return box.isBook(prp.sans, k + 1); }) });
  }
  // ----- the reference games: the page's analysis run again on what the site's own engine said (tests/reference_games.json) -----
  //   answers: {position: {a: the first look, b: the closer look, c: the closer look with two lines}}
  //   set: settings to try out for this run, {NAME: value}; they are put back afterwards
  out.reference = [];
  for (i = 0; i < (job.reference || []).length; i++) {
    var rj = job.reference[i], rrp = box.replay(rj.pgn), kept = {}, refBatch = box.openBatch, judged = [], realClass = box.classifyMove;
    var firstGo = "nodes " + vm.runInContext("SEARCH_NODES[state.speed][0]", box);
    Object.keys(rj.set || {}).forEach(function (name) {
      if (typeof box[name] !== "number") throw new Error("no such setting: " + name);
      kept[name] = box[name]; box[name] = rj.set[name];
    });
    // what each move was classed on (the report keeps one figure a position, which is not always that pair)
    box.classifyMove = function (m) { judged.push({ before: m.before, after: m.after, drop: m.drop }); return realClass(m); };
    box.openBatch = function () {
      var B = { size: 1, cancelled: false, cancel: function () { B.cancelled = true; }, close: function () {},
        search: function (fen, go, lines) {
          var k = rrp.fens.indexOf(fen), at = rj.answers[k] || {}, r = at[lines > 1 ? "c" : go === firstGo ? "a" : "b"];
          if (!r) return Promise.reject(new Error("no recorded answer for position " + k));
          r = plain(r);
          if (!(lines > 1)) delete r.alts;
          return Promise.resolve(r);
        } };
      return Promise.resolve(B);
    };
    var rrep = null, rerr = "";
    try { rrep = await box.analyseGame({ id: "r" + i, pgn: rj.pgn, color: rj.color, ur: 0, or: 0 }); } catch (e) { rerr = String(e && e.message || e); }
    box.classifyMove = realClass;
    out.reference.push({ error: rerr, report: plain(rrep), judged: judged, classes: rrep ? rrp.sans.map(function (s, k) { return box.moveClass(rrp.sans, rrep, k); }) : [] });
    Object.keys(kept).forEach(function (name) { box[name] = kept[name]; });
    box.openBatch = refBatch;
  }
  out.cloudViews = (job.cloudViews || []).map(function (c) { return plain(box.cloudView(c.fen, c.data)); });
  out.poolSizes = (job.poolSizes || []).map(function (nav) { var old = box.navigator; box.navigator = nav; var k = box.poolSize(); box.navigator = old; return k; });
  // ----- the pool of engines itself, with workers that answer like an engine (job.pool: true) -----
  if (job.pool) {
    var made = [];
    var FakeWorker = function () {
      var w = this; w.got = []; w.hang = false; w.die = false; w.waiting = false; made.push(w);
      var say = function (line) { setTimeout(function () { if (w.onmessage && !w.ended) w.onmessage({ data: line }); }, 0); };
      w.postMessage = function (c) {
        w.got.push(c);
        if (c === "uci") say("uciok");
        else if (c === "isready") say("readyok");
        else if (c.indexOf("go ") === 0) {
          if (w.die) { w.die = false; setTimeout(function () { if (w.onerror) w.onerror({}); }, 0); }
          else if (w.hang) w.waiting = true;
          else { say("info depth 7 seldepth 9 multipv 1 score cp 31 nodes 100 pv e2e4 e7e5"); say("bestmove e2e4"); }
        } else if (c === "stop" && w.waiting) { w.waiting = false; say("info depth 3 multipv 1 score cp 5 pv d2d4"); say("bestmove d2d4"); }
      };
      w.terminate = function () { w.ended = true; };
    };
    var oldWorker = box.Worker, pause = function (ms) { return new Promise(function (y) { setTimeout(y, ms || 5); }); };
    box.Worker = FakeWorker;
    var P = {}, start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    var settle = function (p) { return p.then(function (r) { return { ok: r }; }, function (e) { return { error: String(e && e.message || e) }; }); };
    var B1 = await realBatch();
    P.size = B1.size; P.workers = made.length;
    P.setup = made.map(function (w) { return w.got.filter(function (c) { return /Hash|ucinewgame/.test(c); }); });
    var two = await Promise.all([B1.search(start, "nodes 100", 1, 0), B1.search(start, "nodes 100", 2, 1)]);
    P.answers = plain(two);
    P.lanes = made.map(function (w) { return w.got.filter(function (c) { return c.indexOf("go ") === 0; }).length; });
    // a search that is running and one that waits behind it, then the batch is cancelled
    made[0].hang = true;
    var running = settle(B1.search(start, "nodes 5000", 1, 0)), waiting = settle(B1.search(start, "nodes 5000", 1, 0));
    await pause(20);
    var before = made[0].got.length;
    B1.cancel();
    P.cancelled = [await running, await waiting];
    P.stopSent = made[0].got.slice(before);
    P.after = (await settle(B1.search(start, "nodes 100", 1, 1))).error || "";
    made[0].hang = false;
    B1.close();
    // the next run uses the same engines; one of them dies under a search, and the search is asked again
    var B2 = await realBatch();
    P.reused = made.length;
    made[0].die = true;
    var again = await settle(B2.search(start, "nodes 100", 1, 0));
    P.afterDeath = { ok: !!again.ok, workers: made.length, ended: made.filter(function (w) { return w.ended; }).length };
    // one batch's cancel does not touch another batch's search
    var B3 = await realBatch();
    var live = vm.runInContext("pool.engines.length", box);
    made.forEach(function (w) { w.hang = true; });
    var other = settle(B3.search(start, "nodes 5000", 1, 0));
    await pause(20);
    B2.cancel(); await pause(20);
    P.otherStopped = made.some(function (w) { return !w.ended && w.got[w.got.length - 1] === "stop"; });
    B3.cancel(); P.other = await other;
    B2.close(); B3.close();
    P.live = live;
    // the pool is stopped under a running search (the page was put away): the search does not wait for ever,
    // it is asked again on engines started afresh
    made.forEach(function (w) { w.hang = true; });
    var B4 = await realBatch(), cut = settle(B4.search(start, "nodes 5000", 1, 0));
    await pause(20);
    var count = made.length;
    box.poolStop();
    var end = await Promise.race([cut, pause(1500).then(function () { return { error: "never answered" }; })]);
    P.afterStop = { ok: !!end.ok, error: end.error || "", fresh: made.length - count, cap: vm.runInContext("pool.cap", box) };
    B4.close();
    box.poolStop();
    P.stopped = made.every(function (w) { return w.ended; });
    box.Worker = oldWorker;
    out.pool = P;
  }
  out.friendBare = (job.friendBare || []).map(function (fen) { var c = new box.Chess(fen); return [box.friendBare(c, "w"), box.friendBare(c, "b")]; });
  out.friend = (job.friend || []).map(function (j) {
    var id = "abcdefghij0123456789", H = box.friendGame("host", id, j.color, j.min), G = box.friendGame("guest", id, "black", 0), t = 1000, log = [];
    G.key = "seat-1"; G.names.me = j.guest || "";
    var wire = function (from, to) {
      from.send = function (m) { m = JSON.parse(JSON.stringify(m)); log.push(m.t); if ((j.cut || []).indexOf(log.length) < 0) box.friendOn(to, m, t); };
    };
    wire(H, G); wire(G, H);
    G.send({ t: "hello", name: G.names.me, k: G.key });
    var oks = (j.steps || []).map(function (s) {
      t += s.wait === undefined ? 1000 : s.wait;
      var who = s.by === "host" ? H : G;
      if (s.move) return !!box.friendMove(who, s.move, t);
      if (s.raw) return box.friendOn(who, s.raw, t);          // something a stranger might send
      if (s.hello) return box.friendOn(H, { t: "hello", name: s.hello, k: s.k }, t);
      if (s.resync) { G.send({ t: "hello", name: G.names.me, k: G.key }); return ""; }      // the guest's connection came back
      if (s.pre) { who.pre = s.pre; return ""; }             // a move set in advance, as the board would set it
      if (s.drop) { [H, G].forEach(function (F) { box.friendBank(F, t); F.away = t; }); return ""; }      // the connection is lost, for both
      if (s.back) { box.friendOn(G, box.friendState(H, t), t); return ""; }      // the host says how the game stands, as after a reconnect it would
      box.friendDo(who, s["do"], t); return "";
    });
    var show = function (F) {
      return { color: F.color, status: F.status, result: F.result, how: F.how, moves: F.t.chess.history(), offer: F.offer, again: F.again, n: F.n, them: F.names.them, error: F.error, away: !!F.away, pre: F.pre,
        clock: F.clock, left: { w: box.friendLeft(F, "w", t), b: box.friendLeft(F, "b", t) } };
    };
    return { host: show(H), guest: show(G), log: log, oks: oks };
  });
  process.stdout.write(JSON.stringify(out));
}
main().catch(function (e) { console.error(e && e.stack || e); process.exit(1); });

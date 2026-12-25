"use strict";
/* ---------- train: your openings ---------- */
var seqCache = {};
function gameSeq(g) { return seqCache[g.id] || (seqCache[g.id] = sanList(g.pgn, DRILL_MOVES * 2)); }
function drillMatches(D) {                 // your games that followed the moves played so far
  return D.games.filter(function (g) { var s = gameSeq(g); for (var i = 0; i < D.seq.length; i++) if (s[i] !== D.seq[i]) return false; return true; });
}
function nextCounts(D) {                   // what was played next in those games: {san: {n, win}}
  var out = {};
  drillMatches(D).forEach(function (g) { var san = gameSeq(g)[D.seq.length]; if (!san) return; var o = out[san] || (out[san] = { n: 0, win: 0 }); o.n++; if (g.result === "win") o.win++; });
  return out;
}
function startDrill(color, family) {
  var games = state.games.filter(function (g) { return !g.local && g.color === color && (!family || g.family === family); });
  state.train = { mode: "drill", color: color, family: family, games: games, seq: [], log: [], status: "opp", last: null, fb: null, hint: "",
    name: family || "", t: { chess: new Chess(), sel: null } };
  render(); window.scrollTo(0, 0);
  if (color === "white") drillYourTurn(); else drillOpponent();
}
function drillName(D) {
  var names = {}; drillMatches(D).forEach(function (g) { names[g.opening] = (names[g.opening] || 0) + 1; });
  var best = Object.keys(names).sort(function (a, b) { return names[b] - names[a]; })[0];
  if (best && best !== "Unknown") D.name = best;
}
async function drillOpponent() {
  var D = state.train, c = D.t.chess;
  if (c.game_over() || D.seq.length >= DRILL_MOVES * 2) return drillFinish();
  D.status = "opp"; renderDrill();
  var counts = nextCounts(D), sans = Object.keys(counts), move = null;
  if (sans.length) {                       // pick like your real opponents did, more common moves more often
    var total = sans.reduce(function (a, s) { return a + counts[s].n; }, 0), roll = Math.random() * total;
    for (var i = 0; i < sans.length; i++) { roll -= counts[sans[i]].n; if (roll <= 0) { move = c.move(sans[i], { sloppy: true }); break; } }
    D.fromGames = !!move;
  }
  if (!move) {                             // you have left your own games: the engine answers
    D.fromGames = false;
    try {
      var uci = D.hint;
      if (!uci) { var eng = await getEngine(); uci = (await eng.analyse(c.fen(), 300)).pv[0]; }
      if (state.train !== D) return;
      move = c.move(uciToMove(uci));
    } catch (e) {}
    if (!move) return drillFinish();
  }
  await sleep(250);
  if (state.train !== D) return;
  D.seq.push(move.san); D.last = move; D.hint = ""; drillName(D); moveSound(move.san);
  if (c.game_over() || D.seq.length >= DRILL_MOVES * 2) { renderDrill(); slidePiece(move.from, move.to, D.color === "black"); await sleep(500); if (state.train === D) drillFinish(); return; }
  drillYourTurn(true);
}
function drillYourTurn(slide) {
  var D = state.train, fen = D.t.chess.fen();
  D.status = "you"; D.fb = null; D.t.sel = null;
  D.own = nextCounts(D);                   // what you played here in your own games
  D.pre = getEngine().then(function (e) { return e.analyse(fen, 400); }).catch(function () { return null; });
  renderDrill();
  if (slide && D.last) slidePiece(D.last.from, D.last.to, D.color === "black");
}
async function drillMove(move) {
  var D = state.train, c = D.t.chess, before = c.fen(), no = moveNo(before);
  var m = c.move(move); if (!m) return;
  var uci = m.from + m.to + (m.promotion || "");
  D.seq.push(m.san); D.last = m; D.status = "checking"; renderDrill(); slidePiece(m.from, m.to, D.color === "black"); moveSound(m.san);
  var base = await D.pre, fb = { san: m.san, no: no, verdict: "unknown", bestSan: "", base: base };
  if (state.train !== D) return;
  if (base && base.pv[0]) {
    fb.bestSan = sanOf(before, base.pv[0]);
    if (base.pv[0].slice(0, 4) === uci.slice(0, 4)) { fb.verdict = "best"; D.hint = base.pv[1] || ""; }
    else if (c.in_checkmate()) fb.verdict = "best";
    else {
      try {
        var eng = await getEngine(), after = await eng.analyse(c.fen(), 400);
        if (state.train !== D) return;
        var drop = Math.max(0, winPct(base) - (100 - winPct(after)));
        fb.verdict = drop < INACCURACY ? "good" : drop < MISTAKE ? "inaccuracy" : "mistake"; D.hint = after.pv[0] || "";
      } catch (e) {}
    }
  }
  D.fb = fb; D.log.push({ no: no, san: m.san, verdict: fb.verdict, bestSan: fb.bestSan });
  D.status = "feedback"; drillName(D); renderDrill();
  if (fb.verdict === "best" || fb.verdict === "good") sfx("right"); else if (fb.verdict === "mistake") sfx("wrong");
}
function drillFinish() { var D = state.train; D.status = "done"; renderDrill(); }
var VERDICT = {
  best: ["good", "Best move"], good: ["good", "Good move"], inaccuracy: ["meh", "Slightly inaccurate"], mistake: ["bad", "Mistake"], unknown: ["", "Move played"]
};
function renderDrill() {
  var D = state.train, flip = D.color === "black", c = D.t.chess, fb = "", o = { tints: {} };
  var whose = slotsBrief(slotsOfChess(c)); if (whose) o.slots = whose;      // which knight, bishop and rook is which, for an army's portraits; nothing while both sides play the classic pieces
  if (D.last) o.tints[D.last.from] = o.tints[D.last.to] = TINT.last;
  if (D.status === "you") {
    o = tapMarks(D.t, o);
    var own = Object.keys(D.own).sort(function (a, b) { return D.own[b].n - D.own[a].n; }).slice(0, 3);
    fb = '<div class="verdict">Your move</div><p class="muted small" style="margin-top:6px">' +
      (D.last ? (D.fromGames ? 'Your opponents played ' : 'The engine played ') + '<b class="num">' + esc(D.last.san) + '</b>. ' : '') + 'Drag a piece, or tap it and then its square.</p>' +
      (own.length ? '<p class="muted small">You have been here in ' + plural(own.reduce(function (a, s) { return a + D.own[s].n; }, 0), "game") + '.</p>' : '');
  } else if (D.status === "opp") fb = '<div class="verdict">Your opponent is moving…</div>';
  else if (D.status === "checking") fb = '<div class="verdict">Checking your move…</div>';
  else if (D.status === "feedback") {
    var f = D.fb, v = VERDICT[f.verdict];
    o.tints[D.last.from] = o.tints[D.last.to] = f.verdict === "mistake" ? TINT.bad : f.verdict === "inaccuracy" ? TINT.last : TINT.good;
    var ownList = Object.keys(D.own).sort(function (a, b) { return D.own[b].n - D.own[a].n; }).slice(0, 3)
      .map(function (s) { return s + " " + D.own[s].n + "× (" + pct(D.own[s].win, D.own[s].n) + " won)"; });
    fb = '<div class="verdict ' + v[0] + '">' + esc(f.no + " " + f.san) + ': ' + v[1].toLowerCase() + '</div>' +
      (f.verdict === "good" ? '<div class="small muted">The engine’s first choice was ' + esc(f.bestSan) + ', about as strong.</div>' : '') +
      (f.verdict === "inaccuracy" || f.verdict === "mistake" ? '<div class="why-text">' + esc(f.no + " " + f.bestSan) + ' was better.</div>' : '') +
      (f.verdict === "unknown" ? '<div class="small muted">The engine isn’t available, so this move wasn’t checked.</div>' : '') +
      (ownList.length ? '<div class="small muted" style="margin-top:4px">In your games here: ' + esc(ownList.join(", ")) + '</div>' : '<div class="small muted" style="margin-top:4px">This position is new: it isn’t in your loaded games.</div>') +
      '<div class="btn-row"><button class="btn" id="cont">Continue</button>' +
      (f.verdict === "inaccuracy" || f.verdict === "mistake" ? '<button class="btn quiet" id="undo">Take it back</button>' : '') + '</div>';
  } else {
    var count = function (k) { return D.log.filter(function (l) { return l.verdict === k; }).length; };
    fb = '<div class="verdict">Line finished</div><p style="margin-top:6px">' + plural(D.log.length, "move") + ' from you: ' + (count("best") + count("good")) + ' good, ' +
      count("inaccuracy") + ' inaccurate, ' + plural(count("mistake"), "mistake") + '.</p>' +
      '<div class="btn-row"><button class="btn" id="again">Practise another line</button><button class="btn quiet" id="home">Back to Train</button></div>' +
      '<ul class="log">' + D.log.map(function (l) {
        return '<li><span><b>' + esc(l.no + " " + l.san) + '</b></span><span class="' + (l.verdict === "mistake" ? "" : "muted") + '" style="' + (l.verdict === "mistake" ? "color:var(--bad)" : l.verdict === "inaccuracy" ? "color:var(--warn)" : "") + '">' +
          VERDICT[l.verdict][1] + (l.verdict === "inaccuracy" || l.verdict === "mistake" ? ', better ' + esc(l.bestSan) : '') + '</span></li>';
      }).join("") + '</ul>';
  }
  view.className = "view"; view.innerHTML = '<div class="g-head"><div><button class="back" id="back">‹ Train</button><div class="who" role="heading" aria-level="1">' + esc(D.name || "Opening practice") + '</div>' +
    '<div class="small muted">You are ' + (D.color === "white" ? "White" : "Black") + '. Move ' + c.fen().split(" ")[5] + ' of ' + DRILL_MOVES + '.</div></div></div>' +
    '<div class="board-wrap">' + boardSvg(c.fen(), flip, o) + '</div><div class="feedback">' + fb + '</div>';
  view.className = "view split"; pinBoard();      // on wide screens: board on the left (pinned), details on the right
  $("#back").onclick = goBack;
  if ($("#cont")) $("#cont").onclick = function () { drillOpponent(); };
  if ($("#undo")) $("#undo").onclick = function () {
    var base = D.fb.base; c.undo(); D.seq.pop(); D.log.pop(); D.hint = "";
    var hist = c.history({ verbose: true }); D.last = hist.length ? hist[hist.length - 1] : null;
    D.status = "you"; D.fb = null; D.pre = Promise.resolve(base); renderDrill();
  };
  if ($("#again")) $("#again").onclick = function () { startDrill(D.color, D.family); };
  if ($("#home")) $("#home").onclick = goBack;
  if (D.status === "you") bindBoard(D.t, flip, drillMove);
}


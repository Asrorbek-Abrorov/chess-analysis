"use strict";
/* A saved analysis ("report", version 2). The Telegram bot writes the same shape, so each can read the other's.
     v: 2, src: "app" (made here) or "bot"
     wp       your winning chances (0-100) at every position: n+1 numbers for n moves
     kinds    one letter per move: b blunder, m mistake, i inaccuracy, x miss, f forced, s best, e excellent, g great, r brilliant, - other
     rules    which set of rules classed the moves (RULES); an analysis made under older rules has none or a lower number
     phases   one letter per move: o opening, m middlegame, e endgame
     moments  your blunders, mistakes and misses: {ply, kind, drop, best, bestSan, line, punish, ev0, ev1, missedMate, why, t, does}
     opp      your opponent's blunders and mistakes, and how to punish them: {ply, kind, best, bestSan, line, why, t}
              (an older report has none; the bot's has no words, which hydrateReport writes)
     ph       per phase {o, m, e}: your accuracy, moves, blunders and mistakes
     acc, oppAcc, estRating {me, opp}, and the counts blunder, mistake, inaccuracy, miss, great, brilliant
   Older analyses have no v; they still open, and are replaced when the game is analysed again. */
/* How a game is analysed.
     First look: every position once, a small fixed amount of engine work each, shared out between the engines
     of the pool (see openBatch). Positions from the first moves are looked up in Lichess's store of analysis
     instead, when it has them. A position with one legal move is not searched at all: it stands exactly as
     the position after that move does. The review can be shown as soon as this is done (onDraft).
     Closer look: only the moves that matter get more work: the big swings, the moves near the line between
     two classes, and the best moves that may be great or brilliant.
   onProgress(fraction, {ply, n} or {deep: true}); shouldStop() is asked several times a second, and a yes
   stops the engines at once; onDraft(report) gets the review made from the first look, marked draft: true. */
async function analyseGame(g, onProgress, shouldStop, onDraft) {
  var rp = replay(g.pgn);
  if (!rp || rp.sans.length < 4) throw new UserError("This game is too short to analyse.");
  var work = SEARCH_NODES[state.speed] || SEARCH_NODES.normal, n = rp.sans.length, meWhite = g.color === "white";
  var B = await openBatch();
  var watch = shouldStop ? setInterval(function () { if (shouldStop()) B.cancel(); }, 120) : 0;
  try {
  var stop = function () { if (B.cancelled || (shouldStop && shouldStop())) { B.cancel(); throw new UserError("Stopped."); } };
  var whiteAt = function (k) { return rp.fens[k].split(" ")[1] === "w"; };
  var uciAt = function (k) { return rp.moves[k].from + rp.moves[k].to + (rp.moves[k].promotion || ""); };
  var legal = rp.fens.map(function (fen, k) { return k < n ? new Chess(fen).moves().length : 0; });
  var forced = function (k) { return k < n && legal[k] === 1; };                    // nothing to choose in position k
  var real = function (k) { while (forced(k)) k++; return k; };                     // the first position from k on where there is a choice (or the last one)
  var ended = !rp.over ? null : rp.over === "mate" ? { cp: null, mate: whiteAt(n) ? -1 : 1, pv: [] } : { cp: 0, mate: null, pv: [] };
  var look = async function (k, go, lines, lane) {     // the engine's view of position k, always from White's side
    var r = await B.search(rp.fens[k], go, lines, lane), s = whiteAt(k) ? 1 : -1;
    var flip = function (x) { return { cp: x.cp === null ? null : x.cp * s, mate: x.mate === null ? null : x.mate * s, pv: x.pv }; };
    var out = flip(r); if (r.alts) out.alts = r.alts.map(flip);
    out.depth = r.depth || 0;
    return out;
  };
  // A position with one legal move stands as the position after it does (a mate is one move further off for
  // the side giving it). bot.py does the same, so both come to the same report.
  var carried = function (k, next) {
    var mate = next.mate;
    if (mate !== null && !(k + 1 === n && ended) && (mate > 0) === whiteAt(k)) mate += mate > 0 ? 1 : -1;
    return { cp: next.cp, mate: mate, pv: [uciAt(k)].concat(next.pv), depth: next.depth };
  };
  var carry = function (list) { for (var k = n - 1; k >= 0; k--) if (forced(k) && !list[k] && list[k + 1]) list[k] = carried(k, list[k + 1]); };
  // The searches in `items` ({k, lines}), shared between the engines in runs of positions that follow each other.
  var run = function (items, go, into, done) {
    var per = Math.ceil(items.length / B.size) || 1, lanes = [];
    for (var lane = 0; lane * per < items.length; lane++) lanes.push((async function (part, lane) {
      for (var j = 0; j < part.length; j++) { stop(); into(part[j], await look(part[j].k, go, part[j].lines, lane)); done(); }
    })(items.slice(lane * per, (lane + 1) * per), lane));
    var all = Promise.all(lanes);
    all.catch(function () {});
    return all;
  };
  var chances = function (k, p) { return whiteAt(k) ? winPct(p) : 100 - winPct(p); };      // for the side that moves in position k
  // The views of a position: cl from Lichess's store, lo from the first look here, dp from the closer look,
  // alt from the closer look with the two best moves side by side. pos is the first view there is of each.
  var cl = [], lo = [], dp = [], alt = [], pos = [];
  if (ended) cl[n] = lo[n] = dp[n] = ended;
  // A move is judged by comparing the engine's view before it with its view after it. Both views must
  // come from the same kind of look, or part of the difference is only the extra depth. So a pair is
  // always two closer looks, or two views from the store, or two first looks, never a mix. (When the
  // move is the first choice of the look with two lines there is nothing to compare: it loses nothing.)
  var views = function (k) {
    var both = dp[k] && dp[k + 1] && !(cl[k] && cl[k + 1]);
    if (alt[k] && alt[k].pv[0] === uciAt(k) && !(both && dp[k].pv[0] !== uciAt(k))) return [alt[k], dp[k + 1] || pos[k + 1]];
    if (cl[k] && cl[k + 1]) return [cl[k], cl[k + 1]];           // the store looked far deeper than a closer look here
    if (both) return [dp[k], dp[k + 1]];
    return [lo[k], lo[k + 1]];
  };
  var dropAt = function (k) { var v = views(k); return v[0].pv[0] === uciAt(k) ? 0 : Math.max(0, chances(k, v[0]) - chances(k, v[1])); };
  var mateMissed = function (k) {
    var v = views(k), s = whiteAt(k) ? 1 : -1;
    return v[0].mate !== null && v[0].mate * s > 0 && !(v[1].mate !== null && v[1].mate * s > 0) && v[0].pv[0] !== uciAt(k);
  };
  var retakes = function (k) { return k > 0 && /x/.test(rp.sans[k - 1]) && rp.moves[k - 1].to === rp.moves[k].to; };
  var offers = function (k) { return offersPiece(rp.fens[k], rp.fens[k + 1], rp.moves[k].to) || uncoversPiece(rp.fens[k], rp.fens[k + 1], rp.moves[k].to); };

  // ----- first look -----
  var todo = [], early = [], late = [], done = 0;
  for (var i = 0; i <= n; i++) if (!forced(i) && !(i === n && ended)) todo.push(i);
  var fromStart = rp.fens[0].split(" ")[0] === "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";
  todo.forEach(function (k) { (fromStart && k <= CLOUD_PLIES ? early : late).push(k); });
  var tick = function () { done++; if (onProgress) onProgress(Math.min(1, done / todo.length) * 0.7, { ply: Math.max(1, Math.min(n, Math.round(done / todo.length * n))), n: n }); };
  var first = "nodes " + work[0], put = function (it, r) { lo[it.k] = r; }, one = function (k) { return { k: k, lines: 1 }; };
  var lateRun = run(late.map(one), first, put, tick);
  var found = early.length ? await cloudEvals(rp.fens, early, function () { return B.cancelled; }) : {};
  early.forEach(function (k) { if (found[k]) cl[k] = found[k]; });
  carry(cl);
  // Where a move's two positions are not both in the store, both get a first look here.
  var mine = {};
  for (i = 0; i < n; i++) if (!(cl[i] && cl[i + 1])) { mine[real(i)] = true; mine[real(i + 1)] = true; }
  var rest = early.filter(function (k) { return mine[k]; });
  for (i = rest.length; i < early.length; i++) tick();
  await Promise.all([lateRun, run(rest.map(one), first, put, tick)]);
  stop();
  carry(lo);
  for (i = 0; i <= n; i++) pos[i] = cl[i] || lo[i];
  if (onDraft) { var draft = build(); draft.draft = true; onDraft(draft); }

  // ----- closer look -----
  // Your moves come first (so the explanation of a mistake rests on a deeper line), then your candidates for
  // a great move, then the same for your opponent: their mistakes decide whether your next move was a miss.
  // A move that lost almost enough to change class counts too: the first look is too short to be sure of it.
  var NEAR = 2, jobs = [];
  var budget = Math.max(6, Math.round(n * 0.5)), extra = Math.max(4, Math.round(n * 0.2));      // in searches
  for (i = 0; i < n; i++) {
    if (forced(i)) continue;
    var own = whiteAt(i) === meWhite, d0 = dropAt(i), lost = mateMissed(i), v0 = views(i)[0];
    if ((d0 >= INACCURACY - NEAR || lost) && !(cl[i] && cl[i + 1])) jobs.push({ i: i, bad: true, own: own, rank: (own ? 1000 : 400) + d0 + (lost ? 100 : 0), cost: 2 });
    else if (v0.pv[0] === uciAt(i) && !isBook(rp.sans, i + 1) && !retakes(i)) {
      // Where a side is winning anyway there is usually more than one good move. The exceptions are worth a
      // look: a move that gives material up, and the answer to a slip, which may be the only one that punishes it.
      var gives = offers(i), slipped = i > 0 && dropAt(i - 1) >= MISTAKE;
      var rank = (gives ? 500 : 0) + (slipped ? 200 : 0) + (/[x+]/.test(rp.sans[i]) ? 50 : 0);
      if (rank && (gives || slipped || chances(i, v0) < 95)) jobs.push({ i: i, bad: false, own: own, rank: own ? rank : rank / 2, cost: 1 });
    }
  }
  jobs.sort(function (a, b) { return b.rank - a.rank; });
  var chosen = [], badTaken = 0;
  jobs.forEach(function (j) {
    if (!j.bad || (j.cost > budget && !(j.own && badTaken < 2))) return;      // your two worst mistakes always get their closer look
    budget -= j.cost; chosen.push(j); if (j.own) badTaken++;
  });
  // The candidates have searches of their own (and what the mistakes left over). In a game full of mistakes the
  // mistakes would otherwise use them all, and no move could be called great or brilliant.
  extra += Math.max(0, budget);
  jobs.forEach(function (j) { if (j.bad || j.cost > extra) return; extra -= j.cost; chosen.push(j); });
  // What to search: one line for the two positions of a move that is compared; two lines only where the move
  // played is the engine's first choice, to see how much worse the next best move is.
  var second = "nodes " + work[1], asked = 0, got = 0, queued = {}, shown = 0.7;
  var deepen = function (items, k, lines) {
    if (lines === 1) { k = real(k); if (dp[k] || (k === n && ended)) return; }
    if (queued[lines + ":" + k]) return;
    queued[lines + ":" + k] = true; items.push({ k: k, lines: lines });
  };
  var closer = async function (items) {
    if (!items.length) return;
    items.sort(function (a, b) { return a.k - b.k || a.lines - b.lines; });
    asked += items.length;
    await run(items, second, function (it, r) { if (it.lines === 2) alt[it.k] = r; else dp[it.k] = r; },
      function () { got++; shown = Math.max(shown, 0.7 + 0.3 * got / asked); if (onProgress) onProgress(shown, { deep: true }); });      // never backwards, when a second round is added
    carry(dp);
  };
  var round = [];
  chosen.forEach(function (j) { if (j.bad) { deepen(round, j.i, 1); deepen(round, j.i + 1, 1); } else deepen(round, j.i, 2); });
  await closer(round);
  // The closer look can change its mind. A "mistake" that turns out to be the best move is looked at with two
  // lines after all; a "best move" that is not the first choice any more gets the fair comparison of a mistake.
  round = [];
  chosen.forEach(function (j) {
    var k = j.i;
    if (j.bad) { if (dp[k] && dp[k].pv[0] === uciAt(k) && !isBook(rp.sans, k + 1) && !retakes(k)) deepen(round, k, 2); }
    else if (alt[k] && alt[k].pv[0] !== uciAt(k) && !(cl[k] && cl[k + 1])) { deepen(round, k, 1); deepen(round, k + 1, 1); }
  });
  await closer(round);
  stop();
  return build();
  } finally { clearInterval(watch); B.close(); }

  // The report, from the views there are so far.
  function build() {
  var phase = "o", plies = [], moments = [];
  for (var i = 0; i < n; i++) {
    phase = phaseAt(rp.fens[i], phase);
    var white = whiteAt(i), v = views(i), p0 = v[0], p1 = v[1];
    var before = chances(i, p0), after = chances(i, p1);
    var played = uciAt(i);
    var best = p0.pv[0] || "";
    var drop = best === played ? 0 : Math.max(0, before - after);
    var acc = Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * drop) - 3.1669));
    var missedMate = mateMissed(i), slip = slipBefore(plies, i);
    var kind = classifyMove({ drop: drop, best: best === played, missedMate: missedMate, legal: legal[i],
      gift: !!slip, was: slip ? 100 - slip.before : 0, before: before, after: after });
    // Brilliant: a sacrifice that works. Great: the only move that keeps the position. Both need the closer look above.
    if (kind === "best" && p0.alts && !isBook(rp.sans, i + 1) && !retakes(i)) {
      var second = p0.alts[1], other = second ? chances(i, second) : before;      // how the mover stands with the next best move
      try {
        // Brilliant, as Chess.com describes it: material given up, by a move that is best, that does not leave
        // a bad position, and without which the game was not won anyway.
        if (offers(i) && after >= 45 && other < 92) kind = "brilliant";
        // Great: every other move is a mistake or worse. Simply taking a loose piece is not a great move,
        // unless leaving it would have meant standing worse.
        else if (second && before >= 30 && before - other >= MISTAKE + 2 && other < 75 && legal[i] >= 3 &&
          !(/x/.test(rp.sans[i]) && exchange(gridOf(rp.fens[i]), rp.moves[i].to, white) > 0 && other >= 40)) kind = "great";
      } catch (e) {}
    }
    plies.push({ white: white, phase: phase, acc: acc, drop: drop, kind: kind, before: before });
    if (white === meWhite && (kind === "blunder" || kind === "mistake" || kind === "miss")) {
      var bestSan = sanOf(rp.fens[i], best), mateIn = missedMate ? Math.abs(p0.mate) : 0, ex = { why: "", t: "" }, does = "";
      try { ex = explain(rp.fens[i], played, p0.pv, p1.pv, p0, p1, meWhite, mateIn, bestSan); } catch (e) {}
      try { if (bestSan && ex.why.indexOf(bestSan) < 0) does = bestDoes(rp.fens[i], played, p0.pv, p1.pv, p0, p1, meWhite); } catch (e) {}
      moments.push({ ply: i, kind: kind, drop: Math.round(drop), best: best, bestSan: bestSan,
        line: lineSan(rp.fens[i], p0.pv, 4).join(" "), punish: sanOf(rp.fens[i + 1], p1.pv[0]),
        ev0: evalText(p0, meWhite ? 1 : -1), ev1: evalText(p1, meWhite ? 1 : -1), missedMate: mateIn, why: ex.why, t: ex.t, does: does });
    }
  }
  // Your opponent's blunders and mistakes: how you could punish each one (the engine's best reply and what it wins).
  var opp = [];
  for (i = 0; i + 1 < n; i++) {
    if (plies[i].white === meWhite || (plies[i].kind !== "blunder" && plies[i].kind !== "mistake")) continue;
    var nextView = views(i)[1], answer = null;
    if (!nextView || !nextView.pv || !nextView.pv[0] || forced(i + 1)) continue;
    try { answer = punishSlip(rp.fens[i + 1], nextView.pv, nextView, meWhite); } catch (e) {}
    opp.push({ ply: i, kind: plies[i].kind, best: nextView.pv[0], bestSan: sanOf(rp.fens[i + 1], nextView.pv[0]),
      line: lineSan(rp.fens[i + 1], nextView.pv, 4).join(" "), why: answer ? answer.why : "", t: answer ? answer.t : "" });
  }
  var mine = plies.filter(function (p) { return p.white === meWhite; }), theirs = plies.filter(function (p) { return p.white !== meWhite; });
  function avg(list) { return list.length ? Math.round(list.reduce(function (a, p) { return a + p.acc; }, 0) / list.length * 10) / 10 : null; }
  function count(list, kind) { return list.filter(function (p) { return p.kind === kind; }).length; }
  var ph = {};
  ["o", "m", "e"].forEach(function (k) {
    var part = mine.filter(function (p) { return p.phase === k; });
    ph[k] = { acc: avg(part), n: part.length, blunder: count(part, "blunder"), mistake: count(part, "mistake") };
  });
  return {
    v: 2, src: "app", rules: RULES,
    wp: pos.map(function (p, k) { p = dp[k] || p; return Math.round(meWhite ? winPct(p) : 100 - winPct(p)); }),     // your winning chances per position
    kinds: plies.map(function (p) { return KIND_CODE[p.kind] || "-"; }).join(""),
    phases: plies.map(function (p) { return p.phase; }).join(""),
    moments: moments, opp: opp, ph: ph, acc: avg(mine), oppAcc: avg(theirs),
    blunder: count(mine, "blunder"), mistake: count(mine, "mistake"), inaccuracy: count(mine, "inaccuracy"), miss: count(mine, "miss"),
    great: count(mine, "great"), brilliant: count(mine, "brilliant"),
    estRating: { me: estRating(avg(mine), mine.length, g.ur), opp: estRating(avg(theirs), theirs.length, g.or) }
  };
  }
}
/* The class of one move. bot.py has the same rule (classify_move), so both give a game the same classes.
     drop: winning chances lost by the move, in points.   best: it was the engine's first choice.
     legal: how many legal moves there were.
     gift: the opponent's last move was a slip (see slipBefore).   was: the mover's chances before that slip.
     before: the mover's chances before this move.   after: the mover's chances after it.
   Forced: there was nothing else to play.
   Miss: the opponent has just slipped and this move let the chance go, in one of two ways. It is a slip
   of the mover's own that loses MISS_MOST points at most: the chance is gone, but not much more. Or the
   opponent's slip had handed the mover a winning position and this move gave it back, however far
   (Chess.com: a missed opportunity to gain a winning position). A bad move straight after a slip that
   does neither is a mistake or a blunder as usual. */
function classifyMove(m) {
  if (m.legal === 1) return "forced";
  var kind = m.drop >= BLUNDER ? "blunder" : (m.drop >= MISTAKE || m.missedMate) ? "mistake" : m.drop >= INACCURACY ? "inaccuracy"
    : m.best ? "best" : m.drop < EXCELLENT ? "excellent" : "";
  if ((kind === "blunder" || kind === "mistake") && m.gift &&
      (m.drop <= MISS_MOST || (m.was < WINNING && m.before >= WINNING))) return "miss";
  return kind;
}
// The opponent's slip that move i can answer: their last move, if it was a blunder, a mistake or a miss.
// An earlier slip does not count: whoever played a sound move after it has already taken the chance.
// plies: the moves judged so far, each with kind and before. Returns that move, or null. Same rule as
// slip_before in bot.py.
function slipBefore(plies, i) {
  var p = plies[i - 1];
  return p && (p.kind === "blunder" || p.kind === "mistake" || p.kind === "miss") ? p : null;
}
// Accuracy -> the rating that usually plays that accurately. Between two points the line is straight.
var RATING_CURVE = [[0, 100], [30, 250], [50, 450], [60, 700], [70, 1000], [75, 1200], [80, 1450], [85, 1750], [90, 2100], [95, 2500], [98, 2800], [100, 3000]];
// A rough guess at the rating a player performed at in one game, to the nearest 50, or null for a game
// too short to say. It starts from the accuracy and is pulled part of the way towards the player's real
// rating when that is known, because one game is little to go on. Same rule as est_rating in bot.py.
function estRating(acc, moves, rating) {
  if (acc === null || acc === undefined || moves < 8) return null;
  acc = Math.max(0, Math.min(100, acc));
  var played = RATING_CURVE[RATING_CURVE.length - 1][1];
  for (var k = 1; k < RATING_CURVE.length; k++) {
    var a = RATING_CURVE[k - 1], b = RATING_CURVE[k];
    if (acc <= b[0]) { played = a[1] + (b[1] - a[1]) * (acc - a[0]) / (b[0] - a[0]); break; }
  }
  if (rating > 0) played = 0.6 * played + 0.4 * rating;
  return Math.max(100, Math.min(3200, Math.round(played / 50) * 50));
}
// A report made by the Telegram bot holds the engine's lines but no explanation in words: only this page
// writes those. Fill them in from the stored lines. Returns true if the report changed.
function hydrateReport(g, rep, rp) {
  if (!rep || rep.src !== "bot" || !rep.moments || !rp) return false;      // (rep.opp: only in reports from a newer bot)
  var meWhite = g.color === "white", changed = false;
  rep.moments.forEach(function (m) {
    var mv = rp.moves[m.ply], fen = rp.fens[m.ply];
    if (m.why || !m.pv || !m.pv.length || !mv || !fen) return;
    var played = mv.from + mv.to + (mv.promotion || ""), s0 = m.s0 || {}, s1 = m.s1 || {};
    var p0 = { cp: s0.cp === undefined ? null : s0.cp, mate: s0.mate === undefined ? null : s0.mate, pv: m.pv };
    var p1 = { cp: s1.cp === undefined ? null : s1.cp, mate: s1.mate === undefined ? null : s1.mate, pv: m.rpv || [] };
    if (p0.cp === null && p0.mate === null) p0.cp = 0;
    if (p1.cp === null && p1.mate === null) p1.cp = 0;
    var ex = { why: "", t: "" }, does = "";
    try { ex = explain(fen, played, p0.pv, p1.pv, p0, p1, meWhite, m.missedMate || 0, m.bestSan); } catch (e) {}
    try { if (m.bestSan && ex.why.indexOf(m.bestSan) < 0) does = bestDoes(fen, played, p0.pv, p1.pv, p0, p1, meWhite); } catch (e) {}
    if (!ex.why) return;
    m.why = ex.why; m.t = ex.t || ""; m.does = does || "";
    delete m.pv; delete m.rpv; delete m.s0; delete m.s1;      // only needed to write the words
    changed = true;
  });
  (rep.opp || []).forEach(function (e) {      // how to punish the opponent's slips, from the bot's line after each one
    var fen = rp.fens[e.ply + 1];
    if (e.why || !e.rpv || !e.rpv.length || !fen) return;
    var s1 = e.s1 || {}, view = { cp: s1.cp === undefined ? null : s1.cp, mate: s1.mate === undefined ? null : s1.mate, pv: e.rpv }, answer = null;
    try { answer = punishSlip(fen, e.rpv, view, meWhite); } catch (x) {}
    e.why = answer ? answer.why : ""; e.t = answer ? answer.t : "";
    delete e.rpv; delete e.s1;
    changed = true;
  });
  return changed;
}
function gradeMove(before, after, wasBest) {    // class of a move from your winning chances before and after it
  var drop = wasBest ? 0 : Math.max(0, before - after);
  return drop >= BLUNDER ? "blunder" : drop >= MISTAKE ? "mistake" : drop >= INACCURACY ? "inaccuracy" : wasBest ? "best" : drop < EXCELLENT ? "excellent" : "good";
}
function summaryOf(rep) {
  return { acc: rep.acc, o: rep.ph.o.acc, m: rep.ph.m.acc, e: rep.ph.e.acc, b: rep.blunder, mi: rep.mistake,
    bo: rep.ph.o.blunder, bm: rep.ph.m.blunder, be: rep.ph.e.blunder };
}
function saveReport(g, rep) {
  // The summary on the game says "this game has a saved analysis", so it is only set when the analysis was saved.
  if (store.set("rep:" + g.id, rep)) { g.a = summaryOf(rep); saveGames(); }
  cloud.pushReport(g, rep);
}
function analysedGames() {                 // [{g, rep}] for every game with a saved analysis
  var out = [];
  state.games.forEach(function (g) { if (!g.a) return; var rep = store.get("rep:" + g.id, null); if (rep) out.push({ g: g, rep: rep }); });
  return out;
}


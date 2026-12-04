"use strict";
/* A saved analysis ("report", version 2). The Telegram bot writes the same shape, so each can read the other's.
     v: 2, src: "app" (made here) or "bot"
     wp       your winning chances (0-100) at every position: n+1 numbers for n moves
     kinds    one letter per move: b blunder, m mistake, i inaccuracy, x miss, f forced, s best, e excellent, g great, r brilliant, - other
     rules    which set of rules classed the moves (RULES); an analysis made under older rules has none or a lower number
     phases   one letter per move: o opening, m middlegame, e endgame
     moments  your blunders, mistakes and misses: {ply, kind, drop, best, bestSan, line, punish, ev0, ev1, missedMate, why, t, does}
     ph       per phase {o, m, e}: your accuracy, moves, blunders and mistakes
     acc, oppAcc, estRating {me, opp}, and the counts blunder, mistake, inaccuracy, miss, great, brilliant
   Older analyses have no v; they still open, and are replaced when the game is analysed again. */
async function analyseGame(g, onProgress, shouldStop) {
  var rp = replay(g.pgn);
  if (!rp || rp.sans.length < 4) throw new UserError("This game is too short to analyse.");
  var eng = await getEngine(), ms = SPEEDS[state.speed] || 300, n = rp.sans.length, pos = [], deep = [], meWhite = g.color === "white";
  var stop = function () { if (shouldStop && shouldStop()) throw new UserError("Stopped."); };
  var whiteAt = function (k) { return rp.fens[k].split(" ")[1] === "w"; };
  var uciAt = function (k) { return rp.moves[k].from + rp.moves[k].to + (rp.moves[k].promotion || ""); };
  var look = async function (k, t, lines) {            // the engine's view of position k, always from White's side
    var r = await eng.analyse(rp.fens[k], t, lines), s = whiteAt(k) ? 1 : -1;
    var flip = function (x) { return { cp: x.cp === null ? null : x.cp * s, mate: x.mate === null ? null : x.mate * s, pv: x.pv }; };
    var out = flip(r); if (r.alts) out.alts = r.alts.map(flip);
    return out;
  };
  var chances = function (k, p) { return whiteAt(k) ? winPct(p) : 100 - winPct(p); };      // for the side that moves in position k
  // A move is judged by comparing the engine's view before it with its view after it. Both views must
  // come from an equally long look, or part of the difference is only the extra depth. pos holds the
  // first look at every position and deep the closer look at some. The closer looks are used for a
  // move only when both of its positions have one (or when the move is the closer look's first
  // choice, which needs no comparison).
  var views = function (k) {
    if (deep[k] && deep[k + 1]) return [deep[k], deep[k + 1]];
    if (deep[k] && deep[k].pv[0] === uciAt(k)) return [deep[k], pos[k + 1]];
    return [pos[k], pos[k + 1]];
  };
  var dropAt = function (k) { var v = views(k); return v[0].pv[0] === uciAt(k) ? 0 : Math.max(0, chances(k, v[0]) - chances(k, v[1])); };
  var mateMissed = function (k) {
    var v = views(k), s = whiteAt(k) ? 1 : -1;
    return v[0].mate !== null && v[0].mate * s > 0 && !(v[1].mate !== null && v[1].mate * s > 0) && v[0].pv[0] !== uciAt(k);
  };
  var retakes = function (k) { return k > 0 && /x/.test(rp.sans[k - 1]) && rp.moves[k - 1].to === rp.moves[k].to; };
  var offers = function (k) { return offersPiece(rp.fens[k], rp.fens[k + 1], rp.moves[k].to) || uncoversPiece(rp.fens[k], rp.fens[k + 1], rp.moves[k].to); };
  await eng.newGame();
  // First pass: every position once. Known opening moves need less thought, and the time saved is spent below.
  var quick = Math.max(60, Math.round(ms / 3)), saved = 0;
  for (var i = 0; i <= n; i++) {
    stop();
    if (i === n && rp.over) {
      pos.push(rp.over === "mate" ? { cp: null, mate: whiteAt(i) ? -1 : 1, pv: [] } : { cp: 0, mate: null, pv: [] });
    } else {
      var t = i < n && isBook(rp.sans, i + 1) ? quick : ms; saved += ms - t;
      pos.push(await look(i, t));
    }
    if (onProgress) onProgress(i / n * 0.8, { ply: Math.min(i + 1, n), n: n });
  }
  // Second pass: a longer look, with the two best moves side by side, at the moves that matter most.
  // Your mistakes come first (so the explanation rests on a deeper line), then your candidates for a
  // great move, then the same for your opponent: their mistakes decide whether your next move was a miss.
  var deepMs = Math.min(2500, ms * 2), budget = saved + n * ms * 0.15, extra = n * ms * 0.35, jobs = [];
  for (i = 0; i < n; i++) {
    var own = whiteAt(i) === meWhite, d0 = dropAt(i);
    if (d0 >= MISTAKE || mateMissed(i)) jobs.push({ i: i, bad: true, own: own, rank: (own ? 1000 : 400) + d0, cost: deepMs * 2 });
    else if (pos[i].pv[0] === uciAt(i) && !isBook(rp.sans, i + 1) && !retakes(i)) {
      // Where a side is winning anyway there is usually more than one good move. The exceptions are worth a
      // look: a move that gives material up, and the answer to a slip, which may be the only one that punishes it.
      var gives = offers(i), slipped = i > 0 && dropAt(i - 1) >= MISTAKE;
      var rank = (gives ? 500 : 0) + (slipped ? 200 : 0) + (/[x+]/.test(rp.sans[i]) ? 50 : 0);
      if (rank && (gives || slipped || chances(i, pos[i]) < 95)) jobs.push({ i: i, bad: false, own: own, rank: own ? rank : rank / 2, cost: deepMs });
    }
  }
  jobs.sort(function (a, b) { return b.rank - a.rank; });
  var chosen = [], badTaken = 0;
  jobs.forEach(function (j) {
    if (!j.bad || (j.cost > budget && !(j.own && badTaken < 2))) return;      // your two worst mistakes always get their closer look
    budget -= j.cost; chosen.push(j); if (j.own) badTaken++;
  });
  // The candidates have time of their own (and what the mistakes left over). In a game full of mistakes the
  // mistakes would otherwise use it all, and no move could be called great or brilliant.
  extra += Math.max(0, budget);
  jobs.forEach(function (j) { if (j.bad || j.cost > extra) return; extra -= j.cost; chosen.push(j); });
  for (var q = 0; q < chosen.length; q++) {
    stop();
    var job = chosen[q], k = job.i;
    deep[k] = await look(k, deepMs, 2);
    // The position after the move gets the same closer look whenever the two are going to be compared.
    if ((job.bad || deep[k].pv[0] !== uciAt(k)) && !deep[k + 1]) deep[k + 1] = k + 1 === n && rp.over ? pos[k + 1] : await look(k + 1, deepMs);
    if (onProgress) onProgress(0.8 + 0.2 * (q + 1) / chosen.length, { deep: true });
  }
  var phase = "o", plies = [], moments = [];
  for (i = 0; i < n; i++) {
    phase = phaseAt(rp.fens[i], phase);
    var white = whiteAt(i), v = views(i), p0 = v[0], p1 = v[1];
    var before = chances(i, p0), after = chances(i, p1);
    var played = uciAt(i);
    var best = p0.pv[0] || "";
    var drop = best === played ? 0 : Math.max(0, before - after);
    var acc = Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * drop) - 3.1669));
    var missedMate = mateMissed(i), slip = slipBefore(plies, i);
    var kind = classifyMove({ drop: drop, best: best === played, missedMate: missedMate, legal: new Chess(rp.fens[i]).moves().length,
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
        else if (second && before >= 30 && before - other >= MISTAKE + 2 && other < 75 && new Chess(rp.fens[i]).moves().length >= 3 &&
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
    wp: pos.map(function (p, k) { p = deep[k] || p; return Math.round(meWhite ? winPct(p) : 100 - winPct(p)); }),     // your winning chances per position
    kinds: plies.map(function (p) { return KIND_CODE[p.kind] || "-"; }).join(""),
    phases: plies.map(function (p) { return p.phase; }).join(""),
    moments: moments, ph: ph, acc: avg(mine), oppAcc: avg(theirs),
    blunder: count(mine, "blunder"), mistake: count(mine, "mistake"), inaccuracy: count(mine, "inaccuracy"), miss: count(mine, "miss"),
    great: count(mine, "great"), brilliant: count(mine, "brilliant"),
    estRating: { me: estRating(avg(mine), mine.length, g.ur), opp: estRating(avg(theirs), theirs.length, g.or) }
  };
}
/* The class of one move. bot.py has the same rule (classify_move), so both give a game the same classes.
     drop: winning chances lost by the move, in points.   best: it was the engine's first choice.
     legal: how many legal moves there were.
     gift: the opponent has just slipped (see slipBefore).   was: the mover's chances before that slip.
     before: the mover's chances before this move.   after: the mover's chances after it.
   Forced: there was nothing else to play.
   Miss: the opponent slipped and this move let the chance go. Either it left things no worse than they
   were before the slip, or the slip had handed the mover a winning position that this move gave back
   (Chess.com: a missed opportunity to gain a winning position, often with an equal or worse outcome).
   A bad move that does neither is a mistake or a blunder as usual. */
function classifyMove(m) {
  if (m.legal === 1) return "forced";
  var kind = m.drop >= BLUNDER ? "blunder" : (m.drop >= MISTAKE || m.missedMate) ? "mistake" : m.drop >= INACCURACY ? "inaccuracy"
    : m.best ? "best" : m.drop < EXCELLENT ? "excellent" : "";
  if ((kind === "blunder" || kind === "mistake") && m.gift &&
      (m.after >= m.was - INACCURACY || (m.was < WINNING && m.before >= WINNING))) return "miss";
  return kind;
}
// The opponent's slip that move i can still answer: their last move, or the one before it when both sides
// have played sound moves since (the chance is still on the board). plies: the moves judged so far, each
// with kind and before. Returns that move, or null. Same rule as slip_before in bot.py.
function slipBefore(plies, i) {
  var bad = function (p) { return !!p && (p.kind === "blunder" || p.kind === "mistake" || p.kind === "miss"); };
  if (bad(plies[i - 1])) return plies[i - 1];
  if (bad(plies[i - 3]) && !bad(plies[i - 2]) && plies[i - 2].kind !== "inaccuracy") return plies[i - 3];
  return null;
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
  if (!rep || rep.src !== "bot" || !rep.moments || !rp) return false;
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


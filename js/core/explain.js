"use strict";
/* The tactic behind a move, if it has one. `uci` is played in `fen`; `next` is the engine's line after it
   (the other side's reply, then the follow-up). Everything named here is checked against that line: a fork
   only counts if the forking piece really takes one of its targets next. Returns {k: kind, san, ...} or null. */
function motifOf(fen, uci, next) {
  var c = new Chess(fen), A = c.turn() === "w", g0 = gridOf(fen), m = c.move(uciToMove(uci));
  if (!m) return null;
  var g1 = gridOf(c.fen()), pt = m.promotion || m.piece, to = m.to, san = m.san;
  if (c.in_checkmate()) return { k: backRankMate(g1, to, pt, !A) ? "backrank" : "mate", san: san };
  next = next || [];
  var line = new Chess(c.fen()), reply = next[0] ? line.move(uciToMove(next[0])) : null, follow = reply && next[1] ? line.move(uciToMove(next[1])) : null;
  var took = follow && follow.captured && follow.flags.indexOf("e") < 0 ? follow : null;      // what the follow-up wins
  var theirs = Object.keys(g1).filter(function (s) { return g1[s].w !== A; });
  var hit = theirs.filter(function (s) { return attackers(g1, s, A).indexOf(to) >= 0; });      // what the moved piece now attacks
  // fork: the moved piece attacks two things that matter and takes one of them next
  var real = hit.filter(function (s) { var x = g1[s]; return x.t === "k" || (x.t !== "p" && (pieceWorth(x.t) > pieceWorth(pt) || exchange(g1, s, A) > 0)); });
  if (real.length >= 2 && took && follow.from === to && real.indexOf(follow.to) >= 0 && g1[follow.to].t !== "k")
    return { k: "fork", san: san, by: pt, targets: real.map(function (s) { return g1[s].t; }), won: follow.captured };
  // discovered attack: moving the piece opens a line for another one behind it
  var disc = null;
  theirs.forEach(function (s) {
    var x = g1[s]; if (x.t === "p") return;
    var was = attackers(g0, s, A);
    attackers(g1, s, A).forEach(function (a) {
      if (a === to || was.indexOf(a) >= 0) return;
      var mid = between(a, s); if (!mid || mid.indexOf(m.from) < 0) return;
      if (x.t !== "k" && !(pieceWorth(x.t) > pieceWorth(g1[a].t) || exchange(g1, s, A) > 0)) return;
      if (!disc || x.t === "k") disc = { target: x.t, sq: s, by: g1[a].t, from: a };
    });
  });
  if (disc && took && (follow.from === to || (follow.from === disc.from && follow.to === disc.sq)))
    return { k: "discovered", san: san, check: disc.target === "k", by: disc.by, target: disc.target, won: follow.captured };
  // skewer and pin: a bishop, rook or queen lines up two pieces
  if (pt === "b" || pt === "r" || pt === "q") {
    for (var i = 0; i < hit.length; i++) {
      var X = hit[i], back = beyond(g1, to, X); if (!back || g1[back].w === A) continue;
      var front = g1[X], rear = g1[back];
      if (rear.t !== "k" && pieceWorth(rear.t) >= 3 && (front.t === "k" || (pieceWorth(front.t) > pieceWorth(rear.t) && pieceWorth(front.t) > pieceWorth(pt)))) {
        if (took && follow.from === to && follow.to === back) return { k: "skewer", san: san, front: front.t, back: rear.t, won: follow.captured };
      } else if (front.t !== "k" && pieceWorth(front.t) >= 3 && (rear.t === "k" || (pieceWorth(rear.t) > pieceWorth(front.t) && pieceWorth(rear.t) > pieceWorth(pt)))) {
        var walk = new Chess(c.fen()), lost = false;
        for (var j = 0; j < 4 && j < next.length; j++) { var w = walk.move(uciToMove(next[j])); if (!w) break; if (j % 2 === 1 && w.captured && w.to === X && w.captured === front.t) lost = true; }
        if (lost) return { k: "pin", san: san, piece: front.t, to: rear.t, sq: X };
      }
    }
  }
  // trapped piece: it is attacked and every square it could go to loses it as well
  if (!m.captured) for (i = 0; i < hit.length; i++) {
    var T = hit[i], tp = g1[T]; if (tp.t === "k" || pieceWorth(tp.t) < 3 || exchange(g1, T, A) <= 0) continue;
    var safe = c.moves({ square: T, verbose: true }).some(function (mv) {
      var cc = new Chess(c.fen()); cc.move(mv);
      return exchange(gridOf(cc.fen()), mv.to, A) - (mv.captured ? pieceWorth(mv.captured) : 0) <= 0;
    });
    var now = reply && reply.from === T ? reply.to : T;
    if (!safe && took && follow.to === now && follow.captured === tp.t) return { k: "trapped", san: san, piece: tp.t, sq: T };
  }
  // taking a defender first, then the piece it was guarding
  if (m.captured && exchange(g0, to, A) <= 0 && took && follow.to !== to && g0[follow.to] && g0[follow.to].w !== A && attackers(g0, follow.to, !A).indexOf(to) >= 0)
    return { k: "defender", san: san, piece: follow.captured, sq: follow.to };
  // simply taking a piece that wasn't protected well enough
  if (m.captured && m.flags.indexOf("e") < 0 && exchange(g0, to, A) > 0)
    return { k: "hanging", san: san, piece: m.captured, sq: to, free: attackers(g0, to, !A).length === 0 };
  return null;
}
// The first tactic in a line: at its first move or, failing that, a few moves on. Moves 0, 2, 4... of `pv`
// belong to the side playing the tactic; `from` is the first of them to look at.
function lineMotif(fen, pv, from) {
  var c = new Chess(fen);
  for (var k = 0; k <= 6 && k < pv.length; k += 2) {
    if (k >= (from || 0)) {
      var mo = motifOf(c.fen(), pv[k], pv.slice(k + 1));
      if (mo && mo.k !== "mate" && (k === 0 || (mo.k !== "hanging" && mo.k !== "defender"))) { mo.deep = k > 0; return mo; }
    }
    if (!c.move(uciToMove(pv[k])) || !pv[k + 1] || !c.move(uciToMove(pv[k + 1]))) break;
  }
  return null;
}
function laterText(mo, mine, sides) { var t = motifText(mo, mine, sides); return mo.deep ? "A few moves on, " + t.replace(/^After /, "after ") : t; }
function piecesNamed(types) {               // "king and rook", "two rooks", with the king first
  var order = ["k", "q", "r", "b", "n", "p"], parts = [];
  order.forEach(function (t) { var n = types.filter(function (x) { return x === t; }).length; if (n) parts.push(n > 1 ? ["", "", "two", "three", "four"][Math.min(n, 4)] + " " + PIECE_NAME[t] + "s" : PIECE_NAME[t]); });
  return listText(parts);
}
// A tactic in words. mine: true when you are the one playing it, false when it is played against you.
// sides: {a, v} names the two players instead ("White’s ", "Black’s "), for boards where neither side is "you".
function motifText(mo, mine, sides) {
  var v = sides ? sides.v : mine ? "their " : "your ", a = sides ? sides.a : mine ? "your " : "their ", N = PIECE_NAME, s = mo.san;
  if (sides) mine = true;
  if (mo.k === "backrank") return s + " is a back-rank checkmate: the king is boxed in by its own pieces.";
  if (mo.k === "fork") {
    var fork = mo.by === "n" || mo.by === "p", many = mo.targets.length > 2;
    return s + (fork ? " forks " : " attacks ") + v + piecesNamed(mo.targets) + (fork ? "" : " at once") + (mine ? "." : ", and you can’t save " + (many ? "them all." : "both."));
  }
  if (mo.k === "discovered") return mo.check ? s + " is a discovered check from " + a + N[mo.by] + ", and it costs " + (mine ? "them" : "you") + " the " + N[mo.won] + "."
    : s + " uncovers an attack from " + a + N[mo.by] + " on " + v + N[mo.target] + (mine ? "." : ", and you can’t meet both threats.");
  if (mo.k === "pin") return s + " pins " + v + N[mo.piece] + " to " + v + N[mo.to] + (mine ? ", and it can’t be saved." : ", and the pinned " + N[mo.piece] + " is lost.");
  if (mo.k === "skewer") return s + (mo.front === "k" ? " checks " : " attacks ") + v + N[mo.front] + ", and the " + N[mo.back] + " behind it falls.";
  if (mo.k === "trapped") return "After " + s + " " + v + N[mo.piece] + " on " + mo.sq + " has no safe square.";
  if (mo.k === "defender") return s + " removes the defender of " + v + N[mo.piece] + " on " + mo.sq + ".";
  if (mo.k === "hanging") return v.charAt(0).toUpperCase() + v.slice(1) + N[mo.piece] + " on " + mo.sq + (mo.free ? " was undefended." : " wasn’t defended well enough.");
  return "";
}
// How you could punish your opponent's slip. fenAfter: the position after their move, you to move; pv: the
// engine's best line there; p: its view of that position (from White's side). Says what the best reply wins,
// and the tactic behind it, only as far as the line backs it. Returns {why, t} or null when there is nothing sure to say.
function punishSlip(fenAfter, pv, p, meWhite) {
  if (!pv || !pv[0]) return null;
  var sgn = meWhite ? 1 : -1, san = sanOf(fenAfter, pv[0]); if (!san) return null;
  if (/#/.test(san)) return { why: san + " is checkmate.", t: "mate" };
  if (p && p.mate !== null && p.mate !== undefined && p.mate * sgn > 0) return { why: san + " starts a forced checkmate in " + Math.abs(p.mate) + ".", t: "mate" };
  var mo = null; try { mo = lineMotif(fenAfter, pv, 0); } catch (e) {}
  var point = mo ? laterText(mo, true) : "";
  for (var h = 3; h <= 7; h += 2) {
    var tr = tradeAlong(fenAfter, pv, meWhite, h);
    if (tr.myPromo && !tr.oppPromo && tr.balance >= 1) return { why: san + " wins material: your pawn gets through to promote." + (point ? " " + point : ""), t: "promo" };
    if (tr.balance < 1) continue;
    var net = netOut(tr.won, tr.lost);
    var what = !net[0].length ? "material" : piecesText(net[0], false) + (net[1].length ? " for " + piecesText(net[1], false) : "");
    // "cxd5 forks their king and rook." reads "It forks their king and rook." after the sentence that names the move
    // "Their pawn on b4 wasn't defended" next to "wins the queen" talks about the wrong piece
    var said = point && !(mo.k === "hanging" && net[0].indexOf(mo.piece) < 0) ? point : "";
    var then = !said ? "" : said.indexOf(san + " ") === 0 ? " It " + said.slice(san.length + 1) : " " + said;
    return { why: san + " wins " + what + "." + then, t: mo ? mo.k : "material" };
  }
  return point ? { why: point, t: mo.k } : null;
}
// How the opponent punishes the move you played: {t: kind, text} or null.
function punishHow(fenBefore, playedUci, replyPv) {
  var c = new Chess(fenBefore), meW = c.turn() === "w", gB = gridOf(fenBefore), pm = c.move(uciToMove(playedUci));
  if (!pm || !replyPv[0]) return null;
  var gA = gridOf(c.fen()), mo = motifOf(c.fen(), replyPv[0], replyPv.slice(1));
  if (mo && mo.k === "mate") return null;
  if (!mo) {
    // they take something, and you can't take back because another of your pieces is attacked as well
    var rc = new Chess(c.fen()), r = rc.move(uciToMove(replyPv[0]));
    if (r && r.captured && replyPv[1] && replyPv[1].slice(2, 4) !== r.to) {
      var gR = gridOf(rc.fen());
      var loose = Object.keys(gR).filter(function (s) { return gR[s].w === meW && gR[s].t !== "k" && s !== r.to && pieceWorth(gR[s].t) >= 3 && exchange(gR, s, !meW) > 0; });
      if (loose.length && attackers(gR, r.to, meW).length)
        return { t: "double", text: "After " + r.san + " you would like to take back, but your " + PIECE_NAME[gR[loose[0]].t] + " on " + loose[0] + " is attacked as well, and you can’t do both." };
    }
    mo = lineMotif(c.fen(), replyPv, 2);
    return mo ? { t: mo.k, text: laterText(mo, false) } : null;
  }
  if (mo.k !== "hanging") return { t: mo.k, text: motifText(mo, false) };
  var sq = mo.sq, name = PIECE_NAME[mo.piece], from = replyPv[0].slice(0, 2), mid = between(from, sq);
  if (sq === pm.to) return { t: "hanging", text: mo.free ? "The piece you moved can simply be taken." : "The " + name + " you moved isn’t safe on " + sq + "." };
  if (exchange(gB, sq, !meW) > 0) return { t: "hanging", text: "Your " + name + " on " + sq + " was already under attack, and this move leaves it there." };
  if (attackers(gB, sq, meW).indexOf(pm.from) >= 0 && attackers(gA, sq, meW).indexOf(pm.to) < 0) return { t: "defender", text: "The piece you moved was guarding your " + name + " on " + sq + "." };
  if (mid && mid.indexOf(pm.from) >= 0) return { t: "line", text: "Moving it opens the line to your " + name + " on " + sq + "." };
  return { t: "hanging", text: "Your " + name + " on " + sq + (mo.free ? " is left undefended." : " is left without enough protection.") };
}
// What the better move would have done, to finish the sentence "Better was Nf3, which ...". "" when there is nothing sure to say.
function bestDoes(fenBefore, playedUci, bestPv, replyPv, posBefore, posAfter, meWhite) {
  var c = new Chess(fenBefore), gB = gridOf(fenBefore), b = c.move(uciToMove(bestPv[0])); if (!b) return "";
  var gBest = gridOf(c.fen()), sgn = meWhite ? 1 : -1, N = PIECE_NAME;
  if (c.in_checkmate()) return "is checkmate";
  if (posBefore.mate !== null && posBefore.mate * sgn > 0) return "forces checkmate in " + Math.abs(posBefore.mate);
  var cp = new Chess(fenBefore), pm = cp.move(uciToMove(playedUci)), r = pm && replyPv[0] ? cp.move(uciToMove(replyPv[0])) : null;
  if (r && r.captured && r.flags.indexOf("e") < 0 && r.to !== pm.to && gB[r.to] && gB[r.to].w === meWhite) {      // a piece of yours that the played move lost
    var lost = "your " + N[r.captured] + " on " + r.to, line = between(r.from, r.to);
    if (b.from === r.to) return "moves your " + N[r.captured] + " out of danger";
    if (b.to === r.from && b.captured) return "takes the " + N[b.captured] + " that was attacking " + lost;
    if (gBest[r.to] && exchange(gBest, r.to, !meWhite) <= 0) {
      if (attackers(gBest, r.to, meWhite).indexOf(b.to) >= 0) return "defends " + lost;
      if (line && line.indexOf(b.to) >= 0) return "blocks the attack on " + lost;
    }
  }
  if (posAfter.mate !== null && posAfter.mate * sgn < 0 && !(posBefore.mate !== null && posBefore.mate * sgn < 0)) return "keeps your king out of the mating attack";
  if (b.flags.indexOf("k") >= 0 || b.flags.indexOf("q") >= 0) return "gets your king to safety";
  if (b.promotion) return "promotes the pawn";
  if (b.captured && b.flags.indexOf("e") < 0) return (tradeAlong(fenBefore, bestPv, meWhite, 3).balance >= 1 ? "wins the " : "takes the ") + N[b.captured] + " on " + b.to;
  var rank = fileRank(b.to)[1];
  if (b.piece === "p" && (meWhite ? rank >= 4 : rank <= 3) && passedPawn(gBest, b.to, meWhite)) return "pushes your passed " + b.to[0] + "-pawn";
  return "";
}
// Returns {why: the explanation, t: its kind (fork, pin, hanging, mate, ...)}.
function explain(fenBefore, playedUci, bestPv, replyPv, posBefore, posAfter, meWhite, missedMate, bestSan) {
  var r = explainCore(fenBefore, playedUci, bestPv, replyPv, posBefore, posAfter, meWhite, missedMate, bestSan);
  return typeof r === "string" ? { why: r, t: "" } : r;
}
// The plain sentence used when no tactic explains a move. before/after: your winning chances (0-100).
// The words follow how much was lost, not only where the position ended up.
function fallbackText(before, after) {
  var lost = before - after;
  if (before >= 65 && after < 35) return "This turns a winning position into a losing one.";
  if (before >= 65) return after < 55 ? "This throws away your advantage."
    : lost >= 10 ? "This gives back a good part of your advantage."
    : "This lets a little of your advantage slip.";
  if (before >= 35 && after < 35) return lost >= 10 ? "This turns a level position into a bad one." : "This tips a balanced position against you.";
  if (before >= 35) return lost < 10 ? (after >= 45 ? "A small slip: the position stays about level." : "This gives your opponent a small edge.")
    : after >= 50 ? "This gives up your edge."
    : "This hands the advantage to your opponent.";
  return lost >= 10 ? "This makes a difficult position worse." : "This makes a difficult position a little worse.";
}
function explainCore(fenBefore, playedUci, bestPv, replyPv, posBefore, posAfter, meWhite, missedMate, bestSan) {
  var sgn = meWhite ? 1 : -1, how = null, mo = null;
  var tryIt = function (f) { try { return f(); } catch (e) { return null; } };      // a tactic that can't be worked out is simply left out
  if (missedMate) {
    mo = missedMate === 1 ? tryIt(function () { return motifOf(fenBefore, bestPv[0], []); }) : null;
    return { why: "You had a forced checkmate in " + missedMate + " starting with " + bestSan + (mo && mo.k === "backrank" ? ", a back-rank mate." : "."), t: "mate" };
  }
  if (posAfter.mate !== null && posAfter.mate * sgn < 0) {
    var n = Math.abs(posAfter.mate);
    if (n <= 1) {
      how = tryIt(function () { var c = new Chess(fenBefore); c.move(uciToMove(playedUci)); return motifOf(c.fen(), replyPv[0], []); });
      return { why: how && how.k === "backrank" ? "This allows " + how.san + ", a back-rank checkmate: your king is boxed in by its own pieces." : "This allows checkmate on the next move.", t: "mate" };
    }
    return { why: "This allows a forced checkmate in " + n + ".", t: "mate" };
  }
  // How many pawns the evaluation fell by. A claim about lost material has to fit this number.
  var swing = posBefore.mate !== null || posAfter.mate !== null ? 99 : (posBefore.cp - posAfter.cp) * sgn / 100;
  var horizons = [3, 5, 7];                // look at the immediate tactic first, then at longer lines
  for (var h = 0; h < horizons.length; h++) {
    var played = tradeAlong(fenBefore, [playedUci].concat(replyPv), meWhite, horizons[h]);
    var best = tradeAlong(fenBefore, bestPv, meWhite, horizons[h]);
    var worse = played.balance - best.balance;
    if (worse > -1 || swing < 0.5 * -worse) continue;
    if (played.oppPromo && !best.oppPromo) return { why: "This lets your opponent’s pawn promote.", t: "promo" };
    if (best.myPromo && !played.myPromo) return { why: "You could have promoted a pawn with " + bestSan + ".", t: "promo" };
    var worth = function (list) { return list.reduce(function (a, p) { return a + PIECE_VALUE[p]; }, 0); };
    if (played.balance <= -1) {
      var net = netOut(played.lost, played.won); if (!net[0].length || worth(net[0]) - worth(net[1]) < 1) continue;
      how = tryIt(function () { return punishHow(fenBefore, playedUci, replyPv); });
      return { why: "This loses " + piecesText(net[0], true) + (net[1].length ? " for " + piecesText(net[1], false) : "") + "." + (how ? " " + how.text : ""), t: how ? how.t : "material" };
    }
    if (best.balance >= 1) {
      var gain = netOut(best.won, best.lost);
      mo = tryIt(function () { return lineMotif(fenBefore, bestPv, 0); });
      var point = mo ? laterText(mo, true) : "";
      return { why: "You could have won " + (gain[0].length && !gain[1].length ? piecesText(gain[0], false) : "material") + " with " + bestSan + "." + (point ? " " + point : ""), t: mo ? "missed-" + mo.k : "missed" };
    }
  }
  var before = meWhite ? winPct(posBefore) : 100 - winPct(posBefore), after = meWhite ? winPct(posAfter) : 100 - winPct(posAfter);
  var text = fallbackText(before, after);
  // No material changes hands in the line, so look for the positional reason. Each one is a fact about the board.
  var extra = tryIt(function () {
    var c = new Chess(fenBefore), pm = c.move(uciToMove(playedUci)); if (!pm) return null;
    var walk = new Chess(c.fen()), checks = 0, runner = "";
    for (var k = 0; k < 8 && k < replyPv.length; k++) {
      var w = walk.move(uciToMove(replyPv[k])); if (!w) break;
      if (k % 2) continue;                                       // the opponent's moves in the line
      if (w.san.indexOf("+") >= 0 && k < 6) checks++;
      var rk = fileRank(w.to)[1];
      if (!runner && w.piece === "p" && (meWhite ? rk <= 2 : rk >= 5) && passedPawn(gridOf(walk.fen()), w.to, !meWhite)) runner = w.to[0];
    }
    if (runner && swing >= 1) return { t: "passed", text: " It lets their " + runner + "-pawn run: it is a passed pawn, and stopping it will cost you." };
    var g = gridOf(c.fen()), ksq = Object.keys(g).filter(function (s) { return g[s].t === "k" && g[s].w === meWhite; })[0], kf = ksq ? fileRank(ksq) : null;
    if (kf && pm.piece === "p" && Math.abs(pm.from.charCodeAt(0) - 97 - kf[0]) <= 1 && kf[1] === (meWhite ? 0 : 7) && (kf[0] >= 5 || kf[0] <= 2) && checks)
      return { t: "king", text: " The pawn move also opens up your own king, and the checks start coming." };
    return null;
  });
  if (extra) return { why: text + extra.text, t: extra.t };
  how = swing >= 1.5 ? tryIt(function () { return punishHow(fenBefore, playedUci, replyPv); }) : null;
  if (how && how.t !== "hanging" && how.t !== "defender" && how.t !== "line") return { why: text + " " + how.text, t: how.t };
  return { why: text + (swing >= 3 && after < 40 ? " It gives your opponent a decisive attack or a forced win of material."
    : swing >= 3 ? " Nothing is lost outright, but most of your advantage is gone."
    : " No material is lost at once; the damage is to your position."), t: "position" };
}


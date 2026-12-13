"use strict";
/* ---------- the coach on every move ----------
   Whatever game is on the board, the coach says something about the move just played: first what it
   does, read from the board alone (no engine), and then how good it was once the game is analysed.
   moveSays never judges a move. "Takes the undefended knight" is a fact of the board; "wins a knight"
   would be a claim about what follows, and only the engine's line can back that. */
var HOME_MINOR = { n: { b1: 1, g1: 1, b8: 1, g8: 1 }, b: { c1: 1, f1: 1, c8: 1, f8: 1 } };
// What move `uci` does in `fen`, as words that follow "It ": "takes back on d6", "develops your knight".
//   o.a, o.v   how to name the mover's pieces and the other side's ("your ", "their "; "the " when left out)
//   o.prev     {to, captured} of the move before it, when that was a capture
//   o.opening  the game is still in its opening      o.endgame  it is an endgame
//   o.sac      the move is known to be a sacrifice that works (a brilliant move)
function moveSays(fen, uci, o) {
  o = o || {};
  var c = new Chess(fen), A = c.turn() === "w", g0 = gridOf(fen), m = c.move(uciToMove(uci)); if (!m) return "";
  if (c.in_checkmate()) return "";
  var fenA = c.fen(), g1 = gridOf(fenA), N = PIECE_NAME, pt = m.piece, to = m.to, f = to[0];
  var a = o.a === undefined ? "the " : o.a, v = o.v === undefined ? "the " : o.v;
  var check = c.in_check(), tail = check ? ", with check" : "";
  if (m.flags.indexOf("k") >= 0 || m.flags.indexOf("q") >= 0)
    return "castles " + (m.flags.indexOf("k") >= 0 ? "kingside" : "queenside") + ": the king is tucked away and the rook comes into play" + tail;
  if (m.promotion) return (m.captured ? "takes " + v + N[m.captured] + " and " : "") + "promotes the pawn to a " + N[m.promotion] + tail;
  if (m.captured) {
    if (m.flags.indexOf("e") >= 0) return "takes " + v + "pawn en passant" + tail;
    if (o.sac && offersPiece(fen, fenA, to)) return "gives up " + a + N[pt] + " for " + v + N[m.captured] + " on " + to + tail;
    // a capture that leaves the capturing piece to be taken for more than it took: said as it is, not judged
    var risk = offersPiece(fen, fenA, to) ? ", though " + a + N[pt] + " can be taken there" : "";
    if (o.prev && o.prev.captured && o.prev.to === to)
      return (o.prev.captured === m.captured && m.captured !== "p" && !risk ? "takes back, and the " + N[m.captured] + "s are traded" : "takes back on " + to) + tail + risk;
    return "takes " + v + (attackers(g0, to, !A).length ? "" : "undefended ") + N[m.captured] + " on " + to + tail + risk;
  }
  if (o.sac && offersPiece(fen, fenA, to)) return "offers " + a + N[pt] + " on " + to + tail;
  if (pt !== "k" && pieceWorth(pt) >= 3 && legalExchange(fenA, to) > 0)       // it can be taken where it lands, and taking it pays
    return (check ? "gives check and leaves " : "leaves ") + a + N[pt] + " on " + to + " where it can be taken";
  var says = [], safe = pt === "k" || exchange(g1, to, !A) <= 0;      // the piece is not simply lost where it now stands
  if (safe && pt !== "p" && pt !== "k" && exchange(g0, m.from, !A) > 0) says.push("moves " + a + N[pt] + " out of danger");
  // what the piece attacks from its new square and did not attack before: something worth more than itself, or something loose
  var hit = !safe ? [] : Object.keys(g1).filter(function (s) {
    var x = g1[s];
    return x.w !== A && x.t !== "k" && x.t !== "p" && attackers(g1, s, A).indexOf(to) >= 0 && attackers(g0, s, A).indexOf(m.from) < 0 &&
      (pieceWorth(x.t) > pieceWorth(pt) || exchange(g1, s, A) > 0);
  }).sort(function (p, q) { return pieceWorth(g1[q].t) - pieceWorth(g1[p].t); });
  if (hit.length >= 2 && !check) says.push("attacks " + v + piecesNamed([g1[hit[0]].t, g1[hit[1]].t]) + " at once");
  else if (hit.length) { says.push((check ? "gives check and " : "") + "attacks " + v + N[g1[hit[0]].t] + " on " + hit[0] + (check ? " at the same time" : "")); tail = ""; }
  if (!says.length) {       // one of the mover's own pieces could be taken before the move and cannot be now
    var kept = Object.keys(g0).filter(function (s) {
      var x = g0[s];
      return x.w === A && s !== m.from && x.t !== "k" && pieceWorth(x.t) >= 3 && g1[s] && exchange(g0, s, !A) > 0 && exchange(g1, s, !A) <= 0;
    });
    if (kept.length) says.push("protects " + a + N[g0[kept[0]].t] + " on " + kept[0]);
  }
  if (!says.length) {
    var r = fileRank(to)[1], up = A ? r : 7 - r, pawns = Object.keys(g1).filter(function (s) { return s[0] === f && g1[s].t === "p"; });
    var mid = function (s) { var p = fileRank(s); return Math.max(Math.abs(p[0] - 3.5), Math.abs(p[1] - 3.5)); };
    if (o.opening && HOME_MINOR[pt] && HOME_MINOR[pt][m.from]) says.push("develops " + a + N[pt] + (pt === "b" && /^[bg][27]$/.test(to) ? " onto the long diagonal" : ""));
    else if (o.opening && pt === "p" && /^[de][45]$/.test(to)) says.push("takes space in the centre");
    else if (pt === "r" && m.from[0] !== f && !pawns.some(function (s) { return g1[s].w === A; })) says.push("puts " + a + "rook on the " + (pawns.length ? "half-open " : "open ") + f + "-file");
    else if (pt === "p" && up >= 4 && passedPawn(g1, to, A)) says.push("pushes " + a + "passed " + f + "-pawn" + (up === 6 ? ", one step from promotion" : ""));
    else if (pt === "k" && o.endgame && mid(to) < mid(m.from)) says.push("brings " + a + "king towards the centre");
  }
  if (!says.length) {
    if (check) return "gives check";
    says.push(pt === "p" ? "pushes " + a + f + "-pawn" : "moves " + a + N[pt] + " to " + to);
  }
  return says.slice(0, 2).join(" and ") + tail;
}
// What move i of the open game does. Kept, because it only changes when the analysis arrives.
function saysOf(G, i) {
  var rep = G.report;
  if (!G.said || G.said.rep !== rep) G.said = { rep: rep, at: {} };
  if (G.said.at[i] === undefined) {
    var text = "";
    try {
      var fen = G.fens[i], mv = G.moves[i], white = fen.split(" ")[1] === "w", mine = white === (G.meta.color === "white");
      var was = i > 0 && /x/.test(G.sans[i - 1]) ? G.moves[i - 1].to : "", ph = rep && rep.phases && rep.phases[i] || phaseAt(fen, "o");
      text = moveSays(fen, mv.from + mv.to + (mv.promotion || ""), { a: mine ? "your " : "their ", v: mine ? "their " : "your ",
        prev: was ? { to: was, captured: (gridOf(G.fens[i - 1])[was] || { t: "p" }).t } : null,
        opening: ph === "o", endgame: ph === "e" || phaseAt(fen, "") === "e", sac: !!rep && rep.kinds[i] === "r" });
    } catch (e) {}
    G.said.at[i] = text;
  }
  return G.said.at[i];
}
// How far your winning chances moved with move i, in words. "" when they barely moved, or not the way the class says.
function oddsMove(rep, i, up) {
  var a = rep.wp[i], b = rep.wp[i + 1], d = up ? b - a : a - b;
  if (!(d >= 3)) return "";
  return " Your chances " + (up ? (d >= 20 ? "jump" : "rise") : (d >= 20 ? "drop" : "slip")) + ' from <span class="num">' + a + '%</span> to <span class="num">' + b + '%</span>.';
}
// The coach's comment on move i of the open game (i = -1: the starting position), as HTML. It needs no
// engine, so it is there the moment you step onto a move. Your own blunders, mistakes and misses get their
// stored explanation instead (see renderGame); this covers every other move, and both players.
function coachLine(G, i) {
  var g = G.meta, rep = G.report, n = G.sans.length, meW = g.color === "white", opp = esc(g.opp);
  if (i < 0) return (g.guest ? "This is " + esc(g.guest) + "’s game" : "This is your game") + " with " + (meW ? "White" : "Black") + " against <b>" + opp + "</b>. " +
    (g.guest ? "I look at it from " + esc(g.guest) + "’s side, so “you” in my comments means " + esc(g.guest) + ". " : "") +
    (rep ? "Step through it and I’ll say something about every move." : "Step through it while I check every move with the engine.");
  var san = G.sans[i], B = "<b>" + esc(san) + "</b>", mine = (G.fens[i].split(" ")[1] === "w") === meW;
  var says = saysOf(G, i), It = says ? " It " + esc(says) + "." : "";
  if (/#/.test(san)) {
    var mo = null, mv = G.moves[i];
    try { mo = motifOf(G.fens[i], mv.from + mv.to + (mv.promotion || ""), []); } catch (e) {}
    return B + " is checkmate" + (mo && mo.k === "backrank" ? ", on the back rank: the king is boxed in by its own pieces." : ".") + (mine ? " Well played." : "");
  }
  if (!rep) return says ? B + " " + esc(says) + "." : B + ".";
  var cls = moveClass(G.sans, rep, i), seed = g.id + ":" + i, from = mine ? "" : " from " + opp;
  if (cls === "book") {
    var name = bookInfo(G.sans.slice(0, i + 1)).name, before = i ? bookInfo(G.sans.slice(0, i)).name : "";
    return B + " is opening theory" + (name && name !== before ? ": the " + esc(name) : "") + "." + It;
  }
  if (cls === "forced") return B + " is the only legal move.";
  if (cls === "brilliant") return B + " is brilliant" + from + ": a sacrifice that works." + It;
  if (cls === "great") return B + " is a great move" + from + ": nothing else was nearly as good." + It;
  if (cls === "best") return B + (mine ? pick(seed, [" is the best move here.", " is exactly right.", " is the engine’s first choice."]) : " is the best move for " + opp + " here.") + It;
  if (cls === "excellent") return B + (mine ? pick(seed, [" is an excellent move.", " is very nearly the best move.", " is a very good move."]) : " is an excellent move from " + opp + ".") + It;
  if (cls === "good") return B + (mine ? pick(seed, [" is a good move.", " is a sound move.", " is fine."]) : " is a good move from " + opp + ".") + It;
  if (cls === "inaccuracy") return B + " is slightly inaccurate" + from + "." + It + oddsMove(rep, i, !mine);
  var word = cls === "miss" ? "missed chance" : cls;
  if (mine) return B + " is a " + word + ".";
  if (cls === "miss") return B + " is a missed chance for " + opp + ": you had slipped, and this lets you off." + It + oddsMove(rep, i, true);
  var next = i + 1 < n ? moveClass(G.sans, rep, i + 1) : "", e = oppSlip(rep, i), good = /^(best|great|brilliant|mate)$/.test(next);
  var answer = good ? " You answered with the right move, <b>" + esc(G.sans[i + 1]) + "</b>." : /^(miss|mistake|blunder)$/.test(next) ? " You didn’t make the most of it." : "";
  if (e && e.why) {
    var mv = i + 1 < n ? G.moves[i + 1] : null, found = mv && mv.from + mv.to + (mv.promotion || "") === e.best;
    // a reply as good as the engine's own needs no second answer next to it
    if (found) answer = " You found the punishment: " + esc(e.why);
    else if (!good) answer = (i + 1 < n ? " You could have punished it: " : " The way to punish it: ") + esc(e.why) + answer;
  }
  return B + " is a " + word + " by " + opp + "." + It + oddsMove(rep, i, true) + answer;
}
// How to punish your opponent's slip at move i, from the report ({ply, kind, best, bestSan, line, why, t}), or null.
function oppSlip(rep, i) {
  var list = rep && rep.opp || [];
  for (var k = 0; k < list.length; k++) if (list[k].ply === i) return list[k];
  return null;
}
// The same on the analysis board, where you move for both sides: what the last move does, and how good it
// was once the engine has compared the positions before and after it. grade: "" while that is not known.
function analysisSays(A, hist, grade) {
  var n = hist.length, last = n ? hist[n - 1] : null;
  if (!last) return "Move the pieces for both sides. I’ll say what each move does, and how good it is as soon as the engine has looked.";
  var B = "<b>" + esc(last.san) + "</b>";
  if (/#/.test(last.san)) return B + " is checkmate.";
  var key = n + ":" + last.san + last.from, says;
  A.facts = A.facts || {};
  if (A.facts[key] === undefined) {
    A.facts[key] = "";
    try {
      var c = A.t.chess, back = c.undo(), fen = c.fen(); c.move(back);       // the position before the move
      var p = n > 1 ? hist[n - 2] : null;
      A.facts[key] = moveSays(fen, last.from + last.to + (last.promotion || ""), { prev: p && p.captured ? { to: p.to, captured: p.captured } : null,
        opening: phaseAt(fen, "o") === "o", endgame: phaseAt(fen, "") === "e" });
    } catch (e) {}
  }
  says = A.facts[key];
  var It = says ? " It " + esc(says) + "." : "", said = A.said[n] || "";
  if (!grade) return says ? B + " " + esc(says) + "." : B + ".";
  if (grade === "book") return B + " is opening theory." + It;
  if (grade === "best") return B + " is the best move here." + It;
  if (grade === "excellent") return B + " is an excellent move." + It + (said ? " " + said : "");
  if (grade === "good") return B + " is a good move." + It + (said ? " " + said : "");
  return B + " is " + (grade === "inaccuracy" ? "slightly inaccurate" : "a " + grade) + "." + (said ? " " + said : It);
}


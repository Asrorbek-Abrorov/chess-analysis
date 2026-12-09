"use strict";
/* ---------- ask the coach ----------
   Questions about the position on the board, answered from fresh engine lines: why a move was good or bad,
   and what the side that just moved is threatening. Answers come with arrows on the board. */
// How to speak about the side doing something. meWhite: your colour, or null on a board where neither side is "you".
function voice(actorWhite, meWhite) {
  if (meWhite === null || meWhite === undefined) {
    var w = actorWhite ? "White" : "Black", o = actorWhite ? "Black" : "White";
    return { who: w, low: w, s: "s", mine: true, sides: { a: w + "’s ", v: o + "’s " } };
  }
  var mine = actorWhite === meWhite;
  return { who: mine ? "You" : "Your opponent", low: mine ? "you" : "your opponent", s: mine ? "" : "s", mine: mine, sides: null };
}
// Join a move and the sentence about it: "Nc7+: it forks ..." when the sentence starts with the move itself.
function threadText(san, text) { return text.indexOf(san + " ") === 0 ? ": it " + esc(text.slice(san.length + 1)) : ". " + esc(text); }
// What would the side that just moved do with a second move in a row? That is its threat.
async function findThreat(eng, fen, meWhite) {
  var c = new Chess(fen), stm = c.turn() === "w", V = voice(!stm, meWhite);
  if (c.game_over()) return { html: "The game is over in this position.", arrows: [] };
  if (c.in_check()) return { html: "The king is in check. That is the threat: every legal move has to answer it.", arrows: [] };
  var p = fen.split(" "); p[1] = stm ? "b" : "w"; p[3] = "-";
  var free = p.join(" "), base = await eng.analyse(fen, 400), thr = await eng.analyse(free, 700);
  var san = sanOf(free, thr.pv[0]);
  if (!san) return { html: "I can’t see a threat here.", arrows: [] };
  var mv = uciToMove(thr.pv[0]), b = "<b>" + esc(san) + "</b>", text;
  var gain = winPct(thr) - (100 - winPct(base)), tr = tradeAlong(free, thr.pv, !stm, 3), won = netOut(tr.won, tr.lost)[0], mo = null;
  try { mo = lineMotif(free, thr.pv, 0); } catch (e) {}
  if (thr.mate !== null && thr.mate > 0) text = V.who + " threaten" + V.s + " checkmate" + (thr.mate === 1 ? " with " + b + "." : " in " + thr.mate + ", starting with " + b + ".");
  else if (gain < 6 && tr.balance < 1)
    return { html: "Nothing is threatened right now. With a free move " + V.low + " would play " + b + ", but it doesn’t win anything.", arrows: [{ from: mv.from, to: mv.to, c: ARROW.other }] };
  else if (mo && mo.k !== "hanging") text = V.who + " threaten" + V.s + " " + b + threadText(san, laterText(mo, V.mine, V.sides));
  else if (tr.balance >= 1 && won.length) text = V.who + " threaten" + V.s + " " + b + ", winning " + esc(piecesText(won, !V.mine && !V.sides)) + ".";
  else text = V.who + " threaten" + V.s + " " + b + ". It doesn’t win material at once, but it would make " + (V.sides ? V.sides.a : V.mine ? "your " : "their ") + "position much better.";
  var arrows = [{ from: mv.from, to: mv.to, c: ARROW.bad }], ans = sanOf(fen, base.pv[0]);
  if (ans) {
    var am = uciToMove(base.pv[0]), theirs = V.mine && !V.sides;
    text += " " + (theirs ? "Their best defence is " : "The best answer is ") + "<b>" + esc(ans) + "</b>.";
    arrows.push({ from: am.from, to: am.to, c: theirs ? ARROW.other : ARROW.good });
  }
  // line: the threat and how it goes on, for numbered arrows. extra: the answer, which is not part of that line.
  return { html: text, arrows: arrows, line: { fen: free, pv: thr.pv.slice(0, 3), cols: [ARROW.bad, ARROW.other] }, extra: arrows.slice(1) };
}
// Why move i of the open game was good or bad.
async function whyMove(eng, G, i) {
  var g = G.meta, rep = G.report, meWhite = g.color === "white", fenB = G.fens[i], fenA = G.fens[i + 1];
  var moverWhite = fenB.split(" ")[1] === "w", mine = moverWhite === meWhite, san = G.sans[i], cls = moveClass(G.sans, rep, i);
  var uci = G.moves[i].from + G.moves[i].to + (G.moves[i].promotion || "");
  var moment = rep.moments.filter(function (m) { return m.ply === i; })[0];
  if (cls === "mate") return { html: "Checkmate. There is nothing to add to that.", arrows: [] };
  if (cls === "book") return { html: "<b>" + esc(san) + "</b> is opening theory: a standard move that strong players choose in this position.", arrows: [] };
  var A = await eng.analyse(fenB, 700, 2), B = new Chess(fenA).game_over() ? null : await eng.analyse(fenA, 600);
  var bestSan = sanOf(fenB, A.pv[0]), replySan = B ? sanOf(fenA, B.pv[0]) : "", reply = replySan ? uciToMove(B.pv[0]) : null, arrows = [], html, mo = null;
  var sg = moverWhite ? 1 : -1, toW = function (x, k) { return { cp: x.cp === null ? null : x.cp * k, mate: x.mate === null ? null : x.mate * k, pv: x.pv }; };
  if (mine && moment) {
    // the reason is already written above the buttons, so show how the punishment actually goes
    var after = B ? Math.round(100 - winPct(B)) : 0;
    html = replySan ? pick(g.id + i, ["Here is how it goes wrong: ", "Follow the red arrow: ", "This is the punishment: "]) + "<b>" + esc(lineSan(fenA, B.pv, 5).join(" ")) + "</b>. After that you have about a " + after + "% chance to win, against " + rep.wp[i] + "% before the move."
      : esc(moment.why || "This move costs you.");
    if (reply) arrows.push({ from: reply.from, to: reply.to, c: ARROW.bad });
  } else if (mine && (A.pv[0] === uci || cls === "best" || cls === "great" || cls === "brilliant")) {
    var alt = A.alts && A.alts[1] && A.pv[0] === uci ? A.alts[1] : null;
    html = (cls === "brilliant" ? "A sacrifice that works. " : "") + "<b>" + esc(san) + "</b> " + (A.pv[0] === uci ? "is the engine’s first choice." : "is as good as anything here.");
    if (alt) {
      var gap = winPct(A) - winPct(alt), altSan = sanOf(fenB, alt.pv[0]);
      if (gap >= 12) html += " Nothing else comes close: the next best move, <b>" + esc(altSan) + "</b>, would leave you with about " + Math.round(winPct(alt)) + "% instead of " + Math.round(winPct(A)) + "%.";
      else if (gap < 4 && altSan) html += " <b>" + esc(altSan) + "</b> was about as good.";
    }
    try { mo = lineMotif(fenB, [uci].concat(B ? B.pv : []), 0); } catch (e) {}
    if (mo) html += " " + esc(laterText(mo, true));
    if (reply) { html += " Their best reply is <b>" + esc(replySan) + "</b>."; arrows.push({ from: reply.from, to: reply.to, c: ARROW.other }); }
  } else if (mine) {
    var drop = B ? Math.max(0, winPct(A) - (100 - winPct(B))) : 0;
    if (drop < INACCURACY || !B) html = "<b>" + esc(san) + "</b> is fine. The engine prefers <b>" + esc(bestSan) + "</b>, but there is very little in it.";
    else {
      var ex = explain(fenB, uci, A.pv, B.pv, toW(A, sg), toW(B, -sg), meWhite, 0, bestSan);
      html = esc(ex.why) + (ex.why.indexOf(bestSan) >= 0 ? "" : " The engine prefers <b>" + esc(bestSan) + "</b>.") + " That is about " + Math.round(winPct(A)) + "% for you instead of " + Math.round(100 - winPct(B)) + "%.";
      if (reply) arrows.push({ from: reply.from, to: reply.to, c: ARROW.bad });
    }
  } else {
    try { if (B) mo = lineMotif(fenA, B.pv, 0); } catch (e) {}
    var tail = replySan ? "<b>" + esc(replySan) + "</b>" + (mo ? threadText(replySan, laterText(mo, true)) : ".") : "";
    if (kindOf(rep, i)) html = "A slip by " + esc(g.opp) + ": <b>" + esc(bestSan) + "</b> was better." + (tail ? " You can punish it with " + tail : "");
    else html = (A.pv[0] === uci ? "A good move from " + esc(g.opp) + ", the engine’s first choice." : "A reasonable move from " + esc(g.opp) + ".") + (tail ? " Your best reply is " + tail : "");
    if (reply) arrows.push({ from: reply.from, to: reply.to, c: ARROW.good });
  }
  var last = arrows[arrows.length - 1];      // the reply and what follows it, for numbered arrows
  return { html: html, arrows: arrows, line: reply && last ? { fen: fenA, pv: B.pv.slice(0, 3), cols: [last.c, last.c === ARROW.other ? ARROW.good : ARROW.other] } : null };
}

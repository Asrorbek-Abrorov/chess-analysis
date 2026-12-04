"use strict";
/* Feedback on one game, measured against your own usual level (the average of your other analysed games).
   Returns [tone, html] pairs; tone is "up" (better than usual), "down" (worse), "flat" (about the same) or "info". */
function coachNotes(G) {
  var g = G.meta, rep = G.report, notes = [];
  var others = state.games.filter(function (x) { return x.a && x.id !== g.id && !x.local; });
  var usual = function (key) { var v = others.map(function (x) { return x.a[key]; }).filter(function (n) { return n !== null && n !== undefined; }); return v.length >= 3 ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : null; };
  var tone = function (diff, margin) { return diff >= margin ? "up" : diff <= -margin ? "down" : "flat"; };
  var pc = function (n) { return '<b class="num">' + Math.round(n) + '%</b>'; };
  var base = usual("acc");
  if (g.guest) notes.push(["info", "Accuracy " + pc(rep.acc) + " for " + esc(g.guest) + ". I look at this game from their side: “you” below means " + esc(g.guest) + "."]);
  else if (base === null) {
    notes.push(["info", "Accuracy " + pc(rep.acc) + ". Once three or more of your games are analysed, I’ll compare every game with your usual level, phase by phase."]);
  } else {
    var t = tone(rep.acc - base, 5);
    notes.push([t, (t === "up" ? pick(g.id + "u", ["One of your better games: ", "A strong game by your standards: ", "You played above your usual level here: "])
      : t === "down" ? pick(g.id + "d", ["Below your usual level: ", "Not your best game: ", "You have played better than this: "])
      : pick(g.id + "f", ["A typical game for you: ", "About your normal level: ", "Right around your average: "])) + pc(rep.acc) + " accuracy against your usual " + pc(base) +
      ' <span class="muted">(from your other ' + others.length + ' analysed games)</span>.']);
    [["o", "opening"], ["m", "middlegame"], ["e", "endgame"]].forEach(function (p) {
      var now = rep.ph[p[0]].acc, was = usual(p[0]); if (now === null || was === null) return;
      var tp = tone(now - was, 6);
      notes.push([tp, "You played the " + p[1] + (tp === "up" ? " better than usual: " : tp === "down" ? " worse than usual: " : " about as well as usual: ") + pc(now) + " against your normal " + pc(was) + "."]);
    });
    var ub = usual("b");
    if (ub !== null) {
      var tb = rep.blunder === 0 && ub >= 0.5 ? "up" : rep.blunder - ub >= 1 ? "down" : rep.blunder - ub <= -1 ? "up" : "flat";
      notes.push([tb, (rep.blunder === 0 ? "No blunders at all" : plural(rep.blunder, "blunder")) + " in this game; you average " + ub.toFixed(1) + " a game."]);
    }
  }
  // the best moves you found
  var stars = [], mineFirst = g.color === "white" ? 0 : 1, brilliant = false;
  rep.kinds.split("").forEach(function (k, j) { if (j % 2 === mineFirst && k === "r") brilliant = true; if (j % 2 === mineFirst && (k === "r" || k === "g") && G.fens[j]) stars.push(esc(moveNo(G.fens[j]) + " " + G.sans[j]) + (k === "r" ? "!!" : "!")); });
  if (stars.length) notes.push(["up", (brilliant ? pick(g.id + "s", ["A brilliant find: ", "This deserves a second look: "]) : pick(g.id + "s", ["Well found: ", "A move to be proud of: ", "Sharp play: "])) +
    '<b class="num">' + listText(stars.slice(0, 3)) + "</b>. " + (brilliant ? "Giving up material there was exactly right." : stars.length === 1 ? "It was the only move that kept the position." : "Each was the only move that kept the position.")]);
  // what kind of mistakes they were
  var habit = mistakeHabit(rep.moments);
  if (habit) notes.push(["down", habit]);
  // the turning point
  var mineWhite = g.color === "white", peak = { w: -1, ply: 0 }, low = { w: 101, ply: 0 };
  rep.wp.forEach(function (w, k) { if (k === 0) return; if (w > peak.w) peak = { w: w, ply: k }; if (w < low.w) low = { w: w, ply: k }; });
  var moveAt = function (ply) { return Math.ceil(ply / 2); };
  if (g.result !== "win" && peak.w >= 80) notes.push(["down", "You had a winning position around move " + moveAt(peak.ply) + " (about " + peak.w + "% to win) and " + (g.result === "loss" ? "lost" : "only drew") + " from there."]);
  else if (g.result === "win" && low.w <= 20) notes.push(["up", "You were in serious trouble around move " + moveAt(low.ply) + " (about " + low.w + "% to win) and fought back to win."]);
  if (rep.moments.length) {
    var worst = rep.moments.slice().sort(function (a, b) { return b.drop - a.drop; })[0];
    notes.push(["info", "Your costliest move was <b class=\"num\">" + esc(moveNo(G.fens[worst.ply]) + " " + G.sans[worst.ply]) + "</b>, a " + worst.kind + " in the " + PHASE_NAMES[rep.phases[worst.ply]].toLowerCase() + "." + (worst.why ? " " + esc(worst.why) : "")]);
  }
  // the clock
  if (timeControl(g)) {
    var blunders = rep.moments.filter(function (m) { return m.kind === "blunder"; });
    var rushed = blunders.filter(function (m) { var c = clockAt(g, m.ply); return c && c.before / c.base < 0.2; }).length;
    var quick = blunders.filter(function (m) { var c = clockAt(g, m.ply); return c && c.before / c.base >= 0.2 && c.spent < 3; }).length;
    if (blunders.length && rushed * 2 >= blunders.length) notes.push(["down", (rushed === blunders.length ? (rushed === 1 ? "Your blunder" : "All " + rushed + " of your blunders") : rushed + " of your " + blunders.length + " blunders") + " came with less than a fifth of your time left. The clock, more than the chess, cost you here."]);
    else if (quick) notes.push(["down", (quick === 1 ? "One blunder was" : quick + " blunders were") + " played in under 3 seconds with plenty of time on the clock. Slowing down on those moves would have caught " + (quick === 1 ? "it" : "them") + "."]);
    if (g.code === "timeout") notes.push(["down", "You lost on time" + (rep.wp[rep.wp.length - 1] >= 60 ? " in a position you were winning." : ".")]);
  }
  // this opening in your other games
  var same = g.guest ? [] : state.games.filter(function (x) { return !x.local && x.id !== g.id && x.family === g.family && x.color === g.color; });
  if (g.family !== "Unknown" && same.length >= 3) {
    var wins = same.filter(function (x) { return x.result === "win"; }).length;
    notes.push(["info", "You have played the " + esc(g.family) + " as " + g.color + " in " + same.length + " other games and won " + pct(wins, same.length) + " of them."]);
  }
  if (rep.moments.length && !g.guest) notes.push(["info", "The mistakes from this game are in your blunder trainer on the Train tab."]);
  return notes;
}

"use strict";
// The class of move i in an analysed game: mate, a bad class, book, brilliant, great, best, excellent, forced or good.
function moveClass(sans, rep, i) {
  if (/#/.test(sans[i])) return "mate";
  var bad = kindOf(rep, i); if (bad) return bad;
  if (isBook(sans, i + 1)) return "book";
  return { s: "best", e: "excellent", g: "great", r: "brilliant", f: "forced" }[rep.kinds[i]] || "good";
}
// The kinds of mistake a move can be, grouped the way a coach would talk about them.
var MISTAKE_GROUPS = {
  loose:    { name: "Pieces left to be taken", tags: ["hanging", "defender", "line", "double"],
              tip: "Before you let go of a piece, look at what attacks the square it lands on and what it stops defending." },
  tactic:   { name: "Tactics you walked into", tags: ["fork", "pin", "skewer", "discovered", "trapped"],
              tip: "After choosing a move, look once more at their checks, captures and knight jumps." },
  mate:     { name: "Checkmates allowed or missed", tags: ["mate", "backrank"],
              tip: "When the kings are under fire, look at every check first. Give your own king an escape square before the rooks leave the back rank." },
  missed:   { name: "Chances you missed", tags: ["missed", "promo"],
              tip: "When your opponent moves, ask what that move stopped defending. That is where the free material is." },
  material: { name: "Material lost in an exchange", tags: ["material"],
              tip: "Count the attackers and defenders on a square before you start trading there." },
  position: { name: "Positional mistakes", tags: ["position", "king", "passed"],
              tip: "When nothing is hanging, improve your worst piece and keep the pawns in front of your king where they are." }
};
var TACTIC_TIP = {
  fork: "You walked into a fork. After each move, check where their knights and queen can land with a double attack.",
  pin: "A pin cost you material. Be careful about lining up a piece in front of your king or queen.",
  skewer: "A skewer cost you material. Watch for your king or queen standing on the same line as another piece.",
  discovered: "A discovered attack caught you. When their piece stands in front of a bishop, rook or queen, ask what happens if it moves away.",
  trapped: "A piece of yours got trapped. Before a piece goes deep into their position, check that it has a way back."
};
function mistakeGroup(tag) {
  if (!tag) return "";
  var t = tag.indexOf("missed") === 0 ? "missed" : tag;
  for (var k in MISTAKE_GROUPS) if (MISTAKE_GROUPS[k].tags.indexOf(t) >= 0) return k;
  return "";
}
function mistakeHabit(moments) {            // one sentence about the pattern in a game's mistakes, or ""
  var n = {}, first = "";
  moments.forEach(function (m) { var k = mistakeGroup(m.t); if (!k) return; n[k] = (n[k] || 0) + 1; if (!first && TACTIC_TIP[m.t]) first = m.t; });
  if (n.loose >= 2) return (n.loose === moments.length ? "All " : "") + n.loose + " of your mistakes left a piece where it could be taken. " + MISTAKE_GROUPS.loose.tip;
  if (n.missed >= 2) return "You passed up " + n.missed + " chances to win material. " + MISTAKE_GROUPS.missed.tip;
  if (first) return TACTIC_TIP[first];
  if (n.mate) return MISTAKE_GROUPS.mate.tip;
  return "";
}

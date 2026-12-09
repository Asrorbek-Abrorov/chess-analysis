"use strict";
/* ---------- reading the board: who attacks what ----------
   chess.js knows the rules but not who attacks which square, so these few helpers work that out from a
   position. They ignore pins, so nothing they find is stated as a fact until the engine's line agrees. */
var FILES = "abcdefgh";
var KNIGHT_STEPS = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
var RAYS = [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]];      // four diagonals, then four straight lines
function gridOf(fen) {                      // {square: {t: piece letter, w: true for a white piece}}
  var g = {}, rows = fen.split(" ")[0].split("/");
  for (var r = 0; r < 8; r++) {
    var f = 0;
    for (var k = 0; k < rows[r].length; k++) {
      var ch = rows[r][k];
      if (/\d/.test(ch)) { f += +ch; continue; }
      g[FILES[f] + (8 - r)] = { t: ch.toLowerCase(), w: ch === ch.toUpperCase() }; f++;
    }
  }
  return g;
}
function sqAt(f, r) { return f < 0 || f > 7 || r < 0 || r > 7 ? null : FILES[f] + (r + 1); }
function fileRank(sq) { return [sq.charCodeAt(0) - 97, +sq[1] - 1]; }
function pieceWorth(t) { return t === "k" ? 100 : PIECE_VALUE[t]; }
function attackers(g, sq, white) {          // the squares of one side's pieces that attack `sq`
  var p = fileRank(sq), out = [], k, s, x;
  for (k = 0; k < 8; k++) { s = sqAt(p[0] + KNIGHT_STEPS[k][0], p[1] + KNIGHT_STEPS[k][1]); x = s && g[s]; if (x && x.w === white && x.t === "n") out.push(s); }
  for (k = 0; k < 8; k++) {
    var d = RAYS[k];
    for (var n = 1; n < 8; n++) {
      s = sqAt(p[0] + d[0] * n, p[1] + d[1] * n); if (!s) break;
      x = g[s]; if (!x) continue;
      if (x.w === white && (x.t === "q" || x.t === (k < 4 ? "b" : "r") || (n === 1 && (x.t === "k" || (k < 4 && x.t === "p" && d[1] === (white ? -1 : 1)))))) out.push(s);
      break;
    }
  }
  return out;
}
// What one side wins by starting to capture on `sq`, counting the recaptures (0 when taking doesn't pay).
function exchange(g, sq, white) {
  var target = g[sq]; if (!target) return 0;
  var att = attackers(g, sq, white); if (!att.length) return 0;
  att.sort(function (a, b) { return pieceWorth(g[a].t) - pieceWorth(g[b].t); });
  var g2 = {}; for (var k in g) g2[k] = g[k];
  g2[sq] = g[att[0]]; delete g2[att[0]];
  if (g[att[0]].t === "k" && attackers(g2, sq, !white).length) return 0;      // a king can't take a protected piece
  return Math.max(0, pieceWorth(target.t) - exchange(g2, sq, !white));
}
// The same question for the side to move in `fen`, but the first capture must be a legal move: a pinned
// piece, or a side that has to answer a check, cannot take. Used where the answer is shown as a fact.
function legalExchange(fen, sq) {
  var g = gridOf(fen), target = g[sq]; if (!target) return 0;
  var white = fen.split(" ")[1] === "w", best = 0;
  new Chess(fen).moves({ verbose: true }).forEach(function (m) {
    if (m.to !== sq || !m.captured || m.flags.indexOf("e") >= 0) return;
    var g2 = {}; for (var k in g) g2[k] = g[k];
    g2[sq] = g[m.from]; delete g2[m.from];
    best = Math.max(best, pieceWorth(target.t) - exchange(g2, sq, !white));
  });
  return best;
}
// Does a move leave the piece it moved where taking it costs the mover more than the move itself won?
// fenAfter is the position after the move, with the other side to move. This is the "sacrifice" half of a
// brilliant move. A rook that takes a protected knight counts (5 given for 3, and a pawn back at most).
// A pawn that promotes does not: what stands on the square is a new piece, and what was risked is a pawn.
function offersPiece(fenBefore, fenAfter, to) {
  var g0 = gridOf(fenBefore), g1 = gridOf(fenAfter), p = g1[to]; if (!p || p.t === "k" || pieceWorth(p.t) < 3) return false;
  for (var sq in g0) if (g0[sq].t === "p" && g0[sq].w === p.w && !g1[sq]) return false;      // the piece that moved was a pawn
  var was = g0[to];
  return legalExchange(fenAfter, to) - (was && was.w !== p.w ? pieceWorth(was.t) : 0) >= 1;
}
// The other way to give material up: the move uncovers another piece of the mover's, one that was safe
// before and can now be taken at a loss of two points or more beyond what the move won.
function uncoversPiece(fenBefore, fenAfter, to) {
  var g0 = gridOf(fenBefore), g1 = gridOf(fenAfter), p = g1[to]; if (!p) return false;
  var was = g0[to], won = was && was.w !== p.w ? pieceWorth(was.t) : 0;
  for (var sq in g1) {
    var x = g1[sq];
    if (sq === to || x.w !== p.w || x.t === "k" || pieceWorth(x.t) < 3 || !g0[sq] || g0[sq].t !== x.t) continue;
    if (exchange(g0, sq, !p.w) === 0 && legalExchange(fenAfter, sq) - won >= 2) return true;
  }
  return false;
}
function between(a, b) {                    // the squares strictly between two squares on one line, or null if they don't share a line
  var p = fileRank(a), q = fileRank(b), df = q[0] - p[0], dr = q[1] - p[1];
  if ((!df && !dr) || (df && dr && Math.abs(df) !== Math.abs(dr))) return null;
  var sf = df ? df / Math.abs(df) : 0, sr = dr ? dr / Math.abs(dr) : 0, out = [];
  for (var f = p[0] + sf, r = p[1] + sr; f !== q[0] || r !== q[1]; f += sf, r += sr) out.push(sqAt(f, r));
  return out;
}
function beyond(g, from, through) {         // the first piece standing behind `through`, seen from `from`
  var p = fileRank(from), q = fileRank(through), df = q[0] - p[0], dr = q[1] - p[1];
  var sf = df ? df / Math.abs(df) : 0, sr = dr ? dr / Math.abs(dr) : 0;
  for (var f = q[0] + sf, r = q[1] + sr; ; f += sf, r += sr) { var s = sqAt(f, r); if (!s) return null; if (g[s]) return s; }
}
function passedPawn(g, sq, white) {         // no enemy pawn in front of it on its own file or the two next to it
  var p = fileRank(sq);
  for (var f = p[0] - 1; f <= p[0] + 1; f++) for (var r = p[1] + (white ? 1 : -1); r >= 0 && r <= 7; r += white ? 1 : -1) {
    var s = sqAt(f, r), x = s && g[s]; if (x && x.t === "p" && x.w !== white) return false;
  }
  return true;
}
function backRankMate(g, to, pt, kingWhite) {      // mated on its own back rank, hemmed in by its own pieces
  var ksq = Object.keys(g).filter(function (s) { return g[s].t === "k" && g[s].w === kingWhite; })[0]; if (!ksq) return false;
  var k = fileRank(ksq), home = kingWhite ? 0 : 7;
  if (k[1] !== home || (pt !== "r" && pt !== "q") || fileRank(to)[1] !== home) return false;
  for (var f = k[0] - 1; f <= k[0] + 1; f++) { var s = sqAt(f, home + (kingWhite ? 1 : -1)); if (s && !(g[s] && g[s].w === kingWhite)) return false; }
  return true;
}


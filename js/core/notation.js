"use strict";
/* ---------- analysis ---------- */
function winPct(s) {                       // winning chances (0-100) for whoever the score s belongs to
  if (s.mate !== null) return s.mate > 0 ? 100 : 0;
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * s.cp)) - 1);
}
function evalText(s, sign) {               // s is from White's side; sign: 1 if the reader is White, -1 if Black
  if (s.mate !== null) { var m = s.mate * sign; return (m > 0 ? "M" : "−M") + Math.abs(m); }
  var p = Math.round(s.cp * sign / 10) / 10;
  return p === 0 ? "0.0" : (p > 0 ? "+" : "−") + Math.abs(p).toFixed(1);
}
function phaseAt(fen, current) {
  var parts = fen.split(" "), rows = parts[0].split("/");
  var pieces = (parts[0].match(/[nbrqNBRQ]/g) || []).length;
  if (current === "e" || pieces <= 6) return "e";
  if (current === "m") return "m";
  var blackBack = (rows[0].match(/[a-z]/g) || []).length, whiteBack = (rows[7].match(/[A-Z]/g) || []).length;
  if (pieces <= 10 || blackBack < 4 || whiteBack < 4 || +parts[5] > 15) return "m";
  return "o";
}
function replay(pgn) {                     // moves and positions of a stored game
  var c = new Chess();
  if (!c.load_pgn(pgn, { sloppy: true })) return null;
  var hist = c.history({ verbose: true });
  while (c.undo()) {}
  var fens = [c.fen()], sans = [], moves = [];
  hist.forEach(function (m) { c.move(m); fens.push(c.fen()); sans.push(m.san); moves.push({ from: m.from, to: m.to, promotion: m.promotion }); });
  return { fens: fens, sans: sans, moves: moves, over: c.in_checkmate() ? "mate" : c.game_over() ? "draw" : "" };
}
function sanList(pgn, limit) {             // the first moves of a stored game as plain text, without replaying it
  return pgn.replace(/\[[^\]]*\]/g, " ").replace(/\d+\.+/g, " ").trim().split(/\s+/)
    .filter(function (t) { return t && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t); }).slice(0, limit);
}
function uciToMove(u) { return { from: u.slice(0, 2), to: u.slice(2, 4), promotion: u.length > 4 ? u[4] : undefined }; }
function moveNo(fen) { var p = fen.split(" "); return p[5] + (p[1] === "w" ? "." : "…"); }
function sanOf(fen, uci) {                 // one engine move in normal notation, e.g. "Nxe5"
  if (!uci) return "";
  var m = new Chess(fen).move(uciToMove(uci)); return m ? m.san : "";
}
function lineSan(fen, ucis, limit) {       // an engine line in normal notation, with move numbers
  var c = new Chess(fen), out = [];
  for (var i = 0; i < Math.min(limit, ucis.length); i++) {
    var before = c.fen(), m = c.move(uciToMove(ucis[i]));
    if (!m) break;
    out.push((before.split(" ")[1] === "w" ? before.split(" ")[5] + ". " : i === 0 ? before.split(" ")[5] + "… " : "") + m.san);
  }
  return out;
}

/* Why a move was bad, in words. Follows the engine's line and looks at what gets captured. */
function tradeAlong(fen, ucis, meWhite, plies) {
  var c = new Chess(fen), lost = [], won = [], balance = 0, lastCapture = false, myPromo = false, oppPromo = false;
  for (var i = 0; i < ucis.length && (i < plies || (lastCapture && i < plies + 6)); i++) {
    var mine = (c.turn() === "w") === meWhite, m = c.move(uciToMove(ucis[i]));
    if (!m) break;
    lastCapture = !!m.captured;
    if (m.captured) { (mine ? won : lost).push(m.captured); balance += (mine ? 1 : -1) * PIECE_VALUE[m.captured]; }
    if (m.promotion) { balance += (mine ? 1 : -1) * (PIECE_VALUE[m.promotion] - 1); if (mine) myPromo = true; else oppPromo = true; }
  }
  return { lost: lost, won: won, balance: balance, myPromo: myPromo, oppPromo: oppPromo };
}
function piecesText(types, mine) {
  var order = ["q", "r", "b", "n", "p"], parts = [];
  order.forEach(function (t) {
    var n = types.filter(function (x) { return x === t; }).length; if (!n) return;
    var name = PIECE_NAME[t];
    parts.push(n > 1 ? ["", "", "two", "three", "four", "five", "six", "seven", "eight"][n] + " " + name + "s" : (t === "q" ? (mine ? "your " : "the ") : "a ") + name);
  });
  return listText(parts);
}
function netOut(a, b) {                     // drop pieces that were simply exchanged for the same kind
  a = a.slice(); b = b.slice();
  for (var i = a.length - 1; i >= 0; i--) { var j = b.indexOf(a[i]); if (j >= 0) { a.splice(i, 1); b.splice(j, 1); } }
  return [a, b];
}

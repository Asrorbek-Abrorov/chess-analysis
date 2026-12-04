"use strict";
/* ---------- the players' bars ---------- */
// What each side has taken, and who is ahead in material (lead > 0: White).
function material(fen) {
  var count = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } }, start = { p: 8, n: 2, b: 2, r: 2, q: 1 }, total = { w: 0, b: 0 };
  fen.split(" ")[0].replace(/[pnbrqPNBRQ]/g, function (ch) { var side = ch === ch.toLowerCase() ? "b" : "w", t = ch.toLowerCase(); count[side][t]++; total[side] += PIECE_VALUE[t]; return ch; });
  var lost = function (side) {             // the pieces this side no longer has; a pawn that became a queen is not a lost pawn
    var c = count[side], extra = 0, out = {};
    ["q", "r", "b", "n"].forEach(function (t) { out[t] = Math.max(0, start[t] - c[t]); extra += Math.max(0, c[t] - start[t]); });
    out.p = Math.max(0, start.p - c.p - extra);
    return out;
  };
  return { takenByWhite: lost("b"), takenByBlack: lost("w"), lead: total.w - total.b };
}
// One bar. p: {name, rating, white: this player's colour, fen, clock: text or "", turn: it is this player's move}
function hudHtml(p) {
  var m = material(p.fen), taken = p.white ? m.takenByWhite : m.takenByBlack, lead = p.white ? m.lead : -m.lead, icons = "";
  ["q", "r", "b", "n", "p"].forEach(function (t) {
    for (var k = 0; k < taken[t]; k++) icons += '<svg viewBox="0 0 100 100"' + (k === 0 && icons ? ' class="gap"' : '') + ' aria-hidden="true"><use href="#pc-' + t + '" class="' + (p.white ? "pb" : "pw") + '"/></svg>';
  });
  return '<i class="hud-dot' + (p.white ? "" : " b") + '"></i><span class="hud-name">' + esc(p.name) + '</span>' + (p.rating ? '<span class="hud-elo num">' + p.rating + '</span>' : '') +
    '<span class="hud-cap">' + icons + (lead > 0 ? '<b class="num">+' + lead + '</b>' : '') + '</span>' +
    (p.clock ? '<span class="hud-clock' + (p.turn ? " on" : "") + (/\d/.test(p.clock) ? "" : " say") + '">' + p.clock + '</span>' : '');
}
// The time one side had left in the position after `ply` moves of a stored game, as text ("" for a game without clocks).
function clockOf(g, ply, white) {
  var tc = timeControl(g); if (!tc || !g.clk || !g.clk.length) return "";
  for (var k = ply - 1; k >= 0; k--) if ((k % 2 === 0) === white && g.clk[k] !== undefined) return clockText(g.clk[k]);
  return clockText(tc.base);
}


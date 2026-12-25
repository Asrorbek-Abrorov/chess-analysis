"use strict";
/* ---------- the board ---------- */
function sqXY(sq, flip) { var f = sq.charCodeAt(0) - 97, r = +sq[1] - 1; return flip ? [(7 - f) * 100, r * 100] : [f * 100, (7 - r) * 100]; }
/* The pieces: a Staunton-style set drawn here, so the board and the share card use the same art.
   Each piece is a few plain shapes (`shapes`), drawn three times: thick in the rim colour, then filled,
   then once more as the edge that the shaded side and the highlight are cut to. `lines` are the
   collars and other details on top. The colours come from the side: class pw (White) or pb (Black). */
var PIECE_FOOT = '<path d="M23 89v-5c0-6 4-10 10-10h34c6 0 10 4 10 10v5z"/>';
var PIECE_WAIST = '<path d="M34 60h32l-2 4c0 4 2 7 6 10H30c4-3 6-6 6-10z"/>';
var PIECE_ART = {
  p: { shapes: '<circle cx="50" cy="31" r="13"/><path d="M38 45h24l-3 5c1 10 6 18 13 24H28c7-6 12-14 13-24z"/>' + PIECE_FOOT, lines: "M41 48h18M31 80h38" },
  n: { shapes: '<path d="M34 75c-2-13 4-22 12-30-5 1-10 5-16 7-5 1-9-2-9-7 0-3 2-5 4-8l12-13c2-3 5-5 9-6l2-10 8 8c14 6 23 24 20 59z"/>' + PIECE_FOOT,
       lines: "M59 22c9 10 12 28 11 50M26 46l2 1M31 80h38", dots: '<circle class="p-dot" cx="41" cy="30" r="2.7"/>' },
  b: { shapes: '<circle cx="50" cy="10" r="5"/><path d="M50 14c14 11 18 25 10 37H40c-8-12-4-26 10-37z"/><path d="M37 50h26l-3 5c0 8 5 14 12 19H28c7-5 12-11 12-19z"/>' + PIECE_FOOT,
       lines: "M57 26l-9 12M40 53h20M31 80h38" },
  r: { shapes: '<path d="M26 15h11v7h8v-7h10v7h8v-7h11v19l-7 7H33l-7-7z"/><path d="M35 40h30l3 34H32z"/><path d="M21 89v-5c0-6 4-10 10-10h38c6 0 10 4 10 10v5z"/>',
       lines: "M34 43h32M33 69h34M29 80h42" },
  q: { shapes: '<path d="M20 33l11 28h38l11-28-11 12-4.5-21-7 20-7.5-25-7.5 25-7-20-4.5 21z"/><circle cx="20" cy="30" r="4.6"/><circle cx="35.5" cy="21" r="4.6"/><circle cx="50" cy="16" r="5"/><circle cx="64.5" cy="21" r="4.6"/><circle cx="80" cy="30" r="4.6"/>' + PIECE_WAIST + PIECE_FOOT,
       lines: "M33 63h34M31 80h38" },
  k: { shapes: '<path d="M46 4h8v7h7v8h-7v8h-8v-8h-7v-8h7z"/><path d="M29 40c0-8 9-13 21-13s21 5 21 13c0 8-3 15-7 21H36c-4-6-7-13-7-21z"/>' + PIECE_WAIST + PIECE_FOOT,
       lines: "M41 31c-4 8-3 18 2 28M59 31c4 8 3 18-2 28M35 63h30M31 80h38" }
};
var PIECE_CSS = ".pw{--pf:#F8F2E4;--ps:#1E2A27;--pd:#DACBAA;--ph:#FFFFFF;--pl:#1E2A27;--pw:6.5}" +
  ".pb{--pf:#3B4B46;--ps:#F1E8D4;--pd:#25322E;--ph:#72877E;--pl:#F1E8D4;--pw:5}" +
  "symbol .p-rim{fill:var(--ps);stroke:var(--ps);stroke-width:var(--pw);stroke-linejoin:round}" +
  "symbol .p-fill{fill:var(--pf)}symbol .p-shade{fill:var(--pd)}symbol .p-shine{fill:var(--ph);opacity:.5}" +
  "symbol .p-line{fill:none;stroke:var(--pl);stroke-width:2.6;stroke-linecap:round;opacity:.6}symbol .p-dot{fill:var(--pl);opacity:.85}";
function pieceDefs() {
  return Object.keys(PIECE_ART).map(function (t) {
    var a = PIECE_ART[t];
    return '<clipPath id="pcl-' + t + '">' + a.shapes + '</clipPath><symbol id="pc-' + t + '" viewBox="0 0 100 100">' +
      '<g class="p-rim">' + a.shapes + '</g><g class="p-fill">' + a.shapes + '</g>' +
      '<g clip-path="url(#pcl-' + t + ')"><path class="p-shade" d="M60 0C73 34 73 66 60 100H100V0Z"/><path class="p-shine" d="M34 0C28 34 28 66 34 100H40C34 66 34 34 40 0Z"/></g>' +
      '<path class="p-line" d="' + a.lines + '"/>' + (a.dots || "") + '</symbol>';
  }).join("");
}
try {
  var pieceStyle = document.createElement("style"); pieceStyle.textContent = PIECE_CSS; document.head.appendChild(pieceStyle);
  document.getElementById("pdefs").insertAdjacentHTML("beforeend", pieceDefs());
} catch (e) {}
function pieceUse(t, white) { return '<use href="#pc-' + t + '" class="' + (white ? "pw" : "pb") + '" x="6" y="5" width="88" height="88"/>'; }
function pieceCode(p) { return p.w ? p.t.toUpperCase() : p.t; }

/* Board colours. The pieces stay the same on all of them. */
var BOARDS = {
  maple:    { name: "Maple & Walnut",   light: "#E8D5B0", dark: "#8C6B49" },
  slate:    { name: "Dark Slate",       light: "#AEB9C2", dark: "#4F5E6C" },
  green:    { name: "Tournament Green", light: "#ECEDD0", dark: "#6F9450" },
  midnight: { name: "Midnight",         light: "#8D99BA", dark: "#343F64" }
};
state.board = store.get("board", "maple");
state.fun = store.get("fun", false);            // playful words on the labels over key moves
function applyBoard() {
  var b = BOARDS[state.board] || BOARDS.maple;
  try { document.documentElement.style.setProperty("--maple", b.light); document.documentElement.style.setProperty("--walnut", b.dark); } catch (e) {}
}
applyBoard();

// o: {tints: {square: colour}, arrow: {from, to}, arrows: [{from, to, c: colour, n: step number}], dots: [squares],
//     badge: {sq, kind}, callout: {sq, kind, text}, live: true to accept taps, plain: true for no coordinates}
// A board is drawn in layers, bottom to top: squares, tints, the squares you mark yourself, pieces, marks
// (arrows, emblems, labels), the arrows you draw yourself (core/board-arrows.js) and effects. patchBoard() changes the layers of a board that is already on the screen instead of drawing a new one.
// boardSeen: the last two positions drawn, so a move can be animated properly (the piece it takes, the
// rook in castling), and what was drawn on top, so an arrow or emblem only animates the first time it appears.
var boardSeen = { place: "", map: {}, prev: {}, arrows: "", badge: "" };
// What the position itself puts on the board: a king in check, and at checkmate the two kings.
function boardInfo(fen) {
  var map = gridOf(fen), stm = fen.split(" ")[1] === "w", info = { place: fen.split(" ")[0], map: map, checked: "", mated: "", crown: "" };
  var ksq = Object.keys(map).filter(function (q) { return map[q].t === "k" && map[q].w === stm; })[0];
  if (ksq && attackers(map, ksq, !stm).length) {
    info.checked = ksq;
    try {
      if (new Chess(fen).in_checkmate()) { info.mated = ksq; info.crown = Object.keys(map).filter(function (q) { return map[q].t === "k" && map[q].w !== stm; })[0] || ""; }
    } catch (e) {}
  }
  return info;
}
function markKeys(o, place) {
  return [JSON.stringify(o.arrows || o.arrow || "") + place, (o.badge ? o.badge.sq + o.badge.kind : "") + (o.callout ? o.callout.text : "") + place];
}
function squaresHtml(flip, plain) {
  var s = "";
  for (var r = 0; r < 8; r++) for (var f = 0; f < 8; f++) {
    var sq = "abcdefgh"[f] + (r + 1), xy = sqXY(sq, flip), dark = (f + r) % 2 === 0;
    s += '<rect data-sq="' + sq + '" x="' + xy[0] + '" y="' + xy[1] + '" width="100" height="100" fill="' + (dark ? "var(--walnut)" : "var(--maple)") + '"/>';
    if (plain) continue;
    var edge = flip ? [7, 7] : [0, 0], ink = dark ? "var(--maple)" : "var(--walnut)";
    if (f === edge[0]) s += '<text pointer-events="none" x="' + (xy[0] + 5) + '" y="' + (xy[1] + 20) + '" font-size="17" font-family="var(--ui)" fill="' + ink + '">' + (r + 1) + '</text>';
    if (r === edge[1]) s += '<text pointer-events="none" x="' + (xy[0] + 84) + '" y="' + (xy[1] + 94) + '" font-size="17" font-family="var(--ui)" fill="' + ink + '">' + "abcdefgh"[f] + '</text>';
  }
  return s;
}
function tintsHtml(info, flip, tints) {
  var s = "", xy;
  for (var sq in tints) if (tints[sq]) { xy = sqXY(sq, flip); s += '<rect pointer-events="none" x="' + xy[0] + '" y="' + xy[1] + '" width="100" height="100" fill="' + tints[sq] + '"/>'; }
  if (info.checked) { xy = sqXY(info.checked, flip); s += '<rect pointer-events="none" x="' + xy[0] + '" y="' + xy[1] + '" width="100" height="100" fill="url(#chk)"/>'; }      // the king is in check
  return s;
}
/* ---------- the armies on the board ----------
   A side may play with portraits instead of the drawn set (core/army.js). A portrait belongs to one
   piece, not to a kind of piece, so a board that draws them has to know which knight is which: its slot.
   Everything below is for such a board only. A thumbnail, the share card and every board while both sides
   play the classic army are drawn by exactly the code that drew them before. */
function boardThemed(info) { return !info.classic && armyThemed(); }
// What a page hands to the board as o.slots: which knight, bishop and rook is which after `ply` moves of
// a game, and then after `line`, more moves played on from there (a retry, a line the coach shows).
// Nothing at all while both sides play the classic army: the options, and with them the board's
// signature, then stay what they were.
function boardSlots(startFen, moves, ply, line) {
  var s = slotsOfGame(startFen, moves, ply), k;
  if (!s) return undefined;
  for (k = 0; line && k < line.length; k++) s = slotStep(s, line[k]);
  return slotsBrief(s);
}
// The slot of every piece of a position, asked for once and kept with the position.
function boardSlotMap(info) {
  var out = {}, sq;
  if (info.slotOf) return info.slotOf;
  for (sq in info.map) out[sq] = slotAt(info, sq);
  info.slotOf = out;
  return out;
}
// The slots of the last two positions drawn, in step with boardSeen: `map` and `prevMap` are the very
// objects boardSeen.map and boardSeen.prev were when the slots were noted, which is how a reader can tell
// that they still belong together. A piece that was just taken is no longer in the position, but its
// portrait is wanted a moment longer (the copy that fades out, the capture effect), and so is the word
// of the last position on which element is which piece.
var boardWas = { map: null, slots: null, prevMap: null, prev: null };
function boardRecall(info) {
  var s = boardSlotMap(info);
  if (boardWas.map === boardSeen.map) boardWas.slots = s;      // the same position again: its slots as this board has them
  else boardWas = { map: boardSeen.map, slots: s, prevMap: boardWas.map, prev: boardWas.slots };
}
function boardWasSlots() { return boardWas.map === boardSeen.map && boardWas.prevMap === boardSeen.prev ? boardWas.prev : null; }
// What the options add to a position, once boardSeen knows it. True for a board that draws portraits.
function boardArmy(info, o) {
  if (o.plain) info.classic = true;
  if (o.slots) info.slots = o.slots;
  if (!boardThemed(info)) return false;
  info.low = o.badge && MOVE_CLASS[o.badge.kind] ? o.badge.sq : "";      // the emblem of a move sits where a portrait wears its role tag
  boardRecall(info);
  return true;
}
// The slot of the piece that stood on sq in the position drawn before this one (boardSeen.prev). That
// position's own slots are asked first. Without them: the piece's element, if it still has one, then the
// guess army.js makes from the positions it has seen.
function slotBefore(sq, code, el) {
  var t = code.toLowerCase(), p = (boardSeen.prev || {})[sq], there = !!p && pieceCode(p) === code, known = boardWasSlots(), s;
  if (t === "p" || t === "k" || t === "q") return t;
  s = there && known ? known[sq] || "" : "";
  if (s.charAt(0) === t) return s;
  s = el ? el.getAttribute("data-slot") || "" : "";
  if (s.charAt(0) === t) return s;
  s = there ? slotAt({ place: "", map: boardSeen.prev }, sq) : "";
  return s.charAt(0) === t ? s : t;
}
// The inside of a themed piece. On the square whose top right corner carries the emblem of a move the
// portrait's role tag would be covered: the class pa-low on the picture moves the tag (css/army.css).
function pieceLook(t, white, slot, low) {
  var art = pieceArt(t, white, slot), head = '<g class="pa pa-' + t + '"';
  return low && art.indexOf(head) === 0 ? '<g class="pa pa-' + t + ' pa-low"' + art.slice(head.length) : art;
}
// Make a piece's element say which piece it is (data-slot) and which picture it shows (data-art, by which
// army.js can tell that a picture has gone stale), and draw the picture again when it is no longer the
// right one: another piece's portrait, a promotion, a portrait that has arrived since.
function pieceDress(el, p, slot, redraw) {
  var art = armyArtKey(p.w, p.t, slot);
  if (redraw || (el.getAttribute("data-art") || "") !== art) el.innerHTML = pieceArt(p.t, p.w, slot);
  if (el.getAttribute("data-slot") !== slot) el.setAttribute("data-slot", slot);
  if (el.getAttribute("data-art") !== art) el.setAttribute("data-art", art);
}
// Put the mark for the emblem's square on the portrait that stands there, and take it off the others.
function pieceTags(layer, low) {
  Array.prototype.forEach.call(layer.querySelectorAll(".pc"), function (el) {
    var art = el.firstElementChild;
    if (el.dataset.at && art && art.classList.contains("pa")) art.classList.toggle("pa-low", !!low && el.dataset.at === low);
  });
}
/* Which element is which piece. The board pairs elements with pieces by kind alone, which is all the
   classic set needs: one white knight looks like the other. Portraits differ. So a knight, bishop or rook
   whose own piece now stands elsewhere is sent there, even when another of its kind stands where it was
   (the two then cross instead of swapping faces on the spot). An element's word for which piece it is
   (data-slot) is believed only when the slots of the position it was drawn from (`was`) say the same.
   have, spare: what syncPieces found, changed here. Returns { square: the element that goes there }. */
function pieceOwners(have, spare, map, slots, was) {
  var own = {}, sq, s, code, k, x, found;
  var who = function (el) { var w = el.getAttribute("data-slot") || ""; return w && was[el.dataset.at] === w ? w : ""; };
  for (sq in map) {
    s = slots[sq];
    if (!/^[nbr][12]$/.test(s)) continue;               // pawns, kings, queens and promoted pieces are not told apart
    code = pieceCode(map[sq]);
    if (have[sq] && who(have[sq]) === s) continue;      // it is on its square already
    found = null;
    for (k = 0; k < spare.length && !found; k++) if (spare[k].dataset.p === code && who(spare[k]) === s) found = spare.splice(k, 1)[0];
    if (!found) for (x in have) if (x !== sq && slots[x] !== s && have[x].dataset.p === code && who(have[x]) === s) { found = have[x]; delete have[x]; break; }
    if (!found) continue;                               // its own element is not on the board: whatever stands here is drawn again
    if (have[sq]) { spare.push(have[sq]); delete have[sq]; }
    own[sq] = found;
  }
  return own;
}
/* One piece moved and one was left over: is that a capture? Yes when they belong to different sides
   and the one left over stood where the other landed, or is the pawn it passed. Two moves drawn at
   once can leave a piece on a square its own side moved to; that is no capture.
   Returns what captureDispatch (core/vfx-core.js) is told, or null. mv: { from, to, code }, as the piece
   was before it moved: a pawn that takes and promotes is still the pawn. el: the element left over. */
function boardCapture(mv, el, map, slots, was, flip) {
  var at = el.dataset.at, vc = el.dataset.p, t = mv.code.toLowerCase(), a = fileRank(at), b = fileRank(mv.to), now = map[mv.to], s;
  if ((vc === vc.toUpperCase()) === (mv.code === mv.code.toUpperCase())) return null;
  if (at !== mv.to && !(t === "p" && now.t === "p" && vc.toLowerCase() === "p" && mv.from.charAt(0) !== mv.to.charAt(0) && a[0] === b[0] && at.charAt(1) === mv.from.charAt(1) && Math.abs(b[1] - a[1]) === 1)) return null;
  s = was && typeof was[at] === "string" && was[at].charAt(0) === vc.toLowerCase() ? was[at] : el.getAttribute("data-slot") || "";
  return { flip: flip, from: mv.from, to: mv.to, at: at, mover: { code: mv.code, slot: now.t === t ? slots[mv.to] : t },
    victim: { code: vc, slot: s.charAt(0) === vc.toLowerCase() ? s : vc.toLowerCase() }, reduced: !!reducedMotion };
}
function piecesHtml(info, flip) {
  var s = "", themed = boardThemed(info), slots = themed ? boardSlotMap(info) : null;
  for (var sq in info.map) {
    var p = info.map[sq], xy = sqXY(sq, flip);
    s += '<g class="pc' + (sq === info.mated ? " mated" : "") + '" data-at="' + sq + '" data-p="' + pieceCode(p) + '"' +
      (themed ? ' data-slot="' + esc(slots[sq]) + '" data-art="' + esc(armyArtKey(p.w, p.t, slots[sq])) + '"' : '') +
      ' style="transform:translate(' + xy[0] + 'px,' + xy[1] + 'px)">' + (themed ? pieceLook(p.t, p.w, slots[sq], sq === info.low) : pieceUse(p.t, p.w)) + '</g>';
  }
  return s;
}
// Arrows, emblems and labels. fresh: {arrows, badge}: true when that mark was not on the board a moment ago, so it animates in.
function topHtml(o, flip, fresh, info) {
  var s = "", label = "";
  if (o.callout && fresh.badge && MOVE_CLASS[o.callout.kind]) {      // the label of a key move: a pill that slides out of the emblem, to the left if there is room
    var c = o.callout, cc = MOVE_CLASS[c.kind].c, p = sqXY(c.sq, flip), text = c.text.toUpperCase(), tw = text.length * 15.5 + 6;
    var kx = Math.min(p[0] + 96, 777), ky = Math.max(p[1] + 4, 23), left = kx - 48 - tw >= 6, x0 = left ? kx - 48 - tw : kx - 22;
    label = '<g class="callout new" pointer-events="none" data-sq="' + c.sq + '" data-kind="' + c.kind + '" data-side="' + (left ? "l" : "r") + '" data-kx="' + kx + '" style="--sx:' + (left ? 18 : -18) + 'px">' +
      '<rect x="' + x0 + '" y="' + (ky - 21) + '" width="' + (tw + 70) + '" height="42" rx="21" fill="' + cc + '" stroke="#FBF7EE" stroke-width="3"/>' +
      '<text x="' + (left ? kx - 30 : kx + 30) + '" y="' + (ky + 8.5) + '" text-anchor="' + (left ? "end" : "start") + '" font-family="var(--ui)" font-weight="800" font-size="23" letter-spacing="1" fill="#FBF7EE">' + esc(text) + '</text></g>';
  }
  if (o.badge && MOVE_CLASS[o.badge.kind]) {      // the emblem in the corner of the square a move landed on
    // centred on the square's top right corner, pulled in just enough to stay on the board at the edges
    var mc = MOVE_CLASS[o.badge.kind], q = sqXY(o.badge.sq, flip), bx = Math.min(q[0] + 96, 777), by = Math.max(q[1] + 4, 23);
    if (fresh.badge && o.badge.kind !== "book" && o.badge.kind !== "good" && o.badge.kind !== "excellent")       // the square lights up once
      s += '<rect class="glow new" pointer-events="none" x="' + (q[0] + 4) + '" y="' + (q[1] + 4) + '" width="92" height="92" rx="5" fill="none" stroke="' + mc.c + '" stroke-width="8"/>';
    s += label; label = "";                         // under the emblem, so the pill seems to come out of it
    s += '<g class="badge-in' + (fresh.badge ? " new" : "") + '" pointer-events="none"><circle cx="' + bx + '" cy="' + by + '" r="20" fill="' + mc.c + '" stroke="#FBF7EE" stroke-width="3"/>';
    if (mc.t === "book") s += '<path d="M' + (bx - 11) + ' ' + (by - 7) + 'h9a2 2 0 0 1 2 2v12a2 2 0 0 0-2-2h-9zM' + (bx + 11) + ' ' + (by - 7) + 'h-9a2 2 0 0 0-2 2v12a2 2 0 0 1 2-2h9z" fill="#FBF7EE"/>';
    else if (mc.t === "thumb") s += '<path transform="translate(' + (bx - 12) + ' ' + (by - 13) + ')" d="M2 10.5h3.6V21H2zM7.6 20.2V10.6l4.6-7.3c1.5.2 2.4 1.5 2.1 3L13.6 9.6h5.9c1.4 0 2.4 1.3 2.1 2.6l-1.6 6.6c-.3 1.2-1.3 2-2.5 2H9.4c-.7 0-1.3-.2-1.8-.6z" fill="#FBF7EE"/>';
    else s += '<text x="' + bx + '" y="' + (by + (mc.t === "★" ? 9 : 8)) + '" text-anchor="middle" font-family="Georgia,serif" font-weight="700" font-size="' + (mc.t.length > 1 ? 21 : 25) + '" fill="#FBF7EE">' + mc.t + '</text>';
    s += '</g>';
  }
  if (info.crown) {                               // checkmate: a crown for the winner (the loser's king is tipped over)
    var cq = sqXY(info.crown, flip), cx = Math.max(cq[0] + 4, 23), cy = Math.max(cq[1] + 4, 23);
    s += '<g class="crown-in' + (fresh.badge ? " new" : "") + '" pointer-events="none"><circle cx="' + cx + '" cy="' + cy + '" r="20" fill="#D9A520" stroke="#FBF7EE" stroke-width="3"/>' +
      '<path d="M' + (cx - 11) + ' ' + (cy + 8) + 'h22l2-15-7 6-6-10-6 10-7-6z" fill="#FBF7EE"/></g>';
  }
  (o.dots || []).forEach(function (sq) {
    var d = sqXY(sq, flip);
    s += '<circle pointer-events="none" cx="' + (d[0] + 50) + '" cy="' + (d[1] + 50) + '" r="15" fill="rgba(20,40,34,.38)"/>';
  });
  (o.arrows || (o.arrow ? [o.arrow] : [])).forEach(function (ar, k) {      // each arrow: {from, to, c: colour (green if left out), n: its number in a line of moves}
    if (!ar || !ar.from || !ar.to) return;
    var a = sqXY(ar.from, flip), b = sqXY(ar.to, flip), col = ar.c || ARROW.good;
    var x1 = a[0] + 50, y1 = a[1] + 50, x2 = b[0] + 50, y2 = b[1] + 50, ang = Math.atan2(y2 - y1, x2 - x1);
    var tx = x2 - 30 * Math.cos(ang), ty = y2 - 30 * Math.sin(ang);
    s += '<g class="arrow' + (fresh.arrows ? " new" : "") + '"' + (fresh.arrows && k ? ' style="--d:' + (k * 0.14).toFixed(2) + 's"' : '') + ' pointer-events="none" fill="' + col + '" stroke="' + col + '" opacity=".92"><line pathLength="1" x1="' + x1 + '" y1="' + y1 + '" x2="' + tx + '" y2="' + ty + '" stroke-width="15" stroke-linecap="round"/>' +
      '<polygon stroke="none" points="' + x2 + ',' + y2 + ' ' + (tx - 24 * Math.sin(ang)) + ',' + (ty + 24 * Math.cos(ang)) + ' ' + (tx + 24 * Math.sin(ang)) + ',' + (ty - 24 * Math.cos(ang)) + '"/>';
    if (ar.n) {                                   // the step number, on a disc a little way along the arrow
      var nx = x1 + (x2 - x1) * 0.4, ny = y1 + (y2 - y1) * 0.4;
      s += '<g class="num"><circle cx="' + nx + '" cy="' + ny + '" r="19" fill="#FBF7EE" stroke-width="5"/><text x="' + nx + '" y="' + (ny + 8.5) + '" text-anchor="middle" stroke="none" font-family="var(--ui)" font-weight="700" font-size="25">' + ar.n + '</text></g>';
    }
    s += '</g>';
  });
  return s + label;
}
function boardSvg(fen, flip, o) {
  o = o || {};
  var info = o.plain ? { place: "", map: gridOf(fen), checked: "", mated: "", crown: "" } : boardInfo(fen), fresh = { arrows: false, badge: false };
  if (!o.plain) {
    if (info.place !== boardSeen.place) { boardSeen.prev = boardSeen.map; boardSeen.map = info.map; boardSeen.place = info.place; }
    var keys = markKeys(o, info.place);
    fresh.arrows = keys[0] !== boardSeen.arrows; fresh.badge = keys[1] !== boardSeen.badge; boardSeen.arrows = keys[0]; boardSeen.badge = keys[1];
  }
  boardArmy(info, o);
  return '<svg class="board' + (o.live ? " live" : "") + '" data-flip="' + (flip ? 1 : 0) + '" viewBox="0 0 800 800" role="img" aria-label="Chess board">' +
    '<g class="l-sq">' + squaresHtml(flip, o.plain) + '</g><g class="l-tint">' + tintsHtml(info, flip, o.tints || {}) + '</g>' +
    (o.plain ? "" : '<g class="l-mark" pointer-events="none">' + sketchKeptMarks(info.place, flip) + '</g>') +
    '<g class="l-pc">' + piecesHtml(info, flip) + '</g><g class="l-top">' + topHtml(o, flip, fresh, info) + '</g>' +
    (o.plain ? "" : '<g class="l-draw" pointer-events="none">' + sketchKept(info.place, flip) + '</g>') + '<g class="l-fx"></g></svg>';
}
/* Change a board that is on the screen into another position, without drawing it again.
   Pieces that moved slide to their new squares, a taken piece fades out under the one that takes it,
   and only the tints and marks are replaced. A jump to an unrelated position is shown at once. */
// The armies are part of it (nothing is added for classic against classic): another choice of pieces, or a
// portrait that has arrived since, has to get past the check below even when the position is the same.
function boardSig(fen, flip, o) { return fen.split(" ")[0] + (flip ? "|f|" : "|n|") + JSON.stringify(o || {}) + armySig(); }
function patchBoard(svg, fen, flip, o) {
  o = o || {};
  var sig = boardSig(fen, flip, o);
  if (svg._sig === sig) return;                   // nothing changed: leave the board, and whatever is playing on it, alone
  svg._sig = sig;
  stopImpact();
  svg.style.removeProperty("--at"); svg.style.removeProperty("--lab");
  var info = boardInfo(fen), keys = markKeys(o, info.place), stays = info.place === boardSeen.place;
  var fresh = { arrows: keys[0] !== boardSeen.arrows, badge: keys[1] !== boardSeen.badge };
  if (info.place !== boardSeen.place) { boardSeen.prev = boardSeen.map; boardSeen.map = info.map; boardSeen.place = info.place; }
  boardSeen.arrows = keys[0]; boardSeen.badge = keys[1];
  if (boardArmy(info, o)) info.was = stays ? null : boardWasSlots();      // the slots of the position this board still shows, when they are known
  svg.setAttribute("class", "board" + (o.live ? " live" : ""));
  svg.querySelector(".l-tint").innerHTML = tintsHtml(info, flip, o.tints || {});
  moved = null; impactSq = o.callout && fresh.badge && !reducedMotion ? o.callout.sq : "";      // a key move lands here: its impact shows the capture
  syncPieces(svg, info, flip);
  svg.querySelector(".l-top").innerHTML = topHtml(o, flip, fresh, info);
  var own = svg.querySelector(".l-draw"), under = svg.querySelector(".l-mark");      // your own arrows and marked squares stay while the position does
  if (own) own.innerHTML = sketchKept(info.place, flip);
  if (under) under.innerHTML = sketchKeptMarks(info.place, flip);
}
function syncPieces(svg, info, flip) {
  var layer = svg.querySelector(".l-pc"), map = info.map, have = {}, spare = [], need = [], landed = [], sq;
  // themed boards only. slots: which piece stands where now. own: elements already paired with a square, as
  // the pieces they are. went: every piece that changed square, with where it came from. cap: the capture.
  var themed = boardThemed(info), slots = themed ? boardSlotMap(info) : null, own = {}, went = [], cap = null;
  Array.prototype.forEach.call(layer.querySelectorAll(".pc"), function (el) {
    var at = el.dataset.at, p = at ? map[at] : null;
    if (!at) return;                                    // a taken piece that is still fading out
    if (p && pieceCode(p) === el.dataset.p && !have[at]) have[at] = el; else spare.push(el);
  });
  if (themed && info.was) own = pieceOwners(have, spare, map, slots, info.was);
  for (sq in map) if (!have[sq]) need.push(sq);
  var calm = reducedMotion || need.length + spare.length + Object.keys(own).length > 6;      // too much changed to be one move: no animation
  need.forEach(function (sq) {
    var p = map[sq], code = pieceCode(p), fr = fileRank(sq), best = -1, far = 99, mine = own[sq] || null;
    if (!mine) spare.forEach(function (el, k) {        // the nearest spare piece of the same kind is the one that moved here
      if (el.dataset.p !== code) return;
      var a = fileRank(el.dataset.at), d = Math.max(Math.abs(a[0] - fr[0]), Math.abs(a[1] - fr[1]));
      if (d < far) { far = d; best = k; }
    });
    if (!mine && best < 0 && p.t !== "p" && p.t !== "k" && (fr[1] === 7 || fr[1] === 0))      // a pawn that promotes here
      spare.forEach(function (el, k) {
        var a = fileRank(el.dataset.at);
        if (best < 0 && el.dataset.p === (p.w ? "P" : "p") && Math.abs(a[0] - fr[0]) <= 1 && Math.abs(a[1] - fr[1]) === 1) best = k;
      });
    var xy = sqXY(sq, flip), to = "translate(" + xy[0] + "px," + xy[1] + "px)", el;
    if (mine || best >= 0) {
      el = mine || spare.splice(best, 1)[0];
      if (themed) {                                     // noted before the element is told its new square
        went.push({ from: el.dataset.at, to: sq, code: el.dataset.p });
        pieceDress(el, p, slots[sq], el.dataset.p !== code);
        el.dataset.p = code;
      } else if (el.dataset.p !== code) { el.innerHTML = pieceUse(p.t, p.w); el.dataset.p = code; }
      el.dataset.at = sq; el.classList.remove("held");
      if (calm) { el.style.transition = "none"; el.style.transform = to; }
      else {
        var was = el.style.transform;                   // where it is now: its old square, or where your finger let it go
        layer.appendChild(el);                          // above the other pieces while it moves
        el.style.transition = "none"; el.style.transform = was; el.getBoundingClientRect();
        el.style.transition = "transform .2s cubic-bezier(.2,0,0,1)"; el.style.transform = to;
        landed.push(sq);
        if (sq === impactSq) moved = { svg: svg, to: sq, from: was, taken: "" };
      }
    } else {
      el = svgEl("g", themed ? { "class": "pc", "data-at": sq, "data-p": code, "data-slot": slots[sq], "data-art": armyArtKey(p.w, p.t, slots[sq]) } : { "class": "pc", "data-at": sq, "data-p": code });
      el.style.transform = to; el.innerHTML = themed ? pieceArt(p.t, p.w, slots[sq]) : pieceUse(p.t, p.w); layer.appendChild(el);
      if (!calm && el.animate) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150 });
    }
  });
  // One piece moved and one is left over: on a themed board the effects are told who took whom.
  if (themed && went.length === 1 && need.length === 1 && spare.length === 1) cap = boardCapture(went[0], spare[0], map, slots, info.was, flip);
  spare.forEach(function (el) {
    var at = el.dataset.at, a = fileRank(at);
    if (calm || !el.animate) {
      // With reduced motion the board itself shows nothing of a capture, and a classic piece's capture stays
      // that way. A themed army's technique has a still, clean form for exactly this: it is asked for.
      if (cap && reducedMotion) captureDispatch(svg, cap);
      layer.removeChild(el); return;
    }
    // taken by the piece that landed on its square, or a pawn taken in passing by the pawn that landed beside it
    var taken = landed.indexOf(at) >= 0 || (landed.length === 1 && el.dataset.p.toLowerCase() === "p" && fileRank(landed[0])[0] === a[0] && Math.abs(fileRank(landed[0])[1] - a[1]) === 1 && map[landed[0]].t === "p");
    el.removeAttribute("data-at");
    layer.insertBefore(el, layer.firstChild);          // under the piece that takes it
    var away = function () { if (el.parentNode) el.parentNode.removeChild(el); };
    el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 190, easing: "ease-in", fill: "forwards" }).onfinish = away;
    setTimeout(away, 600);                              // also when the animation never ran (the page was in the background)
    if (taken && at === impactSq && moved) {            // shown when the piece lands
      moved.taken = el.dataset.p;
      if (themed) { moved.takenArt = el.innerHTML; moved.cap = cap; }      // the copy in that scene wears the same portrait, and the landing plays the technique
    }
    else if (taken && !(cap && captureDispatch(svg, cap))) captureFx(svg, at, flip, el.dataset.p);      // an army without a technique for this piece: the ring and specks, as ever
  });
  if (themed) {
    for (sq in have) pieceDress(have[sq], map[sq], slots[sq], false);      // a piece that stayed may be another of its kind now, or its portrait may have arrived
    pieceTags(layer, info.low);
  }
  Array.prototype.forEach.call(layer.querySelectorAll(".pc"), function (el) { el.classList.toggle("mated", !!info.mated && el.dataset.at === info.mated); });
}
// A capture: a ring spreads from the square and a few specks of the taken piece's colour fly off.
function captureFx(svg, sq, flip, code) {
  var fx = svg.querySelector(".l-fx"); if (reducedMotion || !fx || !fx.animate) return;
  var p = sqXY(sq, flip), cx = p[0] + 50, cy = p[1] + 50, col = code === code.toUpperCase() ? "#F8F2E4" : "#27342F";
  var gone = function (el) { var f = function () { if (el.parentNode) el.parentNode.removeChild(el); }; setTimeout(f, 1200); return f; };
  var ring = svgEl("circle", { cx: cx, cy: cy, r: 34, fill: "none", stroke: col, "stroke-width": 7, opacity: 0, "pointer-events": "none" });
  ring.style.transformBox = "fill-box"; ring.style.transformOrigin = "center"; fx.appendChild(ring);
  ring.animate([{ transform: "scale(.45)", opacity: 0.8 }, { transform: "scale(1.5)", opacity: 0 }], { duration: 380, delay: 130, easing: "cubic-bezier(.2,0,0,1)", fill: "forwards" }).onfinish = gone(ring);
  for (var k = 0; k < 6; k++) {
    var ang = k / 6 * Math.PI * 2 + 0.5, d = 52 + (k % 2) * 18, dot = svgEl("circle", { cx: cx, cy: cy, r: 6 - (k % 2) * 2, fill: col, opacity: 0, "pointer-events": "none" });
    fx.appendChild(dot);
    dot.animate([{ transform: "translate(0,0)", opacity: 0.9 }, { transform: "translate(" + Math.cos(ang) * d + "px," + Math.sin(ang) * d + "px)", opacity: 0 }],
      { duration: 400, delay: 130, easing: "cubic-bezier(.2,0,0,1)", fill: "forwards" }).onfinish = gone(dot);
  }
}
var reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;


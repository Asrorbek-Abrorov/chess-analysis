"use strict";
/* ---------- a picture to share ----------
   One tap on the share button makes a card of the move on the board, or of the whole game: the position,
   the move's label, the accuracies and the graph. It is drawn as an SVG and turned into a PNG. Where the
   phone can share a picture it goes to the share sheet (and from there to a Telegram chat); otherwise it
   can be saved. */
var SHARE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>';
function cardSvg(G, whole) {
  var g = G.meta, rep = G.report, n = G.sans.length, meW = g.color === "white", flip = !meW, ply = whole ? n : G.ply, i = ply - 1;
  var b = BOARDS[state.board] || BOARDS.maple, dark = document.documentElement.dataset.theme === "dark";
  var C = dark ? { bg: "#13201D", card: "#1B2C28", ink: "#E4ECE5", muted: "#8FA39B", line: "#2B403A", accent: "#4FB392" }
    : { bg: "#EEF1EA", card: "#F9FAF6", ink: "#1D3B34", muted: "#5F756D", line: "#D2DAD0", accent: "#1F6B55" };
  var short = function (t, k) { t = String(t); return t.length > k ? t.slice(0, k - 1) + "…" : t; };
  var me = short(g.guest || state.user || "You", 18), opp = short(g.opp, 18), fen = G.fens[ply], info = boardInfo(fen), marks = { tints: {} };
  var cls = i >= 0 ? moveClass(G.sans, rep, i) : "";
  info.classic = true;      // the card is a picture that stands on its own, with nothing but the drawn pieces in it: no army's portraits
  if (i >= 0) {
    marks.tints[G.moves[i].from] = marks.tints[G.moves[i].to] = cls ? MOVE_CLASS[cls].tint : TINT.last;
    if (cls && !whole) { marks.badge = { sq: G.moves[i].to, kind: cls }; if (calloutText(cls)) marks.callout = { sq: G.moves[i].to, kind: cls, text: calloutText(cls) }; }
  }
  var serif = 'font-family="Georgia,\'Times New Roman\',serif"', ui = 'font-family="system-ui,-apple-system,\'Segoe UI\',Roboto,sans-serif"';
  var res = { win: ["Won", "#2E7D5B"], loss: ["Lost", "#C8402C"], draw: ["Draw", "#8A968F"] }[g.result] || ["", "#8A968F"];
  var s = '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">' +
    '<style>svg{--maple:' + b.light + ';--walnut:' + b.dark + ';--ui:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}' + PIECE_CSS +
    '.glow{opacity:.9}.pc.mated use{transform-box:fill-box;transform-origin:50% 92%;transform:rotate(-24deg)}</style>' +
    '<defs><radialGradient id="chk"><stop offset="0" stop-color="#E5422B" stop-opacity=".95"/><stop offset=".55" stop-color="#E5422B" stop-opacity=".5"/><stop offset="1" stop-color="#E5422B" stop-opacity="0"/></radialGradient>' + pieceDefs() + '</defs>' +
    '<rect width="1080" height="1350" fill="' + C.bg + '"/><rect x="28" y="28" width="1024" height="1294" rx="36" fill="' + C.card + '" stroke="' + C.line + '" stroke-width="2"/>' +
    '<text x="70" y="104" ' + serif + ' font-size="46" font-weight="700" fill="' + C.ink + '">' + esc((meW ? me : opp) + " – " + (meW ? opp : me)) + '</text>' +
    '<text x="70" y="150" ' + ui + ' font-size="27" fill="' + C.muted + '">' + esc(short(g.opening || "", 44) + (g.end && !g.local ? " · " + dateText(g.end) : "")) + '</text>';
  if (res[0]) s += '<rect x="' + (1010 - 46 - res[0].length * 17) + '" y="66" width="' + (46 + res[0].length * 17) + '" height="50" rx="25" fill="' + res[1] + '"/>' +
    '<text x="' + (1010 - (46 + res[0].length * 17) / 2) + '" y="101" text-anchor="middle" ' + ui + ' font-size="28" font-weight="700" fill="#fff">' + res[0] + '</text>';
  s += '<g transform="translate(70,178) scale(1.175)"><g>' + squaresHtml(flip, false) + '</g>' + tintsHtml(info, flip, marks.tints) + piecesHtml(info, flip) +
    topHtml(marks, flip, { arrows: false, badge: true }, info).replace(/ class="(glow|callout|badge-in|crown-in) new"/g, ' class="$1"') + '</g>';
  var est = rep.estRating || {}, y = 1196;
  if (!whole && i >= 0) {
    var word = cls ? MOVE_CLASS[cls].word : "", pw = 44 + word.length * 16.5;
    s += '<text x="70" y="' + y + '" ' + serif + ' font-size="58" font-weight="700" fill="' + C.ink + '">' + esc(moveNo(G.fens[i]) + " " + G.sans[i]) + '</text>';
    if (word) s += '<rect x="' + (1010 - pw) + '" y="' + (y - 46) + '" width="' + pw + '" height="56" rx="28" fill="' + MOVE_CLASS[cls].c + '"/>' +
      '<text x="' + (1010 - pw / 2) + '" y="' + (y - 8) + '" text-anchor="middle" ' + ui + ' font-size="29" font-weight="700" fill="#fff">' + esc(word) + '</text>';
    s += '<text x="70" y="' + (y + 50) + '" ' + ui + ' font-size="28" fill="' + C.muted + '">' +
      esc("Chance to win " + rep.wp[i] + "% → " + rep.wp[ply] + "%  ·  accuracy " + Math.round(rep.acc) + "%" + (est.me ? "  ·  played like " + est.me : "")) + '</text>';
  } else {
    s += '<text x="70" y="' + y + '" ' + serif + ' font-size="58" font-weight="700" fill="' + C.ink + '">' + Math.round(rep.acc) + '%<tspan ' + ui + ' font-size="28" font-weight="400" fill="' + C.muted + '" dx="12">' + esc(me) + '</tspan></text>' +
      '<text x="1010" y="' + y + '" text-anchor="end" ' + serif + ' font-size="58" font-weight="700" fill="' + C.ink + '"><tspan ' + ui + ' font-size="28" font-weight="400" fill="' + C.muted + '">' + esc(opp) + '</tspan><tspan dx="12">' + Math.round(rep.oppAcc) + '%</tspan></text>' +
      '<text x="70" y="' + (y + 50) + '" ' + ui + ' font-size="28" fill="' + C.muted + '">' +
      esc(listText([plural(rep.blunder, "blunder"), plural(rep.mistake, "mistake")].concat(rep.miss ? [plural(rep.miss, "missed chance")] : [])) + (est.me ? "  ·  played like " + est.me : "")) + '</text>';
  }
  // the graph of the game, with a dot where this card is
  var gx = 70, gw = 700, gy = 1268, gh = 34, pts = rep.wp.map(function (w, k) { return (gx + k / n * gw).toFixed(1) + " " + (gy + gh - w / 100 * gh).toFixed(1); });
  s += '<path d="M' + pts.join("L") + 'L' + (gx + gw) + ' ' + (gy + gh) + 'L' + gx + ' ' + (gy + gh) + 'Z" fill="' + C.accent + '" opacity=".2"/><path d="M' + pts.join("L") + '" fill="none" stroke="' + C.accent + '" stroke-width="3" stroke-linejoin="round"/>' +
    '<circle cx="' + (gx + ply / n * gw).toFixed(1) + '" cy="' + (gy + gh - rep.wp[ply] / 100 * gh).toFixed(1) + '" r="8" fill="' + C.ink + '" stroke="' + C.card + '" stroke-width="3"/>' +
    '<text x="1010" y="' + (gy + gh - 4) + '" text-anchor="end" ' + serif + ' font-size="27" font-weight="700" fill="' + C.muted + '">Chess analysis</text>';
  return s + '</svg>';
}
function cardPng(svg) {
  return new Promise(function (resolve, reject) {
    var img = new Image();
    img.onload = function () {
      try {
        var c = document.createElement("canvas"); c.width = 1080; c.height = 1350;
        c.getContext("2d").drawImage(img, 0, 0, 1080, 1350);
        c.toBlob(function (blob) { if (blob) resolve(blob); else reject(new Error("The picture could not be made.")); }, "image/png");
      } catch (e) { reject(e); }
    };
    img.onerror = function () { reject(new Error("The picture could not be drawn.")); };
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  });
}
/* A card as a link. Telegram's own window can't download a picture and, on Android, can't share one either.
   So inside Telegram "Save picture" opens this page in the phone's browser, with everything the card
   needs written in the address after the "#". That part of an address stays on the device: it is not sent
   to any server. The page then shows only the card, with buttons that do work there. */
function cardLink(G, whole) {
  var g = G.meta, rep = G.report, est = rep.estRating || {};
  var d = { v: 1, m: G.moves.map(function (m) { return m.from + m.to + (m.promotion ? m.promotion.toUpperCase() : ""); }).join(""),
    c: g.color === "white" ? "w" : "b", me: g.guest || state.user || "You", opp: g.opp, o: g.opening || "", e: g.local ? 0 : g.end || 0, r: g.result,
    p: G.ply, w: whole ? 1 : 0, k: rep.kinds,
    wp: rep.wp.map(function (x) { x = Math.max(0, Math.min(100, Math.round(x))); return (x < 36 ? "0" : "") + x.toString(36); }).join(""),
    a: Math.round(rep.acc), oa: Math.round(rep.oppAcc), er: est.me || 0, n: [rep.blunder || 0, rep.mistake || 0, rep.miss || 0],
    b: state.board, d: document.documentElement.dataset.theme === "dark" ? 1 : 0, f: state.fun ? 1 : 0 };
  return String(location.href).split("#")[0].split("?")[0] + "#card=" + encodeURIComponent(JSON.stringify(d));
}
// The game and the card such a link asks for, or null. The link can come from anywhere, so nothing in it is
// trusted: the moves must be legal, the numbers are clamped, and the names are plain text of limited length.
function cardFromLink(hash) {
  hash = String(hash || "");
  var at = hash.indexOf("card=");
  if (at < 0) return null;
  try {
    var d = JSON.parse(decodeURIComponent(hash.slice(at + 5))), c = new Chess(), list = String(d.m || ""), sans = [], fens = [c.fen()], moves = [], k = 0;
    if (d.v !== 1 || list.length > 4000) return null;
    while (k < list.length) {
      var mv = { from: list.slice(k, k + 2), to: list.slice(k + 2, k + 4) }; k += 4;
      if (/[QRBN]/.test(list.charAt(k))) { mv.promotion = list.charAt(k).toLowerCase(); k++; }
      var made = c.move(mv); if (!made) return null;
      sans.push(made.san); fens.push(c.fen()); moves.push({ from: made.from, to: made.to, promotion: made.promotion });
    }
    var n = sans.length, kinds = String(d.k || ""), codes = String(d.wp || ""), wp = [], count = d.n || [];
    for (k = 0; k + 1 < codes.length; k += 2) wp.push(Math.max(0, Math.min(100, parseInt(codes.slice(k, k + 2), 36) || 0)));
    if (!n || wp.length !== n + 1 || kinds.length !== n || !/^[a-z-]*$/.test(kinds)) return null;
    var num = function (x, lo, hi) { return Math.max(lo, Math.min(hi, Math.round(+x) || 0)); };
    var text = function (s) { return String(s == null ? "" : s).slice(0, 60); };
    return { whole: !!d.w, look: { board: BOARDS[d.b] ? d.b : "maple", dark: !!d.d, fun: !!d.f },
      G: { meta: { id: "card", color: d.c === "b" ? "black" : "white", guest: text(d.me) || "You", opp: text(d.opp), opening: text(d.o), end: num(d.e, 0, 4e9), local: d.e ? 0 : 1,
          result: /^(win|loss|draw)$/.test(d.r) ? d.r : "" },
        report: { kinds: kinds, wp: wp, acc: num(d.a, 0, 100), oppAcc: num(d.oa, 0, 100), estRating: { me: num(d.er, 0, 3500) || null },
          blunder: num(count[0], 0, 999), mistake: num(count[1], 0, 999), miss: num(count[2], 0, 999), moments: [] },
        sans: sans, fens: fens, moves: moves, ply: num(d.p, 0, n) } };
  } catch (e) { return null; }
}
// The page such a link opens: the picture and the buttons to keep it. Nothing is loaded or stored.
async function renderCardPage(card) {
  var G = card.G, name = "chess-" + (card.whole ? "game" : "move") + ".png";
  state.board = card.look.board; state.fun = card.look.fun;       // for this page only: nothing is saved
  document.documentElement.dataset.theme = card.look.dark ? "dark" : "light";
  tabs.hidden = true; document.body.classList.add("full");
  view.className = "view";
  view.innerHTML = '<h1>Your picture</h1><div style="max-width:420px"><div class="card-pic" id="cardpic">' + THINKING + '</div>' +
    '<div class="btn-row"><button class="btn" id="cardsave" hidden>Save picture</button><button class="btn quiet" id="cardshare" hidden>Share</button></div>' +
    '<p class="small muted" id="cardnote" style="margin:10px 0 0">You can also press and hold the picture to save it.</p>' +
    '<p style="margin-top:18px"><button class="link" id="cardapp">Open Chess analysis</button></p></div>';
  view.classList.add("cardpage");
  $("#cardapp").onclick = function () { try { history.replaceState(null, "", String(location.href).split("#")[0]); } catch (e) {} location.reload(); };
  var svg = cardSvg(G, card.whole), blob = null, file = null, canShare = false;
  try { blob = await cardPng(svg); } catch (e) {}
  if (!$("#cardpic")) return;
  var url = blob ? URL.createObjectURL(blob) : "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  $("#cardpic").innerHTML = '<img alt="A card with the position and the result of the analysis" src="' + url + '">';
  if (!blob) return;
  $("#cardsave").hidden = false;
  $("#cardsave").onclick = function () { var a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.parentNode.removeChild(a); };
  try { if (window.File) file = new File([blob], name, { type: "image/png" }); canShare = !!(file && navigator.canShare && navigator.canShare({ files: [file] })); } catch (e) {}
  if (canShare) { $("#cardshare").hidden = false; $("#cardshare").onclick = function () { navigator.share({ files: [file], title: "Chess analysis" }).catch(function () {}); }; }
}
var shareOpen = null;
function closeShare() {
  var sheet = document.getElementById("sheet"), inside = !!(sheet && sheet.contains && sheet.contains(document.activeElement));
  if (sheet) sheet.parentNode.removeChild(sheet);
  if (inside) { try { $("#share").focus({ preventScroll: true }); } catch (e) {} }      // back to the button that opened the window
  if (shareOpen && shareOpen.url) { try { URL.revokeObjectURL(shareOpen.url); } catch (e) {} }
  shareOpen = null;
}
async function openShare(whole) {
  var G = state.game; if (!G || !G.report) return;
  var again = !!shareOpen;
  closeShare();
  if (whole === undefined) whole = G.ply < 1;
  var S = shareOpen = { whole: whole, url: "" }, sheet = document.createElement("div");
  sheet.className = "sheet"; sheet.id = "sheet";
  sheet.innerHTML = '<div class="sheet-in" role="dialog" aria-modal="true" tabindex="-1" aria-label="Share a picture"><div class="seg" id="cardkind">' +
    (G.ply > 0 ? '<button data-w="0" aria-pressed="' + !whole + '">This move</button>' : '') + '<button data-w="1" aria-pressed="' + !!whole + '">Whole game</button></div>' +
    '<div class="card-pic" id="cardpic">' + THINKING + '</div>' +
    '<div class="btn-row"><button class="btn" id="cardshare" hidden>Share</button><button class="btn quiet" id="cardsave" hidden>Save picture</button><button class="btn quiet" id="cardclose">Close</button></div>' +
    '<p class="small muted" id="cardnote" style="margin:8px 0 0"></p></div>';
  document.body.appendChild(sheet);
  try { (again ? $('#cardkind button[aria-pressed="true"]') : sheet.firstChild).focus({ preventScroll: true }); } catch (e) {}      // the window takes the keyboard
  sheet.onclick = function (e) { if (e.target === sheet) closeShare(); };
  $("#cardclose").onclick = closeShare;
  $("#cardkind").onclick = function (e) { var k = e.target.closest("button"); if (k && (k.dataset.w === "1") !== whole) openShare(k.dataset.w === "1"); };
  var svg = cardSvg(G, whole), blob = null, name = "chess-" + (whole ? "game" : "move") + ".png";
  try { blob = await cardPng(svg); } catch (e) {}
  if (shareOpen !== S || !document.getElementById("sheet")) return;      // closed, or another card asked for, while this one was drawn
  S.url = blob ? URL.createObjectURL(blob) : "";
  $("#cardpic").innerHTML = '<img alt="A card with the position and the result of the analysis" src="' + (S.url || "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg)) + '">';
  var file = null;
  try { if (blob && window.File) file = new File([blob], name, { type: "image/png" }); } catch (e) {}
  var canShare = false;
  try { canShare = !!(file && navigator.canShare && navigator.canShare({ files: [file] })); } catch (e) {}
  if (canShare) {
    $("#cardshare").hidden = false;
    $("#cardshare").onclick = function () { navigator.share({ files: [file], title: "Chess analysis" }).catch(function () {}); };
  }
  // Inside Telegram (the phone and desktop apps) a download does nothing, so the picture is opened in the browser instead.
  var viaBrowser = false;
  try { viaBrowser = !!(tg && tg.initData && tg.openLink && !/^web/.test(tg.platform || "")); } catch (e) {}
  if (blob || viaBrowser) {
    $("#cardsave").hidden = false;
    $("#cardsave").onclick = function () {
      if (viaBrowser) { try { tg.openLink(cardLink(G, whole)); return; } catch (e) {} }
      if (!blob) return;
      var a = document.createElement("a"); a.href = S.url; a.download = name; document.body.appendChild(a); a.click(); a.parentNode.removeChild(a);
    };
  }
  $("#cardnote").textContent = viaBrowser ? (canShare ? "Share sends the picture to any app. " : "") + "Save picture opens it in your browser, where it can be saved: Telegram’s own window can’t save pictures."
    : canShare ? "Share sends the picture to any app, a Telegram chat included."
    : "Press and hold the picture to save it or send it on" + (blob ? ", or use Save picture." : ".");
}
document.addEventListener("keydown", function (e) {
  if (e.key !== "Escape") return;
  if (shareOpen) closeShare(); else if (state.game && state.game.intro) closeIntro();
});


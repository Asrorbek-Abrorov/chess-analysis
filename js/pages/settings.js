"use strict";
/* ---------- settings (settings/) ----------
   The choices that used to sit at the foot of the Stats page, as they were, and the light or dark theme. */

/* ---------- the pieces each side plays with ----------
   An army (js/core/army.js) is a set of portraits with its own way of taking a piece. Nothing here knows
   any army by name: whatever is registered gets a button, and the chosen one lists who is who.
   With only the classic set there is nothing to choose, and this part of the page is left out. */
var ROSTER_CAST = [["k", "k"], ["q", "q"], ["r", "r1"], ["r", "r2"], ["b", "b1"], ["b", "b2"], ["n", "n1"], ["n", "n2"], ["p", "p"]];      // [kind, slot]: the leader first, the pawns last
var ROSTER_ROLE = { k: ["King", "kings"], q: ["Queen", "queens"], r: ["Rook", "rooks"], b: ["Bishop", "bishops"], n: ["Knight", "knights"], p: ["Pawn", "pawns"] };
var ROSTER_FILE = { r1: "a-file", r2: "h-file", b1: "c-file", b2: "f-file", n1: "b-file", n2: "g-file" };      // where each one of a pair starts the game
var rosterShown = { pick: "", list: "" }, rosterTimer = 0;      // the two texts the part was last drawn from: the choice, and who is who
function rosterPip(white) { return '<svg class="army-pip" viewBox="0 0 100 100" aria-hidden="true"><use href="#pc-n" class="' + (white ? "pw" : "pb") + '"/></svg>'; }
// The colour of a piece's techniques, for the dot beside the name of its style. The techniques arrive in
// files of their own, after the army: until then, and for an army that has none, there is no colour.
function rosterGlow(id, t, slot) {
  var list = null, c;
  try { list = typeof vfxAbilityFor === "function" ? vfxAbilityFor(id, t, slot) : null; } catch (e) {}
  c = list && list[0] && list[0].pal ? list[0].pal.glow : "";
  return typeof c === "string" && /^#[0-9a-fA-F]{3,8}$/.test(c) ? c : "";
}
// One card: the picture exactly as the board draws it (the classic drawing while the portrait is not
// there), then which piece it is, the character's name and title, and the style its techniques belong to.
function rosterCard(white, t, slot, caption) {
  var who = armyPiece(white, t, slot), glow = rosterGlow(armyId(white), t, slot);
  var name = who && who.name ? who.name : ROSTER_ROLE[t][0], title = who ? who.title : "Classic piece", style = who ? who.style : "";
  return '<li class="army-card"><span class="army-face' + (white ? "" : " b") + '"><svg viewBox="0 0 100 100" aria-hidden="true">' + pieceArt(t, white, slot) + '</svg></span>' +
    '<span class="army-who"><span class="army-role">' + esc(caption) + '</span><span class="army-name">' + esc(name) + '</span>' +
    (title ? '<span class="army-title">' + esc(title) + '</span>' : '') +
    (style ? '<span class="army-style">' + (glow ? '<i style="--c:' + glow + '"></i>' : '') + esc(style) + '</span>' : '') + '</span></li>';
}
// The nine pieces of one side's army. An army may give both knights (bishops, rooks) one portrait: that pair gets one card.
function rosterList(white, both) {
  var army = armyOf(white), side = both ? "White and Black" : white ? "White" : "Black";
  var cards = ROSTER_CAST.map(function (c) {
    var t = c[0], slot = c[1], key = armyKey(army, t, slot), pair = ROSTER_FILE[slot] ? armyKey(army, t, t + (slot === t + "1" ? "2" : "1")) === key : false;
    if (pair && slot === t + "2") return "";
    return rosterCard(white, t, slot, t === "p" ? "Pawns" : pair ? "Both " + ROSTER_ROLE[t][1] : ROSTER_ROLE[t][0] + (ROSTER_FILE[slot] ? " \u00b7 " + ROSTER_FILE[slot] : ""));
  }).join("");
  return '<h3 class="army-roster-head">' + (both ? rosterPip(true) + rosterPip(false) : rosterPip(white)) + '<span>' + esc(army.name) + '</span><small>' + side + '</small></h3>' +
    '<ul class="army-roster" aria-label="' + esc(army.name + ", " + side) + '">' + cards + '</ul>';
}
// The heading, a row of armies for each side and, once a side has left the classic set, the switch for
// the names of the techniques. Empty while classic is the only army: there is nothing to choose.
function rosterPick() {
  var ids = Object.keys(ARMIES).filter(function (id) { return id !== "classic"; }), w = armyId(true), b = armyId(false);
  if (!ids.length) return "";
  ids.unshift("classic");      // the classic set first, whatever the others are called
  var row = function (white) {
    var box = white ? "armyw" : "armyb", on = white ? w : b;
    return '<div class="army-side" id="' + box + '-l">' + rosterPip(white) + (white ? "White pieces" : "Black pieces") + '</div>' +
      '<div class="pill-list" id="' + box + '" role="group" aria-labelledby="' + box + '-l">' + ids.map(function (id) {
        return '<button data-a="' + esc(id) + '" aria-pressed="' + (on === id) + '">' + esc(ARMIES[id].name) + '</button>';
      }).join("") + '</div>';
  };
  var html = '<h2>Pieces</h2><p class="small muted">The set each side plays with, on this device. Classic is the drawn set; an army brings its own portraits and its own way of taking a piece.</p>' + row(true) + row(false);
  if (w === "classic" && b === "classic") return html;
  return html + '<p class="small muted">The name of the technique, on a brush-stroke banner over the board, when one of an army’s pieces takes another.</p><div class="seg" id="armycall" role="group" aria-label="Technique names">' +
    '<button data-v="1" aria-pressed="' + !!state.armyCall + '">Names on</button><button data-v="0" aria-pressed="' + !state.armyCall + '">Names off</button></div>';
}
// Who is who: a list for each side that plays an army, or one list when both play the same.
function rosterLists() {
  var w = armyId(true), b = armyId(false);
  if (w === b) return w === "classic" ? "" : rosterList(true, true);
  return (w !== "classic" ? rosterList(true, false) : "") + (b !== "classic" ? rosterList(false, false) : "");
}
// The whole part. The choice and the lists stand in boxes of their own, so that the lists, which change
// as portraits arrive, can be drawn again without touching a button.
function rosterPart() {
  var pick = rosterPick(), list = pick ? rosterLists() : "";
  rosterShown.pick = pick; rosterShown.list = list;
  return pick ? '<div id="army-pick">' + pick + '</div><div id="army-list">' + list + '</div>' : "";
}
// Draw again what is out of date, and nothing else. The lists hold no button, so they are simply
// replaced. The buttons change only when an army comes or goes: they are then drawn again with the
// keyboard kept in its place, but not while one of them is being pressed (the press would be lost),
// in which case the next look tries again.
function rosterDraw(box) {
  var pick = rosterPick(), list = pick ? rosterLists() : "", lists = document.getElementById("army-list"), at = document.activeElement, held = null, row = "", next = null;
  var fill = function () { box.innerHTML = rosterPart(); };
  if (pick === rosterShown.pick && list === rosterShown.list) return;
  if (pick === rosterShown.pick && lists) { lists.innerHTML = list; rosterShown.list = list; return; }
  try { held = box.querySelector("button:active"); } catch (e) {}
  if (held) return;
  if (!at || at === document.body || !box.contains(at)) { fill(); return; }
  try { row = at.parentNode.id; } catch (e) {}
  redrawFrom(at, fill);
  if (box.contains(document.activeElement)) return;
  // The button the keyboard was on is gone, because its army was taken away: the chosen army of that row
  // takes the keyboard, and the page itself when the whole part went.
  try {
    next = ((row && document.getElementById(row)) || box).querySelector('button[aria-pressed="true"]') || box.querySelector("button");
    if (next) next.focus({ preventScroll: true }); else landOnPage();
  } catch (e) {}
}
/* Armies, their portraits and their techniques arrive on their own, some of them after this page was
   drawn, and army.js has nobody to tell. So while this page is the one on the screen it is looked at a
   few times a second, and what changed is drawn again. The look does not outlive the page: the first
   time it finds another screen it stops, and renderSettings() starts it again. */
function rosterWatch() {
  clearTimeout(rosterTimer);
  rosterTimer = setTimeout(function () {
    var box = document.getElementById("armies");
    if (!box || state.tab !== "settings" || !state.user || fullScreen()) return;
    try { rosterDraw(box); } catch (e) {}
    rosterWatch();
  }, 300);
}

function renderSettings() {
  var saved = store.get("theme", null), theme = saved === "light" || saved === "dark" ? saved : "auto";      // nothing chosen: the device, or Telegram, decides
  var html = '<h1>Settings</h1><h2>Colours</h2><p class="small muted">The light or the dark theme, on this device. Auto follows the device’s own setting.</p><div class="seg" id="theme">' +
    [["auto", "Auto"], ["light", "Light"], ["dark", "Dark"]].map(function (t) { return '<button data-v="' + t[0] + '" aria-pressed="' + (theme === t[0]) + '">' + t[1] + '</button>'; }).join("") + '</div>';
  html += '<h2>Analysis</h2><p class="small muted">Analysis depth. Deeper is more accurate but slower.</p><div class="seg" id="speed">' +
    [["fast", "Fast"], ["normal", "Normal"], ["deep", "Deep"]].map(function (s) { return '<button data-s="' + s[0] + '" aria-pressed="' + (state.speed === s[0]) + '">' + s[1] + '</button>'; }).join("") + '</div>' +
    '<h2>Sound</h2><p class="small muted">Sounds for moves, captures and right or wrong answers.</p><div class="seg" id="sound">' +
    '<button data-v="1" aria-pressed="' + !!state.sound + '">Sound on</button><button data-v="0" aria-pressed="' + !state.sound + '">Sound off</button></div>' +
    (tg && tg.HapticFeedback && tg.initData ? '<p class="small muted">A short vibration on moves and answers.</p><div class="seg" id="haptic">' +
      '<button data-v="1" aria-pressed="' + !!state.haptic + '">Vibration on</button><button data-v="0" aria-pressed="' + !state.haptic + '">Vibration off</button></div>' : '') +
    '<h2>Board and labels</h2><p class="small muted">Board colours.</p><div class="pill-list" id="boards">' + Object.keys(BOARDS).map(function (k) {
      return '<button data-b="' + k + '" aria-pressed="' + (state.board === k) + '"><i class="sw" style="background:linear-gradient(135deg,' + BOARDS[k].light + ' 50%,' + BOARDS[k].dark + ' 50%)"></i>' + BOARDS[k].name + '</button>';
    }).join("") + '</div>' +
    '<p class="small muted">The label that appears over a key move in a review.</p><div class="seg" id="fun">' +
    '<button data-v="0" aria-pressed="' + !state.fun + '">Brilliant, Blunder…</button><button data-v="1" aria-pressed="' + !!state.fun + '">Fun labels</button></div>' +
    '<div id="armies">' + rosterPart() + '</div>' +
    (engineKind === "backup" ? '<div class="note">Running on the backup engine, which is less accurate. Reload the page to try the full engine again.</div>' : '') +
    '<p class="small muted">' + (cloud.ok() ? 'Sync is on: your analyses and training progress are saved to your Telegram account and follow you to your other devices.'
      : 'Sync is off here. Open the app inside Telegram to share your analyses and training progress between devices.') + '</p>' +
    '<h2>Your games</h2><p class="small muted">Signed in as <b>' + esc(state.user) + '</b>. Changing the username removes this one’s games, analyses and training progress from this device.</p><button class="btn quiet wide" id="change">Change username</button>' +
    '<p class="small muted" style="margin-top:18px">Games come from Chess.com’s public data. Analysis by Stockfish, free software under the GPL-3.0 licence, built for the web by the stockfish.js project.</p>';
  view.className = "view"; view.innerHTML = html;
  $("#theme").onclick = function (e) { var b = e.target.closest("button"); if (b) { if (b.dataset.v === "auto") store.del("theme"); else store.set("theme", b.dataset.v); applyTheme(); paintThemeButtons(); redrawFrom(b, renderSettings); } };
  $("#speed").onclick = function (e) { var b = e.target.closest("button"); if (b) { state.speed = b.dataset.s; store.set("speed", state.speed); cloud.pushSettings(); redrawFrom(b, renderSettings); } };
  $("#sound").onclick = function (e) { var b = e.target.closest("button"); if (b) { state.sound = b.dataset.v === "1"; store.set("sound", state.sound); redrawFrom(b, renderSettings); if (state.sound) sfx("right"); } };
  $("#boards").onclick = function (e) { var b = e.target.closest("button"); if (b) { state.board = b.dataset.b; store.set("board", state.board); applyBoard(); redrawFrom(b, renderSettings); } };
  $("#fun").onclick = function (e) { var b = e.target.closest("button"); if (b) { state.fun = b.dataset.v === "1"; store.set("fun", state.fun); redrawFrom(b, renderSettings); } };
  $("#armies").onclick = function (e) {
    var b = e.target.closest("button"), row = b ? b.parentNode.id : "";
    if (row === "armyw" || row === "armyb") { setArmy(row === "armyw", b.dataset.a); redrawFrom(b, renderSettings); }
    else if (row === "armycall") { state.armyCall = b.dataset.v === "1"; store.set("armycall", state.armyCall); redrawFrom(b, renderSettings); }
  };
  rosterWatch();
  if ($("#haptic")) $("#haptic").onclick = function (e) { var b = e.target.closest("button"); if (b) { state.haptic = b.dataset.v === "1"; store.set("haptic", state.haptic); redrawFrom(b, renderSettings); haptic("ok"); } };
  $("#change").onclick = function () {
    var question = "Remove " + state.user + "’s games, analyses and training progress from this device?";
    var reset = function (yes) {
      if (!yes) return;
      var kept = ["ca:theme", "ca:armyw", "ca:armyb", "ca:armycall", "ca:armyart"];      // the light or dark theme and the pieces belong to the device, not to the username
      Object.keys(localStorage).forEach(function (k) { if (k.indexOf("ca:") === 0 && kept.indexOf(k) < 0) localStorage.removeItem(k); });
      store.set("v", DATA_VERSION);
      if (cloud.ok()) cloud.call("removeItem", ["user"]);
      state.user = ""; state.games = []; state.archives = { all: [], done: [] }; state.filter = null; state.progress = {}; state.scout = null;
      batch.stop = true; batch.error = ""; state.shown = 0; state.sub = ""; if (shellOn) state.tab = "home";       // a run of analyses must not write into the emptied storage
      gamesPick = { res: "", color: "", tc: "", q: "" }; addPick = { color: "", text: "", picked: false };
      render();
    };
    try { if (tg && tg.showConfirm && tg.initData) { tg.showConfirm(question, reset); return; } } catch (e) {}
    reset(confirm(question));
  };
}

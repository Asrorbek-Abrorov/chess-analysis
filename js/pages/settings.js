"use strict";
/* ---------- settings (settings/) ----------
   The choices that used to sit at the foot of the Stats page, as they were, and the light or dark theme. */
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
  if ($("#haptic")) $("#haptic").onclick = function (e) { var b = e.target.closest("button"); if (b) { state.haptic = b.dataset.v === "1"; store.set("haptic", state.haptic); redrawFrom(b, renderSettings); haptic("ok"); } };
  $("#change").onclick = function () {
    var question = "Remove " + state.user + "’s games, analyses and training progress from this device?";
    var reset = function (yes) {
      if (!yes) return;
      Object.keys(localStorage).forEach(function (k) { if (k.indexOf("ca:") === 0 && k !== "ca:theme") localStorage.removeItem(k); });      // the light or dark theme belongs to the device, not to the username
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

"use strict";
/* ---------- storage on this device ---------- */
var store = {
  get: function (key, fallback) { try { var v = localStorage.getItem("ca:" + key); return v === null ? fallback : JSON.parse(v); } catch (e) { return fallback; } },
  // Returns true when the value was saved. When storage is full it forgets the oldest saved analyses and
  // tries again. If that is still not enough, it puts those analyses back (nothing is lost for nothing),
  // tells the user, and returns false so callers can react.
  set: function (key, value) {
    var k = "ca:" + key, text = JSON.stringify(value), removed = [];
    for (var round = 0; round < 4; round++) {
      try { localStorage.setItem(k, text); return true; }
      catch (e) {
        var gone = round < 3 ? this.makeRoom(k) : [];
        if (!gone.length) break;
        removed = removed.concat(gone);
      }
    }
    removed.reverse().forEach(function (kv) { try { localStorage.setItem(kv[0], kv[1]); } catch (e) {} });     // newest first
    storageWarning();
    return false;
  },
  // Remove up to 40 saved analyses, those of the oldest games first (an analysis whose game is gone goes
  // before all of them). The key being written is never removed. Returns what was removed: [[key, text], ...].
  makeRoom: function (keep) {
    var when = {}, keys, out = [];
    try { state.games.forEach(function (g) { when["ca:rep:" + g.id] = g.end || 0; }); } catch (e) {}
    try { keys = Object.keys(localStorage).filter(function (k) { return k.indexOf("ca:rep:") === 0 && k !== keep; }); } catch (e) { return out; }
    keys.sort(function (a, b) { return (when[a] || 0) - (when[b] || 0); });
    keys.slice(0, 40).forEach(function (k) { try { out.push([k, localStorage.getItem(k)]); localStorage.removeItem(k); } catch (e) {} });
    return out;
  },
  del: function (key) { try { localStorage.removeItem("ca:" + key); } catch (e) {} }
};
// Shown once when something could not be saved, and it stays until dismissed.
function storageWarning() {
  try {
    if (document.getElementById("warn")) return;
    var box = document.createElement("div");
    box.id = "warn"; box.className = "note err warnbar"; box.setAttribute("role", "alert");
    box.innerHTML = 'This device has no space left for the app’s data, so the latest change was not saved. ' +
      'Everything saved earlier is still here.<button class="link">OK</button>';
    box.querySelector("button").onclick = function () { if (box.parentNode) box.parentNode.removeChild(box); };
    document.body.appendChild(box);
  } catch (e) {}
}
var state = {
  user: store.get("user", ""),
  games: store.get("games", []),          // newest first
  archives: store.get("archives", { all: [], done: [] }),
  speed: store.get("speed", "normal"),
  progress: store.get("train", {}),       // puzzle id -> [box, due time in seconds]
  tab: "games", filter: null, openColor: "white",
  game: null, train: null, scout: null, guest: null, synced: 0
};
if (store.get("v", 1) < DATA_VERSION) {   // older data has no clock times: fetch the months again
  state.archives.done = []; store.set("archives", state.archives); store.set("v", DATA_VERSION);
}
// An older version could save the same game twice, or an aborted game (it was counted as a loss). Keeps one
// copy of each real game, with its analysis summary.
function cleanGames(list) {
  var seen = {}, clean = [];
  (list || []).forEach(function (g) {
    if (!g || !g.id || VOID_CODES.indexOf(g.code) >= 0) return;
    if (seen[g.id]) { if (g.a && !seen[g.id].a) seen[g.id].a = g.a; return; }
    seen[g.id] = g; clean.push(g);
    var o = tidyOpening(g.opening), f = tidyOpening(g.family);       // names saved before they were tidied
    if (o !== g.opening || f !== g.family) { g.opening = o; g.family = f; clean.tidied = true; }
  });
  return clean;
}
(function () {
  var clean = cleanGames(state.games);
  if (clean.length !== state.games.length || clean.tidied) { delete clean.tidied; state.games = clean; store.set("games", clean); }
})();
function saveGames() { return store.set("games", state.games); }
/* The site is open in another tab too, and that tab saved something. Take it in, so this tab does not later write
   its older copy over it. Nothing is removed here and the lists stay the same objects: work in progress keeps what it holds. */
function takeFromOtherTab(key) {
  var changed = false;
  if (key === "ca:user") { if (store.get("user", "") !== state.user) location.reload(); return; }      // another username: everything here is out of date
  if (key === "ca:games") {
    store.get("games", []).forEach(function (t) {
      if (!t || !t.id) return;
      var mine = state.games.filter(function (g) { return g.id === t.id; })[0];
      if (!mine) { state.games.push(t); changed = true; }
      else { if (t.a && !mine.a) { mine.a = t.a; changed = true; } if (t.skip && !mine.skip) mine.skip = t.skip; }
    });
    if (changed) state.games.sort(function (a, b) { return (b.end || 0) - (a.end || 0); });
  } else if (key === "ca:train") {
    var theirs = store.get("train", {});
    Object.keys(theirs || {}).forEach(function (k) {
      var a = state.progress[k], b = theirs[k];
      if (a === undefined || (Array.isArray(a) && Array.isArray(b) && b[1] > a[1]) || (typeof a === "number" && typeof b === "number" && b > a)) { state.progress[k] = b; changed = true; }
    });
  } else if (key === "ca:archives") {
    var got = store.get("archives", { all: [], done: [] });
    ["all", "done"].forEach(function (part) {
      (got && got[part] || []).forEach(function (x) { if (state.archives[part].indexOf(x) < 0) state.archives[part].push(x); });
    });
  }
  return changed;
}
try {
  if (typeof window !== "undefined" && window.addEventListener) window.addEventListener("storage", function (e) {
    try { if (e.key && e.newValue !== null || e.key === "ca:user") { if (takeFromOtherTab(e.key)) backgroundRedraw(); } } catch (x) {}
  });
} catch (e) {}
function gameById(id) {                    // one of your games, or the game of another player that is open from Scout
  for (var i = 0; i < state.games.length; i++) if (state.games[i].id === id) return state.games[i];
  return state.guest && state.guest.id === id ? state.guest : null;
}


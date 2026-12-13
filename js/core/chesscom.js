"use strict";
/* ---------- Chess.com ---------- */
async function getJSON(url) {
  for (var attempt = 0; attempt < 4; attempt++) {
    try {
      var r = await fetch(url);
      if (r.status === 404) throw new UserError("Chess.com doesn’t know this username. Check the spelling.");
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await r.json();
    } catch (e) {
      if (e instanceof UserError) throw e;
      if (attempt === 3) throw new UserError("Couldn’t reach Chess.com. Check your connection and try again.");
      await sleep(900 * (attempt + 1));     // Chess.com wants one request at a time, with pauses when busy
    }
  }
}
function openingNames(url) {
  if (!url) return ["Unknown", "Unknown"];
  var name = tidyOpening(url.replace(/\/$/, "").split("/").pop().replace(/-/g, " ").split(/\s\d/)[0].trim()) || "Unknown";
  var m = name.match(/^(.*?\b(?:Defense|Defence|Game|Opening|Gambit|Countergambit|Attack|System)\b(?:\s(?:Accepted|Declined))?)/);
  return [name, m ? m[1] : name.split(" ").slice(0, 4).join(" ")];
}
function movetext(pgn) {
  var fen = (pgn.match(/\[FEN "([^"]+)"\]/) || [])[1];
  var body = pgn.replace(/\[[^\]]*\]\s*\n/g, "").replace(/\{[^}]*\}/g, "").replace(/\$\d+/g, "").replace(/\s+/g, " ").trim();
  return (fen ? '[SetUp "1"]\n[FEN "' + fen + '"]\n\n' : "") + body;
}
function clockTimes(pgn) {                 // seconds left after each move, in move order
  var out = [], re = /\[%clk (\d+):(\d+):(\d+(?:\.\d+)?)\]/g, m;
  while ((m = re.exec(pgn))) out.push(Math.round((+m[1] * 3600 + +m[2] * 60 + +m[3]) * 10) / 10);
  return out;
}
function timeControl(g) {                  // {base, inc} in seconds, or null for daily games and games without clocks
  var m = /^(\d+)(?:\+(\d+))?$/.exec(g.tcs || "");
  return m && g.clk && g.clk.length ? { base: +m[1], inc: +(m[2] || 0) } : null;
}
function gameFromApi(g, user) {
  if ((g.rules || "chess") !== "chess" || !g.pgn) return null;
  var w = g.white || {}, b = g.black || {}, me, opp, color;
  if ((w.username || "").toLowerCase() === user.toLowerCase()) { color = "white"; me = w; opp = b; }
  else if ((b.username || "").toLowerCase() === user.toLowerCase()) { color = "black"; me = b; opp = w; }
  else return null;
  var code = me.result || "";
  if (VOID_CODES.indexOf(code) >= 0 || VOID_CODES.indexOf(opp.result || "") >= 0) return null;      // an aborted game was never played out
  var eco = g.eco || (g.pgn.match(/\[ECOUrl "([^"]+)"\]/) || [])[1] || "";
  var names = openingNames(eco);
  return { id: g.url || String(g.uuid), end: g.end_time || 0, color: color, code: code,
    result: code === "win" ? "win" : DRAW_CODES.indexOf(code) >= 0 ? "draw" : "loss",
    opp: opp.username || "?", ur: me.rating || 0, or: opp.rating || 0, tc: g.time_class || "?", tcs: g.time_control || "",
    opening: names[0], family: names[1], pgn: movetext(g.pgn), clk: clockTimes(g.pgn) };
}
// Only one download runs at a time. Asking for the same thing while it is running (the load at start-up
// and a tap on Refresh, say) gets the answer of the running one, so no game can be added twice.
var loadingPromise = null, loadingKey = "";
function queueLoad(key, run) {
  if (loadingPromise && loadingKey === key) return loadingPromise;
  var p = loadingPromise ? loadingPromise.then(run, run) : run();
  var done = function () { if (loadingPromise === p) { loadingPromise = null; loadingKey = ""; } };
  loadingPromise = p; loadingKey = key;
  p.then(done, done);
  return p;
}
function loadGames(user, older) {
  return queueLoad(user.toLowerCase() + (older ? "|older" : ""), function () { return loadGamesNow(user, older); });
}
// One month only, for a link to a game that is not on this device yet. It does not mark the month as
// loaded: the usual download still fetches it in full later.
function loadMonth(user, year, month) {
  return queueLoad(user.toLowerCase() + "|" + year + "/" + month, async function () {
    var mine = state.games;
    var data = await getJSON(API + "/player/" + encodeURIComponent(user.toLowerCase()) + "/games/" + year + "/" + month);
    if (state.games !== mine) return 0;
    var known = {}, added = 0; state.games.forEach(function (g) { known[g.id] = 1; });
    (data.games || []).forEach(function (one) {
      var g = gameFromApi(one, user);
      if (g && !known[g.id]) { known[g.id] = 1; state.games.push(g); added++; }
    });
    if (added) { state.games.sort(function (a, b) { return b.end - a.end; }); saveGames(); }
    return added;
  });
}
async function loadGamesNow(user, older) {
  var mine = state.games;                  // if the list is replaced meanwhile (another username), this download is dropped
  var data = await getJSON(API + "/player/" + encodeURIComponent(user.toLowerCase()) + "/games/archives");
  if (state.games !== mine) return 0;
  var all = data.archives || [], done = state.archives.done || [];
  var todo;
  if (older) todo = all.filter(function (u) { return done.indexOf(u) < 0; }).slice(-MONTHS_PER_LOAD);
  else todo = all.slice(-MONTHS_PER_LOAD).filter(function (u) { return done.indexOf(u) < 0 || u === all[all.length - 1]; });
  var known = {}; state.games.forEach(function (g) { known[g.id] = g; });
  var added = 0;
  for (var i = 0; i < todo.length; i++) {
    var month = await getJSON(todo[i]);
    if (state.games !== mine) return 0;
    (month.games || []).forEach(function (raw) {
      var g = gameFromApi(raw, user); if (!g) return;
      if (!known[g.id]) { known[g.id] = g; state.games.push(g); added++; }
      else if (!known[g.id].clk) { known[g.id].clk = g.clk; known[g.id].tcs = g.tcs; }     // fill in clocks for games saved by an older version
    });
    if (done.indexOf(todo[i]) < 0) done.push(todo[i]);
  }
  state.games.sort(function (a, b) { return b.end - a.end; });
  state.archives = { all: all, done: done };
  // Remember which months are loaded only if the games themselves were saved. Otherwise the next start
  // would believe it has those months and never fetch them again.
  if (saveGames()) store.set("archives", state.archives);
  return added;
}
function hasOlder() { var a = state.archives; return (a.all || []).some(function (u) { return (a.done || []).indexOf(u) < 0; }); }
async function fetchPlayer(user, months) {  // another player's recent games, not saved (for scouting)
  var data = await getJSON(API + "/player/" + encodeURIComponent(user.toLowerCase()) + "/games/archives");
  var urls = (data.archives || []).slice(-months), games = [];
  for (var i = 0; i < urls.length; i++) {
    var month = await getJSON(urls[i]);
    (month.games || []).forEach(function (raw) { var g = gameFromApi(raw, user); if (g) games.push(g); });
  }
  return games.sort(function (a, b) { return b.end - a.end; });
}


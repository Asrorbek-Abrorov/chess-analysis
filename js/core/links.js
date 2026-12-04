"use strict";
/* ---------- links from the Telegram bot ---------- */
// The bot's buttons and links open this page with one short word that names a game:
//   g_<live|daily><game number>_<position or x>_<w|b>_<year and month>      e.g. g_live123456789_25_b_202612
// position: how many moves have been played in the position to show (x: the app chooses).
// w/b: the side the user played. year and month: when the game ended, so that month can be fetched.
function parseLink(word) {
  var m = /^g_(live|daily)(\d{1,20})_(\d{1,4}|x)_([wb])_(\d{4})(\d{2})$/.exec(String(word || ""));
  if (!m || +m[6] < 1 || +m[6] > 12 || +m[5] < 2007 || +m[5] > 2099) return null;
  return { type: m[1], num: m[2], ply: m[3] === "x" ? undefined : +m[3], color: m[4] === "w" ? "white" : "black", year: m[5], month: m[6] };
}
// A position from the address is shown only if it is a legal one: the engine can fail on anything else.
function legalFen(fen) {
  try {
    fen = String(fen || "").trim().replace(/\s+/g, " ");      // one space between the parts, however it was typed
    if (!fen || fen.length > 100) return "";
    var c = new Chess();
    if (!c.validate_fen(fen).valid || !c.load(fen)) return "";
    var parts = fen.split(" "), rows = parts[0];
    if (rows.split("K").length !== 2 || rows.split("k").length !== 2) return "";      // one king each
    if (/[pP]/.test(rows.split("/")[0] + rows.split("/")[7])) return "";              // no pawns on the first or last row
    // The right to castle needs the king and that rook at home: chess.js takes the letters on trust.
    var at = function (sq, type, color) { var p = c.get(sq); return !!p && p.type === type && p.color === color; };
    var wk = at("e1", "k", "w"), bk = at("e8", "k", "b"), had = parts[2];
    parts[2] = (/K/.test(had) && wk && at("h1", "r", "w") ? "K" : "") + (/Q/.test(had) && wk && at("a1", "r", "w") ? "Q" : "") +
      (/k/.test(had) && bk && at("h8", "r", "b") ? "k" : "") + (/q/.test(had) && bk && at("a8", "r", "b") ? "q" : "") || "-";
    fen = parts.join(" ");
    parts[1] = parts[1] === "w" ? "b" : "w"; parts[3] = "-";
    if (new Chess(parts.join(" ")).in_check()) return "";                               // the side that just moved can't be in check
    return fen;
  } catch (e) { return ""; }
}
// What this page was opened with: Telegram's start word (a t.me link) or the address (a button in the chat).
function readLaunch() {
  var q = {}, word = "";
  try { new URLSearchParams(window.location.search).forEach(function (v, k) { q[k] = v; }); } catch (e) {}
  try { word = (tg && tg.initDataUnsafe && tg.initDataUnsafe.start_param) || ""; } catch (e) {}
  // Telegram hands the same start word over again on every reload. One that was already followed in this
  // window is not followed a second time, so a reload stays on the page you were on.
  try { if (word && sessionStorage.getItem("ca-launch") === word) word = ""; } catch (e) {}
  var out = { link: parseLink(word) || parseLink(q.startapp) || parseLink(q.tgWebAppStartParam), user: "", fen: "", flip: false, used: false, word: word };
  if (/^[A-Za-z0-9_-]{3,30}$/.test(q.user || "")) out.user = q.user;
  if (!out.link) { out.fen = legalFen(q.fen); out.flip = q.flip === "1"; }
  return out;
}
var launch = readLaunch();
function linkGame(L) {                     // the stored game a link names, or null
  var tail = "/game/" + L.type + "/" + L.num;
  for (var i = 0; i < state.games.length; i++) {
    var id = String(state.games[i].id);
    if (id.slice(-tail.length) === tail) return state.games[i];
  }
  return null;
}
function monthsAround(year, month) {       // the month itself, then the one before and the one after (a game played around midnight on the 1st)
  var y = +year, m = +month, list = [[y, m], m === 1 ? [y - 1, 12] : [y, m - 1]], next = m === 12 ? [y + 1, 1] : [y, m + 1];
  if (Date.UTC(next[0], next[1] - 1, 1) <= Date.now()) list.push(next);
  return list.map(function (a) { return [String(a[0]), ("0" + a[1]).slice(-2)]; });
}
function linkNote(text) {                  // a line at the top of the screen while a linked game is being fetched
  try {
    var box = document.getElementById("linknote");
    if (!text) { if (box && box.parentNode) box.parentNode.removeChild(box); return; }
    if (!box) { box = document.createElement("div"); box.id = "linknote"; box.className = "note warnbar"; box.setAttribute("role", "status"); document.body.appendChild(box); }
    box.textContent = text;
  } catch (e) {}
}
// Open the game a link names. If it is not on this device yet, fetch its month first.
async function followLink(L) {
  var user = state.user, g = linkGame(L), problem = "";
  if (g) return openGame(g.id, L.ply);
  linkNote("Opening your game from Telegram…");
  try {
    var months = monthsAround(L.year, L.month);
    for (var i = 0; i < months.length && !g && state.user === user; i++) {
      await loadMonth(user, months[i][0], months[i][1]);
      g = linkGame(L);
    }
  } catch (e) { problem = e.message || ""; }
  linkNote("");
  // The download took a moment. If the user has started something else meanwhile, leave them to it.
  if (state.user !== user || fullScreen() || $("#pgn")) return;
  if (g) return openGame(g.id, L.ply);
  var other = launch.user && launch.user.toLowerCase() !== user.toLowerCase();
  if (state.tab !== "games") { state.tab = "games"; render(); }
  renderGames(other ? "That link is for a game of " + launch.user + ", but this app is showing the games of " + user + "."
    : problem ? "I couldn’t open the game from Telegram. " + problem
    : "I couldn’t find the game from that link among " + user + "’s games on Chess.com.");
}
// Act on what the page was opened with, once. Without a username the setup screen comes first, and
// this runs again when the games have loaded.
function followLaunch() {
  if (launch.used) return;
  if (launch.fen) { launch.used = true; openAnalysis({ fen: launch.fen, flip: launch.flip }); return; }
  if (!launch.link || !state.user) return;
  launch.used = true;
  try { if (launch.word) sessionStorage.setItem("ca-launch", launch.word); } catch (e) {}
  followLink(launch.link);
}


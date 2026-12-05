"use strict";
/* ---------- what is already known about an opening position ----------
   Lichess keeps engine analysis of the positions people reach most, far deeper than a quick look here.
   For the first moves of a game it is asked before the engine: one position at a time, a short wait each,
   and at the first sign of trouble (no connection, a slow answer, "too many requests") the asking stops and
   the engine here does the work as before. Only the position goes out: no name, no game, nothing else. */
var CLOUD_WAIT = 900;               // milliseconds one answer may take
var CLOUD_TOTAL = 1500;             // and all the answers for one game together: the review must not wait for them
var CLOUD_DEPTH = 30;               // a stored analysis shallower than this is not used: the engine here looks instead
var cloudSeen = {};                 // position -> its view, or null when the store does not have it (kept while the page is open)
var cloudQuiet = 0;                 // no asking before this time (set after trouble)
// The store's answer as the analysis wants it: {cp, mate, pv} from White's side, or null if it is no use.
// Lichess writes castling as the king moving onto its own rook; here it is the king's two steps.
function cloudView(fen, data) {
  var line = data && data.pvs && data.pvs[0];
  if (!line || typeof line.moves !== "string" || (typeof line.cp !== "number" && typeof line.mate !== "number")) return null;
  if (!(data.depth >= CLOUD_DEPTH)) return null;
  var c = new Chess(fen), pv = [], list = line.moves.split(" ");
  for (var i = 0; i < list.length; i++) {
    var u = list[i], from = u.slice(0, 2), to = u.slice(2, 4), piece = c.get(from), on = c.get(to), m = null;
    if (piece && piece.type === "k" && on && on.type === "r" && on.color === piece.color) to = (to.charCodeAt(0) > from.charCodeAt(0) ? "g" : "c") + to.charAt(1);
    try { m = c.move({ from: from, to: to, promotion: u.charAt(4) || undefined }); } catch (e) { m = null; }
    if (!m) break;
    pv.push(m.from + m.to + (m.promotion || ""));
  }
  if (!pv.length) return null;
  return typeof line.mate === "number" ? { cp: null, mate: line.mate, pv: pv, depth: data.depth || 0 } : { cp: line.cp, mate: null, pv: pv, depth: data.depth || 0 };
}
function cloudAsk(fen) {
  var ctl = typeof AbortController === "function" ? new AbortController() : null;
  var timer = setTimeout(function () { if (ctl) ctl.abort(); }, CLOUD_WAIT);
  var late = 0, slow = new Promise(function (_, no) { late = setTimeout(function () { var e = new Error("slow"); e.wait = 5000; no(e); }, CLOUD_WAIT + 200); });
  // nothing but the position goes with the request: no address of this page, no cookies
  var how = { referrerPolicy: "no-referrer", credentials: "omit" };
  if (ctl) how.signal = ctl.signal;
  var asked = fetch(CLOUD_EVAL + "?fen=" + encodeURIComponent(fen) + "&multiPv=1", how).then(function (r) {
    if (r.status === 404) return null;                              // not in the store
    if (!r.ok) { var e = new Error("cloud " + r.status); e.wait = r.status === 429 ? 300000 : 60000; throw e; }
    return r.json().then(function (data) { return cloudView(fen, data); });
  }, function (e) { if (e && e.name === "AbortError") e.wait = 5000; throw e; });       // a slow answer: no asking for a few seconds, not for a minute
  asked.catch(function () {});
  return Promise.race([asked, slow]).then(function (v) { clearTimeout(timer); clearTimeout(late); return v; }, function (e) { clearTimeout(timer); clearTimeout(late); throw e; });
}
// The views the store has of positions fens[k] for the k in list (in the order of the game). Returns {k: view}.
// Never fails: what could not be had is simply not in the answer.
async function cloudEvals(fens, list, stopped) {
  var out = {}, t0 = Date.now(), misses = 0;
  if (!CLOUD_EVAL || typeof fetch !== "function" || (window.navigator && window.navigator.onLine === false) || t0 < cloudQuiet) return out;
  for (var i = 0; i < list.length; i++) {
    if ((stopped && stopped()) || misses >= 2) break;               // two positions in a row it does not have: the game has left what is stored
    var k = list[i], key = fens[k].split(" ").slice(0, 4).join(" "), hit;
    if (Object.prototype.hasOwnProperty.call(cloudSeen, key)) hit = cloudSeen[key];
    else {
      if (Date.now() - t0 > CLOUD_TOTAL) break;
      try { hit = cloudSeen[key] = await cloudAsk(fens[k]); }
      catch (e) { cloudQuiet = Date.now() + (e && e.wait || 60000); break; }
    }
    if (hit) { out[k] = { cp: hit.cp, mate: hit.mate, pv: hit.pv.slice(), depth: hit.depth, cloud: true }; misses = 0; }
    else misses++;
  }
  return out;
}

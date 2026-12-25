"use strict";
/* ---------- play a friend (play/) ----------
   One player makes a game and sends its link; the friend opens the link and the two browsers are connected
   to each other directly (WebRTC). The site has no server of its own, so a free public service, PeerJS, is
   used for one thing only: to introduce the two browsers. The moves themselves go from browser to browser.

   The player who made the game is the host, the other the guest. Each side keeps the whole game and checks
   every move it receives with the rules; the host's copy decides when the two differ (after a reconnect).
   What is sent, always as one small object {t: its kind, ...}:
     hello   guest -> host   {name, k}: the guest's name and a key that keeps its seat through a reload
     start   host -> guest   the whole game: {n, color (the host's), min, name, moves, clock, over}
     move    both ways       {n: moves made with this one, san, left: the mover's time left in ms}
     again   guest -> host   "send me the game again"; sync: the guest holds moves the host has not seen
     resign, flag (my time ran out), claim (yours ran out), draw {a: offer | yes | no, n: the moves made}, rematch,
     gone (you were away so long that I claimed the game), full and moved (the seat is taken; it went to another tab)
   Everything received is treated as coming from a stranger: it is checked before it is used.
   A player may set the next move while the friend is thinking (a premove): it is played the moment the friend's move
   arrives, if it is still a legal move then, and forgotten if not.
   While the two are not connected the clocks stand still; a player whose friend stays away a minute may claim the game.
   The game lasts as long as the page: it is kept in this tab's session storage, so a reload returns to it. */
var PEER_SCRIPT = { src: "https://cdn.jsdelivr.net/npm/peerjs@1.5.5/dist/peerjs.min.js", hash: "sha256-dgTYwxvsTxNLDRXC2AsdCV6hivAFNU9DnxQpH817QWg=" };
var FRIEND_TIMES = [[0, "No clock"], [3, "3 min"], [5, "5 min"], [10, "10 min"], [15, "15 min"], [30, "30 min"]];
var FRIEND_KEPT = "ca-friend";            // this tab's game, in session storage
var FRIEND_SEAT = "ca-friend-seat";       // the guest's key to its seat in the last game joined, in local storage
var FRIEND_PRE = "rgba(47,111,143,.62)";     // the colour of the squares of a move set in advance
var FRIEND_WAIT = 60000;                  // a friend who has been gone this long may be counted out
var FRIEND_LEFT = "because the other player left";
// every way a game ends; the reason the other side gives is one of these, or it is not believed
var FRIEND_HOWS = ["by checkmate", "by stalemate", "by repetition", "not enough pieces left to give mate", "by the fifty-move rule", "by agreement", "by resignation",
  "on time", "on time, with too few pieces left to give mate", FRIEND_LEFT];
var friendPick = { color: "random", min: 10 };

function friendNewId() {
  var a = [], s = "", i;
  try { a = crypto.getRandomValues(new Uint8Array(20)); } catch (e) { a = []; }
  for (i = 0; i < 20; i++) s += "abcdefghijklmnopqrstuvwxyz0123456789"[(a.length === 20 && typeof a[i] === "number" ? a[i] : Math.floor(Math.random() * 256)) % 36];
  return s;
}
function friendName(raw) { return String(raw == null ? "" : raw).replace(/[^A-Za-z0-9_ -]/g, "").trim().slice(0, 30); }
function friendMinutes(min) { return FRIEND_TIMES.some(function (t) { return t[0] === min; }) ? min : 0; }
// A game as one side holds it. color: the side this player has; min: minutes each (0: no clock).
function friendGame(role, id, color, min) {
  min = friendMinutes(min);
  return { role: role, id: id, color: color === "black" ? "black" : "white", min: min, n: 1, t: { chess: new Chess(), sel: null },
    clock: { w: min * 60000, b: min * 60000 }, since: 0,          // the time each side had left at the moment `since`
    names: { me: friendName(state.user), them: "" }, key: "",
    status: role === "host" ? "waiting" : "joining",              // waiting | joining | playing | over
    result: "", how: "", last: null, offer: "", again: "", sure: false, leaving: false, error: "", saved: 0,
    pre: null, preT: null,                                        // the move set in advance {from, to, promotion}, and the board it is chosen on
    offerAt: -1, declinedAt: -1,                                  // the draw talk: the move counts at which I offered, and at which I said no
    away: 0, wasAway: 0, claimable: false, sent: "",              // away: since when the two are not connected (0: they are)
    peer: null, conn: null, dialing: null, tries: 0, ready: false, gone: false, send: function () {} };
}
function friendMine(F) { return (F.t.chess.turn() === "w") === (F.color === "white"); }
// The clocks start when both sides have made a move, so nobody loses time while the friend is still arriving,
// and they stand still while the two browsers are not connected (F.away: since when).
function friendRunning(F) { return F.status === "playing" && F.min > 0 && !F.away && F.t.chess.history().length >= 2; }
function friendLeft(F, side, now) {
  return F.clock[side] - (friendRunning(F) && F.t.chess.turn() === side ? Math.max(0, now - F.since) : 0);
}
function friendBank(F, now) {               // the clocks as they stand at this moment
  F.clock = { w: Math.max(0, friendLeft(F, "w", now)), b: Math.max(0, friendLeft(F, "b", now)) }; F.since = now;
}
function friendState(F, now) {              // the whole game, as the host sends it
  return { t: "start", n: F.n, color: F.color, min: F.min, name: F.names.me, moves: F.t.chess.history(),
    clock: { w: Math.max(0, friendLeft(F, "w", now)), b: Math.max(0, friendLeft(F, "b", now)) },
    over: F.status === "over" ? { r: F.result, how: F.how } : null };
}
function friendMoves(a) { return Array.isArray(a) && a.length <= 1200 && a.every(function (s) { return typeof s === "string" && s.length > 0 && s.length <= 10; }); }
function friendReplay(moves) {              // a game from its moves, or null when they are not a legal game
  if (!friendMoves(moves)) return null;
  var c = new Chess();
  for (var i = 0; i < moves.length; i++) { if (!c.move(moves[i])) return null; }
  return c;
}
function friendLastOf(c) { var h = c.history({ verbose: true }); return h.length ? h[h.length - 1] : null; }
// Has this colour ("w" or "b") too few pieces to give mate: a king alone, or with one bishop or one knight?
function friendBare(c, color) {
  var rows = c.fen().split(" ")[0], minor = 0;
  for (var i = 0; i < rows.length; i++) {
    var ch = rows[i], low = ch.toLowerCase();
    if (!/[a-z]/i.test(ch) || (ch === low ? "b" : "w") !== color || low === "k") continue;
    if (low === "b" || low === "n") minor++; else return false;
  }
  return minor <= 1;
}
function friendRefuse(F) { F.error = "Your friend’s page sent a game that doesn’t match this one."; return false; }
// The guest takes the game the host sent: "new" for another game, true for the same one, false when it is refused.
// The game being played is replaced only by itself: the same moves, or one more by the host, or one fewer of mine.
function friendLoad(F, m, now) {
  var min = friendMinutes(m.min), full = min * 60000, k;
  if (!friendMoves(m.moves) || (m.color !== "white" && m.color !== "black") || min !== m.min || typeof m.n !== "number" || m.n < 1 || m.n > 1e6 || m.n !== Math.floor(m.n)) return false;
  var over = null;
  if (m.over) {
    if (typeof m.over !== "object" || !/^(win|loss|draw)$/.test(m.over.r) || FRIEND_HOWS.indexOf(m.over.how) < 0) return false;
    over = { r: m.over.r === "win" ? "loss" : m.over.r === "loss" ? "win" : "draw", how: m.over.how };      // as this side sees it
  }
  var wasAway = F.away ? now - F.away : 0, same = m.n === F.n && F.status !== "joining";
  var clock = m.clock && typeof m.clock === "object" ? m.clock : {};
  var cw = Math.max(0, Math.min(full, +clock.w || 0)), cb = Math.max(0, Math.min(full, +clock.b || 0));
  var c = F.t.chess, theirs = m.moves, undo = function () {};
  if (same) {
    var mine = c.history(), common = Math.min(mine.length, theirs.length);
    if (m.color === F.color || min !== F.min || Math.abs(mine.length - theirs.length) > 1) return friendRefuse(F);
    for (k = 0; k < common; k++) if (mine[k] !== theirs[k]) return friendRefuse(F);
    var key = F.n + ":" + mine.length;
    if (F.status === "over" && !c.game_over()) {          // my game ended, though not on the board
      if (over) { F.away = 0; return true; }              // and the host's has too: each keeps what it saw
      if (F.sent !== "e" + key) {                         // the host did not hear how it ended: say it once more
        var again = F.result === "loss" && F.how === "by resignation" ? { t: "resign" } : F.result !== "win" && F.how.indexOf("on time") === 0 ? { t: "flag" }
          : F.result === "win" && F.how === FRIEND_LEFT ? { t: "gone" } : F.how === "by agreement" ? { t: "draw", a: "yes", n: mine.length } : null;
        if (again) { F.sent = "e" + key; F.away = 0; F.send(again); return true; }
      }
      F.status = "playing"; F.result = ""; F.how = "";    // the host's game goes on, so mine does
    }
    if (mine.length > theirs.length) {                    // the host has not seen my last move
      if (friendMine(F)) return friendRefuse(F);          // ... but that move was the host's own
      if (!over && F.sent !== "s" + key) { F.sent = "s" + key; F.away = 0; F.since = now; F.send({ t: "sync", n: F.n, moves: mine }); return true; }
      var back = c.undo(); undo = function () { c.move(back); };
      if (F.status === "over") { F.status = "playing"; F.result = ""; F.how = ""; }
    } else if (theirs.length > mine.length) {             // the host moved while I was away
      if (F.status !== "playing" || friendMine(F) || !c.move(theirs[mine.length])) return friendRefuse(F);
      undo = function () { c.undo(); };
    } else if (F.status === "over") { F.away = 0; return true; }       // ended on the board, for both
    // the clocks: the host cannot give itself time, nor take much of mine
    var hs = m.color === "white" ? "w" : "b", was = { w: friendLeft(F, "w", now), b: friendLeft(F, "b", now) }, got = { w: cw, b: cb };
    got[hs] = Math.max(0, Math.min(got[hs], was[hs] + 2000));
    var ms = hs === "w" ? "b" : "w"; got[ms] = Math.max(got[ms], Math.min(full, was[ms]) - 10000, 0);
    cw = got.w; cb = got.b;
    if (over && !c.game_over()) {                         // an ending that is not on the board: is it one I can agree with?
      var myTurn = (c.turn() === "w") === (F.color === "white"), out = min > 0 && myTurn && got[ms] <= 3000;
      var fine = over.r === "win" ? /^(by resignation|on time|because the other player left)$/.test(over.how)
        : over.r === "draw" ? (over.how === "by agreement" && F.offerAt === theirs.length) || (over.how.indexOf("on time") === 0 && min > 0 && (out || !myTurn))
        : (over.how === "on time" && out) || (over.how === FRIEND_LEFT && wasAway >= 40000);
      if (!fine) { undo(); return friendRefuse(F); }
    }
  } else {
    if (now - (F.replayed || 0) < 800) return false;      // a whole game is replayed at most about once a second
    F.replayed = now;
    c = friendReplay(theirs);
    if (!c) return false;
    F.n = m.n; F.min = min; F.color = m.color === "white" ? "black" : "white"; F.saved = 0; F.again = ""; F.sent = ""; F.offerAt = -1; F.declinedAt = -1;
    F.status = "playing"; F.result = ""; F.how = "";
  }
  F.names.them = friendName(m.name);
  F.t = { chess: c, sel: null }; F.last = friendLastOf(c);
  F.clock = { w: cw, b: cb }; F.since = now; F.away = 0; F.wasAway = wasAway; F.claimable = false;
  F.offer = ""; F.sure = false; F.leaving = false; F.error = ""; F.pre = null;
  if (F.status === "playing" && !friendCheckOver(F) && over) {
    F.status = "over"; F.result = over.r; F.how = over.how; F.again = "";
  }
  return same ? true : "new";
}
function friendEnd(F, result, how) {
  if (F.status === "over") return;
  friendBank(F, Date.now());
  F.status = "over"; F.result = result; F.how = how; F.offer = ""; F.again = ""; F.sure = false; F.leaving = false; F.t.sel = null; F.pre = null;
  if (state.friend === F) sfx(result === "win" ? "done" : result === "loss" ? "wrong" : "right");
}
function friendCheckOver(F) {               // has the position on the board ended the game?
  var c = F.t.chess;
  if (F.status !== "playing" || !c.game_over()) return false;
  if (c.in_checkmate()) friendEnd(F, friendMine(F) ? "loss" : "win", "by checkmate");
  else friendEnd(F, "draw", c.in_stalemate() ? "by stalemate" : c.in_threefold_repetition() ? "by repetition" : c.insufficient_material() ? "not enough pieces left to give mate" : "by the fifty-move rule");
  return true;
}
// A side ran out of time (mine: was it my time?). It loses, unless the other side has too few pieces to give mate.
function friendTimeUp(F, mine) {
  var winner = (F.color === "white") === mine ? "b" : "w";
  if (friendBare(F.t.chess, winner)) friendEnd(F, "draw", "on time, with too few pieces left to give mate");
  else friendEnd(F, mine ? "loss" : "win", "on time");
}
function friendRematch(F, now) {            // the host starts the next game, with the colours swapped
  F.n++; F.color = F.color === "white" ? "black" : "white"; F.t = { chess: new Chess(), sel: null };
  F.clock = { w: F.min * 60000, b: F.min * 60000 }; F.since = now;
  F.status = "playing"; F.result = ""; F.how = ""; F.last = null; F.offer = ""; F.again = ""; F.sure = false; F.leaving = false; F.saved = 0;
  F.offerAt = -1; F.declinedAt = -1; F.sent = ""; F.pre = null;
  F.send(friendState(F, now));
  if (state.friend === F) sfx("start");
}
// My own move.
function friendMove(F, move, now) {
  if (F.status !== "playing" || !friendMine(F)) return null;
  now = now || Date.now();
  var c = F.t.chess, side = c.turn(), left = Math.max(0, friendLeft(F, side, now)), m = c.move(move);
  if (!m) return null;
  F.clock[side] = left; F.since = now; F.last = m; F.t.sel = null; F.sure = false; F.leaving = false; F.wasAway = 0; F.pre = null;
  F.offer = "";                                       // a move ends any talk of a draw in the position before it
  F.send({ t: "move", n: c.history().length, san: m.san, left: left });
  friendCheckOver(F);
  return m;
}
// The board as it would be if it were my move now: the next move is chosen on it while the friend is thinking.
function friendAhead(F) {
  var fen = F.t.chess.fen();
  if (!F.preT || F.preT.fen !== fen) {
    var p = fen.split(" "), c = new Chess();
    p[1] = F.color === "white" ? "w" : "b"; p[3] = "-";
    F.preT = c.load(p.join(" ")) ? { chess: c, sel: null, fen: fen } : null;
  }
  return F.preT;
}
// What a player does with the buttons under the board: offer | yes | no (a draw), resign, rematch, claim (the friend has left).
function friendDo(F, what, now) {
  now = now || Date.now();
  var len = F.t.chess.history().length;
  if (what === "offer" && F.status === "playing" && len >= 2) { F.offer = "mine"; F.offerAt = len; F.send({ t: "draw", a: "offer", n: len }); }
  else if (what === "yes" && F.status === "playing" && F.offer === "theirs") { F.send({ t: "draw", a: "yes", n: len }); friendEnd(F, "draw", "by agreement"); }
  else if (what === "no" && F.offer === "theirs") { F.offer = ""; F.declinedAt = len; F.send({ t: "draw", a: "no", n: len }); }
  else if (what === "resign" && F.status === "playing") { F.send({ t: "resign" }); friendEnd(F, "loss", "by resignation"); }
  else if (what === "claim" && F.status === "playing" && F.away && now - F.away >= FRIEND_WAIT) friendEnd(F, "win", FRIEND_LEFT);
  else if (what === "rematch" && F.status === "over") {
    if (F.role === "host" && F.again === "theirs") friendRematch(F, now);
    else { F.again = "mine"; F.send({ t: "rematch" }); }
  }
}
// May a browser with this key sit down? The seat is the first guest's; it comes free when that guest has been gone a while.
function friendSeat(F, key, now) { return key.length >= 4 && (!F.key || key === F.key || !!(F.away && now - F.away > 15000)); }
// Something arrived from the other side. Returns "move" or "start" when the board changed.
function friendOn(F, m, now) {
  if (!m || typeof m !== "object" || typeof m.t !== "string") return "";
  now = now || Date.now();
  var c = F.t.chess, host = F.role === "host", resend = function () { if (host) F.send(friendState(F, now)); else F.send({ t: "again" }); };
  if (m.t === "hello" && host) {
    var key = typeof m.k === "string" ? m.k.slice(0, 40) : "";
    if (!friendSeat(F, key, now)) return "";            // the seat belongs to another browser
    F.key = key; F.names.them = friendName(m.name);
    if (F.away) { F.wasAway = now - F.away; F.away = 0; F.since = now; F.claimable = false; }      // the clocks go on from here
    var first = F.status === "waiting";
    if (first) { F.status = "playing"; F.since = now; }
    F.send(friendState(F, now));
    return first ? "start" : "";
  }
  if (m.t === "start" && !host) { var took = friendLoad(F, m, now); return took === "new" ? "start" : took ? "move" : ""; }
  if (m.t === "again" && host) { F.send(friendState(F, now)); return ""; }
  if (m.t === "sync" && host) {              // the guest holds a move that never reached the host
    var mine = c.history(), theirs = m.moves;
    if (m.n === F.n && F.status === "playing" && !friendMine(F) && friendMoves(theirs) && theirs.length === mine.length + 1 && mine.join(" ") === theirs.slice(0, mine.length).join(" ")) {
      var turn = c.turn(), time = Math.max(0, friendLeft(F, turn, now)), lost = c.move(theirs[mine.length]);
      if (lost) { F.clock[turn] = time; F.since = now; F.last = lost; F.t.sel = null; F.offer = ""; friendCheckOver(F); }
    }
    F.send(friendState(F, now));
    return "move";
  }
  if (m.t === "full" && !host) { F.error = "Someone else is already playing on this link."; F.gone = true; return ""; }
  if (m.t === "moved" && !host) { F.error = "This game was opened in another tab or window."; F.gone = true; return ""; }
  if (m.t === "gone" && host) {              // the guest waited for me, and claimed the game
    if (F.status === "playing") { if (F.wasAway >= 40000) friendEnd(F, "loss", FRIEND_LEFT); else resend(); }
    return "";
  }
  if (m.t === "move") {
    var ok = F.status === "playing" && !friendMine(F) && m.n === c.history().length + 1 && typeof m.san === "string" && m.san.length <= 10;
    var side = c.turn(), had = Math.max(0, friendLeft(F, side, now)), mv = ok ? c.move(m.san) : null;
    if (!mv) { resend(); return ""; }
    // their clock: what this side measured, put right by what they report, which may be less but hardly more
    F.clock[side] = typeof m.left === "number" && m.left >= 0 ? Math.min(F.clock[side], m.left, had + 2000) : had;
    F.since = now; F.last = mv; F.t.sel = null; F.sure = false; F.leaving = false; F.wasAway = 0;
    F.offer = "";
    friendCheckOver(F);
    var pre = F.pre; F.pre = null;
    if (pre && F.status === "playing") friendMove(F, pre, now);      // the move set in advance is played at once, if it still can be
    return "move";
  }
  if (F.status === "playing") {
    if (m.t === "resign") friendEnd(F, "win", "by resignation");
    else if (m.t === "flag" && F.min) friendTimeUp(F, false);
    else if (m.t === "claim" && F.min) { if (friendMine(F) && friendLeft(F, c.turn(), now) <= 3000) friendTimeUp(F, true); else resend(); }
    else if (m.t === "draw") {               // an offer belongs to one position: n says which
      var len = c.history().length;
      if (m.n !== len) { if (m.a === "yes") resend(); return ""; }
      if (m.a === "offer") {
        if (F.offer === "mine") { F.send({ t: "draw", a: "yes", n: len }); friendEnd(F, "draw", "by agreement"); }       // both asked: agreed
        else if (len >= 2 && F.declinedAt !== len && F.offer !== "theirs") { F.offer = "theirs"; F.offerShown = now; }   // one offer in a position
      }
      else if (m.a === "yes") { if (F.offer === "mine") friendEnd(F, "draw", "by agreement"); else resend(); }
      else if (m.a === "no" && F.offer === "mine") F.offer = "";
    }
  } else if (F.status === "over" && m.t === "rematch") {
    if (host && F.again === "mine") { friendRematch(F, now); return "start"; }
    F.again = "theirs";
  } else if (F.status === "over" && m.t === "draw" && m.a === "yes") resend();      // they think it is a draw; show them how it stands
  return "";
}

/* ---------- the connection ---------- */
function friendUp(F) { return !!(F.conn && F.conn.open); }
function friendScript() {                   // the PeerJS library, fetched the first time a game needs it
  var have = function () { return window.Peer || (window.peerjs && window.peerjs.Peer) || null; };
  if (have()) return Promise.resolve(have());
  if (!friendScript.wait) friendScript.wait = new Promise(function (yes, no) {
    var s = document.createElement("script");
    s.src = PEER_SCRIPT.src; s.integrity = PEER_SCRIPT.hash; s.crossOrigin = "anonymous";       // the file must be exactly the one this site was written for
    s.onload = function () { if (have()) yes(have()); else { friendScript.wait = null; no(new Error("The connection service did not start.")); } };
    s.onerror = function () { friendScript.wait = null; no(new Error("The connection service could not be loaded. Check your internet connection.")); };
    document.head.appendChild(s);
  });
  return friendScript.wait;
}
function friendFail(F, text) { F.error = text; F.ready = false; friendDraw(F); }
function friendConnect(F) {
  F.error = ""; F.ready = false;
  F.send = function (m) { try { if (friendUp(F)) F.conn.send(m); } catch (e) {} };       // a message that cannot go out is put right when the connection returns
  friendScript().then(function (Peer) {
    if (state.friend !== F || F.gone) return;
    if (F.peer) { try { F.peer.destroy(); } catch (e) {} }
    var peer = F.peer = F.role === "host" ? new Peer("ca-" + F.id, { debug: 0 }) : new Peer({ debug: 0 });
    peer.on("open", function () {
      if (F.peer !== peer) return;
      F.ready = true;
      if (F.role === "guest") friendDial(F); else { F.tries = 0; friendDraw(F); }
    });
    peer.on("connection", function (conn) {
      if (F.peer !== peer || F.role !== "host") { try { conn.close(); } catch (e) {} return; }
      friendWire(F, conn);
    });
    peer.on("disconnected", function () {          // the introducing service was lost; the game's own connection is not
      setTimeout(function () { try { if (F.peer === peer && !peer.destroyed && peer.disconnected) peer.reconnect(); } catch (e) {} }, 2000);
    });
    peer.on("error", function (err) { if (F.peer === peer) friendTrouble(F, err && err.type); });
  }).catch(function (e) { if (state.friend === F) friendFail(F, e && e.message || "The connection could not be made."); });
}
function friendDial(F) {
  var conn;
  try {
    if (F.dialing) { try { F.dialing.close(); } catch (e) {} }
    conn = F.dialing = F.peer.connect("ca-" + F.id, { reliable: true, serialization: "json" });
    friendWire(F, conn);
  } catch (e) { F.dialing = null; return friendRetry(F); }
  setTimeout(function () {                   // a call that is neither answered nor refused is given up
    if (F.dialing !== conn || conn.open || F.gone || state.friend !== F) return;
    F.dialing = null; try { conn.close(); } catch (e) {}
    friendRetry(F);
  }, 12000);
}
function friendWire(F, conn) {
  var budget = { at: 0, n: 0 };
  var lost = function () {
    if (F.dialing === conn) F.dialing = null;
    if (F.conn !== conn) return;
    F.conn = null;
    if (!F.away) { var now = Date.now(); friendBank(F, now); F.away = now; }      // the clocks stand still until the two are connected again
    friendDraw(F);
    if (F.role === "guest" && !F.gone) friendRetry(F);
  };
  conn.on("open", function () {
    if (F.dialing === conn) F.dialing = null;
    if (state.friend !== F || F.gone) { try { conn.close(); } catch (e) {} return; }
    if (F.role !== "guest") return;                // the host waits for the guest to say who it is
    if (F.conn && F.conn !== conn) { try { F.conn.close(); } catch (e) {} }
    F.conn = conn; F.tries = 0; F.error = "";
    try { conn.send({ t: "hello", name: F.names.me, k: F.key }); } catch (e) {}
    friendDraw(F);
  });
  conn.on("data", function (m) {
    if (state.friend !== F || F.gone) return;
    var t = Date.now();
    if (t - budget.at > 1000) { budget.at = t; budget.n = 0; }
    if (++budget.n > 30) return;                   // more than a game ever needs: the rest is not looked at
    if (F.role === "host" && F.conn !== conn) {    // not seated yet: only a hello with the right key takes the seat
      if (!m || m.t !== "hello") return;
      var key = typeof m.k === "string" ? m.k.slice(0, 40) : "";
      if (!friendSeat(F, key, t)) { try { conn.send({ t: "full" }); } catch (e) {} setTimeout(function () { try { conn.close(); } catch (e) {} }, 500); return; }
      var old = F.conn; F.conn = conn;
      if (old) { try { old.send({ t: "moved" }); } catch (e) {} setTimeout(function () { try { old.close(); } catch (e) {} }, 300); }
    }
    if (F.conn !== conn) return;
    var what = "";
    try { what = friendOn(F, m); } catch (e) {}
    if (what === "start") sfx("start"); else if (what === "move" && F.last) moveSound(F.last.san);
    if (F.gone && F.error) { try { F.peer.destroy(); } catch (e) {} }
    friendDraw(F);
  });
  conn.on("close", lost);
  conn.on("error", lost);
}
function friendRetry(F) {                   // the guest lost the host: try again a few times, slower each time
  if (F.gone || state.friend !== F) return;
  F.tries++;
  if (F.tries > 8) return friendFail(F, F.status === "joining" ? "This game isn’t open right now. Your friend has to keep their page open: ask them, or ask for a new link."
    : "The connection to your friend was lost.");
  var tries = F.tries;
  setTimeout(function () {
    if (F.gone || state.friend !== F || F.tries !== tries || friendUp(F)) return;
    if (!F.peer || F.peer.destroyed || F.peer.disconnected) friendConnect(F); else friendDial(F);
  }, Math.min(8000, 1200 * F.tries));
}
function friendTrouble(F, type) {
  if (F.gone || state.friend !== F) return;
  if (type === "peer-unavailable") return friendRetry(F);                  // the host is not there (yet, or any more)
  if (type === "browser-incompatible") return friendFail(F, "This browser can’t make the connection a game needs.");
  if (friendUp(F)) return;                                                 // the game's own connection still stands
  F.tries++;
  if (type === "unavailable-id" && F.tries > 5) return friendFail(F, "This game is already open in another tab or window.");
  if (F.tries > 5) return friendFail(F, "Couldn’t reach the connection service. Check your internet connection and try again.");
  var tries = F.tries;
  setTimeout(function () { if (!F.gone && state.friend === F && F.tries === tries) friendConnect(F); }, 2500);
}

/* ---------- keeping the game through a reload ---------- */
function friendSave(F) {
  try {
    var now = Date.now();
    sessionStorage.setItem(FRIEND_KEPT, JSON.stringify({ role: F.role, id: F.id, color: F.color, min: F.min, n: F.n, key: F.key, them: F.names.them, moves: F.t.chess.history(),
      clock: { w: Math.max(0, friendLeft(F, "w", now)), b: Math.max(0, friendLeft(F, "b", now)) }, away: F.away || now,
      status: F.status, result: F.result, how: F.how, saved: F.saved }));
  } catch (e) {}
}
function friendKept(id) {                   // the game this tab was in; with an id, only that game
  try {
    var k = JSON.parse(sessionStorage.getItem(FRIEND_KEPT));
    if (!k || typeof k !== "object" || !/^[a-z0-9]{16,40}$/.test(k.id) || (k.role !== "host" && k.role !== "guest") || (id && k.id !== id)) return null;
    var c = friendReplay(k.moves); if (!c) return null;
    var F = friendGame(k.role, k.id, k.color, +k.min), full = F.min * 60000, now = Date.now();
    F.n = +k.n || 1; F.key = typeof k.key === "string" ? k.key.slice(0, 40) : ""; F.names.them = friendName(k.them);
    F.t = { chess: c, sel: null }; F.last = friendLastOf(c);
    F.clock = { w: Math.max(0, Math.min(full, +(k.clock || {}).w || 0)), b: Math.max(0, Math.min(full, +(k.clock || {}).b || 0)) }; F.since = now;
    F.saved = +k.saved || 0;
    if (/^(waiting|joining|playing|over)$/.test(k.status)) F.status = k.status;
    if (F.status === "playing") F.away = Math.min(now, +k.away || now);          // not connected yet: the clocks wait, as they were when the page was left
    if (F.status === "over") { F.result = /^(win|loss|draw)$/.test(k.result) ? k.result : "draw"; F.how = FRIEND_HOWS.indexOf(k.how) >= 0 ? k.how : "by agreement"; }
    return F;
  } catch (e) { return null; }
}
function friendForget() { try { sessionStorage.removeItem(FRIEND_KEPT); } catch (e) {} }
// The guest's key to its seat. It is kept for the whole browser, so the link still lets the guest in after the tab was closed.
function friendSeatKey(id) {
  var key = "";
  try { var k = JSON.parse(localStorage.getItem(FRIEND_SEAT)); if (k && k.id === id && typeof k.key === "string" && /^[a-z0-9]{20}$/.test(k.key)) key = k.key; } catch (e) {}
  if (!key) { key = friendNewId(); try { localStorage.setItem(FRIEND_SEAT, JSON.stringify({ id: id, key: key })); } catch (e) {} }
  return key;
}
function friendLeave() {
  var F = state.friend;
  if (F) {
    if (F.status === "playing" && !F.away) friendDo(F, "resign");      // leaving a friend who is there gives up the game
    F.gone = true;
    var peer = F.peer;
    setTimeout(function () { try { if (peer) peer.destroy(); } catch (e) {} }, 300);       // after the last message has gone out
  }
  state.friend = null; friendAtLoad = ""; friendForget();
  render(); window.scrollTo(0, 0);
}
function friendOpen(role, id, color, min) {
  var old = state.friend;
  if (old) { old.gone = true; try { if (old.peer) old.peer.destroy(); } catch (e) {} }
  var F = state.friend = friendGame(role, id, color, min);
  if (role === "guest") F.key = friendSeatKey(id);
  friendSave(F); friendConnect(F);
  return F;
}
// Something about the game changed: keep it, and show it when its page is on screen.
function friendDraw(F) {
  if (state.friend !== F) return;
  friendSave(F);
  if (state.tab === "play" && !state.game && !state.train) renderFriend();
}
// A button that asks "really?" first: it is armed for a few seconds, then forgets.
function friendArm(F, what) {
  F[what] = true; var at = F.armed = Date.now();
  friendDraw(F);
  setTimeout(function () { if (F.armed === at && F[what]) { F[what] = false; friendDraw(F); } }, 5000);
}
try { window.addEventListener("pagehide", function () { if (state.friend && !state.friend.gone) friendSave(state.friend); }); } catch (e) {}
// The clocks: once a second the page shows the time, and a player whose time is up loses.
var friendShown = "";
setInterval(function () {
  var F = state.friend;
  if (!F) return;
  var now = Date.now(), shown = state.tab === "play" && !state.game && !state.train && !holding();
  if (F.status === "playing" && F.away && !F.claimable && now - F.away >= FRIEND_WAIT) { F.claimable = true; if (shown) renderFriend(); }      // the friend has been gone long enough
  if (!friendRunning(F)) return;
  var left = friendLeft(F, F.t.chess.turn(), now);
  if (friendMine(F) && left <= 0) { F.send({ t: "flag" }); friendTimeUp(F, true); return friendDraw(F); }
  if (!friendMine(F) && left <= -6000 && friendUp(F)) { F.send({ t: "claim" }); friendTimeUp(F, false); return friendDraw(F); }      // their page never said so itself
  var text = clockText(Math.ceil(Math.max(0, left) / 1000));
  if (text !== friendShown && shown) { friendShown = text; friendSave(F); renderFriend(); }
}, 250);

/* ---------- the screens ---------- */
function friendLink(F) { return sectionUrl("play") + "?j=" + F.id; }
function friendTimeText(min) { return min ? min + " minutes each" : "no clock"; }
function renderFriend() {
  var F = state.friend, id = friendAtLoad;
  if (F && id && id !== F.id && (F.status === "waiting" || F.status === "playing")) id = "";      // a game is on: it is not dropped for another link
  if (id && (!F || F.id !== id)) {            // the address names a game this page is not in
    var kept = friendKept(id);
    if (F) { F.gone = true; try { if (F.peer) F.peer.destroy(); } catch (e) {} if (!kept) friendForget(); }
    state.friend = F = kept;
    if (!F) return renderFriendJoin(id);      // nothing is connected before the visitor says so
    friendConnect(F);
  } else if (!F) {
    F = friendKept("");
    if (F) { state.friend = F; friendConnect(F); }
  }
  friendAtLoad = "";
  if (!F) return renderFriendLobby();
  if (F.status === "waiting" || F.status === "joining") return renderFriendWait(F);
  renderFriendGame(F);
}
// A link to a friend's game was opened. Joining shows the friend this browser's internet address and the name, so it waits for a yes.
function renderFriendJoin(id) {
  var name = friendName(state.user);
  var html = '<h1>Play a friend</h1><section class="ui-card fr-card"><h2>You are invited to a game</h2>' +
    '<p>Someone sent you this link to play a game of chess in the browser.</p>' +
    '<p class="small muted">' + (name ? 'They will see you as <b>' + esc(name) + '</b>. ' : '') +
    'The two browsers are connected to each other directly, so each can see the other’s internet address. Join only a game from someone you know.</p>' +
    '<button class="btn wide" id="fjoin">Join the game</button><button class="btn quiet" id="fnot">Not now</button></section>';
  view.className = "view"; view.classList.add("friend"); view.innerHTML = html;
  pageAddress();
  $("#fjoin").onclick = function () { friendAtLoad = ""; friendOpen("guest", id, "black", 0); renderFriend(); };
  $("#fnot").onclick = function () { friendAtLoad = ""; renderFriend(); window.scrollTo(0, 0); };
}
function renderFriendLobby() {
  var html = '<h1>Play a friend</h1><p class="muted">Make a game, send its link to a friend, and play in the browser. Your friend needs no account.</p>' +
    '<section class="ui-card fr-card"><h2>A new game</h2>' +
    '<div class="fr-label" id="fcl">You play</div><div class="seg" id="fcolor" role="group" aria-labelledby="fcl">' +
    [["white", "White"], ["black", "Black"], ["random", "Random"]].map(function (c) { return '<button data-c="' + c[0] + '" aria-pressed="' + (friendPick.color === c[0]) + '">' + c[1] + '</button>'; }).join("") + '</div>' +
    '<div class="fr-label" id="ftl">Time for each player</div><div class="pill-list" id="ftime" role="group" aria-labelledby="ftl">' +
    FRIEND_TIMES.map(function (t) { return '<button data-m="' + t[0] + '" aria-pressed="' + (friendPick.min === t[0]) + '">' + t[1] + '</button>'; }).join("") + '</div>' +
    '<button class="btn wide" id="fmake">Make the game link</button></section>' +
    '<p class="small muted">The two browsers are connected to each other directly, so each can see the other’s internet address. A free public service, PeerJS, only introduces them; the moves do not pass through it.</p>' +
    '<p class="small muted">No friend around? <a class="link" id="fcoach" href="' + esc(sectionUrl("train")) + '?t=play" data-sec="train">Play the coach</a>.</p>';
  view.className = "view"; view.classList.add("friend"); view.innerHTML = html;
  pageAddress();
  $("#fcolor").onclick = function (e) { var b = e.target.closest("button"); if (b) { friendPick.color = b.dataset.c; redrawFrom(b, renderFriendLobby); } };
  $("#ftime").onclick = function (e) { var b = e.target.closest("button"); if (b) { friendPick.min = +b.dataset.m; redrawFrom(b, renderFriendLobby); } };
  $("#fcoach").onclick = function () { state.trainTab = "play"; };
  $("#fmake").onclick = function () {
    friendOpen("host", friendNewId(), friendPick.color === "random" ? (Math.random() < 0.5 ? "white" : "black") : friendPick.color, friendPick.min);
    renderFriend(); window.scrollTo(0, 0);
  };
}
function renderFriendWait(F) {
  var host = F.role === "host", html = '<h1>Play a friend</h1><section class="ui-card fr-card">';
  if (host) html += '<h2>Send this link to your friend</h2><p>The game starts as soon as they open it. Keep this page open until then.</p>' +
    '<div class="field"><input type="text" id="flink" readonly aria-label="The link to the game" value="' + esc(friendLink(F)) + '"><button class="btn" id="fcopy">Copy the link</button></div>' +
    (navigator.share ? '<button class="btn quiet" id="fshare">Send it another way…</button>' : '') +
    '<p class="small muted">You play ' + (F.color === "white" ? "White" : "Black") + ', ' + friendTimeText(F.min) + '.</p>';
  else html += '<h2>Joining your friend’s game</h2>';
  html += '<div id="fstatus" role="status">' + (F.error ? '<div class="note err">' + esc(F.error) + '</div><button class="btn" id="fagain">Try again</button>'
    : '<p class="fr-status">' + THINKING + '<span>' + (host ? (F.ready ? "Waiting for your friend to open the link." : "Getting the link ready…") : "Connecting to your friend…") + '</span></p>') + '</div>' +
    '<button class="btn quiet" id="fcancel">' + (host ? "Cancel this game" : "Back") + '</button></section>';
  var typed = document.activeElement && document.activeElement.id;
  view.className = "view"; view.classList.add("friend"); view.innerHTML = html;
  pageAddress();
  if (typed && $("#" + typed)) { try { $("#" + typed).focus({ preventScroll: true }); } catch (e) {} }       // the status changed under the keyboard: it stays where it was
  $("#fcancel").onclick = friendLeave;
  if ($("#fagain")) $("#fagain").onclick = function () { F.gone = false; F.tries = 0; friendConnect(F); friendDraw(F); };
  if ($("#fcopy")) $("#fcopy").onclick = function () {
    var box = $("#flink"), b = this, done = function () { b.textContent = "Copied"; setTimeout(function () { if (document.body.contains(b)) b.textContent = "Copy the link"; }, 1800); };
    var old = function () { try { box.focus(); box.select(); if (document.execCommand("copy")) done(); } catch (e) {} };
    try { navigator.clipboard.writeText(box.value).then(done, old); } catch (e) { old(); }
  };
  if ($("#flink")) $("#flink").onfocus = function () { this.select(); };
  if ($("#fshare")) $("#fshare").onclick = function () { try { navigator.share({ title: "A game of chess", text: "Play chess with me:", url: friendLink(F) }).catch(function () {}); } catch (e) {} };
}
function friendReview(F) {                  // keep the finished game and open it in the review, like a pasted game
  if (!state.user) return;
  var c = F.t.chess, sans = c.history(), id = "play:" + (F.saved || Date.now());
  if (!F.saved || !gameById(id)) {
    F.saved = +id.slice(5);
    state.games.unshift({ id: id, end: nowSec(), color: F.color, code: "", result: F.result, local: 1, opp: F.names.them || "a friend", ur: 0, or: 0,
      tc: "with a friend", tcs: "", opening: bookInfo(sans).name || "Game with a friend", family: "Unknown", pgn: movetext(c.pgn()), clk: [] });
    saveGames(); friendSave(F);
  }
  openGame(id);
}
function renderFriendGame(F) {
  if (holding()) { afterDrag = renderFriend; return; }           // don’t redraw the board under a piece that is being held
  var c = F.t.chess, flip = F.color === "black", o = { tints: {} }, hist = c.history(), n = hist.length, up = friendUp(F), live = F.status === "playing";
  var them = F.names.them || "your friend", Them = F.names.them || "Your friend", mine = friendMine(F), now = Date.now(), say, verdict = "", btns;
  var claim = live && !up && !!F.away && now - F.away >= FRIEND_WAIT;
  if (F.last) o.tints[F.last.from] = o.tints[F.last.to] = TINT.last;
  if (F.last && c.in_checkmate()) { o.badge = { sq: F.last.to, kind: "mate" }; o.callout = { sq: F.last.to, kind: "mate", text: calloutText("mate") }; }
  var can = live && mine && up, ahead = live && !mine && up ? friendAhead(F) : null;
  if (F.pre && ahead) o.tints[F.pre.from] = o.tints[F.pre.to] = FRIEND_PRE;
  if (can || ahead) o = tapMarks(F.t, o);
  var whose = slotsBrief(slotsOfChess(c)); if (whose) o.slots = whose;      // which knight, bishop and rook is which, for an army's portraits; nothing while both sides play the classic pieces
  if (!live) {
    verdict = '<div class="verdict ' + { win: "good", loss: "bad", draw: "meh" }[F.result] + '">' + { win: "You won", loss: "You lost", draw: "Draw" }[F.result] + '</div>';
    say = esc({ win: "You won ", loss: Them + " won ", draw: "A draw: " }[F.result] + F.how + ".") +
      (F.again === "theirs" ? " " + esc(Them) + " would like another game." : F.again === "mine" ? " Waiting for " + esc(them) + " to accept another game…" : !up ? " " + esc(Them) + " is not connected." : "");
    btns = '<div class="btn-row"><button class="btn" id="fre"' + (up && F.again !== "mine" ? "" : " disabled") + '>' + (F.again === "theirs" ? "Accept the rematch" : F.again === "mine" ? "Rematch offered" : "Rematch") + '</button>' +
      (state.user && n >= 4 ? '<button class="btn quiet" id="frev">Review this game</button>' : '') + '<button class="btn quiet" id="fnew">New game</button></div>';
  } else {
    if (F.error) say = esc(F.error) + ' <button class="link" id="fagain">Try again</button>';
    else if (!up) say = (F.role === "host" ? esc(Them) + " is not connected. The game goes on when they come back." : "The connection to " + esc(them) + " dropped. Trying to get it back…") +
      (F.min ? " The clocks are stopped." : "") + (claim ? " They have been away for a while: you can claim the win." : "");
    else if (F.offer === "theirs") say = esc(Them) + " offers a draw.";
    else if (mine) say = (F.last ? esc(Them) + " played <b>" + esc(F.last.san) + "</b>." + (c.in_check() ? " Check." : "") + " Your move." : "You have White, so the first move is yours.") + (F.offer === "mine" ? " Your draw offer stands." : "");
    else say = "Waiting for " + esc(them) + " to move." + (F.offer === "mine" ? " Your draw offer stands." : "") +
      (F.pre ? ' Your next move is set. <button class="link" id="fpre">Cancel it</button>' : '');
    btns = '<div class="btn-row">' + (claim ? '<button class="btn" id="fclaim">Claim the win</button>' : '') +
      (F.offer === "theirs" ? '<button class="btn" id="fyes">Accept the draw</button><button class="btn quiet" id="fno">Decline</button>'
      : '<button class="btn quiet" id="fdraw"' + (up && F.offer !== "mine" && n >= 2 ? "" : " disabled") + '>' + (F.offer === "mine" ? "Draw offered" : "Offer a draw") + '</button>') +
      '<button class="btn quiet" id="fresign"' + (up ? "" : " disabled") + '>' + (F.sure ? "Really resign?" : "Resign") + '</button></div>';
  }
  var strip = hist.map(function (san, k) {
    return (k % 2 === 0 ? '<span class="no">' + (k / 2 + 1) + '.</span>' : '') + '<button disabled class="' + (k === n - 1 ? "cur" : "") + '">' + esc(san) + '</button>';
  }).join("");
  var whiteToMove = c.turn() === "w", meW = F.color === "white";
  var bar = function (white) {
    var me = white === meW, turn = live && whiteToMove === white;
    var clock = F.min ? clockText(Math.ceil(Math.max(0, friendLeft(F, white ? "w" : "b", now)) / 1000)) : turn ? (me ? "Your move" : "Thinking") : "";
    return hudHtml({ name: me ? state.user || "You" : F.names.them || "Friend", white: white, fen: c.fen(), clock: clock, turn: F.min ? turn : true });
  };
  if (F.min && friendRunning(F)) friendShown = clockText(Math.ceil(Math.max(0, friendLeft(F, c.turn(), now)) / 1000));
  var had = document.activeElement, hadId = had && had.id, inBtns = !!(had && had.closest && had.closest("#fbtns"));
  paint("friend:" + F.id + ":" + F.n, "view split has-hud", [
    { id: "ghead", cls: "g-head", html: '<div><button class="back" id="back">' + (F.leaving ? "Leave and resign?" : "‹ Leave") + '</button><div class="who" role="heading" aria-level="1">You against ' + esc(them) + '</div>' +
      '<div class="small muted">You are ' + (meW ? "White" : "Black") + ', ' + friendTimeText(F.min) + '.</div></div>' },
    { stage: { fen: c.fen(), flip: flip, o: o, bar: null, top: bar(!meW), bot: bar(meW) } },
    { id: "ffeed", cls: "feedback short", html: verdict + '<p class="fr-say">' + say + '</p>' },
    { id: "fbtns", html: btns },
    { id: "moves", cls: "moves", html: strip || '<span class="muted small" style="padding:5px 2px;font-family:var(--ui)">No moves yet.</span>' }
  ]);
  pageAddress();
  pinBoard();
  // a button that was redrawn under the keyboard keeps the keyboard
  if (hadId && !document.body.contains(had)) {
    var next = $("#" + hadId);
    if ((!next || next.disabled) && inBtns) next = $("#fbtns button:not([disabled])");
    if (next && !next.disabled) { try { next.focus({ preventScroll: true }); } catch (e) {} }
  }
  var cur = $("#moves .cur"), stripEl = $("#moves");
  if (cur) stripEl.scrollLeft = cur.offsetLeft - stripEl.offsetLeft - stripEl.clientWidth / 2 + cur.clientWidth / 2;
  var quick = function () { return Date.now() - (F.armed || 0) < 400; };      // the second half of a double tap is not a yes
  $("#back").onclick = function () {
    if (live && !F.away && !F.leaving) return friendArm(F, "leaving");
    if (F.leaving && quick()) return;
    friendLeave();
  };
  if ($("#fagain")) $("#fagain").onclick = function () { F.gone = false; F.tries = 0; friendConnect(F); friendDraw(F); };
  if ($("#fdraw")) $("#fdraw").onclick = function () { friendDo(F, "offer"); friendDraw(F); };
  if ($("#fyes")) $("#fyes").onclick = function () { if (Date.now() - (F.offerShown || 0) < 600) return; friendDo(F, "yes"); friendDraw(F); };      // the offer has only just appeared under the finger
  if ($("#fno")) $("#fno").onclick = function () { friendDo(F, "no"); friendDraw(F); };
  if ($("#fresign")) $("#fresign").onclick = function () { if (!F.sure) return friendArm(F, "sure"); if (quick()) return; friendDo(F, "resign"); friendDraw(F); };
  var unset = function (e) { if (!F.pre) return; if (e && e.preventDefault) e.preventDefault(); F.pre = null; friendDraw(F); };
  if ($("#fpre")) $("#fpre").onclick = unset;
  if ($("#bw")) $("#bw").oncontextmenu = F.pre ? unset : null;        // the right mouse button on the board takes the set move back
  if ($("#fclaim")) $("#fclaim").onclick = function () { friendDo(F, "claim"); friendDraw(F); };
  if ($("#fre")) $("#fre").onclick = function () { friendDo(F, "rematch"); friendDraw(F); };
  if ($("#frev")) $("#frev").onclick = function () { friendReview(F); };
  if ($("#fnew")) $("#fnew").onclick = friendLeave;
  if (can) bindBoard(F.t, flip, function (move) {
    var m = friendMove(F, move);
    if (!m) return;
    moveSound(m.san); friendDraw(F);
    if (F.status === "over" && F.result === "win" && F.last) burst(F.last.to, flip);
  }); else if (ahead) bindBoard(ahead, flip, function (move) {        // not my move yet: the move is kept for when it is
    var pre = { from: move.from, to: move.to, promotion: move.promotion };
    if (friendMine(F)) { var now = friendMove(F, pre); if (now) moveSound(now.san); }      // their move arrived while the piece was in the air
    else { F.pre = pre; haptic("pick"); }
    friendDraw(F);
  }); else unbindBoard();
}

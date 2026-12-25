"use strict";
/* ---------- piece armies ----------
   An army is the set of pictures one side's pieces are drawn with: the classic drawn set, or portraits
   that a folder under themes/ brings along. ("Theme" already means light or dark in this app, so the code
   says army.) White and Black choose theirs separately.
   A portrait belongs to a slot, not to a kind of piece: the rook that started on a1 is r1 for the whole
   game, wherever it stands, so this file also works out which piece is which.
   Whatever is missing (one picture, a whole folder, the themes/ folder itself) falls back to the classic
   glyph, so the board is never left with a hole. While both sides play the classic army nothing here
   changes what the board draws. */
var ARMY_SLOTS = ["p", "n1", "n2", "b1", "b2", "r1", "r2", "q", "k"];
// The names a manifest may use for a piece: a slot, or a bare role that every piece of that kind shares.
var ARMY_KEYS = { p: 1, n: 1, b: 1, r: 1, q: 1, k: 1, n1: 1, n2: 1, b1: 1, b2: 1, r1: 1, r2: 1 };
var ARMY_EXT = ["png", "webp", "svg"];
// An id is also a folder name, and the published site tells capital letters apart: keep it lower case.
var ARMY_ID = /^[a-z0-9][a-z0-9_-]{0,39}$/;
// ...and not a word every object already answers to ("constructor"), which would confuse the tables below.
function armyIdOk(id) { return typeof id === "string" && ARMY_ID.test(id) && !(id in Object.prototype); }
// A file inside an army's folder. No part may start with a dot, so an address can never climb out of it.
var ARMY_FILE = /^[A-Za-z0-9_][A-Za-z0-9_. -]*(\/[A-Za-z0-9_][A-Za-z0-9_. -]*)*(\?[A-Za-z0-9_.=&-]*)?$/;
var ARMIES = { classic: { id: "classic", name: "Classic", ext: ARMY_EXT.slice(), pieces: {}, scripts: [], flipbooks: {} } };
var armyVersion = 0;                    // goes up whenever what would be drawn may have changed

function armyHas(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
// The pages say `true` for White. "w" and "b" are understood too, because a bare "b" would count as true.
function armyWhite(v) { return v === "b" || v === "black" ? false : !!v; }
function armyEsc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
function armyNum(n) { return String(Math.round(n * 100) / 100); }
// Is there a real page? The tests run this file with a stand-in document that answers everything with
// itself; nothing is loaded or drawn there.
function armyDom() {
  try { return typeof document === "object" && !!document && !!document.documentElement && document.documentElement.nodeType === 1; } catch (e) { return false; }
}
function armyRoot() { return window.SITE_ROOT || ""; }
function armyFolder(id) { return armyRoot() + "themes/" + id + "/"; }
function armyStamp() { return typeof SITE_VERSION === "string" && SITE_VERSION ? "?v=" + encodeURIComponent(SITE_VERSION) : ""; }

/* ---------- the choice ---------- */
// A saved id is kept as it is even when no such army is known yet: its folder may still be on the way.
// armyId() is what decides, each time it is asked, and it answers "classic" for anything unknown.
function armySaved(key) { var v = store.get(key, "classic"); return armyIdOk(v) ? v : "classic"; }
state.armyW = armySaved("armyw");
state.armyB = armySaved("armyb");
state.armyCall = store.get("armycall", true) !== false;      // name the technique in a banner when a piece is taken

function armyId(white) { var id = armyWhite(white) ? state.armyW : state.armyB; return armyHas(ARMIES, id) ? id : "classic"; }
function armyOf(white) { return ARMIES[armyId(white)]; }
function armyThemed() { return armyId(true) !== "classic" || armyId(false) !== "classic"; }
// Added to a board's signature, so a board that is on the screen is drawn again when the armies change.
// Empty for classic against classic: that signature has to stay exactly what it was.
function armySig() { return armyThemed() ? "|" + armyId(true) + "/" + armyId(false) + "/" + armyVersion : ""; }
function armyChanged() { armyVersion++; armyRefresh(); }
function setArmy(white, id) {
  white = armyWhite(white);
  id = armyHas(ARMIES, id) ? String(id) : "classic";
  if (white) state.armyW = id; else state.armyB = id;
  store.set(white ? "armyw" : "armyb", id);
  armyPreload(id);
  armyChanged();
  return id;
}

/* ---------- which entry of a manifest a piece uses ---------- */
// The piece's own slot first, then the role every piece of its kind shares, then the first of the pair:
// a promoted rook has the bare slot "r" and takes r1's portrait when the army has no "r".
function armyKey(army, t, slot) {
  var p = army && army.pieces;
  if (!p) return "";
  if (slot && String(slot).charAt(0) === t && armyHas(p, slot)) return String(slot);
  if (armyHas(p, t)) return t;
  if (armyHas(p, t + "1")) return t + "1";
  return "";
}
function armyPiece(white, t, slot) {
  var army = armyOf(white), key = armyKey(army, t, slot), p = key ? army.pieces[key] : null;
  return p ? { name: p.name, title: p.title, style: p.style } : null;
}
// The portrait to draw, but only once its file is known to be there. Until then, and for good if the
// file is missing, the answer is null and the classic glyph is drawn.
// armyHit() is the same question answered with the record kept of that picture (see below) instead of a
// new object: the effects ask it for every piece, many times a second.
function armyHit(white, t, slot) {
  var id = armyId(white), key, rec;
  if (id === "classic") return null;
  key = armyKey(ARMIES[id], t, slot);
  if (!key || ARMIES[id].pieces[key].glyph) return null;
  rec = armyHas(armyArt, id) && armyHas(armyArt[id], key) ? armyArt[id][key] : null;
  return rec && rec.ok ? rec : null;
}
function armySprite(white, t, slot) {
  var rec = armyHit(white, t, slot);
  return rec ? { url: rec.url, key: rec.key } : null;
}
// What is written on a piece as data-art: enough to tell whether the picture inside it is still right.
function armyArtKey(white, t, slot) {
  var rec = armyHit(white, t, slot);
  return rec ? armyId(white) + ":" + rec.key + ":" + rec.url : "";
}

/* ---------- the pictures ---------- */
// id -> key -> what is known about that picture:
//   ok: it can be drawn from `url`     sure: the manifest's own addresses were tried on this visit
//   miss: every address was tried      busy: being tried now      img: the loaded Image, for the canvas
//   run: which try that is (an answer that comes back for an earlier one is dropped)
var armyArt = {};
var armyBusy = {};                      // id -> how many pictures are being tried
var armyWaiters = {};                   // id -> the functions to call when none is
var armyRuns = 0;                       // every try gets a number of its own
function armyRec(id, key) {
  if (!armyHas(armyArt, id)) armyArt[id] = {};
  if (!armyHas(armyArt[id], key)) armyArt[id][key] = { key: key, ok: false, sure: false, miss: false, busy: false, run: 0, url: "", img: null, dw: null, db: null };
  return armyArt[id][key];
}
// The try with this number, if it is still the one going on for that picture. A try is overtaken when
// somebody marks the picture (armyMarkLoaded) or the whole army is forgotten: it must then neither report
// nor go on to the next address.
function armyRunning(id, key, run) {
  var rec = armyHas(armyArt, id) && armyHas(armyArt[id], key) ? armyArt[id][key] : null;
  return rec && rec.busy && rec.run === run ? rec : null;
}
function armyLoaded(id) {
  var out = {}, key;
  if (armyHas(armyArt, id)) for (key in armyArt[id]) if (armyArt[id][key].ok) out[key] = armyArt[id][key].url;
  return out;
}
// The addresses of the pictures that loaded are kept on the device, so the next visit can draw the
// portraits with the first board instead of flashing the classic set while the manifests arrive.
function armyRemember(id, key, url) {
  var all = store.get("armyart", null), mine;
  if (!all || typeof all !== "object") all = {};
  mine = armyHas(all, id) && all[id] && typeof all[id] === "object" && !Array.isArray(all[id]) ? all[id] : {};
  if ((armyHas(mine, key) ? mine[key] : "") === url) return;
  if (url) mine[key] = url; else delete mine[key];
  for (key in mine) if (!armyHas(ARMY_KEYS, key) || typeof mine[key] !== "string") delete mine[key];      // nothing but pictures of pieces
  if (Object.keys(mine).length) all[id] = mine; else delete all[id];
  store.set("armyart", all);
}
function armyForget(id) {
  var all = store.get("armyart", null);
  if (all && typeof all === "object" && armyHas(all, id)) { delete all[id]; store.set("armyart", all); }
  delete armyArt[id];
  armyBusy[id] = 0;                     // a load still on its way finds nothing to report to
  armySettled(id);
}
// For the tests, which cannot load a file, and for anything that already knows a picture is there.
function armyMarkLoaded(id, key, url) {
  if (!armyIdOk(id) || !armyHas(ARMY_KEYS, key)) return;
  var rec = armyRec(id, key);
  if (rec.busy) { rec.busy = false; armyBusy[id]--; }      // a load on its way no longer has a say
  rec.sure = true; rec.ok = !!url; rec.miss = !url; rec.url = url ? String(url) : ""; rec.img = null; rec.dw = rec.db = null;
  armyChanged();
  armySettled(id);
}
function armyFiles(army, key) {
  var p = army.pieces[key], folder = armyFolder(army.id);
  // a bare name is looked for among the portraits; a name with a folder in it starts from the army's own folder
  if (p.file) return [folder + encodeURI(p.file.indexOf("/") < 0 ? "assets/" + p.file : p.file)];
  return army.ext.map(function (ext) { return folder + "assets/" + key + "." + ext; });
}
function armySettled(id) {
  if (armyBusy[id] > 0) return;
  var list = armyHas(armyWaiters, id) ? armyWaiters[id] : [];
  armyWaiters[id] = [];
  list.forEach(function (fn) { try { fn(armyLoaded(id)); } catch (e) {} });
}
// Try the addresses one after another: the first that loads is the picture. `probe` is the check of an
// address remembered from an earlier visit. Whatever it finds, the picture still counts as not tried: the
// manifest's own list of addresses gets its turn as soon as the manifest is there, so a file added since
// (r1.png beside an older r1.webp) is found, and one that was taken away is replaced or dropped.
function armyTry(id, key, files, i, probe, run) {
  var rec, img;
  if (i === 0) {
    rec = armyRec(id, key);
    if (rec.busy) return;
    rec.busy = true; rec.run = run = ++armyRuns; armyBusy[id] = (armyBusy[id] || 0) + 1;
  } else if (!armyRunning(id, key, run)) return;
  if (i >= files.length) { armyTried(id, key, "", null, probe, run); return; }
  try {
    img = new Image();
    img.onload = function () { armyTried(id, key, files[i], img, probe, run); };
    img.onerror = function () { armyTry(id, key, files, i + 1, probe, run); };
    img.src = files[i];
  } catch (e) { armyTried(id, key, "", null, probe, run); }
}
function armyTried(id, key, url, img, probe, run) {
  var rec = armyRunning(id, key, run), was;
  if (!rec) return;
  was = rec.ok ? rec.url : "";
  rec.busy = false; armyBusy[id]--;
  rec.ok = !!url; rec.url = url; rec.img = img; rec.dw = rec.db = null;
  rec.sure = !probe; rec.miss = !url && !probe;
  armyRemember(id, key, url);
  if (was !== url) armyChanged();
  if (probe && armyHas(ARMIES, id) && !ARMIES[id].draft) armyPreload(id);
  armySettled(id);
}
// Load every portrait of an army. `done` gets { key: address } of those that are there; a key that is
// not in it is drawn as the classic glyph. Pictures already tried on this visit are not asked for again.
// A draft has no list of addresses of its own (its manifest is not here yet): its saved pictures are all
// there is to it, and guessing at file names could only lose them.
function armyPreload(id, done) {
  var army = armyHas(ARMIES, id) ? ARMIES[id] : null, key, rec;
  if (typeof done === "function") { if (!armyHas(armyWaiters, id)) armyWaiters[id] = []; armyWaiters[id].push(done); }
  if (army && !army.draft && armyDom()) for (key in army.pieces) {
    rec = armyRec(id, key);
    if (army.pieces[key].glyph || rec.busy || rec.miss || (rec.ok && rec.sure)) continue;
    armyTry(id, key, armyFiles(army, key), 0, false, 0);
  }
  armySettled(id);
}
// At the start of a visit: bring back the chosen armies' portraits from the saved list. An army known
// only from that list is a draft, with pictures and no names; its real manifest replaces it when it arrives.
function armyRestore() {
  var all = store.get("armyart", null);
  if (!all || typeof all !== "object") return;
  [state.armyW, state.armyB].forEach(function (id, n) {
    var mine = armyHas(all, id) ? all[id] : null, pieces = {}, any = false, key, rec;
    if (id === "classic" || (n && id === state.armyW) || !mine || typeof mine !== "object" || armyHas(ARMIES, id)) return;
    for (key in mine) {
      // only an address inside that army's folder on this very site: a copy of the site elsewhere starts afresh
      if (!armyHas(ARMY_KEYS, key) || typeof mine[key] !== "string" || mine[key].indexOf(armyFolder(id)) !== 0) continue;
      rec = armyRec(id, key); rec.ok = true; rec.url = mine[key];
      pieces[key] = {}; any = true;
    }
    if (!any) return;
    ARMIES[id] = armyNormal({ id: id, name: id, pieces: pieces });
    ARMIES[id].draft = true;
    // a file may have been taken away since: check each one, and fall back to the glyph if it is gone
    if (armyDom()) for (key in pieces) armyTry(id, key, [armyArt[id][key].url], 0, true, 0);
  });
}

/* ---------- manifests and the loader ---------- */
function armyText(v) { return v == null ? "" : String(v); }
// A manifest as the rest of the code may rely on it: every field present and of the right kind.
// Anything else a folder wrote in it is kept as it is, for whatever reads it later.
function armyNormal(def) {
  var out = {}, k, p, q, j;
  for (k in def) if (armyHas(def, k)) out[k] = def[k];
  out.id = String(def.id);
  out.name = armyText(def.name) || out.id;
  out.ext = (Array.isArray(def.ext) ? def.ext : []).map(function (e) { return String(e).toLowerCase(); }).filter(function (e) { return /^[a-z0-9]{1,5}$/.test(e); });
  if (!out.ext.length) out.ext = ARMY_EXT.slice();
  out.pieces = {};
  for (k in def.pieces || {}) {
    p = def.pieces[k];
    if (!armyHas(def.pieces, k) || !armyHas(ARMY_KEYS, k) || !p || typeof p !== "object") continue;
    q = {};
    for (j in p) if (armyHas(p, j)) q[j] = p[j];
    q.name = armyText(p.name); q.title = armyText(p.title); q.style = armyText(p.style);
    q.file = typeof p.file === "string" && ARMY_FILE.test(p.file) ? p.file : "";
    q.glyph = p.glyph === true;
    out.pieces[k] = q;
  }
  out.scripts = (Array.isArray(def.scripts) ? def.scripts : []).filter(function (s) { return typeof s === "string" && ARMY_FILE.test(s) && /\.js(\?|$)/.test(s); });
  out.flipbooks = def.flipbooks && typeof def.flipbooks === "object" ? def.flipbooks : {};
  delete out.draft;
  return out;
}
var armyAsked = {};                     // the manifests and scripts already asked for: each is added to the page once
var armyLoads = 0;                      // lists and manifests still on their way
var armyListed = false;                 // a list of armies has arrived
var armyHeld = [];                      // an army's own scripts, waiting for the effects engine
var armyPolls = 0, armyWaiting = false;
var armyRenamed = false;                // a manifest took the place of another: portraits on the page may carry old names
function armyScript(src, then) {
  var s, told = false, tell = function (ok) { if (!told) { told = true; then(ok); } };
  try {
    s = document.createElement("script");
    s.async = false;                    // files asked for together run in the order they were asked for
    s.onload = function () { tell(true); };
    s.onerror = function () { if (s.parentNode) s.parentNode.removeChild(s); tell(false); };
    s.src = src;
    document.head.appendChild(s);
  } catch (e) { tell(false); }
}
function armyLoad(file) {
  armyLoads++;
  armyScript(armyRoot() + file + armyStamp(), function () { armyLoads--; armySettle(); });
}
// Once every list and manifest has arrived (or failed): a draft that no list names any more is an army
// that was taken off the site. Forget it, pictures and all, and that side plays classic again.
function armySettle() {
  var id, gone = false;
  if (armyLoads > 0 || !armyListed) return;
  for (id in ARMIES) if (armyHas(ARMIES, id) && ARMIES[id].draft && !armyHas(armyAsked, "m:" + id)) { delete ARMIES[id]; armyForget(id); gone = true; }
  if (gone) armyChanged();
}
// An army's scripts describe its capture effects with vfxAbilities(), which a later file of the site
// defines. This file runs first and a small theme file can arrive before the rest of the site has, so
// they are held back until the engine is there.
function armyRelease() {
  if (typeof window.vfxAbilities !== "function") {
    armyPolls++;
    if (armyPolls > 700) { armyHeld = []; armyWaiting = false; return; }      // the engine never came: the board works without effects
    setTimeout(armyRelease, armyPolls < 100 ? 50 : 500);
    return;
  }
  var list = armyHeld;
  armyHeld = []; armyWaiting = false;
  list.forEach(function (src) { armyScript(src, function () {}); });
}
// themes/registry.js (and themes/local.js on the owner's computer) call this with the folders to load.
function armyList(ids) {
  var i, id;
  if (!Array.isArray(ids)) return;
  armyListed = true;
  for (i = 0; i < ids.length; i++) {
    id = String(ids[i]);
    if (!armyIdOk(id) || armyHas(armyAsked, "m:" + id)) continue;
    armyAsked["m:" + id] = true;
    if (armyDom()) armyLoad("themes/" + id + "/manifest.js");
  }
}
// themes/<id>/manifest.js calls this. Adding an army is one folder and one name in the list: nothing
// in the chess code knows any army by name.
function registerArmy(def) {
  var army, i, src;
  if (!def || typeof def !== "object" || !armyIdOk(def.id)) return null;
  army = armyNormal(def);
  // The picture of a piece can stay what it was while its name changes: a draft has pictures and no names.
  if (armyHas(ARMIES, army.id) && (army.id === state.armyW || army.id === state.armyB)) armyRenamed = true;
  ARMIES[army.id] = army;
  if (army.id === state.armyW || army.id === state.armyB) armyPreload(army.id);
  if (armyDom()) {
    for (i = 0; i < army.scripts.length; i++) {
      src = army.id + "/" + army.scripts[i];
      if (armyHas(armyAsked, "s:" + src)) continue;
      armyAsked["s:" + src] = true;
      armyHeld.push(armyRoot() + "themes/" + src + (src.indexOf("?") < 0 ? armyStamp() : ""));
    }
    if (armyHeld.length && !armyWaiting) { armyWaiting = true; armyRelease(); }
  }
  armyChanged();
  return army;
}

/* ---------- slots: which piece is which ---------- */
var SLOT_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
// From a position alone. For each colour the knights, bishops and rooks are numbered from the a-file
// to the h-file (and up the board on one file); a third one of a kind can only be a promoted pawn and
// gets the bare role. Queens share one slot, promoted or not.
function slotOfMap(map) {
  var out = {}, seen = {}, f, r, sq, p, k;
  for (f = 0; f < 8; f++) for (r = 1; r <= 8; r++) {
    sq = FILES[f] + r; p = map[sq];
    if (!p) continue;
    if (p.t === "n" || p.t === "b" || p.t === "r") { k = (p.w ? "w" : "b") + p.t; seen[k] = (seen[k] || 0) + 1; out[sq] = seen[k] < 3 ? p.t + seen[k] : p.t; }
    else out[sq] = p.t;
  }
  return out;
}
function slotStart(fen) {
  var map;
  try { map = gridOf(String(fen || SLOT_FEN)); } catch (e) { map = gridOf(SLOT_FEN); }
  return slotOfMap(map);
}
// One move, made on the map itself. The map holds no colours and needs none: only a king moves two
// files (castling), and only a pawn changes file onto an empty square (taking in passing) or arrives
// on the first or last rank (promotion).
function slotMove(s, mv) {
  var from = mv && mv.from, to = mv && mv.to, slot, rank, corner, pass, side, pro;
  if (!from || !to || from === to || !armyHas(s, from)) return s;
  slot = s[from];
  if (slot === "k" && from.charAt(1) === to.charAt(1) && Math.abs(to.charCodeAt(0) - from.charCodeAt(0)) === 2) {
    rank = from.charAt(1);
    corner = (to.charCodeAt(0) > from.charCodeAt(0) ? "h" : "a") + rank;
    pass = String.fromCharCode((from.charCodeAt(0) + to.charCodeAt(0)) / 2) + rank;      // the square the king crossed
    if (armyHas(s, corner) && s[corner].charAt(0) === "r" && !armyHas(s, pass)) { s[pass] = s[corner]; delete s[corner]; }
  } else if (slot === "p") {
    side = to.charAt(0) + from.charAt(1);
    if (from.charAt(0) !== to.charAt(0) && !armyHas(s, to) && s[side] === "p") delete s[side];
    if (to.charAt(1) === "8" || to.charAt(1) === "1") {
      pro = mv.promotion ? String(mv.promotion).toLowerCase() : "q";
      slot = pro === "n" || pro === "b" || pro === "r" ? pro : "q";
    }
  }
  delete s[from];
  s[to] = slot;                         // whatever stood there is taken
  return s;
}
function slotStep(slots, mv) {
  var out = {}, sq;
  for (sq in slots) if (armyHas(slots, sq)) out[sq] = slots[sq];
  return slotMove(out, mv);
}
// The slots after `ply` moves of a game. Nothing at all for classic against classic, so that a board's
// options, and with them its signature, stay what they were.
function slotsOfGame(startFen, moves, ply) {
  if (!armyThemed()) return undefined;
  var s = slotStart(startFen), n = moves ? moves.length : 0, i;
  if (typeof ply === "number" && ply < n) n = Math.max(0, ply);
  for (i = 0; i < n; i++) slotMove(s, moves[i]);
  return s;
}
function slotsOfChess(chess) {
  if (!armyThemed() || !chess) return undefined;
  var head = chess.header ? chess.header() : null, moves = chess.history({ verbose: true });
  return slotsOfGame(head && head.FEN ? head.FEN : "", moves, moves.length);
}
// What a page hands to the board. Pawns, kings and queens are told by their kind alone, so only the
// knights, bishops and rooks are listed; the squares are in order, so the same position always gives
// the same text in the board's signature. `map` (the position) drops anything that does not agree with it.
function slotsBrief(slots, map) {
  if (!slots) return undefined;
  var out = {}, keys = Object.keys(slots).sort(), i, sq, t;
  for (i = 0; i < keys.length; i++) {
    sq = keys[i]; t = String(slots[sq]).charAt(0);
    if ((t === "n" || t === "b" || t === "r") && (!map || (map[sq] && map[sq].t === t))) out[sq] = slots[sq];
  }
  return out;
}

/* The continuity guess, for boards that know only a position (the trainers, a pasted position).
   The last few positions resolved here are remembered with their slots. A new position that is one move
   away from one of them keeps that one's slots, moved along; anything else starts again from the
   position alone. More than the very last one is kept because the board also asks about the position
   before the current one (for the piece that was just taken), and that question must not make it lose
   its place. */
var slotSeen = [];                      // newest first: { place, map, slots }
function slotPlace(map) {
  var s = "", r, f, p, gap;
  for (r = 8; r >= 1; r--) {
    gap = 0;
    for (f = 0; f < 8; f++) {
      p = map[FILES[f] + r];
      if (!p) { gap++; continue; }
      s += (gap || "") + (p.w ? p.t.toUpperCase() : p.t); gap = 0;
    }
    s += (gap || "") + (r > 1 ? "/" : "");
  }
  return s;
}
// One piece left `from` and the same piece stands on `to`, which was empty or held an enemy piece.
// A pawn that left the seventh rank and is another piece on the eighth has promoted.
function slotDiffTwo(a, b, from, to) {
  var x = a[from], y = b[to], was = a[to], df, last;
  if (!x || b[from] || !y || y.w !== x.w || (was && was.w === x.w)) return null;
  if (y.t === x.t) return { from: from, to: to };
  df = Math.abs(to.charCodeAt(0) - from.charCodeAt(0)); last = x.w ? "8" : "1";
  if (x.t === "p" && y.t !== "k" && to.charAt(1) === last && from.charAt(1) === (x.w ? "7" : "2") && df <= 1 && (df === 1) === !!was) return { from: from, to: to, promotion: y.t };
  return null;
}
// Taking in passing: a pawn stepped diagonally onto an empty square and the enemy pawn beside its old
// square is gone.
function slotDiffPassing(a, b, ch) {
  var to = "", from = "", cap = "", i, sq;
  for (i = 0; i < 3; i++) if (!a[ch[i]] && b[ch[i]]) to = ch[i];
  if (!to || b[to].t !== "p") return null;
  for (i = 0; i < 3; i++) {
    sq = ch[i];
    if (sq === to || !a[sq] || b[sq] || a[sq].t !== "p") continue;
    if (a[sq].w === b[to].w) from = sq; else cap = sq;
  }
  if (!from || !cap) return null;
  if (cap.charAt(0) !== to.charAt(0) || cap.charAt(1) !== from.charAt(1)) return null;
  if (Math.abs(to.charCodeAt(0) - from.charCodeAt(0)) !== 1 || +to.charAt(1) - +from.charAt(1) !== (b[to].w ? 1 : -1)) return null;
  return { from: from, to: to };
}
// Castling: the king went two files along its rank and the rook from that corner now stands on the
// square the king crossed.
function slotDiffCastle(a, b, ch) {
  var kf = "", kt = "", rf = "", rt = "", i, sq, w, mid;
  for (i = 0; i < 4; i++) {
    sq = ch[i];
    if (a[sq] && !b[sq]) { if (a[sq].t === "k") kf = sq; else if (a[sq].t === "r") rf = sq; }
    else if (!a[sq] && b[sq]) { if (b[sq].t === "k") kt = sq; else if (b[sq].t === "r") rt = sq; }
  }
  if (!kf || !kt || !rf || !rt) return null;
  w = a[kf].w;
  if (b[kt].w !== w || a[rf].w !== w || b[rt].w !== w) return null;
  if (kf.charAt(1) !== kt.charAt(1) || rf.charAt(1) !== kf.charAt(1) || rt.charAt(1) !== kf.charAt(1)) return null;
  if (Math.abs(kt.charCodeAt(0) - kf.charCodeAt(0)) !== 2) return null;
  mid = String.fromCharCode((kf.charCodeAt(0) + kt.charCodeAt(0)) / 2);
  if (rt.charAt(0) !== mid || rf.charAt(0) !== (kt.charCodeAt(0) > kf.charCodeAt(0) ? "h" : "a")) return null;
  return { from: kf, to: kt };
}
// The one move that turns position a into position b, or null when it takes more than one.
function slotDiff(a, b) {
  var ch = [], f, r, sq, x, y;
  for (f = 0; f < 8; f++) for (r = 1; r <= 8; r++) {
    sq = FILES[f] + r; x = a[sq]; y = b[sq];
    if (x ? !y || x.t !== y.t || x.w !== y.w : !!y) { ch.push(sq); if (ch.length > 4) return null; }
  }
  if (ch.length === 2) return slotDiffTwo(a, b, ch[0], ch[1]) || slotDiffTwo(a, b, ch[1], ch[0]);
  if (ch.length === 3) return slotDiffPassing(a, b, ch);
  if (ch.length === 4) return slotDiffCastle(a, b, ch);
  return null;
}
function slotGuess(info) {
  var map = info.map, place = info.place || slotPlace(map), i, e, mv, slots = null;
  for (i = 0; i < slotSeen.length; i++) if (slotSeen[i].place === place) {
    e = slotSeen[i];
    e.map = map;                        // the same position: slotAt() tells by this that it has been seen
    if (i) { slotSeen.splice(i, 1); slotSeen.unshift(e); }
    return e.slots;
  }
  for (i = 0; i < slotSeen.length && !slots; i++) {
    mv = slotDiff(slotSeen[i].map, map);
    if (mv) slots = slotStep(slotSeen[i].slots, mv);
  }
  if (!slots) slots = slotOfMap(map);
  slotSeen.unshift({ place: place, map: map, slots: slots });
  if (slotSeen.length > 4) slotSeen.length = 4;
  return slots;
}
// The slot of the piece on a square of a board. info is what the board drew from: { place, map } and,
// when the page knows the game, slots (see slotsBrief).
function slotAt(info, sq) {
  var p = info && info.map ? info.map[sq] : null, s;
  if (!p) return "";
  s = info.slots ? info.slots[sq] : "";
  if (typeof s === "string" && s && s.charAt(0) === p.t) return s;
  if (p.t === "p" || p.t === "k" || p.t === "q") {
    // the guess still has to see this position, or a pawn promoting out of a bare ending would break its chain
    if (!info.slots && (!slotSeen.length || slotSeen[0].map !== info.map)) slotGuess(info);
    return p.t;
  }
  s = slotGuess(info)[sq];
  return typeof s === "string" && s.charAt(0) === p.t ? s : p.t;
}

/* ---------- a portrait on the board ---------- */
// Where the artwork sits in its square (one square is 100 wide). The picture is drawn in a 100-unit box
// inside a wider frame (viewBox -14 -14 128 128), which leaves room for the outline around it. That box
// shows at 92% of the square, 75% for a pawn, centred, with its lower edge just above the square's own.
function armyBox(t) {
  var pct = t === "p" ? 75 : 92, s = 1.28 * pct;
  return { s: s, x: 50 - s / 2, y: 98 - s * 114 / 128, ax: 50 - pct / 2, ay: 98 - pct, a: pct };
}
// The role tag: which chess piece this portrait is, as a small plate in the square's top right corner.
// The top left and bottom right corners are where the board writes its ranks and files.
var ARMY_INK = { w: ["#FFFFFF", "#1A1A1D"], b: ["#16161A", "#C8CCD4"] };      // plate, then its edge and the glyph
function armyTag(t, white) {
  var c = ARMY_INK[white ? "w" : "b"];
  return '<g class="rt rt-' + (white ? "w" : "b") + '"><rect x="70" y="2" width="28" height="28" rx="7" fill="' + c[0] + '" stroke="' + c[1] + '" stroke-width="1.6"/>' +
    '<use href="#pc-' + t + '" x="71.5" y="4.4" width="25" height="25"/></g>';
}
// The classic glyph is drawn from several colours it takes from its surroundings. Inside a role tag
// they are all the same one, which leaves a flat silhouette. The tag's glyph must not tip over with
// the king at checkmate either: that rule of the board is written for every <use> inside a piece.
var ARMY_CSS = ".rt-w{--pf:#1A1A1D;--ps:#1A1A1D;--pd:#1A1A1D;--ph:#1A1A1D;--pl:#1A1A1D;--pw:3}" +
  ".rt-b{--pf:#C8CCD4;--ps:#C8CCD4;--pd:#C8CCD4;--ph:#C8CCD4;--pl:#C8CCD4;--pw:3}" +
  "svg.board .pc.mated .rt use{transform:none;animation:none}";
/* The die-cut outline. A portrait is any picture at all, on any square colour, so each one is given a
   sticker's edge: the picture's own shape grown by a few units and filled with one colour (white for
   White, charcoal for Black), and behind that the shape grown a little more as a hairline in the
   opposite tone. Growing a shape (dilate) keeps the edge crisp where a shadow would blur it.
   The sizes are in the units of the square the piece stands on. */
function armyCut(side, edge, rim) {
  return '<filter id="army-cut-' + side + '" filterUnits="userSpaceOnUse" x="-20" y="-20" width="140" height="140" color-interpolation-filters="sRGB">' +
    '<feMorphology in="SourceAlpha" operator="dilate" radius="4.6" result="rimShape"/><feFlood flood-color="' + rim + '" result="rimInk"/>' +
    '<feComposite in="rimInk" in2="rimShape" operator="in" result="rim"/>' +
    '<feMorphology in="SourceAlpha" operator="dilate" radius="3.8" result="edgeShape"/><feFlood flood-color="' + edge + '" result="edgeInk"/>' +
    '<feComposite in="edgeInk" in2="edgeShape" operator="in" result="edge"/>' +
    '<feComposite in="edge" in2="rim" operator="over" result="cut"/><feComposite in="SourceGraphic" in2="cut" operator="over"/></filter>';
}
function armyDefs() { return armyCut("w", "#FFFFFF", "#1A1A1D") + armyCut("b", "#16161A", "#C8CCD4"); }
// Put the style and the two filters on the page, once. If the page has no place for them yet, the next
// portrait asks again: a portrait whose filter is missing would be drawn without its outline.
var armyInked = false;
function armyInk() {
  var defs, style;
  if (armyInked || !armyDom()) return;
  try {
    defs = document.getElementById("pdefs");
    if (!defs) return;
    if (!document.getElementById("army-cut-w")) {
      style = document.createElement("style"); style.textContent = ARMY_CSS; document.head.appendChild(style);
      defs.insertAdjacentHTML("beforeend", armyDefs());
    }
    armyInked = true;
  } catch (e) {}
}
// What goes inside a piece's group. The classic <use>, unchanged, unless this piece has a portrait.
// Only the artwork is mirrored for Black, so the two armies face each other; the role tag stays put.
// Nothing here is put on the piece's own group: its transform and its filter are used by the board.
var armyMemo = {}, armyMemoAt = -1;
function pieceArt(t, white, slot) {
  white = armyWhite(white);
  var sp = armyHit(white, t, slot);
  if (!sp) return pieceUse(t, white);
  if (!armyInked) armyInk();
  var memo = (white ? "w" : "b") + t + ":" + armyId(white) + ":" + sp.key + ":" + sp.url, who, tip, box, s;
  if (armyMemoAt !== armyVersion) { armyMemo = {}; armyMemoAt = armyVersion; }
  if (armyHas(armyMemo, memo)) return armyMemo[memo];
  who = armyOf(white).pieces[sp.key]; tip = who.name + (who.name && who.title ? " \u00b7 " : "") + who.title; box = armyBox(t);
  s = '<g class="pa pa-' + t + '">' + (tip ? '<title>' + armyEsc(tip) + '</title>' : '') +
    '<g filter="url(#army-cut-' + (white ? "w" : "b") + ')"' + (white ? '' : ' transform="translate(100 0) scale(-1 1)"') + '>' +
    '<svg x="' + armyNum(box.x) + '" y="' + armyNum(box.y) + '" width="' + armyNum(box.s) + '" height="' + armyNum(box.s) + '" viewBox="-14 -14 128 128" overflow="visible">' +
    '<image href="' + armyEsc(sp.url) + '" x="0" y="0" width="100" height="100" preserveAspectRatio="xMidYMax meet"/></svg></g>' +
    (t === "p" ? '' : armyTag(t, white)) + '</g>';
  armyMemo[memo] = s;
  return s;
}

/* ---------- boards that are on the screen ---------- */
// The position a board shows, read back from its pieces, for a board whose pieces carry no slots yet.
function armyInfoOf(svg) {
  var map = {};
  Array.prototype.forEach.call(svg.querySelectorAll(".l-pc .pc[data-at]"), function (el) {
    var code = el.getAttribute("data-p") || "", sq = el.getAttribute("data-at");
    if (code && sq) map[sq] = { t: code.toLowerCase(), w: code !== code.toLowerCase() };
  });
  return { place: slotPlace(map), map: map };
}
/* A portrait arrives a moment after the board it belongs on, and the choice of army can change while a
   board is shown. This goes over every piece of every live board and draws again those whose picture is
   no longer the right one; each piece says what it shows in data-art. Thumbnails (boards without the
   layer for your own marks) and the share card are classic by design and are left alone, and so is a
   taken piece that is fading out. */
function armyRefresh() {
  if (!armyDom()) return;
  try {
    var themed = armyThemed(), renamed = armyRenamed;
    armyRenamed = false;
    if (themed) armyInk();
    Array.prototype.forEach.call(document.querySelectorAll("svg.board"), function (svg) {
      var info = null;
      if (!svg.querySelector(".l-mark")) return;
      Array.prototype.forEach.call(svg.querySelectorAll(".l-pc .pc"), function (el) {
        var code = el.getAttribute("data-p") || "", at = el.getAttribute("data-at"), had = el.getAttribute("data-art") || "";
        var t = code.toLowerCase(), white = code !== t, slot = el.getAttribute("data-slot") || "", want;
        if (!at || !armyHas(PIECE_ART, t)) return;
        if (!themed) {                  // back to classic against classic: exactly the markup of before
          if (had) el.innerHTML = pieceUse(t, white);
          el.removeAttribute("data-art"); el.removeAttribute("data-slot");
          return;
        }
        if (slot.charAt(0) !== t) {     // none yet, or a pawn's that has since promoted
          if (!info) info = armyInfoOf(svg);
          slot = slotAt(info, at);
        }
        want = armyArtKey(white, t, slot);
        if (want !== had || (renamed && want)) el.innerHTML = pieceArt(t, white, slot);
        if (el.getAttribute("data-slot") !== slot) el.setAttribute("data-slot", slot);
        if (el.getAttribute("data-art") !== want) el.setAttribute("data-art", want);
      });
    });
  } catch (e) {}
}

/* ---------- a piece for the effects canvas ---------- */
// The canvas cannot draw an SVG symbol, so each classic glyph is made into a picture of its own, once,
// the way the share card is: the piece styles and drawings inside a stand-alone SVG, loaded as an image.
var armyGlyphs = {};
function armyGlyph(t, white) {
  var k = (white ? "w" : "b") + t, g;
  if (!armyHas(PIECE_ART, t)) return null;
  if (!armyHas(armyGlyphs, k)) {
    g = armyGlyphs[k] = { img: null, d: null };
    try {
      g.img = new Image();
      g.img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 100 100">' +
        '<style>' + PIECE_CSS + '</style><defs>' + pieceDefs() + '</defs><use href="#pc-' + t + '" class="' + (white ? "pw" : "pb") + '" x="0" y="0" width="100" height="100"/></svg>');
    } catch (e) { g.img = null; }
  }
  g = armyGlyphs[k];
  if (!g.img || !g.img.complete || !(g.img.naturalWidth > 0)) return null;
  if (!g.d) g.d = { img: g.img, x: 6, y: 5, w: 88, h: 88, mirror: false };      // where pieceUse() puts the glyph
  return g.d;
}
/* What the effects draw a piece with: { img, x, y, w, h, mirror }, or null while the picture is not ready.
   x, y, w, h are in the units of the piece's square and cover exactly what the board shows there. For a
   portrait that is not square this is the fitted picture (centred, standing on the lower edge), as the
   board fits it. mirror: draw it flipped left to right about the middle of the square (x = 50).
   The same object is handed out every time, so asking each frame makes no garbage: do not change it. */
function armyDrawable(white, t, slot) {
  var rec, img, box, nw, nh, k, d;
  if (!armyDom()) return null;
  white = armyWhite(white);
  rec = armyHit(white, t, slot);
  if (!rec) return armyGlyph(t, white);
  if (!rec.img) {                       // known to be there, but not loaded by this page yet
    try { rec.img = new Image(); rec.img.src = rec.url; } catch (e) { rec.img = null; }
  }
  img = rec.img;
  if (!img || !img.complete || !(img.naturalWidth > 0) || !(img.naturalHeight > 0)) return null;
  d = white ? rec.dw : rec.db;
  if (!d || d.img !== img) {
    box = armyBox(t); nw = img.naturalWidth; nh = img.naturalHeight; k = Math.min(box.a / nw, box.a / nh);
    d = { img: img, x: box.ax + (box.a - nw * k) / 2, y: box.ay + box.a - nh * k, w: nw * k, h: nh * k, mirror: !white };
    if (white) rec.dw = d; else rec.db = d;
  }
  return d;
}

/* ---------- at load ---------- */
try { armyRestore(); } catch (e) {}
armyInk();
// The list of armies lives outside js/, in themes/: a folder there is all a new army needs. On the
// owner's own computer a second list (themes/local.js, kept out of the published site) may add more;
// it is normal for that file not to exist.
try {
  if (armyDom()) {
    armyLoad("themes/registry.js");
    if (window.location.protocol === "file:" || window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") armyLoad("themes/local.js");
  }
} catch (e) {}

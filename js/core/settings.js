"use strict";
/* ---------- settings ---------- */
// The engine: these two files must sit in the site's top folder:
//   stockfish-19-lite-single.js  and  stockfish-19-lite-single.wasm
var ENGINE_FILE = window.ENGINE_FILE || (window.SITE_ROOT || "") + "stockfish-19-lite-single.js";
// Backup if those files are missing: an older, weaker Stockfish loaded from a public CDN.
var BACKUP_ENGINE_URLS = window.BACKUP_ENGINE_URLS || [
  "https://cdn.jsdelivr.net/npm/stockfish.js@10.0.2/stockfish.js",
  "https://cdnjs.cloudflare.com/ajax/libs/stockfish.js/10.0.2/stockfish.js"
];
var API = "https://api.chess.com/pub";
var SPEEDS = { fast: 150, normal: 300, deep: 800 };      // the three analysis speeds (the numbers were engine milliseconds per position; kept for saved settings)
// How much the engine looks at per position when a game is analysed, in positions searched ("nodes"), so the
// result is the same on a fast computer and a slow one: [the first look at every position, the closer look at the moves that matter]
var SEARCH_NODES = { fast: [25000, 150000], normal: [35000, 200000], deep: [100000, 600000] };
// Positions from the first moves of a game are looked up in Lichess's store of engine analysis before the
// engine here is asked: only the position is sent, never a name or a game.
var CLOUD_EVAL = window.CLOUD_EVAL === undefined ? "https://lichess.org/api/cloud-eval" : window.CLOUD_EVAL;
var CLOUD_PLIES = 14;                                      // how far into the game positions are looked up
// A move is classed by the winning chances it loses, in percentage points: under 2 excellent, under 7 good,
// then inaccuracy, mistake and blunder. Mistake and blunder start where Chess.com says its game review puts
// them. An inaccuracy starts at 7, not at Chess.com's 5: measured on real games against another review
// (tests/test_reference_labels.py), moves that lose 5 or 6 are ordinary moves far more often than not.
var BLUNDER = 20, MISTAKE = 10, INACCURACY = 7, EXCELLENT = 2;
var WINNING = 65;                                          // chances from which a position counts as winning (see classifyMove)
var MISS_MOST = 25;                                        // a slip straight after the opponent's that loses no more than this is a miss
var RULES = 3;                                             // goes up when the rules for classing moves change; an analysis remembers its number
var MONTHS_PER_LOAD = 3;
var TRAIN_DAYS = [1, 3, 7, 16, 35];                        // a solved position comes back after this many days
var PUZZLES_PER_SESSION = 12;
var DRILL_MOVES = 12;                                      // the opening trainer stops after this many moves
var DATA_VERSION = 2;
var DRAW_CODES = ["agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"];
var VOID_CODES = ["aborted"];                               // games that never counted: neither won, drawn nor lost, so they are left out
// Chess.com's opening URLs lose apostrophes and hyphens ("Queens Gambit", "Caro Kann"): put them back.
// The bot has the same lists (OPENING_WORDS, OPENING_PAIRS in bot.py); a test checks the two agree.
var OPENING_WORDS = { Queens: "Queen’s", Kings: "King’s", Bishops: "Bishop’s", Alekhines: "Alekhine’s", Petrovs: "Petrov’s", Petroffs: "Petroff’s",
  Owens: "Owen’s", Birds: "Bird’s", Anderssens: "Anderssen’s", Vant: "Van’t", St: "St." };
var OPENING_PAIRS = ["Caro Kann", "Nimzo Indian", "Bogo Indian", "Nimzo Larsen", "Nimzowitsch Larsen", "Smith Morra", "Blackmar Diemer",
  "Richter Rauzer", "Panov Botvinnik", "Schliemann Jaenisch", "Colle Zukertort", "Bronstein Larsen", "Hennig Schara", "Wilkes Barre",
  "Mieses Kotroc", "Rapport Jobava", "Sozin Velimirovic", "Lasker Simul"];
function tidyOpening(name) {
  if (!name) return name;
  name = name.split(" ").map(function (w) { return Object.prototype.hasOwnProperty.call(OPENING_WORDS, w) ? OPENING_WORDS[w] : w; }).join(" ");
  OPENING_PAIRS.forEach(function (p) { name = name.split(p).join(p.replace(" ", "-")); });
  return name.replace(/\b(Semi|Anti|Neo|Hyper|Pseudo) (?=[A-Z])/g, "$1-");
}
var PHASE_NAMES = { o: "Opening", m: "Middlegame", e: "Endgame" };
var KIND_WORD = { blunder: "Blunder", mistake: "Mistake", inaccuracy: "Inaccuracy", miss: "Miss" };
var KIND_SIGN = { blunder: "??", mistake: "?", inaccuracy: "?!", miss: "?" };
// Every move gets a class. `c` is the emblem colour, `tint` the square highlight, `t` the emblem text.
var MOVE_CLASS = {
  brilliant:  { word: "Brilliant",  c: "#17A398", tint: "rgba(23,163,152,.55)", t: "!!" },
  great:      { word: "Great move", c: "#3F7CB8", tint: "rgba(63,124,184,.55)", t: "!" },
  best:       { word: "Best move",  c: "#2E9E5B", tint: "rgba(46,158,91,.55)",  t: "★" },
  excellent:  { word: "Excellent",  c: "#4FA46A", tint: "rgba(79,164,106,.5)",  t: "thumb" },      // nearly as good as the best move
  good:       { word: "Good move",  c: "#7FA650", tint: "rgba(127,166,80,.5)",  t: "✓" },
  book:       { word: "Book move",  c: "#9A7B4F", tint: "rgba(154,123,79,.5)",  t: "book" },
  inaccuracy: { word: "Inaccuracy", c: "#D6B02A", tint: "rgba(214,176,42,.55)", t: "?!" },
  mistake:    { word: "Mistake",    c: "#E08A2B", tint: "rgba(224,138,43,.55)", t: "?" },
  blunder:    { word: "Blunder",    c: "#D2452F", tint: "rgba(210,69,47,.58)",  t: "??" },
  miss:       { word: "Miss",       c: "#E0603F", tint: "rgba(224,96,63,.55)",  t: "✕" },      // a chance the opponent gave that went unused
  forced:     { word: "Forced",     c: "#7C8A86", tint: "rgba(124,138,134,.5)", t: "→" },      // the only legal move
  mate:       { word: "Checkmate",  c: "#22312D", tint: "rgba(34,49,45,.45)",   t: "#" }
};
var KIND_CODE = { blunder: "b", mistake: "m", inaccuracy: "i", miss: "x", forced: "f", best: "s", excellent: "e", great: "g", brilliant: "r" };      // how a class is stored in a saved analysis
var COACH_IMG = window.COACH_IMG || (window.SITE_ROOT || "") + "chess-bot-pfp.png";      // the coach's picture, next to this page
var ARROW = { good: "#1F9D5C", bad: "#C8402C", other: "#3F7CB8", mine: "#F0A020" };      // mine: the arrows you draw yourself (core/board-arrows.js)
var PIECE_NAME = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };
var PIECE_VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };


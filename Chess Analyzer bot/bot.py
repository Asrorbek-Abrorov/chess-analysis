"""
Chess Analysis Telegram Bot  (Chess.com games + Stockfish)
==========================================================
Imports your games from Chess.com, analyses them with the Stockfish engine running on
your own PC, and tells you where you blundered, what was better, how you played in the
opening / middlegame / endgame, and your win rate by opening.

SETUP (once)
  1. Put this file in its OWN folder.
  2. Install the libraries:
         python -m pip install -r requirements.txt
     (pillow is only for the board pictures; if it fails to install, the bot still
      works and sends links to the positions instead.)
  3. Download Stockfish (free) from https://stockfishchess.org/download/ : choose
     Windows, the AVX2 version. Unzip it and put the stockfish .exe file (or the whole
     unzipped folder) inside this bot's folder. If analysis fails to start on your PC,
     download the plain "x86-64" version instead.
  4. In Telegram, open @BotFather, send /newbot, create a NEW bot, and give its token
     to the bot as BOT_TOKEN (see .env.example; start3.bat reads the settings file).
     A file called token.txt next to this file also works.
  5. Start the bot:   start3.bat   (or: python bot.py)
  6. Open the bot in Telegram, press Start, and send your Chess.com username.

USE
  /games      your latest games, tap one to analyse it
  /last       analyse your most recent game
  /batch 10   analyse your last 10 not-yet-analysed games in the background (/stop cancels)
  /openings   win rate by opening, as White and as Black
  /stats      results, accuracy by phase, where your blunders happen
  /user name  change the Chess.com username
  You can also paste a PGN or send a .pgn file to analyse any game.

The bot only works while this program is running on your computer.
Everything is stored in chess.db (in this folder, or wherever CHESS_DB points).
"""

import asyncio
import html
import io
import json
import logging
import math
import os
import re
import shutil
import sqlite3
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlencode

import chess
import chess.engine
import chess.pgn
import httpx
from telegram import BotCommand, InlineKeyboardButton, InlineKeyboardMarkup, Update, WebAppInfo
from telegram.constants import ChatAction, ParseMode
from telegram.error import Forbidden, NetworkError
from telegram.ext import (
    Application,
    CallbackQueryHandler,
    CommandHandler,
    ContextTypes,
    MessageHandler,
    filters,
)

try:
    from PIL import Image, ImageDraw, ImageFont
except ImportError:      # board pictures are optional
    Image = None

# ----------------------------------------------------------------------------
# Settings you can change
# ----------------------------------------------------------------------------

STOCKFISH_PATH = ""        # leave empty to find stockfish*.exe in this folder automatically
SECONDS_PER_MOVE = 0.2     # engine thinking time per position. Higher = stronger but slower analysis
ENGINE_THREADS = 2         # CPU threads Stockfish may use
ENGINE_HASH_MB = 128       # memory for Stockfish
MONTHS_TO_IMPORT = 6       # how many months of Chess.com games to load for the statistics
MAX_KEY_MOMENTS = 6        # most mistakes listed per game
MAX_IMAGES = 4             # most board pictures sent per game
ALLOWED_IDS = []           # Telegram IDs allowed to use the bot, e.g. [123456789]. Empty = anyone.
                           # IDs in the ALLOWED_IDS setting (numbers separated by commas) are added to this list.
MAX_PLIES = 600            # longest game the bot will analyse: 300 moves by each side
ENGINE_TIMEOUT = 15        # seconds to wait for Stockfish on one position before restarting it
MAX_JOBS_PER_USER = 3      # analyses one person can have running or waiting at the same time
MAX_PGN_BYTES = 2_000_000  # largest .pgn file accepted
ALERTS_EVERY_MIN = 20      # how often to look for finished games of people who turned /alerts on.
                           # Kept between 15 and 30 minutes so Chess.com is never asked too often.
                           # The ALERTS_EVERY_MIN setting replaces it.
# Shown to Chess.com with every request, so they can reach you instead of blocking the bot.
# The BOT_CONTACT setting replaces it (an e-mail address or a web page).
CONTACT = "https://github.com/Asrorbek-Abrorov/chess-analysis"
# The web app that shows a game move by move. Buttons under the reports open it. The WEBAPP_URL setting replaces it.
WEBAPP_URL = "https://asrorbek-abrorov.github.io/chess-analysis/"
# The app's direct link from @BotFather (/newapp): https://t.me/<bot>/<app>. Set it with the BOT_APP_LINK
# setting. With it, reports also carry a link that works when forwarded; without it only the buttons are used.
BOT_APP_LINK = ""

# A move is judged by how much it lowers your winning chances (in percentage points).
# A move is classed by the winning chances it loses, in percentage points: under 2 excellent, under 7 good,
# then inaccuracy, mistake and blunder. Mistake and blunder start where Chess.com says its game review puts
# them. An inaccuracy starts at 7, not at Chess.com's 5: measured on real games against another review
# (tests/test_reference_labels.py), moves that lose 5 or 6 are ordinary moves far more often than not.
BLUNDER, MISTAKE, INACCURACY, EXCELLENT = 20, 10, 7, 2
WINNING = 65        # chances from which a position counts as winning (see classify_move)
MISS_MOST = 25      # a slip straight after the opponent's that loses no more than this is a miss
RULES = 3           # goes up when the rules for classing moves change; the web app has the same number

# ----------------------------------------------------------------------------
# Internals
# ----------------------------------------------------------------------------

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = Path(os.environ.get("CHESS_DB", BASE_DIR / "chess.db"))
API = "https://api.chess.com/pub"
CONTACT = os.environ.get("BOT_CONTACT", "").strip() or CONTACT
HEADERS = {"User-Agent": f"chess-analysis-telegram-bot/1.1 (+{CONTACT})"}
WEBAPP_URL = os.environ.get("WEBAPP_URL", "").strip() or WEBAPP_URL
BOT_APP_LINK = os.environ.get("BOT_APP_LINK", "").strip() or BOT_APP_LINK
try:
    ALERTS_EVERY_MIN = int(os.environ.get("ALERTS_EVERY_MIN", "").strip() or ALERTS_EVERY_MIN)
except ValueError:
    raise SystemExit("The ALERTS_EVERY_MIN setting must be a number of minutes.")
RETRY_WAITS = (2, 5, 10)   # seconds to wait before the 2nd, 3rd and 4th try of a Chess.com request
PHASES = (("open", "Opening"), ("mid", "Middlegame"), ("end", "Endgame"))
DRAW_CODES = {"agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"}
VOID_CODES = {"aborted"}        # games that never counted: not stored, so they are neither won, drawn nor lost

logging.basicConfig(format="%(asctime)s %(levelname)s %(message)s", level=logging.INFO)
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("chess.engine").setLevel(logging.ERROR)
log = logging.getLogger("chess-bot")

def parse_allowed(text):
    """[123, 456] from '123, 456'. Raises ValueError on anything that is not a number."""
    return [int(part) for part in re.split(r"[,\s]+", text.strip()) if part]


try:
    ALLOWED_IDS = list(ALLOWED_IDS) + parse_allowed(os.environ.get("ALLOWED_IDS", ""))
except ValueError:      # a typo here must not silently open the bot to everyone
    raise SystemExit("The ALLOWED_IDS setting must be Telegram IDs (numbers) separated by commas.")


# Chess.com's opening URLs lose apostrophes and hyphens ("Queens Gambit", "Caro Kann"): put them back.
# The page has the same lists (js/core/settings.js); a test checks the two agree.
OPENING_WORDS = {"Queens": "Queen’s", "Kings": "King’s", "Bishops": "Bishop’s", "Alekhines": "Alekhine’s", "Petrovs": "Petrov’s",
                 "Petroffs": "Petroff’s", "Owens": "Owen’s", "Birds": "Bird’s", "Anderssens": "Anderssen’s", "Vant": "Van’t", "St": "St."}
OPENING_PAIRS = ["Caro Kann", "Nimzo Indian", "Bogo Indian", "Nimzo Larsen", "Nimzowitsch Larsen", "Smith Morra", "Blackmar Diemer",
                 "Richter Rauzer", "Panov Botvinnik", "Schliemann Jaenisch", "Colle Zukertort", "Bronstein Larsen", "Hennig Schara",
                 "Wilkes Barre", "Mieses Kotroc", "Rapport Jobava", "Sozin Velimirovic", "Lasker Simul"]


def tidy_opening(name):
    """'Queens Gambit Declined' -> 'Queen’s Gambit Declined', 'Caro Kann Defense' -> 'Caro-Kann Defense'."""
    if not name:
        return name
    name = " ".join(OPENING_WORDS.get(w, w) for w in name.split(" "))
    for pair in OPENING_PAIRS:
        name = name.replace(pair, pair.replace(" ", "-", 1))
    return re.sub(r"\b(Semi|Anti|Neo|Hyper|Pseudo) (?=[A-Z])", r"\1-", name)


def open_db(path):
    db = sqlite3.connect(path)
    db.row_factory = sqlite3.Row
    with db:
        db.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                user_id INTEGER PRIMARY KEY,
                username TEXT NOT NULL DEFAULT ''
            );
            CREATE TABLE IF NOT EXISTS archives (
                user_id INTEGER NOT NULL, url TEXT NOT NULL,
                PRIMARY KEY (user_id, url)
            );
            CREATE TABLE IF NOT EXISTS games (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                url TEXT NOT NULL,
                end_time INTEGER NOT NULL,
                color TEXT NOT NULL,            -- 'white' or 'black' (the user's side)
                result TEXT NOT NULL,           -- 'win', 'draw' or 'loss'
                result_code TEXT NOT NULL,      -- how it ended for the user: checkmated, timeout, resigned ...
                opponent TEXT NOT NULL,
                user_rating INTEGER, opp_rating INTEGER,
                time_class TEXT NOT NULL,
                opening TEXT NOT NULL, family TEXT NOT NULL,
                pgn TEXT NOT NULL,
                analyzed INTEGER NOT NULL DEFAULT 0,
                acc REAL, opp_acc REAL, acc_open REAL, acc_mid REAL, acc_end REAL,
                n_blunder INTEGER, n_mistake INTEGER, n_inacc INTEGER,
                bl_open INTEGER, bl_mid INTEGER, bl_end INTEGER,
                report TEXT,
                UNIQUE (user_id, url)
            );
            CREATE INDEX IF NOT EXISTS idx_games_user ON games (user_id, end_time);
            -- what Chess.com last said about a month of games, so an unchanged month is not downloaded again
            CREATE TABLE IF NOT EXISTS etags (
                user_id INTEGER NOT NULL, url TEXT NOT NULL, etag TEXT NOT NULL,
                PRIMARY KEY (user_id, url)
            );
            """
        )
        # Columns added after the first version. A database made earlier gets them here, with nothing else changed.
        have = {row["name"] for row in db.execute("PRAGMA table_info(users)")}
        if "alerts_enabled" not in have:        # 1: send a message when a new game has finished
            db.execute("ALTER TABLE users ADD COLUMN alerts_enabled INTEGER NOT NULL DEFAULT 0")
        if "last_notified_end" not in have:     # end time of the newest game this person was already told about
            db.execute("ALTER TABLE users ADD COLUMN last_notified_end INTEGER NOT NULL DEFAULT 0")
        # Aborted games stored by an earlier version were counted as losses. They are not games at all.
        db.execute("DELETE FROM games WHERE result_code IN (%s)" % ",".join("?" * len(VOID_CODES)), sorted(VOID_CODES))
        # Opening names stored before they were tidied ("Queens Gambit" -> "Queen’s Gambit").
        for col in ("opening", "family"):
            for (old,) in db.execute(f"SELECT DISTINCT {col} FROM games").fetchall():
                if tidy_opening(old) != old:
                    db.execute(f"UPDATE games SET {col} = ? WHERE {col} = ?", (tidy_opening(old), old))
    return db


conn = open_db(DB_PATH)


def esc(text):
    return html.escape(str(text or ""))


def get_username(user_id):
    row = conn.execute("SELECT username FROM users WHERE user_id = ?", (user_id,)).fetchone()
    return row["username"] if row else ""


# ---------- Chess.com ----------

class ChessComError(Exception):
    """A problem getting data from Chess.com, with a message for the user."""


CHESSCOM_GATE = asyncio.Lock()      # Chess.com asks for one request at a time, whoever it is for


async def api_get(client, url):
    """JSON from Chess.com. Tries again when Chess.com is busy (429), failing (5xx) or unreachable."""
    data, _ = await api_fetch(client, url)
    return data


async def api_fetch(client, url, etag=""):
    """JSON from Chess.com together with its ETag (the mark Chess.com puts on each version of an answer).
    Pass the ETag from last time: if nothing changed since, Chess.com answers 304 with no body, which
    costs almost nothing, and this returns (None, etag)."""
    headers = {"If-None-Match": etag} if etag else None
    problem = "Chess.com is busy right now. Try again in a minute."
    for attempt in range(len(RETRY_WAITS) + 1):
        if attempt:
            await asyncio.sleep(RETRY_WAITS[attempt - 1])
        try:
            async with CHESSCOM_GATE:
                response = await client.get(url, headers=headers)
        except httpx.HTTPError as exc:
            problem = f"I couldn't reach Chess.com ({exc.__class__.__name__}). Try again in a minute."
            continue
        status = response.status_code
        if status == 429:                        # asked to slow down
            problem = "Chess.com is busy right now. Try again in a minute."
            continue
        if status >= 500:                        # their side is failing; usually passes quickly
            problem = f"Chess.com returned an error ({status}). Try again later."
            continue
        if status == 304 and etag:               # nothing new since last time
            return None, etag
        if status == 404:
            raise ChessComError("Chess.com doesn't know this username. Check the spelling and send it again.")
        if status != 200:
            raise ChessComError(f"Chess.com returned an error ({status}). Try again later.")
        try:
            data = response.json()
        except ValueError:
            data = None
        if not isinstance(data, dict):
            raise ChessComError("Chess.com sent an answer I couldn't read. Try again in a minute.")
        return data, response.headers.get("ETag", "")
    raise ChessComError(problem)


FAMILY_RE = re.compile(
    r"^(.*?\b(?:Defense|Defence|Game|Opening|Gambit|Countergambit|Attack|System)\b(?:\s(?:Accepted|Declined))?)")


def opening_names(eco_url):
    """('Sicilian Defense Open Najdorf Variation', 'Sicilian Defense') from a Chess.com opening URL."""
    if not eco_url:
        return "Unknown", "Unknown"
    name = eco_url.rstrip("/").rsplit("/", 1)[-1].replace("-", " ")
    name = tidy_opening(re.split(r"\s\d", name)[0].strip()) or "Unknown"     # drop the trailing move list
    match = FAMILY_RE.match(name)
    family = match.group(1) if match else " ".join(name.split()[:4])
    return name, family


def store_game(user_id, username, g):
    """Save one game from the Chess.com API. Returns True if it was new.
    The caller owns the transaction (use it inside `with conn:`)."""
    if not isinstance(g, dict) or g.get("rules", "chess") != "chess" or not g.get("pgn"):
        return False
    white, black = g.get("white") or {}, g.get("black") or {}
    if (white.get("username") or "").lower() == username.lower():
        color, me, opp = "white", white, black
    elif (black.get("username") or "").lower() == username.lower():
        color, me, opp = "black", black, white
    else:
        return False
    code = me.get("result") or ""
    if code in VOID_CODES or (opp.get("result") or "") in VOID_CODES:
        return False
    result = "win" if code == "win" else "draw" if code in DRAW_CODES else "loss"
    eco = g.get("eco") or ""
    if not eco:
        found = re.search(r'\[ECOUrl "([^"]+)"\]', g["pgn"])
        eco = found.group(1) if found else ""
    opening, family = opening_names(eco)
    cur = conn.execute(
        "INSERT OR IGNORE INTO games (user_id, url, end_time, color, result, result_code, opponent, "
        "user_rating, opp_rating, time_class, opening, family, pgn) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (user_id, g.get("url") or str(g.get("uuid")), int(g.get("end_time") or 0), color, result, code,
         opp.get("username") or "?", me.get("rating"), opp.get("rating"), g.get("time_class") or "?",
         opening, family, g["pgn"]))
    return cur.rowcount > 0


async def fetch_months(username, done=()):
    """Download the last MONTHS_TO_IMPORT months of games, skipping finished months listed in `done`.
    Yields (archive url, list of games). Nothing is saved here."""
    async with httpx.AsyncClient(headers=HEADERS, timeout=30, follow_redirects=True) as client:
        data = await api_get(client, f"{API}/player/{username.lower()}/games/archives")
        archives = data.get("archives") or []
        for url in archives[-MONTHS_TO_IMPORT:]:
            if url in done and url != archives[-1]:      # finished months never change
                continue
            month = await api_get(client, url)           # one request at a time, as Chess.com asks
            yield url, month.get("games") or []


def store_month(user_id, username, url, games):
    """Save one downloaded month. Returns how many games were new. The caller owns the transaction."""
    new = sum(store_game(user_id, username, g) for g in games)
    conn.execute("INSERT OR IGNORE INTO archives (user_id, url) VALUES (?, ?)", (user_id, url))
    return new


async def sync_games(user_id, username):
    """Download new games for the last MONTHS_TO_IMPORT months. Returns how many were new."""
    new = 0
    done = {r["url"] for r in conn.execute("SELECT url FROM archives WHERE user_id = ?", (user_id,))}
    async for url, games in fetch_months(username, done):
        with conn:
            new += store_month(user_id, username, url, games)
    return new


USER_LOCKS = {}


def user_lock(user_id):
    """One lock per person, so a username change and a download of games never overlap."""
    if user_id not in USER_LOCKS:
        USER_LOCKS[user_id] = asyncio.Lock()
    return USER_LOCKS[user_id]


# ---------- engine ----------

class EngineError(Exception):
    """Stockfish is missing or failed, with a message for the user."""


class UnusableGame(EngineError):
    """This game can't be analysed (unreadable, too short or too long). Trying again won't help."""


ENGINE = None
ENGINE_TRANSPORT = None
ENGINE_LOCK = asyncio.Lock()
_stockfish = {"path": None, "checked": 0.0}     # where Stockfish was found, and when we last looked


def scan_stockfish():
    """Look for the Stockfish program on disk (slow: it walks the bot's folder)."""
    if STOCKFISH_PATH:
        return STOCKFISH_PATH if Path(STOCKFISH_PATH).exists() else None
    for pattern in ("stockfish*.exe", "stockfish*"):
        for path in sorted(BASE_DIR.rglob(pattern)):
            if path.is_file() and path.suffix.lower() in (".exe", "") and os.access(path, os.X_OK):
                return str(path)
    return shutil.which("stockfish")


def find_stockfish():
    """Path to Stockfish, remembered after the first search. While it is missing, look again once a minute."""
    path = _stockfish["path"]
    if path and Path(path).exists():
        return path
    if path is None and time.monotonic() - _stockfish["checked"] < 60 and _stockfish["checked"]:
        return None
    _stockfish["path"], _stockfish["checked"] = scan_stockfish(), time.monotonic()
    return _stockfish["path"]


async def get_engine():
    global ENGINE, ENGINE_TRANSPORT
    if ENGINE is not None:
        return ENGINE
    path = find_stockfish()
    if not path:
        raise EngineError(
            "Stockfish isn't installed yet. Download it from stockfishchess.org/download (Windows, AVX2), "
            "unzip it, put the stockfish .exe into the bot's folder, and try again.")
    try:
        transport, engine = await asyncio.wait_for(chess.engine.popen_uci(path), 30)
        await asyncio.wait_for(engine.configure({"Threads": ENGINE_THREADS, "Hash": ENGINE_HASH_MB}), 30)
    except Exception as exc:
        log.error("Could not start Stockfish at %s: %r", path, exc)
        raise EngineError("Stockfish was found but wouldn't start. Try the plain “x86-64” version from "
                          "stockfishchess.org/download instead of AVX2.")
    ENGINE, ENGINE_TRANSPORT = engine, transport
    log.info("Stockfish started: %s", path)
    return ENGINE


async def drop_engine():
    """Stop Stockfish. If it doesn't answer, end its process, so a stuck engine is never left running."""
    global ENGINE, ENGINE_TRANSPORT
    engine, ENGINE = ENGINE, None
    transport, ENGINE_TRANSPORT = ENGINE_TRANSPORT, None
    if engine:
        try:
            await asyncio.wait_for(engine.quit(), 3)
            return
        except Exception:
            pass
    if transport:
        try:
            transport.kill()
        except Exception:
            pass


# ---------- analysis ----------

def win_pct(score):
    """Winning chances (0-100) for White from an engine score given from White's side."""
    if score.is_mate():
        return 100.0 if score.mate() > 0 else 0.0
    return 50 + 50 * (2 / (1 + math.exp(-0.00368208 * score.score())) - 1)


def half_up(x):
    """Round to a whole number the way the web app does (0.5 goes up), so both give the same figures."""
    return int(math.floor(x + 0.5))


def eval_text(score):
    """'+1.3', '−0.4', 'M3' (mate in 3 for you) or '−M2' from a score seen from the player's side.
    Written exactly as the web app writes it, minus sign included."""
    if score.is_mate():
        return f"M{score.mate()}" if score.mate() > 0 else f"−M{abs(score.mate())}"
    pawns = half_up(score.score() / 10) / 10
    return "0.0" if pawns == 0 else f"{'+' if pawns > 0 else '−'}{abs(pawns):.1f}"


def score_dict(score):
    """An engine score from White's side as the web app stores it: {'cp': 35, 'mate': None}."""
    return {"cp": None if score.is_mate() else score.score(), "mate": score.mate() if score.is_mate() else None}


# How each class of move is written in the report's `kinds` text, one letter per move ("-" for an ordinary move).
KIND_CODE = {"blunder": "b", "mistake": "m", "inaccuracy": "i", "miss": "x", "forced": "f", "best": "s", "excellent": "e"}
PHASE_CODE = {"open": "o", "mid": "m", "end": "e"}
BAD_KINDS = ("blunder", "mistake", "miss")


def classify_move(drop, best, missed_mate=False, legal=2, gift=False, was=0.0, after=0.0, before=0.0):
    """The class of one move. The web app has the same rule (classifyMove in js/core/analysis.js).
    drop: winning chances lost by the move, in points.   best: it was the engine's first choice.
    legal: how many legal moves there were.
    gift: the opponent's last move was a slip (see slip_before).   was: the mover's chances before that slip.
    before: the mover's chances before this move.   after: the mover's chances after it.

    Forced: there was nothing else to play.
    Miss: the opponent has just slipped and this move let the chance go, in one of two ways. It is a
    slip of the mover's own that loses MISS_MOST points at most: the chance is gone, but not much more.
    Or the opponent's slip had handed the mover a winning position and this move gave it back, however
    far (Chess.com: a missed opportunity to gain a winning position). A bad move straight after a slip
    that does neither is a mistake or a blunder as usual."""
    if legal == 1:
        return "forced"
    kind = ("blunder" if drop >= BLUNDER else "mistake" if drop >= MISTAKE or missed_mate
            else "inaccuracy" if drop >= INACCURACY else "best" if best
            else "excellent" if drop < EXCELLENT else "")
    if kind in ("blunder", "mistake") and gift and (drop <= MISS_MOST or was < WINNING <= before):
        return "miss"
    return kind


def slip_before(plies, index):
    """The opponent's slip that move `index` can answer: their last move, if it was a blunder, a
    mistake or a miss. An earlier slip does not count: whoever played a sound move after it has already
    taken the chance. plies: the moves judged so far, each with "kind" and "before". Returns that move,
    or None. Same rule as slipBefore in the web app (js/core/analysis.js)."""
    last = plies[index - 1] if 0 < index <= len(plies) else None
    return last if last and last["kind"] in BAD_KINDS else None


# Accuracy -> the rating that usually plays that accurately. Between two points the line is straight.
RATING_CURVE = ((0, 100), (30, 250), (50, 450), (60, 700), (70, 1000), (75, 1200), (80, 1450), (85, 1750),
                (90, 2100), (95, 2500), (98, 2800), (100, 3000))


def est_rating(acc, moves, rating=0):
    """A rough guess at the rating a player performed at in one game, to the nearest 50, or None for a
    game too short to say. It starts from the accuracy and is pulled part of the way towards the player's
    real rating when that is known, because one game is little to go on. Same rule as estRating in index.html."""
    if acc is None or moves < 8:
        return None
    acc = max(0.0, min(100.0, acc))
    played = RATING_CURVE[-1][1]
    for (a0, r0), (a1, r1) in zip(RATING_CURVE, RATING_CURVE[1:]):
        if acc <= a1:
            played = r0 + (r1 - r0) * (acc - a0) / (a1 - a0)
            break
    if rating and rating > 0:
        played = 0.6 * played + 0.4 * rating
    return max(100, min(3200, half_up(played / 50) * 50))


def next_phase(board, current):
    """Opening -> middlegame -> endgame, decided from the pieces on the board."""
    pieces = sum(len(board.pieces(kind, color)) for kind in (chess.KNIGHT, chess.BISHOP, chess.ROOK, chess.QUEEN)
                 for color in chess.COLORS)
    if current == "end" or pieces <= 6:
        return "end"
    if current == "mid":
        return "mid"
    back_rank_empty = any(
        sum(1 for sq in chess.SquareSet(rank) if board.color_at(sq) == color) < 4
        for color, rank in ((chess.WHITE, chess.BB_RANK_1), (chess.BLACK, chess.BB_RANK_8)))
    if pieces <= 10 or back_rank_empty or board.fullmove_number > 15:
        return "mid"
    return "open"


def move_label(board, move):
    """'18.Nxe5' or '18...Qd4+' for a move about to be played on this board."""
    dots = "." if board.turn == chess.WHITE else "..."
    return f"{board.fullmove_number}{dots}{board.san(move)}"


def line_text(board, moves, limit=4):
    """A short engine line in normal notation, written as the web app writes it: '18. Re1 Qd7 19. Bg5'."""
    board = board.copy(stack=False)
    parts = []
    for i, move in enumerate(moves[:limit]):
        if not board.is_legal(move):
            break
        if board.turn == chess.WHITE:
            parts.append(f"{board.fullmove_number}. {board.san(move)}")
        else:
            parts.append(f"{board.fullmove_number}… {board.san(move)}" if i == 0 else board.san(move))
        board.push(move)
    return " ".join(parts)


def read_pgn(pgn_text):
    """Read the first game of a PGN: (game, its moves). Slow for big files, so call it with asyncio.to_thread."""
    try:
        game = chess.pgn.read_game(io.StringIO(pgn_text))
    except Exception:       # the parser should not raise, but a broken file must never take the bot down
        game = None
    if game is None:
        raise UnusableGame("I couldn't read this game.")
    moves = []
    for move in game.mainline_moves():
        moves.append(move)
        if len(moves) > MAX_PLIES:
            raise UnusableGame(f"This game is too long to analyse (more than {MAX_PLIES // 2} moves).")
    if len(moves) < 4:
        raise UnusableGame("This game is too short to analyse.")
    return game, moves


async def analyse_game(pgn_text, user_color, progress=None, ratings=(0, 0)):
    """Run Stockfish over every position of a game and build the report (a plain dict).

    The report is "version 2", the same shape the web app saves, so one day both can read each other's:
        v: 2, src: "bot"
        wp       the user's winning chances (0-100) at every position, n+1 numbers for n moves
        kinds    one letter per move: b blunder, m mistake, i inaccuracy, x miss, f forced, s best, e excellent, - other
        rules    which set of rules classed the moves (RULES)
        phases   one letter per move: o opening, m middlegame, e endgame
        moments  the user's blunders, mistakes and misses (see below)
        opp      the opponent's blunders and mistakes, with the engine's best reply: how the user could punish
                 each one. {ply, kind, best, bestSan, line, why, t}, plus rpv and s1 for the web app's words
        ph       per phase {o, m, e}: the user's accuracy, moves, blunders and mistakes
        acc, oppAcc, estRating {me, opp}, and the counts blunder, mistake, inaccuracy, miss, great, brilliant
    A moment holds ply, kind, drop, best (the better move), bestSan, line, punish, ev0, ev1, missedMate.
    why, t and does (the explanation in words) are left empty: only the web app writes those, from the
    engine lines kept here as pv, rpv, s0 and s1.
    ratings: (the user's rating, the opponent's rating), for the estimated game rating; 0 if unknown."""
    game, moves = await asyncio.to_thread(read_pgn, pgn_text)
    board = game.board()
    me = chess.WHITE if user_color == "white" else chess.BLACK

    async with ENGINE_LOCK:
        engine = await get_engine()
        final_over = False  # the game ended on the board, so the last position was not searched
        positions = []      # one entry per position: score (White's side), engine's best line
        only = {}           # positions with one legal move: index -> (who moves, that move). They are not searched.
        token = object()
        try:
            for index in range(len(moves) + 1):
                # A finished game needs no engine. Draws by repetition and by the 50-move rule count at the
                # last position only, as in the web app.
                if board.is_game_over(claim_draw=index == len(moves)):
                    final_over = index == len(moves)
                    if board.is_checkmate():      # the side to move has been mated
                        score = chess.engine.Mate(-1) if board.turn == chess.WHITE else chess.engine.Mate(1)
                    else:
                        score = chess.engine.Cp(0)
                    positions.append((score, []))
                elif index < len(moves) and board.legal_moves.count() == 1:
                    only[index] = (board.turn, moves[index])
                    positions.append(None)
                else:
                    info = await asyncio.wait_for(
                        engine.analyse(board, chess.engine.Limit(time=SECONDS_PER_MOVE), game=token), ENGINE_TIMEOUT)
                    positions.append((info["score"].white(), info.get("pv") or []))
                if index < len(moves):
                    board.push(moves[index])
                if progress and index % 8 == 0:
                    await progress(index / len(moves))
        except asyncio.TimeoutError:
            log.error("Stockfish did not answer within %s s; restarting it", ENGINE_TIMEOUT)
            await drop_engine()
            raise EngineError("Stockfish stopped answering, so I restarted it. Try again.")
        except chess.engine.EngineError as exc:
            log.error("Engine failed: %r", exc)
            await drop_engine()
            raise EngineError("Stockfish stopped unexpectedly. Try again.")

    # A position with one legal move stands as the position after it does (a mate is one move further off for
    # the side giving it). The web app does the same (carried in analyseGame), so both come to the same report.
    for index in sorted(only, reverse=True):
        mover, move = only[index]
        score, pv = positions[index + 1]
        last = final_over and index + 1 == len(moves)
        if score.is_mate() and not last and (score.mate() > 0) == (mover == chess.WHITE):
            score = chess.engine.Mate(score.mate() + (1 if score.mate() > 0 else -1))
        positions[index] = (score, [move] + list(pv))

    # Walk through the game again and judge every move.
    board = game.board()
    phase = "open"
    plies = []
    for index, move in enumerate(moves):
        phase = next_phase(board, phase)
        mover = board.turn
        score_before, pv = positions[index]
        score_after, reply_pv = positions[index + 1]
        before = win_pct(score_before) if mover == chess.WHITE else 100 - win_pct(score_before)
        after = win_pct(score_after) if mover == chess.WHITE else 100 - win_pct(score_after)
        best = pv[0] if pv and board.is_legal(pv[0]) else None
        drop = 0.0 if best == move else max(0.0, before - after)
        accuracy = max(0.0, min(100.0, 103.1668 * math.exp(-0.04354 * drop) - 3.1669))
        pov_before = chess.engine.PovScore(score_before, chess.WHITE).pov(mover)
        pov_after = chess.engine.PovScore(score_after, chess.WHITE).pov(mover)
        missed_mate = (pov_before.is_mate() and pov_before.mate() > 0
                       and not (pov_after.is_mate() and pov_after.mate() > 0) and best != move)
        slip = slip_before(plies, index)
        kind = classify_move(drop, best == move, missed_mate, board.legal_moves.count(),
                             gift=bool(slip), was=100 - slip["before"] if slip else 0.0,
                             after=after, before=before)
        entry = {"mover": mover, "phase": phase, "acc": accuracy, "kind": kind, "before": before}
        if mover == me and kind in BAD_KINDS:
            after_board = board.copy(stack=False)
            after_board.push(move)
            punish = reply_pv[0] if reply_pv and after_board.is_legal(reply_pv[0]) else None
            entry["moment"] = {
                "ply": index,       # which move of the game this is, counting from 0
                "kind": kind, "drop": half_up(drop),
                "best": best.uci() if best else "", "bestSan": board.san(best) if best else "",
                "line": line_text(board, pv), "punish": after_board.san(punish) if punish else "",
                "ev0": eval_text(pov_before), "ev1": eval_text(pov_after),
                "missedMate": abs(pov_before.mate()) if missed_mate else 0,
                "why": "", "t": "", "does": "",         # the web app fills these in when it opens the report
                "pv": [m.uci() for m in pv[:8]], "rpv": [m.uci() for m in reply_pv[:8]],
                "s0": score_dict(score_before), "s1": score_dict(score_after),
            }
        elif mover != me and kind in ("blunder", "mistake") and index + 1 < len(moves) and reply_pv:
            # the opponent's slip: the engine's best reply is how the user could punish it (the web app writes the words)
            after_board = board.copy(stack=False)
            after_board.push(move)
            if after_board.is_legal(reply_pv[0]) and after_board.legal_moves.count() > 1:
                entry["slip"] = {
                    "ply": index, "kind": kind, "best": reply_pv[0].uci(), "bestSan": after_board.san(reply_pv[0]),
                    "line": line_text(after_board, reply_pv), "why": "", "t": "",
                    "rpv": [m.uci() for m in reply_pv[:8]], "s1": score_dict(score_after),
                }
        plies.append(entry)
        board.push(move)

    mine = [p for p in plies if p["mover"] == me]
    theirs = [p for p in plies if p["mover"] != me]
    average = lambda items: half_up(sum(p["acc"] for p in items) / len(items) * 10) / 10 if items else None
    count = lambda items, kind: sum(p["kind"] == kind for p in items)

    ph = {}
    for key, _ in PHASES:
        part = [p for p in mine if p["phase"] == key]
        ph[PHASE_CODE[key]] = {"acc": average(part), "n": len(part),
                               "blunder": count(part, "blunder"), "mistake": count(part, "mistake")}
    acc, opp_acc = average(mine), average(theirs)
    return {
        "v": 2, "src": "bot", "rules": RULES,
        "wp": [half_up(win_pct(score) if me == chess.WHITE else 100 - win_pct(score)) for score, _ in positions],
        "kinds": "".join(KIND_CODE.get(p["kind"], "-") for p in plies),
        "phases": "".join(PHASE_CODE[p["phase"]] for p in plies),
        "moments": [p["moment"] for p in mine if "moment" in p],
        "opp": [p["slip"] for p in theirs if "slip" in p],
        "ph": ph, "acc": acc, "oppAcc": opp_acc,
        "blunder": count(mine, "blunder"), "mistake": count(mine, "mistake"),
        "inaccuracy": count(mine, "inaccuracy"), "miss": count(mine, "miss"),
        "great": 0, "brilliant": 0,         # these two need a tactical look that only the web app does
        "estRating": {"me": est_rating(acc, len(mine), ratings[0] or 0),
                      "opp": est_rating(opp_acc, len(theirs), ratings[1] or 0)},
    }


def field(row, key):
    """row[key], or None when the row has no such field."""
    try:
        return row[key]
    except (KeyError, IndexError):
        return None


def report_view(report, pgn=None, color=None, result=""):
    """Everything the Telegram messages show, worked out from a saved report.
    A version 2 report is short: it has no board positions, no move numbers and no summary sentence,
    so those are rebuilt here from the game's moves. Reports saved before version 2 already hold them
    and are returned as they are. Slow for long games: call it with asyncio.to_thread."""
    if report.get("v") != 2:
        view = dict(report)
        view.setdefault("miss", 0)
        view.setdefault("est", None)
        return view
    game, moves = read_pgn(pgn or "")
    me = chess.WHITE if color == "white" else chess.BLACK
    board = game.board()
    wanted = {m["ply"]: m for m in report["moments"]}
    name = {code: key for key, code in PHASE_CODE.items()}
    numbers = {key: [] for key, _ in PHASES}        # the user's move numbers in each phase
    slips = {key: 0 for key, _ in PHASES}           # the user's inaccuracies in each phase
    moments, peak, low = [], None, None
    for index, move in enumerate(moves[:len(report["kinds"])]):
        phase = name.get(report["phases"][index], "mid")
        if board.turn == me:
            numbers[phase].append(board.fullmove_number)
            slips[phase] += report["kinds"][index] == "i"
            win = report["wp"][index + 1]
            if peak is None or win > peak["win"]:
                peak = {"win": win, "move": board.fullmove_number}
            if low is None or win < low["win"]:
                low = {"win": win, "move": board.fullmove_number}
        m = wanted.get(index)
        if m:
            try:
                best = chess.Move.from_uci(m["best"]) if m["best"] else None
            except ValueError:
                best = None
            if best is not None and not board.is_legal(best):
                best = None
            after = board.copy(stack=False)
            after.push(move)
            dots = "." if after.turn == chess.WHITE else "..."
            moments.append({
                "label": move_label(board, move), "best": move_label(board, best) if best else "",
                "best_line": m.get("line") or "",
                "punish": f"{after.fullmove_number}{dots}{m['punish']}" if m.get("punish") else "",
                "eval_before": m["ev0"], "eval_after": m["ev1"], "missed_mate": m.get("missedMate") or 0,
                "fen": board.fen(), "played": move.uci(), "best_uci": best.uci() if best else "",
                "kind": m["kind"], "phase": phase, "drop": m["drop"], "ply": index,
            })
        board.push(move)
    phases = {}
    for key, _ in PHASES:
        part = report["ph"][PHASE_CODE[key]]
        phases[key] = {"acc": part["acc"], "moves": len(numbers[key]),
                       "first": numbers[key][0] if numbers[key] else 0, "last": numbers[key][-1] if numbers[key] else 0,
                       "blunder": part["blunder"], "mistake": part["mistake"], "inaccuracy": slips[key]}
    top = sorted(moments, key=lambda m: -m["drop"])[:MAX_KEY_MOMENTS]
    view = {
        "color": color, "acc": report["acc"], "opp_acc": report["oppAcc"], "phases": phases,
        "moments": sorted(top, key=lambda m: m["ply"]),
        "blunder": report["blunder"], "mistake": report["mistake"], "inaccuracy": report["inaccuracy"],
        "miss": report.get("miss", 0), "est": report.get("estRating"),
        "peak": peak, "low": low, "moves": (len(moves) + 1) // 2,
    }
    add_story(view, result)
    return view


def turning_point(view):
    """The move that cost the most in a game, or None for a game without mistakes."""
    return max(view["moments"], key=lambda m: m["drop"]) if view["moments"] else None


# ---------- board pictures ----------

_FONT_NAMES = ("seguisym.ttf", "DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
               "/System/Library/Fonts/Apple Symbols.ttf", "Arial Unicode.ttf")
_GLYPHS = {chess.KING: "♚", chess.QUEEN: "♛", chess.ROOK: "♜", chess.BISHOP: "♝", chess.KNIGHT: "♞", chess.PAWN: "♟"}
_fonts = {}


def _font(size):
    if size not in _fonts:
        _fonts[size] = None
        for name in _FONT_NAMES:
            try:
                _fonts[size] = ImageFont.truetype(name, size)
                break
            except OSError:
                continue
    return _fonts[size]


def board_png(fen, played_uci, best_uci, flip):
    """PNG picture of a position: the move played in red, the better move as a green arrow."""
    if Image is None or _font(40) is None:
        return None
    board = chess.Board(fen)
    played = chess.Move.from_uci(played_uci) if played_uci else None
    best = chess.Move.from_uci(best_uci) if best_uci else None
    S, M = 64, 24                                   # square size, margin for coordinates
    img = Image.new("RGB", (8 * S + M, 8 * S + M), "#262421")
    draw = ImageDraw.Draw(img, "RGBA")
    piece_font, small = _font(int(S * 0.72)), _font(14)

    def corner(square):
        file, rank = chess.square_file(square), chess.square_rank(square)
        col, row = (7 - file, rank) if flip else (file, 7 - rank)
        return M + col * S, row * S

    for square in chess.SQUARES:
        x, y = corner(square)
        light = (chess.square_file(square) + chess.square_rank(square)) % 2 == 1
        draw.rectangle([x, y, x + S - 1, y + S - 1], fill="#f0d9b5" if light else "#b58863")
        if played and square in (played.from_square, played.to_square):
            draw.rectangle([x, y, x + S - 1, y + S - 1], fill=(220, 50, 50, 130))
        elif best and square in (best.from_square, best.to_square):
            draw.rectangle([x, y, x + S - 1, y + S - 1], fill=(60, 170, 70, 120))
    for square in chess.SQUARES:
        piece = board.piece_at(square)
        if piece:
            x, y = corner(square)
            white = piece.color == chess.WHITE
            draw.text((x + S / 2, y + S / 2), _GLYPHS[piece.piece_type], font=piece_font, anchor="mm",
                      fill="#ffffff" if white else "#151515", stroke_width=2,
                      stroke_fill="#151515" if white else "#e8e8e8")
    if best:                                        # green arrow for the better move
        (x1, y1), (x2, y2) = corner(best.from_square), corner(best.to_square)
        x1, y1, x2, y2 = x1 + S / 2, y1 + S / 2, x2 + S / 2, y2 + S / 2
        angle = math.atan2(y2 - y1, x2 - x1)
        tip_x, tip_y = x2 - 14 * math.cos(angle), y2 - 14 * math.sin(angle)
        green = (30, 150, 50, 215)
        draw.line([x1, y1, tip_x, tip_y], fill=green, width=9)
        draw.polygon([(x2, y2),
                      (tip_x - 13 * math.sin(angle) - 6 * math.cos(angle), tip_y + 13 * math.cos(angle) - 6 * math.sin(angle)),
                      (tip_x + 13 * math.sin(angle) - 6 * math.cos(angle), tip_y - 13 * math.cos(angle) - 6 * math.sin(angle))],
                     fill=green)
    files, ranks = "abcdefgh", "12345678"
    for i in range(8):
        draw.text((M + i * S + S / 2, 8 * S + M / 2), files[7 - i] if flip else files[i], font=small,
                  anchor="mm", fill="#bbbbbb")
        draw.text((M / 2, i * S + S / 2), ranks[i] if flip else ranks[7 - i], font=small, anchor="mm", fill="#bbbbbb")
    out = io.BytesIO()
    img.save(out, "PNG")
    out.seek(0)
    return out


# ---------- links into the web app ----------
# Telegram passes one short word to an app opened from a link: letters, digits, "_" and "-", 64 at most.
# A game is named like this:   g_<live|daily><game number>_<position or x>_<w|b>_<year and month>
#                    e.g.     g_live123456789_25_b_202612
# position: how many moves have been played in the position to show (x: let the app choose).
# w/b: the side the user played. year and month: when the game ended, so the app knows which month to fetch.

GAME_URL_RE = re.compile(r"chess\.com/game/(live|daily)/(\d{1,20})/?$")
APP_LINK_RE = re.compile(r"https://t\.me/[A-Za-z0-9_]{3,40}/[A-Za-z0-9_]{1,64}")


def deep_link_token(game, ply=None):
    """The word that names a stored Chess.com game (and a position in it), or '' for a game without a
    Chess.com address, such as a pasted PGN."""
    match = GAME_URL_RE.search(game["url"] or "")
    if not match:
        return ""
    ended = datetime.fromtimestamp(game["end_time"] or 0, tz=timezone.utc)
    position = "x" if ply is None else str(max(0, min(int(ply), 9999)))
    token = f"g_{match.group(1)}{match.group(2)}_{position}_{'w' if game['color'] == 'white' else 'b'}_{ended:%Y%m}"
    return token if len(token) <= 64 and re.fullmatch(r"[A-Za-z0-9_-]+", token) else ""


def moment_ply(moment):
    """Which move of the game a key moment is, counting from 0. Older saved reports don't store it,
    so it is worked out from the label ('18.Nxe5' or '18...Qd4+')."""
    if isinstance(moment.get("ply"), int):
        return moment["ply"]
    match = re.match(r"(\d+)(\.\.\.|\.)", moment.get("label") or "")
    if not match:
        return None
    return (int(match.group(1)) - 1) * 2 + (1 if match.group(2) == "..." else 0)


def webapp_url(token="", user="", fen="", flip=False):
    """Address of the web app for a button in a private chat. It may name a game (token), prefill the
    Chess.com username, or show a position that belongs to no stored game (fen)."""
    if not WEBAPP_URL.startswith("https://"):       # Telegram only opens web apps over https
        return ""
    params = {}
    if token:
        params["startapp"] = token
    if user:
        params["user"] = user
    if fen and not token:
        params["fen"] = fen
        params["flip"] = "1" if flip else "0"
    return WEBAPP_URL + ("?" + urlencode(params) if params else "")


def app_link(token=""):
    """A t.me link that opens the web app. Unlike a button it still works when the message is forwarded
    or posted in a group. '' until BOT_APP_LINK is set."""
    if not APP_LINK_RE.fullmatch(BOT_APP_LINK):
        return ""
    return BOT_APP_LINK + (f"?startapp={token}" if token else "")


def webapp_button(text, chat_id=1, token="", user="", fen="", flip=False):
    """A button that opens the web app, or None when no working button can be made.
    Telegram allows web-app buttons only in private chats (their chat ids are positive). Anywhere else the
    button is an ordinary link to the app, which can name a game but not a bare position."""
    if chat_id > 0:
        url = webapp_url(token, user, fen, flip)
        if url:
            return InlineKeyboardButton(text, web_app=WebAppInfo(url))
    link = app_link(token)
    if link and (token or not fen):
        return InlineKeyboardButton(text, url=link)
    return None


def one_button(button):
    return InlineKeyboardMarkup([[button]]) if button else None


# ---------- report text ----------

MARK = {"blunder": "❌", "mistake": "⚠️", "miss": "🎯"}
SIGN = {"blunder": "??", "mistake": "?", "miss": "?"}
WORD = {"blunder": "Blunder", "mistake": "Mistake", "miss": "Missed chance"}


def grade_word(acc):
    return ("excellent" if acc >= 90 else "good" if acc >= 80 else "okay" if acc >= 70
            else "shaky" if acc >= 60 else "weak")


def moment_text(m):
    text = f"{MARK[m['kind']]} <b>{esc(m['label'])}{SIGN[m['kind']]}</b> {WORD[m['kind']]}"
    if m["missed_mate"]:
        text += f" — you missed mate in {m['missed_mate']}"
    text += f" · {m['eval_before']} → {m['eval_after']}"
    if m["best"]:
        text += f"\n   Better: <b>{esc(m['best'])}</b>"
        if m["best_line"] and " " in m["best_line"]:
            text += f" ({esc(m['best_line'])})"
    if m["punish"]:
        text += f"\n   Your move allows {esc(m['punish'])}"
    return text


def rating_line(est):
    """'Estimated game rating: you about 1450 · opponent about 1300', or '' when there is no estimate."""
    parts = []
    if est and est.get("me"):
        parts.append(f"you about <b>{est['me']}</b>")
    if est and est.get("opp"):
        parts.append(f"opponent about {est['opp']}")
    return "📈 Estimated game rating: " + " · ".join(parts) if parts else ""


def report_text(report, header):
    """The text of the summary message. report: what report_view returns."""
    lines = [header, ""]
    lines.append(f"🎯 Accuracy: you <b>{report['acc']:.0f}%</b> · opponent {report['opp_acc']:.0f}%")
    if rating_line(report.get("est")):
        lines.append(rating_line(report.get("est")))
    missed = report.get("miss", 0)
    lines.append(f"Your errors: {report['blunder']} blunder{'s' if report['blunder'] != 1 else ''}, "
                 f"{report['mistake']} mistake{'s' if report['mistake'] != 1 else ''}, "
                 f"{report['inaccuracy']} inaccurac{'ies' if report['inaccuracy'] != 1 else 'y'}"
                 + (f", {missed} missed chance{'s' if missed != 1 else ''}" if missed else ""))
    lines += ["", "<b>How you played each phase</b>"]
    for key, name in PHASES:
        ph = report["phases"][key]
        if not ph["moves"]:
            lines.append(f"{name}: not reached")
            continue
        errors = []
        if ph["blunder"]:
            errors.append(f"{ph['blunder']} blunder{'s' if ph['blunder'] != 1 else ''}")
        if ph["mistake"]:
            errors.append(f"{ph['mistake']} mistake{'s' if ph['mistake'] != 1 else ''}")
        span = f"moves {ph['first']}–{ph['last']}" if ph["first"] != ph["last"] else f"move {ph['first']}"
        lines.append(f"{name} ({span}): <b>{ph['acc']:.0f}%</b> {grade_word(ph['acc'])}"
                     + (f" · {', '.join(errors)}" if errors else ""))
    story = report.get("story")
    if story:
        lines += ["", story]
    if report["moments"]:
        lines += ["", "<b>Key moments</b> (evaluation from your side: + is good for you)"]
        lines += [moment_text(m) for m in report["moments"]]
    else:
        lines += ["", "✅ No blunders or mistakes from you in this game."]
    return "\n".join(lines)


def add_story(report, result):
    """One sentence about the turning point of the game, from the highest and lowest points of the
    user's winning chances (peak and low)."""
    peak, low = report.get("peak"), report.get("low")
    if result in ("loss", "draw") and peak and peak["win"] >= 85:
        outcome = "lost" if result == "loss" else "only drew"
        report["story"] = f"📉 You were winning around move {peak['move']} but {outcome}: the key moments below show where it slipped."
    elif result == "win" and low and low["win"] <= 15:
        report["story"] = f"📈 You were losing around move {low['move']} and came back to win."
    else:
        report["story"] = ""


def game_header(g):
    icon = {"win": "✅ Won", "draw": "➖ Draw", "loss": "❌ Lost"}[g["result"]]
    when = datetime.fromtimestamp(g["end_time"]).strftime("%d.%m.%Y") if g["end_time"] else ""
    how = {"checkmated": "by checkmate", "timeout": "on time", "resigned": "by resignation",
           "abandoned": "abandoned"}.get(g["result_code"], "")
    side = "White" if g["color"] == "white" else "Black"
    return (f"♟ <b>You ({side}{', ' + str(g['user_rating']) if g['user_rating'] else ''}) vs "
            f"{esc(g['opponent'])}{' (' + str(g['opp_rating']) + ')' if g['opp_rating'] else ''}</b>\n"
            f"{icon}{' ' + how if how and g['result'] == 'loss' else ''} · {esc(g['time_class'].title())} · {when}\n"
            f"Opening: {esc(g['opening'])}")


async def send_report(context, chat_id, report, header, link="", game=None, username="", pgn=None, color=None,
                      result=""):
    """Send the report. game: the stored Chess.com game it belongs to, if any; with it the buttons open
    that game in the web app. A pasted game has none, so its buttons open the single position instead,
    and its moves, side and result come in pgn, color and result."""
    if game is not None:
        pgn, color, result = pgn or field(game, "pgn"), color or field(game, "color"), result or field(game, "result") or ""
    report = await asyncio.to_thread(report_view, report, pgn, color, result)
    text = report_text(report, header)
    if link:
        text += f'\n\n<a href="{esc(link)}">Open the game on Chess.com</a>'
    whole = deep_link_token(game) if game else ""
    shared = app_link(whole) if whole else ""
    if shared:      # a link, not a button: it keeps working when this message is forwarded
        text += f'\n<a href="{esc(shared)}">Open the review in the app</a>'
    button = webapp_button("📱 Open the review in the app", chat_id, token=whole, user=username) if whole else None
    await context.bot.send_message(chat_id, text[:4090], parse_mode=ParseMode.HTML, disable_web_page_preview=True,
                                   reply_markup=one_button(button))
    worst = sorted(report["moments"], key=lambda m: -m["drop"])[:MAX_IMAGES]
    worst.sort(key=lambda m: report["moments"].index(m))
    flip = report["color"] == "black"
    for m in worst:
        caption = (f"{MARK[m['kind']]} You played {m['label']}{SIGN[m['kind']]} (red)."
                   + (f"\nBetter was {m['best']} (green arrow)." if m["best"] else ""))
        ply = moment_ply(m)
        token = deep_link_token(game, ply + 1) if game and ply is not None else ""     # the position after the move
        button = (webapp_button("📱 Open this move in the app", chat_id, token=token, user=username) if token
                  else webapp_button("📱 Open this position in the app", chat_id, fen=m["fen"], flip=flip))
        picture = await asyncio.to_thread(board_png, m["fen"], m["played"], m["best_uci"], flip)
        if picture:
            await context.bot.send_photo(chat_id, picture, caption=caption, reply_markup=one_button(button))
        else:   # no Pillow, so no picture: the button shows the position in the app instead
            await context.bot.send_message(chat_id, caption, reply_markup=one_button(button))


def save_analysis(game_id, report):
    """Store a report with its game. The figures used by /stats are copied into their own columns."""
    if report.get("v") == 2:
        ph, opp = [report["ph"][code] for code in ("o", "m", "e")], report["oppAcc"]
    else:       # a report in the older shape
        ph, opp = [report["phases"][key] for key, _ in PHASES], report["opp_acc"]
    with conn:
        conn.execute(
            "UPDATE games SET analyzed=1, acc=?, opp_acc=?, acc_open=?, acc_mid=?, acc_end=?, n_blunder=?, "
            "n_mistake=?, n_inacc=?, bl_open=?, bl_mid=?, bl_end=?, report=? WHERE id=?",
            (report["acc"], opp, ph[0]["acc"], ph[1]["acc"], ph[2]["acc"],
             report["blunder"], report["mistake"], report["inaccuracy"],
             ph[0]["blunder"], ph[1]["blunder"], ph[2]["blunder"], json.dumps(report), game_id))


# ---------- background jobs ----------

ACTIVE_GAMES = set()        # ids of stored games that are being analysed, or waiting for the engine
USER_JOBS = {}              # Telegram user id -> how many analyses that person has running or waiting


async def quiet(awaitable):
    """Edit or delete a status message. If Telegram refuses (the message is gone, say), carry on."""
    try:
        return await awaitable
    except Exception:
        return None


def claim_job(user_id, game_id=None):
    """Reserve a place for one analysis. Returns '' when it may start, otherwise the reason it may not."""
    if game_id is not None and game_id in ACTIVE_GAMES:
        return "I'm already analysing this game. The report will arrive here."
    if USER_JOBS.get(user_id, 0) >= MAX_JOBS_PER_USER:
        return f"You already have {MAX_JOBS_PER_USER} analyses running. Wait for one to finish, then try again."
    USER_JOBS[user_id] = USER_JOBS.get(user_id, 0) + 1
    if game_id is not None:
        ACTIVE_GAMES.add(game_id)
    return ""


def release_job(user_id, game_id=None):
    ACTIVE_GAMES.discard(game_id)
    left = USER_JOBS.get(user_id, 0) - 1
    if left > 0:
        USER_JOBS[user_id] = left
    else:
        USER_JOBS.pop(user_id, None)


async def analyse_and_send(context, chat_id, game, status):
    """Analyse one stored game (or reuse the saved analysis) and send the report."""
    try:
        # Read the game again: it may have been analysed, or removed, while this job waited for its turn.
        game = conn.execute("SELECT * FROM games WHERE id = ?", (game["id"],)).fetchone()
        if game is None:
            await quiet(status.edit_text("This game is no longer in my list. Send /games to see the current ones."))
            return
        if game["analyzed"] and game["report"]:
            report = json.loads(game["report"])
        else:
            last = [0.0]

            async def progress(done):
                if time.monotonic() - last[0] > 4:        # don't edit the message too often
                    last[0] = time.monotonic()
                    await quiet(status.edit_text(f"🔍 Analysing your game vs {game['opponent']}… {done:.0%}"))

            report = await analyse_game(game["pgn"], game["color"], progress,
                                        ratings=(game["user_rating"], game["opp_rating"]))
            save_analysis(game["id"], report)
    except EngineError as exc:
        await quiet(status.edit_text(f"⚠️ {exc}"))
        return
    except Exception:
        log.exception("Analysis failed")
        await quiet(status.edit_text("⚠️ Something went wrong while analysing this game."))
        return
    try:
        await send_report(context, chat_id, report, game_header(game), game["url"] if game["url"].startswith("http") else "",
                          game=game, username=get_username(game["user_id"]))
    except Exception:       # keep the status message, so the user is never left with nothing
        log.exception("Could not send the report")
        await quiet(status.edit_text("⚠️ The analysis is saved, but I couldn't send the report. Tap the game again."))
        return
    await quiet(status.delete())


async def batch_job(context, chat_id, user_id, games, status):
    done = 0
    try:
        for index, game in enumerate(games, 1):
            if context.user_data.get("stop"):
                break
            if game["id"] in ACTIVE_GAMES:      # being analysed on its own right now
                continue
            await quiet(status.edit_text(f"🔍 Analysing game {index} of {len(games)} (vs {game['opponent']})…\n/stop to cancel"))
            ACTIVE_GAMES.add(game["id"])
            try:
                report = await analyse_game(game["pgn"], game["color"],
                                            ratings=(game["user_rating"], game["opp_rating"]))
            except UnusableGame:
                with conn:      # skip games that can't be analysed, don't try them again
                    conn.execute("UPDATE games SET analyzed = 2 WHERE id = ?", (game["id"],))
                continue
            except EngineError as exc:
                await quiet(status.edit_text(f"⚠️ {exc}"))
                return
            finally:
                ACTIVE_GAMES.discard(game["id"])
            save_analysis(game["id"], report)
            done += 1
        await quiet(status.edit_text(f"✅ Analysed {done} game{'s' if done != 1 else ''}. "
                                     "See /stats for your accuracy by phase, or /games to open a report."))
    except Exception:
        log.exception("Batch failed")
        await quiet(status.edit_text(f"⚠️ Something went wrong after {done} games."))
    finally:
        context.user_data["batch"] = False
        context.user_data["stop"] = False


# ---------- alerts: a message when a new game has finished ----------
# People who sent /alerts on are looked at in turn every ALERTS_EVERY_MIN minutes. For each one the bot
# asks Chess.com for the current month of games, passing the ETag it got last time. Usually nothing has
# changed and the answer is an empty 304, so a sweep costs one tiny request per person. When there is a
# new game, the newest one is analysed (through the same queue as everything else) and one message goes out.

ALERTS_BUSY = False         # a sweep is running; the next one waits for its turn instead of piling up


def alerts_interval():
    """Seconds between two sweeps: ALERTS_EVERY_MIN, kept between 15 and 30 minutes."""
    return max(15, min(30, ALERTS_EVERY_MIN)) * 60


def alerts_on(user_id):
    row = conn.execute("SELECT alerts_enabled FROM users WHERE user_id = ?", (user_id,)).fetchone()
    return bool(row and row["alerts_enabled"])


def set_alerts(user_id, on):
    """Turn alerts on or off. Either way the count starts from now: games that finished earlier are never announced."""
    with conn:
        conn.execute("UPDATE users SET alerts_enabled = ?, last_notified_end = ? WHERE user_id = ?",
                     (1 if on else 0, int(time.time()), user_id))
        conn.execute("DELETE FROM etags WHERE user_id = ?", (user_id,))


def month_urls(username, now=None):
    """The Chess.com lists that can hold a game that has just finished: this month's (months are counted
    in UTC), and on the 1st also last month's, for a game that ended shortly before midnight."""
    now = now or datetime.now(timezone.utc)
    urls = [f"{API}/player/{username.lower()}/games/{now:%Y/%m}"]
    if now.day == 1:
        before = now.replace(day=1) - timedelta(days=1)
        urls.insert(0, f"{API}/player/{username.lower()}/games/{before:%Y/%m}")
    return urls


async def send_alert(context, user_id, game, report, more):
    """One message about a finished game, with a button that opens its turning point in the web app."""
    view = await asyncio.to_thread(report_view, report, game["pgn"], game["color"], game["result"])
    username = get_username(user_id)
    lines = ["🔔 <b>New game analysed</b>", game_header(game), "",
             f"🎯 Accuracy: you <b>{view['acc']:.0f}%</b> · opponent {view['opp_acc']:.0f}%"]
    if rating_line(view.get("est")):
        lines.append(rating_line(view.get("est")))
    worst = turning_point(view)
    if worst:
        lines.append(f"Turning point: {MARK[worst['kind']]} <b>{esc(worst['label'])}{SIGN[worst['kind']]}</b>"
                     f" · {worst['eval_before']} → {worst['eval_after']}")
        button = webapp_button("🎯 Review Turning Point", user_id, user=username,
                               token=deep_link_token(game, worst["ply"] + 1))
    else:
        lines.append("✅ No blunders or mistakes from you.")
        button = webapp_button("📱 Open the review in the app", user_id, user=username, token=deep_link_token(game))
    if more:
        lines += ["", f"{more} more new game{'s' if more != 1 else ''}: /games"]
    lines += ["", "Turn these messages off with /alerts off"]
    rows = [[button]] if button else []
    rows.append([InlineKeyboardButton("📊 Full report here", callback_data=f"an:{game['id']}")])
    await context.bot.send_message(user_id, "\n".join(lines), parse_mode=ParseMode.HTML,
                                   disable_web_page_preview=True, reply_markup=InlineKeyboardMarkup(rows))


async def check_user(context, client, row):
    """Look for games one person finished since the last look, and announce the newest. Returns True if a
    message was sent. If anything fails on the way, nothing is marked as seen, so the next sweep tries again."""
    user_id, username, seen = row["user_id"], row["username"], row["last_notified_end"]
    urls, fresh, found = month_urls(username), {}, []
    for url in urls:
        old = conn.execute("SELECT etag FROM etags WHERE user_id = ? AND url = ?", (user_id, url)).fetchone()
        try:
            data, etag = await api_fetch(client, url, old["etag"] if old else "")
        except ChessComError as exc:
            log.info("Alerts: Chess.com gave no answer for one user (%s)", exc)
            return False
        if data is None:        # 304: this month has not changed since the last look
            continue
        fresh[url] = etag
        found += [g for g in data.get("games") or [] if isinstance(g, dict) and int(g.get("end_time") or 0) > seen]
    async with user_lock(user_id):
        now = conn.execute("SELECT username, alerts_enabled FROM users WHERE user_id = ?", (user_id,)).fetchone()
        if not now or not now["alerts_enabled"] or now["username"].lower() != username.lower():
            return False        # switched off, or another username was set, while Chess.com was answering
        with conn:
            for g in found:
                store_game(user_id, username, g)
    unseen = conn.execute("SELECT * FROM games WHERE user_id = ? AND end_time > ? ORDER BY end_time DESC",
                          (user_id, seen)).fetchall()
    sent = False
    if unseen:
        game = unseen[0]
        if game["analyzed"] == 1 and game["report"]:
            report = json.loads(game["report"])
        elif game["analyzed"] == 2:     # known to be a game that can't be analysed
            report = None
        else:
            if claim_job(user_id, game["id"]):      # this game is being analysed right now, or the person's queue is full
                return False
            try:
                report = await analyse_game(game["pgn"], game["color"], ratings=(game["user_rating"], game["opp_rating"]))
                save_analysis(game["id"], report)
            except UnusableGame:
                with conn:
                    conn.execute("UPDATE games SET analyzed = 2 WHERE id = ?", (game["id"],))
                report = None
            except EngineError as exc:
                log.warning("Alerts: the engine failed (%s)", exc)
                return False
            finally:
                release_job(user_id, game["id"])
        if report:
            await send_alert(context, user_id, game, report, len(unseen) - 1)
            sent = True
    with conn:
        if unseen:
            conn.execute("UPDATE users SET last_notified_end = ? WHERE user_id = ? AND last_notified_end < ?",
                         (unseen[0]["end_time"], user_id, unseen[0]["end_time"]))
        for url, etag in fresh.items():
            if etag:
                conn.execute("INSERT OR REPLACE INTO etags (user_id, url, etag) VALUES (?, ?, ?)", (user_id, url, etag))
        marks = ",".join("?" * len(urls))
        conn.execute(f"DELETE FROM etags WHERE user_id = ? AND url NOT IN ({marks})", (user_id, *urls))
    return sent


async def alerts_sweep(context):
    """Run by the timer: one pass over everyone who has alerts on. Returns how many messages went out."""
    global ALERTS_BUSY
    if ALERTS_BUSY:
        return 0
    ALERTS_BUSY = True
    sent = 0
    try:
        rows = conn.execute("SELECT user_id, username, last_notified_end FROM users "
                            "WHERE alerts_enabled = 1 AND username != ''").fetchall()
        rows = [row for row in rows if not ALLOWED_IDS or row["user_id"] in ALLOWED_IDS]
        if not rows:
            return 0
        async with httpx.AsyncClient(headers=HEADERS, timeout=30, follow_redirects=True) as client:
            for row in rows:
                try:
                    sent += bool(await check_user(context, client, row))
                except Forbidden:       # this person blocked the bot: stop writing to them
                    set_alerts(row["user_id"], False)
                    log.info("Alerts turned off for a user who blocked the bot")
                except Exception:
                    log.exception("Alerts: the check failed for one user")
    finally:
        ALERTS_BUSY = False
    return sent


# ---------- handlers ----------

HELP = (
    "<b>What I can do</b>\n"
    "/games — your latest games, tap one to analyse it\n"
    "/last — analyse your most recent game\n"
    "/batch 10 — analyse your last 10 games in the background\n"
    "/openings — win rate by opening\n"
    "/stats — results, accuracy by phase, where you blunder\n"
    "/alerts on — a message with the turning point after each new game\n"
    "/user name — change the Chess.com username\n\n"
    "You can also paste a PGN or send a .pgn file to analyse any game."
)


def allowed(update):
    return not ALLOWED_IDS or update.effective_user.id in ALLOWED_IDS


def guarded(handler):
    async def wrapper(update: Update, context: ContextTypes.DEFAULT_TYPE):
        if not allowed(update):
            if update.callback_query:
                await update.callback_query.answer("This bot is private.", show_alert=True)
            else:
                await update.effective_message.reply_text(
                    f"🔒 This bot is private. Your Telegram ID is {update.effective_user.id}.")
            return
        await handler(update, context)
    return wrapper


async def need_username(update):
    """Return the user's Chess.com username, or ask for it and return ''."""
    username = get_username(update.effective_user.id)
    if not username:
        await update.effective_message.reply_text("First send me your Chess.com username (just the name).")
    return username


async def refresh(update, context, username):
    """Fetch new games; tell the user if Chess.com fails. Returns False on failure with no games stored."""
    user_id = update.effective_user.id
    await context.bot.send_chat_action(update.effective_chat.id, ChatAction.TYPING)
    try:
        async with user_lock(user_id):
            await sync_games(user_id, username)
    except ChessComError as exc:
        have = conn.execute("SELECT 1 FROM games WHERE user_id = ? LIMIT 1", (user_id,)).fetchone()
        await update.effective_message.reply_text(f"⚠️ {exc}" + ("\nShowing the games I already have." if have else ""))
        return bool(have)
    return True


async def set_username(update, context, name):
    msg = update.effective_message
    name = name.strip().lstrip("@")
    if not re.fullmatch(r"[A-Za-z0-9_-]{3,30}", name):
        await msg.reply_text("That doesn't look like a Chess.com username. Send just the name, for example: hikaru")
        return
    user_id = update.effective_user.id
    status = await msg.reply_text(f"⏳ Loading {name}'s games from Chess.com…")
    async with user_lock(user_id):
        old = get_username(user_id)
        same = old.lower() == name.lower()
        months = []
        try:
            if same:        # the same account: keep the games and their analyses, just fetch what is new
                await sync_games(user_id, name)
            else:           # download everything first; nothing stored is touched until that has worked
                months = [month async for month in fetch_months(name)]
        except ChessComError as exc:
            kept = f"\nNothing was changed: your games for {old} are still here." if old and not same else ""
            await quiet(status.edit_text(f"⚠️ {exc}{kept}"))
            return
        with conn:          # one transaction: the old games go and the new ones arrive together, or not at all
            if not same:    # a new username means a fresh start
                conn.execute("DELETE FROM games WHERE user_id = ?", (user_id,))
                conn.execute("DELETE FROM archives WHERE user_id = ?", (user_id,))
                for url, games in months:
                    store_month(user_id, name, url, games)
            conn.execute("INSERT INTO users (user_id, username) VALUES (?, ?) "
                         "ON CONFLICT(user_id) DO UPDATE SET username = excluded.username", (user_id, name))
            if not same:    # alerts start counting from now for the new account
                conn.execute("UPDATE users SET last_notified_end = ? WHERE user_id = ?", (int(time.time()), user_id))
                conn.execute("DELETE FROM etags WHERE user_id = ?", (user_id,))
    total = conn.execute("SELECT COUNT(*) FROM games WHERE user_id = ?", (user_id,)).fetchone()[0]
    await status.edit_text(
        f"✅ Username set to <b>{esc(name)}</b>. I loaded {total} games from the last {MONTHS_TO_IMPORT} months.\n\n" + HELP,
        parse_mode=ParseMode.HTML)


@guarded
async def cmd_start(update, context):
    username = get_username(update.effective_user.id)
    text = "♟ Hi! I analyse your Chess.com games with the Stockfish engine.\n\n"
    if username:
        text += f"Chess.com username: <b>{esc(username)}</b>\n\n" + HELP
    else:
        text += "To begin, send me your <b>Chess.com username</b>."
    if not find_stockfish():
        text += "\n\n⚠️ Stockfish isn't installed yet, so I can't analyse games. See the top of bot.py."
    button = webapp_button("📱 Open the app", update.effective_chat.id, user=username)
    await update.effective_message.reply_text(text, parse_mode=ParseMode.HTML, reply_markup=one_button(button))


@guarded
async def cmd_user(update, context):
    if context.args:
        await set_username(update, context, context.args[0])
    else:
        current = get_username(update.effective_user.id)
        await update.effective_message.reply_text(
            (f"Current Chess.com username: {current}\n" if current else "") + "To change it: /user yourname")


@guarded
async def cmd_alerts(update, context):
    username = await need_username(update)
    if not username:
        return
    user_id = update.effective_user.id
    choice = context.args[0].lower() if context.args else ""
    every = alerts_interval() // 60
    if choice == "on":
        if getattr(context, "job_queue", None) is None:
            await update.effective_message.reply_text(
                "⚠️ Alerts can't run on this installation: the timer is missing. "
                'Whoever runs the bot needs: pip install "python-telegram-bot[job-queue]"')
            return
        set_alerts(user_id, True)
        text = (f"🔔 Alerts are on. About every {every} minutes I look for finished games of {username}. "
                "When there is a new one I analyse it and send you its turning point.\n"
                "Turn them off with /alerts off")
    elif choice == "off":
        set_alerts(user_id, False)
        text = "🔕 Alerts are off. Turn them on again with /alerts on"
    elif choice:
        text = "Use /alerts on or /alerts off."
    elif alerts_on(user_id):
        text = (f"🔔 Alerts are on: about every {every} minutes I look for new games of {username}.\n"
                "Turn them off with /alerts off")
    else:
        text = ("🔕 Alerts are off.\nWith /alerts on I look for your finished games and send you the turning "
                "point of each new one.")
    await update.effective_message.reply_text(text)


def games_keyboard(user_id, chat_id=1):
    rows = []
    for g in conn.execute("SELECT * FROM games WHERE user_id = ? ORDER BY end_time DESC LIMIT 8", (user_id,)):
        icon = {"win": "✅", "draw": "➖", "loss": "❌"}[g["result"]]
        when = datetime.fromtimestamp(g["end_time"]).strftime("%d.%m")
        done = " 📊" if g["analyzed"] == 1 else ""
        rows.append([InlineKeyboardButton(
            f"{icon} vs {g['opponent'][:14]} · {g['time_class']} · {when}{done}", callback_data=f"an:{g['id']}")])
    button = webapp_button("📱 Open the app", chat_id, user=get_username(user_id)) if rows else None
    if button:
        rows.append([button])
    return InlineKeyboardMarkup(rows) if rows else None


@guarded
async def cmd_games(update, context):
    username = await need_username(update)
    if not username or not await refresh(update, context, username):
        return
    markup = games_keyboard(update.effective_user.id, update.effective_chat.id)
    if not markup:
        await update.effective_message.reply_text(f"I found no games for {username} in the last {MONTHS_TO_IMPORT} months.")
        return
    await update.effective_message.reply_text("Your latest games. Tap one to analyse it (📊 = already analysed):",
                                              reply_markup=markup)


async def start_analysis(update, context, game):
    user_id, chat_id, game_id = update.effective_user.id, update.effective_chat.id, game["id"]
    reason = claim_job(user_id, game_id)        # one analysis per game, and a limit per person
    if reason:
        await update.effective_message.reply_text(reason)
        return
    try:
        status = await update.effective_message.reply_text(f"🔍 Analysing your game vs {game['opponent']}…")
    except Exception:
        release_job(user_id, game_id)
        raise

    async def job():
        try:
            await analyse_and_send(context, chat_id, game, status)
        finally:
            release_job(user_id, game_id)

    context.application.create_task(job())


@guarded
async def cmd_last(update, context):
    username = await need_username(update)
    if not username or not await refresh(update, context, username):
        return
    game = conn.execute("SELECT * FROM games WHERE user_id = ? ORDER BY end_time DESC LIMIT 1",
                        (update.effective_user.id,)).fetchone()
    if not game:
        await update.effective_message.reply_text("I found no games to analyse.")
        return
    await start_analysis(update, context, game)


def plain_number(text):
    """True for '12'. False for '', '-3', '1.5' and for look-alike digits such as '²' that int() rejects."""
    return bool(text) and text.isascii() and text.isdigit()


def batch_count(args):
    """How many games /batch should analyse: the number given (1 to 50), or 10."""
    count = int(args[0][:6]) if args and plain_number(args[0]) else 10
    return max(1, min(count, 50))


@guarded
async def cmd_batch(update, context):
    username = await need_username(update)
    if not username:
        return
    if context.user_data.get("batch"):
        await update.effective_message.reply_text("A batch is already running. /stop cancels it.")
        return
    count = batch_count(context.args)
    # Claim the batch before the first wait: commands now run side by side, and two /batch must not both start.
    context.user_data["batch"], context.user_data["stop"] = True, False
    started = False
    try:
        if not await refresh(update, context, username):
            return
        games = conn.execute("SELECT * FROM games WHERE user_id = ? AND analyzed = 0 ORDER BY end_time DESC LIMIT ?",
                             (update.effective_user.id, count)).fetchall()
        if not games:
            await update.effective_message.reply_text("All your recent games are already analysed. See /stats.")
            return
        status = await update.effective_message.reply_text(f"🔍 Starting to analyse {len(games)} games…")
        context.application.create_task(
            batch_job(context, update.effective_chat.id, update.effective_user.id, games, status))
        started = True
    finally:
        if not started:
            context.user_data["batch"] = False


@guarded
async def cmd_stop(update, context):
    if context.user_data.get("batch"):
        context.user_data["stop"] = True
        await update.effective_message.reply_text("Stopping after the current game…")
    else:
        await update.effective_message.reply_text("Nothing is running.")


def pct(part, whole):
    return f"{round(part / whole * 100)}%" if whole else "–"


@guarded
async def cmd_openings(update, context):
    username = await need_username(update)
    if not username or not await refresh(update, context, username):
        return
    user_id = update.effective_user.id
    lines = [f"📖 <b>Your openings</b> (last {MONTHS_TO_IMPORT} months)"]
    for color, title in (("white", "⬜ As White"), ("black", "⬛ As Black")):
        rows = conn.execute(
            "SELECT family, COUNT(*) AS n, SUM(result='win') AS w, SUM(result='draw') AS d, SUM(result='loss') AS l "
            "FROM games WHERE user_id = ? AND color = ? GROUP BY family ORDER BY n DESC", (user_id, color)).fetchall()
        if not rows:
            continue
        lines += ["", f"<b>{title}</b>"]
        for r in rows[:8]:
            lines.append(f"• {esc(r['family'])} — {r['n']} game{'s' if r['n'] != 1 else ''} · "
                         f"<b>{pct(r['w'] + r['d'] / 2, r['n'])}</b> score ({r['w']}W {r['d']}D {r['l']}L)")
        solid = [r for r in rows if r["n"] >= 5]
        if len(solid) >= 2:
            score = lambda r: (r["w"] + 0.5 * r["d"]) / r["n"]
            best, worst = max(solid, key=score), min(solid, key=score)
            if best["family"] != worst["family"]:
                lines.append(f"👍 Best: {esc(best['family'])} ({pct(best['w'] + best['d'] / 2, best['n'])}) · "
                             f"👎 Worst: {esc(worst['family'])} ({pct(worst['w'] + worst['d'] / 2, worst['n'])})")
    if len(lines) == 1:
        lines.append("\nNo games found yet.")
    else:
        lines.append("\nScore counts a win as 1 and a draw as ½, so 50% means you break even.")
    await update.effective_message.reply_text("\n".join(lines), parse_mode=ParseMode.HTML)


@guarded
async def cmd_stats(update, context):
    username = await need_username(update)
    if not username or not await refresh(update, context, username):
        return
    uid = update.effective_user.id
    one = lambda sql, *args: conn.execute(sql, (uid, *args)).fetchone()
    total = one("SELECT COUNT(*) AS n, SUM(result='win') AS w, SUM(result='draw') AS d, SUM(result='loss') AS l "
                "FROM games WHERE user_id = ?")
    if not total["n"]:
        await update.effective_message.reply_text("No games found yet.")
        return
    lines = [f"📊 <b>{esc(username)}</b> · last {MONTHS_TO_IMPORT} months", "",
             f"Games: {total['n']} · <b>{pct(total['w'], total['n'])}</b> wins ({total['w']}W {total['d']}D {total['l']}L)"]
    for color, name in (("white", "As White"), ("black", "As Black")):
        r = one("SELECT COUNT(*) AS n, SUM(result='win') AS w FROM games WHERE user_id = ? AND color = ?", color)
        if r["n"]:
            lines.append(f"{name}: {pct(r['w'], r['n'])} wins in {r['n']} games")
    for r in conn.execute("SELECT time_class, COUNT(*) AS n, SUM(result='win') AS w FROM games WHERE user_id = ? "
                          "GROUP BY time_class ORDER BY n DESC", (uid,)):
        lines.append(f"{r['time_class'].title()}: {pct(r['w'], r['n'])} wins in {r['n']} games")

    losses = conn.execute("SELECT result_code, COUNT(*) AS n FROM games WHERE user_id = ? AND result = 'loss' "
                          "GROUP BY result_code ORDER BY n DESC", (uid,)).fetchall()
    if losses:
        names = {"checkmated": "checkmated", "timeout": "lost on time", "resigned": "resigned", "abandoned": "abandoned"}
        parts = [f"{names.get(r['result_code'], r['result_code'])} {pct(r['n'], total['l'])}" for r in losses[:4]]
        lines += ["", "How your losses end: " + ", ".join(parts)]

    a = one("SELECT COUNT(*) AS n, AVG(acc) AS acc, AVG(acc_open) AS o, AVG(acc_mid) AS m, AVG(acc_end) AS e, "
            "AVG(n_blunder) AS b, AVG(n_mistake) AS mi, SUM(bl_open) AS bo, SUM(bl_mid) AS bm, SUM(bl_end) AS be "
            "FROM games WHERE user_id = ? AND analyzed = 1")
    lines.append("")
    if not a["n"]:
        lines.append("🔍 No games analysed yet. Run /batch 10 to see your accuracy in the opening, middlegame and endgame.")
    else:
        lines.append(f"🔍 <b>From {a['n']} analysed game{'s' if a['n'] != 1 else ''}</b>")
        lines.append(f"Average accuracy: {a['acc']:.0f}%")
        phase_acc = {}
        for key, name, value in (("open", "Opening", a["o"]), ("mid", "Middlegame", a["m"]), ("end", "Endgame", a["e"])):
            if value is not None:
                phase_acc[name] = value
                lines.append(f"• {name}: <b>{value:.0f}%</b> {grade_word(value)}")
        lines.append(f"Per game: {a['b']:.1f} blunders, {a['mi']:.1f} mistakes")
        blunders = (a["bo"] or 0) + (a["bm"] or 0) + (a["be"] or 0)
        if blunders:
            lines.append(f"Where you blunder: opening {pct(a['bo'] or 0, blunders)}, "
                         f"middlegame {pct(a['bm'] or 0, blunders)}, endgame {pct(a['be'] or 0, blunders)}")
        if len(phase_acc) >= 2:
            weakest = min(phase_acc, key=phase_acc.get)
            tip = {
                "Opening": "learn the main ideas of the openings you play most (see /openings) and develop all your pieces before attacking.",
                "Middlegame": "before every move, check what your opponent's last move threatens, and do tactics puzzles regularly.",
                "Endgame": "practise basic endgames: king and pawn, rook endgames, and bringing your king to the centre.",
            }[weakest]
            lines += ["", f"💡 Your weakest phase is the <b>{weakest.lower()}</b>. To improve: {tip}"]
        if a["n"] < 10:
            lines.append("\nWith only a few analysed games these numbers jump around. /batch 20 gives a steadier picture.")
    timeouts = sum(r["n"] for r in losses if r["result_code"] == "timeout")
    if total["l"] >= 8 and timeouts / total["l"] >= 0.3:
        lines.append("⏱ Many of your losses are on time. Try a slower time control or move faster in the opening.")
    await update.effective_message.reply_text("\n".join(lines), parse_mode=ParseMode.HTML)


# ---------- pasted PGN / files ----------

def looks_like_pgn(text):
    return "[Event" in text or bool(re.search(r"(^|\s)1\.\s*[a-hNBRQKO]", text))


async def handle_pgn(update, context, text):
    try:
        game, _ = await asyncio.to_thread(read_pgn, text)       # off the event loop: big files are slow to read
    except UnusableGame as exc:
        await update.effective_message.reply_text(f"⚠️ {exc} Send one full game as PGN.")
        return
    white, black = game.headers.get("White", "?"), game.headers.get("Black", "?")
    context.user_data["pgn"] = {"text": text, "white": white, "black": black, "result": game.headers.get("Result", "*")}
    username = get_username(update.effective_user.id).lower()
    if username and username == white.lower():
        await run_pgn(update, context, "white")
    elif username and username == black.lower():
        await run_pgn(update, context, "black")
    else:
        await update.effective_message.reply_text(
            "Which side were you?", reply_markup=InlineKeyboardMarkup([[
                InlineKeyboardButton(f"⬜ White ({white[:15]})", callback_data="side:white"),
                InlineKeyboardButton(f"⬛ Black ({black[:15]})", callback_data="side:black")]]))


async def run_pgn(update, context, color):
    saved = context.user_data.pop("pgn", None)
    if not isinstance(saved, dict):
        await update.effective_message.reply_text("Send the PGN again.")
        return
    text, outcome = saved["text"], saved["result"]
    result = ("draw" if outcome == "1/2-1/2" else
              "win" if (outcome == "1-0") == (color == "white") and outcome in ("1-0", "0-1") else
              "loss" if outcome in ("1-0", "0-1") else "")
    icon = {"win": "✅ Won", "draw": "➖ Draw", "loss": "❌ Lost", "": ""}[result]
    header = (f"♟ <b>{esc(saved['white'])} vs {esc(saved['black'])}</b>\n"
              f"You played {'White' if color == 'white' else 'Black'}{' · ' + icon if icon else ''}")
    user_id, chat_id = update.effective_user.id, update.effective_chat.id
    reason = claim_job(user_id)
    if reason:
        await update.effective_message.reply_text(reason)
        return
    try:
        status = await update.effective_message.reply_text("🔍 Analysing the game…")
    except Exception:
        release_job(user_id)
        raise

    async def job():
        try:
            report = await analyse_game(text, color)
        except EngineError as exc:
            await quiet(status.edit_text(f"⚠️ {exc}"))
            return
        except Exception:
            log.exception("PGN analysis failed")
            await quiet(status.edit_text("⚠️ Something went wrong while analysing this game."))
            return
        finally:
            release_job(user_id)
        try:
            await send_report(context, chat_id, report, header, pgn=text, color=color, result=result)
        except Exception:       # keep the status message, so the user is never left with nothing
            log.exception("Could not send the report")
            await quiet(status.edit_text("⚠️ I analysed the game but couldn't send the report. Send the PGN again."))
            return
        await quiet(status.delete())

    context.application.create_task(job())


@guarded
async def on_text(update, context):
    text = (update.effective_message.text or "").strip()
    if looks_like_pgn(text):
        await handle_pgn(update, context, text)
    elif not get_username(update.effective_user.id) and " " not in text:
        await set_username(update, context, text)
    else:
        await update.effective_message.reply_text(HELP, parse_mode=ParseMode.HTML)


@guarded
async def on_document(update, context):
    doc = update.effective_message.document
    too_big = "Send a .pgn file with one game (up to 2 MB)."
    if not (doc.file_name or "").lower().endswith((".pgn", ".txt")) or (doc.file_size or 0) > MAX_PGN_BYTES:
        await update.effective_message.reply_text(too_big)
        return
    data = await (await context.bot.get_file(doc.file_id)).download_as_bytearray()
    if len(data) > MAX_PGN_BYTES:       # Telegram does not always tell the size in advance
        await update.effective_message.reply_text(too_big)
        return
    await handle_pgn(update, context, bytes(data).decode("utf-8", errors="ignore"))


@guarded
async def on_button(update, context):
    query = update.callback_query
    action, _, arg = query.data.partition(":")
    await query.answer()
    if action == "an":
        if not plain_number(arg) or len(arg) > 12:      # button data can be forged: never trust it to be a number
            return
        game = conn.execute("SELECT * FROM games WHERE id = ? AND user_id = ?",
                            (int(arg), update.effective_user.id)).fetchone()
        if game:
            await start_analysis(update, context, game)
    elif action == "side" and arg in ("white", "black"):
        await query.edit_message_reply_markup(None)
        await run_pgn(update, context, arg)


# ---------- start-up ----------

async def on_error(update, context):
    if isinstance(context.error, NetworkError):
        log.warning("Network problem, retrying: %s", context.error)
    else:
        log.error("Error while handling an update", exc_info=context.error)


async def post_init(app: Application):
    await app.bot.set_my_commands([
        BotCommand("games", "Latest games, tap to analyse"),
        BotCommand("last", "Analyse my most recent game"),
        BotCommand("batch", "Analyse my last 10 games"),
        BotCommand("openings", "Win rate by opening"),
        BotCommand("stats", "Accuracy by phase and results"),
        BotCommand("alerts", "Messages about new games: on / off"),
        BotCommand("user", "Change Chess.com username"),
        BotCommand("stop", "Cancel a running batch"),
        BotCommand("help", "What I can do"),
    ])


async def post_shutdown(app: Application):
    await drop_engine()


def build_app(token):
    # concurrent_updates: one person's slow Chess.com download no longer makes everyone else wait.
    app = (Application.builder().token(token).concurrent_updates(True)
           .post_init(post_init).post_shutdown(post_shutdown).build())
    private = filters.ChatType.PRIVATE
    app.add_handler(CommandHandler(["start", "help"], cmd_start, filters=private))
    app.add_handler(CommandHandler("user", cmd_user, filters=private))
    app.add_handler(CommandHandler("games", cmd_games, filters=private))
    app.add_handler(CommandHandler(["last", "analyze", "analyse"], cmd_last, filters=private))
    app.add_handler(CommandHandler("batch", cmd_batch, filters=private))
    app.add_handler(CommandHandler("stop", cmd_stop, filters=private))
    app.add_handler(CommandHandler("openings", cmd_openings, filters=private))
    app.add_handler(CommandHandler("stats", cmd_stats, filters=private))
    app.add_handler(CommandHandler("alerts", cmd_alerts, filters=private))
    if app.job_queue:       # the timer behind /alerts
        app.job_queue.run_repeating(alerts_sweep, interval=alerts_interval(), first=120, name="alerts")
    else:
        log.warning('No timer available, so /alerts is off. Install it with: pip install "python-telegram-bot[job-queue]"')
    app.add_handler(CallbackQueryHandler(on_button))
    app.add_handler(MessageHandler(filters.Document.ALL & private & filters.UpdateType.MESSAGE, on_document))
    app.add_handler(MessageHandler(filters.TEXT & ~filters.COMMAND & private & filters.UpdateType.MESSAGE, on_text))
    app.add_error_handler(on_error)
    return app


if __name__ == "__main__":
    token_file = BASE_DIR / "token.txt"
    token = os.environ.get("BOT_TOKEN", "").strip() or (token_file.read_text(encoding="utf-8").strip() if token_file.exists() else "")
    if not token:
        raise SystemExit("No bot token found.\nSet BOT_TOKEN (see .env.example), or create a file named token.txt "
                         "next to bot.py and paste the token from @BotFather into it.")
    if BOT_APP_LINK and not app_link():
        log.warning("BOT_APP_LINK is not a https://t.me/<bot>/<app> link, so it is ignored.")
    if not find_stockfish():        # also remembers where Stockfish is, so commands don't search the disk again
        log.warning("Stockfish not found: put the stockfish .exe into this folder (see the top of this file).")
    application = build_app(token)
    log.info("Bot is running. Press Ctrl+C to stop.")
    application.run_polling()

"""Tests for the web app's analyser (the files under js/) and for its agreement with the bot.

The opening book is read straight out of the app's code and checked with python-chess.
The rest runs the app's own code under Node (tests/app_logic.js): no browser, no network and a
stand-in engine. Those tests are skipped when Node is not installed.

Run from the bot's folder:   python -m pytest tests -q
"""
import json
import random
import re
import shutil
import subprocess
from pathlib import Path

import chess
import chess.engine
import pytest

from test_bot_safety import bot, fresh, run  # noqa: F401

HERE = Path(__file__).resolve().parent
SITE = HERE.parent.parent                     # the folder the site is published from
INDEX = SITE / "index.html"
NODE = shutil.which("node")
needs_node = pytest.mark.skipif(NODE is None, reason="Node is not installed")

OPERA = ("1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 "
         "10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8#")


def site_scripts():
    """The app's script files in the order the page runs them, as js/manifest.js lists them."""
    text = (SITE / "js" / "manifest.js").read_text(encoding="utf-8")
    listed = re.search(r"var SITE_FILES = (\[.*?\]);", text, re.S)
    start = re.search(r'var SITE_START = "([^"]+)";', text)
    assert listed and start, "js/manifest.js does not list the site's files"
    return json.loads(listed.group(1)) + [start.group(1)]


def page():
    """The web app's whole source as one text: the page, its stylesheet, then its scripts in running order."""
    parts = [INDEX, SITE / "css" / "app.css"] + [SITE / "js" / name for name in site_scripts()]
    return "\n".join(part.read_text(encoding="utf-8") for part in parts)


def book_rows():
    """The opening book as written in the app's code: a list of (eco, name, [moves])."""
    block = re.search(r"var BOOK = \[(.*?)\n\];", page(), re.S)
    assert block, "var BOOK = [ ... ]; was not found in the app's code"
    rows = re.findall(r'"([^"\\]*)"', block.group(1))
    return [(eco, name, moves.split(" ")) for eco, name, moves in (row.split("|") for row in rows)]


def ask_page(job):
    """Run a job through the page's own code and return its answers."""
    done = subprocess.run([NODE, str(HERE / "app_logic.js"), str(SITE)], input=json.dumps(job).encode("utf-8"),
                          capture_output=True, timeout=180)
    assert done.returncode == 0, done.stderr.decode("utf-8", "replace")[-3000:]
    return json.loads(done.stdout.decode("utf-8"))


# ---------- the stand-in engine, the same one app_logic.js gives the page ----------

def score_of(board):
    text = " ".join(board.fen().split(" ")[:2])
    h = 7
    for ch in text:
        h = (h * 31 + ord(ch)) % 1000003
    return h % 601 - 300


class ScriptedEngine:
    """Score: a number worked out from the position alone, from White's side.
    Best move: the first legal move in alphabetical order."""
    def __init__(self):
        self.calls = 0

    async def analyse(self, board, limit, game=None):
        self.calls += 1
        best = chess.Move.from_uci(sorted(m.uci() for m in board.legal_moves)[0])
        return {"score": chess.engine.PovScore(chess.engine.Cp(score_of(board)), chess.WHITE), "pv": [best]}

    async def quit(self):
        pass


def random_game(seed, plies):
    """A legal game with moves picked by a seeded dice: the same game on every run."""
    dice, board, parts = random.Random(seed), chess.Board(), []
    while len(parts) < plies and not board.is_game_over(claim_draw=True):
        move = dice.choice(sorted(board.legal_moves, key=lambda m: m.uci()))
        parts.append((f"{board.fullmove_number}. " if board.turn == chess.WHITE else "") + board.san(move))
        board.push(move)
    return " ".join(parts)


def bot_report(monkeypatch, pgn, color, ratings=(0, 0)):
    monkeypatch.setattr(bot, "ENGINE", ScriptedEngine())
    return run(bot.analyse_game(pgn, color, ratings=ratings))


GAMES = [(OPERA, "white", 0, 0), (OPERA, "black", 1500, 1700)] + \
        [(random_game(seed, 70 + seed * 7), "white" if seed % 2 else "black", 1200 * (seed % 2), 0) for seed in range(1, 7)]


# ---------- the opening book ----------

def test_the_book_is_big_enough_and_well_formed():
    rows = book_rows()
    assert len(rows) >= 300
    for eco, name, moves in rows:
        assert re.fullmatch(r"[A-E]\d\d", eco), (eco, name)
        assert name.strip() == name and name, (eco, name)
        assert 1 <= len(moves) <= 24, (eco, name)


def test_every_book_line_is_legal_and_in_standard_notation():
    for eco, name, moves in book_rows():
        board = chess.Board()
        for san in moves:
            move = board.parse_san(san)                 # raises if the move is not legal here
            assert board.san(move) == san, f"{eco} {name}: {san} should be written {board.san(move)}"
            board.push(move)


def test_no_book_line_is_listed_twice():
    lines = [" ".join(moves) for _, _, moves in book_rows()]
    assert len(lines) == len(set(lines))


def test_the_book_covers_every_first_move_people_actually_play():
    firsts = {moves[0] for _, _, moves in book_rows()}
    assert {"e4", "d4", "c4", "Nf3", "g3", "b3", "f4", "Nc3", "b4"} <= firsts


def test_the_book_covers_the_main_openings_by_code():
    codes = {eco for eco, _, _ in book_rows()}
    for letter in "ABCDE":
        assert sum(code.startswith(letter) for code in codes) >= 20, letter


@needs_node
def test_book_matching_in_the_page():
    lines = {
        "ruy": "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7".split(),
        "ruy_then_odd": "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 h4".split(),
        "najdorf": "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6".split(),
        "qgd": "d4 d5 c4 e6".split(),
        "odd_at_once": "h4 a5".split(),
        "leaves_early": "e4 e5 Ke2".split(),
        "empty": [],
    }
    out = dict(zip(lines, ask_page({"book": list(lines.values())})["book"]))
    assert out["ruy"]["n"] == 10 and out["ruy"]["last"] and out["ruy"]["eco"].startswith("C")
    assert "Ruy Lopez" in out["ruy"]["name"]
    assert out["ruy_then_odd"]["n"] == 10 and not out["ruy_then_odd"]["last"] and out["ruy_then_odd"]["first"]
    assert out["najdorf"]["n"] == 10 and "Najdorf" in out["najdorf"]["name"] and out["najdorf"]["eco"] == "B90"
    assert out["qgd"]["n"] == 4 and "Queen's Gambit Declined" in out["qgd"]["name"]
    assert out["odd_at_once"] == {"n": 0, "eco": "", "name": "", "last": False, "first": False}
    assert out["leaves_early"]["n"] == 2 and not out["leaves_early"]["last"]
    assert out["empty"]["n"] == 0


@needs_node
def test_the_page_follows_every_book_line_to_its_end_and_names_it():
    rows = book_rows()
    out = ask_page({"book": [moves for _, _, moves in rows]})
    assert out["bookSize"] == len(rows)
    for (eco, name, moves), got in zip(rows, out["book"]):
        assert got["n"] == len(moves) and got["last"], (eco, name)
        assert got["eco"] == eco and got["name"] == name, (eco, name, got)


@needs_node
def test_book_moves_are_classed_as_book_and_bad_moves_keep_their_class():
    ruy = "e4 e5 Nf3 Nc6 Bb5 a6".split()
    out = ask_page({"moveClass": [[ruy, "ssssss", 3], [ruy, "sssbss", 3], [ruy + ["h4"], "sssssss", 6],
                                  [ruy + ["h4"], "ssssssf", 6], [ruy + ["h4"], "ssssssx", 6], [["e4", "e5", "Qh5", "Ke7", "Qxe5#"], "sssbs", 4]],
                    "kindOf": ["b", "m", "i", "x", "f", "s", "g", "r", "-"]})
    assert out["moveClass"] == ["book", "blunder", "best", "forced", "miss", "mate"]
    assert out["kindOf"] == ["blunder", "mistake", "inaccuracy", "miss", "", "", "", "", ""]


# ---------- Miss and Forced: one rule in two places ----------

CASES = [
    # drop, best, missed_mate, legal, gift, was, after, before
    # the bands: under 2 excellent, under 7 good, under 10 inaccuracy, under 20 mistake
    (0, True, False, 20, False, 0, 50, 50),          # best
    (0, False, False, 20, False, 0, 50, 50),         # excellent: not the first choice, but nothing lost
    (1.9, False, False, 20, False, 0, 50, 51.9),     # excellent
    (2, False, False, 20, False, 0, 50, 52),         # good
    (6.9, False, False, 20, False, 0, 50, 56.9),     # good
    (7, False, False, 20, False, 0, 50, 57),         # inaccuracy
    (10, False, False, 20, False, 0, 50, 60),        # mistake
    (15, False, False, 20, False, 0, 50, 65),        # mistake
    (19.9, False, False, 20, False, 0, 50, 69.9),    # mistake
    (20, False, False, 20, False, 0, 50, 70),        # blunder
    (2, False, True, 20, False, 0, 90, 100),         # a missed mate is at least a mistake
    (40, False, False, 1, False, 0, 10, 50),         # forced: only one legal move, whatever the engine says
    (0, True, False, 1, False, 0, 50, 50),           # forced
    # miss, one way: their slip handed you a winning position, and you gave it back (however far)
    (30, False, False, 20, True, 50, 60, 90),
    (30, False, False, 20, True, 50, 45, 75),
    (12, False, False, 20, True, 50, 70, 82),
    (2, False, True, 20, True, 40, 90, 100),         # a missed mate after their slip
    (72, False, False, 30, True, 39, 18, 90),        # 15. Nd6+ in the game the rule was checked against
    (30, False, False, 20, True, 50, 35, 65),        # 65 is winning
    # miss, the other way: they slipped, and your own slip straight after lost 25 points at most
    (12, False, False, 20, True, 50, 43, 55),        # nothing was winning
    (25, False, False, 20, True, 75, 60, 85),        # you were winning before their slip as well; 25 is still a miss
    (12, False, False, 20, True, 80, 60, 72),
    (2, False, True, 20, True, 90, 98, 100),         # a mate they allowed and you missed, in a game you were winning anyway
    # not a miss: an ordinary mistake or blunder
    (30, False, False, 20, True, 50, 34.9, 64.9),    # too much lost, and the slip had not made it a winning position
    (36, False, False, 20, True, 8, 8, 44),          # the same, though you ended up no worse than before the slip
    (25.1, False, False, 20, True, 75, 59.9, 85),    # too much lost, and you were winning before their slip as well
    (72, False, False, 30, False, 0, 18, 90),        # nobody had slipped
    (7, False, False, 20, True, 50, 70, 77),         # an inaccuracy is never a miss
    (0, True, False, 20, True, 50, 90, 90),          # the best move is never a miss
    (30, False, False, 1, True, 50, 60, 90),         # forced wins over miss
]
EXPECTED = ["best", "excellent", "excellent", "", "", "inaccuracy", "mistake", "mistake", "mistake", "blunder", "mistake",
            "forced", "forced", "miss", "miss", "miss", "miss", "miss", "miss", "miss", "miss", "miss", "miss",
            "blunder", "blunder", "blunder", "blunder",
            "inaccuracy", "best", "forced"]

# Which earlier move is "the opponent's slip" that the move about to be judged can still answer: the classes
# of the moves so far, and the place of the slip in that list (-1: there is none).
SLIPS = [
    (["best", "blunder"], 1),                        # their last move
    (["miss"], 0),
    (["blunder", "best", "best"], -1),               # the move before that does not count: you have answered it already
    (["mistake", "excellent", ""], -1),
    (["blunder", "best", "forced"], -1),
    (["blunder", "inaccuracy", "best"], -1),
    (["blunder", "mistake", "best"], -1),
    (["blunder", "best", "mistake"], 2),             # their last move comes first
    (["best", "best", "best"], -1),
    (["blunder", "best", "best", "best", "best"], -1),      # too long ago
    (["inaccuracy"], -1),                            # an inaccuracy is not a slip
    ([], -1),
]


def test_classes_in_the_bot():
    got = [bot.classify_move(drop, best, mate, legal, gift=gift, was=was, after=after, before=before)
           for drop, best, mate, legal, gift, was, after, before in CASES]
    assert got == EXPECTED
    assert (bot.BLUNDER, bot.MISTAKE, bot.INACCURACY, bot.EXCELLENT) == (20, 10, 7, 2)      # the bands (see bot.py for why 7)
    for kinds, where in SLIPS:
        plies = [{"kind": kind, "before": 50} for kind in kinds]
        slip = bot.slip_before(plies, len(plies))
        assert next((k for k, p in enumerate(plies) if p is slip), -1) == where, kinds


@needs_node
def test_classes_in_the_page_match_the_bot():
    job = [{"drop": drop, "best": best, "missedMate": mate, "legal": legal, "gift": gift, "was": was, "after": after, "before": before}
           for drop, best, mate, legal, gift, was, after, before in CASES]
    out = ask_page({"classify": job, "slips": [{"kinds": kinds, "i": len(kinds)} for kinds, _ in SLIPS]})
    assert out["classify"] == EXPECTED
    assert out["slips"] == [where for _, where in SLIPS]
    assert (out["constants"]["BLUNDER"], out["constants"]["MISTAKE"], out["constants"]["INACCURACY"]) == \
        (bot.BLUNDER, bot.MISTAKE, bot.INACCURACY)
    assert (out["constants"]["EXCELLENT"], out["constants"]["WINNING"], out["constants"]["RULES"]) == \
        (bot.EXCELLENT, bot.WINNING, bot.RULES)
    for kind, letter in bot.KIND_CODE.items():
        assert out["constants"]["KIND_CODE"][kind] == letter
    assert {"miss", "forced", "excellent"} <= set(out["constants"]["MOVE_CLASS"])


def test_a_forced_move_and_a_miss_in_a_whole_game(monkeypatch):
    """16...Nxb8 in the Opera game is the only legal move, so it is Forced whatever the engine thinks of it."""
    report = bot_report(monkeypatch, OPERA, "black")
    assert report["kinds"][31] == "f"
    assert len(report["kinds"]) == 33 and len(report["wp"]) == 34
    assert report["wp"][-1] == 0                       # Black, the user here, has been mated


def test_a_miss_is_counted_and_listed_as_a_moment(monkeypatch):
    found = False
    for pgn, color, ur, opp in GAMES:
        report = bot_report(monkeypatch, pgn, color, (ur, opp))
        mine = report["kinds"][0 if color == "white" else 1::2]
        assert report["miss"] == mine.count("x")
        assert report["blunder"] == mine.count("b") and report["mistake"] == mine.count("m")
        assert [m["ply"] for m in report["moments"]] == [i for i, k in enumerate(report["kinds"])
                                                         if k in "bmx" and (i % 2 == 0) == (color == "white")]
        for m in report["moments"]:
            if m["kind"] == "miss":
                found = True
                assert report["kinds"][m["ply"] - 1] in "bmx"          # the opponent had just slipped
    assert found, "none of the test games has a miss; pick other seeds"


# ---------- estimated game rating ----------

RATINGS = [(None, 30, 0), (90, 7, 0), (90, 8, 0), (0, 30, 0), (30, 30, 0), (55, 30, 0), (66.7, 30, 0), (73.7, 30, 0),
           (82, 30, 0), (82, 30, 1500), (91.3, 40, 0), (95, 40, 2600), (99, 40, 0), (100, 40, 0), (100, 40, 3400),
           (120, 40, 0), (-5, 40, 0), (10, 40, 150), (87.5, 25, 900), (77.25, 12, 0)]


def test_estimated_rating_in_the_bot():
    got = [bot.est_rating(*args) for args in RATINGS]
    assert got[:3] == [None, None, 2100]
    assert got[3] == 100 and got[13] == 3000 and got[14] == 3150 and got[15] == 3000 and got[16] == 100
    assert got[8] == 1550 and got[9] == 1550
    assert all(r is None or (100 <= r <= 3200 and r % 50 == 0) for r in got)
    steps = [bot.est_rating(acc, 30) for acc in range(0, 101)]
    assert steps == sorted(steps)                      # more accurate never means a lower rating


@needs_node
def test_estimated_rating_in_the_page_matches_the_bot():
    grid = RATINGS + [(acc / 4, 30, rating) for acc in range(0, 401, 3) for rating in (0, 800, 2150)]
    out = ask_page({"est": [list(args) for args in grid]})
    assert out["est"] == [bot.est_rating(*args) for args in grid]
    assert [tuple(point) for point in out["constants"]["RATING_CURVE"]] == list(bot.RATING_CURVE)


# ---------- Report v2: the page and the bot agree ----------

TOP = {"v", "src", "rules", "wp", "kinds", "phases", "moments", "opp", "ph", "acc", "oppAcc", "blunder", "mistake", "inaccuracy", "miss",
       "great", "brilliant", "estRating"}
OPP_SAME = ("ply", "kind", "best", "bestSan", "line")      # what the page and the bot both say about an opponent's slip
MOMENT = {"ply", "kind", "drop", "best", "bestSan", "line", "punish", "ev0", "ev1", "missedMate", "why", "t", "does"}
EXTRA = {"pv", "rpv", "s0", "s1"}          # what the bot adds so the page can write the explanation


def test_the_bot_report_is_version_2(monkeypatch):
    report = bot_report(monkeypatch, OPERA, "white", (1500, 1400))
    assert set(report) == TOP
    assert report["v"] == 2 and report["src"] == "bot"
    n = len(report["kinds"])
    assert n == 33 and len(report["phases"]) == n and len(report["wp"]) == n + 1
    assert set(report["kinds"]) <= set("bmixfse-") and set(report["phases"]) <= set("ome")
    assert report["rules"] == bot.RULES
    assert all(isinstance(w, int) and 0 <= w <= 100 for w in report["wp"])
    assert report["wp"][-1] == 100                     # White, the user, gave mate
    assert set(report["ph"]) == {"o", "m", "e"}
    for part in report["ph"].values():
        assert set(part) == {"acc", "n", "blunder", "mistake"}
    assert sum(part["n"] for part in report["ph"].values()) == 17
    assert report["great"] == 0 and report["brilliant"] == 0
    assert set(report["estRating"]) == {"me", "opp"} and report["estRating"]["me"] % 50 == 0
    assert report["moments"], "the test engine should produce at least one bad move"
    for m in report["moments"]:
        assert set(m) == MOMENT | EXTRA
        assert (m["why"], m["t"], m["does"]) == ("", "", "")          # words are the page's job
        assert m["kind"] in ("blunder", "mistake", "miss") and m["ply"] % 2 == 0
        assert m["pv"] and m["pv"][0] == m["best"] and len(m["pv"]) <= 8 and len(m["rpv"]) <= 8
        assert set(m["s0"]) == {"cp", "mate"} and set(m["s1"]) == {"cp", "mate"}
    json.dumps(report)                                 # it is stored as JSON


def test_a_short_game_has_no_estimated_rating(monkeypatch):
    report = bot_report(monkeypatch, "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6", "white")
    assert report["estRating"] == {"me": None, "opp": None}


@needs_node
def test_the_page_and_the_bot_build_the_same_report(monkeypatch):
    out = ask_page({"games": [{"pgn": pgn, "color": color, "ur": ur, "or": opp} for pgn, color, ur, opp in GAMES]})
    assert len(out["games"]) == len(GAMES)
    for (pgn, color, ur, opp), app in zip(GAMES, out["games"]):
        assert "error" not in app, app
        mine = bot_report(monkeypatch, pgn, color, (ur, opp))
        assert set(app) == set(mine) == TOP
        assert (app["v"], app["src"], mine["v"], mine["src"]) == (2, "app", 2, "bot")
        assert app["wp"] == mine["wp"]
        assert app["phases"] == mine["phases"]
        # Great and brilliant are found by the page only; for the bot those moves are simply best moves.
        assert app["kinds"].replace("g", "s").replace("r", "s") == mine["kinds"]
        for key in ("blunder", "mistake", "inaccuracy", "miss", "estRating"):
            assert app[key] == mine[key], key
        assert app["acc"] == pytest.approx(mine["acc"], abs=0.11) and app["oppAcc"] == pytest.approx(mine["oppAcc"], abs=0.11)
        for k in "ome":
            assert app["ph"][k]["n"] == mine["ph"][k]["n"]
            assert app["ph"][k]["blunder"] == mine["ph"][k]["blunder"] and app["ph"][k]["mistake"] == mine["ph"][k]["mistake"]
            if mine["ph"][k]["acc"] is None:
                assert app["ph"][k]["acc"] is None
            else:
                assert app["ph"][k]["acc"] == pytest.approx(mine["ph"][k]["acc"], abs=0.11)
        assert len(app["moments"]) == len(mine["moments"])
        for a, b in zip(app["moments"], mine["moments"]):
            assert set(a) == MOMENT
            for key in ("ply", "kind", "drop", "best", "bestSan", "line", "punish", "ev0", "ev1", "missedMate"):
                assert a[key] == b[key], (key, a, b)
            assert a["why"]                            # the page explains its own reports straight away
        assert [{k: e[k] for k in OPP_SAME} for e in app["opp"]] == [{k: e[k] for k in OPP_SAME} for e in mine["opp"]]


@needs_node
def test_the_page_writes_the_explanations_of_a_bot_report(monkeypatch):
    jobs = []
    for pgn, color, ur, opp in GAMES[:4]:
        jobs.append({"pgn": pgn, "color": color, "report": bot_report(monkeypatch, pgn, color, (ur, opp))})
    before = json.loads(json.dumps(jobs))
    out = ask_page({"hydrate": jobs})["hydrated"]
    for job, got in zip(before, out):
        assert got["changed"] is True and got["again"] is False        # written once, then left alone
        report = got["report"]
        assert report["src"] == "bot" and len(report["moments"]) == len(job["report"]["moments"])
        for m, old in zip(report["moments"], job["report"]["moments"]):
            assert m["why"] and isinstance(m["t"], str) and isinstance(m["does"], str)
            assert not EXTRA & set(m)                  # the engine lines are dropped once the words exist
            for key in ("ply", "kind", "drop", "best", "bestSan", "line", "punish", "ev0", "ev1", "missedMate"):
                assert m[key] == old[key]
        assert len(report["opp"]) == len(job["report"]["opp"])
        for e, old in zip(report["opp"], job["report"]["opp"]):
            assert isinstance(e["why"], str) and isinstance(e["t"], str) and not {"rpv", "s1"} & set(e)
            assert {k: e[k] for k in OPP_SAME} == {k: old[k] for k in OPP_SAME}
        for key in TOP - {"moments", "opp"}:
            assert report[key] == job["report"][key]


@needs_node
def test_the_page_leaves_its_own_and_old_reports_alone(monkeypatch):
    report = bot_report(monkeypatch, OPERA, "white")
    own = dict(json.loads(json.dumps(report)), src="app")
    old = {"acc": 90, "moments": [{"ply": 2, "kind": "blunder", "why": ""}]}       # an analysis saved before version 2
    done = json.loads(json.dumps(report))
    for m in done["moments"] + done["opp"]:
        m["why"] = "Already explained."
    out = ask_page({"hydrate": [{"pgn": OPERA, "color": "white", "report": r} for r in (own, old, done)]})["hydrated"]
    assert [got["changed"] for got in out] == [False, False, False]
    assert out[0]["report"] == own and out[1]["report"] == old and out[2]["report"] == done


# ---------- the link from the bot (Step 4) still reads the same ----------

@needs_node
def test_the_page_still_reads_the_bots_links():
    out = ask_page({"links": ["g_live123456789_7_w_202611", "g_daily5_x_b_202601", "g_live1_7_w_2026", "nonsense"]})
    assert out["links"][0] == {"type": "live", "num": "123456789", "ply": 7, "color": "white", "year": "2026", "month": "11"}
    assert out["links"][1]["type"] == "daily" and out["links"][1]["color"] == "black"
    assert out["links"][2] is None and out["links"][3] is None

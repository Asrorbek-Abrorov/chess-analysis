"""Tests for the piece armies and the capture effects of the web app: which piece is which (slots), the
armies and the choice each side makes, the markup of a portrait, the engine that plays an ability frame
by frame, and the files a theme is made of.

They run the page's own code in Node through army_logic.js, a small runner beside app_logic.js (its first
lines say why it exists). There is no screen: an effect is played by giving the engine the time of every
frame by hand, and what cannot be seen here (how an effect looks) is checked by hand in a browser.

The army used in these tests, "tin-soldiers", is made up. A theme kept only on the owner's computer has
its own tests in a file that is kept out of git with it; nothing here names such a theme.

Run from the bot's folder:   python -m pytest tests -q
"""
import json
import math
import os
import re
import subprocess
import xml.etree.ElementTree as ET
from pathlib import Path

import chess
import pytest

from test_app_logic import HERE, NODE, SITE

# PIECE_ARMIES_SITE: the folder of another copy of the site (its js/ and themes/ folders and its .gitignore)
# to run these tests on, in place of the one this file lies in. It is there for checking the tests
# themselves: break one line in a copy, and see that a test notices. Nothing sets it in an ordinary run.
if os.environ.get("PIECE_ARMIES_SITE"):
    SITE = Path(os.environ["PIECE_ARMIES_SITE"]).resolve()
THEMES = SITE / "themes"


def site_scripts():
    """The app's script files in the order the page runs them, as js/manifest.js lists them."""
    text = (SITE / "js" / "manifest.js").read_text(encoding="utf-8")
    listed = re.search(r"var SITE_FILES = (\[.*?\]);", text, re.S)
    start = re.search(r'var SITE_START = "([^"]+)";', text)
    assert listed and start, "js/manifest.js does not list the site's files"
    return json.loads(listed.group(1)) + [start.group(1)]


START = chess.STARTING_FEN
SLOTS = ["p", "n1", "n2", "b1", "b2", "r1", "r2", "q", "k"]
BACK_RANK = dict(zip("abcdefgh", ["r1", "n1", "b1", "q", "k", "b2", "n2", "r2"]))
START_SLOTS = {f + r: (BACK_RANK[f] if r in "18" else "p") for f in "abcdefgh" for r in "1278"}

ARMY = "tin-soldiers"
TIN = {"id": ARMY, "name": "Tin Soldiers", "pieces": {
    "p": {"name": "Tin Drummer", "title": "Foot Guard", "style": "Drum Roll"},
    "n1": {"name": "Lancer Pim", "title": "Left Rider", "style": "Tin Gallop"},
    "n2": {"name": "Lancer Odo", "title": "Right Rider", "style": "Tin Gallop"},
    "b1": {"name": "Father Rivet", "title": "Chaplain", "style": "Bell Stroke"},
    "b2": {"name": "Sister Solder", "title": "Nurse", "style": "Bell Stroke"},
    "r1": {"name": 'Sir <Tin> & "Co"', "title": "Gate Keeper", "style": "Hammer Work"},
    "r2": {"name": "Brassbolt"},
    "q": {"name": "Queen Pewter", "title": "The Molten", "style": "Foundry Fire"},
    "k": {"name": "King Ingot", "title": "First of the Box", "style": "Old Guard"}}}
R1_PICTURE = 'themes/tin-soldiers/assets/r1 "a".png?v=1&w=2'        # everything in it that markup has to write another way


def ask_armies(steps, saved=None):
    """Do the named steps in order on one page (army_logic.js says what a step can be) and give back
    each one's answer under its name. saved: what the device remembers before the page's files load."""
    if NODE is None:
        pytest.skip("Node is needed to run the page's code")
    job = {"steps": list(steps.values()), "saved": saved or {}}
    done = subprocess.run([NODE, str(HERE / "army_logic.js"), str(SITE)], input=json.dumps(job).encode("utf-8"),
                          capture_output=True, timeout=180)
    assert done.returncode == 0, done.stderr.decode("utf-8", "replace")[-3000:]
    return dict(zip(steps, json.loads(done.stdout.decode("utf-8"))))


def rect(square, size=100):
    """Where a square lies on a board seen from White's side, the way the page measures it: in pixels from
    the board's top left corner."""
    return {"left": "abcdefgh".index(square[0]) * size, "top": (8 - int(square[1])) * size, "width": size, "height": size}


def piece(side, role, slot=None, army=ARMY):
    out = {"side": side, "role": role, "army": army}
    if slot is not None:
        out["slot"] = slot
    return out


def without(slots, *squares, **new):
    """A copy of a map of slots with some squares emptied and some filled."""
    out = {sq: s for sq, s in slots.items() if sq not in squares}
    out.update(new)
    return out


# ---------- slots: which piece is which ----------

# One game with a bit of everything, checked move by move against python-chess below:
# taking in passing (3. exf6), castling short (6. O-O) and long (7... O-O-O), a pawn that takes a rook and
# becomes a queen (11... exf1, written without the letter), a pawn that walks in and becomes a rook
# (13. g8=R), and a rook that takes that rook (13... Rxg8).
GAME = ("e2e4 d7d5 e4e5 f7f5 e5f6 g8f6 g1f3 b8c6 f1e2 c8g4 e1g1 d8d7 h2h3 e8c8 h3g4 d5d4 g4g5 d4d3 g5f6 d3e2 "
        "f6g7 e2f1 d1f1 c8b8 g7g8r h8g8").split()
GAME_MOVES = [dict({"from": m[:2], "to": m[2:4]}, **({"promotion": m[4]} if len(m) > 4 else {})) for m in GAME]
ROOKS_BEFORE = "4k3/8/8/8/3R4/8/4K3/7R w - - 0 1"       # White's rooks on d4 and h1
ROOKS_AFTER = "4k3/8/8/8/3R4/8/4K3/R7 b - - 0 1"        # the h1 rook has gone to a1: it is now the one further left
ROOKS_ELSEWHERE = "8/4k3/8/8/3R4/8/3K4/R7 w - - 0 1"    # the same rooks, both kings somewhere else: not one move away
PAWN_ON_A7 = "4k3/P7/8/8/8/8/8/4K3 w - - 0 1"
KNIGHT_ON_A8 = "N3k3/8/8/8/8/8/8/4K3 b - - 0 1"
# Three positions in a row: White's rooks on d4 and h1 and a black knight on d8; the h1 rook goes to a1; the d4 rook takes the knight.
TAKE_0 = "3nk3/8/8/8/3R4/8/4K3/7R w - - 0 1"
TAKE_1 = "3nk3/8/8/8/3R4/8/4K3/R7 b - - 0 1"
TAKE_2 = "3Rk3/8/8/8/8/8/4K3/R7 b - - 0 1"
# White has three rooks, on a1, g5 and h1 (the third, a promoted pawn, is the bare "r"), and castles short.
CASTLE_0 = "4k3/8/8/6R1/8/8/8/R3K2R w KQ - 0 1"
CASTLE_1 = "4k3/8/8/6R1/8/8/8/R4RK1 b - - 0 1"
# Rooks on d4 and h1 again; the h1 rook goes to a1; then the pawn on e5 takes the one on d5 in passing.
PASSING_0 = "4k3/8/8/3pP3/3R4/8/4K3/7R w - d6 0 1"
PASSING_1 = "4k3/8/8/3pP3/3R4/8/4K3/R7 w - d6 0 1"
PASSING_2 = "4k3/8/3P4/8/3R4/8/4K3/R7 b - - 0 1"


def at(fen, square, slots=None):
    return ["read", "slotAt({ map: gridOf(%s)%s }, %s)" % (json.dumps(fen), ", slots: " + json.dumps(slots) if slots else "", json.dumps(square))]


@pytest.fixture(scope="module")
def slots():
    castle = {"e1": "k", "a1": "r1", "h1": "r2", "e8": "k", "a8": "r1", "h8": "r2"}
    steps = {
        # while both sides play the classic army
        "classic game": ["call", "slotsOfGame", START, GAME_MOVES, 4],
        "classic untouched": ["read", """(function () {
            var asked = 0, moves = new Proxy([{ from: "e2", to: "e4" }], { get: function (t, k) { asked++; return t[k]; } });
            var game = { header: function () { asked++; return {}; }, history: function () { asked++; return []; } };
            return [slotsOfGame("", moves, 1) === undefined, slotsOfChess(game) === undefined, slotsBrief(slotsOfGame("", moves, 1)) === undefined, asked];
        })()"""],
        "classic board": ["read", "(function () { var svg = boardSvg(%s, false, {}); return [/data-slot|data-art|<image/.test(svg), slotSeen.length, armySig()]; })()" % json.dumps(START)],
        # the positions
        "start": ["call", "slotStart", START],
        "no position": ["call", "slotStart", ""],
        "three knights": ["call", "slotStart", "4k3/8/8/2n5/8/1N3N2/8/1N2K3 w - - 0 1"],
        "file before rank": ["call", "slotStart", "N3k3/8/8/8/8/8/8/4K2N w - - 0 1"],
        "four bishops": ["call", "slotStart", "4k3/8/8/8/8/2B5/1B6/B2BK3 w - - 0 1"],
        # one move
        "e4": ["call", "slotStep", START_SLOTS, {"from": "e2", "to": "e4"}],
        "new map": ["read", """(function () {
            var a = slotStart(""), text = JSON.stringify(a), b = slotStep(a, { from: "e2", to: "e4" });
            return [a !== b, JSON.stringify(a) === text, b.e4, b.e2 === undefined, a.e2];
        })()"""],
        "takes": ["call", "slotStep", without(START_SLOTS, "e2", "d7", e4="p", d5="p"), {"from": "e4", "to": "d5"}],
        "rook takes rook": ["call", "slotStep", {"a1": "r2", "a8": "r1", "h8": "r2"}, {"from": "a1", "to": "a8"}],
        "nothing there": ["call", "slotStep", {"a1": "r1"}, {"from": "c3", "to": "c4"}],
        "white short": ["call", "slotStep", castle, {"from": "e1", "to": "g1"}],
        "white long": ["call", "slotStep", castle, {"from": "e1", "to": "c1"}],
        "black short": ["call", "slotStep", castle, {"from": "e8", "to": "g8"}],
        "black long": ["call", "slotStep", castle, {"from": "e8", "to": "c8"}],
        "king steps": ["call", "slotStep", castle, {"from": "e1", "to": "f1"}],
        "rook slides two": ["call", "slotStep", castle, {"from": "a1", "to": "c1"}],
        "white in passing": ["call", "slotStep", {"e5": "p", "d5": "p", "e1": "k"}, {"from": "e5", "to": "d6"}],
        "black in passing": ["call", "slotStep", {"d4": "p", "e4": "p", "e8": "k"}, {"from": "d4", "to": "e3"}],
        "plain pawn take": ["call", "slotStep", {"e5": "p", "d5": "p", "d6": "n1"}, {"from": "e5", "to": "d6"}],
        "queens": ["call", "slotStep", {"a7": "p"}, {"from": "a7", "to": "a8", "promotion": "q"}],
        "takes and queens": ["call", "slotStep", {"b7": "p", "a8": "r1"}, {"from": "b7", "to": "a8", "promotion": "q"}],
        "no letter": ["call", "slotStep", {"a7": "p"}, {"from": "a7", "to": "a8"}],
        "black no letter": ["call", "slotStep", {"e2": "p"}, {"from": "e2", "to": "e1"}],
        "under": ["read", "['n', 'b', 'r'].map(function (t) { return slotStep({ a7: 'p', b8: 'n1' }, { from: 'a7', to: 'b8', promotion: t }); })"],
        "black knight": ["call", "slotStep", {"e2": "p", "d1": "q"}, {"from": "e2", "to": "d1", "promotion": "n"}],
        "capital letters": ["read", "['N', 'B', 'R', 'Q'].map(function (t) { return slotStep({ a7: 'p' }, { from: 'a7', to: 'a8', promotion: t }); })"],
        # now White plays the made-up army: the pages are told the slots
        "register": ["call", "registerArmy", TIN],
        "choose": ["call", "setArmy", True, ARMY],
    }
    for ply in range(len(GAME) + 1):
        steps["ply %d" % ply] = ["call", "slotsOfGame", START, GAME_MOVES, ply]
    steps.update({
        "whole game": ["call", "slotsOfGame", START, GAME_MOVES],
        "past the end": ["call", "slotsOfGame", START, GAME_MOVES, 99],
        "before the start": ["call", "slotsOfGame", START, GAME_MOVES, -3],
        "from a library game": ["read", "(function () { var c = new Chess(); ['e4', 'd5', 'exd5'].forEach(function (m) { c.move(m); }); return slotsOfChess(c); })()"],
        "from a set position": ["read", "(function () { var c = new Chess(%s); c.move('Ra1'); return slotsOfChess(c); })()" % json.dumps(ROOKS_BEFORE)],
        "brief": ["call", "slotsBrief", {"h1": "r2", "e1": "k", "d1": "q", "g8": "r", "e2": "p", "b1": "n1", "a1": "r1", "c8": "b1", "f6": "n"}],
        "brief again": ["call", "slotsBrief", {"a1": "r1", "b1": "n1", "c8": "b1", "d1": "q", "e1": "k", "e2": "p", "f6": "n", "g8": "r", "h1": "r2"}],
        "brief of nothing": ["call", "slotsBrief", None],
        "brief against the position": ["call", "slotsBrief", {"a1": "r1", "b1": "n1", "h1": "r2", "c3": "b1"},
                                       {"a1": {"t": "r", "w": True}, "b1": {"t": "b", "w": True}, "c3": {"t": "b", "w": False}}],
        # a board that is given positions only
        "rook d4": at(ROOKS_BEFORE, "d4"), "rook h1": at(ROOKS_BEFORE, "h1"),
        "moved rook": at(ROOKS_AFTER, "a1"), "other rook": at(ROOKS_AFTER, "d4"),
        "asked about the position before": at(ROOKS_BEFORE, "h1"), "and back": at(ROOKS_AFTER, "a1"),
        "king, queenless": at(ROOKS_AFTER, "e2"), "empty square": at(ROOKS_AFTER, "h8"),
        "after a jump a1": at(ROOKS_ELSEWHERE, "a1"), "after a jump d4": at(ROOKS_ELSEWHERE, "d4"),
        "the page knows better": at(ROOKS_ELSEWHERE, "a1", {"a1": "r2", "d4": "r1"}),
        "a slot of another kind": at(ROOKS_ELSEWHERE, "d4", {"a1": "r2", "d4": "n1"}),
        "pawn about to promote": at(PAWN_ON_A7, "a7"), "promoted": at(KNIGHT_ON_A8, "a8"),
        "the same knight from nowhere": ["call", "slotStart", KNIGHT_ON_A8],
        # three positions in a row, and then the questions a board asks about the one before the last
        "h-rook": at(TAKE_0, "h1"), "h-rook on a1": at(TAKE_1, "a1"), "d-rook takes": at(TAKE_2, "d8"), "h-rook stays": at(TAKE_2, "a1"),
        "the taker, a move ago": at(TAKE_1, "d4"), "the other rook, a move ago": at(TAKE_1, "a1"), "the taken, a move ago": at(TAKE_1, "d8"),
        "and now again": at(TAKE_2, "d8"),
        # castling and taking in passing, seen only as one position and the next
        "third rook": at(CASTLE_0, "h1"), "second rook": at(CASTLE_0, "g5"),
        "castled rook": at(CASTLE_1, "f1"), "rook that stood by": at(CASTLE_1, "g5"), "castled king": at(CASTLE_1, "g1"),
        "passing: h-rook": at(PASSING_0, "h1"), "passing: on a1": at(PASSING_1, "a1"),
        "passed: a1": at(PASSING_2, "a1"), "passed: d4": at(PASSING_2, "d4"), "passed: the pawn": at(PASSING_2, "d6"),
        "castled, from nowhere": ["call", "slotStart", CASTLE_1], "passed, from nowhere": ["call", "slotStart", PASSING_2],
    })
    return ask_armies(steps)


def test_every_piece_of_the_start_position_has_its_slot(slots):
    start = slots["start"]
    assert len(start) == 32 and start == START_SLOTS
    # counted from the a-file, for both colours: the rook on a1 is r1 and the one on h1 is r2
    assert [start[f + "1"] for f in "abcdefgh"] == ["r1", "n1", "b1", "q", "k", "b2", "n2", "r2"] == [start[f + "8"] for f in "abcdefgh"]
    assert {start[f + r] for f in "abcdefgh" for r in "27"} == {"p"}
    assert slots["no position"] == START_SLOTS           # a board with no position of its own starts a normal game


def test_odd_positions_three_knights_and_no_rooks(slots):
    # White's knights on b1, b3 and f3: the first two are the pair, the third can only be a promoted pawn
    assert slots["three knights"] == {"b1": "n1", "b3": "n2", "f3": "n", "c5": "n1", "e1": "k", "e8": "k"}
    assert not [s for s in slots["three knights"].values() if s.startswith("r")]
    # the count runs along the files first: the knight on a8 comes before the one on h1
    assert slots["file before rank"] == {"a8": "n1", "h1": "n2", "e1": "k", "e8": "k"}
    assert slots["four bishops"] == {"a1": "b1", "b2": "b2", "c3": "b", "d1": "b", "e1": "k", "e8": "k"}


def test_a_move_takes_its_slot_along_and_leaves_the_old_map_alone(slots):
    assert slots["e4"] == without(START_SLOTS, "e2", e4="p")
    assert slots["new map"] == [True, True, "p", True, "p"]             # a new map each time; the one given is not written to
    taken = slots["takes"]                                               # 1. e4 d5 2. exd5
    assert taken == without(START_SLOTS, "e2", "d7", d5="p") and len(taken) == 31
    assert slots["rook takes rook"] == {"a8": "r2", "h8": "r2"}          # the taker keeps its own name on the square it took
    assert slots["nothing there"] == {"a1": "r1"}


def test_castling_takes_the_rook_from_its_corner_for_both_colours_both_ways(slots):
    rest = {"e1": "k", "a1": "r1", "h1": "r2", "e8": "k", "a8": "r1", "h8": "r2"}
    assert slots["white short"] == without(rest, "e1", "h1", g1="k", f1="r2")
    assert slots["white long"] == without(rest, "e1", "a1", c1="k", d1="r1")
    assert slots["black short"] == without(rest, "e8", "h8", g8="k", f8="r2")
    assert slots["black long"] == without(rest, "e8", "a8", c8="k", d8="r1")
    assert slots["king steps"] == without(rest, "e1", f1="k")            # one square: the rooks stay
    assert slots["rook slides two"] == without(rest, "a1", c1="r1")      # two squares, but not a king


def test_taking_in_passing_removes_the_pawn_beside_for_both_colours(slots):
    assert slots["white in passing"] == {"d6": "p", "e1": "k"}           # e5xd6: the pawn on d5 is the one taken
    assert slots["black in passing"] == {"e3": "p", "e8": "k"}           # d4xe3: the pawn on e4 is the one taken
    assert slots["plain pawn take"] == {"d6": "p", "d5": "p"}            # something stood on d6: the pawn beside is not touched


def test_a_promoted_pawn_carries_the_bare_role_of_what_it_became(slots):
    assert slots["queens"] == {"a8": "q"}
    assert slots["takes and queens"] == {"a8": "q"}                      # the rook it took is gone with its slot
    assert slots["no letter"] == {"a8": "q"} and slots["black no letter"] == {"e1": "q"}
    assert slots["under"] == [{"b8": "n"}, {"b8": "b"}, {"b8": "r"}]     # never n1 or r2: those are the pieces of the start
    assert slots["black knight"] == {"d1": "n"}
    assert slots["capital letters"] == [{"a8": "n"}, {"a8": "b"}, {"a8": "r"}, {"a8": "q"}]       # the letter as a game's notation writes it


def test_the_slots_of_a_game_follow_every_piece_through_it(slots):
    board = chess.Board()
    for ply in range(len(GAME) + 1):
        got = slots["ply %d" % ply]
        # the same squares hold the same kinds of piece as python-chess says
        assert {sq: s[0] for sq, s in got.items()} == {chess.square_name(sq): p.symbol().lower() for sq, p in board.piece_map().items()}, ply
        for white in (True, False):          # and no two pieces of one side ever share a numbered slot
            mine = [s for sq, s in got.items() if board.piece_at(chess.parse_square(sq)).color == white and len(s) == 2]
            assert len(mine) == len(set(mine)), ply
        if ply < len(GAME):
            board.push_uci(GAME[ply] + ("q" if GAME[ply] == "e2f1" else ""))       # python-chess wants the letter the page may leave out
    assert slots["ply 0"] == START_SLOTS
    after_passing = slots["ply 5"]                                       # 3. exf6: the pawn that stood on f5 is gone
    assert after_passing["f6"] == "p" and "f5" not in after_passing and "e5" not in after_passing and len(after_passing) == 31
    assert slots["ply 11"]["g1"] == "k" and slots["ply 11"]["f1"] == "r2" and "h1" not in slots["ply 11"]         # 6. O-O
    assert slots["ply 14"]["c8"] == "k" and slots["ply 14"]["d8"] == "r1" and "a8" not in slots["ply 14"]         # 7... O-O-O
    assert slots["ply 22"]["f1"] == "q"                                  # 11... exf1 with no letter: a queen, on the rook's square
    assert slots["ply 23"]["f1"] == "q" and "d1" not in slots["ply 23"]  # 12. Qxf1: White's own queen now
    assert slots["ply 25"]["g8"] == "r"                                  # 13. g8=R: a rook that is neither r1 nor r2
    end = {"a1": "r1", "b1": "n1", "c1": "b1", "f1": "q", "g1": "k", "f3": "n2",
           "a2": "p", "b2": "p", "c2": "p", "d2": "p", "f2": "p", "g2": "p",
           "d8": "r1", "c6": "n1", "d7": "q", "b8": "k", "f8": "b2", "g8": "r2",
           "a7": "p", "b7": "p", "c7": "p", "e7": "p", "h7": "p"}
    assert slots["ply 26"] == end == slots["whole game"] == slots["past the end"]
    assert slots["before the start"] == START_SLOTS
    # the same from the chess library's own record of a game, and from a game that began on a set position
    assert slots["from a library game"] == without(START_SLOTS, "e2", "d7", d5="p")
    assert slots["from a set position"] == {"d4": "r1", "a1": "r2", "e2": "k", "e8": "k"}


def test_the_board_is_handed_only_knights_bishops_and_rooks_always_in_one_order(slots):
    want = {"a1": "r1", "b1": "n1", "c8": "b1", "f6": "n", "g8": "r", "h1": "r2"}
    assert slots["brief"] == want
    assert list(slots["brief"]) == sorted(want)                          # the squares in order ...
    assert json.dumps(slots["brief"]) == json.dumps(slots["brief again"])      # ... so one position is always one text
    assert slots["brief of nothing"] is None
    # against the position: a slot whose piece is not of that kind there (or is not there) is dropped
    assert slots["brief against the position"] == {"a1": "r1", "c3": "b1"}


def test_a_board_that_knows_only_positions_keeps_a_piece_its_slot_across_one_move(slots):
    assert (slots["rook d4"], slots["rook h1"]) == ("r1", "r2")
    # from the new position alone the rook on a1 would be r1: it is the one from h1, and stays r2
    assert (slots["moved rook"], slots["other rook"]) == ("r2", "r1")
    assert (slots["asked about the position before"], slots["and back"]) == ("r2", "r2")
    assert slots["king, queenless"] == "k" and slots["empty square"] == ""
    # a position that is not one move away from any it has seen: start again from the position alone
    assert (slots["after a jump a1"], slots["after a jump d4"]) == ("r1", "r2")
    assert slots["the page knows better"] == "r2"                        # slots given by the page win over the guess
    assert slots["a slot of another kind"] == "r2"                       # ... unless they name another kind of piece
    assert slots["pawn about to promote"] == "p"
    assert slots["promoted"] == "n" and slots["the same knight from nowhere"]["a8"] == "n1"


def test_a_board_that_knows_only_positions_remembers_more_than_the_last_one(slots):
    # the h1 rook (r2) went to a1, then the d4 rook (r1) took on d8
    assert (slots["h-rook"], slots["h-rook on a1"], slots["d-rook takes"], slots["h-rook stays"]) == ("r2", "r2", "r1", "r2")
    # When a piece is taken the board asks about the position before as well: who took, and who was taken.
    # Putting a taken piece back is not a move, so that position can only be known by having been remembered;
    # read afresh, its rook on a1 would be r1 and the one on d4 r2.
    assert (slots["the taker, a move ago"], slots["the other rook, a move ago"], slots["the taken, a move ago"]) == ("r1", "r2", "n1")
    assert slots["and now again"] == "r1"                                # and asking did not lose the place


def test_a_board_that_knows_only_positions_sees_castling_and_taking_in_passing_as_one_move(slots):
    # three white rooks: a1 is r1, g5 is r2 and the one on h1 can only be a promoted pawn
    assert (slots["third rook"], slots["second rook"]) == ("r", "r2")
    # it castles: four squares change, and it is still one move, so the rook now on f1 is the same bare "r"
    assert (slots["castled rook"], slots["rook that stood by"], slots["castled king"]) == ("r", "r2", "k")
    fresh = slots["castled, from nowhere"]                               # read afresh, f1 would have been taken for r2
    assert (fresh["f1"], fresh["g5"]) == ("r2", "r")
    # the h1 rook went to a1 and then a pawn took in passing: three squares change, and the rooks keep their slots
    assert (slots["passing: h-rook"], slots["passing: on a1"]) == ("r2", "r2")
    assert (slots["passed: a1"], slots["passed: d4"], slots["passed: the pawn"]) == ("r2", "r1", "p")
    fresh = slots["passed, from nowhere"]
    assert (fresh["a1"], fresh["d4"]) == ("r1", "r2")


def test_classic_against_classic_is_told_nothing_and_costs_nothing(slots):
    assert slots["classic game"] is None
    # no answer, and the game was not even looked at
    assert slots["classic untouched"] == [True, True, True, 0]
    # a classic board has no slots or portraits on it, remembers no position for them, and adds nothing to its signature
    assert slots["classic board"] == [False, 0, ""]


# ---------- armies ----------

MESSY = {"id": "paper-kites", "ext": ["PNG", "not an ending!", "webp"], "note": "kept as it is",
         "pieces": {"r1": {"name": "Kite Major", "title": 7, "file": "major.png", "tail": "long"},
                    "n": {"name": "Kite Minor", "file": "../outside.png"},
                    "q": {"glyph": True},
                    "x9": {"name": "nobody"},
                    "k": "not a piece"},
         "scripts": ["abilities.js", "../outside.js", "notes.txt", 7, "more/abilities-b.js"],
         "flipbooks": None}
SIX = {"id": "wooden-six", "name": "Wooden Six", "pieces": {t: {"name": "Wooden " + t.upper()} for t in "pnbrqk"}}
CLASSIC = {"id": "classic", "name": "Classic", "ext": ["png", "webp", "svg"], "pieces": {}, "scripts": [], "flipbooks": {}}
NOW = "[state.armyW, state.armyB, armyId(true), armyId(false), armyThemed(), armySig(), armyVersion, store.get('armyw', null), store.get('armyb', null), localStorage.getItem('ca:armyw'), localStorage.getItem('ca:armyb')]"


@pytest.fixture(scope="module")
def armies():
    key = lambda pieces, t, slot: ["call", "armyKey", {"pieces": {k: {} for k in pieces}}, t, slot]
    return ask_armies({
        "at first": ["read", NOW],
        "call the technique": ["read", "state.armyCall"],
        "built in": ["read", "ARMIES"],
        "messy": ["call", "registerArmy", MESSY],
        "messy kept": ["read", "ARMIES['paper-kites']"],
        "not armies": ["read", "[{ id: 'Bad Id' }, { id: '' }, { id: 'constructor' }, { name: 'No Id' }, null, 'tin'].map(function (d) { return registerArmy(d); })"],
        "known": ["read", "Object.keys(ARMIES).sort()"],
        "register": ["call", "registerArmy", TIN],
        "registered": ["read", NOW],
        # the choice
        "white chooses": ["call", "setArmy", True, ARMY],
        "white chose": ["read", NOW],
        "no picture yet": ["call", "armySprite", True, "r", "r1"],
        "who": ["call", "armyPiece", True, "r", "r1"],
        "who, bare name": ["call", "armyPiece", True, "r", "r2"],
        "black is classic": ["read", "[armySprite(false, 'r', 'r1'), armyPiece(false, 'r', 'r1')]"],
        "picture arrives": ["call", "armyMarkLoaded", ARMY, "r1", R1_PICTURE],
        "picture": ["call", "armySprite", True, "r", "r1"],
        "picture arrived": ["read", NOW],
        "the other rook": ["call", "armySprite", True, "r", "r2"],
        "black still classic": ["call", "armySprite", False, "r", "r1"],
        "black chooses": ["call", "setArmy", "b", ARMY],
        "black chose": ["read", NOW],
        "black's picture": ["call", "armySprite", False, "r", "r1"],
        "picture is gone": ["call", "armyMarkLoaded", ARMY, "r1", ""],
        "no picture again": ["call", "armySprite", True, "r", "r1"],
        "an army nobody knows": ["call", "setArmy", True, "no-such-army"],
        "back to classic": ["call", "setArmy", False, "classic"],
        "at last": ["read", NOW],
        # which entry of a manifest a piece uses
        "own": key(["r2", "r", "r1"], "r", "r2"), "own first": key(["r2", "r", "r1"], "r", "r1"), "bare": key(["r2", "r", "r1"], "r", "r"),
        "kind before pair": key(["r", "r1"], "r", "r2"), "first of pair": key(["r1"], "r", "r2"), "promoted": key(["r1"], "r", "r"),
        "none": key(["r1"], "n", "n1"), "another kind": key(["q", "p"], "q", "p"), "pawn": key(["q", "p"], "p", "p"),
        "no army": ["read", "[armyKey(null, 'r', 'r1'), armyKey({}, 'r', 'r1'), armyKey({ pieces: {} }, 'r', 'r1')]"],
        # an army with one picture for each kind of piece
        "six": ["call", "registerArmy", SIX],
        "six chosen": ["call", "setArmy", True, "wooden-six"],
        "six keys": ["read", "%s.map(function (s) { return armyKey(ARMIES['wooden-six'], s.charAt(0), s); })" % json.dumps(SLOTS + ["n", "b", "r"])],
        "six unloaded": ["read", "%s.map(function (s) { return armySprite(true, s.charAt(0), s); })" % json.dumps(SLOTS)],
        "six load": ["read", "'pnbrqk'.split('').forEach(function (t) { armyMarkLoaded('wooden-six', t, 'themes/wooden-six/assets/' + t + '.png'); })"],
        "six loaded": ["read", "%s.map(function (s) { return [armySprite(true, s.charAt(0), s), armyPiece(true, s.charAt(0), s).name, pieceArt(s.charAt(0), true, s).indexOf('<image') > 0]; })" % json.dumps(SLOTS)],
        # a piece that keeps the classic drawing
        "kites": ["call", "setArmy", True, "paper-kites"],
        "kite queen loaded": ["call", "armyMarkLoaded", "paper-kites", "q", "themes/paper-kites/assets/q.png"],
        "kite queen": ["read", "[armySprite(true, 'q', 'q'), pieceArt('q', true, 'q') === pieceUse('q', true)]"],
        "tidy": ["call", "setArmy", True, "classic"],
        # the files in themes/
        "files": ["theme", "registry.js", "classic/manifest.js"],
        "classic after": ["read", "ARMIES.classic"],
    })


def test_a_manifest_is_put_in_order_when_it_registers(armies):
    got = armies["messy"]
    assert got == armies["messy kept"]
    assert got["id"] == "paper-kites" and got["name"] == "paper-kites"            # no name: the folder's
    assert got["ext"] == ["png", "webp"]                                           # lower case, and only what can end a file name
    assert set(got["pieces"]) == {"r1", "n", "q"}                                  # only names a piece can have, only real entries
    assert got["pieces"]["r1"] == {"name": "Kite Major", "title": "7", "style": "", "file": "major.png", "glyph": False, "tail": "long"}
    assert got["pieces"]["n"] == {"name": "Kite Minor", "title": "", "style": "", "file": "", "glyph": False}      # a file outside the folder is not taken
    assert got["pieces"]["q"] == {"name": "", "title": "", "style": "", "file": "", "glyph": True}
    assert got["scripts"] == ["abilities.js", "more/abilities-b.js"]              # scripts only, from inside the folder only
    assert got["flipbooks"] == {} and got["note"] == "kept as it is"
    assert armies["not armies"] == [None] * 6
    assert armies["known"] == ["classic", "paper-kites"]
    assert armies["register"]["ext"] == ["png", "webp", "svg"] and armies["register"]["name"] == "Tin Soldiers"


def test_both_sides_play_classic_until_they_choose_and_the_choice_is_saved(armies):
    assert armies["at first"] == ["classic", "classic", "classic", "classic", False, "", armies["at first"][6], None, None, None, None]
    assert armies["call the technique"] is True
    assert armies["registered"][:6] == ["classic", "classic", "classic", "classic", False, ""]      # knowing an army chooses nothing
    assert armies["white chooses"] == ARMY
    w = armies["white chose"]
    assert w[:5] == [ARMY, "classic", ARMY, "classic", True]
    assert w[7:] == [ARMY, None, '"tin-soldiers"', None]                           # saved under armyw, and nothing yet under armyb
    assert armies["black chooses"] == ARMY                                         # "b" is Black, although a text counts as true
    b = armies["black chose"]
    assert b[:5] == [ARMY, ARMY, ARMY, ARMY, True] and b[7:] == [ARMY, ARMY, '"tin-soldiers"', '"tin-soldiers"']
    assert armies["an army nobody knows"] == "classic" and armies["back to classic"] == "classic"
    assert armies["at last"][:6] == ["classic", "classic", "classic", "classic", False, ""]
    assert armies["at last"][7:] == ["classic", "classic", '"classic"', '"classic"']


def test_a_saved_choice_nobody_knows_plays_classic_until_its_army_arrives():
    out = ask_armies({
        "at load": ["read", NOW],
        "call the technique": ["read", "state.armyCall"],
        "the army arrives": ["call", "registerArmy", {"id": "ghost-army", "name": "Ghost Army", "pieces": {}}],
        "then": ["read", NOW],
    }, saved={"armyw": "ghost-army", "armyb": "Not A Folder!", "armycall": False})
    # the saved name is kept, but the board is drawn classic and its signature is the classic one
    assert out["at load"][:6] == ["ghost-army", "classic", "classic", "classic", False, ""]
    assert out["call the technique"] is False
    assert out["then"][:5] == ["ghost-army", "classic", "ghost-army", "classic", True]
    assert out["then"][5].startswith("|ghost-army/classic/")


def test_portraits_seen_on_an_earlier_visit_are_drawn_before_their_army_arrives():
    here = "themes/ghost-army/assets/r1.webp"
    now = "[state.armyW, armyId(true), armyThemed(), Object.keys(ARMIES).sort(), !!ARMIES['ghost-army'].draft, Object.keys(ARMIES['ghost-army'].pieces).sort()]"
    out = ask_armies({
        "at load": ["read", now],
        "pictures": ["read", "[armySprite(true, 'r', 'r1'), armySprite(true, 'q', 'q'), armySprite(true, 'n', 'n1'), armySprite(true, 'k', 'k'), armySprite(false, 'r', 'r1')]"],
        "who": ["call", "armyPiece", True, "r", "r1"],
        "rook": ["call", "pieceArt", "r", True, "r1"],
        "queen": ["read", "pieceArt('q', true, 'q') === pieceUse('q', true)"],
        "signature": ["call", "armySig"],
        "the army arrives": ["call", "registerArmy", {"id": "ghost-army", "name": "Ghost Army", "pieces": {"r1": {"name": "Grey Warden"}, "q": {"name": "Pale Queen"}}}],
        "then": ["read", now],
        "picture kept": ["call", "armySprite", True, "r", "r1"],
        "rook, named": ["call", "pieceArt", "r", True, "r1"],
        "signature then": ["call", "armySig"],
    }, saved={"armyw": "ghost-army", "armyb": "classic", "armyart": {
        "ghost-army": {"r1": here, "q": "https://elsewhere.example/themes/ghost-army/assets/q.png", "k": "themes/other-army/assets/k.png",
                       "x9": "themes/ghost-army/assets/x9.png", "n": 7},
        "other-army": {"k": "themes/other-army/assets/k.png"}}})
    # White's saved army is known at once, as a draft made of the pictures that loaded last time: the board need not
    # flash the classic set while the list of armies is on its way. An army nobody chose is not brought back.
    assert out["at load"] == ["ghost-army", "ghost-army", True, ["classic", "ghost-army"], True, ["r1"]]
    # only an address inside that army's own folder on this site, under a name a piece can have
    assert out["pictures"] == [{"url": here, "key": "r1"}, None, None, None, None]
    assert out["who"] == {"name": "", "title": "", "style": ""}                # pictures, and no names yet
    rook = ET.fromstring(out["rook"])
    assert rook.find(".//image").get("href") == here and rook.find("title") is None
    assert out["queen"] is True and out["signature"].startswith("|ghost-army/classic/")
    # the army's own description takes the draft's place: the picture stays, and the piece now has its name
    assert out["then"] == ["ghost-army", "ghost-army", True, ["classic", "ghost-army"], False, ["q", "r1"]]
    assert out["picture kept"] == {"url": here, "key": "r1"}
    named = ET.fromstring(out["rook, named"])
    assert named.find(".//image").get("href") == here and named.find("title").text == "Grey Warden"
    assert out["signature then"] != out["signature"]                          # so a board on the screen is drawn again


def test_a_piece_uses_its_own_entry_then_its_kinds_then_the_first_of_the_pair(armies):
    assert (armies["own"], armies["own first"], armies["bare"]) == ("r2", "r1", "r")
    assert armies["kind before pair"] == "r"                 # no r2: the entry every rook shares comes before r1
    assert armies["first of pair"] == "r1" and armies["promoted"] == "r1"
    assert armies["none"] == ""
    assert armies["another kind"] == "q" and armies["pawn"] == "p"           # a queen still marked "p" from before it promoted
    assert armies["no army"] == ["", "", ""]


def test_an_army_of_six_pictures_serves_all_nine_slots(armies):
    assert armies["six keys"] == ["p", "n", "n", "b", "b", "r", "r", "q", "k", "n", "b", "r"]
    assert armies["six unloaded"] == [None] * 9
    assert len(armies["six loaded"]) == len(SLOTS)
    for slot, (sprite, name, drawn) in zip(SLOTS, armies["six loaded"]):
        t = slot[0]
        assert sprite == {"url": "themes/wooden-six/assets/%s.png" % t, "key": t} and name == "Wooden " + t.upper() and drawn, slot


def test_there_is_no_portrait_until_its_picture_is_known_to_be_there(armies):
    assert armies["no picture yet"] is None
    assert armies["who"] == {"name": 'Sir <Tin> & "Co"', "title": "Gate Keeper", "style": "Hammer Work"}         # the names are there before the picture
    assert armies["who, bare name"] == {"name": "Brassbolt", "title": "", "style": ""}
    assert armies["black is classic"] == [None, None]
    assert armies["picture"] == {"url": R1_PICTURE, "key": "r1"}
    assert armies["the other rook"] is None                  # r2 has an entry of its own, and that picture has not come
    assert armies["black still classic"] is None
    assert armies["black's picture"] == {"url": R1_PICTURE, "key": "r1"}
    assert armies["no picture again"] is None                # the file turned out not to be there
    assert armies["kite queen"] == [None, True]              # glyph: true keeps the classic drawing whatever was loaded


def test_the_signature_is_empty_for_classic_and_changes_with_every_choice_and_picture(armies):
    seen = [armies[k] for k in ("registered", "white chose", "picture arrived", "black chose", "at last")]
    assert seen[0][5] == "" and seen[4][5] == ""
    assert seen[1][5] == "|tin-soldiers/classic/%d" % seen[1][6]
    assert seen[2][5] == "|tin-soldiers/classic/%d" % seen[2][6]
    assert seen[3][5] == "|tin-soldiers/tin-soldiers/%d" % seen[3][6]
    assert seen[0][6] < seen[1][6] < seen[2][6] < seen[3][6] < seen[4][6]         # each of them moved the count on
    assert len({s[5] for s in seen[1:4]}) == 3


def test_the_classic_army_and_the_list_of_armies_are_well_formed(armies):
    assert armies["built in"] == {"classic": CLASSIC}        # there before any file of themes/ is read
    files = armies["files"]
    assert files["ran"] == ["registry.js", "classic/manifest.js"] and files["missing"] == []
    assert files["lists"] == [["classic"]]                   # the published list: nothing but what is in git
    assert files["armies"] == ["classic"] and files["abilities"] == []
    assert armies["classic after"] == CLASSIC                # the file says what the code already had
    for name in files["lists"][0]:
        assert (THEMES / name / "manifest.js").is_file(), name


# ---------- a portrait on the board ----------

@pytest.fixture(scope="module")
def art():
    every = "'pnbrqk'.split('').map(function (t) { return [pieceArt(t, true, t === 'p' || t === 'q' || t === 'k' ? t : t + '1'), pieceUse(t, true), pieceArt(t, false, t), pieceUse(t, false)]; })"
    return ask_armies({
        "register": ["call", "registerArmy", TIN],
        "classic": ["read", every],
        "white": ["call", "setArmy", True, ARMY], "black": ["call", "setArmy", False, ARMY],
        "not loaded": ["read", every],
        "load": ["read", "%s.forEach(function (s) { armyMarkLoaded(%s, s, s === 'r1' ? %s : 'themes/tin-soldiers/assets/' + s + '.png'); })" % (json.dumps(SLOTS), json.dumps(ARMY), json.dumps(R1_PICTURE))],
        "loaded": ["read", "%s.map(function (s) { return [pieceArt(s.charAt(0), true, s), pieceArt(s.charAt(0), false, s), pieceArt(s.charAt(0), 'w', s), pieceArt(s.charAt(0), 'b', s)]; })" % json.dumps(SLOTS)],
        "outlines": ["call", "armyDefs"],
    })


def parents(root):
    return {child: parent for parent in root.iter() for child in parent}


def test_without_a_loaded_picture_a_piece_is_the_classic_drawing_to_the_letter(art):
    for row in art["classic"] + art["not loaded"]:
        assert row[0] == row[1] and row[2] == row[3]
        assert row[0].startswith("<use ") and "<image" not in row[0] and row[0] != row[2]


def test_a_portrait_is_framed_sized_and_mirrored_as_the_brief_asks(art):
    assert len(art["loaded"]) == len(SLOTS)
    for slot, (white, black, w, b) in zip(SLOTS, art["loaded"]):
        assert (w, b) == (white, black)                      # "w" and "b" are the same question as true and false
        t = slot[0]
        url = R1_PICTURE if slot == "r1" else "themes/tin-soldiers/assets/%s.png" % slot
        for is_white, text in ((True, white), (False, black)):
            root = ET.fromstring(text)                       # well-formed, whatever the name and the address hold
            assert root.tag == "g" and root.attrib == {"class": "pa pa-" + t}
            above = parents(root)
            frame, = root.iter("svg")
            picture, = root.iter("image")
            assert above[picture] is frame and above[above[frame]] is root
            assert frame.get("viewBox") == "-14 -14 128 128" and frame.get("overflow") == "visible"
            assert picture.attrib == {"href": url, "x": "0", "y": "0", "width": "100", "height": "100", "preserveAspectRatio": "xMidYMax meet"}
            # the 100 units of the picture show at 92% of the square (75% for a pawn), centred, standing 2 units above the square's lower edge
            x, y, side = float(frame.get("x")), float(frame.get("y")), float(frame.get("width"))
            assert frame.get("height") == frame.get("width")
            pct = 75 if t == "p" else 92
            assert side * 100 / 128 == pytest.approx(pct) and side == pytest.approx(1.28 * pct)
            assert x + side * 64 / 128 == pytest.approx(50) and y + side * 114 / 128 == pytest.approx(98)
            # Black's artwork faces the other way; White's is as painted. Nothing else is ever turned round.
            group = above[frame]
            assert group.get("filter") == "url(#army-cut-%s)" % ("w" if is_white else "b")
            turned = [el for el in root.iter() if el.get("transform")]
            if is_white:
                assert not turned
            else:
                assert turned == [group] and re.fullmatch(r"translate\(100[ ,]\s*0\) scale\(-1[ ,]\s*1\)", group.get("transform"))
            assert not list(root.iter("text"))
    # the tip names the piece: name and title, or the name alone
    r1, r2 = (ET.fromstring(art["loaded"][SLOTS.index(s)][0]) for s in ("r1", "r2"))
    assert r1.find("title").text == 'Sir <Tin> & "Co" \u00b7 Gate Keeper' and r2.find("title").text == "Brassbolt"
    for text in art["loaded"][SLOTS.index("r1")][:2]:
        assert "<Tin>" not in text and "&w=2" not in text and '"a"' not in text and '"Co"' not in text       # < > & and " are all written as markup


def test_every_portrait_but_a_pawns_wears_a_role_tag_that_is_never_mirrored(art):
    plate = {True: ("#FFFFFF", "#1A1A1D"), False: ("#16161A", "#C8CCD4")}
    assert len(art["loaded"]) == len(SLOTS)
    for slot, (white, black, _, _) in zip(SLOTS, art["loaded"]):
        for is_white, text in ((True, white), (False, black)):
            root = ET.fromstring(text)
            tags = [el for el in root.iter("g") if "rt" in (el.get("class") or "").split()]
            if slot == "p":
                assert not tags and "#pc-" not in text       # a pawn is told by its size
                continue
            tag, = tags
            assert tag.get("class") == "rt rt-" + ("w" if is_white else "b")
            assert parents(root)[tag] is root and not tag.get("transform")       # beside the artwork, not inside the group that is turned round
            glyph, = tag.iter("use")
            assert glyph.get("href") == "#pc-" + slot[0]     # the chess piece itself, not a letter
            box, = tag.iter("rect")
            x, y, w, h = (float(box.get(k)) for k in ("x", "y", "width", "height"))
            assert 26 <= w <= 30 and 26 <= h <= 30
            assert x >= 50 and x + w <= 100 and y >= 0 and y + h <= 50           # the top right corner: the board writes its ranks top left and its files bottom right
            assert (box.get("fill"), box.get("stroke")) == plate[is_white]


def test_the_two_outlines_are_cut_with_the_four_colours_of_the_brief(art):
    defs = ET.fromstring("<defs>" + art["outlines"] + "</defs>")
    assert [f.tag for f in defs] == ["filter", "filter"] and [f.get("id") for f in defs] == ["army-cut-w", "army-cut-b"]
    want = {"army-cut-w": ("#FFFFFF", "#1A1A1D"), "army-cut-b": ("#16161A", "#C8CCD4")}       # the thick contour, then the hairline rim
    for f in defs:
        assert f.get("filterUnits") == "userSpaceOnUse"      # sizes in the units of the square, whatever the size of the picture
        assert {el.tag for el in f} == {"feMorphology", "feFlood", "feComposite"}             # grown shapes and flat colour: no blur, no shadow
        grown = {el.get("result"): float(el.get("radius")) for el in f.iter("feMorphology")}
        assert all(el.get("operator") == "dilate" and el.get("in") == "SourceAlpha" for el in f.iter("feMorphology"))
        ink = {el.get("result"): el.get("flood-color") for el in f.iter("feFlood")}
        # each colour is cut to one grown shape: (how far it is grown, its colour), the narrower first
        layers = sorted((grown[el.get("in2")], ink[el.get("in")]) for el in f.iter("feComposite") if el.get("operator") == "in")
        (thick, edge), (outer, rim) = layers
        assert (edge, rim) == want[f.get("id")]
        assert 3 <= thick <= 4.5 and 0.4 <= outer - thick <= 1.2                  # about 3.8 units (the owner asked for a bolder edge), and a hairline of about 0.8 outside it
        assert f[-1].tag == "feComposite" and f[-1].get("in") == "SourceGraphic"  # the picture itself goes on top, untouched


# ---------- the effects engine: whose turn, and what the board is told ----------

def drill(name, **more):
    return dict({"name": name, "ms": 800, "banner": "TIN DRILL \u00b7 " + name.upper()}, **more)


def test_each_piece_works_through_its_own_list_of_abilities():
    takes = [("w", "r", "r1"), ("w", "r", "r1"), ("b", "r", "r1"), ("w", "r", "r2"), ("w", "r", "r1"), ("w", "r", "r1"), ("b", "r", "r1"),
             ("w", "r", "r2"), ("w", "r", "r2"), ("w", "p", "p"), ("w", "p", "p"), ("w", "p", "p"),
             ("w", "q", "p"), ("w", "q", "q"), ("b", "q", "q"),          # a queen still marked as the pawn it was
             ("w", "r", "r"), ("w", "r", "p"), ("w", "r", None),          # a promoted rook; one still marked "p"; one with no slot at all
             ("w", "b", "b1"), ("w", "b", "b2"), ("w", "b", "b1"), ("b", "b", "b1"),      # one list for every bishop, and a count for each
             ("w", "n", "n1"), ("w", "n", "n2"), ("w", "n", "n"),          # a list for the knights, and one of its own for n1
             ("w", "k", "k")]
    steps = {
        "r1": ["abilities", ARMY, "r1", [drill("First Drill"), drill("Second Drill"), drill("Third Drill")]],
        "r2": ["abilities", ARMY, "r2", [drill("Left Wheel"), drill("Right Wheel")]],
        "p": ["abilities", ARMY, "p", [drill("Bayonet", ms=400)]],
        "q": ["abilities", ARMY, "q", [drill("Royal Salute"), drill("Royal Volley")]],
        "b": ["abilities", ARMY, "b", [drill("Censer Swing"), drill("Bell Toll")]],
        "n": ["abilities", ARMY, "n", [drill("Tin Gallop")]], "n1": ["abilities", ARMY, "n1", [drill("Lance Low")]],
    }
    for n, (side, role, slot) in enumerate(takes):
        steps["take %d" % n] = ["call", "playCapture", piece(side, role, slot), rect("a1"), rect("a8"), {"now": 1000 + n}]
    steps.update({
        "told": ["log"],
        "classic": ["call", "playCapture", piece("w", "r", "r1", "classic"), rect("a1"), rect("a8"), {"now": 1100}],
        "an army without abilities": ["call", "playCapture", piece("w", "r", "r1", "wooden-six"), rect("a1"), rect("a8"), {"now": 1100}],
        "nowhere to land": ["call", "playCapture", piece("w", "r", "r1"), rect("a1"), None, {"now": 1100}],
        "playing": ["call", "vfxStats"],
        "reset": ["call", "vfxCycleReset"],
        "from the top": ["call", "playCapture", piece("w", "r", "r1"), rect("a1"), rect("a8"), {"now": 1200}],
        "stop": ["call", "vfxCancel"],
        "stopped": ["call", "vfxStats"],
    })
    out = ask_armies(steps)
    assert [out["take %d" % n] for n in range(len(takes))] == [
        "First Drill", "Second Drill",          # White's a-rook, twice
        "First Drill",                           # Black's a-rook counts for itself
        "Left Wheel",                            # and so does White's h-rook
        "Third Drill", "First Drill",            # the a-rook goes on from where it was, and round again
        "Second Drill", "Right Wheel", "Left Wheel",
        "Bayonet", "Bayonet", "Bayonet",         # a list of one repeats
        "Royal Salute", "Royal Volley",          # the stale "p" was ignored: both were the queen's turn
        "Royal Salute",
        "First Drill", "Second Drill", "Third Drill",      # a rook that is neither r1 nor r2 borrows r1's list and keeps its own count
        "Censer Swing", "Censer Swing", "Bell Toll",       # the bishops share a list written for "b"; each is at its own place in it
        "Censer Swing",
        "Lance Low", "Tin Gallop", "Tin Gallop",           # n1 has a list of its own; the other knight and a promoted one use "n"
        None]                                    # nothing for the king: the board plays its own effect
    # what each ability was told it is: its own slot, or its kind where the slot was missing or left over from a pawn
    told = [(e["side"], e["role"], e["slot"]) for e in noted(out["told"], "run")]
    assert told == [(side, role, slot if slot and slot[0] == role else role) for side, role, slot in takes[:-1]]
    assert out["classic"] is None and out["an army without abilities"] is None and out["nowhere to land"] is None
    # six plays at once is the most: of the 25 begun in these 25 ms, the 19 oldest stepped aside
    assert out["playing"]["running"] is True and out["playing"]["effects"] == 6 and out["playing"]["last"] == "Tin Gallop"
    assert out["playing"]["plays"] == len(takes) - 1         # every capture that had an ability started a play, at once
    assert out["from the top"] == "First Drill"
    assert out["stopped"]["running"] is False and out["stopped"]["effects"] == 0 and out["stopped"]["error"] == ""


def test_the_board_is_told_whether_an_effect_of_the_movers_army_played():
    take = lambda mover, slot, a, b, **more: dict({"from": a, "to": b, "mover": {"code": mover, "slot": slot}, "victim": {"code": "r", "slot": "r2"}, "reduced": True}, **more)
    out = ask_armies({
        "register": ["call", "registerArmy", TIN], "white": ["call", "setArmy", True, ARMY],
        "r1": ["abilities", ARMY, "r1", [drill("First Drill")]], "p": ["abilities", ARMY, "p", [drill("Bayonet", ms=400)]],
        "black is classic": ["call", "captureDispatch", None, take("r", "r1", "a8", "a1")],
        "no ability": ["call", "captureDispatch", None, take("K", "k", "e1", "e2")],
        "not a square": ["call", "captureDispatch", None, take("R", "r1", "a1", "i9")],
        "nobody moved": ["call", "captureDispatch", None, {"from": "a1", "to": "a8"}],
        "nothing yet": ["call", "vfxStats"],
        "rook": ["call", "captureDispatch", None, take("R", "r1", "a1", "a8", at="a8", flip=False)],
        "rook, board turned": ["call", "captureDispatch", None, take("R", "r1", "a1", "a8", flip=True)],
        "in passing": ["call", "captureDispatch", None, dict(take("P", "p", "e5", "d6", at="d5", flip=False), victim={"code": "p", "slot": "p"})],
        "then": ["call", "vfxStats"],
        "log": ["log"],
        # a board that says nothing about motion or about who was taken
        "the site asks for less motion": ["read", "reducedMotion = true"],
        "calm": ["call", "captureDispatch", None, {"from": "a1", "to": "a8", "mover": {"code": "R", "slot": "r1"}}],
        "the site asks for all of it": ["read", "reducedMotion = false"],
        "lively": ["call", "captureDispatch", None, {"from": "a1", "to": "a8", "mover": {"code": "R", "slot": "r1"}}],
        "by default": ["log"],
        "stop": ["call", "vfxCancel"],
    })
    assert [out[k] for k in ("black is classic", "no ability", "not a square", "nobody moved")] == [False] * 4
    assert out["nothing yet"]["plays"] == 0 and out["nothing yet"]["running"] is False
    assert [out[k] for k in ("rook", "rook, board turned", "in passing")] == [True] * 3
    assert out["then"]["plays"] == 3 and out["then"]["last"] == "Bayonet"
    up, turned, passing = out["log"]
    # in board units, a square 100 wide: a1 is the bottom left square, a8 the top left one
    assert (up["from"], up["to"], up["at"]) == ({"x": 50, "y": 750}, {"x": 50, "y": 50}, {"x": 50, "y": 50})
    assert up["dir"] == {"x": 0, "y": -1} and up["dist"] == 700 and up["ang"] == pytest.approx(-math.pi / 2)
    assert (up["side"], up["role"], up["slot"], up["elite"], up["reduced"]) == ("w", "r", "r1", True, True)
    assert up["victim"] == {"side": "b", "role": "r", "slot": "r2"}
    # seen from Black's side the same move runs down the right edge
    assert (turned["from"], turned["to"], turned["dir"]) == ({"x": 750, "y": 50}, {"x": 750, "y": 750}, {"x": 0, "y": 1})
    # e5xd6 in passing: the pawn lands on d6 and the one it took stood on d5
    assert (passing["from"], passing["to"], passing["at"]) == ({"x": 450, "y": 350}, {"x": 350, "y": 250}, {"x": 350, "y": 350})
    assert passing["elite"] is False and passing["victim"] == {"side": "b", "role": "p", "slot": "p"}
    # nothing said about motion: the visitor's own setting decides (the page reads it once, into reducedMotion)
    assert (out["calm"], out["lively"]) == (True, True)
    calm, lively = out["by default"]
    assert (calm["reduced"], lively["reduced"]) == (True, False) and (calm["q"], lively["q"]) == (0.5, 1)
    assert calm["victim"] == {"side": "b", "role": "p", "slot": "p"}            # nobody named: a pawn of the other side


# ---------- the effects engine: one play, frame by frame ----------

PAL = {"ink": "#101820", "glow": "#3FA7FF", "core": "#F8FBFF"}
LONG_WATCH = drill("Long Watch", pal=PAL, decal=None, impact={"power": 0},      # no moment named for the hit: the engine's own, at 66%
                   spans=[[0.25, 0.74, "mid"], [0.9, 2.0, "late"]], moments=[[0.5, "b"], [0.1, "a"], [0.5, "c"], [1.5, "d"]])
HAMMER_FALL = drill("Hammer Fall", pal=PAL, decal="cracks", impact={"at": 0.5, "power": 1}, spans=[[0, 1, "all"]], moments=[[0.2, "rattle", "shake"]])
QUICK_JAB = drill("Quick Jab", ms=400, moments=[[0.3, "strike", "impact"]])
FLOOD = drill("Flood", ms=400, moments=[[0.1, "burst", "emit", 5000]])
DRUM_ROLL = drill("Drum Roll", ms=200, moments=[[0.7, "after"], [0.6, "before"], [0.3, "x"], [0.26, "w"]])
LOOSE_RIVET = drill("Loose Rivet", ms=400, spans=[[0, 1, "on"]], moments=[[0.2, "oops", "slip"]])
BENT_PIN = drill("Bent Pin", ms=400, spans=[[0, 1, "on"], [0.25, 0.75, "bent", "slip"]])
SHOW = "[vfxCore.hits.length, vfxCore.dim > 0]"          # a hit ringing out (flash, rings, speed lines, split colours); the board dimmed


@pytest.fixture(scope="module")
def plays():
    """Eight plays on one page, one after the other, each on a clock of its own."""
    go = lambda role, slot, now, reduced: ["call", "playCapture", piece("w", role, slot), rect("a1", 50), rect("a8", 50), {"now": now, "reduced": reduced, "showCallouts": False}]
    return ask_armies({
        "r1": ["abilities", ARMY, "r1", [LONG_WATCH]], "r2": ["abilities", ARMY, "r2", [HAMMER_FALL]], "p": ["abilities", ARMY, "p", [QUICK_JAB]],
        "n1": ["abilities", ARMY, "n1", [FLOOD]], "b1": ["abilities", ARMY, "b1", [DRUM_ROLL]], "q": ["abilities", ARMY, "q", [LOOSE_RIVET]],
        "k": ["abilities", ARMY, "k", [BENT_PIN]],
        # 1. a rook's play of 800 ms with frames 20 ms apart; its impact has no show, so the clock never stops
        "watch": go("r", "r1", 1000, False),
        "watch frames": ["frames", 1020, 20, 82],
        "watch end": ["finish", 1020 + 82 * 20, 20, 1000],
        "watch log": ["log"],
        # 2. a rook's play with a full impact at half time, frames 10 ms apart
        "hammer": go("r", "r2", 20000, False),
        "hammer frames": ["frames", 20010, 10, 40],
        "hammer hit": ["read", SHOW],
        "hammer more frames": ["frames", 20410, 10, 50],
        "hammer end": ["finish", 20910, 10, 2000],
        "hammer log": ["log"],
        # 3. the same for a visitor who asked for less motion
        "calm": go("r", "r2", 40000, True),
        "calm frames": ["frames", 40010, 10, 40],
        "calm hit": ["read", SHOW],
        "calm more frames": ["frames", 40410, 10, 50],
        "calm end": ["finish", 40910, 10, 2000],
        "calm log": ["log"],
        # 4. a pawn's ability that strikes by itself at 30%
        "jab": go("p", "p", 60000, False),
        "jab frames": ["frames", 60020, 20, 22],
        "jab end": ["finish", 60020 + 22 * 20, 20, 1000],
        "jab log": ["log"],
        # 5. an ability that asks for far more particles than there is room for (less motion: half as many, and none of the engine's own)
        "empty the pool": ["call", "vfxParticlesClear", True],
        "flood": go("n", "n1", 70000, True),
        "flood frames": ["frames", 70020, 20, 4],
        "flood end": ["finish", 70100, 20, 1000],
        "flood log": ["log"],
        # 6. frames 50 ms apart on a play of 200 ms: several moments fall into one frame
        "drum": go("b", "b1", 80000, False),
        "drum frames": ["frames", 80050, 50, 3],
        "drum end": ["finish", 80200, 20, 1000],
        "drum log": ["log"],
        # 7. an ability with a mistake in it
        "rivet": go("q", "q", 90000, False),
        "rivet end": ["finish", 90020, 20, 1000],
        "rivet log": ["log"],
        # 8. an ability with a mistake in what it draws on every frame (less motion: it is over when its 400 ms are)
        "pin": go("k", "k", 100000, True),
        "pin end": ["finish", 100020, 20, 1000],
        "pin log": ["log"],
    })


def noted(log, what, tag=None):
    return [e for e in log if e["what"] == what and (tag is None or e["tag"] == tag)]


def test_a_play_runs_from_start_to_finish_on_the_clock_it_is_given(plays):
    assert plays["watch"] == "Long Watch"
    frames, log = plays["watch frames"], plays["watch log"]
    run, = noted(log, "run")
    # a board 400 pixels wide: the rook goes up the a-file, in board units from (50, 750) to (50, 50)
    assert (run["from"], run["to"], run["dist"], run["dur"], run["elite"], run["reduced"]) == ({"x": 50, "y": 750}, {"x": 50, "y": 50}, 700, 800, True, False)
    assert run["q"] == 1 and run["n10"] == 10
    assert run["pal"] == dict(PAL, hot=PAL["core"], alt=PAL["glow"])           # the two colours left out are filled in
    # frame n is at 1000 + 20n ms, so the play is at n / 40 of its length
    # "mid" is open from 25% to 74%: a call on every frame from 10 to 29, and one last call on frame 30, the
    # first past its end. That one is given exactly 1, where the sum itself would have come to 1.02.
    mid = noted(log, "span", "mid")
    assert [e["now"] for e in mid] == [1000 + 20 * n for n in range(10, 31)]
    assert [e["u"] for e in mid[:-1]] == pytest.approx([(n / 40 - 0.25) / 0.49 for n in range(10, 30)])
    assert mid[0]["u"] == 0 and mid[-1]["u"] == 1 and all(0 <= e["u"] <= 1 for e in mid)
    late = noted(log, "span", "late")                                          # 90% to 200%: the play lasts as long as its longest span
    assert [e["now"] for e in late] == [1000 + 20 * n for n in range(36, 81)]
    assert late[-1]["u"] == 1 and late[-2]["u"] == pytest.approx((79 / 40 - 0.9) / 1.1)
    assert all(a["u"] < b["u"] for a, b in zip(late, late[1:]))
    # the moments: once each, in the order of their place on the timeline and not of how they were written
    assert [(e["tag"], e["now"]) for e in noted(log, "moment")] == [("a", 1080), ("b", 1400), ("c", 1400), ("d", 2200)]
    # the engine's own impact, at 66%: 528 ms, so on the frame at 540 ms, and never again
    impacts = [f["impacts"] for f in frames]
    assert impacts[:26] == [0] * 26 and impacts[26:] == [1] * 56
    assert all(f["juiced"] == 0 and not f["shaking"] for f in frames)          # power 0: the hit lands without the show
    # alive until the frame at 1600 ms (twice its 800), gone on that frame
    assert [f["effects"] for f in frames[:79]] == [1] * 79 and [f["effects"] for f in frames[79:]] == [0] * 3
    assert all(f["alive"] and f["running"] for f in frames) and frames[0]["pool"]["spawned"] > 0      # breath drawn in at the start
    end = plays["watch end"]
    assert end["done"] and end["stats"]["running"] is False and end["stats"]["effects"] == 0
    assert end["stats"]["pool"]["alive"] == 0 and end["stats"]["decals"] == 0 and end["stats"]["error"] == ""


def test_a_hit_stops_the_plays_own_clock_and_none_of_its_time_is_lost(plays):
    frames, log = plays["hammer frames"] + plays["hammer more frames"], plays["hammer log"]
    calls = noted(log, "span", "all")
    lived = len(calls)
    # Frame k is at 20000 + 10k. The hit lands on frame 40 (400 of 800 ms) and holds the play: its clock stands
    # at 400 while the frames go by, and then goes on from there. The hold is measured here as the time that
    # went by less the time the play moved on. The brief asks for 35 to 55 ms; a hit of full power gets the
    # longest. (Everything below follows from `hold`: if the engine is tuned, this is the one number to change.)
    assert [e["now"] for e in calls] == [20000 + 10 * k for k in range(1, lived + 1)]
    assert [e["t"] for e in calls[:40]] == pytest.approx([10 * k for k in range(1, 41)])
    hold = 10 * (lived - 40) - (calls[-1]["t"] - 400)
    assert hold == pytest.approx(55)
    clock = [10 * k for k in range(1, 41)] + [max(400, 10 * k - hold) for k in range(41, lived + 1)]
    assert [e["t"] for e in calls] == pytest.approx(clock)
    assert [e["dt"] for e in calls] == pytest.approx([b - a for a, b in zip([0] + clock, clock)])
    assert [e["dt"] for e in calls[40:40 + int(hold // 10)]] == [0] * int(hold // 10)         # whole frames on which it did not move at all
    # all 800 ms were played: it ended later by the hold, not shorter
    assert calls[-2]["t"] < 800 <= calls[-1]["t"] and lived == math.ceil((800 + hold) / 10 - 1e-9)
    assert [e["u"] for e in calls[:-1]] == pytest.approx([t / 800 for t in clock[:-1]]) and calls[-1]["u"] == 1
    assert [f["effects"] for f in frames] == [1] * (lived - 1) + [0] * (len(frames) - lived + 1)
    before = plays["watch end"]["stats"]
    assert [f["impacts"] - before["impacts"] for f in frames] == [0] * 39 + [1] * 51          # struck once, on frame 40
    assert frames[38]["juiced"] == before["juiced"] and frames[-1]["juiced"] == before["juiced"] + 1
    assert plays["hammer hit"] == [1, True]
    # the ability's own shake (at 20%: frame 16) lasts 160 ms, which is 16 frames; the hit shakes the board again
    shaking = [f["shaking"] for f in frames]
    assert shaking[:39] == [False] * 15 + [True] * 16 + [False] * 8 and shaking[39] is True and shaking[-1] is False
    # the scar is stamped when the aftermath begins (78%: 624 ms on the play's clock) and takes about 2.5 s to fade
    # once the play is over
    stamped = math.ceil((624 + hold) / 10 - 1e-9)
    assert [f["decals"] for f in frames[stamped - 2:stamped + 1]] == [0, 1, 1] and frames[-1]["stamped"] == before["stamped"] + 1
    end = plays["hammer end"]
    assert end["done"] and 2400 <= end["now"] - (20000 + 10 * lived) <= 2600
    assert end["stats"]["decals"] == 0 and end["stats"]["pool"]["alive"] == 0 and end["stats"]["running"] is False and end["stats"]["error"] == ""


def test_reduced_motion_keeps_the_strokes_and_drops_the_show(plays):
    frames, log = plays["calm frames"] + plays["calm more frames"], plays["calm log"]
    run, = noted(log, "run")
    assert run["reduced"] is True and run["q"] == 0.5 and run["n10"] == 5       # half the particles at the most
    calls = noted(log, "span", "all")
    assert [e["t"] for e in calls] == pytest.approx([10 * k for k in range(1, 81)])         # no hitstop: 80 frames, 800 ms
    assert calls[-1]["u"] == 1 and [f["effects"] for f in frames[78:81]] == [1, 0, 0]
    assert noted(log, "moment", "rattle")                                       # the ability asked for a shake as before
    assert not any(f["shaking"] for f in frames)                                # ... and the board did not move
    before = plays["hammer end"]["stats"]
    assert [f["impacts"] for f in frames] == [before["impacts"]] * 39 + [before["impacts"] + 1] * 51      # the hit is counted
    assert {f["juiced"] for f in frames} == {before["juiced"]}                  # but nothing of its show was started
    assert plays["calm hit"] == [0, False]                                      # no flash, no rings, no split colours, no dimming
    assert {f["pool"]["spawned"] for f in frames} == {before["pool"]["spawned"]}            # no breath drawn in, no motes after
    assert frames[-1]["decals"] == 1                                            # the scar stays, for a shorter while
    end = plays["calm end"]
    assert end["done"] and end["now"] - 40800 < plays["hammer end"]["now"] - 20860
    assert end["stats"]["running"] is False and end["stats"]["decals"] == 0


def test_an_ability_that_strikes_by_itself_is_not_struck_again(plays):
    frames, before = plays["jab frames"], plays["calm end"]["stats"]["impacts"]
    strike, = noted(plays["jab log"], "moment", "strike")
    assert strike["now"] == 60120 and strike["impacts"] == before               # 30% of 400 ms
    # one impact, on that frame: the engine's own at 66% (frame 14) stays away
    assert [f["impacts"] - before for f in frames] == [0] * 5 + [1] * 17
    assert [f["effects"] for f in frames[18:21]] == [1, 0, 0]                   # a pawn is not held by its hit: over at 400 ms
    assert plays["jab end"]["done"] and plays["jab end"]["stats"]["impacts"] == before + 1


def test_an_ability_cannot_overfill_the_pool_of_particles(plays):
    burst, = noted(plays["flood log"], "moment", "burst")
    # 5000 asked for; with less motion the engine halves that to 2500; 1200 fit and 1300 are counted as dropped
    assert burst["made"] == 1200
    for f in plays["flood frames"][1:]:
        assert f["pool"] == {"size": 1200, "alive": 1200, "peak": 1200, "spawned": 1200, "dropped": 1300}
    assert plays["flood frames"][0]["pool"]["alive"] == 0
    end = plays["flood end"]
    assert end["done"] and end["stats"]["pool"]["alive"] == 0 and end["stats"]["pool"]["peak"] == 1200


def test_moments_that_fall_into_one_frame_fire_in_order_with_the_impact_among_them(plays):
    fired = noted(plays["drum log"], "moment")
    assert [(e["tag"], e["now"]) for e in fired] == [("w", 80100), ("x", 80100), ("before", 80150), ("after", 80150)]
    before, after = fired[2], fired[3]
    assert after["impacts"] == before["impacts"] + 1                            # the impact at 66% came between 60% and 70%
    assert plays["drum frames"][-1]["impacts"] == after["impacts"] and plays["drum end"]["stats"]["impacts"] == after["impacts"]
    assert plays["drum end"]["done"]


def test_a_slip_in_an_ability_is_reported_and_the_play_still_ends(plays):
    assert plays["drum end"]["stats"]["error"] == ""                            # nothing had gone wrong until now
    log, end = plays["rivet log"], plays["rivet end"]
    assert len(noted(log, "moment", "oops")) == 1
    assert noted(log, "span", "on")[-1]["u"] == 1                               # the rest of the ability went on
    assert end["done"] and end["stats"]["running"] is False and end["stats"]["effects"] == 0
    assert end["stats"]["error"] == "Loose Rivet: a slip in the ability"
    # a slip in what is drawn on every frame happens once: that span is not called again, the others are
    log, end = plays["pin log"], plays["pin end"]
    assert [(e["now"], e["u"]) for e in noted(log, "span", "bent")] == [(100100, 0)]
    assert [e["now"] for e in noted(log, "span", "on")] == [100000 + 20 * n for n in range(1, 21)] and noted(log, "span", "on")[-1]["u"] == 1
    assert end["done"] and end["now"] == 100400 and end["stats"]["error"] == "Bent Pin: a slip in the span"


def test_the_engine_keeps_time_by_the_frames_it_is_given():
    steady = lambda name, tag: drill(name, impact={"power": 0}, spans=[[0, 1, tag]])
    go = lambda slot, now: ["call", "playCapture", piece("w", "r", slot), rect("a1"), rect("a8"), {"now": now, "reduced": False, "showCallouts": False}]
    out = ask_armies({
        "r1": ["abilities", ARMY, "r1", [steady("Slow March", "a")]], "r2": ["abilities", ARMY, "r2", [steady("Quick March", "b")]],
        "p": ["abilities", ARMY, "p", [drill("Long Roll", ms=200, spans=[[0.5, 99, "x"]], moments=[[50, "m"]])]],
        "q": ["abilities", ARMY, "q", [drill("Late Blow", ms=200, impact={"at": 1.5, "power": 0})]],
        "first": go("r1", 1000),
        "two frames": ["frames", 1020, 20, 2],
        "a late frame": ["frames", 1240, 20, 1],           # 200 ms after the one before
        "on time again": ["frames", 1260, 20, 1],
        "second": go("r2", 1270),                           # begins between two frames
        "both": ["frames", 1280, 20, 2],
        "log": ["log"],
        "both playing": ["call", "vfxStats"],
        "the tab was away": ["frames", 2400, 20, 2],       # 1.1 s without a frame
        "dropped": ["call", "vfxStats"],
        "third": go("r1", 5000),
        "soon after": go("r2", 5600),                       # neither has had a frame; 600 ms apart
        "two waiting": ["call", "vfxStats"],
        "long after": go("r2", 7000),                       # and now 1.4 s have gone by without one
        "one left": ["call", "vfxStats"],
        "stop": ["call", "vfxCancel"],
        "forget": ["log"],
        # an ability that asks for a span to 99 times its length, and a moment at 50 times
        "long roll": ["call", "playCapture", piece("w", "p", "p"), rect("e4"), rect("d5"), {"now": 9000, "reduced": True, "showCallouts": False}],
        "long roll end": ["finish", 9020, 20, 200],
        "long roll log": ["log"],
        # an ability of 200 ms whose hit is named for 300 ms, and nothing else to wait for
        "late blow": ["call", "playCapture", piece("w", "q", "q"), rect("e4"), rect("d5"), {"now": 20000, "reduced": True, "showCallouts": False}],
        "late blow frames": ["frames", 20020, 20, 16],
    })
    a = [(e["now"], e["t"], e["dt"]) for e in noted(out["log"], "span", "a")]
    b = [(e["now"], e["t"], e["dt"]) for e in noted(out["log"], "span", "b")]
    # a frame that comes 200 ms late moves a play on by 50 ms and no more: it goes on from where it was, it does not leap
    assert a == [(1020, 20, 20), (1040, 40, 20), (1240, 90, 50), (1260, 110, 20), (1280, 130, 20), (1300, 150, 20)]
    # a play that began 10 ms before a frame has played 10 ms on that frame, not the frame's whole 20
    assert b == [(1280, 10, 10), (1300, 30, 20)]
    assert out["both playing"]["effects"] == 2 and out["both playing"]["running"] is True
    # over a second without a frame (the tab was away): the move this belonged to is old news, and all of it is dropped
    assert [f["alive"] for f in out["the tab was away"]] == [False, False]
    assert (out["dropped"]["running"], out["dropped"]["effects"], out["dropped"]["error"]) == (False, 0, "")
    # the same when a new capture comes: what has had no frame for over a second does not play over the new position
    assert out["two waiting"]["effects"] == 2
    assert out["one left"]["effects"] == 1 and out["one left"]["last"] == "Quick March" and out["one left"]["plays"] == 5
    # an ability may schedule as far as two and a half times its own length, and no further: 500 ms for one of 200
    end, roll = out["long roll end"], noted(out["long roll log"], "span", "x")
    moment, = noted(out["long roll log"], "moment", "m")
    assert end["done"] and end["now"] == 9500 and end["stats"]["error"] == ""
    assert (moment["now"], moment["p"]) == (9500, 2.5)
    assert roll[0]["now"] == 9100 and roll[1]["u"] == pytest.approx(0.05)           # 60% is a twentieth of the way from 50% to 250%
    assert (roll[-1]["now"], roll[-1]["u"]) == (9500, 1)
    # a hit named for after the ability's end is waited for: the play lasts until it has landed
    frames, before = out["late blow frames"], end["stats"]["impacts"]
    assert [f["impacts"] - before for f in frames] == [0] * 14 + [1] * 2
    assert [f["effects"] for f in frames] == [1] * 14 + [0] * 2


# ---------- the effects engine: particles and brushes ----------

KINDS = ["scorch", "cracks", "ripples", "gouges", "bolt", "petals", "ink"]
AIR = [(100, 200, 0), (400, 400, 500), (733.5, 61.25, 1234), (12, 790, 90000), (399, 401, 16)]
H = 0.01
LINE = [100, 400, 500, 400]


@pytest.fixture(scope="module")
def tools():
    fresh = {"life": [300, 300]}
    steps = {
        "pool size": ["read", "VFX_POOL"],
        "clear": ["call", "vfxParticlesClear", True],
        "empty": ["call", "vfxPoolStats"],
        "sparks": ["call", "vfxEmit", "spark", 400, 400, 700, fresh],
        "embers": ["call", "vfxEmit", "ember", 400, 400, 700, fresh],
        "full": ["call", "vfxPoolStats"],
        "beads": ["call", "vfxEmit", "bead", 400, 400, 50, fresh],
        "no such kind": ["call", "vfxEmit", "confetti", 400, 400, 50, fresh],
        "still full": ["call", "vfxPoolStats"],
        "250 ms on": ["read", "(function () { for (var i = 1; i <= 5; i++) vfxParticlesStep(50, 1000 + 50 * i); return vfxPoolStats(); })()"],
        "350 ms on": ["read", "(function () { for (var i = 6; i <= 7; i++) vfxParticlesStep(50, 1000 + 50 * i); return vfxPoolStats(); })()"],
        "ten more": ["call", "vfxEmit", "spark", 400, 400, 10, fresh],
        "after": ["call", "vfxPoolStats"],
        "tidy": ["call", "vfxParticlesClear", True],
        # a spark that leaves a spark like itself when it dies, which leaves another ...
        "generations": ["read", """(function () {
            var o = { life: [100, 100], speed: [0, 0] }, born = [], i;
            o.die = { kind: "spark", n: 1, o: o };
            vfxEmit("spark", 400, 400, 1, o);
            for (i = 1; i <= 16; i++) { vfxParticlesStep(50, 2000 + 50 * i); born.push(vfxPoolStats().spawned); }
            return [born, vfxPoolStats()];
        })()"""],
        "tidy again": ["call", "vfxParticlesClear", True],
        # 1150 sparks that each leave one spark behind, all dying on the same frame
        "last sparks": ["read", """(function () {
            var o = { life: [100, 100], speed: [0, 0], die: { kind: "spark", n: 1, o: { life: [1000, 1000], speed: [0, 0] } } }, i;
            vfxEmit("spark", 400, 400, 1150, o);
            for (i = 1; i <= 3; i++) vfxParticlesStep(50, 3000 + 50 * i);
            return [vfxPoolStats(), vfxEmit("spark", 400, 400, 90, { life: [100, 100] }), vfxPoolStats()];
        })()"""],
        "and tidy": ["call", "vfxParticlesClear", True],
        "dice": ["read", "(function () { var a = vfxRng(7), b = vfxRng(7), c = vfxRng(8), out = { a: [], b: [], c: [] }, i; for (i = 0; i < 300; i++) { out.a.push(a()); out.b.push(b()); out.c.push(c()); } return out; })()"],
        "nothing to show": ["read", "[vfxRibbonPoly([100, 400, 500, 400], 0, 0, 1, 'blade'), vfxRibbonPoly([100, 400, 500, 400], 40, 0.6, 0.6, 'blade'), vfxRibbonPoly([100, 400], 40, 0, 1, 'blade')]"],
        "part": ["call", "vfxRibbonPoly", LINE, 40, 0.25, 0.75, "crescent"],
        "bent": ["read", "vfxRibbonPoly(vfxArc(400, 400, 150, 0, Math.PI / 2, 24), 30, 0, 1, 'blade')"],
        "no such scar": ["decal", "confetti", 450, 350, 100, 1, 1, {}],
        "gouges, turned": ["decal", "gouges", 450, 350, 100, 5, 1, {"rot": 0.4}],
        "faint": ["decal", "ink", 450, 350, 100, 1, 0, {}],
    }
    for n, (x, y, t) in enumerate(AIR):
        for name, dx, dy in (("here", 0, 0), ("east", H, 0), ("west", -H, 0), ("south", 0, H), ("north", 0, -H)):
            steps["air %d %s" % (n, name)] = ["call", "vfxCurl", x + dx, y + dy, t, [0, 0]]
    for taper in ("blade", "crescent", "wave", "even", [0.2, 0.3]):
        steps["ribbon %s" % (taper,)] = ["call", "vfxRibbonPoly", LINE, 40, 0, 1, taper]
    for kind in KINDS:
        for size in (100, 60):
            for seed in (1, 2, 77):
                steps["%s %d %d" % (kind, size, seed)] = ["decal", kind, 450, 350, size, seed, 1, {}]
        steps["%s again" % kind] = ["decal", kind, 450, 350, 100, 77, 1, {}]
    return ask_armies(steps)


def test_the_pool_of_particles_is_never_overfilled_and_counts_what_it_dropped(tools):
    assert tools["pool size"] == 1200                        # the brief asks for 1,000 to 1,200 slots, made once
    assert tools["empty"] == {"size": 1200, "alive": 0, "peak": 0, "spawned": 0, "dropped": 0}
    assert tools["sparks"] == 700 and tools["embers"] == 500                    # 700 asked for, room for 500
    assert tools["full"] == {"size": 1200, "alive": 1200, "peak": 1200, "spawned": 1200, "dropped": 200}
    assert tools["beads"] == 0 and tools["no such kind"] == 0
    assert tools["still full"] == {"size": 1200, "alive": 1200, "peak": 1200, "spawned": 1200, "dropped": 250}       # an unknown kind is not a drop
    assert tools["250 ms on"]["alive"] == 1200               # they live 300 ms
    assert tools["350 ms on"] == {"size": 1200, "alive": 0, "peak": 1200, "spawned": 1200, "dropped": 250}
    assert tools["ten more"] == 10                           # the slots of the dead are used again
    assert tools["after"] == {"size": 1200, "alive": 10, "peak": 1200, "spawned": 1210, "dropped": 250}


def test_what_particles_throw_off_stops_at_the_third_generation_and_leaves_room(tools):
    born, left = tools["generations"]
    # the first spark, the one it left, and the one that one left: the third leaves nothing
    assert born[0] == 1 and born[-1] == 3 and born == sorted(born)
    assert (left["alive"], left["spawned"], left["dropped"]) == (0, 3, 0)
    # What particles throw off by themselves stops short of the pool's last slots (at 92% of it), so that a new
    # burst of an ability still finds room. Each of the 1150 tried to leave one behind: made or counted as dropped.
    full, made, after = tools["last sparks"]
    assert 1000 < full["alive"] <= 0.92 * 1200 and full["spawned"] + full["dropped"] == 2 * 1150 and full["dropped"] > 0
    assert made == 90 and after["alive"] == full["alive"] + 90 and after["dropped"] == full["dropped"]


def test_the_same_seed_gives_the_same_numbers(tools):
    a, b, c = (tools["dice"][k] for k in "abc")
    assert a == b and a != c
    assert all(0 <= x < 1 for x in a + c) and len(set(a)) == 300
    assert 0.4 < sum(a) / 300 < 0.6 and min(a) < 0.1 and max(a) > 0.9


def test_the_swirling_air_neither_piles_up_nor_thins_out(tools):
    speeds = []
    for n in range(len(AIR)):
        here, east, west, south, north = (tools["air %d %s" % (n, name)] for name in ("here", "east", "west", "south", "north"))
        # what flows in sideways flows out up or down: the two rates of change cancel
        spread = (east[0] - west[0]) / (2 * H) + (south[1] - north[1]) / (2 * H)
        assert abs(spread) < 1e-6, AIR[n]
        speeds.append(math.hypot(*here))
    assert all(0.01 < s <= 1 for s in speeds) and len({round(s, 6) for s in speeds}) == len(AIR)       # it does move, and not everywhere alike


def points(flat):
    return list(zip(flat[0::2], flat[1::2]))


def test_a_ribbon_is_a_closed_shape_that_comes_to_a_point_at_both_ends(tools):
    for taper in ("blade", "crescent", "wave", "even", [0.2, 0.3]):
        shape = points(tools["ribbon %s" % (taper,)])
        half = len(shape) // 2
        assert len(shape) >= 8 and len(shape) % 2 == 0, taper
        assert shape[0] == shape[-1] == pytest.approx((100, 400)), taper                    # closed, and no wider than a point where it starts
        assert shape[half - 1] == shape[half] == pytest.approx((500, 400)), taper           # one edge runs out, the other comes back from the same point
        assert all(100 - 1e-9 <= x <= 500 + 1e-9 for x, _ in shape), taper
        # the two edges lie either side of the path, and 40 wide means 20 each side at the most
        assert all(a[0] == pytest.approx(b[0]) and a[1] + b[1] == pytest.approx(800) for a, b in zip(shape[:half], reversed(shape[half:]))), taper
        widest = max(shape, key=lambda p: abs(p[1] - 400))
        assert 19 < abs(widest[1] - 400) <= 20 + 1e-9, taper
        if taper == "crescent":
            assert widest[0] == pytest.approx(300) and abs(widest[1] - 400) == pytest.approx(20)      # fat in the middle
        if taper == "blade":
            assert 340 <= widest[0] <= 460                   # fat near the head: well past the middle, and not at the tip
    part = points(tools["part"])                             # only the middle half of the path is shown
    assert part[0] == part[-1] == pytest.approx((200, 400)) and part[len(part) // 2] == pytest.approx((400, 400))
    assert all(200 - 1e-9 <= x <= 400 + 1e-9 and abs(y - 400) <= 20 + 1e-9 for x, y in part)
    bent = points(tools["bent"])                             # a quarter circle from (550, 400) round to (400, 550)
    assert bent[0] == bent[-1] == pytest.approx((550, 400))
    assert bent[len(bent) // 2 - 1] == bent[len(bent) // 2] == pytest.approx((400, 550))
    assert all(abs(math.hypot(x - 400, y - 400) - 150) <= 15.5 for x, y in bent)            # 30 wide: 15 either side of the circle (and a hair for its corners)
    assert tools["nothing to show"] == [[], [], []]


def test_a_scar_stays_inside_its_square_and_is_the_same_for_the_same_seed(tools):
    drawn = {"beginPath", "moveTo", "lineTo", "quadraticCurveTo", "bezierCurveTo", "arc", "closePath", "fill"}
    for kind in KINDS:
        for size in (100, 60):
            for seed in (1, 2, 77):
                scar = tools["%s %d %d" % (kind, size, seed)]
                assert scar["fills"] >= 2 and scar["ops"] > 20, (kind, size, seed)
                assert scar["far"] <= size / 2 + 1e-6, (kind, size, seed)                   # nothing further than half the square from its middle
                assert set(scar["calls"]) <= drawn, (kind, scar["calls"])                   # filled shapes only: no pen line, no picture, no blur
                assert scar["alpha"] == 1                                                   # the canvas is handed back as it was
        assert tools["%s again" % kind] == tools["%s 100 77" % kind]                        # the same scar, call for call
        assert len({tools["%s 100 %d" % (kind, seed)]["sig"] for seed in (1, 2, 77)}) == 3  # another seed, another scar
    assert tools["gouges, turned"]["far"] <= 50 + 1e-6 and tools["gouges, turned"]["fills"] >= 2
    assert tools["no such scar"]["ops"] == 0 and tools["faint"]["ops"] == 0


# ---------- the files a theme is made of ----------

RETURNS = {"return", "typeof", "case", "in", "of", "void", "delete", "throw", "else", "do", "instanceof"}


def code_only(text):
    """A script without its comments and with every text and pattern in it emptied, so that a word in a
    sentence is not taken for code. A template literal is left standing: the caller looks for its quotes."""
    out, i, n, last, word = [], 0, len(text), "", ""
    while i < n:
        c, two = text[i], text[i:i + 2]
        if two == "//":
            i = text.find("\n", i)
            i = n if i < 0 else i
        elif two == "/*":
            i = text.find("*/", i + 2)
            i = n if i < 0 else i + 2
        elif c in "'\"":
            j = i + 1
            while j < n and text[j] != c:
                j += 2 if text[j] == "\\" else 1
            out.append(c + c)
            i, last, word = j + 1, c, ""
        elif c == "/" and (last == "" or last in "(,=:[!&|?{};+-*%<>~^" or (word in RETURNS and last.isalpha())):      # a pattern, not a division
            j, inside = i + 1, False
            while j < n and (text[j] != "/" or inside):
                if text[j] == "\\":
                    j += 1
                elif text[j] in "[]":
                    inside = text[j] == "["
                j += 1
            out.append("/./")
            i, last, word = j + 1, "/", ""
        else:
            out.append(c)
            if c.isalnum() or c in "_$":
                word = word + c if i and (text[i - 1].isalnum() or text[i - 1] in "_$") else c
                last = c
            elif not c.isspace():
                last, word = c, ""
            i += 1
    return "".join(out)


def theme_scripts():
    return sorted(THEMES.rglob("*.js"))


def test_the_reader_of_scripts_tells_code_from_words():
    code = code_only('"use strict";\nvar a = "let it => be", b = /`const`/g; // let us\n/* const */ var c = a / 2; return /let/.test(a);')
    assert code == '"";\nvar a = "", b = /./g; \n var c = a / 2; return /./.test(a);'
    assert code_only("var s = 'class of ... Math.random()'; x = y / 2 / z; // console.log") == "var s = ''; x = y / 2 / z; "


def test_every_theme_file_is_strict_and_written_the_way_the_site_is():
    scripts = theme_scripts()
    assert THEMES / "registry.js" in scripts and THEMES / "classic" / "manifest.js" in scripts
    engine = [SITE / "js" / "core" / name for name in ("army.js", "vfx-particles.js", "vfx-brush.js", "vfx-core.js")]
    for path in scripts + engine:
        text = path.read_text(encoding="utf-8")
        name = path.relative_to(SITE).as_posix()
        assert text.startswith('"use strict";\n'), name
        code = code_only(text)
        # var and function only: the page's files share their names that way, and the tests reach them that way
        assert "=>" not in code, name + ": an arrow function"
        assert "`" not in code, name + ": a template literal"
        assert not re.search(r"\b(?:const|let)\b", code), name + ": const or let"
        assert not re.search(r"\bclass\b", code), name + ": a class"
        assert "..." not in code, name + ": spread or rest"
        assert not re.search(r"\bfor\s*\([^;()]*\bof\b", code), name + ": for ... of"
        assert not re.search(r"\bvar\s*[\[{]|\bfunction\b[^(){}]*\([^(){}]*[\[{]", code), name + ": destructuring"
        assert not re.search(r"\bfunction\b[^(){}]*\([^(){}]*=", code), name + ": a default value for a parameter"
        # and the rules of the effects: a play repeats exactly, nothing is blurred while a frame is drawn, the console stays quiet
        assert "Math.random" not in code, name + ": Math.random (use the play's own dice, fx.rng)"
        assert "shadowBlur" not in code and not re.search(r"\.filter\s*=(?!=)", code), name + ": a blur computed on every frame"
        assert not re.search(r"\bconsole\s*\.", code), name + ": writes to the console"


def test_private_themes_are_kept_out_of_git_and_out_of_what_is_published():
    """Published themes listed in registry.js are allowed in git; any other folder under themes/ stays ignored."""
    ignored = [line.strip() for line in (SITE / ".gitignore").read_text(encoding="utf-8").splitlines()]
    for line in ("themes/*", "!themes/registry.js", "!themes/classic/"):
        assert line in ignored, line
    assert ignored.index("themes/*") < ignored.index("!themes/registry.js")          # the exceptions come after the rule they except
    assert ignored.index("themes/*") < ignored.index("!themes/classic/")
    public_themes = set(re.findall(r'"([a-z0-9_-]+)"', re.sub(r"/\*.*?\*/|//[^\n]*", "", (THEMES / "registry.js").read_text(encoding="utf-8"), flags=re.S)))
    assert "classic" in public_themes
    for name in public_themes:
        assert (THEMES / name / "manifest.js").is_file(), name
    private = [d.name for d in THEMES.iterdir() if d.is_dir() and d.name not in public_themes] if THEMES.is_dir() else []
    published = [SITE / "js" / name for name in site_scripts()] + [THEMES / "registry.js", THEMES / "classic" / "manifest.js", SITE / ".gitignore"]
    published += sorted((SITE / "css").glob("*.css")) + sorted(SITE.glob("*.html")) + sorted(SITE.glob("*/index.html")) + sorted((SITE / "tools").glob("*.py"))
    published += [f for f in sorted(HERE.glob("*.py")) + sorted(HERE.glob("*.js")) if f.name != "test_private_theme.py"]
    for path in published:
        text = path.read_text(encoding="utf-8")
        for name in private:                                  # on the build server there is none, and nothing to find
            assert not re.search(re.escape(name).replace("\\-", "[-_ .]?"), text, re.I), "%s names the private theme %s" % (path.name, name)
    # the list kept on this computer names only folders that are here
    local = THEMES / "local.js"
    if local.is_file():
        for name in re.findall(r'"([a-z0-9_-]+)"', re.sub(r"/\*.*?\*/|//[^\n]*", "", local.read_text(encoding="utf-8"), flags=re.S)):
            assert (THEMES / name / "manifest.js").is_file(), name


def test_the_engine_files_run_after_the_board_and_before_its_effects():
    listed = site_scripts()
    order = ["core/board.js", "core/army.js", "core/vfx-particles.js", "core/vfx-brush.js", "core/vfx-core.js", "core/board-effects.js"]
    places = [listed.index(name) for name in order]
    assert places == sorted(places) and len(set(places)) == 6
    assert listed.index("core/storage.js") < listed.index("core/army.js")           # the saved choice is read as the file loads

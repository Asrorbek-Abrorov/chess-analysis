"""Tests for the December 2026 improvements: aborted games, blunder explanations, the rating chart,
opening names and opening scores.

Run from the bot's folder:   python -m pytest tests -q
"""
import copy

import pytest

from test_app_logic import ask_page, needs_node
from test_bot_safety import api_game, bot, fresh  # noqa: F401


def aborted(n):
    g = api_game(n, "alice", "bob")
    g["white"]["result"] = "aborted"
    g["black"]["result"] = "aborted"
    return g


# ---------- aborted games are not games ----------

def test_the_bot_does_not_store_an_aborted_game(fresh):
    with fresh:
        assert bot.store_game(1, "alice", aborted(1)) is False
        assert bot.store_game(1, "alice", api_game(2, "alice", "bob")) is True
    assert [r["url"] for r in fresh.execute("SELECT url FROM games")] == ["https://www.chess.com/game/live/2"]


def test_aborted_games_saved_by_an_older_bot_are_removed_when_it_starts(tmp_path):
    db = bot.open_db(tmp_path / "old.db")
    with db:
        db.execute("INSERT INTO games (user_id, url, end_time, color, result, result_code, opponent, time_class, opening, family, pgn) "
                   "VALUES (1, 'u1', 1, 'white', 'loss', 'aborted', 'bob', 'blitz', 'x', 'x', '1. e4')")
        db.execute("INSERT INTO games (user_id, url, end_time, color, result, result_code, opponent, time_class, opening, family, pgn) "
                   "VALUES (1, 'u2', 2, 'white', 'loss', 'resigned', 'bob', 'blitz', 'x', 'x', '1. e4')")
    db.close()
    again = bot.open_db(tmp_path / "old.db")
    assert [r["url"] for r in again.execute("SELECT url FROM games")] == ["u2"]
    again.close()


@needs_node
def test_the_page_leaves_aborted_games_out_and_cleans_old_ones():
    out = ask_page({"calls": [
        ["gameFromApi", aborted(1), "alice"],
        ["gameFromApi", api_game(2, "alice", "bob"), "alice"],
        ["cleanGames", [{"id": "a", "code": "aborted", "result": "loss"}, {"id": "b", "code": "resigned", "result": "loss"},
                        {"id": "b", "code": "resigned", "result": "loss", "a": {"acc": 80}}]],
    ]})["calls"]
    assert out[0] is None
    assert out[1]["result"] == "win" and out[1]["code"] == "win"
    assert [g["id"] for g in out[2]] == ["b"] and out[2][0]["a"] == {"acc": 80}


# ---------- how to punish your opponent's blunders ----------

HANGING = "r1bqkb1r/pppp1ppp/5n2/4n3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 4"      # Black's knight on e5 is loose
FORK = "r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1"                                         # Nc7+ forks king and rook
MATE = "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1"                                     # Ra8 is mate


@needs_node
def test_the_punishment_says_what_it_wins_and_the_tactic_behind_it():
    out = ask_page({"calls": [
        ["punishSlip", HANGING, ["f3e5", "f6e4"], {"cp": 300, "mate": None}, True],
        ["punishSlip", FORK, ["b5c7", "e8d7", "c7a8"], {"cp": 500, "mate": None}, True],
        ["punishSlip", MATE, ["a1a8"], {"cp": None, "mate": 1}, True],
        ["punishSlip", "4k3/8/8/8/8/8/8/R3K3 w - - 0 1", ["a1a7"], {"cp": 500, "mate": None}, True],
    ]})["calls"]
    assert out[0] == {"why": "Nxe5 wins a knight for a pawn. Their knight on e5 was undefended.", "t": "hanging"}
    assert out[1] == {"why": "Nc7+ wins a rook. It forks their king and rook.", "t": "fork"}
    assert out[2] == {"why": "Ra8# is checkmate.", "t": "mate"}
    assert out[3] is None            # nothing is won and there is no tactic: nothing sure to say


def coach_game(pgn_moves, color, report):
    """The open game as the review page holds it, for coachLine."""
    import chess
    b, fens, moves, sans = chess.Board(), [], [], []
    for san in pgn_moves:
        fens.append(b.fen()); m = b.parse_san(san); sans.append(san)
        moves.append({"from": chess.square_name(m.from_square), "to": chess.square_name(m.to_square)})
        b.push(m)
    fens.append(b.fen())
    return {"meta": {"id": "x", "opp": "bob", "color": color}, "report": report, "sans": sans, "fens": fens, "moves": moves}


@needs_node
def test_the_coach_names_the_punishment_for_the_opponents_blunder():
    moves = ["e4", "e5", "Nf3", "Nf6", "Nxe5", "Nc6", "Nxc6", "dxc6"]
    rep = {"wp": [50, 50, 50, 50, 50, 50, 90, 90, 90], "kinds": "ss--sbs-", "phases": "oooooooo", "moments": [],
           "opp": [{"ply": 5, "kind": "blunder", "best": "e5c6", "bestSan": "Nxc6", "line": "4. Nxc6", "why": "Nxc6 wins a knight.", "t": "hanging"}]}
    found = coach_game(moves, "white", rep)
    missed = copy.deepcopy(found); missed["report"]["opp"][0]["best"] = "d2d4"
    old = copy.deepcopy(found); del old["report"]["opp"]
    slow = copy.deepcopy(missed); slow["report"]["kinds"] = "ss--sb--"
    out = ask_page({"calls": [["coachLine", found, 5], ["coachLine", missed, 5], ["coachLine", old, 5], ["coachLine", slow, 5]]})["calls"]
    assert "is a blunder by bob" in out[0] and "You found the punishment: Nxc6 wins a knight." in out[0]
    assert "You answered with the right move" in out[1] and "punish" not in out[1]      # a move as good as the engine's own
    assert "You answered with the right move" in out[2]                                 # a report without the new part still reads as before
    assert "You could have punished it: Nxc6 wins a knight." in out[3]


@needs_node
def test_every_analysed_game_says_how_to_punish_the_opponents_slips():
    from test_app_logic import OPERA
    rep = ask_page({"pipeline": [{"pgn": OPERA, "color": "white"}]})["pipeline"][0]
    report, played = rep["report"], rep["played"]
    assert report["opp"], "the stand-in engine sees slips by Black in the Opera game"
    for e in report["opp"]:
        assert e["ply"] % 2 == 1 and report["kinds"][e["ply"]] in "bm"       # only Black's (the opponent's) blunders and mistakes
        assert e["bestSan"] and e["line"].startswith(str(e["ply"] // 2 + 2) + ". " + e["bestSan"])


# ---------- the rating chart on Stats ----------

DAY = 86400


def rated(n, tc, rating, end):
    return {"id": f"g{n}", "tc": tc, "ur": rating, "end": end, "result": "win", "color": "white"}


@needs_node
def test_the_rating_line_follows_one_time_control_in_date_order():
    now = 1_800_000_000
    games = [rated(1, "blitz", 1000, now - 40 * DAY), rated(2, "blitz", 1100, now), rated(3, "blitz", 1050, now - 10 * DAY),
             rated(4, "rapid", 1500, now - 5 * DAY), rated(5, "blitz", 0, now - DAY), {**rated(6, "blitz", 1300, now - 2 * DAY), "local": 1}]
    s, none = ask_page({"calls": [["ratingSeries", games, "blitz"], ["ratingSeries", games, "bullet"]]})["calls"]
    assert [p["r"] for p in s["pts"]] == [1000, 1050, 1100]          # oldest first; unrated and local games left out
    assert (s["now"], s["hi"], s["lo"], s["peakAt"]) == (1100, 1100, 1000, now)
    assert s["month"] == 100                                           # 1100 now against 1000 more than 30 days ago
    assert none is None


@needs_node
def test_the_rating_change_is_left_out_when_no_game_is_a_month_old():
    now = 1_800_000_000
    s = ask_page({"calls": [["ratingSeries", [rated(1, "blitz", 900, now - DAY), rated(2, "blitz", 950, now)], "blitz"]]})["calls"][0]
    assert s["month"] is None


@needs_node
def test_only_time_controls_with_three_rated_games_get_a_chart_most_played_first():
    games = [rated(i, "blitz", 1000, 1 + i) for i in range(3)] + [rated(10 + i, "rapid", 1200, 1 + i) for i in range(5)] + \
            [rated(20 + i, "bullet", 800, 1 + i) for i in range(2)]
    assert ask_page({"calls": [["ratingKinds", games]]})["calls"][0] == ["rapid", "blitz"]


@needs_node
def test_the_chart_draws_every_game_and_thins_out_very_long_histories():
    short = ask_page({"calls": [["ratingSeries", [rated(i, "blitz", 1000 + i, 1000 + i * DAY) for i in range(5)], "blitz"]]})["calls"][0]
    long = ask_page({"calls": [["ratingSeries", [rated(i, "blitz", 1000 + i % 50, 1000 + i * 600) for i in range(1000)], "blitz"]]})["calls"][0]
    svg_short, svg_long = ask_page({"calls": [["ratingChart", short], ["ratingChart", long]]})["calls"]
    count = lambda svg: len(svg.split('class="rchart-line" points="')[1].split('"')[0].split())
    assert count(svg_short) == 5
    assert count(svg_long) <= 301
    assert svg_short.startswith("<svg") and "Rating from 1000 to 1004" in svg_short


# ---------- opening names and scores ----------

SLUGS = {
    "Queens-Gambit-Declined-Marshall-Defense-3...dxc4": ("Queen’s Gambit Declined Marshall Defense", "Queen’s Gambit Declined"),
    "Caro-Kann-Defense-Advance-Variation-3...Bf5": ("Caro-Kann Defense Advance Variation", "Caro-Kann Defense"),
    "Kings-Pawn-Opening-2.Nf3": ("King’s Pawn Opening", "King’s Pawn Opening"),
    "Bishops-Opening": ("Bishop’s Opening", "Bishop’s Opening"),
    "Alekhines-Defense-Scandinavian-Variation": ("Alekhine’s Defense Scandinavian Variation", "Alekhine’s Defense"),
    "Nimzo-Indian-Defense-Rubinstein-Variation": ("Nimzo-Indian Defense Rubinstein Variation", "Nimzo-Indian Defense"),
    "Semi-Slav-Defense-Meran-Variation": ("Semi-Slav Defense Meran Variation", "Semi-Slav Defense"),
    "Sicilian-Defense-Smith-Morra-Gambit-Accepted": ("Sicilian Defense Smith-Morra Gambit Accepted", "Sicilian Defense"),
    "Sicilian-Defense-Hyper-Accelerated-Dragon": ("Sicilian Defense Hyper-Accelerated Dragon", "Sicilian Defense"),
    "Petrovs-Defense": ("Petrov’s Defense", "Petrov’s Defense"),
    "Italian-Game-Two-Knights-Defense": ("Italian Game Two Knights Defense", "Italian Game"),
    "St-George-Defense": ("St. George Defense", "St. George Defense"),
}
URL = "https://www.chess.com/openings/"


def test_the_bot_puts_apostrophes_and_hyphens_back_in_opening_names():
    for slug, names in SLUGS.items():
        assert bot.opening_names(URL + slug) == names, slug
    assert bot.opening_names("") == ("Unknown", "Unknown")


@needs_node
def test_the_page_names_openings_exactly_as_the_bot_does():
    out = ask_page({"calls": [["openingNames", URL + slug] for slug in SLUGS]})["calls"]
    assert [tuple(o) for o in out] == list(SLUGS.values())


def test_tidying_a_name_twice_changes_nothing():
    for opening, family in SLUGS.values():
        assert bot.tidy_opening(opening) == opening and bot.tidy_opening(family) == family


def test_opening_names_saved_by_an_older_bot_are_tidied_when_it_starts(tmp_path):
    db = bot.open_db(tmp_path / "old.db")
    with db:
        db.execute("INSERT INTO games (user_id, url, end_time, color, result, result_code, opponent, time_class, opening, family, pgn) "
                   "VALUES (1, 'u1', 1, 'white', 'win', 'win', 'bob', 'blitz', 'Queens Gambit Declined', 'Queens Gambit Declined', '1. d4')")
    db.close()
    again = bot.open_db(tmp_path / "old.db")
    assert tuple(again.execute("SELECT opening, family FROM games").fetchone()) == ("Queen’s Gambit Declined", "Queen’s Gambit Declined")
    again.close()


@needs_node
def test_the_page_tidies_opening_names_it_saved_before():
    old = [{"id": "a", "code": "win", "opening": "Caro Kann Defense Advance Variation", "family": "Caro Kann Defense"}]
    out = ask_page({"calls": [["cleanGames", old]]})["calls"][0]
    assert (out[0]["opening"], out[0]["family"]) == ("Caro-Kann Defense Advance Variation", "Caro-Kann Defense")


@needs_node
def test_an_opening_with_only_draws_scores_half_not_nothing():
    row = {"family": "London System", "n": 2, "win": 0, "draw": 2, "loss": 0}
    html = ask_page({"calls": [["familyRow", row, False]]})["calls"][0]
    assert '<span class="val">50%</span>' in html

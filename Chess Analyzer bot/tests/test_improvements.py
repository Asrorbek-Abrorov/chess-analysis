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

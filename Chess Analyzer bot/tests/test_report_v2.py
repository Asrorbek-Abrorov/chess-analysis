"""Tests for how the bot shows and stores a version 2 report.

(What goes into the report, and its agreement with the web app, is tested in test_app_logic.py.)

Run from the bot's folder:   python -m pytest tests -q
"""
import json
from urllib.parse import parse_qs, urlsplit

import chess
import chess.engine
import pytest

from test_app_logic import GAMES, OPERA, ScriptedEngine, bot_report
from test_bot_safety import SAMPLE_REPORT, add_game, bot, fresh, make_context, run  # noqa: F401

APP = "https://asrorbek-abrorov.github.io/chess-analysis/"


@pytest.fixture(autouse=True)
def links(monkeypatch):
    monkeypatch.setattr(bot, "WEBAPP_URL", APP)
    monkeypatch.setattr(bot, "BOT_APP_LINK", "")


def small_report(wp, kinds="--------", moments=()):
    """A hand-made version 2 report for the 8-move game 1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6."""
    part = {"acc": 90.0, "n": 4, "blunder": 0, "mistake": 0}
    return {"v": 2, "src": "bot", "wp": wp, "kinds": kinds, "phases": "oooooooo", "moments": list(moments),
            "ph": {"o": part, "m": dict(part, acc=None, n=0), "e": dict(part, acc=None, n=0)},
            "acc": 90.0, "oppAcc": 80.0, "blunder": 0, "mistake": 0, "inaccuracy": 0, "miss": 0, "great": 0, "brilliant": 0,
            "estRating": {"me": None, "opp": None}}


SHORT = "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6"


# ---------- from a stored report to what Telegram shows ----------

def test_the_view_rebuilds_move_numbers_positions_and_phases(monkeypatch):
    report = bot_report(monkeypatch, OPERA, "white", (1500, 1400))
    view = bot.report_view(report, OPERA, "white", "win")
    assert view["color"] == "white" and view["acc"] == report["acc"] and view["opp_acc"] == report["oppAcc"]
    assert view["moves"] == 17 and view["est"] == report["estRating"] and view["miss"] == report["miss"]
    assert set(view["phases"]) == {"open", "mid", "end"}
    assert sum(ph["moves"] for ph in view["phases"].values()) == 17
    assert view["phases"]["open"]["first"] == 1
    assert view["phases"]["end"]["last"] == 17
    assert 1 <= len(view["moments"]) <= bot.MAX_KEY_MOMENTS
    assert [m["ply"] for m in view["moments"]] == sorted(m["ply"] for m in view["moments"])
    stored = {m["ply"]: m for m in report["moments"]}
    board = chess.Board()
    moves = [board.push_san(san) for san in OPERA.replace("#", "").split() if not san.endswith(".")]
    for m in view["moments"]:
        before = chess.Board()
        for move in moves[:m["ply"]]:
            before.push(move)
        assert m["fen"] == before.fen()
        assert m["played"] == moves[m["ply"]].uci()
        assert m["label"] == f"{m['ply'] // 2 + 1}.{before.san(moves[m['ply']])}"
        assert m["best_uci"] == stored[m["ply"]]["best"]
        assert m["best"] == f"{m['ply'] // 2 + 1}.{stored[m['ply']]['bestSan']}"
        assert m["kind"] == stored[m["ply"]]["kind"] and m["drop"] == stored[m["ply"]]["drop"]
        assert (m["eval_before"], m["eval_after"]) == (stored[m["ply"]]["ev0"], stored[m["ply"]]["ev1"])
        assert bot.moment_ply(m) == m["ply"]


def test_the_view_keeps_only_the_costliest_moments(monkeypatch):
    for pgn, color, ur, opp in GAMES:
        report = bot_report(monkeypatch, pgn, color, (ur, opp))
        if len(report["moments"]) > bot.MAX_KEY_MOMENTS:
            view = bot.report_view(report, pgn, color, "loss")
            assert len(view["moments"]) == bot.MAX_KEY_MOMENTS
            kept = sorted(m["drop"] for m in view["moments"])
            left = sorted(m["drop"] for m in report["moments"])[:-bot.MAX_KEY_MOMENTS]
            assert kept[0] >= left[-1]
            assert bot.turning_point(view)["drop"] == max(m["drop"] for m in report["moments"])
            return
    pytest.fail("no test game has more moments than MAX_KEY_MOMENTS; pick other seeds")


def test_peak_and_low_come_from_the_winning_chances():
    #          start  e4  e5  Nf3 Nc6 Bb5 a6  Ba4 Nf6
    wp = [50, 55, 52, 91, 60, 40, 45, 12, 30]
    view = bot.report_view(small_report(wp), SHORT, "white", "loss")
    assert view["peak"] == {"win": 91, "move": 2}       # after White's 2nd move
    assert view["low"] == {"win": 12, "move": 4}
    black = bot.report_view(small_report(wp), SHORT, "black", "win")
    assert black["peak"] == {"win": 60, "move": 2}      # after Black's 2nd move
    assert black["low"] == {"win": 30, "move": 4}


def test_the_story_is_written_from_peak_and_low():
    wp = [50, 55, 52, 91, 60, 40, 45, 12, 30]
    lost = bot.report_view(small_report(wp), SHORT, "white", "loss")
    assert "winning around move 2" in lost["story"] and "lost" in lost["story"]
    drew = bot.report_view(small_report(wp), SHORT, "white", "draw")
    assert "only drew" in drew["story"]
    won = bot.report_view(small_report(wp), SHORT, "white", "win")
    assert "losing around move 4" in won["story"] and "came back" in won["story"]
    calm = bot.report_view(small_report([50] * 9), SHORT, "white", "loss")
    assert calm["story"] == ""


def test_a_report_from_before_version_2_is_shown_as_it_is():
    view = bot.report_view(SAMPLE_REPORT)
    assert view == dict(SAMPLE_REPORT, miss=0, est=None)
    text = bot.report_text(view, "HEAD")
    assert "Accuracy: you <b>90%</b>" in text and "Estimated game rating" not in text and "missed chance" not in text


def test_the_summary_shows_the_estimated_rating_and_missed_chances(monkeypatch):
    for pgn, color, ur, opp in GAMES:
        report = bot_report(monkeypatch, pgn, color, (ur, opp))
        if report["miss"] and report["estRating"]["me"]:
            text = bot.report_text(bot.report_view(report, pgn, color, "loss"), "HEAD")
            assert f"you about <b>{report['estRating']['me']}</b>" in text
            assert f"opponent about {report['estRating']['opp']}" in text
            assert f"{report['miss']} missed chance" in text
            assert "Missed chance" in text or report["miss"] and len(report["moments"]) > bot.MAX_KEY_MOMENTS
            assert len(text) < 4090
            return
    pytest.fail("no test game has both a miss and an estimated rating")


def test_rating_line():
    assert bot.rating_line(None) == "" and bot.rating_line({"me": None, "opp": None}) == ""
    assert bot.rating_line({"me": 1450, "opp": None}) == "📈 Estimated game rating: you about <b>1450</b>"
    assert bot.rating_line({"me": 1450, "opp": 1300}).endswith("you about <b>1450</b> · opponent about 1300")


def test_evaluations_are_written_like_the_web_app_writes_them():
    pov = lambda score: chess.engine.PovScore(score, chess.WHITE).white()
    assert bot.eval_text(pov(chess.engine.Cp(134))) == "+1.3"
    assert bot.eval_text(pov(chess.engine.Cp(-134))) == "−1.3"         # a real minus sign, as in the app
    assert bot.eval_text(pov(chess.engine.Cp(45))) == "+0.5"           # halves round up, as Math.round does in JavaScript
    assert bot.eval_text(pov(chess.engine.Cp(-45))) == "−0.4"
    assert bot.eval_text(pov(chess.engine.Cp(4))) == "0.0"
    assert bot.eval_text(pov(chess.engine.Mate(3))) == "M3"
    assert bot.eval_text(pov(chess.engine.Mate(-2))) == "−M2"
    assert bot.half_up(2.5) == 3 and bot.half_up(3.5) == 4 and bot.half_up(0.49) == 0
    board = chess.Board()
    line = [chess.Move.from_uci(u) for u in ("e2e4", "e7e5", "g1f3")]
    assert bot.line_text(board, line) == "1. e4 e5 2. Nf3"
    board.push(line[0])
    assert bot.line_text(board, line[1:]) == "1… e5 2. Nf3"


# ---------- storing ----------

def test_a_version_2_report_fills_the_stats_columns(fresh, monkeypatch):
    game = add_game(fresh, pgn=OPERA)
    report = bot_report(monkeypatch, OPERA, "white", (1000, 990))
    bot.save_analysis(game["id"], report)
    row = fresh.execute("SELECT * FROM games WHERE id = ?", (game["id"],)).fetchone()
    assert row["analyzed"] == 1 and json.loads(row["report"]) == report
    assert row["acc"] == report["acc"] and row["opp_acc"] == report["oppAcc"]
    assert (row["acc_open"], row["acc_mid"], row["acc_end"]) == tuple(report["ph"][k]["acc"] for k in "ome")
    assert (row["n_blunder"], row["n_mistake"], row["n_inacc"]) == (report["blunder"], report["mistake"], report["inaccuracy"])
    assert (row["bl_open"], row["bl_mid"], row["bl_end"]) == tuple(report["ph"][k]["blunder"] for k in "ome")


def test_a_report_from_before_version_2_can_still_be_stored(fresh):
    game = add_game(fresh)
    bot.save_analysis(game["id"], SAMPLE_REPORT)
    row = fresh.execute("SELECT * FROM games WHERE id = ?", (game["id"],)).fetchone()
    assert row["acc"] == 90.0 and row["opp_acc"] == 80.0 and row["acc_open"] == 90.0


# ---------- sending ----------

def test_a_stored_version_2_report_is_sent_with_links_to_each_move(fresh, monkeypatch):
    report = bot_report(monkeypatch, OPERA, "white", (1000, 990))
    game = add_game(fresh, url="https://www.chess.com/game/live/777", report=report, pgn=OPERA)
    context, _ = make_context()
    run(bot.send_report(context, 1, report, "HEAD", game=game, username="alice"))
    summary = context.bot.send_message.call_args_list[0]
    assert "Key moments" in summary.args[1] and "Accuracy: you" in summary.args[1]
    view = bot.report_view(report, OPERA, "white", "win")
    shown = sorted(view["moments"], key=lambda m: -m["drop"])[:bot.MAX_IMAGES]
    calls = context.bot.send_photo.call_args_list or context.bot.send_message.call_args_list[1:]
    assert len(calls) == len(shown)
    tokens = []
    for call in calls:
        button = call.kwargs["reply_markup"].inline_keyboard[0][0]
        tokens.append(parse_qs(urlsplit(button.web_app.url).query)["startapp"][0])
    assert sorted(tokens) == sorted(f"g_live777_{m['ply'] + 1}_w_202311" for m in shown)


def test_analysing_a_stored_game_saves_and_sends_version_2(fresh, monkeypatch):
    monkeypatch.setattr(bot, "ENGINE", ScriptedEngine())
    game = add_game(fresh, pgn=OPERA)
    context, _ = make_context()
    status = type("S", (), {})()
    from unittest.mock import AsyncMock
    status.edit_text, status.delete = AsyncMock(), AsyncMock()
    run(bot.analyse_and_send(context, 1, game, status))
    stored = json.loads(fresh.execute("SELECT report FROM games WHERE id = ?", (game["id"],)).fetchone()[0])
    assert stored["v"] == 2 and stored["src"] == "bot"
    assert stored["estRating"]["me"] == bot.est_rating(stored["acc"], 17, 1000)      # the stored rating was passed on
    assert context.bot.send_message.called

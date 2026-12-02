"""Safety tests for bot.py.

They never touch the real chess.db, token.txt, Chess.com, Telegram or Stockfish:
the database is a fresh file in a temporary folder, and the network and the engine are fakes.

Run from the bot's folder:   python -m pytest tests -q
"""
import asyncio
import json
import os
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

import chess
import chess.engine
import httpx
import pytest

# bot.py opens its database when it is imported, so point it at a throwaway file first.
os.environ["CHESS_DB"] = os.path.join(tempfile.mkdtemp(prefix="chessbot-test-"), "import.db")
os.environ.pop("ALLOWED_IDS", None)
os.environ.pop("BOT_TOKEN", None)
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import bot  # noqa: E402

SHORT_PGN = '[White "alice"]\n[Black "bob"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 1-0\n'


def shuffle_pgn(plies):
    """A legal game of the given length: the knights step out and back."""
    cycle = ["Nf3", "Nf6", "Ng1", "Ng8"]
    parts = []
    for i in range(plies):
        if i % 2 == 0:
            parts.append(f"{i // 2 + 1}.")
        parts.append(cycle[i % 4])
    return " ".join(parts) + " *\n"


def run(coro):
    return asyncio.run(coro)


@pytest.fixture(autouse=True)
def fresh(tmp_path, monkeypatch):
    """A new empty database and clean in-memory state for every test."""
    db = bot.open_db(tmp_path / "test.db")
    monkeypatch.setattr(bot, "conn", db)
    monkeypatch.setattr(bot, "ENGINE", None)
    monkeypatch.setattr(bot, "ENGINE_TRANSPORT", None)
    monkeypatch.setattr(bot, "ENGINE_LOCK", asyncio.Lock())
    monkeypatch.setattr(bot, "CHESSCOM_GATE", asyncio.Lock())
    monkeypatch.setattr(bot, "USER_LOCKS", {})
    monkeypatch.setattr(bot, "RETRY_WAITS", (0, 0, 0))
    monkeypatch.setattr(bot, "ALLOWED_IDS", [])
    bot.ACTIVE_GAMES.clear()
    bot.USER_JOBS.clear()
    yield db
    db.close()


def make_update(user_id=1):
    status = SimpleNamespace(edit_text=AsyncMock(), delete=AsyncMock())
    message = SimpleNamespace(reply_text=AsyncMock(return_value=status))
    update = SimpleNamespace(effective_user=SimpleNamespace(id=user_id), effective_chat=SimpleNamespace(id=user_id),
                             effective_message=message, callback_query=None)
    return update, status


def make_context():
    tasks = []
    telegram = SimpleNamespace(send_message=AsyncMock(), send_photo=AsyncMock(), send_chat_action=AsyncMock(),
                               get_file=AsyncMock())
    context = SimpleNamespace(user_data={}, args=[], bot=telegram,
                              application=SimpleNamespace(create_task=tasks.append))
    return context, tasks


def close_all(tasks):
    for task in tasks:
        task.close()


def add_game(db, user_id=1, url="https://www.chess.com/game/live/1", report=None, pgn=SHORT_PGN):
    with db:
        cur = db.execute(
            "INSERT INTO games (user_id, url, end_time, color, result, result_code, opponent, user_rating, opp_rating, "
            "time_class, opening, family, pgn, analyzed, report) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (user_id, url, 1700000000, "white", "win", "win", "bob", 1000, 990, "blitz", "Ruy Lopez", "Ruy Lopez",
             pgn, 1 if report else 0, json.dumps(report) if report else None))
    return db.execute("SELECT * FROM games WHERE id = ?", (cur.lastrowid,)).fetchone()


def set_user(db, user_id, name):
    with db:
        db.execute("INSERT INTO users (user_id, username) VALUES (?, ?)", (user_id, name))
        db.execute("INSERT INTO archives (user_id, url) VALUES (?, ?)", (user_id, "https://old/archive/2026/11"))


def api_game(n, white, black):
    return {"url": f"https://www.chess.com/game/live/{n}", "pgn": SHORT_PGN, "end_time": 1700000000 + n,
            "rules": "chess", "time_class": "blitz",
            "white": {"username": white, "result": "win", "rating": 1000},
            "black": {"username": black, "result": "resigned", "rating": 990}}


class FakeEngine:
    """Answers at once: a small plus for White and the first legal move as the best line."""
    def __init__(self):
        self.calls = 0
        self.quit_called = False

    async def analyse(self, board, limit, game=None):
        self.calls += 1
        return {"score": chess.engine.PovScore(chess.engine.Cp(20), chess.WHITE), "pv": [next(iter(board.legal_moves))]}

    async def quit(self):
        self.quit_called = True


class HungEngine(FakeEngine):
    """Never answers, like a Stockfish that has frozen."""
    async def analyse(self, board, limit, game=None):
        self.calls += 1
        await asyncio.sleep(3600)


SAMPLE_REPORT = {"color": "white", "acc": 90.0, "opp_acc": 80.0, "moments": [], "blunder": 0, "mistake": 0,
                 "inaccuracy": 0, "story": "",
                 "phases": {k: {"acc": 90.0, "moves": 1, "first": 1, "last": 1, "blunder": 0, "mistake": 0,
                                "inaccuracy": 0} for k in ("open", "mid", "end")}}


# ---------- changing the username ----------

def test_username_change_keeps_everything_when_chesscom_fails(fresh, monkeypatch):
    set_user(fresh, 1, "oldname")
    add_game(fresh, report=SAMPLE_REPORT)

    async def failing(client, url):
        raise bot.ChessComError("Chess.com doesn't know this username.")
    monkeypatch.setattr(bot, "api_get", failing)
    update, status = make_update()

    run(bot.set_username(update, make_context()[0], "newname"))

    assert bot.get_username(1) == "oldname"
    assert fresh.execute("SELECT COUNT(*) FROM games").fetchone()[0] == 1
    assert fresh.execute("SELECT report FROM games").fetchone()[0] is not None
    assert fresh.execute("SELECT COUNT(*) FROM archives").fetchone()[0] == 1
    assert "Nothing was changed" in status.edit_text.call_args.args[0]


def test_username_change_keeps_everything_when_a_month_fails_halfway(fresh, monkeypatch):
    set_user(fresh, 1, "oldname")
    add_game(fresh, report=SAMPLE_REPORT)

    async def half(client, url):
        if url.endswith("/games/archives"):
            return {"archives": ["https://a/2026/10", "https://a/2026/11"]}
        if url.endswith("/10"):
            return {"games": [api_game(50, "newname", "x")]}
        raise bot.ChessComError("Chess.com returned an error (502).")
    monkeypatch.setattr(bot, "api_get", half)
    update, _ = make_update()

    run(bot.set_username(update, make_context()[0], "newname"))

    assert bot.get_username(1) == "oldname"
    urls = [r["url"] for r in fresh.execute("SELECT url FROM games")]
    assert urls == ["https://www.chess.com/game/live/1"]


def test_username_change_swaps_games_after_a_successful_download(fresh, monkeypatch):
    set_user(fresh, 1, "oldname")
    add_game(fresh, report=SAMPLE_REPORT)

    async def ok(client, url):
        if url.endswith("/games/archives"):
            return {"archives": ["https://a/2026/11"]}
        return {"games": [api_game(7, "NewName", "x"), api_game(8, "y", "newname"), api_game(9, "someone", "else")]}
    monkeypatch.setattr(bot, "api_get", ok)
    update, status = make_update()

    run(bot.set_username(update, make_context()[0], "newname"))

    assert bot.get_username(1) == "newname"
    urls = sorted(r["url"] for r in fresh.execute("SELECT url FROM games WHERE user_id = 1"))
    assert urls == ["https://www.chess.com/game/live/7", "https://www.chess.com/game/live/8"]
    assert [r["url"] for r in fresh.execute("SELECT url FROM archives")] == ["https://a/2026/11"]
    assert "Username set" in status.edit_text.call_args.args[0]


def test_sending_the_same_username_again_keeps_analysed_games(fresh, monkeypatch):
    set_user(fresh, 1, "OldName")
    add_game(fresh, report=SAMPLE_REPORT)

    async def ok(client, url):
        if url.endswith("/games/archives"):
            return {"archives": ["https://a/2026/11"]}
        return {"games": [api_game(7, "oldname", "x")]}
    monkeypatch.setattr(bot, "api_get", ok)
    update, _ = make_update()

    run(bot.set_username(update, make_context()[0], "oldname"))

    assert fresh.execute("SELECT COUNT(*) FROM games").fetchone()[0] == 2
    assert fresh.execute("SELECT COUNT(*) FROM games WHERE analyzed = 1 AND report IS NOT NULL").fetchone()[0] == 1


def test_bad_username_is_rejected_before_anything_happens(fresh):
    set_user(fresh, 1, "oldname")
    add_game(fresh)
    update, _ = make_update()
    run(bot.set_username(update, make_context()[0], "not a name!"))
    assert fresh.execute("SELECT COUNT(*) FROM games").fetchone()[0] == 1


# ---------- Chess.com requests ----------

def fetch(handler):
    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler), headers=bot.HEADERS) as client:
            return await bot.api_get(client, "https://api.chess.com/pub/test")
    return run(go())


def test_api_get_tries_again_after_server_errors_and_429():
    answers = [httpx.Response(502), httpx.Response(429), httpx.Response(503), httpx.Response(200, json={"ok": 1})]
    seen = []

    def handler(request):
        seen.append(request)
        return answers[len(seen) - 1]

    assert fetch(handler) == {"ok": 1}
    assert len(seen) == 4


def test_api_get_gives_up_politely_when_chesscom_stays_down():
    calls = []

    def handler(request):
        calls.append(1)
        return httpx.Response(500)

    with pytest.raises(bot.ChessComError, match="500"):
        fetch(handler)
    assert len(calls) == len(bot.RETRY_WAITS) + 1


def test_api_get_tries_again_after_a_network_error():
    calls = []

    def handler(request):
        calls.append(1)
        if len(calls) == 1:
            raise httpx.ConnectError("no route")
        return httpx.Response(200, json={"ok": 2})

    assert fetch(handler) == {"ok": 2}


def test_api_get_reports_unreadable_answers_instead_of_crashing():
    with pytest.raises(bot.ChessComError, match="couldn't read"):
        fetch(lambda request: httpx.Response(200, text="<html>maintenance</html>"))
    with pytest.raises(bot.ChessComError, match="couldn't read"):
        fetch(lambda request: httpx.Response(200, json=["not", "an", "object"]))


def test_api_get_does_not_retry_an_unknown_username():
    calls = []

    def handler(request):
        calls.append(1)
        return httpx.Response(404)

    with pytest.raises(bot.ChessComError, match="doesn't know this username"):
        fetch(handler)
    assert len(calls) == 1


def test_user_agent_carries_a_contact():
    agent = []
    fetch(lambda request: agent.append(request.headers["user-agent"]) or httpx.Response(200, json={}))
    assert bot.CONTACT and bot.CONTACT in agent[0]


# ---------- PGN limits and the engine ----------

def test_read_pgn_accepts_the_longest_allowed_game_and_rejects_longer():
    _, moves = bot.read_pgn(shuffle_pgn(bot.MAX_PLIES))
    assert len(moves) == bot.MAX_PLIES
    with pytest.raises(bot.UnusableGame, match="too long"):
        bot.read_pgn(shuffle_pgn(bot.MAX_PLIES + 4))


def test_read_pgn_rejects_short_and_unreadable_games():
    with pytest.raises(bot.UnusableGame, match="too short"):
        bot.read_pgn("1. e4 e5 *")
    with pytest.raises(bot.UnusableGame):
        bot.read_pgn("")


def test_too_long_game_never_reaches_the_engine(monkeypatch):
    engine = FakeEngine()
    monkeypatch.setattr(bot, "ENGINE", engine)
    with pytest.raises(bot.UnusableGame):
        run(bot.analyse_game(shuffle_pgn(bot.MAX_PLIES + 4), "white"))
    assert engine.calls == 0
    assert not bot.ENGINE_LOCK.locked()


def test_analyse_game_builds_a_report(monkeypatch):
    engine = FakeEngine()
    monkeypatch.setattr(bot, "ENGINE", engine)
    report = run(bot.analyse_game(SHORT_PGN, "white"))
    assert engine.calls == 9                      # 8 moves, 9 positions
    assert report["v"] == 2 and report["src"] == "bot"
    assert len(report["wp"]) == 9 and len(report["kinds"]) == 8 and len(report["phases"]) == 8
    assert set(report["ph"]) == {"o", "m", "e"}
    assert 0 <= report["acc"] <= 100 and 0 <= report["oppAcc"] <= 100


def test_hung_engine_times_out_is_dropped_and_frees_the_lock(monkeypatch):
    hung = HungEngine()
    monkeypatch.setattr(bot, "ENGINE", hung)
    monkeypatch.setattr(bot, "ENGINE_TIMEOUT", 0.05)

    async def scenario():
        with pytest.raises(bot.EngineError, match="restarted"):
            await bot.analyse_game(SHORT_PGN, "white")
        assert bot.ENGINE is None and hung.quit_called
        assert not bot.ENGINE_LOCK.locked()
        bot.ENGINE = FakeEngine()                 # the next request gets a fresh engine and works
        return await bot.analyse_game(SHORT_PGN, "black")

    assert run(scenario())["v"] == 2


def test_drop_engine_kills_the_process_when_quit_fails(monkeypatch):
    killed = []

    class Stuck:
        async def quit(self):
            raise chess.engine.EngineTerminatedError("gone")

    monkeypatch.setattr(bot, "ENGINE", Stuck())
    monkeypatch.setattr(bot, "ENGINE_TRANSPORT", SimpleNamespace(kill=lambda: killed.append(1)))
    run(bot.drop_engine())
    assert killed == [1] and bot.ENGINE is None and bot.ENGINE_TRANSPORT is None


def test_stockfish_is_searched_for_only_once(monkeypatch, tmp_path):
    exe = tmp_path / "stockfish.exe"
    exe.write_bytes(b"")
    scans = []
    monkeypatch.setattr(bot, "_stockfish", {"path": None, "checked": 0.0})
    monkeypatch.setattr(bot, "scan_stockfish", lambda: scans.append(1) or str(exe))
    assert bot.find_stockfish() == str(exe)
    assert bot.find_stockfish() == str(exe)
    assert len(scans) == 1


def test_missing_stockfish_is_not_searched_for_on_every_command(monkeypatch):
    scans = []
    monkeypatch.setattr(bot, "_stockfish", {"path": None, "checked": 0.0})
    monkeypatch.setattr(bot, "scan_stockfish", lambda: scans.append(1) and None)
    assert bot.find_stockfish() is None
    assert bot.find_stockfish() is None
    assert len(scans) == 1


# ---------- duplicate and queued analyses ----------

def test_tapping_the_same_game_twice_starts_one_analysis(fresh):
    game = add_game(fresh)
    update, _ = make_update()
    context, tasks = make_context()

    run(bot.start_analysis(update, context, game))
    run(bot.start_analysis(update, context, game))

    assert len(tasks) == 1
    assert "already analysing" in update.effective_message.reply_text.call_args.args[0]
    close_all(tasks)


def test_one_person_cannot_queue_more_than_the_limit(fresh):
    games = [add_game(fresh, url=f"https://www.chess.com/game/live/{n}") for n in range(bot.MAX_JOBS_PER_USER + 2)]
    update, _ = make_update()
    context, tasks = make_context()
    for game in games:
        run(bot.start_analysis(update, context, game))
    assert len(tasks) == bot.MAX_JOBS_PER_USER

    other, _ = make_update(user_id=2)             # someone else is not affected
    run(bot.start_analysis(other, context, add_game(fresh, user_id=2, url="https://www.chess.com/game/live/99")))
    assert len(tasks) == bot.MAX_JOBS_PER_USER + 1
    close_all(tasks)


def test_a_finished_analysis_frees_its_place(fresh, monkeypatch):
    game = add_game(fresh, report=SAMPLE_REPORT)
    monkeypatch.setattr(bot, "send_report", AsyncMock())
    update, _ = make_update()
    context, tasks = make_context()

    async def scenario():
        await bot.start_analysis(update, context, game)
        await tasks[0]

    run(scenario())
    assert not bot.ACTIVE_GAMES and not bot.USER_JOBS


def test_a_failed_analysis_frees_its_place(fresh, monkeypatch):
    game = add_game(fresh)
    monkeypatch.setattr(bot, "analyse_game", AsyncMock(side_effect=RuntimeError("boom")))
    update, status = make_update()
    context, tasks = make_context()

    async def scenario():
        await bot.start_analysis(update, context, game)
        await tasks[0]

    run(scenario())
    assert not bot.ACTIVE_GAMES and not bot.USER_JOBS
    assert "went wrong" in status.edit_text.call_args.args[0]


# ---------- the status message ----------

def test_status_is_deleted_only_after_the_report_was_sent(fresh, monkeypatch):
    game = add_game(fresh, report=SAMPLE_REPORT)
    order = []
    monkeypatch.setattr(bot, "send_report", AsyncMock(side_effect=lambda *a, **k: order.append("sent")))
    _, status = make_update()
    status.delete = AsyncMock(side_effect=lambda: order.append("deleted"))

    run(bot.analyse_and_send(make_context()[0], 1, game, status))

    assert order == ["sent", "deleted"]


def test_status_stays_and_explains_when_the_report_cannot_be_sent(fresh, monkeypatch):
    game = add_game(fresh, report=SAMPLE_REPORT)
    monkeypatch.setattr(bot, "send_report", AsyncMock(side_effect=RuntimeError("telegram down")))
    _, status = make_update()

    run(bot.analyse_and_send(make_context()[0], 1, game, status))

    status.delete.assert_not_called()
    assert "couldn't send" in status.edit_text.call_args.args[0]


def test_a_broken_status_message_does_not_break_the_job(fresh, monkeypatch):
    game = add_game(fresh)
    monkeypatch.setattr(bot, "analyse_game", AsyncMock(side_effect=bot.EngineError("no engine")))
    _, status = make_update()
    status.edit_text = AsyncMock(side_effect=RuntimeError("message was deleted"))
    run(bot.analyse_and_send(make_context()[0], 1, game, status))      # must not raise


def test_a_game_removed_while_waiting_is_reported_not_analysed(fresh, monkeypatch):
    game = add_game(fresh)
    with fresh:
        fresh.execute("DELETE FROM games")
    analyse = AsyncMock()
    monkeypatch.setattr(bot, "analyse_game", analyse)
    _, status = make_update()
    run(bot.analyse_and_send(make_context()[0], 1, game, status))
    analyse.assert_not_called()
    assert "no longer" in status.edit_text.call_args.args[0]


# ---------- input that must not raise ----------

@pytest.mark.parametrize("data", ["an:²", "an:", "an:abc", "an:-1", "an:" + "9" * 40, "an:１２"])
def test_forged_button_data_is_ignored(fresh, data):
    add_game(fresh)
    update, _ = make_update()
    update.callback_query = SimpleNamespace(data=data, answer=AsyncMock(), edit_message_reply_markup=AsyncMock())
    context, tasks = make_context()
    run(bot.on_button(update, context))
    assert tasks == []


def test_a_real_button_still_starts_the_analysis(fresh):
    game = add_game(fresh)
    update, _ = make_update()
    update.callback_query = SimpleNamespace(data=f"an:{game['id']}", answer=AsyncMock(),
                                            edit_message_reply_markup=AsyncMock())
    context, tasks = make_context()
    run(bot.on_button(update, context))
    assert len(tasks) == 1
    close_all(tasks)


@pytest.mark.parametrize("args, expected", [([], 10), (["5"], 5), (["0"], 1), (["999"], 50), (["²"], 10),
                                             (["-3"], 10), (["abc"], 10), (["１２"], 10), (["9" * 30], 50)])
def test_batch_count(args, expected):
    assert bot.batch_count(args) == expected


def test_oversized_file_is_refused_even_when_telegram_hides_its_size(monkeypatch):
    handled = AsyncMock()
    monkeypatch.setattr(bot, "handle_pgn", handled)
    update, _ = make_update()
    update.effective_message.document = SimpleNamespace(file_name="game.pgn", file_size=None, file_id="f")
    context, _ = make_context()
    big = SimpleNamespace(download_as_bytearray=AsyncMock(return_value=bytearray(bot.MAX_PGN_BYTES + 1)))
    context.bot.get_file = AsyncMock(return_value=big)

    run(bot.on_document(update, context))

    handled.assert_not_called()
    assert "up to 2 MB" in update.effective_message.reply_text.call_args.args[0]


def test_too_long_pasted_game_is_refused_with_a_reason():
    update, _ = make_update()
    context, tasks = make_context()
    run(bot.handle_pgn(update, context, shuffle_pgn(bot.MAX_PLIES + 4)))
    assert "too long" in update.effective_message.reply_text.call_args.args[0]
    assert tasks == [] and "pgn" not in context.user_data


def test_pasted_game_asks_for_the_side_then_runs_once(fresh):
    update, _ = make_update()
    context, tasks = make_context()
    run(bot.handle_pgn(update, context, SHORT_PGN))
    assert context.user_data["pgn"]["white"] == "alice"
    run(bot.run_pgn(update, context, "white"))
    assert len(tasks) == 1 and "pgn" not in context.user_data
    close_all(tasks)


# ---------- settings ----------

def test_parse_allowed():
    assert bot.parse_allowed("") == []
    assert bot.parse_allowed(" 12, 34 56 ") == [12, 34, 56]
    with pytest.raises(ValueError):
        bot.parse_allowed("12, me")


def test_allowed_ids_restrict_the_bot(monkeypatch):
    update, _ = make_update(user_id=5)
    assert bot.allowed(update)
    monkeypatch.setattr(bot, "ALLOWED_IDS", [7])
    assert not bot.allowed(update)


def test_updates_are_handled_side_by_side():
    app = bot.build_app("123456:TEST-TOKEN-NOT-REAL")
    assert app.update_processor.max_concurrent_updates > 1

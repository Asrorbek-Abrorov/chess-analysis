"""Tests for /alerts: the switch, the database change behind it, and the timer that looks for new games.

Nothing here reaches Chess.com or Telegram: requests are answered by a stand-in that understands
ETag / If-None-Match the way Chess.com does, and the engine is a fake.

Run from the bot's folder:   python -m pytest tests -q
"""
import asyncio
import json
import sqlite3
import time
from datetime import datetime, timezone
from urllib.parse import parse_qs, urlsplit

import chess
import chess.engine
import httpx
import pytest
from telegram.error import Forbidden

from test_bot_safety import FakeEngine, SAMPLE_REPORT, add_game, api_game, bot, fresh, make_context, make_update, run, set_user  # noqa: F401

APP = "https://asrorbek-abrorov.github.io/chess-analysis/"
SEEN = 1700000000           # api_game(n, ...) ends at SEEN + n, so every such game is "new" after this moment


@pytest.fixture(autouse=True)
def setup(monkeypatch):
    monkeypatch.setattr(bot, "WEBAPP_URL", APP)
    monkeypatch.setattr(bot, "BOT_APP_LINK", "")
    monkeypatch.setattr(bot, "ALERTS_BUSY", False)
    monkeypatch.setattr(bot, "ENGINE", FakeEngine())


class SwingEngine(FakeEngine):
    """White is clearly better everywhere, except right after White's 3rd move: that move is a blunder."""
    async def analyse(self, board, limit, game=None):
        self.calls += 1
        bad = board.fullmove_number == 3 and board.turn == chess.BLACK
        best = chess.Move.from_uci(sorted(m.uci() for m in board.legal_moves)[0])
        return {"score": chess.engine.PovScore(chess.engine.Cp(-300 if bad else 300), chess.WHITE), "pv": [best]}


class ChessCom:
    """A stand-in for the Chess.com games list of one month. It gives its answer an ETag and answers
    304 with no body when the caller already has that version."""
    def __init__(self, games=()):
        self.games, self.version = list(games), 1
        self.requests, self.full, self.empty, self.fail = [], 0, 0, 0

    def add(self, *games):
        self.games += games
        self.version += 1

    def __call__(self, request):
        self.requests.append(request)
        if self.fail:
            self.fail -= 1
            return httpx.Response(502)
        tag = f'W/"v{self.version}"'
        if request.headers.get("If-None-Match") == tag:
            self.empty += 1
            return httpx.Response(304, headers={"ETag": tag})
        self.full += 1
        return httpx.Response(200, json={"games": self.games}, headers={"ETag": tag})


def alerts_user(db, user_id=1, name="alice", on=1, seen=SEEN):
    with db:
        db.execute("INSERT INTO users (user_id, username, alerts_enabled, last_notified_end) VALUES (?, ?, ?, ?)",
                   (user_id, name, on, seen))


def user_row(db, user_id=1):
    return db.execute("SELECT * FROM users WHERE user_id = ?", (user_id,)).fetchone()


def check(db, site, context=None, user_id=1):
    """One look for one person, as the timer does it."""
    context = context or make_context()[0]

    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(site), headers=bot.HEADERS) as client:
            return await bot.check_user(context, client, user_row(db, user_id))
    return run(go()), context


def sweep(monkeypatch, site, context=None):
    """A whole pass of the timer, with its own connection replaced by the stand-in."""
    context = context or make_context()[0]
    real = httpx.AsyncClient
    monkeypatch.setattr(bot.httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(site), headers=kw.get("headers")))
    return run(bot.alerts_sweep(context)), context


def buttons(call):
    return [b for row in call.kwargs["reply_markup"].inline_keyboard for b in row]


# ---------- the database change ----------

def test_an_older_database_gets_the_new_columns_and_keeps_its_rows(tmp_path):
    path = tmp_path / "old.db"
    old = sqlite3.connect(path)
    old.executescript("""
        CREATE TABLE users (user_id INTEGER PRIMARY KEY, username TEXT NOT NULL DEFAULT '');
        INSERT INTO users (user_id, username) VALUES (7, 'oldtimer');
    """)
    old.commit()
    old.close()

    db = bot.open_db(path)
    columns = {row["name"] for row in db.execute("PRAGMA table_info(users)")}
    assert {"alerts_enabled", "last_notified_end"} <= columns
    row = db.execute("SELECT * FROM users").fetchone()
    assert (row["user_id"], row["username"], row["alerts_enabled"], row["last_notified_end"]) == (7, "oldtimer", 0, 0)
    assert db.execute("SELECT COUNT(*) FROM etags").fetchone()[0] == 0
    db.close()

    again = bot.open_db(path)                   # opening it a second time changes nothing and does not fail
    assert again.execute("SELECT username FROM users").fetchone()[0] == "oldtimer"
    assert [r["name"] for r in again.execute("PRAGMA table_info(users)")].count("alerts_enabled") == 1
    again.close()


def test_alerts_are_off_for_everyone_until_they_ask(fresh):
    set_user(fresh, 1, "alice")
    assert bot.alerts_on(1) is False and bot.alerts_on(999) is False


# ---------- ETag: asking Chess.com only for what changed ----------

def fetch(site, etag=""):
    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(site), headers=bot.HEADERS) as client:
            return await bot.api_fetch(client, "https://api.chess.com/pub/player/alice/games/2026/12", etag)
    return run(go())


def test_the_first_request_returns_the_data_with_its_etag():
    site = ChessCom([api_game(1, "alice", "bob")])
    data, etag = fetch(site)
    assert len(data["games"]) == 1 and etag == 'W/"v1"'
    assert "If-None-Match" not in site.requests[0].headers
    assert site.requests[0].headers["User-Agent"] == bot.HEADERS["User-Agent"]


def test_an_unchanged_month_answers_304_and_returns_no_data():
    site = ChessCom([api_game(1, "alice", "bob")])
    data, etag = fetch(site, 'W/"v1"')
    assert data is None and etag == 'W/"v1"'
    assert site.requests[0].headers["If-None-Match"] == 'W/"v1"'
    assert (site.full, site.empty) == (0, 1)


def test_a_changed_month_returns_the_new_data_and_the_new_etag():
    site = ChessCom([api_game(1, "alice", "bob")])
    site.add(api_game(2, "alice", "bob"))
    data, etag = fetch(site, 'W/"v1"')
    assert len(data["games"]) == 2 and etag == 'W/"v2"'


def test_a_304_is_tried_again_after_an_error_with_the_same_etag():
    site = ChessCom()
    site.fail = 2
    data, etag = fetch(site, 'W/"v1"')
    assert data is None and etag == 'W/"v1"' and len(site.requests) == 3
    assert all(r.headers["If-None-Match"] == 'W/"v1"' for r in site.requests)


def test_a_304_that_was_not_asked_for_is_an_error():
    with pytest.raises(bot.ChessComError):
        fetch(lambda request: httpx.Response(304))


def test_ordinary_requests_send_no_etag_and_still_return_plain_data():
    site = ChessCom([api_game(1, "alice", "bob")])

    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(site), headers=bot.HEADERS) as client:
            return await bot.api_get(client, "https://api.chess.com/pub/x")
    assert len(run(go())["games"]) == 1
    assert "If-None-Match" not in site.requests[0].headers


# ---------- /alerts ----------

def alerts(args, user_id=1, timer=True):
    update, _ = make_update(user_id)
    context, _ = make_context()
    context.args = args
    if timer:
        context.job_queue = object()
    run(bot.cmd_alerts(update, context))
    return update.effective_message.reply_text.call_args.args[0]


def test_alerts_without_a_word_says_whether_they_are_on(fresh):
    set_user(fresh, 1, "alice")
    assert "Alerts are off" in alerts([])
    assert bot.alerts_on(1) is False
    alerts(["on"])
    assert "Alerts are on" in alerts([]) and "alice" in alerts([])
    assert bot.alerts_on(1) is True              # asking does not change anything


def test_alerts_on_and_off(fresh):
    set_user(fresh, 1, "alice")
    with fresh:
        fresh.execute("INSERT INTO etags (user_id, url, etag) VALUES (1, 'u', 'old')")
    before = int(time.time())
    text = alerts(["on"])
    assert "Alerts are on" in text and "20 minutes" in text and "/alerts off" in text
    row = user_row(fresh)
    assert row["alerts_enabled"] == 1 and before <= row["last_notified_end"] <= int(time.time())
    assert fresh.execute("SELECT COUNT(*) FROM etags").fetchone()[0] == 0     # the count starts from now
    assert "Alerts are off" in alerts(["off"])
    assert user_row(fresh)["alerts_enabled"] == 0
    assert "Alerts are on" in alerts(["ON"])     # capitals are fine
    assert bot.alerts_on(1) is True


def test_alerts_with_another_word_explains_and_changes_nothing(fresh):
    set_user(fresh, 1, "alice")
    assert alerts(["maybe"]) == "Use /alerts on or /alerts off."
    assert bot.alerts_on(1) is False


def test_alerts_needs_a_username_first(fresh):
    assert "Chess.com username" in alerts(["on"])
    assert fresh.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 0


def test_alerts_cannot_be_turned_on_without_the_timer(fresh):
    set_user(fresh, 1, "alice")
    assert "timer is missing" in alerts(["on"], timer=False)
    assert bot.alerts_on(1) is False
    assert "Alerts are off" in alerts(["off"], timer=False)       # off and status still work


def test_alerts_is_closed_to_strangers_on_a_private_bot(fresh, monkeypatch):
    monkeypatch.setattr(bot, "ALLOWED_IDS", [5])
    set_user(fresh, 1, "alice")
    assert "private" in alerts(["on"])
    assert bot.alerts_on(1) is False


def test_one_persons_switch_does_not_touch_another(fresh):
    set_user(fresh, 1, "alice")
    set_user(fresh, 2, "bob")
    alerts(["on"], user_id=2)
    assert bot.alerts_on(2) is True and bot.alerts_on(1) is False


def test_the_time_between_sweeps_stays_between_15_and_30_minutes(monkeypatch):
    for setting, seconds in ((20, 1200), (1, 900), (15, 900), (30, 1800), (600, 1800)):
        monkeypatch.setattr(bot, "ALERTS_EVERY_MIN", setting)
        assert bot.alerts_interval() == seconds


def test_the_timer_is_set_up_when_the_bot_starts():
    app = bot.build_app("123456:TEST-TOKEN-NOT-REAL")
    jobs = app.job_queue.get_jobs_by_name("alerts")
    assert len(jobs) == 1 and jobs[0].callback is bot.alerts_sweep
    assert jobs[0].trigger.interval.total_seconds() == bot.alerts_interval() == 1200


# ---------- which lists are asked for ----------

def test_only_the_current_month_is_asked_for():
    now = datetime(2026, 12, 3, 9, 0, tzinfo=timezone.utc)
    assert bot.month_urls("Alice", now) == ["https://api.chess.com/pub/player/alice/games/2026/12"]


def test_on_the_first_of_a_month_last_month_is_asked_for_too():
    assert bot.month_urls("alice", datetime(2026, 12, 1, 0, 5, tzinfo=timezone.utc)) == [
        "https://api.chess.com/pub/player/alice/games/2026/11", "https://api.chess.com/pub/player/alice/games/2026/12"]
    assert bot.month_urls("alice", datetime(2027, 1, 1, 23, 0, tzinfo=timezone.utc)) == [
        "https://api.chess.com/pub/player/alice/games/2026/12", "https://api.chess.com/pub/player/alice/games/2027/01"]


# ---------- looking for new games ----------

@pytest.fixture
def one_month(monkeypatch):
    """Keep the test on one list of games whatever today's date is."""
    monkeypatch.setattr(bot, "month_urls", lambda username, now=None: [f"https://api.chess.com/pub/player/{username.lower()}/games/2026/12"])


def test_a_new_game_is_analysed_and_announced_with_its_turning_point(fresh, monkeypatch, one_month):
    monkeypatch.setattr(bot, "ENGINE", SwingEngine())
    alerts_user(fresh)
    site = ChessCom([api_game(5, "alice", "bob")])

    sent, context = check(fresh, site)

    assert sent is True
    call = context.bot.send_message.call_args
    assert call.args[0] == 1 and context.bot.send_message.call_count == 1
    text = call.args[1]
    assert "New game analysed" in text and "Turning point" in text and "3.Bb5??" in text and "/alerts off" in text
    review, full = buttons(call)
    assert review.text == "🎯 Review Turning Point"
    query = parse_qs(urlsplit(review.web_app.url).query)
    assert query["startapp"] == ["g_live5_5_w_202311"]          # the position right after 3.Bb5 (move 5 counting both sides)
    assert query["user"] == ["alice"]
    game = fresh.execute("SELECT * FROM games").fetchone()
    assert full.callback_data == f"an:{game['id']}"
    stored = json.loads(game["report"])
    assert game["analyzed"] == 1 and stored["v"] == 2 and stored["moments"][0]["ply"] == 4
    assert user_row(fresh)["last_notified_end"] == SEEN + 5
    assert fresh.execute("SELECT etag FROM etags WHERE user_id = 1").fetchone()[0] == 'W/"v1"'
    assert not bot.ACTIVE_GAMES and not bot.USER_JOBS.get(1)


def test_a_clean_game_is_announced_with_a_button_that_opens_the_review(fresh, one_month):
    alerts_user(fresh)
    sent, context = check(fresh, ChessCom([api_game(5, "alice", "bob")]))
    assert sent is True
    call = context.bot.send_message.call_args
    assert "No blunders or mistakes" in call.args[1]
    review = buttons(call)[0]
    assert review.text == "📱 Open the review in the app"
    assert parse_qs(urlsplit(review.web_app.url).query)["startapp"] == ["g_live5_x_w_202311"]


def test_nothing_new_costs_one_empty_request_and_no_engine_time(fresh, one_month):
    alerts_user(fresh)
    site = ChessCom([api_game(5, "alice", "bob")])
    check(fresh, site)
    engine = bot.ENGINE
    looks = engine.calls

    sent, context = check(fresh, site)

    assert sent is False and not context.bot.send_message.called
    assert site.requests[-1].headers["If-None-Match"] == 'W/"v1"'
    assert (site.full, site.empty) == (1, 1) and engine.calls == looks
    sent, _ = check(fresh, site)
    assert sent is False and (site.full, site.empty) == (1, 2)


def test_each_game_is_announced_once(fresh, one_month):
    alerts_user(fresh)
    site = ChessCom([api_game(5, "alice", "bob")])
    assert check(fresh, site)[0] is True
    site.add(api_game(6, "alice", "carol"))
    sent, context = check(fresh, site)
    assert sent is True and context.bot.send_message.call_count == 1
    assert "carol" in context.bot.send_message.call_args.args[1]
    assert user_row(fresh)["last_notified_end"] == SEEN + 6
    assert fresh.execute("SELECT etag FROM etags").fetchone()[0] == 'W/"v2"'
    assert check(fresh, site)[0] is False


def test_games_from_before_alerts_were_turned_on_are_never_announced(fresh, one_month):
    alerts_user(fresh, seen=SEEN + 100)
    site = ChessCom([api_game(5, "alice", "bob"), api_game(6, "alice", "carol")])
    sent, context = check(fresh, site)
    assert sent is False and not context.bot.send_message.called
    assert user_row(fresh)["last_notified_end"] == SEEN + 100
    assert fresh.execute("SELECT etag FROM etags").fetchone()[0] == 'W/"v1"'     # still remembered, so the next look is cheap


def test_several_new_games_make_one_message_about_the_newest(fresh, one_month):
    alerts_user(fresh)
    site = ChessCom([api_game(5, "alice", "bob"), api_game(7, "alice", "dave"), api_game(6, "alice", "carol")])
    sent, context = check(fresh, site)
    assert sent is True and context.bot.send_message.call_count == 1
    text = context.bot.send_message.call_args.args[1]
    assert "dave" in text and "2 more new games: /games" in text
    assert user_row(fresh)["last_notified_end"] == SEEN + 7
    assert fresh.execute("SELECT COUNT(*) FROM games").fetchone()[0] == 3
    assert fresh.execute("SELECT COUNT(*) FROM games WHERE analyzed = 1").fetchone()[0] == 1     # only the newest costs engine time


def test_a_game_that_is_already_analysed_is_announced_without_the_engine(fresh, one_month):
    alerts_user(fresh)
    site = ChessCom([api_game(5, "alice", "bob")])
    with fresh:
        bot.store_game(1, "alice", api_game(5, "alice", "bob"))
    bot.save_analysis(fresh.execute("SELECT id FROM games").fetchone()[0], SAMPLE_REPORT)
    sent, context = check(fresh, site)
    assert sent is True and bot.ENGINE.calls == 0
    assert "New game analysed" in context.bot.send_message.call_args.args[1]


def test_when_chesscom_fails_nothing_is_marked_and_the_next_look_tries_again(fresh, one_month):
    alerts_user(fresh)
    site = ChessCom([api_game(5, "alice", "bob")])
    site.fail = 10
    sent, context = check(fresh, site)
    assert sent is False and not context.bot.send_message.called
    assert user_row(fresh)["last_notified_end"] == SEEN
    assert fresh.execute("SELECT COUNT(*) FROM etags").fetchone()[0] == 0
    site.fail = 0
    assert check(fresh, site)[0] is True


def test_when_the_engine_fails_nothing_is_marked_and_the_next_look_tries_again(fresh, monkeypatch, one_month):
    alerts_user(fresh)
    site = ChessCom([api_game(5, "alice", "bob")])
    working = bot.analyse_game

    async def broken(*args, **kwargs):
        raise bot.EngineError("Stockfish stopped unexpectedly. Try again.")
    monkeypatch.setattr(bot, "analyse_game", broken)
    sent, context = check(fresh, site)
    assert sent is False and not context.bot.send_message.called
    assert user_row(fresh)["last_notified_end"] == SEEN
    assert fresh.execute("SELECT COUNT(*) FROM etags").fetchone()[0] == 0        # so the list is fetched in full again
    assert not bot.ACTIVE_GAMES and not bot.USER_JOBS.get(1)                     # the place in the queue was given back

    monkeypatch.setattr(bot, "analyse_game", working)
    sent, context = check(fresh, site)
    assert sent is True and site.full == 2


def test_a_game_being_analysed_already_is_left_for_the_next_look(fresh, one_month):
    alerts_user(fresh)
    with fresh:
        bot.store_game(1, "alice", api_game(5, "alice", "bob"))
    bot.ACTIVE_GAMES.add(fresh.execute("SELECT id FROM games").fetchone()[0])
    sent, context = check(fresh, ChessCom([api_game(5, "alice", "bob")]))
    assert sent is False and not context.bot.send_message.called
    assert user_row(fresh)["last_notified_end"] == SEEN and bot.ENGINE.calls == 0


def test_a_game_that_cannot_be_analysed_is_skipped_quietly_and_not_tried_again(fresh, one_month):
    alerts_user(fresh)
    short = dict(api_game(5, "alice", "bob"), pgn="1. e4 e5 *")
    site = ChessCom([short])
    sent, context = check(fresh, site)
    assert sent is False and not context.bot.send_message.called
    assert fresh.execute("SELECT analyzed FROM games").fetchone()[0] == 2
    assert user_row(fresh)["last_notified_end"] == SEEN + 5


def test_someone_elses_games_in_the_list_are_ignored(fresh, one_month):
    alerts_user(fresh)
    sent, context = check(fresh, ChessCom([api_game(5, "carol", "dave")]))
    assert sent is False and fresh.execute("SELECT COUNT(*) FROM games").fetchone()[0] == 0


def test_turning_alerts_off_while_chesscom_answers_stops_the_message(fresh, one_month):
    alerts_user(fresh)
    site = ChessCom([api_game(5, "alice", "bob")])

    def slow(request):
        bot.set_alerts(1, False)
        return site(request)
    sent, context = check(fresh, slow)
    assert sent is False and not context.bot.send_message.called
    assert fresh.execute("SELECT COUNT(*) FROM games").fetchone()[0] == 0


# ---------- the timer ----------

def test_a_sweep_visits_only_people_with_alerts_on(fresh, monkeypatch, one_month):
    alerts_user(fresh, 1, "alice", on=1)
    alerts_user(fresh, 2, "bob", on=0)
    site = ChessCom([api_game(5, "alice", "bob")])
    sent, context = sweep(monkeypatch, site)
    assert sent == 1 and context.bot.send_message.call_count == 1
    assert context.bot.send_message.call_args.args[0] == 1
    assert [r.url.path for r in site.requests] == ["/pub/player/alice/games/2026/12"]
    assert site.requests[0].headers["User-Agent"] == bot.HEADERS["User-Agent"]


def test_a_sweep_with_nobody_to_visit_makes_no_request(fresh, monkeypatch, one_month):
    alerts_user(fresh, 1, "alice", on=0)
    site = ChessCom()
    assert sweep(monkeypatch, site)[0] == 0 and site.requests == []


def test_a_private_bot_sweeps_only_its_allowed_people(fresh, monkeypatch, one_month):
    monkeypatch.setattr(bot, "ALLOWED_IDS", [2])
    alerts_user(fresh, 1, "alice")
    site = ChessCom([api_game(5, "alice", "bob")])
    assert sweep(monkeypatch, site)[0] == 0 and site.requests == []


def test_a_second_sweep_does_not_start_while_one_is_running(fresh, monkeypatch, one_month):
    alerts_user(fresh)
    monkeypatch.setattr(bot, "ALERTS_BUSY", True)
    site = ChessCom([api_game(5, "alice", "bob")])
    assert sweep(monkeypatch, site)[0] == 0 and site.requests == []
    assert bot.ALERTS_BUSY is True              # the running sweep's mark is left alone


def test_the_busy_mark_is_cleared_after_a_sweep_even_when_it_fails(fresh, monkeypatch, one_month):
    alerts_user(fresh)

    async def explode(context, client, row):
        raise RuntimeError("boom")
    monkeypatch.setattr(bot, "check_user", explode)
    assert sweep(monkeypatch, ChessCom())[0] == 0
    assert bot.ALERTS_BUSY is False


def test_one_persons_failure_does_not_stop_the_sweep_for_the_others(fresh, monkeypatch):
    monkeypatch.setattr(bot, "month_urls", lambda username, now=None: [f"https://api.chess.com/pub/player/{username}/games/2026/12"])
    alerts_user(fresh, 1, "alice")
    alerts_user(fresh, 2, "bob")
    good = ChessCom([api_game(5, "bob", "x")])

    def site(request):
        if "/alice/" in request.url.path:
            return httpx.Response(404)
        return good(request)
    sent, context = sweep(monkeypatch, site)
    assert sent == 1 and context.bot.send_message.call_args.args[0] == 2
    assert user_row(fresh, 1)["alerts_enabled"] == 1


def test_alerts_turn_off_for_someone_who_blocked_the_bot(fresh, monkeypatch, one_month):
    alerts_user(fresh)
    context, _ = make_context()
    context.bot.send_message.side_effect = Forbidden("Forbidden: bot was blocked by the user")
    sent, _ = sweep(monkeypatch, ChessCom([api_game(5, "alice", "bob")]), context)
    assert sent == 0 and user_row(fresh)["alerts_enabled"] == 0
    assert fresh.execute("SELECT COUNT(*) FROM etags").fetchone()[0] == 0


def test_two_sweeps_in_a_row_cost_one_full_download_in_total(fresh, monkeypatch, one_month):
    alerts_user(fresh)
    site = ChessCom([api_game(5, "alice", "bob")])
    assert sweep(monkeypatch, site)[0] == 1
    assert sweep(monkeypatch, site)[0] == 0
    assert sweep(monkeypatch, site)[0] == 0
    assert (site.full, site.empty) == (1, 2)


# ---------- changing the username ----------

def test_a_new_username_starts_the_count_again_and_keeps_the_switch(fresh, monkeypatch):
    alerts_user(fresh, seen=5)
    with fresh:
        fresh.execute("INSERT INTO etags (user_id, url, etag) VALUES (1, 'u', 'old')")

    async def nothing(client, url):
        return {"archives": []} if url.endswith("/games/archives") else {"games": []}
    monkeypatch.setattr(bot, "api_get", nothing)
    before = int(time.time())
    run(bot.set_username(make_update()[0], make_context()[0], "newname"))
    row = user_row(fresh)
    assert row["username"] == "newname" and row["alerts_enabled"] == 1
    assert row["last_notified_end"] >= before
    assert fresh.execute("SELECT COUNT(*) FROM etags").fetchone()[0] == 0


def test_help_mentions_alerts():
    assert "/alerts on" in bot.HELP

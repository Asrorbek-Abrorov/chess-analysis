"""Tests for the links from the bot into the web app.

Like the safety tests they use a throwaway database and fake Telegram objects only.

Run from the bot's folder:   python -m pytest tests -q
"""
import re
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import chess
import chess.engine
import pytest

from test_bot_safety import SAMPLE_REPORT, add_game, bot, fresh, make_context, make_update, run, set_user  # noqa: F401

APP = "https://asrorbek-abrorov.github.io/chess-analysis/"
# The same pattern index.html uses to read a link (parseLink). Keep the two in step.
APP_PATTERN = re.compile(r"^g_(live|daily)(\d{1,20})_(\d{1,4}|x)_([wb])_(\d{4})(\d{2})$")
FEN = "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3"


@pytest.fixture(autouse=True)
def links(monkeypatch):
    monkeypatch.setattr(bot, "WEBAPP_URL", APP)
    monkeypatch.setattr(bot, "BOT_APP_LINK", "")


def game(url="https://www.chess.com/game/live/123456789", color="black", end_time=1700000000):
    return {"url": url, "color": color, "end_time": end_time, "user_id": 1}


def moment(label="2.Nf3", ply=None, kind="blunder", fen=FEN, played="g1f3", best_uci="d2d4"):
    m = {"label": label, "kind": kind, "best": "d4", "best_line": "d4 exd4", "punish": "", "eval_before": "+0.3",
         "eval_after": "-2.1", "missed_mate": 0, "fen": fen, "played": played, "best_uci": best_uci, "drop": 40,
         "phase": "open"}
    if ply is not None:
        m["ply"] = ply
    return m


def report_with(*moments, color="white"):
    return dict(SAMPLE_REPORT, color=color, moments=list(moments), blunder=len(moments))


def query(url):
    return {k: v[0] for k, v in parse_qs(urlsplit(url).query).items()}


def sent_text(context):
    """Everything the bot wrote in this report: message texts and picture captions."""
    parts = []
    for call in context.bot.send_message.await_args_list + context.bot.send_photo.await_args_list:
        parts += [str(a) for a in call.args] + [str(call.kwargs.get(k, "")) for k in ("text", "caption")]
    return "\n".join(parts)


def markup_of(call):
    return call.kwargs.get("reply_markup")


def only_button(call):
    markup = markup_of(call)
    assert markup is not None and len(markup.inline_keyboard) == 1 and len(markup.inline_keyboard[0]) == 1
    return markup.inline_keyboard[0][0]


# ---------- the word that names a game ----------

def test_token_names_the_game_the_side_and_the_month():
    assert bot.deep_link_token(game()) == "g_live123456789_x_b_202311"
    assert bot.deep_link_token(game(), 25) == "g_live123456789_25_b_202311"
    assert bot.deep_link_token(game(color="white"), 0) == "g_live123456789_0_w_202311"
    assert bot.deep_link_token(game("https://www.chess.com/game/daily/987"), 3) == "g_daily987_3_b_202311"


def test_token_month_is_counted_in_utc_like_chesscom_archives():
    # 30 November 2026, 22:00 UTC is already 1 December in Tashkent: the month must still be November.
    late = int(datetime(2026, 11, 30, 22, 0, tzinfo=timezone.utc).timestamp())
    assert bot.deep_link_token(game(end_time=late)).endswith("_202611")
    first = int(datetime(2026, 12, 1, 0, 0, tzinfo=timezone.utc).timestamp())
    assert bot.deep_link_token(game(end_time=first)).endswith("_202612")


@pytest.mark.parametrize("number", ["1", "123456789", "98765432109", "9" * 20])
@pytest.mark.parametrize("kind", ["live", "daily"])
@pytest.mark.parametrize("ply", [None, 0, 1, 57, 600, 9999, 123456])
def test_token_is_short_plain_and_readable_by_the_app(number, kind, ply):
    token = bot.deep_link_token(game(f"https://www.chess.com/game/{kind}/{number}"), ply)
    assert 0 < len(token) <= 64                               # Telegram's limit for a start word
    assert re.fullmatch(r"[A-Za-z0-9_-]+", token)             # and the only characters it allows
    match = APP_PATTERN.match(token)
    assert match, token
    assert match.group(1) == kind and match.group(2) == number
    assert match.group(3) == ("x" if ply is None else str(min(ply, 9999)))


def test_longest_possible_token_still_fits():
    token = bot.deep_link_token(game("https://www.chess.com/game/daily/" + "9" * 20), 9999)
    assert token == "g_daily" + "9" * 20 + "_9999_b_202311" and len(token) == 41


@pytest.mark.parametrize("url", ["", None, "pgn:1700000000", "https://lichess.org/abcdefgh",
                                 "https://www.chess.com/game/live/12a", "https://www.chess.com/game/live/",
                                 "https://www.chess.com/game/live/" + "9" * 21,
                                 "https://www.chess.com/game/live/123?tab=review",
                                 "https://www.chess.com/analysis/game/live/123/extra"])
def test_games_without_a_chesscom_address_get_no_token(url):
    assert bot.deep_link_token(game(url)) == ""


def test_negative_position_is_treated_as_the_start():
    assert bot.deep_link_token(game(), -5) == "g_live123456789_0_b_202311"


def test_stored_game_row_works_as_it_comes_from_the_database(fresh):
    row = add_game(fresh, url="https://www.chess.com/game/live/42")
    assert bot.deep_link_token(row, 8) == "g_live42_8_w_202311"


# ---------- which move a key moment is ----------

def test_moment_ply_prefers_the_stored_number():
    assert bot.moment_ply(moment("18.Nxe5", ply=7)) == 7


@pytest.mark.parametrize("label, ply", [("1.e4", 0), ("1...e5", 1), ("18.Nxe5", 34), ("18...Qd4+", 35),
                                        ("102...Kh7", 203), ("7.O-O-O", 12)])
def test_moment_ply_reads_older_reports_from_the_label(label, ply):
    assert bot.moment_ply(moment(label)) == ply


@pytest.mark.parametrize("label", ["", None, "Nxe5", "castles"])
def test_moment_ply_gives_up_on_unreadable_labels(label):
    assert bot.moment_ply(moment(label)) is None


def test_label_and_stored_number_agree_for_real_moves():
    board = chess.Board()
    for index, san in enumerate(["e4", "e5", "Nf3", "Nc6", "Bb5", "a6", "Ba4", "Nf6", "O-O"]):
        move = board.parse_san(san)
        assert bot.moment_ply({"label": bot.move_label(board, move)}) == index
        board.push(move)


def test_new_reports_store_the_move_number(monkeypatch):
    class DropEngine:
        """White is fine until Black's 2nd move, then the score collapses for Black."""
        async def analyse(self, board, limit, game=None):
            cp = 600 if len(board.move_stack) >= 4 else 0
            return {"score": chess.engine.PovScore(chess.engine.Cp(cp), chess.WHITE),
                    "pv": [next(iter(board.legal_moves))]}

        async def quit(self):
            pass

    monkeypatch.setattr(bot, "ENGINE", DropEngine())
    report = run(bot.analyse_game("1. e4 e5 2. Nf3 f6 3. Nxe5 fxe5 4. Qh5+ Ke7 5. Qxe5+ Kf7 *", "black"))
    moments = report["moments"]
    assert moments, "the fake engine should have produced a key moment"
    assert moments[0]["ply"] == 3 and bot.moment_ply(moments[0]) == 3


# ---------- the app reads what the bot writes ----------

def test_app_and_bot_agree_on_the_link_format():
    page = Path(bot.__file__).resolve().parent.parent / "index.html"
    if not page.exists():
        pytest.skip("index.html is not next to the bot's folder")
    found = re.search(r"function parseLink\(word\) \{\s*var m = /(.+?)/\.exec", page.read_text(encoding="utf-8"))
    assert found, "parseLink was not found in index.html"
    assert found.group(1) == APP_PATTERN.pattern
    source = page.read_text(encoding="utf-8")
    for name in ("start_param", "startapp", "tgWebAppStartParam", "followLaunch();"):
        assert name in source


# ---------- addresses and buttons ----------

def test_webapp_url_carries_the_token_and_the_username():
    url = bot.webapp_url("g_live1_x_w_202311", user="Some_Player-1")
    assert url.startswith(APP + "?")
    assert query(url) == {"startapp": "g_live1_x_w_202311", "user": "Some_Player-1"}


def test_webapp_url_alone_is_the_plain_app_address():
    assert bot.webapp_url() == APP


def test_webapp_url_encodes_a_position_and_the_app_can_read_it_back():
    url = bot.webapp_url(fen=FEN, flip=True)
    assert " " not in url
    assert query(url) == {"fen": FEN, "flip": "1"}
    assert query(bot.webapp_url(fen=FEN)) == {"fen": FEN, "flip": "0"}


def test_a_game_link_never_carries_a_position_as_well():
    assert "fen" not in query(bot.webapp_url("g_live1_x_w_202311", fen=FEN))


def test_webapp_url_needs_https(monkeypatch):
    monkeypatch.setattr(bot, "WEBAPP_URL", "http://example.com/")
    assert bot.webapp_url("g_live1_x_w_202311") == ""
    assert bot.webapp_button("Open", 5, token="g_live1_x_w_202311") is None


def test_app_link_is_empty_until_it_is_set(monkeypatch):
    assert bot.app_link("g_live1_x_w_202311") == ""
    monkeypatch.setattr(bot, "BOT_APP_LINK", "https://t.me/my_chess_bot/review")
    assert bot.app_link() == "https://t.me/my_chess_bot/review"
    assert bot.app_link("g_live1_x_w_202311") == "https://t.me/my_chess_bot/review?startapp=g_live1_x_w_202311"


@pytest.mark.parametrize("bad", ["my_chess_bot/review", "http://t.me/my_chess_bot/review", "https://t.me/my_chess_bot",
                                 "https://example.com/my_chess_bot/review", "https://t.me/my_chess_bot/review?x=1",
                                 "<INSERT_BOT_USERNAME>"])
def test_a_wrong_app_link_is_ignored(monkeypatch, bad):
    monkeypatch.setattr(bot, "BOT_APP_LINK", bad)
    assert bot.app_link("g_live1_x_w_202311") == ""


def test_private_chat_gets_a_web_app_button():
    button = bot.webapp_button("Open", 555, token="g_live1_x_w_202311", user="alice")
    assert button.web_app is not None and button.url is None
    assert query(button.web_app.url) == {"startapp": "g_live1_x_w_202311", "user": "alice"}


def test_group_chat_never_gets_a_web_app_button(monkeypatch):
    # Telegram rejects web-app buttons outside private chats, and the whole message with them.
    assert bot.webapp_button("Open", -100123, token="g_live1_x_w_202311", user="alice") is None
    monkeypatch.setattr(bot, "BOT_APP_LINK", "https://t.me/my_chess_bot/review")
    button = bot.webapp_button("Open", -100123, token="g_live1_x_w_202311", user="alice")
    assert button.web_app is None
    assert button.url == "https://t.me/my_chess_bot/review?startapp=g_live1_x_w_202311"      # and no username in a shared link
    assert bot.webapp_button("Open", -100123, fen=FEN) is None       # a bare position can't travel in a t.me link


def test_one_button_makes_no_keyboard_out_of_nothing():
    assert bot.one_button(None) is None
    assert len(bot.one_button(bot.webapp_button("Open", 1)).inline_keyboard) == 1


# ---------- the report ----------

def test_report_for_a_stored_game_links_the_game_and_each_key_move(fresh, monkeypatch):
    monkeypatch.setattr(bot, "board_png", lambda *a: b"png")
    row = add_game(fresh, url="https://www.chess.com/game/live/77")
    context, _ = make_context()
    report = report_with(moment("2.Nf3", ply=2), moment("9.Qh5", ply=16, kind="mistake"))
    run(bot.send_report(context, 1, report, "header", row["url"], game=row, username="alice"))

    summary = context.bot.send_message.await_args_list[0]
    assert query(only_button(summary).web_app.url) == {"startapp": "g_live77_x_w_202311", "user": "alice"}
    photos = context.bot.send_photo.await_args_list
    assert len(photos) == 2
    # each picture opens the position right after the move that was played
    assert query(only_button(photos[0]).web_app.url)["startapp"] == "g_live77_3_w_202311"
    assert query(only_button(photos[1]).web_app.url)["startapp"] == "g_live77_17_w_202311"
    assert "lichess" not in sent_text(context).lower()
    assert "t.me/" not in sent_text(context)          # no shareable link until BOT_APP_LINK is set


def test_report_adds_a_forwardable_link_once_the_app_link_is_set(fresh, monkeypatch):
    monkeypatch.setattr(bot, "board_png", lambda *a: b"png")
    monkeypatch.setattr(bot, "BOT_APP_LINK", "https://t.me/my_chess_bot/review")
    row = add_game(fresh, url="https://www.chess.com/game/live/77")
    context, _ = make_context()
    run(bot.send_report(context, 1, report_with(moment(ply=2)), "header", row["url"], game=row, username="alice"))
    text = sent_text(context)
    assert 'href="https://t.me/my_chess_bot/review?startapp=g_live77_x_w_202311"' in text
    assert "alice" not in text.split("t.me/")[1].split('"')[0]       # the forwardable link doesn't name the user


def test_report_for_an_older_saved_report_still_finds_the_move(fresh, monkeypatch):
    monkeypatch.setattr(bot, "board_png", lambda *a: b"png")
    row = add_game(fresh, url="https://www.chess.com/game/live/77")
    context, _ = make_context()
    run(bot.send_report(context, 1, report_with(moment("18...Qd4+")), "header", game=row, username="alice"))
    photo = context.bot.send_photo.await_args_list[0]
    assert query(only_button(photo).web_app.url)["startapp"] == "g_live77_36_w_202311"


def test_report_for_a_pasted_game_opens_the_position_instead(monkeypatch):
    monkeypatch.setattr(bot, "board_png", lambda *a: b"png")
    context, _ = make_context()
    run(bot.send_report(context, 1, report_with(moment(ply=2), color="black"), "header"))
    assert markup_of(context.bot.send_message.await_args_list[0]) is None     # nothing to open: the app doesn't have this game
    button = only_button(context.bot.send_photo.await_args_list[0])
    assert query(button.web_app.url) == {"fen": FEN, "flip": "1"}
    assert "lichess" not in sent_text(context).lower()


def test_without_pictures_the_button_replaces_the_old_lichess_link(fresh, monkeypatch):
    monkeypatch.setattr(bot, "board_png", lambda *a: None)       # Pillow is missing
    row = add_game(fresh, url="https://www.chess.com/game/live/77")
    context, _ = make_context()
    run(bot.send_report(context, 1, report_with(moment(ply=2)), "header", game=row, username="alice"))
    assert context.bot.send_photo.await_count == 0
    fallback = context.bot.send_message.await_args_list[1]
    assert query(only_button(fallback).web_app.url)["startapp"] == "g_live77_3_w_202311"
    assert "lichess" not in sent_text(context).lower()

    context, _ = make_context()
    run(bot.send_report(context, 1, report_with(moment(ply=2)), "header"))            # and for a pasted game
    assert query(only_button(context.bot.send_message.await_args_list[1]).web_app.url)["fen"] == FEN
    assert "lichess" not in sent_text(context).lower()


def test_report_in_a_group_sends_no_web_app_buttons(fresh, monkeypatch):
    monkeypatch.setattr(bot, "board_png", lambda *a: b"png")
    row = add_game(fresh, url="https://www.chess.com/game/live/77")
    context, _ = make_context()
    run(bot.send_report(context, -100500, report_with(moment(ply=2)), "header", game=row, username="alice"))
    for call in context.bot.send_message.await_args_list + context.bot.send_photo.await_args_list:
        assert markup_of(call) is None


def test_bot_source_no_longer_mentions_lichess():
    source = open(bot.__file__, encoding="utf-8").read()
    assert "lichess" not in source.lower()


# ---------- /start and /games ----------

def test_start_offers_the_app_with_the_username_filled_in(fresh, monkeypatch):
    monkeypatch.setattr(bot, "find_stockfish", lambda: "stockfish")
    set_user(fresh, 1, "alice")
    update, _ = make_update(1)
    context, _ = make_context()
    run(bot.cmd_start(update, context))
    button = only_button(update.effective_message.reply_text.await_args)
    assert query(button.web_app.url) == {"user": "alice"}


def test_start_before_a_username_opens_the_plain_app(fresh, monkeypatch):
    monkeypatch.setattr(bot, "find_stockfish", lambda: "stockfish")
    update, _ = make_update(1)
    context, _ = make_context()
    run(bot.cmd_start(update, context))
    assert only_button(update.effective_message.reply_text.await_args).web_app.url == APP


def test_games_list_ends_with_the_app_button(fresh):
    set_user(fresh, 1, "alice")
    add_game(fresh, url="https://www.chess.com/game/live/1")
    add_game(fresh, url="https://www.chess.com/game/live/2")
    rows = bot.games_keyboard(1, 1).inline_keyboard
    assert len(rows) == 3
    assert all(row[0].callback_data.startswith("an:") for row in rows[:2])
    assert query(rows[2][0].web_app.url) == {"user": "alice"}
    assert bot.games_keyboard(2, 2) is None            # no games: no keyboard at all


def test_games_list_in_a_group_has_no_web_app_button(fresh):
    set_user(fresh, 1, "alice")
    add_game(fresh, url="https://www.chess.com/game/live/1")
    rows = bot.games_keyboard(1, -100500).inline_keyboard
    assert len(rows) == 1 and rows[0][0].web_app is None

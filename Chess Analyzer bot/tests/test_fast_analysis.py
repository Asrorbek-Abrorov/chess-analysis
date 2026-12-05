"""How a game is analysed in the page (js/core/analysis.js, js/core/engine.js, js/core/opening-eval.js):
a first look at every position with a small fixed amount of engine work, shared between several engines,
then a closer look at the moves that matter. The page's own code runs under Node (tests/app_logic.js) with a
stand-in engine, a stand-in for Lichess's store of analysis, and workers that answer like an engine.
"""
import chess
import chess.pgn
import io

import bot
from test_app_logic import GAMES, OPERA, ScriptedEngine, ask_page, needs_node, run

LONG = GAMES[3][0]          # a game of random moves: plenty of mistakes


def first_moves(plies):
    """A game of random moves in which every capture the stand-in engine would choose is played: where its first
    choice (the first legal move in alphabetical order) takes something, that is the move."""
    import random
    dice, board, parts = random.Random(11), chess.Board(), []
    while len(parts) < plies and not board.is_game_over(claim_draw=True):
        ordered = sorted(board.legal_moves, key=lambda m: m.uci())
        move = ordered[0] if board.is_capture(ordered[0]) else dice.choice(ordered)
        parts.append((f"{board.fullmove_number}. " if board.turn == chess.WHITE else "") + board.san(move))
        board.push(move)
    return " ".join(parts)


BEST = first_moves(80)


def one(**job):
    return ask_page({"pipeline": [job]})["pipeline"][0]


def chain_end(legal, k):
    """The first position from k on where the side to move has a choice."""
    n = len(legal) - 1
    while k < n and legal[k] == 1:
        k += 1
    return k


def keys(pgn, upto):
    """The first positions of a game as the store knows them (the position without the move counters)."""
    board, out = chess.pgn.read_game(io.StringIO(pgn)).board(), []
    moves = list(chess.pgn.read_game(io.StringIO(pgn)).mainline_moves())
    for move in moves[:upto] + [None]:
        out.append((" ".join(board.fen(en_passant="fen").split(" ")[:4]), move.uci() if move else ""))
        if move:
            board.push(move)
    return out


@needs_node
def test_the_first_look_is_one_small_search_per_position_and_the_review_is_shown_after_it():
    got = one(pgn=OPERA, color="white")
    n = len(got["played"])
    assert got["error"] == "" and got["closed"]
    first = [a for a in got["asks"] if a["go"] == "nodes 35000"]
    # every position where there is a choice, once, with one line; the last position (mate) needs no engine
    want = [k for k in range(n) if got["legal"][k] != 1]
    assert sorted(a["k"] for a in first) == want and all(a["lines"] == 1 for a in first)
    assert got["legal"][31] == 1 and 31 not in [a["k"] for a in got["asks"]]          # 16...Nxb8 is forced: never searched
    assert n not in [a["k"] for a in got["asks"]]
    # the review made from the first look is handed over before any closer look is asked for
    assert len(got["drafts"]) == 1
    draft = got["drafts"][0]
    assert draft["draft"] is True and draft["asked"] == len(first) and len(draft["kinds"]) == n and draft["wp"] == n + 1
    assert "draft" not in got["report"] and got["report"]["kinds"][31] == "f"
    # a forced position stands exactly as the position after it does
    assert got["report"]["wp"][31] == got["report"]["wp"][32]


@needs_node
def test_the_closer_look_goes_only_to_the_moves_that_matter_and_compares_like_with_like():
    seen_two = seen_one = 0
    for pgn, color in ((OPERA, "white"), (LONG, GAMES[3][1]), (BEST, "white")):
        got = one(pgn=pgn, color=color)
        n, legal = len(got["played"]), got["legal"]
        closer = [a for a in got["asks"] if a["go"] != "nodes 35000"]
        assert got["error"] == "" and all(a["go"] == "nodes 200000" for a in closer)
        assert len(closer) <= n                                                    # far from everything, twice
        assert len({(a["k"], a["lines"]) for a in closer}) == len(closer)         # nothing is searched twice
        # two lines only where the move played is the engine's first choice (and never for a book move)
        two = [a["k"] for a in closer if a["lines"] == 2]
        for k in two:
            assert got["played"][k] == got["best"][k] and not got["book"][k], k
        # one line: always both positions of a move, so the two views that are compared are the same kind of look
        single = {a["k"] for a in closer if a["lines"] == 1}
        ended = legal[n] == 0
        for k in single:
            pairs = [m for m in range(n) if (chain_end(legal, m) == k and (chain_end(legal, m + 1) in single or (ended and chain_end(legal, m + 1) == n)))
                     or (chain_end(legal, m + 1) == k and chain_end(legal, m) in single)]
            assert pairs, k
        seen_two += len(two)
        seen_one += len(single)
    assert seen_one, "pick a game with a mistake in it"
    assert seen_two, "pick a game with a candidate for a great move in it"


@needs_node
def test_the_three_speeds_are_three_amounts_of_engine_work():
    for speed, first, second in (("fast", 25000, 150000), ("normal", 35000, 200000), ("deep", 100000, 600000)):
        got = one(pgn=OPERA, color="black", speed=speed)
        assert {a["go"] for a in got["asks"]} == {f"nodes {first}", f"nodes {second}"}


@needs_node
def test_positions_are_shared_between_the_engines_in_runs_that_follow_each_other():
    got = one(pgn=LONG, color="white", size=3)
    first = [a for a in got["asks"] if a["go"] == "nodes 35000"]
    assert {a["lane"] for a in got["asks"]} == {0, 1, 2}
    # the opening positions wait for the store's answer, so they are shared out on their own; the rest likewise
    for part in ([a for a in first if a["k"] <= 14], [a for a in first if a["k"] > 14]):
        lanes = {lane: [a["k"] for a in part if a["lane"] == lane] for lane in (0, 1, 2)}
        assert all(lanes.values())
        assert max(lanes[0]) < min(lanes[1]) and max(lanes[1]) < min(lanes[2])
        assert all(ks == sorted(ks) for ks in lanes.values())
    # one engine or three: the same review
    assert got["report"] == one(pgn=LONG, color="white")["report"]


@needs_node
def test_stopping_an_analysis_stops_asking_and_closes_the_batch():
    got = one(pgn=LONG, color="white", stopAfter=5)
    assert got["error"] == "Stopped." and got["report"] is None and got["closed"]
    assert len(got["asks"]) <= 6 and got["drafts"] == []


@needs_node
def test_opening_positions_come_from_the_store_when_it_has_them():
    known = keys(OPERA, 4)
    cloud = {key: {"depth": 40, "pvs": [{"moves": move + " a7a6", "cp": 20}]} for key, move in known[:4]}
    got = one(pgn=OPERA, color="white", cloud=cloud)
    # asked in the order of the game, and no further once two positions in a row are not there
    assert got["web"] == [0, 1, 2, 3, 4, 5]
    searched = [a["k"] for a in got["asks"] if a["go"] == "nodes 35000"]
    # moves 1-3 are judged from the store alone; position 3 is also searched here, to compare it with position 4
    assert not {0, 1, 2} & set(searched) and 3 in searched and 4 in searched
    assert got["report"]["wp"][:3] == [52, 52, 52] and got["report"]["kinds"][:3] == "sss"
    assert got["error"] == "" and len(got["report"]["kinds"]) == 33
    # without the store (no connection) nothing is asked, and the moves after the opening are judged the same
    plain = one(pgn=OPERA, color="white")
    assert plain["web"] == [] and plain["report"]["kinds"][8:] == got["report"]["kinds"][8:]


@needs_node
def test_trouble_with_the_store_is_silent_and_the_engine_does_the_work():
    first = keys(OPERA, 1)[0][0]
    for trouble in ("fail", "busy"):
        got = one(pgn=OPERA, color="white", cloud={first: trouble})
        assert got["web"] == [0] and got["error"] == ""                       # one try, then no more asking
        assert got["report"] == one(pgn=OPERA, color="white")["report"]


@needs_node
def test_the_stores_answer_is_read_from_whites_side_with_castling_as_two_king_steps():
    italian = "r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4"
    black = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"
    out = ask_page({"cloudViews": [
        {"fen": italian, "data": {"depth": 33, "pvs": [{"moves": "e1h1 g8f6 d2d3", "cp": 15}]}},
        {"fen": italian, "data": {"depth": 33, "pvs": [{"moves": "e1g1 g8f6", "cp": 15}]}},
        {"fen": italian, "data": {"depth": 35, "pvs": [{"moves": "d2d3 zz99 e1g1", "mate": 3}]}},
        {"fen": italian, "data": {"depth": 40, "pvs": [{"moves": "a1a8", "cp": 1}]}},
        {"fen": italian, "data": {"pvs": []}},
        {"fen": italian, "data": {"pvs": [{"moves": "d2d3"}]}},
        {"fen": black, "data": {"depth": 50, "pvs": [{"moves": "e7e5 g1f3", "cp": 25}]}},
        {"fen": black, "data": {"depth": 18, "pvs": [{"moves": "c7c5", "cp": 136}]}},
    ]})["cloudViews"]
    assert out[0] == {"cp": 15, "mate": None, "pv": ["e1g1", "g8f6", "d2d3"], "depth": 33}
    assert out[1] == {"cp": 15, "mate": None, "pv": ["e1g1", "g8f6"], "depth": 33}
    assert out[2] == {"cp": None, "mate": 3, "pv": ["d2d3"], "depth": 35}             # cut off at the move that is not legal
    assert out[3] is None and out[4] is None and out[5] is None
    assert out[6] == {"cp": 25, "mate": None, "pv": ["e7e5", "g1f3"], "depth": 50}        # not turned round for Black
    assert out[7] is None                                                                  # too shallow to trust: the engine here looks instead


@needs_node
def test_how_many_engines_a_device_gets():
    desktop = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140"
    phone = "Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile Safari/537.36"
    iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148"
    ipad = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/17.0 Safari/605.1.15"
    sizes = ask_page({"poolSizes": [
        {"userAgent": desktop, "hardwareConcurrency": 12}, {"userAgent": desktop, "hardwareConcurrency": 8},
        {"userAgent": desktop, "hardwareConcurrency": 5}, {"userAgent": desktop, "hardwareConcurrency": 4},
        {"userAgent": desktop, "hardwareConcurrency": 2}, {"userAgent": desktop},
        {"userAgent": phone, "hardwareConcurrency": 8}, {"userAgent": iphone},
        {"userAgent": ipad, "hardwareConcurrency": 8, "maxTouchPoints": 5},
        {"userAgent": desktop, "hardwareConcurrency": 8, "deviceMemory": 4}, {"userAgent": phone, "hardwareConcurrency": 1},
    ]})["poolSizes"]
    #                  a core is left for the page and one for the engine that answers hints
    assert sizes == [4, 4, 3, 2, 1, 2, 2, 2, 2, 2, 1]


@needs_node
def test_the_pool_of_engines_starts_cancels_and_recovers():
    pool = ask_page({"pool": True})["pool"]
    assert pool["size"] == 2 and pool["workers"] == 2
    # every engine gets a small table and is told a new game is coming
    assert pool["setup"] == [["setoption name Hash value 16", "ucinewgame"]] * 2
    assert pool["lanes"] == [1, 1]                                     # two searches on two lanes: one each, side by side
    assert pool["answers"][0]["cp"] == 31 and pool["answers"][0]["depth"] == 7 and pool["answers"][0]["pv"] == ["e2e4", "e7e5"]
    assert pool["answers"][1]["alts"][0]["pv"] == ["e2e4", "e7e5"]
    # cancel: the running search is told to stop, the waiting one is never started, both fail as stopped
    assert pool["cancelled"] == [{"error": "Stopped."}, {"error": "Stopped."}]
    assert pool["stopSent"] == ["stop"]
    assert pool["after"] == "Stopped."
    # the next analysis runs on the same engines; one that dies is replaced and its search asked again
    assert pool["reused"] == 2
    assert pool["afterDeath"] == {"ok": True, "workers": 3, "ended": 1}
    # cancelling one batch leaves another batch's search alone
    assert pool["otherStopped"] is False and pool["other"] == {"error": "Stopped."}
    assert pool["live"] == 2 and pool["stopped"] is True
    # stopping the pool under a running search does not leave it waiting for ever: it runs again on fresh engines
    assert pool["afterStop"] == {"ok": True, "error": "", "fresh": 2, "cap": 2}


def test_the_bot_does_not_search_a_forced_position(monkeypatch):
    engine = ScriptedEngine()
    monkeypatch.setattr(bot, "ENGINE", engine)
    report = run(bot.analyse_game(OPERA, "white"))
    # 34 positions: the last is mate, and before 16...Nxb8 there is nothing to choose
    assert engine.calls == 32
    assert report["kinds"][31] == "f" and report["wp"][31] == report["wp"][32]

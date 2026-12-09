"""Tests for the coach's comment on every move: in the review of any game, on the analysis board, and in
a game of another player opened from Scout.

The comment has two parts. What a move does is read from the board alone, so it is there at once and
never claims more than the board shows. How good the move was comes from the analysis.

They run the page's own code in Node (see app_logic.js).

Run from the bot's folder:   python -m pytest tests -q
"""
import json
import re
from urllib.parse import quote, unquote

import chess
import pytest

from test_app_logic import NODE, OPERA, ask_page, page

pytestmark = pytest.mark.skipif(NODE is None, reason="Node is needed to run the page's code")

YOU = {"a": "your ", "v": "their "}
ODD = "1. a4 h5 2. Ra3 Rh6 3. Rg3 Rg6 4. Rxg6 fxg6 5. e4 e5"       # leaves the opening book at once


def fen(text):
    board = chess.Board()
    for san in text.split():
        board.push_san(san)
    return board.fen(en_passant="fen")


def says(position, uci, **o):
    return ask_page({"says": [{"fen": position, "uci": uci, "o": o}]})["says"][0]


def report(kinds, wp, moments=()):
    return {"v": 2, "src": "app", "kinds": kinds, "phases": "o" * len(kinds), "wp": wp, "moments": list(moments),
            "ph": {k: {"acc": 90, "n": 2, "blunder": 0, "mistake": 0} for k in "ome"}, "acc": 90, "oppAcc": 80,
            "blunder": 0, "mistake": 0, "inaccuracy": 0, "miss": 0, "great": 0, "brilliant": 0, "estRating": {"me": None, "opp": None}}


ODD_REPORT = report("ss--gbsfii", [50, 50, 50, 50, 50, 52, 80, 82, 82, 70, 76])


# ---------- what a move does, from the board alone ----------

def test_what_a_move_does_in_the_opening():
    out = ask_page({"says": [
        {"fen": chess.STARTING_FEN, "uci": "e2e4", "o": dict(YOU, opening=True)},
        {"fen": fen("e4 e5"), "uci": "g1f3", "o": dict(YOU, opening=True)},
        {"fen": fen("d4 d5 c4 e6 Nc3 Nf6 Bg5"), "uci": "f8e7", "o": dict(YOU, opening=True)},
        {"fen": fen("e4 e5 Nf3 Nc6 Bc4 Bc5"), "uci": "e1g1", "o": dict(YOU, opening=True)},
        {"fen": fen("e4 e5 Nf3 Nc6"), "uci": "h2h3", "o": dict(YOU, opening=True)},
        {"fen": fen("e4 e5"), "uci": "g1f3", "o": YOU},              # the same knight move later in a game is just a move
    ]})["says"]
    assert out == ["takes space in the centre", "develops your knight", "develops your bishop",
                   "castles kingside: the king is tucked away and the rook comes into play", "pushes your h-pawn",
                   "moves your knight to f3"]


def test_captures_say_what_is_taken_and_whether_it_was_defended():
    out = ask_page({"says": [
        {"fen": fen("e4 d5"), "uci": "e4d5", "o": YOU},                                               # the queen defends d5
        {"fen": fen("e4 b5"), "uci": "f1b5", "o": YOU},                                               # nothing defends b5
        {"fen": fen("e4 d5 exd5"), "uci": "d8d5", "o": dict(YOU, prev={"to": "d5", "captured": "p"})},
        {"fen": fen("e4 e5 Nf3 Nf6 Nc3 Nc6 Nd5 Nxd5"), "uci": "e4d5", "o": dict(YOU, prev={"to": "d5", "captured": "n"})},
        {"fen": fen("e4 a6 e5 d5"), "uci": "e5d6", "o": YOU},
        {"fen": fen("e4 e5 Qh5 Nc6"), "uci": "h5f7", "o": YOU},
    ]})["says"]
    assert out == ["takes their pawn on d5", "takes their undefended pawn on b5", "takes back on d5",
                   "takes back, and the knights are traded", "takes their pawn en passant",
                   "takes their pawn on f7, with check, though your queen can be taken there"]


def test_a_capture_is_never_called_a_win():
    # Whether a capture wins something depends on what follows, and that is the engine's business.
    position = fen("e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6")
    plain = says(position, "f3e5", **YOU)
    # the knight can be taken back for more than the pawn it took: that is said as a fact, without a verdict
    assert plain == "takes their pawn on e5, though your knight can be taken there" and "win" not in plain
    # Only a move the analysis has marked as a working sacrifice is described as giving something up.
    assert says(position, "f3e5", sac=True, **YOU) == "gives up your knight for their pawn on e5"


def test_threats_checks_and_escapes():
    out = ask_page({"says": [
        {"fen": fen("e4 f5"), "uci": "d1h5", "o": YOU},
        {"fen": "r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1", "uci": "d5c7", "o": {}},
        {"fen": "q3r3/8/8/1N6/8/8/k7/6K1 w - - 0 1", "uci": "b5c7", "o": {}},
        {"fen": fen("e4 e5 Nf3 Nc6 Bb5"), "uci": "a7a6", "o": YOU},
        {"fen": fen("e4 e5 Bc4 b5"), "uci": "c4b3", "o": YOU},
        {"fen": "4r1k1/8/8/4N3/8/8/3P4/6K1 w - - 0 1", "uci": "d2d4", "o": {}},
    ]})["says"]
    assert out == ["gives check", "gives check and attacks the rook on a8 at the same time", "attacks the queen and rook at once",
                   "attacks their bishop on b5", "moves your bishop out of danger", "protects the knight on e5"]


def test_a_piece_that_can_simply_be_taken_is_not_said_to_attack_anything():
    # The queen lands next to the king and rook but is lost on the spot, so "attacks" would be empty talk.
    text = says("r3k3/8/8/8/8/8/3Q4/4K3 w - - 0 1", "d2d8")
    assert "attacks" not in text and text == "gives check and leaves the queen on d8 where it can be taken"
    # an even trade on offer is not "left to be taken"
    assert says("3rk3/8/8/8/8/8/8/R3K3 w - - 0 1", "a1d1") == "puts the rook on the open d-file"       # both rooks are guarded by their kings


def test_pawns_rooks_and_kings_in_the_endgame():
    out = ask_page({"says": [
        {"fen": "8/6k1/8/3P4/8/8/8/4K3 w - - 0 1", "uci": "d5d6", "o": {}},
        {"fen": "8/6k1/3P4/8/8/8/8/4K3 w - - 0 1", "uci": "d6d7", "o": {}},
        {"fen": "8/3P2k1/8/8/8/8/8/4K3 w - - 0 1", "uci": "d7d8q", "o": {}},
        {"fen": "6k1/pp3ppp/8/8/8/8/PP3PPP/R5K1 w - - 0 1", "uci": "a1d1", "o": {}},
        {"fen": "8/8/4k3/8/8/8/8/K7 w - - 0 1", "uci": "a1b2", "o": {"endgame": True}},
    ]})["says"]
    assert out == ["pushes the passed d-pawn", "pushes the passed d-pawn, one step from promotion", "promotes the pawn to a queen",
                   "puts the rook on the open d-file", "brings the king towards the centre"]


def test_nothing_is_said_about_an_illegal_move_or_about_checkmate():
    assert says(chess.STARTING_FEN, "e2e5") == ""
    assert says(fen("e4 e5 Qh5 Nc6 Bc4 Nf6"), "h5f7") == ""          # checkmate has its own sentence


# ---------- the comment on a move of a reviewed game ----------

def test_every_move_of_a_game_gets_a_comment_that_starts_with_the_move():
    for seat in ("white", "black"):
        game = ask_page({"coach": [{"pgn": OPERA, "color": seat, "opp": "duke"}]})["coach"][0]
        sans = [s for s in re.sub(r"\d+\.", " ", OPERA).split()]
        assert len(game["lines"]) == len(sans) == 33
        for san, line in zip(sans, game["lines"]):
            assert line.startswith("<b>" + san + "</b> ") and line.endswith(".")
        assert game["lines"][-1] == "<b>Rd8#</b> is checkmate." + (" Well played." if seat == "white" else "")


def test_the_comment_follows_the_class_of_the_move():
    game = ask_page({"coach": [{"pgn": ODD, "color": "white", "opp": "persa", "report": ODD_REPORT}]})["coach"][0]
    assert game["classes"] == ["best", "best", "good", "good", "great", "blunder", "best", "forced", "inaccuracy", "inaccuracy"]
    lines = game["lines"]
    assert re.fullmatch(r"<b>a4</b> is (the best move here|exactly right|the engine’s first choice)\. It pushes your a-pawn\.", lines[0])
    assert lines[1] == "<b>h5</b> is the best move for persa here. It pushes their h-pawn."
    assert re.fullmatch(r"<b>Ra3</b> is (a good move|a sound move|fine)\. It moves your rook to a3\.", lines[2])
    assert lines[3] == "<b>Rh6</b> is a good move from persa. It moves their rook to h6."
    assert lines[4] == "<b>Rg3</b> is a great move: nothing else was nearly as good. It moves your rook to g3."
    assert lines[7] == "<b>fxg6</b> is the only legal move."
    assert game["start"] == "This is your game with White against <b>persa</b>. Step through it and I’ll say something about every move."


def test_the_other_sides_blunder_says_what_it_cost_and_whether_you_used_it():
    game = ask_page({"coach": [{"pgn": ODD, "color": "white", "opp": "persa", "report": ODD_REPORT},
                               {"pgn": ODD, "color": "white", "opp": "persa", "report": report("ss--gbbfii", ODD_REPORT["wp"])}]})["coach"]
    assert game[0]["lines"][5] == ('<b>Rg6</b> is a blunder by persa. It moves their rook to g6. Your chances jump from <span class="num">52%</span> '
                                   'to <span class="num">80%</span>. You answered with the right move, <b>Rxg6</b>.')
    # when your reply was itself a mistake, the move is not given away: only that the chance went unused
    assert game[1]["lines"][5].endswith("You didn’t make the most of it.") and "Rxg6" not in game[1]["lines"][5]


def test_chances_are_only_quoted_when_they_moved_the_way_the_class_says():
    game = ask_page({"coach": [{"pgn": ODD, "color": "white", "opp": "persa", "report": ODD_REPORT},
                               {"pgn": ODD, "color": "white", "opp": "persa", "report": report("ss--gbsfii", [50] * 11)}]})["coach"]
    assert game[0]["lines"][8] == ('<b>e4</b> is slightly inaccurate. It takes space in the centre. Your chances slip from <span class="num">82%</span> '
                                   'to <span class="num">70%</span>.')
    assert game[0]["lines"][9] == ('<b>e5</b> is slightly inaccurate from persa. It takes space in the centre. Your chances rise from '
                                   '<span class="num">70%</span> to <span class="num">76%</span>.')
    assert all("chances" not in line for line in game[1]["lines"])


def test_your_own_mistakes_keep_their_stored_explanation():
    # Seen from Black, 3… Rg6 is your blunder: the review shows the stored reason, so the short line stops at the verdict.
    game = ask_page({"coach": [{"pgn": ODD, "color": "black", "opp": "persa", "report": ODD_REPORT}]})["coach"][0]
    assert game["lines"][5] == "<b>Rg6</b> is a blunder."
    assert game["lines"][6] == "<b>Rxg6</b> is the best move for persa here. It takes your rook on g6."


def test_opening_moves_name_the_opening_once():
    game = ask_page({"coach": [{"pgn": "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6", "color": "white", "opp": "x", "report": report("------", [50] * 7)}]})["coach"][0]
    assert game["classes"] == ["book"] * 6
    assert game["lines"][0].startswith("<b>e4</b> is opening theory: the ")
    assert "Ruy Lopez" in game["lines"][4]
    named = [re.search(r"theory: the ([^.]+)\.", line) for line in game["lines"]]
    names = [m.group(1) for m in named if m]
    assert len(names) == len(set(names))                 # a name is not repeated on the next move of the same line


def test_before_the_analysis_is_ready_the_coach_still_says_what_each_move_does():
    game = ask_page({"coach": [{"pgn": ODD, "color": "white", "opp": "persa", "report": None}]})["coach"][0]
    assert game["lines"] == ["<b>a4</b> pushes your a-pawn.", "<b>h5</b> pushes their h-pawn.", "<b>Ra3</b> moves your rook to a3.",
                             "<b>Rh6</b> moves their rook to h6.", "<b>Rg3</b> moves your rook to g3.", "<b>Rg6</b> moves their rook to g6.",
                             "<b>Rxg6</b> takes their rook on g6.", "<b>fxg6</b> takes back, and the rooks are traded.",
                             "<b>e4</b> takes space in the centre.", "<b>e5</b> takes space in the centre."]
    assert game["start"].endswith("Step through it while I check every move with the engine.")


def test_names_from_a_game_cannot_break_the_page():
    game = ask_page({"coach": [{"pgn": ODD, "color": "white", "opp": "<img src=x>", "report": ODD_REPORT}]})["coach"][0]
    assert all("<img" not in text for text in game["lines"] + [game["start"]])


# ---------- another player's game, opened from Scout ----------

def test_a_scouted_game_is_seen_from_that_players_side_and_says_so():
    game = ask_page({"coach": [{"pgn": OPERA, "color": "black", "opp": "morphy", "guest": "duke", "notes": True}]})["coach"][0]
    assert game["start"].startswith("This is duke’s game with Black against <b>morphy</b>. I look at it from duke’s side, so “you” in my comments means duke.")
    notes = " ".join(n[1] for n in game["notes"])
    assert "for duke" in notes and "“you” below means duke" in notes
    # nothing that compares the game with your own history, or sends it to your trainer
    assert "your usual" not in notes and "blunder trainer" not in notes and "analysed, I’ll compare" not in notes


def test_a_scouted_game_is_found_by_its_id_and_never_saved():
    assert ask_page({})["guest"] == [True, True, True]
    src = page()
    assert 'if (G.meta.guest) { G.meta.rep = rep; G.meta.a = summaryOf(rep); }' in src       # kept in memory only
    assert 'report: g.guest ? g.rep || null : store.get("rep:" + g.id, null)' in src


# ---------- the analysis board ----------

def test_the_analysis_board_has_the_coach_on_every_move():
    out = ask_page({"board": [
        {"sans": []},
        {"sans": ["e4"]},
        {"sans": ["e4"], "grade": "best"},
        {"sans": ["e4", "d5", "exd5"], "grade": "good", "said": {"3": "The engine’s first choice was <b>Nc3</b>, but there is little in it."}},
        {"sans": ["e4", "e5", "Qh5", "Ke7"], "grade": "blunder", "said": {"4": "This allows checkmate on the next move."}},
        {"sans": ["e4", "e5", "Qh5", "Ke7", "Qxe5#"]},
        {"sans": ["f3", "e5", "g4"], "grade": "blunder"},
    ]})["board"]
    assert [b["text"] for b in out] == [
        "Move the pieces for both sides. I’ll say what each move does, and how good it is as soon as the engine has looked.",
        "<b>e4</b> takes space in the centre.",
        "<b>e4</b> is the best move here. It takes space in the centre.",
        "<b>exd5</b> is a good move. It takes the pawn on d5. The engine’s first choice was <b>Nc3</b>, but there is little in it.",
        "<b>Ke7</b> is a blunder. This allows checkmate on the next move.",
        "<b>Qxe5#</b> is checkmate.",
        "<b>g4</b> is a blunder. It pushes the g-pawn.",
    ]


def test_asking_the_coach_leaves_the_analysis_board_as_it_was():
    # To read the position before the last move the board steps back and forward again. Nothing may be lost.
    moves = ["e4", "d5", "exd5", "Qxd5", "Nc3"]
    out = ask_page({"board": [{"sans": moves, "grade": "best"}]})["board"][0]
    board = chess.Board()
    for san in moves:
        board.push_san(san)
    assert out["n"] == len(moves) and out["fen"].split(" ")[:2] == board.fen().split(" ")[:2]
    assert out["text"] == out["again"] == "<b>Nc3</b> is the best move here. It attacks the queen on d5."


# ---------- where it shows ----------

def test_the_coach_has_a_part_of_its_own_in_the_review_and_on_the_board():
    src = page()
    assert '{ id: "gsay", cls: "gsay", html: coachSay(say) }' in src       # every position of a reviewed game
    assert "else say = odds + coachLine(G, i);" in src and "say = coachLine(G, -1);" in src
    assert '{ id: "asay", cls: "gsay", html: note }' in src                # the analysis board
    assert 'note = coachSay(analysisSays(A, hist, grade === "mate" ? "" : grade))' in src
    assert "’s move') + (kind === \"inaccuracy\"" not in src              # the old one-line caption is gone
    assert 'id="sgames"' in src and "function openGuest(g, name)" in src


def test_on_a_phone_the_coach_sits_above_the_board_and_the_graph_is_left_out():
    src = page()
    phone = re.search(r"@media \(max-width:899px\)\{(.*?)\n\}", src, re.S).group(1)
    assert ".view.split>.gsay{order:-1}" in phone and ".view.split>.g-head{order:-2" in phone
    assert ".view.split>.graph,.view.split>#gphases{display:none}" in phone
    # in the page itself the bubble comes after the board, which is where a computer shows it: on top of the panel
    assert src.index('{ stage: { fen: fen, flip: flip, o: marks') < src.index('{ id: "gsay", cls: "gsay"') < src.index('parts.push({ id: "graph"')
    # one height, so the board does not move from one move to the next
    assert re.search(r"\.gsay \.say\{height:\d+px;overflow-y:auto", src)


# ---------- the summary shown when a game is opened ----------

def test_the_summary_says_how_the_game_ended():
    out = ask_page({"intro": [
        {"pgn": OPERA, "color": "white", "opp": "duke", "result": "win", "code": "win", "report": None},
        {"pgn": OPERA, "color": "black", "opp": "morphy", "result": "loss", "code": "checkmated", "report": None},
        {"pgn": ODD, "color": "white", "opp": "x", "result": "loss", "code": "timeout", "report": None},
        {"pgn": ODD, "color": "white", "opp": "x", "result": "loss", "code": "resigned", "report": None},
        {"pgn": ODD, "color": "white", "opp": "x", "result": "draw", "code": "repetition", "report": None},
        {"pgn": ODD, "color": "white", "opp": "x", "result": "win", "code": "win", "report": None},
        {"pgn": OPERA, "color": "black", "opp": "morphy", "result": "loss", "code": "checkmated", "guest": "duke", "report": None},
    ]})["intro"]
    assert [r["result"] for r in out] == [
        {"title": "You won", "how": "By checkmate", "tone": "good"},
        {"title": "You lost", "how": "By checkmate", "tone": "bad"},
        {"title": "You lost", "how": "On time", "tone": "bad"},
        {"title": "You lost", "how": "By resignation", "tone": "bad"},
        {"title": "Draw", "how": "By repetition", "tone": ""},
        {"title": "You won", "how": "", "tone": "good"},              # how the other side lost is not stored
        {"title": "duke lost", "how": "By checkmate", "tone": "bad"},
    ]
    # before the analysis is there, the window still opens and leads into the game
    assert "Give me a moment" in out[0]["html"] and 'id="introgo">Open the game<' in out[0]["html"] and "tiles" not in out[0]["html"]


def test_the_summary_counts_your_moves_by_class():
    rep_ = report("ss--gbsfii", ODD_REPORT["wp"])
    out = ask_page({"intro": [{"pgn": ODD, "color": "white", "opp": "persa", "result": "win", "code": "win", "report": rep_},
                              {"pgn": ODD, "color": "black", "opp": "persa", "result": "loss", "code": "resigned", "report": rep_},
                              {"pgn": OPERA, "color": "white", "opp": "duke", "result": "win", "code": "win"}]})["intro"]
    assert out[0]["counts"] == {"best": 2, "good": 1, "great": 1, "inaccuracy": 1}          # a4, Rxg6 | Ra3 | Rg3 | e4
    assert out[1]["counts"] == {"best": 1, "good": 1, "blunder": 1, "forced": 1, "inaccuracy": 1}
    tiles = re.findall(r'<div class="tile( zero)?"><span class="ic"[^>]*>([^<]+)</span><b class="num">(\d+)</b><small>([^<]+)</small>', out[0]["html"])
    assert [(t[3], int(t[2]), bool(t[0])) for t in tiles] == [("Brilliant", 0, True), ("Great", 1, False), ("Best", 2, False),
                                                              ("Inaccuracy", 1, False), ("Mistake", 0, True), ("Blunder", 0, True)]
    assert 'id="introgo">Game review<' in out[0]["html"] and "introbad" not in out[0]["html"]      # no mistake to jump to
    # every one of your moves is in exactly one class, and the mating move counts as a best move
    assert sum(out[2]["counts"].values()) == 17 and "mate" not in out[2]["counts"]


def test_the_coach_sums_the_game_up_from_how_the_chances_went():
    def story(result, wp, **more):
        r = report("ss--gbsfii", wp)
        r.update(more)
        return ask_page({"intro": [{"pgn": ODD, "color": "white", "opp": "x", "result": result, "report": r}]})["intro"][0]["story"]
    flat = [50] * 11
    assert story("win", [50, 52, 55, 60, 62, 70, 80, 85, 90, 95, 100]).startswith("That game was yours from the opening.")
    assert story("win", [50, 40, 30, 12, 15, 30, 50, 70, 80, 90, 100]).startswith("You were in real trouble around move 2 and turned it around.")
    assert story("loss", [50, 60, 70, 85, 80, 60, 40, 20, 10, 5, 0]).startswith("You were winning around move 2, and it slipped away.")
    assert story("loss", [50, 45, 40, 35, 30, 25, 20, 15, 10, 5, 0]).startswith("A hard game: you were under pressure most of the way.")
    assert story("draw", flat) == "An even game from start to finish. Let’s go through it."
    assert story("win", flat, brilliant=1).endswith("You found a brilliant move on the way. Let’s go through it.")
    assert story("win", flat, moments=[{"ply": 4, "kind": "mistake"}]).endswith("Let’s look at the key moments.")


def test_opening_a_game_from_a_list_shows_the_summary_first():
    src = page()
    assert "if (ply === undefined) openIntro();" in src                         # not when a link or the back button names a position
    assert "if (rep.moments.length && !G.intro) G.ply = rep.moments[0].ply + 1;" in src      # the board waits at the start behind it
    assert "function closeGame() { closeShare(); closeIntro();" in src


# ---------- saving a picture from inside Telegram ----------

def test_a_card_survives_the_trip_through_a_link():
    out = ask_page({"cardLinks": [
        {"pgn": OPERA, "color": "white", "opp": "Duke & Count", "opening": "Philidor Defense", "result": "win", "ply": 31, "user": "morphy"},
        {"pgn": OPERA, "color": "white", "opp": "Duke & Count", "opening": "Philidor Defense", "result": "win", "ply": 0, "whole": True, "user": "morphy", "board": "slate"},
        {"pgn": "1. e4 d5 2. exd5 c6 3. dxc6 Nf6 4. cxb7 Nbd7 5. bxa8=Q Qc7 6. Qxa7 e6", "color": "black", "opp": "x", "opening": "", "result": "loss", "ply": 9, "user": "me"},
    ]})["cardLinks"]
    for card in out:
        assert card["ok"] and card["same"]                   # the picture drawn from the link is the very same picture
        assert card["link"].startswith("http://localhost/#card=") and len(card["link"]) < 2000
        assert "?" not in card["link"]                       # everything is after the #, which is never sent to a server
    assert out[0]["ply"] == 31 and out[0]["whole"] is False and out[1]["whole"] is True and out[1]["board"] == "slate"
    assert "bxa8=Q" in out[2]["sans"]                        # a promotion comes through


def test_a_link_that_is_not_a_proper_card_is_ignored():
    good = ask_page({"cardLinks": [{"pgn": ODD, "color": "white", "opp": "x", "opening": "", "result": "win", "ply": 3, "user": "me"}]})["cardLinks"][0]["link"]
    data = good[good.index("#"):]
    d = json.loads(unquote(data[len("#card="):]))

    def link(**change):
        return "#card=" + quote(json.dumps(dict(d, **change)))
    bad = ["", "#", "#tgWebAppData=query_id%3Dabc", "#card=", "#card=%7B", "#card=" + quote("[1,2]"),
           link(v=2), link(m="e2e5"), link(m=d["m"] + "zz"), link(k=d["k"][:-1]), link(k=d["k"][:-1] + "<"), link(wp=d["wp"][:-2]), link(m="")]
    assert ask_page({"badLinks": bad})["badLinks"] == [True] * len(bad)
    assert ask_page({"badLinks": [data, link(b="no-such-board"), link(me="<b>x</b>" * 40)]})["badLinks"] == [False, False, False]


def test_inside_telegram_save_picture_opens_the_browser():
    src = page()
    assert 'viaBrowser = !!(tg && tg.initData && tg.openLink && !/^web/.test(tg.platform || ""))' in src
    assert "if (viaBrowser) { try { tg.openLink(cardLink(G, whole)); return; } catch (e) {} }" in src
    start = src[src.index("/* ---------- start ---------- */"):]
    assert "var cardPage = cardFromLink(location.hash);" in start and "if (cardPage) renderCardPage(cardPage);" in start


# ---------- classing moves the way Chess.com does ----------

# After 15. Nd6+ in a game of the user's: Chess.com calls 15... Rxd6 brilliant, a rook given for a knight.
NDSIX = "2kr3r/pp4pp/2nNpp1n/2qpP1N1/8/1Q6/PPP2PPP/R4RK1 b - - 0 15"


def test_what_counts_as_giving_material_up():
    out = ask_page({"sacs": [
        {"fen": NDSIX, "san": "Rxd6"},            # rook takes a protected knight: 5 for 3 and a pawn back
        {"fen": NDSIX, "san": "Qxd6"},            # the queen does the same: 9 for 3
        {"fen": NDSIX, "san": "Kb8"},             # nothing is given
        {"fen": "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3", "san": "Nxe5"},   # a knight for a pawn (a bad one, but material is given)
        {"fen": "r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4", "san": "Bxf7+"},  # bishop for a pawn
        {"fen": "rnbqkbnr/ppp2ppp/8/3pp3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 3", "san": "exd5"},      # a pawn is never a sacrifice
        {"fen": "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3", "san": "Bc4"},    # a bishop to a safe square
        {"fen": "4r1k1/5ppp/8/8/8/4N3/4Q1PP/6K1 w - - 0 1", "san": "Nf5"},      # the knight steps aside and the queen can be taken by a rook
        {"fen": "4rk2/3P4/8/8/8/8/8/4K3 w - - 0 1", "san": "dxe8=Q+"},          # a pawn promotes where the new queen is taken: a pawn was risked, not a queen
    ]})["sacs"]
    assert out[0] == {"offers": True, "uncovers": False}
    assert out[1] == {"offers": True, "uncovers": False}
    assert out[2] == {"offers": False, "uncovers": False}
    assert out[3] == {"offers": True, "uncovers": False}
    assert out[4] == {"offers": True, "uncovers": False}
    assert out[5] == {"offers": False, "uncovers": False}
    assert out[6] == {"offers": False, "uncovers": False}
    assert out[7] == {"offers": False, "uncovers": True}
    assert out[8] == {"offers": False, "uncovers": False}


def test_an_excellent_move_has_a_class_of_its_own():
    out = ask_page({"grades": [[50, 50, True], [50, 49, False], [50, 48, False], [50, 43.1, False], [50, 43, False], [50, 40, False], [50, 30.1, False], [50, 30, False]],
                    "classOf": [{"sans": ["a4", "h5", "Ra3"], "kinds": "se-", "i": 1}, {"sans": ["a4", "h5", "Ra3"], "kinds": "se-", "i": 2},
                                {"sans": ["e4", "e5"], "kinds": "ee", "i": 1}]})
    assert out["grades"] == ["best", "excellent", "good", "good", "inaccuracy", "mistake", "mistake", "blunder"]
    assert out["classOf"] == ["excellent", "good", "book"]       # an analysis from before the change has no "e": those moves stay "good"
    src = page()
    assert 'excellent:  { word: "Excellent"' in src and 'mc.t === "thumb"' in src        # its own emblem on the board
    assert 'if (cls === "excellent") return B + (mine ? pick(seed, [" is an excellent move."' in src


def test_a_brilliant_and_a_great_move_as_chess_com_describes_them():
    src = page()
    # brilliant: best move, gives material up, not a bad position after it, and not won anyway without it
    assert 'if (offers(i) && after >= 45 && other < 92) kind = "brilliant";' in src
    assert "var second = p0.alts[1], other = second ? chances(i, second) : before;" in src
    # great: every other move is a mistake or worse; taking a loose piece counts only if leaving it meant standing worse
    assert "before - other >= MISTAKE + 2 && other < 75" in src and "exchange(gridOf(rp.fens[i]), rp.moves[i].to, white) > 0 && other >= 40)" in src
    # these need a second look by the engine, which has searches of its own even in a game full of mistakes
    assert "extra = Math.max(4, Math.round(n * 0.2))" in src and "extra += Math.max(0, budget);" in src


def test_an_analysis_remembers_which_rules_classed_it():
    src = page()
    assert 'v: 2, src: "app", rules: RULES,' in src
    assert "if ((rep.rules || 1) < RULES) html += '<p class=\"small muted\">This game was analysed before the rules for classing moves changed." in src

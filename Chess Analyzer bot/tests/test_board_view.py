"""Tests for what the web app draws on and around the board (step 6 of the plan):
the board themes and the piece drawings, the players' bars, the labels over key moves, the numbered
follow-up arrows, and the picture made for sharing.

They run the page's own code in Node (see app_logic.js). What can only be seen (movement, colours on a
real screen) is checked by hand in a browser.

Run from the bot's folder:   python -m pytest tests -q
"""
import re
import xml.etree.ElementTree as ET

import chess
import pytest

from test_app_logic import NODE, OPERA, SITE, ask_page, page

pytestmark = pytest.mark.skipif(NODE is None, reason="Node is needed to run the page's code")

START = chess.STARTING_FEN
SCHOLAR = "1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#"


def fen_after(text, like_the_page=False):
    board = chess.Board()
    for san in text.split():
        board.push_san(san)
    # the page's chess library always names the square behind a pawn that has just moved two squares
    return board.fen(en_passant="fen") if like_the_page else board.fen()


def read_js(name):
    return (SITE / "js" / name).read_text(encoding="utf-8")


def brightness(colour):
    r, g, b = (int(colour[k:k + 2], 16) for k in (1, 3, 5))
    return 0.299 * r + 0.587 * g + 0.114 * b


# ---------- themes, pieces, marks ----------

def test_the_four_board_themes_with_maple_as_the_default():
    look = ask_page({})["look"]
    assert look["board"] == "maple"
    assert {k: v["name"] for k, v in look["boards"].items()} == {
        "maple": "Maple & Walnut", "slate": "Dark Slate", "green": "Tournament Green", "midnight": "Midnight"}
    for theme in look["boards"].values():
        assert re.fullmatch(r"#[0-9A-F]{6}", theme["light"]) and re.fullmatch(r"#[0-9A-F]{6}", theme["dark"])
        # both piece colours have to stand out on both squares: the squares stay in the middle of the range
        assert brightness(theme["light"]) - brightness(theme["dark"]) >= 60
        assert 45 <= brightness(theme["dark"]) and brightness(theme["light"]) <= 235


def test_the_pieces_are_drawn_by_the_page_not_written_out_as_flat_shapes():
    look = ask_page({})["look"]
    assert sorted(look["pieces"]) == sorted("pnbrqk")
    assert not re.search(r'<symbol id="pc-[pnbrqk]"', page())       # the old one-colour silhouettes are gone
    assert 'id="pdefs"' in page()


def test_every_mark_in_the_list_of_moves_belongs_to_a_class_of_move():
    look = ask_page({})["look"]
    assert look["strip"] == {"brilliant": "!!", "great": "!", "best": "★", "inaccuracy": "?!", "mistake": "?", "blunder": "??", "miss": "✕"}
    assert set(look["strip"]) <= set(look["classes"])
    assert look["classes"]["miss"]["t"] == "✕"         # the same mark on the board and in the list


def test_labels_over_key_moves_plain_and_fun():
    asked = [[cls, fun] for fun in (0, 1) for cls in ("brilliant", "great", "blunder", "miss", "mate", "best", "inaccuracy", "book", "")]
    out = ask_page({"callouts": asked})
    # the emblem beside the label carries the sign (!!, ??), so the label is the word alone
    assert out["callouts"][:9] == ["Brilliant", "Great", "Blunder", "Miss", "Checkmate", "", "", "", ""]
    fun = out["callouts"][9:]
    assert all(fun[:5]) and fun[5:] == ["", "", "", ""]
    assert not set(fun[:5]) & set(out["callouts"][:5])           # the fun words really are other words
    assert set(out["look"]["callouts"]) <= set(out["look"]["classes"])


# ---------- the players' bars ----------

def test_material_counts_what_each_side_has_taken():
    after_trade = fen_after("e4 d5 exd5 Qxd5 Nc3 Qa5")             # White took a pawn, Black took a pawn
    queen_up = "rnb1kbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 3"
    promoted = "4k3/8/8/8/8/8/PPPPPPP1/QQ2K3 w - - 0 1"         # one pawn became a second queen: no pawn was lost
    out = ask_page({"material": [START, after_trade, queen_up, promoted]})["material"]
    none = {"p": 0, "n": 0, "b": 0, "r": 0, "q": 0}
    assert out[0] == {"takenByWhite": none, "takenByBlack": none, "lead": 0}
    assert out[1]["takenByWhite"] == dict(none, p=1) and out[1]["takenByBlack"] == dict(none, p=1) and out[1]["lead"] == 0
    assert out[2]["takenByWhite"] == dict(none, q=1) and out[2]["takenByBlack"] == none and out[2]["lead"] == 9
    assert out[3]["takenByBlack"] == dict(none, n=2, b=2, r=2) and out[3]["lead"] == 7 + 18


def test_a_players_bar_shows_name_rating_clock_and_who_is_ahead():
    queen_up = "rnb1kbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 3"
    out = ask_page({"hud": [
        {"name": "A<b>&co", "rating": 1510, "white": True, "fen": queen_up, "clock": "4:59", "turn": True},
        {"name": "Other", "rating": 0, "white": False, "fen": queen_up, "clock": "5:00", "turn": False},
        {"name": "You", "rating": 0, "white": True, "fen": START, "clock": "Your move", "turn": True},
        {"name": "Coach", "rating": 0, "white": False, "fen": START, "clock": "", "turn": False}]})["hud"]
    ahead, behind, waiting, bare = out
    assert "A&lt;b&gt;&amp;co" in ahead and "<b>&co" not in ahead           # a name can never bring its own HTML
    assert ">1510<" in ahead and "+9" in ahead and ahead.count("<svg") == 1 and 'href="#pc-q"' in ahead
    assert 'class="hud-clock on">4:59' in ahead
    assert "hud-elo" not in behind and "+9" not in behind and behind.count("<svg") == 0
    assert 'class="hud-clock">5:00' in behind
    assert 'class="hud-clock on say">Your move' in waiting                  # words, not a time
    assert "hud-clock" not in bare


def test_the_clock_in_a_bar_is_the_time_that_side_had_left():
    game = {"tcs": "600+5", "clk": [595, 590, 580, 571.5, 15.25]}
    out = ask_page({"clockOf": [[game, 0, True], [game, 0, False], [game, 1, True], [game, 1, False], [game, 2, False],
                                [game, 4, True], [game, 4, False], [game, 5, True],
                                [{"tcs": "1/86400", "clk": []}, 3, True], [{"tcs": "600"}, 3, True]]})["clockOf"]
    assert out == ["10:00", "10:00", "9:55", "10:00", "9:50", "9:40", "9:31", "0:15.3", "", ""]


# ---------- follow-up lines ----------

def test_a_follow_up_line_is_read_from_engine_moves_or_from_notation():
    out = ask_page({"follow": [
        {"fen": START, "list": ["e2e4", "e7e5", "g1f3", "b8c6"]},                    # engine moves, cut to three
        {"fen": START, "list": ["e4", "e5", "Nf3", "Nc6"], "limit": 4},              # notation
        {"fen": START, "list": ["e2e4", "e2e4", "g1f3"]},                            # stops at a move that cannot be played
        {"fen": START, "list": ["e2e5"]},                                            # nothing playable: no line
        {"fen": "not a position", "list": ["e2e4"]},
        {"fen": START, "list": ["e2e4"]},                                            # one move: no number on the arrow
        {"fen": START, "list": ["e2e4", "e7e5", "g1f3"], "from": 1},                 # after the first move has been played out
        {"fen": "8/P7/8/8/8/8/8/k1K5 w - - 0 1", "list": ["a7a8q"]}]})["follow"]
    assert out[0]["sans"] == ["e4", "e5", "Nf3"] and out[0]["step"] == 0 and out[0]["base"] == START
    assert out[0]["fens"] == [fen_after(line, True) for line in ("e4", "e4 e5", "e4 e5 Nf3")]
    assert out[0]["arrows"] == [{"from": "e2", "to": "e4", "c": "#111111", "n": 1}, {"from": "e7", "to": "e5", "c": "#222222", "n": 2},
                                {"from": "g1", "to": "f3", "c": "#111111", "n": 3}]
    assert out[1]["sans"] == ["e4", "e5", "Nf3", "Nc6"] and [a["n"] for a in out[1]["arrows"]] == [1, 2, 3, 4]
    assert out[2]["sans"] == ["e4"]
    assert out[3] is None and out[4] is None
    assert out[5]["arrows"] == [{"from": "e2", "to": "e4", "c": "#111111", "n": 0}]
    assert [(a["from"], a["n"], a["c"]) for a in out[6]["arrows"]] == [("e7", 2, "#222222"), ("g1", 3, "#111111")]
    assert out[7]["sans"][0].startswith("a8=Q")


def test_the_better_line_for_a_mistake_comes_from_the_stored_report():
    pgn = "1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5"
    out = ask_page({"bestFollow": [
        {"pgn": pgn, "ply": 6, "moment": {"best": "e1g1", "bestSan": "O-O", "line": "4. O-O Nxf3+ 5. Qxf3 Qf6"}},
        {"pgn": pgn, "ply": 5, "moment": {"best": "g8f6", "bestSan": "Nf6", "line": "3… Nf6 4. d3"}},
        {"pgn": pgn, "ply": 6, "moment": {"best": "e1g1", "bestSan": "O-O", "line": ""}},        # an old report without a line
        {"pgn": pgn, "ply": 6, "moment": {"best": "e1g1", "bestSan": "O-O", "line": "4. Qxh7 nonsense"}}]})["bestFollow"]
    assert out[0]["sans"] == ["O-O", "Nxf3+", "Qxf3"] and out[0]["kind"] == "best" and out[0]["ply"] == 6
    assert out[0]["label"] == ["▶ Play follow-up", "Playing…", "↺ Play it again"]
    assert out[1]["sans"] == ["Nf6", "d3"]
    assert out[2]["sans"] == ["O-O"] and out[3]["sans"] == ["O-O"]              # falls back to the one better move


# ---------- the board itself ----------

def layers(svg):
    root = ET.fromstring(svg)
    assert root.tag == "svg" and [g.get("class") for g in root] == ["l-sq", "l-tint", "l-mark", "l-pc", "l-top", "l-draw", "l-fx"]
    return {g.get("class"): g for g in root}


def test_arrows_you_draw_stay_with_the_position_and_have_one_colour():
    moved = fen_after("e4")
    out = ask_page({"sketch": [
        {"board": START},
        {"draw": ["e2", "e4"]}, {"draw": ["g1", "f3"]}, {"draw": ["b1", "c3"]}, {"draw": ["g1", "f3"]},      # the same arrow again takes it away
        {"board": START, "o": {"arrow": {"from": "d2", "to": "d4"}}},                # the same position drawn again (a hint was added)
        {"board": START, "flip": True},
        {"held": ["a2", "a4"]},
        {"board": moved},                                                           # a move was made: the arrows are gone
        {"board": moved}]})["sketch"]
    assert len(layers(out[0]["svg"])["l-draw"]) == 0 and out[0]["list"] == []
    assert out[3] == [{"from": "e2", "to": "e4"}, {"from": "g1", "to": "f3"}, {"from": "b1", "to": "c3"}]
    assert out[4] == [{"from": "e2", "to": "e4"}, {"from": "b1", "to": "c3"}]
    parts = layers(out[5]["svg"])
    mine = parts["l-draw"].findall("g")
    assert [g.get("class") for g in mine] == ["arrow", "arrow"]                     # not animated in, and no numbers
    assert {g.get("fill") for g in mine} == {"#F0A020"} and not [g for g in mine if g.find("g") is not None]
    assert parts["l-draw"].get("pointer-events") == "none"
    assert [g.get("class") for g in parts["l-top"]] == ["arrow new"]                # the coach's arrow is its own, in another colour
    assert parts["l-top"][0].get("fill") != "#F0A020"

    def ends(g):
        line = g.find("line")
        return float(line.get("x1")), float(line.get("y1"))
    assert ends(mine[0]) == (450.0, 650.0)                                          # from the middle of e2
    assert ends(layers(out[6]["svg"])["l-draw"][0]) == (350.0, 150.0)               # and from Black's side
    assert len(layers(out[8]["svg"])["l-draw"]) == 0 and out[8]["list"] == [] and out[8]["held"] == ""
    assert len(layers(out[9]["svg"])["l-draw"]) == 0


def test_an_arrow_being_drawn_survives_the_board_being_drawn_again():
    out = ask_page({"sketch": [{"board": START}, {"draw": ["e2", "e4"]}, {"held": ["g1", "f3"]}, {"board": START},
                               {"held": ["e2", "e4"]}, {"board": START}, {"held": ["d2", "d2"]}, {"board": START}]})["sketch"]
    assert len(layers(out[3]["svg"])["l-draw"]) == 2 and out[3]["list"] == [{"from": "e2", "to": "e4"}]      # shown, not yet kept
    assert len(layers(out[5]["svg"])["l-draw"]) == 0                                # over an arrow that is there: it would go
    assert len(layers(out[7]["svg"])["l-draw"]) == 1                                # still on the square it started on: nothing new


def test_a_right_click_marks_a_square_in_red_under_the_pieces():
    moved = fen_after("e4")
    out = ask_page({"sketch": [{"board": START}, {"mark": "e5"}, {"mark": "d5"}, {"mark": "c6"}, {"mark": "d5"},      # again: the mark goes
                               {"board": START}, {"board": START, "flip": True}, {"board": START, "o": {"plain": True}},
                               {"board": moved}]})["sketch"]
    assert out[4] == ["e5", "c6"]
    marks = layers(out[5]["svg"])["l-mark"].findall("rect")
    assert [(r.get("x"), r.get("y")) for r in marks] == [("400", "300"), ("200", "200")]
    assert {r.get("fill") for r in marks} == {"rgba(226,72,52,.72)"} and len(layers(out[5]["svg"])["l-draw"]) == 0
    assert [(r.get("x"), r.get("y")) for r in layers(out[6]["svg"])["l-mark"]] == [("300", "400"), ("500", "500")]
    assert "l-mark" not in out[7]["svg"]
    assert len(layers(out[8]["svg"])["l-mark"]) == 0                                # a move: the marks are gone
    src = read_js("core/board-arrows.js")
    assert "svg.parentNode.oncontextmenu" in src                                    # not when that click takes a set move back
    assert "sketch.list.length || sketch.marks.length" in src                       # the left button clears both


def test_arrows_do_not_follow_you_to_another_screen():
    src = read_js("core/paint.js")
    assert "sketchForget();" in src[src.index("if (fresh) {"):src.index("view.innerHTML")]
    arrows = read_js("core/board-arrows.js")
    assert "location.pathname" in arrows and "e.buttons & 2" in arrows              # nor past the right button coming up


def test_small_pictures_of_a_board_have_no_arrows_of_yours():
    out = ask_page({"sketch": [{"board": START}, {"draw": ["e2", "e4"]}, {"board": START, "o": {"plain": True}}, {"board": START}]})["sketch"]
    assert "l-draw" not in out[2]["svg"] and "#F0A020" not in out[2]["svg"]
    assert len(layers(out[3]["svg"])["l-draw"]) == 1                                # and drawing one does not take them off the real board


def test_the_right_button_on_the_board_draws_and_opens_no_menu():
    src = read_js("core/board-arrows.js")
    assert 'e.pointerType !== "mouse"' in src and "e.button !== 2" in src           # the mouse's right button only
    menu = src[src.index('addEventListener("contextmenu"'):]
    assert "e.preventDefault()" in menu and menu.rstrip().endswith("}, true);")     # heard before the page's own handlers
    assert src.count("ARROW.mine") == 1 and "shiftKey" not in src and "ctrlKey" not in src and "altKey" not in src


def test_the_board_is_drawn_in_layers_with_one_group_per_piece():
    out = ask_page({"boards": [{"fen": START}, {"fen": START, "flip": True}]})["boards"]
    for flip, drawn in enumerate(out):
        parts = layers(drawn["first"])
        pieces = parts["l-pc"].findall("g")
        assert len(pieces) == 32 and len(parts["l-sq"].findall("rect")) == 64
        at = {g.get("data-at"): g for g in pieces}
        assert at["e1"].get("data-p") == "K" and at["d8"].get("data-p") == "q" and at["a2"].get("data-p") == "P"
        corner = "translate(0px,0px)"            # a8 from White's side, h1 from Black's
        assert at["h1" if flip else "a8"].get("style").replace(" ", "").endswith(corner)
        assert at["e1"].find("use").get("class") == "pw" and at["e8"].find("use").get("class") == "pb"
    assert 'data-flip="0"' in out[0]["first"] and 'data-flip="1"' in out[1]["first"]


def test_a_key_move_gets_a_label_a_glow_and_numbered_arrows_once():
    marks = {"tints": {"e4": "rgba(210,69,47,.55)"}, "badge": {"sq": "e4", "kind": "blunder"},
             "callout": {"sq": "e4", "kind": "blunder", "text": "Blunder"},
             "arrows": [{"from": "e7", "to": "e5", "c": "#C8402C", "n": 1}, {"from": "g1", "to": "f3", "c": "#3F7CB8", "n": 2},
                        {"from": "b8", "to": "c6", "c": "#C8402C"}]}
    drawn = ask_page({"boards": [{"fen": fen_after("e4"), "o": marks}]})["boards"][0]
    top = layers(drawn["first"])["l-top"]
    classes = [el.get("class") for el in top]
    assert classes == ["glow new", "callout new", "badge-in new", "arrow new", "arrow new", "arrow new"]      # the label lies under the emblem it slides out of
    label = top.find("g[@class='callout new']")
    assert label.find("text").text == "BLUNDER" and (label.get("data-sq"), label.get("data-kind")) == ("e4", "blunder")
    numbers = [g.find("g[@class='num']") for g in top.findall("g[@class='arrow new']")]
    assert [n.find("text").text if n is not None else None for n in numbers] == ["1", "2", None]
    # drawn again with nothing changed: the marks stay, but nothing pops in a second time and the label is gone
    again = [el.get("class") for el in layers(drawn["again"])["l-top"]]
    assert again == ["badge-in", "arrow", "arrow", "arrow"]


def test_checkmate_tips_the_king_and_crowns_the_winner():
    drawn = ask_page({"boards": [{"fen": fen_after("e4 e5 Qh5 Nc6 Bc4 Nf6 Qxf7"), "o": {"badge": {"sq": "f7", "kind": "mate"}}},
                                 {"fen": fen_after("e4 e5 Qh5 Nc6 Bc4 Nf6")}]})["boards"]
    parts = layers(drawn[0]["first"])
    tipped = [g.get("data-at") for g in parts["l-pc"] if "mated" in g.get("class")]
    assert tipped == ["e8"]
    assert [el.get("class") for el in parts["l-top"]] == ["glow new", "badge-in new", "crown-in new"]
    calm = layers(drawn[1]["first"])
    assert not [g for g in calm["l-pc"] if "mated" in g.get("class")] and len(calm["l-top"]) == 0


def test_the_label_slides_out_to_the_side_that_has_room():
    def label(square, flip=False):
        marks = {"badge": {"sq": square, "kind": "brilliant"}, "callout": {"sq": square, "kind": "brilliant", "text": "Brilliant"}}
        drawn = ask_page({"boards": [{"fen": START, "flip": flip, "o": marks}]})["boards"][0]
        g = layers(drawn["first"])["l-top"].find("g[@class='callout new']")
        rect = g.find("rect")
        return g.get("data-side"), float(rect.get("x")), float(rect.get("x")) + float(rect.get("width")), float(g.get("data-kx"))
    for square, flip in (("e4", False), ("h8", False), ("a1", False), ("b5", False), ("h1", True), ("a8", True), ("d4", True)):
        side, left, right, emblem = label(square, flip)
        assert 0 <= left and right <= 800, (square, flip)              # the pill never leaves the board
        assert left < emblem < right                                   # and always holds the emblem
        assert (side == "l") == (emblem - left > right - emblem)
    assert label("h8")[0] == "l" and label("a1")[0] == "r"


def test_the_squares_a_piece_crosses_and_the_spread_of_the_ring():
    out = ask_page({"between": [[[400, 700], [400, 300]], [[0, 0], [300, 300]], [[700, 0], [500, 200]], [[600, 700], [500, 500]],
                                [[400, 400], [400, 300]], [[400, 400], [400, 400]], [[700, 300], [100, 300]]],
                    "wave": [0, 0.1, 0.25, 0.5, 0.75, 1, -1, 2]})
    assert out["between"] == [[[400, 600], [400, 500], [400, 400]], [[100, 100], [200, 200]], [[600, 100]], [],      # a knight jumps
                              [], [], [[600, 300], [500, 300], [400, 300], [300, 300], [200, 300]]]
    shares = [w[0] for w in out["wave"]]
    assert shares[0] == 0 and shares[5] == 1 and shares[6] == 0 and shares[7] == 1
    assert shares[:6] == sorted(shares[:6]) and shares[1] > 0.15 and shares[3] > 0.7           # fast at first, then slowing
    for p, (share, back) in zip([0, 0.1, 0.25, 0.5, 0.75, 1], out["wave"]):
        assert abs(back - p) < 1e-9                                    # each square's flash is timed with the same curve
    assert out["impactOff"] == ["function", True]                      # stopping when nothing plays is harmless


# ---------- the picture for sharing ----------

@pytest.fixture(scope="module")
def cards():
    return ask_page({"cards": [
        {"pgn": OPERA, "color": "white", "ply": 31, "opp": "D<b>&amp;C", "opening": "Philidor Defence", "result": "win", "user": "morphy"},
        {"pgn": SCHOLAR, "color": "black", "ply": 7, "opp": "x" * 40, "opening": "", "result": "loss", "board": "slate", "fun": True},
        {"pgn": OPERA, "color": "black", "ply": 0, "opp": "Morphy", "opening": "Philidor Defence", "result": "loss"}]})["cards"]


def test_the_share_card_is_a_picture_that_stands_on_its_own(cards):
    for card in cards:
        for svg in (card["move"], card["game"]):
            root = ET.fromstring(svg)                     # as an image it must be well-formed, or nothing is drawn
            assert root.tag == "{http://www.w3.org/2000/svg}svg"
            assert (root.get("width"), root.get("height"), root.get("viewBox")) == ("1080", "1350", "0 0 1080 1350")
            # the page's styles do not reach inside a picture: every colour variable it uses is set in the picture itself
            used = set(re.findall(r"var\(--([a-z-]+)", svg))
            assert used and used <= set(re.findall(r"--([a-z-]+):", svg))
            assert sorted(re.findall(r'<symbol id="pc-([a-z])"', svg)) == sorted("pnbrqk")
            assert svg.count('class="pc') == len(re.findall(r'<use href="#pc-', svg)) > 2
            assert "href=\"http" not in svg and "<image" not in svg and "<script" not in svg       # nothing fetched, nothing run
            assert " new\"" not in svg                    # nothing waits for an animation that a picture never plays
            assert "Chess analysis" in svg


def test_the_share_card_names_the_players_and_the_result(cards):
    first, second, third = cards
    assert "morphy – D&lt;b&gt;&amp;amp;C" in first["game"] and "<b>" not in first["game"]
    assert ">Won<" in first["game"] and ">Lost<" in second["game"]
    assert "Philidor Defence" in first["game"]
    assert "x" * 40 not in second["game"] and "x" * 17 + "…" in second["game"]        # a long name is cut, not left to run off the card
    assert "You" in second["game"]                         # no username stored: the card says You
    assert "--maple:#AEB9C2" in second["game"] and "--maple:#E8D5B0" in first["game"]  # the board theme in use


def test_the_move_card_shows_the_move_and_the_game_card_the_final_position(cards):
    first, second, third = cards
    assert "16. Qb8+" in first["move"] and "16. Qb8+" not in first["game"]
    board = chess.Board()
    for san in [t for t in OPERA.split() if not t.endswith(".")][:31]:
        board.push_san(san)
    assert first["move"].count('class="pc') == len(board.piece_map())    # the position after 16. Qb8+
    assert 'class="pc mated"' in first["game"] and "crown-in" in first["game"]
    assert "%<tspan" in first["game"]                                   # both accuracies
    # the mating move, with the fun label switched on
    assert second["cls"] == "mate" and "4. Qxf7#" in second["move"] and "LIGHTS OUT" in second["move"] and "Checkmate" in second["move"]
    # at the start of a game there is no move to show: both cards are the whole game
    assert third["cls"] == "" and "callout" not in third["move"]


def test_a_screen_without_a_board_does_not_keep_the_board_layout():
    # A board screen marks the page "split": on a computer that leaves room on the left for the board.
    # Every other screen has to take the mark off again, or it is drawn squeezed into the right-hand side.
    src = page()
    fills = [m.start() for m in re.finditer(r"view\.innerHTML\s*=", src)]
    assert len(fills) >= 10
    for at in fills:
        assert 'view.className = "view";' in src[at - 60:at], src[at:at + 80]

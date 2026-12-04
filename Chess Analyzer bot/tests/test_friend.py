"""Play a friend (js/pages/friend.js): the rules two browsers follow when they play a game over a connection.

The page's own code runs under Node (tests/app_logic.js). A host and a guest each hold a copy of the game and
are joined by a wire that hands what one sends to the other; nothing here touches a network.
"""
from test_app_logic import ask_page


def play(**job):
    return ask_page({"friend": [job]})["friend"][0]


def by(side, *moves):
    return [{"by": side, "move": m} for m in moves]


def turns(moves, first="host"):
    """The moves of a game, played in turn, the first by `first`."""
    other = "guest" if first == "host" else "host"
    return [{"by": first if i % 2 == 0 else other, "move": m} for i, m in enumerate(moves)]


def test_the_guest_gets_the_other_colour_and_both_boards_follow_the_moves():
    got = play(color="white", min=5, guest="anna_k", steps=turns(["e4", "e5", "Nf3", "Nc6"]))
    assert got["host"]["color"] == "white" and got["guest"]["color"] == "black"
    assert got["host"]["moves"] == got["guest"]["moves"] == ["e4", "e5", "Nf3", "Nc6"]
    assert got["host"]["status"] == got["guest"]["status"] == "playing"
    assert got["host"]["them"] == "anna_k" and all(got["oks"])

    black = play(color="black", min=0, steps=turns(["d4", "d5"], first="guest"))
    assert black["host"]["color"] == "black" and black["guest"]["color"] == "white" and black["guest"]["moves"] == ["d4", "d5"]


def test_a_player_cannot_move_out_of_turn_or_against_the_rules():
    got = play(color="white", min=0, steps=by("guest", "e5") + by("host", "e5", "e4", "d4") + by("guest", "Ke7"))
    assert got["oks"] == [False, False, True, False, False]
    assert got["host"]["moves"] == got["guest"]["moves"] == ["e4"]


def test_what_arrives_is_checked_like_a_strangers():
    bad = [{"t": "move", "n": 1, "san": "e5"},                  # not a legal first move
           {"t": "move", "n": 7, "san": "e4"},                  # the wrong move number
           {"t": "move", "n": 1, "san": "e4" * 40},             # not a move at all
           {"t": "move", "n": 1}, {"t": 5}, "e4", None, {"t": "resign", "extra": [1] * 50},
           {"t": "start", "n": 1, "color": "white", "min": 0, "moves": ["e4"]}]      # only a guest takes a game from the other side
    got = play(color="black", min=0, steps=[{"by": "host", "raw": m} for m in bad[:7]] + [{"by": "host", "raw": bad[8]}])
    assert got["host"]["moves"] == [] and got["host"]["status"] == "playing" and got["host"]["color"] == "black"
    # a name is cut to plain characters before it is shown
    named = play(color="white", min=0, guest='<img src=x onerror=alert(1)> "bob"', steps=[])
    assert named["host"]["them"] == "img srcx onerroralert1 bob"
    # the host's game replaces the guest's only when it is a real game
    for moves in (["e4", "e4"], ["zz"], "e4", [1, 2]):
        took = play(color="white", min=0, steps=by("host", "e4") + [{"by": "guest", "raw": {"t": "start", "n": 1, "color": "white", "min": 0, "moves": moves}}])
        assert took["guest"]["moves"] == ["e4"], moves


def test_checkmate_ends_the_game_for_both():
    got = play(color="white", min=3, steps=turns(["f3", "e5", "g4", "Qh4#"]))
    assert (got["host"]["status"], got["host"]["result"], got["host"]["how"]) == ("over", "loss", "by checkmate")
    assert (got["guest"]["status"], got["guest"]["result"]) == ("over", "win")
    after = play(color="white", min=3, steps=turns(["f3", "e5", "g4", "Qh4#"]) + by("host", "a3"))
    assert after["oks"][-1] is False and len(after["host"]["moves"]) == 4


def test_resigning_and_a_draw_by_agreement():
    gone = play(color="white", min=0, steps=turns(["e4", "e5"]) + [{"by": "guest", "do": "resign"}])
    assert (gone["guest"]["result"], gone["host"]["result"], gone["host"]["how"]) == ("loss", "win", "by resignation")

    drawn = play(color="white", min=0, steps=turns(["e4", "e5"]) + [{"by": "host", "do": "offer"}, {"by": "guest", "do": "yes"}])
    assert drawn["host"]["result"] == drawn["guest"]["result"] == "draw" and drawn["host"]["how"] == "by agreement"

    said_no = play(color="white", min=0, steps=turns(["e4", "e5"]) + [{"by": "host", "do": "offer"}, {"by": "guest", "do": "no"}])
    assert said_no["host"]["status"] == "playing" and said_no["host"]["offer"] == said_no["guest"]["offer"] == ""

    played_on = play(color="white", min=0, steps=turns(["e4"]) + [{"by": "host", "do": "offer"}] + by("guest", "e5"))
    assert played_on["host"]["offer"] == played_on["guest"]["offer"] == "" and played_on["host"]["status"] == "playing"

    # a "yes" nobody asked for does not end the game
    forged = play(color="white", min=0, steps=turns(["e4", "e5"]) + [{"by": "host", "raw": {"t": "draw", "a": "yes"}}])
    assert forged["host"]["status"] == "playing"


def test_the_clock_runs_for_the_side_to_move_once_both_have_moved():
    got = play(color="white", min=5, steps=[{"by": "host", "move": "e4", "wait": 30000}, {"by": "guest", "move": "e5", "wait": 20000},
                                             {"by": "host", "move": "Nf3", "wait": 7000}, {"by": "guest", "move": "Nc6", "wait": 4000}])
    full = 5 * 60000
    # the first move of each side is free; after that each move costs the time it took
    assert got["host"]["clock"] == got["guest"]["clock"] == {"w": full - 7000, "b": full - 4000}

    # a side cannot report more time than the other measured, and the time it reports is used when it is less
    lied = play(color="white", min=5, steps=turns(["e4", "e5"]) + [{"by": "guest", "raw": {"t": "move", "n": 3, "san": "Nf3", "left": 10 ** 9}, "wait": 5000}])
    # (this side measured 5 s; a couple of seconds are allowed for the way the move took)
    assert lied["guest"]["clock"]["w"] == full - 3000
    less = play(color="white", min=5, steps=turns(["e4", "e5"]) + [{"by": "guest", "raw": {"t": "move", "n": 3, "san": "Nf3", "left": 1000}, "wait": 5000}])
    assert less["guest"]["clock"]["w"] == 1000


def test_running_out_of_time_loses():
    flagged = play(color="white", min=3, steps=turns(["e4", "e5"]) + [{"by": "host", "raw": {"t": "flag"}}])
    assert (flagged["host"]["result"], flagged["host"]["how"]) == ("win", "on time")
    # a claim is believed only when this side's own clock agrees
    early = play(color="white", min=3, steps=turns(["e4", "e5"]) + [{"by": "host", "raw": {"t": "claim"}, "wait": 5000}])
    assert early["host"]["status"] == "playing"
    late = play(color="white", min=3, steps=turns(["e4", "e5"]) + [{"by": "host", "raw": {"t": "claim"}, "wait": 3 * 60000}])
    assert (late["host"]["status"], late["host"]["result"], late["host"]["how"]) == ("over", "loss", "on time")
    # with no clock, nobody can be flagged
    none = play(color="white", min=0, steps=turns(["e4", "e5"]) + [{"by": "host", "raw": {"t": "flag"}}])
    assert none["host"]["status"] == "playing"


def test_a_rematch_swaps_the_colours_and_needs_both_players():
    over = turns(["f3", "e5", "g4", "Qh4#"])
    one = play(color="white", min=3, steps=over + [{"by": "guest", "do": "rematch"}])
    assert one["host"]["status"] == "over" and one["host"]["again"] == "theirs" and one["guest"]["again"] == "mine"
    for first, second in (("guest", "host"), ("host", "guest")):
        both = play(color="white", min=3, steps=over + [{"by": first, "do": "rematch"}, {"by": second, "do": "rematch"}])
        assert both["host"]["status"] == both["guest"]["status"] == "playing", first
        assert (both["host"]["color"], both["guest"]["color"], both["host"]["n"], both["guest"]["n"]) == ("black", "white", 2, 2)
        assert both["host"]["moves"] == both["guest"]["moves"] == [] and both["guest"]["clock"] == {"w": 180000, "b": 180000}
    # asking twice from one side starts nothing
    twice = play(color="white", min=3, steps=over + [{"by": "guest", "do": "rematch"}, {"by": "guest", "do": "rematch"}])
    assert twice["host"]["status"] == "over"


def test_a_move_lost_on_the_way_is_put_right_when_the_connection_returns():
    # messages on the wire: 1 hello, 2 start, 3 the host's e4, 4 the guest's e5, which is lost
    got = play(color="white", min=0, cut=[4], steps=turns(["e4", "e5"]) + [{"resync": True}])
    assert got["host"]["moves"] == got["guest"]["moves"] == ["e4", "e5"]
    # the host's move is lost: the guest takes the host's game
    lost = play(color="white", min=0, cut=[3], steps=by("host", "e4") + [{"resync": True}])
    assert lost["guest"]["moves"] == ["e4"]


def test_only_the_first_guest_keeps_the_seat():
    got = play(color="white", min=0, guest="anna_k", steps=turns(["e4"]) + [{"hello": "mallory", "k": "another-seat"}])
    assert got["host"]["them"] == "anna_k"
    same = play(color="white", min=0, guest="anna_k", steps=turns(["e4"]) + [{"hello": "anna_again", "k": "seat-1"}])
    assert same["host"]["them"] == "anna_again" and same["guest"]["moves"] == ["e4"]


def test_the_clocks_stand_still_while_the_two_are_not_connected():
    full = 3 * 60000
    got = play(color="white", min=3, steps=turns(["e4", "e5"]) + [{"drop": True, "wait": 4000}, {"by": "host", "hello": "anna_k", "k": "seat-1", "wait": 500000}])
    # White thought for 4 s before the connection went; the eight minutes after that cost nobody anything
    assert got["host"]["status"] == got["guest"]["status"] == "playing"
    assert got["host"]["left"] == got["guest"]["left"] == {"w": full - 4000, "b": full}
    assert got["host"]["away"] is False and got["guest"]["away"] is False


def test_a_friend_who_stays_away_can_be_counted_out():
    soon = play(color="white", min=3, steps=turns(["e4", "e5"]) + [{"drop": True}, {"by": "guest", "do": "claim", "wait": 20000}])
    assert soon["guest"]["status"] == "playing"
    # only a friend who is away: with the connection standing nothing can be claimed
    there = play(color="white", min=3, steps=turns(["e4", "e5"]) + [{"by": "guest", "do": "claim", "wait": 90000}])
    assert there["guest"]["status"] == "playing"
    late = [{"drop": True}, {"by": "guest", "do": "claim", "wait": 61000}]
    got = play(color="white", min=3, steps=turns(["e4", "e5"]) + late)
    assert (got["guest"]["status"], got["guest"]["result"], got["guest"]["how"]) == ("over", "win", "because the other player left")
    # the host comes back: it hears that the game was claimed, and agrees because it knows how long it was gone
    back = play(color="white", min=3, steps=turns(["e4", "e5"]) + late + [{"hello": "anna_k", "k": "seat-1"}])
    assert (back["host"]["status"], back["host"]["result"], back["host"]["how"]) == ("over", "loss", "because the other player left")
    assert back["guest"]["result"] == "win"
    # a guest that says so without the host having been away is not believed
    forged = play(color="white", min=3, steps=turns(["e4", "e5"]) + [{"by": "host", "raw": {"t": "gone"}}])
    assert forged["host"]["status"] == "playing"


def test_time_running_out_against_a_bare_king_is_a_draw():
    bare = ask_page({"friendBare": ["4k3/8/8/8/8/8/8/3QK3 w - - 0 1", "4k3/8/8/8/8/8/8/4KB2 w - - 0 1", "4kn2/8/8/8/8/8/P7/4KBN1 w - - 0 1",
                                    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"]})["friendBare"]
    assert bare == [[False, True], [True, True], [False, True], [False, False]]


def test_draw_offers_belong_to_one_position():
    start = turns(["e4", "e5"])
    # both ask at once: that is an agreement, and both see a draw
    # (the guest's offer, the 5th message on the wire, is still on its way when the host asks too)
    both = play(color="white", min=0, cut=[5], steps=start + [{"by": "guest", "do": "offer"}, {"by": "host", "do": "offer"}])
    assert both["guest"]["result"] == both["host"]["result"] == "draw" and both["host"]["how"] == "by agreement"
    # an offer made for an earlier position is not on the table any more
    stale = play(color="white", min=0, steps=start + [{"by": "guest", "raw": {"t": "draw", "a": "offer", "n": 1}}])
    assert stale["guest"]["offer"] == ""
    # too early in the game, and once declined it cannot be pressed again in the same position
    early = play(color="white", min=0, steps=turns(["e4"]) + [{"by": "guest", "raw": {"t": "draw", "a": "offer", "n": 1}}])
    assert early["guest"]["offer"] == ""
    again = play(color="white", min=0, steps=start + [{"by": "host", "do": "offer"}, {"by": "guest", "do": "no"}, {"by": "host", "do": "offer"}])
    assert again["guest"]["offer"] == "" and again["host"]["status"] == "playing"
    # a yes for another position ends nothing
    late = play(color="white", min=0, steps=start + [{"by": "host", "do": "offer"}, {"by": "host", "raw": {"t": "draw", "a": "yes", "n": 1}}])
    assert late["host"]["status"] == "playing"


def test_the_guest_takes_the_running_game_only_from_itself():
    start = turns(["e4", "e5", "Nf3"])
    def sent(**m):
        base = {"t": "start", "n": 1, "color": "white", "min": 3, "name": "host", "moves": ["e4", "e5", "Nf3"], "clock": {"w": 180000, "b": 180000}, "over": None}
        base.update(m)
        return play(color="white", min=3, steps=start + [{"by": "guest", "raw": base}])["guest"]
    assert sent()["error"] == "" and sent()["status"] == "playing"
    # other moves, a move of the guest's taken back for it, two moves at once, the colours turned round
    for moves in (["d4", "e5", "Nf3"], ["e4", "e5"], ["e4", "e5", "Nf3", "Nc6", "Bc4"], ["e4", "e5", "Nf3", "Nc6"]):
        got = sent(moves=moves)
        assert got["moves"] == ["e4", "e5", "Nf3"] and got["error"], moves
    assert sent(color="black")["error"] and sent(min=5)["error"]
    # endings the board does not show: a win the guest did not see, a reason nobody knows
    assert sent(over={"r": "win", "how": "by checkmate"})["status"] == "playing"
    assert sent(over={"r": "win", "how": "by resignation"})["status"] == "playing"
    assert sent(over={"r": "win", "how": "on time"})["status"] == "playing"
    assert sent(over={"r": "draw", "how": "by agreement"})["status"] == "playing"
    assert sent(over={"r": "win", "how": "<b>because</b>"})["status"] == "playing"
    # the host giving up is always believed
    lost = sent(over={"r": "loss", "how": "by resignation"})
    assert (lost["status"], lost["result"], lost["how"]) == ("over", "win", "by resignation")
    # the clocks: the host cannot have more than the guest counted, nor take the guest's time away
    clock = sent(clock={"w": 10 ** 9, "b": 0})
    assert clock["status"] == "playing" and clock["clock"]["b"] >= 160000 and clock["clock"]["w"] <= 180000


def test_an_ending_the_host_did_not_hear_is_said_again():
    # the guest resigns while its message is lost (the 6th on the wire); when the host next speaks, it is told
    steps = turns(["e4", "e5"]) + [{"by": "guest", "do": "resign"}, {"back": True}]
    got = play(color="white", min=0, cut=[5], steps=steps)
    assert got["guest"]["result"] == "loss" and (got["host"]["status"], got["host"]["result"], got["host"]["how"]) == ("over", "win", "by resignation")


def test_a_move_set_in_advance_is_played_when_the_friends_move_arrives():
    start = turns(["e4", "e5"])
    got = play(color="white", min=3, steps=start + [{"by": "guest", "pre": {"from": "b8", "to": "c6"}}, {"by": "host", "move": "Nf3", "wait": 9000}])
    assert got["host"]["moves"] == got["guest"]["moves"] == ["e4", "e5", "Nf3", "Nc6"]
    assert got["guest"]["pre"] is None and got["guest"]["clock"]["b"] == 180000          # it cost no time
    # a move that is no longer possible is forgotten, and the game waits for the player
    gone = play(color="white", min=0, steps=start + [{"by": "guest", "pre": {"from": "a8", "to": "a5"}}, {"by": "host", "move": "Nf3"}])
    assert gone["guest"]["moves"] == ["e4", "e5", "Nf3"] and gone["guest"]["pre"] is None and gone["guest"]["status"] == "playing"
    # the player's own move, or the end of the game, takes it back
    own = play(color="white", min=0, steps=turns(["e4"]) + [{"by": "guest", "pre": {"from": "b8", "to": "c6"}}, {"by": "guest", "move": "e5"}])
    assert own["guest"]["pre"] is None
    over = play(color="white", min=0, steps=start + [{"by": "guest", "pre": {"from": "b8", "to": "c6"}}, {"by": "host", "do": "resign"}])
    assert over["guest"]["pre"] is None and over["guest"]["result"] == "win"

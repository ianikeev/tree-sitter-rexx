# SPDX-License-Identifier: GPL-3.0-or-later
"""Go-to-definition over routines, methods, attributes and labels."""

from __future__ import annotations

from rexx_lsp.analysis import definitions_at, word_at

from conftest import CLIENT_TEXT


def test_word_at_simple_name():
    text = "  call foo\n"
    assert word_at(text, (0, 7)) == "foo"


def test_word_at_compound_variable():
    text = "  x = queue.pfx.1\n"
    assert word_at(text, (0, 9)) == "queue.pfx.1"


def test_word_at_out_of_range():
    assert word_at("say 1\n", (5, 0)) == ""


def test_definition_of_routine(parse):
    tree = parse(CLIENT_TEXT)
    locs = definitions_at(tree, CLIENT_TEXT, "foo", "file:///a.rex")
    assert len(locs) == 1
    assert locs[0].uri == "file:///a.rex"
    # the definition line contains ::routine FOO (line 11, 0-based)
    assert locs[0].range.start.line == 11


def test_definition_of_label(parse):
    tree = parse(CLIENT_TEXT)
    locs = definitions_at(tree, CLIENT_TEXT, "outer", "file:///a.rex")
    assert len(locs) == 1


def test_definition_of_method_via_message_send(parse):
    tree = parse(CLIENT_TEXT)
    locs = definitions_at(tree, CLIENT_TEXT, "init", "file:///a.rex")
    assert len(locs) == 1


def test_definition_is_case_insensitive(parse):
    tree = parse(CLIENT_TEXT)
    assert definitions_at(tree, CLIENT_TEXT, "FOO", "file:///a.rex")
    assert definitions_at(tree, CLIENT_TEXT, "fOo", "file:///a.rex")


def test_unknown_word_yields_nothing(parse):
    tree = parse(CLIENT_TEXT)
    assert definitions_at(tree, CLIENT_TEXT, "nosuchword", "file:///a.rex") == []

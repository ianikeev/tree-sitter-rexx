# SPDX-License-Identifier: GPL-3.0-or-later
"""Document-symbol outline for ooRexx directives and labels."""

from __future__ import annotations

from lsprotocol import types as t

from rexx_lsp.analysis import document_symbols

from conftest import OO_SAMPLE


def _flat(symbols):
    for sym in symbols:
        yield sym
        yield from _flat(sym.children or [])


def test_outline_names_and_kinds(parse):
    tree = parse(OO_SAMPLE)
    syms = document_symbols(tree, OO_SAMPLE)

    names = {s.name: s for s in _flat(syms)}
    assert names["Account"].kind == t.SymbolKind.Class
    assert names["init"].kind == t.SymbolKind.Method
    assert names["deposit"].kind == t.SymbolKind.Method
    assert names["balance"].kind == t.SymbolKind.Property
    assert names["limit"].kind == t.SymbolKind.Constant
    assert names["helper"].kind == t.SymbolKind.Function
    assert names["FOO"].kind == t.SymbolKind.Function
    assert names["outer"].kind == t.SymbolKind.Key


def test_methods_nest_inside_class(parse):
    tree = parse(OO_SAMPLE)
    syms = document_symbols(tree, OO_SAMPLE)

    top_names = [s.name for s in syms]
    # helper/FOO/outer stay top-level; the class holds its members
    assert "Account" in top_names
    assert "helper" in top_names
    assert "init" not in top_names

    account = next(s for s in syms if s.name == "Account")
    children = [s.name for s in account.children]
    assert children == ["init", "deposit", "balance", "limit"]


def test_label_nests_in_routine(parse):
    tree = parse(OO_SAMPLE)
    syms = document_symbols(tree, OO_SAMPLE)

    foo = next(s for s in syms if s.name == "FOO")
    assert [s.name for s in foo.children] == ["outer"]


def test_class_name_quotes_stripped(parse):
    tree = parse(OO_SAMPLE)
    syms = document_symbols(tree, OO_SAMPLE)
    assert syms[0].name == "Account"


def test_selection_range_is_name_node(parse):
    tree = parse(OO_SAMPLE)
    syms = document_symbols(tree, OO_SAMPLE)
    first = syms[0]
    # selection must sit inside the full range and start on the name
    assert first.selection_range.start.line == first.range.start.line
    assert first.selection_range.end.line <= first.range.end.line

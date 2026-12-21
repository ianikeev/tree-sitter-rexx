# SPDX-License-Identifier: GPL-3.0-or-later
"""The grammar must load and parse both dialects."""

from __future__ import annotations


def test_language_loads(language):
    assert language is not None
    assert "rexx" in str(language)


def test_parse_classic(parse):
    tree = parse("say 'hello'\n")
    assert tree.root_node.type == "program"
    assert tree.root_node.has_error is False


def test_parse_oo_directives(parse):
    tree = parse('::class "Account" public\n::method init\nreturn\n')
    types_ = [c.type for c in tree.root_node.named_children]
    assert "class_directive" in types_
    assert "method_directive" in types_


def test_grammar_uses_same_library(language):
    """Loading twice returns the same language object (ctypes caches)."""
    from rexx_lsp.grammar import load_language

    assert load_language() is language

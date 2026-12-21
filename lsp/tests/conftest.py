# SPDX-License-Identifier: GPL-3.0-or-later
"""Shared fixtures: one compiled grammar, one parser, per test session."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

LSP_DIR = Path(__file__).resolve().parents[1]
if str(LSP_DIR) not in sys.path:
    sys.path.insert(0, str(LSP_DIR))

from rexx_lsp import grammar as grammar_mod  # noqa: E402


@pytest.fixture(scope="session")
def language():
    return grammar_mod.load_language()


@pytest.fixture(scope="session")
def parse(language):
    parser = Parser_(language)

    def _parse(text: str):
        return parser.parse(text.encode("utf-8"))

    return _parse


class Parser_:
    def __init__(self, language):
        from tree_sitter import Parser

        self._parser = Parser(language)

    def parse(self, data):
        return self._parser.parse(data)


#: a classic Rexx program both Regina and the grammar accept
CLEAN_CLASSIC = "say 'Hello, world!'\ndo i = 1 to 3\n  say i\nend\n"

#: an ooRexx class used by the symbol and definition tests
OO_SAMPLE = """::class "Account" public
::method init
  expose balance
  balance = 0
::method deposit
  use arg amount
  balance = balance + amount
::attribute balance get private
::constant limit 1000
::routine helper public
  return 1
::routine FOO
  outer:
  return 1
"""

#: OO_SAMPLE plus a caller that navigates to routines, labels and methods
CLIENT_TEXT = OO_SAMPLE + (
    "\n::routine CALLER\n  call foo\n  signal outer\n"
    "  b = .account~init\n"
)

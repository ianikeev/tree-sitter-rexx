# SPDX-License-Identifier: GPL-3.0-or-later
"""
server.py — pygls wiring for rexx-lsp.

The server keeps one parse tree per open document.  Diagnostics are
published on open/change/save; the optional Regina pass runs only on
save (it is two orders of magnitude slower than the incremental
tree-sitter parse, and it never fires for ooRexx files, which Regina
cannot parse anyway).
"""

from __future__ import annotations

import logging

from lsprotocol import types
from pygls.lsp.server import LanguageServer
from tree_sitter import Language, Parser, Tree

from rexx_lsp import analysis, regina
from rexx_lsp.grammar import load_language

logger = logging.getLogger(__name__)

DIAG_SOURCE = "rexx-lsp"


class _DocState:
    """Parse tree + source snapshot for one open document."""

    __slots__ = ("tree", "text")

    def __init__(self, tree: Tree, text: str) -> None:
        self.tree = tree
        self.text = text


def create_server(
    regina_check: bool = False,
    regina_path: str = "regina",
    language: Language | None = None,
) -> LanguageServer:
    """Build the server instance (dependency-injected for tests)."""
    if language is None:
        language = load_language()
    parser = Parser(language)

    state: dict[str, _DocState] = {}
    server = LanguageServer("rexx-lsp", __import__("rexx_lsp").__version__)

    # ---------------------------------------------------------- helpers

    def parse_doc(ls: LanguageServer, uri: str) -> _DocState | None:
        doc = ls.workspace.get_text_document(uri)
        text = doc.source
        tree = parser.parse(text.encode("utf-8"))
        st = _DocState(tree, text)
        state[uri] = st
        return st

    def publish(ls: LanguageServer, uri: str, diags: list) -> None:
        ls.text_document_publish_diagnostics(
            types.PublishDiagnosticsParams(uri=uri, diagnostics=diags)
        )

    def publish_full(ls: LanguageServer, uri: str, st: _DocState) -> None:
        publish(ls, uri, analysis.collect_diagnostics(st.tree, st.text))

    # ----------------------------------------------------- notifications

    @server.feature(types.TEXT_DOCUMENT_DID_OPEN)
    def did_open(ls: LanguageServer, params: types.DidOpenTextDocumentParams):
        publish_full(ls, params.text_document.uri, parse_doc(ls, params.text_document.uri))

    @server.feature(types.TEXT_DOCUMENT_DID_CHANGE)
    def did_change(ls: LanguageServer,
                   params: types.DidChangeTextDocumentParams):
        publish_full(ls, params.text_document.uri, parse_doc(ls, params.text_document.uri))

    @server.feature(types.TEXT_DOCUMENT_DID_SAVE)
    def did_save(ls: LanguageServer, params: types.DidSaveTextDocumentParams):
        uri = params.text_document.uri
        st = parse_doc(ls, uri)
        diags = analysis.collect_diagnostics(st.tree, st.text)
        if regina_check:
            interpreter_diags = regina.run_check(st.text, regina_path)
            for line_no, message in interpreter_diags:
                diags.append(types.Diagnostic(
                    range=analysis._Lines(st.text).line_range(line_no),
                    message=message,
                    severity=types.DiagnosticSeverity.Error,
                    source="regina",
                ))
        publish(ls, uri, diags)

    @server.feature(types.TEXT_DOCUMENT_DID_CLOSE)
    def did_close(ls: LanguageServer,
                  params: types.DidCloseTextDocumentParams):
        uri = params.text_document.uri
        state.pop(uri, None)
        publish(ls, uri, [])  # clear stale squiggles

    # --------------------------------------------------------- requests

    @server.feature(types.TEXT_DOCUMENT_DOCUMENT_SYMBOL)
    def document_symbols(ls: LanguageServer,
                         params: types.DocumentSymbolParams):
        uri = params.text_document.uri
        st = state.get(uri) or parse_doc(ls, uri)
        return analysis.document_symbols(st.tree, st.text)

    @server.feature(types.TEXT_DOCUMENT_DEFINITION)
    def definition(ls: LanguageServer, params: types.DefinitionParams):
        uri = params.text_document.uri
        st = state.get(uri) or parse_doc(ls, uri)
        point = _point_from_position(st.text, ls, params.position)
        word = analysis.word_at(st.text, point)
        return analysis.definitions_at(st.tree, st.text, word, uri)

    return server


def _point_from_position(
    text: str,
    ls: LanguageServer,
    position: types.Position,
) -> tuple[int, int]:
    """LSP position (utf-16 units) -> (row, char col) for analysis."""
    lines = text.split("\n")
    row = min(max(0, position.line), len(lines) - 1)
    line = lines[row]
    col = _utf16_to_char(line, position.character)
    return row, col


def _utf16_to_char(line: str, units: int) -> int:
    n = 0
    for index, ch in enumerate(line):
        if n >= units:
            return index
        n += 2 if ord(ch) > 0xFFFF else 1
    return len(line)

# SPDX-License-Identifier: GPL-3.0-or-later
"""
analysis.py — pure functions over a parsed Rexx/ooRexx document.

Everything here takes a tree-sitter tree plus the source text and
returns plain data (or lsprotocol values); nothing in this module
talks to the editor.  That keeps the logic unit-testable without an
LSP round trip.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from lsprotocol import types
from tree_sitter import Node, Tree

# node type -> (SymbolKind, human label)
SYMBOL_KINDS: dict[str, tuple[types.SymbolKind, str]] = {
    "class_directive": (types.SymbolKind.Class, "class"),
    "method_directive": (types.SymbolKind.Method, "method"),
    "routine_directive": (types.SymbolKind.Function, "routine"),
    "attribute_directive": (types.SymbolKind.Property, "attribute"),
    "constant_directive": (types.SymbolKind.Constant, "constant"),
    "label": (types.SymbolKind.Key, "label"),
}

# Directives whose definitions may be navigated to.
DEFINABLE: tuple[str, ...] = (
    "class_directive",
    "method_directive",
    "routine_directive",
    "attribute_directive",
    "constant_directive",
    "label",
)

MAX_SNIPPET = 24


# ---------------------------------------------------------------- points


def _byte_col_to_utf16(line: str, byte_col: int) -> int:
    """Convert a tree-sitter byte column into an LSP utf-16 character."""
    raw = line.encode("utf-8")[:byte_col]
    chars = raw.decode("utf-8", errors="replace")
    return len(chars.encode("utf-16-le")) // 2


@dataclass(frozen=True)
class _Lines:
    """Line table for point -> Position conversion."""

    text: str
    lines: list[str] = field(init=False)

    def __post_init__(self) -> None:
        object.__setattr__(self, "lines", self.text.split("\n"))

    def position(self, point: tuple[int, int]) -> types.Position:
        row, col = point
        row = max(0, min(row, len(self.lines) - 1))
        line = self.lines[row] if self.lines else ""
        return types.Position(
            line=row, character=_byte_col_to_utf16(line, col)
        )

    def range(
        self, start: tuple[int, int], end: tuple[int, int]
    ) -> types.Range:
        return types.Range(
            start=self.position(start), end=self.position(end)
        )

    def line_range(self, line: int) -> types.Range:
        """Full-width range for a 1-based interpreter line number."""
        row = max(0, min(line - 1, len(self.lines) - 1))
        return types.Range(
            start=types.Position(line=row, character=0),
            end=types.Position(line=row,
                               character=len(self.lines[row]) if self.lines else 0),
        )


# ------------------------------------------------------------ diagnostics


def collect_diagnostics(tree: Tree, text: str) -> list[types.Diagnostic]:
    """Turn tree-sitter ERROR/MISSING nodes into LSP diagnostics."""
    lines = _Lines(text)
    diags: list[types.Diagnostic] = []

    def visit(node: Node) -> None:
        for child in node.children:
            if child.type == "ERROR":
                snippet = _snippet(child, text)
                message = "syntax error" + (f" near {snippet}" if snippet else "")
                diags.append(types.Diagnostic(
                    range=lines.range(
                        (child.start_point.row, child.start_point.column),
                        (child.end_point.row, child.end_point.column),
                    ),
                    message=message,
                    severity=types.DiagnosticSeverity.Error,
                    source="rexx-lsp",
                ))
            elif child.is_missing:
                diags.append(types.Diagnostic(
                    range=lines.range(
                        (child.start_point.row, child.start_point.column),
                        (child.end_point.row, child.end_point.column),
                    ),
                    message=f"missing '{child.type}'",
                    severity=types.DiagnosticSeverity.Error,
                    source="rexx-lsp",
                ))
            visit(child)

    visit(tree.root_node)
    diags.sort(key=lambda d: (d.range.start.line, d.range.start.character))
    return diags


def _snippet(node: Node, text: str) -> str:
    raw = text[node.start_byte:node.end_byte].strip()
    raw = raw[:MAX_SNIPPET] + ("..." if len(raw) > MAX_SNIPPET else "")
    return f"'{raw}'" if raw else ""


# ---------------------------------------------------------------- symbols


def _node_text(node: Node, text: str) -> str:
    return text[node.start_byte:node.end_byte]


def _directive_name(node: Node, text: str) -> str | None:
    """The value of the `name` field of a directive, quotes stripped."""
    name_node = node.child_by_field_name("name")
    if name_node is None:
        return None
    raw = _node_text(name_node, text)
    if name_node.type == "string" and len(raw) >= 2 and raw[0] == raw[-1] \
            and raw[0] in "'\"":
        raw = raw[1:-1]
    return raw or None


def document_symbols(tree: Tree, text: str) -> list[types.DocumentSymbol]:
    """Build a document-symbol outline.

    ooRexx directive bodies are flat in the parse tree (the clauses of
    a ::METHOD are siblings of the directive), so nesting is
    reconstructed by order: every ::METHOD/::ATTRIBUTE/::CONSTANT
    after a ::CLASS belongs to it, labels belong to the innermost
    open method/routine.
    """
    lines = _Lines(text)
    top: list[types.DocumentSymbol] = []
    current_class: _SymBox | None = None
    current_body: _SymBox | None = None

    for node in tree.root_node.named_children:
        info = SYMBOL_KINDS.get(node.type)
        if info is None:
            continue
        kind, label = info
        name = _directive_name(node, text)
        if not name:
            continue
        name_node = node.child_by_field_name("name")
        sym = types.DocumentSymbol(
            name=name,
            detail=label,
            kind=kind,
            range=lines.range(
                (node.start_point.row, node.start_point.column),
                (node.end_point.row, node.end_point.column),
            ),
            selection_range=lines.range(
                (name_node.start_point.row, name_node.start_point.column),
                (name_node.end_point.row, name_node.end_point.column),
            ),
            children=[],
        )

        if node.type == "class_directive":
            top.append(sym)
            current_class = _SymBox(sym)
            current_body = None
        elif node.type in ("method_directive",):
            # ooRexx: a ::METHOD after ::CLASS belongs to the class
            _add(top, current_class, sym)
            current_body = _SymBox(sym)
        elif node.type == "routine_directive":
            # ::ROUTINE is a file-level routine, never a class member
            top.append(sym)
            current_body = _SymBox(sym)
        elif node.type == "label":
            if current_body is not None:
                current_body.sym.children.append(sym)
            elif current_class is not None:
                current_class.sym.children.append(sym)
            else:
                top.append(sym)
        else:  # attribute, constant
            _add(top, current_class, sym)

    return top


class _SymBox:
    __slots__ = ("sym",)

    def __init__(self, sym: types.DocumentSymbol) -> None:
        self.sym = sym


def _add(
    top: list[types.DocumentSymbol],
    current_class: _SymBox | None,
    sym: types.DocumentSymbol,
) -> None:
    if current_class is not None:
        current_class.sym.children.append(sym)
    else:
        top.append(sym)


# ------------------------------------------------------------- definitions


@dataclass(frozen=True)
class Definition:
    """A navigable definition site."""

    name: str
    node: Node
    kind_label: str


def collect_definitions(tree: Tree, text: str) -> dict[str, list[Definition]]:
    """Map lowercase name -> definition sites (Rexx is case-insensitive)."""
    table: dict[str, list[Definition]] = {}
    for node in tree.root_node.named_children:
        if node.type not in DEFINABLE:
            continue
        name = _directive_name(node, text)
        if not name:
            continue
        label = SYMBOL_KINDS[node.type][1]
        table.setdefault(name.lower(), []).append(
            Definition(name=name, node=node, kind_label=label)
        )
    return table


def definitions_at(
    tree: Tree,
    text: str,
    word: str,
    uri: str,
) -> list[types.Location]:
    """Resolve a word under the cursor to definition locations."""
    if not word:
        return []
    lines = _Lines(text)
    found: list[types.Location] = []
    for definition in collect_definitions(tree, text).get(word.lower(), []):
        node = definition.node
        found.append(types.Location(
            uri=uri,
            range=lines.range(
                (node.start_point.row, node.start_point.column),
                (node.end_point.row, node.end_point.column),
            ),
        ))
    return found


def word_at(text: str, point: tuple[int, int]) -> str:
    """Rexx identifier under a (row, char-col) point.

    ``str.isidentifier``-style scan, extended with ``.`` so compound
    variables (``queue.pfx``) resolve to their full name.
    """
    table = _Lines(text)
    lines = table.lines
    row, col = point
    if row < 0 or row >= len(lines):
        return ""
    line = lines[row]
    if col >= len(line):
        col = len(line) - 1
    if col < 0 or not _is_word(line[col]):
        return ""
    start = col
    while start > 0 and _is_word(line[start - 1]):
        start -= 1
    end = col
    while end + 1 < len(line) and _is_word(line[end + 1]):
        end += 1
    return line[start:end + 1]


def _is_word(ch: str) -> bool:
    return ch.isalnum() or ch in "_.!?*"

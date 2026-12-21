# SPDX-License-Identifier: GPL-3.0-or-later
"""
rexx-lsp — a language server for Rexx and ooRexx.

Built on the tree-sitter-rexx grammar that lives in the parent
repository: the server loads (or builds) the very same ``rexx.so``
that the Emacs tree-sitter mode uses, so what the editor highlights
and what the server diagnoses can never drift apart.

Phase 1 features:

* diagnostics        — ERROR/MISSING nodes from the tree-sitter parse,
                       plus (optionally, ``--regina-check``) a
                       ``regina -c`` pass when a document is saved;
* document symbols   — ::CLASS/::METHOD/::ROUTINE/::ATTRIBUTE/
                       ::CONSTANT outline and labels;
* go-to-definition   — labels, ::ROUTINE, ::METHOD and ::ATTRIBUTE
                       names (single file: all locations live in the
                       document itself).
"""

__version__ = "0.1.0"

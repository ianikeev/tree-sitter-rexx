# rexx-lsp

[![License: GPL-3.0-or-later](https://img.shields.io/badge/license-GPL--3.0--or--later-blue.svg)](../LICENSE)

A language server for **Rexx** and **ooRexx** (Phase 1).  It lives in
this repository because it serves exactly the grammar this repository
defines: the server loads the same compiled `rexx.so` that the Emacs
tree-sitter mode uses, so the editor's highlighting and the server's
diagnoses can never drift apart.

## Features (Phase 1)

| Method | Behaviour |
| --- | --- |
| `textDocument/publishDiagnostics` | tree-sitter `ERROR`/`MISSING` nodes with ranges; on save, optionally a `regina -c` pass (see below) |
| `textDocument/documentSymbol` | outline of `::CLASS`/`::METHOD`/`::ROUTINE`/`::ATTRIBUTE`/`::CONSTANT` and labels; methods/attributes/constants nest under their class, labels under their method/routine |
| `textDocument/definition` | go-to-definition for routines, methods, attributes, constants and labels (case-insensitive, single file) |

The optional Regina pass: start the server with `--regina-check` and
every `textDocument/didSave` of a *classic* Rexx file additionally
runs `regina -c <temp copy> /dev/null` and reports its findings as
diagnostics with `source: "regina"` — the same output parsing the
Emacs `rexx-check` uses.  ooRexx files (`::` directives detected)
are skipped: Regina is a classic-Rexx interpreter and would reject
them falsely.

## Install

```sh
pip install "rexx-lsp @ git+https://github.com/ianikeev/tree-sitter-rexx.git#subdirectory=lsp"
```

or from a checkout:

```sh
pip install -e lsp/
```

Python 3.11+ is required.  Development dependencies (pytest only):
`pip install -e 'lsp[dev]'`.

## Grammar discovery

The server looks for a compiled grammar in this order:

1. `$REXX_TS_GRAMMAR` (explicit override),
2. `<repository root>/rexx.so` — `make build` output,
3. `~/.emacs.d/tree-sitter/rexx.so` — `make install-emacs` target,
4. `~/.tree-sitter/rexx.so`,
5. builds one into `~/.cache/rexx-lsp/` from the repository's `src/`
   (plain `cc`, no tree-sitter CLI needed).

So the usual flow — `make build` or `make install-emacs` in the
repository — is all the setup the server ever needs.

## Running

```sh
rexx-lsp                    # stdio (Eglot, most clients)
rexx-lsp --regina-check     # + Regina syntax check on save
rexx-lsp --tcp --port 8888  # TCP, for clients that prefer it
rexx-lsp --version
```

## Emacs wiring

```emacs-lisp
(require 'rexx-tools)          ; from this repo's emacs/ directory
(rexx-eglot-setup)             ; registers rexx-lsp with Eglot
;; then M-x rexx-eglot in any rexx-ts-mode buffer
```

## Tests

```sh
cd lsp && python -m pytest
```

The suite loads the real grammar, runs the pure analysis functions,
drives a full LSP session over actual JSON-RPC stdio framing, and —
when `regina` is on `PATH` — exercises the interpreter oracle too.

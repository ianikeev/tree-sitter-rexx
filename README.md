# tree-sitter-rexx

A [tree-sitter](https://tree-sitter.github.io/) grammar for the
**Rexx** programming language — classic Rexx (ANSI X3.274) plus the
ooRexx object extensions — with editor integration for GNU Emacs.

As of December 2026 this is the first tree-sitter grammar for Rexx:
there was no entry in the official tree-sitter parser list, no npm
package, and no Emacs treesit mode.  This repository provides all
three, plus a differential test harness that checks the grammar
against the Regina interpreter's own parser.

## Coverage

* **Classic Rexx** — all common instructions (`SAY`, `IF/THEN/ELSE`,
  `DO`/`END` with counting and `WHILE`/`UNTIL`/`FOR`/`OVER`/`FOREVER`
  variants, `SELECT`/`WHEN`/`OTHERWISE`, `PARSE` with full templates
  (including combined `UPPER CASELESS`), `ARG`, `PULL`, `CALL`,
  `SIGNAL`, `NUMERIC` (incl. `FORM VALUE`), `TRACE`, `ADDRESS` with
  `WITH` I/O redirection, `INTERPRET`, `OPTIONS`, `PROCEDURE`, `DROP`,
  `UPPER`, `PUSH`/`QUEUE`, `EXIT`, `RETURN`, `NOP`, `ITERATE`, `LEAVE`,
  labels, and the external-command catch-all).
* **ooRexx — complete.**  All nine directives of ooRexx 5.0:
  `::CLASS` (with `SUBCLASS`, `MIXINCLASS`, `METACLASS`, `ABSTRACT`,
  `INHERIT`, `PUBLIC`/`PRIVATE`), `::METHOD`, `::ROUTINE`, `::ATTRIBUTE`,
  `::CONSTANT`, `::OPTIONS`, `::REQUIRES`, plus the 5.0 additions
  `::ANNOTATE` and `::RESOURCE` (raw body handled by the external
  scanner).  Language features: `~`/`~~` message sends with the
  `:super` suffix, `[ ]` indexing and bracket assignment, extended
  assignments (`a += 1` and friends), `USE ARG`/`USE STRICT ARG` (both
  the comma-separated ooRexx 5.0 form and Regina's blank-separated
  form) and `USE LOCAL`, `EXPOSE`, `GUARD`/`GUARD ON WHEN`, `RAISE`
  (all specifiers and options), `FORWARD`, `REPLY`, and `LOOP` as a
  synonym of `DO` with `LABEL`, `COUNTER` and
  `WITH INDEX/ITEM OVER` supplier loops.
* **The hard parts done right**
  * Rexx has *no reserved words*: `if`, `then` or `say` are keywords
    only in context and valid variable names everywhere else
    (`then = 5; say then` is legal).  The grammar reproduces this
    behaviour.
  * Keywords are case-insensitive (`say`, `Say`, `SAY` are all
    recognised; `sAy` is not — an accepted limitation).
  * Block comments `/* ... */` **nest**, and comments may appear
    between any two tokens (handled by the external scanner).
  * A trailing comma at end-of-line continues the clause — and is a
    pure continuation marker, *not* a token (matching Regina:
    `say 'abc',⏎'def'` parses; a mid-line `say 'a', 'b'` does not).
  * Omitted arguments in call lists (`format(x,,0)`,
    `call lineout f,,1`, `call charout ,'x'`) are supported.
  * `--` line comments (Regina/ooRexx extension) are supported.
* **Known limitations** — see [Limitations](#limitations).

## Repository layout

```
grammar.js           the grammar (Rexx + ooRexx)
src/scanner.c        external scanner: nestable comments, continuation
                     commas, omitted arguments, ::RESOURCE bodies
src/                 generated parser (committed on purpose — Emacs can
                     compile it without the tree-sitter CLI)
queries/highlights.scm   syntax-highlighting queries
test/corpus/         40 corpus tests (tree-sitter test format)
corpus-samples/      real-world .rexx files (Regina's own examples)
examples/            small, clean example programs
emacs/rexx-ts-mode.el    tree-sitter major mode for GNU Emacs
emacs/rexx-tools.el      run/check helpers + Eglot wiring (rexx-lsp)
lsp/pyproject.toml       the language server package (rexx-lsp)
lsp/rexx_lsp/            server implementation
lsp/tests/               unit tests + wire-level LSP session tests
scripts/regina-diff.sh   differential test against regina -c
scripts/oorexx-diff.sh   differential test against ooRexx (optional)
LICENSE-COMPATIBILITY.md  third-party license audit
```

### The language server lives here too

`rexx-lsp`, the Rexx language server (roadmap item 1), is developed
**in this same repository**, under `lsp/`.  The server serves exactly
the grammar in this repository: `py-tree-sitter` loads (and, if
needed, builds) the same `rexx.so` the Emacs mode uses.  Keeping the
two together guarantees that the grammar the editor highlights with
and the grammar the server diagnoses with can never drift apart, and
one commit covers the corpus, the differential tests and the LSP
tests alike.  The server keeps its own `pyproject.toml`, dependency
set and test suite inside `lsp/`, so if it ever needs an independent
release cadence (PyPI packaging, a Python-only CI matrix) it can be
extracted with a `git subtree split` rather than a rewrite.

## Requirements

* a C compiler (gcc or clang) and `make`
* [cargo](https://doc.rust-lang.org/cargo/) (for the tree-sitter CLI)
* git
* Python 3.11+ with pip (only for the language server in `lsp/`)

On **openSUSE Tumbleweed**:

```sh
sudo zypper install gcc make cargo git
```

Rexx interpreters are only needed for the differential test and the
Emacs run/check helpers — you already have them if you use the mode:

```sh
sudo zypper install regina-rexx oorexx
```

## Build and test

Install the tree-sitter CLI (pinned to the ABI 15 generation that
Emacs 30.1+ understands):

```sh
cargo install tree-sitter-cli@0.25
```

Then, from a checkout of this repository:

```sh
make generate        # regenerate src/parser.c from grammar.js
make test            # run the 40 corpus tests
make build           # build rexx.so
```

Parsing a file interactively:

```sh
tree-sitter parse examples/parse-demo.rex
```

If you prefer npm over cargo, `npm install -g tree-sitter-cli` gives
the same CLI; `make TS=$(npm root -g)/tree-sitter-cli/tree-sitter`
points the Makefile at it.

## Install for Emacs

### Option A — let Emacs build it (no CLI needed)

Because `src/parser.c` is committed, Emacs can compile the grammar
from a plain clone.  Add to your configuration (this repository
targets Emacs 30.1+; the config below is written for a
[kickstart.emacs](https://github.com/Emacs-Kickstart/kickstart.emacs)
style literate setup):

```emacs-lisp
(with-eval-after-load 'treesit
  (add-to-list 'treesit-language-source-alist
               '(rexx . ("https://github.com/ianikeev/tree-sitter-rexx")))
  (add-to-list 'treesit-language-source-alist
               '(rexx . ("https://github.com/ianikeev/tree-sitter-rexx"
                         nil nil "src"))))

;; After the first M-x treesit-install-language-grammar rexx:
(require 'rexx-ts-mode)     ; from this repo's emacs/ directory
```

then run `M-x treesit-install-language-grammar RET rexx RET` once.
Copy `emacs/rexx-ts-mode.el` and `emacs/rexx-tools.el` somewhere on
your `load-path`.

### Option B — install the built library directly

```sh
make install-emacs      # copies rexx.so to ~/.emacs.d/tree-sitter/
```

and make sure Emacs finds it:

```emacs-lisp
(add-to-list 'treesit-extra-load-path '("~/.emacs.d/tree-sitter"))
(require 'rexx-ts-mode)
(require 'rexx-tools)
(add-hook 'rexx-ts-mode-hook #'rexx-tools-setup)
```

Files matching `.rex`/`.rexx` — and files with a
`#!/usr/bin/regina` or `#!/usr/bin/rexx` shebang — now open in
`rexx-ts-mode`.

### Keys and helpers

| Key     | Command      | Effect                                              |
|---------|--------------|-----------------------------------------------------|
| `C-c C-r` | `rexx-run`  | run the script with its shebang interpreter (asks when there is none) |
| `C-c C-k` | `rexx-check` | Flymake syntax check via the interpreter's own parser |

`rexx-check` uses Regina by default (`regina -c FILE /dev/null`); set
`rexx-checker` to `'rexxc` to use the ooRexx compiler instead.  The
backend checks a temp copy of the buffer, so unsaved edits are checked
too.  With evil, the `C-c` chords pass straight through to the mode
map.

The repository also ships a language server (see
[Language server](#language-server)); `rexx-eglot-setup` registers it
with Eglot — Flymake diagnostics then come from the server
automatically, and the interpreter backend stays available as a
fallback.

## Language server

`lsp/` contains **rexx-lsp**, a Rexx/ooRexx language server built on
this very grammar (pygls + py-tree-sitter):

* **diagnostics** — tree-sitter `ERROR`/`MISSING` nodes as squiggles;
  on save, `--regina-check` adds a `regina -c` pass for classic Rexx
  files (ooRexx files are skipped — Regina cannot parse them);
* **document symbols** — `::CLASS`/`::METHOD`/`::ROUTINE`/
  `::ATTRIBUTE`/`::CONSTANT` outline with members nested under their
  class and labels under their method/routine;
* **go-to-definition** — routines, methods, attributes, constants and
  labels, case-insensitive.

Install (Python 3.11+):

```sh
pip install "rexx-lsp @ git+https://github.com/ianikeev/tree-sitter-rexx.git#subdirectory=lsp"
```

The server finds the compiled grammar on its own — repository
`rexx.so`, `~/.emacs.d/tree-sitter/`, or it builds one from `src/`
with plain `cc`.  Emacs wiring:

```emacs-lisp
(require 'rexx-tools)      ; from this repo's emacs/ directory
(rexx-eglot-setup)         ; once, registers rexx-lsp with Eglot
;; then M-x rexx-eglot in any rexx-ts-mode buffer
```

Tests: `make lsp-test`.  See [lsp/README.md](lsp/README.md) for the
full feature matrix, command-line flags and the grammar-discovery
order.

## Grammar design notes

* **Contextual keywords.**  A single broad `identifier` token covers
  symbols (simple, compound `a.b.c`, stems `a.`, dot-classes `.nil`),
  and every keyword is three case-variant literal tokens aliased to the
  canonical uppercase name (`SAY`/`Say`/`say` → node `SAY`).  Because
  the grammar declares `word: $ => $.identifier`, tree-sitter's keyword
  extraction recognises a keyword only where the grammar expects one
  and as an identifier everywhere else — Rexx's actual semantics.
* **Expression precedence** follows ANSI Rexx:
  comparison < logical (`& | &&`) < concatenation (blank, abuttal,
  `||`) < additive < multiplicative < unary (`+ - \ ¬`) < power `**`.
* **External scanner** (`src/scanner.c`): nestable block comments, the
  end-of-line continuation comma, omitted arguments, the empty first
  argument, and the raw body of `::RESOURCE` directives (with a guard
  so error recovery can never swallow the file).
* **Contextual keywords, even for the ooRexx words.**  Structural
  do/LOOP keywords (`loop`, `counter`, `label`, `over`, `with`,
  `index`, `item`) are also accepted as ordinary variable names where
  classic code needs them — `do loop = 1 to 14`, `end loop`,
  `leave loop`, `do count` and `avar.=1.0''loop` all parse.

## Differential testing

`make regina-diff` feeds every file in `corpus-samples/` and
`examples/` through both `regina -c` and `tree-sitter parse` and
requires the verdicts to agree.  As of this release the grammar agrees
with Regina on **all 16 shipped Regina example programs** — including
`block.rexx`, the deliberately pathological stress file that uses
instruction keywords as variable names.  `make oorexx-diff` does the
same against ooRexx for the `::`-directive files when the `rexx`
binary is installed.  Accepted divergences are listed in
`scripts/exceptions.txt`.

Nothing here depends on a CI service — run the whole battery by hand
with `make test && make diff` before pushing.

## Limitations

* **Keywords as variable names at statement position.**  Rexx has no
  reserved words, but a lexical keyword wins over an identifier when
  both are possible, so a clause *starting* with an instruction word
  is always parsed as that instruction: `use = 1`, `expose = 2`,
  `options = 3` or a command called `loop` cannot be expressed.  The
  structural do/LOOP keywords are exempt (see the design notes).
  Real-world Rexx almost never does this; Regina's own `block.rexx`
  stress file parses correctly since v0.2.
* **`sAy`-style mixed case** keywords are not recognised (only
  `say`/`Say`/`SAY` variants).
* **`a (b)`** — a blank before a parenthesis is indistinguishable
  from a call for tree-sitter; `f (x)` parses as a function call,
  not as the concatenation of `f` with `(x)`.  For the same reason
  `obj~m (1)` attaches `(1)` as the message argument.
* **`f(,x)`** — a leading empty argument without a preceding
  expression is not supported (`f(a,,b)` and `f(a,)` are).
* **Directive options may span lines.**  Real ooRexx ends a directive
  at end-of-line; the grammar matches options anywhere after the
  `::keyword` (a lax superset), so a body line *starting* with a
  directive-option word (`public`, `set`, ...) could be absorbed.
* **`::RESOURCE` details.**  The raw body is terminated by a line
  starting with `::END`; a custom `END` delimiter is absorbed into the
  body (it still parses), and body lines starting with `::` cannot be
  represented.
* **VM/CMS-only instructions** (`FIND`, `GET`, `LOCATE`, `SEGMENT`,
  ...) are not covered.
* **ooRexx semantics** — directives are parsed syntactically (great
  for highlighting and imenu); the class/method *semantic* model is
  future work, and is the main content of the roadmap below.

## Roadmap

1. **rexx-lsp Phase 2** — completion (keywords, built-in functions,
   dialect-aware) and hover documentation.  Phase 1 — diagnostics,
   document symbols, go-to-definition, optional Regina check — is
   shipped in `lsp/`.
2. Tree-sitter *locals* and *folds* queries.
3. A MELPA package for the Emacs side.
4. Full ooRexx class-hierarchy navigation.

## License

GPL-3.0-or-later — see [LICENSE](LICENSE).  All source files carry the
SPDX identifier and the GPL header.  Third-party components (tree-sitter
CLI, npm toolchain, the rexx-mode fallback package, and the
Regina/ooRexx interpreters used as unlinked test oracles) are audited in
[LICENSE-COMPATIBILITY.md](LICENSE-COMPATIBILITY.md) — all are
compatible with GPL-3.0-or-later distribution.

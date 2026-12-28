# tree-sitter-rexx

A [tree-sitter](https://tree-sitter.github.io/) grammar for **Rexx** and **ooRexx**.

This repository is now **grammar-only**. Editor mode and language-server code live in separate repositories:

- `rexx-ts-mode` (Emacs mode)
- `rexx-lsp` (LSP server)

## Known limitations

This grammar covers a substantial subset of classic Rexx and ooRexx, but
it does not provide complete language coverage.

- **Case insensitivity:** Rexx is case-insensitive, but Tree-sitter's
  lexer is case-sensitive. The grammar recognizes selected uppercase,
  lowercase, and capitalized keyword spellings; arbitrary mixed-case
  spellings are not guaranteed to parse correctly. This is a fundamental
  limitation of the current approach, not full Rexx lexical semantics.
- **Contextual instruction words:** a bare ooRexx instruction word at
  clause start is interpreted as an instruction where that word has a
  valid instruction form. Its use as a command remains ambiguous.
- **Blank concatenation:** `a (b)` is parsed as a function call rather
  than blank concatenation because Tree-sitter does not distinguish
  whitespace in this context.
- **VM/CMS instructions:** environment-specific instructions such as
  `FIND`, `GET`, and `LOCATE` are not covered.

These limitations may affect language-server functionality. In particular,
providing reliable case-insensitive parsing may eventually require a
different parsing backend for `rexx-lsp`.

## Repository layout

```text
grammar.js
src/
queries/highlights.scm
test/corpus/
corpus-samples/
examples/
scripts/regina-diff.sh
scripts/oorexx-diff.sh
```

## Requirements

- C compiler (`gcc` or `clang`)
- `make`
- tree-sitter CLI 0.25
- optional: `regina` and `rexx` for differential tests

## Build and test

```sh
cargo install tree-sitter-cli@0.25
make generate
make test
make build
make diff
```

## Emacs grammar install helper

To install only the compiled grammar library for Emacs treesit:

```sh
make install-emacs
```

`rexx-ts-mode` itself is provided by the separate `rexx-ts-mode` repository.

## License

GPL-3.0-or-later — see [LICENSE](LICENSE) and [LICENSE-COMPATIBILITY.md](LICENSE-COMPATIBILITY.md).

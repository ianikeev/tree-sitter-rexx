# tree-sitter-rexx

A [tree-sitter](https://tree-sitter.github.io/) grammar for **Rexx** and **ooRexx**.

This repository is now **grammar-only**. Editor mode and language-server code live in separate repositories:

- `rexx-ts-mode` (Emacs mode)
- `rexx-lsp` (LSP server)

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

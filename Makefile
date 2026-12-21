# Makefile for tree-sitter-rexx
# SPDX-License-Identifier: GPL-3.0-or-later
#
# Copyright (C) 2026 Igor Anikeev
# This file is part of tree-sitter-rexx and is licensed under the GNU
# GPL, version 3 or later.  See the LICENSE file in the repository root
# for details.
#
# The tree-sitter CLI is expected to be installed via cargo:
#
#     cargo install tree-sitter-cli@0.25
#
# An npm-installed CLI (npm install -g tree-sitter-cli) works exactly the
# same way; point TS at it if it is not on your PATH.

TS      ?= tree-sitter
SO      := rexx.so
EMACS_TS_DIR ?= $(HOME)/.emacs.d/tree-sitter
LSP_PY  ?= python3

.PHONY: help generate test build parse install-emacs regina-diff oorexx-diff diff lsp-test lsp-install clean

help:
	@echo "tree-sitter-rexx — Rexx grammar for tree-sitter"
	@echo ""
	@echo "  make generate      regenerate src/parser.c from grammar.js"
	@echo "  make test          run the 40 corpus tests (implies generate)"
	@echo "  make build         build the shared library ($(SO))"
	@echo "  make parse FILE=f.rex"
	@echo "                     print the syntax tree of a Rexx file"
	@echo "  make install-emacs install $(SO) for Emacs treesit"
	@echo "  make regina-diff   differential test against regina -c"
	@echo "  make oorexx-diff   differential test against ooRexx (skips"
	@echo "                     gracefully when ooRexx is not installed)"
	@echo "  make diff          run both differential tests"
	@echo "  make lsp-test      run the rexx-lsp test suite (pytest)"
	@echo "  make lsp-install   pip-install the language server (-e lsp/)"
	@echo "  make clean         remove build artefacts"

generate:
	$(TS) generate

test: generate
	$(TS) test

build: generate
	$(TS) build

parse: generate
	$(TS) parse $(FILE)

# Installs the shared library where Emacs's treesit looks for grammars
# by default ($(EMACS_TS_DIR)); adjust EMACS_TS_DIR if you use a
# different treesit-extra-load-path entry.
install-emacs: build
	mkdir -p $(EMACS_TS_DIR)
	cp -f $(SO) $(EMACS_TS_DIR)/rexx.so
	@echo "Installed $(EMACS_TS_DIR)/rexx.so"
	@echo "In Emacs: (setq treesit-extra-load-path (list "$(EMACS_TS_DIR)"))"

# Differential testing against the Regina interpreter's own parser.
# Every .rexx file under corpus-samples/ and examples/ is fed to both
# `regina -c` and `tree-sitter parse`; a file is expected to be clean
# exactly when Regina accepts it.  Known-benign divergences go into
# scripts/exceptions.txt (one grep -E pattern per line).
regina-diff: build
	./scripts/regina-diff.sh

# ooRexx oracle for the ::-directive examples; no-op without ooRexx.
oorexx-diff: build
	./scripts/oorexx-diff.sh

# Both interpreters in one go.
diff: regina-diff oorexx-diff

# Language server: unit tests + wire-level session tests.
lsp-test:
	cd lsp && $(LSP_PY) -m pytest

# Install the server editable into the current Python environment.
lsp-install:
	$(LSP_PY) -m pip install -e lsp

clean:
	rm -f $(SO) parser.so
	rm -rf target

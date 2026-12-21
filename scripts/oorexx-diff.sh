#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
#
# oorexx-diff.sh — differential test of the tree-sitter-rexx grammar
# against the ooRexx interpreter.
#
# For every example program under examples/ the script runs the file
# with ooRexx (`rexx FILE`) and `tree-sitter parse` and compares the
# verdicts: when ooRexx accepts a file the grammar must produce no
# ERROR/MISSING nodes, and vice versa.  ooRexx has no syntax-check-only
# mode, so the file is *executed* — the shipped examples are pure print
# programs and safe to run.  corpus-samples/ is deliberately excluded:
# those are Regina's own samples and call Regina-only functions, which
# would fail at ooRexx *runtime* and produce false mismatches.  Regina
# rejects the `::`-directive files, so ooRexx is the oracle for them.
#
# If ooRexx is not installed the whole run is skipped with exit 0 so it
# can sit unconditionally in CI and make.
#
# Copyright (C) 2026 Igor Anikeev
# This file is part of tree-sitter-rexx and is licensed under the
# GNU GPL, version 3 or later.  See the LICENSE file in the repository
# root for details.

set -u

if ! command -v rexx >/dev/null 2>&1; then
    echo "ooRexx ('rexx') not found — skipping the ooRexx differential test"
    exit 0
fi
# Regina ships a `rexx` compatibility binary; only ooRexx itself may
# serve as the oracle here.
if ! rexx -v 2>&1 | grep -qiE 'open object rexx|oorexx'; then
    echo "the 'rexx' on PATH is not ooRexx — skipping the ooRexx differential test"
    exit 0
fi

TS="${TS:-tree-sitter}"
command -v "$TS" >/dev/null 2>&1 || { echo "tree-sitter CLI not found" >&2; exit 2; }

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

clean=0 both_error=0 mismatches=0
declare -a mismatch_list

for f in examples/*.rex; do
    [ -e "$f" ] || continue

    # </dev/null: PARSE PULL must not block on a terminal; at EOF it
    # yields an empty line, which is what both interpreters do.
    timeout 20 rexx "$f" >/dev/null 2>&1 </dev/null
    oorexx_status=$?

    ts_output=$("$TS" parse "$f" 2>/dev/null || true)
    if printf '%s' "$ts_output" | grep -qE 'ERROR|MISSING'; then
        ts_ok=0
    else
        ts_ok=1
    fi

    [ "$oorexx_status" -eq 0 ] && r_ok=1 || r_ok=0

    if [ "$r_ok" -eq "$ts_ok" ]; then
        if [ "$ts_ok" -eq 1 ]; then
            clean=$((clean + 1))
        else
            both_error=$((both_error + 1))
        fi
        continue
    fi

    mismatches=$((mismatches + 1))
    mismatch_list+=("$f (oorexx=$r_ok ts=$ts_ok)")
done

echo
echo "ooRexx differential: $clean clean, $both_error error-on-both, $mismatches mismatches"

if [ "$mismatches" -gt 0 ]; then
    printf 'MISMATCH   : %s\n' "${mismatch_list[@]}"
    exit 1
fi
exit 0

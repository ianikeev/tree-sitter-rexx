#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
#
# regina-diff.sh — differential test of the tree-sitter-rexx grammar
# against the Regina interpreter's own parser.
#
# For every Rexx file found under corpus-samples/ and examples/, the
# script runs:
#
#   * regina -c FILE /dev/null  — Regina's syntax check (oracle)
#   * tree-sitter parse FILE    — our grammar
#
# and compares the verdicts: when Regina accepts a file the grammar must
# produce no ERROR/MISSING nodes, and vice versa.  Divergences whose file
# path or text matches a pattern in scripts/exceptions.txt are reported
# but do not fail the run.
#
# Copyright (C) 2026 Igor Anikeev
# This file is part of tree-sitter-rexx and is licensed under the GNU
# GPL, version 3 or later.  See the LICENSE file in the repository root
# for details.

set -u

TS="${TS:-tree-sitter}"
command -v "$TS" >/dev/null 2>&1 || { echo "tree-sitter CLI not found" >&2; exit 2; }
if ! command -v regina >/dev/null 2>&1; then
    echo "regina not found — install it (zypper install regina-rexx) to run this test" >&2
    exit 2
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
EXCEPT="$ROOT/scripts/exceptions.txt"
cd "$ROOT"

clean=0 both_error=0 mismatches=0
declare -a mismatch_list

for f in corpus-samples/*.rexx examples/*.rex; do
    [ -e "$f" ] || continue

    regina -c "$f" /dev/null >/dev/null 2>&1
    regina_status=$?

    ts_output=$("$TS" parse "$f" 2>/dev/null || true)
    if printf '%s' "$ts_output" | grep -qE 'ERROR|MISSING'; then
        ts_ok=0
    else
        ts_ok=1
    fi

    [ "$regina_status" -eq 0 ] && r_ok=1 || r_ok=0

    if [ "$r_ok" -eq "$ts_ok" ]; then
        if [ "$ts_ok" -eq 1 ]; then
            clean=$((clean + 1))
        else
            both_error=$((both_error + 1))
        fi
        continue
    fi

    # Is this a known, accepted divergence?
    exception=""
    if [ -f "$EXCEPT" ]; then
        while IFS= read -r pat; do
            case "$pat" in ''|'#'*) continue ;; esac
            if printf "%s" "$f" | grep -qE "$pat" 2>/dev/null; then
                exception="$pat"
                break
            fi
        done < "$EXCEPT"
    fi

    if [ -n "$exception" ]; then
        echo "KNOWN-DIFF : $f (matches /$exception/)"
    else
        mismatches=$((mismatches + 1))
        mismatch_list+=("$f (regina=$r_ok ts=$ts_ok)")
    fi
done

echo
echo "corpus-samples + examples: $clean clean, $both_error error-on-both, $mismatches mismatches"

if [ "$mismatches" -gt 0 ]; then
    printf 'MISMATCH   : %s\n' "${mismatch_list[@]}"
    exit 1
fi
exit 0

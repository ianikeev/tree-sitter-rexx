# SPDX-License-Identifier: GPL-3.0-or-later
"""Regina oracle parsing (unit) and the real interpreter when available."""

from __future__ import annotations

import shutil

import pytest

from rexx_lsp.regina import is_oo_rexx, parse_output, run_check

BROKEN = "nonsense = 1\nif then\nsay 2\n"
CLEAN = "say 'hello'\n"

SAMPLE_OUTPUT = """\
Error 64.1: Syntax error at line 2 in file /tmp/x.rexx: IF without WHEN
Some unrelated banner line
Error 40.4: Something ELSE at line 1
"""


def test_parse_output_extracts_line_and_message():
    found = parse_output(SAMPLE_OUTPUT)
    assert len(found) == 2
    lines = [n for n, _ in found]
    assert lines == [2, 1]
    assert all("Error" in msg for _, msg in found)


def test_parse_output_ignores_plain_lines():
    assert parse_output("no errors here\njust chatter\n") == []


def test_oo_rexx_detection():
    assert is_oo_rexx('::class "A" public\n::method init\n')
    assert is_oo_rexx("  ::routine x\n")  # indented still counts
    assert not is_oo_rexx("say 'classic'\n")
    assert not is_oo_rexx("")


def test_run_check_skips_oo_rexx():
    assert run_check('::class "A"\n') == []


def test_run_check_skips_empty():
    assert run_check("   \n") == []


regina_available = shutil.which("regina") is not None


@pytest.mark.skipif(not regina_available, reason="regina not on PATH")
def test_run_check_clean_file():
    assert run_check(CLEAN) == []


@pytest.mark.skipif(not regina_available, reason="regina not on PATH")
def test_run_check_broken_file():
    found = run_check(BROKEN)
    assert found, "regina -c must flag `if then` as a syntax error"
    assert all(isinstance(n, int) and n >= 1 for n, _ in found)


@pytest.mark.skipif(not regina_available, reason="regina not on PATH")
def test_run_check_missing_binary_path():
    """A bogus regina path degrades to silence, not a crash."""
    assert run_check(CLEAN, regina_path="/nonexistent/regina-xyz") == []

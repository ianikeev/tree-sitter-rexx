# SPDX-License-Identifier: GPL-3.0-or-later
"""
regina.py — optional Regina syntax check used on document save.

Port of the parsing logic of ``emacs/rexx-tools.el``
(``rexx-parse-diagnostics``): a Regina diagnostic is a line that both
mentions "error"/"syntax" and carries a ``line N`` reference.  The
same output formats are used, so the elisp and the Python ports stay
in lockstep.
"""

from __future__ import annotations

import os
import re
import subprocess
import tempfile

LINE_RE = re.compile(r"line\s+(\d+)", re.IGNORECASE)
ERR_RE = re.compile(r"error|syntax", re.IGNORECASE)

#: A directive line makes the file an ooRexx program, which Regina
#: (a classic-Rexx interpreter) cannot parse — skip the oracle then.
OO_REXX_MARK_RE = re.compile(r"^\s*::\w", re.MULTILINE)

DEFAULT_TIMEOUT = 20  # seconds


def parse_output(output: str) -> list[tuple[int, str]]:
    """Extract (1-based line number, message) pairs from Regina output."""
    found: list[tuple[int, str]] = []
    for raw in output.splitlines():
        raw = raw.strip()
        err = ERR_RE.search(raw)
        line = LINE_RE.search(raw)
        if err and line:
            found.append((int(line.group(1)), raw))
    return found


def is_oo_rexx(text: str) -> bool:
    return bool(OO_REXX_MARK_RE.search(text))


def run_check(
    text: str,
    regina_path: str = "regina",
    timeout: int = DEFAULT_TIMEOUT,
) -> list[tuple[int, str]]:
    """Run ``regina -c FILE /dev/null`` on *text*; return diagnostics.

    The check works on a temp copy (like ``rexx-check`` in Emacs), so
    unsaved edits are checked too.  A missing or broken interpreter is
    not an editor-visible error — it is logged by the caller.
    """
    if not text.strip() or is_oo_rexx(text):
        return []
    tmp = tempfile.NamedTemporaryFile(
        "w", suffix=".rexx", delete=False, encoding="utf-8"
    )
    try:
        tmp.write(text)
        tmp.close()
        proc = subprocess.run(
            [regina_path, "-c", tmp.name, "/dev/null"],
            capture_output=True,
            text=True,
            timeout=timeout,
        )
        return parse_output(proc.stderr + "\n" + proc.stdout)
    except (OSError, subprocess.TimeoutExpired):
        return []
    finally:
        os.unlink(tmp.name)

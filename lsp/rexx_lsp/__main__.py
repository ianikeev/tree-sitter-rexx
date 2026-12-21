# SPDX-License-Identifier: GPL-3.0-or-later
"""
__main__.py — the ``rexx-lsp`` console entry point.

Default transport is stdio (what Eglot and most clients speak); TCP is
available for debugging with other clients::

    rexx-lsp --tcp --port 8888
"""

from __future__ import annotations

import argparse

import rexx_lsp
from rexx_lsp import __version__


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="rexx-lsp",
        description="Rexx/ooRexx language server built on tree-sitter-rexx",
    )
    parser.add_argument(
        "--version", action="version",
        version=f"%(prog)s {__version__}",
    )
    parser.add_argument(
        "--regina-check", action="store_true",
        help="also run 'regina -c' on save for classic Rexx files "
             "(the interpreter must be on PATH; ooRexx files are skipped)",
    )
    parser.add_argument(
        "--regina-path", default="regina", metavar="PROG",
        help="Regina binary to use with --regina-check (default: regina)",
    )
    parser.add_argument(
        "--tcp", action="store_true",
        help="serve over TCP instead of stdio",
    )
    parser.add_argument("--host", default="127.0.0.1", help="TCP bind host")
    parser.add_argument("--port", type=int, default=8888, help="TCP bind port")
    args = parser.parse_args(argv)

    from rexx_lsp.server import create_server

    server = create_server(
        regina_check=args.regina_check,
        regina_path=args.regina_path,
    )
    if args.tcp:
        server.start_tcp(args.host, args.port)
    else:
        server.start_io()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

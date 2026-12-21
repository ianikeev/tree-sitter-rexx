# SPDX-License-Identifier: GPL-3.0-or-later
"""End-to-end test: drive `python -m rexx_lsp` over real LSP JSON-RPC.

Speaks the same wire protocol Eglot speaks (Content-Length framing on
stdio), exercising initialize -> didOpen -> documentSymbol ->
definition -> shutdown -> exit.

The client runs a background pump thread that demultiplexes the
stream: responses are matched to requests by id, stray server->client
notifications (dynamic registrations and friends) are buffered until
a wait_notification() call asks for them.  Everything has a timeout,
so a misbehaving server fails the test instead of hanging pytest.
"""

from __future__ import annotations

import json
import os
import queue
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest

LSP_DIR = Path(__file__).resolve().parents[1]
from conftest import CLIENT_TEXT  # noqa: E402

READ_TIMEOUT = 15.0


class LspProcess:
    """A minimal synchronous LSP client for tests."""

    def __init__(self, extra_args: tuple = ()) -> None:
        env = dict(os.environ)
        env.setdefault("PYTHONPATH", str(LSP_DIR))
        self.proc = subprocess.Popen(
            [sys.executable, "-m", "rexx_lsp", *extra_args],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            env=env,
        )
        self._id = 0
        self._inbox: queue.Queue = queue.Queue()
        self._pending: list[dict] = []
        threading.Thread(target=self._pump, daemon=True).start()

    # -------------------------------------------------------- the pump

    def _pump(self) -> None:
        try:
            while True:
                headers: dict[str, str] = {}
                while True:
                    line = self.proc.stdout.readline()
                    if not line:  # EOF — server is gone
                        self._inbox.put(None)
                        return
                    text = line.decode("ascii", "replace").rstrip("\r\n")
                    if text == "":
                        if "content-length" in headers:
                            break
                        continue
                    key, _, value = text.partition(":")
                    headers[key.strip().lower()] = value.strip()
                body = self.proc.stdout.read(int(headers["content-length"]))
                self._inbox.put(json.loads(body.decode("utf-8")))
        except Exception:
            self._inbox.put(None)

    def _next_msg(self, timeout: float = READ_TIMEOUT) -> dict:
        msg = self._inbox.get(timeout=timeout)
        if msg is None:
            raise AssertionError("server closed the stream unexpectedly")
        return msg

    # ----------------------------------------------------------- client

    def send(self, obj: dict) -> None:
        body = json.dumps(obj).encode("utf-8")
        self.proc.stdin.write(
            f"Content-Length: {len(body)}\r\n\r\n".encode() + body
        )
        self.proc.stdin.flush()

    def notify(self, method: str, params: dict) -> None:
        self.send({"jsonrpc": "2.0", "method": method, "params": params})

    def request(self, method: str, params: dict):
        """Send a request; return its result (raises on JSON-RPC error)."""
        self._id += 1
        rid = self._id
        self.send({"jsonrpc": "2.0", "id": rid, "method": method,
                   "params": params})
        while True:
            msg = self._next_msg()
            if msg.get("id") == rid and ("result" in msg or "error" in msg):
                if "error" in msg:
                    raise AssertionError(f"{method} failed: {msg['error']}")
                return msg.get("result")
            self._pending.append(msg)  # notification or server->client req

    def wait_notification(self, method: str, uri: str | None = None) -> dict:
        """Return the next notification of *method* (buffered ones first)."""
        for index, msg in enumerate(self._pending):
            if msg.get("method") == method and self._uri_ok(msg, uri):
                return self._pending.pop(index)
        deadline = time.monotonic() + READ_TIMEOUT
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise AssertionError(f"no {method} notification received")
            msg = self._next_msg(timeout=remaining)
            if msg.get("method") == method and self._uri_ok(msg, uri):
                return msg
            self._pending.append(msg)

    @staticmethod
    def _uri_ok(msg: dict, uri: str | None) -> bool:
        return uri is None or (msg.get("params") or {}).get("uri") == uri

    def close(self) -> None:
        try:
            self.proc.stdin.close()
            self.proc.wait(timeout=10)
        except Exception:
            self.proc.kill()


@pytest.fixture()
def server():
    # a fresh server per test: the LSP lifecycle ends with `exit`,
    # which terminates the previous process on purpose
    lsp = LspProcess()
    try:
        yield lsp
    finally:
        lsp.close()


def _uri(tmp_path: Path) -> str:
    return (tmp_path / "sample.rex").as_uri()


def test_full_session(server, tmp_path):
    uri = _uri(tmp_path)

    # -- initialize ----------------------------------------------------
    result = server.request("initialize", {
        "processId": os.getpid(),
        "rootUri": None,
        "capabilities": {},
    })
    caps = result["capabilities"]
    assert caps.get("documentSymbolProvider")
    assert caps.get("definitionProvider")
    server.notify("initialized", {})

    # -- didOpen + diagnostics notification ----------------------------
    server.notify("textDocument/didOpen", {
        "textDocument": {
            "uri": uri, "languageId": "rexx", "version": 1,
            "text": CLIENT_TEXT,
        }
    })
    diag_msg = server.wait_notification("textDocument/publishDiagnostics",
                                        uri)
    assert diag_msg["params"]["diagnostics"] == []  # CLIENT_TEXT is clean

    # -- documentSymbol --------------------------------------------------
    result = server.request("textDocument/documentSymbol",
                            {"textDocument": {"uri": uri}})

    def _all(syms):
        for sym in syms:
            yield sym["name"]
            yield from _all(sym.get("children") or [])

    names = set(_all(result))
    assert {"Account", "init", "deposit", "balance", "limit",
            "helper", "FOO", "CALLER"} <= names

    # -- definition on `call foo` ---------------------------------------
    lines = CLIENT_TEXT.split("\n")
    line_no = next(i for i, l in enumerate(lines)
                   if l.strip().startswith("call foo"))
    result = server.request("textDocument/definition", {
        "textDocument": {"uri": uri},
        "position": {"line": line_no,
                     "character": lines[line_no].index("foo")},
    })
    # result is a single Location (or a list) — both are valid LSP
    locations = result if isinstance(result, list) else [result]
    assert locations, "definition must resolve to ::routine FOO"
    assert all(loc["uri"] == uri for loc in locations)

    # -- shutdown / exit -------------------------------------------------
    result = server.request("shutdown", {})
    assert result is None
    server.notify("exit", {})
    assert server.proc.wait(timeout=10) == 0


def test_diagnostics_after_erroring_edit(server, tmp_path):
    """didOpen of a broken file must surface tree-sitter diagnostics."""
    uri = (tmp_path / "broken.rex").as_uri()
    broken = "do i = 1 to 3\nsay 'no end'\n"

    # proper lifecycle: no client may send didOpen before initialize
    server.request("initialize", {
        "processId": os.getpid(), "rootUri": None, "capabilities": {},
    })
    server.notify("initialized", {})

    server.notify("textDocument/didOpen", {
        "textDocument": {"uri": uri, "languageId": "rexx",
                         "version": 1, "text": broken}
    })
    msg = server.wait_notification("textDocument/publishDiagnostics", uri)
    diags = msg["params"]["diagnostics"]
    assert diags, "unterminated DO must surface as a diagnostic"
    assert any("missing" in d["message"].lower() for d in diags)

    # close clears diagnostics
    server.notify("textDocument/didClose", {"textDocument": {"uri": uri}})
    msg = server.wait_notification("textDocument/publishDiagnostics", uri)
    assert msg["params"]["diagnostics"] == []


@pytest.mark.skipif(shutil.which("regina") is None, reason="regina not on PATH")
def test_regina_check_on_save(tmp_path):
    """--regina-check: didSave adds interpreter diagnostics for classic
    Rexx and stays silent for ooRexx files."""
    lsp = LspProcess(extra_args=("--regina-check",))
    try:
        lsp.request("initialize", {
            "processId": os.getpid(), "rootUri": None, "capabilities": {},
        })
        lsp.notify("initialized", {})

        # classic Rexx with a deliberate syntax error: `if then`
        uri = (tmp_path / "classic.rex").as_uri()
        lsp.notify("textDocument/didOpen", {
            "textDocument": {"uri": uri, "languageId": "rexx", "version": 1,
                             "text": "nonsense = 1\nif then\nsay 2\n"}
        })
        lsp.wait_notification("textDocument/publishDiagnostics", uri)
        lsp.notify("textDocument/didSave", {"textDocument": {"uri": uri}})
        msg = lsp.wait_notification("textDocument/publishDiagnostics", uri)
        assert any(d.get("source") == "regina"
                   for d in msg["params"]["diagnostics"])

        # an ooRexx file: Regina cannot parse it — the oracle is skipped
        uri2 = (tmp_path / "oo.cls.rex").as_uri()
        lsp.notify("textDocument/didOpen", {
            "textDocument": {"uri": uri2, "languageId": "rexx", "version": 1,
                             "text": '::class "A"\n::method init\nreturn\n'}
        })
        lsp.wait_notification("textDocument/publishDiagnostics", uri2)
        lsp.notify("textDocument/didSave", {"textDocument": {"uri": uri2}})
        msg = lsp.wait_notification("textDocument/publishDiagnostics", uri2)
        assert not any(d.get("source") == "regina"
                       for d in msg["params"]["diagnostics"])
    finally:
        lsp.close()

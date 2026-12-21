;;; rexx-tools.el --- Run and check Rexx scripts from Emacs -*- lexical-binding: t; -*-

;; SPDX-License-Identifier: GPL-3.0-or-later
;; Copyright (C) 2026 Igor Anikeev

;; Author: Igor Anikeev
;; URL: https://github.com/ianikeev/tree-sitter-rexx
;; Version: 0.3.0
;; Package-Requires: ((emacs "29.1"))
;; Keywords: languages, rexx, processes, flymake

;; This file is part of tree-sitter-rexx.
;;
;; tree-sitter-rexx is free software: you can redistribute it and/or
;; modify it under the terms of the GNU General Public License as
;; published by the Free Software Foundation, either version 3 of the
;; License, or (at your option) any later version.
;;
;; tree-sitter-rexx is distributed in the hope that it will be useful,
;; but WITHOUT ANY WARRANTY; without even the implied warranty of
;; MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the GNU
;; General Public License for more details.
;;
;; You should have received a copy of the GNU General Public License
;; along with tree-sitter-rexx.  If not, see
;; <https://www.gnu.org/licenses/>.

;;; Commentary:

;; Helpers that make Rexx buffers self-sufficient:
;;
;;   * `rexx-run'         — run the current script with its shebang
;;                          interpreter (Regina `regina' or ooRexx
;;                          `rexx') in a compilation buffer;
;;   * `rexx-check'       — syntax-check the buffer via Flymake using
;;                          the interpreter's own parser;
;;   * `rexx-eglot-setup' — register the rexx-lsp language server
;;                          (shipped in this repository under lsp/)
;;                          with Eglot;
;;   * `rexx-eglot'       — start or reconnect Eglot in a Rexx buffer.
;;
;; The Flymake backend works on a temp copy of the buffer, so it also
;; reports on unsaved edits.  When Eglot manages the buffer it takes
;; over `flymake-diagnostic-functions' automatically, and the
;; interpreter backend remains as a fallback for when the server is
;; not running.

;;; Code:

(require 'flymake)

(defcustom rexx-checker 'regina
  "Which interpreter to use for syntax checking.
`regina' uses the Regina tokenizer (`regina -c FILE /dev/null');
`rexxc' uses the ooRexx compiler.  The Regina path is known-good —
see the grammar repository README for the exact output formats."
  :type '(choice (const :tag "Regina (regina -c)" regina)
                 (const :tag "ooRexx compiler (rexxc)" rexxc))
  :group 'rexx-ts)

;;; Running

(defun rexx-run ()
  "Run the current Rexx script with its shebang interpreter (or ask).
Regina's binary is `regina'; ooRexx's is `rexx'."
  (interactive)
  (unless (buffer-file-name)
    (user-error "Buffer is not visiting a file"))
  (when (buffer-modified-p)
    (save-buffer))
  (let ((interp (or (save-excursion
                      (goto-char (point-min))
                      (when (re-search-forward
                             "^#![ \t]*.*\\<\\(regina\\|rexx\\)\\>" nil t)
                        (match-string 1)))
                    (completing-read "Interpreter: " '("regina" "rexx")
                                     nil t nil nil "regina"))))
    (compile (format "%s %s"
                     (shell-quote-argument interp)
                     (shell-quote-argument (buffer-file-name))))))

;;; Syntax checking (Flymake)

(defun rexx-check-command (file)
  "Return the checker command (a list) for FILE, per `rexx-checker'."
  (pcase rexx-checker
    ('regina (list "regina" "-c" file "/dev/null"))
    ('rexxc  (list "rexxc" file))))

(defun rexx-diag (buf line msg)
  "Build a Flymake diagnostic for BUF at LINE with message MSG."
  (with-current-buffer buf
    (save-excursion
      (save-restriction
        (widen)
        (goto-char (point-min))
        (forward-line (1- (max 1 line)))
        (flymake-make-diagnostic buf
                                 (line-beginning-position)
                                 (line-end-position)
                                 :error msg)))))

(defun rexx-parse-diagnostics (out buf)
  "Turn checker OUTPUT into Flymake diagnostics for BUF."
  (let ((case-fold-search t)
        (diags nil))
    (dolist (l (split-string out "[\r\n]+" t))
      (when (and (string-match "line[ \t]+\\([0-9]+\\)" l)
                 (string-match-p "error\\|syntax" l))
        (push (rexx-diag buf
                         (string-to-number (match-string 1 l))
                         l)
              diags)))
    (nreverse diags)))

(defun rexx-flymake-backend (report-fn &rest _args)
  "Flymake backend for Rexx buffers: syntax-check via the interpreter.
Runs the checker on a temp copy of the buffer so diagnostics work on
unsaved edits too."
  (let ((buf (current-buffer))
        (tmp (make-temp-file "rexx-check" nil ".rex")))
    (unwind-protect
        (progn
          (with-current-buffer buf
            (save-restriction
              (widen)
              (write-region (point-min) (point-max) tmp nil 'silent)))
          (funcall report-fn
                   (rexx-parse-diagnostics
                    (with-temp-buffer
                      (process-file shell-file-name nil t nil
                                    shell-command-switch
                                    (concat (mapconcat #'shell-quote-argument
                                                       (rexx-check-command tmp)
                                                       " ")
                                            " 2>&1"))
                      (buffer-string))
                    buf)))
      (delete-file tmp))))

;;;###autoload
(defun rexx-check ()
  "Syntax-check the current Rexx buffer with Flymake."
  (interactive)
  (unless (functionp 'flymake-mode)
    (user-error "Flymake is not available"))
  (unless flymake-mode
    (flymake-mode 1))
  (flymake-start))

;;; Eglot integration (rexx-lsp)

(defcustom rexx-lsp-program '("rexx-lsp")
  "Command to start the rexx-lsp language server.
Extend it with flags, e.g. `'(\"rexx-lsp\" \"--regina-check\")' to
also run Regina on save; the server builds itself from the grammar
repository when no compiled rexx.so is around."
  :type '(repeat string)
  :group 'rexx-ts)

(defun rexx-eglot-setup ()
  "Register `rexx-lsp-program' with Eglot for Rexx buffers.
Idempotent; call it once from your configuration.  Afterwards
`M-x eglot' in a `rexx-ts-mode' buffer talks to rexx-lsp, and
Flymake displays the server's diagnostics."
  (interactive)
  (require 'eglot)
  (add-to-list 'eglot-server-programs
               `((rexx-ts-mode) . ,rexx-lsp-program)))

(defun rexx-eglot ()
  "Start or reconnect Eglot for the current Rexx buffer.
Registers the server with `rexx-eglot-setup' first."
  (interactive)
  (rexx-eglot-setup)
  (call-interactively #'eglot))

;;; Hook registration

;;;###autoload
(defun rexx-tools-setup ()
  "Enable `rexx-check' support and bind the working keys for Rexx.
Add this to `rexx-ts-mode-hook' and/or `rexx-mode-hook'."
  (interactive)
  (add-hook 'flymake-diagnostic-functions #'rexx-flymake-backend nil t)
  (local-set-key (kbd "C-c C-r") #'rexx-run)
  (local-set-key (kbd "C-c C-k") #'rexx-check))

(provide 'rexx-tools)
;;; rexx-tools.el ends here

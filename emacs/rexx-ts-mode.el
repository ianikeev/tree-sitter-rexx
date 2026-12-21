;;; rexx-ts-mode.el --- Tree-sitter major mode for Rexx -*- lexical-binding: t; -*-

;; SPDX-License-Identifier: GPL-3.0-or-later
;; Copyright (C) 2026 Igor Anikeev

;; Author: Igor Anikeev
;; URL: https://github.com/ianikeev/tree-sitter-rexx
;; Version: 0.2.0
;; Package-Requires: ((emacs "30.1"))
;; Keywords: languages, rexx, tree-sitter, oorexx, regina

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

;; A tree-sitter based major mode for the Rexx programming language
;; (classic Rexx and ooRexx).  It expects the grammar shared library
;; (rexx.so) to be available — see the repository README for
;; `make install-emacs' or `treesit-install-language-grammar' setup.
;;
;; Features: font locking (keywords, strings, numbers, built-ins,
;; messages, directives), simple indentation, imenu over ooRexx
;; classes, methods, routines, attributes and labels, and the usual
;; comment support.  Diagnostics come from Flymake (see rexx-tools.el)
;; or Eglot once a Rexx language server exists.

;;; Code:

(require 'treesit)

(declare-function treesit-parser-create "treesit")
(declare-function treesit-font-lock-rules "treesit")
(declare-function treesit-major-mode-setup "treesit")

(defgroup rexx-ts nil
  "Rexx editing via tree-sitter."
  :group 'languages
  :link '(url-link "https://github.com/ianikeev/tree-sitter-rexx"))

(defcustom rexx-ts-indent-offset 3
  "Indentation offset for nested Rexx blocks."
  :type 'integer
  :group 'rexx-ts)

;;; Keyword data (mirror grammar.js — keep in sync)

(defconst rexx-ts-mode--keywords
  '("ADDRESS" "ARG" "CALL" "DO" "DROP" "ELSE" "END" "EXIT" "IF"
    "INTERPRET" "ITERATE" "LEAVE" "LOWER" "CASELESS" "NUMERIC" "PARSE"
    "PROCEDURE" "PULL" "PUSH" "QUEUE" "REPLY" "RETURN" "SAY" "SELECT"
    "SIGNAL" "THEN" "TRACE" "UPPER" "USE" "WHEN" "OTHERWISE" "WITH"
    "TO" "BY" "FOR" "WHILE" "UNTIL" "OVER" "FOREVER" "ON" "OFF" "NAME"
    "VALUE" "VAR" "VERSION" "SOURCE" "NOSOURCE" "LINEIN" "DIGITS"
    "FUZZ" "FORM" "SCIENTIFIC" "ENGINEERING" "EXPOSE" "STRICT"
    "LOCAL" "OPTIONS" "LOOP" "LABEL" "COUNTER" "INDEX" "ITEM"
    "CONTINUE" "MESSAGE" "CLASS" "ARGUMENTS" "ARRAY" "ADDITIONAL"
    "DESCRIPTION" "PROPAGATE" "USER" "ANY" "HALT" "NOMETHOD"
    "NOSTRING" "NOVALUE" "ALL" "CONDITION" "PROLOG" "NOPROLOG"
    "ABSTRACT" "DELEGATE" "EXTERNAL" "LIBRARY" "NAMESPACE"
    "METACLASS" "MIXINCLASS" "SUBCLASS" "INHERIT" "PACKAGE"
    "PROTECTED" "UNPROTECTED" "GUARDED" "UNGUARDED" "GET" "SET"
    "ATTRIBUTE" "PUBLIC" "PRIVATE" "INPUT" "OUTPUT" "STEM" "STREAM"
    "USING" "NORMAL" "REPLACE" "APPEND" "ERROR" "FAILURE" "SYNTAX"
    "NOTREADY" "LOSTDIGITS" "RAISE" "FORWARD" "GUARD" "NOP")
  "Rexx keywords, in the canonical spelling used by the grammar.
Keep in sync with queries/highlights.scm.")

(defconst rexx-ts-mode--directive-keywords
  '("::CLASS" "::METHOD" "::ROUTINE" "::ATTRIBUTE" "::CONSTANT"
    "::OPTIONS" "::REQUIRES" "::ANNOTATE" "::RESOURCE")
  "ooRexx directive keywords.")

(defconst rexx-ts-mode--builtins-regexp
  (concat "\\_<"
          (regexp-opt
           '("ABBREV" "ABS" "ADDRESS" "ARG" "B2X" "BITAND" "BITOR" "BITXOR"
             "BITCHG" "BITCLR" "BITSET" "BITTEST" "CENTER" "CENTRE"
             "CHARIN" "CHAROUT" "CHARS" "CHANGESTR" "COMPARE" "COPIES"
             "COUNTSTR" "DATATYPE" "DATE" "DELCSTR" "DELSTR" "DELWORD"
             "DIGITS" "D2C" "D2X" "ERRORTEXT" "FILESPEC" "FORM" "FORMAT"
             "FUZZ" "GETLINE" "INSERT" "JUSTIFY" "LASTPOS" "LEFT" "LENGTH"
             "LINEIN" "LINEOUT" "LINES" "LOWCASE" "MAX" "MIN" "OVERLAY"
             "POS" "QUEUED" "RANDOM" "REVERSE" "RIGHT" "SIGN" "SOURCELINE"
             "SPACE" "STREAM" "STRIP" "SUBSTR" "SUBWORD" "TIME" "TRACE"
             "TRANSLATE" "TRUNC" "UPPER" "VALUE" "VERIFY" "WORD"
             "WORDINDEX" "WORDLENGTH" "WORDPOS" "WORDS" "X2B" "X2C" "X2D"
             "XRANGE" "EXP" "LOG" "LOG10" "SQRT" "SYMBOL" "STORAGE"
             "RXQUEUE" "RXSUBCOM" "SYSLOADFUNCS" "SYSGETMESSAGE")
           'words)
          "\\_>")
  "Regexp matching classic Rexx and ooRexx built-in function names.")

;;; Font locking

(defun rexx-ts-mode--font-lock-settings ()
  "Build the treesit font-lock settings for `rexx-ts-mode'."
  (treesit-font-lock-rules
   :language 'rexx
   :feature 'comment
   '((block_comment) @font-lock-comment-face
     (line_comment) @font-lock-comment-face)

   :language 'rexx
   :feature 'string
   '((string) @font-lock-string-face
     (hex_literal) @font-lock-string-face
     (bin_literal) @font-lock-string-face)

   :language 'rexx
   :feature 'keyword
   `([,@rexx-ts-mode--keywords] @font-lock-keyword-face
     [,@rexx-ts-mode--directive-keywords] @font-lock-preprocessor-face)

   :language 'rexx
   :feature 'number
   '((number) @font-lock-number-face
     (resource_body) @font-lock-string-face)

   :language 'rexx
   :feature 'operator
   '(["+" "-" "*" "/" "%" "//" "**" "||" "&" "|" "&&"
      "=" "\\=" "<" ">" "<=" ">=" "==" "\\==" "<>" "><"
      "<<" ">>" "~" "~~"
      "+=" "-=" "*=" "/=" "%=" "//=" "||=" "&=" "|=" "&&=" "**="]
     @font-lock-operator-face)

   :language 'rexx
   :feature 'definition
   '((class_directive name: (identifier) @font-lock-type-face)
     (method_directive name: (identifier) @font-lock-function-name-face)
     (routine_directive name: (identifier) @font-lock-function-name-face)
     (attribute_directive name: (identifier) @font-lock-property-name-face)
     (constant_directive name: (identifier) @font-lock-constant-face)
     (label name: (identifier) @font-lock-constant-face))

   :language 'rexx
   :feature 'function-call
   '((postfix_expr
      (identifier) @font-lock-function-call-face
      .
      (paren_or_args))
     (identifier ,rexx-ts-mode--builtins-regexp
                 @font-lock-builtin-face))

   :language 'rexx
   :feature 'variable
   '((assignment
      name: (identifier) @font-lock-variable-name-face))))

;;; Indentation

(defvar rexx-ts-mode--indent-rules
  `((rexx
     ((parent-is "program") column-0 0)
     ((node-is "END") column-0 0)
     ((node-is "ELSE") column-0 0)
     ((node-is "WHEN") column-0 0)
     ((node-is "OTHERWISE") column-0 0)
     ((parent-is "do_block") parent-bol rexx-ts-indent-offset)
     ((parent-is "select_statement") parent-bol rexx-ts-indent-offset)
     ((parent-is "when_clause") parent-bol rexx-ts-indent-offset)
     ((parent-is "otherwise_clause") parent-bol rexx-ts-indent-offset)
     ((parent-is "then_branch") parent-bol rexx-ts-indent-offset)
     ((parent-is "else_branch") parent-bol rexx-ts-indent-offset)))
  "Simple indent rules for `rexx-ts-mode'.")

;;; Imenu

(defun rexx-ts-mode--imenu-index ()
  "Build an imenu index of ooRexx definitions and labels for this buffer."
  (let* ((node (treesit-buffer-root-node 'rexx))
         (captures (treesit-query-capture
                    node
                    '((class_directive name: (identifier) @name)
                      (method_directive name: (identifier) @name)
                      (routine_directive name: (identifier) @name)
                      (attribute_directive name: (identifier) @name)
                      (constant_directive name: (identifier) @name)
                      (label name: (identifier) @name))))
         (classes ()) (methods ()) (routines ())
         (attributes ()) (constants ()) (labels ()))
    (dolist (cap captures)
      (let* ((node (cdr cap))
             (name (treesit-node-text node t))
             (parent (treesit-node-parent node))
             (entry (cons name (treesit-node-start node)))
             (bucket (pcase (treesit-node-type parent)
                       ("class_directive" 'classes)
                       ("method_directive" 'methods)
                       ("routine_directive" 'routines)
                       ("attribute_directive" 'attributes)
                       ("constant_directive" 'constants)
                       (_ 'labels))))
        (set bucket (append (symbol-value bucket) (list entry)))))
    (nreverse
     (delq nil
           (list
            (when classes (cons "Classes" (nreverse classes)))
            (when methods (cons "Methods" (nreverse methods)))
            (when routines (cons "Routines" (nreverse routines)))
            (when attributes (cons "Attributes" (nreverse attributes)))
            (when constants (cons "Constants" (nreverse constants)))
            (when labels (cons "Labels" (nreverse labels))))))))

;;; Mode definition

(defvar rexx-ts-mode-syntax-table
  (let ((table (make-syntax-table)))
    (modify-syntax-entry ?_ "w" table)
    (modify-syntax-entry ?. "w" table)
    (modify-syntax-entry ?! "w" table)
    (modify-syntax-entry ?? "w" table)
    (modify-syntax-entry ?# "w" table)
    (modify-syntax-entry ?$ "w" table)
    table)
  "Syntax table for `rexx-ts-mode'.

Rexx symbol constituents (dot, bang, question mark, hash, dollar)
are word characters so compound symbols like `foo.bar.1' and
dot-classes like `.nil' complete as one word.")

;;;###autoload
(define-derived-mode rexx-ts-mode prog-mode "Rexx[TS]"
  "Major mode for editing Rexx (classic and ooRexx) with tree-sitter."
  :syntax-table rexx-ts-mode-syntax-table
  (when (treesit-ready-p 'rexx)
    (setq-local treesit-font-lock-settings (rexx-ts-mode--font-lock-settings))
    (setq-local treesit-font-lock-feature-list
                '((comment string keyword)
                  (number definition operator)
                  (function-call variable)
                  ()))
    (setq-local treesit-simple-indent-rules rexx-ts-mode--indent-rules)
    (setq-local comment-start "/* ")
    (setq-local comment-end " */")
    (setq-local comment-multi-line t)
    (setq-local comment-start-skip "/\\*+ *")
    (setq-local imenu-create-index-function #'rexx-ts-mode--imenu-index)
    (treesit-major-mode-setup)))

;;; Registration

;;;###autoload
(add-to-list 'auto-mode-alist '("\\.rexx?\\'" . rexx-ts-mode))

;;;###autoload
(add-to-list 'interpreter-mode-alist '("rexx\\|regina" . rexx-ts-mode))

(provide 'rexx-ts-mode)
;;; rexx-ts-mode.el ends here

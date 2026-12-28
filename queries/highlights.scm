; SPDX-License-Identifier: GPL-3.0-or-later
;
; tree-sitter-rexx — syntax highlighting queries.
;
; Copyright (C) 2026 Igor Anikeev
; This file is part of tree-sitter-rexx and is licensed under the
; GNU GPL, version 3 or later.  See the LICENSE file in the repository
; root for details.
;
; Node names mirror grammar.js. Ordinary keywords are anonymous nodes
; written in canonical uppercase spelling. Contextual ooRexx instruction
; words are aliased to identifier in symbol contexts, so they retain
; identifier highlighting there.
; ---- comments ----

(block_comment) @comment
(line_comment) @comment

; ---- strings and numbers ----

(string) @string
(hex_literal) @string
(bin_literal) @string
(number) @number

; the raw data of a ::RESOURCE directive is not Rexx at all
(resource_body) @string.special

; ---- keywords ----

[
  "ADDRESS" "ARG" "CALL" "DO" "DROP" "ELSE" "END" "EXIT" "IF"
  "INTERPRET" "ITERATE" "LEAVE" "LOWER" "CASELESS" "NUMERIC" "PARSE"
  "PROCEDURE" "PULL" "PUSH" "QUEUE" "REPLY" "RETURN" "SAY" "SELECT"
  "SIGNAL" "THEN" "TRACE" "UPPER" "USE" "WHEN" "OTHERWISE" "WITH"
  "TO" "BY" "FOR" "WHILE" "UNTIL" "OVER" "FOREVER" "ON" "OFF" "NAME"
  "VALUE" "VAR" "VERSION" "SOURCE" "NOSOURCE" "LINEIN" "DIGITS" "FUZZ"
  "FORM" "SCIENTIFIC" "ENGINEERING" "EXPOSE" "STRICT" "LOCAL" "OPTIONS"
  "LOOP" "LABEL" "COUNTER" "INDEX" "ITEM" "CONTINUE" "MESSAGE" "CLASS"
  "ARGUMENTS" "ARRAY" "ADDITIONAL" "DESCRIPTION" "PROPAGATE" "USER"
  "ANY" "HALT" "NOMETHOD" "NOSTRING" "NOVALUE" "ALL" "CONDITION"
  "PROLOG" "NOPROLOG" "ABSTRACT" "DELEGATE" "EXTERNAL" "LIBRARY"
  "NAMESPACE" "METACLASS" "MIXINCLASS" "SUBCLASS"
  "INHERIT" "PACKAGE" "PROTECTED" "UNPROTECTED" "GUARDED" "UNGUARDED"
  "GET" "SET" "ATTRIBUTE" "PUBLIC" "PRIVATE" "INPUT" "OUTPUT" "STEM"
  "STREAM" "USING" "NORMAL" "REPLACE" "APPEND" "ERROR" "FAILURE"
  "SYNTAX" "NOTREADY" "LOSTDIGITS" "RAISE" "FORWARD" "GUARD" "NOP"
] @keyword

; ---- ooRexx directives ----

[
  "::CLASS" "::METHOD" "::ROUTINE" "::ATTRIBUTE" "::CONSTANT"
  "::OPTIONS" "::REQUIRES" "::ANNOTATE" "::RESOURCE"
] @keyword.directive

; ---- functions and messages ----

; A call is an identifier immediately followed by an argument list —
; either wrapped in a postfix_expr (first term) or abutting a previous
; term in a concatenation chain.
(postfix_expr
  (identifier) @function.call
  .
  (paren_or_args))

((identifier) @function.call
  .
  (paren_or_args))

(message_part
  ["~" "~~"] @operator
  .
  (identifier) @function.method.call)

; ---- variables ----

(assignment
  name: (identifier) @variable)

(label
  name: (identifier) @label)

; ooRexx class/method/routine/attribute names in directives
(class_directive
  name: (identifier) @type)

(method_directive
  name: (identifier) @function)

(routine_directive
  name: (identifier) @function)

(attribute_directive
  name: (identifier) @property)

(constant_directive
  name: (identifier) @constant)

; ---- operators ----

[
  "+" "-" "*" "/" "%" "//" "**" "||" "&" "|" "&&"
  "=" "\\=" "¬=" "<>" "><" "<" ">" "<=" ">="
  "==" "\\==" "¬==" "<<" ">>" "<<=" ">>=" "~" "~~"
  "+=" "-=" "*=" "/=" "%=" "//=" "||=" "&=" "|=" "&&=" "**="
] @operator

; ---- punctuation ----

["(" ")" "[" "]" "," ";" ":"] @punctuation.delimiter

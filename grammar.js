// SPDX-License-Identifier: GPL-3.0-or-later
/*
 * tree-sitter-rexx — a tree-sitter grammar for the Rexx programming language.
 *
 * Coverage (v0.2):
 *   - classic Rexx: all common instructions, PARSE templates, DO/SELECT
 *     blocks, expressions with Rexx operator precedence, TRACE, ADDRESS
 *     (incl. WITH I/O redirection), INTERPRET, OPTIONS, SIGNAL/CALL
 *     condition handlers, labels, external commands
 *   - ooRexx: all nine directives (::CLASS ::METHOD ::ROUTINE ::ATTRIBUTE
 *     ::CONSTANT ::OPTIONS ::REQUIRES ::ANNOTATE ::RESOURCE), ~ and ~~
 *     messaging with the :SUPER suffix, [ ] indexing, extended
 *     assignments (a += 1), USE ARG/USE LOCAL, EXPOSE, GUARD, REPLY,
 *     RAISE, FORWARD, LOOP with LABEL/COUNTER/OVER
 *
 * Copyright (C) 2026 Igor Anikeev
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

/**
 * Design notes
 * ------------
 * Rexx has *no reserved words* and every keyword is case-insensitive:
 * `sAy`/`Say`/`SAY` are the same token, and an instruction keyword is
 * recognised only as the first token of a clause whose second token
 * does not start with `=` (assignment) or `:` (label) — elsewhere it
 * is an ordinary symbol (`then = 5; say then`, `say:`, `if = 5` are
 * all legal).
 *
 * The grammar models both properties with one mechanism:
 *   - every keyword is a NAMED hidden token rule (`_kw_say`, ...) whose
 *     regex carries one character class per letter, so all case
 *     permutations lex as that single token;
 *   - the token is `alias()`ed per use site: to the canonical uppercase
 *     anonymous node where the grammar expects the keyword, and to
 *     `$.identifier` in assignment targets, label names and variable
 *     terms.  Because it is one shared token, the LR state after
 *     shifting it carries ALL continuations and GLR prunes the
 *     impossible ones at the next token — the spec's recognition rule
 *     expressed structurally (`guard = 3` is an assignment, `guard on`
 *     is a GUARD instruction, `say:` is a label).
 * A single broad `identifier` token covers every other symbol.
 *
 * Two constructs need an external scanner:
 *   - nestable block comments (Rexx comments nest per ANSI X3.274),
 *   - the clause continuation: a trailing comma before end-of-line.
 *
 * Known limitations (documented in README.md):
 *   - a bare ooRexx instruction word at clause start is interpreted as
 *     an instruction where that word has a valid instruction form; the
 *     Rexx standard itself forbids a command there, so this matches
 *     the spec,
 *   - `a (b)` is parsed as a function call, not a blank-concatenation
 *     of `a` with `(b)`, and `3 -2` reads as subtraction rather than
 *     the abuttal of `3` with `-2` (tree-sitter is
 *     whitespace-insensitive; only evaluation semantics differ),
 *   - VM/CMS-only instructions (FIND, GET, LOCATE, ...) are not
 *     covered; such clauses fall back to the command catch-all,
 *   - directive options are matched anywhere after the ::keyword (they
 *     may span lines — a superset of real ooRexx, which ends a
 *     directive at end-of-line),
 *   - ::RESOURCE data is a raw blob terminated by a `::END` line;
 *     custom `END` delimiters are absorbed into the blob (it still
 *     parses), and data lines starting with `::` cannot be represented.
 */

/**
 * Build a fully case-insensitive regex for a keyword: one character
 * class per letter matches every case permutation (SAY, Say, say, sAY,
 * SAy, sAy, SaY, saY, ...).  Non-letters are escaped literally.
 */
function ciPattern(word) {
  return word.split('').map((ch) => {
    const lower = ch.toLowerCase();
    const upper = ch.toUpperCase();
    if (lower !== upper) return `[${upper}${lower}]`;
    return ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }).join('');
}

/**
 * Directive keywords (`::CLASS`, ...) keep an inline token: `::` cannot
 * start a symbol, so they never compete with assignments or labels and
 * need no sharing.  Still fully case-insensitive.
 */
function dkw(word) {
  const upper = word.toUpperCase();
  return alias(token(prec(1, new RegExp(ciPattern(upper)))), upper);
}

/* Every other keyword is a NAMED hidden token rule (see the `_kw_*`
 * rules below).  One token per word means the same spelling is one
 * lexer token everywhere: where an instruction, an assignment target
 * and a label are all possible, the parser state after shifting the
 * token carries all continuations and GLR prunes the impossible ones
 * at the next token — the Rexx spec's recognition rule ("a keyword
 * instruction is recognized only if its keyword is the first token in
 * a clause and the second token does not start with `=` or `:`")
 * expressed structurally.  Per-site `alias()` calls decide how the
 * token is displayed: as the canonical uppercase anonymous node in an
 * instruction, as an `identifier` node where it is used as a variable
 * or label name.
 */
module.exports = grammar({
  name: 'rexx',

  externals: $ => [
    $.block_comment,
    $.comma_newline,
    $.omitted_arg,
    $.empty_first_arg,
    $.resource_body,
  ],

  extras: $ => [
    /[ \t\r]+/,
    $.block_comment,
    $.line_comment,
    $.comma_newline,
  ],

  word: $ => $.identifier,

  supertypes: $ => [
    $.clause,
    $._instruction,
    $.directive,
  ],

  conflicts: $ => [
    [$.command],
    [$.command, $._plain_primary],
    // `do counter ct` vs `do counter 5`: the COUNTER name is optional,
    // so the following identifier/number may belong to either the
    // COUNTER phrase or the next do-spec item.
    [$._do_spec],
    [$.assignment, $.loop_control],
    // Trailing optional keyword phrases vs. reducing the instruction
    // and starting a new clause spelled the same way (`signal off
    // error name foo` vs `signal off error; name = x`).  The keyword
    // token is shared, so GLR keeps both readings until the next
    // token decides.
  ],

  rules: {
    program: $ => repeat(choice($._terminator, $.clause)),


    _terminator: $ => choice('\n', ';'),

    clause: $ => choice(
      $._instruction,
      $.assignment,
      $.label,
      $.command,
      $.message_assignment,
      $.directive,
    ),

    /* ------------------------------------------------------------- *
     *  Lexical tokens
     * ------------------------------------------------------------- */

    // Rexx symbols: simple (foo), compound (foo.bar.baz), stems (foo.) and
    // dot-classes (.nil).  One lexer token; keywords are separate tokens.
    identifier: _ => /[A-Za-z@#$!?_.][A-Za-z0-9@#$!?_.]*/,

    number: _ => /[0-9][0-9_]*(\.[0-9_]+)?([eE][+-]?[0-9]+)?/,

    // 'C1'x / 'C1 2d'X — hex string, content hex digits and blanks only.
    hex_literal: _ => /'[0-9a-fA-F \t]*'[xX]|"[0-9a-fA-F \t]*"[xX]/,

    // '0101'b — binary string.
    bin_literal: _ => /'[01 \t]*'[bB]|"[01 \t]*"[bB]/,

    // '...' or "..." with quote doubling ('don''t').  Strings never span
    // lines.
    string: _ => /'[^'\n]*'|"[^"\n]*"/,

    // ooRexx/Regina line comments.  Two ADJACENT minus signs are always a
    // comment (verified against Regina 3.9.5: `say 5--3` prints 5), while
    // `- -` is a binary minus followed by a unary minus.
    line_comment: _ => token(/--[^\n]*/),

    // Trace settings ('?i', 'results', 'off', ...) — lexically stronger
    // than `identifier` so `trace off` attaches to the TRACE instruction
    // instead of degenerating into a command clause.  The token is only
    // valid where the grammar expects it, so plain `off` elsewhere still
    // lexes as an identifier.
    trace_setting: $ => token(prec(1, /[?+!-]*[A-Za-z]+/)),

    /* ------------------------ Keyword tokens ------------------- *
     *  One named token per word, shared via alias() everywhere the
     *  spelling can occur (instruction, assignment target, label,
     *  variable term).  prec 1 wins the tie against the `word`
     *  identifier where both are expected; VALUE uses 2 to keep
     *  `trace value expr` against the trace_setting token (prec 1).
     * ----------------------------------------------------------- */
    _kw_abstract: _ => token(prec(1, /[Aa][Bb][Ss][Tt][Rr][Aa][Cc][Tt]/)),
    _kw_additional: _ => token(prec(1, /[Aa][Dd][Dd][Ii][Tt][Ii][Oo][Nn][Aa][Ll]/)),
    _kw_address: _ => token(prec(1, /[Aa][Dd][Dd][Rr][Ee][Ss][Ss]/)),
    _kw_all: _ => token(prec(1, /[Aa][Ll][Ll]/)),
    _kw_any: _ => token(prec(1, /[Aa][Nn][Yy]/)),
    _kw_append: _ => token(prec(1, /[Aa][Pp][Pp][Ee][Nn][Dd]/)),
    _kw_arg: _ => token(prec(1, /[Aa][Rr][Gg]/)),
    _kw_arguments: _ => token(prec(1, /[Aa][Rr][Gg][Uu][Mm][Ee][Nn][Tt][Ss]/)),
    _kw_array: _ => token(prec(1, /[Aa][Rr][Rr][Aa][Yy]/)),
    _kw_attribute: _ => token(prec(1, /[Aa][Tt][Tt][Rr][Ii][Bb][Uu][Tt][Ee]/)),
    _kw_by: _ => token(prec(1, /[Bb][Yy]/)),
    _kw_call: _ => token(prec(1, /[Cc][Aa][Ll][Ll]/)),
    _kw_caseless: _ => token(prec(1, /[Cc][Aa][Ss][Ee][Ll][Ee][Ss][Ss]/)),
    _kw_class: _ => token(prec(1, /[Cc][Ll][Aa][Ss][Ss]/)),
    _kw_condition: _ => token(prec(1, /[Cc][Oo][Nn][Dd][Ii][Tt][Ii][Oo][Nn]/)),
    _kw_constant: _ => token(prec(1, /[Cc][Oo][Nn][Ss][Tt][Aa][Nn][Tt]/)),
    _kw_continue: _ => token(prec(1, /[Cc][Oo][Nn][Tt][Ii][Nn][Uu][Ee]/)),
    _kw_counter: _ => token(prec(1, /[Cc][Oo][Uu][Nn][Tt][Ee][Rr]/)),
    _kw_delegate: _ => token(prec(1, /[Dd][Ee][Ll][Ee][Gg][Aa][Tt][Ee]/)),
    _kw_description: _ => token(prec(1, /[Dd][Ee][Ss][Cc][Rr][Ii][Pp][Tt][Ii][Oo][Nn]/)),
    _kw_digits: _ => token(prec(1, /[Dd][Ii][Gg][Ii][Tt][Ss]/)),
    _kw_do: _ => token(prec(1, /[Dd][Oo]/)),
    _kw_drop: _ => token(prec(1, /[Dd][Rr][Oo][Pp]/)),
    _kw_else: _ => token(prec(1, /[Ee][Ll][Ss][Ee]/)),
    _kw_end: _ => token(prec(1, /[Ee][Nn][Dd]/)),
    _kw_engineering: _ => token(prec(1, /[Ee][Nn][Gg][Ii][Nn][Ee][Ee][Rr][Ii][Nn][Gg]/)),
    _kw_error: _ => token(prec(1, /[Ee][Rr][Rr][Oo][Rr]/)),
    _kw_exit: _ => token(prec(1, /[Ee][Xx][Ii][Tt]/)),
    _kw_expose: _ => token(prec(1, /[Ee][Xx][Pp][Oo][Ss][Ee]/)),
    _kw_external: _ => token(prec(1, /[Ee][Xx][Tt][Ee][Rr][Nn][Aa][Ll]/)),
    _kw_failure: _ => token(prec(1, /[Ff][Aa][Ii][Ll][Uu][Rr][Ee]/)),
    _kw_for: _ => token(prec(1, /[Ff][Oo][Rr]/)),
    _kw_forever: _ => token(prec(1, /[Ff][Oo][Rr][Ee][Vv][Ee][Rr]/)),
    _kw_form: _ => token(prec(1, /[Ff][Oo][Rr][Mm]/)),
    _kw_forward: _ => token(prec(1, /[Ff][Oo][Rr][Ww][Aa][Rr][Dd]/)),
    _kw_fuzz: _ => token(prec(1, /[Ff][Uu][Zz][Zz]/)),
    _kw_get: _ => token(prec(1, /[Gg][Ee][Tt]/)),
    _kw_guard: _ => token(prec(1, /[Gg][Uu][Aa][Rr][Dd]/)),
    _kw_guarded: _ => token(prec(1, /[Gg][Uu][Aa][Rr][Dd][Ee][Dd]/)),
    _kw_halt: _ => token(prec(1, /[Hh][Aa][Ll][Tt]/)),
    _kw_if: _ => token(prec(1, /[Ii][Ff]/)),
    _kw_index: _ => token(prec(1, /[Ii][Nn][Dd][Ee][Xx]/)),
    _kw_inherit: _ => token(prec(1, /[Ii][Nn][Hh][Ee][Rr][Ii][Tt]/)),
    _kw_input: _ => token(prec(1, /[Ii][Nn][Pp][Uu][Tt]/)),
    _kw_interpret: _ => token(prec(1, /[Ii][Nn][Tt][Ee][Rr][Pp][Rr][Ee][Tt]/)),
    _kw_item: _ => token(prec(1, /[Ii][Tt][Ee][Mm]/)),
    _kw_iterate: _ => token(prec(1, /[Ii][Tt][Ee][Rr][Aa][Tt][Ee]/)),
    _kw_label: _ => token(prec(1, /[Ll][Aa][Bb][Ee][Ll]/)),
    _kw_leave: _ => token(prec(1, /[Ll][Ee][Aa][Vv][Ee]/)),
    _kw_library: _ => token(prec(1, /[Ll][Ii][Bb][Rr][Aa][Rr][Yy]/)),
    _kw_linein: _ => token(prec(1, /[Ll][Ii][Nn][Ee][Ii][Nn]/)),
    _kw_local: _ => token(prec(1, /[Ll][Oo][Cc][Aa][Ll]/)),
    _kw_loop: _ => token(prec(1, /[Ll][Oo][Oo][Pp]/)),
    _kw_lostdigits: _ => token(prec(1, /[Ll][Oo][Ss][Tt][Dd][Ii][Gg][Ii][Tt][Ss]/)),
    _kw_lower: _ => token(prec(1, /[Ll][Oo][Ww][Ee][Rr]/)),
    _kw_message: _ => token(prec(1, /[Mm][Ee][Ss][Ss][Aa][Gg][Ee]/)),
    _kw_metaclass: _ => token(prec(1, /[Mm][Ee][Tt][Aa][Cc][Ll][Aa][Ss][Ss]/)),
    _kw_method: _ => token(prec(1, /[Mm][Ee][Tt][Hh][Oo][Dd]/)),
    _kw_mixinclass: _ => token(prec(1, /[Mm][Ii][Xx][Ii][Nn][Cc][Ll][Aa][Ss][Ss]/)),
    _kw_name: _ => token(prec(1, /[Nn][Aa][Mm][Ee]/)),
    _kw_namespace: _ => token(prec(1, /[Nn][Aa][Mm][Ee][Ss][Pp][Aa][Cc][Ee]/)),
    _kw_nomethod: _ => token(prec(1, /[Nn][Oo][Mm][Ee][Tt][Hh][Oo][Dd]/)),
    _kw_nop: _ => token(prec(1, /[Nn][Oo][Pp]/)),
    _kw_noprolog: _ => token(prec(1, /[Nn][Oo][Pp][Rr][Oo][Ll][Oo][Gg]/)),
    _kw_normal: _ => token(prec(1, /[Nn][Oo][Rr][Mm][Aa][Ll]/)),
    _kw_nosource: _ => token(prec(1, /[Nn][Oo][Ss][Oo][Uu][Rr][Cc][Ee]/)),
    _kw_nostring: _ => token(prec(1, /[Nn][Oo][Ss][Tt][Rr][Ii][Nn][Gg]/)),
    _kw_notready: _ => token(prec(1, /[Nn][Oo][Tt][Rr][Ee][Aa][Dd][Yy]/)),
    _kw_novalue: _ => token(prec(1, /[Nn][Oo][Vv][Aa][Ll][Uu][Ee]/)),
    _kw_numeric: _ => token(prec(1, /[Nn][Uu][Mm][Ee][Rr][Ii][Cc]/)),
    _kw_off: _ => token(prec(1, /[Oo][Ff][Ff]/)),
    _kw_on: _ => token(prec(1, /[Oo][Nn]/)),
    _kw_options: _ => token(prec(1, /[Oo][Pp][Tt][Ii][Oo][Nn][Ss]/)),
    _kw_otherwise: _ => token(prec(1, /[Oo][Tt][Hh][Ee][Rr][Ww][Ii][Ss][Ee]/)),
    _kw_output: _ => token(prec(1, /[Oo][Uu][Tt][Pp][Uu][Tt]/)),
    _kw_over: _ => token(prec(1, /[Oo][Vv][Ee][Rr]/)),
    _kw_package: _ => token(prec(1, /[Pp][Aa][Cc][Kk][Aa][Gg][Ee]/)),
    _kw_parse: _ => token(prec(1, /[Pp][Aa][Rr][Ss][Ee]/)),
    _kw_private: _ => token(prec(1, /[Pp][Rr][Ii][Vv][Aa][Tt][Ee]/)),
    _kw_procedure: _ => token(prec(1, /[Pp][Rr][Oo][Cc][Ee][Dd][Uu][Rr][Ee]/)),
    _kw_prolog: _ => token(prec(1, /[Pp][Rr][Oo][Ll][Oo][Gg]/)),
    _kw_propagate: _ => token(prec(1, /[Pp][Rr][Oo][Pp][Aa][Gg][Aa][Tt][Ee]/)),
    _kw_protected: _ => token(prec(1, /[Pp][Rr][Oo][Tt][Ee][Cc][Tt][Ee][Dd]/)),
    _kw_public: _ => token(prec(1, /[Pp][Uu][Bb][Ll][Ii][Cc]/)),
    _kw_pull: _ => token(prec(1, /[Pp][Uu][Ll][Ll]/)),
    _kw_push: _ => token(prec(1, /[Pp][Uu][Ss][Hh]/)),
    _kw_queue: _ => token(prec(1, /[Qq][Uu][Ee][Uu][Ee]/)),
    _kw_raise: _ => token(prec(1, /[Rr][Aa][Ii][Ss][Ee]/)),
    _kw_replace: _ => token(prec(1, /[Rr][Ee][Pp][Ll][Aa][Cc][Ee]/)),
    _kw_reply: _ => token(prec(1, /[Rr][Ee][Pp][Ll][Yy]/)),
    _kw_return: _ => token(prec(1, /[Rr][Ee][Tt][Uu][Rr][Nn]/)),
    _kw_routine: _ => token(prec(1, /[Rr][Oo][Uu][Tt][Ii][Nn][Ee]/)),
    _kw_say: _ => token(prec(1, /[Ss][Aa][Yy]/)),
    _kw_scientific: _ => token(prec(1, /[Ss][Cc][Ii][Ee][Nn][Tt][Ii][Ff][Ii][Cc]/)),
    _kw_select: _ => token(prec(1, /[Ss][Ee][Ll][Ee][Cc][Tt]/)),
    _kw_set: _ => token(prec(1, /[Ss][Ee][Tt]/)),
    _kw_signal: _ => token(prec(1, /[Ss][Ii][Gg][Nn][Aa][Ll]/)),
    _kw_source: _ => token(prec(1, /[Ss][Oo][Uu][Rr][Cc][Ee]/)),
    _kw_stem: _ => token(prec(1, /[Ss][Tt][Ee][Mm]/)),
    _kw_stream: _ => token(prec(1, /[Ss][Tt][Rr][Ee][Aa][Mm]/)),
    _kw_strict: _ => token(prec(1, /[Ss][Tt][Rr][Ii][Cc][Tt]/)),
    _kw_subclass: _ => token(prec(1, /[Ss][Uu][Bb][Cc][Ll][Aa][Ss][Ss]/)),
    _kw_syntax: _ => token(prec(1, /[Ss][Yy][Nn][Tt][Aa][Xx]/)),
    _kw_then: _ => token(prec(1, /[Tt][Hh][Ee][Nn]/)),
    _kw_to: _ => token(prec(1, /[Tt][Oo]/)),
    _kw_trace: _ => token(prec(1, /[Tt][Rr][Aa][Cc][Ee]/)),
    _kw_unguarded: _ => token(prec(1, /[Uu][Nn][Gg][Uu][Aa][Rr][Dd][Ee][Dd]/)),
    _kw_unprotected: _ => token(prec(1, /[Uu][Nn][Pp][Rr][Oo][Tt][Ee][Cc][Tt][Ee][Dd]/)),
    _kw_until: _ => token(prec(1, /[Uu][Nn][Tt][Ii][Ll]/)),
    _kw_upper: _ => token(prec(1, /[Uu][Pp][Pp][Ee][Rr]/)),
    _kw_use: _ => token(prec(1, /[Uu][Ss][Ee]/)),
    _kw_user: _ => token(prec(1, /[Uu][Ss][Ee][Rr]/)),
    _kw_using: _ => token(prec(1, /[Uu][Ss][Ii][Nn][Gg]/)),
    _kw_value: _ => token(prec(2, /[Vv][Aa][Ll][Uu][Ee]/)),
    _kw_var: _ => token(prec(1, /[Vv][Aa][Rr]/)),
    _kw_version: _ => token(prec(1, /[Vv][Ee][Rr][Ss][Ii][Oo][Nn]/)),
    _kw_when: _ => token(prec(1, /[Ww][Hh][Ee][Nn]/)),
    _kw_while: _ => token(prec(1, /[Ww][Hh][Ii][Ll][Ee]/)),
    _kw_with: _ => token(prec(1, /[Ww][Ii][Tt][Hh]/)),

    /* ------------------------------------------------------------- *
     *  Expressions  (Rexx precedence, loosest first)
     *  comparison < logical < concat < additive < multiplicative
     *                                    < unary < power
     * ------------------------------------------------------------- */

    expr: $ => $._compare,

    _compare: $ => prec.right(-1, seq(
      $._logical,
      repeat(seq(
        choice(
          '=', '\\=', '¬=', '<>', '><',
          '<', '>', '<=', '>=',
          '==', '\\==', '¬==',
          '<<', '>>', '<<=', '>>=',
        ),
        $._logical,
      )),
    )),

    _logical: $ => prec.right(-2, seq(
      $._concat,
      repeat(seq(choice('&', '|', '&&'), $._concat)),
    )),

    // Blank or abutting juxtaposition is concatenation, as is ||.  An
    // abutting continuation term must not BEGIN with '(': otherwise
    // `obj~m(1)` would read as concat(obj~m, (1)) instead of attaching
    // (1) as the message argument list.  (Rexx is whitespace-sensitive
    // here — `obj~m (1)` with a blank is a concat — tree-sitter cannot
    // see the blank, so the call reading wins; see README limitations.)
    _concat: $ => prec.right(-3, seq(
      $._additive,
      repeat(choice(
        seq('||', $._additive),
        $._abutted,
      )),
    )),

    _abutted: $ => choice(
      seq(choice('\\', '¬'), $._unary),
      $._no_paren_additive,
    ),

    // Mirror of the operator chain above whose FIRST primary cannot be
    // a parenthesised group (see _concat).  Right-hand operands use the
    // normal chain, so `a - (b + 1)` still parses.
    _no_paren_additive: $ => prec.left(4, seq(
      $._no_paren_multiplicative,
      repeat(seq(choice('+', '-'), $._multiplicative)),
    )),

    _no_paren_multiplicative: $ => prec.left(5, seq(
      $._no_paren_unary,
      repeat(seq(choice('*', '/', '%', '//'), $._unary)),
    )),

    _no_paren_unary: $ => prec.right(6, choice(
      seq(choice('+', '-', '\\', '¬'), $._unary),
      $._no_paren_power,
    )),

    _no_paren_power: $ => prec.right(7, seq(
      $._no_paren_postfix,
      optional(seq('**', $._unary)),
    )),

    _no_paren_postfix: $ => prec.left(9, seq(
      $._no_paren_primary,
      repeat(choice($.paren_or_args, $.message_part, $.index_list)),
    )),

    _no_paren_primary: $ => prec(1, choice(
      $.string,
      $.hex_literal,
      $.bin_literal,
      $.number,
      prec.dynamic(5, alias($._kw_loop, $.identifier)),
      $.identifier,
      alias($._kw_use, $.identifier),
      alias($._kw_expose, $.identifier),
      alias($._kw_guard, $.identifier),
      alias($._kw_raise, $.identifier),
      alias($._kw_forward, $.identifier),
      alias($._kw_options, $.identifier),
    )),

    _additive: $ => prec.left(4, seq(
      $._multiplicative,
      repeat(seq(choice('+', '-'), $._multiplicative)),
    )),

    _multiplicative: $ => prec.left(5, seq(
      $._unary,
      repeat(seq(choice('*', '/', '%', '//'), $._unary)),
    )),

    _unary: $ => prec.right(6, choice(
      seq(choice('+', '-', '\\', '¬'), $._unary),
      $._power,
    )),

    _power: $ => prec.right(7, seq(
      $.postfix_expr,
      optional(seq('**', $._unary)),
    )),

    postfix_expr: $ => prec.left(9, seq(
      $._primary,
      repeat(choice(
        $.paren_or_args,
        $.message_part,
        $.index_list,
      )),
    )),

    _primary: $ => prec(1, choice(
      $.string,
      $.hex_literal,
      $.bin_literal,
      $.number,
      $.identifier,
      alias($._kw_use, $.identifier),
      alias($._kw_expose, $.identifier),
      alias($._kw_guard, $.identifier),
      alias($._kw_raise, $.identifier),
      alias($._kw_forward, $.identifier),
      alias($._kw_options, $.identifier),
      // `loop` doubles as the ooRexx LOOP-block introducer; inside an
      // expression it must stay an ordinary variable term
      // (`avar.=1.0''loop`).  The dynamic precedence makes the term
      // reading win the GLR race against a phantom block start.
      prec.dynamic(5, alias($._kw_loop, $.identifier)),
      $.paren_or_args,
    )),

    // One rule for both parenthesised sub-expressions and function-call
    // argument lists — a single '(' shift keeps the parse unambiguous.
    // Whether it was a call or a grouping is visible from the context: a
    // call is a paren_or_args directly following an operand inside
    // postfix_expr.
    paren_or_args: $ => seq(
      '(',
      optional($.args_inner),
      ')',
    ),

    args_inner: $ => prec.right(choice(
      $.expr,
      seq($.expr, repeat(choice(seq(',', $.expr), $.omitted_arg)), optional(',')),
    )),

    index_list: $ => prec.right(seq(
      '[',
      optional(seq($.expr, repeat(seq(',', $.expr)))),
      ']',
    )),

    message_part: $ => prec.left(seq(
      choice('~', '~~'),
      choice($.identifier, $.string),
      optional(seq(':', choice($.identifier, $.string))),
      optional($.paren_or_args),
    )),

    assignment: $ => prec(2, seq(
      field('name', choice(
        $.identifier,
        alias($._kw_address, $.identifier),
        alias($._kw_arg, $.identifier),
        alias($._kw_call, $.identifier),
        alias($._kw_do, $.identifier),
        alias($._kw_drop, $.identifier),
        alias($._kw_exit, $.identifier),
        alias($._kw_expose, $.identifier),
        alias($._kw_forward, $.identifier),
        alias($._kw_guard, $.identifier),
        alias($._kw_if, $.identifier),
        alias($._kw_interpret, $.identifier),
        alias($._kw_iterate, $.identifier),
        alias($._kw_leave, $.identifier),
        alias($._kw_loop, $.identifier),
        alias($._kw_nop, $.identifier),
        alias($._kw_numeric, $.identifier),
        alias($._kw_options, $.identifier),
        alias($._kw_parse, $.identifier),
        alias($._kw_procedure, $.identifier),
        alias($._kw_pull, $.identifier),
        alias($._kw_push, $.identifier),
        alias($._kw_queue, $.identifier),
        alias($._kw_raise, $.identifier),
        alias($._kw_reply, $.identifier),
        alias($._kw_return, $.identifier),
        alias($._kw_say, $.identifier),
        alias($._kw_select, $.identifier),
        alias($._kw_signal, $.identifier),
        alias($._kw_trace, $.identifier),
        alias($._kw_upper, $.identifier),
        alias($._kw_use, $.identifier),
        $.message_assignment,
      )),
      field('op', choice(
        '=', '+=', '-=', '*=', '/=', '%=', '//=',
        '||=', '&=', '|=', '&&=', '**=',
      )),
      field('value', $.expr),
    )),

    message_assignment: $ => seq(
      $._plain_primary,
      repeat1(choice(
        $.message_part,
        $.index_list,
      )),
    ),

    _plain_primary: $ => choice(
      $.string,
      $.hex_literal,
      $.bin_literal,
      $.number,
      $.identifier,
      alias($._kw_use, $.identifier),
      alias($._kw_expose, $.identifier),
      alias($._kw_guard, $.identifier),
      alias($._kw_raise, $.identifier),
      alias($._kw_forward, $.identifier),
      alias($._kw_options, $.identifier),
    ),

    label: $ => prec(-1, seq(
      field('name', choice(
        $.identifier,
        alias($._kw_address, $.identifier),
        alias($._kw_arg, $.identifier),
        alias($._kw_call, $.identifier),
        alias($._kw_do, $.identifier),
        alias($._kw_drop, $.identifier),
        alias($._kw_exit, $.identifier),
        alias($._kw_expose, $.identifier),
        alias($._kw_forward, $.identifier),
        alias($._kw_guard, $.identifier),
        alias($._kw_if, $.identifier),
        alias($._kw_interpret, $.identifier),
        alias($._kw_iterate, $.identifier),
        alias($._kw_leave, $.identifier),
        alias($._kw_loop, $.identifier),
        alias($._kw_nop, $.identifier),
        alias($._kw_numeric, $.identifier),
        alias($._kw_options, $.identifier),
        alias($._kw_parse, $.identifier),
        alias($._kw_procedure, $.identifier),
        alias($._kw_pull, $.identifier),
        alias($._kw_push, $.identifier),
        alias($._kw_queue, $.identifier),
        alias($._kw_raise, $.identifier),
        alias($._kw_reply, $.identifier),
        alias($._kw_return, $.identifier),
        alias($._kw_say, $.identifier),
        alias($._kw_select, $.identifier),
        alias($._kw_signal, $.identifier),
        alias($._kw_trace, $.identifier),
        alias($._kw_upper, $.identifier),
        alias($._kw_use, $.identifier),
      )),
      ':',
    )),

    /* ------------------------------------------------------------- *
     *  External commands — the Rexx catch-all: any clause that is not
     *  an instruction or assignment is sent to the current environment.
     *  Bound to word-level tokens to keep the parse forest small.
     * ------------------------------------------------------------- */

    command: $ => seq(
      choice($.identifier, $.string),
      repeat(choice(
        $.string,
        $.identifier,
        $.number,
        $.hex_literal,
        $.bin_literal,
        '.', ',', '$',
        '+', '-', '*', '/', '%', '//', '||', '&', '|', '&&',
        '\\=', '<', '>', '<=', '>=', '==', '\\==', '<>', '><', '<<', '>>',
        '~', '~~', '[', ']',
        '(', ')',
      )),
    ),

    /* ------------------------------------------------------------- *
     *  Instructions
     * ------------------------------------------------------------- */

    _instruction: $ => choice(
      $.address_instruction,
      $.arg_instruction,
      $.call_instruction,
      $.do_block,
      $.drop_instruction,
      $.exit_instruction,
      $.expose_instruction,
      $.forward_instruction,
      $.guard_instruction,
      $.if_statement,
      $.interpret_instruction,
      $.iterate_instruction,
      $.leave_instruction,
      $.nop_instruction,
      $.numeric_instruction,
      $.options_instruction,
      $.parse_instruction,
      $.procedure_instruction,
      $.pull_instruction,
      $.push_instruction,
      $.queue_instruction,
      $.raise_instruction,
      $.reply_instruction,
      $.return_instruction,
      $.say_instruction,
      $.select_statement,
      $.signal_instruction,
      $.trace_instruction,
      $.upper_instruction,
      $.use_instruction,
    ),

    _kw_say: $ => token(prec(1, /[sS][aA][yY]/)),

    say_instruction: $ => prec.right(seq(alias($._kw_say, 'SAY'), optional($.expr))),

    exit_instruction: $ => prec.right(seq(alias($._kw_exit, 'EXIT'), optional($.expr))),

    return_instruction: $ => prec.right(seq(alias($._kw_return, 'RETURN'), optional($.expr))),

    push_instruction: $ => prec.right(seq(alias($._kw_push, 'PUSH'), optional($.expr))),

    queue_instruction: $ => prec.right(seq(alias($._kw_queue, 'QUEUE'), optional($.expr))),

    interpret_instruction: $ => seq(alias($._kw_interpret, 'INTERPRET'), $.expr),

    nop_instruction: $ => alias($._kw_nop, 'NOP'),

    // The loop label of ITERATE/LEAVE may also be one of the structural
    // do/LOOP keywords used as an ordinary variable name (see
    // loop_control).
    iterate_instruction: $ => prec.right(seq(alias($._kw_iterate, 'ITERATE'),
        optional($._loop_name))),

    leave_instruction: $ => prec.right(seq(alias($._kw_leave, 'LEAVE'),
        optional($._loop_name))),

    _loop_name: $ => choice(
      $.identifier,
      alias($._kw_loop, 'LOOP'),
      alias($._kw_counter, 'COUNTER'),
      alias($._kw_label, 'LABEL'),
      alias($._kw_over, 'OVER'),
      alias($._kw_with, 'WITH'),
      alias($._kw_index, 'INDEX'),
      alias($._kw_item, 'ITEM'),
    ),

    drop_instruction: $ => prec.right(seq(alias($._kw_drop, 'DROP'), repeat1(choice(
      $.identifier,
      seq('(', repeat1($.identifier), ')'),
    )))),

    upper_instruction: $ => prec.right(seq(alias($._kw_upper, 'UPPER'), repeat1($.identifier))),

    procedure_instruction: $ => prec.right(seq(alias($._kw_procedure, 'PROCEDURE'), optional(seq(
      alias($._kw_expose, 'EXPOSE'),
      repeat1(choice(
        $.identifier,
        seq('(', $.identifier, ')'),
      )),
    )))),

    numeric_instruction: $ => prec.right(seq(alias($._kw_numeric, 'NUMERIC'), optional(choice(
      seq(alias($._kw_digits, 'DIGITS'), $.expr),
      seq(alias($._kw_fuzz, 'FUZZ'), $.expr),
      seq(alias($._kw_form, 'FORM'), choice(
        alias($._kw_scientific, 'SCIENTIFIC'),
        alias($._kw_engineering, 'ENGINEERING'),
        seq(alias($._kw_value, 'VALUE'), $.expr),
      )),
    )))),

    options_instruction: $ => prec.right(seq(alias($._kw_options, 'OPTIONS'), optional($.expr))),

    // ADDRESS [env | VALUE expr] [WITH redirect].  The classic
    // `ADDRESS env command` form keeps the command as its own clause
    // (identical semantics); when a WITH follows the ADDRESS header the
    // redirect attaches to the ADDRESS instruction itself.
    address_instruction: $ => prec.right(seq(
      alias($._kw_address, 'ADDRESS'),
      optional(choice(
        seq(alias($._kw_value, 'VALUE'), $.expr),
        $.address_env,
      )),
      optional($.address_with),
    )),

    address_env: $ => choice($.identifier, $.string),

    // Regina 3.9 and ooRexx 5.0 I/O redirection:
    //   WITH { INPUT | OUTPUT | ERROR } [NORMAL | STEM var |
    //          STREAM var [REPLACE | APPEND] | USING expr]
    address_with: $ => prec.right(seq(
      alias($._kw_with, 'WITH'),
      repeat1($.address_redirect),
    )),

    address_redirect: $ => prec.right(seq(
      choice(alias($._kw_input, 'INPUT'), alias($._kw_output, 'OUTPUT'), alias($._kw_error, 'ERROR')),
      repeat(choice(
        alias($._kw_normal, 'NORMAL'),
        seq(alias($._kw_stem, 'STEM'), choice($.identifier, $.string)),
        seq(alias($._kw_stream, 'STREAM'), choice($.identifier, $.string),
            optional(choice(alias($._kw_replace, 'REPLACE'), alias($._kw_append, 'APPEND')))),
        seq(alias($._kw_using, 'USING'), $.expr),
        $.string,
        $.identifier,
        $.number,
      )),
    )),

    arg_instruction: $ => prec.right(seq(alias($._kw_arg, 'ARG'), optional($.parse_template))),

    pull_instruction: $ => prec.right(seq(alias($._kw_pull, 'PULL'), optional($.parse_template))),

    trace_instruction: $ => prec.right(seq(alias($._kw_trace, 'TRACE'), optional(choice(
      seq(alias($._kw_value, 'VALUE'), $.expr),
      prec(1, $.trace_setting),
      $.string,
    )))),

    /* ------------------------- PARSE ---------------------------- */

    // UPPER/LOWER and CASELESS may be combined in either order.
    parse_instruction: $ => prec.right(seq(
      alias($._kw_parse, 'PARSE'),
      repeat(choice(alias($._kw_upper, 'UPPER'), alias($._kw_lower, 'LOWER'), alias($._kw_caseless, 'CASELESS'))),
      choice(
        seq(alias($._kw_arg, 'ARG'), optional($.parse_template)),
        seq(alias($._kw_linein, 'LINEIN'), optional($.parse_template)),
        seq(alias($._kw_pull, 'PULL'), optional($.parse_template)),
        seq(alias($._kw_source, 'SOURCE'), optional($.parse_template)),
        seq(alias($._kw_version, 'VERSION'), optional($.parse_template)),
        seq(alias($._kw_var, 'VAR'), $.identifier, optional($.parse_template)),
        seq(alias($._kw_value, 'VALUE'), $.expr, alias($._kw_with, 'WITH'), optional($.parse_template)),
      ),
    )),

    parse_template: $ => prec.right(repeat1(choice(
      $.string,
      $.identifier,
      $.number,
      $.positional,
      $.placeholder,
      $.parenthesized_template,
      ',',
    ))),

    parenthesized_template: $ => prec(2, seq('(', choice($.identifier, $.expr), ')')),

    positional: $ => seq(
      choice('+', '-', '='),
      $.number,
    ),

    placeholder: _ => '.',


    /* ------------------------- CALL ----------------------------- */

    call_instruction: $ => prec.right(seq(alias($._kw_call, 'CALL'), choice(
      seq(alias($._kw_on, 'ON'), $.condition, optional(seq(alias($._kw_name, 'NAME'), $.identifier))),
      seq(alias($._kw_off, 'OFF'), $.condition, optional(seq(alias($._kw_name, 'NAME'), $.identifier))),
      seq(choice($.identifier, $.dynamic_name), optional($.call_args)),
    ))),

    dynamic_name: $ => seq('(', $.expr, ')'),

    call_args: $ => prec.right(choice(
      $.expr,
      seq($.expr, repeat(choice(seq(',', $.expr), $.omitted_arg)), optional(',')),
      seq($.empty_first_arg, repeat(choice(seq(',', $.expr), $.omitted_arg)),
          optional(',')),
    )),

    // ooRexx adds the ANY condition and USER conditions
    // (SIGNAL ON USER name).  Regina only knows the classic seven.
    condition: $ => prec(1, choice(
      alias($._kw_any, 'ANY'),
      alias($._kw_error, 'ERROR'),
      alias($._kw_failure, 'FAILURE'),
      alias($._kw_halt, 'HALT'),
      alias($._kw_novalue, 'NOVALUE'),
      alias($._kw_syntax, 'SYNTAX'),
      alias($._kw_notready, 'NOTREADY'),
      alias($._kw_lostdigits, 'LOSTDIGITS'),
      seq(alias($._kw_user, 'USER'), $.identifier),
      $.identifier,
    )),

    /* ------------------------ SIGNAL ---------------------------- */

    signal_instruction: $ => seq(alias($._kw_signal, 'SIGNAL'), choice(
      seq(alias($._kw_on, 'ON'), $.condition, optional(seq(alias($._kw_name, 'NAME'), $.identifier))),
      seq(alias($._kw_off, 'OFF'), $.condition, optional(seq(alias($._kw_name, 'NAME'), $.identifier))),
      seq(alias($._kw_value, 'VALUE'), $.expr),
      $.identifier,
    )),

    /* ------------------------ IF / ELSE ------------------------- */

    // `IF cond THEN clause; ELSE clause` is legal Rexx — the clause
    // separator may sit between THEN- and ELSE-part.
    if_statement: $ => prec.right(2, seq(
      alias($._kw_if, 'IF'),
      $.expr,
      $.then_branch,
      repeat($._terminator),
      optional($.else_branch),
    )),

    then_branch: $ => prec.right(seq(
      alias($._kw_then, 'THEN'),
      repeat($._terminator),
      optional($.clause),
    )),

    else_branch: $ => prec.right(seq(
      alias($._kw_else, 'ELSE'),
      repeat($._terminator),
      optional($.clause),
    )),

    /* ------------------------- DO / END ------------------------- */

    // ooRexx: LOOP behaves identically to DO, except that a bare
    // LOOP ... END is an infinite loop (DO FOREVER).
    do_block: $ => prec.right(seq(
      choice(alias($._kw_do, 'DO'), alias($._kw_loop, 'LOOP')),
      repeat($._do_spec),
      repeat(choice($._terminator, $.clause)),
      alias($._kw_end, 'END'),
      optional(field('end_name', $._loop_name)),
    )),

    _do_spec: $ => choice(
      $.loop_control,
      $.do_count,
      seq(alias($._kw_while, 'WHILE'), $._when_list),
      seq(alias($._kw_until, 'UNTIL'), $._when_list),
      seq(alias($._kw_over, 'OVER'), $.expr),
      seq(alias($._kw_label, 'LABEL'), $.identifier),
      seq(alias($._kw_counter, 'COUNTER'), optional($.identifier)),
      $.with_over_clause,
      alias($._kw_forever, 'FOREVER'),
    ),

    _when_list: $ => prec.right(seq($.expr, repeat(seq(',', $.expr)))),

    // ooRexx 5.0 supplier loop:  DO WITH [INDEX i] [ITEM v] OVER supplier
    with_over_clause: $ => prec.right(seq(
      alias($._kw_with, 'WITH'),
      optional(seq(alias($._kw_index, 'INDEX'), $.identifier)),
      optional(seq(alias($._kw_item, 'ITEM'), $.identifier)),
      alias($._kw_over, 'OVER'),
      $.expr,
    )),

    do_count: $ => $.expr,

    // The control variable name may also be one of the structural
    // do/LOOP keywords that are valid in the do-spec position
    // (`do loop = 1 to 14`, `do counter = 3`, `do with = x`): GLR
    // picks this reading whenever `=` follows, and the keyword reading
    // (COUNTER/LABEL phrase, WITH-OVER clause) whenever it does not.
    // INDEX and ITEM are NOT valid at spec-start, so they need no
    // exception and the classic `do item over collection` keeps working.
    loop_control: $ => prec(2, seq(
      field('name', choice(
        $.identifier,
        alias($._kw_loop, $.identifier),
        alias($._kw_counter, $.identifier),
        alias($._kw_label, $.identifier),
        alias($._kw_over, $.identifier),
        alias($._kw_with, $.identifier),
        alias($._kw_end, $.identifier),
        alias($._kw_while, $.identifier),
        alias($._kw_until, $.identifier),
        alias($._kw_forever, $.identifier),
      )),
      '=',
      $.expr,
      optional(seq(alias($._kw_to, 'TO'), $.expr)),
      optional(seq(alias($._kw_by, 'BY'), $.expr)),
      optional(seq(alias($._kw_for, 'FOR'), $.expr)),
    )),

    /* ------------------------ SELECT ---------------------------- */

    select_statement: $ => seq(
      alias($._kw_select, 'SELECT'),
      repeat($._terminator),
      repeat1(seq($.when_clause, repeat($._terminator))),
      optional(seq($.otherwise_clause, repeat($._terminator))),
      alias($._kw_end, 'END'),
    ),

    when_clause: $ => prec.right(seq(
      alias($._kw_when, 'WHEN'),
      $.expr,
      alias($._kw_then, 'THEN'),
      repeat($._terminator),
      optional($.clause),
    )),

    otherwise_clause: $ => prec.right(seq(
      alias($._kw_otherwise, 'OTHERWISE'),
      repeat(choice($._terminator, $.clause)),
    )),

    /* --------------------- ooRexx extensions -------------------- */

    // USE ARG accepts both the ooRexx 5.0 form (comma-separated names
    // with defaults: `use arg a, b=1, ...`) and the space-separated
    // template form that Regina and older ooRexx accept.
    use_instruction: $ => prec.right(seq(
      alias($._kw_use, 'USE'),
      choice(
        seq(alias($._kw_local, 'LOCAL'), repeat1($.identifier)),
        seq(optional(alias($._kw_strict, 'STRICT')), alias($._kw_arg, 'ARG'), optional($.use_arg_list)),
      ),
    )),

    use_arg_list: $ => prec.right(seq(
      $.use_arg_item,
      repeat(seq(optional(','), $.use_arg_item)),
      optional(','),
    )),

    use_arg_item: $ => seq(
      field('target', $.use_arg_target),
      optional(seq('=', $.expr)),
    ),

    // A USE-ARG target is a variable name or a variable reference term
    // (`use arg myArray[1], myDirectory~name`).
    use_arg_target: $ => choice(
      $.identifier,
      $.message_assignment,
    ),

    expose_instruction: $ => prec.right(seq(
      alias($._kw_expose, 'EXPOSE'),
      repeat1(choice(
        $.identifier,
        seq('(', $.identifier, ')'),
      )),
    )),

    guard_instruction: $ => prec.right(seq(
      alias($._kw_guard, 'GUARD'),
      optional(choice(alias($._kw_on, 'ON'), alias($._kw_off, 'OFF'))),
      optional(seq(alias($._kw_when, 'WHEN'), $._when_list)),
    )),

    forward_instruction: $ => prec.right(seq(
      alias($._kw_forward, 'FORWARD'),
      repeat(choice(
        alias($._kw_continue, 'CONTINUE'),
        seq(alias($._kw_to, 'TO'), $.expr),
        seq(alias($._kw_message, 'MESSAGE'), $.expr),
        seq(alias($._kw_class, 'CLASS'), $.expr),
        seq(alias($._kw_arguments, 'ARGUMENTS'), $.expr),
        seq(alias($._kw_array, 'ARRAY'), $.paren_or_args),
      )),
    )),

    reply_instruction: $ => prec.right(seq(alias($._kw_reply, 'REPLY'), optional($.expr))),

    // RAISE specifier [ADDITIONAL | ARRAY | DESCRIPTION | EXIT | RETURN]
    // — options in any order; EXIT/RETURN without value must be last.
    raise_instruction: $ => prec.right(seq(
      alias($._kw_raise, 'RAISE'),
      $.raise_specifier,
      repeat($.raise_option),
    )),

    raise_specifier: $ => prec.right(choice(
      seq(alias($._kw_error, 'ERROR'), optional($.expr)),
      seq(alias($._kw_failure, 'FAILURE'), optional($.expr)),
      alias($._kw_halt, 'HALT'),
      alias($._kw_lostdigits, 'LOSTDIGITS'),
      seq(alias($._kw_nomethod, 'NOMETHOD'), optional(choice($.identifier, $.string))),
      alias($._kw_nostring, 'NOSTRING'),
      seq(alias($._kw_notready, 'NOTREADY'), optional(choice($.identifier, $.string))),
      alias($._kw_novalue, 'NOVALUE'),
      seq(alias($._kw_syntax, 'SYNTAX'), $.expr),
      seq(alias($._kw_user, 'USER'), $.identifier),
      alias($._kw_propagate, 'PROPAGATE'),
    )),

    raise_option: $ => prec.right(choice(
      seq(alias($._kw_additional, 'ADDITIONAL'), $.expr),
      seq(alias($._kw_array, 'ARRAY'), $.paren_or_args),
      seq(alias($._kw_description, 'DESCRIPTION'), $.expr),
      seq(alias($._kw_exit, 'EXIT'), optional($.expr)),
      seq(alias($._kw_return, 'RETURN'), optional($.expr)),
    )),

    /* ---------------- ooRexx directives ------------------------ *
     * All nine directives of ooRexx 5.0.  Directive names are symbols
     * or literal strings; directive options may appear in any order
     * (except INHERIT on ::CLASS, which must be last).
     * ----------------------------------------------------------- */

    directive: $ => choice(
      $.annotate_directive,
      $.attribute_directive,
      $.class_directive,
      $.constant_directive,
      $.method_directive,
      $.options_directive,
      $.requires_directive,
      $.resource_directive,
      $.routine_directive,
    ),

    _directive_name: $ => choice($.identifier, $.string),

    external_spec: $ => seq(alias($._kw_external, 'EXTERNAL'), $.string),

    class_directive: $ => prec.right(seq(
      dkw('::CLASS'),
      field('name', $._directive_name),
      repeat(choice(
        alias($._kw_abstract, 'ABSTRACT'),
        seq(alias($._kw_metaclass, 'METACLASS'), $._directive_name),
        choice(alias($._kw_private, 'PRIVATE'), alias($._kw_public, 'PUBLIC')),
        seq(alias($._kw_mixinclass, 'MIXINCLASS'), $._directive_name),
        seq(alias($._kw_subclass, 'SUBCLASS'), $._directive_name),
      )),
      optional(seq(alias($._kw_inherit, 'INHERIT'), repeat1($._directive_name))),
    )),

    method_directive: $ => prec.right(seq(
      dkw('::METHOD'),
      field('name', $._directive_name),
      repeat(choice(
        alias($._kw_abstract, 'ABSTRACT'),
        alias($._kw_attribute, 'ATTRIBUTE'),
        alias($._kw_class, 'CLASS'),
        alias($._kw_guarded, 'GUARDED'),
        alias($._kw_package, 'PACKAGE'),
        alias($._kw_private, 'PRIVATE'),
        alias($._kw_protected, 'PROTECTED'),
        alias($._kw_public, 'PUBLIC'),
        alias($._kw_unguarded, 'UNGUARDED'),
        alias($._kw_unprotected, 'UNPROTECTED'),
        seq(alias($._kw_delegate, 'DELEGATE'), $._directive_name),
        $.external_spec,
      )),
    )),

    attribute_directive: $ => prec.right(seq(
      dkw('::ATTRIBUTE'),
      field('name', $._directive_name),
      repeat(choice(
        alias($._kw_abstract, 'ABSTRACT'),
        alias($._kw_class, 'CLASS'),
        alias($._kw_get, 'GET'),
        alias($._kw_guarded, 'GUARDED'),
        alias($._kw_package, 'PACKAGE'),
        alias($._kw_private, 'PRIVATE'),
        alias($._kw_protected, 'PROTECTED'),
        alias($._kw_public, 'PUBLIC'),
        alias($._kw_set, 'SET'),
        alias($._kw_unguarded, 'UNGUARDED'),
        alias($._kw_unprotected, 'UNPROTECTED'),
        seq(alias($._kw_delegate, 'DELEGATE'), $._directive_name),
        $.external_spec,
      )),
    )),

    // ::CONSTANT name [value] — value: string, number, symbol,
    // signed number, or a parenthesised expression (which may contain
    // commas, e.g. `::constant primes (2, 3, 5)`).
    constant_directive: $ => prec.right(seq(
      dkw('::CONSTANT'),
      field('name', $._directive_name),
      optional(seq(
        optional(choice('-', '+')),
        choice($.string, $.number, $.identifier, $.paren_or_args),
      )),
    )),

    // ::OPTIONS — digits/fuzz/form/trace plus the condition options
    // (ALL | ERROR | FAILURE | LOSTDIGITS | NOSTRING | NOTREADY | NOVALUE)
    // [CONDITION | SYNTAX], PROLOG | NOPROLOG, and the ooRexx 4.x
    // SOURCE | NOSOURCE flags.
    options_directive: $ => prec.right(seq(
      dkw('::OPTIONS'),
      repeat1(choice(
        seq(alias($._kw_digits, 'DIGITS'), $.number),
        seq(alias($._kw_fuzz, 'FUZZ'), $.number),
        seq(alias($._kw_form, 'FORM'), choice(alias($._kw_scientific, 'SCIENTIFIC'), alias($._kw_engineering, 'ENGINEERING'))),
        seq(alias($._kw_trace, 'TRACE'), $.trace_setting),
        seq($._options_condition,
            optional(choice(alias($._kw_condition, 'CONDITION'), alias($._kw_syntax, 'SYNTAX')))),
        choice(alias($._kw_source, 'SOURCE'), alias($._kw_nosource, 'NOSOURCE')),
        choice(alias($._kw_prolog, 'PROLOG'), alias($._kw_noprolog, 'NOPROLOG')),
      )),
    )),

    _options_condition: $ => choice(
      alias($._kw_all, 'ALL'),
      alias($._kw_error, 'ERROR'),
      alias($._kw_failure, 'FAILURE'),
      alias($._kw_lostdigits, 'LOSTDIGITS'),
      alias($._kw_nostring, 'NOSTRING'),
      alias($._kw_notready, 'NOTREADY'),
      alias($._kw_novalue, 'NOVALUE'),
    ),

    requires_directive: $ => prec.right(seq(
      dkw('::REQUIRES'),
      field('name', $._directive_name),
      optional(choice(
        alias($._kw_library, 'LIBRARY'),
        seq(alias($._kw_namespace, 'NAMESPACE'), $._directive_name),
      )),
    )),

    routine_directive: $ => prec.right(seq(
      dkw('::ROUTINE'),
      field('name', $._directive_name),
      repeat(choice(
        choice(alias($._kw_private, 'PRIVATE'), alias($._kw_public, 'PUBLIC')),
        $.external_spec,
      )),
    )),

    // ::ANNOTATE [ATTRIBUTE a | CLASS c | CONSTANT c | METHOD m |
    //             PACKAGE | ROUTINE r] name value [name value ...]
    annotate_directive: $ => prec.right(seq(
      dkw('::ANNOTATE'),
      optional(choice(
        seq(alias($._kw_attribute, 'ATTRIBUTE'), $._directive_name),
        seq(alias($._kw_class, 'CLASS'), $._directive_name),
        seq(alias($._kw_constant, 'CONSTANT'), $._directive_name),
        seq(alias($._kw_method, 'METHOD'), $._directive_name),
        seq(alias($._kw_routine, 'ROUTINE'), $._directive_name),
        alias($._kw_package, 'PACKAGE'),
      )),
      repeat1(seq($.identifier, $.annotate_value)),
    )),

    annotate_value: $ => choice(
      $.string,
      seq(optional(choice('-', '+')), $.number),
      $.identifier,
    ),

    // ::RESOURCE name [END delim] followed by raw data terminated by a
    // `::END` line — the raw blob is an external token (see scanner.c).
    resource_directive: $ => prec.right(seq(
      dkw('::RESOURCE'),
      field('name', $._directive_name),
      optional(seq(alias($._kw_end, 'END'), $.string)),
      optional($.resource_body),
    )),
  },
});

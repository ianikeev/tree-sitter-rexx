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
 * Rexx has *no reserved words*: keywords such as IF, THEN or SAY are only
 * keywords in a syntactic context and may simultaneously be variable names
 * (`then = 5; say then` is legal).  Rexx keywords are also case-insensitive.
 * Every keyword is therefore a case-insensitive regex token aliased to its
 * canonical uppercase name (see `kw()` below), while a single broad
 * `identifier` token covers everything else.  The GLR parser then
 * recognises a keyword only where the grammar expects one, and as an
 * identifier everywhere else — which is exactly classic Rexx behaviour.
 *
 * Two constructs need an external scanner:
 *   - nestable block comments (Rexx comments nest per ANSI X3.274),
 *   - the clause continuation: a trailing comma before end-of-line.
 *
 * Known limitations (documented in README.md):
 *   - a bare ooRexx instruction word at clause start is interpreted as
 *     an instruction where that word has a valid instruction form;
 *     contextual use as a command remains ambiguous,
 *   - `a (b)` is parsed as a function call, not a blank-concatenation of
 *     `a` with `(b)` (tree-sitter is whitespace-insensitive),
 *   - VM/CMS-only instructions (FIND, GET, LOCATE, ...) are not covered,
 *   - the contextual-keyword rule now also covers the ooRexx instruction
 *     words (use, expose, guard, raise, forward, loop, options, ...): a
 *     clause *starting* with one of these words is always an instruction,
 *     so `use = 1` or a command called `loop` cannot be parsed,
 *   - directive options are matched anywhere after the ::keyword (they
 *     may span lines — a superset of real ooRexx, which ends a directive
 *     at end-of-line),
 *   - ::RESOURCE data is a raw blob terminated by a `::END` line; custom
 *     `END` delimiters are absorbed into the blob (it still parses), and
 *     data lines starting with `::` cannot be represented.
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
 * Build a fully case-insensitive keyword token aliased to its canonical
 * uppercase spelling, e.g. kw('SAY') matches say/Say/sAy/... and appears
 * in the tree as the anonymous node `SAY`.
 */
function kw(word, lexPrec) {
  const upper = word.toUpperCase();
  // A regex token cannot take part in keyword extraction, so the lexical
  // precedence (default 1) takes over its tie-breaking job: in a parser
  // state that accepts both the keyword and the `word` identifier, the
  // keyword wins, exactly as keyword extraction would decide for a
  // literal token.  In states that expect only the identifier, this
  // token is simply not matched — that is the contextual-keyword rule.
  const re = new RegExp(ciPattern(upper));
  return lexPrec
    ? alias(token(prec(lexPrec, re)), upper)
    : alias(token(prec(1, re)), upper);
}

function contextualKw($, word) {
  return alias(new RegExp(ciPattern(word.toUpperCase())), $.identifier);
}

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
      prec.dynamic(5, kw('LOOP')),
      $.identifier,
      contextualKw($, 'USE'),
      contextualKw($, 'EXPOSE'),
      contextualKw($, 'GUARD'),
      contextualKw($, 'RAISE'),
      contextualKw($, 'FORWARD'),
      contextualKw($, 'OPTIONS'),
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
      contextualKw($, 'USE'),
      contextualKw($, 'EXPOSE'),
      contextualKw($, 'GUARD'),
      contextualKw($, 'RAISE'),
      contextualKw($, 'FORWARD'),
      contextualKw($, 'OPTIONS'),
      // `loop` doubles as the ooRexx LOOP-block introducer; inside an
      // expression it must stay an ordinary variable term
      // (`avar.=1.0''loop`).  The dynamic precedence makes the term
      // reading win the GLR race against a phantom block start.
      prec.dynamic(5, kw('LOOP')),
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
        contextualKw($, 'USE'),
        contextualKw($, 'EXPOSE'),
        contextualKw($, 'GUARD'),
        contextualKw($, 'RAISE'),
        contextualKw($, 'FORWARD'),
        contextualKw($, 'OPTIONS'),
        alias($._kw_say, $.identifier),
        kw('EXIT'),
        kw('RETURN'),
        kw('PUSH'),
        kw('QUEUE'),
        kw('DROP'),
        kw('TRACE'),
        kw('LEAVE'),
        kw('ITERATE'),
        kw('NOP'),
        kw('INTERPRET'),
        kw('NUMERIC'),
        kw('ADDRESS'),
        kw('SELECT'),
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
      contextualKw($, 'USE'),
      contextualKw($, 'EXPOSE'),
      contextualKw($, 'GUARD'),
      contextualKw($, 'RAISE'),
      contextualKw($, 'FORWARD'),
      contextualKw($, 'OPTIONS'),
    ),

    label: $ => prec(-1, seq(
      field('name', choice(
        $.identifier,
        alias($._kw_say, $.identifier),
        kw('EXIT'),
        kw('DROP'),
        kw('TRACE'),
        kw('SELECT'),
        kw('NUMERIC'),
        kw('ADDRESS'),
        kw('NOP'),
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

    exit_instruction: $ => prec.right(seq(kw('EXIT'), optional($.expr))),

    return_instruction: $ => prec.right(seq(kw('RETURN'), optional($.expr))),

    push_instruction: $ => prec.right(seq(kw('PUSH'), optional($.expr))),

    queue_instruction: $ => prec.right(seq(kw('QUEUE'), optional($.expr))),

    interpret_instruction: $ => seq(kw('INTERPRET'), $.expr),

    nop_instruction: $ => kw('NOP'),

    // The loop label of ITERATE/LEAVE may also be one of the structural
    // do/LOOP keywords used as an ordinary variable name (see
    // loop_control).
    iterate_instruction: $ => prec.right(seq(kw('ITERATE'),
        optional($._loop_name))),

    leave_instruction: $ => prec.right(seq(kw('LEAVE'),
        optional($._loop_name))),

    _loop_name: $ => choice(
      $.identifier,
      kw('LOOP'),
      kw('COUNTER'),
      kw('LABEL'),
      kw('OVER'),
      kw('WITH'),
      kw('INDEX'),
      kw('ITEM'),
    ),

    drop_instruction: $ => prec.right(seq(kw('DROP'), repeat1(choice(
      $.identifier,
      seq('(', repeat1($.identifier), ')'),
    )))),

    upper_instruction: $ => prec.right(seq(kw('UPPER'), repeat1($.identifier))),

    procedure_instruction: $ => prec.right(seq(kw('PROCEDURE'), optional(seq(
      kw('EXPOSE'),
      repeat1(choice(
        $.identifier,
        seq('(', $.identifier, ')'),
      )),
    )))),

    numeric_instruction: $ => prec.right(seq(kw('NUMERIC'), optional(choice(
      seq(kw('DIGITS'), $.expr),
      seq(kw('FUZZ'), $.expr),
      seq(kw('FORM'), choice(
        kw('SCIENTIFIC'),
        kw('ENGINEERING'),
        seq(kw('VALUE'), $.expr),
      )),
    )))),

    options_instruction: $ => prec.right(seq(kw('OPTIONS'), optional($.expr))),

    // ADDRESS [env | VALUE expr] [WITH redirect].  The classic
    // `ADDRESS env command` form keeps the command as its own clause
    // (identical semantics); when a WITH follows the ADDRESS header the
    // redirect attaches to the ADDRESS instruction itself.
    address_instruction: $ => prec.right(seq(
      kw('ADDRESS'),
      optional(choice(
        seq(kw('VALUE'), $.expr),
        $.address_env,
      )),
      optional($.address_with),
    )),

    address_env: $ => choice($.identifier, $.string),

    // Regina 3.9 and ooRexx 5.0 I/O redirection:
    //   WITH { INPUT | OUTPUT | ERROR } [NORMAL | STEM var |
    //          STREAM var [REPLACE | APPEND] | USING expr]
    address_with: $ => prec.right(seq(
      kw('WITH'),
      repeat1($.address_redirect),
    )),

    address_redirect: $ => prec.right(seq(
      choice(kw('INPUT'), kw('OUTPUT'), kw('ERROR')),
      repeat(choice(
        kw('NORMAL'),
        seq(kw('STEM'), choice($.identifier, $.string)),
        seq(kw('STREAM'), choice($.identifier, $.string),
            optional(choice(kw('REPLACE'), kw('APPEND')))),
        seq(kw('USING'), $.expr),
        $.string,
        $.identifier,
        $.number,
      )),
    )),

    arg_instruction: $ => prec.right(seq(kw('ARG'), optional($.parse_template))),

    pull_instruction: $ => prec.right(seq(kw('PULL'), optional($.parse_template))),

    trace_instruction: $ => prec.right(seq(kw('TRACE'), optional(choice(
      seq(kw('VALUE', 2), $.expr),
      prec(1, $.trace_setting),
      $.string,
    )))),

    /* ------------------------- PARSE ---------------------------- */

    // UPPER/LOWER and CASELESS may be combined in either order.
    parse_instruction: $ => prec.right(seq(
      kw('PARSE'),
      repeat(choice(kw('UPPER'), kw('LOWER'), kw('CASELESS'))),
      choice(
        seq(kw('ARG'), optional($.parse_template)),
        seq(kw('LINEIN'), optional($.parse_template)),
        seq(kw('PULL'), optional($.parse_template)),
        seq(kw('SOURCE'), optional($.parse_template)),
        seq(kw('VERSION'), optional($.parse_template)),
        seq(kw('VAR'), $.identifier, optional($.parse_template)),
        seq(kw('VALUE'), $.expr, kw('WITH'), optional($.parse_template)),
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

    call_instruction: $ => prec.right(seq(kw('CALL'), choice(
      seq(kw('ON'), $.condition, optional(seq(kw('NAME'), $.identifier))),
      seq(kw('OFF'), $.condition, optional(seq(kw('NAME'), $.identifier))),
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
      kw('ANY'),
      kw('ERROR'),
      kw('FAILURE'),
      kw('HALT'),
      kw('NOVALUE'),
      kw('SYNTAX'),
      kw('NOTREADY'),
      kw('LOSTDIGITS'),
      seq(kw('USER'), $.identifier),
      $.identifier,
    )),

    /* ------------------------ SIGNAL ---------------------------- */

    signal_instruction: $ => seq(kw('SIGNAL'), choice(
      seq(kw('ON'), $.condition, optional(seq(kw('NAME'), $.identifier))),
      seq(kw('OFF'), $.condition, optional(seq(kw('NAME'), $.identifier))),
      seq(kw('VALUE'), $.expr),
      $.identifier,
    )),

    /* ------------------------ IF / ELSE ------------------------- */

    // `IF cond THEN clause; ELSE clause` is legal Rexx — the clause
    // separator may sit between THEN- and ELSE-part.
    if_statement: $ => prec.right(2, seq(
      kw('IF'),
      $.expr,
      $.then_branch,
      repeat($._terminator),
      optional($.else_branch),
    )),

    then_branch: $ => prec.right(seq(
      kw('THEN'),
      repeat($._terminator),
      optional($.clause),
    )),

    else_branch: $ => prec.right(seq(
      kw('ELSE'),
      repeat($._terminator),
      optional($.clause),
    )),

    /* ------------------------- DO / END ------------------------- */

    // ooRexx: LOOP behaves identically to DO, except that a bare
    // LOOP ... END is an infinite loop (DO FOREVER).
    do_block: $ => prec.right(seq(
      choice(kw('DO'), kw('LOOP')),
      repeat($._do_spec),
      repeat(choice($._terminator, $.clause)),
      kw('END'),
      optional(field('end_name', $._loop_name)),
    )),

    _do_spec: $ => choice(
      $.loop_control,
      $.do_count,
      seq(kw('WHILE'), $._when_list),
      seq(kw('UNTIL'), $._when_list),
      seq(kw('OVER'), $.expr),
      seq(kw('LABEL'), $.identifier),
      seq(kw('COUNTER'), optional($.identifier)),
      $.with_over_clause,
      kw('FOREVER'),
    ),

    _when_list: $ => prec.right(seq($.expr, repeat(seq(',', $.expr)))),

    // ooRexx 5.0 supplier loop:  DO WITH [INDEX i] [ITEM v] OVER supplier
    with_over_clause: $ => prec.right(seq(
      kw('WITH'),
      optional(seq(kw('INDEX'), $.identifier)),
      optional(seq(kw('ITEM'), $.identifier)),
      kw('OVER'),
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
        kw('LOOP'),
        kw('COUNTER'),
        kw('LABEL'),
        kw('OVER'),
        kw('WITH'),
      )),
      '=',
      $.expr,
      optional(seq(kw('TO'), $.expr)),
      optional(seq(kw('BY'), $.expr)),
      optional(seq(kw('FOR'), $.expr)),
    )),

    /* ------------------------ SELECT ---------------------------- */

    select_statement: $ => seq(
      kw('SELECT'),
      repeat($._terminator),
      repeat1(seq($.when_clause, repeat($._terminator))),
      optional(seq($.otherwise_clause, repeat($._terminator))),
      kw('END'),
    ),

    when_clause: $ => prec.right(seq(
      kw('WHEN'),
      $.expr,
      kw('THEN'),
      repeat($._terminator),
      optional($.clause),
    )),

    otherwise_clause: $ => prec.right(seq(
      kw('OTHERWISE'),
      repeat(choice($._terminator, $.clause)),
    )),

    /* --------------------- ooRexx extensions -------------------- */

    // USE ARG accepts both the ooRexx 5.0 form (comma-separated names
    // with defaults: `use arg a, b=1, ...`) and the space-separated
    // template form that Regina and older ooRexx accept.
    use_instruction: $ => prec.right(seq(
      kw('USE'),
      choice(
        seq(kw('LOCAL'), repeat1($.identifier)),
        seq(optional(kw('STRICT')), kw('ARG'), optional($.use_arg_list)),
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
      kw('EXPOSE'),
      repeat1(choice(
        $.identifier,
        seq('(', $.identifier, ')'),
      )),
    )),

    guard_instruction: $ => prec.right(seq(
      kw('GUARD'),
      optional(choice(kw('ON'), kw('OFF'))),
      optional(seq(kw('WHEN'), $._when_list)),
    )),

    forward_instruction: $ => prec.right(seq(
      kw('FORWARD'),
      repeat(choice(
        kw('CONTINUE'),
        seq(kw('TO'), $.expr),
        seq(kw('MESSAGE'), $.expr),
        seq(kw('CLASS'), $.expr),
        seq(kw('ARGUMENTS'), $.expr),
        seq(kw('ARRAY'), $.paren_or_args),
      )),
    )),

    reply_instruction: $ => prec.right(seq(kw('REPLY'), optional($.expr))),

    // RAISE specifier [ADDITIONAL | ARRAY | DESCRIPTION | EXIT | RETURN]
    // — options in any order; EXIT/RETURN without value must be last.
    raise_instruction: $ => prec.right(seq(
      kw('RAISE'),
      $.raise_specifier,
      repeat($.raise_option),
    )),

    raise_specifier: $ => prec.right(choice(
      seq(kw('ERROR'), optional($.expr)),
      seq(kw('FAILURE'), optional($.expr)),
      kw('HALT'),
      kw('LOSTDIGITS'),
      seq(kw('NOMETHOD'), optional(choice($.identifier, $.string))),
      kw('NOSTRING'),
      seq(kw('NOTREADY'), optional(choice($.identifier, $.string))),
      kw('NOVALUE'),
      seq(kw('SYNTAX'), $.expr),
      seq(kw('USER'), $.identifier),
      kw('PROPAGATE'),
    )),

    raise_option: $ => prec.right(choice(
      seq(kw('ADDITIONAL'), $.expr),
      seq(kw('ARRAY'), $.paren_or_args),
      seq(kw('DESCRIPTION'), $.expr),
      seq(kw('EXIT'), optional($.expr)),
      seq(kw('RETURN'), optional($.expr)),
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

    external_spec: $ => seq(kw('EXTERNAL'), $.string),

    class_directive: $ => prec.right(seq(
      kw('::CLASS'),
      field('name', $._directive_name),
      repeat(choice(
        kw('ABSTRACT'),
        seq(kw('METACLASS'), $._directive_name),
        choice(kw('PRIVATE'), kw('PUBLIC')),
        seq(kw('MIXINCLASS'), $._directive_name),
        seq(kw('SUBCLASS'), $._directive_name),
      )),
      optional(seq(kw('INHERIT'), repeat1($._directive_name))),
    )),

    method_directive: $ => prec.right(seq(
      kw('::METHOD'),
      field('name', $._directive_name),
      repeat(choice(
        kw('ABSTRACT'),
        kw('ATTRIBUTE'),
        kw('CLASS'),
        kw('GUARDED'),
        kw('PACKAGE'),
        kw('PRIVATE'),
        kw('PROTECTED'),
        kw('PUBLIC'),
        kw('UNGUARDED'),
        kw('UNPROTECTED'),
        seq(kw('DELEGATE'), $._directive_name),
        $.external_spec,
      )),
    )),

    attribute_directive: $ => prec.right(seq(
      kw('::ATTRIBUTE'),
      field('name', $._directive_name),
      repeat(choice(
        kw('ABSTRACT'),
        kw('CLASS'),
        kw('GET'),
        kw('GUARDED'),
        kw('PACKAGE'),
        kw('PRIVATE'),
        kw('PROTECTED'),
        kw('PUBLIC'),
        kw('SET'),
        kw('UNGUARDED'),
        kw('UNPROTECTED'),
        seq(kw('DELEGATE'), $._directive_name),
        $.external_spec,
      )),
    )),

    // ::CONSTANT name [value] — value: string, number, symbol,
    // signed number, or a parenthesised expression (which may contain
    // commas, e.g. `::constant primes (2, 3, 5)`).
    constant_directive: $ => prec.right(seq(
      kw('::CONSTANT'),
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
      kw('::OPTIONS'),
      repeat1(choice(
        seq(kw('DIGITS'), $.number),
        seq(kw('FUZZ'), $.number),
        seq(kw('FORM'), choice(kw('SCIENTIFIC'), kw('ENGINEERING'))),
        seq(kw('TRACE'), $.trace_setting),
        seq($._options_condition,
            optional(choice(kw('CONDITION'), kw('SYNTAX')))),
        choice(kw('SOURCE'), kw('NOSOURCE')),
        choice(kw('PROLOG'), kw('NOPROLOG')),
      )),
    )),

    _options_condition: $ => choice(
      kw('ALL'),
      kw('ERROR'),
      kw('FAILURE'),
      kw('LOSTDIGITS'),
      kw('NOSTRING'),
      kw('NOTREADY'),
      kw('NOVALUE'),
    ),

    requires_directive: $ => prec.right(seq(
      kw('::REQUIRES'),
      field('name', $._directive_name),
      optional(choice(
        kw('LIBRARY'),
        seq(kw('NAMESPACE'), $._directive_name),
      )),
    )),

    routine_directive: $ => prec.right(seq(
      kw('::ROUTINE'),
      field('name', $._directive_name),
      repeat(choice(
        choice(kw('PRIVATE'), kw('PUBLIC')),
        $.external_spec,
      )),
    )),

    // ::ANNOTATE [ATTRIBUTE a | CLASS c | CONSTANT c | METHOD m |
    //             PACKAGE | ROUTINE r] name value [name value ...]
    annotate_directive: $ => prec.right(seq(
      kw('::ANNOTATE'),
      optional(choice(
        seq(kw('ATTRIBUTE'), $._directive_name),
        seq(kw('CLASS'), $._directive_name),
        seq(kw('CONSTANT'), $._directive_name),
        seq(kw('METHOD'), $._directive_name),
        seq(kw('ROUTINE'), $._directive_name),
        kw('PACKAGE'),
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
      kw('::RESOURCE'),
      field('name', $._directive_name),
      optional(seq(kw('END'), $.string)),
      optional($.resource_body),
    )),
  },
});

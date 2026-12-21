/* SPDX-License-Identifier: GPL-3.0-or-later
 *
 * tree-sitter-rexx external scanner.
 *
 * Handles the three Rexx constructs that context-free tokenisation cannot
 * express:
 *
 *   1. block_comment — Rexx /_* *_/ comments NEST (per ANSI X3.274), so a
 *      plain regex cannot tokenise them.  The scanner keeps a depth count.
 *
 *   2. comma_newline — a comma at end-of-line (optionally followed by
 *      blanks and comments) is a pure *continuation marker* in Rexx: it is
 *      swallowed whole as an extra and never reaches the grammar as a
 *      token.  Verified against Regina 3.9.5: `say 'abc',/ 'def'` parses
 *      while a mid-line `say 'a', 'b'` does not.
 *
 *   3. omitted_arg — in argument lists an argument may be omitted
 *      (`format(x,,0)`, `call lineout f,,1`).  When a comma is immediately
 *      followed by a second comma, the argument between them is empty; the
 *      token covers exactly the first comma so the second one becomes the
 *      next separator.  The lookahead proves the omission, making the
 *      decision deterministic.
 *
 *   4. resource_body — the raw data of an ooRexx ::RESOURCE directive.
 *      The data is not Rexx at all: comments, strings and operators have
 *      no meaning in it.  The scanner therefore swallows whole lines
 *      (including the newline ending the ::RESOURCE header line) until a
 *      line starting with the default `::END` delimiter, and consumes
 *      that delimiter line plus any ignored data after it.
 *
 * The scanner is invoked BEFORE the internal lexer skips whitespace, so it
 * speculatively skips blanks first.  Returning false resets the lexer to
 * the position where the scan began, which makes the speculation safe.
 *
 * Copyright (C) 2026 Igor Anikeev
 * This file is part of tree-sitter-rexx and is licensed under the
 * GNU GPL, version 3 or later.  See the LICENSE file in the repository
 * root for details.
 */

#include "tree_sitter/parser.h"

#include <stdbool.h>
#include <stdint.h>

enum TokenType {
  BLOCK_COMMENT,
  COMMA_NEWLINE,
  OMITTED_ARG,
  EMPTY_FIRST_ARG,
  RESOURCE_BODY,
};

void *tree_sitter_rexx_external_scanner_create(void) { return NULL; }
void tree_sitter_rexx_external_scanner_destroy(void *payload) {}
void tree_sitter_rexx_external_scanner_reset(void *payload) {}
unsigned tree_sitter_rexx_external_scanner_serialize(void *payload,
                                                     char *buffer) {
  return 0;
}
void tree_sitter_rexx_external_scanner_deserialize(void *payload,
                                                   const char *buffer,
                                                   unsigned length) {}

static bool is_blank(int32_t c) {
  return c == ' ' || c == '\t' || c == '\r';
}

/*
 * Scan a nestable block comment.  Called with the opening '/' already
 * consumed and '*' as the current lookahead.  Consumes the comment up to
 * and including the closing '/' of the outermost '* /'.
 */
static bool scan_nested_comment(TSLexer *lexer) {
  uint32_t depth = 1;

  while (depth > 0) {
    if (lexer->eof(lexer)) {
      return false; /* unterminated comment */
    }
    int32_t c = lexer->lookahead;
    if (c == '*') {
      lexer->advance(lexer, false);
      if (lexer->eof(lexer)) {
        return false;
      }
      if (lexer->lookahead == '/') {
        lexer->advance(lexer, false);
        depth--;
      }
    } else if (c == '/') {
      lexer->advance(lexer, false);
      if (lexer->eof(lexer)) {
        return false;
      }
      if (lexer->lookahead == '*') {
        lexer->advance(lexer, false);
        depth++;
      }
    } else {
      lexer->advance(lexer, false);
    }
  }

  lexer->result_symbol = BLOCK_COMMENT;
  return true;
}

/*
 * Skip blanks and whole nestable comments (after a continuation comma).
 * Returns false as soon as non-skippable content is seen.
 */
static bool skip_blanks_and_comments(TSLexer *lexer) {
  for (;;) {
    while (is_blank(lexer->lookahead)) {
      lexer->advance(lexer, true);
    }
    if (lexer->lookahead == '/' && !lexer->eof(lexer)) {
      lexer->advance(lexer, false);
      if (lexer->lookahead != '*') {
        return false; /* '/' starts something else */
      }
      lexer->advance(lexer, false); /* consume '*' so the scan starts at content */
      if (!scan_nested_comment(lexer)) {
        return false; /* unterminated comment */
      }
      continue;
    }
    return true;
  }
}

/*
 * Scan the raw data of a ::RESOURCE directive.  Entered at the newline
 * that terminates the ::RESOURCE header line.  Consumes that newline,
 * then whole data lines, until a line starting with `::END` (the default
 * delimiter, case-sensitive, column 0 per the ooRexx Reference).  The
 * delimiter line and any ignored data after it are part of the token, so
 * the directive simply ends when the token is reduced.  A custom `END`
 * delimiter cannot be seen here (the grammar parses it after the fact);
 * such lines are absorbed into the blob, which still parses.
 */
static bool scan_resource_body(TSLexer *lexer) {
  lexer->advance(lexer, false); /* the newline after the header */

  for (;;) {
    if (lexer->eof(lexer)) {
      break; /* unterminated resource: run to EOF */
    }
    if (lexer->lookahead == '\n') {
      lexer->advance(lexer, false);
      continue;
    }

    /* Start of a data line. */
    bool is_delimiter = false;
    if (lexer->lookahead == ':') {
      lexer->advance(lexer, false);
      if (lexer->lookahead == ':') {
        lexer->advance(lexer, false);
        if (lexer->lookahead == 'E') {
          lexer->advance(lexer, false);
          if (lexer->lookahead == 'N') {
            lexer->advance(lexer, false);
            if (lexer->lookahead == 'D') {
              lexer->advance(lexer, false);
              is_delimiter = true;
            }
          }
        }
      }
    }

    /* Consume the rest of the line (delimiter line includes the
     * ignored data that may follow the delimiter). */
    while (!lexer->eof(lexer) && lexer->lookahead != '\n') {
      lexer->advance(lexer, false);
    }
    if (is_delimiter) {
      if (!lexer->eof(lexer)) {
        lexer->advance(lexer, false); /* the newline */
      }
      break;
    }
    if (!lexer->eof(lexer)) {
      lexer->advance(lexer, false); /* data line newline */
    }
  }

  lexer->result_symbol = RESOURCE_BODY;
  return true;
}

/*
 * Entry point.  Because tree-sitter calls the scanner before the internal
 * lexer skips whitespace, we speculatively skip blanks here first.  If no
 * external token matches, returning false makes tree-sitter rewind and run
 * the internal lexer (which skips the blanks again and lexes the real
 * token).
 */
bool tree_sitter_rexx_external_scanner_scan(void *payload, TSLexer *lexer,
                                            const bool *valid_symbols) {
  while (is_blank(lexer->lookahead)) {
    lexer->advance(lexer, true);
  }

  if (valid_symbols[BLOCK_COMMENT] && lexer->lookahead == '/') {
    lexer->mark_end(lexer);
    lexer->advance(lexer, false);
    if (lexer->lookahead == '*') {
      /* scan_nested_comment expects '*' as lookahead */
      if (scan_nested_comment(lexer)) {
        lexer->mark_end(lexer);
        return true;
      }
      return false; /* unterminated: rewind, let '/' be an operator */
    }
    return false; /* rewind: plain '/' operator */
  }

  /* The raw data of a ::RESOURCE directive.  Only valid immediately
   * after the header, so this cannot loop: the token ends the rule.
   * During error recovery tree-sitter runs the scanner with every
   * symbol marked valid (to try insertions) — omitted_arg can never be
   * valid at a genuine resource-body position, so its presence betrays
   * a recovery pass and we must not swallow the rest of the file. */
  if (valid_symbols[RESOURCE_BODY]) {
    if (lexer->lookahead == '\n' && !valid_symbols[OMITTED_ARG]) {
      return scan_resource_body(lexer);
    }
    return false; /* ';', EOF or recovery: the directive has no data */
  }

  /* Zero-width token: an EMPTY FIRST argument (`call charout , 'x'`).
   * Fires only when a comma proves the first argument is empty.  The
   * parser accepts this token only in the leading-argument position, so
   * it cannot loop. */
  if (valid_symbols[EMPTY_FIRST_ARG] && lexer->lookahead == ',') {
    lexer->result_symbol = EMPTY_FIRST_ARG;
    return true; /* no characters consumed */
  }

  if (lexer->lookahead != ',') {
    return false;
  }

  bool comma_newline_valid = valid_symbols[COMMA_NEWLINE];
  bool omitted_valid = valid_symbols[OMITTED_ARG];
  if (!comma_newline_valid && !omitted_valid) {
    return false;
  }

  /*
   * One speculative pass over the comma:
   *   - newline after blanks/comments  -> COMMA_NEWLINE (continuation
   *     extra; the comma is a marker, never a token),
   *   - a second comma                 -> OMITTED_ARG (empty argument;
   *     the token covers exactly the first comma),
   *   - anything else                  -> false (rewind; the internal
   *     lexer produces an ordinary ',' token).
   */
  lexer->advance(lexer, false); /* the ',' */
  lexer->mark_end(lexer);

  if (!skip_blanks_and_comments(lexer)) {
    return false;
  }

  if (comma_newline_valid && lexer->lookahead == '\n') {
    lexer->advance(lexer, false);
    lexer->mark_end(lexer);
    lexer->result_symbol = COMMA_NEWLINE;
    return true;
  }

  if (omitted_valid && lexer->lookahead == ',') {
    lexer->result_symbol = OMITTED_ARG;
    return true; /* mark_end is still right after the first comma */
  }

  return false; /* rewind: an ordinary comma */
}

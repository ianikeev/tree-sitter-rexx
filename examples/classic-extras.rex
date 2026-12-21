/* SPDX-License-Identifier: GPL-3.0-or-later */
/* classic-extras.rex — classic Rexx features whose parsing was
 * improved or added in v0.2: the OPTIONS instruction, NUMERIC FORM
 * VALUE, ADDRESS WITH I/O redirection, combined PARSE modifiers,
 * semicolon-ELSE and structural keywords as variable names.
 * Verified against Regina with `make regina-diff`.
 */
options 'ETMODE'
numeric digits 9
numeric form value 9

/* ADDRESS WITH redirection (Regina 3.9+) */
address system with output stem dirout.
say 'entries:' dirout.0
address

/* structural keywords as ordinary variable names */
do loop = 1 to 3
  counter = loop + 1
  if counter = 4 then iterate loop
end loop

/* clause separator before ELSE */
if counter = 1 then say 'one';
  else say 'not one'

do item over 'a b c'
  say item
end

parse upper caseless pull answer ., rest
say 'answer=' answer
exit 0

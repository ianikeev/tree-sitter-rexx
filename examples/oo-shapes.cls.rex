/* SPDX-License-Identifier: GPL-3.0-or-later */
/* oo-shapes.cls.rex — a small ooRexx class library exercising the
 * grammar's ooRexx coverage: directives, inheritance, attributes,
 * constants, messaging with :super, RAISE and FORWARD.
 * Run with ooRexx:  rexx oo-shapes.cls.rex
 */
::class Shape public abstract
  ::attribute colour get set
  ::constant edges "unknown"
  ::method init
    use strict arg colour = "white"
    self~colour = colour
  ::method area abstract
  ::method describe
    return self~edges "edges," self~area "square units," self~colour

::class Square subclass Shape
  ::constant edges 4
  ::method init
    use strict arg side, colour = "white"
    self~init:super(colour)
    self~side = side
  ::attribute side get set
  ::method area
    expose side
    return side * side

::class Circle subclass Shape
  ::constant edges 0
  ::method init
    use strict arg radius, colour = "white"
    forward class (super) continue
    self~radius = radius
  ::attribute radius get
  ::method area
    expose radius
    return 3.14159265 * radius ** 2

::class Canvas
  ::method add
    use arg drawing
    if \drawing~isInstanceOf(.Shape) then
      raise syntax 40 description "not a Shape"
    return drawing~describe

/* --- exercise the library --- */
sq = .Square~new(5, "blue")
ci = .Circle~new(2)
canvas = .Canvas~new
say canvas~add(sq)
say canvas~add(ci)
say "pi constant:" .Circle~pi

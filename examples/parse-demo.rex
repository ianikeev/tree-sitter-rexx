/* parse-demo.rex — PARSE templates at work */
parse arg who , rest
parse value "one-two-three" with first '-' second '-' third
parse upper pull command options
say "first:" first
select
  when first = "one" then say "matches"
  otherwise say "no match"
end

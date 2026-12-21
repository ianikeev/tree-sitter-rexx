/* account.cls.rex — a small ooRexx class */
::class Account public
  ::attribute balance get
  ::method setBalance
    expose balance
    use strict arg amount
    balance = balance + amount
    return balance

  ::method deposit
    use strict arg amount
    new_balance = self~setBalance(amount)
    return new_balance

  ::method show
    say "Balance:" self~balance

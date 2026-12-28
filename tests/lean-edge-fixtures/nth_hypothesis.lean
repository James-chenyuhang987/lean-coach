import Mathlib
example (a b c : ℕ) (h : a + b = c) (k : (a + b) * (a + b) = 0) : True := by
  nth_rw 3 [h] at k
  trivial

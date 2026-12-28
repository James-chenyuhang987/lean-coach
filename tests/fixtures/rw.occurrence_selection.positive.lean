import Mathlib

example (a b c x : ℕ) (h : a + b = c) : (a + b) * x = c * x := by
  nth_rw 2 [h]

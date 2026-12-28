import Mathlib

example (a b c x : ℕ) (h : a + b = c) : x = x + 1 := by
  nth_rw 2 [h]

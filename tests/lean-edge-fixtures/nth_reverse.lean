import Mathlib
example (a b c : ℕ) (h : a + b = c) : c = a + b := by
  nth_rw 2 [← h]

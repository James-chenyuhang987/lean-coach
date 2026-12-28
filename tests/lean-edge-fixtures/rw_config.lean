import Mathlib
example (a b c : ℕ) (h : a + b = c) : (a + b) * (a + b) = 0 := by
  rw (occs := .neg [1, 2]) [h]

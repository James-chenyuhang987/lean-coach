import Mathlib

example (a b c d : Nat) (h : a + b = c) : b + d = c := by
  rw [h]

import Mathlib

example (a b c d : Nat) (h : c = d) : b + a = a + b := by
  rw [h]

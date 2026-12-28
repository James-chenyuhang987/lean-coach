import Mathlib

example (a b c d e : Nat) (h : d = e) : (a * b) * c = a * (b * c) := by
  rw [h]

import Mathlib

example (a b c : Nat) (h : a + b = c) : b + a = c := by
  rw [h]

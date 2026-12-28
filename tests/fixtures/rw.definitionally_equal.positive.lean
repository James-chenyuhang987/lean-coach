import Mathlib

example (a : Nat) : a = a := by
  rw [Nat.zero_add]

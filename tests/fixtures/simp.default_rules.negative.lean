import Mathlib

example (a : Nat) : a + 1 = a := by
  simp only [Nat.zero_add]

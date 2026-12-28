import Mathlib

example (a : Nat) : a + 0 = a := by
  simp only [Nat.zero_add]

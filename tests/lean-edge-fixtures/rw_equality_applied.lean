import Mathlib
example (a : Nat) : a + 0 = a := by
  rw [Nat.zero_add a]

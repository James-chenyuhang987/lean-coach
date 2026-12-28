import Mathlib
abbrev CoachAlias (n : Nat) := 0 + n = n
example (a : Nat) (h : CoachAlias a) : a + 0 = a := by
  rw [h]

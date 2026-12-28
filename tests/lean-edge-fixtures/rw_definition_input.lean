import Mathlib
def coachDouble (a : Nat) : Nat := a + a
example (a : Nat) : a + 0 = a := by
  rw [coachDouble]

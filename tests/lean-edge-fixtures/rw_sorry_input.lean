import Mathlib
theorem coachUnfinished (n : Nat) : 0 + n = n := by sorry
example (a : Nat) : a + 0 = a := by
  rw [coachUnfinished a]

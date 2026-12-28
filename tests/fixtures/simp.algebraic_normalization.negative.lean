import Mathlib

example (a b c d e f : Nat) : a * (b * c * f * (d * e)) = d * (a * f * e) * (c * b) + 1 := by
  simp only

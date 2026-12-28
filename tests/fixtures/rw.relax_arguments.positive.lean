import Mathlib

example (a b c : ℝ) : b * c = c * b := by
  rw [mul_comm a b]
